//
// Tests for tower/api/lib/telemetry.js: subagent attribution (the class via the parent
// tool_use or the sidecar, byClass, working and done). Prologue: ./helpers.js.
//

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  resetCache, className, cleanup, assistantLine, spawnLine, mkWorld, mkSession, mkSubagent, collect,
} = require('./helpers');

describe('tower/telemetry: subagent attribution', () => {
  test('a subagent is attributed to its class through the parent tool_use', () => {
    const w = mkWorld();
    const transcript = mkSession(w, {
      lines: [
        spawnLine({ id: 'spawn', toolUseId: 'toolu_1', subagentType: 'workkit:worker' }),
        assistantLine({ id: 'root', input: 30 }),
      ],
    });
    mkSubagent(transcript, 'aaa', {
      lines: [assistantLine({ id: 's1', input: 200, output: 40 })],
      meta: { agentType: 'workkit:worker', toolUseId: 'toolu_1', spawnDepth: 1 },
    });
    const [session] = collect(w).sessions;
    assert.strictEqual(session.subagents.length, 1, 'one subagent');
    assert.strictEqual(session.subagents[0].id, 'agent-aaa', 'named by its file');
    assert.strictEqual(session.subagents[0].class, 'worker', 'the namespace is stripped');
    assert.strictEqual(session.subagents[0].tokens.total, 240, 'with its own tokens');
    assert.strictEqual(session.tokens.total, 30, 'and the parent keeps only its own');
    cleanup(w.root);
  });

  test('a session with no subagents folder: no subagents, and the session keeps its own tokens', () => {
    const w = mkWorld();
    mkSession(w, { lines: [assistantLine({ id: 'root', input: 30 })] });
    const [session] = collect(w).sessions;
    assert.deepStrictEqual(session.subagents, [], 'no folder lists no subagent');
    assert.strictEqual(session.tokens.total, 30, 'the session itself still read');
    cleanup(w.root);
  });

  test('the sidecar answers when the parent line is gone, and neither reads unknown', () => {
    const w = mkWorld();
    const transcript = mkSession(w, { lines: [assistantLine({ id: 'root', input: 1 })] });
    mkSubagent(transcript, 'bbb', {
      lines: [assistantLine({ id: 's', input: 10 })],
      meta: { agentType: 'workkit:scout', toolUseId: 'toolu_compacted_away' },
    });
    mkSubagent(transcript, 'ccc', { lines: [assistantLine({ id: 't', input: 10 })], meta: null });
    const classes = Object.fromEntries(collect(w).sessions[0].subagents.map((s) => [s.id, s.class]));
    assert.strictEqual(classes['agent-bbb'], 'scout', 'the meta carries the same value');
    assert.strictEqual(classes['agent-ccc'], 'unknown', 'and nothing at all is never a guess');
    assert.strictEqual(className('general-purpose'), 'general-purpose', 'an unnamespaced type passes through');
    cleanup(w.root);
  });

  test('byClass credits the root session to manager and each subagent to its class', () => {
    const w = mkWorld();
    const transcript = mkSession(w, {
      lines: [
        spawnLine({ id: 's1', toolUseId: 'toolu_w', subagentType: 'workkit:worker' }),
        spawnLine({ id: 's2', toolUseId: 'toolu_s', subagentType: 'workkit:scout' }),
        assistantLine({ id: 'root', input: 1000 }),
      ],
    });
    mkSubagent(transcript, 'w1', { lines: [assistantLine({ id: 'a', input: 500 })], meta: { toolUseId: 'toolu_w' } });
    mkSubagent(transcript, 's1', { lines: [assistantLine({ id: 'b', input: 100 })], meta: { toolUseId: 'toolu_s' } });
    const { byClass } = collect(w);
    assert.strictEqual(byClass.manager, 1000, 'the session drives, so it is the manager');
    assert.strictEqual(byClass.worker, 500, 'the worker');
    assert.strictEqual(byClass.scout, 100, 'the scout');
    cleanup(w.root);
  });

  test('a subagent is working while its transcript is fresh and done once it goes quiet', () => {
    const w = mkWorld();
    const now = Date.parse('2026-07-27T12:00:00.000Z');
    const at = (minutesAgo) => new Date(now - minutesAgo * 60 * 1000).toISOString();
    const transcript = mkSession(w, { lines: [assistantLine({ id: 'root', input: 1, timestamp: at(1) })] });
    mkSubagent(transcript, 'fresh', { lines: [assistantLine({ id: 'f', input: 10, timestamp: at(2) })], meta: {} });
    mkSubagent(transcript, 'quiet', { lines: [assistantLine({ id: 'q', input: 10, timestamp: at(180) })], meta: {} });
    mkSubagent(transcript, 'silent', { lines: [], meta: {} });

    const states = Object.fromEntries(collect(w, { now }).sessions[0].subagents.map((s) => [s.id, s.state]));
    assert.strictEqual(states['agent-fresh'], 'working', 'two minutes quiet is still working');
    assert.strictEqual(states['agent-quiet'], 'done', 'three hours quiet is finished');
    assert.strictEqual(states['agent-silent'], 'done', 'one that never spoke is not live crew');
    cleanup(w.root);
  });

  test('the subagent window is the SAME one sessions.js reads, override and all', () => {
    const w = mkWorld();
    const now = Date.parse('2026-07-27T12:00:00.000Z');
    const transcript = mkSession(w, { lines: [assistantLine({ id: 'root', input: 1 })] });
    mkSubagent(transcript, 'edge', {
      lines: [assistantLine({ id: 'e', input: 10, timestamp: new Date(now - 60 * 60 * 1000).toISOString() })],
      meta: {},
    });
    // An hour quiet: outside the 45-minute default, inside a widened window.
    assert.strictEqual(collect(w, { now }).sessions[0].subagents[0].state, 'done', 'the default window closed on it');
    resetCache();
    assert.strictEqual(collect(w, { now, idleTimeout: 7200000 }).sessions[0].subagents[0].state, 'working', 'the override moves both tiers');
    cleanup(w.root);
  });
});
