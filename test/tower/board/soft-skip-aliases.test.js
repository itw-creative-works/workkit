//
// Tests for tower/api/lib/board.js: the soft skip (gh missing, a lapsed token, a
// failed call, an empty roster) and the one aliased call. Prologue: ./helpers.js.
//

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { execError } = require('../../lib/gh');
const {
  fetchBoard, buildBoardQuery, PAGE_SIZE, BODY_LIMIT, LAST_COMMENT_LIMIT, issue, fakeGh, ROSTER,
} = require('./helpers');

describe('tower/board: the soft skip', () => {
  test('gh missing returns the skip shape, never throws', () => {
    const res = fetchBoard(ROSTER, { exec: fakeGh({}, { versionFails: true }) });
    assert.strictEqual(res.ok, false, 'not ok');
    assert.strictEqual(res.reason, 'gh is not on this machine', 'the reason names it');
    assert.strictEqual(res.issues.length, 0, 'no issues');
  });

  test('a lapsed token is judged from the sweep itself - no auth round trip per refresh', () => {
    const calls = [];
    const res = fetchBoard(ROSTER, {
      exec: fakeGh({}, {
        calls,
        // The real shape of a bad token: gh prints the API's JSON to stdout and
        // nothing useful to stderr, so the reason is judged from that stream.
        graphqlError: execError('Command failed: gh api graphql -f query=...', {
          stdout: '{"message":"Bad credentials","documentation_url":"https://docs.github.com/graphql","status":"401"}\n',
          stderr: '',
        }),
      }),
    });
    assert.strictEqual(res.ok, false, 'not ok');
    assert.strictEqual(res.reason, 'gh not authenticated', 'the auth-shaped failure is recognized');
    assert.strictEqual(calls.filter((c) => c[1] === 'auth').length, 0, 'gh auth status is never called');
  });

  test('a graphql failure with no payload is reported, not thrown', () => {
    const res = fetchBoard(ROSTER, {
      exec: fakeGh({}, { graphqlError: execError('HTTP 502', { stderr: 'gateway' }) }),
    });
    assert.strictEqual(res.ok, false, 'not ok');
    assert.match(res.reason, /502/, 'the underlying message survives');
    assert.strictEqual(res.issues.length, 0, 'no issues');
  });

  test('a roster with no slugs never calls graphql', () => {
    const calls = [];
    const res = fetchBoard([{ name: 'local', path: '/x/local', slug: null }], { exec: fakeGh({}, { calls }) });
    assert.strictEqual(res.ok, true, 'ok - nothing to ask');
    assert.strictEqual(res.issues.length, 0, 'no issues');
    assert.strictEqual(calls.filter((c) => c[1] === 'api').length, 0, 'no graphql call');
  });
});

describe('tower/board: one call, per-repo aliases', () => {
  test('the query aliases every repo and asks for totalCount', () => {
    const q = buildBoardQuery(['ITW-Creative-Works/workkit', 'alice/.dotfiles']);
    assert.ok(q.includes('r0: repository(owner: "ITW-Creative-Works", name: "workkit")'), 'r0 alias');
    assert.ok(q.includes('r1: repository(owner: "alice", name: ".dotfiles")'), 'r1 alias');
    assert.ok(q.includes('totalCount'), 'truncation is answerable');
    assert.ok(q.includes(`first: ${PAGE_SIZE}`), 'the page cap is in the query');
    // The dashboard's issue dialog reads these off the sweep - there is no
    // second request behind a click.
    assert.ok(q.includes('body'), 'the body the dialog renders');
    assert.ok(q.includes('createdAt'), 'when it was filed');
    assert.ok(q.includes('comments(last: 1) { totalCount nodes { body } }'), 'how much conversation is waiting, and the newest word of it - a blocked issue’s open question (#196)');
  });

  test('the query asks whether another page follows, and carries a cursor when one does', () => {
    const first = buildBoardQuery(['ITW-Creative-Works/workkit']);
    assert.ok(first.includes('pageInfo { hasNextPage endCursor }'), 'the sweep can tell whether it reached the end (#194)');
    assert.ok(!first.includes('after:'), 'the first page starts where the connection does');
    const next = buildBoardQuery(['ITW-Creative-Works/workkit'], ['CUR1']);
    assert.ok(next.includes(`first: ${PAGE_SIZE}, after: "CUR1"`), 'and the page after it says where to resume');
  });

  test('an issue carries what the dialog shows, with a long body cut and reported', () => {
    const long = 'x'.repeat(BODY_LIMIT + 500);
    const res = fetchBoard([ROSTER[0]], {
      exec: fakeGh({
        data: {
          r0: {
            issues: {
              totalCount: 2,
              nodes: [
                issue(17, { body: '## Spec\n\nnone', createdAt: '2026-07-01T00:00:00Z', comments: { totalCount: 3 } }),
                issue(18, { body: long }),
              ],
            },
          },
        },
      }),
    });
    const [a, b] = res.issues;
    assert.strictEqual(a.body, '## Spec\n\nnone', 'the body arrives as it was written');
    assert.strictEqual(a.bodyTruncated, false, 'and whole');
    assert.strictEqual(a.createdAt, '2026-07-01T00:00:00Z', 'the filing date');
    assert.strictEqual(a.comments, 3, 'the comment count');
    assert.strictEqual(b.body.length, BODY_LIMIT, 'a body longer than the cap is cut to it');
    assert.strictEqual(b.bodyTruncated, true, 'and says so, so the dialog can point at GitHub');
    assert.strictEqual(b.comments, 0, 'an issue with no comment count reads as none');
  });

  // A blocked issue's open question is a comment on it (the spec's convention),
  // so the sweep carries the newest one. The cut is stated on both sides of the
  // limit: a question half-drawn with nothing to say so is worse than none.
  test('an issue carries its newest comment as one line, cut where a card ends', () => {
    const comments = (...bodies) => ({ totalCount: bodies.length, nodes: bodies.map((body) => ({ body })) });
    const res = fetchBoard([ROSTER[0]], {
      exec: fakeGh({
        data: {
          r0: {
            issues: {
              totalCount: 4,
              nodes: [
                issue(17, { comments: comments('Which of the two?\n\nSay the word.') }),
                issue(18, { comments: comments('x'.repeat(LAST_COMMENT_LIMIT)) }),
                issue(19, { comments: comments('y'.repeat(LAST_COMMENT_LIMIT + 1)) }),
                issue(20, {}),
              ],
            },
          },
        },
      }),
    });
    const [a, b, c, d] = res.issues;
    assert.strictEqual(a.lastComment, 'Which of the two? Say the word.', 'the comment as one line - the markdown’s own breaks are folded here, not in every surface that draws it');
    assert.strictEqual(b.lastComment.length, LAST_COMMENT_LIMIT, 'a comment exactly at the limit arrives whole');
    assert.ok(!b.lastComment.endsWith('…'), 'and says nothing about a cut that did not happen');
    assert.strictEqual(c.lastComment.length, LAST_COMMENT_LIMIT + 1, 'one past it is cut to the limit');
    assert.ok(c.lastComment.endsWith('…'), 'and says so, rather than stopping mid-word in silence');
    assert.strictEqual(d.lastComment, '', 'an issue nobody has commented on carries the empty string, never a missing field');
  });

  test('two repos come back as one flat, normalized issue list', () => {
    const calls = [];
    const res = fetchBoard(ROSTER, {
      exec: fakeGh({
        data: {
          r0: { issues: { totalCount: 2, nodes: [issue(17), issue(18)] } },
          r1: { issues: { totalCount: 1, nodes: [issue(22)] } },
        },
      }, { calls }),
    });
    assert.strictEqual(res.ok, true, 'ok');
    assert.strictEqual(res.issues.length, 3, 'all three issues');
    assert.deepStrictEqual(res.issues.map((i) => `${i.repo}#${i.number}`), ['ITW-Creative-Works/workkit#17', 'ITW-Creative-Works/workkit#18', 'alice/.dotfiles#22'], 'each issue carries its repo slug');
    assert.strictEqual(calls.filter((c) => c[1] === 'api').length, 1, 'ONE graphql call for the whole roster');
  });
});
