// Tests for hooks/mods/batch.js, the batch plan's rules, pure over plain data: planOf, currentIndex, batchLine
// and nextIndex (the batch in hand, the line's batch and the next), contextLine and namingDue, stopNote,
// journalEvents (a Bash call's gh journal lines as claim, leave and park events), planAfter, plansAfter,
// planCaughtUp (GitHub's answers: leaves, shipped batches dropped, a claimed agent:ok issue moved apart, each
// status set, every batch keeping its place), each rule keeping a batch's id and description, admit, namingRefusal,
// planEdited, withIds, batchRefusal, batchAfter, unspecced and capRefusal; and batch-hook.js's batchPromptGather
// (an empty plan, one read per fresh prompt, the read again after the feed, an unread plan), over an in-memory io.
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
/** A batch carrying a description, keyed as the plan file holds it. */
const described = (name, description, status, ...issues) => ({
  name, description, status, issues,
});

// A name and a description in range, and the lines the word rule says.
const NAME = 'batch names and ids';
const DESCRIPTION = 'each batch carries a name and a uuid';
const NEEDS_NAME = 'a new batch needs --name, 3 to 5 words saying what it is for';
const NEEDS_DESCRIPTION = 'a new batch needs --description, 5 to 10 words saying what it does';
const NAME_COUNT = (k) => `a batch name is 3 to 5 words; --name gave ${k}`;
const NAME_CHARS = 'a batch name holds no ] or •; the batch line reads up to them';
const DESCRIPTION_COUNT = (k) => `a batch description is 5 to 10 words; --description gave ${k}`;
const NAMING = (n, name) => `Batch ${n} ${name} needs a name of 3 to 5 words and a description of 5 to 10: give them with workkit batch edit ${n} --name <words> --description <words>.`;
const NAMING_WORDS = 'needs a name of 3 to 5 words';

/** `k` words of text. */
const wordsLong = (k) => Array.from({ length: k }, (_, i) => `w${i + 1}`).join(' ');

/** The refusal lines of an answer of refusals, an issue's `{ reason }` read as its reason. */
const reasonsOf = (answer) => answer.map((r) => (typeof r === 'string' ? r : r.reason));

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
const SUGGEST = 'Unless the owner\'s message gives work, suggest the next step and start none of it: a ship of what is parked, then the next batch you propose from the open issues, inbox and specced alike, grouped by the work they share on the owner\'s word and specced inside it; never a batch only to write Specs.';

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

  test('batches carrying id and description strings keep them, keyed id, name, description, status, issues; a description of 42 is left out', () => {
    const text = JSON.stringify({
      batches: [
        { status: 'building', issues: [{ repo: REPO, number: 1 }], description: DESCRIPTION, name: NAME, id: 'u1' },
        { id: 'u2', name: 'gates', description: 42, status: 'waiting', issues: [{ repo: REPO, number: 2 }] },
      ],
    });
    const plan = batch().planOf(text);
    assert.deepStrictEqual(plan, planWith(
      { id: 'u1', ...described(NAME, DESCRIPTION, 'building', planIssue(1)) },
      { id: 'u2', ...waiting('gates', planIssue(2)) },
    ));
    assert.deepStrictEqual(plan.batches.map((b) => Object.keys(b)), [
      ['id', 'name', 'description', 'status', 'issues'],
      ['id', 'name', 'status', 'issues'],
    ], 'the keys in the file\'s order');
  });

  test('an absent or blank file is the empty plan; a text with no batches list throws', () => {
    for (const text of [null, '', '  \n']) assert.deepStrictEqual(batch().planOf(text), planWith(), JSON.stringify(text));
    assert.throws(() => batch().planOf('{ "queue": [] }'));
  });
});

describe('batch: currentIndex and batchLine', () => {
  test('three batches, complete, building and waiting, batch 2 named batch names and ids: [Batch 2/3 • batch names and ids • building]', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), building(NAME, planIssue(2)), waiting('c', planIssue(3))));
    assert.strictEqual(batch().currentIndex(plan), 1, 'the index');
    assert.strictEqual(batch().batchLine(plan), '[Batch 2/3 • batch names and ids • building]');
  });

  test('the batch in hand named gates, app#9 or docs: v1.2 pass: the line carries each name as it is', () => {
    for (const name of ['gates', 'app#9', 'docs: v1.2 pass']) {
      const plan = frozen(planWith(complete('a', planIssue(1)), building(name, planIssue(2)), waiting('c', planIssue(3))));
      assert.strictEqual(batch().batchLine(plan), `[Batch 2/3 • ${name} • building]`, name);
    }
  });

  test('three batches, complete, waiting and waiting, none building: [Batch 2/3 • b • waiting]', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), waiting('b', planIssue(2)), waiting('c', planIssue(3))));
    assert.strictEqual(batch().batchLine(plan), '[Batch 2/3 • b • waiting]');
  });

  test('three batches, all complete: no batch in hand, and the line is the last batch\'s, [Batch 3/3 • c • complete]', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), complete('b', planIssue(2)), complete('c', planIssue(3))));
    assert.strictEqual(batch().currentIndex(plan), -1, 'the index');
    assert.strictEqual(batch().lineIndex(plan), 2, 'the line\'s index');
    assert.strictEqual(batch().batchLine(plan), '[Batch 3/3 • c • complete]');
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
  const DOCS = 'every doc quotes the new batch line';

  test('building batch 1 batch names and ids and waiting batch 2 the docs pass, each described: the batch in hand, its direction, the next batch and the top-of-reply instruction, word for word, with no naming sentence', () => {
    const plan = frozen(planWith(described(NAME, DESCRIPTION, 'building', planIssue(1, APP)), described('the docs pass', DOCS, 'waiting', planIssue(2, APP))));
    assert.strictEqual(batch().contextLine(plan), `workkit batch: [Batch 1/2 • batch names and ids • building] ${DESCRIPTION}: app#1. It is the batch in hand: build its issues in parallel groups and park them together. Next: [Batch 2/2 • the docs pass • waiting] ${DOCS}: app#2. Put [Batch 1/2 • batch names and ids • building] ${TAIL}`);
  });

  test('the batch in hand gates with no description: it reads [Batch 1/2 • gates • building] app#1, and its naming sentence stands just before the Put sentence', () => {
    const plan = frozen(planWith(building('gates', planIssue(1, APP)), described('the docs pass', DOCS, 'waiting', planIssue(2, APP))));
    const line = batch().contextLine(plan);
    assert.ok(line.startsWith('workkit batch: [Batch 1/2 • gates • building] app#1. It is the batch in hand'), line);
    assert.ok(line.includes(`${NAMING(1, 'gates')} Put [Batch 1/2 • gates • building] ${TAIL}`), line);
  });

  test('four batches, waiting, complete, building and waiting: the line is [Batch 3/4 • c • building] and the next is [Batch 4/4 • d • waiting]', () => {
    const plan = frozen(planWith(one('waiting', 'a', 1), one('complete', 'b', 2), one('building', 'c', 3), one('waiting', 'd', 4)));
    assert.strictEqual(batch().batchLine(plan), '[Batch 3/4 • c • building]', 'the line');
    assert.ok(batch().contextLine(plan).includes('Next: [Batch 4/4 • d • waiting] app#4.'));
  });

  test('four batches, waiting, building, waiting and building: the line is [Batch 2/4 • b • building] and the next is [Batch 4/4 • d • building], passing the waiting batch 3', () => {
    const plan = frozen(planWith(one('waiting', 'a', 1), one('building', 'b', 2), one('waiting', 'c', 3), one('building', 'd', 4)));
    assert.strictEqual(batch().batchLine(plan), '[Batch 2/4 • b • building]', 'the line');
    assert.ok(batch().contextLine(plan).includes('Next: [Batch 4/4 • d • building] app#4.'));
  });

  test('batch 1 complete, batches 2 and 3 waiting: the batch in hand has its inbox issues specced, then waits for the owner\'s go', () => {
    const plan = frozen(planWith(one('complete', 'a', 1), one('waiting', 'b', 2), one('waiting', 'c', 3)));
    assert.ok(batch().contextLine(plan).includes('[Batch 2/3 • b • waiting] app#2. It waits for the owner\'s go (workkit batch go 2): write the Spec of each of its issues still at status:inbox, then ask for the go; build none of it before then.'));
  });

  test('batch 1 waiting, batch 2 building and batch 3 complete: the line is [Batch 2/3 • b • building], and no batch behind it is left', () => {
    const plan = frozen(planWith(one('waiting', 'a', 1), one('building', 'b', 2), one('complete', 'c', 3)));
    assert.strictEqual(batch().batchLine(plan), '[Batch 2/3 • b • building]', 'the line');
    assert.ok(batch().contextLine(plan).includes('[Batch 2/3 • b • building] app#2. It is the batch in hand: build its issues in parallel groups and park them together. No batch behind it is left.'));
  });

  test('every batch complete: the every-batch-complete line and the suggestion of a batch of inbox and specced work, never one only for Specs, word for word, with no naming sentence', () => {
    const plan = frozen(planWith(one('complete', 'a', 1), one('complete', 'b', 2), one('complete', 'c', 3)));
    const line = batch().contextLine(plan);
    assert.strictEqual(line, `workkit batch: [Batch 3/3 • c • complete] app#3. Every batch of the plan is complete. ${SUGGEST} Put [Batch 3/3 • c • complete] ${TAIL}`);
    assert.ok(line.includes('inbox and specced alike'), 'the suggestion groups inbox and specced issues alike');
    assert.ok(line.includes('never a batch only to write Specs'), 'the suggestion rules out a batch only for Specs');
  });

  test('an empty plan: no context line, so no suggestion', () => {
    assert.strictEqual(batch().contextLine(planWith()), null);
  });
});

describe('batch: namingDue, the batches the context line asks names for', () => {
  const app = (n) => planIssue(n, APP);
  const named = (status, n) => described(`the batch of ${n}`, `the issues of batch ${n} ship together`, status, app(n));

  test('building batch 1 and waiting batch 2 named and described, and the claim\'s batch 3 app#9 at building: [2], and the context line holds the one sentence for Batch 3 app#9', () => {
    const plan = frozen(planWith(named('building', 1), named('waiting', 2), building('app#9', app(9))));
    assert.deepStrictEqual(batch().namingDue(plan), [2]);
    const line = batch().contextLine(plan);
    assert.ok(line.includes(NAMING(3, 'app#9')), line);
    assert.strictEqual(line.split(NAMING_WORDS).length - 1, 1, `one naming sentence: ${line}`);
  });

  test('building batch 1 named and described, then waiting batches 2 gates and 3 docs: [1], batch 2 only', () => {
    const plan = frozen(planWith(named('building', 1), waiting('gates', app(2)), waiting('docs', app(3))));
    assert.deepStrictEqual(batch().namingDue(plan), [1]);
  });

  test('waiting batches 1 a, 2 b and 3 c and none building: [0, 1], the batch in hand and the next waiting one', () => {
    const plan = frozen(planWith(waiting('a', app(1)), waiting('b', app(2)), waiting('c', app(3))));
    assert.deepStrictEqual(batch().namingDue(plan), [0, 1]);
  });

  test('every batch complete: []', () => {
    assert.deepStrictEqual(batch().namingDue(frozen(planWith(complete('a', app(1)), complete('b', app(2))))), []);
  });
});

describe('batch: batchPromptGather', () => {
  const ROOT = '/batch/repo';
  const ENV = { HOME: '/batch/home' };
  const PLAN = `${ROOT}/.workkit/state/batch.json`;
  const FRESH = '/batch/home/.workkit/markers/claude-batch-fresh/78cdcdd1af02f39060455add648e2f59556050cf';
  const BEFORE = `${JSON.stringify(planWith(building('first', planIssue(12))))}\n`;
  const AFTER = `${JSON.stringify(planWith(building('caught up', planIssue(12))))}\n`;
  // The engine calls the gatherer makes, in memory; `now` and `run` count their calls, `reads` the plan's
  // reads; the feed's run writes <fed> as the plan, when given.
  const world = (files, fed) => {
    const held = new Map(Object.entries(files));
    const calls = {
      now: 0, run: 0, reads: 0, writes: [],
    };
    const io = {
      read: async (p) => { if (p === PLAN) calls.reads += 1; return held.has(p) ? held.get(p) : null; },
      write: async (p, text) => { calls.writes.push(p); held.set(p, text); },
      now: async () => { calls.now += 1; return 0; },
      run: async () => { calls.run += 1; if (fed) held.set(PLAN, fed); return { exitCode: 0, stdout: '{}', stderr: '' }; },
      log: () => {},
    };
    return { io, calls };
  };
  const gather = (w) => mods('batch-hook').batchPromptGather(w.io, ENV, S, ROOT);

  for (const [what, files] of [['no plan file', {}], ['a plan file with no batch', { [PLAN]: '{ "batches": [] }\n' }]]) {
    test(`${what}: no context, no feed run, no clock read, and no refresh marker`, async () => {
      const w = world(files);
      assert.strictEqual(await gather(w), null, 'no context');
      assert.deepStrictEqual({ now: w.calls.now, run: w.calls.run }, { now: 0, run: 0 }, 'no clock read and no feed run');
      assert.deepStrictEqual(w.calls.writes.filter((p) => !p.includes('claude-batch-home')), [], 'no write but the session\'s marker');
    });
  }

  test('a plan holding a batch, its refresh marker fresh: the plan read once, its line, no feed run', async () => {
    const w = world({ [PLAN]: BEFORE, [FRESH]: '0' });
    assert.match(await gather(w), /^workkit batch: \[Batch 1\/1 • first • building\] repo#12\. /, 'the plan\'s line');
    assert.deepStrictEqual({ reads: w.calls.reads, run: w.calls.run }, { reads: 1, run: 0 }, 'one read of the plan and no feed run');
  });

  test('a plan holding a batch, no refresh marker: the feed runs, then the line is the plan it left, read again', async () => {
    const w = world({ [PLAN]: BEFORE }, AFTER);
    assert.match(await gather(w), /^workkit batch: \[Batch 1\/1 • caught up • building\] repo#12\. /, 'the plan after the feed');
    assert.deepStrictEqual({ reads: w.calls.reads, run: w.calls.run }, { reads: 2, run: 1 }, 'a read before the feed and one after');
    assert.ok(w.calls.writes.includes(FRESH), 'the refresh marker written');
  });

  test('a plan that does not read: no context, and the feed runs to say why', async () => {
    const w = world({ [PLAN]: '{ not json' });
    assert.strictEqual(await gather(w), null, 'no context');
    assert.strictEqual(w.calls.run, 1, 'the feed ran');
  });
});

describe('batch: stopNote', () => {
  const WORKING = frozen(planWith(
    complete('done', planIssue(9)),
    building(NAME, planIssue(12), planIssue(7, LIB)),
    waiting('second', planIssue(14)),
  ));
  const NOTE = 'workflow:batch: the reply did not hold [Batch 2/3 • batch names and ids • building], the plan\'s line at this stop.';

  test('a reply without the line, or holding another batch\'s line, is the note naming the plan\'s line at the stop', () => {
    assert.strictEqual(batch().stopNote(WORKING, 'Parked #12 at qa.', false), NOTE, 'the line missing');
    assert.strictEqual(batch().stopNote(WORKING, '[Batch 3/3 • second • waiting]\nParked #12 at qa.', false), NOTE, 'another batch\'s line');
  });

  test('a reply holding the old [Batch 2/3 • building], or the line under the batch\'s name before a rename in the turn: the note naming the line under the plan\'s name', () => {
    assert.strictEqual(batch().stopNote(WORKING, '[Batch 2/3 • building]\nParked #12 at qa.', false), NOTE, 'the old shape');
    assert.strictEqual(batch().stopNote(WORKING, '[Batch 2/3 • first • building]\nParked #12 at qa.', false), NOTE, 'the name before the rename');
  });

  test('the line in the reply, a stop already continued, or an empty plan: no note', () => {
    assert.strictEqual(batch().stopNote(WORKING, '[Batch 2/3 • batch names and ids • building]\nParked #12 at qa.', false), null, 'the line present');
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
  test('a claim of an unlisted issue: a new last batch of its own at building, named by its short form, with no description and no id', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1)), complete('b', planIssue(2))));
    assert.deepStrictEqual(after(plan, [event(21, 'claim')]), planWith(
      waiting('a', planIssue(1)),
      complete('b', planIssue(2)),
      building('repo#21', planIssue(21)),
    ));
    assert.deepStrictEqual(after(planWith(), [event(5, 'claim', LIB)]), planWith(building('lib#5', planIssue(5, LIB))), 'an empty plan');
    assert.deepStrictEqual(after(planWith(), [event(9, 'claim', APP)]).batches[0], { name: 'app#9', status: 'building', issues: [planIssue(9, APP)] }, 'acme/app#9');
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
    assert.strictEqual(batch().batchLine(emptied), '[Batch 1/2 • a • waiting]', 'the count shrank');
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
    assert.strictEqual(batch().batchLine(next), '[Batch 1/2 • a • waiting]', 'the count shrank');
  });

  test('batch 1 every issue read closed, batch 2 open: batch 1 is gone and batch 2 is batch 1', () => {
    const plan = frozen(planWith(building('a', planIssue(1), planIssue(2)), waiting('b', planIssue(3))));
    const seen = [read(1, ghView('CLOSED', 'status:complete')), read(2, ghView('CLOSED', 'status:qa')), read(3, ghView('OPEN', 'status:specced'))];
    const next = batch().planCaughtUp(plan, seen);
    assert.deepStrictEqual(next, planWith(waiting('b', planIssue(3))));
    assert.strictEqual(batch().batchLine(next), '[Batch 1/1 • b • waiting]', 'the line');
  });

  test('a batch with one issue closed and one at status:qa: it stays whole, complete', () => {
    const plan = frozen(planWith(building('a', planIssue(1), planIssue(2)), waiting('b', planIssue(3))));
    const seen = [read(1, ghView('CLOSED', 'status:complete')), read(2, ghView('OPEN', 'status:qa')), read(3, ghView('OPEN', 'status:specced'))];
    assert.deepStrictEqual(batch().planCaughtUp(plan, seen), planWith(complete('a', planIssue(1), planIssue(2)), waiting('b', planIssue(3))));
  });

  test('every listed issue read closed empties the plan, and the next add is [Batch 1/1 • batch names and ids • waiting]', () => {
    const plan = frozen(planWith(complete('a', planIssue(1), planIssue(2)), building('b', planIssue(3, LIB))));
    const seen = [
      read(1, ghView('CLOSED', 'status:complete')),
      read(2, ghView('CLOSED', 'status:qa')),
      read(3, ghView('CLOSED', 'status:building'), LIB),
    ];
    const emptied = batch().planCaughtUp(plan, seen);
    assert.deepStrictEqual(emptied, planWith());
    const added = batch().admit(emptied, [read(9, ghView('OPEN', 'status:specced'))], { name: NAME, description: DESCRIPTION });
    assert.strictEqual(batch().batchLine(added), '[Batch 1/1 • batch names and ids • waiting]', 'the next batch is batch 1');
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
    assert.strictEqual(batch().batchLine(next), '[Batch 2/2 • b • waiting]', 'the line');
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
    assert.strictEqual(batch().batchLine(next), '[Batch 1/2 • a • building]', 'the line');
  });

  test('a complete batch with one issue read closed and one read open at status:inbox: waiting', () => {
    const plan = frozen(planWith(complete('a', planIssue(1), planIssue(2))));
    const seen = [read(1, ghView('CLOSED', 'status:complete')), read(2, ghView('OPEN', 'status:inbox'))];
    const next = batch().planCaughtUp(plan, seen);
    assert.deepStrictEqual(next, planWith(waiting('a', planIssue(1), planIssue(2))));
    assert.strictEqual(batch().batchLine(next), '[Batch 1/1 • a • waiting]', 'the line');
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

describe('batch: planCaughtUp, a batch keeps its place when its status changes', () => {
  const [a, b, c, d] = [1, 2, 3, 4].map((n) => planIssue(n));
  const at = (labels) => labels.map((label, i) => read(i + 1, ghView('OPEN', label)));

  test('complete a, complete b, building c, waiting d, and c\'s issue read at status:qa: c turns complete and stays third, ahead of d', () => {
    const plan = frozen(planWith(complete('a', a), complete('b', b), building('c', c), waiting('d', d)));
    const next = batch().planCaughtUp(plan, at(['status:qa', 'status:qa', 'status:qa', 'status:specced']));
    assert.deepStrictEqual(next, planWith(complete('a', a), complete('b', b), complete('c', c), waiting('d', d)));
  });

  test('complete a, building b, building c, and c\'s issue read at status:qa: c turns complete and stays third, so b keeps number 2 and the line is [Batch 2/3 • b • building]', () => {
    const plan = frozen(planWith(complete('a', a), building('b', b), building('c', c)));
    const next = batch().planCaughtUp(plan, at(['status:qa', 'status:building', 'status:qa']));
    assert.deepStrictEqual(next, planWith(complete('a', a), building('b', b), complete('c', c)));
    assert.strictEqual(batch().batchLine(next), '[Batch 2/3 • b • building]', 'the line');
  });

  test('complete a, complete b, building c, and a\'s issue read back at status:building: a turns building and stays first', () => {
    const plan = frozen(planWith(complete('a', a), complete('b', b), building('c', c)));
    const next = batch().planCaughtUp(plan, at(['status:building', 'status:qa', 'status:building']));
    assert.deepStrictEqual(next, planWith(building('a', a), complete('b', b), building('c', c)));
  });

  test('building d, complete a, complete b, building c, as a move left them, and c\'s issue read at status:qa: the order stays d, a, b, c', () => {
    const plan = frozen(planWith(building('d', d), complete('a', a), complete('b', b), building('c', c)));
    const seen = [read(4, ghView('OPEN', 'status:building')), ...at(['status:qa', 'status:qa', 'status:qa'])];
    assert.deepStrictEqual(batch().planCaughtUp(plan, seen), planWith(building('d', d), complete('a', a), complete('b', b), complete('c', c)));
  });
});

describe('batch: planCaughtUp, a claimed agent:ok issue moved apart', () => {
  const app = (n) => planIssue(n, APP);
  const at = (n, ...labels) => read(n, ghView('OPEN', ...labels), APP);

  test('a waiting batch of app#2 at status:specced and app#3 at status:building carrying agent:ok: app#3 moves to a new last batch app#3 at building with no description, and the line is [Batch 2/2 • app#3 • building]', () => {
    const plan = frozen(planWith(waiting('a', app(2), app(3))));
    const next = batch().planCaughtUp(plan, [at(2, 'status:specced'), at(3, 'status:building', 'agent:ok')]);
    assert.deepStrictEqual(next, planWith(waiting('a', app(2)), building('app#3', app(3))));
    assert.strictEqual(batch().batchLine(next), '[Batch 2/2 • app#3 • building]', 'the line');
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

describe('batch: each rule keeps a batch\'s id and description', () => {
  const app = (n) => planIssue(n, APP);
  const at = (n, ...labels) => read(n, ghView('OPEN', ...labels), APP);
  const DOCS = 'every doc quotes the new batch line';
  const PLAN = frozen(planWith(
    { id: 'u1', ...described(NAME, DESCRIPTION, 'building', app(1), app(2)) },
    { id: 'u2', ...described('the docs pass', DOCS, 'waiting', app(3)) },
  ));
  /** Each batch's id and description, in plan order. */
  const kept = (plan) => plan.batches.map((b) => [b.id, b.description]);
  const BOTH = [['u1', DESCRIPTION], ['u2', DOCS]];

  test('a leave, a catch-up turning batch 2 building, a move of batch 2 first and a go of batch 2: every id and description as they were', () => {
    assert.deepStrictEqual(kept(after(PLAN, [event(2, 'leave', APP)])), BOTH, 'planAfter, a leave');
    const seen = [at(1, 'status:building'), at(2, 'status:specced'), at(3, 'status:building')];
    assert.deepStrictEqual(kept(batch().planCaughtUp(PLAN, seen)), BOTH, 'planCaughtUp');
    assert.deepStrictEqual(kept(batch().planMoved(PLAN, 2, 1)), [BOTH[1], BOTH[0]], 'planMoved');
    assert.deepStrictEqual(kept(batch().planStarted(PLAN, [2])), BOTH, 'planStarted');
  });
});

describe('batch: admit', () => {
  test('a name and a description with no batch number: a new last batch, waiting, carrying both and no id, the name\'s spaces made one', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1))));
    const issues = [read(12, ghView('OPEN', 'status:specced', 'type:idea')), read(13, ghView('OPEN', 'status:specced'))];
    assert.deepStrictEqual(batch().admit(plan, issues, { name: 'batch   names and ids', description: DESCRIPTION }), planWith(
      waiting('a', planIssue(1)),
      described(NAME, DESCRIPTION, 'waiting', planIssue(12), planIssue(13)),
    ));
  });

  test('a name makes the new last batch carry it; a batch number adds to that batch', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), building('b', planIssue(2))));
    assert.deepStrictEqual(batch().admit(plan, [read(3, ghView('OPEN', 'status:specced')), read(4, ghView('OPEN', 'status:inbox'))], { name: 'the docs pass', description: DESCRIPTION }), planWith(
      complete('a', planIssue(1)),
      building('b', planIssue(2)),
      described('the docs pass', DESCRIPTION, 'waiting', planIssue(3), planIssue(4)),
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

  test('every batch complete: one more add is the new last batch, and the line is [Batch 4/4 • batch names and ids • waiting]', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), complete('b', planIssue(2)), complete('c', planIssue(3))));
    const added = batch().admit(plan, [read(4, ghView('OPEN', 'status:specced'))], { name: NAME, description: DESCRIPTION });
    assert.deepStrictEqual(added.batches[3], described(NAME, DESCRIPTION, 'waiting', planIssue(4)), 'the last batch');
    assert.strictEqual(batch().batchLine(added), '[Batch 4/4 • batch names and ids • waiting]');
  });

  test('no batch number and no name: the missing-name line among the refusals, and nothing added; an issue at status:backlog beside it: both listed', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1))));
    const ready = read(12, ghView('OPEN', 'status:specced'));
    const unnamed = batch().admit(plan, [ready], { description: DESCRIPTION });
    assert.strictEqual(Array.isArray(unnamed), true, `the answer is the refusals, got: ${JSON.stringify(unnamed)}`);
    assert.deepStrictEqual(reasonsOf(unnamed), [NEEDS_NAME]);
    const both = batch().admit(plan, [ready, read(21, ghView('OPEN', 'status:backlog'))], { description: DESCRIPTION });
    assert.strictEqual(Array.isArray(both), true, `the answer is the refusals, got: ${JSON.stringify(both)}`);
    assert.ok(reasonsOf(both).includes(NEEDS_NAME), `the name line, got: ${JSON.stringify(both)}`);
    assert.ok(both.some((r) => r.number === 21 && r.reason.includes('status:backlog')), `the issue's refusal, got: ${JSON.stringify(both)}`);
  });

  test('--batch 1 with --description: refused, its batch keeping its own; with --name too: both lines', () => {
    const plan = frozen(planWith(waiting('one', planIssue(1))));
    const ready = [read(12, ghView('OPEN', 'status:specced'))];
    const DESCRIBES = '--description describes a new batch; batch 1 one keeps its own';
    const refused = batch().admit(plan, ready, { batch: 1, description: DESCRIPTION });
    assert.strictEqual(Array.isArray(refused), true, `the answer is the refusals, got: ${JSON.stringify(refused)}`);
    assert.deepStrictEqual(reasonsOf(refused), [DESCRIBES]);
    const both = batch().admit(plan, ready, { batch: 1, name: NAME, description: DESCRIPTION });
    assert.strictEqual(Array.isArray(both), true, `the answer is the refusals, got: ${JSON.stringify(both)}`);
    assert.deepStrictEqual([...reasonsOf(both)].sort(), ['--name names a new batch; batch 1 one keeps its own', DESCRIBES].sort());
  });

  test('--batch 2 into a batch carrying an id and a description: the issue joins it, and both are kept', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1)), { id: 'u2', ...described(NAME, DESCRIPTION, 'waiting', planIssue(2)) }));
    assert.deepStrictEqual(batch().admit(plan, [read(5, ghView('OPEN', 'status:specced'))], { batch: 2 }), planWith(
      waiting('a', planIssue(1)),
      { id: 'u2', ...described(NAME, DESCRIPTION, 'waiting', planIssue(2), planIssue(5)) },
    ));
  });

  test('--batch naming a complete batch is refused with batch <n> <name> is complete', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), waiting('b', planIssue(2))));
    const answer = batch().admit(plan, [read(3, ghView('OPEN', 'status:specced'))], { batch: 1 });
    assert.strictEqual(Array.isArray(answer), true, `the answer is the refusals, got: ${JSON.stringify(answer)}`);
    assert.ok(JSON.stringify(answer).includes('batch 1 a is complete'));
  });

  test('backlog, blocked, closed, no status label and already held are each refused with a reason; the ready issue beside them is not admitted alone', () => {
    const plan = frozen(planWith(waiting('a', planIssue(30))));
    const bad = [
      [21, read(21, ghView('OPEN', 'status:backlog')), 'status:backlog'],
      [22, read(22, ghView('OPEN', 'status:blocked', 'type:bug')), 'status:blocked'],
      [23, read(23, ghView('CLOSED', 'status:qa')), 'closed'],
      [24, read(24, ghView('OPEN', 'type:idea')), 'it has no status label'],
      [30, read(30, ghView('OPEN', 'status:specced')), 'batch 1 a holds it already'],
    ];
    for (const [number, gh, named] of bad) {
      const refusals = batch().admit(plan, [read(12, ghView('OPEN', 'status:specced')), gh], { name: NAME, description: DESCRIPTION });
      assert.strictEqual(Array.isArray(refusals), true, `#${number}: the answer is the refusals, got: ${JSON.stringify(refusals)}`);
      assert.deepStrictEqual(refusals.map((r) => ({ repo: r.repo, number: r.number })), [{ repo: REPO, number }], `#${number}: one refusal, for it alone`);
      const { reason } = refusals[0];
      assert.strictEqual(typeof reason === 'string' && reason.length > 0, true, `#${number}: a reason, got: ${JSON.stringify(reason)}`);
      assert.strictEqual(reason.includes(named), true, `#${number}: the reason names ${named}, got: ${reason}`);
    }
  });

  test('an issue is judged by its own repo: the same number refused in one repo is admitted from another', () => {
    const plan = frozen(planWith(waiting('a', planIssue(7))));
    assert.deepStrictEqual(batch().admit(plan, [read(7, ghView('OPEN', 'status:specced'), LIB)], { name: NAME, description: DESCRIPTION }), planWith(
      waiting('a', planIssue(7)),
      described(NAME, DESCRIPTION, 'waiting', planIssue(7, LIB)),
    ));
  });
});

describe('batch: namingRefusal, the word rule', () => {
  const D7 = wordsLong(7);
  const judged = (name, description, required = true) => batch().namingRefusal({ name, description }, required);

  test('the name batch names and ids and a description of 7 words, required: no line', () => {
    assert.deepStrictEqual(judged(NAME, D7), []);
  });

  test('a name of 2 or 6 words: the name line with its count; of 3 or 5: no line', () => {
    assert.deepStrictEqual(judged(wordsLong(2), D7), [NAME_COUNT(2)], '2 words');
    assert.deepStrictEqual(judged(wordsLong(6), D7), [NAME_COUNT(6)], '6 words');
    assert.deepStrictEqual(judged(wordsLong(3), D7), [], '3 words');
    assert.deepStrictEqual(judged(wordsLong(5), D7), [], '5 words');
  });

  test('a name holding • or ]: the line that the batch line reads up to them', () => {
    assert.deepStrictEqual(judged('fix the • line', D7), [NAME_CHARS], '•');
    assert.deepStrictEqual(judged('fix the ] line', D7), [NAME_CHARS], ']');
  });

  test('a description of 4 or 11 words: the description line with its count; of 5 or 10: no line', () => {
    assert.deepStrictEqual(judged(NAME, wordsLong(4)), [DESCRIPTION_COUNT(4)], '4 words');
    assert.deepStrictEqual(judged(NAME, wordsLong(11)), [DESCRIPTION_COUNT(11)], '11 words');
    assert.deepStrictEqual(judged(NAME, wordsLong(5)), [], '5 words');
    assert.deepStrictEqual(judged(NAME, wordsLong(10)), [], '10 words');
  });

  test('neither field, required: the missing-name line, then the missing-description line; not required: no line', () => {
    assert.deepStrictEqual(judged(undefined, undefined, true), [NEEDS_NAME, NEEDS_DESCRIPTION], 'required');
    assert.deepStrictEqual(judged(undefined, undefined, false), [], 'not required');
  });
});

describe('batch: planEdited, a rename', () => {
  const PLAN = frozen(planWith(
    waiting('a', planIssue(1)),
    { id: 'u2', ...described('old one', DESCRIPTION, 'building', planIssue(2), planIssue(3)) },
  ));

  test('batch 2 given the name batch names and ids: that name, and its id, description, status and issues as they were', () => {
    assert.deepStrictEqual(batch().planEdited(PLAN, 2, { name: NAME }), planWith(
      waiting('a', planIssue(1)),
      { id: 'u2', ...described(NAME, DESCRIPTION, 'building', planIssue(2), planIssue(3)) },
    ));
  });

  test('a description of 3 words: the description line and no plan', () => {
    assert.deepStrictEqual(batch().planEdited(PLAN, 2, { description: wordsLong(3) }), [DESCRIPTION_COUNT(3)]);
  });
});

describe('batch: withIds, an id for each batch with none', () => {
  /** A maker answering `id` each call, counting its calls. */
  const maker = (id) => {
    const made = () => { made.calls += 1; return id; };
    made.calls = 0;
    return made;
  };

  test('a batch with id x and a batch with none, the maker answering u1: ids x and u1, the maker called once', () => {
    const plan = frozen(planWith({ id: 'x', ...waiting('a', planIssue(1)) }, building('b', planIssue(2))));
    const newId = maker('u1');
    assert.deepStrictEqual(batch().withIds(plan, newId), planWith({ id: 'x', ...waiting('a', planIssue(1)) }, { id: 'u1', ...building('b', planIssue(2)) }));
    assert.strictEqual(newId.calls, 1, 'one call');
  });

  test('every batch with an id: the same plan, and the maker never called', () => {
    const plan = frozen(planWith({ id: 'x', ...waiting('a', planIssue(1)) }, { id: 'y', ...building('b', planIssue(2)) }));
    const newId = maker('u1');
    assert.deepStrictEqual(batch().withIds(plan, newId), plan);
    assert.strictEqual(newId.calls, 0, 'no call');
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

describe('batch: batchAfter, a shown batch\'s number once the plan caught up', () => {
  const app = (n) => planIssue(n, APP);
  const at = (n, state, ...labels) => read(n, ghView(state, ...labels), APP);

  test('batch 1 dropped as shipped and a claimed agent:ok issue of batch 3 moved out last: 1 for batch 2, 2 for batch 3, null for batch 1', () => {
    const before = frozen(planWith(waiting('a', app(1)), waiting('b', app(2)), waiting('c', app(3), app(4))));
    const seen = [at(1, 'CLOSED', 'status:qa'), at(2, 'OPEN', 'status:specced'), at(3, 'OPEN', 'status:building', 'agent:ok'), at(4, 'OPEN', 'status:specced')];
    const after = frozen(batch().planCaughtUp(before, seen));
    assert.deepStrictEqual(after, planWith(waiting('b', app(2)), waiting('c', app(4)), building('app#3', app(3))), 'the caught-up plan');
    assert.strictEqual(batch().batchAfter(before, after, 2), 1, 'batch 2');
    assert.strictEqual(batch().batchAfter(before, after, 3), 2, 'batch 3, ahead of the batch its issue moved to');
    assert.strictEqual(batch().batchAfter(before, after, 1), null, 'batch 1');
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

describe('batch: capRefusal, an add past a plan cap', () => {
  const CAPS = { maxBatches: 10, maxSize: 40 };
  const COUNT_LINE = (k) => `the plan would hold ${k} batches not complete, past the cap of 10 (raise batch.maxBatches in .workkit/settings.json)`;
  const NEW_LINE = (k) => `the new batch would hold ${k} issues, past the cap of 40 (raise batch.maxSize in .workkit/settings.json)`;

  /** `count` issues of the session repo, numbered from `from`. */
  const issuesFrom = (from, count) => Array.from({ length: count }, (_, i) => planIssue(from + i));
  /** A plan of `count` waiting batches of one issue each, numbered from 1. */
  const batches = (count) => frozen(planWith(...issuesFrom(1, count).map((i) => waiting(`b${i.number}`, i))));

  test('a plan of 9 batches and a new batch: none; of 10 batches: the batch-count line with 11 and 10', () => {
    assert.deepStrictEqual(batch().capRefusal(batches(9), issuesFrom(100, 1), {}, CAPS), [], '9 batches');
    assert.deepStrictEqual(batch().capRefusal(batches(10), issuesFrom(100, 1), {}, CAPS), [COUNT_LINE(11)], '10 batches');
  });

  test('a plan of 13 complete batches and 1 building, and a new batch: none; of 4 complete and 10 waiting: the batch-count line with 11', () => {
    const done = (count) => issuesFrom(50, count).map((i) => complete(`c${i.number}`, i));
    const open = frozen(planWith(...done(13), building('b1', planIssue(1))));
    assert.deepStrictEqual(batch().capRefusal(open, issuesFrom(100, 1), {}, CAPS), [], '13 complete, 1 building');
    const full = frozen(planWith(...done(4), ...batches(10).batches));
    assert.deepStrictEqual(batch().capRefusal(full, issuesFrom(100, 1), {}, CAPS), [COUNT_LINE(11)], '4 complete, 10 waiting');
  });

  test('a new batch of 40 issues: none; of 41: the new-batch line with 41 and 40', () => {
    assert.deepStrictEqual(batch().capRefusal(frozen(planWith()), issuesFrom(100, 40), {}, CAPS), [], '40 issues');
    assert.deepStrictEqual(batch().capRefusal(frozen(planWith()), issuesFrom(100, 41), {}, CAPS), [NEW_LINE(41)], '41 issues');
  });

  test('batch 2 holding 38 and --batch 2 naming 3 it lacks, one of them batch 1\'s: the batch 2 line with 41; naming 2: none', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1)), waiting('b', ...issuesFrom(100, 38))));
    const line = 'batch 2 b would hold 41 issues, past the cap of 40 (raise batch.maxSize in .workkit/settings.json)';
    assert.deepStrictEqual(batch().capRefusal(plan, [planIssue(1), planIssue(200), planIssue(201)], { batch: 2 }, CAPS), [line], '3 issues');
    assert.deepStrictEqual(batch().capRefusal(plan, [planIssue(1), planIssue(200)], { batch: 2 }, CAPS), [], '2 issues');
  });

  test('batch 2 holding 39 and --batch 2 naming one it holds and one it lacks: none, the held one being admit\'s refusal', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1)), waiting('b', ...issuesFrom(100, 39))));
    assert.deepStrictEqual(batch().capRefusal(plan, [planIssue(100), planIssue(200)], { batch: 2 }, CAPS), []);
  });

  test('a new batch naming 40 issues and one of them again: none, the repeat being admit\'s refusal', () => {
    assert.deepStrictEqual(batch().capRefusal(frozen(planWith()), [...issuesFrom(100, 40), planIssue(120)], {}, CAPS), []);
  });

  test('--batch 7 on a plan of 3 batches, naming 41 issues: none, the range refusal being shownBatch\'s', () => {
    assert.deepStrictEqual(batch().capRefusal(batches(3), issuesFrom(100, 41), { batch: 7 }, CAPS), []);
  });

  test('a plan of 12 batches, past the cap through claims, and --batch 1 under maxSize: none', () => {
    assert.deepStrictEqual(batch().capRefusal(batches(12), issuesFrom(100, 1), { batch: 1 }, CAPS), []);
  });

  test('a plan at maxBatches and a new batch past maxSize: both lines, the batch-count line first', () => {
    assert.deepStrictEqual(batch().capRefusal(batches(10), issuesFrom(100, 41), {}, CAPS), [COUNT_LINE(11), NEW_LINE(41)]);
  });
});
