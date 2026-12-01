// Tests for `workkit batch add <issue>... [--batch <n>] [--name <words>]`: ready
// issues go into a new last batch or batch n (never a parked one), an issue of
// another repo is stored and judged by that repo, and a call naming any issue it
// may not take writes nothing. Each case runs the verb whole against the fake
// GitHub in ./helpers.js.

const { describe, test, expect } = require('../../lib/harness');
const {
  mkBatchWorld, ghIssue, issue, batchOf, said, UNREAD_ADD, APP, LIB,
} = require('./helpers');

/** The `[Batch N/M]` line `show` prints, or null for none. */
const shownLine = (world) => {
  const res = world.run(['show']);
  expect(res.code, `show exits 0 (${said(res)})`).toBe(0);
  return res.out.split('\n').map((l) => l.trim()).find((l) => /^\[Batch \d+\/\d+\]$/.test(l)) ?? null;
};

describe('workkit batch add', () => {
  test('an empty plan, then three adds: each a new last batch, named by its first issue, and show reads [Batch 1/1], [Batch 1/2], [Batch 1/3]', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:specced', 'type:idea']), ghIssue(13, ['status:specced']), ghIssue(14, ['status:specced']), ghIssue(15, ['status:specced'])] },
    });
    const walk = [['12', '13'], ['14'], ['15']].map((numbers) => {
      const res = world.run(['add', ...numbers]);
      expect(res.code, `add ${numbers.join(' ')} exits 0 (${said(res)})`).toBe(0);
      return shownLine(world);
    });
    expect(walk).toEqual(['[Batch 1/1]', '[Batch 1/2]', '[Batch 1/3]']);
    expect(world.plan()).toEqual({
      batches: [
        batchOf('app#12', false, issue(12), issue(13)),
        batchOf('app#14', false, issue(14)),
        batchOf('app#15', false, issue(15)),
      ],
    });
  });

  test('an issue at inbox, backlog or blocked, a closed one, one with no status label, or one the plan holds: refused naming it, nothing written', () => {
    const held = { batches: [batchOf('app#30', false, issue(30))] };
    const world = mkBatchWorld({
      issues: {
        [APP]: [
          ghIssue(12, ['status:specced']),
          ghIssue(20, ['status:inbox']),
          ghIssue(21, ['status:backlog']),
          ghIssue(22, ['status:blocked']),
          ghIssue(23, ['status:qa'], 'closed'),
          ghIssue(24, ['type:idea']),
          ghIssue(30, ['status:specced']),
        ],
      },
      plans: { app: held },
    });
    for (const n of [20, 21, 22, 23, 24, 30]) {
      const res = world.run(['add', '12', String(n)]);
      expect(res.code !== 0, `add 12 ${n} is refused (${said(res)})`).toBe(true);
      expect(`${res.out}${res.err}`.includes(`app#${n}`), `the refusal names app#${n} (${said(res)})`).toBe(true);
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
    expect(world.plan()).toEqual({ batches: [batchOf('lib#7', false, issue(7, LIB))] });
    const refused = world.run(['add', `${LIB}#8`]);
    expect(refused.code !== 0, `add ${LIB}#8, blocked there, is refused (${said(refused)})`).toBe(true);
    expect(world.plan(), 'nothing written').toEqual({ batches: [batchOf('lib#7', false, issue(7, LIB))] });
    expect(world.plan('lib'), 'and the other repo\'s plan is empty').toEqual({ batches: [] });
  });

  test('--batch n adds to batch n; --name names the new last batch', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:specced']), ghIssue(13, ['status:building']), ghIssue(14, ['status:specced'])] },
      plans: { app: { batches: [batchOf('app#12', false, issue(12))] } },
    });
    const into = world.run(['add', '13', '--batch', '1']);
    expect(into.code, `add 13 --batch 1 exits 0 (${said(into)})`).toBe(0);
    const named = world.run(['add', '14', '--name', 'the docs pass']);
    expect(named.code, `add 14 --name exits 0 (${said(named)})`).toBe(0);
    expect(world.plan()).toEqual({
      batches: [
        batchOf('app#12', false, issue(12), issue(13)),
        batchOf('the docs pass', false, issue(14)),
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

  test('one issue at status:qa added to an empty plan: the batch is parked in the same call', () => {
    const world = mkBatchWorld({ issues: { [APP]: [ghIssue(12, ['status:qa'])] } });
    const res = world.run(['add', '12']);
    expect(res.code, `add exits 0 (${said(res)})`).toBe(0);
    expect(world.plan(), 'the plan right after add').toEqual({ batches: [batchOf('app#12', true, issue(12))] });
  });
});

describe('workkit batch add: the refusals the call itself earns', () => {
  const PLAN = { batches: [batchOf('one', false, issue(12))] };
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

  test('--batch 1 with batch 1 parked: refused with batch 1 is parked, and the plan file is as it was', () => {
    const parked = { batches: [batchOf('one', true, issue(12)), batchOf('two', false, issue(14))] };
    const world = mkBatchWorld({ issues: { [APP]: [ghIssue(12, ['status:qa']), ghIssue(13, ['status:specced']), ghIssue(14, ['status:building'])] }, plans: { app: parked } });
    const before = world.planText();
    const res = world.run(['add', '13', '--batch', '1']);
    expect(res.code !== 0, `refused (${said(res)})`).toBe(true);
    expect(res.err, said(res)).toContain('batch 1 is parked');
    expect(world.planText(), 'the plan file as it was').toBe(before);
  });
});

describe('workkit batch add: an issue GitHub cannot read', () => {
  // The listed issue and the one added beside the ready issue are both gone from GitHub.
  const LISTED = { batches: [batchOf('one', false, issue(13))] };
  const ISSUES = { [APP]: [ghIssue(14, ['status:specced'])] };

  test('a listed issue GitHub cannot read blocks no add: the readable issue goes in, the unread one stays', () => {
    const world = mkBatchWorld({ issues: ISSUES, plans: { app: LISTED } });
    const res = world.run(['add', '14']);
    expect(res.code, `add exits 0 (${said(res)})`).toBe(0);
    expect(world.plan()).toEqual({
      batches: [batchOf('one', false, issue(13)), batchOf('app#14', false, issue(14))],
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
