// Tests for `workkit batch` over work folders, run whole with each chat's session id: a verb acts on the plan of
// the folder its chat holds alone, an issue sits in one folder's plan only (an add refused, a claim placing
// nothing), a chat holding no folder has no plan, a chat's folder of another repo is its plan wherever it works,
// and a run by hand picks its folder by --work or by being the repo's only one.

const assert = require('node:assert/strict');
const { describe, test, SPAWN_TIMEOUT } = require('../../lib/harness');
const {
  mkWorkWorld, planOf, ghIssue, said, endedRun, APP,
} = require('./helpers');
const { planLine, joinCalls } = require('../batch/helpers');

const A = 'sessA';
const B = 'sessB';
const NO_FOLDER = 'this chat holds no work folder; run workkit work show, take a released folder whose Active line fits the work (workkit work take <work>), else start one (workkit work new <work>), asking the owner nothing, then tell the owner in one line which folder this chat holds';
const SPECCED = (...numbers) => numbers.map((n) => ghIssue(n, ['status:specced']));

/** The `--name` and `--description` arguments of a new batch, each word its own argument. */
const naming = ['--name', 'the', 'harness', 'hooks', 'work', '--description', 'builds', 'the', 'harness', 'hooks', 'for', 'every', 'chat'];

/** The issue numbers a folder's plan holds, in order; none for no file. */
const numbersIn = (w, work) => {
  const text = w.planText(work);
  return text.trim() === '' ? [] : JSON.parse(text).batches.flatMap((b) => b.issues.map((i) => i.number));
};

describe('workkit batch: each chat\'s own plan', () => {
  test('chat A holding harness adds an issue: only harness/batch.json changes, and chat B\'s line for docs is as it was', () => {
    const w = mkWorkWorld({ issues: SPECCED(12, 20), folders: { harness: {}, docs: { plan: planOf('the docs pass work', 'waiting', 12) } } });
    w.mark(A, 'harness', true);
    w.mark(B, 'docs', true);
    const before = w.batch(['show'], { session: B });
    assert.strictEqual(before.code, 0, `B's show exits 0 (${said(before)})`);
    const docs = w.planText('docs');
    const res = w.batch(['add', '20', ...naming], { session: A });
    assert.strictEqual(res.code, 0, `A's add exits 0 (${said(res)})`);
    assert.deepStrictEqual(numbersIn(w, 'harness'), [20], 'harness\'s plan holds the added issue');
    assert.strictEqual(w.planText('docs'), docs, 'docs\'s plan file byte for byte');
    const after = w.batch(['show'], { session: B });
    assert.strictEqual(planLine(after), planLine(before), 'B\'s batch line');
  });

  test('an issue in docs\'s plan: A\'s add of it is refused naming docs, and A\'s claim of it places nothing in harness while a claim of an unplanned one does', () => {
    const w = mkWorkWorld({ issues: [...SPECCED(12), ghIssue(30, ['status:building'])], folders: { harness: {}, docs: { plan: planOf('the docs pass work', 'waiting', 12) } } });
    w.mark(A, 'harness', true);
    w.mark(B, 'docs', true);
    const docs = w.planText('docs');
    const added = w.batch(['add', '12', ...naming], { session: A });
    assert.notStrictEqual(added.code, 0, `the add is refused (${said(added)})`);
    assert.match(`${added.out}\n${added.err}`, /(acme\/)?app#12 is in the plan of docs/, 'the refusal names the work holding it');
    assert.strictEqual(w.planText('harness'), '', 'nothing written to harness');
    const claims = [12, 30].map((number) => ({
      repo: APP, number, kind: 'claim', session: A, ms: Date.now(),
    }));
    const fed = w.batchFeed({
      op: 'events', folder: w.kitFolder('harness'), session: A, events: claims,
    });
    assert.strictEqual(fed.code, 0, `the events run exits 0 (${said(fed)})`);
    assert.deepStrictEqual(numbersIn(w, 'harness'), [30], 'the unplanned claim is placed, the one docs plans is not');
    assert.strictEqual(w.planText('docs'), docs, 'docs\'s plan file byte for byte');
  });

  test('docs\'s plan not JSON: A\'s add and A\'s claim are each refused naming docs\'s batch.json, and nothing is written to harness', () => {
    const w = mkWorkWorld({ issues: SPECCED(20), folders: { harness: {}, docs: { plan: '{ not json' } } });
    w.mark(A, 'harness', true);
    const docsPlan = /state[\\/]docs[\\/]batch\.json/;
    const added = w.batch(['add', '20', ...naming], { session: A });
    assert.strictEqual(added.code, 1, `the add exits 1 (${said(added)})`);
    assert.match(added.err, docsPlan, `the add names docs's batch.json (${said(added)})`);
    const fed = w.batchFeed({
      op: 'events', folder: w.kitFolder('harness'), session: A, events: [{
        repo: APP, number: 20, kind: 'claim', session: A, ms: Date.now(),
      }],
    });
    assert.strictEqual(fed.code, 1, `the events run exits 1 (${said(fed)})`);
    assert.match(fed.err.trim().split('\n').pop(), docsPlan, `its last stderr line names docs's batch.json (${said(fed)})`);
    assert.strictEqual(w.planText('harness'), '', 'nothing written to harness');
  });

  test('chats A and B adding app#20 at once, each to its own folder, GitHub slow to answer: exactly one add lands, and the issue sits in one plan', async (t) => {
    const w = mkWorkWorld({ issues: SPECCED(20), folders: { harness: {}, docs: {} }, held: true });
    t.after(w.gh.release);
    w.mark(A, 'harness', true);
    w.mark(B, 'docs', true);
    const runs = [A, B].map((session) => w.startBatch(['add', '20', ...naming], { session }));
    await t.waitFor(() => assert.strictEqual(w.gh.asked(), 2, 'both adds asked GitHub'), { timeout: SPAWN_TIMEOUT });
    assert.deepStrictEqual(w.gh.answered(), [], 'neither had its answer when both had asked');
    w.gh.release();
    const ended = await Promise.all(runs.map(endedRun));
    assert.deepStrictEqual(ended.map((res) => res.code === 0).filter(Boolean), [true], `exactly one add exits 0 (${ended.map(said).join('; ')})`);
    const refused = ended.find((res) => res.code !== 0);
    assert.match(`${refused.out}\n${refused.err}`, /(acme\/)?app#20 is in the plan of (harness|docs)/, 'the other is refused naming the work holding it');
    assert.deepStrictEqual([numbersIn(w, 'harness'), numbersIn(w, 'docs')].flat(), [20], 'app#20 in one plan only');
  });
});

describe('workkit batch: the hold follows the chat', () => {
  test('chat A holding app\'s harness, its shell in lib, which holds tools of its own: show shows harness\'s plan', () => {
    const w = mkWorkWorld({ issues: SPECCED(12), folders: { harness: { plan: planOf('the harness hooks work', 'waiting', 12) } }, libFolders: { tools: { plan: planOf('the lib tools work', 'waiting', 50) } } });
    w.mark(A, 'harness', true);
    const res = w.batch(['show'], { session: A, cwd: w.lib });
    assert.strictEqual(res.code, 0, `show exits 0 (${said(res)})`);
    assert.strictEqual(planLine(res), '**[harness • Batch 1/1 • the harness hooks work • `waiting`]**', 'app\'s harness plan');
  });
});

describe('workkit batch: a chat holding no folder', () => {
  test('every verb refuses with the no-folder line, and no plan changes', () => {
    const w = mkWorkWorld({ issues: SPECCED(12, 13, 20), folders: { harness: { plan: planOf('the harness hooks work', 'waiting', 12) }, docs: { plan: planOf('the docs pass work', 'waiting', 13) } } });
    w.mark(A, 'harness', true);
    w.mark(B, 'docs', true);
    const plans = ['harness', 'docs'].map((work) => w.planText(work));
    const verbs = [['show'], ['add', '20', ...naming], ['edit', '1', '--name', 'a', 'new', 'name'], ['remove', '12'], ['move', '1', 'last'], ['go', '1']];
    for (const args of verbs) {
      const res = w.batch(args, { session: 'sessC' });
      assert.notStrictEqual(res.code, 0, `${args[0]} is refused (${said(res)})`);
      assert.ok(`${res.out}\n${res.err}`.includes(NO_FOLDER), `${args[0]} says the no-folder line (${said(res)})`);
    }
    assert.deepStrictEqual(['harness', 'docs'].map((work) => w.planText(work)), plans, 'both plan files byte for byte');
  });
});

describe('workkit batch: a run by hand', () => {
  test('one work folder: show shows its plan; two and no flag: refused naming both; --work docs: docs\'s plan; --work inside a chat: refused', () => {
    const one = mkWorkWorld({ issues: SPECCED(13), folders: { docs: { plan: planOf('the docs pass work', 'waiting', 13) } } });
    const alone = one.batch(['show']);
    assert.strictEqual(alone.code, 0, `show exits 0 (${said(alone)})`);
    assert.strictEqual(planLine(alone), '**[docs • Batch 1/1 • the docs pass work • `waiting`]**', 'the only folder\'s plan, under its name');

    const w = mkWorkWorld({ issues: SPECCED(12, 13), folders: { harness: { plan: planOf('the harness hooks work', 'waiting', 12) }, docs: { plan: planOf('the docs pass work', 'waiting', 13) } } });
    const either = w.batch(['show']);
    assert.notStrictEqual(either.code, 0, `show with two folders and no flag is refused (${said(either)})`);
    for (const work of ['harness', 'docs']) assert.ok(`${either.out}\n${either.err}`.includes(work), `the refusal names ${work} (${said(either)})`);
    const named = w.batch(['show', '--work', 'docs']);
    assert.strictEqual(named.code, 0, `show --work docs exits 0 (${said(named)})`);
    assert.strictEqual(planLine(named), '**[docs • Batch 1/1 • the docs pass work • `waiting`]**', 'docs\'s plan, under its name');
    w.mark(A, 'harness', true);
    const inChat = w.batch(['show', '--work', 'docs'], { session: A });
    assert.notStrictEqual(inChat.code, 0, `--work inside a chat is refused (${said(inChat)})`);
  });

  test('two work folders, a waiting batch in each: the call add app#20 --work docs prints, run as printed, puts app#20 in docs\'s plan, and harness\'s is as it was', () => {
    const w = mkWorkWorld({ issues: SPECCED(12, 13, 20), folders: { harness: { plan: planOf('the harness hooks work', 'waiting', 12) }, docs: { plan: planOf('the docs pass work', 'waiting', 13) } } });
    const listed = w.batch(['add', '20', '--work', 'docs', ...naming]);
    const [call] = joinCalls(listed);
    assert.ok(call, `a call is printed (${said(listed)})`);
    const res = w.batch(call);
    assert.strictEqual(res.code, 0, `${call.join(' ')} exits 0 (${said(res)})`);
    assert.deepStrictEqual([numbersIn(w, 'docs'), numbersIn(w, 'harness')], [[13, 20], [12]]);
  });
});
