// Tests for workflow/identity/login.js: GitHub's device flow and the login store
// it writes. Real files in a scratch home; `signIn` takes a recording fake
// `fetch` and `sleep`, and the command form runs against a local GitHub stand-in.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const {
  describe, test, before, after, SPAWN_TIMEOUT, mkTmp, waitTimedOut,
} = require('../../lib/harness');
const {
  IS_WINDOWS, stubToolJs, pathWith,
} = require('../../lib/platform');
const { recordArgvJs, readArgv } = require('../../lib/argv-log');
const { savedEnv } = require('../../lib/under-env');
const {
  DEVICE_CODE, deviceFlowRoutes, readWrittenLogin, collector, json, startServer, scratchEnv, hostsOf,
} = require('../../lib/identity');

const KIT = path.join(__dirname, '..', '..', '..');
const MODULE = path.join(KIT, 'workflow', 'identity', 'login.js');
const APP = path.join(KIT, 'workflow', 'identity', 'app.js');

// Required per case, so a module not yet built fails each case by name.
const load = () => require(MODULE);

const GRANT_TYPE = 'urn:ietf:params:oauth:grant-type:device_code';
const USAGE = 'usage: login.js [--open <opener>]';

/** A request body's fields, sent as JSON or form-encoded. */
const fieldsOf = (body) => {
  const text = String(body || '');
  if (text.trim().startsWith('{')) return JSON.parse(text);
  return Object.fromEntries(new URLSearchParams(text));
};

/**
 * A fetch answering GitHub's three device-flow routes at their default hosts:
 * the device code, each poll with the next of `polls`, and `/user` as octocat.
 * `calls` records each request; `sleeps` and `sleep` record the waits it is handed.
 */
const fakeFlow = (polls) => {
  const calls = [];
  const sleeps = [];
  let pollCount = 0;
  const fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({
      url, method: (init.method || 'GET').toUpperCase(), headers: new Headers(init.headers), body: init.body,
    });
    if (url === 'https://github.com/login/device/code') return json(200, DEVICE_CODE);
    if (url === 'https://github.com/login/oauth/access_token') {
      pollCount += 1;
      return json(200, polls[pollCount - 1] || { error: 'unscripted_poll' });
    }
    if (url === 'https://api.github.com/user') return json(200, { login: 'octocat', id: 583231 });
    return json(599, { message: `fake fetch has no route for ${url}` });
  };
  const sleep = async (n) => { sleeps.push(n); };
  return {
    fetch, sleep, calls, sleeps,
  };
};

/** Run `node login.js <args>` with `home` its scratch home, `extra` added to the env. */
const command = (home, args, extra = {}) => spawnSync(process.execPath, [MODULE, ...args],
  { env: scratchEnv(home, extra), encoding: 'utf8', timeout: SPAWN_TIMEOUT });

// loginFile() resolves under ~/.workkit; this process's home is a scratch one.
const home = mkTmp('wk-login-home-');
const loginPath = path.join(home, '.workkit', 'identity', 'login.json');
let restoreEnv;
before(() => {
  restoreEnv = savedEnv(['HOME', 'USERPROFILE', 'WORKKIT_USER_DIR', 'GITHUB_SERVER_URL', 'GITHUB_API_URL']);
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  delete process.env.WORKKIT_USER_DIR;
  delete process.env.GITHUB_SERVER_URL;
  delete process.env.GITHUB_API_URL;
});
after(() => restoreEnv());

describe('identity/login: the device flow', () => {
  test('case 8: signIn posts the Client ID, prints the code and page, polls at the interval (+5 on slow_down), and writes { token, login } from /user', async (t) => {
    const { signIn, loginFile } = load();
    const { CLIENT_ID } = require(APP);
    assert.ok(typeof CLIENT_ID === 'string' && CLIENT_ID.length > 0, `app.js exports a Client ID, got: ${CLIENT_ID}`);
    assert.strictEqual(loginFile(), loginPath, 'loginFile() is <home>/.workkit/identity/login.json');

    const flow = fakeFlow([
      { error: 'authorization_pending' },
      { error: 'slow_down' },
      { access_token: 'ghu_16C7e42F292c6912E7710c838347Ae178B4a', token_type: 'bearer', scope: '' },
    ]);
    const { out, text } = collector();
    const entry = await signIn({ fetch: flow.fetch, sleep: flow.sleep, out });

    const device = flow.calls.filter((c) => c.url === 'https://github.com/login/device/code');
    assert.strictEqual(device.length, 1, 'one device-code request');
    assert.strictEqual(device[0].method, 'POST', 'the device code is a POST');
    assert.strictEqual(fieldsOf(device[0].body).client_id, CLIENT_ID, 'carrying the App\'s Client ID');
    assert.strictEqual(device[0].headers.get('accept'), 'application/json', 'asking for JSON, since GitHub answers form-encoded without it');

    const said = text();
    assert.ok(said.includes('WDJB-MJHT'), `out names the user code, got: ${said}`);
    assert.ok(said.includes('https://github.com/login/device'), `out names the verification page, got: ${said}`);

    const polls = flow.calls.filter((c) => c.url === 'https://github.com/login/oauth/access_token');
    assert.strictEqual(polls.length, 3, 'three polls: pending, slow_down, granted');
    for (const poll of polls) {
      assert.strictEqual(poll.method, 'POST', 'a poll is a POST');
      const fields = fieldsOf(poll.body);
      assert.strictEqual(fields.device_code, DEVICE_CODE.device_code, 'the poll carries the device code');
      assert.strictEqual(fields.grant_type, GRANT_TYPE, 'and the device-code grant type');
    }
    // The sleep seam takes milliseconds, as setTimeout does.
    assert.deepStrictEqual(flow.sleeps, [5000, 10000], 'the server\'s interval, then five seconds more after slow_down');

    const user = flow.calls.filter((c) => c.url === 'https://api.github.com/user');
    assert.strictEqual(user.length, 1, 'one /user read');
    assert.ok(String(user[0].headers.get('authorization')).includes('ghu_16C7e42F292c6912E7710c838347Ae178B4a'), `the /user read carries the new token, got: ${user[0].headers.get('authorization')}`);

    const stored = readWrittenLogin(home);
    assert.deepStrictEqual(stored, { token: 'ghu_16C7e42F292c6912E7710c838347Ae178B4a', login: 'octocat' }, 'the file holds { token, login }');
    assert.deepStrictEqual(entry, stored, 'signIn returns the entry it wrote');

    // The command form signs in the same way against a local GitHub stand-in.
    const cmdHome = mkTmp('wk-login-cmd-home-');
    const server = await startServer(t, deviceFlowRoutes({ userCode: 'WDJB-MJHT', accessToken: 'ghu_fromcommand', login: 'hubot' }), cmdHome);
    try {
      const res = command(cmdHome, [], hostsOf(server));
      assert.strictEqual(res.status, 0, `node login.js exits 0, stderr: ${res.stderr}`);
      assert.ok(`${res.stdout}${res.stderr}`.includes('WDJB-MJHT'), `the command prints the user code, got: ${res.stdout}${res.stderr}`);
      assert.deepStrictEqual(readWrittenLogin(cmdHome), { token: 'ghu_fromcommand', login: 'hubot' }, 'the command writes { token, login }');
      const posted = server.requests().find((r) => r.url === '/login/device/code');
      assert.ok(posted && fieldsOf(posted.body).client_id === CLIENT_ID, `the command posts the Client ID, got: ${JSON.stringify(server.requests())}`);
    } finally {
      await server.close();
    }
  });

  test(
    'case 8 (POSIX): the login folder is 0700 and the file 0600', { skip: IS_WINDOWS && 'Windows keeps no POSIX permission bits to read 0700 and 0600 back from' }, async () => {
      assert.ok(fs.existsSync(loginPath), 'case 8 wrote the login file');
      assert.strictEqual((fs.statSync(path.dirname(loginPath)).mode & 0o777).toString(8), '700', 'the folder: owner only');
      assert.strictEqual((fs.statSync(loginPath).mode & 0o777).toString(8), '600', 'the file: owner read and write only');
    },
  );

  test('case 9: access_denied and expired_token throw naming the reason, and nothing is written', async () => {
    const { signIn } = load();
    for (const [reason, pattern] of [['access_denied', /denied/i], ['expired_token', /expired/i]]) {
      fs.rmSync(loginPath, { force: true });
      const flow = fakeFlow([{ error: reason }]);
      await assert.rejects(signIn({ fetch: flow.fetch, sleep: flow.sleep, out: collector().out }), { message: pattern }, `${reason}: signIn throws, the error naming the reason`);
      assert.strictEqual(fs.existsSync(loginPath), false, `${reason}: no login file`);
      assert.strictEqual(flow.calls.filter((c) => c.url === 'https://api.github.com/user').length, 0, `${reason}: no /user read`);
    }
  });

  test('a login write that cannot land: it throws, and no temp file is left beside the login file', () => {
    const { writeLogin } = load();
    const dir = mkTmp('wk-login-nowrite-');
    const file = path.join(dir, 'login.json');
    // A folder where the login file goes, so the rename cannot land.
    fs.mkdirSync(file);
    assert.throws(() => writeLogin(file, { token: 'ghu_cannotland', login: 'octocat' }), Error, 'the write throws');
    assert.deepStrictEqual(fs.readdirSync(dir), ['login.json'], 'the folder alone, no temp file beside it');
  });
});

describe('identity/login: the browser opener', () => {
  // The device-flow stand-in for the --open runs: a code, a granted first poll, /user as hubot.
  const OPEN_ROUTES = deviceFlowRoutes({ userCode: 'WDJB-MJHT', accessToken: 'ghu_opened', login: 'hubot' });

  test(
    'case 21: --open <opener> prints the page and the code and runs the opener once with the page as its one argument; without --open nothing runs', async (t) => {
      const bin = mkTmp('wk-login-open-bin-');
      const openerLog = path.join(bin, 'opener-argv.log');
      stubToolJs(bin, 'wk-opener', recordArgvJs(JSON.stringify(openerLog)));
      const server = await startServer(t, OPEN_ROUTES, mkTmp('wk-login-open-server-'));
      try {
        const env = { ...hostsOf(server), PATH: pathWith(bin) };
        // The plain run first: the opener may run detached, so its one call is awaited after both.
        const plainHome = mkTmp('wk-login-plain-home-');
        const plain = command(plainHome, [], env);
        assert.strictEqual(plain.status, 0, `node login.js with no --open exits 0, stderr: ${plain.stderr}`);
        assert.deepStrictEqual(readWrittenLogin(plainHome), { token: 'ghu_opened', login: 'hubot' }, 'the plain flow signs in');

        const cmdHome = mkTmp('wk-login-open-home-');
        const res = command(cmdHome, ['--open', 'wk-opener'], env);
        assert.strictEqual(res.status, 0, `node login.js --open exits 0, stderr: ${res.stderr}`);
        const said = `${res.stdout}${res.stderr}`;
        assert.ok(said.includes('WDJB-MJHT'), `it prints the user code, got: ${said}`);
        assert.ok(said.includes('https://github.com/login/device'), `and the verification page, got: ${said}`);
        assert.deepStrictEqual(readWrittenLogin(cmdHome), { token: 'ghu_opened', login: 'hubot' }, 'the flow finished into the login file');

        await t.waitFor(() => assert.ok(readArgv(openerLog).length > 0, 'the opener ran'), { timeout: SPAWN_TIMEOUT });
        await assert.rejects(t.waitFor(() => assert.ok(readArgv(openerLog).length > 1), { interval: 1, timeout: 500 }), waitTimedOut, 'the opener ran once');
        assert.deepStrictEqual(readArgv(openerLog), [['https://github.com/login/device']], 'one opener call across both runs, handed the verification page alone: none without --open');
      } finally {
        await server.close();
      }
    },
  );

  test('case 21: an opener that cannot start is one could-not-open line and the flow goes on; --open with no name, with two, or with a flag for one, and --status, are the usage error, naming no node', async (t) => {
    const cmdHome = mkTmp('wk-login-noopen-home-');
    const server = await startServer(t, OPEN_ROUTES, mkTmp('wk-login-noopen-server-'));
    try {
      const res = command(cmdHome, ['--open', 'wk-no-such-opener'], hostsOf(server));
      assert.strictEqual(res.status, 0, `an opener that cannot start still exits 0, stderr: ${res.stderr}`);
      const lines = res.stderr.split('\n').filter((l) => l.includes('could not open the browser'));
      assert.strictEqual(lines.length, 1, `one could-not-open line on stderr, got: ${res.stderr}`);
      assert.ok(`${res.stdout}${res.stderr}`.includes('WDJB-MJHT'), `the code is still printed, got: ${res.stdout}${res.stderr}`);
      assert.deepStrictEqual(readWrittenLogin(cmdHome), { token: 'ghu_opened', login: 'hubot' }, 'the flow finished into the login file');
    } finally {
      await server.close();
    }

    // The stand-in is GitHub: a flow started, and so an opener run, would show as a request.
    const usageHome = mkTmp('wk-login-open-usage-home-');
    const github = await startServer(t, OPEN_ROUTES, mkTmp('wk-login-open-usage-server-'));
    try {
      for (const args of [['--open'], ['--open', 'open', 'xdg-open'], ['--open', '--status'], ['--status']]) {
        const out = command(usageHome, args, hostsOf(github));
        assert.strictEqual(out.status, 1, `${args.join(' ')}: the usage error, exit 1, stderr: ${out.stderr}`);
        assert.ok(out.stderr.includes(USAGE), `${args.join(' ')}: stderr carries the usage, got: ${out.stderr}`);
        assert.ok(!out.stderr.includes('usage: node'), `${args.join(' ')}: the usage names no node, got: ${out.stderr}`);
        assert.strictEqual(fs.existsSync(path.join(usageHome, '.workkit', 'identity', 'login.json')), false, `${args.join(' ')}: no login file`);
      }
      assert.strictEqual(github.requests().length, 0, `no flow started, so no opener ran, got: ${JSON.stringify(github.requests())}`);
    } finally {
      await github.close();
    }
  });
});
