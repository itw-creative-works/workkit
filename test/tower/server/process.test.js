//
// Tests for tower/api/server.js run as the API, `node tower/api/server.js`: the variables it reads
// as it starts (its port, its bind, the host it also answers to, its idle window), under a scratch
// home whose machine folder holds one crew record. The same server in process is the suites beside this one.
//

const fs = require('fs');
const net = require('net');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, run, start, SPAWN_TIMEOUT,
} = require('../../lib/harness');
const { nodeHomeEnv } = require('../../lib/platform');
const { mods } = require('../../lib/mods-inputs');
const { raw } = require('./helpers');

const SERVER = path.join(__dirname, '..', '..', '..', 'tower', 'api', 'server.js');
const MINUTE = 60 * 1000;

/** A loopback port free a moment ago. */
const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.on('error', reject);
  probe.listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

/** A scratch home and machine folder holding one crew record, its transcript quiet `quietMinutes`. */
const mkWorld = (quietMinutes) => {
  const root = mkTmp('tower-process-');
  const home = path.join(root, 'home');
  const userDir = path.join(root, 'user-dir');
  const transcript = path.join(home, '.claude', 'projects', '-x-repo', 'quiet.jsonl');
  fs.mkdirSync(path.dirname(transcript), { recursive: true });
  fs.writeFileSync(transcript, '{}\n');
  const when = (Date.now() - quietMinutes * MINUTE) / 1000;
  fs.utimesSync(transcript, when, when);
  const record = mods('markers').crewRecordPath('quiet', userDir);
  fs.mkdirSync(path.dirname(record), { recursive: true });
  fs.writeFileSync(record, mods('crew').crewRecordText({
    session: 'quiet', cwd: '/x/repo', transcript, model: 'claude-opus-5', effort: 'high',
  }));
  return { home, userDir };
};

/** The API's env: the world's home and machine folder, `port` on the loopback, then `vars`. */
const envOf = (world, port, vars = {}) => nodeHomeEnv(world.home, {
  PATH: process.env.PATH,
  WORKKIT_USER_DIR: world.userDir,
  WORKKIT_TOWER_API_PORT: String(port),
  WORKKIT_TOWER_API_BIND: '127.0.0.1',
  ...vars,
});

const sessionsAt = (port, host = `127.0.0.1:${port}`) => raw({ port }, { path: '/api/sessions', headers: { host } });

/** The API started under `vars` on a free port, once it answers there; ended after the case. */
const up = async (t, world, vars) => {
  const port = await freePort();
  const api = start(process.execPath, [SERVER], { env: envOf(world, port, vars) });
  t.after(() => api.end());
  await t.waitFor(async () => {
    assert.strictEqual((await sessionsAt(port)).status, 200, `the API answers on ${port}`);
  }, { timeout: SPAWN_TIMEOUT });
  return port;
};

const statesAt = async (port) => JSON.parse((await sessionsAt(port)).text).map((s) => s.state);

describe('tower/api/server.js as the API: the variables it starts with', () => {
  test('WORKKIT_TOWER_IDLE_TIMEOUT=600000: a transcript quiet 20 minutes reads idle; unset, the default 2700000 holds and it reads working', async (t) => {
    const world = mkWorld(20);
    assert.deepStrictEqual(await statesAt(await up(t, world, { WORKKIT_TOWER_IDLE_TIMEOUT: '600000' })), ['idle'], 'a ten-minute window, in ms');
    assert.deepStrictEqual(await statesAt(await up(t, world, {})), ['working'], 'the 45-minute default');
  });

  test('WORKKIT_TOWER_IDLE_TIMEOUT=soon: the API does not start, and says the variable and the value', async () => {
    const world = mkWorld(20);
    const res = run(process.execPath, [SERVER], { env: envOf(world, await freePort(), { WORKKIT_TOWER_IDLE_TIMEOUT: 'soon' }) });
    assert.strictEqual(res.timedOut, false, `it ended on its own, no API left listening: ${res.output}`);
    assert.strictEqual(res.status, 1, `exit 1, got: ${res.output}`);
    assert.ok(res.stderr.includes('WORKKIT_TOWER_IDLE_TIMEOUT must be a positive whole number of milliseconds, got soon'), `the refusal line, got: ${res.stderr}`);
  });

  test('WORKKIT_TOWER_API_PORT and WORKKIT_TOWER_API_ALLOW_HOST: the API listens on the port and answers a request whose Host is the allowed one', async (t) => {
    const world = mkWorld(0);
    const port = await up(t, world, { WORKKIT_TOWER_API_ALLOW_HOST: 'example.test' });
    assert.strictEqual((await sessionsAt(port, 'example.test')).status, 200, 'example.test is answered');
  });
});
