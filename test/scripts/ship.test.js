// Tests for workflow/ship/ship.js (`workkit ship [<stage>]`), the whole ship as one program,
// on the default branch: each stage up to the one named, every stage's hooks where its work
// happens, the release wait, the owner's word (the preflight's stageCovered beside the guard's verdicts), the
// detached body, and a ship typed at a terminal, its keep-awake hold and its end once that terminal is gone. Each
// case runs the program in its own world (test/lib/ship-world.js), reading back the order file the hooks, the root
// test and the fake gh append to, the bare origin, and the session's ship pass.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, alive, SPAWN_TIMEOUT,
} = require('../lib/harness');
const {
  IS_WINDOWS, shellPath, skipWithoutModes, stubToolJs,
} = require('../lib/platform');
const {
  KIT, CHANGELOG, MESSAGE, mkShipWorld, ship, startShip, shipCall, releaseAllOf, orderOf, assertOrder, at, headOf, originHas, originSubjects,
  originMessage, storedMessage, ghCallsOf, dirty, shipLog, progressOf, gateHook, openGate, failOnce, versionSeen, noting,
  rootOf, passedIssue,
} = require('../lib/ship-world');
const {
  heldLines, recordLines, recordOf, passFile, lockPass, OPENS,
} = require('../lib/ship-pass');
const {
  skipWithoutKeeper, mkWorld: awakeWorld, idsIn, recordOf: recordOfHold, psRows,
} = require('../lib/awake-world');
const { reap } = require('../lib/supervise');
const { repoMarkerPath } = require('../lib/suite-record');
const { atTerminal, startAtTerminal, NO_TERMINAL } = require('../lib/terminal');
const { mods } = require('../lib/mods-inputs');
const { NOT_FOUND } = require('../lib/issues-read-answers');

// The command, for a ship typed as a person types it.
const CLI = path.join(KIT, 'workflow', 'workkit.js');

// A hook noting `<name> <HEAD's sha>`, so a case sees which commit it ran around.
const atHead = (w, name) => w.note(`"${name} $(git rev-parse HEAD)"`);

// A hook noting `<name> <the version package.json holds on disk>`.
const diskVersion = (w, name) => w.note(`"${name} $(node -p "require('./package.json').version")"`);

// A beforePublish hook noting whether the session's grant had ended by then.
const grantSeen = (w) => `if grep -q "^shipped " "${shellPath(passFile(w))}"; then ${w.note('grant-ended')}; else ${w.note('grant-open')}; fi`;

// The origin a ship world takes when a case needs the repo to read as a GitHub one.
const GITHUB_ORIGIN = 'https://github.com/owner/repo.git';

// The line the program refuses an uncovered stage with, `stage` a pattern.
const coverLine = (stage) => new RegExp(`^ship: the owner's word does not cover ${stage}\\b`, 'm');

/** That the ship refused `stage`: its line naming the stage, then the sentence naming the word that opens it (case 42). */
const refusedFor = (all, stage, word) => {
  const head = coverLine(stage).exec(all);
  assert.ok(head, `the line naming ${stage}, got: ${all}`);
  assert.ok(all.slice(head.index).includes(OPENS(word)), `the refusal ends with opensLine('${word}'), got: ${all}`);
};

describe('ship: the stages on the default branch', () => {
  test('ship commit on a dirty default branch: the commit between beforeCommit and afterCommit, nothing pushed or closed, afterShip last, exit 0', () => {
    const w = mkShipWorld({
      hooks: (g) => ({
        beforeShip: [g.note('beforeShip')],
        beforeCommit: [atHead(g, 'beforeCommit')],
        afterCommit: [atHead(g, 'afterCommit')],
        beforePush: [g.note('beforePush')],
        afterPush: [g.note('afterPush')],
        afterShip: [versionSeen(g, 'afterShip')],
      }),
    });
    dirty(w);
    const before = headOf(w);
    const outer = { WORKKIT_VERSION: '9.9.9', WORKKIT_TAG: 'v9.9.9', WORKKIT_PREVIOUS_TAG: 'v9.9.8' };
    const { code, all } = ship(w, 'commit', ['--close', '5'], { env: outer });
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    const head = headOf(w);
    assert.notStrictEqual(head, before, 'a commit landed');
    assert.strictEqual(storedMessage(w), MESSAGE, 'HEAD holds the message given on stdin');
    assert.deepStrictEqual(orderOf(w, 'beforeShip', 'beforeCommit', 'afterCommit', 'beforePush', 'afterPush', 'afterShip'), [
      'beforeShip', `beforeCommit ${before}`, `afterCommit ${head}`, 'afterShip <unset> <unset> <unset>',
    ], 'beforeCommit saw the old HEAD, afterCommit the new one, no push hook, afterShip last with no version');
    assert.strictEqual(originHas(w, 'main'), before, 'nothing was pushed');
    assert.deepStrictEqual(ghCallsOf(w, 'issue', 'close'), [], 'nothing was closed');
  });

  test('ship push on the default branch: the commit, the push and its hooks, the CI watch, then the close with the work sha; no release', () => {
    const w = mkShipWorld({
      hooks: noting('beforeCommit', 'afterCommit', 'beforePush', 'afterPush', 'beforeRelease', 'afterRelease'),
    });
    dirty(w);
    const { code, all } = ship(w, 'push', ['--close', '5']);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    const head = headOf(w);
    assert.strictEqual(originHas(w, 'main'), head, 'origin\'s main is the work commit');
    assert.strictEqual(originSubjects(w)[0], 'fix(ship): the thing the ship fixes', 'no release commit rode the push');
    assertOrder(w, ['beforeCommit', 'afterCommit', 'beforePush', 'afterPush'], 'the commit\'s hooks, then the push\'s');
    assert.ok(at(w, 'ci') > at(w, 'afterPush'), `the CI watch after the push, got: ${w.order().join(' | ')}`);
    assert.ok(at(w, 'close #5') > at(w, 'ci'), `the close after the watch, got: ${w.order().join(' | ')}`);
    assert.ok(orderOf(w, 'close #5')[0].includes(head.slice(0, 7)), `the close names the work sha, got: ${orderOf(w, 'close #5')}`);
    assert.deepStrictEqual(orderOf(w, 'beforeRelease', 'afterRelease'), [], 'no release hook ran');
  });

  test('bare ship --version 1.2.0 --close 5: the work commit and push, the release commit after beforeRelease, the close with v1.2.0, green CI, the release wait and afterRelease once, publish with the grant still open, afterShip, then the grant ended', () => {
    const w = mkShipWorld({
      publishable: true,
      hooks: (g) => ({
        ...noting('beforeShip', 'beforeCommit', 'afterCommit')(g),
        beforeRelease: [diskVersion(g, 'beforeRelease')],
        afterRelease: [versionSeen(g, 'afterRelease')],
        beforePublish: [grantSeen(g)],
        afterShip: [versionSeen(g, 'afterShip')],
      }),
    });
    dirty(w);
    const { code, all } = ship(w, null, ['--version', '1.2.0', '--close', '5']);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(originSubjects(w).slice(0, 2), ['chore(release): 1.2.0', 'fix(ship): the thing the ship fixes'],
      'origin\'s main holds the work commit, then the release commit');
    assertOrder(w, [
      'beforeShip', 'beforeCommit', 'afterCommit', 'beforeRelease', 'close #5', 'afterRelease', 'grant-open', 'publish', 'afterShip',
    ], 'the ship\'s steps in order, the grant open through publish');
    assert.deepStrictEqual(orderOf(w, 'beforeRelease'), ['beforeRelease 1.1.0'], 'beforeRelease ran before the version was written');
    assert.ok(orderOf(w, 'close #5')[0].includes('v1.2.0'), `the close names v1.2.0, got: ${orderOf(w, 'close #5')}`);
    assert.ok(at(w, 'ci') >= 0 && at(w, 'ci') < at(w, 'afterRelease'), `green CI before the release hooks, got: ${w.order().join(' | ')}`);
    assert.deepStrictEqual(orderOf(w, 'afterRelease'), ['afterRelease 1.2.0 v1.2.0 v1.1.0'], 'afterRelease once, with v1.2.0 and the release before it');
    assert.deepStrictEqual(orderOf(w, 'publish'), ['publish fixture'], 'the package published once');
    assert.deepStrictEqual(orderOf(w, 'afterShip'), ['afterShip 1.2.0 v1.2.0 v1.1.0'], 'afterShip saw the version shipped');
    assert.ok(heldLines(w).includes(`shipped ${rootOf(w)}`), `the grant ended after the run, got: ${heldLines(w)}`);
    assert.deepStrictEqual(progressOf(w), { published: { fixture: '1.2.0' }, left: [] }, 'ship.json keeps only what was published once the run ends at its stage');
  });

  test('ship push --version 1.2.0 reaches no release: no release commit, and beforeShip and afterShip see no version, tag or previous tag', () => {
    const w = mkShipWorld({ hooks: (g) => ({ beforeShip: [versionSeen(g, 'beforeShip')], afterShip: [versionSeen(g, 'afterShip')] }) });
    dirty(w);
    const { code, all } = ship(w, 'push', ['--version', '1.2.0']);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(originSubjects(w)[0], 'fix(ship): the thing the ship fixes', 'no release commit rode the push');
    assert.deepStrictEqual(orderOf(w, 'beforeShip', 'afterShip'), ['beforeShip <unset> <unset> <unset>', 'afterShip <unset> <unset> <unset>'],
      'the Ship pair saw no version the run never released');
  });

  test('ship merge on the default branch: the merge stage does nothing, no merge hook and no pull request, exit 0', () => {
    const w = mkShipWorld({ hooks: noting('beforeMerge', 'afterMerge', 'afterShip') });
    dirty(w);
    const { code, all } = ship(w, 'merge');
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(originHas(w, 'main'), headOf(w), 'the push landed on main');
    assert.deepStrictEqual(orderOf(w, 'beforeMerge', 'afterMerge', 'afterShip'), ['afterShip'], 'no merge hook ran');
    assert.deepStrictEqual([...ghCallsOf(w, 'pr', 'create'), ...ghCallsOf(w, 'pr', 'merge')], [], 'no pull request opened or merged');
  });
});

describe('ship: the release wait', () => {
  test('an earlier version with a release commit and no release: its afterRelease runs before the new version\'s, each with its own WORKKIT_VERSION', () => {
    const changelog = CHANGELOG.replace('## [1.1.0]', '## [1.2.0] - 2026-11-20\n\n### Fixed\n\n- [#6](../../issues/6) - A later fix.\n\n## [1.1.0]');
    const w = mkShipWorld({
      version: '1.2.0',
      released: ['1.1.0', '1.2.0'],
      files: { 'CHANGELOG.md': changelog },
      tags: ['v1.1.0'],
      late: { 'v1.2.0': 1 },
      hooks: (g) => ({ afterRelease: [versionSeen(g, 'afterRelease')] }),
    });
    dirty(w);
    const { code, all } = ship(w, 'release', ['--version', '1.3.0', '--close', '5']);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, 'afterRelease'), [
      'afterRelease 1.2.0 v1.2.0 v1.1.0',
      'afterRelease 1.3.0 v1.3.0 v1.2.0',
    ], 'v1.2.0\'s hooks first, then v1.3.0\'s, each with its own version');
  });

  test('an older version shipped with Release: none is passed over, never waited for', () => {
    const w = mkShipWorld({ hooks: (g) => ({ afterRelease: [versionSeen(g, 'afterRelease')] }) });
    w.git('commit', '-q', '--allow-empty', '-m', 'chore(release): 1.1.5', '-m', 'Release: none');
    dirty(w);
    const { code, all } = ship(w, 'release', ['--version', '1.2.0', '--close', '5']);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(ghCallsOf(w, 'release', 'view').filter((c) => c[2] === 'v1.1.5'), [], 'v1.1.5 was never asked for');
    assert.deepStrictEqual(orderOf(w, 'afterRelease').map((l) => l.split(' ').slice(0, 3).join(' ')), ['afterRelease 1.2.0 v1.2.0'], 'the hooks ran once, for v1.2.0');
  });

  test('a lockfile the repo ignores: the release bumps it on disk and the release commit leaves it out, exit 0', () => {
    const w = mkShipWorld({ files: { '.gitignore': '.workkit/*\n!.workkit/settings.json\npackage-lock.json\n' } });
    w.write('package-lock.json', `${JSON.stringify({ name: 'fixture', version: '1.1.0', lockfileVersion: 3, requires: true, packages: { '': { name: 'fixture', version: '1.1.0' } } }, null, 2)}\n`);
    dirty(w);
    const { code, all } = ship(w, 'release', ['--version', '1.2.0', '--close', '5']);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(w.git('log', '-1', '--format=%s', 'HEAD').trim(), 'chore(release): 1.2.0', 'the release commit landed');
    assert.doesNotMatch(w.git('show', '--name-only', '--format=', 'HEAD'), /package-lock\.json/, 'the ignored lockfile is not in it');
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(w.repo, 'package-lock.json'), 'utf8')).version, '1.2.0', 'the lockfile on disk carries the new version');
  });

  test('no release within the wait: a stop, no afterRelease and no afterShip, and the grant still open', () => {
    const w = mkShipWorld({ never: ['v1.2.0'], hooks: noting('afterRelease', 'afterShip') });
    dirty(w);
    const { code, all } = ship(w, 'release', ['--version', '1.2.0', '--close', '5'], { env: { WORKKIT_RELEASE_TIMEOUT: '1000' } });
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.ok(ghCallsOf(w, 'release', 'view').some((c) => c[2] === 'v1.2.0'), 'the program asked for v1.2.0\'s release');
    assert.match(all, /^ship: no release v1\.2\.0 after 1000ms; check the release job: \S/m, 'the wait line');
    assert.deepStrictEqual(orderOf(w, 'afterRelease', 'afterShip'), [], 'no hook after the wait');
    assert.deepStrictEqual(heldLines(w), ['ship'], 'the grant did not end');
  });

  test('a failing afterRelease hook: the release stands, its line, exit 1, the hooks after it never run, and the grant still open', () => {
    const w = mkShipWorld({ hooks: (g) => ({ afterRelease: ['exit 3', g.note('later')], afterShip: [g.note('afterShip')] }) });
    dirty(w);
    const { code, all } = ship(w, null, ['--version', '1.2.0', '--close', '5']);
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.match(all, /^ship: v1\.2\.0 was released; an afterRelease hook failed$/m, 'the released-but line');
    assert.deepStrictEqual(orderOf(w, 'later', 'afterShip'), [], 'the hook after the failure and afterShip never ran');
    assert.deepStrictEqual(heldLines(w), ['ship'], 'the grant did not end');
  });

  test('a failing afterShip after the release: exit 1 and the grant still open; the same ship run again resumes under it, afterShip passes, and the grant ends', () => {
    const w = mkShipWorld({ hooks: (g) => ({ afterShip: [failOnce(g, 'afterShip')] }) });
    dirty(w);
    const args = ['--version', '1.2.0', '--close', '5'];
    const stopped = ship(w, null, args);
    assert.strictEqual(stopped.code, 1, `the first run stops at the failed afterShip, got: ${stopped.all}`);
    assert.deepStrictEqual(orderOf(w, 'afterShip'), ['afterShip failed'], 'afterShip ran once and failed');
    assert.deepStrictEqual(heldLines(w), ['ship'], 'the grant did not end');

    const resumed = ship(w, null, args);
    assert.strictEqual(resumed.code, 0, `the rerun exits 0, got: ${resumed.all}`);
    assert.doesNotMatch(resumed.all, /does not cover/, 'the rerun was not refused');
    assert.deepStrictEqual(orderOf(w, 'afterShip'), ['afterShip failed', 'afterShip'], 'the rerun ran afterShip, and it passed');
    assert.deepStrictEqual(heldLines(w), ['ship', `shipped ${rootOf(w)}`], 'the grant ended once the rerun ended');
  });

  test('--no-release: the release commit carries Release: none, no wait and no afterRelease, and the grant still ends', () => {
    const w = mkShipWorld({ hooks: noting('afterRelease', 'afterShip') });
    dirty(w);
    const { code, all } = ship(w, null, ['--version', '1.2.0', '--no-release', '--close', '5']);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(originSubjects(w)[0], 'chore(release): 1.2.0', 'the release commit is on main');
    assert.match(originMessage(w), /^Release: none$/m, 'it carries the Release: none trailer');
    // release-taken asks `gh release view <tag> --json tagName`; the wait asks the bare view.
    assert.deepStrictEqual(ghCallsOf(w, 'release', 'view').filter((c) => !c.includes('--json')), [], 'no release was waited for');
    assert.deepStrictEqual(orderOf(w, 'afterRelease', 'afterShip'), ['afterShip'], 'no afterRelease hook ran');
    assert.ok(heldLines(w).includes(`shipped ${rootOf(w)}`), `the grant ended, got: ${heldLines(w)}`);
  });
});

/** A CHANGELOG with a section for each of `versions`, newest first. */
const changelogOf = (versions) => `${[
  '# Changelog', '', '## [Unreleased]', '',
  ...versions.flatMap((v) => [`## [${v}] - 2026-11-01`, '', '### Fixed', '', `- [#8](../../issues/8) - A fix in ${v}.`, '']),
].join('\n')}\n`;

/** The ship lines naming an earlier version the wait waits for. */
const waitLines = (err) => err.split('\n').filter((l) => l.includes('has a release commit but no release'));

describe('ship: the release wait, as releaseAll answers it', () => {
  test('a history with no release at all waits for no earlier version', () => {
    const w = mkShipWorld({
      released: ['1.0.0', '1.1.0', '1.2.3'], files: { 'CHANGELOG.md': changelogOf(['1.2.3', '1.1.0', '1.0.0']) }, tags: ['v1.2.3'], never: ['v1.0.0', 'v1.1.0'],
    });
    const { code, seen, err } = releaseAllOf(w, '1.2.3');
    assert.strictEqual(code, 0, `0, got: ${err}`);
    assert.deepStrictEqual(waitLines(err), [], `no wait line, got: ${err}`);
    assert.deepStrictEqual(seen, ['1.2.3'], 'the hooks ran once, for v1.2.3');
  });

  test('no chore(release): 1.2.3 commit but v1.2.3 already released: the hooks run, 0', () => {
    const w = mkShipWorld({ files: { 'CHANGELOG.md': changelogOf(['1.2.3', '1.1.0']) }, tags: ['v1.2.3'] });
    const { code, seen, err } = releaseAllOf(w, '1.2.3');
    assert.strictEqual(code, 0, `0, got: ${err}`);
    assert.deepStrictEqual(seen, ['1.2.3'], 'the afterRelease hooks ran for v1.2.3');
  });

  test('gh release view failing for a reason other than not found: its line at once, 1, no hook', () => {
    const w = mkShipWorld({ released: ['1.2.3'], files: { 'CHANGELOG.md': changelogOf(['1.2.3']) }, viewFails: true });
    const { code, seen, err } = releaseAllOf(w, '1.2.3');
    assert.strictEqual(code, 1, `1, got: ${err}`);
    assert.match(err, /^ship: gh release view v1\.2\.3 failed: gh: To get started with GitHub CLI, please run: gh auth login$/m, 'the gh failure line');
    assert.strictEqual(ghCallsOf(w, 'release', 'view').length, 1, 'one release view, no wait');
    assert.deepStrictEqual(seen, [], 'no hook');
  });
});

describe('ship: the grant\'s end, as endShipGrant writes it', () => {
  // The root as the ship hands it over, git's spelling, which on Windows is not process.cwd()'s.
  const endGrant = (w) => shipCall(w.env, w.repo, 'releases.js', `({ endShipGrant }) => endShipGrant(${JSON.stringify(rootOf(w))})`);

  test('a pass holding ship gains shipped <root>; a session with no pass file gets none', () => {
    const w = mkShipWorld();
    endGrant(w);
    assert.deepStrictEqual(heldLines(w), ['ship', `shipped ${rootOf(w)}`], 'the pass holds ship and the repo\'s shipped line');
    const none = mkShipWorld({ pass: null });
    endGrant(none);
    assert.strictEqual(fs.existsSync(passFile(none)), false, 'no pass file is made');
  });

  test('a pass holding ship in a file that can be read and not written: one line saying so, and the call goes on', { skip: skipWithoutModes('a pass file that cannot be written') }, () => {
    const w = mkShipWorld();
    const unlock = lockPass(w);
    try {
      const { err } = endGrant(w);
      assert.match(err, new RegExp(`^ship: the ship's grant for ${rootOf(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} could not be ended: \\S`, 'm'), `the grant line, got: ${err}`);
      assert.deepStrictEqual(heldLines(w), ['ship'], 'the pass is as it was');
    } finally {
      unlock();
    }
  });
});

describe('ship: failures and running', () => {
  test('a failing beforeCommit: no commit is made, afterShip never runs, its line, exit 1', () => {
    const w = mkShipWorld({ hooks: (g) => ({ beforeCommit: ['exit 1'], afterShip: [g.note('afterShip')] }) });
    dirty(w);
    const before = headOf(w);
    const { code, all } = ship(w, 'commit');
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.match(all, /^ship: a beforeCommit hook failed; nothing was \S/m, 'the before-hook line');
    assert.strictEqual(headOf(w), before, 'HEAD did not move');
    assert.strictEqual(w.git('status', '--porcelain').includes('sub/note.md'), true, 'the change is still in the tree');
    assert.deepStrictEqual(orderOf(w, 'afterShip'), [], 'afterShip never ran');
  });

  test('a message the commit gate refuses (two issues on one Fixes line): preflight stops before the root test, nothing written, exit 1', () => {
    const w = mkShipWorld({ issues: { 5: passedIssue(), 6: passedIssue() } });
    // A GitHub-shaped origin, which git rewrites to the bare one: the gate steps aside in an originless repo.
    w.git('remote', 'set-url', 'origin', GITHUB_ORIGIN);
    w.git('config', `url.${w.origin}.insteadOf`, GITHUB_ORIGIN);
    dirty(w);
    const before = headOf(w);
    const { code, all } = ship(w, 'push', [], { input: 'fix: two at once\n\nFixes #5 #6\n' });
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.match(all, /^ship: the commit message is refused, so nothing was written$/m, 'the gate judged the message and refused it');
    assert.match(all, /^commit-gate: BLOCKED this commit: a closing line names more than one issue/m, 'the gate\'s own line');
    assert.deepStrictEqual(orderOf(w, 'test'), [], 'the root test never ran');
    assert.strictEqual(headOf(w), before, 'HEAD did not move');
    assert.strictEqual(originHas(w, 'main'), before, 'origin did not move');
  });

  test('preflight judges the files the commit will carry, not the index: a staged file beside an unstaged CHANGELOG entry passes, exit 0', () => {
    const w = mkShipWorld();
    w.git('remote', 'set-url', 'origin', GITHUB_ORIGIN);
    w.git('config', `url.${w.origin}.insteadOf`, GITHUB_ORIGIN);
    dirty(w);
    w.git('add', 'sub/note.md');
    w.write('CHANGELOG.md', CHANGELOG.replace('## [Unreleased]', '## [Unreleased]\n\n- (no issue) - A second line the commit carries.'));
    const { code, all } = ship(w, 'commit', ['--close', '5']);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.doesNotMatch(all, /no CHANGELOG\.md is staged/, 'the gate saw the CHANGELOG the commit stages');
    assert.match(w.git('show', '--name-only', '--format=', 'HEAD'), /^CHANGELOG\.md$/m, 'the work commit carries the CHANGELOG');
  });

  test('preflight judges what the index holds too: --add names one path, CHANGELOG.md staged before, the commit carries both, exit 0', () => {
    const w = mkShipWorld();
    w.git('remote', 'set-url', 'origin', GITHUB_ORIGIN);
    w.git('config', `url.${w.origin}.insteadOf`, GITHUB_ORIGIN);
    dirty(w);
    w.write('CHANGELOG.md', CHANGELOG.replace('## [Unreleased]', '## [Unreleased]\n\n- (no issue) - A second line the commit carries.'));
    w.git('add', 'CHANGELOG.md');
    const { code, all } = ship(w, 'commit', ['--close', '5', '--add', 'sub/note.md']);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(w.git('show', '--name-only', '--format=', 'HEAD').split('\n').filter(Boolean).sort(), ['CHANGELOG.md', 'sub/note.md'], 'the work commit carries the staged CHANGELOG and the --add path');
  });

  test('a version npm already has: preflight judges the release commit as commit-msg does, release-taken refuses it before any write, exit 1', () => {
    // 1.1.0 is out already; the check must ask for the version the release commit carries.
    const w = mkShipWorld({ publishable: true, taken: ['fixture@1.1.0', 'fixture@1.2.0'] });
    dirty(w);
    const before = headOf(w);
    const { code, all } = ship(w, 'release', ['--version', '1.2.0']);
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.match(all, /^release-taken: BLOCKED this release commit: npm already has fixture@1\.2\.0$/m, 'release-taken\'s own line, for 1.2.0');
    assert.match(all, /^ship: the release commit chore\(release\): 1\.2\.0 is refused, so nothing was written$/m, 'the refusal line');
    assert.deepStrictEqual(orderOf(w, 'test'), [], 'the root test never ran');
    assert.strictEqual(headOf(w), before, 'HEAD did not move');
    assert.strictEqual(originHas(w, 'main'), before, 'origin did not move');
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(w.repo, 'package.json'), 'utf8')).version, '1.1.0', 'package.json was not bumped');
  });

  test('a release commit git refuses after its files were written: they are put back and unstaged, exit 1, and the rerun makes it', () => {
    const w = mkShipWorld({ hooks: noting('afterShip') });
    const refuse = path.join(w.dir, 'refuse');
    fs.writeFileSync(refuse, '');
    stubToolJs(path.join(w.repo, '.git', 'hooks'), 'commit-msg', [
      "const fs = require('fs');",
      `if (fs.existsSync(${JSON.stringify(refuse)}) && fs.readFileSync(process.argv[2], 'utf8').startsWith('chore(release)')) process.exitCode = 1;`,
    ].join('\n'));
    dirty(w);
    const args = ['--version', '1.2.0'];
    const refused = ship(w, 'release', args);
    assert.strictEqual(refused.code, 1, `exit 1, got: ${refused.all}`);
    assert.match(refused.all, /^ship: package\.json and CHANGELOG\.md put back as they were before the release$/m, 'the put-back line');
    assert.strictEqual(w.git('status', '--porcelain'), '', 'the tree and the index are as the work commit left them');
    assert.strictEqual(originSubjects(w)[0], 'fix(ship): the thing the ship fixes', 'no release commit');
    assert.deepStrictEqual(orderOf(w, 'afterShip'), [], 'no afterShip');

    fs.rmSync(refuse);
    const rerun = ship(w, 'release', args);
    assert.strictEqual(rerun.code, 0, `the rerun exits 0, got: ${rerun.all}`);
    assert.deepStrictEqual(originSubjects(w).slice(0, 2), ['chore(release): 1.2.0', 'fix(ship): the thing the ship fixes'], 'the rerun made and pushed the release commit');
    assert.deepStrictEqual(orderOf(w, 'afterShip'), ['afterShip'], 'the rerun ended the ship');
  });

  test('a second ship while one runs: exit 5, naming the running pid and the log; the first goes on alone', async (t) => {
    const w = mkShipWorld({ hooks: (g) => ({ beforeCommit: [gateHook(g, 'held')] }) });
    dirty(w);
    const first = startShip(w, 'commit');
    t.after(() => first.end('SIGKILL'));
    await t.waitFor(() => assert.strictEqual(orderOf(w, 'held').length, 1, 'the first ship never reached its beforeCommit'), { timeout: SPAWN_TIMEOUT });
    const second = ship(w, 'commit', [], { input: 'docs: another\n' });
    assert.strictEqual(second.code, 5, `exit 5, got: ${second.all}`);
    const line = /^ship: a ship is already running here \(pid (\d+)\); its output is in (.+)$/m.exec(second.all);
    assert.ok(line, `the already-running line, got: ${second.all}`);
    assert.ok(Number(line[1]) > 0, `a pid, got: ${line[1]}`);
    assert.strictEqual(path.basename(line[2]), 'ship.log', `the ship's log, got: ${line[2]}`);
    openGate(w, 'held');
    const done = await first.done;
    assert.strictEqual(done.status, 0, `the first ship ends 0, got: ${first.stdout()}${first.stderr()}`);
    assert.strictEqual(storedMessage(w), MESSAGE, 'HEAD holds the first ship\'s message alone');
    assert.deepStrictEqual(fs.readdirSync(w.tmp).filter((name) => name.startsWith('workkit-ship-')), [], 'no inputs folder is left, the refused call\'s included');
  });

  test('a bad WORKKIT_RUN_END_TIMEOUT, off a terminal: the refusal line alone, exit 1, no commit and no inputs folder left', () => {
    const w = mkShipWorld();
    dirty(w);
    const before = headOf(w);
    const { code, all } = ship(w, 'commit', [], { env: { WORKKIT_RUN_END_TIMEOUT: 'abc' } });
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.match(all, /^.*WORKKIT_RUN_END_TIMEOUT must be a positive whole number of milliseconds, got abc\n$/, 'the one line');
    assert.strictEqual(headOf(w), before, 'no commit');
    assert.deepStrictEqual(fs.readdirSync(w.tmp).filter((name) => name.startsWith('workkit-ship-')), [], 'no inputs folder is left');
  });

  test('a cut-off call: the body runs on, and ship.log ends with ship: exit 0', {
    skip: IS_WINDOWS && 'Node cannot deliver TERM to a Git Bash process group on Windows',
  }, async (t) => {
    const w = mkShipWorld({ hooks: (g) => ({ beforePush: [gateHook(g, 'held')] }) });
    dirty(w);
    const call = startShip(w, 'push', [], { detached: true });
    t.after(() => call.end('SIGKILL'));
    await t.waitFor(() => assert.strictEqual(orderOf(w, 'held').length, 1, 'the ship never reached its beforePush'), { timeout: SPAWN_TIMEOUT });
    process.kill(-call.child.pid, 'SIGTERM');
    await t.waitFor(() => assert.ok(call.child.exitCode !== null || call.child.signalCode !== null, 'the call never ended'), { timeout: SPAWN_TIMEOUT });
    openGate(w, 'held');
    await t.waitFor(() => assert.ok((shipLog(w) || '').endsWith('ship: exit 0\n'), `the log never ended with the exit line, got: ${JSON.stringify(shipLog(w))}`), { timeout: SPAWN_TIMEOUT });
    assert.strictEqual(originHas(w, 'main'), headOf(w), 'the body went on to push');
  });

  test('a body killed before its exit line: no answer, exit 4 and the line naming the log', {
    skip: IS_WINDOWS && 'a Git Bash $PPID is no Windows pid Node can signal',
  }, () => {
    // The beforeShip hook's bash is the body's child, so its $PPID is the body.
    const w = mkShipWorld({ hooks: () => ({ beforeShip: ['kill -9 $PPID'] }) });
    dirty(w);
    const { code, all } = ship(w, 'commit');
    assert.strictEqual(code, 4, `exit 4, never the body's own code, got: ${all}`);
    const log = path.join(rootOf(w), '.workkit', 'logs', 'ship.log');
    assert.ok(all.includes(`ship: the ship did not finish, so there is no answer; its output is in ${log}`), `the line naming the log, got: ${JSON.stringify(all)}`);
    assert.doesNotMatch(shipLog(w), /^ship: exit /m, 'the log holds no exit line');
  });
});

describe('ship: typed at a terminal, on the list of what keeps the computer awake', { skip: NO_TERMINAL || skipWithoutKeeper() }, () => {
  /** <pids> and every process below them. */
  const treeOf = (pids) => {
    const rows = psRows('-A');
    const all = new Set(pids);
    for (const pid of all) for (const row of rows) if (row.ppid === pid) all.add(row.pid);
    return all;
  };

  /**
   * A ship world with a commit to push and a deploy script, its env on the keep-awake world's machine folder, which gets
   * its pass and its work marker. `held(stage)` types the ship, its <event> hook waiting, and answers once that hook
   * waits and the ship's hold is on the list; `left()` is each of its programs that still runs, ended with the case.
   */
  const typedWorld = (t, event = null) => {
    let call = null;
    let noted = new Set();
    // One whose terminal went away is below nobody any more, so a look goes on from those of the look before.
    const note = () => { noted = treeOf([call.pid, ...noted]); };
    const left = () => [...noted].filter(alive);
    // Ahead of the keep-awake world's own end, so a ship that a red run left asks for no new hold meanwhile.
    t.after(async () => {
      if (call === null) return;
      note();
      reap(...left());
      await call.end('SIGKILL');
    });
    const w = mkShipWorld({
      hooks: (g) => (event === null ? {} : { [event]: [gateHook(g, 'held')] }), work: ['fix(ship): a thing\n\nFixes #5'], scripts: { deploy: 'node mark.js deploy' },
    });
    const awake = awakeWorld(t);
    fs.cpSync(w.workflowHome, awake.userDir, { recursive: true });
    const { WORKKIT_USER_DIR, WORKKIT_AWAKE, WORKKIT_AWAKE_INTERVAL } = awake.env;
    const opts = { cwd: w.repo, env: { ...w.env, WORKKIT_USER_DIR, WORKKIT_AWAKE, WORKKIT_AWAKE_INTERVAL } };
    const holds = () => idsIn(awake).map((id) => recordOfHold(awake, id).what);
    const held = async (stage) => {
      call = startAtTerminal(CLI, ['ship', stage], opts);
      await t.waitFor(() => assert.strictEqual(orderOf(w, 'held').length, 1, `the body never reached its ${event}, got: ${call.output()}`), { timeout: SPAWN_TIMEOUT });
      await t.waitFor(() => assert.deepStrictEqual(holds(), [`Ship in ${path.basename(w.repo)}`], `the ship's hold is on the list, got: ${call.output()}`), { timeout: SPAWN_TIMEOUT });
      note();
      return call;
    };
    return {
      w, awake, opts, holds, held, left,
    };
  };

  test('its one hold, "Ship in <folder>", is on the list while the body runs, and off it once the ship ended', async (t) => {
    const { w, holds, held } = typedWorld(t, 'beforeShip');
    const call = await held('push');
    openGate(w, 'held');
    const { status } = await call.done;
    assert.strictEqual(status, 0, `the ship ends 0, got: ${call.output()}`);
    await t.waitFor(() => assert.deepStrictEqual(holds(), [], 'the hold left the list'), { timeout: SPAWN_TIMEOUT });
  });

  // The second has a step next that prints nothing before it starts npm.
  for (const [stage, event] of [['push', 'beforeShip'], ['deploy', 'beforeDeploy']]) {
    test(`\`workkit ship ${stage}\` whose terminal goes away while ${event} waits: it ends by itself, its code recorded, its hold and its lock gone, and the same call again ends the ship`, async (t) => {
      const {
        w, awake, opts, holds, held, left,
      } = typedWorld(t, event);
      const call = await held(stage);
      // The terminal goes with the `expect` that holds it.
      await call.end('SIGKILL');
      openGate(w, 'held');
      await t.waitFor(() => assert.deepStrictEqual(left(), [], `programs of the ship still run, log: ${shipLog(w)}`), { timeout: SPAWN_TIMEOUT });
      assert.match(shipLog(w), /^ship: exit 141$/m, 'the code of a program nobody reads any more');
      assert.deepStrictEqual(holds(), [], 'the hold left the list');
      assert.strictEqual(fs.existsSync(repoMarkerPath(awake.userDir, 'claude-ship-lock', w.repo)), false, 'the lock is gone');
      assert.deepStrictEqual(orderOf(w, 'deploy'), [], 'no deploy began');
      const again = atTerminal(CLI, ['ship', stage], opts);
      assert.strictEqual(again.status, 0, `the same call ends 0, got: ${again.stdout}`);
      assert.strictEqual(originHas(w, 'main'), headOf(w), 'the commit is pushed');
      assert.deepStrictEqual(orderOf(w, 'deploy'), stage === 'deploy' ? ['deploy'] : [], 'the deploy ran once, where it was asked for');
    });
  }

  test('an ask that fails, a plain file in the list\'s place: one line at the terminal gives the reason, and the ship runs to its end', (t) => {
    const { w, awake, opts } = typedWorld(t);
    fs.writeFileSync(awake.awake, '');
    const { status, stdout } = atTerminal(CLI, ['ship', 'push'], opts);
    assert.strictEqual(status, 0, `the ship ends 0, got: ${stdout}`);
    assert.strictEqual(originHas(w, 'main'), headOf(w), 'the commit was pushed');
    const said = stdout.split(/\r?\n/).filter((line) => /^detach: the computer may sleep during the run \(could not write the keep-awake list .+\)$/.test(line));
    // The CI watch below the ship asks for itself, and its line is the same.
    assert.strictEqual(said.length, 2, `the ship's line and the CI watch's, got: ${stdout}`);
  });
});

describe('ship: the owner\'s word', () => {
  test('a pass holding only commit: ship push is refused before any write with the word line, exit 1', () => {
    const w = mkShipWorld({ pass: ['commit'] });
    dirty(w);
    const before = headOf(w);
    const { code, all } = ship(w, 'push');
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    refusedFor(all, 'push', 'push');
    assert.strictEqual(headOf(w), before, 'HEAD did not move');
    assert.strictEqual(originHas(w, 'main'), before, 'origin did not move');
    assert.deepStrictEqual(orderOf(w, 'test'), [], 'the root test never ran');
  });

  test('a pass holding commit and push on the default branch: ship push runs; ship merge runs too, since no merge happens there', () => {
    const pushed = mkShipWorld({ pass: ['commit', 'push'] });
    dirty(pushed);
    const ran = ship(pushed, 'push');
    assert.strictEqual(ran.code, 0, `ship push exits 0, got: ${ran.all}`);
    assert.strictEqual(originHas(pushed, 'main'), headOf(pushed), 'the push landed');

    const merged = mkShipWorld({ pass: ['commit', 'push'] });
    dirty(merged);
    const passed = ship(merged, 'merge');
    assert.strictEqual(passed.code, 0, `ship merge exits 0, got: ${passed.all}`);
    assert.doesNotMatch(passed.all, /does not cover/, 'no word line');
    assert.strictEqual(originHas(merged, 'main'), headOf(merged), 'the push landed');
  });

  test('a pass holding commit and push on a branch: ship merge is refused before any write naming merge', () => {
    const w = mkShipWorld({ pass: ['commit', 'push'] });
    w.git('switch', '-q', '-c', 'issue/5-x');
    dirty(w);
    const before = headOf(w);
    const { code, all } = ship(w, 'merge');
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    refusedFor(all, 'merge', 'ship');
    assert.strictEqual(headOf(w), before, 'HEAD did not move');
    assert.strictEqual(originHas(w, 'issue/5-x'), null, 'nothing was pushed');
  });

  test('a pass holding commit and push on the default branch: ship release --version is refused before any write naming release, never merge', () => {
    const w = mkShipWorld({ pass: ['commit', 'push'] });
    dirty(w);
    const before = headOf(w);
    const { code, all } = ship(w, 'release', ['--version', '1.2.0', '--close', '5']);
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    refusedFor(all, 'release', 'ship');
    assert.doesNotMatch(all, coverLine('merge'), 'no line naming merge');
    assert.strictEqual(headOf(w), before, 'HEAD did not move');
    assert.strictEqual(originHas(w, 'main'), before, 'origin did not move');
  });

  test('case 35: the owner\'s ship alone, or ship and deploy held: ship deploy runs every stage, the deploy script between its hooks, a held deploy used along', () => {
    const hooks = noting('afterCommit', 'afterPush', 'beforeDeploy', 'afterDeploy');
    for (const pass of [['ship'], ['ship', 'deploy']]) {
      const w = mkShipWorld({ scripts: { deploy: 'node mark.js deploy' }, hooks, pass });
      dirty(w);
      const ran = ship(w, 'deploy', ['--close', '5']);
      assert.strictEqual(ran.code, 0, `${pass}: exit 0, got: ${ran.all}`);
      assertOrder(w, ['afterCommit', 'afterPush', 'beforeDeploy', 'deploy', 'afterDeploy'], `${pass}: every stage through the deploy`);
      assert.deepStrictEqual(heldLines(w), ['ship', `shipped ${rootOf(w)}`], `${pass}: the ship ended, no deploy left held`);
    }
  });

  test('a Fixes issue without agent:ok and no word: the ship is refused before any write, exit 1', () => {
    const w = mkShipWorld({ pass: [] });
    dirty(w);
    const before = headOf(w);
    const { code, all } = ship(w, null);
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.match(all, coverLine('\\w+'), 'the line naming a stage');
    assert.strictEqual(headOf(w), before, 'HEAD did not move');
    assert.strictEqual(originHas(w, 'main'), before, 'origin did not move');
  });

  test('case 41: a Fixes issue gh cannot read and no word: the commit stays uncovered, its line naming the issue and gh\'s reason in the one wording', () => {
    const w = mkShipWorld({ pass: [], issues: {} });
    dirty(w);
    const before = headOf(w);
    const { code, all } = ship(w, 'commit', ['--close', '5']);
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    // The reason is the issues read's, gh's own words last.
    assert.ok(all.includes('could not read issue #5 (') && all.includes(`${NOT_FOUND(5)}), so its agent:ok label could not be checked`), `the unread line, got: ${all}`);
    assert.strictEqual(headOf(w), before, 'HEAD did not move');
  });

  test('case 40: a commit ship commit made that the repo\'s own commit-msg refused: the rerun passes the preflight and commits on the same grant, and the next commit is refused', () => {
    const w = mkShipWorld({ pass: ['commit'] });
    w.git('config', 'core.hooksPath', path.join(KIT, 'workflow', 'githooks'));
    const refuse = path.join(w.dir, 'refuse');
    fs.writeFileSync(refuse, '');
    stubToolJs(path.join(w.repo, '.git', 'hooks'), 'commit-msg', `if (require('fs').existsSync(${JSON.stringify(refuse)})) process.exitCode = 1;`);
    dirty(w, 'README.md');
    const before = headOf(w);
    const refused = ship(w, 'commit', ['--close', '5']);
    assert.strictEqual(refused.code, 1, `the repo's own hook refused the commit, got: ${refused.all}`);
    assert.strictEqual(headOf(w), before, 'HEAD did not move');
    assert.deepStrictEqual(heldLines(w), [], `the grant was spent at the kit's commit-msg, got: ${heldLines(w)}`);
    assert.deepStrictEqual(recordLines(w).map((line) => [recordOf(line).kind, recordOf(line).line]), [['used', 'commit']], `the one record, the commit's, got: ${recordLines(w)}`);

    fs.rmSync(refuse);
    const rerun = ship(w, 'commit', ['--close', '5']);
    assert.strictEqual(rerun.code, 0, `the rerun exits 0, got: ${rerun.all}`);
    const landed = headOf(w);
    assert.notStrictEqual(landed, before, 'the rerun\'s commit landed');

    w.write('README.md', '# changed again\n');
    const next = ship(w, 'commit', ['--close', '5']);
    assert.notStrictEqual(next.code, 0, `the commit after the one that landed, got: ${next.all}`);
    assert.ok(next.all.includes('ship-guard: BLOCKED this commit') && next.all.includes(OPENS('commit')), `the guard refused it, got: ${next.all}`);
    assert.strictEqual(headOf(w), landed, 'HEAD did not move');
  });

  test('case 39: over one list of passes and every stage, the preflight and a commit\'s or a push\'s guard let through the acts the held word covers, and no other', async () => {
    const { stageCovered } = require(path.join(KIT, 'workflow', 'ship', 'preflight.js'));
    const { opening } = mods('owner-pass');
    const { shipGuardVerdict } = mods('ship-guard');
    const ROOT = '/w/repo';
    const STAGES = ['commit', 'push', 'merge', 'release', 'publish', 'deploy'];
    // Each pass, and the word that covers each stage under it, in STAGES' order.
    const table = [
      ['ship', ['ship', 'ship', 'ship', 'ship', 'ship', 'ship']],
      ['ship:no-deploy', ['ship:no-deploy', 'ship:no-deploy', 'ship:no-deploy', 'ship:no-deploy', 'ship:no-deploy', null]],
      [`ship:no-deploy\nshipped ${ROOT}`, [null, null, null, null, null, null]],
      [`ship\nshipped ${ROOT}`, [null, null, null, null, null, null]],
      [`agent:ok ${ROOT}`, ['agent:ok', 'agent:ok', 'agent:ok', 'agent:ok', 'agent:ok', null]],
      ['agent:ok /w/other', [null, null, null, null, null, null]],
      ['commit', ['commit', null, null, null, null, null]],
      ['push', [null, 'push', null, null, null, null]],
      ['deploy', [null, null, null, null, null, 'deploy']],
      ['', [null, null, null, null, null, null]],
    ];
    // The word that opens the act, the first of its line.
    const wordOf = (held, act) => opening(held, act, {
      runs: [], at: null, root: ROOT, target: null,
    })?.word.split(' ')[0] ?? null;
    const guardLets = (held, stage) => !shipGuardVerdict({
      kind: stage, held, root: ROOT, agentOk: false, runs: [], at: 'd16e57~c0ffee0',
    })?.deny;
    for (const [held, words] of table) {
      for (const [i, stage] of STAGES.entries()) {
        const label = `${stage} over ${JSON.stringify(held)}`;
        assert.strictEqual(wordOf(held, stage), words[i], `the word: ${label}`);
        assert.strictEqual(Boolean(await stageCovered(stage, held, ROOT, [])), words[i] !== null, `the preflight: ${label}`);
        if (['commit', 'push'].includes(stage)) assert.strictEqual(guardLets(held, stage), words[i] !== null, `the guard: ${label}`);
      }
    }
  });

  test('case 33: no pass lets the preflight and the guard through every stage but the deploy, which a missing pass covers no more than an empty one', async () => {
    const { stageCovered } = require(path.join(KIT, 'workflow', 'ship', 'preflight.js'));
    const { shipGuardVerdict } = mods('ship-guard');
    const ROOT = '/w/repo';
    for (const stage of ['commit', 'push', 'merge', 'release', 'publish']) {
      assert.strictEqual(Boolean(await stageCovered(stage, null, ROOT, [])), true, `the preflight: ${stage}`);
    }
    for (const kind of ['commit', 'push']) {
      const verdict = shipGuardVerdict({
        kind, held: null, root: ROOT, agentOk: false, runs: [], at: 'd16e57~c0ffee0',
      });
      assert.strictEqual(verdict, null, `the guard: ${kind}`);
    }
    assert.strictEqual(Boolean(await stageCovered('deploy', null, ROOT, [])), false, 'the preflight: deploy');
  });
});

describe('ship: agent:ok is the owner\'s ship word given in advance, never his deploy', () => {
  // A world whose every Fixes issue carries agent:ok, no word in the pass, and the kit's git hooks judging each commit and push.
  const agentOkWorld = (opts = {}) => {
    const w = mkShipWorld({ pass: [], issues: { 5: passedIssue(['agent:ok']) }, scripts: { deploy: 'node mark.js deploy' }, ...opts });
    w.git('config', 'core.hooksPath', path.join(KIT, 'workflow', 'githooks'));
    return w;
  };

  test('case 36: no word but agent:ok on every Fixes issue: ship publish runs commit through publish under the agent:ok grant its first commit opened, ended with the ship, and a bare ship or ship deploy refuses before any write, naming deploy', () => {
    const agentOkSeen = (g) => `if grep -q "^agent:ok " "${shellPath(passFile(g))}"; then ${g.note('agent-ok-open')}; fi`;
    const w = agentOkWorld({ publishable: true, hooks: (g) => ({ beforePublish: [agentOkSeen(g)] }) });
    dirty(w, 'README.md');
    const shipped = ship(w, 'publish', ['--version', '1.2.0', '--close', '5']);
    assert.strictEqual(shipped.code, 0, `ship publish exits 0, got: ${shipped.all}`);
    assert.deepStrictEqual(orderOf(w, 'agent-ok-open'), ['agent-ok-open'], 'the first commit opened the agent:ok grant, held through publish');
    assert.deepStrictEqual(heldLines(w), [], `the grant ended with the ship, got: ${heldLines(w)}`);
    assert.deepStrictEqual(originSubjects(w).slice(0, 2), ['chore(release): 1.2.0', 'fix(ship): the thing the ship fixes'], 'the work and release commits landed on origin');
    assert.deepStrictEqual(orderOf(w, 'publish', 'deploy'), ['publish fixture'], 'the publish ran, and no deploy');

    for (const stage of [null, 'deploy']) {
      const deploys = agentOkWorld({ hooks: noting('afterDeploy') });
      dirty(deploys, 'README.md');
      const before = headOf(deploys);
      const refused = ship(deploys, stage, ['--close', '5']);
      assert.strictEqual(refused.code, 1, `ship ${stage ?? '(bare)'} exits 1, got: ${refused.all}`);
      refusedFor(refused.all, 'deploy', 'deploy');
      assert.ok(refused.all.includes('`workkit ship publish`') && !refused.all.includes('ask him in chat'), `ship ${stage ?? '(bare)'}: the call agent:ok covers, got: ${refused.all}`);
      assert.deepStrictEqual([headOf(deploys), orderOf(deploys, 'deploy', 'afterDeploy')], [before, []], `ship ${stage ?? '(bare)'}: nothing committed, the deploy never ran`);
    }
  });

  test('that ship stopped after its merge and run again: it resumes at release under the same grant', () => {
    const w = agentOkWorld({
      hooks: (g) => ({
        afterMerge: [failOnce(g, 'afterMerge')],
        afterRelease: [versionSeen(g, 'afterRelease')],
      }),
    });
    w.git('switch', '-q', '-c', 'issue/5-x');
    dirty(w, 'README.md');
    const args = ['--version', '1.2.0', '--close', '5'];
    const stopped = ship(w, 'publish', args);
    assert.strictEqual(stopped.code, 1, `the first run stops at the failed afterMerge, got: ${stopped.all}`);
    assert.deepStrictEqual(orderOf(w, 'merge', 'afterMerge'), ['merge', 'afterMerge failed'], 'the merge was made, its afterMerge failed');
    assert.deepStrictEqual(orderOf(w, 'afterRelease'), [], 'no release stage ran yet');
    assert.deepStrictEqual(heldLines(w), [`agent:ok ${rootOf(w)}`], 'the agent:ok grant kept for the rerun');

    const resumed = ship(w, 'publish', args);
    assert.strictEqual(resumed.code, 0, `the rerun exits 0, got: ${resumed.all}`);
    assert.match(resumed.all, /^ship: resuming at release$/m, 'the resume line names the release stage');
    assert.strictEqual(ghCallsOf(w, 'pr', 'merge').length, 1, 'the merge was not made again');
    assert.deepStrictEqual(orderOf(w, 'afterRelease'), ['afterRelease 1.2.0 v1.2.0 v1.1.0'], 'the release stage ran once, on the rerun');
    assert.deepStrictEqual(heldLines(w), [], 'the one agent:ok grant, ended once the rerun ended');
  });
});
