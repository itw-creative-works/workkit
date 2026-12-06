// Tests for hooks/mods/crew.js, workflow:crew's logic: the session's crew record the tower lists the machine's
// sessions from, merged and written by crewGather, ended by crewEndGather, and spelled and read by crewRecordText
// and crewRecordOf. The io is the engine's calls in memory. The wiring on the four events: test/mods/crew.test.ts.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');

const crew = () => mods('crew');

// The machine folder is <HOME>/.workkit; session `s-1` is keyed `s_1` there.
const ENV = { HOME: '/crew/home' };
const SID = 's-1';
const RECORD = '/crew/home/.workkit/markers/claude-crew-record/s_1';
const ROOT = '/crew/repo';
const TRANSCRIPT = '/crew/home/.claude/projects/-crew-repo/s-1.jsonl';
const MODEL = 'claude-opus-5';

// A record's one line, keys in the record's order, as the file holds it.
const line = ({ model = MODEL, effort = null, cwd = ROOT, transcript = TRANSCRIPT } = {}) => `${JSON.stringify({
  session: SID, cwd, transcript, model, effort,
})}\n`;

/**
 * The engine calls crewGather makes, in memory: `files` path to text, `root` what $.session.root() answers ('' when
 * the engine cannot say), `model` what $.session.model() answers (undefined for no reading), `writeFails` a write
 * refused as a read-only disk refuses it. `reads`, `writes` and `logs` record each call.
 */
const world = (opts = {}) => {
  const { files = {}, root = ROOT, writeFails = false } = opts;
  const model = 'model' in opts ? opts.model : MODEL;
  const held = new Map(Object.entries(files));
  const reads = [];
  const writes = [];
  const logs = [];
  const io = {
    read: async (p) => { reads.push(p); return held.has(p) ? held.get(p) : null; },
    write: async (p, text) => {
      if (writeFails) throw new Error(`EACCES: permission denied, open '${p}'`);
      writes.push({ path: p, text });
      held.set(p, text);
    },
    sessionRoot: async () => root,
    model: async () => model,
    log: (text) => { logs.push(text); },
  };
  return { io, held, reads, writes, logs };
};

describe('crew: crewGather writes the session\'s crew record', () => {
  test('no record held: the record holds the session, the project root, the transcript and the model, and effort null', async () => {
    const w = world();
    assert.strictEqual(await crew().crewGather(w.io, ENV, SID, { transcript: TRANSCRIPT }), null, 'it returns null');
    assert.strictEqual(w.held.get(RECORD), `{"session":"s-1","cwd":"${ROOT}","transcript":"${TRANSCRIPT}","model":"${MODEL}","effort":null}\n`, 'the record');
  });

  test('a held effort high and a prompt\'s call with no effort: the record keeps high and, nothing else changing, is not written', async () => {
    const w = world({ files: { [RECORD]: line({ effort: 'high' }) } });
    await crew().crewGather(w.io, ENV, SID, { transcript: TRANSCRIPT });
    assert.deepStrictEqual(w.writes, [], 'no write');
    assert.strictEqual(w.held.get(RECORD), line({ effort: 'high' }), 'the record as it was');
  });

  test('a held effort high and a call with effort max: the record is rewritten with max', async () => {
    const w = world({ files: { [RECORD]: line({ effort: 'high' }) } });
    await crew().crewGather(w.io, ENV, SID, { transcript: TRANSCRIPT, effort: 'max' });
    assert.deepStrictEqual(w.writes, [{ path: RECORD, text: line({ effort: 'max' }) }], 'one write, the record with max');
  });

  test('a model read that answers nothing: the held model stays; with no record held, model is null', async () => {
    const heldOne = world({ files: { [RECORD]: line({ model: 'claude-sonnet-5' }) }, model: undefined });
    await crew().crewGather(heldOne.io, ENV, SID, { transcript: TRANSCRIPT });
    assert.strictEqual(heldOne.held.get(RECORD), line({ model: 'claude-sonnet-5' }), 'the held model');

    const none = world({ model: undefined });
    await crew().crewGather(none.io, ENV, SID, { transcript: TRANSCRIPT });
    assert.strictEqual(none.held.get(RECORD), line({ model: null }), 'model null');
  });

  test('no session id: nothing is read or written', async () => {
    for (const sid of [null, undefined, '']) {
      const w = world();
      await crew().crewGather(w.io, ENV, sid, { transcript: TRANSCRIPT, effort: 'high' });
      assert.deepStrictEqual({ reads: w.reads, writes: w.writes }, { reads: [], writes: [] }, `session id ${JSON.stringify(sid)}`);
    }
  });

  test('no project root and no held record: nothing is written', async () => {
    const w = world({ root: '' });
    await crew().crewGather(w.io, ENV, SID, { transcript: TRANSCRIPT, effort: 'high' });
    assert.deepStrictEqual(w.writes, [], 'no write');
  });

  test('a write that throws: one io.log line names workflow:crew and the record\'s path, and crewGather resolves', async () => {
    const w = world({ writeFails: true });
    assert.strictEqual(await crew().crewGather(w.io, ENV, SID, { transcript: TRANSCRIPT }), null, 'it resolves null');
    assert.strictEqual(w.logs.length, 1, `one line, got: ${JSON.stringify(w.logs)}`);
    assert.strictEqual(w.logs[0].startsWith('workflow:crew') && w.logs[0].includes(RECORD), true, `the hook and the path, got: ${w.logs[0]}`);
  });
});

describe('crew: crewEndGather ends the record', () => {
  test('a session id: the record is written empty; none: nothing is written', async () => {
    const ended = world({ files: { [RECORD]: line() } });
    assert.strictEqual(await crew().crewEndGather(ended.io, ENV, SID), null, 'it returns null');
    assert.strictEqual(ended.held.get(RECORD), '', 'the record, empty');

    const none = world({ files: { [RECORD]: line() } });
    await crew().crewEndGather(none.io, ENV, null);
    assert.deepStrictEqual(none.writes, [], 'no write');
  });
});

describe('crew: crewRecordText and crewRecordOf, the record\'s one spelling', () => {
  const RECORD_OF = { session: 's-2', cwd: '/r', transcript: '/t/s-2.jsonl', model: 'claude-opus-5', effort: 'high' };

  test('crewRecordOf of crewRecordText returns the record; the same record in any key order gives the same text', () => {
    const { crewRecordText, crewRecordOf } = crew();
    assert.deepStrictEqual(crewRecordOf(crewRecordText(RECORD_OF)), RECORD_OF, 'the round trip');
    const shuffled = { effort: 'high', model: 'claude-opus-5', transcript: '/t/s-2.jsonl', cwd: '/r', session: 's-2' };
    assert.strictEqual(crewRecordText(shuffled), '{"session":"s-2","cwd":"/r","transcript":"/t/s-2.jsonl","model":"claude-opus-5","effort":"high"}\n', 'keys in the record\'s order, then a newline');
    assert.strictEqual(crewRecordText({ session: 's-2', cwd: '/r', transcript: '/t/s-2.jsonl' }), '{"session":"s-2","cwd":"/r","transcript":"/t/s-2.jsonl","model":null,"effort":null}\n', 'a missing model and effort as null');
  });

  test('empty text, text that does not parse, [], or a record lacking session, cwd or transcript: null', () => {
    const { crewRecordOf } = crew();
    const lacking = (key) => JSON.stringify({ ...RECORD_OF, [key]: undefined });
    const texts = {
      'no text': null,
      empty: '',
      unparseable: '{"session":"s-2",',
      '[]': '[]',
      'no session': lacking('session'),
      'no cwd': lacking('cwd'),
      'no transcript': lacking('transcript'),
      'a cwd that is no string': JSON.stringify({ ...RECORD_OF, cwd: 5 }),
    };
    for (const [name, text] of Object.entries(texts)) assert.strictEqual(crewRecordOf(text), null, name);
  });
});
