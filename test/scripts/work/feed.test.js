// Tests for workflow/work/feed.js, the program workflow:work runs with one JSON request `{ op, root, session }`:
// `start` takes a work folder for the chat (the folder the previous session's marker names after a /clear, or at a fork's
// first start the one of the chat its transcript was forked from, else its own marker's when no other chat holds it, else
// the one released folder), `end` releases it and deletes it when empty (never
// at a /clear), and `keep` writes a held marker again. A hold whose marker was last written over a day ago is no hold, and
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

/** The program's `op` for chat `session` of `w`'s repo, `extra` laid over the request; asserted to exit 0. */
const fed = (w, op, session, extra = {}) => {
  const res = w.feed({
    op, root: w.feedRoot(), session, ...extra,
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

describe('work feed: start', () => {
  test('one released work folder: the new chat holds it', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness } } });
    fed(w, 'start', A);
    assert.strictEqual(heldBy(w, A), 'harness', 'the chat holds harness');
    assert.deepStrictEqual(w.holders('harness'), [A], 'and no other chat does');
  });

  test('two released work folders: the new chat holds none, and both stay released', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness }, docs: { session: ACTIVE.docs } } });
    fed(w, 'start', A);
    assert.strictEqual(heldBy(w, A), null, 'the chat holds none');
    assert.deepStrictEqual([w.holders('harness'), w.holders('docs')], [[], []], 'both released');
  });

  test('one folder held by another chat and none released: the new chat holds none, and the other keeps it', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness } } });
    w.mark(B, 'harness', true);
    fed(w, 'start', A);
    assert.strictEqual(heldBy(w, A), null, 'the chat holds none');
    assert.deepStrictEqual(w.holders('harness'), [B], 'the other chat still holds harness');
  });

  test('one folder whose holder\'s marker was last written 25 hours ago: the new chat takes it, and that marker reads held: false', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness } } });
    w.mark(B, 'harness', true);
    w.age(B, 25 * HOUR);
    fed(w, 'start', A);
    assert.strictEqual(heldBy(w, A), 'harness', 'the dead chat\'s folder is taken');
    assert.deepStrictEqual(w.holders('harness'), [A], 'and no other marker says held');
    assert.strictEqual(w.marker(B).held, false, 'the dead chat\'s marker reads held: false');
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

  test('a /clear whose cleared session held tools of lib, started in app beside one released harness: the new session holds tools, judged against lib\'s folders', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness } }, libFolders: { tools: { session: ACTIVE.tools } } });
    w.mark(A, 'tools', false, w.lib);
    fed(w, 'start', B, { previous: A });
    assert.strictEqual(heldAt(w, B), 'lib/tools', 'the new session holds lib\'s tools');
    assert.deepStrictEqual(w.holders('harness'), [], 'app\'s harness stays released');
  });

  test('a /clear with no root, its cwd\'s repo not opted in, whose cleared session held tools of lib: the new session holds tools, and app\'s one released harness stays released', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness } }, libFolders: { tools: { session: ACTIVE.tools } } });
    w.mark(A, 'tools', true, w.lib);
    fed(w, 'start', B, { root: null, previous: A });
    assert.strictEqual(heldAt(w, B), 'lib/tools', 'the new session holds lib\'s tools');
    assert.deepStrictEqual(w.holders('harness'), [], 'no released folder is taken without a root');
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

  test('a --resume whose marker names harness, still released, beside released docs: the chat holds harness again', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness }, docs: { session: ACTIVE.docs } } });
    w.mark(A, 'harness', false);
    fed(w, 'start', A);
    assert.strictEqual(heldBy(w, A), 'harness', 'its own folder, never the one-released rule');
    assert.deepStrictEqual(w.holders('docs'), [], 'docs stays released');
  });

  test('a --resume in app whose released marker names tools of lib, beside one released harness: the chat holds tools again, and harness stays released', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness } }, libFolders: { tools: { session: ACTIVE.tools } } });
    w.mark(A, 'tools', false, w.lib);
    fed(w, 'start', A);
    assert.strictEqual(heldAt(w, A), 'lib/tools', 'its own folder in lib, never app\'s one released folder');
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

  test('two chats starting at once with one released folder: exactly one holds it', async () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness } } });
    const runs = [A, B].map((session) => w.startFeed({ op: 'start', root: w.feedRoot(), session }));
    for (const res of await Promise.all(runs.map(endedRun))) assert.strictEqual(res.code, 0, `each start exits 0 (${said(res)})`);
    assert.strictEqual(w.holders('harness').length, 1, `one holder, got: ${w.holders('harness').join(', ')}`);
    assert.strictEqual([heldBy(w, A), heldBy(w, B)].filter(Boolean).length, 1, 'and only one chat holds anything');
  });
});

describe('work feed: the start of a chat forked from A', () => {
  const HARNESS = { harness: { session: ACTIVE.harness } };
  const DOCS = { docs: { session: ACTIVE.docs } };
  const NOTES = { notes: { session: sessionDoc('#40: notes') } };
  const TOOLS = { tools: { session: ACTIVE.tools } };

  /** Chat `session`'s transcript made now, its first message copied from A. */
  const forkOfA = (w, session = B) => w.transcript(session, [chatRow('u1', 'build the harness hooks', A), chatRow('u2', 'go on')]);

  test('A holding harness, docs and notes released: the fork holds harness, A\'s marker reads held: false, and the other two stay released', () => {
    const w = mkWorkWorld({ folders: { ...HARNESS, ...DOCS, ...NOTES } });
    w.mark(A, 'harness', true);
    fed(w, 'start', B, { transcript: forkOfA(w) });
    assert.strictEqual(heldBy(w, B), 'harness', 'the fork holds A\'s folder');
    assert.strictEqual(w.marker(A).held, false, 'A\'s marker reads held: false');
    assert.deepStrictEqual([w.holders('docs'), w.holders('notes')], [[], []], 'the other two stay released');
  });

  test('A holding harness, docs the only released folder: the fork holds harness, and docs stays released', () => {
    const w = mkWorkWorld({ folders: { ...HARNESS, ...DOCS } });
    w.mark(A, 'harness', true);
    fed(w, 'start', B, { transcript: forkOfA(w) });
    assert.strictEqual(heldBy(w, B), 'harness', 'A\'s folder, never the one released one');
    assert.deepStrictEqual(w.holders('docs'), [], 'docs stays released');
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

  test('A never held a folder, harness the only released one: the fork holds harness, as any new chat does', () => {
    const w = mkWorkWorld({ folders: HARNESS });
    fed(w, 'start', B, { transcript: forkOfA(w) });
    assert.strictEqual(heldBy(w, B), 'harness');
  });

  test('A holding tools of lib, started in app beside its one released harness or with no root: the fork holds tools, and harness stays released', () => {
    for (const [where, extra] of [['in app', {}], ['with no root', { root: null }]]) {
      const w = mkWorkWorld({ folders: HARNESS, libFolders: TOOLS });
      w.mark(A, 'tools', true, w.lib);
      fed(w, 'start', B, { transcript: forkOfA(w), ...extra });
      assert.strictEqual(heldAt(w, B), 'lib/tools', `${where}: the fork holds lib's tools`);
      assert.deepStrictEqual(w.holders('harness'), [], `${where}: app's harness stays released`);
    }
  });

  test('two forks of A, which holds harness, starting at once: one of them holds it, the other holds none, and so does A', async () => {
    const w = mkWorkWorld({ folders: HARNESS });
    w.mark(A, 'harness', true);
    const runs = [B, C].map((session) => w.startFeed({
      op: 'start', root: w.feedRoot(), session, transcript: forkOfA(w, session),
    }));
    for (const res of await Promise.all(runs.map(endedRun))) assert.strictEqual(res.code, 0, `each start exits 0 (${said(res)})`);
    assert.deepStrictEqual([heldBy(w, B), heldBy(w, C)].filter(Boolean), ['harness'], 'one fork holds harness, the other none');
    assert.strictEqual(heldBy(w, A), null, 'A holds none');
  });

  test('a transcript that is not there, or is empty: the start goes on as any new chat\'s, and takes the one released folder', () => {
    for (const [what, transcriptOf] of [['not there', (w) => path.join(w.workflowHome, 'gone.jsonl')], ['empty', (w) => w.transcript(B, [])]]) {
      const w = mkWorkWorld({ folders: HARNESS });
      fed(w, 'start', B, { transcript: transcriptOf(w) });
      assert.strictEqual(heldBy(w, B), 'harness', what);
    }
  });

  test('an empty transcript path: the start exits 0 and answers the one released folder it took, as one with null does', () => {
    for (const transcript of ['', null]) {
      const w = mkWorkWorld({ folders: HARNESS });
      const res = fed(w, 'start', B, { transcript });
      assert.deepStrictEqual(JSON.parse(res.out), { folder: w.kitFolder('harness') }, `transcript ${JSON.stringify(transcript)}: the answer`);
      assert.strictEqual(heldBy(w, B), 'harness', `transcript ${JSON.stringify(transcript)}: the chat holds harness`);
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
  test('a start whose marker write fails, the chat\'s marker path a folder: exit 1, its last line the error itself, never Node\'s version line', () => {
    const w = mkWorkWorld({ folders: { harness: { session: ACTIVE.harness } } });
    fs.mkdirSync(w.markerPath(A), { recursive: true });
    const res = w.feed({ op: 'start', root: w.feedRoot(), session: A });
    assert.strictEqual(res.code, 1, `the program exits 1 (${said(res)})`);
    const last = res.err.trim().split('\n').pop();
    assert.match(last, /^work: /, `the program's own line (${said(res)})`);
    assert.ok(last.includes(A), `naming the marker it could not write (${said(res)})`);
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
