//
// Tests for the tower dashboard's sidebar.js: the project selector.
// The shared prologue (the lib loader, the DOM double, the fixtures) is ./helpers.js.
//

const assert = require('node:assert/strict');
const { describe, before, test } = require('../../lib/harness');
const { loadLibs, mkState, ROSTER } = require('./helpers');

describe('tower/app: sidebar - the project selector', () => {
  let scope, sidebar;
  before(async () => { ({ scope, sidebar } = await loadLibs()); });

  test('an unread roster fills nothing into the menu', () => {
    assert.strictEqual(sidebar.menuMarkup(mkState({})), '', 'nothing to switch between yet - the theme’s placeholder stays');
    assert.strictEqual(sidebar.sidebarKey(mkState({})), '', 'and the key says so, never undefined');
  });

  test('the menu is ONE row per repo, under the All projects master row', () => {
    const markup = sidebar.menuMarkup(mkState({ repos: ROSTER }));
    assert.ok(markup.includes('data-tower-scope="workkit"') && markup.includes('data-tower-scope="omega"'), 'every slug is a row');
    assert.ok(markup.includes('data-tower-scope=""'), 'and All projects is the empty selection');
    assert.ok(markup.includes('>All projects</button>'), 'named in words');
    assert.match(markup, /data-tower-scope=""[^>]*aria-current="true"/, 'nothing selected marks All as the one in force');
    assert.ok(markup.includes('<button type="button" class="dropdown-item flex-grow-1 active" data-tower-scope=""'), 'in Bootstrap’s own dropdown-item shape');
    // A repo appears once, never again as a checkbox in a second section below.
    assert.strictEqual((markup.match(/<li /g) || []).length, ROSTER.length + 2, 'the roster, the master row and the search box above them, and nothing else');
    assert.strictEqual((markup.match(/>workkit</g) || []).length, 1, 'each repo is named exactly once');
    assert.doesNotMatch(markup, /Filter projects|dropdown-header|dropdown-divider/, 'there is no second section to divide off');
  });

  test('a single project is the marked row, and the boxes are gone with it', () => {
    const markup = sidebar.menuMarkup(mkState({ repos: ROSTER }, 'workkit'));
    assert.match(markup, /class="dropdown-item flex-grow-1 active" data-tower-scope="workkit"/, 'the repo in force is marked');
    assert.doesNotMatch(markup, /flex-grow-1 active" data-tower-scope=""/, 'and All is not');
    assert.ok(!markup.includes('data-tower-scope-slug'), 'one repo is not a subset, so there is nothing to tick');
    assert.ok(!markup.includes('data-tower-scope-all'), 'and no master box either - the whole board is not on screen to narrow');
    assert.strictEqual((markup.match(/<li /g) || []).length, ROSTER.length + 2, 'the rows themselves stay, so All projects is one click back');
    assert.strictEqual((markup.match(/data-tower-favorite="/g) || []).length, ROSTER.length, 'and every row keeps its star - a favorite is not a scope');
  });

  test('a search box sits above every row, once there are rows to narrow (#185)', () => {
    const markup = sidebar.menuMarkup(mkState({ repos: ROSTER }));
    assert.ok(markup.indexOf('data-tower-project-search') < markup.indexOf('data-tower-scope='), 'it is the first thing in the menu, above All projects');
    assert.ok(markup.includes('<input type="search" class="form-control form-control-sm"'), 'a Bootstrap field, sized to the menu it sits in');
    assert.ok(markup.includes('placeholder="Search projects"'), 'named on screen');
    assert.ok(markup.includes('aria-label="Search projects"'), 'and to a screen reader, which has no placeholder to read');
    assert.ok(markup.includes('data-tower-project-filter'), 'its row carries the hook the sheet sticks to the top of the scroll');
    // Filtering is the runtime's, in place: the markup is the same list either
    // way, which is what keeps this module pure.
    assert.doesNotMatch(markup, /d-none/, 'no row is drawn hidden - a filter is display, not markup');
    assert.strictEqual(sidebar.menuMarkup(mkState({ repos: [] })), '', 'a roster with nothing on it draws no box - there is nothing to search');
  });

  test('every repo row carries a star, and the starred ones are drawn first (#186)', () => {
    const none = sidebar.menuMarkup(mkState({ repos: ROSTER }));
    assert.strictEqual((none.match(/data-tower-favorite="/g) || []).length, ROSTER.length, 'one star per repo, and none on the master row');
    assert.match(none, /data-tower-favorite="workkit" aria-pressed="false"/, 'nothing is favorited until something says so');
    assert.match(none, /class="[^"]*text-body-secondary" data-tower-favorite="workkit"/, 'a star that is off is the quiet gray');
    assert.ok(none.includes('<i class="fa-regular fa-star" aria-hidden="true">'), 'drawn hollow, and the glyph is decoration - the button carries the name');
    assert.ok(none.includes('aria-label="Favorite workkit"'), 'which is what the button says it does');

    const kept = sidebar.menuMarkup({ ...mkState({ repos: ROSTER }), favorites: ['omega'] });
    assert.match(kept, /data-tower-favorite="omega" aria-pressed="true"/, 'a favorite says so where a screen reader reads it');
    assert.match(kept, /class="[^"]*text-warning" data-tower-favorite="omega"/, 'and wears the warm colour');
    assert.ok(kept.includes('<i class="fa-solid fa-star" aria-hidden="true">'), 'filled in');
    assert.match(kept, /data-tower-favorite="workkit" aria-pressed="false"/, 'the rest are untouched');
  });

  test('a favorite lifts its row to the top, and roster order holds inside each group', () => {
    const roster = [...ROSTER, { slug: 'dotfiles', path: '/repos/dotfiles' }];
    const rowsOf = (markup) => [...markup.matchAll(/data-tower-scope="([^"]*)"/g)].map((match) => match[1]);
    assert.deepStrictEqual(rowsOf(sidebar.menuMarkup(mkState({ repos: roster }))), ['', 'workkit', 'omega', 'dotfiles'], 'no favorites is the roster as it came, under the master row');
    const kept = sidebar.menuMarkup({ ...mkState({ repos: roster }), favorites: ['dotfiles'] });
    assert.deepStrictEqual(rowsOf(kept), ['', 'dotfiles', 'workkit', 'omega'], 'the star goes first, and the two behind it keep their order');
    const two = sidebar.menuMarkup({ ...mkState({ repos: roster }), favorites: ['dotfiles', 'workkit'] });
    assert.deepStrictEqual(rowsOf(two), ['', 'workkit', 'dotfiles', 'omega'], 'and two favorites are in the roster’s order too, never the order they were starred in');
    assert.ok(two.startsWith('<li class="px-3 pb-2" data-tower-project-filter'), 'the search box is still above all of it');
  });

  test('a box rides every row while the board is the whole one, or a subset of it', () => {
    const all = sidebar.menuMarkup(mkState({ repos: ROSTER }));
    assert.ok(all.includes('data-tower-scope-slug="workkit"') && all.includes('data-tower-scope-slug="omega"'), 'a box per repo');
    assert.ok(all.includes('data-tower-scope-all'), 'and the master box on the row above them');
    assert.strictEqual((all.match(/ checked/g) || []).length, 3, 'every repo is in play, and every box says so - the master with them');
    assert.ok(!all.includes('data-tower-indeterminate'), 'nothing is half-selected when everything is selected');
    assert.ok(all.includes('aria-label="Include workkit"'), 'each box names what ticking it does - the name beside it is a button, not its label');

    const subset = sidebar.menuMarkup(mkState({ repos: [...ROSTER, { slug: 'dotfiles', path: '/repos/dotfiles' }] }, 'workkit,omega'));
    assert.match(subset, /flex-grow-1 active" data-tower-scope=""/, 'All stays the active row - a subset is the whole board, narrowed');
    assert.strictEqual((subset.match(/ checked/g) || []).length, 2, 'exactly the two the URL names');
    assert.match(subset, /data-tower-scope-slug="dotfiles"(?![^>]* checked)/, 'the repo left out is unchecked');
    assert.match(subset, /data-tower-scope-all[^>]* data-tower-indeterminate/, 'and the master row is neither on nor off, which the runtime sets as the property');
  });

  test('the master box says what the boxes under it say, whatever the URL names', () => {
    // A shared `?repo=` can name every repo on the roster - a "subset" that is
    // the whole board. Half-ticking the master there would be a lie about rows
    // that are all ticked.
    const whole = sidebar.menuMarkup(mkState({ repos: ROSTER }, 'workkit,omega'));
    assert.ok(!whole.includes('data-tower-indeterminate'), 'a subset naming every repo leaves nothing out');
    assert.match(whole, /data-tower-scope-all[^>]* checked/, 'so the master is ticked, like every row under it');
    assert.strictEqual((whole.match(/ checked/g) || []).length, 3, 'and the rows are ticked too');

    // The other end: a link naming only repos off this machine's roster. No
    // row is ticked, so the master is neither ticked nor half-ticked.
    const gone = sidebar.menuMarkup(mkState({ repos: ROSTER }, 'gone/away,also/gone'));
    assert.strictEqual((gone.match(/ checked/g) || []).length, 0, 'nothing on the roster is in play');
    assert.ok(!gone.includes('data-tower-indeterminate'), 'and half-ticked would claim something is');
  });

  test('unticking everything is the none state: boxes stay, nothing ticks, nothing is active (#188)', () => {
    const markup = sidebar.menuMarkup(mkState({ repos: ROSTER }, scope.NONE));
    assert.ok(markup.includes('data-tower-scope-slug="workkit"'), 'the boxes stay on screen - the state is the start of a build, never single mode');
    assert.doesNotMatch(markup, / checked/, 'and not one of them is ticked, the master included');
    assert.ok(!markup.includes('data-tower-indeterminate'), 'the master is plainly off, not half');
    assert.doesNotMatch(markup, /aria-current/, 'no row is in force - the board behind the menu is honestly empty');
    const label = sidebar.selectorLabel(mkState({ repos: ROSTER }, scope.NONE));
    assert.strictEqual(label.name, 'No projects', 'the trigger explains the empty board in words, never as a tilde');
    assert.strictEqual(label.env, '2 hidden', 'and counts what the state hides');
    // To every page the tilde is just a selection placing nothing - the state
    // the pages already handle - and `isNone` is the one comparison door.
    assert.strictEqual(scope.inScope(scope.parseRepos(scope.NONE), 'workkit'), false, 'no repo is in scope under it');
    assert.ok(scope.isNone(scope.parseRepos(scope.NONE)), 'the door answers for the parsed selection');
    assert.strictEqual(scope.scopedHref('/board', scope.NONE), '/board?repo=~', 'and the URL carries the tilde itself, never %7E - a query is a thing people copy');
  });

  test('the selector button says which mode is in force', () => {
    const none = sidebar.selectorLabel(mkState({ repos: ROSTER }));
    assert.strictEqual(none.name, 'All projects', 'no selection is the whole board');
    assert.strictEqual(none.initial, 'A', 'and the tile is the name’s first character, upcased');
    assert.ok(none.env.includes('2'), 'the second line counts the roster behind it');

    const one = sidebar.selectorLabel(mkState({ repos: ROSTER }, 'workkit'));
    assert.strictEqual(one.name, 'workkit', 'one repo is named');
    assert.strictEqual(one.initial, 'W', 'and it is its own initial');
    assert.strictEqual(one.env, '1 of 2 repos', 'against the roster it was picked out of');

    const many = sidebar.selectorLabel(mkState({ repos: [...ROSTER, { slug: 'dotfiles', path: '/x' }] }, 'workkit,omega'));
    assert.strictEqual(many.name, '2 of 3 projects', 'a subset says its own arithmetic on the trigger (#168), never All projects');
    assert.strictEqual(many.env, '1 hidden', 'and the line under it says the half the count leaves out');

    const unread = sidebar.selectorLabel(mkState({}));
    assert.strictEqual(unread.name, 'All projects', 'before the roster answers the button is not blank');
    assert.doesNotMatch(unread.env, /\d/, 'and it counts nothing it has not read');

    // A shared link can name a repo off the roster. Every page narrows to
    // nothing then, and the button naming that slug is what explains the empty
    // board; "All projects" there would be a lie.
    const offRoster = sidebar.selectorLabel(mkState({ repos: ROSTER }, 'gone/away'));
    assert.strictEqual(offRoster.name, 'gone/away', 'an off-roster selection is still the selection');
    assert.strictEqual(offRoster.env, '1 of 2 repos', 'counted against the roster it is not on');
  });

  test('a subset never counts against a roster that cannot answer for it', () => {
    // Two ways the raw selection outruns the roster, and neither of them may
    // put a negative number on the button.
    const early = sidebar.selectorLabel(mkState({}, 'workkit,omega'));
    assert.strictEqual(early.name, '2 projects', 'before the roster answers, the count of what was chosen is all there is to say');
    assert.doesNotMatch(early.env, /\d/, 'and the line under it counts nothing it has not read');

    const stale = sidebar.selectorLabel(mkState({ repos: ROSTER }, 'workkit,omega,gone/away'));
    assert.strictEqual(stale.name, '3 projects', 'a link naming more repos than the roster carries is still 3 chosen, never 3 of 2');
    assert.strictEqual(stale.env, 'all 2 repos on the roster', 'with nothing hidden behind it - the board is showing every repo it has');
    for (const label of [early, stale]) assert.ok(!label.env.includes('-') && !label.name.includes('-'), 'and no line goes negative');
  });

  test('the menu is rewritten for the selection and the roster, and for nothing a poll does', () => {
    const CHROME_STATE = mkState({ repos: ROSTER });
    assert.strictEqual(sidebar.sidebarKey({ ...CHROME_STATE, pending: true, stamp: 'a' }), sidebar.sidebarKey({ ...CHROME_STATE, pending: false, stamp: 'b' }), 'a read landing is not a reason to redraw the boxes under the pointer');
    assert.notStrictEqual(sidebar.sidebarKey(CHROME_STATE), sidebar.sidebarKey({ ...CHROME_STATE, selectedRepo: 'omega' }), 'a new selection redraws it');
    const grown = mkState({ repos: [...ROSTER, { slug: 'dotfiles', path: '/repos/dotfiles' }] });
    assert.notStrictEqual(sidebar.sidebarKey(CHROME_STATE), sidebar.sidebarKey(grown), 'and so does a repo joining the roster');
    assert.notStrictEqual(sidebar.sidebarKey(CHROME_STATE), sidebar.sidebarKey({ ...CHROME_STATE, favorites: ['omega'] }), 'a star redraws it too, so the toggle is on screen at the next paint');
    // The case the key's own favorites segment is there for: a star that changes
    // which row is marked without changing the order the rows come in.
    const solo = mkState({ repos: [ROSTER[0]] });
    assert.notStrictEqual(sidebar.sidebarKey(solo), sidebar.sidebarKey({ ...solo, favorites: ['workkit'] }), 'even when the row it marks was already first');
    assert.strictEqual(sidebar.sidebarKey({ ...mkState({}), favorites: ['omega'] }), '', 'and an unread roster is still the empty key, stars or no stars');
  });

  test('a hostile slug is text, in the attribute and in the label', () => {
    const markup = sidebar.menuMarkup(mkState({ repos: [{ slug: '"><img src=x>', path: '/x' }] }));
    assert.ok(!markup.includes('<img'), 'no markup comes through the roster');
    assert.ok(markup.includes('&quot;&gt;&lt;img src=x&gt;'), 'it is drawn as the text it is');
  });
});
