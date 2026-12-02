// Tests for `workkit batch add <issue>... [--batch <n>] [--name <words>]`: open
// issues at a stage the plan holds, inbox included, go into a new last batch at
// waiting or batch n (never a complete one), an issue the plan holds moves to
// batch n, an issue of another repo is stored and judged by that repo, and a call
// naming any issue it may not take writes nothing. Each case runs the verb whole
// against the fake GitHub in ./helpers.js.

const { describe, test, expect } = require('../../lib/harness');
const {
  mkBatchWorld, ghIssue, issue, batchOf, said, UNREAD_ADD, APP, LIB,
} = require('./helpers');

/** The `[Batch N/M <status>]` line `show` prints, or null for none. */
const shownLine = (world) => {
  const res = world.run(['show']);
  expect(res.code, `show exits 0 (${said(res)})`).toBe(0);
  return res.out.split('\n').map((l) => l.trim()).find((l) => /^\[Batch \d+\/\d+ [a-z]+\]$/.test(l)) ?? null;
};

describe('workkit batch add', () => {
  test('an issue at status:inbox into an empty plan: batch 1 at waiting, and the line is [Batch 1/1 waiting]', () => {
    const world = mkBatchWorld({ issues: { [APP]: [ghIssue(12, ['status:inbox', 'type:idea'])] } });
    const res = world.run(['add', '12']);
    expect(res.code, `add exits 0 (${said(res)})`).toBe(0);
    expect(world.plan()).toEqual({ batches: [batchOf('app#12', 'waiting', issue(12))] });
    expect(shownLine(world)).toBe('[Batch 1/1 waiting]');
  });

  test('an empty plan, then three adds: each a new last batch at waiting, named by its first issue, and show reads [Batch 1/1 waiting], [Batch 1/2 waiting], [Batch 1/3 waiting]', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:specced', 'type:idea']), ghIssue(13, ['status:specced']), ghIssue(14, ['status:specced']), ghIssue(15, ['status:specced'])] },
    });
    const walk = [['12', '13'], ['14'], ['15']].map((numbers) => {
      const res = world.run(['add', ...numbers]);
      expect(res.code, `add ${numbers.join(' ')} exits 0 (${said(res)})`).toBe(0);
      return shownLine(world);
    });
    expect(walk).toEqual(['[Batch 1/1 waiting]', '[Batch 1/2 waiting]', '[Batch 1/3 waiting]']);
    expect(world.plan()).toEqual({
      batches: [
        batchOf('app#12', 'waiting', issue(12), issue(13)),
        batchOf('app#14', 'waiting', issue(14)),
        batchOf('app#15', 'waiting', issue(15)),
      ],
    });
  });

  test('an issue closed, at backlog or blocked, or with no status label: each refused naming it and why, nothing written', () => {
    const held = { batches: [batchOf('app#30', 'waiting', issue(30))] };
    const world = mkBatchWorld({
      issues: {
        [APP]: [
          ghIssue(12, ['status:specced']),
          ghIssue(21, ['status:backlog']),
          ghIssue(22, ['status:blocked']),
          ghIssue(23, ['status:qa'], 'closed'),
          ghIssue(24, ['type:idea']),
          ghIssue(30, ['status:specced']),
        ],
      },
      plans: { app: held },
    });
    for (const [n, why] of [[21, 'status:backlog'], [22, 'status:blocked'], [23, 'closed'], [24, 'batch: app#24: it has no status label']]) {
      const res = world.run(['add', '12', String(n)]);
      expect(res.code !== 0, `add 12 ${n} is refused (${said(res)})`).toBe(true);
      expect(`${res.out}${res.err}`.includes(`app#${n}`), `the refusal names app#${n} (${said(res)})`).toBe(true);
      expect(res.err.includes(why), `the refusal names ${why} (${said(res)})`).toBe(true);
      expect(world.plan(), `add 12 ${n}: the plan is as it was, #12 not added`).toEqual(held);
    }
  });

  test('owner/name#7 from another repo\'s folder is stored with that repo and judged by its labels, not the folder\'s', () => {
    const world = mkBatchWorld({
      issues: {
        [APP]: [ghIssue(7, ['status:backlog']), ghIssue(8, ['status:specced'])],
        [LIB]: [ghIssue(7, ['status:specced']), ghIssue(8, ['status:blocked'])],
      },
    });
    const taken = world.run(['add', `${LIB}#7`]);
    expect(taken.code, `add ${LIB}#7 exits 0 (${said(taken)})`).toBe(0);
    expect(world.plan()).toEqual({ batches: [batchOf('lib#7', 'waiting', issue(7, LIB))] });
    const refused = world.run(['add', `${LIB}#8`]);
    expect(refused.code !== 0, `add ${LIB}#8, blocked there, is refused (${said(refused)})`).toBe(true);
    expect(world.plan(), 'nothing written').toEqual({ batches: [batchOf('lib#7', 'waiting', issue(7, LIB))] });
    expect(world.plan('lib'), 'and the other repo\'s plan is empty').toEqual({ batches: [] });
  });

  test('--batch n adds to batch n; --name names the new last batch', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:specced']), ghIssue(13, ['status:specced']), ghIssue(14, ['status:specced'])] },
      plans: { app: { batches: [batchOf('app#12', 'waiting', issue(12))] } },
    });
    const into = world.run(['add', '13', '--batch', '1']);
    expect(into.code, `add 13 --batch 1 exits 0 (${said(into)})`).toBe(0);
    const named = world.run(['add', '14', '--name', 'the docs pass']);
    expect(named.code, `add 14 --name exits 0 (${said(named)})`).toBe(0);
    expect(world.plan()).toEqual({
      batches: [
        batchOf('app#12', 'waiting', issue(12), issue(13)),
        batchOf('the docs pass', 'waiting', issue(14)),
      ],
    });
  });

  test('a GitHub that cannot be read: add is refused naming the issue it cannot judge, and writes nothing', () => {
    const world = mkBatchWorld({ issues: { [APP]: [ghIssue(12, ['status:specced'])] }, unreadable: [APP] });
    const res = world.run(['add', '12']);
    expect(res.code !== 0, `add is refused (${said(res)})`).toBe(true);
    expect(res.err, `the refusal names app#12 and why (${said(res)})`).toContain(UNREAD_ADD('app#12'));
    expect(world.plan('app'), 'the plan is still empty').toEqual({ batches: [] });
  });

  test('a new batch\'s status is set by the same call\'s catch-up: an issue at status:building gives building, one at status:qa gives complete', () => {
    const world = mkBatchWorld({ issues: { [APP]: [ghIssue(12, ['status:building']), ghIssue(13, ['status:qa'])] } });
    for (const n of ['12', '13']) {
      const res = world.run(['add', n]);
      expect(res.code, `add ${n} exits 0 (${said(res)})`).toBe(0);
    }
    expect(world.plan()).toEqual({ batches: [batchOf('app#12', 'building', issue(12)), batchOf('app#13', 'complete', issue(13))] });
  });
});

describe('workkit batch add: an issue the plan holds', () => {
  const ISSUES = {
    [APP]: [ghIssue(2, ['status:specced']), ghIssue(5, ['status:specced']), ghIssue(7, ['status:specced']), ghIssue(9, ['status:specced'])],
  };

  test('app#2 alone in batch 1 and app#7 in batch 3: add app#2 --batch 3 drops batch 1, and the new batch 2 holds app#7 and app#2', () => {
    const world = mkBatchWorld({
      issues: ISSUES,
      plans: { app: { batches: [batchOf('one', 'waiting', issue(2)), batchOf('two', 'waiting', issue(5)), batchOf('three', 'waiting', issue(7))] } },
    });
    const res = world.run(['add', '2', '--batch', '3']);
    expect(res.code, `add exits 0 (${said(res)})`).toBe(0);
    expect(world.plan()).toEqual({ batches: [batchOf('two', 'waiting', issue(5)), batchOf('three', 'waiting', issue(7), issue(2))] });
  });

  test('app#2 in batch 3: add app#2 --batch 3 and add app#2 are each refused with batch 3 holds it already, and the plan file is as it was', () => {
    const world = mkBatchWorld({
      issues: ISSUES,
      plans: { app: { batches: [batchOf('one', 'waiting', issue(5)), batchOf('two', 'waiting', issue(9)), batchOf('three', 'waiting', issue(7), issue(2))] } },
    });
    const before = world.planText();
    for (const args of [['add', '2', '--batch', '3'], ['add', '2']]) {
      const res = world.run(args);
      expect(res.code !== 0, `${args.join(' ')} is refused (${said(res)})`).toBe(true);
      expect(res.err, said(res)).toContain('batch 3 holds it already');
      expect(world.planText(), `${args.join(' ')}: the plan file as it was`).toBe(before);
    }
  });
});

describe('workkit batch add: the refusals the call itself earns', () => {
  const PLAN = { batches: [batchOf('one', 'waiting', issue(12))] };
  const ISSUES = { [APP]: [ghIssue(12, ['status:specced']), ghIssue(13, ['status:specced']), ghIssue(14, ['status:specced'])] };
  const refusals = [
    ['--batch 2, a batch the plan lacks', ['add', '13', '--batch', '2'], 'there is no batch 2'],
    ['--name with --batch', ['add', '13', '--batch', '1', '--name', 'the docs pass'], '--name names a new batch'],
    ['an issue named twice', ['add', '13', '14', '13'], 'app#13: it is named twice'],
  ];
  for (const [what, args, named] of refusals) {
    test(`${what}: refused with its reason, nothing written`, () => {
      const world = mkBatchWorld({ issues: ISSUES, plans: { app: PLAN } });
      const res = world.run(args);
      expect(res.code !== 0, `refused (${said(res)})`).toBe(true);
      expect(res.err, `the reason names ${named} (${said(res)})`).toContain(named);
      expect(world.plan(), 'the plan as it was').toEqual(PLAN);
    });
  }

  test('a listed issue read closed and add of a closed issue alone: refused, and the catch-up is not written either', () => {
    const plan = { batches: [batchOf('one', 'waiting', issue(12)), batchOf('two', 'waiting', issue(13))] };
    const world = mkBatchWorld({ issues: { [APP]: [ghIssue(12, ['status:qa'], 'closed'), ghIssue(13, ['status:specced']), ghIssue(23, ['status:qa'], 'closed')] }, plans: { app: plan } });
    const before = world.planText();
    const res = world.run(['add', '23']);
    expect(res.code !== 0, `refused (${said(res)})`).toBe(true);
    expect(world.planText(), 'the plan file as it was, batch 1 still there').toBe(before);
  });

  test('batch 2 complete: add app#9 --batch 2 is refused with batch 2 is complete, and the plan file is as it was', () => {
    const plan = { batches: [batchOf('one', 'building', issue(14)), batchOf('two', 'complete', issue(12))] };
    const world = mkBatchWorld({ issues: { [APP]: [ghIssue(9, ['status:specced']), ghIssue(12, ['status:qa']), ghIssue(14, ['status:building'])] }, plans: { app: plan } });
    const before = world.planText();
    const res = world.run(['add', '9', '--batch', '2']);
    expect(res.code !== 0, `refused (${said(res)})`).toBe(true);
    expect(res.err, said(res)).toContain('batch 2 is complete');
    expect(world.planText(), 'the plan file as it was').toBe(before);
  });
});

describe('workkit batch add: an issue GitHub cannot read', () => {
  // The listed issue and the one added beside the ready issue are both gone from GitHub.
  const LISTED = { batches: [batchOf('one', 'waiting', issue(13))] };
  const ISSUES = { [APP]: [ghIssue(14, ['status:specced'])] };

  test('a listed issue GitHub cannot read blocks no add: the readable issue goes in, the unread one stays', () => {
    const world = mkBatchWorld({ issues: ISSUES, plans: { app: LISTED } });
    const res = world.run(['add', '14']);
    expect(res.code, `add exits 0 (${said(res)})`).toBe(0);
    expect(world.plan()).toEqual({
      batches: [batchOf('one', 'waiting', issue(13)), batchOf('app#14', 'waiting', issue(14))],
    });
  });

  test('an added issue GitHub cannot read: refused with its reason, nothing written', () => {
    const world = mkBatchWorld({ issues: ISSUES, plans: { app: LISTED } });
    const res = world.run(['add', '14', '15']);
    expect(res.code !== 0, `refused (${said(res)})`).toBe(true);
    expect(res.err, `the refusal names app#15 and why (${said(res)})`).toContain(UNREAD_ADD('app#15'));
    expect(world.plan(), 'the plan as it was').toEqual(LISTED);
  });
});
