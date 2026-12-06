//
// Tests for the tower dashboard's github.js: the wire (the GraphQL request, its
// refusals, and the rate limit). Shared prologue: ./helpers.js.
//

const assert = require('node:assert/strict');
const { describe, before, test } = require('../../lib/harness');
const { resetIn, clockAt } = require('../../lib/gh');
const { loadLibs, mkFetch, jsonResponse } = require('./helpers');

describe('tower/app: github - the wire', () => {
  let github;
  before(async () => { ({ github } = await loadLibs()); });

  test('with no token nothing is sent at all - the refusal comes before the request', async () => {
    const fetchImpl = mkFetch(() => { throw new Error('a request was made'); });
    const answer = await github.graphql('query {}', { token: '', fetch: fetchImpl });
    assert.strictEqual(answer.ok, false, 'refused');
    assert.strictEqual(fetchImpl.calls.length, 0, 'and GitHub was never reached');
    assert.match(answer.reason, /no GitHub token/, `it says which of the failures it is, got: ${answer.reason}`);
  });

  test('the token rides as a bearer on a POST to the GraphQL endpoint', async () => {
    const fetchImpl = mkFetch(jsonResponse(200, { data: { r0: null } }));
    await github.graphql('query { x }', { token: 'fake-token-for-tests', fetch: fetchImpl });
    const call = fetchImpl.calls[0];
    assert.strictEqual(call.url, 'https://api.github.com/graphql', 'the one URL this module writes');
    assert.strictEqual(call.options.method, 'POST', 'GraphQL is a POST');
    assert.strictEqual(call.options.headers.authorization, 'Bearer fake-token-for-tests', 'the token is the whole of the auth');
    assert.strictEqual(JSON.parse(call.options.body).query, 'query { x }', 'and the document is the body');
  });

  test('the four ways a request fails are told apart', async () => {
    const refused = await github.graphql('q', { token: 't', fetch: mkFetch(jsonResponse(401, { message: 'Bad credentials' })) });
    assert.strictEqual(refused.status, 401, 'the status survives');
    assert.match(refused.reason, /refused the token/, `it names the token and the fix, got: ${refused.reason}`);
    assert.match(refused.reason, /Hand over one/, `it names the token and the fix, got: ${refused.reason}`);

    const forbidden = await github.graphql('q', { token: 't', fetch: mkFetch(jsonResponse(403, {})) });
    assert.match(forbidden.reason, /refused the token/, 'a 403 is the same story - the token does not cover these repos');

    const down = await github.graphql('q', { token: 't', fetch: mkFetch(() => { throw new Error('network down'); }) });
    assert.strictEqual(down.status, null, 'a transport failure has no status');
    assert.match(down.reason, /did not answer/, `and says so, got: ${down.reason}`);

    const empty = await github.graphql('q', { token: 't', fetch: mkFetch(jsonResponse(200, { errors: [{ message: 'Bad query' }] })) });
    assert.strictEqual(empty.ok, false, 'a 200 carrying only errors is not an answer');
    assert.strictEqual(empty.reason, 'Bad query', 'and GitHub’s own sentence is the reason');
  });

  test('a spent rate limit is not a bad token - it says when the budget lifts', async () => {
    const reset = resetIn(18);
    const limited = await github.graphql('q', {
      token: 't',
      fetch: mkFetch(jsonResponse(403, { message: 'API rate limit exceeded for user ID 7562803.' }, {
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': String(reset),
      })),
    });
    assert.strictEqual(limited.ok, false, 'the read still failed');
    assert.strictEqual(limited.status, 403, 'the status survives');
    assert.strictEqual(limited.reason, `GitHub rate limit hit for this token; resets at ${clockAt(reset)} (in 18 min).`, 'and the sentence names the limit and when it lifts, not a token to replace');

    const refused = await github.graphql('q', {
      token: 't',
      fetch: mkFetch(jsonResponse(403, { message: 'Resource not accessible by personal access token' }, {
        'x-ratelimit-remaining': '4931',
        'x-ratelimit-reset': String(reset),
      })),
    });
    assert.match(refused.reason, /refused the token/, `a 403 with budget left is still the token, got: ${refused.reason}`);
  });

  test('the GraphQL limit comes as a 200, and retry-after is the wait it names', async () => {
    // GitHub answers a spent GraphQL budget 200: nothing in the status line says
    // a limit, and the error type is the whole tell.
    const reset = resetIn(9);
    const quiet = await github.graphql('q', {
      token: 't',
      fetch: mkFetch(jsonResponse(200, { data: null, errors: [{ type: 'RATE_LIMITED', message: 'API rate limit exceeded' }] }, {
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': String(reset),
      })),
    });
    assert.strictEqual(quiet.ok, false, 'a 200 with nothing in it is not an answer');
    assert.strictEqual(quiet.rateLimited, true, 'it is marked, so no page sends the viewer to Settings over it');
    assert.strictEqual(quiet.reason, `GitHub rate limit hit for this token; resets at ${clockAt(reset)} (in 9 min).`, 'and it says when it lifts, not "GitHub answered without data"');

    // A secondary limit hands back the seconds this caller must wait, which is
    // not the hour the shared budget takes to refill.
    const secondary = await github.graphql('q', {
      token: 't',
      fetch: mkFetch(jsonResponse(403, { message: 'You have exceeded a secondary rate limit' }, {
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': String(resetIn(60)),
        'retry-after': '120',
      })),
    });
    assert.match(secondary.reason, /\(in 2 min\)\.$/, `the seconds it was handed win, got: ${secondary.reason}`);
  });

  test('data AND errors together is a success - one bad repo does not blank the board', async () => {
    const answer = await github.graphql('q', {
      token: 't',
      fetch: mkFetch(jsonResponse(200, { data: { r0: {}, r1: null }, errors: [{ path: ['r1'], message: 'Could not resolve' }] })),
    });
    assert.strictEqual(answer.ok, true, 'the partial answer is kept');
    assert.strictEqual(answer.errors.length, 1, 'with the error for the caller to hang on its repo');
  });
});
