//
// Tests for the tower dashboard's state.js: what a feed said, what the repo
// selection leaves in play, the issue behind a dragged card. Prologue: ./helpers.js.
//

const assert = require('node:assert/strict');
const { describe, before, test } = require('../../lib/harness');
const { loadLibs, mkState, failed, ROSTER } = require('./helpers');

let format, state, modal;
before(async () => { ({ format, state, modal } = await loadLibs()); });

describe('tower/app: state - what a feed said', () => {
  test('a feed that has not answered yet reads as empty, not as an error', () => {
    const empty = { feeds: {}, selectedRepo: '' };
    assert.strictEqual(state.feed(empty, 'repos'), null, 'no result yet');
    assert.strictEqual(state.repos(empty).length, 0, 'no roster');
    assert.strictEqual(state.board(empty), null, 'no board');
    assert.strictEqual(state.sessions(empty).length, 0, 'no crew');
    assert.strictEqual(Object.keys(state.health(empty)).length, 0, 'no readings');
    assert.strictEqual(state.brief(empty), null, 'and no brief');
  });

  test('the brief payload has one reader, and three pages take it from there', () => {
    // The Overview's charts, the Brief itself and the Health page's stale-brief
    // row all want the same feed's data; it is read here rather than copied into
    // each page module.
    const answered = mkState({ brief: { counts: { open: 3 } } });
    assert.strictEqual(state.brief(answered).counts.open, 3, 'a feed that answered hands back its payload');
    assert.strictEqual(state.brief({ feeds: { brief: failed('connection refused') }, selectedRepo: '' }), null, 'and a read that failed is null, never a payload with nothing in it');
  });

  test('a feed that failed reads as empty too - a page draws its own reason', () => {
    const broken = { feeds: { repos: failed('connection refused'), board: failed('connection refused') }, selectedRepo: '' };
    assert.strictEqual(state.repos(broken).length, 0, 'no roster from a failed read');
    assert.strictEqual(state.board(broken), null, 'and no board');
    assert.strictEqual(state.feed(broken, 'repos').reason, 'connection refused', 'while the reason survives for the page to show');
  });

  test('a local-only slot is a designed state, not an unavailable feed', () => {
    // The chrome's chip counts every feed that is not `ok` (the poller's stale
    // rule), so a published copy's machine-bound slot is `ok` and marked, never
    // failed, and the panels draw from the marker.
    const slot = state.localOnlySlot();
    assert.strictEqual(slot.ok, true, 'nothing failed - this copy simply is not that machine');
    assert.strictEqual(slot.localOnly, true, 'and the marker says which of the two it is');
    assert.strictEqual(slot.reason, format.LOCAL_ONLY_NOTICE, 'carrying the one sentence, from its one home');
    const published = { feeds: { board: { ok: true, data: {} }, sessions: slot, health: slot }, selectedRepo: '' };
    assert.ok(state.localOnly(published, 'sessions') && state.localOnly(published, 'health'), 'both machine-bound slots read as local-only');
    assert.strictEqual(state.localOnly(published, 'board'), false, 'a feed that really answered does not');
    assert.strictEqual(state.localOnly({ feeds: {}, selectedRepo: '' }, 'sessions'), false, 'and neither does one that has not answered yet');
    assert.strictEqual(state.sessions(published).length, 0, 'the accessors still hand back nothing to draw');
    assert.strictEqual(Object.keys(state.health(published)).length, 0, 'from either of them');
  });
});

describe('tower/app: state - the repo selection', () => {
  test('with nothing selected every repo, issue and session is in play', () => {
    const all = mkState({
      repos: ROSTER,
      board: { issues: [{ repo: 'workkit', number: 1 }, { repo: 'omega', number: 2 }] },
      sessions: [{ cwd: '/repos/ITW/workkit' }, { cwd: '/somewhere/else' }],
    });
    assert.strictEqual(state.reposFor(all).length, 2, 'both repos');
    assert.strictEqual(state.issuesFor(all).length, 2, 'both issues');
    assert.strictEqual(state.sessionsFor(all).length, 2, 'both sessions, wherever they are');
  });

  test('a selected repo narrows the roster and the issues to it', () => {
    const one = mkState({
      repos: ROSTER,
      board: { issues: [{ repo: 'workkit', number: 1 }, { repo: 'omega', number: 2 }] },
    }, 'workkit');
    assert.strictEqual(state.reposFor(one).length, 1, 'one repo');
    assert.strictEqual(state.issuesFor(one)[0].repo, 'workkit', 'and only its issues');
  });

  test('a comma list narrows to the SUBSET it names, not to nothing', () => {
    // `?repo=` is a list, and any predicate still comparing it as one slug
    // matches no repo at all and empties the page.
    const roster = [...ROSTER, { slug: 'dotfiles', path: '/repos/dotfiles', name: 'dotfiles' }];
    const two = mkState({
      repos: roster,
      board: { issues: [{ repo: 'workkit', number: 1 }, { repo: 'omega', number: 2 }, { repo: 'dotfiles', number: 3 }] },
      sessions: [{ cwd: '/repos/ITW/workkit' }, { cwd: '/repos/Omega/omega/packages/web' }, { cwd: '/repos/dotfiles' }],
    }, 'workkit,omega');
    assert.deepStrictEqual(state.reposFor(two).map((repo) => repo.slug), ['workkit', 'omega'], 'the two repos named');
    assert.deepStrictEqual(state.issuesFor(two).map((issue) => issue.number), [1, 2], 'their issues, and not the third repo’s');
    assert.strictEqual(state.sessionsFor(two).length, 2, 'and the sessions under either of them');
    assert.ok(state.inSelectedRepo(two, '/repos/Omega/omega'), 'a cwd in the second repo of the list is in scope');
    assert.ok(!state.inSelectedRepo(two, '/repos/dotfiles'), 'and one outside the list is not');
  });

  test('a session is placed by its cwd - the defect the Crew page shipped with', () => {
    const one = mkState({ repos: ROSTER }, 'workkit');
    assert.ok(state.inSelectedRepo(one, '/repos/ITW/workkit'), 'the repo root itself');
    assert.ok(state.inSelectedRepo(one, '/repos/ITW/workkit/tower/api'), 'and anything under it');
    assert.ok(!state.inSelectedRepo(one, '/repos/Omega/omega'), 'another repo is out');
    // The prefix test has to respect the separator, or a sibling directory whose
    // name merely starts with the repo's would read as inside it.
    assert.ok(!state.inSelectedRepo(one, '/repos/ITW/workkit-scratch'), 'a lookalike sibling is out too');
    assert.ok(!state.inSelectedRepo(one, ''), 'and a session with no cwd cannot be placed here');
  });

  test('a selection naming a repo the roster does not carry places nothing', () => {
    const gone = mkState({ repos: ROSTER, sessions: [{ cwd: '/repos/ITW/workkit' }] }, 'deleted-repo');
    assert.strictEqual(state.sessionsFor(gone).length, 0, 'no session belongs to a repo that is not there');
  });

  test('sessionsFor narrows the live crew by the same rule', () => {
    const one = mkState({
      repos: ROSTER,
      sessions: [
        { session: 'a', cwd: '/repos/ITW/workkit' },
        { session: 'b', cwd: '/repos/ITW/workkit/tower' },
        { session: 'c', cwd: '/repos/Omega/omega' },
      ],
    }, 'workkit');
    assert.deepStrictEqual(state.sessionsFor(one).map((s) => s.session), ['a', 'b'], 'the two in the repo, in order');
  });
});

describe('tower/app: state - the issue behind a dragged card', () => {
  /** A board feed as a poll writes it: a new object graph every time. */
  const mkBoardState = () => mkState({
    board: {
      issues: [
        { repo: 'ITW/workkit', number: 48, status: 'specced' },
        { repo: 'Omega/omega', number: 7, status: 'inbox' },
      ],
    },
  });

  test('a key finds the issue the board is holding, and a stranger finds nothing', () => {
    const live = mkBoardState();
    assert.strictEqual(state.issueByKey(live, 'ITW/workkit#48').number, 48, 'the one the card named');
    assert.strictEqual(state.issueByKey(live, 'Omega/omega#7').status, 'inbox', 'and the other repo\'s, by the same key');
    assert.strictEqual(state.issueByKey(live, 'ITW/workkit#999'), null, 'a key nothing answers to is null, never undefined');
    assert.strictEqual(state.issueByKey(mkState({}), 'ITW/workkit#48'), null, 'and a board that has not answered has no issues to find');
  });

  test('the key it looks up is the one a card carries - one spelling, three readers', () => {
    const live = mkBoardState();
    const [issue] = state.issuesFor(live);
    assert.strictEqual(format.issueKey(issue), 'ITW/workkit#48', 'the attribute value');
    assert.ok(modal.issueTrigger(issue).includes(`data-issue="${format.issueKey(issue)}"`), 'is what the trigger writes');
    assert.strictEqual(state.issueByKey(live, format.issueKey(issue)), issue, 'and what the drop resolves back to the same object');
  });

  test('the answer is the LIVE object - the regression a quiet poll used to cause', () => {
    // A drop resolves against the live graph, not a map built at the last paint:
    // a quiet poll repaints nothing, so a paint-time map holds objects nothing
    // draws from, and the optimistic move would mutate a detached one.
    const live = mkBoardState();
    const atPaint = state.issueByKey(live, 'ITW/workkit#48');

    // A quiet poll: same values, brand new objects, exactly as JSON.parse leaves them.
    live.feeds.board = { ok: true, data: JSON.parse(JSON.stringify(state.board(live))) };

    const atDrop = state.issueByKey(live, 'ITW/workkit#48');
    assert.notStrictEqual(atDrop, atPaint, 'the poll replaced the object, which is the whole problem');
    atDrop.status = 'blocked';
    assert.strictEqual(state.issuesFor(live).find((issue) => issue.number === 48).status, 'blocked', 'moving what the DROP resolved moves what the next paint draws');
    assert.strictEqual(atPaint.status, 'specced', 'while the paint-time object is the detached one, and mutating it would have drawn nothing');
  });

  test('the optimistic move and its revert are one round trip on the live graph', () => {
    const live = mkBoardState();
    const issue = state.issueByKey(live, 'ITW/workkit#48');
    const from = issue.status;

    // Forward: what the Board does before the write goes out.
    issue.status = 'blocked';
    assert.strictEqual(state.issueByKey(live, 'ITW/workkit#48').status, 'blocked', 'the card is in the new column at once');

    // Back: what it does when the write answers with a reason.
    issue.status = from;
    assert.strictEqual(state.issueByKey(live, 'ITW/workkit#48').status, 'specced', 'and back where it came from, not left in a state nothing agreed to');
  });

  test('the no-status alert is drawn from the SCOPED issues, so a repo out of scope neither shows nor counts', () => {
    // The alert is markup from values (format.js) and the narrowing is
    // state.js's, so what the page contributes is handing one to the other -
    // which is exactly what an out-of-scope unlabelled issue leaking onto the
    // board would break.
    const scoped = mkState({
      repos: ROSTER,
      board: {
        issues: [
          { repo: 'workkit', number: 1, title: 'In scope, no label', url: 'https://gh/workkit/1' },
          { repo: 'omega', number: 2, title: 'Out of scope, no label', url: 'https://gh/omega/2' },
        ],
      },
    }, 'workkit');
    const markup = format.noStatusAlert(state.issuesFor(scoped), false);
    assert.ok(markup.includes('1 issue carries no status label'), 'only the one in scope is counted');
    assert.ok(markup.includes('https://gh/workkit/1'), 'and it is the one linked');
    assert.ok(!markup.includes('https://gh/omega/2'), 'the other repo’s is not on this board at all');
  });
});
