//
// Tests for tower/api/lib/board.js: the answers GitHub gives short (a dropped
// node, a kept partial) and a rate limit that says when it lifts. See ./helpers.js.
//

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { httpAnswer, execError, resetIn, clockAt } = require('../../lib/gh');
const {
  fetchBoard, splitResponse, rateLimitReason, labels, issue, fakeGh, ROSTER,
} = require('./helpers');

describe('tower/board: a dropped issue node', () => {
  // GitHub can answer the board's shape with every issue node null, and reading
  // `node.labels` off one must not end the API process.
  test('a null issue node is skipped and counted, never thrown on', () => {
    const res = fetchBoard(ROSTER, {
      exec: fakeGh({
        data: {
          r0: { issues: { totalCount: 3, nodes: [issue(17), null, null] } },
          r1: { issues: { totalCount: 1, nodes: [issue(22)] } },
        },
        errors: [
          { type: 'RESOURCE_LIMITS_EXCEEDED', path: ['r0', 'issues', 'nodes', 1], message: 'the query exceeded a limit' },
          { type: 'RESOURCE_LIMITS_EXCEEDED', path: ['r0', 'issues', 'nodes', 2], message: 'and again' },
        ],
      }),
    });
    assert.strictEqual(res.ok, true, 'the board still renders');
    assert.deepStrictEqual(res.issues.map((i) => i.number), [17, 22], 'the issues that arrived are normalized as usual');
    assert.strictEqual(res.repos[0].count, 1, 'a dropped node is not an issue on the board');
  });

  test('the repo it happened to says how much was dropped, so the Overview warns', () => {
    const res = fetchBoard(ROSTER, {
      exec: fakeGh({
        data: {
          r0: { issues: { totalCount: 3, nodes: [issue(17), null, null] } },
          r1: { issues: { totalCount: 1, nodes: [issue(22)] } },
        },
        errors: [
          { type: 'RESOURCE_LIMITS_EXCEEDED', path: ['r0', 'issues', 'nodes', 1], message: 'the query exceeded a limit' },
          { type: 'RESOURCE_LIMITS_EXCEEDED', path: ['r0', 'issues', 'nodes', 2], message: 'and again' },
        ],
      }),
    });
    assert.strictEqual(res.repos[0].error, 'GitHub dropped 2 of 3 issues: the query exceeded a limit', 'the count and GitHub’s first word on it - the 464th says nothing the first did not');
    assert.strictEqual(res.repos[1].error, null, 'and the repo that answered whole carries none');
  });

  test('a null node INSIDE an issue is skipped too - the drop is not only the issue list', () => {
    // The same failure one level down: GitHub nulls a node it could not deliver
    // in any connection, so every connection on an issue has to skip one.
    const res = fetchBoard([ROSTER[0]], {
      exec: fakeGh({
        data: {
          r0: { issues: { totalCount: 1, nodes: [issue(17, { assignees: { nodes: [null, { login: 'alice' }] } })] } },
        },
      }),
    });
    assert.strictEqual(res.ok, true, 'the board still renders');
    assert.deepStrictEqual(res.issues[0].assignees, ['alice'], 'the assignee that arrived is carried, the hole is not');
  });
});

describe('tower/board: a partial answer is kept', () => {
  test('one unresolvable repo does not blank the board - gh exits 1 with the data on stdout', () => {
    // Exactly what `gh api graphql` does when an alias fails: non-zero exit,
    // the complete payload for every other alias on stdout, the failure in an
    // errors array naming the alias.
    const partial = JSON.stringify({
      data: {
        r0: null,
        r1: { issues: { totalCount: 1, nodes: [issue(9, { labels: labels('status:inbox') })] } },
      },
      errors: [{ type: 'NOT_FOUND', path: ['r0'], message: 'Could not resolve to a Repository with the name.' }],
    });
    const res = fetchBoard(ROSTER, {
      exec: fakeGh({}, {
        graphqlError: execError('Command failed: gh api graphql', { stdout: partial, stderr: 'gh: Could not resolve to a Repository' }),
      }),
    });
    assert.strictEqual(res.ok, true, 'the board still renders');
    assert.strictEqual(res.issues.length, 1, 'the repo that resolved keeps its issues');
    assert.strictEqual(res.issues[0].repo, 'alice/.dotfiles', 'and they are attributed correctly');
    assert.strictEqual(res.issues[0].status, 'inbox', 'normalized as usual');
    assert.match(res.repos[0].error, /Could not resolve/, 'the unresolved repo carries its reason');
    assert.strictEqual(res.repos[1].error, null, 'the healthy repo carries none');
  });

  test('an errors array on a clean exit still lands on the repo it names', () => {
    const res = fetchBoard(ROSTER, {
      exec: fakeGh({
        data: {
          r0: { issues: { totalCount: 1, nodes: [issue(1)] } },
          r1: null,
        },
        errors: [{ path: ['r1'], message: 'Resource not accessible by integration' }],
      }),
    });
    assert.strictEqual(res.ok, true, 'ok');
    assert.strictEqual(res.issues.length, 1, 'r0 survives');
    assert.strictEqual(res.repos[0].error, null, 'r0 is fine');
    assert.strictEqual(res.repos[1].error, 'Resource not accessible by integration', 'r1 says why');
  });

  test('an alias that is simply absent reports "not resolved"', () => {
    const res = fetchBoard(ROSTER, {
      exec: fakeGh({ data: { r0: { issues: { totalCount: 0, nodes: [] } } } }),
    });
    assert.strictEqual(res.ok, true, 'ok');
    assert.strictEqual(res.repos[0].error, null, 'present and empty is not an error');
    assert.strictEqual(res.repos[1].error, 'not resolved', 'absent is');
  });

  test('a non-zero exit whose stdout has no data is a real failure', () => {
    const res = fetchBoard(ROSTER, {
      exec: fakeGh({}, {
        graphqlError: execError('Command failed', { stdout: '{"errors":[{"message":"Bad credentials"}]}', stderr: '' }),
      }),
    });
    assert.strictEqual(res.ok, false, 'nothing usable came back');
    assert.strictEqual(res.issues.length, 0, 'no issues');
  });
});

describe('tower/board: a spent rate limit says when it lifts', () => {
  /** A fake `gh` answering one raw response, either printed or thrown on stdout. */
  const fakeRaw = (text, { fails = false, calls = [] } = {}) => (cmd, args) => {
    calls.push([cmd, ...args]);
    if (args[0] === '--version') return 'gh version 2.0.0\n';
    if (fails) throw execError('Command failed: gh api graphql', { stdout: text, stderr: '' });
    return text;
  };

  test('the headers are asked for, so the reset time can be read at all', () => {
    const calls = [];
    fetchBoard(ROSTER, { exec: fakeRaw(httpAnswer(200, { 'x-ratelimit-remaining': '4999' }, { data: { r0: { issues: { totalCount: 0, nodes: [] } }, r1: { issues: { totalCount: 0, nodes: [] } } } }), { calls }) });
    const graphql = calls.find((c) => c[1] === 'api');
    assert.ok(graphql.includes('--include'), `the call carries --include, got: ${graphql.join(' ')}`);
  });

  test('a 403 with the budget spent reports the reset time in the local clock', () => {
    const reset = resetIn(18);
    const res = fetchBoard(ROSTER, {
      exec: fakeRaw(httpAnswer(403, {
        'X-RateLimit-Remaining': '0',
        'X-RateLimit-Reset': String(reset),
      }, { message: 'API rate limit exceeded for user ID 7562803.' }), { fails: true }),
    });
    assert.strictEqual(res.ok, false, 'nothing came back');
    assert.strictEqual(res.reason, `GitHub rate limit hit for this token; resets at ${clockAt(reset)} (in 18 min).`, 'the sentence names the limit and when it lifts');
  });

  test('a limit lifting inside the minute says so rather than counting to zero', () => {
    const reset = resetIn(0.5);
    const res = fetchBoard(ROSTER, {
      exec: fakeRaw(httpAnswer(429, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) }, { message: 'Too many requests' }), { fails: true }),
    });
    assert.match(res.reason, /\(in under a minute\)\.$/, `the wait reads as a wait, got: ${res.reason}`);
  });

  test('a normal answer with the header block in front of it still yields the payload', () => {
    const res = fetchBoard(ROSTER, {
      exec: fakeRaw(httpAnswer(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'X-RateLimit-Remaining': '4987',
      }, {
        data: {
          r0: { issues: { totalCount: 1, nodes: [issue(4, { labels: labels('status:inbox') })] } },
          r1: { issues: { totalCount: 0, nodes: [] } },
        },
      })),
    });
    assert.strictEqual(res.ok, true, 'the header block is not mistaken for the body');
    assert.strictEqual(res.issues.length, 1, 'and the issues arrive as they always did');
    assert.strictEqual(res.issues[0].status, 'inbox', 'normalized as usual');
  });

  test('a bad token is still a bad token, headers or not', () => {
    const res = fetchBoard(ROSTER, {
      exec: fakeRaw(httpAnswer(401, {
        'X-RateLimit-Remaining': '4999',
        'X-RateLimit-Reset': String(resetIn(30)),
      }, { message: 'Bad credentials', status: '401' }), { fails: true }),
    });
    assert.strictEqual(res.reason, 'gh not authenticated', 'the auth failure keeps its own reason');
  });

  test('the reading of a limit is pure, and everything else reads as no limit', () => {
    const now = Date.UTC(2026, 7, 28, 3, 0, 0);
    const at = (seconds) => String(Math.floor(now / 1000) + seconds);
    const headers = { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': at(300) };
    assert.match(rateLimitReason(403, headers, now), /\(in 5 min\)\.$/, 'five minutes out reads as five');
    assert.strictEqual(rateLimitReason(500, headers, now), null, 'a server failure is not a limit');
    assert.strictEqual(rateLimitReason(403, { 'x-ratelimit-remaining': '12', 'x-ratelimit-reset': at(300) }, now), null, 'budget left is not a limit');
    assert.strictEqual(rateLimitReason(403, { 'x-ratelimit-remaining': '0' }, now), null, 'and a limit with no reset time has nothing to say');
    assert.notStrictEqual(rateLimitReason(403, { 'x-ratelimit-reset': at(300) }, now, { message: 'API rate limit exceeded' }), null, 'the body says it when the counter did not survive');
    assert.strictEqual(rateLimitReason(200, {}, now, { errors: [{ type: 'RATE_LIMITED', message: 'API rate limit exceeded' }] }), null, 'the GraphQL tell with no reset time still has nothing to say');
    // The wire as observed live: a 200 whose error type is RATE_LIMIT (not the
    // documented RATE_LIMITED), with the budget headers beside it.
    const live = { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(Math.floor((now + 34 * 60000) / 1000)) };
    const seen = rateLimitReason(200, live, now, { errors: [{ type: "RATE_LIMIT", code: "graphql_rate_limit", message: "API rate limit already exceeded for user ID 1." }] });
    assert.ok(seen && seen.includes("(in 34 min)"), `the live RATE_LIMIT shape is read as the limit it is, got ${seen}`);
  });

  test('a secondary limit is measured by what it was told to wait, not the shared reset', () => {
    // Both headers on one answer: `retry-after` is this caller's wait, the
    // reset second is when the shared budget refills, and they disagree.
    const now = Date.UTC(2026, 7, 28, 3, 0, 0);
    const said = rateLimitReason(403, {
      'x-ratelimit-remaining': '0',
      'x-ratelimit-reset': String(Math.floor(now / 1000) + (60 * 60)),
      'retry-after': '120',
    }, now, { message: 'You have exceeded a secondary rate limit' });
    assert.match(said, /\(in 2 min\)\.$/, `the seconds it was handed win, got: ${said}`);
    const spentAlready = rateLimitReason(429, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(now / 1000)) }, now);
    assert.match(spentAlready, /\(now\)\.$/, `a window that has already turned reads as now, got: ${spentAlready}`);
  });

  test('the GraphQL limit arrives as an ordinary 200 and is read as the limit it is', () => {
    // GitHub answers a spent GraphQL budget 200, with the whole of the tell in
    // the error type - the status line says nothing is wrong.
    const reset = resetIn(9);
    const res = fetchBoard(ROSTER, {
      exec: fakeRaw(httpAnswer(200, { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(reset) }, {
        data: null,
        errors: [{ type: 'RATE_LIMITED', message: 'API rate limit exceeded' }],
      })),
    });
    assert.strictEqual(res.ok, false, 'a 200 with nothing in it is still a failed sweep');
    assert.strictEqual(res.reason, `GitHub rate limit hit for this token; resets at ${clockAt(reset)} (in 9 min).`, 'and it says when it lifts rather than "returned no data"');
  });

  test('a bare body with no header block parses exactly as it did before', () => {
    const { status, headers, body } = splitResponse('{"data":{"r0":null}}');
    assert.strictEqual(status, null, 'no status line, no status');
    assert.strictEqual(Object.keys(headers).length, 0, 'no headers');
    assert.strictEqual(body, '{"data":{"r0":null}}', 'and the body is the whole of it');
  });
});
