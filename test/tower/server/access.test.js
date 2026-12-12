//
// Tests for tower/api/server.js: who may reach the tower, and CORS for the dashboard origin.
// The shared prologue (the world factory, the server start, the request helpers) is ./helpers.js.
//

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { underEnv } = require('../../lib/under-env');
const {
  cleanup, SLUG, mkWorld, start, raw, ghCalls,
} = require('./helpers');

describe('tower/api/server: who may reach the tower', () => {
  test('a Host the tower does not answer to is 403, on a plain read', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const res = await raw(c, { path: '/api/repos', headers: { host: 'evil.example.com' } });
    assert.strictEqual(res.status, 403, 'a page that resolved its own name here gets nothing');
    assert.match(res.text, /host not allowed/, 'the reason names it');
    const ok = await raw(c, { path: '/api/repos', headers: { host: `localhost:${c.port}` } });
    assert.strictEqual(ok.status, 200, 'localhost is on the list, port and all');
    // The IPv6 loopback arrives bracketed - the allowlist must survive its own
    // URL-parse normalization (a bare ::1 in the constant silently drops out).
    const six = await raw(c, { path: '/api/repos', headers: { host: `[::1]:${c.port}` } });
    assert.strictEqual(six.status, 200, 'the IPv6 loopback is local too');
    cleanup(w.root);
  });

  test('a Host or Origin carrying userinfo is refused, not parsed down to its tail', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    // URL parsing reads everything before an `@` as userinfo and drops it, so
    // `evil.com@localhost` would answer `localhost` and pass an allowlist that
    // has never heard of evil.com. Neither header has a userinfo component.
    const host = await raw(c, { path: '/api/repos', headers: { host: 'evil.com@localhost' } });
    assert.strictEqual(host.status, 403, 'the Host gate is not walked through');
    assert.doesNotMatch(host.text, /"slug"/, 'and no roster leaked');

    const origin = await raw(c, {
      path: '/api/repos',
      headers: { host: `127.0.0.1:${c.port}`, origin: 'http://evil.com@localhost' },
    });
    assert.strictEqual(origin.status, 403, 'the Origin gate is not either');
    assert.strictEqual(origin.headers['access-control-allow-origin'], undefined, 'and nothing is echoed back');
    cleanup(w.root);
  });

  test('a preflight carrying no Origin is not a browser asking, and is refused', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const res = await raw(c, {
      method: 'OPTIONS',
      path: '/api/intake',
      headers: { host: `127.0.0.1:${c.port}` },
    });
    assert.strictEqual(res.status, 405, 'it falls through to the method check like any other verb');
    assert.strictEqual(res.headers['access-control-allow-methods'], undefined, 'no preflight answer');
    cleanup(w.root);
  });

  test('a tailnet hostname passes once it is in the allowlist, by opt or by env', async (t) => {
    const w = mkWorld();
    const c = await start(w, { allowHosts: ['tower.tailnet.ts.net'] });
    t.after(() => c.stop());
    const res = await raw(c, { path: '/api/repos', headers: { host: 'tower.tailnet.ts.net' } });
    assert.strictEqual(res.status, 200, 'tailscale serve fronts the tower under its own name');

    await underEnv({ WORKKIT_TOWER_API_ALLOW_HOST: 'mac.tailnet.ts.net, other.example' }, async () => {
      const env = await start(w);
      t.after(() => env.stop());
      const viaEnv = await raw(env, { path: '/api/repos', headers: { host: 'mac.tailnet.ts.net' } });
      assert.strictEqual(viaEnv.status, 200, 'WORKKIT_TOWER_API_ALLOW_HOST is the deployment knob');
      const off = await raw(env, { path: '/api/repos', headers: { host: 'nope.example' } });
      assert.strictEqual(off.status, 403, 'and it extends the list rather than opening it');
    });
    cleanup(w.root);
  });

  test('the retired TOWER_ALLOW_HOST alone opens nothing: its host is refused', async (t) => {
    const w = mkWorld();
    await underEnv({ TOWER_ALLOW_HOST: 'example.test' }, async () => {
      const c = await start(w);
      t.after(() => c.stop());
      const res = await raw(c, { path: '/api/repos', headers: { host: 'example.test' } });
      assert.strictEqual(res.status, 403, 'the old name is read nowhere');
    });
    cleanup(w.root);
  });

  test('the write path rejects an off-list Origin without calling gh', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const res = await raw(c, {
      method: 'POST',
      path: '/api/intake',
      headers: { host: `127.0.0.1:${c.port}`, origin: 'https://evil.example.com', 'content-type': 'application/json' },
      body: JSON.stringify({ repo: SLUG, title: 'Cross-site' }),
    });
    assert.strictEqual(res.status, 403, 'refused');
    assert.match(res.text, /origin not allowed/, 'the reason names it');
    assert.strictEqual(ghCalls(w, 'issue').length, 0, 'gh never ran');
    cleanup(w.root);
  });

  test('the page’s own Origin passes, and an absent Origin passes too', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const same = await raw(c, {
      method: 'POST',
      path: '/api/intake',
      headers: { host: `127.0.0.1:${c.port}`, origin: `http://127.0.0.1:${c.port}`, 'content-type': 'application/json' },
      body: JSON.stringify({ repo: SLUG, title: 'From the page' }),
    });
    assert.strictEqual(same.status, 200, 'a browser sends Origin on a same-origin POST');
    assert.match(same.text, /"ok":true/, 'filed');

    const curl = await raw(c, {
      method: 'POST',
      path: '/api/intake',
      headers: { host: `127.0.0.1:${c.port}`, 'content-type': 'application/json' },
      body: JSON.stringify({ repo: SLUG, title: 'From curl' }),
    });
    assert.strictEqual(curl.status, 200, 'no Origin at all is a non-browser client');
    assert.strictEqual(ghCalls(w, 'issue').length, 2, 'both filings went through');
    cleanup(w.root);
  });
});

describe('tower/api/server: CORS for the dashboard origin', () => {
  test('an allowed origin gets the header echoed back, never a star', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const res = await raw(c, {
      path: '/api/repos',
      headers: { host: `127.0.0.1:${c.port}`, origin: 'https://localhost:4300' },
    });
    assert.strictEqual(res.status, 200, 'the dashboard reads the board');
    assert.strictEqual(res.headers['access-control-allow-origin'], 'https://localhost:4300', 'echoed, so the browser keeps the body');
    assert.strictEqual(res.headers.vary, 'Origin', 'and a shared cache cannot mix two origins up');
    assert.match(res.text, /"slug"/, 'the body is the real answer');
    cleanup(w.root);
  });

  test('an off-list origin gets neither the header nor the data', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const res = await raw(c, {
      path: '/api/repos',
      headers: { host: `127.0.0.1:${c.port}`, origin: 'https://evil.example.com' },
    });
    assert.strictEqual(res.status, 403, 'refused outright');
    assert.strictEqual(res.headers['access-control-allow-origin'], undefined, 'no header');
    assert.doesNotMatch(res.text, /"slug"/, 'and no board in the body');
    cleanup(w.root);
  });

  test('the intake preflight answers with the methods, headers and a max-age', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const res = await raw(c, {
      method: 'OPTIONS',
      path: '/api/intake',
      headers: {
        host: `127.0.0.1:${c.port}`,
        origin: 'https://localhost:4300',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type',
      },
    });
    assert.strictEqual(res.status, 204, 'answered, not 405');
    assert.strictEqual(res.headers['access-control-allow-origin'], 'https://localhost:4300', 'for this origin');
    assert.match(res.headers['access-control-allow-methods'], /POST/, 'the write method is allowed');
    assert.match(res.headers['access-control-allow-headers'], /content-type/, 'and the JSON content type');
    assert.ok(Number(res.headers['access-control-max-age']) > 0, 'cached, so every filing is not two round trips');
    cleanup(w.root);
  });

  test('a preflight from an off-list origin is refused', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const res = await raw(c, {
      method: 'OPTIONS',
      path: '/api/intake',
      headers: { host: `127.0.0.1:${c.port}`, origin: 'https://evil.example.com', 'access-control-request-method': 'POST' },
    });
    assert.strictEqual(res.status, 403, 'the preflight is judged by the same allowlist');
    assert.strictEqual(res.headers['access-control-allow-origin'], undefined, 'and says nothing else');
    cleanup(w.root);
  });

  test('the cross-origin POST that follows the preflight files the issue', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const res = await raw(c, {
      method: 'POST',
      path: '/api/intake',
      headers: {
        host: `127.0.0.1:${c.port}`,
        origin: 'https://localhost:4300',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ repo: SLUG, title: 'From the dashboard' }),
    });
    assert.strictEqual(res.status, 200, 'filed');
    assert.strictEqual(res.headers['access-control-allow-origin'], 'https://localhost:4300', 'and the answer is readable to the page');
    assert.strictEqual(ghCalls(w, 'issue').length, 1, 'gh ran once');
    cleanup(w.root);
  });
});
