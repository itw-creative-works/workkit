// Tests for workflow/batch/feed.js, the program the workflow:batch hook runs with
// one JSON request: `events` moves the session's own plan, the request's home, and never another
// repo's, places a claim the plan does not list only for the request's own session, and after a park
// or a claim of a listed issue brings the plan up to GitHub; `start` does the same and lists the open
// inbox and specced issues of the plan's repo into .workkit/state/open-issues.json, each line it says one
// note of its answer. Every write, the verbs' too, is under one plan lock, and no GitHub read happens
// inside it. Each case runs the program whole against the fake GitHub in ./helpers.js, which
// keeps one file per call.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, SPAWN_TIMEOUT, WORKKIT_DIR: W,
} = require('../../lib/harness');
const {
  mkBatchWorld, shownWorld, lockNamed, ghIssue, issue, batchOf, idsOn, event, eventsOf, naming, said, endedRun, UUID_V4, UNREAD_WORDS, UNREAD_LIST, APP, LIB, PLAIN, SESSION,
} = require('./helpers');
const { mods } = require('../../lib/mods-inputs');

const OTHER = 'sess2';

/** Each gh issues read's command, its first two words, the open-issues lists `start` also makes left out. */
const commandsOf = (world) => world.gh.calls().map((argv) => argv.slice(0, 2).join(' ')).filter((command) => command !== 'issue list');

const OPEN_HEAD = 'the open issues of ';
const OPEN_TAIL = '; the next line\'s plan step keeps the last list';

/** The notes of a start's answer about its plan, the open-issues list's own note left out. */
const planNotes = (res) => (answerOf(res).notes || []).filter((note) => !note.startsWith(OPEN_HEAD));

/** The open-issues file of `name`'s repo. */
const openIssuesFile = (world, name = 'app') => path.join(world.roots[name], W, 'state', 'open-issues.json');

/** The program's printed answer, its one JSON line read. */
const answerOf = (res) => JSON.parse(res.out.trim());

describe('batch feed: events', () => {
  test('a leave of app#12, listed by the home plan and by a roster repo\'s plan: the home plan moves, the roster repo\'s plan is as it was, and it prints {}', () => {
    const world = mkBatchWorld({
      plans: {
        app: { batches: [batchOf('one', 'waiting', issue(12), issue(13))] },
        lib: idsOn({ batches: [batchOf('theirs', 'waiting', issue(12), issue(7, LIB))] }),
      },
    });
    const theirs = world.planText('lib');
    const res = world.feed(eventsOf(world, [event(12, 'leave')]));
    assert.strictEqual(res.code, 0, `the program exits 0 (${said(res)})`);
    assert.deepStrictEqual(answerOf(res), {}, 'its answer');
    assert.deepStrictEqual(world.plan('app'), { batches: [batchOf('one', 'waiting', issue(13))] }, 'the home plan');
    assert.strictEqual(world.planText('lib'), theirs, 'the roster repo\'s plan file byte for byte');
  });

  test('a park of app#12, listed by the home plan and by a roster repo\'s plan: only the home plan is caught up, GitHub asked nothing of the roster plan\'s other issue, and that plan is as it was', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:qa'])], [LIB]: [ghIssue(7, ['status:qa'])] },
      plans: {
        app: { batches: [batchOf('one', 'building', issue(12))] },
        lib: idsOn({ batches: [batchOf('theirs', 'building', issue(12), issue(7, LIB))] }),
      },
    });
    const theirs = world.planText('lib');
    const res = world.feed(eventsOf(world, [event(12, 'park')]));
    assert.strictEqual(res.code, 0, `the program exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan('app'), { batches: [batchOf('one', 'complete', issue(12))] }, 'the home plan caught up');
    assert.deepStrictEqual(world.gh.queried(), [`${APP}#12`], 'app#12 read, and no read of lib#7');
    assert.strictEqual(world.planText('lib'), theirs, 'the roster repo\'s plan file byte for byte');
  });

  test('a claim the plan does not list, by the request\'s own session: the home plan gains a new batch at building, ahead of the waiting one, named by its short form, with no description and a version 4 uuid, with no GitHub read; the next prompt\'s context line asks for its name', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:building']), ghIssue(20, ['status:building'])] },
      plans: { app: { batches: [batchOf('one', 'waiting', issue(12))] } },
    });
    const res = world.feed(eventsOf(world, [event(20, 'claim')]));
    assert.strictEqual(res.code, 0, `the program exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.gh.calls(), [], 'no gh call');
    assert.deepStrictEqual(world.plan('app'), { batches: [batchOf('app#20', 'building', issue(20)), batchOf('one', 'waiting', issue(12))] });
    assert.match(world.ids('app')[0], UUID_V4, 'the claim\'s batch id');
    const { planOf, contextLine } = mods('batch');
    const asked = 'app#20 needs a name of 3 to 5 words and a description of 5 to 10: run workkit batch show, then give them with workkit batch edit <n> --name <words> --description <words>.';
    assert.ok(contextLine(planOf(world.planText('app'))).includes(asked), 'the context line over the written plan asks for its name');
  });

  test('a claim the plan does not list takes place 1 from a waiting batch, then show and edit 1, as the context line asks: the claim\'s batch is renamed, and the waiting batch is as it was', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:specced']), ghIssue(20, ['status:building'])] },
      plans: { app: { batches: [batchOf('one', 'waiting', issue(12))] } },
    });
    const fed = world.feed(eventsOf(world, [event(20, 'claim')]));
    assert.strictEqual(fed.code, 0, `the program exits 0 (${said(fed)})`);
    for (const args of [['show'], ['edit', '1', ...naming('the claimed issue here', 'one issue claimed outside every batch')]]) {
      const res = world.run(args);
      assert.strictEqual(res.code, 0, `${args[0]} exits 0 (${said(res)})`);
    }
    assert.deepStrictEqual(world.plan('app'), {
      batches: [
        { ...batchOf('the claimed issue here', 'building', issue(20)), description: 'one issue claimed outside every batch' },
        batchOf('one', 'waiting', issue(12)),
      ],
    });
  });

  test('a claim of app#20 by the request\'s own session, the home plan not listing it and lib\'s plan listing it: the home plan gains it at building, and lib\'s plan file is as it was', () => {
    const world = mkBatchWorld({
      plans: {
        app: { batches: [batchOf('one', 'waiting', issue(12))] },
        lib: idsOn({ batches: [batchOf('theirs', 'waiting', issue(20))] }),
      },
    });
    const theirs = world.planText('lib');
    const res = world.feed(eventsOf(world, [event(20, 'claim')]));
    assert.strictEqual(res.code, 0, `the program exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan('app'), { batches: [batchOf('app#20', 'building', issue(20)), batchOf('one', 'waiting', issue(12))] }, 'the home plan');
    assert.strictEqual(world.planText('lib'), theirs, 'lib\'s plan file byte for byte');
  });

  test('the repo\'s batch.maxBatches 2, a plan of 2 and a claim the plan does not list by the request\'s own session: the plan holds 3, the claim\'s first, and no cap line is said', () => {
    const two = [batchOf('one', 'waiting', issue(12)), batchOf('two', 'waiting', issue(13))];
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:specced']), ghIssue(13, ['status:specced']), ghIssue(20, ['status:building'])] },
      plans: { app: { batches: two } },
      settings: { batch: { maxBatches: 2 } },
    });
    const res = world.feed(eventsOf(world, [event(20, 'claim')]));
    assert.strictEqual(res.code, 0, `the program exits 0 (${said(res)})`);
    assert.ok(!`${res.out}${res.err}`.includes('past the cap'), `no cap line (${said(res)})`);
    assert.deepStrictEqual(world.plan('app'), { batches: [batchOf('app#20', 'building', issue(20)), ...two] });
  });

  test('complete a and waiting b, c, d shown, then a claim the plan does not list in front of them: edit 2, add --batch 3 and go 4 still act on b, c and d, the batches shown under those numbers', () => {
    const world = shownWorld({
      issues: { [APP]: [ghIssue(1, ['status:qa']), ...[2, 3, 4, 9].map((n) => ghIssue(n, ['status:specced'])), ghIssue(20, ['status:building'])] },
      plans: { app: { batches: [batchOf('a', 'complete', issue(1)), batchOf('b', 'waiting', issue(2)), batchOf('c', 'waiting', issue(3)), batchOf('d', 'waiting', issue(4))] } },
    });
    const fed = world.feed(eventsOf(world, [event(20, 'claim')]));
    assert.strictEqual(fed.code, 0, `the program exits 0 (${said(fed)})`);
    for (const args of [['edit', '2', '--name', 'the', 'renamed', 'batch'], ['add', '9', '--batch', '3'], ['go', '4']]) {
      const res = world.run(args);
      assert.strictEqual(res.code, 0, `${args.join(' ')} exits 0 (${said(res)})`);
    }
    assert.deepStrictEqual(world.plan('app'), {
      batches: [
        batchOf('a', 'complete', issue(1)), batchOf('app#20', 'building', issue(20)), batchOf('d', 'building', issue(4)),
        batchOf('the renamed batch', 'waiting', issue(2)), batchOf('c', 'waiting', issue(3), issue(9)),
      ],
    });
  });

  test('complete a, building b, waiting c shown, c taken out by a leave, then a claim the plan does not list at its place: edit 3, move 3 2 and add --batch 3 each exit 1 saying batch 3 is no longer in the plan, the file as it was; after another show, edit 3 renames the claim\'s batch', () => {
    const world = shownWorld({
      issues: { [APP]: [ghIssue(1, ['status:qa']), ghIssue(2, ['status:building']), ghIssue(3, ['status:specced']), ghIssue(9, ['status:specced']), ghIssue(20, ['status:building'])] },
      plans: { app: { batches: [batchOf('a', 'complete', issue(1)), batchOf('b', 'building', issue(2)), batchOf('c', 'waiting', issue(3))] } },
    });
    const ran = (what, res) => assert.strictEqual(res.code, 0, `${what} exits 0 (${said(res)})`);
    const RENAME = ['edit', '3', '--name', 'the', 'renamed', 'batch'];
    ran('the leave', world.feed(eventsOf(world, [event(3, 'leave')])));
    ran('the claim', world.feed(eventsOf(world, [event(20, 'claim')])));
    const before = world.planText('app');
    for (const args of [RENAME, ['move', '3', '2'], ['add', '9', '--batch', '3']]) {
      const res = world.run(args);
      assert.strictEqual(res.code, 1, `${args.join(' ')}: exit 1 (${said(res)})`);
      assert.ok(res.err.includes('batch: batch 3 is no longer in the plan'), `${args.join(' ')} (${said(res)})`);
      assert.strictEqual(world.planText('app'), before, `${args.join(' ')}: the plan file as it was`);
    }
    world.show();
    ran('edit 3', world.run(RENAME));
    assert.deepStrictEqual(world.plan('app'), { batches: [batchOf('a', 'complete', issue(1)), batchOf('b', 'building', issue(2)), batchOf('the renamed batch', 'building', issue(20))] });
  });

  test('a claim the plan does not list, by another session or by none: the plan does not gain it', () => {
    for (const [who, by] of [['another session', OTHER], ['no session', null]]) {
      const world = mkBatchWorld({ plans: { app: idsOn({ batches: [batchOf('one', 'waiting', issue(12))] }) } });
      const before = world.planText('app');
      const res = world.feed(eventsOf(world, [event(20, 'claim', by)]));
      assert.strictEqual(res.code, 0, `${who}: the program exits 0 (${said(res)})`);
      assert.strictEqual(world.planText('app'), before, `${who}: the home plan as it was`);
    }
  });

  test('a park of an issue the plan does not list: GitHub is asked nothing and the plan\'s text is the same', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:building']), ghIssue(30, ['status:qa'])] },
      plans: { app: idsOn({ batches: [batchOf('one', 'building', issue(12))] }) },
    });
    const before = world.planText('app');
    const res = world.feed(eventsOf(world, [event(30, 'park')]));
    assert.strictEqual(res.code, 0, `the program exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.gh.calls(), [], 'no gh call');
    assert.strictEqual(world.planText('app'), before, 'the plan file as it was');
  });

  test('a plan that is not JSON: exit 1 with the verbs\' line naming the plan, and the file as it was', () => {
    const world = mkBatchWorld({ plans: { app: '{ "batches": [\n' } });
    const res = world.feed(eventsOf(world, [event(12, 'leave')]));
    assert.strictEqual(res.code, 1, `the program exits 1 (${said(res)})`);
    assert.ok(res.err.includes('could not be read or written'), said(res));
    assert.ok(res.err.includes('batch.json'), said(res));
    assert.strictEqual(world.planText('app'), '{ "batches": [\n', 'the file as it was');
  });
});

describe('batch feed: events, a park of a listed issue', () => {
  test('a park of the last issue of a building batch not yet at qa: GitHub is asked, and the batch is complete', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:qa']), ghIssue(13, ['status:qa']), ghIssue(14, ['status:specced'])] },
      plans: { app: { batches: [batchOf('one', 'building', issue(12), issue(13)), batchOf('two', 'waiting', issue(14))] } },
    });
    const res = world.feed(eventsOf(world, [event(13, 'park')]));
    assert.strictEqual(res.code, 0, `the program exits 0 (${said(res)})`);
    assert.deepStrictEqual(answerOf(res), {}, 'its answer');
    assert.strictEqual(world.gh.calls().length > 0, true, 'GitHub asked');
    assert.deepStrictEqual(world.plan('app'), { batches: [batchOf('one', 'complete', issue(12), issue(13)), batchOf('two', 'waiting', issue(14))] });
  });

  test('a park whose batch holds an issue GitHub could not read: the batch keeps its status, and the answer\'s one note names it', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(13, ['status:qa'])] },
      plans: { app: { batches: [batchOf('one', 'building', issue(12), issue(13))] } },
    });
    const res = world.feed(eventsOf(world, [event(13, 'park')]));
    assert.strictEqual(res.code, 0, `the program exits 0 (${said(res)})`);
    const { notes } = answerOf(res);
    assert.strictEqual(notes.length, 1, said(res));
    assert.ok(notes[0].includes(UNREAD_WORDS('app#12')), said(res));
    assert.deepStrictEqual(world.plan('app'), { batches: [batchOf('one', 'building', issue(12), issue(13))] });
  });

  test('the park\'s reads are made with no lock held: an events run started while they wait ends before any answers, and the plan holds both changes', async (t) => {
    const world = mkBatchWorld({
      viewWaitMs: 2000,
      issues: { [APP]: [ghIssue(12, ['status:qa']), ghIssue(13, ['status:qa'])] },
      plans: { app: { batches: [batchOf('one', 'building', issue(12), issue(13))] } },
    });
    const parked = endedRun(world.startFeed(eventsOf(world, [event(13, 'park')])));
    await t.waitFor(() => assert.ok(world.gh.asked() > 0, 'the park asked GitHub'), { timeout: SPAWN_TIMEOUT });
    const fed = await endedRun(world.startFeed(eventsOf(world, [event(20, 'claim')])));
    assert.strictEqual(fed.code, 0, `the claim's run exits 0 (${said(fed)})`);
    assert.deepStrictEqual(world.gh.answered(), [], 'no slow read had answered when the claim\'s run ended');
    const done = await parked;
    assert.strictEqual(done.code, 0, `the park's run exits 0 (${said(done)})`);
    assert.deepStrictEqual(world.plan('app'), { batches: [batchOf('one', 'complete', issue(12), issue(13)), batchOf('app#20', 'building', issue(20))] });
  });
});

describe('batch feed: events, a claim of an issue a plan lists', () => {
  test('a claim of an issue of a waiting batch, GitHub showing it at status:building: GitHub is asked with no lock held, and the plan holds that batch at building', async (t) => {
    const world = mkBatchWorld({
      viewWaitMs: 2000,
      issues: { [APP]: [ghIssue(12, ['status:building']), ghIssue(13, ['status:specced'])] },
      plans: { app: { batches: [batchOf('one', 'waiting', issue(12), issue(13))] } },
    });
    let ended = false;
    const claimed = endedRun(world.startFeed(eventsOf(world, [event(12, 'claim')]))).then((res) => { ended = true; return res; });
    await t.waitFor(() => assert.ok(world.gh.asked() > 0 || ended, 'GitHub asked, or the claim\'s run ended'), { timeout: SPAWN_TIMEOUT });
    assert.strictEqual(world.gh.asked() > 0, true, 'GitHub asked');
    const fed = await endedRun(world.startFeed(eventsOf(world, [event(20, 'claim')])));
    assert.strictEqual(fed.code, 0, `the run started meanwhile exits 0 (${said(fed)})`);
    assert.deepStrictEqual(world.gh.answered(), [], 'no slow read had answered when the run started meanwhile ended');
    const done = await claimed;
    assert.strictEqual(done.code, 0, `the claim's run exits 0 (${said(done)})`);
    assert.deepStrictEqual(answerOf(done), {}, 'its answer');
    assert.deepStrictEqual(world.plan('app'), { batches: [batchOf('app#20', 'building', issue(20)), batchOf('one', 'building', issue(12), issue(13))] });
  });

  test('building one, waiting two and waiting three, and a claim of app#13 in three: three turns building and is batch 2, ahead of two', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(11, ['status:building']), ghIssue(12, ['status:specced']), ghIssue(13, ['status:building'])] },
      plans: { app: { batches: [batchOf('one', 'building', issue(11)), batchOf('two', 'waiting', issue(12)), batchOf('three', 'waiting', issue(13))] } },
    });
    const res = world.feed(eventsOf(world, [event(13, 'claim')]));
    assert.strictEqual(res.code, 0, `the program exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan('app'), { batches: [batchOf('one', 'building', issue(11)), batchOf('three', 'building', issue(13)), batchOf('two', 'waiting', issue(12))] });
  });

  test('a claim of app#12, carrying agent:ok, in waiting batch one beside app#13 at status:specced: app#12 moves to a new batch app#12 at building, and one stays waiting behind it with app#13', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:building', 'agent:ok']), ghIssue(13, ['status:specced'])] },
      plans: { app: { batches: [batchOf('one', 'waiting', issue(12), issue(13))] } },
    });
    const res = world.feed(eventsOf(world, [event(12, 'claim')]));
    assert.strictEqual(res.code, 0, `the program exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan('app'), { batches: [batchOf('app#12', 'building', issue(12)), batchOf('one', 'waiting', issue(13))] });
  });
});

describe('batch feed: start', () => {
  test('start brings the home plan up to GitHub, and its answer holds one note naming both issues it could not read, app#15 and lib#7', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:qa']), ghIssue(13, ['status:complete'], 'closed'), ghIssue(14, ['status:blocked']), ghIssue(17, ['status:qa'])] },
      plans: {
        app: {
          batches: [
            batchOf('first', 'waiting', issue(12), issue(13), issue(15)),
            batchOf('second', 'waiting', issue(14), issue(7, LIB)),
            batchOf('third', 'waiting', issue(17)),
          ],
        },
      },
    });
    const res = world.feed({ op: 'start', home: world.homeOf('app'), session: SESSION });
    assert.strictEqual(res.code, 0, `the program exits 0 (${said(res)})`);
    assert.deepStrictEqual(answerOf(res), {
      notes: ['GitHub could not be read for 2 planned issues (app#15, lib#7), so their batches stay as they are. If one is gone: workkit batch remove <owner/name>#<n>'],
    }, 'one line naming the two issues GitHub does not hold');
    assert.deepStrictEqual(world.plan('app'), {
      batches: [
        batchOf('third', 'complete', issue(17)),
        batchOf('first', 'waiting', issue(12), issue(13), issue(15)),
        batchOf('second', 'waiting', issue(7, LIB)),
      ],
    });
  });

  test('a plan of three issues and GitHub reading none of them: the answer\'s one plan note names all three, and the plan file is as it was', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:qa']), ghIssue(13, ['status:qa']), ghIssue(14, ['status:qa'])] },
      plans: { app: idsOn({ batches: [batchOf('one', 'building', issue(12), issue(13)), batchOf('two', 'waiting', issue(14))] }) },
      unreadable: [APP],
    });
    const before = world.planText('app');
    const res = world.feed({ op: 'start', home: world.homeOf('app'), session: SESSION });
    assert.strictEqual(res.code, 0, `the program exits 0 (${said(res)})`);
    assert.deepStrictEqual(planNotes(res), [UNREAD_LIST(['app#12', 'app#13', 'app#14'])], 'one line, not one per issue');
    assert.strictEqual(world.planText('app'), before, 'the plan file as it was');
  });

  test('a plan of one issue and GitHub not reading it: the answer\'s one plan note names that issue and its remove hint', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:qa'])] },
      plans: { app: { batches: [batchOf('one', 'building', issue(12))] } },
      unreadable: [APP],
    });
    const res = world.feed({ op: 'start', home: world.homeOf('app'), session: SESSION });
    assert.strictEqual(res.code, 0, `the program exits 0 (${said(res)})`);
    assert.deepStrictEqual(planNotes(res), ['GitHub could not be read for app#12; its batch stays as it is. If the issue is gone: workkit batch remove acme/app#12'], 'the per-issue line');
  });

  test('a plan file holding parked and no status, or a status of done: the catch-up taking #14 out writes each batch back waiting, holding only its new id, name, status, repo and number', () => {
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
    assert.strictEqual(res.code, 0, `the program exits 0 (${said(res)})`);
    assert.deepStrictEqual(world.plan('app'), { batches: [batchOf('one', 'waiting', issue(12)), batchOf('two', 'waiting', issue(7, LIB))] });
    for (const id of world.ids('app')) assert.match(id, UUID_V4);
  });

  test('every listed issue closed: the catch-up empties the plan', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:complete'], 'closed'), ghIssue(13, ['status:qa'], 'closed')], [LIB]: [ghIssue(7, ['status:building'], 'closed')] },
      plans: { app: { batches: [batchOf('one', 'complete', issue(12)), batchOf('two', 'building', issue(13), issue(7, LIB))] } },
    });
    const res = world.feed({ op: 'start', home: world.homeOf('app'), session: SESSION });
    assert.strictEqual(res.code, 0, `the program exits 0 (${said(res)})`);
    assert.deepStrictEqual(answerOf(res), {}, 'every issue read: no note');
    assert.deepStrictEqual(world.plan('app'), { batches: [] });
  });

  test('a plan that is not JSON: exit 0, one note that it could not be brought up to date, and the file as it was', () => {
    const world = mkBatchWorld({ plans: { app: '{ "batches": [\n' } });
    const res = world.feed({ op: 'start', home: world.homeOf('app'), session: SESSION });
    assert.strictEqual(res.code, 0, `the program exits 0 (${said(res)})`);
    const { notes } = answerOf(res);
    assert.strictEqual(notes.length, 1, said(res));
    assert.ok(notes[0].includes('could not be brought up to date'), said(res));
    assert.strictEqual(world.planText('app'), '{ "batches": [\n', 'the file as it was');
  });

  test('the lock held by another process past the wait: exit 0, one note naming the lock in the machine folder, and the file as it was', async (t) => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:qa'])] },
      plans: { app: { batches: [batchOf('one', 'building', issue(12))] } },
    });
    const before = world.planText('app');
    const lock = await world.holdLock(t);
    t.after(() => lock.release());
    const res = await endedRun(world.startFeed({ op: 'start', home: world.homeOf('app'), session: SESSION }));
    assert.strictEqual(res.code, 0, `the program exits 0 (${said(res)})`);
    const { notes } = answerOf(res);
    assert.strictEqual(notes.length, 1, said(res));
    const named = lockNamed(notes[0], 'no batch plan was brought up to date');
    assert.notStrictEqual(named, null, `the note is the lock's line (${said(res)})`);
    assert.strictEqual(path.relative(world.workflowHome, named).startsWith('..'), false, `the lock is in the machine folder, got ${named}`);
    assert.strictEqual(world.planText('app'), before, 'the plan file as it was');
  });
});

describe('batch feed: start, the open issues', () => {
  test('open issues at inbox, specced, building and qa, and a closed specced one, app#13 in a waiting batch: the open-issues file holds the inbox and specced ones, batched or not, and no other', () => {
    const world = mkBatchWorld({
      issues: {
        [APP]: [
          ghIssue(12, ['status:inbox']), ghIssue(13, ['status:specced']), ghIssue(14, ['status:specced']),
          ghIssue(15, ['status:building']), ghIssue(16, ['status:qa']), ghIssue(17, ['status:specced'], 'closed'),
        ],
        [LIB]: [ghIssue(7, ['status:inbox'])],
      },
      plans: { app: { batches: [batchOf('one', 'waiting', issue(13))] } },
    });
    const res = world.feed({ op: 'start', home: world.homeOf('app'), session: SESSION });
    assert.strictEqual(res.code, 0, `the program exits 0 (${said(res)})`);
    assert.deepStrictEqual(answerOf(res), {}, 'no note');
    const held = JSON.parse(fs.readFileSync(openIssuesFile(world), 'utf8'));
    assert.deepStrictEqual([...held].sort((a, b) => a.number - b.number), [issue(12), issue(13), issue(14)]);
  });

  test('gh failing every read of the plan\'s repo: one note that the open issues were not read, and the open-issues file as it was', () => {
    const world = mkBatchWorld({ issues: { [APP]: [ghIssue(12, ['status:inbox'])] }, plans: { app: { batches: [] } }, unreadable: [APP] });
    const before = `${JSON.stringify([issue(3)])}\n`;
    fs.mkdirSync(path.dirname(openIssuesFile(world)), { recursive: true });
    fs.writeFileSync(openIssuesFile(world), before);
    const res = world.feed({ op: 'start', home: world.homeOf('app'), session: SESSION });
    assert.strictEqual(res.code, 0, `the program exits 0 (${said(res)})`);
    const notes = answerOf(res).notes || [];
    assert.strictEqual(notes.length, 1, `one note (${said(res)})`);
    const named = [world.homeOf('app'), world.roots.app].some((root) => notes[0].startsWith(`${OPEN_HEAD}${root} were not read (`));
    assert.ok(named && notes[0].endsWith(`)${OPEN_TAIL}`), `the open issues' note naming the repo, got: ${notes[0]}`);
    assert.strictEqual(fs.readFileSync(openIssuesFile(world), 'utf8'), before, 'the file as it was');
  });
});

describe('batch feed: a bad request', () => {
  test('a request that is not JSON or names no op it knows: exit 2 with a line on stderr, and the plan as it was', () => {
    const world = mkBatchWorld({ plans: { app: { batches: [batchOf('one', 'waiting', issue(12))] } } });
    const before = world.planText('app');
    const requests = ['not json', { op: 'stir', home: world.homeOf('app'), session: SESSION }];
    for (const request of requests) {
      const res = world.feed(request);
      assert.strictEqual(res.code, 2, `${JSON.stringify(request)}: exit 2 (${said(res)})`);
      assert.strictEqual(res.err.trim().length > 0, true, `${JSON.stringify(request)}: a usage line (${said(res)})`);
    }
    assert.strictEqual(world.planText('app'), before, 'the plan as it was');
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
    answers.forEach((res, i) => assert.strictEqual(res.code, 0, `run ${i + 1} exits 0 (${said(res)})`));
    assert.deepStrictEqual(byNumber(world.plan('app').batches), NUMBERS.map(claimed));
  });

  test('a plan shown, then an add, a go and an edit raced by fifty events runs at once: every run exits 0 and its change is in the plan, the file is in order, each id is there once and the lock folder is gone', async () => {
    const NAMED = batchOf('the batch in hand', 'building', issue(200));
    const WAITS = batchOf('the waiting batch here', 'waiting', issue(300));
    // The claims can land before the add reads the plan, so the cap must hold them all and the three batches beside them.
    const world = shownWorld({
      issues: { [APP]: [...NUMBERS.map((n) => ghIssue(n, ['status:building'])), ghIssue(100, ['status:specced']), ghIssue(200, ['status:building']), ghIssue(300, ['status:specced'])] },
      plans: { app: { batches: [NAMED, WAITS] } },
      settings: { batch: { maxBatches: NUMBERS.length + 3 } },
    });
    const claims = NUMBERS.map((n) => claimRun(world, n));
    const verbs = [
      ['add', '100', ...naming('the added batch here', 'its one issue joins the plan beside claims')],
      ['go', '2'],
      ['edit', '1', '--name', 'the', 'renamed', 'batch'],
    ].map((args) => world.startRun(args));
    const ended = await Promise.all([...verbs, ...claims].map(endedRun));
    const names = ['add', 'go', 'edit', ...NUMBERS.map((n) => `events run ${n}`)];
    ended.forEach((res, i) => assert.strictEqual(res.code, 0, `${names[i]} exits 0 (${said(res)})`));
    const { batches } = world.plan('app');
    assert.deepStrictEqual(byNumber(batches), [
      ...NUMBERS.map(claimed),
      { ...batchOf('the added batch here', 'waiting', issue(100)), description: 'its one issue joins the plan beside claims' },
      { ...NAMED, name: 'the renamed batch' },
      { ...WAITS, status: 'building' },
    ]);
    const firstWaiting = batches.findIndex((b) => b.status === 'waiting');
    assert.ok(batches.slice(firstWaiting).every((b) => b.status === 'waiting'), `the building batches ahead of every waiting one, got: ${batches.map((b) => b.status)}`);
    const ids = world.ids('app');
    for (const id of ids) assert.match(id, UUID_V4);
    assert.strictEqual(new Set(ids).size, batches.length, 'each id once');
    assert.strictEqual(world.lockLeft(), false, 'the lock folder gone');
  });

  test('the lock held by another process past the wait: the program and a verb each say the lock\'s line, write nothing and exit non-zero', async (t) => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:building']), ghIssue(13, ['status:specced'])] },
      plans: { app: { batches: [batchOf('one', 'building', issue(12))] } },
    });
    const before = world.planText('app');
    const lock = await world.holdLock(t);
    t.after(() => lock.release());
    const [fed, added] = await Promise.all([
      endedRun(world.startFeed(eventsOf(world, [event(20, 'claim')]))),
      endedRun(world.startRun(['add', '13'])),
    ]);
    for (const [what, res] of [['the program', fed], ['add', added]]) {
      assert.notStrictEqual(res.code, 0, `${what} exits non-zero (${said(res)})`);
      const named = lockNamed(res.err);
      assert.notStrictEqual(named, null, `${what} says the lock's line (${said(res)})`);
      assert.strictEqual(path.relative(world.workflowHome, named).startsWith('..'), false, `${what}: the lock is in the machine folder, got ${named}`);
    }
    assert.strictEqual(lockNamed(fed.err), lockNamed(added.err), 'one lock for both');
    assert.strictEqual(world.planText('app'), before, 'the plan file as it was');
  });
});

describe('batch feed: no GitHub read inside the lock', () => {
  test('a start waiting on a slow gh: an events run started meanwhile ends before the slow read answers, and the plan holds both changes', async (t) => {
    const world = mkBatchWorld({
      viewWaitMs: 2000,
      issues: { [APP]: [ghIssue(12, ['status:qa']), ghIssue(13, ['status:qa'])] },
      plans: { app: { batches: [batchOf('one', 'building', issue(12), issue(13))] } },
    });
    const catchUp = endedRun(world.startFeed({ op: 'start', home: world.homeOf('app'), session: SESSION }));
    await t.waitFor(() => assert.ok(world.gh.asked() > 0, 'the catch-up asked GitHub'), { timeout: SPAWN_TIMEOUT });
    const fed = await endedRun(world.startFeed(eventsOf(world, [event(20, 'claim')])));
    assert.strictEqual(fed.code, 0, `the events run exits 0 (${said(fed)})`);
    assert.deepStrictEqual(world.gh.answered(), [], 'no slow read had answered when the events run ended');
    const started = await catchUp;
    assert.strictEqual(started.code, 0, `the catch-up exits 0 (${said(started)})`);
    assert.deepStrictEqual(world.plan('app'), { batches: [batchOf('one', 'complete', issue(12), issue(13)), batchOf('app#20', 'building', issue(20))] }, 'the claim\'s batch and the catch-up\'s complete batch');
  });

});

describe('batch feed: one GitHub request per 100 issues of a repo', () => {
  test('a catch-up of a plan of 101 issues, app#1 in a complete batch and reopened at status:specced: two issues reads, both asked before either answers, every issue read and the complete batch back at building', () => {
    const numbers = Array.from({ length: 101 }, (_, i) => i + 1);
    const rest = numbers.slice(1).map((n) => issue(n));
    // The wait gives the second request time to start on a loaded machine, and stays under GH_TIMEOUT_MS.
    const world = mkBatchWorld({
      viewWaitMs: 2000,
      issues: { [APP]: [ghIssue(1, ['status:specced']), ...numbers.slice(1).map((n) => ghIssue(n, ['status:qa']))] },
      plans: { app: { batches: [batchOf('done', 'complete', issue(1)), batchOf('one', 'building', ...rest)] } },
    });
    const res = world.run(['show']);
    assert.strictEqual(res.code, 0, `show exits 0 (${said(res)})`);
    assert.deepStrictEqual(commandsOf(world), ['api graphql', 'api graphql'], 'two issues reads, no gh issue view');
    assert.deepStrictEqual(world.gh.answered(), [2, 2], 'each answer saw both requests asked');
    assert.deepStrictEqual(world.gh.queried().sort(), numbers.map((n) => `${APP}#${n}`).sort(), 'every listed issue asked once, app#1 of the complete batch among them');
    assert.deepStrictEqual(world.plan('app'), { batches: [batchOf('one', 'complete', ...rest), batchOf('done', 'building', issue(1))] });
  });

  test('a start whose plan lists app#13, which GitHub does not hold: one issues read, app#13 named unread with its batch as it was, and app#12 and app#14 caught up', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:qa']), ghIssue(14, ['status:specced'])] },
      plans: { app: { batches: [batchOf('one', 'complete', issue(14)), batchOf('two', 'building', issue(12), issue(13))] } },
    });
    const res = world.feed({ op: 'start', home: world.homeOf('app'), session: SESSION });
    assert.strictEqual(res.code, 0, `the program exits 0 (${said(res)})`);
    assert.deepStrictEqual(commandsOf(world), ['api graphql'], 'one issues read');
    assert.deepStrictEqual(answerOf(res), {
      notes: ['GitHub could not be read for app#13; its batch stays as it is. If the issue is gone: workkit batch remove acme/app#13'],
    }, 'the unread line for app#13 alone');
    assert.deepStrictEqual(world.plan('app'), { batches: [batchOf('one', 'building', issue(14)), batchOf('two', 'building', issue(12), issue(13))] });
  });

  test('a start whose plan lists app#12 and lib#7 and lib#8, every read of lib failing with no JSON: one request per repo, lib#7 and lib#8 unread, and app#12 caught up', () => {
    const world = mkBatchWorld({
      issues: { [APP]: [ghIssue(12, ['status:qa'])], [LIB]: [ghIssue(7, ['status:qa']), ghIssue(8, ['status:qa'])] },
      unreadable: [LIB],
      plans: { app: { batches: [batchOf('one', 'building', issue(12)), batchOf('two', 'building', issue(7, LIB), issue(8, LIB))] } },
    });
    const res = world.feed({ op: 'start', home: world.homeOf('app'), session: SESSION });
    assert.strictEqual(res.code, 0, `the program exits 0 (${said(res)})`);
    assert.deepStrictEqual(commandsOf(world), ['api graphql', 'api graphql'], 'one issues read per repo');
    assert.deepStrictEqual(answerOf(res), { notes: [UNREAD_LIST(['lib#7', 'lib#8'])] }, 'one line naming both lib issues');
    assert.deepStrictEqual(world.plan('app'), { batches: [batchOf('one', 'complete', issue(12)), batchOf('two', 'building', issue(7, LIB), issue(8, LIB))] });
  });
});

describe('batch feed: the opt-in', () => {
  test('a home that has not opted in: exit 1 with the verbs\' opt-in line, and no .workkit/ made there', () => {
    const world = mkBatchWorld({ issues: { [PLAIN]: [ghIssue(12, ['status:specced'])] } });
    const res = world.feed({
      op: 'events', home: world.homeOf('plain'), session: SESSION, events: [event(12, 'claim', SESSION, PLAIN)],
    });
    assert.strictEqual(res.code, 1, `the program exits 1 (${said(res)})`);
    const verb = world.run(['add', '12', ...naming('the plain batch here', 'a repo that has not opted in')], { cwd: 'plain' });
    assert.strictEqual(res.err.trim(), verb.err.trim(), 'the line the verbs say there');
    assert.strictEqual(fs.existsSync(path.join(world.roots.plain, '.workkit')), false, 'no .workkit/ made');
  });
});
