//
// Tests for tower/api/lib/board.js: the day's closed count per repo and what an
// issue waits on (native edges plus `Depends on:`). Prologue: ./helpers.js.
//

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { fetchBoard, buildBoardQuery, CLOSED_PAGE, issue, fakeGh, ROSTER } = require('./helpers');

describe('tower/board: what the day closed', () => {
  // The sweep carries a count of the issues closed in the last 24 hours per
  // repo, never the issues themselves. The clock is stated: a window judged at
  // whatever moment the suite runs is one no fixture can sit either side of.
  const NOW = Date.parse('2026-07-29T11:00:00Z');
  const closedAt = (...stamps) => ({ nodes: stamps.map((stamp) => ({ closedAt: stamp })) });

  test('the query asks each repo for its recently closed issues, and only their stamps', () => {
    const q = buildBoardQuery(['ITW-Creative-Works/workkit']);
    assert.ok(q.includes('closed: issues(states: CLOSED'), 'an aliased second field');
    assert.ok(q.includes(`first: ${CLOSED_PAGE}`), 'with its own page size');
    assert.match(q, /closed: issues\([^)]*\) \{\n\s*nodes \{ closedAt \}/, `and it selects nothing but closedAt: ${q}`);
  });

  test('a repo reports how many issues it closed in the last day', () => {
    const res = fetchBoard([ROSTER[0]], {
      now: NOW,
      exec: fakeGh({
        data: {
          r0: {
            issues: { totalCount: 1, nodes: [issue(17)] },
            // Three hours ago, 23h59 ago, 24h01 ago, tomorrow, and a stamp
            // that is not one.
            closed: closedAt('2026-07-29T08:00:00Z', '2026-07-28T11:01:00Z', '2026-07-28T10:59:00Z', '2026-07-30T09:00:00Z', null),
          },
        },
      }),
    });
    assert.strictEqual(res.repos[0].closedDay, 2, 'the two inside the window, and neither edge case');
  });

  test('a closed issue never enters the board', () => {
    const res = fetchBoard([ROSTER[0]], {
      now: NOW,
      exec: fakeGh({
        data: { r0: { issues: { totalCount: 1, nodes: [issue(17)] }, closed: closedAt('2026-07-29T08:00:00Z') } },
      }),
    });
    assert.strictEqual(res.issues.length, 1, 'the issue list is the OPEN board, exactly as before');
    assert.strictEqual(res.issues[0].number, 17, 'and it is the open issue');
  });

  test('a repo that answered nothing closed nothing', () => {
    const res = fetchBoard(ROSTER, {
      now: NOW,
      exec: fakeGh({ data: { r0: { issues: { totalCount: 0, nodes: [] } }, r1: null } }),
    });
    assert.strictEqual(res.repos[0].closedDay, 0, 'a repo with no closed field reads as zero, never undefined');
    assert.strictEqual(res.repos[1].closedDay, 0, 'and so does one that did not resolve at all');
  });
});

describe('tower/board: what an issue waits on', () => {
  // The sweep carries GitHub's own dependency edges, merged with the inline
  // `Depends on:` line the cross-org case is written as. Advisory only: nothing
  // here touches a label; the edges order a morning and badge a card.
  const blockedBy = (...edges) => ({
    nodes: edges.map(([number, state, repo]) => ({
      number,
      state,
      repository: repo === null ? null : { nameWithOwner: repo || 'ITW-Creative-Works/workkit' },
    })),
  });

  const waits = (res, i = 0) => res.issues[i].blockedBy.map((b) => `${b.repo}#${b.number}`);

  const swept = (node) => fetchBoard([ROSTER[0]], {
    exec: fakeGh({ data: { r0: { issues: { totalCount: 1, nodes: [node] } } } }),
  });

  test('the query asks what each issue is blocked by, and for the blocker’s state', () => {
    const q = buildBoardQuery(['ITW-Creative-Works/workkit']);
    assert.ok(q.includes('blockedBy(first: 20) { nodes { number state repository { nameWithOwner } } }'), `the dependency edges ride the one sweep, state and all: ${q}`);
  });

  test('an open edge is a blocker; a closed one is satisfied and never surfaces', () => {
    const res = swept(issue(17, {
      blockedBy: blockedBy([4, 'OPEN'], [5, 'CLOSED'], [9, 'OPEN', 'alice/.dotfiles']),
    }));
    assert.deepStrictEqual(waits(res), ['ITW-Creative-Works/workkit#4', 'alice/.dotfiles#9'], 'both open edges, each carrying the repo it lives in - a cross-repo blocker is not #9 here');
    assert.ok(!waits(res).some((key) => key.endsWith('#5')), 'a dependency on a closed issue is satisfied');
  });

  test('an inline Depends on: line is merged with the native edges, and a repeat is one edge', () => {
    const res = swept(issue(17, {
      blockedBy: blockedBy([4, 'OPEN']),
      body: 'The graph half waits on the framework.\n\nDepends on: omegajs-dev/omega#144, ITW-Creative-Works/workkit#4\n',
    }));
    assert.deepStrictEqual(waits(res), ['ITW-Creative-Works/workkit#4', 'omegajs-dev/omega#144'], 'the native edge leads and the cross-org line adds the one GitHub would not hold');
    assert.strictEqual(res.issues[0].blockedBy.length, 2, 'the edge written both ways is counted once');
  });

  test('a bare #n on that line means this repo, and anything malformed on it is ignored', () => {
    const res = swept(issue(17, {
      body: 'Depends on: #7 and owner#3 and o/r#x\n\nAlso mentions #99 in a paragraph that is not the line.\n',
    }));
    assert.deepStrictEqual(waits(res), ['ITW-Creative-Works/workkit#7'], 'the bare reference is this repo’s, the shapeless ones are nothing, and #99 is prose');
  });

  test('a Depends on: line under markdown list or bold markers still reads (#103)', () => {
    const res = swept(issue(17, {
      body: '- Depends on: omegajs-dev/omega#144\n\n**Depends on:** #6\n\n**Depends on**: #7\n',
    }));
    assert.deepStrictEqual(waits(res), ['omegajs-dev/omega#144', 'ITW-Creative-Works/workkit#6', 'ITW-Creative-Works/workkit#7'], 'issue bodies are markdown - a bullet or bold around the label is the same line');
  });

  test('an issue depending on nothing carries an empty list, never a missing field', () => {
    const res = swept(issue(17, { body: 'no dependencies here' }));
    assert.strictEqual(Array.isArray(res.issues[0].blockedBy), true, 'the shape is always there');
    assert.strictEqual(res.issues[0].blockedBy.length, 0, 'and it is empty');
  });
});
