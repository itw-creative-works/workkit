// Tests for workflow/ship/merge.js through the ship program (`workkit ship [<stage>]` off the
// default branch): the branch pushed, the pull request opened when none is, its CI waited for,
// the merge made as a merge commit with the work subject and the Fixes lines, then the local
// checkout back on the default branch; a chat holding no work folder refused before any write, a failed pull request lookup said. The fake gh keeps
// the pull requests and merges on the world's bare origin (test/lib/ship-gh-answers.js).

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const {
  mkShipWorld, ship, orderOf, assertOrder, at, headOf, originHas, originSubjects, originMessage, ghCallsOf, dirty,
  versionSeen, noting,
} = require('../lib/ship-world');
const { refusalMiss } = require('../lib/mod-fixtures.mjs');

const BRANCH = 'issue/5-x';
const SUBJECT = 'fix(ship): the thing the ship fixes';

/** That the local checkout is back on main, at the merge origin's main holds. */
const backOnMain = (w) => {
  assert.strictEqual(w.git('rev-parse', '--abbrev-ref', 'HEAD').trim(), 'main', 'the checkout is on main');
  assert.strictEqual(headOf(w), originHas(w, 'main'), 'main is pulled to origin\'s');
};

/** That origin's main ends on a merge commit carrying the work subject and its Fixes line. */
const mergedAsWork = (w) => {
  assert.strictEqual(w.git('--git-dir', w.origin, 'rev-list', '--parents', '-n', '1', 'main').trim().split(' ').length, 3, 'origin\'s main is a merge commit');
  assert.strictEqual(originSubjects(w)[0], SUBJECT, 'the merge\'s subject is the work subject exactly, no PR number added');
  assert.match(originMessage(w).split('\n').slice(1).join('\n'), /^Fixes #5$/m, 'and the Fixes line in its body');
};

describe('ship merge: the branch path', () => {
  test('bare ship --version 1.2.0 --close 5 on a work branch: the release commit rides the branch, the PR opened and its CI waited for, the merge between its hooks, the close, then the release wait', () => {
    const w = mkShipWorld({
      hooks: (g) => ({
        ...noting('beforeMerge', 'afterMerge')(g),
        afterRelease: [versionSeen(g, 'afterRelease')],
      }),
    });
    w.git('switch', '-q', '-c', BRANCH);
    dirty(w);
    const { code, all } = ship(w, null, ['--version', '1.2.0', '--close', '5']);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(originSubjects(w, BRANCH).slice(0, 2), ['chore(release): 1.2.0', SUBJECT], 'the branch holds the work commit, then the release commit');
    assert.strictEqual(ghCallsOf(w, 'pr', 'create').length, 1, 'one pull request opened');
    assertOrder(w, ['pr-create', 'beforeMerge', 'merge', 'afterMerge', 'close #5', 'afterRelease'], 'the PR, the merge between its hooks, the close, then the release');
    assert.ok(at(w, 'ci') > at(w, 'pr-create') && at(w, 'ci') < at(w, 'merge'), `the PR's CI waited for before the merge, got: ${w.order().join(' | ')}`);
    assert.ok(orderOf(w, 'close #5')[0].includes('v1.2.0'), `the close names v1.2.0, got: ${orderOf(w, 'close #5')}`);
    assert.deepStrictEqual(orderOf(w, 'afterRelease'), ['afterRelease 1.2.0 v1.2.0 v1.1.0'], 'afterRelease once, for v1.2.0');
    mergedAsWork(w);
    backOnMain(w);
  });

  test('a local ship on the default branch with --branch issue/5-x: the branch path on that new branch', () => {
    const w = mkShipWorld({ hooks: noting('beforeMerge', 'afterMerge') });
    dirty(w);
    const before = originHas(w, 'main');
    const { code, all } = ship(w, null, ['--branch', BRANCH, '--close', '5']);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.notStrictEqual(originHas(w, BRANCH), null, 'origin holds the new branch');
    const [create] = ghCallsOf(w, 'pr', 'create');
    assert.ok(create, 'a pull request was opened');
    assert.notStrictEqual(originHas(w, 'main'), before, 'origin\'s main moved by the merge alone');
    assertOrder(w, ['pr-create', 'beforeMerge', 'merge', 'afterMerge', 'close #5'], 'the PR, the merge between its hooks, then the close');
    mergedAsWork(w);
    backOnMain(w);
  });

  test('a pull request already open for the branch: no new one is opened, and that one is merged', () => {
    const w = mkShipWorld({
      prs: [{
        number: 9, url: 'https://github.com/owner/repo/pull/9', state: 'OPEN', headRefName: BRANCH, baseRefName: 'main', title: SUBJECT,
      }],
    });
    w.git('switch', '-q', '-c', BRANCH);
    dirty(w);
    const { code, all } = ship(w, null, ['--close', '5']);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(ghCallsOf(w, 'pr', 'create'), [], 'no pull request opened');
    assert.deepStrictEqual(orderOf(w, 'pr-create', 'merge'), ['merge'], 'the open one merged');
    mergedAsWork(w);
  });
});

describe('ship merge: a chat holding no work folder', () => {
  test('a ship on a work branch: refused in preflight with the work-guard\'s line for this pr create, exit 1, nothing committed, pushed or opened', () => {
    const w = mkShipWorld({ held: false });
    w.git('switch', '-q', '-c', BRANCH);
    dirty(w);
    const head = headOf(w);
    const { code, all } = ship(w, null, ['--close', '5']);
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.strictEqual(refusalMiss(all, 'this pr create'), null);
    assert.strictEqual(headOf(w), head, 'no commit made');
    assert.strictEqual(originHas(w, BRANCH), null, 'the branch never pushed');
    assert.deepStrictEqual(ghCallsOf(w, 'pr', 'create'), [], 'no pull request opened');
  });

  test('a ship on a work branch whose pull request is already open, which opens none: not refused, that one merged', () => {
    const w = mkShipWorld({
      held: false,
      prs: [{
        number: 9, url: 'https://github.com/owner/repo/pull/9', state: 'OPEN', headRefName: BRANCH, baseRefName: 'main', title: SUBJECT,
      }],
    });
    w.git('switch', '-q', '-c', BRANCH);
    dirty(w);
    const { code, all } = ship(w, null, ['--close', '5']);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(ghCallsOf(w, 'pr', 'create'), [], 'no pull request opened');
    assert.deepStrictEqual(orderOf(w, 'pr-create', 'merge'), ['merge'], 'the open one merged');
    mergedAsWork(w);
  });

  test('a ship on a work branch whose pull request list fails: gh\'s failure said, still refused, exit 1, nothing committed, pushed or opened', () => {
    const w = mkShipWorld({ held: false, prListFails: true });
    w.git('switch', '-q', '-c', BRANCH);
    dirty(w);
    const head = headOf(w);
    const { code, all } = ship(w, null, ['--close', '5']);
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.match(all, /gh pr list --head issue\/5-x failed: HTTP 401: Bad credentials/, 'the failed lookup is said');
    assert.strictEqual(refusalMiss(all, 'this pr create'), null);
    assert.strictEqual(headOf(w), head, 'no commit made');
    assert.strictEqual(originHas(w, BRANCH), null, 'the branch never pushed');
    assert.deepStrictEqual(ghCallsOf(w, 'pr', 'create'), [], 'no pull request opened');
  });

  test('a ship on the default branch, which opens no pull request: not refused, the work pushed', () => {
    const w = mkShipWorld({ held: false });
    dirty(w);
    const { code, all } = ship(w, 'push');
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(originHas(w, 'main'), headOf(w), 'origin\'s main holds the work');
  });
});
