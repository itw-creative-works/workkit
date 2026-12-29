// Tests for what a batch number means to `workkit batch go`, `edit`, `move` and `add --batch`: the batch this
// session's last `show` printed under it, wherever it sits in the plan now. A number the list lacks is
// refused, a listed batch that left is said, a move ends the list, an add that lists the open batches keeps each
// number of it, one session never changes another's
// numbers, a go covers only the issues the list showed, and no line but `show`'s prints a number the caller did
// not give; the feed's `line` blanks a number the batch line printed for another batch. Each case runs the verbs and
// the feed whole against the fake GitHub in ./helpers.js, judged on the files on disk. The rules on their own:
// test/hooks/batch.test.js; when the prompt and the stop run `line`: test/mods/.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  mkBatchWorld, shownWorld, ghIssue, issue, batchOf, UNLISTED, idsOn, event, eventsOf, naming, said, outLines, endedRun, joinCalls, APP, LIB, SESSION,
} = require('./helpers');

const ONE = SESSION;
const TWO = 'sess2';

const BOARD = { [APP]: [1, 2, 3, 4, 9].map((n) => ghIssue(n, ['status:specced'])), [LIB]: [5, 6].map((n) => ghIssue(n, ['status:specced'])) };
const [A, B, C, D] = [['a', 1], ['b', 2], ['c', 3], ['d', 4]].map(([name, n]) => batchOf(name, 'waiting', issue(n)));
const THREE = { batches: [A, B, C] };
const FOUR = { batches: [A, B, C, D] };
const RENAME = ['--name', 'the', 'renamed', 'batch'];
const LATE = 'the late batch here';
const LATE_WORDS = 'one issue added after the show';
const ADD_LATE = ['add', '9', '--new', ...naming(LATE, LATE_WORDS)];
const building = (batch) => ({ ...batch, status: 'building' });

/** The verb run, its exit code asserted 0. */
const ran = (world, args, opts) => {
  const res = world.run(args, opts);
  assert.strictEqual(res.code, 0, `${args.join(' ')} exits 0 (${said(res)})`);
  return res;
};

/** Asserts the verb exits 1 saying `line` and printing nothing, the plan file byte for byte as it was. */
const refused = (world, args, line, opts) => {
  const before = world.planText();
  const res = world.run(args, opts);
  assert.strictEqual(res.code, 1, `${args.join(' ')}: exit 1 (${said(res)})`);
  assert.ok(res.err.split('\n').map((l) => l.trim()).includes(`batch: ${line}`), `${args.join(' ')} says ${line} (${said(res)})`);
  assert.deepStrictEqual(outLines(res), [], `${args.join(' ')} prints nothing`);
  assert.strictEqual(world.planText(), before, `${args.join(' ')}: the plan file as it was`);
};

/** The feed run on `events`, its exit code asserted 0. */
const fed = (world, ...events) => {
  const res = world.feed(eventsOf(world, events));
  assert.strictEqual(res.code, 0, `the feed exits 0 (${said(res)})`);
};

describe('workkit batch: a number after the plan changed', () => {
  test('waiting a, b, c shown: go 3, then go 1 with no show between, start c, then a', () => {
    const world = shownWorld({ issues: BOARD, plans: { app: THREE } });
    assert.deepStrictEqual(outLines(ran(world, ['go', '3'])), ['c: building']);
    assert.deepStrictEqual(outLines(ran(world, ['go', '1'])), ['a: building']);
    assert.deepStrictEqual(world.plan(), { batches: [building(C), building(A), B] });
  });

  test('waiting a, b, c shown, then go 3 twice: the second exits 0, says c is building already and starts nothing', () => {
    const world = shownWorld({ issues: BOARD, plans: { app: THREE } });
    ran(world, ['go', '3']);
    const before = world.planText();
    const again = ran(world, ['go', '3']);
    assert.strictEqual(again.err.trim(), 'batch: c is building, so the go changes nothing', said(again));
    assert.deepStrictEqual(outLines(again), []);
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });

  test('waiting a, b, c shown, go 3, then c\'s issue leaves the plan: go 1 starts a, and go 3 exits 0 saying batch 3 is no longer in the plan', () => {
    const world = shownWorld({ issues: BOARD, plans: { app: THREE } });
    ran(world, ['go', '3']);
    fed(world, event(3, 'leave'));
    assert.deepStrictEqual(outLines(ran(world, ['go', '1'])), ['a: building']);
    const gone = ran(world, ['go', '3']);
    assert.ok(gone.err.includes('batch: batch 3 is no longer in the plan'), said(gone));
    assert.deepStrictEqual(world.plan(), { batches: [building(A), B] });
  });

  test('a, b, c shown, then an add of a new batch: its line names it with no number, go 4 is refused, and after another show go 4 starts it', () => {
    const world = shownWorld({ issues: BOARD, plans: { app: THREE } });
    assert.deepStrictEqual(outLines(ran(world, ADD_LATE)), [`${LATE}: app#9`]);
    refused(world, ['go', '4'], UNLISTED(4));
    world.show();
    assert.deepStrictEqual(outLines(ran(world, ['go', '4'])), [`${LATE}: building`]);
  });

  test('a, b, c shown, c\'s issue removed and a new batch added at its place: go 3 exits 0 saying batch 3 is no longer in the plan, and the new batch waits', () => {
    const world = shownWorld({ issues: BOARD, plans: { app: THREE } });
    ran(world, ['remove', '3']);
    ran(world, ADD_LATE);
    const before = world.planText();
    const res = ran(world, ['go', '3']);
    assert.ok(res.err.includes('batch: batch 3 is no longer in the plan'), said(res));
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
  });

  test('waiting one of app#1 and app#2 shown as 1, then app#2, carrying agent:ok, claimed: go 1 starts one, the batch that waits, behind the claim\'s own batch', () => {
    const world = shownWorld({ issues: BOARD, plans: { app: { batches: [batchOf('one', 'waiting', issue(1), issue(2)), C] } } });
    world.relabel(2, { add: ['status:building', 'agent:ok'], remove: ['status:specced'] });
    fed(world, event(2, 'claim'));
    assert.deepStrictEqual(world.plan(), { batches: [batchOf('app#2', 'building', issue(2)), batchOf('one', 'waiting', issue(1)), C] }, 'the split');
    assert.deepStrictEqual(outLines(ran(world, ['go', '1'])), ['one: building']);
    assert.deepStrictEqual(world.plan(), { batches: [batchOf('app#2', 'building', issue(2)), batchOf('one', 'building', issue(1)), C] });
  });
});

describe('workkit batch: a number the session\'s list lacks', () => {
  const CALLS = [['go', '1'], ['edit', '1', ...RENAME], ['move', '1', '2'], ['add', '9', '--batch', '1']];

  test('a session that ran no show, beside another session and a terminal that did: go 1, edit 1, move 1 2 and add --batch 1 are each refused, the file as it was', () => {
    const world = shownWorld({ issues: BOARD, plans: { app: THREE } });
    world.show({ session: TWO });
    for (const args of CALLS) refused(world, args, UNLISTED(1), { session: ONE });
  });

  test('a session whose last show was of another repo\'s work folder: the same four are refused', () => {
    const world = mkBatchWorld({ issues: BOARD, plans: { app: THREE, lib: { batches: [batchOf('theirs', 'waiting', issue(5, LIB)), batchOf('also theirs', 'waiting', issue(6, LIB))] } } });
    world.show({ session: ONE });
    world.hold('lib', ONE);
    world.show({ session: ONE });
    world.hold('app', ONE);
    for (const args of CALLS) refused(world, args, UNLISTED(1), { session: ONE });
  });

  test('a list that cannot be saved, a file standing where its folder goes: show says so, exits 1 and prints no row', () => {
    const world = mkBatchWorld({ issues: BOARD, plans: { app: THREE } });
    const folder = path.dirname(world.listFile());
    fs.mkdirSync(path.dirname(folder), { recursive: true });
    fs.writeFileSync(folder, '');
    const res = world.run(['show']);
    assert.strictEqual(res.code, 1, `exit 1 (${said(res)})`);
    assert.match(res.err, /^batch: ./m, 'the failure said');
    assert.deepStrictEqual(outLines(res), []);
  });
});

describe('workkit batch: a move and the list', () => {
  test('a, b, c shown, then move 3 1: go 1 is refused until a show, after which it starts c', () => {
    const world = shownWorld({ issues: BOARD, plans: { app: THREE } });
    ran(world, ['move', '3', '1']);
    refused(world, ['go', '1'], UNLISTED(1));
    world.show();
    assert.deepStrictEqual(outLines(ran(world, ['go', '1'])), ['c: building']);
  });

  test('a, b, c shown, then move 2 2, its own place: the file text as it was, and go 1 starts a with no show between', () => {
    const world = shownWorld({ issues: BOARD, plans: { app: THREE } });
    const before = world.planText();
    ran(world, ['move', '2', '2']);
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
    assert.deepStrictEqual(outLines(ran(world, ['go', '1'])), ['a: building']);
  });

  test('waiting a, b, c, d shown, go 4, then move 3 2: c goes right ahead of b, so the file reads d, a, c, b; move 3 4, d now building, is refused before it', () => {
    const world = shownWorld({ issues: BOARD, plans: { app: FOUR } });
    ran(world, ['go', '4']);
    refused(world, ['move', '3', '4'], 'c is waiting and d is building; a batch moves only among those of its own status');
    assert.deepStrictEqual(outLines(ran(world, ['move', '3', '2'])), ['c: app#3']);
    assert.deepStrictEqual(world.plan(), { batches: [building(D), A, C, B] });
  });

  test('building a, waiting b and c shown, then move 2 1, refused: go 3 starts c with no show between', () => {
    const world = shownWorld({ issues: BOARD, plans: { app: { batches: [building(A), B, C] } } });
    const res = world.run(['move', '2', '1']);
    assert.strictEqual(res.code, 1, `move 2 1 is refused (${said(res)})`);
    assert.deepStrictEqual(outLines(ran(world, ['go', '3'])), ['c: building']);
  });
});

describe('workkit batch: an add that lists the open batches, and the list', () => {
  /** The add of app#4 naming no batch, its exit code asserted 1. */
  const listing = (world) => {
    const res = world.run(['add', '4', ...naming(LATE, LATE_WORDS)]);
    assert.strictEqual(res.code, 1, `the add exits 1 (${said(res)})`);
    return res;
  };

  test('a, b, c shown, go 2, then the listing add: add --batch 1 joins a, edit 2 renames b and go 3 starts c, the batches the show printed', () => {
    const world = shownWorld({ issues: BOARD, plans: { app: THREE } });
    ran(world, ['go', '2']);
    listing(world);
    for (const args of [['add', '4', '--batch', '1'], ['edit', '2', ...RENAME], ['go', '3']]) ran(world, args);
    assert.deepStrictEqual(world.plan(), { batches: [{ ...building(B), name: 'the renamed batch' }, building(C), batchOf('a', 'waiting', issue(1), issue(4))] });
  });

  test('a, b, c shown, then a new batch made: the number the listing add gives it starts nothing in a go, its printed call joins it, and after the next show a go starts it', () => {
    const world = shownWorld({ issues: BOARD, plans: { app: THREE } });
    ran(world, ADD_LATE);
    const call = joinCalls(listing(world)).at(-1);
    const before = world.plan();
    const n = call[call.indexOf('--batch') + 1];
    const early = world.run(['go', n]);
    assert.strictEqual(early.code, 1, `go ${n} exits 1 (${said(early)})`);
    assert.deepStrictEqual(world.plan(), before, `go ${n} starts nothing`);
    ran(world, call);
    assert.deepStrictEqual(world.plan(), { batches: [A, B, C, { ...batchOf(LATE, 'waiting', issue(9), issue(4)), description: LATE_WORDS }] }, 'the join');
    world.show();
    assert.deepStrictEqual(outLines(ran(world, ['go', '4'])), [`${LATE}: building`]);
  });
});

describe('workkit batch: two sessions on one plan', () => {
  /** Session one's show of a, b, c, then session two's show, move 3 1 and show, so two's list is c, a, b. */
  const twoLists = () => {
    const world = mkBatchWorld({ issues: BOARD, plans: { app: THREE } });
    world.show({ session: ONE });
    world.show({ session: TWO });
    ran(world, ['move', '3', '1'], { session: TWO });
    world.show({ session: TWO });
    return world;
  };

  test('session one shown a, b, c and session two c, a, b: one\'s go 1 starts a, and two\'s go 1 starts c', () => {
    const world = twoLists();
    assert.deepStrictEqual(outLines(ran(world, ['go', '1'], { session: ONE })), ['a: building']);
    assert.deepStrictEqual(outLines(ran(world, ['go', '1'], { session: TWO })), ['c: building']);
  });

  test('the same, then session two\'s second move: two\'s go 1 is refused, and one\'s go 1 still starts a', () => {
    const world = twoLists();
    ran(world, ['move', '1', 'last'], { session: TWO });
    refused(world, ['go', '1'], UNLISTED(1), { session: TWO });
    assert.deepStrictEqual(outLines(ran(world, ['go', '1'], { session: ONE })), ['a: building']);
  });

  test('session one shown a, b, c, d, then session two moves c ahead of b: one\'s move 3 2 exits 0 with the file as it was, and its go 1 starts a with no show between', () => {
    const world = mkBatchWorld({ issues: BOARD, plans: { app: FOUR } });
    world.show({ session: ONE });
    world.show({ session: TWO });
    ran(world, ['move', '3', '2'], { session: TWO });
    assert.deepStrictEqual(world.plan(), { batches: [A, C, B, D] }, 'session two\'s move');
    const before = world.planText();
    ran(world, ['move', '3', '2'], { session: ONE });
    assert.strictEqual(world.planText(), before, 'the plan file as it was');
    assert.deepStrictEqual(outLines(ran(world, ['go', '1'], { session: ONE })), ['a: building']);
  });

  test('session one shown waiting b with app#2, then session two adds app#9 to it: one\'s go 1 2 is refused whole, naming b and app#9, until its next show', () => {
    const world = mkBatchWorld({ issues: BOARD, plans: { app: THREE } });
    world.show({ session: ONE });
    world.show({ session: TWO });
    ran(world, ['add', '9', '--batch', '2'], { session: TWO });
    refused(world, ['go', '1', '2'], 'b holds app#9, which this session\'s last list did not show; run workkit batch show and ask for the go again', { session: ONE });
    world.show({ session: ONE });
    assert.deepStrictEqual(outLines(ran(world, ['go', '2'], { session: ONE })), ['b: building']);
  });

  test('waiting b shown with app#2 and app#9, then app#9 leaves it: go 2 starts b', () => {
    const world = shownWorld({ issues: BOARD, plans: { app: { batches: [A, batchOf('b', 'waiting', issue(2), issue(9)), C] } } });
    fed(world, event(9, 'leave'));
    assert.deepStrictEqual(outLines(ran(world, ['go', '2'])), ['b: building']);
  });
});

describe('batch feed: line, the number a batch line printed for another batch', () => {
  const listText = (world, session = ONE) => fs.readFileSync(world.listFile(session), 'utf8');
  /** The places of `session`'s list by the name their batch had in THREE, null for a blank one. */
  const listed = (world, session = ONE) => JSON.parse(listText(world, session)).batches.map((b) => b && 'abc'[b.issues[0].number - 1]);
  /** The feed told that the line of session one's prompt or stop printed `n` for the batch `id`. */
  const lineOp = (world, n, id) => ({ op: 'line', folder: world.folderOf('app'), session: ONE, n, id });
  const told = (world, n, id) => {
    const res = world.feed(lineOp(world, n, id));
    assert.strictEqual(res.code, 0, `the feed exits 0 (${said(res)})`);
  };

  /** Sessions one and two each shown a, b, c, then c started, so the line is c's under 1; c's id beside the world. */
  const cInFront = () => {
    const world = mkBatchWorld({ issues: BOARD, plans: { app: THREE } });
    world.show({ session: ONE });
    world.show({ session: TWO });
    ran(world, ['go', '3'], { session: ONE });
    return { world, c: world.ids()[0] };
  };

  test('a, b, c listed and the line\'s 1 printed for c: go 1 and edit 1 are refused, go 2 starts b, and session two\'s list is as it was', () => {
    const { world, c } = cInFront();
    const theirs = listText(world, TWO);
    told(world, 1, c);
    assert.deepStrictEqual(listed(world), [null, 'b', 'c']);
    refused(world, ['go', '1'], UNLISTED(1), { session: ONE });
    refused(world, ['edit', '1', ...RENAME], UNLISTED(1), { session: ONE });
    assert.deepStrictEqual(outLines(ran(world, ['go', '2'], { session: ONE })), ['b: building']);
    assert.strictEqual(listText(world, TWO), theirs);
  });

  test('a show that saved c, a, b before the line\'s 1 for c is judged: the new list stands whole', () => {
    const { world, c } = cInFront();
    world.show({ session: ONE });
    const before = listText(world);
    told(world, 1, c);
    assert.strictEqual(listText(world), before);
    assert.deepStrictEqual(listed(world), ['c', 'a', 'b']);
  });

  test('c gone and a show that saved a, b before the line\'s 1 for c is judged: the new list stands, less 1', () => {
    const { world, c } = cInFront();
    fed(world, event(3, 'leave'));
    world.show({ session: ONE });
    told(world, 1, c);
    assert.deepStrictEqual(listed(world), [null, 'b']);
  });

  test('the plan lock held by another process past the wait: the lock\'s line is said and the list is as it was', async (t) => {
    const { world, c } = cInFront();
    const before = listText(world);
    const lock = await world.holdLock(t);
    t.after(() => lock.release());
    const res = await endedRun(world.startFeed(lineOp(world, 1, c), { env: { WORKKIT_LOCK_TIMEOUT: '500' } }));
    assert.ok(`${res.out}${res.err}`.includes('was not free'), said(res));
    assert.strictEqual(listText(world), before);
  });

  test('a request with no n, an n that is no whole number above 0, or no id: exit 2 with a line on stderr, and the list as it was', () => {
    const { world, c } = cInFront();
    const before = listText(world);
    for (const [n, id] of [[undefined, c], ['1', c], [0, c], [1.5, c], [1, undefined]]) {
      const res = world.feed(lineOp(world, n, id));
      assert.strictEqual(res.code, 2, `n ${JSON.stringify(n)}, id ${id}: exit 2 (${said(res)})`);
      assert.notStrictEqual(res.err.trim(), '', `n ${JSON.stringify(n)}, id ${id}: a usage line`);
    }
    assert.strictEqual(listText(world), before);
  });
});

describe('workkit batch: the numbers a line prints', () => {
  // The plan shown as a to f: a complete, b building, the rest waiting, e holding app#5 with no Spec yet.
  const STAGES = { 1: 'status:qa', 2: 'status:building', 5: 'status:inbox' };
  const ISSUES = { [APP]: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ghIssue(n, [STAGES[n] ?? 'status:specced'])) };
  const SIX = { batches: [batchOf('a', 'complete', issue(1)), batchOf('b', 'building', issue(2)), C, D, batchOf('e', 'waiting', issue(5)), batchOf('f', 'waiting', issue(6))] };

  // Each call in turn on the one list, its exit code, and what it is. After the first go, batch 3 sits at place 4 and batch 4 at 3.
  const ROWS = [
    ['a go', ['go', '4'], 0],
    ['a go on a batch building already', ['go', '4'], 0],
    ['a go on a complete batch', ['go', '1'], 0],
    ['a go on a batch holding an issue with no Spec', ['go', '5'], 1],
    ['a rename', ['edit', '3', ...RENAME], 0],
    ['a description', ['edit', '3', '--description', 'the third batch described in words'], 0],
    ['an add to a batch', ['add', '7', '--batch', '3'], 0],
    ['an add of an issue that batch holds', ['add', '7', '--batch', '3'], 1],
    ['an add to a complete batch', ['add', '8', '--batch', '1'], 1],
    ['an add naming a batch that has a name', ['add', '8', '--batch', '3', ...naming(LATE, LATE_WORDS)], 1],
    ['a new batch of an issue another batch holds', ['add', '6', '--new', ...naming(LATE, LATE_WORDS)], 1],
    ['a new batch', ['add', '8', '--new', ...naming(LATE, LATE_WORDS)], 0],
    ['a go on a batch holding an issue the list did not show', ['go', '3'], 1],
    ['a move out of its group', ['move', '3', '1'], 1],
    ['a place past the list', ['move', '3', '9'], 1],
    ['a remove that empties a batch', ['remove', '6'], 0],
    ['a go on a batch that left', ['go', '6'], 0],
    ['an edit of a batch that left', ['edit', '6', ...RENAME], 1],
    ['a number past the list', ['edit', '9', ...RENAME], 1],
    ['a move', ['move', '3', 'last'], 0],
    ['a number after a move', ['go', '3'], 1],
  ];

  test('after one show, each verb\'s lines, its refusals among them: no number but the ones the call gave, an issue\'s own number aside', () => {
    const world = shownWorld({ issues: ISSUES, plans: { app: SIX } });
    const unasked = ROWS.flatMap(([what, args, code]) => {
      const res = world.run(args);
      assert.strictEqual(res.code, code, `${what}, ${args.join(' ')}: exit ${code} (${said(res)})`);
      const numbers = `${res.out}${res.err}`.replace(/\S*#\d+/g, '').match(/\d+/g) ?? [];
      return numbers.some((n) => !args.includes(n)) ? [`${what}: ${said(res)}`] : [];
    });
    assert.deepStrictEqual(unasked, []);
  });
});

describe('workkit batch: a plan file holding keys no plan defines', () => {
  const PLAN = idsOn(THREE);
  // The same plan under an older write: a count beside the batches, and a number on each.
  const OLD = { numbered: 4, batches: PLAN.batches.map((b, i) => ({ ...b, shown: i + 1 })) };
  const LEFT = event(3, 'leave');

  for (const [what, write, stamped, left] of [
    ['a show, which moves no issue in or out', (w) => w.show(), 'no stamps key', PLAN],
    ['the feed\'s leave of app#3', (w) => fed(w, LEFT), 'app#3\'s stamp alone', { batches: PLAN.batches.slice(0, 2), stamps: [{ repo: APP, number: 3, ms: LEFT.ms }] }],
  ]) {
    test(`numbered and shown, then ${what}: both are gone from the file, which holds ${stamped}, and the rest is as it was`, () => {
      const world = mkBatchWorld({ issues: BOARD, plans: { app: OLD } });
      write(world);
      assert.deepStrictEqual(JSON.parse(world.planText()), left);
    });
  }
});
