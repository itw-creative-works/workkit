//
// Tests for tower/api/server.js: intake, the filing write path.
// The shared prologue (the world factory, the server start, the request helpers) is ./helpers.js.
//

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { execError } = require('../../lib/gh');
const {
  MAX_REQUEST_BYTES, cleanup, SLUG, mkWorld, start, postJson, raw, ghCalls,
} = require('./helpers');
const { sectionsOf, CAPTURED_REST } = require('../spec-bodies');
const { misses } = require('../../../tower/app/targets/web/src/assets/js/libs/tower/github/issue-format.js');

describe('tower/api/server: intake, the filing write path', () => {
  test('a valid filing calls gh with exactly the expected ARGV and returns the url', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const { status, body } = await postJson(c, '/api/intake', { repo: SLUG, title: '  tower: the board stops updating  ', body: 'From the phone.' });
    assert.strictEqual(status, 200, 'ok');
    assert.strictEqual(body.ok, true, 'filed');
    assert.strictEqual(body.url, `https://github.com/${SLUG}/issues/99`, 'the url gh printed');
    const [call] = ghCalls(w, 'issue');
    const at = call.indexOf('--body') + 1;
    assert.deepStrictEqual(sectionsOf(call[at]), { '## Problem': 'From the phone.', ...CAPTURED_REST }, 'the words typed, under ## Problem');
    assert.deepStrictEqual(call.toSpliced(at, 1), ['gh', 'issue', 'create', '--repo', SLUG, '--title', 'tower: the board stops updating', '--body', '--label', 'status:inbox', '--label', 'type:idea'], 'ARGV, not a shell string - title trimmed, both labels present');
    cleanup(w.root);
  });

  test('case 24: a title with no body files an issue that passes at filing, the title its problem', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    await postJson(c, '/api/intake', { repo: SLUG, title: 'The board stops updating' });
    const [call] = ghCalls(w, 'issue');
    const issue = { title: call[call.indexOf('--title') + 1], body: call[call.indexOf('--body') + 1] };
    assert.deepStrictEqual(misses(issue, 'inbox'), [], `it passes, got: ${JSON.stringify(issue)}`);
    assert.match(sectionsOf(issue.body)['## Problem'], /The board stops updating/);
    cleanup(w.root);
  });

  test('a repo outside the roster is rejected without ever calling gh', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const { status, body } = await postJson(c, '/api/intake', { repo: 'someone/else', title: 'Nope' });
    assert.strictEqual(status, 400, 'rejected');
    assert.strictEqual(body.ok, false, 'not filed');
    assert.match(body.reason, /unknown repo/, 'the reason names it');
    assert.strictEqual(ghCalls(w, 'issue').length, 0, 'gh never ran against an arbitrary string');
    cleanup(w.root);
  });

  test('a repo named in another case is accepted, and gh gets the roster’s spelling', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    // GitHub treats owner and repo names as case-insensitive, and the roster's
    // slug is whatever case the git remote carries - so a payload written in
    // GitHub's canonical casing names the same repository.
    const { status, body } = await postJson(c, '/api/intake', { repo: SLUG.toUpperCase(), title: 'Shouted' });
    assert.strictEqual(status, 200, 'accepted');
    assert.strictEqual(body.ok, true, 'filed');
    const [call] = ghCalls(w, 'issue');
    assert.strictEqual(call[call.indexOf('--repo') + 1], SLUG, 'gh receives the roster spelling, not the caller’s');
    cleanup(w.root);
  });

  test('an empty title and an over-long one are both rejected, gh untouched', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const empty = await postJson(c, '/api/intake', { repo: SLUG, title: '   ' });
    assert.strictEqual(empty.body.ok, false, 'empty title out');
    assert.match(empty.body.reason, /title is required/, 'says why');
    const long = await postJson(c, '/api/intake', { repo: SLUG, title: 'x'.repeat(257) });
    assert.strictEqual(long.body.ok, false, '257 characters out');
    assert.match(long.body.reason, /longer than 256/, 'names the cap');
    const big = await postJson(c, '/api/intake', { repo: SLUG, title: 'fine', body: 'y'.repeat(4001) });
    assert.strictEqual(big.body.ok, false, 'an over-long body out');
    assert.match(big.body.reason, /longer than 4000/, 'names that cap too');
    assert.strictEqual(ghCalls(w, 'issue').length, 0, 'no filing attempted');
    cleanup(w.root);
  });

  test('a gh failure is a soft-fail body, never a 500', async (t) => {
    const w = mkWorld();
    const err = execError('Command failed: gh issue create', { stderr: 'gh: To get started with GitHub CLI, please run: gh auth login\n' });
    w.createResult = err;
    const c = await start(w);
    t.after(() => c.stop());
    const { status, body } = await postJson(c, '/api/intake', { repo: SLUG, title: 'Offline' });
    assert.strictEqual(status, 200, 'the tower stays up');
    assert.strictEqual(body.ok, false, 'not filed');
    assert.match(body.reason, /gh auth login/, 'the underlying message survives');
    cleanup(w.root);
  });

  test('gh output carrying no url reads as a failure, not a success', async (t) => {
    const w = mkWorld();
    w.createResult = 'Creating issue in ...\n';
    const c = await start(w);
    t.after(() => c.stop());
    const { body } = await postJson(c, '/api/intake', { repo: SLUG, title: 'Silent' });
    assert.strictEqual(body.ok, false, 'no url, no claim of success');
    cleanup(w.root);
  });

  test('an over-cap body gets its answer before the connection closes', async (t) => {
    const w = mkWorld();
    const c = await start(w);
    t.after(() => c.stop());
    const body = JSON.stringify({ repo: SLUG, title: 'huge', body: 'z'.repeat(MAX_REQUEST_BYTES + 1024) });
    const res = await raw(c, {
      method: 'POST',
      path: '/api/intake',
      headers: { host: `127.0.0.1:${c.port}`, 'content-type': 'application/json' },
      body,
    });
    assert.strictEqual(res.status, 413, 'the client is TOLD, not just disconnected');
    assert.match(res.text, /larger than/, 'and told why');
    assert.strictEqual(ghCalls(w, 'issue').length, 0, 'nothing was filed');
    cleanup(w.root);
  });
});
