// Tests for workflow/work/feed.js, the program workflow:work runs with one JSON request, `{ op, session }` and, but at a start, `root`:
// `start` takes a work folder for the chat (the folder the previous session's marker names after a /clear, or at a fork's
// first start the one of the chat its transcript was forked from, told by the moment `at` it was opened, else its own marker's when no other chat holds it, else
// none, whatever folders are free), `end` releases it and deletes it when empty (never
// at a /clear), and `keep` writes a held marker again. Of the markers naming one folder only the one written last counts,
// so a taken folder stays with its taker. A hold whose marker was last written over a day ago is no hold, and
// a chat holding a folder of another repo keeps it. Each case runs the program whole on real folders and markers, so the
// lock is the real one. The hook that runs it, and what the start says: test/mods/work-hook.test.ts.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  mkWorkWorld, sessionDoc, planOf, chatRow, said, endedRun,
} = require('./helpers');

const A = 'sessA';
const B = 'sessB';
const C = 'sessC';

/** The program's `op` for chat `session`, `extra` laid over the request, a start's with no root as the hook sends it; asserted to exit 0. */
const fed = (w, op, session, extra = {}) => {
  const res = w.feed({
    op, ...(op === 'start' ? {} : { root: w.feedRoot() }), session, ...extra,
  });
  assert.strictEqual(res.code, 0, `${op} for ${session} exits 0 (${said(res)})`);
  return res;
};

/** The work folder chat `session` holds by its marker, or null. */
const heldBy = (w, session) => {
  const m = w.marker(session);
  return m && m.held === true ? path.basename(m.folder) : null;
};

/** The repo and work folder chat `session` holds by its marker, `<repo>/<work>`, or null. */
const heldAt = (w, session) => {
  const m = w.marker(session);
  return m && m.held === true ? `${path.basename(path.resolve(m.folder, '..', '..', '..'))}/${path.basename(m.folder)}` : null;
};

const ACTIVE = { harness: sessionDoc('#12: the harness hooks, mid-build'), docs: sessionDoc('#30: the docs pass'), tools: sessionDoc('#50: the lib tools') };
const HOUR = 3600e3;

/** Chat `session`'s transcript made now, its first message copied from A. */
const forkOfA = (w, session = B) => w.transcript(session, [chatRow('u1', 'build the harness hooks', A), chatRow('u2', 'go on')]);

describe('work feed: start', () => {
  test('a chat with no marker beside one free folder, two, or one whose holder\'s marker was last written 25 hours ago: it holds none, and no marker is written', () => {
    for (const [what, works, holder] of [['one', ['harness'], null], ['two', ['docs', 'harness'], null], ['a dead chat\'s', ['harness'], B]]) {
      const w = mkWorkWorld({ folders: Object.fromEntries(works.map((work) => [work, { session: ACTIVE[work] }])) });
      if (holder) {
        w.mark(holder, 'harness', true);
        w.age(holder, 25 * HOUR);
      }
      const theirs = w.markText(B);
      fed(w, 'start', A);
      assert.strictEqual(w.markText(A), null, `${what}: the chat has no marker, so it holds none`);
      assert.strictEqual(w.markText(B), theirs, `${what}: the other chat's marker as it was`);
    }
  });

  test('a chat that held harness and one that held none, both ended, the second starting first: it holds none, and the first holds harness again', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness } } });
    w.mark(A, 'harness', true);
    fed(w, 'end', A);
    fed(w, 'start', B);
    assert.strictEqual(heldBy(w, B), null, 'the chat that held none holds none');
    fed(w, 'start', A);
    assert.deepStrictEqual(w.holders('harness'), [A], 'harness is back with the chat that held it');
  });

  test('case 8: two chats, harness and docs their own, restarted together: each holds its own, whichever starts first', () => {
    for (const turns of [[A, B], [B, A]]) {
      const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness }, docs: { session: ACTIVE.docs } } });
      w.mark(A, 'harness', false);
      w.mark(B, 'docs', false);
      for (const session of turns) fed(w, 'start', session);
      assert.deepStrictEqual([heldBy(w, A), heldBy(w, B)], ['harness', 'docs'], `${turns[0]} first`);
    }
  });

  test('one folder held by another chat and none released: the new chat holds none, and the other keeps it', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness } } });
    w.mark(B, 'harness', true);
    fed(w, 'start', A);
    assert.strictEqual(heldBy(w, A), null, 'the chat holds none');
    assert.deepStrictEqual(w.holders('harness'), [B], 'the other chat still holds harness');
  });

  test('a --resume whose folder another chat took 25 hours ago and never released, its end never run: the chat holds none, and the other\'s resume holds it still', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness } } });
    w.mark(A, 'harness', false);
    w.age(A, 26 * HOUR);
    w.mark(B, 'harness', true);
    w.age(B, 25 * HOUR);
    const theirs = w.markText(B);
    fed(w, 'start', A);
    assert.strictEqual(heldBy(w, A), null, 'the chat whose folder was taken holds none');
    assert.strictEqual(w.markText(B), theirs, 'the taker\'s marker as it was');
    fed(w, 'start', B);
    assert.deepStrictEqual(w.holders('harness'), [B], 'the taker holds harness');
  });

  test('a chat whose folder another chat took: it starts holding none while the taker\'s marker names harness, and holds harness again once the taker took docs', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness }, docs: { session: ACTIVE.docs } } });
    w.mark(A, 'harness', false);
    w.age(A, HOUR);
    w.mark(B, 'harness', true);
    fed(w, 'start', A);
    assert.strictEqual(heldBy(w, A), null, 'none while the taker holds it');
    w.mark(B, 'docs', true);
    fed(w, 'start', A);
    assert.deepStrictEqual([heldBy(w, A), heldBy(w, B)], ['harness', 'docs'], 'each its own folder');
  });

  test('a /clear after the end released harness, with docs and notes released beside it: the new session holds harness', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness }, docs: { session: ACTIVE.docs }, notes: { session: sessionDoc('#40: notes') } } });
    w.mark(A, 'harness', false);
    fed(w, 'start', B, { previous: A });
    assert.strictEqual(heldBy(w, B), 'harness', 'the cleared session\'s folder');
    assert.deepStrictEqual([w.holders('docs'), w.holders('notes')], [[], []], 'the other two stay released');
  });

  test('a /clear whose end never ran, the cleared session still holding harness, with docs and notes released: the new session holds harness, and the cleared marker reads held: false', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness }, docs: { session: ACTIVE.docs }, notes: { session: sessionDoc('#40: notes') } } });
    w.mark(A, 'harness', true);
    fed(w, 'start', B, { previous: A });
    assert.strictEqual(heldBy(w, B), 'harness', 'the cleared session\'s folder');
    assert.deepStrictEqual(w.holders('harness'), [B], 'no other marker says held');
    assert.strictEqual(w.marker(A).held, false, 'the cleared session\'s marker reads held: false');
  });

  test('a /clear in app whose cleared session held tools of lib, its end run or not: the new session holds tools, and app\'s one released harness stays released', () => {
    for (const held of [false, true]) {
      const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness } }, libFolders: { tools: { session: ACTIVE.tools } } });
      w.mark(A, 'tools', held, w.lib);
      fed(w, 'start', B, { previous: A });
      assert.strictEqual(heldAt(w, B), 'lib/tools', `held: ${held}: the new session holds lib's tools`);
      assert.deepStrictEqual(w.holders('harness'), [], `held: ${held}: app's harness stays released`);
    }
  });

  test('a keep or an end with no root: the usage line, exit 2, no marker written', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness } } });
    w.mark(A, 'harness', true);
    const before = w.markText(A);
    for (const op of ['keep', 'end']) {
      const res = w.feed({ op, root: null, session: A });
      assert.strictEqual(res.code, 2, `${op} with no root exits 2 (${said(res)})`);
    }
    assert.strictEqual(w.markText(A), before, 'the marker byte for byte');
  });

  test('a chat holding tools of lib starts in app beside one released harness: it keeps tools, its marker byte for byte, and harness stays released', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness } }, libFolders: { tools: { session: ACTIVE.tools } } });
    w.mark(A, 'tools', true, w.lib);
    const before = w.markText(A);
    fed(w, 'start', A);
    assert.strictEqual(w.markText(A), before, 'the marker as it was');
    assert.deepStrictEqual(w.holders('harness'), [], 'app\'s harness stays released');
  });

  test('a compaction of the chat holding harness, docs held by another chat and notes released: nothing changes hands', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness }, docs: { session: ACTIVE.docs }, notes: { session: sessionDoc('#40: notes') } } });
    w.mark(A, 'harness', true);
    w.mark(B, 'docs', true);
    const theirs = w.markText(B);
    fed(w, 'start', A);
    assert.strictEqual(heldBy(w, A), 'harness', 'the chat keeps harness');
    assert.strictEqual(w.markText(B), theirs, 'the other chat\'s marker byte for byte');
    assert.deepStrictEqual(w.holders('notes'), [], 'notes stays released');
  });

  test('a --resume whose marker names harness, still released, beside released docs: the chat holds harness again, and the start answers it', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness }, docs: { session: ACTIVE.docs } } });
    w.mark(A, 'harness', false);
    const res = fed(w, 'start', A);
    assert.deepStrictEqual(JSON.parse(res.out), { folder: w.kitFolder('harness') }, 'the answer');
    assert.strictEqual(heldBy(w, A), 'harness', 'its own folder');
    assert.deepStrictEqual(w.holders('docs'), [], 'docs stays released');
  });

  test('a --resume in app whose released marker names tools of lib, beside one released harness: the chat holds tools again, and harness stays released', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness } }, libFolders: { tools: { session: ACTIVE.tools } } });
    w.mark(A, 'tools', false, w.lib);
    fed(w, 'start', A);
    assert.strictEqual(heldAt(w, A), 'lib/tools', 'its own folder in lib');
    assert.deepStrictEqual(w.holders('harness'), [], 'app\'s harness stays released');
  });

  test('a --resume whose own marker still holds harness, last written 25 hours ago, no chat having taken it: the start writes the marker again, so the hold is live', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness } } });
    w.mark(A, 'harness', true);
    w.age(A, 25 * HOUR);
    fed(w, 'start', A);
    assert.strictEqual(heldBy(w, A), 'harness', 'the chat holds harness');
    assert.ok(Date.now() - fs.statSync(w.markerPath(A)).mtimeMs < HOUR, 'the marker was written again by the start');
  });

  test('a --resume whose marker names harness, which another chat took meanwhile: the chat holds none and the other keeps it', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness } } });
    w.mark(A, 'harness', false);
    w.mark(B, 'harness', true);
    fed(w, 'start', A);
    assert.strictEqual(heldBy(w, A), null, 'the chat holds none');
    assert.deepStrictEqual(w.holders('harness'), [B], 'the other chat still holds harness');
  });

  test('two chats whose released markers both name harness, the second\'s written last, starting at once: the second holds it, the first none', async () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness } } });
    for (const session of [A, B]) w.mark(session, 'harness', false);
    w.age(A, HOUR);
    const runs = [A, B].map((session) => w.startFeed({ op: 'start', session }));
    for (const res of await Promise.all(runs.map(endedRun))) assert.strictEqual(res.code, 0, `each start exits 0 (${said(res)})`);
    assert.deepStrictEqual(w.holders('harness'), [B], 'the chat whose marker was written last');
  });
});

describe('work feed: harness, taken from A by B', () => {
  /** A world whose chat A held harness, still `open` or ended, and whose chat B took it since, as A's fork or by the verb. */
  const takenBy = (way, open) => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness } } });
    w.mark(A, 'harness', true);
    if (!open) fed(w, 'end', A);
    if (way === 'fork') fed(w, 'start', B, { transcript: forkOfA(w) });
    else {
      const res = w.work(['take', 'harness'], { session: B });
      assert.strictEqual(res.code, 0, `take exits 0 (${said(res)})`);
    }
    return w;
  };

  test('as A\'s fork or by workkit work take, A open or closed: both end and start again in any order, and B holds it, A none', () => {
    for (const [way, open, ends, starts] of [
      ['fork', true, [A, B], [A, B]],
      ['fork', false, [B], [B, A]],
      ['take', true, [B, A], [A, B]],
      ['take', false, [B], [A, B]],
    ]) {
      const w = takenBy(way, open);
      for (const session of ends) fed(w, 'end', session);
      for (const session of starts) fed(w, 'start', session);
      assert.deepStrictEqual([w.holders('harness'), heldBy(w, A)], [[B], null], `${way}, A ${open ? 'open' : 'closed'}, starting ${starts.join(', ')}`);
    }
  });

  test('a /clear of A, B open or ended: the new session holds none', () => {
    for (const open of [true, false]) {
      const w = takenBy('take', true);
      if (!open) fed(w, 'end', B);
      fed(w, 'end', A, { clear: true });
      fed(w, 'start', C, { previous: A });
      assert.deepStrictEqual([w.holders('harness'), heldBy(w, C)], [open ? [B] : [], null], `B ${open ? 'open' : 'ended'}`);
    }
  });
});

describe('work feed: the start of a chat forked from A', () => {
  const HARNESS = { harness: { session: ACTIVE.harness } };
  const DOCS = { docs: { session: ACTIVE.docs } };
  const NOTES = { notes: { session: sessionDoc('#40: notes') } };
  const TOOLS = { tools: { session: ACTIVE.tools } };

  test('A holding harness, docs and notes released: the fork holds harness, A\'s marker reads held: false, and the other two stay released', () => {
    const w = mkWorkWorld({ folders: { ...HARNESS, ...DOCS, ...NOTES } });
    w.mark(A, 'harness', true);
    fed(w, 'start', B, { transcript: forkOfA(w) });
    assert.strictEqual(heldBy(w, B), 'harness', 'the fork holds A\'s folder');
    assert.strictEqual(w.marker(A).held, false, 'A\'s marker reads held: false');
    assert.deepStrictEqual([w.holders('docs'), w.holders('notes')], [[], []], 'the other two stay released');
  });

  test('case 9: a fork is told by the moment its request says it was opened, never by the clock: opened half an hour after its transcript was made, it holds harness; opened two hours after, A keeps it', () => {
    for (const [what, after, holder] of [['half an hour', HOUR / 2, B], ['two hours', 2 * HOUR, A]]) {
      const w = mkWorkWorld({ folders: HARNESS });
      w.mark(A, 'harness', true);
      const transcript = forkOfA(w);
      fed(w, 'start', B, { transcript, at: Date.now() + after });
      assert.deepStrictEqual(w.holders('harness'), [holder], `opened ${what} after`);
    }
  });

  test('A ended and released harness, docs released beside it: the fork holds harness', () => {
    const w = mkWorkWorld({ folders: { ...HARNESS, ...DOCS } });
    w.mark(A, 'harness', false);
    fed(w, 'start', B, { transcript: forkOfA(w) });
    assert.strictEqual(heldBy(w, B), 'harness', 'the fork holds A\'s folder');
  });

  test('a third chat took harness from A, docs and notes released: that chat keeps harness, and the fork holds none', () => {
    const w = mkWorkWorld({ folders: { ...HARNESS, ...DOCS, ...NOTES } });
    w.mark(A, 'harness', false);
    w.mark(C, 'harness', true);
    fed(w, 'start', B, { transcript: forkOfA(w) });
    assert.deepStrictEqual(w.holders('harness'), [C], 'the third chat still holds harness');
    assert.strictEqual(heldBy(w, B), null, 'the fork holds none');
  });

  test('the fork\'s own marker naming notes, held or released, and A holding harness: a start within the hour leaves the fork holding notes and A harness', () => {
    for (const held of [true, false]) {
      const w = mkWorkWorld({ folders: { ...HARNESS, ...NOTES } });
      w.mark(A, 'harness', true);
      w.mark(B, 'notes', held);
      fed(w, 'start', B, { transcript: forkOfA(w) });
      assert.strictEqual(heldBy(w, B), 'notes', `its own folder, its marker held: ${held}`);
      assert.deepStrictEqual(w.holders('harness'), [A], `A keeps harness, the fork's marker held: ${held}`);
    }
  });

  test('a fork whose first start took none, A having held none or a third chat its folder, and A holding harness since: the fork\'s next start within the hour leaves harness with A', () => {
    for (const [what, before] of [
      ['A held none', () => {}],
      ['a third chat held it', (w) => { w.mark(A, 'harness', false); w.mark(C, 'harness', true); }],
    ]) {
      const w = mkWorkWorld({ folders: { ...HARNESS, ...DOCS, ...NOTES } });
      before(w);
      const transcript = forkOfA(w);
      fed(w, 'start', B, { transcript });
      assert.strictEqual(heldBy(w, B), null, `${what}: the first start took none`);
      w.mark(C, 'harness', false);
      w.mark(A, 'harness', true);
      fed(w, 'start', B, { transcript });
      assert.deepStrictEqual(w.holders('harness'), [A], `${what}: A keeps harness`);
      assert.strictEqual(heldBy(w, B), null, `${what}: the fork still holds none`);
    }
  });

  test('A never held a folder, harness free beside it: the fork holds none, and only its own marker is written, naming none', () => {
    const w = mkWorkWorld({ folders: HARNESS });
    fed(w, 'start', B, { transcript: forkOfA(w) });
    assert.deepStrictEqual(w.marker(B), { folder: null, held: false }, 'the fork\'s marker');
    assert.strictEqual(w.markText(A), null, 'no marker for A');
  });

  test('A holding tools of lib, started in app beside its one released harness: the fork holds tools, and harness stays released', () => {
    const w = mkWorkWorld({ folders: HARNESS, libFolders: TOOLS });
    w.mark(A, 'tools', true, w.lib);
    fed(w, 'start', B, { transcript: forkOfA(w) });
    assert.strictEqual(heldAt(w, B), 'lib/tools', 'the fork holds lib\'s tools');
    assert.deepStrictEqual(w.holders('harness'), [], 'app\'s harness stays released');
  });

  test('two forks of A, which holds harness, starting at once: one of them holds it, the other holds none, and so does A', async () => {
    const w = mkWorkWorld({ folders: HARNESS });
    w.mark(A, 'harness', true);
    const runs = [B, C].map((session) => w.startFeed({
      op: 'start', session, transcript: forkOfA(w, session),
    }));
    for (const res of await Promise.all(runs.map(endedRun))) assert.strictEqual(res.code, 0, `each start exits 0 (${said(res)})`);
    assert.deepStrictEqual([heldBy(w, B), heldBy(w, C)].filter(Boolean), ['harness'], 'one fork holds harness, the other none');
    assert.strictEqual(heldBy(w, A), null, 'A holds none');
  });

  test('a transcript that is not there or is empty, an empty path and none: the start goes on as any new chat\'s, answering no folder, and no marker is written', () => {
    for (const [what, transcriptOf] of [
      ['not there', (w) => path.join(w.workflowHome, 'gone.jsonl')],
      ['empty', (w) => w.transcript(B, [])],
      ['an empty path', () => ''],
      ['no path', () => null],
    ]) {
      const w = mkWorkWorld({ folders: HARNESS });
      const res = fed(w, 'start', B, { transcript: transcriptOf(w) });
      assert.deepStrictEqual(JSON.parse(res.out), { folder: null }, `${what}: the answer`);
      assert.strictEqual(w.markText(B), null, `${what}: no marker`);
    }
  });
});

describe('work feed: end', () => {
  test('each chat\'s end turns its marker held: false; an empty folder is deleted, one holding a content line, a batch or a non-empty other file stays', () => {
    const w = mkWorkWorld({
      folders: {
        seeded: { plan: { batches: [] } },
        quiet: { files: { 'held.md': '' } },
        noted: { session: sessionDoc('#12: the harness hooks, mid-build') },
        planned: { plan: planOf('the planned work here', 'waiting', 12) },
        plugin: { files: { 'held.md': '- #12: build it\n' } },
      },
    });
    const sessions = { seeded: 's1', quiet: 's2', noted: 's3', planned: 's4', plugin: 's5' };
    for (const [work, session] of Object.entries(sessions)) w.mark(session, work, true);
    for (const [work, session] of Object.entries(sessions)) {
      fed(w, 'end', session);
      const m = w.marker(session);
      assert.strictEqual(m && m.held, false, `${work}: the marker reads held: false`);
      assert.strictEqual(m && path.basename(m.folder), work, `${work}: and still names the folder`);
    }
    assert.deepStrictEqual(['seeded', 'quiet'].map((work) => fs.existsSync(w.folder(work))), [false, false], 'the seed and an empty plan, and the seed and a zero-byte file: deleted');
    assert.deepStrictEqual(w.folders(), ['noted', 'planned', 'plugin'], 'a content line, a batch, a non-empty other file: each stays');
  });

  test('a folder holding the seed beside a .DS_Store, a Thumbs.db and a plan write\'s leftover temp file, each with bytes in it: deleted at the end; one holding a stray notes.txt beside them stays', () => {
    const stray = { '.DS_Store': 'Bud1\0\0', 'Thumbs.db': 'thumbs', 'batch.json.tmp.4242': '{"batches":[{"name":"half"' };
    const w = mkWorkWorld({ folders: { stray: { files: stray }, kept: { files: { ...stray, 'notes.txt': 'a line' } } } });
    w.mark('s1', 'stray', true);
    w.mark('s2', 'kept', true);
    fed(w, 'end', 's1');
    fed(w, 'end', 's2');
    assert.strictEqual(fs.existsSync(w.folder('stray')), false, 'the folder holding only the seed and the strays is deleted');
    assert.deepStrictEqual(w.folders(), ['kept'], 'the one with another file stays');
  });

  test('a /clear of the chat holding harness, which holds only the seed, with docs released beside it: harness stays, and the new session\'s start after it holds it', () => {
    const w = mkWorkWorld({ folders: { harness: {}, docs: { session: ACTIVE.docs } } });
    w.mark(A, 'harness', true);
    fed(w, 'end', A, { clear: true });
    assert.strictEqual(w.marker(A).held, false, 'the cleared session\'s marker reads held: false');
    assert.deepStrictEqual(w.folders(), ['docs', 'harness'], 'the seed-only folder is not deleted at a /clear');
    fed(w, 'start', B, { previous: A });
    assert.strictEqual(heldBy(w, B), 'harness', 'the new session holds the cleared session\'s folder');
    assert.deepStrictEqual(w.holders('docs'), [], 'docs stays released');
  });
});

describe('work feed: a step that throws', () => {
  test('a /clear\'s start whose marker write fails, the new session\'s marker path a folder: exit 1, its last line the error itself, never Node\'s version line', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness } } });
    w.mark(A, 'harness', false);
    fs.mkdirSync(w.markerPath(B), { recursive: true });
    const res = w.feed({
      op: 'start', session: B, previous: A,
    });
    assert.strictEqual(res.code, 1, `the program exits 1 (${said(res)})`);
    const last = res.err.trim().split('\n').pop();
    assert.match(last, /^work: /, `the program's own line (${said(res)})`);
    assert.ok(last.includes(B), `naming the marker it could not write (${said(res)})`);
  });
});

describe('work feed: keep', () => {
  test('a held marker last written two days ago is written again; one another chat\'s take turned held: false is not', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness }, docs: { session: ACTIVE.docs } } });
    w.mark(A, 'harness', true);
    w.mark(B, 'docs', false);
    const old = new Date(Date.now() - 2 * 86400e3);
    for (const session of [A, B]) fs.utimesSync(w.markerPath(session), old, old);
    const released = w.markText(B);
    fed(w, 'keep', A);
    fed(w, 'keep', B);
    assert.ok(fs.statSync(w.markerPath(A)).mtimeMs > old.getTime() + 86400e3, 'the held marker was written again');
    assert.strictEqual(heldBy(w, A), 'harness', 'still holding harness');
    assert.strictEqual(w.markText(B), released, 'the released marker byte for byte');
    assert.ok(fs.statSync(w.markerPath(B)).mtimeMs < old.getTime() + 86400e3, 'and never written');
  });
});
