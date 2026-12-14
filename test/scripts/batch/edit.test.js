// Tests for `workkit batch edit <n> [--name <words>] [--description <words>]`: batch n of the shown plan
// renamed, each field given judged by the word rule and the rest kept, its id kept, the same edit twice
// writing the same text; a refused field, a number the list lacks or a batch the catch-up dropped writes
// nothing, and no flag is the usage line. Each case runs the verb whole against the fake GitHub in ./helpers.js.

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  mkBatchWorld, ghIssue, issue, batchOf, UNLISTED, idsOn, naming, said, saysInOrder, outLines, APP,
} = require('./helpers');

const NAME = 'batch names and ids';
const DESCRIPTION = 'each batch carries a name and a uuid';
const ONE = idsOn({ batches: [batchOf('app#1', 'waiting', issue(1))] });
const SPECCED = (...numbers) => ({ [APP]: numbers.map((n) => ghIssue(n, ['status:specced'])) });

describe('workkit batch edit', () => {
  test('a plan of one batch, shown: edit 1 with a name and a description exits 0, prints the name and the description, writes both and keeps its id; run again, the same line and the same file text', () => {
    const world = mkBatchWorld({ issues: SPECCED(1), plans: { app: ONE } });
    world.show();
    const [id] = world.ids();
    const args = ['edit', '1', ...naming(NAME, DESCRIPTION)];
    const res = world.run(args);
    assert.strictEqual(res.code, 0, `edit exits 0 (${said(res)})`);
    assert.deepStrictEqual(outLines(res), [`${NAME}: ${DESCRIPTION}`], said(res));
    assert.deepStrictEqual(world.plan(), { batches: [{ ...batchOf(NAME, 'waiting', issue(1)), description: DESCRIPTION }] });
    assert.deepStrictEqual(world.ids(), [id], 'the id as it was');
    const text = world.planText();
    const again = world.run(args);
    assert.strictEqual(again.code, 0, `the second edit exits 0 (${said(again)})`);
    assert.deepStrictEqual(outLines(again), [`${NAME}: ${DESCRIPTION}`], said(again));
    assert.strictEqual(world.planText(), text, 'the file text as the first edit left it');
  });

  test('edit 1 --name two words: exit 1 saying the name gave 2 words, then nothing was changed, and the file as it was', () => {
    const world = mkBatchWorld({ issues: SPECCED(1), plans: { app: ONE } });
    world.show();
    const before = world.planText();
    const res = world.run(['edit', '1', '--name', 'two', 'words']);
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.strictEqual(saysInOrder(res.err, ['a batch name is 3 to 5 words; --name gave 2', 'nothing was changed']), true, said(res));
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });

  test('edit 1 with no flag, and edit two with a name: the usage line, exit 2, and the file as it was', () => {
    const world = mkBatchWorld({ issues: SPECCED(1), plans: { app: ONE } });
    const before = world.planText();
    for (const args of [['edit', '1'], ['edit', 'two', ...naming(NAME, DESCRIPTION)]]) {
      const res = world.run(args);
      assert.strictEqual(res.code, 2, `${args.join(' ')}: exit 2 (${said(res)})`);
      assert.ok(res.err.includes('usage: workkit batch edit <n> [--name <words>] [--description <words>]'), said(res));
    }
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });

  test('edit 7 --name batch names and ids on a list of 3 batches: exit 1 saying the list has no batch 7, then nothing was changed', () => {
    const plan = idsOn({ batches: [1, 2, 3].map((n) => batchOf(`app#${n}`, 'waiting', issue(n))) });
    const world = mkBatchWorld({ issues: SPECCED(1, 2, 3), plans: { app: plan } });
    world.show();
    const before = world.planText();
    const res = world.run(['edit', '7', '--name', ...NAME.split(' ')]);
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.strictEqual(saysInOrder(res.err, [UNLISTED(7), 'nothing was changed']), true, said(res));
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });

  test('batch 1 every issue of which closed since the show: edit 1 --name batch names and ids exits 1 saying it is no longer in the plan, then nothing was changed, and nothing is written', () => {
    const plan = idsOn({ batches: [batchOf('one', 'building', issue(1), issue(2)), batchOf('two', 'waiting', issue(3))] });
    const world = mkBatchWorld({ issues: SPECCED(1, 2, 3), plans: { app: plan } });
    world.show();
    for (const n of [1, 2]) world.closeIssue(n);
    const before = world.planText();
    const res = world.run(['edit', '1', '--name', ...NAME.split(' ')]);
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.strictEqual(saysInOrder(res.err, ['batch 1 is no longer in the plan', 'nothing was changed']), true, said(res));
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });
});
