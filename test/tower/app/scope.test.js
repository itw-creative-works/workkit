//
// Tests for the tower dashboard's scope.js: the repo selection in the URL.
// The shared prologue (the lib loader, the DOM double, the fixtures) is ./helpers.js.
//

const assert = require('node:assert/strict');
const { describe, before, test } = require('../../lib/harness');
const { loadLibs } = require('./helpers');

describe('tower/app: scope - the selection in the URL', () => {
  let scope;
  before(async () => { ({ scope } = await loadLibs()); });

  test('a `?repo=` value parses to the set of slugs it names', () => {
    assert.strictEqual(scope.parseRepos('').length, 0, 'nothing selected is every repo');
    assert.strictEqual(scope.parseRepos(null).length, 0, 'and so is an absent parameter');
    assert.deepStrictEqual(scope.parseRepos('workkit'), ['workkit'], 'one slug is one slug');
    assert.deepStrictEqual(scope.parseRepos('workkit,omega'), ['workkit', 'omega'], 'a comma list is the subset, in the order it names it');
    assert.deepStrictEqual(scope.parseRepos(' workkit , omega '), ['workkit', 'omega'], 'whitespace around a slug is not part of it');
    assert.deepStrictEqual(scope.parseRepos('workkit,,omega,workkit'), ['workkit', 'omega'], 'blanks drop and a repeat counts once');
    assert.deepStrictEqual(scope.parseRepos('ITW/workkit,Omega/omega'), ['ITW/workkit', 'Omega/omega'], 'an owner/name slug survives whole');
  });

  test('a set of slugs formats back to the value it was parsed from', () => {
    assert.strictEqual(scope.formatRepos([]), '', 'every repo is written as no parameter at all');
    assert.strictEqual(scope.formatRepos(['workkit']), 'workkit', 'one slug');
    assert.strictEqual(scope.formatRepos(['workkit', 'omega']), 'workkit,omega', 'and a subset is comma-separated');
    assert.strictEqual(scope.formatRepos(scope.parseRepos('workkit,omega')), 'workkit,omega', 'the round trip is the identity');
    assert.strictEqual(scope.formatRepos([' workkit ', 'workkit']), 'workkit', 'and the same cleaning applies on the way out');
  });

  test('the predicate takes a SET - one slug, several, or none at all', () => {
    assert.ok(scope.inScope([], 'workkit') && scope.inScope([], 'anything'), 'no selection leaves every repo in play');
    assert.ok(scope.inScope(['workkit'], 'workkit'), 'one slug is that repo');
    assert.ok(!scope.inScope(['workkit'], 'omega'), 'and only that repo');
    const two = scope.parseRepos('workkit,omega');
    assert.ok(scope.inScope(two, 'workkit') && scope.inScope(two, 'omega'), 'a subset keeps every member');
    assert.ok(!scope.inScope(two, 'dotfiles'), 'and nothing else');
  });

  test('the runtime reads its selection through the same parse', () => {
    assert.strictEqual(scope.selectedSlugs({ selectedRepo: 'workkit,omega' }).length, 2, 'the raw query value is what state carries');
    assert.strictEqual(scope.selectedSlugs({ selectedRepo: '' }).length, 0, 'empty is every repo');
    assert.strictEqual(scope.selectedSlugs({}).length, 0, 'and so is a state with no selection on it yet');
    assert.strictEqual(scope.selectedSlugs(null).length, 0, 'null never throws');
  });

  test('a nav link carries the selection, and only the tower’s own pages are rewritten', () => {
    assert.strictEqual(scope.scopedHref('/board', 'workkit'), '/board?repo=workkit', 'the value is set');
    assert.strictEqual(scope.scopedHref('/board?repo=omega', 'workkit'), '/board?repo=workkit', 'a link already carrying one is rewritten, not appended to');
    assert.strictEqual(scope.scopedHref('/board?repo=omega', ''), '/board', 'and an empty selection takes the parameter off');
    assert.strictEqual(scope.scopedHref('/', 'workkit,omega'), '/?repo=workkit,omega', 'a subset stays readable - the comma is not escaped');
    assert.strictEqual(scope.scopedHref('/board?api=http://127.0.0.1:8693', 'workkit'), '/board?api=http%3A%2F%2F127.0.0.1%3A8693&repo=workkit', 'another parameter is kept');
    assert.strictEqual(scope.scopedHref(scope.scopedHref('/board', 'workkit'), 'workkit'), '/board?repo=workkit', 'rewriting twice writes the same link');
    for (const href of ['/', '/board', '/crew', '/usage', '/health', '/brief', '/board/', '/board.html', '/board?repo=omega']) {
      assert.ok(scope.isScopedPath(href), `${href} is a tower page`);
    }
    for (const href of ['/dashboard/account', '/pricing', 'https://github.com/ITW-Creative-Works/workkit', '#']) {
      assert.ok(!scope.isScopedPath(href), `${href} is left alone`);
    }
    // The selector menu's placeholder: a hash-only href goes nowhere by design,
    // and rewriting it would turn "stay here" into a navigation to Overview.
    assert.ok(!scope.isScopedPath('#anything'), 'a fragment is never a page');
  });

  /** A page built for a prefixed site: the stamp the build writes on `<html>`. */
  const stamped = (prefix) => ({ documentElement: { dataset: prefix === null ? {} : { omegaPathPrefix: prefix } } });

  /** Run under a simulated document (and page path), whatever the body does. */
  const served = (document, pathname, body) => {
    const realDocument = globalThis.document;
    const realLocation = globalThis.location;
    globalThis.document = document;
    globalThis.location = { pathname };
    try {
      body();
    } finally {
      if (realDocument === undefined) delete globalThis.document;
      else globalThis.document = realDocument;
      if (realLocation === undefined) delete globalThis.location;
      else globalThis.location = realLocation;
    }
  };

  test('a copy served under a path prefix keeps every URL the runtime builds inside it', () => {
    // The published copy answers at `<owner>.github.io/<name>/`, and the build
    // rewrites only the HTML it emits, so a URL this app assembles is its own to
    // get right. The mount is the build's stamp on `<html>`, so the simulation
    // is that stamp and nothing else.
    served(stamped('/workkit'), '/workkit/board', () => {
      assert.strictEqual(scope.basePath(), '/workkit', 'the prefix is the build’s stamp, read back off the document');
      assert.strictEqual(scope.sitePath('/settings'), '/workkit/settings', 'and applying it is what every runtime URL goes through');
      assert.strictEqual(scope.settingsHref('omega'), '/workkit/settings?repo=omega', 'the page the runtime navigates to by itself stays on the site, scope and all');
      assert.strictEqual(scope.settingsHref(''), '/workkit/settings', 'with or without a selection on it');
      assert.strictEqual(scope.scopedHref('/workkit/board', 'omega'), '/workkit/board?repo=omega', 'a nav link the build already prefixed is left where it is');
      assert.strictEqual(scope.scopedHref('/board', 'omega'), '/workkit/board?repo=omega', 'and one it did not is put under the prefix rather than off the site');
      assert.strictEqual(scope.scopedHref('/workkit/', 'omega'), '/workkit/?repo=omega', 'the brand lockup points at the prefixed Overview, never at the domain root');
      assert.strictEqual(scope.pathOf('/workkit/board'), '/board', 'page identity is the path with the prefix taken off');
      assert.strictEqual(scope.pathOf('/workkit/'), '/', 'and the prefix on its own is the Overview');
      assert.ok(scope.isScopedPath('/workkit/board') && scope.isScopedPath('/workkit/settings'), 'so a prefixed nav link is still one of the tower’s own pages');
      assert.ok(!scope.isScopedPath('/workkit/pricing'), 'and a prefixed link that is not is still left alone');
    });
    // The stamp is written only when there is a prefix, so every absence says
    // the same thing whatever the page path looks like. A copy opened at
    // `/index.html` is where a path-shaped guess goes wrong.
    served(stamped(null), '/index.html', () => {
      assert.strictEqual(scope.basePath(), '', 'no stamp is no prefix, whatever the address bar says');
      assert.strictEqual(scope.sitePath('/settings'), '/settings', 'so nothing a root-served copy builds is moved');
      assert.strictEqual(scope.scopedHref('/board', 'omega'), '/board?repo=omega', 'and its nav links are the links they always were');
      assert.ok(scope.isScopedPath('/board'), 'page identity is untouched too');
    });
    served(stamped('/'), '/board', () => {
      assert.strictEqual(scope.basePath(), '', 'a stamp naming the domain root is no prefix either');
    });
    assert.strictEqual(scope.basePath(), '', 'and a runtime with no document at all is at the root - never a crash');
  });
});
