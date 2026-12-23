// Tests for `workkit batch remove` and `show` (each description under its row, an id for each batch
// written), the catch-up from GitHub every
// call makes first (an issue leaving at backlog, blocked or with no status label,
// each batch's status set from the answers: complete when GitHub has every issue at
// qa or later, building when one is at building, back to building when a complete
// batch has one at specced or building; the plan ordered), and which plan a call uses: the work
// folder the session holds, else the folder's repo's only one. Each case runs the verb
// whole against the fake GitHub in ./helpers.js.

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  mkBatchWorld, shownWorld, ghIssue, issue, batchOf, naming, said, outLines, UUID_V4, UNREAD, UNREAD_LIST, remedyOf, APP, LIB, SESSION,
} = require('./helpers');

const NAME = 'batch names and ids';
const DESCRIPTION = 'each batch carries a name and a uuid';

describe('workkit batch remove', () => {
  const ISSUES = { [APP]: [ghIssue(12, ['status:specced']), ghIssue(13, ['status:specced']), ghIssue(14, ['status:specced'])] };

  test('remove takes the issues out, and a batch left empty goes with them', () => {
    const world = mkBatchWorld({
      issues: ISSUES,
      plans: { app: { batches: [batchOf('one', 'waiting', issue(12), issue(13)), batchOf('two', 'waiting', issue(14))] } },
    });
    const res = world.run(['remove', '13', '14']);
    assert.strictEqual(res.code, 0, `remove exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan(), { batches: [batchOf('one', 'waiting', issue(12))] });
  });

  test('an issue the plan lacks: exit 0, it says so, and the held issue beside it is removed; a second run changes nothing', () => {
    const world = mkBatchWorld({
      issues: ISSUES,
      plans: { app: { batches: [batchOf('one', 'waiting', issue(12), issue(13))] } },
    });
    const res = world.run(['remove', '13', '99']);
    assert.strictEqual(res.code, 0, `remove exits 0 (${said(res)})`);
    assert.ok(`${res.out}${res.err}`.includes('batch: app#99 is not in the plan'), said(res));
    assert.deepStrictEqual(world.plan(), { batches: [batchOf('one', 'waiting', issue(12))] });
    const again = world.run(['remove', '13', '99']);
    assert.strictEqual(again.code, 0, `the second run exits 0 (${said(again)})`);
    assert.ok(`${again.out}${again.err}`.includes('batch: app#13 is not in the plan'), said(again));
    assert.deepStrictEqual(world.plan(), { batches: [batchOf('one', 'waiting', issue(12))] }, 'the plan as the first run left it');
  });
});

describe('workkit batch show', () => {
  test('a complete batch and a waiting one: one line per batch, its number, name, [<status>] and each issue\'s stage as GitHub answered, ? for one not read; then **[harness • Batch 2/2 • second • `waiting`]**, led by the work folder\'s name', () => {
    const world = mkBatchWorld({
      issues: {
        [APP]: [ghIssue(1, ['status:complete'], 'closed'), ghIssue(2, ['status:qa']), ghIssue(4, ['status:specced'])],
        [LIB]: [ghIssue(5, ['status:inbox'])],
      },
      plans: {
        app: {
          batches: [
            batchOf('first', 'complete', issue(1), issue(2)),
            batchOf('second', 'waiting', issue(3), issue(4), issue(5, LIB)),
          ],
        },
      },
    });
    const res = world.run(['show']);
    assert.strictEqual(res.code, 0, `show exits 0 (${said(res)})`);
    assert.deepStrictEqual(outLines(res), [
      '1 first [complete]: app#1 closed, app#2 qa',
      '2 second [waiting]: app#3 ?, app#4 specced, lib#5 inbox',
      '**[harness • Batch 2/2 • second • `waiting`]**',
    ]);
    assert.ok(res.err.includes(UNREAD('app#3')), 'the unread issue named');
  });

  test('a file left with waiting a ahead of building b, and no status changed: show writes b, a, rows them in that order, and the last line is **[harness • Batch 1/2 • b • `building`]**', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:specced']), ghIssue(2, ['status:specced'])] },
      plans: { app: { batches: [batchOf('a', 'waiting', issue(1)), batchOf('b', 'building', issue(2))] } },
    });
    const res = world.run(['show']);
    assert.strictEqual(res.code, 0, `show exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan(), { batches: [batchOf('b', 'building', issue(2)), batchOf('a', 'waiting', issue(1))] });
    assert.deepStrictEqual(outLines(res), ['1 b [building]: app#2 specced', '2 a [waiting]: app#1 specced', '**[harness • Batch 1/2 • b • `building`]**']);
  });

  test('batch 1 batch names and ids, described and building, and batch 2 gates with no description: batch 1\'s row, its description indented two spaces, batch 2\'s row with no line under it, then the line', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:building']), ghIssue(2, ['status:specced'])] },
      plans: { app: { batches: [{ ...batchOf(NAME, 'building', issue(1)), description: DESCRIPTION }, batchOf('gates', 'waiting', issue(2))] } },
    });
    const res = world.run(['show']);
    assert.strictEqual(res.code, 0, `show exits 0 (${said(res)})`);
    assert.deepStrictEqual(res.out.split('\n').filter((l) => l.trim() !== '').map((l) => l.trimEnd()), [
      `1 ${NAME} [building]: app#1 building`,
      `  ${DESCRIPTION}`,
      '2 gates [waiting]: app#2 specced',
      `**[harness • Batch 1/2 • ${NAME} • \`building\`]**`,
    ]);
  });

  test('a plan file of two batches with no ids: show gives each a different version 4 uuid, and a second show leaves the file\'s text as it was', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:specced']), ghIssue(2, ['status:specced'])] },
      plans: { app: { batches: [batchOf('a', 'waiting', issue(1)), batchOf('b', 'waiting', issue(2))] } },
    });
    const res = world.run(['show']);
    assert.strictEqual(res.code, 0, `show exits 0 (${said(res)})`);
    const ids = world.ids();
    for (const id of ids) assert.match(id, UUID_V4);
    assert.strictEqual(new Set(ids).size, 2, `two different ids, got: ${ids}`);
    const text = world.planText();
    const again = world.run(['show']);
    assert.strictEqual(again.code, 0, `the second show exits 0 (${said(again)})`);
    assert.strictEqual(world.planText(), text, 'the file text as the first show left it');
  });

  test('an empty plan prints batch: no plan', () => {
    const world = mkBatchWorld();
    const res = world.run(['show']);
    assert.strictEqual(res.code, 0, `show exits 0 (${said(res)})`);
    assert.strictEqual(res.out.includes('batch: no plan'), true, `got: ${said(res)}`);
  });
});

describe('workkit batch: the catch-up every call makes first', () => {
  // GitHub has moved every issue of the plan: one to qa, one closed, one blocked, one claimed.
  const BEHIND = { batches: [batchOf('one', 'waiting', issue(12), issue(13), issue(14), issue(15))] };
  const NOW = {
    [APP]: [
      ghIssue(12, ['status:qa']), ghIssue(13, ['status:complete'], 'closed'), ghIssue(14, ['status:blocked']),
      ghIssue(15, ['status:building', 'agent:claimed']), ghIssue(16, ['status:specced']),
    ],
  };

  test('show and add each take out the issue GitHub has at blocked first, and set the batch building while one issue is at building', () => {
    const added = { ...batchOf(NAME, 'waiting', issue(16)), description: DESCRIPTION };
    for (const [args, behindIt] of [[['show'], []], [['add', '16', '--new', ...naming(NAME, DESCRIPTION)], [added]]]) {
      const world = mkBatchWorld({ issues: NOW, plans: { app: BEHIND } });
      const res = world.run(args);
      assert.strictEqual(res.code, 0, `${args.join(' ')} exits 0 (${said(res)})`);
      assert.deepStrictEqual(world.plan(), { batches: [batchOf('one', 'building', issue(12), issue(13), issue(15)), ...behindIt] }, args.join(' '));
    }
  });

  test('three batches and GitHub showing every issue of batch 1 at status:qa: show sets batch 1 complete and reads **[harness • Batch 2/3 • b • `building`]**', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:qa']), ghIssue(2, ['status:qa']), ghIssue(3, ['status:building']), ghIssue(4, ['status:specced'])] },
      plans: { app: { batches: [batchOf('a', 'building', issue(1), issue(2)), batchOf('b', 'waiting', issue(3)), batchOf('c', 'waiting', issue(4))] } },
    });
    const res = world.run(['show']);
    assert.strictEqual(res.code, 0, `show exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan(), { batches: [batchOf('a', 'complete', issue(1), issue(2)), batchOf('b', 'building', issue(3)), batchOf('c', 'waiting', issue(4))] });
    assert.strictEqual(outLines(res).at(-1), '**[harness • Batch 2/3 • b • `building`]**');
  });

  test('a complete batch, one issue of which goes back to status:building: show sets it building and reads its line, and an add --batch 1 with no show between puts the issue in it', () => {
    const DONE = { batches: [batchOf('one', 'complete', issue(12), issue(13)), batchOf('two', 'waiting', issue(14))] };
    const ISSUES = { [APP]: [ghIssue(12, ['status:qa']), ghIssue(13, ['status:qa']), ghIssue(14, ['status:specced']), ghIssue(16, ['status:specced'])] };
    const reopened = () => {
      const world = shownWorld({ issues: ISSUES, plans: { app: DONE } });
      world.relabel(12, { add: ['status:building', 'agent:claimed'], remove: ['status:qa'] });
      return world;
    };
    const shown = reopened();
    const res = shown.show();
    assert.deepStrictEqual(shown.plan(), { batches: [batchOf('one', 'building', issue(12), issue(13)), batchOf('two', 'waiting', issue(14))] }, 'show');
    assert.strictEqual(outLines(res).at(-1), '**[harness • Batch 1/2 • one • `building`]**');
    const added = reopened();
    const add = added.run(['add', '16', '--batch', '1']);
    assert.strictEqual(add.code, 0, `add --batch 1 exits 0 (${said(add)})`);
    assert.deepStrictEqual(added.plan(), { batches: [batchOf('one', 'building', issue(12), issue(13), issue(16)), batchOf('two', 'waiting', issue(14))] }, 'add --batch 1');
  });

  test('a GitHub that cannot be read at all: show leaves the plan as it is and says one line naming the plan\'s four issues', () => {
    const world = mkBatchWorld({ issues: NOW, plans: { app: BEHIND }, unreadable: [APP] });
    const res = world.run(['show']);
    assert.deepStrictEqual(world.plan(), BEHIND, 'the plan as it was');
    assert.strictEqual(res.err.trim(), `batch: ${UNREAD_LIST(['app#12', 'app#13', 'app#14', 'app#15'])}`, said(res));
  });

  test('one issue GitHub cannot read beside the rest at qa: the batch keeps its status, one line names it, and the line\'s remedy takes it out', () => {
    // The plan lists two issues; GitHub holds only the first, at qa.
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:qa'])] },
      plans: { app: { batches: [batchOf('one', 'building', issue(12), issue(13))] } },
    });
    const res = world.run(['show']);
    assert.strictEqual(res.code, 0, `show exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan(), { batches: [batchOf('one', 'building', issue(12), issue(13))] });
    assert.strictEqual(res.err.split('\n').filter((l) => l.includes(UNREAD('app#13'))).length, 1, said(res));
    assert.ok(!res.err.includes(UNREAD('app#12')), 'no line for the issue it read');
    const remedy = remedyOf(res.err, 'app#13');
    const removed = world.run(remedy);
    assert.strictEqual(removed.code, 0, `${remedy.join(' ')} exits 0 (${said(removed)})`);
    assert.deepStrictEqual(world.plan().batches.map((b) => b.issues), [[issue(12)]], 'the remedy took the unread issue out');
  });
});

describe('workkit batch: which plan a call uses', () => {
  test('a session\'s call uses the plan of the work folder it holds from any folder; a call outside a session uses its folder\'s repo\'s', () => {
    const world = mkBatchWorld({ issues: { [APP]: [ghIssue(12, ['status:specced'])] } });
    world.hold('app');
    const res = world.run(['add', `${APP}#12`, ...naming(NAME, DESCRIPTION)], { cwd: 'lib', session: SESSION });
    assert.strictEqual(res.code, 0, `add exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan('app'), { batches: [{ ...batchOf(NAME, 'waiting', issue(12)), description: DESCRIPTION }] });
    assert.deepStrictEqual(world.plan('lib'), { batches: [] }, 'the folder\'s repo\'s plan is empty');
    const outside = world.run(['show'], { cwd: 'lib' });
    assert.strictEqual(outside.out.includes('batch: no plan'), true, `outside the session, lib's own empty plan (${said(outside)})`);
  });
});
