// Tests for workflow/ship/push.js (`workkit ship push`): a real `git push` of the
// current branch to the fixture repo's bare `origin`, under the same name, its
// upstream set when it has none, the sha pushed said last. A branch `origin`
// already holds is one line and no push; a call refused before git moves nothing.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp,
} = require('../lib/harness');
const { stubToolJs } = require('../lib/platform');
const {
  mkShipRepo, runShip, lines, OPT_OUTS,
} = require('../lib/ship-world');

const headOf = (g) => g.git('rev-parse', 'HEAD').trim();

// Every ref the bare origin holds, one `<ref> <sha>` line each.
const originRefs = (g) => g.git('--git-dir', g.origin, 'for-each-ref', '--format=%(refname) %(objectname)');

// The sha `branch` names on the bare origin, null while it has none.
const originHas = (g, branch) => {
  const line = originRefs(g).split('\n').find((l) => l.startsWith(`refs/heads/${branch} `));
  return line ? line.split(' ')[1] : null;
};

/** A commit of `rel` made outside the verb, so the branch holds one its origin lacks. */
const commitFile = (g, rel) => {
  g.write(rel, `# ${rel}\n`);
  g.git('add', rel);
  g.git('commit', '-q', '-m', `docs: add ${rel}`);
};

/** A ship world whose `origin` is a bare repo holding its `main`, with no upstream set. */
const mkPushRepo = (step = () => {}) => {
  const g = mkShipRepo();
  step(g);
  const origin = path.join(g.dir, 'origin.git');
  g.git('init', '-q', '--bare', origin);
  g.git('remote', 'set-url', 'origin', origin);
  g.git('push', '-q', 'origin', 'main');
  return { ...g, origin };
};

describe('ship push: the push', () => {
  test('a branch with one commit its origin lacks: origin\'s branch is HEAD, the last line names it, exit 0', () => {
    const g = mkPushRepo();
    commitFile(g, 'one.md');
    const { code, out, err } = runShip(g, 'push');
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    const head = headOf(g);
    assert.strictEqual(originHas(g, 'main'), head, 'origin\'s main is HEAD');
    assert.strictEqual(lines(err).pop(), `ship-push: pushed ${head} to origin/main`, `the last line names the sha pushed, got: ${err}`);
  });

  test('a new branch with no upstream: origin has it and its upstream is origin/<branch>', () => {
    const g = mkPushRepo();
    g.git('switch', '-q', '-c', 'topic');
    commitFile(g, 'topic.md');
    const { code, out, err } = runShip(g, 'push');
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.strictEqual(originHas(g, 'topic'), headOf(g), 'origin\'s topic is HEAD');
    assert.strictEqual(g.git('rev-parse', '--abbrev-ref', 'topic@{upstream}').trim(), 'origin/topic', 'topic tracks origin/topic');
  });

  test('origin already holding HEAD: the nothing-to-push line, exit 0, and the repo\'s own pre-push never ran', () => {
    const g = mkPushRepo();
    const ran = path.join(g.dir, 'pre-push-ran');
    stubToolJs(path.join(g.repo, '.git', 'hooks'), 'pre-push', `require('fs').appendFileSync(${JSON.stringify(ran)}, 'ran\\n');`);
    const { code, out, err } = runShip(g, 'push');
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.strictEqual(lines(err).includes(`ship-push: nothing to push: origin/main already holds ${headOf(g)}`), true, `the nothing-to-push line, got: ${err}`);
    assert.strictEqual(fs.existsSync(ran), false, 'no push ran, so the repo\'s pre-push did not');
  });

  test('origin\'s branch ahead with a commit HEAD lacks: git\'s refusal, then the not-pushed line, exit 1, origin unchanged', () => {
    const g = mkPushRepo();
    // Another clone pushes first, so origin's main holds a commit this repo has never seen.
    const other = path.join(g.dir, 'other');
    g.git('clone', '-q', '-b', 'main', g.origin, other);
    g.git('-C', other, 'config', 'user.email', 'other@example.com');
    g.git('-C', other, 'config', 'user.name', 'Other');
    fs.writeFileSync(path.join(other, 'theirs.md'), '# theirs\n');
    g.git('-C', other, 'add', 'theirs.md');
    g.git('-C', other, 'commit', '-q', '-m', 'docs: add theirs.md');
    g.git('-C', other, 'push', '-q', 'origin', 'main');
    commitFile(g, 'mine.md');
    const before = originRefs(g);
    const { code, out, err } = runShip(g, 'push');
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(err.includes('[rejected]'), true, `git's refusal passes through, got: ${err}`);
    assert.strictEqual(lines(err).includes('ship-push: git push exited 1, so main was not pushed'), true, `the not-pushed line, got: ${err}`);
    assert.strictEqual(originRefs(g), before, 'origin did not move');
  });
});

describe('ship push: refused before git', () => {
  test('a detached HEAD: the no-branch line, exit 1, origin unchanged', () => {
    const g = mkPushRepo();
    g.git('switch', '-q', '--detach');
    commitFile(g, 'loose.md');
    const before = originRefs(g);
    const { code, out, err } = runShip(g, 'push');
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(lines(err).includes('ship-push: HEAD is on no branch, so nothing was pushed'), true, `the no-branch line, got: ${err}`);
    assert.strictEqual(originRefs(g), before, 'origin did not move');
  });

  test('--force: the usage line, exit 2, no push run', () => {
    const g = mkPushRepo();
    commitFile(g, 'one.md');
    const before = originRefs(g);
    const { code, out, err } = runShip(g, 'push', ['--force']);
    assert.strictEqual(code, 2, `exit 2, got: ${out}${err}`);
    assert.strictEqual(lines(err).some((l) => l.endsWith('usage: workkit ship push')), true, `the usage line, got: ${err}`);
    assert.strictEqual(originRefs(g), before, 'origin did not move');
  });

  test('a folder outside any repo: the not-a-repo line, exit 1', () => {
    const g = mkShipRepo();
    const outside = mkTmp('ship-push-outside-');
    const { code, out, err } = runShip(g, 'push', [], { cwd: outside });
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(lines(err).includes(`ship-push: ${outside} is not inside a git repo, so nothing was pushed`), true, `the not-a-repo line, got: ${err}`);
  });

  test('a repo with no settings file, and one saying enabled false, a commit origin lacks: the not-participating line naming workkit enable, exit 1, origin unchanged', () => {
    for (const [name, optOut] of OPT_OUTS) {
      const g = mkPushRepo(optOut);
      commitFile(g, 'one.md');
      const root = g.git('rev-parse', '--show-toplevel').trim();
      const before = originRefs(g);
      const { code, out, err } = runShip(g, 'push');
      assert.strictEqual(code, 1, `${name}: exit 1, got: ${out}${err}`);
      assert.deepStrictEqual(lines(err), [`ship-push: ${root} is not a participating repo, so nothing was pushed; \`workkit enable\` joins it`], `${name}: the one not-participating line, got: ${err}`);
      assert.strictEqual(originRefs(g), before, `${name}: origin did not move`);
    }
  });
});
