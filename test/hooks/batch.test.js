// Tests for hooks/mods/batch.js, the batch plan's rules, pure over plain data: planOf, currentIndex and batchLine
// (the batch in hand and the line's batch), contextLine and namingDue, unbatchedCount, stopNote, journalEvents
// (gh journal lines as claim, leave and park events), planHealed (order, ids, names, an issue listed twice),
// listOf, listRead, listedAt and listBlanked (a session's shown list), planAfter, planAfterEvents and planStamped (the
// time each issue last went in or out, which an older event cannot undo), planCaughtUp (GitHub's
// answers: leaves, shipped batches dropped, a claimed agent:ok issue moved apart, each status set), planMoved, admit,
// namingRefusal, planEdited, unspecced and capRefusal; and batch-hook.js's batchPromptGather (its refresh and
// its reads) over an in-memory io. Verbs and the program: test/scripts/batch/; wiring: test/mods/.

const assert = require('node:assert/strict');
const { describe, test, SPAWN_TIMEOUT } = require('../lib/harness');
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
// The work folder whose plan each line names.
const WORK = 'harness';

const planWith = (...batches) => ({ batches });
/** A plan of `batches` whose stamps are `times`, each `[number, ms, repo]`, of the app repo by default. */
const stamped = (times, ...batches) => ({ ...planWith(...batches), stamps: times.map(([number, ms, repo = APP]) => ({ repo, number, ms })) });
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
const NAMING = (name) => `${name} needs a name of 3 to 5 words and a description of 5 to 10: run workkit batch show, then give them with workkit batch edit <n> --name <words> --description <words>.`;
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

/** The plan after each event in order, a claim judged under `caps` (none: a batch has no cap). */
const after = (plan, events, caps) => events.reduce((p, e) => batch().planAfter(p, e, caps), plan);

/** An id maker answering u1, u2 and on, counting its calls. */
const idMaker = () => {
  const made = () => { made.calls += 1; return `u${made.calls}`; };
  made.calls = 0;
  return made;
};

/** `plan` healed, as every write leaves it, each batch's id left out. */
const healed = (plan) => planWith(...batch().planHealed(plan, idMaker()).batches.map((b) => Object.fromEntries(Object.entries(b).filter(([key]) => key !== 'id'))));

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
    assert.deepStrictEqual(batch().planOf(text), planWith(
      waiting('first', planIssue(12), planIssue(7, LIB)),
      waiting('second', planIssue(14)),
    ));
  });

  test('batches holding parked and no status, or a status of done, read as waiting with no parked; building and complete are kept', () => {
    const text = JSON.stringify({
      batches: [
        { name: 'a', status: 'complete', parked: false, issues: [{ repo: REPO, number: 1 }] },
        { name: 'b', status: 'building', issues: [{ repo: REPO, number: 2 }] },
        { name: 'c', parked: true, issues: [{ repo: REPO, number: 3 }] },
        { name: 'd', parked: false, issues: [{ repo: REPO, number: 4 }] },
        { name: 'e', status: 'done', issues: [{ repo: REPO, number: 5 }] },
      ],
    });
    assert.deepStrictEqual(batch().planOf(text), planWith(
      complete('a', planIssue(1)),
      building('b', planIssue(2)),
      waiting('c', planIssue(3)),
      waiting('d', planIssue(4)),
      waiting('e', planIssue(5)),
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

  test('stamps are kept; one with no number, or a time of 0, 1.5 or "200", is left out, and a file holding no sound one has no stamps key', () => {
    const [sound, ...others] = [{ number: 1, ms: 200 }, { ms: 200 }, { number: 2, ms: 0 }, { number: 3, ms: 1.5 }, { number: 4, ms: '200' }].map((s) => ({ repo: APP, ...s }));
    const batches = [waiting('a', planIssue(1))];
    assert.deepStrictEqual(batch().planOf(JSON.stringify({ batches, stamps: [sound, ...others] })), { batches, stamps: [sound] });
    assert.deepStrictEqual(batch().planOf(JSON.stringify({ batches, stamps: others })), { batches });
  });

  test('an absent or blank file is the empty plan; a text with no batches list throws', () => {
    for (const text of [null, '', '  \n']) assert.deepStrictEqual(batch().planOf(text), planWith(), JSON.stringify(text));
    assert.throws(() => batch().planOf('{ "queue": [] }'));
  });
});

describe('batch: currentIndex and batchLine', () => {
  test('three batches, complete, building and waiting, batch 2 named batch names and ids, in the work folder harness: **[harness • Batch 2/3 • batch names and ids • `building`]**', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), building(NAME, planIssue(2)), waiting('c', planIssue(3))));
    assert.strictEqual(batch().currentIndex(plan), 1, 'the index');
    assert.strictEqual(batch().batchLine(plan, WORK), '**[harness • Batch 2/3 • batch names and ids • `building`]**');
  });

  test('the same plan in the work folder newsletter-images: the line leads with that name', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), building(NAME, planIssue(2)), waiting('c', planIssue(3))));
    assert.strictEqual(batch().batchLine(plan, 'newsletter-images'), '**[newsletter-images • Batch 2/3 • batch names and ids • `building`]**');
  });

  test('the batch in hand named gates, app#9 or docs: v1.2 pass: the line carries each name as it is', () => {
    for (const name of ['gates', 'app#9', 'docs: v1.2 pass']) {
      const plan = frozen(planWith(complete('a', planIssue(1)), building(name, planIssue(2)), waiting('c', planIssue(3))));
      assert.strictEqual(batch().batchLine(plan, WORK), `**[harness • Batch 2/3 • ${name} • \`building\`]**`, name);
    }
  });

  test('three batches, complete, waiting and waiting, none building: **[harness • Batch 2/3 • b • `waiting`]**', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), waiting('b', planIssue(2)), waiting('c', planIssue(3))));
    assert.strictEqual(batch().batchLine(plan, WORK), '**[harness • Batch 2/3 • b • `waiting`]**');
  });

  test('three batches, all complete: no batch in hand, and the line is the last batch\'s, **[harness • Batch 3/3 • c • `complete`]**', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), complete('b', planIssue(2)), complete('c', planIssue(3))));
    assert.strictEqual(batch().currentIndex(plan), -1, 'the index');
    assert.strictEqual(batch().lineIndex(plan), 2, 'the line\'s index');
    assert.strictEqual(batch().batchLine(plan, WORK), '**[harness • Batch 3/3 • c • `complete`]**');
  });

  test('an empty plan: -1 and no line', () => {
    assert.strictEqual(batch().currentIndex(planWith()), -1, 'the index');
    assert.strictEqual(batch().lineIndex(planWith()), -1, 'the line\'s index');
    assert.strictEqual(batch().batchLine(planWith(), WORK), null, 'the line');
  });
});

describe('batch: contextLine', () => {
  const DOCS = 'every doc quotes the new batch line';

  test('building batch 1 batch names and ids and waiting batch 2 the docs pass, each described: the batch in hand, its direction and the top-of-reply instruction, word for word, with no Next: sentence and no naming sentence', () => {
    const plan = frozen(planWith(described(NAME, DESCRIPTION, 'building', planIssue(1, APP)), described('the docs pass', DOCS, 'waiting', planIssue(2, APP))));
    assert.strictEqual(batch().contextLine(plan, WORK), `workkit batch: **[harness • Batch 1/2 • batch names and ids • \`building\`]** ${DESCRIPTION}: app#1. It is the batch in hand: build its issues in parallel groups and park them together. Put **[harness • Batch 1/2 • batch names and ids • \`building\`]** ${TAIL}`);
  });

  test('the batch in hand gates with no description: it reads **[harness • Batch 1/2 • gates • `building`]** app#1, and its naming sentence stands just before the Put sentence', () => {
    const plan = frozen(planWith(building('gates', planIssue(1, APP)), described('the docs pass', DOCS, 'waiting', planIssue(2, APP))));
    const line = batch().contextLine(plan, WORK);
    assert.ok(line.startsWith('workkit batch: **[harness • Batch 1/2 • gates • `building`]** app#1. It is the batch in hand'), line);
    assert.ok(line.includes(`${NAMING('gates')} Put **[harness • Batch 1/2 • gates • \`building\`]** ${TAIL}`), line);
  });

  test('four batches, waiting, complete, building and waiting: the line is **[harness • Batch 3/4 • c • `building`]**, the building batch ahead of the waiting one before it', () => {
    const plan = frozen(planWith(one('waiting', 'a', 1), one('complete', 'b', 2), one('building', 'c', 3), one('waiting', 'd', 4)));
    assert.strictEqual(batch().batchLine(plan, WORK), '**[harness • Batch 3/4 • c • `building`]**', 'the line');
  });

  test('four batches, complete, building, building and waiting: the line is **[harness • Batch 2/4 • b • `building`]**, the first building batch', () => {
    const plan = frozen(planWith(one('complete', 'a', 1), one('building', 'b', 2), one('building', 'c', 3), one('waiting', 'd', 4)));
    assert.strictEqual(batch().batchLine(plan, WORK), '**[harness • Batch 2/4 • b • `building`]**', 'the line');
  });

  test('batch 1 complete, batches 2 and 3 waiting: the batch in hand has its inbox issues specced, then waits for the owner\'s go, its number the one show prints', () => {
    const plan = frozen(planWith(one('complete', 'a', 1), one('waiting', 'b', 2), one('waiting', 'c', 3)));
    assert.ok(batch().contextLine(plan, WORK).includes('**[harness • Batch 2/3 • b • `waiting`]** app#2. It waits for the owner\'s go: write the Spec of each of its issues still at status:inbox, then run workkit batch show and ask for the go (workkit batch go <n>); build none of it before then.'));
  });

  test('every batch complete: the every-batch-complete line and the put instruction, word for word, with no suggestion and no naming sentence', () => {
    const plan = frozen(planWith(one('complete', 'a', 1), one('complete', 'b', 2), one('complete', 'c', 3)));
    assert.strictEqual(batch().contextLine(plan, WORK), `workkit batch: **[harness • Batch 3/3 • c • \`complete\`]** app#3. Every batch of the plan is complete. Put **[harness • Batch 3/3 • c • \`complete\`]** ${TAIL}`);
  });

  test('an empty plan: no context line, so no suggestion', () => {
    assert.strictEqual(batch().contextLine(planWith(), WORK), null);
  });
});

describe('batch: unbatchedCount, the open issues no batch holds', () => {
  const open = [1, 2, 3, 4, 5, 6, 7].map((n) => planIssue(n, APP));

  test('7 open issues, app#2 in a complete batch and app#5 in a waiting one: 5', () => {
    const plan = frozen(planWith(complete('a', planIssue(2, APP)), waiting('b', planIssue(5, APP))));
    assert.strictEqual(batch().unbatchedCount(plan, open), 5);
  });

  test('7 open issues and an empty plan: 7', () => {
    assert.strictEqual(batch().unbatchedCount(planWith(), open), 7);
  });

  test('a batch holding lib#3, the same number of another repo: app#3 is still unbatched, 7', () => {
    assert.strictEqual(batch().unbatchedCount(frozen(planWith(waiting('a', planIssue(3, LIB)))), open), 7);
  });
});

describe('batch: namingDue, the batches the context line asks names for', () => {
  const app = (n) => planIssue(n, APP);
  const named = (status, n) => described(`the batch of ${n}`, `the issues of batch ${n} ship together`, status, app(n));

  test('building batch 1 and waiting batch 3 named and described, and the claim\'s batch 2 app#9 at building: [1], and the context line holds the one sentence for app#9, giving it no number', () => {
    const plan = frozen(planWith(named('building', 1), building('app#9', app(9)), named('waiting', 3)));
    assert.deepStrictEqual(batch().namingDue(plan), [1]);
    const line = batch().contextLine(plan, WORK);
    assert.ok(line.includes(NAMING('app#9')), line);
    assert.doesNotMatch(line, /batch \d+ app#9/i, 'app#9 is named with no number');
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
  const FOLDER = '/batch/repo/.workkit/state/harness';
  const ENV = { HOME: '/batch/home' };
  const PLAN = `${FOLDER}/batch.json`;
  // Keyed by the SHA-1 of FOLDER.
  const FRESH = '/batch/home/.workkit/markers/claude-batch-fresh/792f31eab6578486fe675e7e4c9fd635b9ce5915';
  const BEFORE = `${JSON.stringify(planWith(building('first', planIssue(12))))}\n`;
  const AFTER = `${JSON.stringify(planWith(building('caught up', planIssue(12))))}\n`;
  // The engine calls the gatherer makes, in memory; `now` and `run` count their calls, `reads` the plan's
  // reads; the feed's run writes <fed> as the plan, when given, once <out> has resolved.
  const world = (files, fed, out) => {
    const held = new Map(Object.entries(files));
    const calls = {
      now: 0, run: 0, reads: 0, writes: [],
    };
    const io = {
      read: async (p) => { if (p === PLAN) calls.reads += 1; return held.has(p) ? held.get(p) : null; },
      write: async (p, text) => { calls.writes.push(p); held.set(p, text); },
      now: async () => { calls.now += 1; return 0; },
      run: async () => { calls.run += 1; await out; if (fed) held.set(PLAN, fed); return { exitCode: 0, stdout: '{}', stderr: '' }; },
      caught: (hook, work) => work,
      log: () => {},
    };
    return { io, calls };
  };
  const gather = (w) => mods('batch-hook').batchPromptGather(w.io, ENV, S, FOLDER);
  /** Resolves once the feed's run, which the gatherer does not wait for, has started, and holds it to one. */
  const ranOnce = (t, w) => t.waitFor(() => assert.strictEqual(w.calls.run, 1, 'one feed run'), { timeout: SPAWN_TIMEOUT });

  for (const [what, files] of [['no plan file', {}], ['a plan file with no batch', { [PLAN]: '{ "batches": [] }\n' }]]) {
    test(`${what} and no refresh marker: no feed run, no refresh marker written, and no context`, async () => {
      const w = world(files);
      assert.strictEqual(await gather(w), null, 'no context');
      assert.strictEqual(w.calls.run, 0, 'no feed run');
      assert.ok(!w.calls.writes.includes(FRESH), 'no refresh marker written');
    });
  }

  test('a plan holding a batch, its refresh marker fresh: the plan read once, its line, no feed run', async () => {
    const w = world({ [PLAN]: BEFORE, [FRESH]: '0' });
    assert.match(await gather(w), /^workkit batch: \*\*\[harness • Batch 1\/1 • first • `building`\]\*\* repo#12\. /, 'the plan\'s line, led by its work folder\'s name');
    assert.deepStrictEqual({ reads: w.calls.reads, run: w.calls.run }, { reads: 1, run: 0 }, 'one read of the plan and no feed run');
  });

  test('case 25: a plan holding a batch, no refresh marker: the line is the plan as it stands while the feed\'s one run is out, and the plan it left once that is over', async (t) => {
    const { promise: out, resolve: answer } = Promise.withResolvers();
    const w = world({ [PLAN]: BEFORE }, AFTER, out);
    assert.match(await gather(w), /^workkit batch: \*\*\[harness • Batch 1\/1 • first • `building`\]\*\* repo#12\. /, 'the plan as it stands');
    await ranOnce(t, w);
    assert.ok(w.calls.writes.includes(FRESH), 'the refresh marker written');
    answer();
    await t.waitFor(async () => assert.match(await gather(w), /^workkit batch: \*\*\[harness • Batch 1\/1 • caught up • `building`\]\*\* repo#12\. /, 'the plan after the feed'), { timeout: SPAWN_TIMEOUT });
    assert.strictEqual(w.calls.run, 1, 'no second feed run');
  });

  test('a plan that does not read: no context, and the feed runs to say why', async (t) => {
    const w = world({ [PLAN]: '{ not json' });
    assert.strictEqual(await gather(w), null, 'no context');
    await ranOnce(t, w);
  });
});

describe('batch: stopNote', () => {
  const WORKING = frozen(planWith(
    complete('done', planIssue(9)),
    building(NAME, planIssue(12), planIssue(7, LIB)),
    waiting('second', planIssue(14)),
  ));
  const NOTE = 'workflow:batch: the reply did not hold **[harness • Batch 2/3 • batch names and ids • `building`]**, the plan\'s line at this stop.';

  test('a reply without the line, or holding another batch\'s line, is the note naming the plan\'s line at the stop', () => {
    assert.strictEqual(batch().stopNote(WORKING, WORK, 'Parked #12 at qa.', false), NOTE, 'the line missing');
    assert.strictEqual(batch().stopNote(WORKING, WORK, '**[harness • Batch 3/3 • second • `waiting`]**\nParked #12 at qa.', false), NOTE, 'another batch\'s line');
  });

  test('a reply holding the line under another work folder\'s name, or under the batch\'s name before a rename in the turn: the note naming the plan\'s line', () => {
    assert.strictEqual(batch().stopNote(WORKING, WORK, '**[docs • Batch 2/3 • batch names and ids • `building`]**\nParked #12 at qa.', false), NOTE, 'another work folder\'s name');
    assert.strictEqual(batch().stopNote(WORKING, WORK, '**[harness • Batch 2/3 • first • `building`]**\nParked #12 at qa.', false), NOTE, 'the name before the rename');
  });

  test('the line in the reply, a stop already continued, or an empty plan: no note', () => {
    assert.strictEqual(batch().stopNote(WORKING, WORK, '**[harness • Batch 2/3 • batch names and ids • `building`]**\nParked #12 at qa.', false), null, 'the line present');
    assert.strictEqual(batch().stopNote(WORKING, WORK, 'Parked #12 at qa.', true), null, 'a stop already continued');
    assert.strictEqual(batch().stopNote(planWith(), WORK, 'Parked #12 at qa.', false), null, 'an empty plan');
  });
});

describe('batch: journalEvents', () => {
  const at100 = (each) => ({ ...each, ms: 100 });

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
    ].map(at100);
    assert.deepStrictEqual(batch().journalEvents(lines), [
      { repo: REPO, number: 1, kind: 'claim', session: S },
      { repo: LIB, number: 2, kind: 'park', session: S },
      { repo: LIB, number: 3, kind: 'park', session: S },
      { repo: REPO, number: 5, kind: 'park', session: S },
      { repo: REPO, number: 7, kind: 'leave', session: S },
      { repo: REPO, number: 8, kind: 'leave', session: S },
      { repo: LIB, number: 9, kind: 'park', session: S },
    ].map(at100));
  });

  test('lines of times 100 and 200: each event carries its own line\'s time, and the session its line names, null for a line naming none', () => {
    const lines = [
      ghEntry({ ms: 100, numbers: [1], add: ['status:building'], session: T }),
      ghEntry({ ms: 200, numbers: [2], add: ['status:qa'], session: '' }),
    ];
    assert.deepStrictEqual(batch().journalEvents(lines), [
      { repo: REPO, number: 1, kind: 'claim', session: T, ms: 100 },
      { repo: REPO, number: 2, kind: 'park', session: null, ms: 200 },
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

describe('batch: planHealed', () => {
  const [a, b, c, d, e] = [1, 2, 3, 4, 5].map((n) => planIssue(n));
  /** The batch `held` carrying `id`. */
  const withId = (id, held) => ({ id, ...held });

  test('complete a, waiting b, complete c, building d, waiting e: a, c, d, b, e; healed again it is the same plan and no id is made', () => {
    const plan = frozen(planWith(complete('a', a), waiting('b', b), complete('c', c), building('d', d), waiting('e', e)));
    const newId = idMaker();
    const once = frozen(batch().planHealed(plan, newId));
    assert.deepStrictEqual(once.batches.map((held) => held.name), ['a', 'c', 'd', 'b', 'e']);
    const made = newId.calls;
    assert.deepStrictEqual(batch().planHealed(once, newId), once, 'healed again');
    assert.strictEqual(newId.calls, made, 'no id made by the second heal');
  });

  test('ids x, none, x again and y: the batch with none and the second x take new ones, and the first x and y stay', () => {
    const plan = frozen(planWith(withId('x', waiting('a', a)), waiting('b', b), withId('x', waiting('c', c)), withId('y', waiting('d', d))));
    assert.deepStrictEqual(batch().planHealed(plan, idMaker()), planWith(
      withId('x', waiting('a', a)),
      withId('u1', waiting('b', b)),
      withId('u2', waiting('c', c)),
      withId('y', waiting('d', d)),
    ));
  });

  test('a batch with no name, or an empty one, is named by its first issue, lib#7 and repo#2; a name of one word is kept', () => {
    const plan = frozen(planWith(
      { status: 'building', issues: [planIssue(7, LIB), a] },
      waiting('', b),
      waiting('gates', c),
    ));
    assert.deepStrictEqual(healed(plan), planWith(building('lib#7', planIssue(7, LIB), a), waiting('repo#2', b), waiting('gates', c)));
  });

  test('an issue listed in three batches stays in the first: the second keeps its other issue, and the third, which held only it, is dropped', () => {
    const plan = frozen(planWith(waiting('a', a, b), waiting('b', b, c), waiting('c', b), waiting('d', d)));
    assert.deepStrictEqual(healed(plan), planWith(waiting('a', a, b), waiting('b', c), waiting('d', d)));
  });

  test('waiting a holding #1 ahead of building b holding #1 and #2: b keeps both, and a is dropped', () => {
    const plan = frozen(planWith(waiting('a', a), building('b', a, b)));
    assert.deepStrictEqual(healed(plan), planWith(building('b', a, b)));
  });
});

describe('batch: a session\'s list', () => {
  const FOLDER = '/list/repo/.workkit/state/harness';
  const [a, b, c, d] = [1, 2, 3, 4].map((n) => planIssue(n));
  const A = { id: 'ua', ...waiting('a', a) };
  const B = { id: 'ub', ...waiting('b', b, d) };
  const C = { id: 'uc', ...building('c', c) };
  // What a show of A, B and C saves, each batch its id and its issues, as it is spelled on disk.
  const SAVED = { folder: FOLDER, batches: [{ id: 'ua', issues: [a] }, { id: 'ub', issues: [b, d] }, { id: 'uc', issues: [c] }] };
  const LIST = frozen(SAVED.batches);
  const UNLISTED = (n) => `this session's last list has no batch ${n}; run workkit batch show and give the number it prints`;

  test('listOf: each batch in the plan\'s order, its id and its issues alone, under the work folder', () => {
    assert.deepStrictEqual(batch().listOf(frozen(planWith(A, B, C)), FOLDER), SAVED);
  });

  test('listRead: the batches of a list saved for this work folder, a blank one among them', () => {
    const blanked = { folder: FOLDER, batches: [null, ...SAVED.batches.slice(1)] };
    assert.deepStrictEqual(batch().listRead(JSON.stringify(SAVED), FOLDER), SAVED.batches);
    assert.deepStrictEqual(batch().listRead(JSON.stringify(blanked), FOLDER), blanked.batches);
  });

  test('listRead: no file, a blank one, a text that is no JSON or no list, or a list saved for another work folder: no batches', () => {
    const other = JSON.stringify(SAVED).replace(FOLDER, '/list/repo/.workkit/state/docs');
    for (const text of [null, '', '{ "folder": ', '[]', 'null', JSON.stringify({ folder: FOLDER }), other]) {
      assert.deepStrictEqual(batch().listRead(text, FOLDER), [], JSON.stringify(text));
    }
  });

  test('listedAt, a listed a, b, c and the plan now c, a renamed, with b gone and a new batch between: 3 is place 1, 1 is place 3, 2 is gone', () => {
    const plan = frozen(planWith(C, { id: 'ud', ...waiting('late', planIssue(9)) }, { ...A, name: 'the renamed batch' }));
    assert.deepStrictEqual(batch().listedAt(LIST, plan, 3), { n: 1 });
    assert.deepStrictEqual(batch().listedAt(LIST, plan, 1), { n: 3 });
    assert.deepStrictEqual(batch().listedAt(LIST, plan, 2), { gone: 'batch 2 is no longer in the plan' });
  });

  test('listedAt of 0, a number past the list, a blank one and any number of no list: refused, whatever the plan holds there', () => {
    const plan = frozen(planWith(A, B, C, { id: 'ud', ...waiting('late', planIssue(9)) }));
    for (const [list, n] of [[LIST, 0], [LIST, 4], [[null, ...LIST.slice(1)], 1], [[], 1]]) {
      assert.deepStrictEqual(batch().listedAt(list, plan, n), { refused: UNLISTED(n) }, `batch ${n} of ${list.length}`);
    }
  });

  test('listBlanked, a listed a, b, c and the plan now c building, a, b: place 1, the line\'s number, is blank, and the rest is as it was', () => {
    assert.deepStrictEqual(batch().listBlanked(LIST, frozen(planWith(C, A, B))), [null, ...LIST.slice(1)]);
  });

  test('listBlanked, the line naming the list\'s own batch under its number, a number past the list, one blank already, or no line: the same list', () => {
    const late = { id: 'ud', ...building('late', planIssue(9)) };
    const done = [A, B, C].map((each) => ({ ...each, status: 'complete' }));
    const blank = frozen([null, ...LIST.slice(1)]);
    for (const [what, list, plan] of [
      ['its own batch', LIST, planWith({ ...A, status: 'building' }, B)],
      ['a number past the list', LIST, planWith(...done, late)],
      ['one blank already', blank, planWith(C, A, B)],
      ['an empty plan', LIST, planWith()],
    ]) assert.deepStrictEqual(batch().listBlanked(list, frozen(plan)), list, what);
  });
});

describe('batch: planAfter', () => {
  test('a claim of an unlisted issue, the building batch full or none building: a new batch of its own at building, behind the building ones and ahead of the waiting ones, named by its short form, with no description and no id', () => {
    const plan = frozen(planWith(building('a', planIssue(1)), waiting('b', planIssue(2))));
    assert.deepStrictEqual(healed(after(plan, [event(21, 'claim')], { maxSize: 1 })), planWith(
      building('a', planIssue(1)),
      building('repo#21', planIssue(21)),
      waiting('b', planIssue(2)),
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
      complete('a', planIssue(3)),
      waiting('b', planIssue(1), planIssue(2)),
      waiting('c', planIssue(4)),
    ));
    assert.deepStrictEqual(after(plan, [event(2, 'leave')]), planWith(
      complete('a', planIssue(3)),
      waiting('b', planIssue(1)),
      waiting('c', planIssue(4)),
    ), 'a batch keeping another issue');
    const emptied = after(plan, [event(4, 'leave')]);
    assert.deepStrictEqual(emptied, planWith(complete('a', planIssue(3)), waiting('b', planIssue(1), planIssue(2))), 'the emptied batch gone');
    assert.strictEqual(batch().batchLine(emptied, WORK), '**[harness • Batch 2/2 • b • `waiting`]**', 'the count shrank');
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

describe('batch: planAfterEvents, the session\'s own plan', () => {
  const OWN = frozen(planWith(waiting('a', planIssue(1), planIssue(7, LIB))));
  const by = (e, session) => ({ ...e, session, ms: 100 });

  test('a leave of an issue the plan lists, by any session: the issue leaves it, its time kept', () => {
    assert.deepStrictEqual(batch().planAfterEvents(OWN, [by(event(7, 'leave', LIB), T)], S), stamped([[7, 100, LIB]], waiting('a', planIssue(1))));
  });

  test('a claim the plan does not list by the chain\'s own session: a new batch at building, ahead of the waiting one', () => {
    assert.deepStrictEqual(healed(batch().planAfterEvents(OWN, [by(event(21, 'claim'), S)], S)), planWith(
      building('repo#21', planIssue(21)),
      waiting('a', planIssue(1), planIssue(7, LIB)),
    ));
  });

  test('a claim the plan does not list by another session, by none, or by none in a chain with no session: the plan as it was', () => {
    const shapes = [['another session', T, S], ['no session', null, S], ['no session, the chain none', null, null]];
    for (const [shape, from, chain] of shapes) {
      assert.deepStrictEqual(batch().planAfterEvents(OWN, [by(event(21, 'claim'), from)], chain), OWN, shape);
    }
  });
});

describe('batch: planAfterEvents, each event against its issue\'s stamp', () => {
  const [one, twenty] = [1, 20].map((n) => planIssue(n, APP));
  const B = waiting('b', planIssue(2, APP));
  /** The plan after S's events of issue `twenty`, each `[kind, ms]`. */
  const moved = (plan, ...events) => batch().planAfterEvents(plan, events.map(([kind, ms]) => ({ ...event(20, kind, APP), session: S, ms })), S);

  test('app#20 taken out at 200: a claim of 100 or of 200 leaves the plan as it was; one of 201 puts it in the first building batch', () => {
    const out = frozen(stamped([[20, 200]], building('a', one), B));
    for (const ms of [100, 200]) assert.deepStrictEqual(moved(out, ['claim', ms]), out, `a claim of ${ms}`);
    assert.deepStrictEqual(moved(out, ['claim', 201]), stamped([[20, 201]], building('a', one, twenty), B));
  });

  test('app#20 put in at 200: a leave of 100 leaves it in; one of 300 takes it out', () => {
    const held = frozen(stamped([[20, 200]], building('a', one, twenty), B));
    assert.deepStrictEqual(moved(held, ['leave', 100]), held);
    assert.deepStrictEqual(moved(held, ['leave', 300]), stamped([[20, 300]], building('a', one), B));
  });

  test('two events of app#20 in one call: a claim of 100 then a leave of 200 leave it out; a leave of 100 then a claim of 200 leave it in', () => {
    const out = planWith(building('a', one), B);
    const held = planWith(building('a', one, twenty), B);
    for (const [what, plan] of [['not listed before', out], ['listed before', held]]) {
      assert.deepStrictEqual(moved(frozen(plan), ['claim', 100], ['leave', 200]).batches, out.batches, `${what}, out`);
      assert.deepStrictEqual(moved(frozen(plan), ['leave', 100], ['claim', 200]).batches, held.batches, `${what}, in`);
    }
  });
});

describe('batch: planStamped', () => {
  const DAY = 86400000;
  const NOW = 5 * DAY;
  const [a, b, c] = [1, 2, 3].map((n) => planIssue(n, APP));
  /** `plan`'s stamps by issue number: `{ [number]: ms }`. */
  const timesIn = (plan) => Object.fromEntries((plan.stamps ?? []).map((s) => [s.number, s.ms]));

  test('app#1 and app#2 before, app#2 and app#3 after: app#1 and app#3 alone take the time, over the one app#1 had; the other stamps stay, one over a day old goes', () => {
    const held = [[1, NOW - 5000], [7, NOW - 5000], [8, NOW - DAY], [9, NOW - DAY - 1]];
    const next = batch().planStamped(frozen(stamped(held, waiting('a', a, b))), frozen(stamped(held, waiting('a', b, c))), NOW);
    assert.deepStrictEqual(next.batches, [waiting('a', b, c)]);
    assert.deepStrictEqual(timesIn(next), { 1: NOW, 3: NOW, 7: NOW - 5000, 8: NOW - DAY });
  });

  test('app#3 put in at a time the events of the same call set: that time stays', () => {
    const next = batch().planStamped(frozen(planWith(waiting('a', a))), frozen(stamped([[3, NOW - 100]], waiting('a', a, c))), NOW);
    assert.deepStrictEqual(timesIn(next), { 3: NOW - 100 });
  });

  test('a batch renamed, no issue in or out and no stamp before: no stamps key', () => {
    const renamed = planWith(waiting(NAME, a));
    assert.deepStrictEqual(batch().planStamped(frozen(planWith(waiting('a', a))), frozen(renamed), NOW), renamed);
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
    assert.strictEqual(batch().batchLine(next, WORK), '**[harness • Batch 1/2 • a • `waiting`]**', 'the count shrank');
  });

  test('batch 1 every issue read closed, batch 2 open: batch 1 is gone and batch 2 is batch 1', () => {
    const plan = frozen(planWith(building('a', planIssue(1), planIssue(2)), waiting('b', planIssue(3))));
    const seen = [read(1, ghView('CLOSED', 'status:complete')), read(2, ghView('CLOSED', 'status:qa')), read(3, ghView('OPEN', 'status:specced'))];
    const next = batch().planCaughtUp(plan, seen);
    assert.deepStrictEqual(next, planWith(waiting('b', planIssue(3))));
    assert.strictEqual(batch().batchLine(next, WORK), '**[harness • Batch 1/1 • b • `waiting`]**', 'the line');
  });

  test('a batch with one issue closed and one at status:qa: it stays whole, complete', () => {
    const plan = frozen(planWith(building('a', planIssue(1), planIssue(2)), waiting('b', planIssue(3))));
    const seen = [read(1, ghView('CLOSED', 'status:complete')), read(2, ghView('OPEN', 'status:qa')), read(3, ghView('OPEN', 'status:specced'))];
    assert.deepStrictEqual(batch().planCaughtUp(plan, seen), planWith(complete('a', planIssue(1), planIssue(2)), waiting('b', planIssue(3))));
  });

  test('every listed issue read closed empties the plan, and the next add is **[harness • Batch 1/1 • batch names and ids • `waiting`]**', () => {
    const plan = frozen(planWith(complete('a', planIssue(1), planIssue(2)), building('b', planIssue(3, LIB))));
    const seen = [
      read(1, ghView('CLOSED', 'status:complete')),
      read(2, ghView('CLOSED', 'status:qa')),
      read(3, ghView('CLOSED', 'status:building'), LIB),
    ];
    const emptied = batch().planCaughtUp(plan, seen);
    assert.deepStrictEqual(emptied, planWith());
    const added = batch().admit(emptied, [read(9, ghView('OPEN', 'status:specced'))], { name: NAME, description: DESCRIPTION });
    assert.strictEqual(batch().batchLine(added, WORK), '**[harness • Batch 1/1 • batch names and ids • `waiting`]**', 'the next batch is batch 1');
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
    assert.strictEqual(batch().batchLine(next, WORK), '**[harness • Batch 2/2 • b • `waiting`]**', 'the line');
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
    assert.strictEqual(batch().batchLine(next, WORK), '**[harness • Batch 1/2 • a • `building`]**', 'the line');
  });

  test('a complete batch with one issue read closed and one read open at status:inbox: waiting', () => {
    const plan = frozen(planWith(complete('a', planIssue(1), planIssue(2))));
    const seen = [read(1, ghView('CLOSED', 'status:complete')), read(2, ghView('OPEN', 'status:inbox'))];
    const next = batch().planCaughtUp(plan, seen);
    assert.deepStrictEqual(next, planWith(waiting('a', planIssue(1), planIssue(2))));
    assert.strictEqual(batch().batchLine(next, WORK), '**[harness • Batch 1/1 • a • `waiting`]**', 'the line');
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

describe('batch: planCaughtUp then planHealed, the plan ordered complete, building, waiting', () => {
  const [a, b, c] = [1, 2, 3].map((n) => planIssue(n));
  const at = (labels) => labels.map((label, i) => read(i + 1, ghView('OPEN', label)));
  const caughtUp = (plan, seen) => healed(batch().planCaughtUp(plan, seen));

  test('complete a, building b, waiting c, and b\'s issue read at status:qa: b turns complete in turn and is still batch 2', () => {
    const plan = frozen(planWith(complete('a', a), building('b', b), waiting('c', c)));
    const next = caughtUp(plan, at(['status:qa', 'status:qa', 'status:specced']));
    assert.deepStrictEqual(next, planWith(complete('a', a), complete('b', b), waiting('c', c)));
  });

  test('waiting a ahead of complete b, as an old file left them, and no status changed: b, a', () => {
    const plan = frozen(planWith(waiting('a', a), complete('b', b)));
    assert.deepStrictEqual(caughtUp(plan, at(['status:specced', 'status:qa'])), planWith(complete('b', b), waiting('a', a)));
  });

  test('complete a, building b, building c, and c\'s issue read at status:qa: c turns complete ahead of b, and the line is **[harness • Batch 3/3 • b • `building`]**', () => {
    const plan = frozen(planWith(complete('a', a), building('b', b), building('c', c)));
    const next = caughtUp(plan, at(['status:qa', 'status:building', 'status:qa']));
    assert.deepStrictEqual(next, planWith(complete('a', a), complete('c', c), building('b', b)));
    assert.strictEqual(batch().batchLine(next, WORK), '**[harness • Batch 3/3 • b • `building`]**', 'the line');
  });

  test('complete a, complete b, building c, and a\'s issue read back at status:building: a turns building behind b and ahead of c', () => {
    const plan = frozen(planWith(complete('a', a), complete('b', b), building('c', c)));
    const next = caughtUp(plan, at(['status:building', 'status:qa', 'status:building']));
    assert.deepStrictEqual(next, planWith(complete('b', b), building('a', a), building('c', c)));
  });
});

describe('batch: planMoved, a move stays inside its group', () => {
  const [a, b, c, d] = [1, 2, 3, 4].map((n) => planIssue(n));
  const RULE = 'a batch moves only among those of its own status';

  test('waiting c to a complete batch\'s place, and building b to a waiting one\'s: each refused naming the two batches and their statuses', () => {
    const twoWaiting = planWith(complete('a', a), complete('b', b), waiting('c', c), waiting('d', d));
    const loneBuilding = planWith(complete('a', a), building('b', b), waiting('c', c));
    for (const [plan, n, target, ahead, line] of [[twoWaiting, 3, 1, true, 'c is waiting and a is complete'], [loneBuilding, 2, 3, false, 'b is building and c is waiting']]) {
      assert.deepStrictEqual(reasonsOf([batch().planMoved(frozen(plan), n, target, ahead)].flat()), [`${line}; ${RULE}`]);
    }
  });

  test('complete a, waiting b, waiting c, waiting d: batch 4 ahead of 2 is a, d, b, c, and behind it a, b, d, c', () => {
    const plan = frozen(planWith(complete('a', a), waiting('b', b), waiting('c', c), waiting('d', d)));
    assert.deepStrictEqual(batch().planMoved(plan, 4, 2, true), planWith(complete('a', a), waiting('d', d), waiting('b', b), waiting('c', c)), 'ahead');
    assert.deepStrictEqual(batch().planMoved(plan, 4, 2, false), planWith(complete('a', a), waiting('b', b), waiting('d', d), waiting('c', c)), 'behind');
  });
});

describe('batch: planCaughtUp, a claimed agent:ok issue moved apart', () => {
  const app = (n) => planIssue(n, APP);
  const at = (n, ...labels) => read(n, ghView('OPEN', ...labels), APP);

  test('a waiting batch of app#2 at status:specced and app#3 at status:building carrying agent:ok: app#3 moves to a new batch app#3 at building with no description, ahead of the waiting one, and the line is **[harness • Batch 1/2 • app#3 • `building`]**', () => {
    const plan = frozen(planWith(waiting('a', app(2), app(3))));
    const next = healed(batch().planCaughtUp(plan, [at(2, 'status:specced'), at(3, 'status:building', 'agent:ok')]));
    assert.deepStrictEqual(next, planWith(building('app#3', app(3)), waiting('a', app(2))));
    assert.strictEqual(batch().batchLine(next, WORK), '**[harness • Batch 1/2 • app#3 • `building`]**', 'the line');
  });

  test('a waiting batch holding only app#3 at status:building carrying agent:ok: that batch goes building, and no batch is added', () => {
    const plan = frozen(planWith(waiting('a', app(3))));
    assert.deepStrictEqual(batch().planCaughtUp(plan, [at(3, 'status:building', 'agent:ok')]), planWith(building('a', app(3))));
  });

  test('a waiting batch of app#2 and app#3, both at status:building carrying agent:ok: app#3 keeps batch a, which goes building, app#2 joins it there, and no batch is added or left empty', () => {
    const plan = frozen(planWith(waiting('a', app(2), app(3))));
    const seen = [at(2, 'status:building', 'agent:ok'), at(3, 'status:building', 'agent:ok')];
    assert.deepStrictEqual(healed(batch().planCaughtUp(plan, seen)), planWith(building('a', app(3), app(2))));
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

  test('a leave, a catch-up turning batch 2 building, a go of batch 2 and a move of the started batch 2 first: every id and description as they were', () => {
    assert.deepStrictEqual(kept(after(PLAN, [event(2, 'leave', APP)])), BOTH, 'planAfter, a leave');
    const seen = [at(1, 'status:building'), at(2, 'status:specced'), at(3, 'status:building')];
    assert.deepStrictEqual(kept(batch().planCaughtUp(PLAN, seen)), BOTH, 'planCaughtUp');
    const started = batch().planStarted(PLAN, [2]);
    assert.deepStrictEqual(kept(started), BOTH, 'planStarted');
    assert.deepStrictEqual(kept(batch().planMoved(started, 2, 1, true)), [BOTH[1], BOTH[0]], 'planMoved');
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

  test('every batch complete: one more add is the new last batch, and the line is **[harness • Batch 4/4 • batch names and ids • `waiting`]**', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), complete('b', planIssue(2)), complete('c', planIssue(3))));
    const added = batch().admit(plan, [read(4, ghView('OPEN', 'status:specced'))], { name: NAME, description: DESCRIPTION });
    assert.deepStrictEqual(added.batches[3], described(NAME, DESCRIPTION, 'waiting', planIssue(4)), 'the last batch');
    assert.strictEqual(batch().batchLine(added, WORK), '**[harness • Batch 4/4 • batch names and ids • `waiting`]**');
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
    const DESCRIBES = '--description describes a new batch; one keeps its own';
    const refused = batch().admit(plan, ready, { batch: 1, description: DESCRIPTION });
    assert.strictEqual(Array.isArray(refused), true, `the answer is the refusals, got: ${JSON.stringify(refused)}`);
    assert.deepStrictEqual(reasonsOf(refused), [DESCRIBES]);
    const both = batch().admit(plan, ready, { batch: 1, name: NAME, description: DESCRIPTION });
    assert.strictEqual(Array.isArray(both), true, `the answer is the refusals, got: ${JSON.stringify(both)}`);
    assert.deepStrictEqual(reasonsOf(both).sort(),['--name names a new batch; one keeps its own', DESCRIBES].sort());
  });

  test('--batch 2 into a batch carrying an id and a description: the issue joins it, and both are kept', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1)), { id: 'u2', ...described(NAME, DESCRIPTION, 'waiting', planIssue(2)) }));
    assert.deepStrictEqual(batch().admit(plan, [read(5, ghView('OPEN', 'status:specced'))], { batch: 2 }), planWith(
      waiting('a', planIssue(1)),
      { id: 'u2', ...described(NAME, DESCRIPTION, 'waiting', planIssue(2), planIssue(5)) },
    ));
  });

  test('--batch naming a complete batch is refused with <name> is complete', () => {
    const plan = frozen(planWith(complete('a', planIssue(1)), waiting('b', planIssue(2))));
    const answer = batch().admit(plan, [read(3, ghView('OPEN', 'status:specced'))], { batch: 1 });
    assert.strictEqual(Array.isArray(answer), true, `the answer is the refusals, got: ${JSON.stringify(answer)}`);
    assert.deepStrictEqual(reasonsOf(answer), ['a is complete']);
  });

  test('backlog, blocked, closed, no status label and already held are each refused with a reason; the ready issue beside them is not admitted alone', () => {
    const plan = frozen(planWith(waiting('a', planIssue(30))));
    const bad = [
      [21, read(21, ghView('OPEN', 'status:backlog')), /status:backlog/],
      [22, read(22, ghView('OPEN', 'status:blocked', 'type:bug')), /status:blocked/],
      [23, read(23, ghView('CLOSED', 'status:qa')), /closed/],
      [24, read(24, ghView('OPEN', 'type:idea')), /it has no status label/],
      [30, read(30, ghView('OPEN', 'status:specced')), /^a holds it already$/],
    ];
    for (const [number, gh, named] of bad) {
      const refusals = batch().admit(plan, [read(12, ghView('OPEN', 'status:specced')), gh], { name: NAME, description: DESCRIPTION });
      assert.strictEqual(Array.isArray(refusals), true, `#${number}: the answer is the refusals, got: ${JSON.stringify(refusals)}`);
      assert.deepStrictEqual(refusals.map((r) => ({ repo: r.repo, number: r.number })), [{ repo: REPO, number }], `#${number}: one refusal, for it alone`);
      assert.match(refusals[0].reason, named, `#${number}: the reason, got: ${refusals[0].reason}`);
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
    complete('a', planIssue(1)),
    { id: 'u2', ...described('old one', DESCRIPTION, 'building', planIssue(2), planIssue(3)) },
  ));

  test('batch 2 given the name batch names and ids: that name, and its id, description, status and issues as they were', () => {
    assert.deepStrictEqual(batch().planEdited(PLAN, 2, { name: NAME }), planWith(
      complete('a', planIssue(1)),
      { id: 'u2', ...described(NAME, DESCRIPTION, 'building', planIssue(2), planIssue(3)) },
    ));
  });

  test('a description of 3 words: the description line and no plan', () => {
    assert.deepStrictEqual(batch().planEdited(PLAN, 2, { description: wordsLong(3) }), [DESCRIPTION_COUNT(3)]);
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

  test('batch 2 holding 38 and --batch 2 naming 3 it lacks, one of them batch 1\'s: b\'s size line with 41; naming 2: none', () => {
    const plan = frozen(planWith(waiting('a', planIssue(1)), waiting('b', ...issuesFrom(100, 38))));
    const line = 'b would hold 41 issues, past the cap of 40 (raise batch.maxSize in .workkit/settings.json)';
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

  test('a plan of 12 batches, past the cap through claims, and --batch 1 under maxSize: none', () => {
    assert.deepStrictEqual(batch().capRefusal(batches(12), issuesFrom(100, 1), { batch: 1 }, CAPS), []);
  });

  test('a plan at maxBatches and a new batch past maxSize: both lines, the batch-count line first', () => {
    assert.deepStrictEqual(batch().capRefusal(batches(10), issuesFrom(100, 41), {}, CAPS), [COUNT_LINE(11), NEW_LINE(41)]);
  });
});
