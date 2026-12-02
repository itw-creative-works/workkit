// Tests for hooks/mods/batch.js, the batch plan's rules, pure over plain data:
// planOf (a plan file's text, read to its fields, a batch with no valid status waiting),
// currentIndex, batchLine and nextIndex (the batch in hand, the line's batch and the next),
// contextLine, stopBlock, journalEvents (a Bash call's gh journal lines as claim, leave
// and park events), planAfter (one event), plansAfter (the events over every plan on the
// machine), planCaughtUp (GitHub's answers: leaves, shipped batches dropped, each status set),
// admit (the issues `workkit batch add` takes, or its refusals) and batchRefusal.
// Verbs and the program: test/scripts/batch/; wiring: test/mods/.

const { describe, test, expect } = require('../lib/harness');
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

describe('batch: planOf', () => {
  test('a file in the old shape, a session on each batch and a stage on each issue: only name, status, repo and number are kept, each batch waiting', () => {
    const text = JSON.stringify({
      batches: [
        { name: 'first', session: S, issues: [{ repo: REPO, number: 12, stage: 'building' }, { repo: LIB, number: 7, stage: 'qa' }] },
        { name: 'second', session: null, issues: [{ repo: REPO, number: 14, stage: 'specced' }] },
      ],
    });
    expect(batch().planOf(text)).toEqual(planWith(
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
    expect(batch().planOf(text)).toEqual(planWith(
      waiting('a', planIssue(1)),
      waiting('b', planIssue(2)),
      waiting('c', planIssue(3)),
      building('d', planIssue(4)),
      complete('e', planIssue(5)),
    ));
  });

  test('an absent or blank file is the empty plan; a text with no batches list throws', () => {
    for (const text of [null, '', '  \n']) expect(batch().planOf(text), JSON.stringify(text)).toEqual(planWith());
    expect(() => batch().planOf('{ "queue": [] }')).toThrow();
  });
});

describe('batch: currentIndex and batchLine', () => {
  test('three batches, complete, building and waiting: [Batch 2/3 building]', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), building('b', planIssue(2)), waiting('c', planIssue(3))));
    expect(batch().currentIndex(plan), 'the index').toBe(1);
    expect(batch().batchLine(plan)).toBe('[Batch 2/3 building]');
  });

  test('three batches, complete, waiting and waiting, none building: [Batch 2/3 waiting]', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), waiting('b', planIssue(2)), waiting('c', planIssue(3))));
    expect(batch().batchLine(plan)).toBe('[Batch 2/3 waiting]');
  });

  test('three batches, all complete: no batch in hand, and the line is the last batch\'s, [Batch 3/3 complete]', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), complete('b', planIssue(2)), complete('c', planIssue(3))));
    expect(batch().currentIndex(plan), 'the index').toBe(-1);
    expect(batch().lineIndex(plan), 'the line\'s index').toBe(2);
    expect(batch().batchLine(plan)).toBe('[Batch 3/3 complete]');
  });

  test('an empty plan: -1, no line and no context line', () => {
    expect(batch().currentIndex(planWith()), 'the index').toBe(-1);
    expect(batch().lineIndex(planWith()), 'the line\'s index').toBe(-1);
    expect(batch().batchLine(planWith()), 'the line').toBeNull();
    expect(batch().contextLine(planWith()), 'the context line').toBeNull();
  });
});

describe('batch: nextIndex', () => {
  test('batch 1 complete, batches 2 and 3 waiting: the batch in hand is 2 and the next is 3', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), waiting('b', planIssue(2)), waiting('c', planIssue(3))));
    expect(batch().nextIndex(plan)).toBe(2);
  });

  test('batches 1 and 3 waiting, batch 2 complete: the complete batch is passed over, the next is 3', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1)), complete('b', planIssue(2)), waiting('c', planIssue(3))));
    expect(batch().nextIndex(plan)).toBe(2);
  });

  test('the batch in hand is the last not complete: -1', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), waiting('b', planIssue(2)), complete('c', planIssue(3))));
    expect(batch().nextIndex(plan)).toBe(-1);
  });

  test('every batch complete, or an empty plan: -1', () => {
    expect(batch().nextIndex(planWith(complete('a', planIssue(1)), complete('b', planIssue(2)))), 'every batch complete').toBe(-1);
    expect(batch().nextIndex(planWith()), 'an empty plan').toBe(-1);
  });
});

describe('batch: contextLine', () => {
  test('batch 1 complete, batch 2 building and batch 3 waiting: the batch in hand, its direction, the next batch and the top-of-reply instruction, word for word', () => {
    const plan = frozen(planWith(complete('a', planIssue(1, APP)), building('b', planIssue(2, APP), planIssue(4, APP)), waiting('c', planIssue(3, APP))));
    expect(batch().contextLine(plan)).toBe(`workkit batch: [Batch 2/3 building] b: app#2, app#4. It is the batch in hand: build its issues in parallel groups and park them together. Next: [Batch 3/3 waiting] c: app#3. Put [Batch 2/3 building] ${TAIL}`);
  });

  test('four batches, waiting, complete, building and waiting: the line is [Batch 3/4 building] and the next is [Batch 4/4 waiting]', () => {
    const plan = frozen(planWith(one('waiting', 'a', 1), one('complete', 'b', 2), one('building', 'c', 3), one('waiting', 'd', 4)));
    expect(batch().batchLine(plan), 'the line').toBe('[Batch 3/4 building]');
    expect(batch().contextLine(plan)).toContain('Next: [Batch 4/4 waiting] d: app#4.');
  });

  test('four batches, waiting, building, waiting and building: the line is [Batch 2/4 building] and the next is [Batch 4/4 building], passing the waiting batch 3', () => {
    const plan = frozen(planWith(one('waiting', 'a', 1), one('building', 'b', 2), one('waiting', 'c', 3), one('building', 'd', 4)));
    expect(batch().batchLine(plan), 'the line').toBe('[Batch 2/4 building]');
    expect(batch().contextLine(plan)).toContain('Next: [Batch 4/4 building] d: app#4.');
  });

  test('batch 1 complete, batches 2 and 3 waiting: the batch in hand waits for the owner\'s go', () => {
    const plan = frozen(planWith(one('complete', 'a', 1), one('waiting', 'b', 2), one('waiting', 'c', 3)));
    expect(batch().contextLine(plan)).toContain('[Batch 2/3 waiting] b: app#2. It waits for the owner\'s go (workkit batch go 2): build none of it before then.');
  });

  test('batch 1 waiting, batch 2 building and batch 3 complete: the line is [Batch 2/3 building], and no batch behind it is left', () => {
    const plan = frozen(planWith(one('waiting', 'a', 1), one('building', 'b', 2), one('complete', 'c', 3)));
    expect(batch().batchLine(plan), 'the line').toBe('[Batch 2/3 building]');
    expect(batch().contextLine(plan)).toContain('[Batch 2/3 building] b: app#2. It is the batch in hand: build its issues in parallel groups and park them together. No batch behind it is left.');
  });

  test('every batch complete: the every-batch-complete line, word for word', () => {
    const plan = frozen(planWith(one('complete', 'a', 1), one('complete', 'b', 2), one('complete', 'c', 3)));
    expect(batch().contextLine(plan)).toBe(`workkit batch: [Batch 3/3 complete] c: app#3. Every batch of the plan is complete. Put [Batch 3/3 complete] ${TAIL}`);
  });
});

describe('batch: stopBlock', () => {
  const WORKING = frozen(planWith(
    complete('done', planIssue(9)),
    building('first', planIssue(12), planIssue(7, LIB)),
    waiting('second', planIssue(14)),
  ));

  test('a reply without the line, or with another batch\'s, is blocked naming it; the line in the reply, a stop already continued, or an empty plan pass', () => {
    expect(batch().stopBlock(WORKING, 'Parked #12 at qa.', false), 'the line missing').toContain('[Batch 2/3 building]');
    expect(batch().stopBlock(WORKING, '[Batch 3/3 waiting]\nParked #12 at qa.', false), 'another batch\'s line').toContain('[Batch 2/3 building]');
    expect(batch().stopBlock(WORKING, '[Batch 2/3 building]\nParked #12 at qa.', false), 'the line present').toBeNull();
    expect(batch().stopBlock(WORKING, 'Parked #12 at qa.', true), 'a stop already continued').toBeNull();
    expect(batch().stopBlock(planWith(), 'Parked #12 at qa.', false), 'an empty plan').toBeNull();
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
    expect(batch().journalEvents(lines)).toEqual([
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
    expect(batch().journalEvents(lines)).toEqual([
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
    expect(batch().journalEvents(lines)).toEqual([]);
  });
});

describe('batch: planAfter', () => {
  test('a claim of an unlisted issue: a new last batch of its own at building, named by its short form', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1)), complete('b', planIssue(2))));
    expect(after(plan, [event(21, 'claim')])).toEqual(planWith(
      waiting('a', planIssue(1)),
      complete('b', planIssue(2)),
      building('repo#21', planIssue(21)),
    ));
    expect(after(planWith(), [event(5, 'claim', LIB)]), 'an empty plan').toEqual(planWith(building('lib#5', planIssue(5, LIB))));
  });

  test('a claim of a listed issue and a park change nothing', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1), planIssue(2)), waiting('b', planIssue(3))));
    for (const e of [event(1, 'claim'), event(3, 'claim'), event(2, 'park'), event(3, 'park')]) {
      expect(after(plan, [e]), `${e.kind} of #${e.number}`).toEqual(plan);
    }
  });

  test('a leave takes the issue out, and a batch it leaves empty goes with it', () => {
    const plan = frozen(planWith(
      waiting('a', planIssue(1), planIssue(2)),
      complete('b', planIssue(3)),
      waiting('c', planIssue(4)),
    ));
    expect(after(plan, [event(2, 'leave')]), 'a batch keeping another issue').toEqual(planWith(
      waiting('a', planIssue(1)),
      complete('b', planIssue(3)),
      waiting('c', planIssue(4)),
    ));
    const emptied = after(plan, [event(4, 'leave')]);
    expect(emptied, 'the emptied batch gone').toEqual(planWith(waiting('a', planIssue(1), planIssue(2)), complete('b', planIssue(3))));
    expect(batch().batchLine(emptied), 'the count shrank').toBe('[Batch 1/2 waiting]');
  });

  test('an issue is its repo and its number: a leave of the same number in another repo, or of an unlisted issue, moves nothing', () => {
    const plan = frozen(planWith(waiting('a', planIssue(12), planIssue(13, LIB))));
    for (const e of [event(12, 'leave', LIB), event(13, 'leave'), event(9, 'leave')]) {
      expect(after(plan, [e]), `${e.repo}#${e.number}`).toEqual(plan);
    }
  });
});

describe('batch: plansAfter, every plan on the machine', () => {
  // The session's own plan first, then a roster repo's.
  const OWN = frozen(planWith(waiting('a', planIssue(1))));
  const THEIRS = frozen(planWith(waiting('b', planIssue(7, LIB), planIssue(8, LIB))));
  const by = (e, session) => ({ ...e, session });

  test('a leave of an issue the second plan lists: only that plan moves', () => {
    expect(batch().plansAfter([OWN, THEIRS], [by(event(7, 'leave', LIB), T)], S)).toEqual([
      OWN,
      planWith(waiting('b', planIssue(8, LIB))),
    ]);
  });

  test('a claim no plan lists by the chain\'s own session: the first plan gains a new last batch at building', () => {
    expect(batch().plansAfter([OWN, THEIRS], [by(event(21, 'claim'), S)], S)).toEqual([
      planWith(waiting('a', planIssue(1)), building('repo#21', planIssue(21))),
      THEIRS,
    ]);
  });

  test('a claim no plan lists by another session, by none, or by none in a chain with no session: no plan moves', () => {
    const shapes = [['another session', T, S], ['no session', null, S], ['no session, the chain none', null, null]];
    for (const [shape, from, chain] of shapes) {
      expect(batch().plansAfter([OWN, THEIRS], [by(event(21, 'claim'), from)], chain), shape).toEqual([OWN, THEIRS]);
    }
  });

  test('a leave of an issue two plans list moves both, in their order', () => {
    const first = frozen(planWith(waiting('a', planIssue(5), planIssue(4))));
    const second = frozen(planWith(waiting('b', planIssue(5), planIssue(6))));
    expect(batch().plansAfter([first, second], [by(event(5, 'leave'), S)], S)).toEqual([
      planWith(waiting('a', planIssue(4))),
      planWith(waiting('b', planIssue(6))),
    ]);
  });
});

describe('batch: planCaughtUp, what leaves', () => {
  test('an open issue at status:inbox stays in its batch', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1), planIssue(2))));
    const seen = [read(1, ghView('OPEN', 'status:inbox')), read(2, ghView('OPEN', 'status:specced'))];
    expect(batch().planCaughtUp(plan, seen)).toEqual(plan);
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
    expect(next).toEqual(planWith(waiting('a', planIssue(1)), waiting('c', planIssue(6))));
    expect(batch().batchLine(next), 'the count shrank').toBe('[Batch 1/2 waiting]');
  });

  test('batch 1 every issue read closed, batch 2 open: batch 1 is gone and batch 2 is batch 1', () => {
    const plan = frozen(planWith(building('a', planIssue(1), planIssue(2)), waiting('b', planIssue(3))));
    const seen = [read(1, ghView('CLOSED', 'status:complete')), read(2, ghView('CLOSED', 'status:qa')), read(3, ghView('OPEN', 'status:specced'))];
    const next = batch().planCaughtUp(plan, seen);
    expect(next).toEqual(planWith(waiting('b', planIssue(3))));
    expect(batch().batchLine(next), 'the line').toBe('[Batch 1/1 waiting]');
  });

  test('a batch with one issue closed and one at status:qa: it stays whole, complete', () => {
    const plan = frozen(planWith(building('a', planIssue(1), planIssue(2)), waiting('b', planIssue(3))));
    const seen = [read(1, ghView('CLOSED', 'status:complete')), read(2, ghView('OPEN', 'status:qa')), read(3, ghView('OPEN', 'status:specced'))];
    expect(batch().planCaughtUp(plan, seen)).toEqual(planWith(complete('a', planIssue(1), planIssue(2)), waiting('b', planIssue(3))));
  });

  test('every listed issue read closed empties the plan, and the next add is [Batch 1/1 waiting]', () => {
    const plan = frozen(planWith(complete('a', planIssue(1), planIssue(2)), building('b', planIssue(3, LIB))));
    const seen = [
      read(1, ghView('CLOSED', 'status:complete')),
      read(2, ghView('CLOSED', 'status:qa')),
      read(3, ghView('CLOSED', 'status:building'), LIB),
    ];
    const emptied = batch().planCaughtUp(plan, seen);
    expect(emptied).toEqual(planWith());
    const added = batch().admit(emptied, [read(9, ghView('OPEN', 'status:specced'))], {});
    expect(batch().batchLine(added), 'the next batch is batch 1').toBe('[Batch 1/1 waiting]');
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
    expect(next).toEqual(planWith(complete('a', planIssue(1), planIssue(2), planIssue(3, LIB)), waiting('b', planIssue(4))));
    expect(batch().batchLine(next), 'the line').toBe('[Batch 2/2 waiting]');
  });

  test('a waiting batch with one issue read at status:building: building', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1), planIssue(2))));
    const seen = [read(1, ghView('OPEN', 'status:qa')), read(2, ghView('OPEN', 'status:building'))];
    expect(batch().planCaughtUp(plan, seen)).toEqual(planWith(building('a', planIssue(1), planIssue(2))));
  });

  test('a complete batch with one issue read at status:specced: building', () => {
    const plan = frozen(planWith(complete('a', planIssue(1), planIssue(2)), waiting('b', planIssue(3))));
    const seen = [read(1, ghView('OPEN', 'status:specced')), read(2, ghView('OPEN', 'status:qa')), read(3, ghView('OPEN', 'status:specced'))];
    const next = batch().planCaughtUp(plan, seen);
    expect(next).toEqual(planWith(building('a', planIssue(1), planIssue(2)), waiting('b', planIssue(3))));
    expect(batch().batchLine(next), 'the line').toBe('[Batch 1/2 building]');
  });

  test('a complete batch with one issue read closed and one read open at status:inbox: waiting', () => {
    const plan = frozen(planWith(complete('a', planIssue(1), planIssue(2))));
    const seen = [read(1, ghView('CLOSED', 'status:complete')), read(2, ghView('OPEN', 'status:inbox'))];
    const next = batch().planCaughtUp(plan, seen);
    expect(next).toEqual(planWith(waiting('a', planIssue(1), planIssue(2))));
    expect(batch().batchLine(next), 'the line').toBe('[Batch 1/1 waiting]');
  });

  test('a complete batch with one issue not read and the rest read closed: still complete', () => {
    const plan = frozen(planWith(complete('a', planIssue(1), planIssue(2), planIssue(3))));
    const seen = [read(1, ghView('CLOSED', 'status:complete')), read(2, ghView('CLOSED', 'status:qa'))];
    expect(batch().planCaughtUp(plan, seen)).toEqual(plan);
  });

  test('a building batch whose issues are read at status:specced and status:inbox: still building', () => {
    const plan = frozen(planWith(building('a', planIssue(1), planIssue(2))));
    const seen = [read(1, ghView('OPEN', 'status:specced')), read(2, ghView('OPEN', 'status:inbox'))];
    expect(batch().planCaughtUp(plan, seen)).toEqual(plan);
  });

  test('a waiting batch whose issues are read at status:specced: still waiting', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1), planIssue(2))));
    const seen = [read(1, ghView('OPEN', 'status:specced')), read(2, ghView('OPEN', 'status:specced'))];
    expect(batch().planCaughtUp(plan, seen)).toEqual(plan);
  });

  test('a batch whose one issue not at qa leaves: complete on what stays', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1), planIssue(2)), waiting('b', planIssue(3))));
    const seen = [read(1, ghView('OPEN', 'status:qa')), read(2, ghView('OPEN', 'status:blocked')), read(3, ghView('OPEN', 'status:specced'))];
    expect(batch().planCaughtUp(plan, seen)).toEqual(planWith(complete('a', planIssue(1)), waiting('b', planIssue(3))));
  });

  test('a complete batch with one issue not read, one at status:building and one at qa: building', () => {
    const plan = frozen(planWith(complete('a', planIssue(1), planIssue(2), planIssue(3))));
    const seen = [read(2, ghView('OPEN', 'status:building')), read(3, ghView('OPEN', 'status:qa'))];
    expect(batch().planCaughtUp(plan, seen)).toEqual(planWith(building('a', planIssue(1), planIssue(2), planIssue(3))));
  });

  test('one issue not read beside the rest at qa or closed: each batch keeps its status, and the plan does not empty', () => {
    const atQa = [read(1, ghView('OPEN', 'status:qa')), read(2, ghView('CLOSED', 'status:complete'))];
    for (const status of ['waiting', 'building', 'complete']) {
      const plan = frozen(planWith(planBatch('a', status, planIssue(1), planIssue(2), planIssue(3))));
      expect(batch().planCaughtUp(plan, atQa), status).toEqual(plan);
    }
    const closed = [read(1, ghView('CLOSED', 'status:qa')), read(2, ghView('CLOSED', 'status:complete'))];
    const wasWaiting = frozen(planWith(waiting('a', planIssue(1), planIssue(2), planIssue(3))));
    expect(batch().planCaughtUp(wasWaiting, closed), 'not emptied, not dropped').toEqual(wasWaiting);
  });
});

describe('batch: admit', () => {
  test('two issues at status:specced into an empty plan: one new batch, waiting, holding both, named by the first', () => {
    const plan = frozen(planWith());
    expect(batch().admit(plan, [read(12, ghView('OPEN', 'status:specced', 'type:idea')), read(13, ghView('OPEN', 'status:specced'))], {})).toEqual(planWith(
      waiting('repo#12', planIssue(12), planIssue(13)),
    ));
  });

  test('a name makes the new last batch carry it; a batch number adds to that batch', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), building('b', planIssue(2))));
    expect(batch().admit(plan, [read(3, ghView('OPEN', 'status:specced')), read(4, ghView('OPEN', 'status:inbox'))], { name: 'the docs pass' })).toEqual(planWith(
      complete('a', planIssue(1)),
      building('b', planIssue(2)),
      waiting('the docs pass', planIssue(3), planIssue(4)),
    ));
    expect(batch().admit(plan, [read(5, ghView('OPEN', 'status:specced'), LIB)], { batch: 2 })).toEqual(planWith(
      complete('a', planIssue(1)),
      building('b', planIssue(2), planIssue(5, LIB)),
    ));
  });

  test('every batch complete: one more add is the new last batch, and the line is [Batch 4/4 waiting]', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), complete('b', planIssue(2)), complete('c', planIssue(3))));
    const added = batch().admit(plan, [read(4, ghView('OPEN', 'status:specced'))], {});
    expect(added.batches[3], 'the last batch').toEqual(waiting('repo#4', planIssue(4)));
    expect(batch().batchLine(added)).toBe('[Batch 4/4 waiting]');
  });

  test('--batch naming a complete batch is refused with batch <n> is complete', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), waiting('b', planIssue(2))));
    const answer = batch().admit(plan, [read(3, ghView('OPEN', 'status:specced'))], { batch: 1 });
    expect(Array.isArray(answer), `the answer is the refusals, got: ${JSON.stringify(answer)}`).toBe(true);
    expect(JSON.stringify(answer)).toContain('batch 1 is complete');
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
      expect(Array.isArray(refusals), `#${number}: the answer is the refusals, got: ${JSON.stringify(refusals)}`).toBe(true);
      expect(refusals, `#${number}: one refusal, for it alone`).toMatchObject([{ repo: REPO, number }]);
      const { reason } = refusals[0];
      expect(typeof reason === 'string' && reason.length > 0, `#${number}: a reason, got: ${JSON.stringify(reason)}`).toBe(true);
      expect(reason.includes(named), `#${number}: the reason names ${named}, got: ${reason}`).toBe(true);
    }
  });

  test('an issue is judged by its own repo: the same number refused in one repo is admitted from another', () => {
    const plan = frozen(planWith(waiting('a', planIssue(7))));
    expect(batch().admit(plan, [read(7, ghView('OPEN', 'status:specced'), LIB)], {})).toEqual(planWith(
      waiting('a', planIssue(7)),
      waiting('lib#7', planIssue(7, LIB)),
    ));
  });
});

describe('batch: batchRefusal, a batch number the plan lacks', () => {
  const TWO = frozen(planWith(waiting('a', planIssue(1)), waiting('b', planIssue(2))));

  test('batch 0 and a batch past the plan are refused, naming the number and the plan\'s count', () => {
    expect(batch().batchRefusal(TWO, 0), 'batch 0').toContain('there is no batch 0; the plan holds 2');
    expect(batch().batchRefusal(TWO, 3), 'one past the last').toContain('there is no batch 3; the plan holds 2');
  });

  test('a batch inside the plan, the first and the last, is no refusal', () => {
    expect(batch().batchRefusal(TWO, 1), 'the first').toBeNull();
    expect(batch().batchRefusal(TWO, 2), 'the last').toBeNull();
  });
});
