//
// Tests for tower/api/lib/telemetry.js: the whole payload (byModel, the thirty-day
// series, a session row, the one-session read). Prologue: ./helpers.js.
//

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  sessionTelemetry, dayKey, OVERTIME_DAYS, cleanup, PRICED, assistantLine, spawnLine, mkWorld, mkSession, mkSubagent, collect,
} = require('./helpers');

describe('tower/telemetry: the whole payload', () => {
  test('byModel counts tokens per model across the session and its subagents', () => {
    const w = mkWorld();
    const transcript = mkSession(w, { lines: [assistantLine({ id: 'r', model: PRICED, input: 100 })] });
    mkSubagent(transcript, 'x', {
      lines: [assistantLine({ id: 'a', model: 'claude-haiku-4-5', input: 20 })],
      meta: { agentType: 'workkit:scout' },
    });
    const { byModel } = collect(w);
    assert.strictEqual(byModel[PRICED], 100, 'the parent model');
    assert.strictEqual(byModel['claude-haiku-4-5'], 20, 'and the subagent model');
    cleanup(w.root);
  });

  test('overTime is 30 days ending today, quiet days present with zero', () => {
    const w = mkWorld();
    const now = Date.now();
    const today = dayKey(new Date(now));
    const threeAgo = dayKey(new Date(now - 3 * 24 * 60 * 60 * 1000));
    const longAgo = dayKey(new Date(now - 200 * 24 * 60 * 60 * 1000));
    mkSession(w, {
      lines: [
        assistantLine({ id: 'a', input: 10, timestamp: new Date(now).toISOString() }),
        assistantLine({ id: 'b', input: 5, timestamp: new Date(now - 3 * 24 * 60 * 60 * 1000).toISOString() }),
        assistantLine({ id: 'c', input: 999, timestamp: new Date(now - 200 * 24 * 60 * 60 * 1000).toISOString() }),
      ],
    });
    const { overTime } = collect(w, { now });
    assert.strictEqual(overTime.length, OVERTIME_DAYS, 'thirty entries');
    assert.strictEqual(overTime[overTime.length - 1].label, today, 'ending today');
    const byLabel = Object.fromEntries(overTime.map((d) => [d.label, d.tokens]));
    assert.strictEqual(byLabel[today], 10, "today's tokens");
    assert.strictEqual(byLabel[threeAgo], 5, 'three days back');
    assert.strictEqual(byLabel[longAgo], undefined, 'and nothing older than the window');
    assert.strictEqual(overTime.filter((d) => d.tokens === 0).length, OVERTIME_DAYS - 2, 'every quiet day is present at zero');
    cleanup(w.root);
  });

  test('a session row carries the crew record\'s facts, its model and effort, and its span', () => {
    const w = mkWorld();
    mkSession(w, {
      model: 'claude-opus-4-1',
      effort: 'high',
      lines: [
        JSON.stringify({ type: 'summary', customTitle: 'The tower build' }),
        assistantLine({ id: 'a', input: 10, timestamp: '2026-07-27T09:00:00.000Z' }),
        assistantLine({ id: 'b', input: 10, timestamp: '2026-07-27T11:00:00.000Z' }),
      ],
    });
    const [session] = collect(w).sessions;
    assert.strictEqual(session.id, 'sess-1', 'the session id');
    assert.strictEqual(session.cwd, '/x/fixture', 'its cwd');
    assert.strictEqual(session.chatName, 'The tower build', 'its name');
    assert.strictEqual(session.state, 'working', 'a fresh transcript');
    assert.strictEqual(session.model, 'claude-opus-4-1', 'model from the crew record');
    assert.strictEqual(session.effort, 'high', 'and effort with it');
    assert.strictEqual(session.startedAt, '2026-07-27T09:00:00.000Z', 'the first stamp');
    assert.strictEqual(session.lastAt, '2026-07-27T11:00:00.000Z', 'and the last');
    assert.ok(session.cost > 0, 'a priced model reports a cost');
    cleanup(w.root);
  });

  test('a row says what it last reached for, where its transcript is, and the file times', () => {
    const w = mkWorld();
    const transcript = mkSession(w, {
      lines: [
        spawnLine({ id: 's', toolUseId: 'toolu_w', subagentType: 'workkit:worker' }),
        assistantLine({
          id: 'r',
          input: 5,
          timestamp: '2026-07-27T12:30:00.000Z',
          content: [{ type: 'tool_use', id: 'toolu_r', name: 'Read', input: { file_path: '/x/a.js' } }],
        }),
      ],
    });
    const sub = mkSubagent(transcript, 'k1', {
      lines: [assistantLine({
        id: 'w1',
        input: 3,
        timestamp: '2026-07-27T12:31:00.000Z',
        content: [{ type: 'tool_use', id: 'toolu_e', name: 'Edit', input: {} }],
      })],
      meta: { toolUseId: 'toolu_w' },
    });
    const [session] = collect(w).sessions;
    assert.strictEqual(session.lastTool, 'Read', 'the last tool_use in the parent transcript, not the first');
    assert.strictEqual(session.lastToolAt, '2026-07-27T12:30:00.000Z', 'stamped when the line was written');
    assert.strictEqual(session.transcript, transcript, 'the file every one of these was read from');
    assert.strictEqual(typeof session.lastActivity, 'number', 'listSessions\' mtime probe travels');
    assert.strictEqual(typeof session.aliveSince, 'number', 'and its birth time');
    const [agent] = session.subagents;
    assert.strictEqual(agent.lastTool, 'Edit', 'a subagent says its own last tool');
    assert.strictEqual(agent.lastToolAt, '2026-07-27T12:31:00.000Z', 'with its own stamp');
    assert.strictEqual(agent.transcript, sub, 'and carries its own transcript path');
    cleanup(w.root);
  });

  test('a transcript that has called no tool says so with a null, never a guess', () => {
    const w = mkWorld();
    mkSession(w, { lines: [assistantLine({ id: 'a', input: 1 })] });
    const [session] = collect(w).sessions;
    assert.strictEqual(session.lastTool, null, 'nothing was called');
    assert.strictEqual(session.lastToolAt, null, 'so there is no when either');
    cleanup(w.root);
  });

  test('with no model in the crew record the model comes from the transcript instead', () => {
    const w = mkWorld();
    mkSession(w, { lines: [assistantLine({ id: 'a', model: 'claude-sonnet-4-5', input: 1 })] });
    assert.strictEqual(collect(w).sessions[0].model, 'claude-sonnet-4-5', 'a record before its first model read still names one');
    cleanup(w.root);
  });

  test('no crew records at all is an empty payload, still the right shape', () => {
    const w = mkWorld();
    const payload = collect(w);
    assert.strictEqual(payload.sessions.length, 0, 'nobody running');
    assert.strictEqual(Object.keys(payload.byModel).length, 0, 'no models');
    assert.strictEqual(payload.overTime.length, OVERTIME_DAYS, 'the series is always thirty long');
    cleanup(w.root);
  });

  test('sessionTelemetry finds one by id and answers null for anything else', () => {
    const w = mkWorld();
    mkSession(w, { lines: [assistantLine({ id: 'a', input: 42 })] });
    const opts = { workflowHome: w.workflowHome, home: w.home };
    assert.strictEqual(sessionTelemetry('sess-1', opts).tokens.total, 42, 'the drill-down');
    assert.strictEqual(sessionTelemetry('sess-nope', opts), null, 'and nothing invented');
    cleanup(w.root);
  });
});
