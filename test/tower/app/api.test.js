//
// Tests for the tower dashboard's api.js: the feed adapter, live versus published,
// the board's drop as a payload, and the three modes. Shared prologue: ./helpers.js.
//

const path = require('path');
const { pathToFileURL } = require('url');
const assert = require('node:assert/strict');
const { describe, before, test } = require('../../lib/harness');
const { loadLibs, libs, mkStorage } = require('./helpers');

let format, api, github;
before(async () => { ({ format, api, github } = await loadLibs()); });

describe('tower/app: api - the feed adapter', () => {
  // The one translation the runtime leans on: the tower's four-key result
  // shape into the framework poller's fetcher contract (resolve with the body,
  // throw carrying `.code`).
  test('a good answer resolves with the body, untouched', () => {
    const data = { rows: [1, 2, 3] };
    assert.strictEqual(api.unwrapFeed({ ok: true, data, status: 200, reason: null }), data, 'the body passes through by reference');
  });

  test('a failed answer throws the reason with the status as its code', () => {
    assert.throws(
      () => api.unwrapFeed({ ok: false, data: null, status: 502, reason: '/api/board answered 502' }),
      { message: '/api/board answered 502', code: 502 },
      'the reason is the message, and the status rides as .code',
    );
  });

  test('a transport failure keeps its null status', () => {
    assert.throws(
      () => api.unwrapFeed({ ok: false, data: null, status: null, reason: 'did not answer' }),
      { code: null },
      'no HTTP status means a null code, not 0 or undefined',
    );
  });

  test('the fetcher composes fetchFeed and the unwrap, both ways', async (t) => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => ({ ok: true, status: 200, json: async () => ({ rows: [] }) }));
    assert.deepStrictEqual(await api.feedFetcher('/api/board'), { rows: [] }, 'a 200 with JSON resolves with the body');

    // A body that reports its own failure (`ok: false`) throws with its reason.
    fetch.mock.mockImplementation(async () => ({ ok: true, status: 200, json: async () => ({ ok: false, reason: 'gh is not logged in' }) }));
    await assert.rejects(
      api.feedFetcher('/api/board'),
      { message: 'gh is not logged in', code: 200 },
      'the body\'s own sentence survives the translation, with the HTTP status it arrived under',
    );
  });
});

describe('tower/app: api - live versus published', () => {
  test('an origin is taken from the query first, then the console hatch', () => {
    assert.strictEqual(api.apiOverride('http://tower.example/board?api=http://box:8693/', {}), 'http://box:8693', 'the query wins, trailing slash trimmed');
    assert.strictEqual(api.apiOverride('http://tower.example/board', { TOWER_API: 'http://box:8693' }), 'http://box:8693', 'the console override when there is no query');
    assert.strictEqual(api.apiOverride('http://tower.example/board?api=http://a', { TOWER_API: 'http://b' }), 'http://a', 'the query outranks it');
    assert.strictEqual(api.apiOverride('http://tower.example/board', {}), '', 'and nothing supplied is no origin, never undefined');
    assert.strictEqual(api.apiOverride('http://tower.example/board', { TOWER_API: '' }), '', 'an empty override is no override');
  });

  test('a production build with no origin supplied is published', () => {
    assert.strictEqual(api.decideLive('production', ''), false, 'nothing to read');
  });

  test('an origin supplied to a production build outranks the build', () => {
    assert.strictEqual(api.decideLive('production', 'http://box:8693'), true, '?api= runs it fully live');
  });

  test('a development build is live whatever else is true', () => {
    assert.strictEqual(api.decideLive('development', ''), true, 'the local tower is the default origin');
    assert.strictEqual(api.decideLive('development', 'http://box:8693'), true, 'and an override does not change the mode');
  });

  test('a page with no build snapshot baked into it is published, not live', () => {
    // Anything that is not the word development is published, and a page with
    // no snapshot at all names no environment.
    assert.strictEqual(api.decideLive('', ''), false, 'no environment at all');
    assert.strictEqual(api.decideLive(undefined, ''), false, 'and no key at all');
    assert.strictEqual(api.LIVE, false, 'which is what the module itself decided under the stubs above');
  });

  test('the environment is read off the build snapshot the framework bakes in (#292)', async () => {
    // Omega bakes one snapshot into every page, `window.OMEGA_BUILD_JSON`, and its
    // `config.environment` is the build's verdict. The read happens at import, so
    // each world gets a fresh module instance through a cache-busting query.
    const boot = async (world, tag) => {
      globalThis.location = { href: 'http://localhost:4300/board' };
      globalThis.window = world;
      const fresh = await import(`${pathToFileURL(path.join(libs, 'api.js')).href}?env=${tag}`);
      delete globalThis.location;
      delete globalThis.window;
      return fresh;
    };
    const dev = await boot({ OMEGA_BUILD_JSON: { config: { environment: 'development' } } }, 'dev');
    assert.strictEqual(dev.LIVE, true, 'a dev page has a tower to read');
    const built = await boot({ OMEGA_BUILD_JSON: { config: { environment: 'production' } } }, 'prod');
    assert.strictEqual(built.LIVE, false, 'a production page is a published copy');
    const old = await boot({ Configuration: { environment: 'development' } }, 'old');
    assert.strictEqual(old.LIVE, false, 'and the global the framework no longer writes counts for nothing');
  });

  test('a published page arms no feeds at all - zero doomed requests', () => {
    // The runtime gates on `LIVE`, never on the size of this table: a live page
    // is allowed to declare no feeds, and must not be mistaken for a published
    // one. The table is emptied here as well so that nothing is armed even if a
    // caller reaches it in published mode.
    assert.strictEqual(Object.keys(api.pageFeeds(['repos', 'board'], false)).length, 0, 'nothing for the poller to poll');
    assert.strictEqual(Object.keys(api.pageFeeds([], true)).length, 0, 'and a live page declaring none is empty too - which is why the mode is read from the flag');
  });

  test('a live page arms exactly the feeds it asked for, each with its path', () => {
    const feeds = api.pageFeeds(['repos', 'board'], true);
    assert.deepStrictEqual(Object.keys(feeds), ['repos', 'board'], 'those two');
    assert.strictEqual(feeds.board.path, '/api/board', 'with the API path written here and nowhere else');
    assert.strictEqual(feeds.board.every, 60000, 'and the board\'s slower cadence - a gh sweep is expensive');
  });
});

describe('tower/app: api - the board’s drop, as a payload', () => {
  const CARD = { repo: 'ITW/workkit', number: 48, status: 'specced' };

  test('a drop on another column becomes the endpoint’s four fields', () => {
    assert.deepStrictEqual(api.moveRequest(CARD, 'blocked', true), { repo: 'ITW/workkit', number: 48, from: 'specced', to: 'blocked' }, 'where it came from rides along - the move removes one label and adds the other');
  });

  test('the seven columns that are a status are the only ones a card moves between', () => {
    assert.deepStrictEqual(api.MOVABLE_STATUSES, ['inbox', 'specced', 'building', 'qa', 'complete', 'blocked', 'backlog'], 'the pipeline, from the column list itself');
    assert.strictEqual(api.moveRequest(CARD, '', true), null, 'the absence of a label is not a destination - nothing on the board names it');
    assert.strictEqual(api.moveRequest({ ...CARD, status: null }, 'inbox', true), null, 'and an issue triage has not reached has no label to remove');
    assert.strictEqual(api.moveRequest(CARD, 'shipped', true), null, 'a status the pipeline does not name is not one');
  });

  test('a drop on the column the card is already in is not a move', () => {
    assert.strictEqual(api.moveRequest(CARD, 'specced', true), null, 'nothing to write');
  });

  test('starting work is a drop like any other - specced to building is a payload', () => {
    assert.deepStrictEqual(api.moveRequest(CARD, 'building', true), { repo: 'ITW/workkit', number: 48, from: 'specced', to: 'building' }, 'the flip that puts an issue in flight');
    assert.deepStrictEqual(api.moveRequest({ ...CARD, status: 'building' }, 'blocked', true), { repo: 'ITW/workkit', number: 48, from: 'building', to: 'blocked' }, 'and a card leaves the Building column the same way');
  });

  test('a LOCKED copy produces no move at all - a write needs the token it has not been given', () => {
    assert.strictEqual(api.moveRequest(CARD, 'blocked', false), null, 'the gate is the payload’s, so no page can forget it');
    assert.strictEqual(api.moveRequest(CARD, 'blocked'), null, 'and the default is the module’s own mode, which is locked under these stubs');
    assert.strictEqual(api.WRITABLE, false, 'which is exactly what WRITABLE says');
    assert.ok(!api.LIVE, 'and it is not the tower question - a published copy with a token writes too');
  });

  test('a drop carrying no issue is nothing, never a request with holes in it', () => {
    assert.strictEqual(api.moveRequest(null, 'blocked', true), null, 'a key the paint no longer knows');
  });

  test('the move is POSTed to the status endpoint as JSON - the page names no URL', async (t) => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => ({ ok: true, status: 200, json: async () => ({ ok: true, status: 'blocked' }) }));
    const answer = await api.postIssueStatus(api.moveRequest(CARD, 'blocked', true));
    const [url, options] = fetch.mock.calls[0].arguments;
    assert.strictEqual(url, `${api.API_BASE}/api/issues/status`, 'the one path, written in api.js and nowhere else');
    assert.strictEqual(options.method, 'POST', 'a write');
    assert.strictEqual(JSON.parse(options.body).to, 'blocked', 'carrying the move');
    assert.strictEqual(answer.ok, true, 'and the answer arrives in the tower’s own result shape');
  });

  test('the intake dialog is inert only where it has nothing to write with', () => {
    // A locked copy off this machine needs a token, not a tower, so the notice
    // sends the one viewer who can fix it to the right thing. An unlocked copy
    // files with the token it reads with; on localhost the tower is the answer.
    assert.ok(format.LOCKED_NOTICE.includes('token'), 'the locked sentence asks for the token');
    assert.ok(!format.LOCKED_NOTICE.includes('npm run tower'), 'and does not send a viewer to install a tower');
  });
});

describe('tower/app: api - the three modes', () => {
  test('a tower outranks everything, and the token decides the rest', () => {
    assert.strictEqual(api.decideMode('development', '', false), 'tower', 'a dev build reads the machine’s API');
    assert.strictEqual(api.decideMode('production', 'http://box:8693', false), 'tower', 'and so does any build pointed at one');
    assert.strictEqual(api.decideMode('production', '', true), 'github', 'a published copy with a token reads GitHub itself');
    assert.strictEqual(api.decideMode('production', '', false), 'locked', 'and without one it has nothing to show but the prompt');
    assert.strictEqual(api.MODE, 'locked', 'which is what the module itself decided under the stubs above');
    assert.strictEqual(api.LIVE, false, 'LIVE stays the question of a TOWER - WRITABLE is the flag every write gates on');
  });

  test('a landing carrying setup’s handover boots as a copy holding a token (#230)', async () => {
    // Read off the module rather than `decideMode`: the fragment is banked at
    // import, before the storage the mode reads. A module URL evaluates once per
    // process, so this import carries a cache-busting query.
    const storage = mkStorage();
    const rewrites = [];
    const where = { href: 'https://alice.github.io/workkit/settings#token=gho_FAKE', hash: '#token=gho_FAKE', pathname: '/workkit/settings', search: '' };
    globalThis.location = where;
    globalThis.window = { location: where, history: { replaceState: (state, title, url) => rewrites.push(url) }, localStorage: storage };
    const handed = await import(`${pathToFileURL(path.join(libs, 'api.js')).href}?handover=1`);
    delete globalThis.location;
    delete globalThis.window;

    assert.strictEqual(storage.held[github.TOKEN_KEY], 'gho_FAKE', 'the fragment was banked while the module loaded');
    assert.strictEqual(handed.MODE, 'github', 'so the copy that lands with one boots unlocked rather than locked');
    assert.strictEqual(handed.WRITABLE, true, 'and writes with it, exactly as a typed token does');
    assert.deepStrictEqual(rewrites, ['/workkit/settings'], 'with the fragment stripped off the project-path URL it arrived on');
  });

  test('a published page arms only the feeds GitHub can answer', () => {
    const feeds = api.githubPageFeeds(['repos', 'board', 'sessions', 'health', 'telemetry']);
    assert.deepStrictEqual(Object.keys(feeds), ['repos', 'board'], 'the machine-bound three are simply absent');
    assert.strictEqual(feeds.board.every, 60000, 'and the sweep keeps the board’s cadence - a GraphQL sweep is expensive');
    assert.deepStrictEqual(Object.keys(api.githubPageFeeds(['brief'])), ['brief'], 'the brief is one of the three it can');
  });
});
