//
// Tests for the tower dashboard's github.js: the token this browser holds.
// The shared prologue (the lib loader, the DOM double, the fixtures) is ./helpers.js.
//

const assert = require('node:assert/strict');
const { describe, before, test } = require('../../lib/harness');
const { loadLibs, mkStorage } = require('./helpers');

describe('tower/app: github - the token this browser holds', () => {
  let github;
  before(async () => { ({ github } = await loadLibs()); });

  test('the token is read, written and forgotten in one place - localStorage, and nowhere else', () => {
    const storage = mkStorage();
    assert.strictEqual(github.readToken(storage), '', 'a fresh browser holds none');
    github.writeToken(storage, '  fake-token-for-tests  ');
    assert.strictEqual(storage.held[github.TOKEN_KEY], 'fake-token-for-tests', 'stored trimmed, under the one key');
    assert.strictEqual(github.readToken(storage), 'fake-token-for-tests', 'and read back');
    github.clearToken(storage);
    assert.strictEqual(github.readToken(storage), '', 'forgetting it leaves nothing behind');
    assert.strictEqual(Object.keys(storage.held).length, 0, 'not even the key');
  });

  test('a browser that refuses storage is a viewer with no token, never a broken page', () => {
    const storage = mkStorage({}, true);
    assert.strictEqual(github.readToken(storage), '', 'the read is answered, not thrown');
    assert.strictEqual(github.writeToken(storage, 'fake-token-for-tests'), 'fake-token-for-tests', 'and the write says what it tried to store');
    assert.strictEqual(github.readToken(undefined), '', 'no storage object at all is the same answer');
  });

  test('a browser that throws on the storage property itself still loads the page', () => {
    // The access throws, not the read: a browser blocking all site data throws
    // on `window.localStorage`, and api.js touches it at module load, so an
    // unguarded access takes the whole bundle down rather than costing a token.
    const hostile = {};
    Object.defineProperty(hostile, 'localStorage', {
      get() { throw new Error('storage is disabled'); },
    });
    assert.strictEqual(github.safeStorage(hostile), null, 'the access is answered, not thrown');
    assert.strictEqual(github.readToken(github.safeStorage(hostile)), '', 'and the viewer simply holds no token');
    assert.strictEqual(github.safeStorage({}), null, 'a global with no storage at all is the same answer');
    assert.strictEqual(github.safeStorage(undefined), null, 'and so is no global');
  });

  test('an empty value is a clear, not a stored blank', () => {
    const storage = mkStorage({ [github.TOKEN_KEY]: 'fake-token-for-tests' });
    assert.strictEqual(github.writeToken(storage, '   '), '', 'whitespace is nothing');
    assert.strictEqual(github.readToken(storage), '', 'and the old one is gone rather than left in place');
  });

  // The page a handover lands on, as `takeTokenFromHash` sees it: the fragment,
  // the two parts the clean URL behind it is made of, and the rewrite it strips
  // with - every url `replaceState` was asked for is kept.
  const mkLanding = (hash, search = '', initial = {}, refuse = false) => {
    const rewrites = [];
    return {
      rewrites,
      location: { hash, pathname: '/settings', search },
      history: { replaceState: (state, title, url) => rewrites.push(url) },
      localStorage: mkStorage(initial, refuse),
    };
  };

  test('the handover setup opens the page with is stored, and the fragment stripped behind it (#230)', () => {
    const landing = mkLanding('#token=gho_FAKE', '?repo=a,b');
    assert.strictEqual(github.takeTokenFromHash(landing), 'gho_FAKE', 'the fragment is where setup put the token');
    assert.strictEqual(landing.localStorage.held[github.TOKEN_KEY], 'gho_FAKE', 'stored under the one key a typed token goes under');
    assert.strictEqual(landing.rewrites.length, 1, 'and the address bar is rewritten exactly once');
    assert.strictEqual(landing.rewrites[0], '/settings?repo=a,b', 'to the path and the query alone - the fragment is gone, the selection survives');

    // Setup never sends one of these: `handoverToken` refuses a token outside
    // `[A-Za-z0-9_-]` rather than escaping it (workflow/workkit/token.js). The
    // decode is the guard on this side of that contract.
    const encoded = mkLanding('#token=gho_a%2Fb');
    assert.strictEqual(github.takeTokenFromHash(encoded), 'gho_a/b', 'an encoded value is decoded on the way in: setup refuses a token that would need escaping rather than sending one, so the decode is this side\'s own guard');
    assert.strictEqual(encoded.rewrites[0], '/settings', 'and a page with no query is stripped to its path');
  });

  test('every other fragment is left exactly as it is', () => {
    for (const hash of ['', '#something-else', '#token=', '#token=%E0%A4%A']) {
      const landing = mkLanding(hash, '?repo=a', { [github.TOKEN_KEY]: 'fake-token-for-tests' });
      assert.strictEqual(github.takeTokenFromHash(landing), '', `${hash || '(no fragment)'} carries no handover`);
      assert.strictEqual(github.readToken(landing.localStorage), 'fake-token-for-tests', 'so what this browser already holds is untouched');
      assert.strictEqual(landing.rewrites.length, 0, 'and nothing is rewritten');
    }
    assert.strictEqual(github.takeTokenFromHash({}), '', 'a global with no location at all is the same answer');
    assert.strictEqual(github.takeTokenFromHash(undefined), '', 'and so is no global');

    // Nothing to strip with is nothing taken: a token stored off a fragment that
    // stays in the address bar is the leak the strip exists to close.
    const noHistory = { location: { hash: '#token=gho_FAKE', pathname: '/settings', search: '' }, localStorage: mkStorage() };
    assert.strictEqual(github.takeTokenFromHash(noHistory), '', 'a page with no history to rewrite takes nothing from the fragment');
    assert.strictEqual(Object.keys(noHistory.localStorage.held).length, 0, 'and stores nothing it could not strip');
  });

  test('a browser that refuses storage reads the handover without breaking the boot', () => {
    const landing = mkLanding('#token=gho_FAKE', '', {}, true);
    assert.strictEqual(github.takeTokenFromHash(landing), 'gho_FAKE', 'the return says what the fragment CARRIED, not what the storage kept: writeToken swallows the refusal, so such a copy stays locked while the boot goes on');
    assert.strictEqual(landing.rewrites.length, 1, 'and the fragment is stripped either way - a token has no business in an address bar');
  });
});
