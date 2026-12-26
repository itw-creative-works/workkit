//
// Tests for tower/api/server.js: the board’s relabel write path.
// The shared prologue (the world factory, the server start, the request helpers) is ./helpers.js.
//

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { execError } = require('../../lib/gh');
const {
  MOVE_STATUSES, cleanup, SLUG, mkWorld, start, getJson, postJson, raw, ghCalls,
} = require('./helpers');
const { load, mkFetch, jsonResponse } = require('../app/helpers');
const { TITLE, SMALL_ITEM, MOVES, missesNamed } = require('../spec-bodies');

describe('tower/api/server: the board’s relabel write path', () => {
  const MOVE = '/api/issues/status';
  const validMove = { repo: SLUG, number: 17, from: 'specced', to: 'blocked' };

  test('a valid move calls gh with exactly the expected ARGV and reports the new status', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const { status, body } = await postJson(c, MOVE, validMove);
    assert.strictEqual(status, 200, 'ok');
    assert.strictEqual(body.ok, true, 'moved');
    assert.strictEqual(body.status, 'blocked', 'the status it now carries');
    assert.strictEqual(body.number, 17, 'on the issue that was dragged');
    const [call] = ghCalls(w, 'issue');
    assert.deepStrictEqual(call, ['gh', 'issue', 'edit', '17', '--repo', SLUG, '--remove-label', 'status:specced', '--add-label', 'status:blocked'], 'ARGV, not a shell string - and both halves of the move in ONE call, so the issue never carries two statuses');
    cleanup(w.root);
  });

  test('the vocabulary is the label SSOT’s own seven, never a second copy', () => {
    assert.deepStrictEqual(MOVE_STATUSES, ['inbox', 'specced', 'building', 'qa', 'complete', 'blocked', 'backlog'], 'the pipeline, in its own order');
  });

  test('a move into status:building is a valid move - in-flight work is a column like any other', async (t) => {
    const w = mkWorld();
    w.viewResult = JSON.stringify({ title: TITLE, body: SMALL_ITEM });
    const c = await start(w);
    t.after(() => c.stop());
    const { status, body } = await postJson(c, MOVE, { ...validMove, to: 'building' });
    assert.strictEqual(status, 200, 'ok');
    assert.strictEqual(body.status, 'building', 'the status it now carries');
    const call = ghCalls(w, 'issue').at(-1);
    assert.deepStrictEqual(call, ['gh', 'issue', 'edit', '17', '--repo', SLUG, '--remove-label', 'status:specced', '--add-label', 'status:building'], 'the flip that starts the work is one call, like every other move');
    cleanup(w.root);
  });

  test('a move out of status:building is valid too - the board can pull work back', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const { status, body } = await postJson(c, MOVE, { ...validMove, from: 'building', to: 'blocked' });
    assert.strictEqual(status, 200, 'ok');
    assert.strictEqual(body.status, 'blocked', 'a question mid-build is still a question');
    cleanup(w.root);
  });

  test('an issue number that is not a positive integer is refused, gh untouched', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    for (const number of [0, -3, 2.5, '17', null, undefined]) {
      const { status, body } = await postJson(c, MOVE, { ...validMove, number });
      assert.strictEqual(status, 400, `${JSON.stringify(number)} is rejected`);
      assert.match(body.reason, /positive integer/, 'and the reason says what one is');
    }
    assert.strictEqual(ghCalls(w, 'issue').length, 0, 'gh never ran against any of them');
    cleanup(w.root);
  });

  test('a repo that is not shaped like a slug never reaches the roster comparison', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    for (const repo of ['', 'nope', 'owner/name/extra', 'owner/name;rm -rf /', '../../etc/passwd', 42]) {
      const { status, body } = await postJson(c, MOVE, { ...validMove, repo });
      assert.strictEqual(status, 400, `${JSON.stringify(repo)} is rejected`);
      assert.match(body.reason, /not a repository slug/, 'on its shape alone');
    }
    assert.strictEqual(ghCalls(w, 'issue').length, 0, 'gh never ran');
    cleanup(w.root);
  });

  test('a well-formed slug the roster does not hold is refused too', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const { status, body } = await postJson(c, MOVE, { ...validMove, repo: 'someone/else' });
    assert.strictEqual(status, 400, 'the shape test is the first gate, not the only one');
    assert.match(body.reason, /unknown repo/, 'the roster is what a repo is judged against');
    assert.strictEqual(ghCalls(w, 'issue').length, 0, 'gh never ran against an arbitrary repository');
    cleanup(w.root);
  });

  test('a status outside the vocabulary is refused at either end', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const bad = await postJson(c, MOVE, { ...validMove, to: 'shipped' });
    assert.strictEqual(bad.status, 400, 'an invented status is not one');
    assert.match(bad.body.reason, /to is not a status/, 'and the end it was on is named');
    const worse = await postJson(c, MOVE, { ...validMove, from: '' });
    assert.strictEqual(worse.status, 400, 'and neither is none at all - the No-status column is not a move');
    assert.match(worse.body.reason, /from is not a status/, 'named too');
    const label = await postJson(c, MOVE, { ...validMove, to: 'status:backlog' });
    assert.strictEqual(label.status, 400, 'the value is a status, not a whole label');
    assert.strictEqual(ghCalls(w, 'issue').length, 0, 'gh never ran');
    cleanup(w.root);
  });

  test('a drop on the column the card came from is refused rather than run', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const { status, body } = await postJson(c, MOVE, { ...validMove, to: 'specced' });
    assert.strictEqual(status, 400, 'nothing to change');
    assert.match(body.reason, /already status:specced/, 'and it says so');
    assert.strictEqual(ghCalls(w, 'issue').length, 0, 'a no-op never becomes a write');
    cleanup(w.root);
  });

  test('a repo named in another case is accepted, and gh gets the roster’s spelling', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const { status } = await postJson(c, MOVE, { ...validMove, repo: SLUG.toUpperCase() });
    assert.strictEqual(status, 200, 'GitHub names are case-insensitive');
    const [call] = ghCalls(w, 'issue');
    assert.strictEqual(call[call.indexOf('--repo') + 1], SLUG, 'gh receives the roster spelling, not the caller’s');
    cleanup(w.root);
  });

  test('a gh failure is a soft-fail body the page can revert on, never a 500', async (t) => {
    const w = mkWorld();
    const err = execError('Command failed: gh issue edit', { stderr: 'gh: could not add label: not found\n' });
    w.editResult = err;
    const c = await start(w);
    t.after(() => c.stop());
    const { status, body } = await postJson(c, MOVE, validMove);
    assert.strictEqual(status, 200, 'the tower stays up');
    assert.strictEqual(body.ok, false, 'not moved');
    assert.match(body.reason, /could not add label/, 'the underlying message survives');
    cleanup(w.root);
  });

  test('a refusal whose hint follows its cause keeps the cause', async (t) => {
    const w = mkWorld();
    w.editResult = execError('Command failed: gh issue edit', {
      stderr: 'not installed: install workkit-agent[bot] on acme: https://github.com/apps/workkit-agent\nor run: workkit setup --bot\n',
    });
    const c = await start(w);
    t.after(() => c.stop());
    const { body } = await postJson(c, MOVE, validMove);
    assert.strictEqual(body.reason, 'gh issue edit failed: not installed: install workkit-agent[bot] on acme: https://github.com/apps/workkit-agent');
    cleanup(w.root);
  });

  // ── The proof gate on the drag ───────────────────────────────────────────
  // The board is the second door into the flip the hooks hold on the shell path
  // (safety:proof-guard, safety:commit-gate check 6): nothing reaches Complete
  // without a `Proof:` comment, whichever door it comes through.

  /** The `gh issue` calls a move makes, told apart by their subcommand. */
  const moveCalls = (world, sub) => ghCalls(world, 'issue').filter((call) => call[2] === sub);

  test('a move to Complete on an issue with no Proof: line is refused, and the label is never written', async (t) => {
    const w = mkWorld();
    w.viewResult = JSON.stringify({ comments: [{ body: 'looks good' }, { body: 'shipping this. proof: lowercase is not the line' }] });
    const c = await start(w);
    t.after(() => c.stop());
    const { status, body } = await postJson(c, MOVE, { ...validMove, from: 'qa', to: 'complete' });
    assert.strictEqual(status, 200, 'soft, like the other refusals gh is reached for - the page reverts the card on the body');
    assert.strictEqual(body.ok, false, 'the gate refused it');
    assert.match(body.reason, /no comment whose line starts with "Proof:"/, `the reason names what is missing, got: ${body.reason}`);
    assert.match(body.reason, /Park it with a Proof: comment first/, 'and the fix that exists');
    assert.strictEqual(moveCalls(w, 'edit').length, 0, 'the drag is not a door around the hooks');
    const [view] = moveCalls(w, 'view');
    assert.deepStrictEqual(view, ['gh', 'issue', 'view', '17', '--repo', SLUG, '--json', 'comments'], 'one read of the issue\u2019s own comments, the same read safety:proof-guard makes (hooks/mods/proof-guard.js)');
    cleanup(w.root);
  });

  test('a Proof: line opening any line of any comment lets that move through', async (t) => {
    const w = mkWorld();
    w.viewResult = JSON.stringify({
      comments: [{ body: 'first pass' }, { body: 'parked at qa.\n  Proof:\n- unit: node tests/tower/server.test.js\n- e2e: skipped, no surface' }],
    });
    const c = await start(w);
    t.after(() => c.stop());
    const { status, body } = await postJson(c, MOVE, { ...validMove, from: 'qa', to: 'complete' });
    assert.strictEqual(status, 200, 'ok');
    assert.strictEqual(body.ok, true, 'the item is proved');
    assert.strictEqual(body.status, 'complete', 'and the card lands');
    const [edit] = moveCalls(w, 'edit');
    assert.deepStrictEqual(edit, ['gh', 'issue', 'edit', '17', '--repo', SLUG, '--remove-label', 'status:qa', '--add-label', 'status:complete'], 'the ordinary move, after the gate said yes');
    cleanup(w.root);
  });

  test('a proof that cannot be READ refuses the move - a gate never fails open', async (t) => {
    const w = mkWorld();
    w.viewResult = execError('Command failed: gh issue view', { stderr: 'gh: could not resolve to an Issue\n' });
    const c = await start(w);
    t.after(() => c.stop());
    const { status, body } = await postJson(c, MOVE, { ...validMove, from: 'qa', to: 'complete' });
    assert.strictEqual(status, 200, 'the tower stays up');
    assert.strictEqual(body.ok, false, 'and the move did not land');
    assert.match(body.reason, /could not be read/, `the reason says the question could not be asked, got: ${body.reason}`);
    assert.match(body.reason, /could not resolve to an Issue/, 'carrying gh\u2019s own message');
    assert.strictEqual(moveCalls(w, 'edit').length, 0, 'nothing was written');
    cleanup(w.root);
  });

  test('an answer that is not JSON is unreadable too, and refused the same way', async (t) => {
    const w = mkWorld();
    w.viewResult = 'gh printed something else entirely';
    const c = await start(w);
    t.after(() => c.stop());
    const { body } = await postJson(c, MOVE, { ...validMove, from: 'qa', to: 'complete' });
    assert.strictEqual(body.ok, false, 'an answer that does not parse is not a proof');
    assert.match(body.reason, /could not be read/, `and says so, got: ${body.reason}`);
    assert.strictEqual(moveCalls(w, 'edit').length, 0, 'nothing was written');
    cleanup(w.root);
  });

  test('a move no gate judges reads nothing at all, out of building too', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const moves = [['inbox', 'qa'], ['inbox', 'blocked'], ['inbox', 'backlog'], ['building', 'specced']];
    for (const [from, to] of moves) {
      const { body } = await postJson(c, MOVE, { ...validMove, from, to });
      assert.strictEqual(body.ok, true, `a move from ${from} to ${to} is not a gated one`);
    }
    assert.strictEqual(moveCalls(w, 'view').length, 0, 'only the gated flips pay for a read - no comments, no body');
    assert.strictEqual(moveCalls(w, 'edit').length, moves.length, 'and every one of them was written');
    cleanup(w.root);
  });

  // ── The format gate on the drag ──────────────────────────────────────────
  // The board's door into status:specced and status:building holds the rule
  // safety:spec-guard holds on the shell path: the issue is in the issue format.

  const toSpecced = { ...validMove, from: 'inbox', to: 'specced' };

  test('a move to Specced on an issue in the format reads the issue once, then writes the move', async (t) => {
    const w = mkWorld();
    w.viewResult = JSON.stringify({ title: TITLE, body: SMALL_ITEM });
    const c = await start(w);
    t.after(() => c.stop());
    const { status, body } = await postJson(c, MOVE, toSpecced);
    assert.strictEqual(status, 200, 'ok');
    assert.strictEqual(body.status, 'specced', `the card lands, got: ${body.reason}`);
    assert.strictEqual(moveCalls(w, 'view').length, 1, 'one read');
    const [edit] = moveCalls(w, 'edit');
    assert.deepStrictEqual(edit, ['gh', 'issue', 'edit', '17', '--repo', SLUG, '--remove-label', 'status:inbox', '--add-label', 'status:specced'], 'the ordinary move, after the gate said yes');
    cleanup(w.root);
  });

  test('case 21: the endpoint and the published copy answer each body alike, at Specced and at Building, and write only what they let through', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const github = await load('github.js');
    for (const [from, to] of [['inbox', 'specced'], ['specced', 'building']]) {
      for (const { name, title, body, misses } of MOVES) {
        const what = `${name}, to ${to}`;
        const written = moveCalls(w, 'edit').length;
        w.viewResult = JSON.stringify({ title, body });
        const { status, body: endpoint } = await postJson(c, MOVE, { ...validMove, from, to });
        assert.strictEqual(status, 200, `${what}: soft, like the proof refusal - the page reverts the card on the body`);
        const page = mkFetch((url, options) => (options?.method === 'PATCH'
          ? jsonResponse(200, { number: 17 })
          : jsonResponse(200, { number: 17, labels: [{ name: `status:${from}` }], title, body })));
        const published = await github.moveIssueStatus({ repo: 'o/r', number: 17, from, to }, { token: 't', fetch: page });

        const moves = misses.length === 0;
        assert.deepStrictEqual([endpoint.ok, published.ok], [moves, moves], `${what}, got: ${endpoint.reason} / ${published.reason}`);
        assert.strictEqual(endpoint.reason, moves ? undefined : published.reason, `${what}: one reason`);
        assert.strictEqual(moveCalls(w, 'edit').length - written, moves ? 1 : 0, `${what}: the endpoint's write`);
        if (moves) continue;
        assert.ok(endpoint.reason.startsWith('issue #17 is not in the issue format: '), `${what}: ${endpoint.reason}`);
        assert.ok(endpoint.reason.endsWith(`, so it cannot move to status:${to}.`), `${what}: ${endpoint.reason}`);
        const named = missesNamed(endpoint.reason);
        assert.deepStrictEqual(misses.filter((miss) => !named.includes(miss)), [], `${what}: every miss named, got: ${endpoint.reason}`);
      }
    }
    cleanup(w.root);
  });

  test('case 20: an issue that cannot be READ refuses the move to Specced - the gate never fails open', async (t) => {
    const w = mkWorld();
    w.viewResult = execError('Command failed: gh issue view', { stderr: 'gh: could not resolve to an Issue\n' });
    const c = await start(w);
    t.after(() => c.stop());
    const { status, body } = await postJson(c, MOVE, toSpecced);
    assert.strictEqual(status, 200, 'the tower stays up');
    assert.strictEqual(body.ok, false, 'and the move did not land');
    assert.match(body.reason, /could not be read/, `the reason says the question could not be asked, got: ${body.reason}`);
    assert.match(body.reason, /status:specced/, 'names the move it refused');
    assert.match(body.reason, /could not resolve to an Issue/, 'carrying gh’s own message');
    assert.strictEqual(moveCalls(w, 'edit').length, 0, 'nothing was written');
    cleanup(w.root);
  });

  test('a body read that is not JSON is unreadable too, and refuses the move to Specced the same way', async (t) => {
    const w = mkWorld();
    w.viewResult = 'gh printed something else entirely';
    const c = await start(w);
    t.after(() => c.stop());
    const { body } = await postJson(c, MOVE, toSpecced);
    assert.strictEqual(body.ok, false, 'an answer that does not parse is not a Spec');
    assert.match(body.reason, /could not be read/, `and says so, got: ${body.reason}`);
    assert.match(body.reason, /status:specced/, 'naming the move it refused');
    assert.strictEqual(moveCalls(w, 'edit').length, 0, 'nothing was written');
    cleanup(w.root);
  });

  test('the preflight covers this POST too - one answer, both write paths', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const res = await raw(c, {
      method: 'OPTIONS',
      path: MOVE,
      headers: {
        host: `127.0.0.1:${c.port}`,
        origin: 'https://localhost:4300',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type',
      },
    });
    assert.strictEqual(res.status, 204, 'answered, not 405');
    assert.match(res.headers['access-control-allow-methods'], /POST/, 'the write method is allowed');
    assert.strictEqual(res.headers['access-control-allow-origin'], 'https://localhost:4300', 'for the dashboard origin');

    const wrote = await raw(c, {
      method: 'POST',
      path: MOVE,
      headers: { host: `127.0.0.1:${c.port}`, origin: 'https://localhost:4300', 'content-type': 'application/json' },
      body: JSON.stringify(validMove),
    });
    assert.strictEqual(wrote.status, 200, 'and the POST that follows it lands');
    assert.strictEqual(wrote.headers['access-control-allow-origin'], 'https://localhost:4300', 'readable to the page');
    cleanup(w.root);
  });

  test('an off-list Origin cannot move an issue', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const res = await raw(c, {
      method: 'POST',
      path: MOVE,
      headers: { host: `127.0.0.1:${c.port}`, origin: 'https://evil.example.com', 'content-type': 'application/json' },
      body: JSON.stringify(validMove),
    });
    assert.strictEqual(res.status, 403, 'the same gate the read paths and intake pass');
    assert.strictEqual(ghCalls(w, 'issue').length, 0, 'gh never ran');
    cleanup(w.root);
  });

  test('a body that is not a JSON object is refused before anything is read out of it', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const { status, body } = await postJson(c, MOVE, 'just a string');
    assert.strictEqual(status, 400, 'rejected');
    assert.match(body.reason, /JSON object/, 'says what a body is');
    assert.strictEqual(ghCalls(w, 'issue').length, 0, 'gh never ran');
    cleanup(w.root);
  });

  test('the endpoint is a write and nothing else - a GET of it is a 404', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const { status } = await getJson(c, MOVE);
    assert.strictEqual(status, 404, 'there is no such read endpoint');
    cleanup(w.root);
  });
});
