// Tests for workflow/ship/push.js through the ship program (`workkit ship push`): a real git
// push of the current branch to the world's bare origin, under the same name, its upstream set
// when it has none, between the beforePush and afterPush hooks. A push git refuses stops the
// ship; a call refused before git moves nothing.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { shellPath } = require('../lib/platform');
const {
  mkShipWorld, ship, orderOf, headOf, originHas, ghCallsOf, dirty, versionSeen, noting,
} = require('../lib/ship-world');

// Every ref the bare origin holds, one `<ref> <sha>` line each.
const originRefs = (w) => w.git('--git-dir', w.origin, 'for-each-ref', '--format=%(refname) %(objectname)');

describe('ship push: the push', () => {
  test('a new branch with no upstream: origin has it at HEAD, its upstream is origin/<branch>, and no pull request opens', () => {
    const w = mkShipWorld();
    w.git('switch', '-q', '-c', 'topic');
    dirty(w);
    const { code, all } = ship(w, 'push');
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(originHas(w, 'topic'), headOf(w), 'origin\'s topic is HEAD');
    assert.strictEqual(w.git('rev-parse', '--abbrev-ref', 'topic@{upstream}').trim(), 'origin/topic', 'topic tracks origin/topic');
    assert.deepStrictEqual(ghCallsOf(w, 'pr', 'create'), [], 'no pull request at the push stage');
  });

  test('origin\'s branch ahead with a commit HEAD lacks: git\'s refusal shows, exit 1, origin unchanged, no afterPush and no close', () => {
    const w = mkShipWorld({ hooks: noting('afterPush') });
    // Another clone pushes first, so origin's main holds a commit this repo has never seen.
    const other = path.join(w.dir, 'other');
    w.git('clone', '-q', '-b', 'main', w.origin, other);
    w.git('-C', other, 'config', 'user.email', 'other@example.com');
    w.git('-C', other, 'config', 'user.name', 'Other');
    fs.writeFileSync(path.join(other, 'theirs.md'), '# theirs\n');
    w.git('-C', other, 'add', 'theirs.md');
    w.git('-C', other, 'commit', '-q', '-m', 'docs: add theirs.md');
    w.git('-C', other, 'push', '-q', 'origin', 'main');
    dirty(w);
    const before = originRefs(w);
    const { code, all } = ship(w, 'push', ['--close', '5']);
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.strictEqual(all.includes('[rejected]'), true, `git's refusal passes through, got: ${all}`);
    assert.strictEqual(originRefs(w), before, 'origin did not move');
    assert.deepStrictEqual(orderOf(w, 'afterPush', 'close'), [], 'no afterPush and no close');
  });

  test('no message on a dirty tree: the commit already made is pushed, the change stays uncommitted, no commit hook, exit 0', () => {
    const w = mkShipWorld({ hooks: noting('beforeCommit', 'afterCommit', 'afterPush') });
    w.write('made.md', '# made\n');
    w.git('add', 'made.md');
    w.git('commit', '-q', '-m', 'docs: made by hand');
    dirty(w);
    const made = headOf(w);
    const { code, all } = ship(w, 'push', [], { input: '' });
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(headOf(w), made, 'nothing new was committed');
    assert.strictEqual(originHas(w, 'main'), made, 'the commit already made was pushed');
    assert.strictEqual(w.git('status', '--porcelain'), '?? sub/note.md\n', 'the change is still in the tree, uncommitted');
    assert.deepStrictEqual(orderOf(w, 'beforeCommit', 'afterCommit', 'afterPush'), ['afterPush'], 'no commit hook ran; the push\'s did');
  });
});

describe('ship push: the push hooks', () => {
  test('a push that lands: afterPush runs once, after origin holds HEAD', () => {
    const w = mkShipWorld({ hooks: (g) => ({ afterPush: [`git --git-dir "${shellPath(g.origin)}" rev-parse main >> "${shellPath(g.orderPath)}"`] }) });
    dirty(w);
    const { code, all } = ship(w, 'push');
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, headOf(w)), [headOf(w)], 'the hook ran once, and origin\'s main was HEAD by then');
  });

  test('the push hooks see no version, tag or previous tag, an outer one dropped', () => {
    const w = mkShipWorld({ hooks: (g) => ({ beforePush: [versionSeen(g, 'beforePush')], afterPush: [versionSeen(g, 'afterPush')] }) });
    dirty(w);
    const outer = { WORKKIT_VERSION: '9.9.9', WORKKIT_TAG: 'v9.9.9', WORKKIT_PREVIOUS_TAG: 'v9.9.8' };
    const { code, all } = ship(w, 'push', [], { env: outer });
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, 'beforePush', 'afterPush'), [
      'beforePush <unset> <unset> <unset>',
      'afterPush <unset> <unset> <unset>',
    ], 'all three unset for both');
  });
});

describe('ship push: refused', () => {
  test('a detached HEAD: exit 1, origin unchanged', () => {
    const w = mkShipWorld();
    w.git('switch', '-q', '--detach');
    dirty(w);
    const before = originRefs(w);
    const { code, all } = ship(w, 'push');
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.match(all, /^ship: HEAD is on no branch, so nothing was (shipped|pushed)$/m, 'the program reached the branch check');
    assert.strictEqual(originRefs(w), before, 'origin did not move');
  });

  test('an orphan branch with no commit, --add naming a path with no change: nothing to commit, exit 1, origin unchanged', () => {
    const w = mkShipWorld();
    const settings = fs.readFileSync(path.join(w.repo, '.workkit', 'settings.json'), 'utf8');
    w.git('switch', '-q', '--orphan', 'fresh');
    w.write('.workkit/settings.json', settings);
    const before = originRefs(w);
    const { code, all } = ship(w, 'push', ['--add', 'nope.txt']);
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.match(all, /^ship: HEAD has no commit, so nothing was pushed$/m, 'the push stage names the missing commit');
    assert.strictEqual(originRefs(w), before, 'origin did not move');
  });

  test('a repo whose origin remote was removed: git push fails loudly, exit 1, nothing reported pushed', () => {
    const w = mkShipWorld();
    w.git('remote', 'remove', 'origin');
    // GitHub's default branch answer, standing in for gh with GH_REPO set.
    w.git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
    dirty(w);
    const { code, all } = ship(w, 'push');
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.match(all, /^ship: git push .*, so main was not pushed$/m, 'the push ran and its failure shows');
    assert.doesNotMatch(all, /^ship: pushed /m, 'nothing reported as pushed');
  });

  test('--force: usage, exit 2, nothing committed or pushed', () => {
    const w = mkShipWorld();
    dirty(w);
    const before = headOf(w);
    const { code, all } = ship(w, 'push', ['--force']);
    assert.strictEqual(code, 2, `exit 2, got: ${all}`);
    assert.match(all, /^ship: usage: workkit ship /m, 'the usage line');
    assert.strictEqual(headOf(w), before, 'HEAD did not move');
    assert.strictEqual(originHas(w, 'main'), before, 'origin did not move');
  });
});
