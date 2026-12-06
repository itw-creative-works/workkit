// Tests for workflow/publish.js: the mint after any change (at the brand root,
// on a clone never minted, and a failed or empty mint aborting the build until a
// mint succeeds), end to end with an `npm` shim and a stub `omega`.
// The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { samePath } = require('../../lib/platform');
const { eqArgv, fmtCalls } = require('../../lib/argv-log');
const { omegaStub } = require('../publish/helpers');
const { cleanup, mkPublishWorld, publish, fromPages } = require('./helpers');

describe('workflow/publish: the mint after any change', () => {
  test('a sync that changed something mints the brand assets, at the brand root', () => {
    const world = mkPublishWorld();
    publish(world);
    const mints = world.mints();
    assert.strictEqual(mints.length, 1, `one mint: ${fmtCalls(mints)}`);
    // The stand-in records its own cwd, native on Windows.
    const [cwd, ...argv] = mints[0];
    assert.strictEqual(samePath(cwd, world.tower, process.platform) && eqArgv(argv, ['manage', '--service=assets']), true, `the assets service, run at the clone’s brand root, got: ${fmtCalls(mints)}`);
    cleanup(world.root);
  });

  test('a clone that has never minted mints even when the sync changed nothing', () => {
    const world = mkPublishWorld();
    publish(world);
    // Everything is current now, and the first run left the minted tree.
    const { code, out, err } = publish(world);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(world.mints().length, 1, 'the second run has nothing to mint for');

    fs.rmSync(path.join(world.tower, '.omega'), { recursive: true, force: true });
    publish(world);
    assert.strictEqual(world.mints().length, 2, 'a clone with no minted assets mints anyway: the tags reference them');
    cleanup(world.root);
  });

  test('a mint that fails aborts the publish before the build, and says why', () => {
    const world = mkPublishWorld({ mintFails: true });
    const { code, out, err } = publish(world);
    assert.notStrictEqual(code, 0, `the caller can tell a failure from a skip: ${out}${err}`);
    assert.match(out + err, /mint/, `it names the step, got: ${out}${err}`);
    assert.match(out + err, /brandmark could not be read/, `and what the mint said, got: ${out}${err}`);
    assert.strictEqual(fs.existsSync(world.dist), false, 'nothing was built on top of it');
    assert.strictEqual(fromPages(world), null, 'and a stale site beats one with a broken logo');
    cleanup(world.root);
  });

  test('a mint that exits 0 and leaves no logo aborts the publish before the build, marked failed', () => {
    const world = mkPublishWorld();
    omegaStub(world.tower, path.join(world.root, 'mint.log'), 'nothing');
    const { code, out, err } = publish(world);
    assert.notStrictEqual(code, 0, `a mint that minted nothing is a failure: ${out}${err}`);
    assert.strictEqual(world.mints().length, 1, 'the mint ran');
    assert.strictEqual(world.npms().filter((call) => eqArgv(call.slice(-2), ['run', 'build'])).length, 0, 'and the build never did');
    assert.strictEqual(fs.existsSync(world.dist), false, 'so nothing was built');
    assert.strictEqual(fromPages(world), null, 'nor published');
    assert.ok(fs.existsSync(path.join(world.tower, '.omega', '.mint-failed')), 'and the failed-mint marker is set, so the next run mints again');
    cleanup(world.root);
  });

  test('a failed mint stays failed: the next run aborts too, until a mint succeeds', () => {
    // A clone that minted fine before (the dir exists), then a sync that breaks
    // the mint: run 2's sync is current and the dir exists, so only the sticky
    // marker keeps the abort until a mint goes green.
    const world = mkPublishWorld({ mintFails: true, minted: true });
    const first = publish(world);
    assert.notStrictEqual(first.code, 0, 'run 1 aborts on the failing mint');

    const second = publish(world);
    assert.notStrictEqual(second.code, 0, `run 2 aborts too: the failure is sticky, got exit ${second.code}`);
    assert.strictEqual(fromPages(world), null, 'and nothing was published over it');

    omegaStub(world.tower, path.join(world.root, 'mint.log'), 'logo');
    const third = publish(world);
    assert.strictEqual(third.code, 0, `a repaired mint publishes again: ${third.out}${third.err}`);
    assert.ok(!fs.existsSync(path.join(world.tower, '.omega', '.mint-failed')), 'and the green mint cleared the marker');
    cleanup(world.root);
  });
});
