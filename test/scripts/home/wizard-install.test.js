// Tests for workflow/home/install.js: the setup wizard's install (keyed from the clone's
// real path, the retry for bins linked late, the warning when they never are).
// The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { samePath } = require('../../lib/platform');
const { fmtCalls } = require('../../lib/argv-log');
const { cleanup, mkWorld, setup } = require('./helpers');

describe('workflow/home: the wizard, the install', () => {
  test('the install is keyed from the clone’s real path, symlinked ~/.workkit or not', () => {
    // `npm --prefix <link>/tower install` resolves the project through the link
    // but keys the tree from the caller's cwd, and the lockfile then takes paths
    // outside the project root: a corrupt tree the next install dies inside.
    const world = mkWorld({ login: 'owner' });
    const link = path.join(world.root, 'linked-workkit');
    fs.symlinkSync(world.workflowHome, link);
    world.env.WORKKIT_USER_DIR = link;

    const { code, out } = setup(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    const cwds = world.npmCwds();
    assert.strictEqual(cwds.length, 1, `one install, and its cwd recorded: ${cwds.join(' | ')}`);
    // The stand-in's $PWD is the spelling Node handed it, native on Windows.
    assert.strictEqual(samePath(cwds[0], world.tower, process.platform), true, `the cwd is the clone with its links resolved, got: ${cwds[0]}`);
    assert.ok(!world.npmCalls().some((c) => c.includes('--prefix')), `and no --prefix keys the tree from elsewhere: ${fmtCalls(world.npmCalls())}`);
    cleanup(world.root);
  });

  test('a fresh tree that links its bins only on the second pass still installs', () => {
    // npm's workspace linking can leave node_modules/.bin half empty on a first
    // install that a second one fills. One retry makes that machine publishable.
    const world = mkWorld({ login: 'owner', npmLinksOn: 2 });
    const { code, out } = setup(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    assert.match(out, /the tower project can build here/, `the retry is what proved it, got: ${out}`);
    assert.ok(fs.existsSync(path.join(world.tower, 'node_modules', '.bin', 'omega')), 'and the bin is linked');
    assert.strictEqual(world.npmCalls().filter((c) => /install/.test(c)).length, 2, 'two passes, never more');
    cleanup(world.root);
  });

  test('a tree that never links its bins warns once, after the retry', () => {
    const world = mkWorld({ login: 'owner', npmLinksOn: 0 });
    const { code, out } = setup(world);
    assert.strictEqual(code, 0, `the setup still finishes: ${out}`);
    assert.strictEqual(world.npmCalls().filter((c) => /install/.test(c)).length, 2, 'it retried once and stopped');
    assert.match(out, /build tooling did not install/, `and says so plainly, got: ${out}`);
    cleanup(world.root);
  });
});
