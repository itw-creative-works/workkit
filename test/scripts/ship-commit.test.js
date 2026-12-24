// Tests for workflow/ship/commit.js through the ship program (`workkit ship commit`): a real
// git commit of the tree in the world's repo, the message read whole from stdin, between the
// beforeCommit and afterCommit hooks. A call refused before git moves nothing.

const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, start,
} = require('../lib/harness');
const { stubToolJs } = require('../lib/platform');
const {
  SHIP, MESSAGE, mkShipWorld, ship, orderOf, headOf, originHas, storedMessage, dirty, versionSeen, noting,
} = require('../lib/ship-world');
const { feedSlowly } = require('../lib/slow-pipe');

describe('ship commit: the commit', () => {
  test('a change in the tree and a message on stdin, run from a subfolder: HEAD holds that message exactly, exit 0', () => {
    const w = mkShipWorld();
    dirty(w);
    const before = headOf(w);
    const { code, all } = ship(w, 'commit', [], { cwd: w.sub });
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.notStrictEqual(headOf(w), before, 'a commit landed');
    assert.strictEqual(storedMessage(w), MESSAGE, 'HEAD\'s message is the text given on stdin');
    assert.strictEqual(w.git('status', '--porcelain').trim(), '', 'the whole tree was committed');
  });

  test('a repo whose .gitignore leaves .workkit/ unignored: the whole-tree commit takes the change and leaves .workkit/state out', () => {
    const w = mkShipWorld({
      files: { '.gitignore': '' },
      hooks: (g) => ({ beforeCommit: [`if [ -e .workkit/state/ship.json ]; then ${g.note('state-there')}; fi`] }),
    });
    dirty(w);
    const { code, all } = ship(w, 'commit');
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, 'state-there'), ['state-there'], 'the ship\'s progress file was on disk when the commit was made');
    const held = w.git('ls-tree', '-r', '--name-only', 'HEAD').split('\n');
    assert.ok(held.includes('sub/note.md'), `the change was committed, got: ${held.join(', ')}`);
    assert.deepStrictEqual(held.filter((f) => f.startsWith('.workkit/state/')), [], 'nothing under .workkit/state was committed');
  });

  test('a post and its picture under a folder HEAD marks linguist-documentation: the commit lands and npm test never starts; with an unmarked code file edited or moved in, npm test starts', () => {
    const post = { '_posts/a.md': '# A post\n', '_posts/a.png': 'a picture\n' };
    for (const [what, code, carried, ran] of [
      ['content alone', () => {}, [], []],
      ['a code file edited beside it', (w) => w.write('index.js', 'module.exports = 2;\n'), ['index.js'], ['test']],
      ['a code file moved in with it', (w) => w.git('mv', 'index.js', '_posts/index.js'), ['index.js', '_posts/index.js'], ['test']],
    ]) {
      const w = mkShipWorld({ files: { '.gitattributes': '_posts/** linguist-documentation\n' } });
      for (const [file, text] of Object.entries(post)) w.write(file, text);
      code(w);
      const { code: exit, all } = ship(w, 'commit');
      assert.strictEqual(exit, 0, `${what}: exit 0, got: ${all}`);
      const held = w.git('show', '--no-renames', '--name-only', '--format=', 'HEAD').split('\n').filter(Boolean);
      assert.deepStrictEqual(held.sort(), [...Object.keys(post), ...carried].sort(), `${what}: HEAD carries each change`);
      assert.deepStrictEqual(orderOf(w, 'test'), ran, `${what}: the root test's runs`);
    }
  });

  test('a message that reaches the pipe slowly: the program waits for all of it, HEAD holds it whole, and no stack shows', async (t) => {
    const w = mkShipWorld();
    dirty(w);
    // Past every system's argument limit (macOS's is 1 MiB), so the inputs cannot ride the body's argv.
    const head = `feat(ship): a long message\n\n${'A line of the body.\n'.repeat(65536)}`;
    const tail = 'The last line.\n';
    const started = start(process.execPath, [SHIP, 'commit'], { cwd: w.repo, env: w.env, stdin: 'open' });
    t.after(() => started.end('SIGKILL'));
    await feedSlowly(t, started, { head, tail, what: 'message' });
    assert.strictEqual(storedMessage(w), `${head}${tail}`, 'HEAD\'s message is the whole text given on stdin');
  });

  test('the repo\'s own pre-commit hook exiting 1: the hook ran, exit 1, HEAD unchanged, no afterCommit and no afterShip', () => {
    const w = mkShipWorld({ hooks: noting('afterCommit', 'afterShip') });
    stubToolJs(path.join(w.repo, '.git', 'hooks'), 'pre-commit',
      `require('fs').appendFileSync(${JSON.stringify(w.orderPath)}, 'pre-commit\\n');\nprocess.exitCode = 1;`);
    dirty(w);
    const before = headOf(w);
    const { code, all } = ship(w, 'commit');
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, 'pre-commit', 'afterCommit', 'afterShip'), ['pre-commit'], 'the repo\'s pre-commit ran once, and no hook after it');
    assert.strictEqual(headOf(w), before, 'HEAD did not move');
  });
});

describe('ship commit: the afterCommit hooks', () => {
  test('an afterCommit hook exiting 1 under ship push: the commit stands, nothing is pushed, its line, exit 1', () => {
    const w = mkShipWorld({ hooks: (g) => ({ afterCommit: ['exit 1'], beforePush: [g.note('beforePush')] }) });
    dirty(w);
    const before = headOf(w);
    const { code, all } = ship(w, 'push');
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.notStrictEqual(headOf(w), before, 'the commit landed');
    assert.strictEqual(storedMessage(w), MESSAGE, 'with the message given');
    assert.match(all, /^ship: .+ stands; an afterCommit hook failed$/m, 'the after-hook line');
    assert.strictEqual(originHas(w, 'main'), before, 'nothing was pushed');
    assert.deepStrictEqual(orderOf(w, 'beforePush'), [], 'the push stage never began');
  });

  test('the commit hooks see no version, tag or previous tag, an outer one dropped', () => {
    const w = mkShipWorld({
      hooks: (g) => ({ beforeCommit: [versionSeen(g, 'beforeCommit')], afterCommit: [versionSeen(g, 'afterCommit')] }),
    });
    dirty(w);
    const outer = { WORKKIT_VERSION: '9.9.9', WORKKIT_TAG: 'v9.9.9', WORKKIT_PREVIOUS_TAG: 'v9.9.8' };
    const { code, all } = ship(w, 'commit', [], { env: outer });
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, 'beforeCommit', 'afterCommit'), [
      'beforeCommit <unset> <unset> <unset>',
      'afterCommit <unset> <unset> <unset>',
    ], 'all three unset for both');
  });
});

describe('ship commit: refused before git', () => {
  test('an argument the program does not take, and a blank or no message on a dirty or a clean tree: usage, exit 2, HEAD unchanged', () => {
    const usage = /^ship: usage: workkit ship /m;
    const noMessage = /^ship: the commit message goes on stdin, as a quoted here-doc; nothing was shipped$/m;
    for (const [what, args, input, line, changed] of [
      ['-m', ['-m', 'feat: x'], MESSAGE, usage, true],
      ['a blank message', [], ' \n\n', noMessage, true],
      ['no message on a clean tree', [], '', noMessage, false],
    ]) {
      const w = mkShipWorld();
      if (changed) dirty(w);
      const before = headOf(w);
      const { code, all } = ship(w, 'commit', args, { input });
      assert.strictEqual(code, 2, `${what}: exit 2, got: ${all}`);
      assert.match(all, line, `${what}: its line`);
      assert.strictEqual(headOf(w), before, `${what}: HEAD did not move`);
    }
  });

  test('a folder outside any repo: exit 1, no stack', () => {
    const w = mkShipWorld();
    const { code, all } = ship(w, 'commit', [], { cwd: mkTmp('ship-commit-outside-') });
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.doesNotMatch(all, /^\s+at /m, `no stack, got: ${all}`);
  });
});
