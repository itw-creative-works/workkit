// The shared prologue of the tower/api/lib/telemetry suites beside this one, one
// concern each. Everything is a fixture: a scratch ~/.claude projects tree in
// the exact shapes Claude Code writes and a scratch machine folder holding the
// kit's crew records, so nothing reads this machine's transcripts or the network.

const fs = require('fs');
const path = require('path');
const { mkTmp } = require('../../lib/harness');
const { mods } = require('../../lib/mods-inputs');

const lib = path.join(__dirname, '..', '..', '..', 'tower', 'api', 'lib');
const {
  collectTelemetry, sessionTelemetry, readUsage, resetCache, cachedPaths,
  costOf, className, dayKey, PRICING, OVERTIME_DAYS,
} = require(path.join(lib, 'telemetry.js'));
const { listSessions } = require(path.join(lib, 'sessions.js'));
const { createServer } = require(path.join(__dirname, '..', '..', '..', 'tower', 'api', 'server.js'));

const cleanup = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} };

const PRICED = 'claude-opus-4-1';

/**
 * An assistant line in the shape Claude Code writes, usage block and all.
 * `ttl5`/`ttl1h` add the `cache_creation` split the real blocks carry; without
 * them the line is the legacy shape that names only the total.
 */
const assistantLine = ({
  id, model = PRICED, input = 0, output = 0, cacheRead = 0, cacheCreation = 0,
  ttl5 = null, ttl1h = null, timestamp = '2026-07-27T12:00:00.000Z', content = null,
} = {}) => {
  const usage = {
    input_tokens: input,
    output_tokens: output,
    cache_read_input_tokens: cacheRead,
    cache_creation_input_tokens: cacheCreation,
  };
  if (ttl5 !== null || ttl1h !== null) {
    usage.cache_creation = {
      ephemeral_5m_input_tokens: ttl5 || 0,
      ephemeral_1h_input_tokens: ttl1h || 0,
    };
  }
  return JSON.stringify({
    type: 'assistant',
    uuid: `u-${id}`,
    timestamp,
    message: {
      id, model, role: 'assistant', content: content || [{ type: 'text', text: 'hi' }], usage,
    },
  });
};

/** The `Agent` tool_use line that spawns a subagent, carrying its class. */
const spawnLine = ({ id, toolUseId, subagentType, timestamp = '2026-07-27T12:00:00.000Z' }) => assistantLine({
  id,
  timestamp,
  output: 0,
  content: [{ type: 'tool_use', id: toolUseId, name: 'Agent', input: { subagent_type: subagentType, description: 'go' } }],
});

/** A scratch world: a fake home and the machine folder in it, where the crew records live. */
const mkWorld = () => {
  const root = mkTmp('tower-telemetry-');
  const home = path.join(root, 'home');
  resetCache();
  return { root, home, workflowHome: path.join(home, '.workkit') };
};

/**
 * A session's crew record, written as the hook writes it, and its transcript at a path this names under the home's
 * projects tree; `model` and `effort` the record's, null for none. Returns the transcript path.
 */
const mkSession = (world, { cwd = '/x/fixture', session = 'sess-1', lines = [], model = null, effort = null } = {}) => {
  const file = path.join(world.home, '.claude', 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'), `${session}.jsonl`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.length ? `${lines.join('\n')}\n` : '');
  const record = mods('markers').crewRecordPath(session, world.workflowHome);
  fs.mkdirSync(path.dirname(record), { recursive: true });
  fs.writeFileSync(record, mods('crew').crewRecordText({ session, cwd, transcript: file, model, effort }));
  return file;
};

/** A subagent transcript and its sidecar meta, under a parent transcript. */
const mkSubagent = (transcript, id, { lines = [], meta = {} } = {}) => {
  const dir = path.join(transcript.replace(/\.jsonl$/, ''), 'subagents');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `agent-${id}.jsonl`);
  fs.writeFileSync(file, lines.length ? `${lines.join('\n')}\n` : '');
  if (meta) fs.writeFileSync(path.join(dir, `agent-${id}.meta.json`), JSON.stringify(meta));
  return file;
};

const collect = (world, opts = {}) => collectTelemetry({
  workflowHome: world.workflowHome,
  home: world.home,
  ...opts,
});

/** Listen on port 0 and hand back a client bound to whatever port that was. */
const listen = (server) => new Promise((resolve) => {
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    resolve({
      port,
      url: (p) => `http://127.0.0.1:${port}${p}`,
      stop: () => new Promise((done) => server.close(done)),
    });
  });
});

const getJson = async (client, p) => {
  const res = await fetch(client.url(p));
  return { status: res.status, body: await res.json() };
};

module.exports = {
  sessionTelemetry, readUsage, resetCache, cachedPaths, costOf, className, dayKey, PRICING, OVERTIME_DAYS,
  listSessions, createServer,
  cleanup, PRICED, assistantLine, spawnLine, mkWorld, mkSession, mkSubagent, collect, listen, getJson,
};
