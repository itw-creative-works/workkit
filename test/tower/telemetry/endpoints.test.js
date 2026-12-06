//
// Tests for tower/api/lib/telemetry.js: the two endpoints through the real server.
// Prologue: ./helpers.js.
//

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  OVERTIME_DAYS, PRICED, createServer, cleanup, assistantLine, spawnLine, mkWorld, mkSession, mkSubagent, listen, getJson,
} = require('./helpers');

// The server over a world's machine folder and home.
const serve = (w) => listen(createServer({ workflowHome: w.workflowHome, home: w.home }));

describe('tower/telemetry: the endpoints', () => {
  test('/api/telemetry serves the whole payload through the real server', async (t) => {
    const w = mkWorld();
    const transcript = mkSession(w, {
      lines: [
        spawnLine({ id: 's', toolUseId: 'toolu_w', subagentType: 'workkit:worker' }),
        assistantLine({ id: 'r', input: 100, output: 10 }),
      ],
    });
    mkSubagent(transcript, 'w1', { lines: [assistantLine({ id: 'a', input: 60 })], meta: { toolUseId: 'toolu_w' } });
    const c = await serve(w);
    t.after(() => c.stop());
    const { status, body } = await getJson(c, '/api/telemetry');
    assert.strictEqual(status, 200, 'ok');
    assert.strictEqual(body.sessions.length, 1, 'one session');
    assert.strictEqual(body.sessions[0].tokens.total, 110, 'its own tokens');
    assert.strictEqual(body.sessions[0].subagents[0].class, 'worker', 'with its crew attributed');
    assert.strictEqual(body.byClass.manager, 110, 'byClass is there');
    assert.strictEqual(body.overTime.length, OVERTIME_DAYS, 'and the series');
    cleanup(w.root);
  });

  test('/api/telemetry carries a session\'s row with its crew record\'s model and effort; a record with no model names the transcript\'s', async (t) => {
    const w = mkWorld();
    mkSession(w, { session: 'sess-1', model: 'claude-opus-5', effort: 'high', lines: [assistantLine({ id: 'r', model: PRICED, input: 5 })] });
    mkSession(w, { session: 'sess-2', cwd: '/x/other', lines: [assistantLine({ id: 'q', model: PRICED, input: 5 })] });
    const c = await serve(w);
    t.after(() => c.stop());
    const { body } = await getJson(c, '/api/telemetry');
    const byId = Object.fromEntries(body.sessions.map((s) => [s.id, [s.model, s.effort]]));
    assert.deepStrictEqual(byId, {
      'sess-1': ['claude-opus-5', 'high'],
      'sess-2': [PRICED, null],
    }, 'the record\'s pair, then the transcript\'s model and no effort');
    cleanup(w.root);
  });

  test('/api/telemetry/<id> drills into one session, and an unknown id is a 404', async (t) => {
    const w = mkWorld();
    mkSession(w, { lines: [assistantLine({ id: 'r', input: 77 })] });
    const c = await serve(w);
    t.after(() => c.stop());
    const found = await getJson(c, '/api/telemetry/sess-1');
    assert.strictEqual(found.status, 200, 'ok');
    assert.strictEqual(found.body.id, 'sess-1', 'the session object itself, not a list');
    assert.strictEqual(found.body.tokens.total, 77, 'with its tokens');

    const missing = await getJson(c, '/api/telemetry/sess-nope');
    assert.strictEqual(missing.status, 404, 'no such session');
    assert.strictEqual(missing.body.ok, false, 'the soft shape everywhere');
    assert.match(missing.body.reason, /no such session/, 'the reason names it');
    cleanup(w.root);
  });
});
