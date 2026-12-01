// Tests for hooks/mods/batch.js, the batch plan's rules, pure over plain data:
// planOf (a plan file's text, read to its four fields), currentIndex, batchLine
// and nextIndex (the batch in hand and the next not parked), contextLine, stopBlock,
// journalEvents (a Bash call's gh journal lines as claim, leave and park events),
// planAfter (one event), plansAfter (the events over every plan on the machine),
// planCaughtUp (GitHub's answers: leaves, parked set both ways, the emptied plan),
// admit (the ready issues `workkit batch add` takes, or its refusals) and batchRefusal.
// Verbs and the program: test/scripts/batch/; wiring: test/mods/.

const { describe, test, expect } = require('../lib/harness');
const {
  mods, ghEntry, planIssue, planBatch, ghView,
} = require('../lib/mods-inputs');

const batch = () => mods('batch');

// planIssue's own repo, and a second one.
const REPO = 'acme/repo';
const LIB = 'acme/lib';
const S = 'sess-1';
const T = 'sess-2';

const planWith = (...batches) => ({ batches });
const open = (name, ...issues) => planBatch(name, false, ...issues);
const parked = (name, ...issues) => planBatch(name, true, ...issues);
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

describe('batch: planOf', () => {
  test('a file in the old shape, a session on each batch and a stage on each issue: only name, parked, repo and number are kept, parked false', () => {
    const text = JSON.stringify({
      batches: [
        { name: 'first', session: S, issues: [{ repo: REPO, number: 12, stage: 'building' }, { repo: LIB, number: 7, stage: 'qa' }] },
        { name: 'second', session: null, issues: [{ repo: REPO, number: 14, stage: 'specced' }] },
      ],
    });
    expect(batch().planOf(text)).toEqual(planWith(
      open('first', planIssue(12), planIssue(7, LIB)),
      open('second', planIssue(14)),
    ));
  });

  test('a batch marked parked keeps the mark', () => {
    const text = JSON.stringify({ batches: [{ name: 'first', parked: true, issues: [{ repo: REPO, number: 12 }] }] });
    expect(batch().planOf(text)).toEqual(planWith(parked('first', planIssue(12))));
  });

  test('an absent or blank file is the empty plan; a text with no batches list throws', () => {
    for (const text of [null, '', '  \n']) expect(batch().planOf(text), JSON.stringify(text)).toEqual(planWith());
    expect(() => batch().planOf('{ "queue": [] }')).toThrow();
  });
});

describe('batch: currentIndex and batchLine', () => {
  test('one, two, then three batches none parked: the line walks [Batch 1/1], [Batch 1/2], [Batch 1/3]', () => {
    const one = planWith(open('x', planIssue(1)));
    const two = planWith(open('x', planIssue(1)), open('y', planIssue(2)));
    const three = planWith(open('x', planIssue(1)), open('y', planIssue(2)), open('z', planIssue(3)));
    expect(batch().currentIndex(three), 'the index').toBe(0);
    expect([one, two, three].map((p) => batch().batchLine(p))).toEqual(['[Batch 1/1]', '[Batch 1/2]', '[Batch 1/3]']);
  });

  test('batch 2 parked first: the line stays [Batch 1/3]; batch 1 parked too: [Batch 3/3]', () => {
    const secondParked = planWith(open('x', planIssue(1)), parked('y', planIssue(2)), open('z', planIssue(3)));
    expect(batch().batchLine(secondParked)).toBe('[Batch 1/3]');
    const bothParked = planWith(parked('x', planIssue(1)), parked('y', planIssue(2)), open('z', planIssue(3)));
    expect(batch().currentIndex(bothParked), 'the index').toBe(2);
    expect(batch().batchLine(bothParked)).toBe('[Batch 3/3]');
  });

  test('every batch parked, or an empty plan: -1 and no line', () => {
    for (const [shape, plan] of [['every batch parked', planWith(parked('x', planIssue(1)), parked('y', planIssue(2)))], ['an empty plan', planWith()]]) {
      expect(batch().currentIndex(plan), `${shape}: the index`).toBe(-1);
      expect(batch().batchLine(plan), `${shape}: the line`).toBeNull();
    }
  });
});

describe('batch: nextIndex', () => {
  test('batch 1 parked, batches 2 and 3 not: the batch in hand is 2 and the next is 3', () => {
    const plan = frozen(planWith(parked('a', planIssue(1)), open('b', planIssue(2)), open('c', planIssue(3))));
    expect(batch().nextIndex(plan)).toBe(2);
  });

  test('batches 1 and 3 not parked, batch 2 parked: the parked batch is passed over, the next is 3', () => {
    const plan = frozen(planWith(open('a', planIssue(1)), parked('b', planIssue(2)), open('c', planIssue(3))));
    expect(batch().nextIndex(plan)).toBe(2);
  });

  test('the batch in hand is the last not parked: -1', () => {
    const plan = frozen(planWith(parked('a', planIssue(1)), open('b', planIssue(2)), parked('c', planIssue(3))));
    expect(batch().nextIndex(plan)).toBe(-1);
  });

  test('no batch in hand, every batch parked or an empty plan: -1', () => {
    expect(batch().nextIndex(planWith(parked('a', planIssue(1)), parked('b', planIssue(2)))), 'every batch parked').toBe(-1);
    expect(batch().nextIndex(planWith()), 'an empty plan').toBe(-1);
  });
});

describe('batch: contextLine and stopBlock', () => {
  const WORKING = frozen(planWith(
    parked('done', planIssue(9)),
    open('first', planIssue(12), planIssue(7, LIB)),
    open('second', planIssue(14)),
  ));
  const ALL_PARKED = frozen(planWith(parked('first', planIssue(12)), parked('second', planIssue(14))));
  const APP = 'acme/app';

  test('batch 1 parked, batches 2 and 3 not: the batch in hand, the direction, the next batch and the top-of-reply instruction, word for word', () => {
    const plan = frozen(planWith(parked('a', planIssue(1, APP)), open('b', planIssue(2, APP), planIssue(4, APP)), open('c', planIssue(3, APP))));
    expect(batch().contextLine(plan)).toBe('workkit batch: [Batch 2/3] b: app#2, app#4. The plan is the order of your issue work: this batch first, its issues built in parallel groups and parked together; then [Batch 3/3] c: app#3. Put [Batch 2/3] on its own line at the top of your reply, under the stamp line when your output style opens with one.');
  });

  test('batch 2 parked between two batches not parked: the line names [Batch 1/3] in hand and [Batch 3/3] next', () => {
    const plan = frozen(planWith(open('a', planIssue(1, APP)), parked('b', planIssue(2, APP)), open('c', planIssue(3, APP))));
    expect(batch().contextLine(plan)).toBe('workkit batch: [Batch 1/3] a: app#1. The plan is the order of your issue work: this batch first, its issues built in parallel groups and parked together; then [Batch 3/3] c: app#3. Put [Batch 1/3] on its own line at the top of your reply, under the stamp line when your output style opens with one.');
  });

  test('the batch in hand is the last not parked: the next-batch sentence is the last-batch sentence', () => {
    const plan = frozen(planWith(parked('a', planIssue(1, APP)), open('b', planIssue(2, APP), planIssue(4, APP)), parked('c', planIssue(3, APP))));
    expect(batch().contextLine(plan)).toBe('workkit batch: [Batch 2/3] b: app#2, app#4. The plan is the order of your issue work: this batch first, its issues built in parallel groups and parked together; it is the last of the plan. Put [Batch 2/3] on its own line at the top of your reply, under the stamp line when your output style opens with one.');
  });

  test('every batch parked, or an empty plan: no context line', () => {
    expect(batch().contextLine(ALL_PARKED), 'every batch parked').toBeNull();
    expect(batch().contextLine(planWith()), 'an empty plan').toBeNull();
  });

  test('stopBlock: a reply without the line is blocked naming it; the line in the reply, a stop already continued, or every batch parked pass', () => {
    expect(batch().stopBlock(WORKING, 'Parked #12 at qa.', false), 'the line missing').toContain('[Batch 2/3]');
    expect(batch().stopBlock(WORKING, '[Batch 1/3]\nParked #12 at qa.', false), 'another batch\'s line').toContain('[Batch 2/3]');
    expect(batch().stopBlock(WORKING, '[Batch 2/3]\nParked #12 at qa.', false), 'the line present').toBeNull();
    expect(batch().stopBlock(WORKING, 'Parked #12 at qa.', true), 'a stop already continued').toBeNull();
    expect(batch().stopBlock(ALL_PARKED, 'Parked #12 at qa.', false), 'every batch parked').toBeNull();
  });
});

describe('batch: journalEvents', () => {
  test('building is a claim; inbox, backlog and blocked a leave; qa, complete and a close a park; specced no event', () => {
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
      { repo: REPO, number: 6, kind: 'leave', session: S },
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
  test('a claim of an unlisted issue while another batch is not parked: a new last batch of its own, named by its short form', () => {
    const plan = frozen(planWith(open('a', planIssue(1)), parked('b', planIssue(2))));
    expect(after(plan, [event(21, 'claim')])).toEqual(planWith(
      open('a', planIssue(1)),
      parked('b', planIssue(2)),
      open('repo#21', planIssue(21)),
    ));
    expect(after(planWith(), [event(5, 'claim', LIB)]), 'an empty plan').toEqual(planWith(open('lib#5', planIssue(5, LIB))));
  });

  test('a claim of a listed issue and a park change nothing', () => {
    const plan = frozen(planWith(open('a', planIssue(1), planIssue(2)), open('b', planIssue(3))));
    for (const e of [event(1, 'claim'), event(3, 'claim'), event(2, 'park'), event(3, 'park')]) {
      expect(after(plan, [e]), `${e.kind} of #${e.number}`).toEqual(plan);
    }
  });

  test('a leave takes the issue out, and a batch it leaves empty goes with it', () => {
    const plan = frozen(planWith(
      open('a', planIssue(1), planIssue(2)),
      parked('b', planIssue(3)),
      open('c', planIssue(4)),
    ));
    expect(after(plan, [event(2, 'leave')]), 'a batch keeping another issue').toEqual(planWith(
      open('a', planIssue(1)),
      parked('b', planIssue(3)),
      open('c', planIssue(4)),
    ));
    const emptied = after(plan, [event(4, 'leave')]);
    expect(emptied, 'the emptied batch gone').toEqual(planWith(open('a', planIssue(1), planIssue(2)), parked('b', planIssue(3))));
    expect(batch().batchLine(emptied), 'the count shrank').toBe('[Batch 1/2]');
  });

  test('an issue is its repo and its number: a leave of the same number in another repo, or of an unlisted issue, moves nothing', () => {
    const plan = frozen(planWith(open('a', planIssue(12), planIssue(13, LIB))));
    for (const e of [event(12, 'leave', LIB), event(13, 'leave'), event(9, 'leave')]) {
      expect(after(plan, [e]), `${e.repo}#${e.number}`).toEqual(plan);
    }
  });
});

describe('batch: plansAfter, every plan on the machine', () => {
  // The session's own plan first, then a roster repo's.
  const OWN = frozen(planWith(open('a', planIssue(1))));
  const THEIRS = frozen(planWith(open('b', planIssue(7, LIB), planIssue(8, LIB))));
  const by = (e, session) => ({ ...e, session });

  test('a leave of an issue the second plan lists: only that plan moves', () => {
    expect(batch().plansAfter([OWN, THEIRS], [by(event(7, 'leave', LIB), T)], S)).toEqual([
      OWN,
      planWith(open('b', planIssue(8, LIB))),
    ]);
  });

  test('a claim no plan lists by the chain\'s own session: the first plan gains a new last batch', () => {
    expect(batch().plansAfter([OWN, THEIRS], [by(event(21, 'claim'), S)], S)).toEqual([
      planWith(open('a', planIssue(1)), open('repo#21', planIssue(21))),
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
    const one = frozen(planWith(open('a', planIssue(5), planIssue(4))));
    const two = frozen(planWith(open('b', planIssue(5), planIssue(6))));
    expect(batch().plansAfter([one, two], [by(event(5, 'leave'), S)], S)).toEqual([
      planWith(open('a', planIssue(4))),
      planWith(open('b', planIssue(6))),
    ]);
  });
});

describe('batch: planCaughtUp', () => {
  test('rule 1: an open issue at inbox, backlog, blocked or with no status label leaves, a batch it empties with it', () => {
    const plan = frozen(planWith(
      open('a', planIssue(1), planIssue(2), planIssue(3, LIB)),
      open('b', planIssue(4), planIssue(5)),
      open('c', planIssue(6)),
    ));
    const seen = [
      read(1, ghView('OPEN', 'status:building')),
      read(2, ghView('OPEN', 'status:inbox')),
      read(3, ghView('OPEN', 'status:backlog'), LIB),
      read(4, ghView('OPEN', 'status:blocked')),
      read(5, ghView('OPEN', 'type:idea')),
      read(6, ghView('OPEN', 'status:specced')),
    ];
    const next = batch().planCaughtUp(plan, seen);
    expect(next).toEqual(planWith(open('a', planIssue(1)), open('c', planIssue(6))));
    expect(batch().batchLine(next), 'the count shrank').toBe('[Batch 1/2]');
  });

  test('rule 2: three batches, every issue of batch 1 at qa, complete or closed: batch 1 parked and the line [Batch 2/3]', () => {
    const plan = frozen(planWith(
      open('a', planIssue(1), planIssue(2), planIssue(3, LIB)),
      open('b', planIssue(4)),
      open('c', planIssue(5)),
    ));
    const seen = [
      read(1, ghView('OPEN', 'status:qa')),
      read(2, ghView('OPEN', 'status:complete')),
      read(3, ghView('CLOSED', 'status:complete'), LIB),
      read(4, ghView('OPEN', 'status:building')),
      read(5, ghView('OPEN', 'status:specced')),
    ];
    const next = batch().planCaughtUp(plan, seen);
    expect(next).toEqual(planWith(
      parked('a', planIssue(1), planIssue(2), planIssue(3, LIB)),
      open('b', planIssue(4)),
      open('c', planIssue(5)),
    ));
    expect(batch().batchLine(next)).toBe('[Batch 2/3]');
  });

  test('rule 2 after rule 1: a batch whose one issue not at qa leaves is parked on what stays', () => {
    const plan = frozen(planWith(open('a', planIssue(1), planIssue(2)), open('b', planIssue(3))));
    const seen = [read(1, ghView('OPEN', 'status:qa')), read(2, ghView('OPEN', 'status:blocked')), read(3, ghView('OPEN', 'status:specced'))];
    expect(batch().planCaughtUp(plan, seen)).toEqual(planWith(parked('a', planIssue(1)), open('b', planIssue(3))));
  });

  test('a batch with one issue still at building is not parked', () => {
    const plan = frozen(planWith(open('a', planIssue(1), planIssue(2))));
    const seen = [read(1, ghView('OPEN', 'status:qa')), read(2, ghView('OPEN', 'status:building'))];
    expect(batch().planCaughtUp(plan, seen)).toEqual(plan);
  });

  test('a parked batch with one issue read at status:building or status:specced and the rest at qa: not parked, and the line is that batch\'s', () => {
    const plan = frozen(planWith(parked('a', planIssue(1), planIssue(2)), open('b', planIssue(3))));
    for (const label of ['status:building', 'status:specced']) {
      const seen = [read(1, ghView('OPEN', label)), read(2, ghView('OPEN', 'status:qa')), read(3, ghView('OPEN', 'status:specced'))];
      const next = batch().planCaughtUp(plan, seen);
      expect(next, label).toEqual(planWith(open('a', planIssue(1), planIssue(2)), open('b', planIssue(3))));
      expect(batch().batchLine(next), `${label}: the line`).toBe('[Batch 1/2]');
    }
  });

  test('a parked batch with one issue not read, one at status:building and one at qa: not parked', () => {
    const plan = frozen(planWith(parked('a', planIssue(1), planIssue(2), planIssue(3))));
    const seen = [read(2, ghView('OPEN', 'status:building')), read(3, ghView('OPEN', 'status:qa'))];
    expect(batch().planCaughtUp(plan, seen)).toEqual(planWith(open('a', planIssue(1), planIssue(2), planIssue(3))));
  });

  test('rule 3: every listed issue answered closed empties the plan, and the next batch added is [Batch 1/1]', () => {
    const plan = frozen(planWith(parked('a', planIssue(1), planIssue(2)), open('b', planIssue(3, LIB))));
    const seen = [
      read(1, ghView('CLOSED', 'status:complete')),
      read(2, ghView('CLOSED', 'status:qa')),
      read(3, ghView('CLOSED', 'status:building'), LIB),
    ];
    const emptied = batch().planCaughtUp(plan, seen);
    expect(emptied).toEqual(planWith());
    const added = batch().admit(emptied, [read(9, ghView('OPEN', 'status:specced'))], {});
    expect(batch().batchLine(added), 'the next batch is batch 1').toBe('[Batch 1/1]');
  });

  test('an issue GitHub could not read beside the rest at qa: it stays, a parked batch stays parked, a batch not parked stays not parked, and the plan does not empty', () => {
    const atQa = [read(1, ghView('OPEN', 'status:qa')), read(2, ghView('CLOSED', 'status:complete'))];
    const wasParked = frozen(planWith(parked('a', planIssue(1), planIssue(2), planIssue(3))));
    expect(batch().planCaughtUp(wasParked, atQa), 'parked: stays parked').toEqual(wasParked);
    const wasOpen = frozen(planWith(open('a', planIssue(1), planIssue(2), planIssue(3))));
    expect(batch().planCaughtUp(wasOpen, atQa), 'not parked: stays not parked').toEqual(wasOpen);
    const closed = [read(1, ghView('CLOSED', 'status:qa')), read(2, ghView('CLOSED', 'status:complete'))];
    expect(batch().planCaughtUp(wasOpen, closed), 'not emptied').toEqual(wasOpen);
  });
});

describe('batch: admit', () => {
  test('two issues at status:specced into an empty plan: one new batch, not parked, holding both, named by the first', () => {
    const plan = frozen(planWith());
    expect(batch().admit(plan, [read(12, ghView('OPEN', 'status:specced', 'type:idea')), read(13, ghView('OPEN', 'status:specced'))], {})).toEqual(planWith(
      open('repo#12', planIssue(12), planIssue(13)),
    ));
  });

  test('a name makes the new last batch carry it; a batch number adds to that batch', () => {
    const plan = frozen(planWith(parked('a', planIssue(1)), open('b', planIssue(2))));
    expect(batch().admit(plan, [read(3, ghView('OPEN', 'status:qa')), read(4, ghView('OPEN', 'status:building'))], { name: 'the docs pass' })).toEqual(planWith(
      parked('a', planIssue(1)),
      open('b', planIssue(2)),
      open('the docs pass', planIssue(3), planIssue(4)),
    ));
    expect(batch().admit(plan, [read(5, ghView('OPEN', 'status:specced'), LIB)], { batch: 2 })).toEqual(planWith(
      parked('a', planIssue(1)),
      open('b', planIssue(2), planIssue(5, LIB)),
    ));
  });

  test('every batch parked: one more add is the new last batch, and the line is [Batch 4/4]', () => {
    const plan = frozen(planWith(parked('a', planIssue(1)), parked('b', planIssue(2)), parked('c', planIssue(3))));
    expect(batch().batchLine(plan), 'no line before').toBeNull();
    const added = batch().admit(plan, [read(4, ghView('OPEN', 'status:specced'))], {});
    expect(added.batches[3], 'the last batch').toEqual(open('repo#4', planIssue(4)));
    expect(batch().batchLine(added)).toBe('[Batch 4/4]');
  });

  test('--batch naming a parked batch is refused with batch <n> is parked', () => {
    const plan = frozen(planWith(parked('a', planIssue(1)), open('b', planIssue(2))));
    const answer = batch().admit(plan, [read(3, ghView('OPEN', 'status:specced'))], { batch: 1 });
    expect(Array.isArray(answer), `the answer is the refusals, got: ${JSON.stringify(answer)}`).toBe(true);
    expect(JSON.stringify(answer)).toContain('batch 1 is parked');
  });

  test('inbox, backlog, blocked, closed, no status label and already held are each refused with a reason; the ready issue beside them is not admitted alone', () => {
    const plan = frozen(planWith(open('a', planIssue(30))));
    const bad = [
      [20, read(20, ghView('OPEN', 'status:inbox')), 'status:inbox'],
      [21, read(21, ghView('OPEN', 'status:backlog')), 'status:backlog'],
      [22, read(22, ghView('OPEN', 'status:blocked', 'type:bug')), 'status:blocked'],
      [23, read(23, ghView('CLOSED', 'status:qa')), 'closed'],
      [24, read(24, ghView('OPEN', 'type:idea')), null],
      [30, read(30, ghView('OPEN', 'status:specced')), null],
    ];
    for (const [number, gh, named] of bad) {
      const refusals = batch().admit(plan, [read(12, ghView('OPEN', 'status:specced')), gh], {});
      expect(Array.isArray(refusals), `#${number}: the answer is the refusals, got: ${JSON.stringify(refusals)}`).toBe(true);
      expect(refusals, `#${number}: one refusal, for it alone`).toMatchObject([{ repo: REPO, number }]);
      const { reason } = refusals[0];
      expect(typeof reason === 'string' && reason.length > 0, `#${number}: a reason, got: ${JSON.stringify(reason)}`).toBe(true);
      if (named) expect(reason.includes(named), `#${number}: the reason names ${named}, got: ${reason}`).toBe(true);
    }
  });

  test('an issue is judged by its own repo: the same number refused in one repo is admitted from another', () => {
    const plan = frozen(planWith(open('a', planIssue(7))));
    expect(batch().admit(plan, [read(7, ghView('OPEN', 'status:specced'), LIB)], {})).toEqual(planWith(
      open('a', planIssue(7)),
      open('lib#7', planIssue(7, LIB)),
    ));
  });
});

describe('batch: batchRefusal, a batch number the plan lacks', () => {
  const TWO = frozen(planWith(open('a', planIssue(1)), open('b', planIssue(2))));

  test('batch 0 and a batch past the plan are refused, naming the number and the plan\'s count', () => {
    expect(batch().batchRefusal(TWO, 0), 'batch 0').toContain('there is no batch 0; the plan holds 2');
    expect(batch().batchRefusal(TWO, 3), 'one past the last').toContain('there is no batch 3; the plan holds 2');
  });

  test('a batch inside the plan, the first and the last, is no refusal', () => {
    expect(batch().batchRefusal(TWO, 1), 'the first').toBeNull();
    expect(batch().batchRefusal(TWO, 2), 'the last').toBeNull();
  });
});
