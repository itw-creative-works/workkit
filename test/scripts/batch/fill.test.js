// Tests for `workkit batch fill [<owner/name>...]`: every open issue of this repo
// and of each named repo that the plan lacks, at a stage the plan holds, becomes a
// new last batch of one at waiting, in the fixed order (priority:high, then no
// priority label, then priority:low; inside one, by repo letter case ignored, then
// number), and the same call's catch-up sets each status. A list that fails, or an
// argument that is no repo, writes nothing. Each case runs the verb whole against
// the fake GitHub in ./helpers.js.

const {
  describe, test, expect, run,
} = require('../../lib/harness');
const {
  mkBatchWorld, ghIssue, issue, batchOf, said, outLines, APP, LIB,
} = require('./helpers');

describe('workkit batch fill', () => {
  // Every stage on one board: two the fill takes, one the plan holds, three it never takes.
  const BOARD = {
    [APP]: [
      ghIssue(5, ['priority:low', 'status:specced']),
      ghIssue(3, ['status:inbox']),
      ghIssue(9, ['priority:high', 'status:building']),
      ghIssue(4, ['status:backlog']),
      ghIssue(6, ['status:blocked']),
      ghIssue(7, ['type:idea']),
    ],
  };
  const HOLDING_THREE = { batches: [batchOf('app#3', 'waiting', issue(3))] };

  test('a plan holding app#3: fill appends app#9 then app#5, each a batch of one, app#9\'s building and app#5\'s waiting, and nothing else', () => {
    const world = mkBatchWorld({ issues: BOARD, plans: { app: HOLDING_THREE } });
    const res = world.run(['fill']);
    expect(res.code, `fill exits 0 (${said(res)})`).toBe(0);
    expect(world.plan()).toEqual({
      batches: [
        batchOf('app#3', 'waiting', issue(3)),
        batchOf('app#9', 'building', issue(9)),
        batchOf('app#5', 'waiting', issue(5)),
      ],
    });
    expect(outLines(res), 'one line per batch it added').toEqual(['batch 2 app#9: app#9', 'batch 3 app#5: app#5']);
  });

  test('fill acme/lib with lib#2 and app#8 both with no priority label: app#8\'s batch comes before lib#2\'s', () => {
    const world = mkBatchWorld({ issues: { [APP]: [ghIssue(8, ['status:specced'])], [LIB]: [ghIssue(2, ['status:specced'])] } });
    const res = world.run(['fill', LIB]);
    expect(res.code, `fill exits 0 (${said(res)})`).toBe(0);
    expect(world.plan()).toEqual({ batches: [batchOf('app#8', 'waiting', issue(8)), batchOf('lib#2', 'waiting', issue(2, LIB))] });
  });

  test('fill acme/LIB acme/app and fill acme/app acme/lib on two empty plans over the same board: the two plan files hold the same text', () => {
    const board = {
      [APP]: [ghIssue(8, ['status:specced']), ghIssue(3, ['priority:high', 'status:specced'])],
      [LIB]: [ghIssue(2, ['status:specced']), ghIssue(1, ['priority:high', 'status:inbox'])],
    };
    const upper = mkBatchWorld({ issues: board });
    const lower = mkBatchWorld({ issues: board });
    const one = upper.run(['fill', 'acme/LIB', APP]);
    expect(one.code, `fill acme/LIB acme/app exits 0 (${said(one)})`).toBe(0);
    const two = lower.run(['fill', APP, LIB]);
    expect(two.code, `fill acme/app acme/lib exits 0 (${said(two)})`).toBe(0);
    expect(lower.plan(), 'the fixed order').toEqual({
      batches: [
        batchOf('app#3', 'waiting', issue(3)),
        batchOf('lib#1', 'waiting', issue(1, LIB)),
        batchOf('app#8', 'waiting', issue(8)),
        batchOf('lib#2', 'waiting', issue(2, LIB)),
      ],
    });
    expect(upper.planText(), 'the same text').toBe(lower.planText());
  });

  test('a plan fill just filled: a second fill on the same board writes nothing and prints the plan holds every open issue', () => {
    const world = mkBatchWorld({ issues: BOARD, plans: { app: HOLDING_THREE } });
    const first = world.run(['fill']);
    expect(first.code, `the first fill exits 0 (${said(first)})`).toBe(0);
    const before = world.planText();
    const again = world.run(['fill']);
    expect(again.code, `the second fill exits 0 (${said(again)})`).toBe(0);
    expect(world.planText(), 'the plan file as the first fill left it').toBe(before);
    expect(`${again.out}${again.err}`, said(again)).toContain('the plan holds every open issue');
  });
});

describe('workkit batch fill: the refusals', () => {
  const BOARD = { [APP]: [ghIssue(3, ['status:specced']), ghIssue(9, ['status:specced'])] };
  const PLAN = { batches: [batchOf('app#3', 'waiting', issue(3))] };

  test('a named repo whose list fails: exit 1, one line naming that repo and why, and nothing written', () => {
    const world = mkBatchWorld({ issues: BOARD, plans: { app: PLAN }, unreadable: [LIB] });
    const before = world.planText();
    const res = world.run(['fill', LIB]);
    expect(res.code, `fill exits 1 (${said(res)})`).toBe(1);
    const named = res.err.split('\n').filter((l) => l.includes(LIB));
    expect(named, said(res)).toHaveLength(1);
    const line = named[0].trim();
    expect(line.includes(`GitHub could not list the open issues of ${LIB} (`) && line.endsWith('), so nothing was added'), `the line, got: ${line}`).toBe(true);
    expect(world.planText(), 'the plan file as it was').toBe(before);
  });

  test('fill acme: refused with acme is not a repo: use owner/name, and nothing written', () => {
    const world = mkBatchWorld({ issues: BOARD, plans: { app: PLAN } });
    const before = world.planText();
    const res = world.run(['fill', 'acme']);
    expect(res.code !== 0, `refused (${said(res)})`).toBe(true);
    expect(res.err, said(res)).toContain('acme is not a repo: use owner/name');
    expect(world.planText(), 'the plan file as it was').toBe(before);
  });

  test('an opted-in repo with no origin: exit 1, the no-origin line naming its root, and no plan written', () => {
    const world = mkBatchWorld({ issues: BOARD });
    const removed = run('git', ['remote', 'remove', 'origin'], { cwd: world.roots.app });
    expect(removed.status, `the origin removed (${removed.stderr})`).toBe(0);
    const res = world.run(['fill']);
    expect(res.code, `fill exits 1 (${said(res)})`).toBe(1);
    expect(res.err, said(res)).toContain(`batch: ${world.homeOf('app')} has no origin, so fill cannot list this repo's issues`);
    expect(world.planText(), 'no plan file').toBe('');
  });

  test('fill --all: the usage line, exit 2, and no plan written', () => {
    const world = mkBatchWorld({ issues: BOARD });
    const res = world.run(['fill', '--all']);
    expect(res.code, `exit 2 (${said(res)})`).toBe(2);
    expect(res.err, said(res)).toContain('batch: usage: workkit batch fill [<owner/name>...]');
    expect(world.planText(), 'no plan file').toBe('');
  });
});
