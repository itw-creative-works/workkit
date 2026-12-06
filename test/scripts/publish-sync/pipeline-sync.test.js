// Tests for workflow/publish.js: the sync ahead of the build (the published page
// is the app’s, an npm-pinned tree keeps its manifests, the refresh is committed),
// end to end with an `npm` shim and a stub `omega`. The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { cleanup, mkPublishWorld, publish, fromPages } = require('./helpers');

describe('workflow/publish: the sync ahead of the build', () => {
  test('the clone is refreshed before it is built: the published page is the app’s', () => {
    const world = mkPublishWorld();
    const { code, out, err } = publish(world);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    const pages = fromPages(world);
    assert.ok(pages, 'the site published');
    assert.strictEqual(fs.readFileSync(path.join(pages, 'index.html'), 'utf8'), '<html>the current board</html>\n', 'what Pages serves is what the checkout ships, not what the seed left');
    assert.match(out, /sync/, `and the run says it synced, got: ${out}`);
    cleanup(world.root);
  });

  test('an npm-pinned tree syncs with its manifests untouched and builds', () => {
    const world = mkPublishWorld({ registryPin: '0.54.1' });
    const { code, out, err } = publish(world);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    const main = path.join(world.root, 'main-check');
    spawnSync('git', ['clone', '-q', world.bare, main], { encoding: 'utf8' });
    const touched = spawnSync('git', ['-C', main, 'log', '--format=%s', '--', 'package.json', 'targets/web/package.json'],
      { encoding: 'utf8' }).stdout.trim();
    assert.strictEqual(touched, 'chore(home): seed the tower project', 'no commit past the seed touched a manifest');
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(main, 'package.json'), 'utf8')).devDependencies['@omega.js/manager'], '0.54.1', 'the root pin is the npm version');
    const pages = fromPages(world);
    assert.ok(pages, `and the build ran and published, got: ${out}${err}`);
    assert.strictEqual(fs.readFileSync(path.join(pages, 'index.html'), 'utf8'), '<html>the current board</html>\n', 'from the synced app');
    cleanup(world.root);
  });

  test('the refreshed project is committed to the home repo’s default branch', () => {
    const world = mkPublishWorld();
    publish(world);
    const main = path.join(world.root, 'main-check');
    spawnSync('git', ['clone', '-q', world.bare, main], { encoding: 'utf8' });
    assert.strictEqual(fs.readFileSync(path.join(main, 'targets', 'web', 'src', 'index.html'), 'utf8'), '<html>the current board</html>\n', 'main carries the project it just built');
    cleanup(world.root);
  });
});
