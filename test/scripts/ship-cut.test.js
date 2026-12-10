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
const { commitGh } = require('../lib/git-repo');
const {
  SESSION_ID, passFile, plantPass, heldLines, lockPass,
} = require('../lib/ship-pass');
const { skipWithoutModes } = require('../lib/platform');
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
 * A repo with the caller, one afterRelease hook noting `hook` (or `noted`), and one release
 * commit per `[version, body]` in order, `body` its message body or null; the
 * CHANGELOG grows a section per commit. Returns the world and each version's sha.
 */
const mkHistoryRepo = (releases, noted = 'hook') => {
  const g = mkShipRepo({ [CALLER]: caller() });
  g.write('.workkit/settings.json', enabledWith({ afterRelease: [g.note(noted)] }));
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

  test('a catch-up cut hands each release\'s hooks its own WORKKIT_VERSION, the earlier first, over an outer one', () => {
    const { g } = mkHistoryRepo([['1.0.0', null], ['1.1.0', null], ['1.2.3', null]], '"$WORKKIT_VERSION"');
    const gh = commitGh({ tags: ['v1.0.0', 'v1.2.3'], late: { 'v1.1.0': 1 } });
    const outer = { ...waiting(g), env: { ...waiting(g).env, WORKKIT_VERSION: '9.9.9' } };
    const { code, err } = runShip(outer, 'cut', ['1.2.3'], { binDirs: [gh.binDir] });
    assert.strictEqual(code, 0, `exit 0, got: ${err}`);
    assert.strictEqual(g.order(), '1.1.0\n1.2.3\n', 'v1.1.0\'s hooks saw 1.1.0, then v1.2.3\'s saw 1.2.3');
  });

  test('a catch-up cut of 1.1.0 then 1.2.0 after 1.0.0: 1.1.0\'s hooks see v1.0.0 as the previous tag, 1.2.0\'s see v1.1.0', () => {
    const { g } = mkHistoryRepo([['1.0.0', null], ['1.1.0', null], ['1.2.0', null]], '"$WORKKIT_VERSION $WORKKIT_PREVIOUS_TAG"');
    const gh = commitGh({ tags: ['v1.0.0', 'v1.2.0'], late: { 'v1.1.0': 1 } });
    const { code, err } = runShip(waiting(g), 'cut', ['1.2.0'], { binDirs: [gh.binDir] });
    assert.strictEqual(code, 0, `exit 0, got: ${err}`);
    assert.strictEqual(g.order(), '1.1.0 v1.0.0\n1.2.0 v1.1.0\n', 'each release\'s hooks saw the release before it');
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
