// Tests for workflow/ship/ship.js (`workkit ship [<stage>]`), the whole ship as one program,
// on the default branch: each stage up to the one named, every stage's hooks where its work
// happens, the release wait, the owner's word, the preflight, and the detached body. Each case
// runs the program in its own world (test/lib/ship-world.js), reading back the order file the
// hooks, the root test and the fake gh append to, the bare origin, and the session's ship pass.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, SPAWN_TIMEOUT,
} = require('../lib/harness');
const {
  IS_WINDOWS, shellPath, skipWithoutModes, stubToolJs,
} = require('../lib/platform');
const {
  KIT, CHANGELOG, MESSAGE, mkShipWorld, ship, startShip, shipCall, releaseAllOf, orderOf, assertOrder, at, headOf, originHas, originSubjects,
  originMessage, storedMessage, ghCallsOf, dirty, shipLog, progressOf, gateHook, openGate, failOnce, versionSeen, noting,
  rootOf, passedIssue,
} = require('../lib/ship-world');
const { heldLines, passFile, lockPass } = require('../lib/ship-pass');

// A hook noting `<name> <HEAD's sha>`, so a case sees which commit it ran around.
const atHead = (w, name) => w.note(`"${name} $(git rev-parse HEAD)"`);

// A hook noting `<name> <the version package.json holds on disk>`.
const diskVersion = (w, name) => w.note(`"${name} $(node -p "require('./package.json').version")"`);

// A beforePublish hook noting whether the session's grant had ended by then.
const grantSeen = (w) => `if grep -q "^shipped " "${shellPath(passFile(w))}"; then ${w.note('grant-ended')}; else ${w.note('grant-open')}; fi`;

// The origin a ship world takes when a case needs the repo to read as a GitHub one.
const GITHUB_ORIGIN = 'https://github.com/owner/repo.git';

// The word line the program refuses an uncovered stage with.
const wordLine = (stage, word) => new RegExp(`^ship: the owner's word does not cover ${stage}: say ${word}$`, 'm');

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
    assert.strictEqual(progressOf(w), null, 'ship.json is gone once the run ends at its stage');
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
    assert.match(refused.all, /^ship: package\.json, CHANGELOG\.md put back as they were before the release$/m, 'the put-back line');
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

describe('ship: the owner\'s word', () => {
  test('a pass holding only commit: ship push is refused before any write with the word line, exit 1', () => {
    const w = mkShipWorld({ pass: ['commit'] });
    dirty(w);
    const before = headOf(w);
    const { code, all } = ship(w, 'push');
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.match(all, wordLine('push', '(push|ship)'), 'the word line naming push');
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
    assert.match(all, wordLine('merge', 'ship'), 'the word line naming merge');
    assert.strictEqual(headOf(w), before, 'HEAD did not move');
    assert.strictEqual(originHas(w, 'issue/5-x'), null, 'nothing was pushed');
  });

  test('a pass holding commit and push on the default branch: ship release --version is refused before any write naming release, never merge', () => {
    const w = mkShipWorld({ pass: ['commit', 'push'] });
    dirty(w);
    const before = headOf(w);
    const { code, all } = ship(w, 'release', ['--version', '1.2.0', '--close', '5']);
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.match(all, wordLine('release', 'ship'), 'the word line naming release');
    assert.doesNotMatch(all, wordLine('merge', 'ship'), 'no word line naming merge');
    assert.strictEqual(headOf(w), before, 'HEAD did not move');
    assert.strictEqual(originHas(w, 'main'), before, 'origin did not move');
  });

  test('a pass holding ship: ship deploy runs every stage, the deploy script between beforeDeploy and afterDeploy, exit 0', () => {
    const w = mkShipWorld({ scripts: { deploy: 'node mark.js deploy' }, hooks: noting('afterCommit', 'afterPush', 'beforeDeploy', 'afterDeploy') });
    dirty(w);
    const { code, all } = ship(w, 'deploy', ['--close', '5']);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assertOrder(w, ['afterCommit', 'afterPush', 'beforeDeploy', 'deploy', 'afterDeploy'], 'every stage through the deploy');
  });

  test('a Fixes issue without agent:ok and no word: the ship is refused before any write, exit 1', () => {
    const w = mkShipWorld({ pass: [] });
    dirty(w);
    const before = headOf(w);
    const { code, all } = ship(w, null);
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.match(all, wordLine('\\w+', '\\w+'), 'the word line');
    assert.strictEqual(headOf(w), before, 'HEAD did not move');
    assert.strictEqual(originHas(w, 'main'), before, 'origin did not move');
  });
});

describe('ship: agent:ok covers the whole ship', () => {
  // A world whose every Fixes issue carries agent:ok, no word in the pass, and the kit's git hooks judging each commit and push.
  const agentOkWorld = (opts = {}) => {
    const w = mkShipWorld({ pass: [], issues: { 5: passedIssue(['agent:ok']) }, scripts: { deploy: 'node mark.js deploy' }, ...opts });
    w.git('config', 'core.hooksPath', path.join(KIT, 'workflow', 'githooks'));
    return w;
  };

  test('no word but agent:ok on every Fixes issue: ship deploy runs every stage under the ship grant its first commit opened', () => {
    const w = agentOkWorld({ hooks: noting('afterCommit', 'afterPush', 'afterDeploy') });
    dirty(w, 'README.md');
    const { code, all } = ship(w, 'deploy', ['--close', '5']);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(heldLines(w)[0], 'ship', `the first commit opened the ship grant, got: ${heldLines(w)}`);
    assertOrder(w, ['afterCommit', 'afterPush', 'deploy', 'afterDeploy'], 'every stage ran through the deploy');
    assert.strictEqual(originHas(w, 'main'), headOf(w), 'the push landed');
  });

  test('that ship stopped after its merge and run again: it resumes at release under the same grant', () => {
    const w = agentOkWorld({
      hooks: (g) => ({
        afterMerge: [failOnce(g, 'afterMerge')],
        afterRelease: [versionSeen(g, 'afterRelease')],
        afterDeploy: [g.note('afterDeploy')],
      }),
    });
    w.git('switch', '-q', '-c', 'issue/5-x');
    dirty(w, 'README.md');
    const args = ['--version', '1.2.0', '--close', '5'];
    const stopped = ship(w, 'deploy', args);
    assert.strictEqual(stopped.code, 1, `the first run stops at the failed afterMerge, got: ${stopped.all}`);
    assert.deepStrictEqual(orderOf(w, 'merge', 'afterMerge'), ['merge', 'afterMerge failed'], 'the merge was made, its afterMerge failed');
    assert.deepStrictEqual(orderOf(w, 'afterRelease'), [], 'no release stage ran yet');

    const resumed = ship(w, 'deploy', args);
    assert.strictEqual(resumed.code, 0, `the rerun exits 0, got: ${resumed.all}`);
    assert.match(resumed.all, /^ship: resuming at release$/m, 'the resume line names the release stage');
    assert.strictEqual(ghCallsOf(w, 'pr', 'merge').length, 1, 'the merge was not made again');
    assert.deepStrictEqual(orderOf(w, 'afterRelease'), ['afterRelease 1.2.0 v1.2.0 v1.1.0'], 'the release stage ran once, on the rerun');
    assert.deepStrictEqual(orderOf(w, 'afterDeploy'), ['afterDeploy'], 'the ship went on through the deploy');
    assert.deepStrictEqual(heldLines(w), ['ship', `shipped ${rootOf(w)}`], 'the one ship grant, ended once the rerun ended');
  });
});
