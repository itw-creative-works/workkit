//
// Tests for tower/api/server.js: the edges.
// The shared prologue (the world factory, the server start, the request helpers) is ./helpers.js.
//

const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, SPAWN_DEADLINE } = require('../../lib/harness');
const {
  DEFAULT_BIND, DEFAULT_PORT, cleanup, issueNode, mkWorld, start, getJson, sweptBoard, tiles,
} = require('./helpers');

describe('tower/api/server: the edges', () => {
  test('the API serves no pages - / is a 404 like any other non-endpoint', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const root = await getJson(c, '/');
    assert.strictEqual(root.status, 404, 'the dashboard is the OMEGA app, not this process');
    assert.strictEqual(root.body.ok, false, 'the soft shape everywhere');
    const asset = await getJson(c, '/assets/css/omega.css');
    assert.strictEqual(asset.status, 404, 'and nothing static is served either');
    cleanup(w.root);
  });

  test('an unknown path is a 404 with a JSON reason', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const { status, body } = await getJson(c, '/api/nope');
    assert.strictEqual(status, 404, '404');
    assert.strictEqual(body.ok, false, 'the soft shape everywhere');
    assert.match(body.reason, /no such endpoint/, 'says what was asked for');
    cleanup(w.root);
  });

  test('the defaults bind 127.0.0.1 on 8693 - Tailscale is the only way in', () => {
    assert.strictEqual(DEFAULT_BIND, '127.0.0.1', 'localhost only, never 0.0.0.0');
    assert.strictEqual(DEFAULT_PORT, 8693, 'TOWER on a keypad');
  });

  // A throw in a handler must not end the API process, which takes the dashboard
  // down with it (tower/start.js: either half ending ends both). A bug in a lib
  // is a 500 on that request and nothing more.
  test('a handler that throws answers 500 and the process keeps serving', async (t) => {
    const w = mkWorld();
    // A shape no normalizer expects: the connection's nodes are not a list.
    w.board = { data: { r0: { issues: { totalCount: 1, nodes: { nope: true } } } } };
    const c = await start(w);
    t.after(() => c.stop());
    const said = [];
    t.mock.method(console, 'error', (line) => said.push(line));
    const board = await getJson(c, '/api/board');
    assert.strictEqual(board.status, 500, 'the request that broke is the only thing that failed');
    assert.strictEqual(board.body.ok, false, 'the soft shape everywhere');
    assert.ok(board.body.reason.length > 0, `and it carries the message, got: ${board.body.reason}`);
    assert.strictEqual(said.length, 1, 'logged once, so the machine has a trail');
    const repos = await getJson(c, '/api/repos');
    assert.strictEqual(repos.status, 200, 'and the next request is answered by the same live process');
    cleanup(w.root);
  });

  // A read that answers later fails through the same door: a rejected health round is a
  // 500 and one log line on /api/health and /api/brief alike, and is not kept for its 5 s.
  test('a read that rejects answers 500 and logs as a throw does, and the failed round is not kept', async (t) => {
    const w = mkWorld();
    const plain = w.exec;
    let broken = true;
    // An answer no status reader expects: the health round's promise rejects.
    w.exec = (cmd, args) => (broken && cmd === 'git' && args.includes('--porcelain=v2') ? null : plain(cmd, args));
    const c = await start(w);
    t.after(() => c.stop());
    const said = [];
    t.mock.method(console, 'error', (line) => said.push(line));
    for (const endpoint of ['/api/health', '/api/brief']) {
      const res = await getJson(c, endpoint);
      assert.strictEqual(res.status, 500, `${endpoint}: the request that broke is the only thing that failed`);
      assert.strictEqual(res.body.ok, false, `${endpoint}: the soft shape everywhere`);
      assert.ok(said.at(-1).includes(`GET ${endpoint} failed: ${res.body.reason}`), `${endpoint}: one line naming the request, got: ${said.at(-1)}`);
    }
    assert.strictEqual(said.length, 2, 'one log line each');
    broken = false;
    const again = await getJson(c, '/api/health');
    assert.strictEqual(again.status, 200, 'the next read inside the 5 s asks git again');
    cleanup(w.root);
  });

  // The same bug one page later, where no request is left to answer it: the
  // continuations run on a timer, off the request stack, so a round that cannot
  // finish is dropped, not fatal.
  test('a continuation that throws is dropped, and the process keeps serving', async (t) => {
    const w = mkWorld();
    // A first page that is whole and says another follows, and a continuation
    // whose issue carries a labels connection that is not a list - a shape the
    // normalizer only meets in `board()`, after the last page has been absorbed.
    w.board = {
      data: { r0: { issues: {
        totalCount: 2,
        pageInfo: { hasNextPage: true, endCursor: 'CUR1' },
        nodes: [issueNode(17, ['status:specced'])],
      } } },
    };
    const plain = w.exec;
    let broken = true;
    w.exec = (cmd, args) => {
      if (cmd === 'gh' && args[0] === 'api' && args[args.length - 1].includes('after: "CUR1"')) {
        w.calls.push([cmd, ...args]);
        const node = issueNode(18, ['status:qa']);
        if (broken) node.labels = { nodes: 5 };
        return JSON.stringify({ data: { r0: { issues: { totalCount: 2, nodes: [node] } } } });
      }
      return plain(cmd, args);
    };

    const c = await start(w);
    t.after(() => c.stop());
    const said = [];
    t.mock.method(console, 'error', (line) => said.push(line));
    const first = await getJson(c, '/api/board');
    assert.strictEqual(first.status, 200, 'the read that started the sweep is answered with its first page');
    // The drop happens a turn of the loop later. Bounded, so a regression that
    // takes the process down fails here rather than hanging the suite.
    await t.waitFor(() => assert.ok(said.length > 0, 'the machine was told the sweep was dropped'), { timeout: SPAWN_DEADLINE });
    assert.strictEqual(said.length, 1, 'the machine is told once, the way every other catch here tells it');
    // The kit's one line shape: the glyph, then the message.
    assert.match(said[0], /^✖ the board sweep was dropped: /, `and in those words, got: ${said[0]}`);

    const alive = await getJson(c, '/api/repos');
    assert.strictEqual(alive.status, 200, 'the listener is still up - the timer did not take it with it');

    // The slot stayed cold, so there is nothing to serve for the minute: the
    // next read sweeps again, and a page that has stopped breaking lands.
    broken = false;
    const second = await getJson(c, '/api/board');
    const body = await sweptBoard(t, c, second.body);
    assert.strictEqual(body.issues.length, 2, 'the whole board, from a sweep that was started fresh');
    assert.strictEqual(said.length, 1, 'and nothing more was dropped');
    cleanup(w.root);
  });

  test('an absent roster serves an empty one instead of crashing', async (t) => {
    const w = mkWorld();
    const c = await start(w, { workflowHome: path.join(w.root, 'absent') });
    t.after(() => c.stop());
    const repos = await getJson(c, '/api/repos');
    assert.strictEqual(repos.body.length, 0, 'empty');
    const health = await getJson(c, '/api/health');
    assert.strictEqual(tiles(health.body).length, 0, 'no tiles, no error page');
    cleanup(w.root);
  });
});
