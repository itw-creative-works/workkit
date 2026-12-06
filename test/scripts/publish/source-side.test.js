// Tests for workflow/publish.js: the source side (an edit to the project
// pushed to main, a source push that does not land, and --quiet).
// The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { stubToolJs } = require('../../lib/platform');
const { cleanup, mkWorld, publish, fromPages, onMain } = require('./helpers');

describe('workflow/publish: the source side', () => {
  test('an edit to the project itself is committed and pushed to main', () => {
    const world = mkWorld();
    fs.writeFileSync(world.source, '# the tower, edited\n');
    const { code, out } = publish(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    const main = onMain(world);
    assert.match(fs.readFileSync(path.join(main, 'README.md'), 'utf8'), /edited/, 'the source change travelled with the publish');
    cleanup(world.root);
  });

  test('a source push that does not land still publishes the site, and is the exit code', () => {
    const world = mkWorld();
    // A remote that refuses every ref but the published branch: the source
    // push cannot land, the pages push can.
    stubToolJs(path.join(world.bare, 'hooks'), 'pre-receive', [
      "const refs = require('fs').readFileSync(0, 'utf8').split('\\n').filter(Boolean).map((line) => line.split(' ')[2]);",
      "process.exitCode = refs.every((ref) => ref === 'refs/heads/gh-pages') ? 0 : 1;",
    ].join('\n'));
    fs.writeFileSync(world.source, '# the tower, edited\n');
    const { code, out, err } = publish(world);
    assert.strictEqual(code, 1, `the failed push surfaces as the exit code: ${out}${err}`);
    assert.match(out + err, /could not push main/, `the failure is said out loud, got: ${out}${err}`);
    const pages = fromPages(world);
    assert.ok(pages, 'the site still published');
    assert.ok(fs.existsSync(path.join(pages, 'index.html')), 'and carries the build');
    cleanup(world.root);
  });

  test('--quiet says nothing when there is nothing to report', () => {
    const world = mkWorld({ home: false });
    const { code, out } = publish(world, ['--quiet']);
    assert.strictEqual(code, 0, 'exit 0');
    assert.strictEqual(out, '', `the daily job's log stays clean, got: ${out}`);
    cleanup(world.root);
  });
});
