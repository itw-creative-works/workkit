//
// Tests for tower/api/lib/sessions.js, the live crew, read from the kit's crew records
// (<machine folder>/markers/claude-crew-record/<session>) and the transcripts they name.
//

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');
const { asWindows } = require('../lib/platform');
const { savedEnv } = require('../lib/under-env');

const { listSessions, chatNameFrom, NAME_READ_BYTES, STALE_MS } = require(path.join(__dirname, '..', '..', 'tower', 'api', 'lib', 'sessions.js'));

const cleanup = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} };

const MINUTE = 60 * 1000;

// The fields of a row, the whole set a page reads.
const ROW_KEYS = ['aliveSince', 'chatName', 'cwd', 'effort', 'lastActivity', 'model', 'session', 'state', 'transcript'];

/** A scratch world: a machine folder and a home. */
const mkWorld = () => {
  const root = mkTmp('tower-sessions-');
  return { root, workflowHome: path.join(root, 'workkit-home'), home: path.join(root, 'home') };
};

const recordDir = (workflowHome) => path.join(workflowHome, 'markers', 'claude-crew-record');

/** A transcript path under the world's home, written with `lines` and aged `ageMinutes`; `null` lines writes none. */
const mkTranscript = (world, session, lines, ageMinutes = 0) => {
  const file = path.join(world.home, '.claude', 'projects', '-x-repo', `${session}.jsonl`);
  if (lines === null) return file;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.join('\n'));
  if (ageMinutes) {
    const when = (Date.now() - ageMinutes * MINUTE) / 1000;
    fs.utimesSync(file, when, when);
  }
  return file;
};

/**
 * A crew record of `session` in the machine folder, its one JSON line, or `body` as given; `transcript` is the path
 * it names. Returns the record's file.
 */
const mkRecord = (world, session, { cwd = '/x/repo', transcript, model = null, effort = null, body = null, workflowHome = world.workflowHome } = {}) => {
  const file = path.join(recordDir(workflowHome), session.replace(/[^A-Za-z0-9]/g, '_'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body === null ? `${JSON.stringify({ session, cwd, transcript, model, effort })}\n` : body);
  return file;
};

/** A record and its transcript, written with `lines` and aged `ageMinutes`. */
const mkSession = (world, session, lines, { ageMinutes = 0, ...record } = {}) => {
  const transcript = mkTranscript(world, session, lines, ageMinutes);
  mkRecord(world, session, { transcript, ...record });
  return transcript;
};

const list = (world, opts = {}) => listSessions({ workflowHome: world.workflowHome, home: world.home, ...opts });

describe('tower/sessions: a row from a record', () => {
  test('a record whose transcript moved inside the idle window: one row, working, with the record\'s session, model and effort, the chat name and the transcript as recorded', () => {
    const w = mkWorld();
    const transcript = mkSession(w, 'abc-1', ['{"customTitle":"Named it"}'], { model: 'claude-opus-5', effort: 'high' });
    const rows = list(w, { idleMinutes: 45 });
    assert.strictEqual(rows.length, 1, 'one row');
    const [s] = rows;
    assert.deepStrictEqual(Object.keys(s).sort(), ROW_KEYS, 'the row\'s fields');
    assert.deepStrictEqual({
      session: s.session, cwd: s.cwd, state: s.state, model: s.model, effort: s.effort, chatName: s.chatName, transcript: s.transcript,
    }, {
      session: 'abc-1', cwd: '/x/repo', state: 'working', model: 'claude-opus-5', effort: 'high', chatName: 'Named it', transcript,
    }, 'the row');
    cleanup(w.root);
  });

  test('a transcript quiet past the idle window is idle, with its chat name; one quiet past a day is stale, chatName null', () => {
    const w = mkWorld();
    mkSession(w, 'quiet', ['{"customTitle":"Still named"}'], { ageMinutes: 90 });
    mkSession(w, 'gone', ['{"customTitle":"Never read"}'], { ageMinutes: STALE_MS / MINUTE + 60 });
    const bySession = Object.fromEntries(list(w, { idleMinutes: 45 }).map((s) => [s.session, s]));
    assert.deepStrictEqual([bySession.quiet.state, bySession.quiet.chatName], ['idle', 'Still named'], 'ninety minutes quiet');
    assert.deepStrictEqual([bySession.gone.state, bySession.gone.chatName], ['stale', null], 'an hour past the stale mark');
    cleanup(w.root);
  });

  test('the same transcript flips with idleMinutes; TOWER_IDLE_MINUTES=10 sets the default, and soon falls back to 45', () => {
    const w = mkWorld();
    mkSession(w, 'q', ['{}'], { ageMinutes: 20 });
    assert.strictEqual(list(w, { idleMinutes: 45 })[0].state, 'working', 'inside 45');
    assert.strictEqual(list(w, { idleMinutes: 10 })[0].state, 'idle', 'outside 10');
    const restore = savedEnv(['TOWER_IDLE_MINUTES']);
    try {
      process.env.TOWER_IDLE_MINUTES = '10';
      assert.strictEqual(list(w)[0].state, 'idle', 'the variable\'s window');
      process.env.TOWER_IDLE_MINUTES = 'soon';
      assert.strictEqual(list(w)[0].state, 'working', 'a word is no window: 45');
    } finally {
      restore();
    }
    cleanup(w.root);
  });

  test('a row carries when its transcript last moved and when it began', () => {
    const w = mkWorld();
    mkSession(w, 'tick', ['{}'], { ageMinutes: 5 });
    const [s] = list(w);
    const quiet = Date.now() - s.lastActivity;
    assert.ok(quiet > 4 * MINUTE && quiet < 6 * MINUTE, `lastActivity is the transcript mtime, five minutes ago, got ${Math.round(quiet / 1000)}s`);
    // The birth time is platform-shaped: APFS pulls it back to the aged mtime, ext4 keeps the creation time, which
    // can round a moment past the Date.now() sampled here, so the window covers both ends.
    assert.ok(typeof s.aliveSince === 'number' && s.aliveSince > Date.now() - 6 * MINUTE && s.aliveSince < Date.now() + 2000, 'aliveSince is when the file was created, within the fixture\'s life');
    cleanup(w.root);
  });

  test('a record whose transcript is missing: lastActivity and aliveSince are the record file\'s times, never null', () => {
    const w = mkWorld();
    const file = mkRecord(w, 'nofile', { transcript: mkTranscript(w, 'nofile', null) });
    const when = (Date.now() - 30 * MINUTE) / 1000;
    fs.utimesSync(file, when, when);
    const [s] = list(w);
    const quiet = Date.now() - s.lastActivity;
    assert.ok(quiet > 29 * MINUTE && quiet < 31 * MINUTE, `the record's mtime, thirty minutes ago, got ${Math.round(quiet / 1000)}s`);
    assert.ok(typeof s.aliveSince === 'number' && s.aliveSince <= Date.now() + 2000, `its birth time, got ${s.aliveSince}`);
    cleanup(w.root);
  });
});

describe('tower/sessions: which records are listed', () => {
  test('an empty record, an unparseable one and one lacking cwd are not listed; a whole record beside them is', () => {
    const w = mkWorld();
    mkSession(w, 'whole', ['{}']);
    mkRecord(w, 'ended', { body: '' });
    mkRecord(w, 'torn', { body: '{"session":"torn","cwd":' });
    mkRecord(w, 'nocwd', { body: `${JSON.stringify({ session: 'nocwd', transcript: mkTranscript(w, 'nocwd', ['{}']), model: null, effort: null })}\n` });
    assert.deepStrictEqual(list(w).map((s) => s.session), ['whole'], 'the whole one alone');
    cleanup(w.root);
  });

  test('no record folder: an empty list, no throw', () => {
    const w = mkWorld();
    assert.deepStrictEqual(list(w), [], 'nothing running');
    cleanup(w.root);
  });

  test('given only home, the records under <home>/.workkit are listed; given WORKFLOW_HOME, the records under it', () => {
    const w = mkWorld();
    mkSession(w, 'at-home', ['{}'], { workflowHome: path.join(w.home, '.workkit') });
    const moved = path.join(w.root, 'moved-home');
    mkSession(w, 'moved', ['{}'], { workflowHome: moved });
    const restore = savedEnv(['WORKFLOW_HOME']);
    try {
      delete process.env.WORKFLOW_HOME;
      assert.deepStrictEqual(listSessions({ home: w.home }).map((s) => s.session), ['at-home'], 'the home\'s machine folder');
      process.env.WORKFLOW_HOME = moved;
      assert.deepStrictEqual(listSessions({ home: w.home }).map((s) => s.session), ['moved'], 'the variable\'s folder');
    } finally {
      restore();
    }
    cleanup(w.root);
  });

  test('a record written by the hook\'s own writer at the hook\'s own path is listed: the two sides share one spelling', () => {
    const w = mkWorld();
    const transcript = mkTranscript(w, 'hook-1', ['{"customTitle":"Written by the hook"}']);
    const file = mods('markers').crewRecordPath('hook-1', w.workflowHome);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, mods('crew').crewRecordText({ session: 'hook-1', cwd: '/x/repo', transcript, model: 'claude-opus-5', effort: 'max' }));
    const [s] = list(w);
    assert.deepStrictEqual([s?.session, s?.chatName, s?.model, s?.effort], ['hook-1', 'Written by the hook', 'claude-opus-5', 'max'], 'the hook\'s record');
    cleanup(w.root);
  });

  test('on Windows a record\'s cwd C:\\Users\\x\\repo goes out in git\'s spelling, and its transcript as recorded', (t) => {
    const w = mkWorld();
    const transcript = mkSession(w, 'win-1', ['{}'], { cwd: 'C:\\Users\\x\\repo' });
    const [s] = asWindows(t, () => list(w));
    assert.deepStrictEqual([s.cwd, s.transcript], ['C:/Users/x/repo', transcript], 'the roster key\'s spelling, the transcript untouched');
    cleanup(w.root);
  });
});

describe('tower/sessions: the chat name', () => {
  test('the LAST customTitle wins, and it beats a later aiTitle', () => {
    const w = mkWorld();
    mkSession(w, 'titled', [
      '{"aiTitle":"Generated first"}',
      '{"customTitle":"Alice named it"}',
      '{"customTitle":"Alice renamed it"}',
      '{"aiTitle":"Generated later"}',
    ]);
    assert.strictEqual(list(w)[0].chatName, 'Alice renamed it', 'custom, last match');
    cleanup(w.root);
  });

  test('with no custom title the last aiTitle is used, and with neither it is null', () => {
    const w = mkWorld();
    mkSession(w, 'ai', ['{"aiTitle":"First"}', '{"aiTitle":"Second"}']);
    mkSession(w, 'untitled', ['{"type":"user"}']);
    const bySession = Object.fromEntries(list(w).map((s) => [s.session, s.chatName]));
    assert.strictEqual(bySession.ai, 'Second', 'last aiTitle');
    assert.strictEqual(bySession.untitled, null, 'no title at all');
    cleanup(w.root);
  });

  test('the title is found at the head of a transcript far larger than the read window', () => {
    const w = mkWorld();
    // The title is in the first line; everything after it is filler well past the budget, so only a head read finds it.
    mkSession(w, 'big', [
      '{"aiTitle":"Written early"}',
      `{"padding":"${'x'.repeat(4000)}"}`,
      `{"padding":"${'y'.repeat(4000)}"}`,
    ]);
    assert.strictEqual(list(w, { nameReadBytes: 512 })[0].chatName, 'Written early', 'the head window carries it');
    cleanup(w.root);
  });

  test('a title only in the middle is missed - the read is bounded, never whole', () => {
    const w = mkWorld();
    mkSession(w, 'mid', [
      `{"padding":"${'a'.repeat(4000)}"}`,
      '{"customTitle":"Buried in the middle"}',
      `{"padding":"${'b'.repeat(4000)}"}`,
    ]);
    assert.strictEqual(list(w, { nameReadBytes: 512 })[0].chatName, null, 'outside both windows, so never read');
    cleanup(w.root);
  });

  test('a tail title wins over a head title, and the budget defaults to 256KB', () => {
    const w = mkWorld();
    const file = mkSession(w, 'both', [
      '{"customTitle":"Old name"}',
      `{"padding":"${'z'.repeat(4000)}"}`,
      '{"customTitle":"New name"}',
    ]);
    assert.strictEqual(list(w, { nameReadBytes: 512 })[0].chatName, 'New name', 'the tail is read first');
    assert.strictEqual(chatNameFrom(file), 'New name', 'and the default budget agrees');
    assert.strictEqual(NAME_READ_BYTES, 262144, 'the default budget is 256KB');
    cleanup(w.root);
  });

  test('a transcript smaller than the budget is read once, not twice', () => {
    const w = mkWorld();
    const file = mkSession(w, 'small', ['{"customTitle":"Tiny"}']);
    assert.strictEqual(chatNameFrom(file, 1024), 'Tiny', 'the tail covered the whole file');
    assert.strictEqual(chatNameFrom(path.join(w.root, 'absent.jsonl'), 1024), null, 'a missing file is null');
    cleanup(w.root);
  });
});
