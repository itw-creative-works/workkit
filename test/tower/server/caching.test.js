//
// Tests for tower/api/server.js: caching.
// The shared prologue (the world factory, the server start, the request helpers) is ./helpers.js.
//

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  createServer, cleanup, mkWorld, listen, worldOpts, start, getJson, ghCalls,
} = require('./helpers');

const { cached } = require(path.join(__dirname, '..', '..', '..', 'tower', 'api', 'server', 'http.js'));
const { pause } = require(path.join(__dirname, '..', '..', '..', 'workflow', 'lib', 'pause.js'));

// A roster walk reads each repo's origin from its git config and starts no git; an include in
// the fixture's config is a file only git reads, so each walk asks git once, its one trace.
const traceWalks = (w) => {
  fs.appendFileSync(path.join(w.repo, '.git', 'config'), '[include]\n\tpath = none.config\n');
  return () => w.calls.filter((call) => call[0] === 'git' && call.includes('get-url')).length;
};

describe('tower/api/server/http: cached', () => {
  test('a round outliving its TTL is shared, never started again, and its answer is kept a TTL from when it resolved', async () => {
    let rounds = 0;
    let finish;
    const slot = cached(30, () => {
      rounds += 1;
      return new Promise((resolve) => { finish = resolve; });
    });
    const first = slot();
    pause(0.06);
    assert.strictEqual(slot(), first, 'the round in flight past its TTL is shared');
    finish('answer');
    await first;
    assert.strictEqual(await slot(), 'answer', 'its answer kept, the TTL counted from when it resolved');
    assert.strictEqual(rounds, 1, 'one round');
    pause(0.06);
    slot();
    assert.strictEqual(rounds, 2, 'a read a TTL past the answer starts the next round');
  });
});

describe('tower/api/server: caching', () => {
  test('two board reads inside the TTL make ONE graphql call', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    await getJson(c, '/api/board');
    await getJson(c, '/api/board');
    assert.strictEqual(ghCalls(w, 'api').length, 1, 'the second read was served from memory');
    cleanup(w.root);
  });

  test('the roster cache means the board and health share one disk walk', async (t) => {
    const w = mkWorld();
    const walks = traceWalks(w);
    const c = await start(w);
    t.after(() => c.stop());
    await getJson(c, '/api/repos');
    await getJson(c, '/api/board');
    await getJson(c, '/api/health');
    assert.strictEqual(walks(), 1, 'discovery ran once for all three endpoints');
    cleanup(w.root);
  });

  test('a failed sweep is NOT cached - the next read inside the TTL tries again', async (t) => {
    const w = mkWorld();
    w.ghMissing = true;
    const c = await start(w);
    t.after(() => c.stop());
    const first = await getJson(c, '/api/board');
    assert.strictEqual(first.body.ok, false, 'the failure is served');
    w.ghMissing = false;
    const second = await getJson(c, '/api/board');
    assert.strictEqual(second.body.ok, true, 'the recovery is immediate, not a minute away');
    assert.strictEqual(second.body.issues.length, 2, 'and it carries the real data');
    cleanup(w.root);
  });

  test('a failed roster read is not cached either, and still serves [] meanwhile', async (t) => {
    const w = mkWorld();
    // A workflow home that is not a path makes the read throw - the "read
    // failed" case, which must not take the cache slot the way a genuinely
    // empty roster does.
    const opts = worldOpts(w, { workflowHome: 42 });
    const c = await listen(createServer(opts));
    t.after(() => c.stop());
    const broken = await getJson(c, '/api/repos');
    assert.strictEqual(broken.status, 200, 'the client is never handed an error page');
    assert.strictEqual(broken.body.length, 0, 'an empty roster is what it sees');
    opts.workflowHome = path.join(w.root, 'workflow-home');
    const fixed = await getJson(c, '/api/repos');
    assert.strictEqual(fixed.body.length, 1, 'the repaired roster is read at once');
    cleanup(w.root);
  });

  test('an empty roster IS cached - nothing found is an answer', async (t) => {
    const w = mkWorld();
    const c = await start(w, { workflowHome: path.join(w.root, 'empty') });
    t.after(() => c.stop());
    fs.mkdirSync(path.join(w.root, 'empty'), { recursive: true });
    await getJson(c, '/api/repos');
    const before = w.calls.length;
    await getJson(c, '/api/repos');
    assert.strictEqual(w.calls.length, before, 'the second read asked git nothing');
    cleanup(w.root);
  });

  test('?fresh=1 bypasses and repopulates the cache - the refresh button works', async (t) => {
    const w = mkWorld();
    const walks = traceWalks(w);
    const c = await start(w);
    t.after(() => c.stop());
    await getJson(c, '/api/board');
    await getJson(c, '/api/board');
    assert.strictEqual(ghCalls(w, 'api').length, 1, 'cached so far');
    await getJson(c, '/api/board?fresh=1');
    assert.strictEqual(ghCalls(w, 'api').length, 2, 'the forced read went out');
    await getJson(c, '/api/board');
    assert.strictEqual(ghCalls(w, 'api').length, 2, 'and it repopulated the slot');

    const before = walks();
    await getJson(c, '/api/repos?fresh=1');
    assert.strictEqual(walks(), before + 1, 'the roster takes the same flag');
    cleanup(w.root);
  });
});
