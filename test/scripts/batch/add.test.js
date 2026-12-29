// Tests for `workkit batch add <issue>... [--batch <n> | --new] [--name <words>] [--description <words>]`: open
// issues at a stage the plan holds, inbox included, go into batch n (never a complete one), or into a new last
// batch at waiting, named and described in range, which takes `--new` while the plan has an open batch: without it
// each open batch is named with the call that joins it. An issue the plan holds moves to batch n, an issue of another
// repo is stored and judged by that repo, a bare number is the repo gh acts on from the folder, the write gives a new batch its id, and a call naming any issue it
// may not take, or a new batch's name or description out of range, writes nothing, one past a plan cap, over a
// batch setting set aside or under a settings file adding nothing before any GitHub read. Each case runs the
// verb whole against the fake GitHub in ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, SPAWN_TIMEOUT } = require('../../lib/harness');
const { spawnSync } = require('../../lib/platform');
const {
  mkBatchWorld, shownWorld, ghIssue, issue, batchOf, UNLISTED, naming, said, saysInOrder, outLines, endedRun, planLine, UUID_V4, UNREAD_ADD, joinCalls, APP, LIB, SESSION,
} = require('./helpers');

const NAME = 'batch names and ids';
const DESCRIPTION = 'each batch carries a name and a uuid';

/** A batch named `name` at `status` carrying DESCRIPTION, as an add makes one. */
const added = (name, status, ...issues) => ({ ...batchOf(name, status, ...issues), description: DESCRIPTION });

/** `add` of `issues` into a new batch named `name`, described by DESCRIPTION. */
const addNamed = (name, ...issues) => ['add', ...issues, ...naming(name, DESCRIPTION)];

/** addNamed with `--new`, which makes the new batch while the plan has an open one too. */
const addNew = (name, ...issues) => [...addNamed(name, ...issues), '--new'];

/** The ``**[<work> • Batch N/M • <name> • `<status>`]**`` line `show` prints, or null for none. */
const shownLine = (world) => {
  const res = world.run(['show']);
  assert.strictEqual(res.code, 0, `show exits 0 (${said(res)})`);
  return planLine(res);
};

describe('workkit batch add', () => {
  test('an issue at status:inbox into an empty plan: batch 1 at waiting, and the line is **[harness • Batch 1/1 • batch names and ids • `waiting`]**', () => {
    const world = mkBatchWorld({ issues: { [APP]: [ghIssue(12, ['status:inbox', 'type:idea'])] } });
    const res = world.run(addNamed(NAME, '12'));
    assert.strictEqual(res.code, 0, `add exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan(), { batches: [added(NAME, 'waiting', issue(12))] });
    assert.strictEqual(shownLine(world), '**[harness • Batch 1/1 • batch names and ids • `waiting`]**');
  });

  test('an empty plan, then three adds with --new: each a new last batch at waiting, carrying its name, and show reads batch 1\'s line over 1, 2 and 3 batches', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:specced', 'type:idea']), ghIssue(13, ['status:specced']), ghIssue(14, ['status:specced']), ghIssue(15, ['status:specced'])] },
    });
    const walk = [['the first batch here', '12', '13'], ['the second batch here', '14'], ['the third batch here', '15']].map(([name, ...numbers]) => {
      const res = world.run(addNew(name, ...numbers));
      assert.strictEqual(res.code, 0, `add ${numbers.join(' ')} exits 0 (${said(res)})`);
      return shownLine(world);
    });
    assert.deepStrictEqual(walk, [
      '**[harness • Batch 1/1 • the first batch here • `waiting`]**',
      '**[harness • Batch 1/2 • the first batch here • `waiting`]**',
      '**[harness • Batch 1/3 • the first batch here • `waiting`]**',
    ]);
    assert.deepStrictEqual(world.plan(), {
      batches: [
        added('the first batch here', 'waiting', issue(12), issue(13)),
        added('the second batch here', 'waiting', issue(14)),
        added('the third batch here', 'waiting', issue(15)),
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
      const res = world.run(addNew(NAME, '12', String(n)));
      assert.notStrictEqual(res.code, 0, `add 12 ${n} is refused (${said(res)})`);
      assert.strictEqual(`${res.out}${res.err}`.includes(`app#${n}`), true, `the refusal names app#${n} (${said(res)})`);
      assert.strictEqual(res.err.includes(why), true, `the refusal names ${why} (${said(res)})`);
      assert.deepStrictEqual(world.plan(), held, `add 12 ${n}: the plan is as it was, #12 not added`);
    }
  });

  test('owner/name#7 from another repo\'s folder is stored with that repo and judged by its labels, not the folder\'s', () => {
    const world = mkBatchWorld({
      issues: {
        [APP]: [ghIssue(7, ['status:backlog']), ghIssue(8, ['status:specced'])],
        [LIB]: [ghIssue(7, ['status:specced']), ghIssue(8, ['status:blocked'])],
      },
    });
    const taken = world.run(addNamed(NAME, `${LIB}#7`));
    assert.strictEqual(taken.code, 0, `add ${LIB}#7 exits 0 (${said(taken)})`);
    assert.deepStrictEqual(world.plan(), { batches: [added(NAME, 'waiting', issue(7, LIB))] });
    const refused = world.run(addNew('the lib batch here', `${LIB}#8`));
    assert.notStrictEqual(refused.code, 0, `add ${LIB}#8, blocked there, is refused (${said(refused)})`);
    assert.deepStrictEqual(world.plan(), { batches: [added(NAME, 'waiting', issue(7, LIB))] }, 'nothing written');
    assert.deepStrictEqual(world.plan('lib'), { batches: [] }, 'and the other repo\'s plan is empty');
  });

  test('a bare 7 from a folder whose upstream remote is another repo is that repo\'s #7, the repo gh acts on, not origin\'s', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(7, ['status:backlog'])], [LIB]: [ghIssue(7, ['status:specced'])] },
    });
    const upstream = spawnSync('git', ['remote', 'add', 'upstream', `https://github.com/${LIB}.git`], { cwd: world.roots.app, encoding: 'utf8' });
    assert.strictEqual(upstream.status, 0, upstream.stderr);
    const res = world.run(addNamed(NAME, '7'));
    assert.strictEqual(res.code, 0, `add 7 exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan(), { batches: [added(NAME, 'waiting', issue(7, LIB))] });
  });

  test('a bare 7 under GH_REPO naming another repo is that repo\'s #7, as gh issue view 7 reads it, before the folder\'s remotes', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(7, ['status:backlog'])], [LIB]: [ghIssue(7, ['status:specced'])] },
    });
    const res = world.run(addNamed(NAME, '7'), { env: { GH_REPO: LIB } });
    assert.strictEqual(res.code, 0, `add 7 exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan(), { batches: [added(NAME, 'waiting', issue(7, LIB))] });
  });

  test('--batch n adds to batch n; with --new, --name and --description name and describe the new last batch', () => {
    const world = shownWorld({
      issues: { [APP]: [ghIssue(12, ['status:specced']), ghIssue(13, ['status:specced']), ghIssue(14, ['status:specced'])] },
      plans: { app: { batches: [batchOf('app#12', 'waiting', issue(12))] } },
    });
    const into = world.run(['add', '13', '--batch', '1']);
    assert.strictEqual(into.code, 0, `add 13 --batch 1 exits 0 (${said(into)})`);
    const named = world.run(addNew('the docs pass', '14'));
    assert.strictEqual(named.code, 0, `add 14 --new exits 0 (${said(named)})`);
    assert.deepStrictEqual(world.plan(), {
      batches: [
        batchOf('app#12', 'waiting', issue(12), issue(13)),
        added('the docs pass', 'waiting', issue(14)),
      ],
    });
  });

  test('batch 1 shipped since the plan was shown: add app#9 --batch 3 puts app#9 in the batch shown as 3 and prints that batch\'s name and issues', () => {
    const world = shownWorld({
      issues: { [APP]: [9, 12, 13, 14].map((n) => ghIssue(n, ['status:specced'])) },
      plans: { app: { batches: [batchOf('one', 'waiting', issue(12)), batchOf('two', 'waiting', issue(13)), batchOf('three', 'waiting', issue(14))] } },
    });
    world.closeIssue(12);
    const res = world.run(['add', '9', '--batch', '3']);
    assert.strictEqual(res.code, 0, `add exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan(), { batches: [batchOf('two', 'waiting', issue(13)), batchOf('three', 'waiting', issue(14), issue(9))] });
    assert.deepStrictEqual(outLines(res), ['three: app#14, app#9'], said(res));
  });

  test('a GitHub that cannot be read: add is refused naming the issue it cannot judge, and writes nothing', () => {
    const world = mkBatchWorld({ issues: { [APP]: [ghIssue(12, ['status:specced'])] }, unreadable: [APP] });
    const res = world.run(addNamed(NAME, '12'));
    assert.notStrictEqual(res.code, 0, `add is refused (${said(res)})`);
    assert.ok(res.err.includes(UNREAD_ADD('app#12')), `the refusal names app#12 and why (${said(res)})`);
    assert.deepStrictEqual(world.plan('app'), { batches: [] }, 'the plan is still empty');
  });

  test('a new batch\'s status is set by the same call\'s catch-up: an issue at status:building gives building, one at status:qa gives complete, ahead of the building one', () => {
    const world = mkBatchWorld({ issues: { [APP]: [ghIssue(12, ['status:building']), ghIssue(13, ['status:qa'])] } });
    for (const [n, name] of [['12', 'the building batch here'], ['13', 'the parked batch here']]) {
      const res = world.run(addNew(name, n));
      assert.strictEqual(res.code, 0, `add ${n} exits 0 (${said(res)})`);
    }
    assert.deepStrictEqual(world.plan(), { batches: [added('the parked batch here', 'complete', issue(13)), added('the building batch here', 'building', issue(12))] });
  });

  test('a new batch of app#12 and app#13, app#13 claimed with agent:ok: it ends in a batch of its own, and add prints one line for each of the two batches', () => {
    const world = mkBatchWorld({ issues: { [APP]: [ghIssue(12, ['status:specced']), ghIssue(13, ['status:building', 'agent:ok'])] } });
    const res = world.run(addNamed(NAME, '12', '13'));
    assert.strictEqual(res.code, 0, `add exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan(), { batches: [batchOf('app#13', 'building', issue(13)), added(NAME, 'waiting', issue(12))] });
    assert.deepStrictEqual(outLines(res).sort(), ['app#13: app#13', `${NAME}: app#12`], said(res));
  });
});

describe('workkit batch add: a plan with an open batch', () => {
  const ISSUES = { [APP]: [ghIssue(1, ['status:qa']), ...[2, 3, 4, 5].map((n) => ghIssue(n, ['status:specced']))] };
  const DONE = batchOf('the done batch', 'complete', issue(1));
  const WAITS = batchOf('the waiting batch', 'waiting', issue(2));
  const RUNS = batchOf('the building batch', 'building', issue(3));
  const OPEN = { batches: [DONE, RUNS, WAITS] };

  // The same plan under two lists: none, and one shown before the building batch passed the waiting one.
  const lists = [
    ['no show run yet', () => mkBatchWorld({ issues: ISSUES, plans: { app: OPEN } })],
    ['a list shown before batch 3 started', () => {
      const world = shownWorld({ issues: ISSUES, plans: { app: { batches: [DONE, WAITS, { ...RUNS, status: 'waiting' }] } } });
      const res = world.run(['go', '3']);
      assert.strictEqual(res.code, 0, `go 3 exits 0 (${said(res)})`);
      return world;
    }],
  ];
  for (const [what, open] of lists) {
    test(`case 1: a building batch and a waiting one, ${what}: add app#5 exits 1 and adds nothing, naming the building batch, then the waiting one; the call printed for each, run as printed, puts app#5 in that batch`, () => {
      const world = open();
      const res = world.run(addNamed(NAME, '5'));
      assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
      assert.deepStrictEqual(world.plan(), OPEN, 'nothing added');
      const text = `${res.out}\n${res.err}`;
      const places = [RUNS, WAITS].map((b) => text.indexOf(b.name));
      assert.ok(places[0] >= 0 && places[0] < places[1], `the building batch, then the waiting one (${said(res)})`);
      const joined = joinCalls(res).map((call) => {
        const ran = world.run(call);
        assert.strictEqual(ran.code, 0, `${call.join(' ')} exits 0 (${said(ran)})`);
        return world.plan().batches.find((b) => b.issues.some((i) => i.number === 5))?.name;
      });
      assert.deepStrictEqual(joined, [RUNS.name, WAITS.name], `the batch each printed call joins (${said(res)})`);
    });
  }

  test('the call printed for app#5, run by the same chat from another repo\'s folder: app#5 joins the building batch, not that repo\'s #5', () => {
    const world = mkBatchWorld({ issues: { ...ISSUES, [LIB]: [ghIssue(5, ['status:specced'])] }, plans: { app: OPEN } });
    const [call] = joinCalls(world.run(addNamed(NAME, '5'), { session: SESSION }));
    const res = world.run(call, { cwd: 'lib', session: SESSION });
    assert.strictEqual(res.code, 0, `${call.join(' ')} exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan(), { batches: [DONE, { ...RUNS, issues: [issue(3), issue(5)] }, WAITS] });
  });

  test('the building batch at the repo\'s batch.maxSize: it is named with no call, and the one call printed joins the waiting batch', () => {
    const full = { ...RUNS, issues: [issue(3), issue(4)] };
    const world = mkBatchWorld({ issues: ISSUES, plans: { app: { batches: [full, WAITS] } }, settings: { batch: { maxSize: 2 } } });
    const res = world.run(addNamed(NAME, '5'));
    assert.ok(res.err.includes(RUNS.name), `the full batch named (${said(res)})`);
    const calls = joinCalls(res);
    assert.strictEqual(calls.length, 1, `one call (${said(res)})`);
    const ran = world.run(calls[0]);
    assert.strictEqual(ran.code, 0, `${calls[0].join(' ')} exits 0 (${said(ran)})`);
    assert.deepStrictEqual(world.plan(), { batches: [full, { ...WAITS, issues: [issue(2), issue(5)] }] });
  });

  test('app#2, which the waiting batch holds: add app#2 is refused for that alone, with no call to join a batch', () => {
    const world = mkBatchWorld({ issues: ISSUES, plans: { app: OPEN } });
    const res = world.run(addNamed(NAME, '2'));
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.ok(saysInOrder(res.err, ['app#2: the waiting batch holds it already', 'nothing was added']), said(res));
    assert.deepStrictEqual(joinCalls(res), [], said(res));
  });

  test('two open batches at the repo\'s batch.maxBatches 2: add app#5 prints the call for each, and no cap line', () => {
    const world = mkBatchWorld({ issues: ISSUES, plans: { app: OPEN }, settings: { batch: { maxBatches: 2 } } });
    const res = world.run(addNamed(NAME, '5'));
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.strictEqual(joinCalls(res).length, 2, `a call for each (${said(res)})`);
    assert.ok(!res.err.includes('past the cap'), `no cap line (${said(res)})`);
  });

  test('case 2: the same add with --new: exit 0, and app#5 is in a new last batch, the others as they were', () => {
    const world = mkBatchWorld({ issues: ISSUES, plans: { app: OPEN } });
    const res = world.run(['add', '5', '--new', ...naming(NAME, DESCRIPTION)]);
    assert.strictEqual(res.code, 0, `add exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan(), { batches: [...OPEN.batches, added(NAME, 'waiting', issue(5))] });
  });

  test('case 3: every batch complete, and a building batch whose every issue GitHub has at status:qa: the add makes its batch with no --new', () => {
    const plans = [[DONE], [batchOf('the done batch', 'building', issue(1))]];
    for (const batches of plans) {
      const world = mkBatchWorld({ issues: ISSUES, plans: { app: { batches } } });
      const res = world.run(addNamed(NAME, '5'));
      assert.strictEqual(res.code, 0, `${batches[0].status}: add exits 0 (${said(res)})`);
      assert.deepStrictEqual(world.plan(), { batches: [DONE, added(NAME, 'waiting', issue(5))] }, batches[0].status);
    }
  });

  test('case 4: --new with --batch: the usage line, exit 2, and the plan file as it was', () => {
    const world = shownWorld({ issues: ISSUES, plans: { app: OPEN } });
    const before = world.planText();
    const res = world.run(['add', '5', '--new', '--batch', '2']);
    assert.strictEqual(res.code, 2, `exit 2 (${said(res)})`);
    assert.ok(res.err.includes('batch: usage: workkit batch add <issue>...'), said(res));
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });
});

describe('workkit batch add: the name, the description and the id', () => {
  test('a repo with no plan: add app#9 with a name and a description exits 0, and the file\'s one batch holds a version 4 uuid, that name and that description', () => {
    const world = mkBatchWorld({ issues: { [APP]: [ghIssue(9, ['status:specced'])] } });
    const res = world.run(['add', '9', '--name', 'batch', 'names', 'and', 'ids', '--description', 'each', 'batch', 'carries', 'a', 'name', 'and', 'a', 'uuid']);
    assert.strictEqual(res.code, 0, `add exits 0 (${said(res)})`);
    const [only, ...rest] = JSON.parse(world.planText()).batches;
    assert.deepStrictEqual(rest, [], 'one batch');
    assert.match(only.id, UUID_V4, 'its id');
    assert.deepStrictEqual({ name: only.name, description: only.description }, { name: NAME, description: DESCRIPTION });
  });

  test('add app#9 --new with no --name and no --description: exit 1 saying the missing-name line, the missing-description line, then nothing was added, and the plan file as it was', () => {
    const world = mkBatchWorld({ issues: { [APP]: [ghIssue(1, ['status:specced']), ghIssue(9, ['status:specced'])] }, plans: { app: { batches: [batchOf('one', 'waiting', issue(1))] } } });
    const before = world.planText();
    const res = world.run(['add', '9', '--new']);
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    const lines = [
      'a new batch needs --name, 3 to 5 words saying what it is for',
      'a new batch needs --description, 5 to 10 words saying what it does',
      'nothing was added',
    ];
    assert.strictEqual(saysInOrder(res.err, lines), true, `the three lines in order (${said(res)})`);
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });

  test('add app#9 --name docs with a description in range: exit 1 saying the name gave 1 word, then nothing was added', () => {
    const world = mkBatchWorld({ issues: { [APP]: [ghIssue(9, ['status:specced'])] } });
    const res = world.run(['add', '9', ...naming('docs', DESCRIPTION)]);
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.strictEqual(saysInOrder(res.err, ['a batch name is 3 to 5 words; --name gave 1', 'nothing was added']), true, said(res));
    assert.deepStrictEqual(world.plan(), { batches: [] }, 'the plan is still empty');
  });
});

describe('workkit batch add: an issue the plan holds', () => {
  const ISSUES = {
    [APP]: [ghIssue(2, ['status:specced']), ghIssue(5, ['status:specced']), ghIssue(7, ['status:specced']), ghIssue(9, ['status:specced'])],
  };

  test('app#2 alone in batch 1 and app#7 in batch 3: add app#2 --batch 3 drops batch 1, and the new batch 2 holds app#7 and app#2', () => {
    const world = shownWorld({
      issues: ISSUES,
      plans: { app: { batches: [batchOf('one', 'waiting', issue(2)), batchOf('two', 'waiting', issue(5)), batchOf('three', 'waiting', issue(7))] } },
    });
    const res = world.run(['add', '2', '--batch', '3']);
    assert.strictEqual(res.code, 0, `add exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan(), { batches: [batchOf('two', 'waiting', issue(5)), batchOf('three', 'waiting', issue(7), issue(2))] });
  });

  test('app#2 in batch 3: add app#2 --batch 3 and add app#2 --new are each refused with three holds it already, and every batch is as it was', () => {
    const world = shownWorld({
      issues: ISSUES,
      plans: { app: { batches: [batchOf('one', 'waiting', issue(5)), batchOf('two', 'waiting', issue(9)), batchOf('three', 'waiting', issue(7), issue(2))] } },
    });
    const before = [world.plan(), world.ids()];
    for (const args of [['add', '2', '--batch', '3'], addNew(NAME, '2')]) {
      const res = world.run(args);
      assert.notStrictEqual(res.code, 0, `${args.join(' ')} is refused (${said(res)})`);
      assert.ok(saysInOrder(res.err, ['app#2: three holds it already', 'nothing was added']), said(res));
      assert.deepStrictEqual([world.plan(), world.ids()], before, `${args.join(' ')}: the batches as they were`);
    }
  });
});

describe('workkit batch add: the refusals the call itself earns', () => {
  const PLAN = { batches: [batchOf('one', 'waiting', issue(12))] };
  const ISSUES = { [APP]: [ghIssue(12, ['status:specced']), ghIssue(13, ['status:specced']), ghIssue(14, ['status:specced'])] };
  const refusals = [
    ['--batch 2, a batch the list lacks', ['add', '13', '--batch', '2'], UNLISTED(2)],
    ['--name with --batch', ['add', '13', '--batch', '1', '--name', 'the', 'docs', 'pass'], '--name names a new batch; one keeps its own'],
    ['an issue named twice', addNew(NAME, '13', '14', '13'), 'app#13: it is named twice'],
  ];
  for (const [what, args, named] of refusals) {
    test(`${what}: refused with its reason, nothing written`, () => {
      const world = shownWorld({ issues: ISSUES, plans: { app: PLAN } });
      const res = world.run(args);
      assert.notStrictEqual(res.code, 0, `refused (${said(res)})`);
      assert.ok(saysInOrder(res.err, [named, 'nothing was added']), `the reason is ${named} (${said(res)})`);
      assert.deepStrictEqual(world.plan(), PLAN, 'the plan as it was');
    });
  }

  test('a listed issue read closed and add of a closed issue alone: refused, and the catch-up is not written either', () => {
    const plan = { batches: [batchOf('one', 'waiting', issue(12)), batchOf('two', 'waiting', issue(13))] };
    const world = mkBatchWorld({ issues: { [APP]: [ghIssue(12, ['status:qa'], 'closed'), ghIssue(13, ['status:specced']), ghIssue(23, ['status:qa'], 'closed')] }, plans: { app: plan } });
    const before = world.planText();
    const res = world.run(addNew(NAME, '23'));
    assert.notStrictEqual(res.code, 0, `refused (${said(res)})`);
    assert.strictEqual(world.planText(), before, 'the plan file as it was, batch 1 still there');
  });

  test('batch 2 shipped since the plan was shown: add app#9 --batch 2 says it is no longer in the plan, exit 1, nothing written', () => {
    const plan = { batches: [batchOf('one', 'waiting', issue(12)), batchOf('two', 'waiting', issue(13)), batchOf('three', 'waiting', issue(14))] };
    const world = shownWorld({ issues: { [APP]: [9, 12, 13, 14].map((n) => ghIssue(n, ['status:specced'])) }, plans: { app: plan } });
    world.closeIssue(13);
    const before = world.planText();
    const res = world.run(['add', '9', '--batch', '2']);
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.ok(res.err.includes('batch: batch 2 is no longer in the plan'), said(res));
    assert.ok(res.err.includes('batch: nothing was added'), said(res));
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });

  test('batch 1 complete: add app#9 --batch 1 is refused with one is complete, and the plan file is as it was', () => {
    const plan = { batches: [batchOf('one', 'complete', issue(12)), batchOf('two', 'building', issue(14))] };
    const world = shownWorld({ issues: { [APP]: [ghIssue(9, ['status:specced']), ghIssue(12, ['status:qa']), ghIssue(14, ['status:building'])] }, plans: { app: plan } });
    const before = world.planText();
    const res = world.run(['add', '9', '--batch', '1']);
    assert.notStrictEqual(res.code, 0, `refused (${said(res)})`);
    assert.ok(saysInOrder(res.err, ['one is complete', 'nothing was added']), said(res));
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });
});

describe('workkit batch add: an issue GitHub cannot read', () => {
  // The listed issue and the one added beside the ready issue are both gone from GitHub.
  const LISTED = { batches: [batchOf('one', 'waiting', issue(13))] };
  const ISSUES = { [APP]: [ghIssue(14, ['status:specced'])] };

  test('a listed issue GitHub cannot read blocks no add: the readable issue goes in, the unread one stays', () => {
    const world = mkBatchWorld({ issues: ISSUES, plans: { app: LISTED } });
    const res = world.run(addNew(NAME, '14'));
    assert.strictEqual(res.code, 0, `add exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan(), {
      batches: [batchOf('one', 'waiting', issue(13)), added(NAME, 'waiting', issue(14))],
    });
  });

  test('an added issue GitHub cannot read: refused with its reason, nothing written', () => {
    const world = mkBatchWorld({ issues: ISSUES, plans: { app: LISTED } });
    const res = world.run(addNew(NAME, '14', '15'));
    assert.notStrictEqual(res.code, 0, `refused (${said(res)})`);
    assert.ok(res.err.includes(UNREAD_ADD('app#15')), `the refusal names app#15 and why (${said(res)})`);
    assert.deepStrictEqual(world.plan(), LISTED, 'the plan as it was');
  });
});

/** The specced GitHub issues of `list`. */
const specced = (list) => list.map((n) => ghIssue(n, ['status:specced']));

/**
 * Asserts the run was refused with exit 1, saying `line` then `batch: nothing was added`, and asked GitHub nothing past
 * the `asked` calls made before it; a path in a said line is read with forward slashes.
 */
const refusedBeforeReads = (world, res, line, asked = 0) => {
  assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
  const lines = res.err.split('\n').map((l) => l.trim().replaceAll('\\', '/'));
  const at = lines.indexOf(line);
  assert.ok(at >= 0, `says ${line} (${said(res)})`);
  assert.strictEqual(lines[at + 1], 'batch: nothing was added', `then nothing was added (${said(res)})`);
  assert.deepStrictEqual(world.gh.calls().slice(asked), [], 'no gh call');
};

describe('workkit batch add: the plan caps', () => {
  /** `count` app issue numbers from `from`. */
  const numbers = (from, count) => Array.from({ length: count }, (_, i) => from + i);

  test('the default caps and an add naming 115 issues: exit 1 with the new-batch line, no gh call, the plan file as it was', () => {
    const named = numbers(101, 115);
    const world = mkBatchWorld({ issues: { [APP]: specced([1, ...named]) }, plans: { app: { batches: [batchOf('one', 'waiting', issue(1))] } } });
    const before = world.planText();
    const res = world.run(addNew(NAME, ...named.map(String)));
    refusedBeforeReads(world, res, 'batch: the new batch would hold 115 issues, past the cap of 40 (raise batch.maxSize in .workkit/settings.json)');
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });

  test('the default caps, a plan of 5 batches and an add naming 21 specced issues: exit 0, and batch 6 holds the 21', () => {
    const held = numbers(1, 5);
    const named = numbers(101, 21);
    const plan = { batches: held.map((n) => batchOf(`b${n}`, 'waiting', issue(n))) };
    const world = mkBatchWorld({ issues: { [APP]: specced([...held, ...named]) }, plans: { app: plan } });
    const res = world.run(addNew(NAME, ...named.map(String)));
    assert.strictEqual(res.code, 0, `add exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan(), { batches: [...plan.batches, added(NAME, 'waiting', ...named.map((n) => issue(n)))] });
  });

  test('the repo\'s batch.maxBatches 2 and a plan of 2: add app#9 is refused with the batch-count line and writes nothing; add app#9 --batch 1 adds it', () => {
    const plan = { batches: [batchOf('one', 'waiting', issue(1)), batchOf('two', 'waiting', issue(2))] };
    const world = mkBatchWorld({ issues: { [APP]: specced([1, 2, 9]) }, plans: { app: plan }, settings: { batch: { maxBatches: 2 } } });
    const before = world.planText();
    const res = world.run(addNew(NAME, '9'));
    refusedBeforeReads(world, res, 'batch: the plan would hold 3 batches not complete, past the cap of 2 (raise batch.maxBatches in .workkit/settings.json)');
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
    world.show();
    const into = world.run(['add', '9', '--batch', '1']);
    assert.strictEqual(into.code, 0, `add 9 --batch 1 exits 0 (${said(into)})`);
    assert.deepStrictEqual(world.plan(), { batches: [batchOf('one', 'waiting', issue(1), issue(9)), batchOf('two', 'waiting', issue(2))] });
  });

  test('the repo\'s batch.maxSize 3 and batch 1 holding 3: add app#9 --batch 1 is refused with that batch\'s size line, no gh call, nothing written', () => {
    const plan = { batches: [batchOf('one', 'waiting', issue(1), issue(2), issue(3))] };
    const world = shownWorld({ issues: { [APP]: specced([1, 2, 3, 9]) }, plans: { app: plan }, settings: { batch: { maxSize: 3 } } });
    const before = world.planText();
    const asked = world.gh.calls().length;
    const res = world.run(['add', '9', '--batch', '1']);
    refusedBeforeReads(world, res, 'batch: one would hold 4 issues, past the cap of 3 (raise batch.maxSize in .workkit/settings.json)', asked);
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });

  test('the repo\'s batch.maxBatches 2 and a plan of 1, and another writer\'s batch 2 landing while add app#9 waits on the plan lock: refused with the batch-count line, the plan as that writer left it', async (t) => {
    const one = batchOf('one', 'waiting', issue(1));
    const world = mkBatchWorld({ issues: { [APP]: specced([1, 2, 9]) }, plans: { app: { batches: [one] } }, settings: { batch: { maxBatches: 2 } } });
    const lock = await world.holdLock(t);
    const done = endedRun(world.startRun(addNew(NAME, '9')));
    await t.waitFor(() => assert.ok(world.gh.queried().includes(`${APP}#9`), 'GitHub answered for app#9'), { timeout: SPAWN_TIMEOUT });
    world.writePlan({ batches: [one, batchOf('two', 'waiting', issue(2))] });
    const left = world.planText();
    await lock.release();
    const res = await done;
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.ok(saysInOrder(res.err, ['the plan would hold 3 batches not complete, past the cap of 2 (raise batch.maxBatches in .workkit/settings.json)', 'nothing was added']), said(res));
    assert.strictEqual(world.planText(), left, 'the plan as the other writer left it');
  });

  test('--batch 7 on a list of 1 batch, naming 41 issues, past the default cap: refused for the number alone, with no cap line, and nothing written', () => {
    const named = numbers(101, 41);
    const world = shownWorld({ issues: { [APP]: specced([1, ...named]) }, plans: { app: { batches: [batchOf('one', 'waiting', issue(1))] } } });
    const before = world.planText();
    const res = world.run(['add', ...named.map(String), '--batch', '7']);
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.deepStrictEqual(res.err.trim().split('\n').map((l) => l.trim()), [`batch: ${UNLISTED(7)}`, 'batch: nothing was added'], said(res));
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });

  test('the repo\'s batch.maxSize "x": add app#9 exits 1 naming the key and the value, no gh call, nothing written', () => {
    const plan = { batches: [batchOf('one', 'waiting', issue(1))] };
    const world = mkBatchWorld({ issues: { [APP]: specced([1, 9]) }, plans: { app: plan }, settings: { batch: { maxSize: 'x' } } });
    const before = world.planText();
    const res = world.run(addNew(NAME, '9'));
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.ok(res.err.includes('batch.maxSize must be a whole number above 0 (got "x")'), said(res));
    assert.deepStrictEqual(world.gh.calls(), [], 'no gh call');
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });

  test('case 47: WORKKIT_GH_TIMEOUT=abc: add app#9 exits 1 with one line, the rule\'s, no gh call, nothing written', () => {
    const world = mkBatchWorld({ issues: { [APP]: specced([1, 9]) }, plans: { app: { batches: [batchOf('one', 'waiting', issue(1))] } } });
    const before = world.planText();
    const res = world.run(addNew(NAME, '9'), { env: { WORKKIT_GH_TIMEOUT: 'abc' } });
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.match(`${res.out}${res.err}`, /^.*WORKKIT_GH_TIMEOUT must be a positive whole number of milliseconds, got abc\n$/, 'the one line');
    assert.deepStrictEqual(world.gh.calls(), [], 'no gh call');
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });

  test('WORKKIT_LOCK_TIMEOUT=abc: add app#9 exits 1 with one line, the rule\'s, no gh call, nothing written', () => {
    const world = mkBatchWorld({ issues: { [APP]: specced([1, 9]) }, plans: { app: { batches: [batchOf('one', 'waiting', issue(1))] } } });
    const before = world.planText();
    const res = world.run(addNew(NAME, '9'), { env: { WORKKIT_LOCK_TIMEOUT: 'abc' } });
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.match(`${res.out}${res.err}`, /^.*WORKKIT_LOCK_TIMEOUT must be a positive whole number of milliseconds, got abc\n$/, 'the one line');
    assert.deepStrictEqual(world.gh.calls(), [], 'no gh call');
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });
});

describe('workkit batch add: a batch value the settings merge set aside', () => {
  const PLAN = { batches: [batchOf('one', 'waiting', issue(1))] };
  const ISSUES = { [APP]: specced([1, 9]) };
  const ADD = addNew(NAME, '9');
  /** The fault line naming `file`'s `batch` value as set aside, the path with forward slashes. */
  const setAside = (file) => `batch: ${file.replaceAll('\\', '/')}: batch is not an object, so the value below it stands`;

  test('the repo file { "enabled": true, "batch": 5 }: add app#9 exits 1 naming the repo file, no gh call, the plan file as it was', () => {
    const world = mkBatchWorld({ issues: ISSUES, plans: { app: PLAN }, settings: { batch: 5 } });
    const before = world.planText();
    const res = world.run(ADD);
    refusedBeforeReads(world, res, setAside(`${world.roots.app}/.workkit/settings.json`));
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });

  test('the machine file { "batch": "big" }: the same refusal names the machine file; the repo file batch { maxSize: 25 }: no fault line, and the add runs', () => {
    const machine = mkBatchWorld({ issues: ISSUES, plans: { app: PLAN } });
    const machineFile = path.join(machine.workflowHome, 'settings.json');
    fs.writeFileSync(machineFile, `${JSON.stringify({ batch: 'big' })}\n`);
    const before = machine.planText();
    const refused = machine.run(ADD);
    refusedBeforeReads(machine, refused, setAside(machineFile));
    assert.strictEqual(machine.planText(), before, 'the plan file as it was');

    const sound = mkBatchWorld({ issues: ISSUES, plans: { app: PLAN }, settings: { batch: { maxSize: 25 } } });
    const res = sound.run(ADD);
    assert.strictEqual(res.code, 0, `add exits 0 (${said(res)})`);
    assert.ok(!`${res.out}${res.err}`.includes('is not an object'), `no fault line (${said(res)})`);
    assert.deepStrictEqual(sound.plan(), { batches: [...PLAN.batches, added(NAME, 'waiting', issue(9))] });
  });

  test('the machine file [1] and an opted-in repo: add app#9 exits 1 naming the machine file as adding nothing, no gh call, the plan file as it was', () => {
    const world = mkBatchWorld({ issues: ISSUES, plans: { app: PLAN } });
    const machineFile = path.join(world.workflowHome, 'settings.json');
    fs.writeFileSync(machineFile, '[1]\n');
    const before = world.planText();
    const res = world.run(ADD);
    refusedBeforeReads(world, res, `batch: ${machineFile.replaceAll('\\', '/')} is not a JSON object, so it adds nothing`);
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });
});
