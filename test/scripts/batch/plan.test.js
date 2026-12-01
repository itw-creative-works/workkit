// Tests for `workkit batch remove` and `show`, the catch-up from GitHub every
// call makes first (an issue leaving at a ready or held label, a batch parked
// when GitHub has every issue at qa or later and un-parked when one is back at
// specced or building), and which repo's plan a call
// uses: the session's recorded project root, else the folder's repo. Each case
// runs the verb whole against the fake GitHub in ./helpers.js.

const { describe, test, expect } = require('../../lib/harness');
const {
  mkBatchWorld, ghIssue, issue, batchOf, said, UNREAD, remedyOf, APP, LIB, SESSION,
} = require('./helpers');

/** Each line of a run's stdout, trimmed, the empty ones left out. */
const outLines = (res) => res.out.split('\n').map((l) => l.trim()).filter(Boolean);

describe('workkit batch remove', () => {
  const ISSUES = { [APP]: [ghIssue(12, ['status:specced']), ghIssue(13, ['status:specced']), ghIssue(14, ['status:specced'])] };

  test('remove takes the issues out, and a batch left empty goes with them', () => {
    const world = mkBatchWorld({
      issues: ISSUES,
      plans: { app: { batches: [batchOf('one', false, issue(12), issue(13)), batchOf('two', false, issue(14))] } },
    });
    const res = world.run(['remove', '13', '14']);
    expect(res.code, `remove exits 0 (${said(res)})`).toBe(0);
    expect(world.plan()).toEqual({ batches: [batchOf('one', false, issue(12))] });
  });

  test('an issue the plan lacks: exit 0, it says so, and the held issue beside it is removed; a second run changes nothing', () => {
    const world = mkBatchWorld({
      issues: ISSUES,
      plans: { app: { batches: [batchOf('one', false, issue(12), issue(13))] } },
    });
    const res = world.run(['remove', '13', '99']);
    expect(res.code, `remove exits 0 (${said(res)})`).toBe(0);
    expect(`${res.out}${res.err}`, said(res)).toContain('batch: app#99 is not in the plan');
    expect(world.plan()).toEqual({ batches: [batchOf('one', false, issue(12))] });
    const again = world.run(['remove', '13', '99']);
    expect(again.code, `the second run exits 0 (${said(again)})`).toBe(0);
    expect(`${again.out}${again.err}`, said(again)).toContain('batch: app#13 is not in the plan');
    expect(world.plan(), 'the plan as the first run left it').toEqual({ batches: [batchOf('one', false, issue(12))] });
  });
});

describe('workkit batch show', () => {
  test('one line per batch, its number, name, [parked] or [open] and each issue\'s stage as GitHub answered, ? for one not read; then the [Batch N/M] line', () => {
    const world = mkBatchWorld({
      issues: {
        [APP]: [ghIssue(1, ['status:complete'], 'closed'), ghIssue(2, ['status:complete'])],
        [LIB]: [ghIssue(4, ['status:building'])],
      },
      plans: {
        app: {
          batches: [
            batchOf('first', true, issue(1)),
            batchOf('second', false, issue(2), issue(3)),
            batchOf('third', false, issue(4, LIB)),
          ],
        },
      },
    });
    const res = world.run(['show']);
    expect(res.code, `show exits 0 (${said(res)})`).toBe(0);
    expect(outLines(res)).toEqual([
      '1 first [parked]: app#1 closed',
      '2 second [open]: app#2 complete, app#3 ?',
      '3 third [open]: lib#4 building',
      '[Batch 2/3]',
    ]);
    expect(res.err, 'the unread issue named').toContain(UNREAD('app#3'));
  });

  test('an empty plan prints batch: no plan', () => {
    const world = mkBatchWorld();
    const res = world.run(['show']);
    expect(res.code, `show exits 0 (${said(res)})`).toBe(0);
    expect(res.out.includes('batch: no plan'), `got: ${said(res)}`).toBe(true);
  });
});

describe('workkit batch: the catch-up every call makes first', () => {
  // GitHub has moved every issue of the plan: one to qa, one closed, one blocked, one claimed.
  const BEHIND = { batches: [batchOf('one', false, issue(12), issue(13), issue(14), issue(15))] };
  const NOW = {
    [APP]: [
      ghIssue(12, ['status:qa']), ghIssue(13, ['status:complete'], 'closed'), ghIssue(14, ['status:blocked']),
      ghIssue(15, ['status:building', 'agent:claimed']), ghIssue(16, ['status:specced']),
    ],
  };

  test('show and add each take out the issue GitHub has at blocked first, and leave the batch open while one issue is at building', () => {
    for (const args of [['show'], ['add', '16', '--batch', '1']]) {
      const world = mkBatchWorld({ issues: NOW, plans: { app: BEHIND } });
      const res = world.run(args);
      expect(res.code, `${args.join(' ')} exits 0 (${said(res)})`).toBe(0);
      const added = args[0] === 'add' ? [issue(16)] : [];
      expect(world.plan(), args.join(' ')).toEqual({ batches: [batchOf('one', false, issue(12), issue(13), issue(15), ...added)] });
    }
  });

  test('three batches and GitHub showing every issue of batch 1 at status:qa: show parks batch 1 and reads [Batch 2/3]', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(1, ['status:qa']), ghIssue(2, ['status:qa']), ghIssue(3, ['status:building']), ghIssue(4, ['status:specced'])] },
      plans: { app: { batches: [batchOf('a', false, issue(1), issue(2)), batchOf('b', false, issue(3)), batchOf('c', false, issue(4))] } },
    });
    const res = world.run(['show']);
    expect(res.code, `show exits 0 (${said(res)})`).toBe(0);
    expect(world.plan()).toEqual({ batches: [batchOf('a', true, issue(1), issue(2)), batchOf('b', false, issue(3)), batchOf('c', false, issue(4))] });
    expect(outLines(res).at(-1)).toBe('[Batch 2/3]');
  });

  test('a parked batch with one issue GitHub has at status:building: show un-parks it and reads its line, and add --batch 1 puts the issue in it', () => {
    const PARKED = { batches: [batchOf('one', true, issue(12), issue(13)), batchOf('two', false, issue(14))] };
    const ISSUES = {
      [APP]: [ghIssue(12, ['status:building', 'agent:claimed']), ghIssue(13, ['status:qa']), ghIssue(14, ['status:specced']), ghIssue(16, ['status:specced'])],
    };
    const shown = mkBatchWorld({ issues: ISSUES, plans: { app: PARKED } });
    const res = shown.run(['show']);
    expect(res.code, `show exits 0 (${said(res)})`).toBe(0);
    expect(shown.plan(), 'show').toEqual({ batches: [batchOf('one', false, issue(12), issue(13)), batchOf('two', false, issue(14))] });
    expect(outLines(res).at(-1)).toBe('[Batch 1/2]');
    const added = mkBatchWorld({ issues: ISSUES, plans: { app: PARKED } });
    const add = added.run(['add', '16', '--batch', '1']);
    expect(add.code, `add --batch 1 exits 0 (${said(add)})`).toBe(0);
    expect(added.plan(), 'add --batch 1').toEqual({ batches: [batchOf('one', false, issue(12), issue(13), issue(16)), batchOf('two', false, issue(14))] });
  });

  test('a GitHub that cannot be read at all: show leaves the plan as it is and says one line per issue', () => {
    const world = mkBatchWorld({ issues: NOW, plans: { app: BEHIND }, unreadable: [APP] });
    const res = world.run(['show']);
    expect(world.plan(), 'the plan as it was').toEqual(BEHIND);
    for (const short of ['app#12', 'app#13', 'app#14', 'app#15']) expect(res.err, said(res)).toContain(UNREAD(short));
  });

  test('one issue GitHub cannot read beside the rest at qa: the batch is not parked, one line names it, and the line\'s remedy takes it out', () => {
    // The plan lists two issues; GitHub holds only the first, at qa.
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:qa'])] },
      plans: { app: { batches: [batchOf('one', false, issue(12), issue(13))] } },
    });
    const res = world.run(['show']);
    expect(res.code, `show exits 0 (${said(res)})`).toBe(0);
    expect(world.plan()).toEqual({ batches: [batchOf('one', false, issue(12), issue(13))] });
    expect(res.err.split('\n').filter((l) => l.includes(UNREAD('app#13'))), said(res)).toHaveLength(1);
    expect(res.err, 'no line for the issue it read').not.toContain(UNREAD('app#12'));
    const remedy = remedyOf(res.err, 'app#13');
    const removed = world.run(remedy);
    expect(removed.code, `${remedy.join(' ')} exits 0 (${said(removed)})`).toBe(0);
    expect(world.plan().batches.map((b) => b.issues), 'the remedy took the unread issue out').toEqual([[issue(12)]]);
  });
});

describe('workkit batch: which plan a call uses', () => {
  test('a session\'s call uses its recorded project root\'s plan from any folder; a call outside a session uses its folder\'s', () => {
    const world = mkBatchWorld({ issues: { [APP]: [ghIssue(12, ['status:specced'])] } });
    world.markHome('app');
    const res = world.run(['add', `${APP}#12`], { cwd: 'lib', session: SESSION });
    expect(res.code, `add exits 0 (${said(res)})`).toBe(0);
    expect(world.plan('app')).toEqual({ batches: [batchOf('app#12', false, issue(12))] });
    expect(world.plan('lib'), 'the folder\'s repo\'s plan is empty').toEqual({ batches: [] });
    const outside = world.run(['show'], { cwd: 'lib' });
    expect(outside.out.includes('batch: no plan'), `outside the session, lib's own empty plan (${said(outside)})`).toBe(true);
  });
});
