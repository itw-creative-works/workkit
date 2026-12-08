// Tests for jobs/morning.js as this machine runs it, under a Node below the
// kit's floor: the check runs first, so the morning says one line and does
// nothing else. The shared prologue (world factory) is ./helpers.js.

const fs = require('fs');
const assert = require('node:assert/strict');
const {
  describe, test, SPAWN_DEADLINE, waitTimedOut,
} = require('../../lib/harness');
const { fmtCalls } = require('../../lib/argv-log');
const { spawnSync } = require('../../lib/platform');
const { olderNode } = require('../../lib/node-fakes');
const {
  SCRIPT, cleanup, mkWorld,
} = require('./helpers');

describe('jobs/morning (local): a Node below the floor', () => {
  test('the floor line and 1, with no step run, no log written and nothing sent', async (t) => {
    const world = mkWorld({ home: 'owner/private-home', dispatch: true });
    const preload = olderNode('20.15.1', world.root);
    const res = spawnSync(process.execPath, ['-r', preload, SCRIPT, '--now'], {
      encoding: 'utf8', timeout: SPAWN_DEADLINE, env: world.env,
    });
    assert.strictEqual(res.status, 1, `the floor's code, stdout: ${res.stdout} stderr: ${res.stderr}`);
    assert.strictEqual(res.stderr, 'workkit: this Node is v20.15.1; the kit needs 22.22 or newer\n', 'the one line');
    assert.strictEqual(res.stdout, '', 'nothing on stdout');
    assert.strictEqual(world.log(), '', 'no step ran to log anything');
    assert.strictEqual(fs.existsSync(world.nightlyLog), false, 'the summaries never started');
    assert.strictEqual(world.calls().length, 0, `nothing was sent: ${fmtCalls(world.calls())}`);
    assert.strictEqual(fmtCalls(world.ghCalls()), '', 'and GitHub was never asked');
    await assert.rejects(t.waitFor(() => assert.ok(world.notifs().length > 0), { interval: 1, timeout: 500 }), waitTimedOut, 'and nothing was announced');
    cleanup(world.root);
  });
});
