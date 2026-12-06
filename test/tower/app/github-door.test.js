//
// Tests for the tower dashboard's github.js: the one door every published read goes through.
// The shared prologue (the lib loader, the fetch stubs, the sweep fixture) is ./helpers.js.
//

const assert = require('node:assert/strict');
const { describe, before, test } = require('../../lib/harness');
const { resetIn, clockAt } = require('../../lib/gh');
const {
  loadLibs, mkFetch, jsonResponse, SWEEP, USER_URL, isRoster, mkSiteFetch,
} = require('./helpers');

describe('tower/app: github - the one door', () => {
  let github;
  before(async () => { ({ github } = await loadLibs()); });

  /** Where the roster is read from: the home repo's default branch, through the API. */
  const ROSTER_URL = 'https://api.github.com/repos/owner/workkit/contents/data/repos.json';

  test('the roster feed is the private list, read from the home repo with the viewer’s token', async () => {
    // The site publishes only which repo is the home: the list is on that repo's
    // default branch, and reading it is an authenticated call.
    const fetchImpl = mkSiteFetch({ repos: ['owner/workkit'], home: 'owner/workkit' }, {});
    const answer = await github.readFeed('/api/repos', { token: 'fake-token-for-tests', fetch: fetchImpl });
    assert.strictEqual(answer.ok, true, 'answered');
    assert.strictEqual(answer.data[0].slug, 'owner/workkit', 'the roster, in the shape every page reads');
    assert.strictEqual(fetchImpl.calls.length, 2, 'the pointer and the list, and no GraphQL at all');
    assert.strictEqual(fetchImpl.calls[0].url, 'data/home.json', 'the only file published beside the pages');
    assert.ok(!fetchImpl.calls[0].options.headers.authorization, 'read unauthenticated - it says what the site’s own URL says');
    assert.strictEqual(fetchImpl.calls[1].url, ROSTER_URL, 'and the list from the home repo’s default branch - a pointer naming no branch sends no ref, so GitHub picks it');
    assert.strictEqual(fetchImpl.calls[1].options.headers.authorization, 'Bearer fake-token-for-tests', 'with the viewer’s token, because the list is private');
    assert.strictEqual(fetchImpl.calls[1].options.headers.accept, 'application/vnd.github.raw+json', 'asked for raw, so the answer is the file itself');
    assert.ok(!fetchImpl.calls.some((call) => call.url === 'data/repos.json'), 'and never from the published site');
  });

  test('the roster is read from the branch the pointer names, never an assumed main', async () => {
    // The publish names the home clone's branch in data/home.json, so a home
    // whose default branch is not `main` still answers the roster read.
    const fetchImpl = mkFetch((url) => {
      if (url === 'data/home.json') return jsonResponse(200, { home: 'owner/workkit', branch: 'trunk' });
      if (isRoster(url)) return jsonResponse(200, { repos: ['owner/workkit'], home: 'owner/workkit' });
      return jsonResponse(200, {});
    });
    const answer = await github.fetchSlugs({ token: 'fake-token-for-tests', fetch: fetchImpl });
    assert.strictEqual(answer.ok, true, 'the list is read');
    assert.strictEqual(fetchImpl.calls[1].url, 'https://api.github.com/repos/owner/workkit/contents/data/repos.json?ref=trunk', 'from the branch the publish wrote it to');
  });

  test('the board feed is a live sweep with the viewer’s token', async () => {
    const fetchImpl = mkSiteFetch({ repos: ['ITW-Creative-Works/workkit'], home: '' }, { data: SWEEP.data });
    const answer = await github.readFeed('/api/board', { token: 'fake-token-for-tests', fetch: fetchImpl });
    assert.strictEqual(answer.ok, true, 'answered');
    assert.strictEqual(answer.data.issues[0].number, 81, 'with the issues GitHub just returned');
    assert.strictEqual(fetchImpl.calls[2].options.headers.authorization, 'Bearer fake-token-for-tests', 'unlocked by the token and nothing else');
  });

  test('a copy with no home pointer asks the token who it is, and draws that viewer’s board', async () => {
    const central = () => mkFetch((url) => {
      if (url === 'data/home.json') return jsonResponse(404, {});
      if (url === USER_URL) return jsonResponse(200, { login: 'someone' });
      if (isRoster(url)) return jsonResponse(200, { repos: ['ITW-Creative-Works/workkit'], home: '' });
      return jsonResponse(200, { data: SWEEP.data });
    });
    const fetchImpl = central();
    // A token of its own: the login is remembered per token across every suite.
    const answer = await github.readFeed('/api/board', { token: 'door-central', fetch: fetchImpl });
    assert.strictEqual(answer.ok, true, `the central copy draws a board, got: ${answer.reason}`);
    assert.strictEqual(answer.data.issues[0].number, 81, 'with the issues GitHub just returned');
    assert.strictEqual(fetchImpl.calls.filter((call) => call.url === USER_URL).length, 1, 'the login is asked exactly once');
    assert.strictEqual(fetchImpl.calls[1].url, USER_URL, 'straight after the missing pointer');
    assert.strictEqual(fetchImpl.calls[2].url, 'https://api.github.com/repos/someone/workkit/contents/data/repos.json', 'and the roster comes from <login>/workkit on its default branch, with no ref');
    const slugs = await github.fetchSlugs({ token: 'door-central', fetch: central() });
    assert.strictEqual(slugs.source, 'login', 'the roster read says where the home came from');
  });

  test('a copy with no home pointer and no token reaches GitHub not at all', async () => {
    const missing = mkFetch((url) => (url === 'data/home.json'
      ? jsonResponse(404, {})
      : jsonResponse(200, { login: 'someone', repos: ['owner/workkit'], home: 'owner/workkit' })));
    const answer = await github.readFeed('/api/board', { token: '', fetch: missing });
    assert.strictEqual(answer.ok, false, 'there is no login to name a home from');
    assert.match(answer.reason, /token/, `and the reason is the token the prompt asks for, got: ${answer.reason}`);
    assert.strictEqual(missing.calls.length, 1, 'nothing was asked of GitHub');
  });

  test('the brief feed is that sweep plus the summaries', async () => {
    const fetchImpl = mkFetch((url, options) => {
      if (url === 'data/home.json') return jsonResponse(200, { home: 'owner/workkit' });
      if (isRoster(url)) return jsonResponse(200, { repos: ['ITW-Creative-Works/workkit'], home: 'owner/workkit' });
      return jsonResponse(200, JSON.parse(options.body).query.includes('discussions')
        ? { data: { repository: { discussions: { nodes: [{ title: 'Tuesday', url: 'u', createdAt: '2026-07-28T09:00:00Z', category: null }] } } } }
        : { data: SWEEP.data });
    });
    const answer = await github.readFeed('/api/brief', { token: 't', fetch: fetchImpl, generatedAt: '2026-07-29T11:00:00Z' });
    assert.strictEqual(answer.ok, true, 'answered');
    assert.strictEqual(answer.data.counts.inFlight, 1, 'the sections are built from the sweep');
    assert.strictEqual(answer.data.summaries.items[0].title, 'Tuesday', 'and the summaries ride with it');
    // A published copy draws the Brief page from this key and nothing else.
    assert.strictEqual(answer.data.documents[0].title, 'Tuesday', 'and the archive rides too');
  });

  test('a failed sweep is a failed feed, never an empty board', async () => {
    const fetchImpl = mkFetch((url) => {
      if (url === 'data/home.json') return jsonResponse(200, { home: 'owner/workkit' });
      if (isRoster(url)) return jsonResponse(200, { repos: ['owner/workkit'], home: '' });
      return jsonResponse(401, { message: 'Bad credentials' });
    });
    const answer = await github.readFeed('/api/board', { token: 'stale', fetch: fetchImpl });
    assert.strictEqual(answer.ok, false, 'the page shows the reason, not six confident zeros');
    assert.match(answer.reason, /refused the token/, `and the reason is the token, got: ${answer.reason}`);
  });

  test('a refused token survives the read as a refusal, not as a generic failure', async () => {
    // The status is what the runtime acts on: a token GitHub refused is the one
    // failure a new token fixes, so the page answers it with the prompt. It has
    // to reach the feed result to be acted on at all.
    const refuse = (status) => mkFetch((url) => {
      if (url === 'data/home.json') return jsonResponse(200, { home: 'owner/workkit' });
      if (isRoster(url)) return jsonResponse(200, { repos: ['owner/workkit'], home: 'owner/workkit' });
      return jsonResponse(status, { message: 'Bad credentials' });
    });
    for (const feedPath of ['/api/board', '/api/brief']) {
      const answer = await github.readFeed(feedPath, { token: 'expired', fetch: refuse(401) });
      assert.strictEqual(answer.status, 401, `${feedPath} carries the status GitHub refused it with`);
      assert.ok(github.isTokenRefusal(answer), `and ${feedPath} reads as a token refusal`);
    }
    assert.ok(github.isTokenRefusal(await github.readFeed('/api/board', { token: 'narrow', fetch: refuse(403) })), 'a 403 is the same answer - the token does not cover these repos');
    const down = await github.readFeed('/api/board', { token: 't', fetch: refuse(500) });
    assert.ok(!github.isTokenRefusal(down), 'a server failure is not the token’s fault and must not ask for a new one');
    assert.ok(!github.isTokenRefusal({ ok: true, status: 200 }), 'and neither is a read that worked');

    // The roster read is the first thing the token is asked for, so a token
    // blind to the home repo reaches the prompt too, not a site with no list.
    const blindRoster = mkFetch((url) => (url === 'data/home.json'
      ? jsonResponse(200, { home: 'owner/workkit' })
      : jsonResponse(403, { message: 'Resource not accessible by personal access token' })));
    const unread = await github.readFeed('/api/board', { token: 'no-contents', fetch: blindRoster });
    assert.ok(github.isTokenRefusal(unread), `a token that cannot read the roster is a token refusal, got: ${unread.reason}`);
  });

  test('a spent rate limit is not a token refusal - no token typed on Settings fixes it (#213)', async () => {
    // The mark, not the status, is what tells them apart by the time the runtime
    // reads it: both wear a 403, and only one of them is answered by handing
    // over a new token. It has to survive graphql -> fetchBoard -> readFeed.
    const answering = (body, headers) => mkFetch((url) => {
      if (url === 'data/home.json') return jsonResponse(200, { home: 'owner/workkit' });
      if (isRoster(url)) return jsonResponse(200, { repos: ['owner/workkit'], home: 'owner/workkit' });
      return jsonResponse(403, body, headers);
    });
    const reset = resetIn(18);
    const limitHeaders = { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) };

    for (const feedPath of ['/api/board', '/api/brief']) {
      const limited = await github.readFeed(feedPath, {
        token: 't',
        fetch: answering({ message: 'API rate limit exceeded for user ID 7562803.' }, limitHeaders),
      });
      assert.strictEqual(limited.status, 403, `${feedPath} still carries the status GitHub refused it with`);
      assert.strictEqual(limited.rateLimited, true, `${feedPath} carries the mark up from the sweep`);
      assert.strictEqual(limited.reason, `GitHub rate limit hit for this token; resets at ${clockAt(reset)} (in 18 min).`, `${feedPath} carries the sentence the page will draw`);
      assert.ok(!github.isTokenRefusal(limited), `${feedPath} is left to the page, never routed to Settings`);
    }

    const refused = await github.readFeed('/api/board', {
      token: 'narrow',
      fetch: answering({ message: 'Resource not accessible by personal access token' }, { 'x-ratelimit-remaining': '4931' }),
    });
    assert.ok(github.isTokenRefusal(refused), 'while a 403 with budget left is the token, and still goes to Settings');
    assert.strictEqual(refused.rateLimited, undefined, 'and carries no mark at all - it is added only when it is true');
  });

  test('a limit on the ROSTER read is a limit too - the first call the token makes (#213)', async () => {
    // The roster is read over REST before the sweep goes out, so a spent budget
    // is met there first, and it has to carry the mark rather than send the
    // viewer to Settings for a token that is not the problem.
    const reset = resetIn(18);
    const sentence = `GitHub rate limit hit for this token; resets at ${clockAt(reset)} (in 18 min).`;
    const limitedRoster = () => mkFetch((url) => (url === 'data/home.json'
      ? jsonResponse(200, { home: 'owner/workkit' })
      : jsonResponse(403, { message: 'API rate limit exceeded for user ID 7562803.' }, {
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': String(reset),
      })));

    const answer = await github.readFeed('/api/board', { token: 't', fetch: limitedRoster() });
    assert.strictEqual(answer.status, 403, 'the status survives the roster read');
    assert.strictEqual(answer.rateLimited, true, 'the mark rides up from the REST call through fetchSlugs');
    assert.strictEqual(answer.reason, sentence, 'and the sentence is the one the sweep would have said');
    assert.ok(!github.isTokenRefusal(answer), 'so it is drawn on the page, never routed to Settings');

    // The two writes read that same roster, and a write refused for a limit must
    // not tell the viewer to make a token with more permission.
    const filed = await github.createIssue({ repo: 'owner/workkit', title: 'x' }, { token: 't', fetch: limitedRoster() });
    assert.strictEqual(filed.reason, sentence, 'the intake says the limit, not the write refusal');
    assert.strictEqual(filed.rateLimited, true, 'and carries the mark with it');
  });

  test('the refusal names the fix that exists - there is no form under it', async () => {
    const answer = await github.graphql('query {}', {
      token: 'expired',
      fetch: async () => jsonResponse(401, { message: 'Bad credentials' }),
    });
    assert.doesNotMatch(answer.reason, /below/, `the sentence points at no control beneath it, got: ${answer.reason}`);
    assert.match(answer.reason, /Hand over one that does/, 'it asks for a token that covers the repositories');
  });

  test('a machine-bound feed asked of the published side is answered as one', async () => {
    const fetchImpl = mkSiteFetch({ repos: [], home: '' }, {});
    const answer = await github.readFeed('/api/telemetry', { token: 't', fetch: fetchImpl });
    assert.strictEqual(answer.ok, false, 'a published copy cannot read this machine');
    assert.match(answer.reason, /published copy can read/, `and says so, got: ${answer.reason}`);
  });
});
