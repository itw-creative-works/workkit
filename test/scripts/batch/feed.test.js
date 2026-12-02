// Tests for workflow/batch/feed.js, the program the workflow:batch hook runs with
// one JSON request: `events` moves every plan that lists an issue (the session's
// own, then each enabled roster repo that opted in), places a claim no plan lists
// only for the request's own session, and after a park or a claim of a listed issue
// brings that plan up to GitHub; `start` brings the session's plan up to GitHub the same
// way, each line it says one note of its answer. Every write, the verbs' too, is under
// one plan lock, and no GitHub read happens inside it. Each case runs the program
// whole against the fake GitHub in ./helpers.js, which keeps one file per call.

const fs = require('fs');
const path = require('path');
const {
  describe, test, expect, until,
} = require('../../lib/harness');
const {
  mkBatchWorld, lockNamed, ghIssue, issue, batchOf, said, endedRun, UNREAD_WORDS, APP, LIB, PLAIN, SESSION,
} = require('./helpers');

const OTHER = 'sess2';

/** One journal event of `repo#number`, worked under `session`. */
const event = (number, kind, session = SESSION, repo = APP) => ({
  repo, number, kind, session,
});

/** The program's printed answer, its one JSON line read. */
const answerOf = (res) => JSON.parse(res.out.trim());

const eventsOf = (world, events, session = SESSION) => ({
  op: 'events', home: world.homeOf('app'), session, events,
});

describe('batch feed: events', () => {
  test('a leave of an issue the home plan lists and of one a roster repo\'s plan lists: both plans move, and it prints {}', () => {
    const world = mkBatchWorld({
      plans: {
        app: { batches: [batchOf('one', 'waiting', issue(12), issue(13))] },
        lib: { batches: [batchOf('theirs', 'waiting', issue(7, LIB))] },
      },
    });
    const res = world.feed(eventsOf(world, [event(12, 'leave'), event(7, 'leave', SESSION, LIB)]));
    expect(res.code, `the program exits 0 (${said(res)})`).toBe(0);
    expect(answerOf(res), 'its answer').toEqual({});
    expect(world.plan('app'), 'the home plan').toEqual({ batches: [batchOf('one', 'waiting', issue(13))] });
    expect(world.plan('lib'), 'the roster repo\'s plan, its emptied batch gone').toEqual({ batches: [] });
  });

  test('a claim no plan lists, by the request\'s own session: the home plan gains a new last batch at building, named by its short form, with no GitHub read, the roster plan nothing', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:building']), ghIssue(20, ['status:building'])] },
      plans: { app: { batches: [batchOf('one', 'waiting', issue(12))] } },
    });
    const res = world.feed(eventsOf(world, [event(20, 'claim')]));
    expect(res.code, `the program exits 0 (${said(res)})`).toBe(0);
    expect(world.gh.calls(), 'no gh call').toEqual([]);
    expect(world.plan('app')).toEqual({ batches: [batchOf('one', 'waiting', issue(12)), batchOf('app#20', 'building', issue(20))] });
    expect(world.plan('lib'), 'the roster repo\'s plan').toEqual({ batches: [] });
  });

  test('a claim no plan lists, by another session or by none: no plan gains it', () => {
    for (const [who, by] of [['another session', OTHER], ['no session', null]]) {
      const world = mkBatchWorld({ plans: { app: { batches: [batchOf('one', 'waiting', issue(12))] } } });
      const before = world.planText('app');
      const res = world.feed(eventsOf(world, [event(20, 'claim', by)]));
      expect(res.code, `${who}: the program exits 0 (${said(res)})`).toBe(0);
      expect(world.planText('app'), `${who}: the home plan as it was`).toBe(before);
      expect(world.plan('lib'), `${who}: the roster repo's plan`).toEqual({ batches: [] });
    }
  });

  test('a park of an issue no plan lists: GitHub is asked nothing and the plan\'s text is the same', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:building']), ghIssue(30, ['status:qa'])] },
      plans: { app: { batches: [batchOf('one', 'building', issue(12))] } },
    });
    const before = world.planText('app');
    const res = world.feed(eventsOf(world, [event(30, 'park')]));
    expect(res.code, `the program exits 0 (${said(res)})`).toBe(0);
    expect(world.gh.calls(), 'no gh call').toEqual([]);
    expect(world.planText('app'), 'the plan file as it was').toBe(before);
  });

  test('a roster repo enabled there but not opted in: its plan is left as it was', () => {
    const world = mkBatchWorld({
      roster: ['app', 'lib', 'plain'],
      plans: { plain: { batches: [batchOf('theirs', 'waiting', issue(7, LIB))] } },
    });
    const before = world.planText('plain');
    const res = world.feed(eventsOf(world, [event(7, 'leave', SESSION, LIB)]));
    expect(res.code, `the program exits 0 (${said(res)})`).toBe(0);
    expect(world.planText('plain'), 'the plan of the repo that has not opted in').toBe(before);
  });

  test('a plan that is not JSON: exit 1 with the verbs\' line naming the plan, and the file as it was', () => {
    const world = mkBatchWorld({ plans: { app: '{ "batches": [\n' } });
    const res = world.feed(eventsOf(world, [event(12, 'leave')]));
    expect(res.code, `the program exits 1 (${said(res)})`).toBe(1);
    expect(res.err, said(res)).toContain('could not be read or written');
    expect(res.err, said(res)).toContain('batch.json');
    expect(world.planText('app'), 'the file as it was').toBe('{ "batches": [\n');
  });
});

describe('batch feed: events, a park of a listed issue', () => {
  test('a park of the last issue of a building batch not yet at qa: GitHub is asked, and the batch is complete', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:qa']), ghIssue(13, ['status:qa']), ghIssue(14, ['status:specced'])] },
      plans: { app: { batches: [batchOf('one', 'building', issue(12), issue(13)), batchOf('two', 'waiting', issue(14))] } },
    });
    const res = world.feed(eventsOf(world, [event(13, 'park')]));
    expect(res.code, `the program exits 0 (${said(res)})`).toBe(0);
    expect(answerOf(res), 'its answer').toEqual({});
    expect(world.gh.calls().length > 0, 'GitHub asked').toBe(true);
    expect(world.plan('app')).toEqual({ batches: [batchOf('one', 'complete', issue(12), issue(13)), batchOf('two', 'waiting', issue(14))] });
  });

  test('a park whose batch holds an issue GitHub could not read: the batch keeps its status, and the answer\'s one note names it', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(13, ['status:qa'])] },
      plans: { app: { batches: [batchOf('one', 'building', issue(12), issue(13))] } },
    });
    const res = world.feed(eventsOf(world, [event(13, 'park')]));
    expect(res.code, `the program exits 0 (${said(res)})`).toBe(0);
    const { notes } = answerOf(res);
    expect(notes, said(res)).toHaveLength(1);
    expect(notes[0], said(res)).toContain(UNREAD_WORDS('app#12'));
    expect(world.plan('app')).toEqual({ batches: [batchOf('one', 'building', issue(12), issue(13))] });
  });

  test('the park\'s reads are made with no lock held: an events run started while they wait ends before any answers, and the plan holds both changes', async () => {
    const world = mkBatchWorld({
      viewWaitMs: 2000,
      issues: { [APP]: [ghIssue(12, ['status:qa']), ghIssue(13, ['status:qa'])] },
      plans: { app: { batches: [batchOf('one', 'building', issue(12), issue(13))] } },
    });
    const parked = endedRun(world.startFeed(eventsOf(world, [event(13, 'park')])));
    await until(() => world.gh.asked() > 0);
    const fed = await endedRun(world.startFeed(eventsOf(world, [event(20, 'claim')])));
    expect(fed.code, `the claim's run exits 0 (${said(fed)})`).toBe(0);
    expect(world.gh.answered(), 'no slow read had answered when the claim\'s run ended').toEqual([]);
    const done = await parked;
    expect(done.code, `the park's run exits 0 (${said(done)})`).toBe(0);
    expect(world.plan('app')).toEqual({ batches: [batchOf('one', 'complete', issue(12), issue(13)), batchOf('app#20', 'building', issue(20))] });
  });
});

describe('batch feed: events, a claim of an issue a plan lists', () => {
  test('a claim of an issue of a waiting batch, GitHub showing it at status:building: GitHub is asked with no lock held, and the plan holds that batch at building', async () => {
    const world = mkBatchWorld({
      viewWaitMs: 2000,
      issues: { [APP]: [ghIssue(12, ['status:building']), ghIssue(13, ['status:specced'])] },
      plans: { app: { batches: [batchOf('one', 'waiting', issue(12), issue(13))] } },
    });
    let ended = false;
    const claimed = endedRun(world.startFeed(eventsOf(world, [event(12, 'claim')]))).then((res) => { ended = true; return res; });
    await until(() => world.gh.asked() > 0 || ended);
    expect(world.gh.asked() > 0, 'GitHub asked').toBe(true);
    const fed = await endedRun(world.startFeed(eventsOf(world, [event(20, 'claim')])));
    expect(fed.code, `the run started meanwhile exits 0 (${said(fed)})`).toBe(0);
    expect(world.gh.answered(), 'no slow read had answered when the run started meanwhile ended').toEqual([]);
    const done = await claimed;
    expect(done.code, `the claim's run exits 0 (${said(done)})`).toBe(0);
    expect(answerOf(done), 'its answer').toEqual({});
    expect(world.plan('app')).toEqual({ batches: [batchOf('one', 'building', issue(12), issue(13)), batchOf('app#20', 'building', issue(20))] });
  });
});

describe('batch feed: start', () => {
  test('start brings the home plan up to GitHub, and its answer holds one note for each issue it could not read', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:qa']), ghIssue(13, ['status:complete'], 'closed'), ghIssue(14, ['status:blocked']), ghIssue(17, ['status:qa'])] },
      plans: {
        app: {
          batches: [
            batchOf('first', 'waiting', issue(12), issue(13), issue(15)),
            batchOf('second', 'waiting', issue(14), issue(16)),
            batchOf('third', 'waiting', issue(17)),
          ],
        },
      },
    });
    const res = world.feed({ op: 'start', home: world.homeOf('app'), session: SESSION });
    expect(res.code, `the program exits 0 (${said(res)})`).toBe(0);
    expect(answerOf(res), 'the two issues GitHub does not hold').toEqual({
      notes: [
        'GitHub could not be read for app#15; its batch stays as it is. If the issue is gone: workkit batch remove acme/app#15',
        'GitHub could not be read for app#16; its batch stays as it is. If the issue is gone: workkit batch remove acme/app#16',
      ],
    });
    expect(world.plan('app')).toEqual({
      batches: [
        batchOf('first', 'waiting', issue(12), issue(13), issue(15)),
        batchOf('second', 'waiting', issue(16)),
        batchOf('third', 'complete', issue(17)),
      ],
    });
  });

  test('a plan file holding parked and no status, or a status of done: the catch-up taking #14 out writes each batch back waiting, holding only name, status, repo and number', () => {
    const old = {
      batches: [
        {
          name: 'one',
          parked: true,
          session: SESSION,
          issues: [{ repo: APP, number: 12, stage: 'specced' }, { repo: APP, number: 14, stage: 'building' }],
        },
        { name: 'two', status: 'done', issues: [{ repo: LIB, number: 7 }] },
      ],
    };
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:specced']), ghIssue(14, ['status:blocked'])], [LIB]: [ghIssue(7, ['status:specced'])] },
      plans: { app: old },
    });
    const res = world.feed({ op: 'start', home: world.homeOf('app'), session: SESSION });
    expect(res.code, `the program exits 0 (${said(res)})`).toBe(0);
    expect(JSON.parse(world.planText('app'))).toEqual({ batches: [batchOf('one', 'waiting', issue(12)), batchOf('two', 'waiting', issue(7, LIB))] });
  });

  test('every listed issue closed: the catch-up empties the plan', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:complete'], 'closed'), ghIssue(13, ['status:qa'], 'closed')], [LIB]: [ghIssue(7, ['status:building'], 'closed')] },
      plans: { app: { batches: [batchOf('one', 'complete', issue(12)), batchOf('two', 'building', issue(13), issue(7, LIB))] } },
    });
    const res = world.feed({ op: 'start', home: world.homeOf('app'), session: SESSION });
    expect(res.code, `the program exits 0 (${said(res)})`).toBe(0);
    expect(answerOf(res), 'every issue read: no note').toEqual({});
    expect(world.plan('app')).toEqual({ batches: [] });
  });

  test('a plan that is not JSON: exit 0, one note that it could not be brought up to date, and the file as it was', () => {
    const world = mkBatchWorld({ plans: { app: '{ "batches": [\n' } });
    const res = world.feed({ op: 'start', home: world.homeOf('app'), session: SESSION });
    expect(res.code, `the program exits 0 (${said(res)})`).toBe(0);
    const { notes } = answerOf(res);
    expect(notes, said(res)).toHaveLength(1);
    expect(notes[0], said(res)).toContain('could not be brought up to date');
    expect(world.planText('app'), 'the file as it was').toBe('{ "batches": [\n');
  });

  test('the lock held by another process past the wait: exit 0, one note naming the lock in the machine folder, and the file as it was', async (t) => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:qa'])] },
      plans: { app: { batches: [batchOf('one', 'building', issue(12))] } },
    });
    const before = world.planText('app');
    const lock = await world.holdLock();
    t.after(() => lock.release());
    const res = await endedRun(world.startFeed({ op: 'start', home: world.homeOf('app'), session: SESSION }));
    expect(res.code, `the program exits 0 (${said(res)})`).toBe(0);
    const { notes } = answerOf(res);
    expect(notes, said(res)).toHaveLength(1);
    const named = lockNamed(notes[0], 'no batch plan was brought up to date');
    expect(named !== null, `the note is the lock's line (${said(res)})`).toBe(true);
    expect(path.relative(world.workflowHome, named).startsWith('..'), `the lock is in the machine folder, got ${named}`).toBe(false);
    expect(world.planText('app'), 'the plan file as it was').toBe(before);
  });
});

describe('batch feed: a bad request', () => {
  test('a request that is not JSON or names no op it knows: exit 2 with a line on stderr, and the plan as it was', () => {
    const world = mkBatchWorld({ plans: { app: { batches: [batchOf('one', 'waiting', issue(12))] } } });
    const before = world.planText('app');
    const requests = ['not json', { op: 'stir', home: world.homeOf('app'), session: SESSION }];
    for (const request of requests) {
      const res = world.feed(request);
      expect(res.code, `${JSON.stringify(request)}: exit 2 (${said(res)})`).toBe(2);
      expect(res.err.trim().length > 0, `${JSON.stringify(request)}: a usage line (${said(res)})`).toBe(true);
    }
    expect(world.planText('app'), 'the plan as it was').toBe(before);
  });
});

describe('batch feed: the one plan lock', () => {
  // Fifty runs at once lose a change in every round on a tree with no lock; thirty can pass by luck.
  const NUMBERS = Array.from({ length: 50 }, (_, i) => i + 1);
  const claimRun = (world, n) => world.startFeed(eventsOf(world, [event(n, 'claim')]));
  const byNumber = (batches) => [...batches].sort((a, b) => a.issues[0].number - b.issues[0].number);
  const claimed = (n) => batchOf(`app#${n}`, 'building', issue(n));

  test('fifty events runs at once, each a claim of a different unlisted issue by the session: the plan holds all fifty, a batch each', async () => {
    const world = mkBatchWorld();
    const answers = await Promise.all(NUMBERS.map((n) => endedRun(claimRun(world, n))));
    answers.forEach((res, i) => expect(res.code, `run ${i + 1} exits 0 (${said(res)})`).toBe(0));
    expect(byNumber(world.plan('app').batches)).toEqual(NUMBERS.map(claimed));
  });

  test('a verb\'s add raced by fifty events runs at once: the plan holds the added batch and every claim\'s', async () => {
    const world = mkBatchWorld({
      issues: { [APP]: [...NUMBERS.map((n) => ghIssue(n, ['status:building'])), ghIssue(100, ['status:specced'])] },
    });
    const claims = NUMBERS.map((n) => claimRun(world, n));
    const add = world.startRun(['add', '100']);
    const [added, ...fed] = await Promise.all([add, ...claims].map(endedRun));
    expect(added.code, `add exits 0 (${said(added)})`).toBe(0);
    fed.forEach((res, i) => expect(res.code, `events run ${i + 1} exits 0 (${said(res)})`).toBe(0));
    expect(byNumber(world.plan('app').batches)).toEqual([...NUMBERS.map(claimed), batchOf('app#100', 'waiting', issue(100))]);
  });

  test('the lock held by another process past the wait: the program and a verb each say the lock\'s line, write nothing and exit non-zero', async (t) => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:building']), ghIssue(13, ['status:specced'])] },
      plans: { app: { batches: [batchOf('one', 'building', issue(12))] } },
    });
    const before = world.planText('app');
    const lock = await world.holdLock();
    t.after(() => lock.release());
    const [fed, added] = await Promise.all([
      endedRun(world.startFeed(eventsOf(world, [event(20, 'claim')]))),
      endedRun(world.startRun(['add', '13'])),
    ]);
    for (const [what, res] of [['the program', fed], ['add', added]]) {
      expect(res.code !== 0, `${what} exits non-zero (${said(res)})`).toBe(true);
      const named = lockNamed(res.err);
      expect(named !== null, `${what} says the lock's line (${said(res)})`).toBe(true);
      expect(path.relative(world.workflowHome, named).startsWith('..'), `${what}: the lock is in the machine folder, got ${named}`).toBe(false);
    }
    expect(lockNamed(fed.err), 'one lock for both').toBe(lockNamed(added.err));
    expect(world.planText('app'), 'the plan file as it was').toBe(before);
  });
});

describe('batch feed: no GitHub read inside the lock', () => {
  test('a start waiting on a slow gh: an events run started meanwhile ends before the slow read answers, and the plan holds both changes', async () => {
    const world = mkBatchWorld({
      viewWaitMs: 2000,
      issues: { [APP]: [ghIssue(12, ['status:qa']), ghIssue(13, ['status:qa'])] },
      plans: { app: { batches: [batchOf('one', 'building', issue(12), issue(13))] } },
    });
    const catchUp = endedRun(world.startFeed({ op: 'start', home: world.homeOf('app'), session: SESSION }));
    await until(() => world.gh.asked() > 0);
    const fed = await endedRun(world.startFeed(eventsOf(world, [event(20, 'claim')])));
    expect(fed.code, `the events run exits 0 (${said(fed)})`).toBe(0);
    expect(world.gh.answered(), 'no slow read had answered when the events run ended').toEqual([]);
    const started = await catchUp;
    expect(started.code, `the catch-up exits 0 (${said(started)})`).toBe(0);
    expect(world.plan('app'), 'the claim\'s batch and the catch-up\'s complete batch').toEqual({ batches: [batchOf('one', 'complete', issue(12), issue(13)), batchOf('app#20', 'building', issue(20))] });
  });

  test('a catch-up of five issues asks GitHub for all five before any answer comes back', () => {
    const FIVE = [1, 2, 3, 4, 5];
    const world = mkBatchWorld({
      viewWaitMs: 1000,
      issues: { [APP]: FIVE.map((n) => ghIssue(n, ['status:qa'])) },
      plans: { app: { batches: [batchOf('one', 'waiting', ...FIVE.map((n) => issue(n)))] } },
    });
    const res = world.run(['show']);
    expect(res.code, `show exits 0 (${said(res)})`).toBe(0);
    expect(world.gh.answered(), 'each answer saw all five reads asked').toEqual([5, 5, 5, 5, 5]);
    expect(world.plan('app')).toEqual({ batches: [batchOf('one', 'complete', ...FIVE.map((n) => issue(n)))] });
  });
});

describe('batch feed: the opt-in and the roster', () => {
  test('a home that has not opted in: exit 1 with the verbs\' opt-in line, and no .workkit/ made there', () => {
    const world = mkBatchWorld({ issues: { [PLAIN]: [ghIssue(12, ['status:specced'])] } });
    const res = world.feed({
      op: 'events', home: world.homeOf('plain'), session: SESSION, events: [event(12, 'claim', SESSION, PLAIN)],
    });
    expect(res.code, `the program exits 1 (${said(res)})`).toBe(1);
    const verb = world.run(['add', '12'], { cwd: 'plain' });
    expect(res.err.trim(), 'the line the verbs say there').toBe(verb.err.trim());
    expect(fs.existsSync(path.join(world.roots.plain, '.workkit')), 'no .workkit/ made').toBe(false);
  });

  test('a roster file that does not parse: the answer carries the roster\'s one note, stderr does not, and the home plan still moves', () => {
    const world = mkBatchWorld({ roster: '{ "repos": {\n', plans: { app: { batches: [batchOf('one', 'waiting', issue(12), issue(13))] } } });
    const res = world.feed(eventsOf(world, [event(12, 'leave')]));
    expect(res.code, `the program exits 0 (${said(res)})`).toBe(0);
    expect(answerOf(res), 'the note in the answer').toEqual({ notes: ['the roster does not parse, so only this repo\'s plan was moved'] });
    expect(res.err, `the note not said on stderr too (${said(res)})`).not.toContain('the roster does not parse');
    expect(world.plan('app'), 'the home plan moved').toEqual({ batches: [batchOf('one', 'waiting', issue(13))] });
  });
});
