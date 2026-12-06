//
// Tests for the tower dashboard's favorites.js: the projects pinned to the top.
// The shared prologue (the lib loader, the DOM double, the fixtures) is ./helpers.js.
//

const assert = require('node:assert/strict');
const { describe, before, test } = require('../../lib/harness');
const { loadLibs, mkStorage } = require('./helpers');

describe('tower/app: favorites - the projects pinned to the top', () => {
  let favorites, github;
  before(async () => { ({ favorites, github } = await loadLibs()); });

  test('a favorite is stored under one key, as a list of slugs', () => {
    const storage = mkStorage();
    assert.strictEqual(favorites.FAVORITES_KEY, 'tower.favorites', 'the one key, named where both halves read it');
    assert.strictEqual(favorites.readFavorites(storage).length, 0, 'a fresh browser has starred nothing');
    assert.deepStrictEqual(favorites.toggleFavorite(storage, 'ITW/workkit'), ['ITW/workkit'], 'the toggle answers with the list as it now stands');
    assert.strictEqual(storage.held[favorites.FAVORITES_KEY], '["ITW/workkit"]', 'stored as JSON, so nothing else has to parse a format of its own');
    assert.deepStrictEqual(favorites.readFavorites(storage), ['ITW/workkit'], 'and read back');
    assert.deepStrictEqual(favorites.toggleFavorite(storage, 'Omega/omega'), ['ITW/workkit', 'Omega/omega'], 'a second star joins the first, in the order they were kept');
    assert.deepStrictEqual(favorites.toggleFavorite(storage, 'ITW/workkit'), ['Omega/omega'], 'and the same star again takes it off');
    assert.strictEqual(storage.held[favorites.FAVORITES_KEY], '["Omega/omega"]', 'which is what is left in storage');
  });

  test('anything that is not a list of slugs is read as no favorites at all', () => {
    // The key is hand-editable and outlives whatever version of the tower wrote
    // it, and it is read on the first paint of every page - so junk costs the
    // stars, never the page.
    for (const junk of ['{not json', '{"workkit":true}', '"workkit"', '42', 'null', '']) {
      assert.strictEqual(favorites.readFavorites(mkStorage({ [favorites.FAVORITES_KEY]: junk })).length, 0, `${junk || '(empty)'} is no favorites`);
    }
    const mixed = mkStorage({ [favorites.FAVORITES_KEY]: '["workkit", 7, null, {"a":1}, "", "omega"]' });
    assert.deepStrictEqual(favorites.readFavorites(mixed), ['workkit', 'omega'], 'a list with rubbish in it keeps the slugs and drops the rest');
  });

  test('a browser that blocks site data has no favorites, and is never thrown at', () => {
    // The access itself is what throws (github/token.js), so the runtime hands over
    // null and this has to answer for it: a viewer who cannot store a star sees
    // none, and the menu keeps the order it had rather than pinning a project
    // until the next reload.
    const blocked = github.safeStorage((() => {
      const hostile = {};
      Object.defineProperty(hostile, 'localStorage', { get() { throw new Error('storage is disabled'); } });
      return hostile;
    })());
    assert.strictEqual(blocked, null, 'the guard answers null rather than a storage');
    assert.strictEqual(favorites.readFavorites(blocked).length, 0, 'so the list is empty');
    assert.strictEqual(favorites.toggleFavorite(blocked, 'workkit').length, 0, 'and the toggle is a no-op that says so');
    const refusing = mkStorage({}, true);
    assert.strictEqual(favorites.readFavorites(refusing).length, 0, 'a storage that throws on the read is the same answer');
    assert.strictEqual(favorites.toggleFavorite(refusing, 'workkit').length, 0, 'and one that throws on the write keeps the list it had');
  });
});
