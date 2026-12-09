// Tests for workflow/workkit/links.js: the gh shim link beside the
// `~/.local/bin/workkit` link, written by the steps setup and update run. The
// command link is ./update.test.js's, the workkit.cmd beside them
// test/scripts/workkit-cmd.test.js's. The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { gitPath, skipWithoutFileLink } = require('../../lib/platform');
const {
  WORKFLOW_DIR, cleanup, mkWorld, machineLinks, lines,
} = require('./helpers');

describe('workkit: the gh shim link', () => {
  const shimLink = (world) => path.join(world.localBin, 'gh');

  test("a link to another program is someone else's: warned about and left as it is", { skip: skipWithoutFileLink() }, () => {
    const world = mkWorld({ binOnPath: true });
    const other = path.join(world.bin, 'gh');
    fs.mkdirSync(world.localBin, { recursive: true });
    fs.symlinkSync(other, shimLink(world));
    const res = machineLinks(world);
    assert.strictEqual(res.code, 0, `exit 0, got: ${res.said}`);
    assert.strictEqual(fs.readlinkSync(shimLink(world)), other, `the link is left as it is, got: ${res.said}`);
    assert.strictEqual(lines(res.err).includes(`⚠ gh shim: ${gitPath(shimLink(world))} is someone else's link to ${gitPath(other)}; move it aside, then re-run \`workkit update\``), true, `the warning names it, got: ${res.said}`);
    assert.strictEqual(res.said.includes('gh shim: repointed'), false, `and nothing is repointed, got: ${res.said}`);
    cleanup(world.root);
  });

  test("a link into another kit's workflow/identity/gh is repointed to this kit's shim", { skip: skipWithoutFileLink() }, () => {
    const world = mkWorld({ binOnPath: true });
    fs.mkdirSync(world.localBin, { recursive: true });
    fs.symlinkSync(path.join(world.root, 'other-kit', 'workflow', 'identity', 'gh'), shimLink(world));
    const res = machineLinks(world);
    const target = path.join(fs.realpathSync(WORKFLOW_DIR), 'identity', 'gh');
    assert.strictEqual(res.code, 0, `exit 0, got: ${res.said}`);
    assert.strictEqual(fs.realpathSync(shimLink(world)), fs.realpathSync(target), `the link names this kit's shim, got: ${res.said}`);
    assert.strictEqual(lines(res.out).includes(`✓ gh shim: repointed ${gitPath(shimLink(world))} → ${gitPath(target)}`), true, `and says so, got: ${res.said}`);
    cleanup(world.root);
  });
});
