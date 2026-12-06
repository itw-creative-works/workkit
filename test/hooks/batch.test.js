// Tests for hooks/mods/batch.js, the batch plan's rules, pure over plain data: planOf (a plan file's text,
// read to its fields, a batch with no valid status waiting), currentIndex, batchLine and nextIndex (the batch
// in hand, the line's batch and the next), contextLine, stopNote, journalEvents (a Bash call's gh journal lines
// as claim, leave and park events), planAfter, plansAfter, planCaughtUp (GitHub's answers: leaves, shipped
// batches dropped, a claimed agent:ok issue moved apart, each status set, the complete batches first when a
// batch turned complete or back, a move held otherwise), admit, batchRefusal and unspecced (the issues a go
// refuses for); and batch-hook.js's batchPromptGather on an empty plan, over an in-memory io.
// Verbs and the program: test/scripts/batch/; wiring: test/mods/.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const {
  mods, ghEntry, planIssue, planBatch, ghView,
} = require('../lib/mods-inputs');

const batch = () => mods('batch');

// planIssue's own repo, and a second one.
const REPO = 'acme/repo';
const LIB = 'acme/lib';
const APP = 'acme/app';
const S = 'sess-1';
const T = 'sess-2';

const planWith = (...batches) => ({ batches });
const waiting = (name, ...issues) => planBatch(name, 'waiting', ...issues);
const building = (name, ...issues) => planBatch(name, 'building', ...issues);
const complete = (name, ...issues) => planBatch(name, 'complete', ...issues);
const event = (number, kind, repo = REPO) => ({ repo, number, kind });

/** GitHub's answer for one issue: its repo and number beside ghView's state and labels. */
const read = (number, view, repo = REPO) => ({ repo, number, ...view });

// A plan no rule may change: a write to it throws.
const frozen = (value) => {
  if (value && typeof value === 'object') {
    for (const v of Object.values(value)) frozen(v);
    Object.freeze(value);
  }
  return value;
};

/** The plan after each event in order. */
const after = (plan, events) => events.reduce((p, e) => batch().planAfter(p, e), plan);

/** One batch `name` of app issue `n`, at `status`. */
const one = (status, name, n) => planBatch(name, status, planIssue(n, APP));

const TAIL = 'on its own line at the top of your reply, under the stamp line when your output style opens with one.';
const SUGGEST = 'Unless the owner\'s message gives work, suggest the next step and start none of it: a ship of what is parked, then the next batch you propose from the open issues, triaged, specced and grouped on the owner\'s word.';

describe('batch: planOf', () => {
  test('a file in the old shape, a session on each batch and a stage on each issue: only name, status, repo and number are kept, each batch waiting', () => {
    const text = JSON.stringify({
      batches: [
        { name: 'first', session: S, issues: [{ repo: REPO, number: 12, stage: 'building' }, { repo: LIB, number: 7, stage: 'qa' }] },
        { name: 'second', session: null, issues: [{ repo: REPO, number: 14, stage: 'specced' }] },
      ],
    });
    assert.deepStrictEqual(batch().planOf(text), planWith(
      waiting('first', planIssue(12), planIssue(7, LIB)),
      waiting('second', planIssue(14)),
    ));
  });

  test('batches holding parked and no status, or a status of done, read as waiting with no parked; building and complete are kept', () => {
    const text = JSON.stringify({
      batches: [
        { name: 'a', parked: true, issues: [{ repo: REPO, number: 1 }] },
        { name: 'b', parked: false, issues: [{ repo: REPO, number: 2 }] },
        { name: 'c', status: 'done', issues: [{ repo: REPO, number: 3 }] },
        { name: 'd', status: 'building', issues: [{ repo: REPO, number: 4 }] },
        { name: 'e', status: 'complete', parked: false, issues: [{ repo: REPO, number: 5 }] },
      ],
    });
    assert.deepStrictEqual(batch().planOf(text), planWith(
      waiting('a', planIssue(1)),
      waiting('b', planIssue(2)),
      waiting('c', planIssue(3)),
      building('d', planIssue(4)),
      complete('e', planIssue(5)),
    ));
  });

  test('an absent or blank file is the empty plan; a text with no batches list throws', () => {
    for (const text of [null, '', '  \n']) assert.deepStrictEqual(batch().planOf(text), planWith(), JSON.stringify(text));
    assert.throws(() => batch().planOf('{ "queue": [] }'));
  });
});

describe('batch: currentIndex and batchLine', () => {
  test('three batches, complete, building and waiting: [Batch 2/3 • building]', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), building('b', planIssue(2)), waiting('c', planIssue(3))));
    assert.strictEqual(batch().currentIndex(plan), 1, 'the index');
    assert.strictEqual(batch().batchLine(plan), '[Batch 2/3 • building]');
  });

  test('three batches, complete, waiting and waiting, none building: [Batch 2/3 • waiting]', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), waiting('b', planIssue(2)), waiting('c', planIssue(3))));
    assert.strictEqual(batch().batchLine(plan), '[Batch 2/3 • waiting]');
  });

  test('three batches, all complete: no batch in hand, and the line is the last batch\'s, [Batch 3/3 • complete]', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), complete('b', planIssue(2)), complete('c', planIssue(3))));
    assert.strictEqual(batch().currentIndex(plan), -1, 'the index');
    assert.strictEqual(batch().lineIndex(plan), 2, 'the line\'s index');
    assert.strictEqual(batch().batchLine(plan), '[Batch 3/3 • complete]');
  });

  test('an empty plan: -1 and no line', () => {
    assert.strictEqual(batch().currentIndex(planWith()), -1, 'the index');
    assert.strictEqual(batch().lineIndex(planWith()), -1, 'the line\'s index');
    assert.strictEqual(batch().batchLine(planWith()), null, 'the line');
  });
});

describe('batch: nextIndex', () => {
  test('batch 1 complete, batches 2 and 3 waiting: the batch in hand is 2 and the next is 3', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), waiting('b', planIssue(2)), waiting('c', planIssue(3))));
    assert.strictEqual(batch().nextIndex(plan), 2);
  });

  test('batches 1 and 3 waiting, batch 2 complete: the complete batch is passed over, the next is 3', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1)), complete('b', planIssue(2)), waiting('c', planIssue(3))));
    assert.strictEqual(batch().nextIndex(plan), 2);
  });

  test('the batch in hand is the last not complete: -1', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), waiting('b', planIssue(2)), complete('c', planIssue(3))));
    assert.strictEqual(batch().nextIndex(plan), -1);
  });

  test('every batch complete, or an empty plan: -1', () => {
    assert.strictEqual(batch().nextIndex(planWith(complete('a', planIssue(1)), complete('b', planIssue(2)))), -1, 'every batch complete');
    assert.strictEqual(batch().nextIndex(planWith()), -1, 'an empty plan');
  });
});

describe('batch: contextLine', () => {
  test('batch 1 complete, batch 2 building and batch 3 waiting: the batch in hand, its direction, the next batch and the top-of-reply instruction, word for word', () => {
    const plan = frozen(planWith(complete('a', planIssue(1, APP)), building('b', planIssue(2, APP), planIssue(4, APP)), waiting('c', planIssue(3, APP))));
    assert.strictEqual(batch().contextLine(plan), `workkit batch: [Batch 2/3 • building] b: app#2, app#4. It is the batch in hand: build its issues in parallel groups and park them together. Next: [Batch 3/3 • waiting] c: app#3. Put [Batch 2/3 • building] ${TAIL}`);
  });

  test('four batches, waiting, complete, building and waiting: the line is [Batch 3/4 • building] and the next is [Batch 4/4 • waiting]', () => {
    const plan = frozen(planWith(one('waiting', 'a', 1), one('complete', 'b', 2), one('building', 'c', 3), one('waiting', 'd', 4)));
    assert.strictEqual(batch().batchLine(plan), '[Batch 3/4 • building]', 'the line');
    assert.ok(batch().contextLine(plan).includes('Next: [Batch 4/4 • waiting] d: app#4.'));
  });

  test('four batches, waiting, building, waiting and building: the line is [Batch 2/4 • building] and the next is [Batch 4/4 • building], passing the waiting batch 3', () => {
    const plan = frozen(planWith(one('waiting', 'a', 1), one('building', 'b', 2), one('waiting', 'c', 3), one('building', 'd', 4)));
    assert.strictEqual(batch().batchLine(plan), '[Batch 2/4 • building]', 'the line');
    assert.ok(batch().contextLine(plan).includes('Next: [Batch 4/4 • building] d: app#4.'));
  });

  test('batch 1 complete, batches 2 and 3 waiting: the batch in hand waits for the owner\'s go', () => {
    const plan = frozen(planWith(one('complete', 'a', 1), one('waiting', 'b', 2), one('waiting', 'c', 3)));
    assert.ok(batch().contextLine(plan).includes('[Batch 2/3 • waiting] b: app#2. It waits for the owner\'s go (workkit batch go 2): build none of it before then.'));
  });

  test('batch 1 waiting, batch 2 building and batch 3 complete: the line is [Batch 2/3 • building], and no batch behind it is left', () => {
    const plan = frozen(planWith(one('waiting', 'a', 1), one('building', 'b', 2), one('complete', 'c', 3)));
    assert.strictEqual(batch().batchLine(plan), '[Batch 2/3 • building]', 'the line');
    assert.ok(batch().contextLine(plan).includes('[Batch 2/3 • building] b: app#2. It is the batch in hand: build its issues in parallel groups and park them together. No batch behind it is left.'));
  });

  test('every batch complete: the every-batch-complete line and the suggestion, start none of it, word for word', () => {
    const plan = frozen(planWith(one('complete', 'a', 1), one('complete', 'b', 2), one('complete', 'c', 3)));
    assert.strictEqual(batch().contextLine(plan), `workkit batch: [Batch 3/3 • complete] c: app#3. Every batch of the plan is complete. ${SUGGEST} Put [Batch 3/3 • complete] ${TAIL}`);
  });

  test('an empty plan: no context line, so no suggestion', () => {
    assert.strictEqual(batch().contextLine(planWith()), null);
  });
});

describe('batch: batchPromptGather on an empty plan', () => {
  const ROOT = '/batch/repo';
  const PLAN = `${ROOT}/.workkit/agents/batch.json`;
  // The engine calls the gatherer makes, in memory; `now` and `run` count their calls.
  const world = (files) => {
    const held = new Map(Object.entries(files));
    const calls = { now: 0, run: 0, writes: [] };
    const io = {
      read: async (p) => (held.has(p) ? held.get(p) : null),
      write: async (p, text) => { calls.writes.push(p); held.set(p, text); },
      now: async () => { calls.now += 1; return 0; },
      run: async () => { calls.run += 1; return { exitCode: 0, stdout: '{}', stderr: '' }; },
      log: () => {},
    };
    return { io, calls };
  };

  for (const [what, files] of [['no plan file', {}], ['a plan file with no batch', { [PLAN]: '{ "batches": [] }\n' }]]) {
    test(`${what}: no context, no feed run, no clock read, and no refresh marker`, async () => {
      const w = world(files);
      assert.strictEqual(await mods('batch-hook').batchPromptGather(w.io, { HOME: '/batch/home' }, 'sess-1', ROOT), null, 'no context');
      assert.deepStrictEqual({ now: w.calls.now, run: w.calls.run }, { now: 0, run: 0 }, 'no clock read and no feed run');
      assert.deepStrictEqual(w.calls.writes.filter((p) => !p.includes('claude-batch-home')), [], 'no write but the session\'s marker');
    });
  }
});

describe('batch: stopNote', () => {
  const WORKING = frozen(planWith(
    complete('done', planIssue(9)),
    building('first', planIssue(12), planIssue(7, LIB)),
    waiting('second', planIssue(14)),
  ));
  const NOTE = 'workflow:batch: the reply did not hold [Batch 2/3 • building], the plan\'s line at this stop.';

  test('a reply without the line, or holding another batch\'s line, is the note naming the plan\'s line at the stop', () => {
    assert.strictEqual(batch().stopNote(WORKING, 'Parked #12 at qa.', false), NOTE, 'the line missing');
    assert.strictEqual(batch().stopNote(WORKING, '[Batch 3/3 • waiting]\nParked #12 at qa.', false), NOTE, 'another batch\'s line');
  });

  test('the line in the reply, a stop already continued, or an empty plan: no note', () => {
    assert.strictEqual(batch().stopNote(WORKING, '[Batch 2/3 • building]\nParked #12 at qa.', false), null, 'the line present');
    assert.strictEqual(batch().stopNote(WORKING, 'Parked #12 at qa.', true), null, 'a stop already continued');
    assert.strictEqual(batch().stopNote(planWith(), 'Parked #12 at qa.', false), null, 'an empty plan');
  });
});

describe('batch: journalEvents', () => {
  test('building is a claim; backlog and blocked a leave; qa, complete and a close a park; inbox and specced no event', () => {
    const lines = [
      ghEntry({ repo: REPO, numbers: [1], add: ['status:building', 'agent:claimed'], remove: ['status:specced'] }),
      ghEntry({ repo: LIB, numbers: [2, 3], add: ['status:qa'], remove: ['status:building'] }),
      ghEntry({ repo: REPO, numbers: [4], add: ['status:specced'] }),
      ghEntry({ repo: REPO, numbers: [5], add: ['status:complete'] }),
      ghEntry({ repo: REPO, numbers: [6], add: ['status:inbox'] }),
      ghEntry({ repo: REPO, numbers: [7], add: ['status:backlog'] }),
      ghEntry({ repo: REPO, numbers: [8], add: ['status:blocked'] }),
      ghEntry({ repo: LIB, numbers: [9], sub: 'close' }),
    ];
    assert.deepStrictEqual(batch().journalEvents(lines), [
      { repo: REPO, number: 1, kind: 'claim', session: S },
      { repo: LIB, number: 2, kind: 'park', session: S },
      { repo: LIB, number: 3, kind: 'park', session: S },
      { repo: REPO, number: 5, kind: 'park', session: S },
      { repo: REPO, number: 7, kind: 'leave', session: S },
      { repo: REPO, number: 8, kind: 'leave', session: S },
      { repo: LIB, number: 9, kind: 'park', session: S },
    ]);
  });

  test('each event carries the session its line names, and null for a line naming none', () => {
    const lines = [
      ghEntry({ numbers: [1], add: ['status:building'], session: T }),
      ghEntry({ numbers: [2], add: ['status:qa'], session: '' }),
    ];
    assert.deepStrictEqual(batch().journalEvents(lines), [
      { repo: REPO, number: 1, kind: 'claim', session: T },
      { repo: REPO, number: 2, kind: 'park', session: null },
    ]);
  });

  test('an edit adding no status label, a removal alone and a comment are no event', () => {
    const lines = [
      ghEntry({ numbers: [1], add: ['priority:high'] }),
      ghEntry({ numbers: [2], remove: ['status:building'] }),
      ghEntry({ numbers: [3], sub: 'comment' }),
    ];
    assert.deepStrictEqual(batch().journalEvents(lines), []);
  });
});

describe('batch: planAfter', () => {
  test('a claim of an unlisted issue: a new last batch of its own at building, named by its short form', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1)), complete('b', planIssue(2))));
    assert.deepStrictEqual(after(plan, [event(21, 'claim')]), planWith(
      waiting('a', planIssue(1)),
      complete('b', planIssue(2)),
      building('repo#21', planIssue(21)),
    ));
    assert.deepStrictEqual(after(planWith(), [event(5, 'claim', LIB)]), planWith(building('lib#5', planIssue(5, LIB))), 'an empty plan');
  });

  test('a claim of a listed issue and a park change nothing', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1), planIssue(2)), waiting('b', planIssue(3))));
    for (const e of [event(1, 'claim'), event(3, 'claim'), event(2, 'park'), event(3, 'park')]) {
      assert.deepStrictEqual(after(plan, [e]), plan, `${e.kind} of #${e.number}`);
    }
  });

  test('a leave takes the issue out, and a batch it leaves empty goes with it', () => {
    const plan = frozen(planWith(
      waiting('a', planIssue(1), planIssue(2)),
      complete('b', planIssue(3)),
      waiting('c', planIssue(4)),
    ));
    assert.deepStrictEqual(after(plan, [event(2, 'leave')]), planWith(
      waiting('a', planIssue(1)),
      complete('b', planIssue(3)),
      waiting('c', planIssue(4)),
    ), 'a batch keeping another issue');
    const emptied = after(plan, [event(4, 'leave')]);
    assert.deepStrictEqual(emptied, planWith(waiting('a', planIssue(1), planIssue(2)), complete('b', planIssue(3))), 'the emptied batch gone');
    assert.strictEqual(batch().batchLine(emptied), '[Batch 1/2 • waiting]', 'the count shrank');
  });

  test('case 43: a repo in another letter case is the same repo: a leave of Acme/App#3 takes out acme/app#3, and a claim of it adds nothing', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1), planIssue(3, APP))));
    assert.deepStrictEqual(after(plan, [event(3, 'leave', 'Acme/App')]), planWith(waiting('a', planIssue(1))), 'the leave');
    assert.deepStrictEqual(after(plan, [event(3, 'claim', 'Acme/App')]), plan, 'the claim of a listed issue');
  });

  test('an issue is its repo and its number: a leave of the same number in another repo, or of an unlisted issue, moves nothing', () => {
    const plan = frozen(planWith(waiting('a', planIssue(12), planIssue(13, LIB))));
    for (const e of [event(12, 'leave', LIB), event(13, 'leave'), event(9, 'leave')]) {
      assert.deepStrictEqual(after(plan, [e]), plan, `${e.repo}#${e.number}`);
    }
  });
});

describe('batch: plansAfter, every plan on the machine', () => {
  // The session's own plan first, then a roster repo's.
  const OWN = frozen(planWith(waiting('a', planIssue(1))));
  const THEIRS = frozen(planWith(waiting('b', planIssue(7, LIB), planIssue(8, LIB))));
  const by = (e, session) => ({ ...e, session });

  test('a leave of an issue the second plan lists: only that plan moves', () => {
    assert.deepStrictEqual(batch().plansAfter([OWN, THEIRS], [by(event(7, 'leave', LIB), T)], S), [
      OWN,
      planWith(waiting('b', planIssue(8, LIB))),
    ]);
  });

  test('a claim no plan lists by the chain\'s own session: the first plan gains a new last batch at building', () => {
    assert.deepStrictEqual(batch().plansAfter([OWN, THEIRS], [by(event(21, 'claim'), S)], S), [
      planWith(waiting('a', planIssue(1)), building('repo#21', planIssue(21))),
      THEIRS,
    ]);
  });

  test('a claim no plan lists by another session, by none, or by none in a chain with no session: no plan moves', () => {
    const shapes = [['another session', T, S], ['no session', null, S], ['no session, the chain none', null, null]];
    for (const [shape, from, chain] of shapes) {
      assert.deepStrictEqual(batch().plansAfter([OWN, THEIRS], [by(event(21, 'claim'), from)], chain), [OWN, THEIRS], shape);
    }
  });

  test('a leave of an issue two plans list moves both, in their order', () => {
    const first = frozen(planWith(waiting('a', planIssue(5), planIssue(4))));
    const second = frozen(planWith(waiting('b', planIssue(5), planIssue(6))));
    assert.deepStrictEqual(batch().plansAfter([first, second], [by(event(5, 'leave'), S)], S), [
      planWith(waiting('a', planIssue(4))),
      planWith(waiting('b', planIssue(6))),
    ]);
  });
});

describe('batch: planCaughtUp, what leaves', () => {
  test('an open issue at status:inbox stays in its batch', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1), planIssue(2))));
    const seen = [read(1, ghView('OPEN', 'status:inbox')), read(2, ghView('OPEN', 'status:specced'))];
    assert.deepStrictEqual(batch().planCaughtUp(plan, seen), plan);
  });

  test('an open issue at backlog, blocked or with no status label leaves, and a batch it empties goes with it', () => {
    const plan = frozen(planWith(
      waiting('a', planIssue(1), planIssue(2), planIssue(3, LIB)),
      waiting('b', planIssue(4), planIssue(5)),
      waiting('c', planIssue(6)),
    ));
    const seen = [
      read(1, ghView('OPEN', 'status:specced')),
      read(2, ghView('OPEN', 'status:backlog')),
      read(3, ghView('OPEN', 'status:blocked'), LIB),
      read(4, ghView('OPEN', 'status:blocked')),
      read(5, ghView('OPEN', 'type:idea')),
      read(6, ghView('OPEN', 'status:specced')),
    ];
    const next = batch().planCaughtUp(plan, seen);
    assert.deepStrictEqual(next, planWith(waiting('a', planIssue(1)), waiting('c', planIssue(6))));
    assert.strictEqual(batch().batchLine(next), '[Batch 1/2 • waiting]', 'the count shrank');
  });

  test('batch 1 every issue read closed, batch 2 open: batch 1 is gone and batch 2 is batch 1', () => {
    const plan = frozen(planWith(building('a', planIssue(1), planIssue(2)), waiting('b', planIssue(3))));
    const seen = [read(1, ghView('CLOSED', 'status:complete')), read(2, ghView('CLOSED', 'status:qa')), read(3, ghView('OPEN', 'status:specced'))];
    const next = batch().planCaughtUp(plan, seen);
    assert.deepStrictEqual(next, planWith(waiting('b', planIssue(3))));
    assert.strictEqual(batch().batchLine(next), '[Batch 1/1 • waiting]', 'the line');
  });

  test('a batch with one issue closed and one at status:qa: it stays whole, complete', () => {
    const plan = frozen(planWith(building('a', planIssue(1), planIssue(2)), waiting('b', planIssue(3))));
    const seen = [read(1, ghView('CLOSED', 'status:complete')), read(2, ghView('OPEN', 'status:qa')), read(3, ghView('OPEN', 'status:specced'))];
    assert.deepStrictEqual(batch().planCaughtUp(plan, seen), planWith(complete('a', planIssue(1), planIssue(2)), waiting('b', planIssue(3))));
  });

  test('every listed issue read closed empties the plan, and the next add is [Batch 1/1 • waiting]', () => {
    const plan = frozen(planWith(complete('a', planIssue(1), planIssue(2)), building('b', planIssue(3, LIB))));
    const seen = [
      read(1, ghView('CLOSED', 'status:complete')),
      read(2, ghView('CLOSED', 'status:qa')),
      read(3, ghView('CLOSED', 'status:building'), LIB),
    ];
    const emptied = batch().planCaughtUp(plan, seen);
    assert.deepStrictEqual(emptied, planWith());
    const added = batch().admit(emptied, [read(9, ghView('OPEN', 'status:specced'))], {});
    assert.strictEqual(batch().batchLine(added), '[Batch 1/1 • waiting]', 'the next batch is batch 1');
  });
});

describe('batch: planCaughtUp, each batch\'s status', () => {
  test('a waiting batch whose every issue is read at qa, complete or closed: complete', () => {
    const plan = frozen(planWith(
      waiting('a', planIssue(1), planIssue(2), planIssue(3, LIB)),
      waiting('b', planIssue(4)),
    ));
    const seen = [
      read(1, ghView('OPEN', 'status:qa')),
      read(2, ghView('OPEN', 'status:complete')),
      read(3, ghView('CLOSED', 'status:complete'), LIB),
      read(4, ghView('OPEN', 'status:specced')),
    ];
    const next = batch().planCaughtUp(plan, seen);
    assert.deepStrictEqual(next, planWith(complete('a', planIssue(1), planIssue(2), planIssue(3, LIB)), waiting('b', planIssue(4))));
    assert.strictEqual(batch().batchLine(next), '[Batch 2/2 • waiting]', 'the line');
  });

  test('a waiting batch with one issue read at status:building: building', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1), planIssue(2))));
    const seen = [read(1, ghView('OPEN', 'status:qa')), read(2, ghView('OPEN', 'status:building'))];
    assert.deepStrictEqual(batch().planCaughtUp(plan, seen), planWith(building('a', planIssue(1), planIssue(2))));
  });

  test('a complete batch with one issue read at status:specced: building', () => {
    const plan = frozen(planWith(complete('a', planIssue(1), planIssue(2)), waiting('b', planIssue(3))));
    const seen = [read(1, ghView('OPEN', 'status:specced')), read(2, ghView('OPEN', 'status:qa')), read(3, ghView('OPEN', 'status:specced'))];
    const next = batch().planCaughtUp(plan, seen);
    assert.deepStrictEqual(next, planWith(building('a', planIssue(1), planIssue(2)), waiting('b', planIssue(3))));
    assert.strictEqual(batch().batchLine(next), '[Batch 1/2 • building]', 'the line');
  });

  test('a complete batch with one issue read closed and one read open at status:inbox: waiting', () => {
    const plan = frozen(planWith(complete('a', planIssue(1), planIssue(2))));
    const seen = [read(1, ghView('CLOSED', 'status:complete')), read(2, ghView('OPEN', 'status:inbox'))];
    const next = batch().planCaughtUp(plan, seen);
    assert.deepStrictEqual(next, planWith(waiting('a', planIssue(1), planIssue(2))));
    assert.strictEqual(batch().batchLine(next), '[Batch 1/1 • waiting]', 'the line');
  });

  test('a complete batch with one issue not read and the rest read closed: still complete', () => {
    const plan = frozen(planWith(complete('a', planIssue(1), planIssue(2), planIssue(3))));
    const seen = [read(1, ghView('CLOSED', 'status:complete')), read(2, ghView('CLOSED', 'status:qa'))];
    assert.deepStrictEqual(batch().planCaughtUp(plan, seen), plan);
  });

  test('a building batch whose issues are read at status:specced and status:inbox: still building', () => {
    const plan = frozen(planWith(building('a', planIssue(1), planIssue(2))));
    const seen = [read(1, ghView('OPEN', 'status:specced')), read(2, ghView('OPEN', 'status:inbox'))];
    assert.deepStrictEqual(batch().planCaughtUp(plan, seen), plan);
  });

  test('a waiting batch whose issues are read at status:specced: still waiting', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1), planIssue(2))));
    const seen = [read(1, ghView('OPEN', 'status:specced')), read(2, ghView('OPEN', 'status:specced'))];
    assert.deepStrictEqual(batch().planCaughtUp(plan, seen), plan);
  });

  test('a batch whose one issue not at qa leaves: complete on what stays', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1), planIssue(2)), waiting('b', planIssue(3))));
    const seen = [read(1, ghView('OPEN', 'status:qa')), read(2, ghView('OPEN', 'status:blocked')), read(3, ghView('OPEN', 'status:specced'))];
    assert.deepStrictEqual(batch().planCaughtUp(plan, seen), planWith(complete('a', planIssue(1)), waiting('b', planIssue(3))));
  });

  test('a complete batch with one issue not read, one at status:building and one at qa: building', () => {
    const plan = frozen(planWith(complete('a', planIssue(1), planIssue(2), planIssue(3))));
    const seen = [read(2, ghView('OPEN', 'status:building')), read(3, ghView('OPEN', 'status:qa'))];
    assert.deepStrictEqual(batch().planCaughtUp(plan, seen), planWith(building('a', planIssue(1), planIssue(2), planIssue(3))));
  });

  test('one issue not read beside the rest at qa or closed: each batch keeps its status, and the plan does not empty', () => {
    const atQa = [read(1, ghView('OPEN', 'status:qa')), read(2, ghView('CLOSED', 'status:complete'))];
    for (const status of ['waiting', 'building', 'complete']) {
      const plan = frozen(planWith(planBatch('a', status, planIssue(1), planIssue(2), planIssue(3))));
      assert.deepStrictEqual(batch().planCaughtUp(plan, atQa), plan, status);
    }
    const closed = [read(1, ghView('CLOSED', 'status:qa')), read(2, ghView('CLOSED', 'status:complete'))];
    const wasWaiting = frozen(planWith(waiting('a', planIssue(1), planIssue(2), planIssue(3))));
    assert.deepStrictEqual(batch().planCaughtUp(wasWaiting, closed), wasWaiting, 'not emptied, not dropped');
  });
});

describe('batch: planCaughtUp, complete batches ahead of the rest', () => {
  test('building a, building b, and b\'s issue read at status:qa: b turns complete and comes first, and the line is [Batch 2/2 • building]', () => {
    const plan = frozen(planWith(building('a', planIssue(1)), building('b', planIssue(2))));
    const seen = [read(1, ghView('OPEN', 'status:building')), read(2, ghView('OPEN', 'status:qa'))];
    const next = batch().planCaughtUp(plan, seen);
    assert.deepStrictEqual(next, planWith(complete('b', planIssue(2)), building('a', planIssue(1))));
    assert.strictEqual(batch().batchLine(next), '[Batch 2/2 • building]', 'the line');
  });

  test('complete a, building b, waiting c, and c\'s issues all read at status:qa: c turns complete and moves to just after a, ahead of b', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), building('b', planIssue(2)), waiting('c', planIssue(3), planIssue(4))));
    const seen = [
      read(1, ghView('OPEN', 'status:qa')),
      read(2, ghView('OPEN', 'status:building')),
      read(3, ghView('OPEN', 'status:qa')),
      read(4, ghView('OPEN', 'status:qa')),
    ];
    assert.deepStrictEqual(batch().planCaughtUp(plan, seen), planWith(
      complete('a', planIssue(1)),
      complete('c', planIssue(3), planIssue(4)),
      building('b', planIssue(2)),
    ));
  });

  test('complete a, complete b, building c, and a\'s issue read back at status:building: a turns building and moves to just after b, ahead of c', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), complete('b', planIssue(2)), building('c', planIssue(3))));
    const seen = [
      read(1, ghView('OPEN', 'status:building')),
      read(2, ghView('OPEN', 'status:qa')),
      read(3, ghView('OPEN', 'status:building')),
    ];
    assert.deepStrictEqual(batch().planCaughtUp(plan, seen), planWith(
      complete('b', planIssue(2)),
      building('a', planIssue(1)),
      building('c', planIssue(3)),
    ));
  });

  test('waiting a, building b, waiting c, building d, none complete: the order as it was', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1)), building('b', planIssue(2)), waiting('c', planIssue(3)), building('d', planIssue(4))));
    const seen = [
      read(1, ghView('OPEN', 'status:specced')),
      read(2, ghView('OPEN', 'status:building')),
      read(3, ghView('OPEN', 'status:specced')),
      read(4, ghView('OPEN', 'status:building')),
    ];
    assert.deepStrictEqual(batch().planCaughtUp(plan, seen), plan);
  });
});

describe('batch: planCaughtUp, a move holds until a batch crosses the complete line', () => {
  const [a, b, c, d] = [1, 2, 3, 4].map((n) => planIssue(n));
  const SORTED = frozen(planWith(complete('a', a), complete('b', b), building('c', c), building('d', d)));
  // GitHub's answers that change no status: a's and b's issues at qa, c's and d's at building.
  const at = (labels) => labels.map((label, i) => read(i + 1, ghView('OPEN', label)));
  const SAME = at(['status:qa', 'status:qa', 'status:building', 'status:building']);

  test('complete a, complete b, building c, building d, batch 4 moved to place 1, and a catch-up that changes no status: the plan stays d, a, b, c, and the line is [Batch 1/4 • building]', () => {
    const moved = frozen(batch().planMoved(SORTED, 4, 1));
    assert.deepStrictEqual(moved, planWith(building('d', d), complete('a', a), complete('b', b), building('c', c)), 'the move');
    const next = batch().planCaughtUp(moved, SAME);
    assert.deepStrictEqual(next, moved);
    assert.strictEqual(batch().batchLine(next), '[Batch 1/4 • building]', 'the line');
  });

  test('the same plan with batch 1 moved to place 4, and a catch-up that changes no status: the plan stays b, c, d, a', () => {
    const moved = frozen(batch().planMoved(SORTED, 1, 4));
    assert.deepStrictEqual(moved, planWith(complete('b', b), building('c', c), building('d', d), complete('a', a)), 'the move');
    assert.deepStrictEqual(batch().planCaughtUp(moved, SAME), moved);
  });

  test('building d, complete a, complete b, building c, and c\'s issue read at status:qa: c turns complete, the plan re-sorts to a, b, c, d with the line [Batch 4/4 • building], and a second catch-up leaves it so', () => {
    const plan = frozen(planWith(building('d', d), complete('a', a), complete('b', b), building('c', c)));
    const seen = at(['status:qa', 'status:qa', 'status:qa', 'status:building']);
    const sorted = planWith(complete('a', a), complete('b', b), complete('c', c), building('d', d));
    const next = frozen(batch().planCaughtUp(plan, seen));
    assert.deepStrictEqual(next, sorted);
    assert.strictEqual(batch().batchLine(next), '[Batch 4/4 • building]', 'the line');
    assert.deepStrictEqual(batch().planCaughtUp(next, seen), sorted, 'the second catch-up');
  });

  test('building d, complete a, complete b, building c, and a\'s issue read back at status:building: a turns building and the plan re-sorts to b, d, a, c', () => {
    const plan = frozen(planWith(building('d', d), complete('a', a), complete('b', b), building('c', c)));
    const seen = at(['status:building', 'status:qa', 'status:building', 'status:building']);
    assert.deepStrictEqual(batch().planCaughtUp(plan, seen), planWith(complete('b', b), building('d', d), building('a', a), building('c', c)));
  });

  test('waiting d, complete a, building c, and d\'s issue read at status:building: d turns building, no batch crossed, and the order is kept', () => {
    const plan = frozen(planWith(waiting('d', d), complete('a', a), building('c', c)));
    const seen = [read(4, ghView('OPEN', 'status:building')), read(1, ghView('OPEN', 'status:qa')), read(3, ghView('OPEN', 'status:building'))];
    assert.deepStrictEqual(batch().planCaughtUp(plan, seen), planWith(building('d', d), complete('a', a), building('c', c)));
  });
});

describe('batch: planCaughtUp, a claimed agent:ok issue moved apart', () => {
  const app = (n) => planIssue(n, APP);
  const at = (n, ...labels) => read(n, ghView('OPEN', ...labels), APP);

  test('a waiting batch of app#2 at status:specced and app#3 at status:building carrying agent:ok: app#3 moves to a new last batch app#3 at building, and the line is [Batch 2/2 • building]', () => {
    const plan = frozen(planWith(waiting('a', app(2), app(3))));
    const next = batch().planCaughtUp(plan, [at(2, 'status:specced'), at(3, 'status:building', 'agent:ok')]);
    assert.deepStrictEqual(next, planWith(waiting('a', app(2)), building('app#3', app(3))));
    assert.strictEqual(batch().batchLine(next), '[Batch 2/2 • building]', 'the line');
  });

  test('a waiting batch holding only app#3 at status:building carrying agent:ok: that batch goes building, and no batch is added', () => {
    const plan = frozen(planWith(waiting('a', app(3))));
    assert.deepStrictEqual(batch().planCaughtUp(plan, [at(3, 'status:building', 'agent:ok')]), planWith(building('a', app(3))));
  });

  test('a waiting batch of app#2 and app#3, both at status:building carrying agent:ok: app#2 moves to a batch of its own, app#3 keeps batch a, which goes building, and no batch is left empty', () => {
    const plan = frozen(planWith(waiting('a', app(2), app(3))));
    const seen = [at(2, 'status:building', 'agent:ok'), at(3, 'status:building', 'agent:ok')];
    assert.deepStrictEqual(batch().planCaughtUp(plan, seen), planWith(building('a', app(3)), building('app#2', app(2))));
  });

  test('a building batch of app#2 and app#3, app#3 at status:building carrying agent:ok: the plan as it was', () => {
    const plan = frozen(planWith(building('a', app(2), app(3))));
    assert.deepStrictEqual(batch().planCaughtUp(plan, [at(2, 'status:specced'), at(3, 'status:building', 'agent:ok')]), plan);
  });

  test('a waiting batch of app#2 and app#3 both at status:specced, app#3 carrying agent:ok and not claimed: the plan as it was', () => {
    const plan = frozen(planWith(waiting('a', app(2), app(3))));
    assert.deepStrictEqual(batch().planCaughtUp(plan, [at(2, 'status:specced'), at(3, 'status:specced', 'agent:ok')]), plan);
  });

  test('a waiting batch of app#2 at status:specced and app#3 at status:building with no agent:ok: that batch goes building, holding both', () => {
    const plan = frozen(planWith(waiting('a', app(2), app(3))));
    assert.deepStrictEqual(batch().planCaughtUp(plan, [at(2, 'status:specced'), at(3, 'status:building')]), planWith(building('a', app(2), app(3))));
  });
});

describe('batch: admit', () => {
  test('two issues at status:specced into an empty plan: one new batch, waiting, holding both, named by the first', () => {
    const plan = frozen(planWith());
    assert.deepStrictEqual(batch().admit(plan, [read(12, ghView('OPEN', 'status:specced', 'type:idea')), read(13, ghView('OPEN', 'status:specced'))], {}), planWith(
      waiting('repo#12', planIssue(12), planIssue(13)),
    ));
  });

  test('a name makes the new last batch carry it; a batch number adds to that batch', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), building('b', planIssue(2))));
    assert.deepStrictEqual(batch().admit(plan, [read(3, ghView('OPEN', 'status:specced')), read(4, ghView('OPEN', 'status:inbox'))], { name: 'the docs pass' }), planWith(
      complete('a', planIssue(1)),
      building('b', planIssue(2)),
      waiting('the docs pass', planIssue(3), planIssue(4)),
    ));
    assert.deepStrictEqual(batch().admit(plan, [read(5, ghView('OPEN', 'status:specced'), LIB)], { batch: 2 }), planWith(
      complete('a', planIssue(1)),
      building('b', planIssue(2), planIssue(5, LIB)),
    ));
  });

  test('a late member: app#5 at status:inbox into building batch 1 holding app#2 joins it, and the batch stays building', () => {
    const plan = frozen(planWith(building('a', planIssue(2, APP))));
    assert.deepStrictEqual(batch().admit(plan, [read(5, ghView('OPEN', 'status:inbox'), APP)], { batch: 1 }), planWith(
      building('a', planIssue(2, APP), planIssue(5, APP)),
    ));
  });

  test('every batch complete: one more add is the new last batch, and the line is [Batch 4/4 • waiting]', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), complete('b', planIssue(2)), complete('c', planIssue(3))));
    const added = batch().admit(plan, [read(4, ghView('OPEN', 'status:specced'))], {});
    assert.deepStrictEqual(added.batches[3], waiting('repo#4', planIssue(4)), 'the last batch');
    assert.strictEqual(batch().batchLine(added), '[Batch 4/4 • waiting]');
  });

  test('--batch naming a complete batch is refused with batch <n> is complete', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), waiting('b', planIssue(2))));
    const answer = batch().admit(plan, [read(3, ghView('OPEN', 'status:specced'))], { batch: 1 });
    assert.strictEqual(Array.isArray(answer), true, `the answer is the refusals, got: ${JSON.stringify(answer)}`);
    assert.ok(JSON.stringify(answer).includes('batch 1 is complete'));
  });

  test('backlog, blocked, closed, no status label and already held are each refused with a reason; the ready issue beside them is not admitted alone', () => {
    const plan = frozen(planWith(waiting('a', planIssue(30))));
    const bad = [
      [21, read(21, ghView('OPEN', 'status:backlog')), 'status:backlog'],
      [22, read(22, ghView('OPEN', 'status:blocked', 'type:bug')), 'status:blocked'],
      [23, read(23, ghView('CLOSED', 'status:qa')), 'closed'],
      [24, read(24, ghView('OPEN', 'type:idea')), 'it has no status label'],
      [30, read(30, ghView('OPEN', 'status:specced')), 'batch 1 holds it already'],
    ];
    for (const [number, gh, named] of bad) {
      const refusals = batch().admit(plan, [read(12, ghView('OPEN', 'status:specced')), gh], {});
      assert.strictEqual(Array.isArray(refusals), true, `#${number}: the answer is the refusals, got: ${JSON.stringify(refusals)}`);
      assert.deepStrictEqual(refusals.map((r) => ({ repo: r.repo, number: r.number })), [{ repo: REPO, number }], `#${number}: one refusal, for it alone`);
      const { reason } = refusals[0];
      assert.strictEqual(typeof reason === 'string' && reason.length > 0, true, `#${number}: a reason, got: ${JSON.stringify(reason)}`);
      assert.strictEqual(reason.includes(named), true, `#${number}: the reason names ${named}, got: ${reason}`);
    }
  });

  test('an issue is judged by its own repo: the same number refused in one repo is admitted from another', () => {
    const plan = frozen(planWith(waiting('a', planIssue(7))));
    assert.deepStrictEqual(batch().admit(plan, [read(7, ghView('OPEN', 'status:specced'), LIB)], {}), planWith(
      waiting('a', planIssue(7)),
      waiting('lib#7', planIssue(7, LIB)),
    ));
  });
});

describe('batch: batchRefusal, a batch number the plan lacks', () => {
  const TWO = frozen(planWith(waiting('a', planIssue(1)), waiting('b', planIssue(2))));

  test('batch 0 and a batch past the plan are refused, naming the number and the plan\'s count', () => {
    assert.ok(batch().batchRefusal(TWO, 0).includes('there is no batch 0; the plan holds 2'), 'batch 0');
    assert.ok(batch().batchRefusal(TWO, 3).includes('there is no batch 3; the plan holds 2'), 'one past the last');
  });

  test('a batch inside the plan, the first and the last, is no refusal', () => {
    assert.strictEqual(batch().batchRefusal(TWO, 1), null, 'the first');
    assert.strictEqual(batch().batchRefusal(TWO, 2), null, 'the last');
  });
});

describe('batch: unspecced, what a go on waiting batches refuses for', () => {
  const app = (n) => planIssue(n, APP);
  const at = (n, state, ...labels) => read(n, ghView(state, ...labels), APP);

  test('waiting batch 2 of app#2 at status:specced and app#3 at status:inbox: app#3 alone, at inbox', () => {
    const plan = frozen(planWith(building('a', app(1)), waiting('b', app(2), app(3))));
    const seen = [at(1, 'OPEN', 'status:building'), at(2, 'OPEN', 'status:specced'), at(3, 'OPEN', 'status:inbox')];
    assert.deepStrictEqual(batch().unspecced(plan, [2], seen), [{ repo: APP, number: 3, batch: 2, stage: 'inbox' }]);
  });

  test('waiting batch 2 of app#2 with no answer from GitHub: app#2, at ?', () => {
    const plan = frozen(planWith(building('a', app(1)), waiting('b', app(2))));
    assert.deepStrictEqual(batch().unspecced(plan, [2], [at(1, 'OPEN', 'status:building')]), [{ repo: APP, number: 2, batch: 2, stage: '?' }]);
  });

  test('building batch 1 holding a late member app#1 at status:inbox: none', () => {
    const plan = frozen(planWith(building('a', app(1))));
    assert.deepStrictEqual(batch().unspecced(plan, [1], [at(1, 'OPEN', 'status:inbox')]), []);
  });

  test('waiting batch 2 whose issues are at status:specced, status:qa, status:complete and closed: none', () => {
    const plan = frozen(planWith(building('a', app(1)), waiting('b', app(2), app(3), app(4), app(5))));
    const seen = [
      at(1, 'OPEN', 'status:building'),
      at(2, 'OPEN', 'status:specced'),
      at(3, 'OPEN', 'status:qa'),
      at(4, 'OPEN', 'status:complete'),
      at(5, 'CLOSED', 'status:inbox'),
    ];
    assert.deepStrictEqual(batch().unspecced(plan, [2], seen), []);
  });

  test('waiting batches 2 and 3 each holding one issue at status:inbox, named 3 then 2: batch 3\'s first, then batch 2\'s', () => {
    const plan = frozen(planWith(building('a', app(1)), waiting('b', app(2)), waiting('c', app(3))));
    const seen = [at(1, 'OPEN', 'status:building'), at(2, 'OPEN', 'status:inbox'), at(3, 'OPEN', 'status:inbox')];
    assert.deepStrictEqual(batch().unspecced(plan, [3, 2], seen), [
      { repo: APP, number: 3, batch: 3, stage: 'inbox' },
      { repo: APP, number: 2, batch: 2, stage: 'inbox' },
    ]);
  });
});
