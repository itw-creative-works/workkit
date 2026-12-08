// Tests for workflow/ship/cut.js (`workkit ship cut <x.y.z>`): CI's release job
// makes the GitHub release, so the cut checks the repo's caller holds that job,
// waits for v<x.y.z> through the gh on PATH, then runs the repo's afterRelease
// hooks, and on exit 0 marks the repo's ship ended in the session's ship pass. A fake gh records every argv; its release views and the hooks each
// append their name to one order file. The wait's bound and poll gap come from
// WORKKIT_CUT_RELEASE_TIMEOUT and WORKKIT_CUT_RELEASE_POLL (seconds).

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test,
} = require('../lib/harness');
const { fmtCalls, isCall } = require('../lib/argv-log');
const {
  enabledWith, mkShipRepo, runShip, lines,
} = require('../lib/ship-world');
const { commitGh, mkOriginRepo } = require('../lib/git-repo');
const { mkGhWorld } = require('../lib/gh-world');
const { gitPath, samePath } = require('../lib/platform');
const {
  SESSION_ID, passFile, plantPass, heldLines, lockPass,
} = require('../lib/ship-pass');
const { skipWithoutModes } = require('../lib/platform');
const {
  UNREAD, UUID_V4, holdPlanLock, idsOf, lockNamed, withoutIds,
} = require('./batch/helpers');
const { kitCallerOn } = require('../lib/checks-template');
const { KIT_FILE } = require('../../workflow/lib/repo');

const CHANGELOG = [
  '# Changelog', '',
  '## [Unreleased]', '',
  '## [1.2.3] - 2026-11-01', '',
  '### Fixed', '',
  '- [#8](https://github.com/o/r/issues/8) - A thing that broke.', '',
].join('\n');

const CHECKS_JOB = [
  '  checks:',
  '    uses: itw-creative-works/workkit/.github/workflows/ci.yml@main',
  '    secrets: inherit',
];

const RELEASE_JOB = [
  '  release:',
  "    if: github.event_name == 'push'",
  '    permissions:',
  '      contents: write',
  '      actions: write',
  '    uses: itw-creative-works/workkit/.github/workflows/release.yml@main',
];

/** The kit's caller, with the release job unless `release` is false. */
const caller = (release = true) => `${[
  'name: workkit checks', '',
  'on:', '  pull_request:', '  push:', '    branches: [main]', '',
  'jobs:',
  ...CHECKS_JOB,
  ...(release ? RELEASE_JOB : []),
].join('\n')}\n`;

const CALLER = '.github/workflows/workkit-checks.yml';
const NO_RELEASE_JOB = 'ship-cut: .github/workflows/workkit-checks.yml has no release job; run the standards heal (workkit heal) and commit the caller';
const NOT_COMMITTED = 'ship-cut: .github/workflows/workkit-checks.yml has a release job on disk but not in the last commit; commit the caller and push it, then run the cut again';

const RUN_URL = 'https://github.com/o/r/actions/runs/42';
const RUNS = [{
  databaseId: 42, name: 'checks', workflowName: 'checks', event: 'push', status: 'completed', conclusion: 'success', url: RUN_URL,
}];

/**
 * A repo carrying `checks` as its caller (null: no caller committed) and the
 * afterRelease hooks `hooksOf(g)` (bash lines), then the commit adding the [1.2.3]
 * section, `subject` its subject: the 1.2.3 release commit the cut follows by default.
 * `files` are committed beside the caller.
 */
const mkCutRepo = (hooksOf = (g) => [g.note('hook')], checks = caller(), subject = 'chore(release): 1.2.3', files = {}) => {
  const g = mkShipRepo({ ...(checks === null ? {} : { [CALLER]: checks }), ...files });
  g.write('.workkit/settings.json', enabledWith({ afterRelease: hooksOf(g) }));
  g.write('CHANGELOG.md', CHANGELOG);
  g.git('add', '-A');
  g.git('commit', '-q', '-m', subject);
  return g;
};

/** A CHANGELOG with a section for each of `versions`, newest first. */
const changelogOf = (versions) => `${[
  '# Changelog', '', '## [Unreleased]', '',
  ...versions.flatMap((v) => [`## [${v}] - 2026-11-01`, '', '### Fixed', '', `- [#8](https://github.com/o/r/issues/8) - A fix in ${v}.`, '']),
].join('\n')}\n`;

/**
 * A repo with the caller, one afterRelease hook noting `hook`, and one release
 * commit per `[version, body]` in order, `body` its message body or null; the
 * CHANGELOG grows a section per commit. Returns the world and each version's sha.
 */
const mkHistoryRepo = (releases) => {
  const g = mkShipRepo({ [CALLER]: caller() });
  g.write('.workkit/settings.json', enabledWith({ afterRelease: [g.note('hook')] }));
  const shas = {};
  const done = [];
  for (const [version, body] of releases) {
    done.unshift(version);
    g.write('CHANGELOG.md', changelogOf(done));
    g.git('add', '-A');
    g.git('commit', '-q', '-m', `chore(release): ${version}`, ...(body === null ? [] : ['-m', body]));
    shas[version] = g.git('rev-parse', 'HEAD').trim();
  }
  return { g, shas };
};

/** The `ship-cut:` lines naming an earlier version it waits for. */
const waitLines = (err) => lines(err).filter((l) => l.includes('has a release commit but no release'));

/** The repo world with the wait bounded at `timeout` seconds and no gap between polls. */
const waiting = (g, timeout = '5') => ({
  ...g, env: { ...g.env, WORKKIT_CUT_RELEASE_TIMEOUT: timeout, WORKKIT_CUT_RELEASE_POLL: '0' },
});

/** The same repo world run as a claude.ai cloud session. */
const inCloud = (g) => ({ ...g, env: { ...g.env, CLAUDE_CODE_REMOTE: 'true' } });

/** The fake gh's `onView`: append `view` to the world's order file, as `g.note('view')` does in a hook. */
const viewNote = (g) => `require('fs').appendFileSync(${JSON.stringify(g.orderPath)}, 'view\\n');`;

const creates = (gh) => gh.calls().filter((c) => isCall(c, 'release', 'create'));
const views = (gh) => gh.calls().filter((c) => isCall(c, 'release', 'view')).length;

describe('ship cut: refusals', () => {
  test('a bad or missing version is a usage line, exit 2, and gh never asked', () => {
    for (const args of [[], ['1.2'], ['latest']]) {
      const g = mkCutRepo();
      const gh = commitGh({ tags: ['v1.2.3'] });
      const { code, out, err } = runShip(waiting(g), 'cut', args, { binDirs: [gh.binDir] });
      assert.strictEqual(code, 2, `exit 2 for ${JSON.stringify(args)}, got: ${out}${err}`);
      assert.match(err, /usage/i, `a usage line for ${JSON.stringify(args)}, got: ${err}`);
      assert.strictEqual(gh.calls().length, 0, `gh never asked for ${JSON.stringify(args)}, got: ${fmtCalls(gh.calls())}`);
      assert.strictEqual(g.order(), null, `no hook for ${JSON.stringify(args)}`);
    }
  });

  test('no [x.y.z] section in the CHANGELOG: a ship-cut line, exit 1, no gh create and no hook', () => {
    const g = mkCutRepo();
    const gh = commitGh();
    const { code, err } = runShip(waiting(g, '1'), 'cut', ['1.2.4'], { binDirs: [gh.binDir] });
    assert.strictEqual(code, 1, `exit 1, got: ${err}`);
    assert.match(err, /^ship-cut: /m, `a ship-cut line, got: ${err}`);
    assert.strictEqual(creates(gh).length, 0, `no gh create, got: ${fmtCalls(gh.calls())}`);
    assert.strictEqual(g.order(), null, 'no hook');
  });

  test('no release job at HEAD nor on disk, and no caller at all: the standards line, exit 1, no gh call and no hook', () => {
    for (const [shape, checks] of [['a caller with no release job', caller(false)], ['no caller file', null]]) {
      const g = mkCutRepo(undefined, checks);
      const gh = commitGh({ tags: ['v1.2.3'] });
      const { code, err } = runShip(waiting(g), 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
      assert.strictEqual(code, 1, `${shape}: exit 1, got: ${err}`);
      assert.ok(lines(err).includes(NO_RELEASE_JOB), `${shape}: the no-release-job line, got: ${err}`);
      assert.strictEqual(gh.calls().length, 0, `${shape}: no gh call, got: ${fmtCalls(gh.calls())}`);
      assert.strictEqual(g.order(), null, `${shape}: no hook`);
    }
  });

  test('no release job at HEAD, an uncommitted edit adding one on disk: the not-committed line, exit 1, no gh call and no hook', () => {
    const g = mkCutRepo(undefined, caller(false));
    g.write(CALLER, caller());
    const gh = commitGh({ tags: ['v1.2.3'] });
    const { code, err } = runShip(waiting(g), 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
    assert.strictEqual(code, 1, `exit 1, got: ${err}`);
    assert.ok(lines(err).includes(NOT_COMMITTED), `the not-committed line, got: ${err}`);
    assert.strictEqual(gh.calls().length, 0, `no gh call, got: ${fmtCalls(gh.calls())}`);
    assert.strictEqual(g.order(), null, 'no hook');
  });

  test('no caller at HEAD, an untracked one on disk with a release job: the not-committed line, exit 1, no gh call and no hook', () => {
    const g = mkCutRepo(undefined, null);
    g.write(CALLER, caller());
    const gh = commitGh({ tags: ['v1.2.3'] });
    const { code, err } = runShip(waiting(g), 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
    assert.strictEqual(code, 1, `exit 1, got: ${err}`);
    assert.ok(lines(err).includes(NOT_COMMITTED), `the not-committed line, got: ${err}`);
    assert.strictEqual(gh.calls().length, 0, `no gh call, got: ${fmtCalls(gh.calls())}`);
    assert.strictEqual(g.order(), null, 'no hook');
  });
});

describe('ship cut: HEAD decides the caller', () => {
  test('a release job at HEAD, the disk\'s caller without one or deleted: the cut waits for the release and runs the hooks, exit 0', () => {
    for (const [shape, change] of [
      ['the disk\'s caller with no release job', (g) => g.write(CALLER, caller(false))],
      ['the caller deleted on disk', (g) => fs.rmSync(path.join(g.repo, CALLER))],
    ]) {
      const g = mkCutRepo();
      change(g);
      const gh = commitGh({ tags: ['v1.2.3'] });
      const { code, err } = runShip(waiting(g), 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
      assert.strictEqual(code, 0, `${shape}: exit 0, got: ${err}`);
      assert.strictEqual(g.order(), 'hook\n', `${shape}: the afterRelease hook ran`);
    }
  });
});

describe('ship cut: the wait', () => {
  test('from a subfolder, the release appearing on the fourth view: the cut waits for it, then runs the hooks; exit 0, no gh create', () => {
    const g = mkCutRepo();
    const gh = commitGh({ late: { 'v1.2.3': 3 }, onView: viewNote(g) });
    const { code, err } = runShip(waiting(g), 'cut', ['1.2.3'], { cwd: g.sub, binDirs: [gh.binDir] });
    assert.strictEqual(code, 0, `exit 0, got: ${err}`);
    assert.strictEqual(g.order(), 'view\nview\nview\nview\nhook\n', `three misses, the release, then the afterRelease hook, got: ${fmtCalls(gh.calls())}`);
    assert.strictEqual(creates(gh).length, 0, `no gh create, got: ${fmtCalls(gh.calls())}`);
  });

  test('no release within the wait: the line naming the run, a non-zero exit, no gh create and no hook', () => {
    const g = mkCutRepo();
    const gh = commitGh({ runs: RUNS });
    const { code, err } = runShip(waiting(g, '1'), 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
    assert.ok(code !== 0 && code !== null, `a non-zero exit, got ${code}: ${err}`);
    assert.ok(lines(err).includes(`ship-cut: no release v1.2.3 after 1s; check the release job: ${RUN_URL}`), `the wait line, got: ${err}`);
    assert.strictEqual(creates(gh).length, 0, `no gh create, got: ${fmtCalls(gh.calls())}`);
    assert.strictEqual(g.order(), null, 'no hook');
  });

  test('the kit\'s checkout, HEAD holding the kit\'s file and workkit-checks.yml as the heal renders it there: the caller check passes, and the run is asked of gh run list --workflow workkit-checks.yml', () => {
    const g = mkCutRepo(undefined, kitCallerOn('main'), undefined, { [KIT_FILE]: '\n' });
    const gh = commitGh({ runs: RUNS });
    const { code, err } = runShip(waiting(g, '1'), 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
    assert.ok(code !== 0 && code !== null, `a non-zero exit, got ${code}: ${err}`);
    assert.ok(lines(err).includes(`ship-cut: no release v1.2.3 after 1s; check the release job: ${RUN_URL}`), `past the caller check to the wait line, got: ${err}`);
    const asked = gh.calls().filter((c) => isCall(c, 'run', 'list')).map((c) => c[c.indexOf('--workflow') + 1]);
    assert.deepStrictEqual([...new Set(asked)], ['workkit-checks.yml'], `the run list names the caller's file, got: ${fmtCalls(gh.calls())}`);
  });

  test('a WORKKIT_CUT_RELEASE_TIMEOUT that is no number of 0 or more is the default: a release on the second view is waited for, exit 0', () => {
    for (const timeout of ['soon', '-1']) {
      const g = mkCutRepo();
      const gh = commitGh({ late: { 'v1.2.3': 1 }, onView: viewNote(g) });
      const { code, err } = runShip(waiting(g, timeout), 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
      assert.strictEqual(code, 0, `${timeout}: exit 0, got: ${err}`);
      assert.strictEqual(g.order(), 'view\nview\nhook\n', `${timeout}: one miss, the release, then the hook, got: ${fmtCalls(gh.calls())}`);
    }
  });

  test('a WORKKIT_CUT_RELEASE_POLL that is no number of 0 or more is never read as 0: a one-second wait asks twice at most', () => {
    for (const poll of ['often', '-1']) {
      const g = mkCutRepo();
      const gh = commitGh({ runs: RUNS });
      const env = { ...g.env, WORKKIT_CUT_RELEASE_TIMEOUT: '1', WORKKIT_CUT_RELEASE_POLL: poll };
      const { err } = runShip({ ...g, env }, 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
      assert.ok(lines(err).includes(`ship-cut: no release v1.2.3 after 1s; check the release job: ${RUN_URL}`), `${poll}: the wait line, got: ${err}`);
      assert.ok(views(gh) <= 2, `${poll}: a first view and one after the gap, got: ${fmtCalls(gh.calls())}`);
    }
  });

  test('gh release view failing for a reason other than not found: its line at once, exit 1, no hook', () => {
    const g = mkCutRepo();
    const gh = commitGh({ fails: true });
    const { code, err } = runShip(waiting(g, '5'), 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
    assert.strictEqual(code, 1, `exit 1, got: ${err}`);
    assert.ok(lines(err).includes('ship-cut: gh release view v1.2.3 failed: gh: To get started with GitHub CLI, please run: gh auth login'), `the gh failure line, got: ${err}`);
    assert.strictEqual(views(gh), 1, `one release view, no wait, got: ${fmtCalls(gh.calls())}`);
    assert.strictEqual(g.order(), null, 'no hook');
  });

  test('no chore(release): 1.2.3 commit and no release: the no-release-commit line at once, exit 1, no hook', () => {
    const g = mkCutRepo(undefined, caller(), 'docs: add the 1.2.3 notes');
    const gh = commitGh();
    const { code, err } = runShip(waiting(g, '5'), 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
    assert.strictEqual(code, 1, `exit 1, got: ${err}`);
    assert.ok(lines(err).includes('ship-cut: v1.2.3 has no release commit; nothing for CI to release'), `the no-release-commit line, got: ${err}`);
    assert.strictEqual(views(gh), 1, `one release view, no wait, got: ${fmtCalls(gh.calls())}`);
    assert.strictEqual(g.order(), null, 'no hook');
  });

  test('no chore(release): 1.2.3 commit but v1.2.3 already released: the hooks run, exit 0', () => {
    const g = mkCutRepo(undefined, caller(), 'docs: add the 1.2.3 notes');
    const gh = commitGh({ tags: ['v1.2.3'] });
    const { code, err } = runShip(waiting(g, '5'), 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
    assert.strictEqual(code, 0, `exit 0, got: ${err}`);
    assert.strictEqual(g.order(), 'hook\n', 'the afterRelease hook ran');
  });

  test('a failing afterRelease hook after the release: its line, exit 1, the hooks after it never run', () => {
    const g = mkCutRepo((w) => ['exit 3', w.note('later')]);
    const gh = commitGh({ tags: ['v1.2.3'] });
    const { code, err } = runShip(waiting(g), 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
    assert.strictEqual(code, 1, `exit 1, got: ${err}`);
    assert.ok(lines(err).includes('ship-cut: v1.2.3 was released; an afterRelease hook failed'), `the released-but line, got: ${err}`);
    assert.strictEqual(g.order(), null, 'the hook after the failure never ran');
  });
});

describe('ship cut: earlier versions without a release', () => {
  test('an older unreleased version is waited for first, its hooks run, and the walk stops at the newest released', () => {
    const { g, shas } = mkHistoryRepo([['0.9.0', null], ['1.0.0', null], ['1.1.0', null], ['1.2.3', null]]);
    const gh = commitGh({ tags: ['v1.0.0', 'v1.2.3'], late: { 'v1.1.0': 2 } });
    const { code, err } = runShip(waiting(g), 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
    assert.strictEqual(code, 0, `exit 0, got: ${err}`);
    assert.deepStrictEqual(waitLines(err), [`ship-cut: v1.1.0 has a release commit but no release; waiting for CI to release it at ${shas['1.1.0'].slice(0, 7)}`], `one wait line, for v1.1.0 and not v0.9.0 below the released v1.0.0, got: ${err}`);
    assert.strictEqual(g.order(), 'hook\nhook\n', 'the hooks ran for v1.1.0, then for v1.2.3');
    assert.strictEqual(creates(gh).length, 0, `no gh create, got: ${fmtCalls(gh.calls())}`);
  });

  test('an older version shipped with Release: none is passed over, never waited for', () => {
    const { g } = mkHistoryRepo([['1.0.0', null], ['1.1.0', 'Release: none'], ['1.2.3', null]]);
    const gh = commitGh({ tags: ['v1.0.0', 'v1.2.3'] });
    const { code, err } = runShip(waiting(g, '1'), 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
    assert.strictEqual(code, 0, `exit 0, got: ${err}`);
    assert.strictEqual(waitLines(err).length, 0, `no wait line, got: ${err}`);
    assert.strictEqual(g.order(), 'hook\n', 'the hooks ran once, for v1.2.3');
  });

  test('a history with no release at all waits for no earlier version', () => {
    const { g } = mkHistoryRepo([['1.0.0', null], ['1.1.0', null], ['1.2.3', null]]);
    const gh = commitGh({ tags: ['v1.2.3'] });
    const { code, err } = runShip(waiting(g, '1'), 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
    assert.strictEqual(code, 0, `exit 0, got: ${err}`);
    assert.strictEqual(waitLines(err).length, 0, `no wait line, got: ${err}`);
    assert.strictEqual(g.order(), 'hook\n', 'the hooks ran once, for v1.2.3');
  });

  test('the version\'s own release commit carries Release: none: one line, exit 0, no release view and no hook', () => {
    const { g } = mkHistoryRepo([['1.2.3', 'Release: none']]);
    const gh = commitGh();
    const { code, err } = runShip(waiting(g, '5'), 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
    assert.strictEqual(code, 0, `exit 0, got: ${err}`);
    assert.ok(lines(err).includes('ship-cut: the chore(release): 1.2.3 commit carries Release: none, so there is no v1.2.3 to wait for and no hook ran'), `the Release: none line, got: ${err}`);
    assert.strictEqual(gh.calls().filter((c) => isCall(c, 'release', 'view')).length, 0, `no release view, got: ${fmtCalls(gh.calls())}`);
    assert.strictEqual(g.order(), null, 'no hook');
  });
});

describe('ship cut: the session\'s ship pass', () => {
  const inSession = (g) => ({ ...g, env: { ...g.env, CLAUDE_CODE_SESSION_ID: SESSION_ID } });

  test('case 40: a cut exiting 0 adds shipped <root> to a pass holding ship; a cut exiting 1, or a session with no pass file, writes no pass', () => {
    const g = mkCutRepo();
    const root = g.git('rev-parse', '--show-toplevel').trim();
    plantPass(g, 'ship');
    const done = runShip(inSession(waiting(g)), 'cut', ['1.2.3'], { binDirs: [commitGh({ tags: ['v1.2.3'] }).binDir] });
    assert.strictEqual(done.code, 0, `exit 0, got: ${done.err}`);
    assert.deepStrictEqual(heldLines(g), ['ship', `shipped ${root}`], 'the pass holds ship and the repo\'s shipped line');

    const failed = mkCutRepo();
    plantPass(failed, 'ship');
    const refused = runShip(inSession(waiting(failed, '1')), 'cut', ['1.2.4'], { binDirs: [commitGh().binDir] });
    assert.strictEqual(refused.code, 1, `exit 1, got: ${refused.err}`);
    assert.deepStrictEqual(heldLines(failed), ['ship'], 'the pass is as it was');

    const none = mkCutRepo();
    const bare = runShip(inSession(waiting(none)), 'cut', ['1.2.3'], { binDirs: [commitGh({ tags: ['v1.2.3'] }).binDir] });
    assert.strictEqual(bare.code, 0, `exit 0, got: ${bare.err}`);
    assert.strictEqual(fs.existsSync(passFile(none)), false, 'no pass file is made');
  });

  test('case 40: a cut exiting 0 in a session whose pass holds ship in a file that can be read and not written still exits 0, one ship-cut line saying so', { skip: skipWithoutModes('a pass file that cannot be written') }, () => {
    const g = mkCutRepo();
    plantPass(g, 'ship');
    const unlock = lockPass(g);
    try {
      const { code, err } = runShip(inSession(waiting(g)), 'cut', ['1.2.3'], { binDirs: [commitGh({ tags: ['v1.2.3'] }).binDir] });
      assert.strictEqual(code, 0, `exit 0, got: ${err}`);
      assert.strictEqual(g.order(), 'hook\n', 'the afterRelease hook ran');
      const said = lines(err).filter((l) => l.startsWith('ship-cut: ') && /grant|pass/i.test(l));
      assert.strictEqual(said.length, 1, `one ship-cut line says the grant could not be ended, got: ${err}`);
      assert.deepStrictEqual(heldLines(g), ['ship'], 'the pass is as it was');
    } finally {
      unlock();
    }
  });
});

describe('ship cut: the batch plans on the machine', () => {
  const planFile = (root) => path.join(root, '.workkit', 'state', 'batch.json');
  const writePlan = (root, plan) => {
    fs.mkdirSync(path.dirname(planFile(root)), { recursive: true });
    fs.writeFileSync(planFile(root), `${JSON.stringify(plan)}\n`);
  };
  // An absent or blank file is the empty plan.
  const filePlan = (root) => {
    const text = fs.existsSync(planFile(root)) ? fs.readFileSync(planFile(root), 'utf8') : '';
    return text.trim() === '' ? { batches: [] } : JSON.parse(text);
  };
  const readPlan = (root) => withoutIds(filePlan(root));
  // A plan the catch-up wrote: each batch holds a version 4 uuid id.
  const assertIds = (root) => {
    const ids = idsOf(filePlan(root));
    assert.ok(ids.every((id) => UUID_V4.test(id)), `each batch's id a version 4 uuid, got: ${ids.join(', ')}`);
  };
  const OWN = { batches: [{ name: 'repo#8', status: 'building', issues: [{ repo: 'owner/repo', number: 8 }] }] };
  const OTHER = { batches: [{ name: 'other#3', status: 'building', issues: [{ repo: 'owner/other', number: 3 }, { repo: 'owner/other', number: 4 }] }] };
  const OWN_COMPLETE = { batches: [{ name: 'repo#8', status: 'complete', issues: [{ repo: 'owner/repo', number: 8 }] }] };
  const OTHER_COMPLETE = { batches: [{ name: 'other#3', status: 'complete', issues: [{ repo: 'owner/other', number: 3 }, { repo: 'owner/other', number: 4 }] }] };

  /**
   * The cut repo and a second repo, both on the roster, each holding a plan behind GitHub; the second's
   * settings are `otherSettings`, opted in by default.
   */
  const mkPlansWorld = (otherSettings = enabledWith()) => {
    const g = mkCutRepo();
    const other = path.join(fs.realpathSync(g.dir), 'other');
    fs.mkdirSync(path.join(other, '.workkit'), { recursive: true });
    mkOriginRepo(other, 'https://github.com/owner/other.git');
    fs.writeFileSync(path.join(other, '.workkit', 'settings.json'), otherSettings);
    const roots = [fs.realpathSync(g.repo), other];
    fs.mkdirSync(g.workflowHome, { recursive: true });
    fs.writeFileSync(path.join(g.workflowHome, '.repos.json'),
      `${JSON.stringify({ version: 1, repos: Object.fromEntries(roots.map((r) => [gitPath(r), 'enabled'])) })}\n`);
    writePlan(g.repo, OWN);
    writePlan(other, OTHER);
    return { g, other };
  };
  const GITHUB = {
    'owner/repo': [{ number: 8, labels: ['status:qa'] }],
    'owner/other': [{ number: 3, labels: ['status:complete'], state: 'closed' }, { number: 4, labels: ['status:complete'] }],
  };

  test('after a release every roster repo\'s batch whose issues GitHub has at qa, complete or closed is complete', () => {
    const { g, other } = mkPlansWorld();
    const gh = mkGhWorld(GITHUB, { releases: ['v1.2.3'] });
    const { code, err } = runShip(waiting(g), 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
    assert.strictEqual(code, 0, `exit 0, got: ${err}`);
    assert.strictEqual(g.order(), 'hook\n', 'the afterRelease hook ran');
    assert.deepStrictEqual(readPlan(g.repo), OWN_COMPLETE, 'the cut repo\'s plan');
    assert.deepStrictEqual(readPlan(other), OTHER_COMPLETE, 'the other repo\'s plan');
    assertIds(g.repo);
    assertIds(other);
  });

  test('a cut exiting 0 with every issue of a roster plan\'s first batch closed: that batch is gone, and the batch behind it is batch 1', () => {
    const { g, other } = mkPlansWorld();
    const next = { name: 'other#5', status: 'waiting', issues: [{ repo: 'owner/other', number: 5 }] };
    writePlan(other, { batches: [...OTHER.batches, next] });
    const shipped = {
      ...GITHUB,
      'owner/other': [{ number: 3, labels: ['status:complete'], state: 'closed' }, { number: 4, labels: ['status:complete'], state: 'closed' }, { number: 5, labels: ['status:specced'] }],
    };
    const gh = mkGhWorld(shipped, { releases: ['v1.2.3'] });
    const { code, err } = runShip(waiting(g), 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
    assert.strictEqual(code, 0, `exit 0, got: ${err}`);
    assert.deepStrictEqual(readPlan(other), { batches: [next] }, 'the other repo\'s plan');
    assertIds(other);
  });

  test('a cut exiting 0 with every listed issue closed: every plan is empty after its catch-up', () => {
    const { g, other } = mkPlansWorld();
    const closed = {
      'owner/repo': [{ number: 8, labels: ['status:complete'], state: 'closed' }],
      'owner/other': [{ number: 3, labels: ['status:complete'], state: 'closed' }, { number: 4, labels: ['status:qa'], state: 'closed' }],
    };
    const gh = mkGhWorld(closed, { releases: ['v1.2.3'] });
    const { code, err } = runShip(waiting(g), 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
    assert.strictEqual(code, 0, `exit 0, got: ${err}`);
    assert.deepStrictEqual(readPlan(g.repo), { batches: [] }, 'the cut repo\'s plan');
    assert.deepStrictEqual(readPlan(other), { batches: [] }, 'the other repo\'s plan');
  });

  test('a GitHub that cannot be read there keeps each batch\'s status and gives each batch an id, says one line for the two-issue plan and repo#8\'s own line, and the cut still exits 0', () => {
    const { g, other } = mkPlansWorld();
    const gh = mkGhWorld(GITHUB, { releases: ['v1.2.3'], unreadable: ['owner/repo', 'owner/other'] });
    const { code, out, err } = runShip(waiting(g), 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
    assert.strictEqual(code, 0, `exit 0, got: ${err}`);
    assert.strictEqual(g.order(), 'hook\n', 'the afterRelease hook ran');
    assert.deepStrictEqual(readPlan(g.repo), OWN, 'the cut repo\'s plan, statuses as they were');
    assert.deepStrictEqual(readPlan(other), OTHER, 'the other repo\'s plan, statuses as they were');
    assertIds(g.repo);
    assertIds(other);
    const unread = `${out}${err}`.split('\n').map((l) => l.trim()).filter((l) => l.includes('GitHub could not be read')).sort();
    assert.deepStrictEqual(unread, [
      'batch: GitHub could not be read for any of the 2 planned issues, so the batch plan stays as it is.',
      'batch: GitHub could not be read for repo#8; its batch stays as it is. If the issue is gone: workkit batch remove owner/repo#8',
    ], `${out}${err}`);
  });

  test('one issue GitHub cannot read: its batch keeps its status and its line is said, the other plan\'s batch is complete, and the cut still exits 0', () => {
    const { g, other } = mkPlansWorld();
    const gone = { ...GITHUB, 'owner/other': GITHUB['owner/other'].filter((i) => i.number !== 4) };
    const gh = mkGhWorld(gone, { releases: ['v1.2.3'] });
    const { code, out, err } = runShip(waiting(g), 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
    assert.strictEqual(code, 0, `exit 0, got: ${err}`);
    assert.deepStrictEqual(readPlan(g.repo), OWN_COMPLETE, 'the cut repo\'s plan');
    assert.deepStrictEqual(readPlan(other), OTHER, 'the other repo\'s plan');
    assertIds(g.repo);
    assertIds(other);
    assert.ok(`${out}${err}`.includes(UNREAD('other#4')));
    assert.ok(!`${out}${err}`.includes(UNREAD('other#3')), 'no line for an issue it read');
  });

  test('a roster repo enabled there but not opted in: its plan is never read from GitHub or written', () => {
    const { g, other } = mkPlansWorld(`${JSON.stringify({ version: 1, enabled: false })}\n`);
    const gh = mkGhWorld(GITHUB, { releases: ['v1.2.3'] });
    const { code, err } = runShip(waiting(g), 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
    assert.strictEqual(code, 0, `exit 0, got: ${err}`);
    assert.deepStrictEqual(filePlan(other), OTHER, 'the other repo\'s plan, no id given');
    assert.deepStrictEqual(gh.calls().filter((argv) => argv.includes('owner/other')), [], 'no read of its issues');
    assert.deepStrictEqual(readPlan(g.repo), OWN_COMPLETE, 'the cut repo\'s plan still moves');
    assertIds(g.repo);
  });

  test('the plan lock held by another process past the wait: the lock\'s line, every plan file as it was, and the cut still exits 0', async (t) => {
    const { g, other } = mkPlansWorld();
    const before = [g.repo, other].map((root) => fs.readFileSync(planFile(root), 'utf8'));
    const gh = mkGhWorld(GITHUB, { releases: ['v1.2.3'] });
    const lock = await holdPlanLock(t, g.env, g.repo);
    t.after(() => lock.release());
    const res = runShip(waiting(g), 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
    assert.strictEqual(res.code, 0, `exit 0, got: ${res.err}`);
    assert.strictEqual(g.order(), 'hook\n', 'the afterRelease hook ran');
    const named = lockNamed(res.err, 'no batch plan was brought up to date');
    assert.notStrictEqual(named, null, `the lock's line, got: ${res.out}${res.err}`);
    assert.strictEqual(samePath(named, path.join(g.workflowHome, '.batch.lock'), process.platform), true, `the lock in the machine folder, got ${named}`);
    assert.deepStrictEqual([g.repo, other].map((root) => fs.readFileSync(planFile(root), 'utf8')), before, 'both plan files byte for byte');
  });
});

describe('ship cut: a cloud session', () => {
  test('a cloud cut waits for the release and runs the hooks as a machine does; exit 0, no gh create', () => {
    const g = mkCutRepo();
    const gh = commitGh({ late: { 'v1.2.3': 1 }, onView: viewNote(g) });
    const { code, err } = runShip(inCloud(waiting(g)), 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
    assert.strictEqual(code, 0, `exit 0, got: ${err}`);
    assert.strictEqual(g.order(), 'view\nview\nhook\n', `a miss, the release, then the hook, got: ${fmtCalls(gh.calls())}`);
    assert.strictEqual(creates(gh).length, 0, `no gh create, got: ${fmtCalls(gh.calls())}`);
  });
});
