//
// Tests for tower/api/lib/brief.js, the daily brief: pure assembly, so the fixtures
// are the other libs' shapes verbatim, and the clock is injected.
//

const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');

const { buildBrief, headlineFor } = require(path.join(__dirname, '..', '..', 'tower', 'api', 'lib', 'brief.js'));

const STAMP = '2026-07-27T16:00:00.000Z';

const issue = (number, over = {}) => ({
  repo: 'owner/repo',
  number,
  title: `issue ${number}`,
  url: `https://github.com/owner/repo/issues/${number}`,
  updatedAt: '2026-07-20T00:00:00Z',
  status: null,
  type: 'enhancement',
  priority: null,
  agentOk: false,
  agentClaimed: false,
  assignees: [],
  ...over,
});

const boardOf = (issues) => ({ ok: true, issues, repos: [] });

const ROSTER = [
  { name: 'workkit', path: '/repos/workkit', slug: 'owner/workkit' },
  { name: 'local-only', path: '/repos/local-only', slug: null },
];

describe('tower/brief: the six sections', () => {
  test('blocked issues are what is waiting on you; every specced issue is ready', () => {
    const board = boardOf([
      issue(1, { status: 'blocked' }),
      issue(2, { status: 'specced' }),
      issue(3, { status: 'specced', assignees: ['alice'] }),
      issue(4, { status: 'inbox' }),
      issue(5, { status: 'backlog' }),
      issue(6, { status: 'qa' }),
    ]);
    const out = buildBrief(board, {}, ROSTER, STAMP);

    assert.strictEqual(out.waiting.length, 1, 'one decision is waiting');
    assert.strictEqual(out.waiting[0].number, 1, 'the blocked one');
    // The status label is the whole answer: a claimed spec is a transient the
    // standards sweep flips to building, not a second in-flight shape.
    assert.deepStrictEqual(out.ready.map((i) => i.number).sort(), [2, 3], 'both specced issues are ready');
    assert.strictEqual(out.inFlight.length, 0, 'nothing carries the label that says work started');
    assert.strictEqual(out.inbox.length, 1, 'the inbox is its own section');
    // qa is built work waiting on the owner: the same kind of fact as `waiting`
    // and the opposite of "somebody is on it".
    assert.deepStrictEqual(out.qa.map((i) => i.number), [6], 'a built item waiting on a check is its own section');
    assert.strictEqual(out.counts.qa, 1, 'and its own count');
    assert.strictEqual(out.counts.backlog, 1, 'backlog is counted but not listed - it is nobody’s morning');
    assert.strictEqual(out.complete.length, 0, 'and nothing has passed its check yet');
    assert.strictEqual(out.generatedAt, STAMP, 'the stamp is the one passed in');
  });

  // The stage above qa: the check passed, so the item waits on the ship and
  // nothing else, and the ship itself reads from this section.
  test('a QA-passed issue is its own section - finished work waiting on the ship', () => {
    const board = boardOf([
      issue(1, { status: 'qa' }),
      issue(2, { status: 'complete' }),
      issue(3, { status: 'complete', priority: 'high' }),
    ]);
    const out = buildBrief(board, {}, ROSTER, STAMP);
    assert.deepStrictEqual(out.complete.map((i) => i.number), [3, 2], 'both, in the urgency order every section uses');
    assert.strictEqual(out.counts.complete, 2, 'and its own count');
    assert.deepStrictEqual(out.qa.map((i) => i.number), [1], 'the item still waiting on its check stays where it is');
    assert.strictEqual(out.ready.length + out.inFlight.length + out.inbox.length, 0, 'and it is in no other section');
    assert.match(out.headline, /2 issues are QA-passed and ready to ship/, `the morning leads with them over the check still to give, got: ${out.headline}`);
  });

  test('a building issue is in flight on its label alone, claimed or not', () => {
    const board = boardOf([
      issue(1, { status: 'building', assignees: ['alice'] }),
      issue(2, { status: 'building' }),
    ]);
    const out = buildBrief(board, {}, ROSTER, STAMP);
    assert.deepStrictEqual(out.inFlight.map((i) => i.number).sort(), [1, 2], 'the label is what says work has started - the assignee only says who holds it');
    assert.strictEqual(out.counts.inFlight, 2, 'and the count the headline reads agrees');
    assert.strictEqual(out.ready.length, 0, 'work already started is never offered as ready');
    assert.match(out.headline, /2 issues are in flight/, `the morning leads with them, got: ${out.headline}`);
  });

  test('a claim of any kind is not a status - the label alone sorts the issue', () => {
    // Neither an assignee nor an agent's claim marker moves an issue out of the
    // ready queue: started work carries `status:building`, which the claim sets
    // and the standards sweep heals to.
    const board = boardOf([
      issue(7, { status: 'specced', agentClaimed: true }),
      issue(8, { status: 'building', agentClaimed: true }),
    ]);
    const out = buildBrief(board, {}, ROSTER, STAMP);
    assert.deepStrictEqual(out.ready.map((i) => i.number), [7], 'the spec is still a spec');
    assert.deepStrictEqual(out.inFlight.map((i) => i.number), [8], 'and only the label says otherwise');
  });

  test('the claim label reaches every list the brief draws a row from', () => {
    // The page draws the claim glyph from agentClaimed, so each row keeps it
    // as the board projected it; an assignee alone is no claim.
    const board = boardOf([
      issue(7, { status: 'specced', agentClaimed: true }),
      issue(8, { status: 'building', agentClaimed: true }),
      issue(9, { status: 'specced', assignees: ['alice'] }),
    ]);
    const out = buildBrief(board, {}, ROSTER, STAMP);
    const ready = Object.fromEntries(out.ready.map((i) => [i.number, i]));
    assert.strictEqual(ready[7].agentClaimed, true, 'a claimed spec in the ready list carries the claim');
    assert.strictEqual(ready[9].agentClaimed, false, 'an assigned one carries none');
    assert.strictEqual(out.inFlight[0].agentClaimed, true, 'and so does a building issue in flight');
    const next = Object.fromEntries(out.nextUp[0].items.map((i) => [i.number, i]));
    assert.strictEqual(next[7].agentClaimed, true, 'the next-up item keeps the claim too');
    assert.strictEqual(next[9].agentClaimed, false, 'and an assigned one keeps none');
  });

  test('high priority leads, then the issue that has waited longest', () => {
    const board = boardOf([
      issue(1, { status: 'specced', updatedAt: '2026-07-26T00:00:00Z' }),
      issue(2, { status: 'specced', updatedAt: '2026-07-01T00:00:00Z' }),
      issue(3, { status: 'specced', priority: 'high', updatedAt: '2026-07-27T00:00:00Z' }),
      issue(4, { status: 'specced', priority: 'low', updatedAt: '2026-06-01T00:00:00Z' }),
    ]);
    const out = buildBrief(board, {}, ROSTER, STAMP);
    assert.deepStrictEqual(out.ready.map((i) => i.number), [3, 2, 1, 4], 'high, then oldest first, low last');
  });
});

describe('tower/brief: what to work on next', () => {
  test('blocked leads, then specced by priority - three per repo, no more', () => {
    const board = boardOf([
      issue(1, { status: 'specced', priority: 'high' }),
      issue(2, { status: 'specced' }),
      issue(3, { status: 'blocked' }),
      issue(4, { status: 'specced', priority: 'low' }),
      issue(5, { status: 'blocked', priority: 'high' }),
    ]);
    const out = buildBrief(board, {}, ROSTER, STAMP);
    assert.strictEqual(out.nextUp.length, 1, 'one repo has actionable work');
    assert.strictEqual(out.nextUp[0].repo, 'owner/repo', 'named by the slug the sweep carried');
    assert.deepStrictEqual(out.nextUp[0].items.map((i) => i.number), [5, 3, 1], 'the decisions first, highest priority leading, then the top spec');
    assert.strictEqual(out.nextUp[0].items[0].status, 'blocked', 'each item says which it is');
    assert.strictEqual(out.nextUp[0].items[0].priority, 'high', 'and how urgent');
    assert.ok(out.nextUp[0].items[0].url.includes('/issues/5'), 'and links to itself');
  });

  test('every repo gets its own short list, in the order its leading item ranks', () => {
    const board = boardOf([
      issue(1, { repo: 'owner/second', status: 'specced' }),
      issue(2, { repo: 'owner/first', status: 'blocked' }),
      issue(3, { repo: 'owner/second', status: 'specced', priority: 'high' }),
    ]);
    const out = buildBrief(board, {}, ROSTER, STAMP);
    assert.deepStrictEqual(out.nextUp.map((r) => r.repo), ['owner/first', 'owner/second'], 'the repo holding a decision comes first');
    assert.deepStrictEqual(out.nextUp[1].items.map((i) => i.number), [3, 1], 'and each list is ranked on its own');
  });

  // A qa item is a check the owner gives, the work parked in the tree until then.
  // It ranks under the decisions, since one nobody makes stops everything
  // downstream, and above the specs, since nothing else finishes meanwhile.
  test('a check waiting on the owner ranks under the decisions and above the specs', () => {
    const board = boardOf([
      issue(1, { status: 'specced', priority: 'high' }),
      issue(2, { status: 'qa' }),
      issue(3, { status: 'blocked' }),
    ]);
    const out = buildBrief(board, {}, ROSTER, STAMP);
    assert.deepStrictEqual(out.nextUp[0].items.map((i) => i.number), [3, 2, 1], 'the decision, then the check, then the spec - even with the spec priority:high');
    assert.strictEqual(out.nextUp[0].items[1].status, 'qa', 'and the check says which it is');
  });

  // A complete item is one act from released (the ship), so it ranks under the
  // decisions, which nothing moves without, and above the check not yet given.
  test('a QA-passed item ranks under the decisions and above the check still to give', () => {
    const board = boardOf([
      issue(1, { status: 'specced', priority: 'high' }),
      issue(2, { status: 'qa' }),
      issue(3, { status: 'blocked' }),
      issue(4, { status: 'complete' }),
    ]);
    const out = buildBrief(board, {}, ROSTER, STAMP);
    assert.deepStrictEqual(out.nextUp[0].items.map((i) => i.number), [3, 4, 2], 'the decision, then the ship, then the check - and the spec is off the end of the three');
    assert.strictEqual(out.nextUp[0].items[1].status, 'complete', 'and the ready-to-ship item says which it is');
  });

  test('a repo with nothing actionable is left out, never listed empty', () => {
    const board = boardOf([
      issue(1, { status: 'building' }),
      issue(2, { status: 'inbox' }),
      issue(3, { status: 'backlog' }),
    ]);
    const out = buildBrief(board, {}, ROSTER, STAMP);
    assert.strictEqual(out.nextUp.length, 0, 'work in flight is already somebody’s, and an inbox item is not a decision');
  });
});

describe('tower/brief: what a morning waits on', () => {
  // A dependency is advisory: it changes no label, but it changes the order a
  // morning reads a repo in, and the item says what it waits for. Only a blocker
  // the open-board sweep can see counts; an edge outside it is left to the graph.

  const blockedByOf = (...keys) => ({
    blockedBy: keys.map((key) => ({ repo: key.split('#')[0], number: Number(key.split('#')[1]) })),
  });

  test('an issue waiting on an open one orders after everything unblocked in its repo', () => {
    const board = boardOf([
      issue(1, { status: 'blocked', priority: 'high', ...blockedByOf('owner/repo#9') }),
      issue(2, { status: 'specced' }),
      issue(9, { status: 'building' }),
    ]);
    const out = buildBrief(board, {}, ROSTER, STAMP);
    assert.deepStrictEqual(out.nextUp[0].items.map((i) => i.number), [2, 1], 'the decision would have led, but nothing can move it until #9 does');
    assert.deepStrictEqual(out.nextUp[0].items[1].waitsOn, ['owner/repo#9'], 'and it says what it waits for');
    assert.strictEqual(out.nextUp[0].items[0].waitsOn.length, 0, 'an unblocked item waits on nothing, never undefined');
  });

  test('a blocker is matched on the repo and the number together, never the number alone', () => {
    const board = boardOf([
      issue(1, { status: 'specced', ...blockedByOf('owner/other#9') }),
      issue(2, { status: 'specced', ...blockedByOf('owner/elsewhere#9') }),
      issue(9, { repo: 'owner/other', status: 'building' }),
    ]);
    const out = buildBrief(board, {}, ROSTER, STAMP);
    const items = out.nextUp.find((entry) => entry.repo === 'owner/repo').items;
    assert.deepStrictEqual(items.map((i) => i.number), [2, 1], 'the one whose blocker is really open is demoted');
    assert.deepStrictEqual(items[1].waitsOn, ['owner/other#9'], 'named across repos, the way the board keys an issue');
    assert.strictEqual(items[0].waitsOn.length, 0, 'and owner/elsewhere#9 is a different issue from owner/other#9');
  });

  test('a blocker spelled in another case still counts - repo names are case-insensitive', () => {
    const board = boardOf([
      issue(1, { status: 'blocked', ...blockedByOf('OWNER/Repo#9') }),
      issue(2, { status: 'specced' }),
      issue(9, { status: 'building' }),
    ]);
    const out = buildBrief(board, {}, ROSTER, STAMP);
    assert.deepStrictEqual(out.nextUp[0].items.map((i) => i.number), [2, 1], 'the hand-typed spelling is the same issue');
    assert.deepStrictEqual(out.nextUp[0].items[1].waitsOn, ['owner/repo#9'], 'and waitsOn answers in the sweep’s spelling, not the hand-typed one');
  });

  test('an edge pointing outside the sweep neither demotes nor is listed', () => {
    // A closed issue and a repo this token cannot read look identical from
    // here, so the edge says nothing rather than something invented.
    const board = boardOf([
      issue(1, { status: 'specced', ...blockedByOf('omegajs-dev/omega#144') }),
      issue(2, { status: 'specced' }),
    ]);
    const out = buildBrief(board, {}, ROSTER, STAMP);
    assert.deepStrictEqual(out.nextUp[0].items.map((i) => i.number), [1, 2], 'the order the board gave them');
    assert.strictEqual(out.nextUp[0].items[0].waitsOn.length, 0, 'and nothing is claimed about an unknown edge');
  });

  test('the three a repo offers are the three that can move - a waiting item gives up its place', () => {
    const board = boardOf([
      issue(1, { status: 'blocked', ...blockedByOf('owner/repo#9') }),
      issue(2, { status: 'specced' }),
      issue(3, { status: 'specced' }),
      issue(4, { status: 'specced' }),
      issue(9, { status: 'building' }),
    ]);
    const out = buildBrief(board, {}, ROSTER, STAMP);
    assert.deepStrictEqual(out.nextUp[0].items.map((i) => i.number), [2, 3, 4], 'the cap is applied after the ordering, so the item held back is the blocked one');
  });
});

describe('tower/brief: warnings', () => {
  test('a repo with work on the table is named by slug and sorted by weight', () => {
    const health = {
      '/repos/workkit': { unpushed: 1, uncommitted: 2, unreleasedEntries: 3, lastTag: 'v1.0.0', error: null },
      '/repos/local-only': { unpushed: 0, uncommitted: 0, unreleasedEntries: 9, lastTag: null, error: null },
    };
    const out = buildBrief(boardOf([]), health, ROSTER, STAMP);
    assert.strictEqual(out.warnings.length, 2, 'both repos have something sitting');
    assert.strictEqual(out.warnings[0].repo, 'local-only', 'the heaviest leads (9 beats 6)');
    assert.strictEqual(out.warnings[1].repo, 'owner/workkit', 'and a repo with a slug is named by it');
    assert.strictEqual(out.warnings[1].unreleased, 3, 'the CHANGELOG entries carry through');
  });

  test('a clean repo and an unreadable one both stay out of the warnings', () => {
    const health = {
      '/repos/workkit': { unpushed: 0, uncommitted: 0, unreleasedEntries: 0, lastTag: 'v1.0.0', error: null },
      '/repos/local-only': { unpushed: null, uncommitted: null, unreleasedEntries: 0, lastTag: null, error: 'not a git repo' },
    };
    const out = buildBrief(boardOf([]), health, ROSTER, STAMP);
    assert.strictEqual(out.warnings.length, 0, 'nothing to say is better than something to ignore');
  });
});

describe('tower/brief: what the sweep counted, per repo', () => {
  // The payload carries the sweep's per-repo counts and the day's roster-wide
  // closed total: the morning's stats line is composed from it, and a chart
  // drawn a month later reads that line.

  test('the closed count is summed across the roster, and each repo keeps its own', () => {
    const board = {
      ok: true,
      issues: [issue(1, { status: 'blocked' })],
      repos: [
        { slug: 'owner/workkit', count: 1, totalCount: 1, truncated: false, closedDay: 3, error: null },
        { slug: 'owner/other', count: 0, totalCount: 0, truncated: false, closedDay: 2, error: null },
      ],
    };
    const out = buildBrief(board, {}, ROSTER, STAMP);
    assert.strictEqual(out.closedDay, 5, 'three and two closed yesterday');
    assert.strictEqual(out.repoCounts.length, 2, 'one entry per repo the sweep answered for');
    assert.strictEqual(out.repoCounts[0].slug, 'owner/workkit', 'named by slug, the way the stats line keys them');
    assert.strictEqual(out.repoCounts[0].closedDay, 3, 'each repo keeps its own count');
  });

  test('a repo the sweep could not read contributes no counts at all', () => {
    // A one-morning token hiccup on one repo must not publish that repo as
    // "0 open" - the stats line is the only store, so the false zero would be
    // a permanent dip in its series. The unread repo is absent instead.
    const board = {
      ok: true,
      issues: [],
      repos: [
        { slug: 'owner/workkit', count: 2, totalCount: 2, truncated: false, closedDay: 3, error: null },
        { slug: 'owner/unread', count: 0, totalCount: 0, truncated: false, closedDay: 0, error: 'Could not resolve to a Repository' },
      ],
    };
    const out = buildBrief(board, {}, ROSTER, STAMP);
    assert.strictEqual(out.repoCounts.length, 1, 'only the repo the sweep answered for');
    assert.strictEqual(out.repoCounts[0].slug, 'owner/workkit', 'the readable one');
    assert.strictEqual(out.closedDay, 3, 'and the sum is over what was actually read');
  });

  test('a repo over the page cap is still that many issues open', () => {
    const board = {
      ok: true,
      issues: [],
      repos: [{ slug: 'owner/workkit', count: 100, totalCount: 137, truncated: true, closedDay: 0, error: null }],
    };
    assert.strictEqual(buildBrief(board, {}, ROSTER, STAMP).repoCounts[0].open, 137, 'the open count is the totalCount - a series that dipped at the cap would be a lie about the day');
  });

  test('a sweep that carries no counts at all reads as zero, never undefined', () => {
    const out = buildBrief(boardOf([]), {}, ROSTER, STAMP);
    assert.strictEqual(out.closedDay, 0, 'nothing closed');
    assert.strictEqual(out.repoCounts.length, 0, 'and no repo entries to draw');
    const older = buildBrief({ ok: true, issues: [], repos: [{ slug: 'owner/workkit', count: 2 }] }, {}, ROSTER, STAMP);
    assert.strictEqual(older.repoCounts[0].open, 2, 'a repo entry without a totalCount falls back to what it returned');
    assert.strictEqual(older.repoCounts[0].closedDay, 0, 'and one without a closed count closed nothing');
  });
});

describe('tower/brief: the headline and the failed sweep', () => {
  test('the headline names the most consequential fact, in order', () => {
    assert.match(headlineFor({ waiting: 2, complete: 1, qa: 4, inFlight: 5, ready: 3, inbox: 1 }), /waiting on a decision/, 'a decision leads');
    assert.match(headlineFor({ waiting: 0, complete: 1, qa: 4, inFlight: 5, ready: 3, inbox: 1 }), /QA-passed and ready to ship/, 'then work that is finished and simply not out (#196)');
    assert.match(headlineFor({ waiting: 0, complete: 0, qa: 4, inFlight: 5, ready: 3, inbox: 1 }), /waiting on your check/, 'then the checks the owner owes');
    assert.match(headlineFor({ waiting: 0, inFlight: 1, ready: 3, inbox: 1 }), /in flight/, 'then what is running');
    assert.strictEqual(headlineFor({ waiting: 0, inFlight: 0, ready: 3, inbox: 1 }), 'Nothing is blocked: 3 issues are specced and waiting on your go.', 'then the specs waiting on the go');
    assert.match(headlineFor({ waiting: 0, inFlight: 0, ready: 0, inbox: 4 }), /inbox/, 'then the inbox');
    assert.match(headlineFor({ waiting: 0, inFlight: 0, ready: 0, inbox: 0 }), /empty/, 'and an empty board says so');
  });

  test('one issue reads as singular, two as plural', () => {
    assert.match(headlineFor({ waiting: 1 }), /1 issue is waiting/, 'singular');
    assert.match(headlineFor({ waiting: 2 }), /2 issues are waiting/, 'plural');
    assert.strictEqual(headlineFor({ waiting: 0, inFlight: 0, ready: 1, inbox: 1 }), 'Nothing is blocked: 1 issue is specced and waiting on your go.', 'one spec waiting on the go');
  });

  test('a failed sweep is reported as a failure, never as a quiet morning', () => {
    const out = buildBrief({ ok: false, reason: 'gh is not authenticated', issues: [] }, {}, ROSTER, STAMP);
    assert.strictEqual(out.ok, false, 'the brief is not ok');
    assert.strictEqual(out.reason, 'gh is not authenticated', 'and says why');
    assert.strictEqual(out.counts.open, 0, 'with no invented work');
  });

  test('missing arguments degrade to an empty brief rather than throwing', () => {
    const out = buildBrief(null, null, null, STAMP);
    assert.strictEqual(out.ok, false, 'no board is not an ok brief');
    assert.strictEqual(out.waiting.length, 0, 'nothing waiting');
    assert.strictEqual(out.warnings.length, 0, 'nothing on the table');
    assert.ok(typeof out.headline === 'string' && out.headline.length > 0, 'and still a sentence to print');
  });
});
