// Tests for jobs/morning.js as this machine runs it, on a machine with none of
// the programs the shell morning leaned on: no jq, awk, sed, base64 or timeout,
// and a whole morning still runs every step. Stand-ins are `claude`, `gh` and
// the notifier alone; git and node are real.
// The shared prologue (world factory, job runner, the bare PATH) is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { which } = require('../../lib/platform');
const {
  BRIEF_TITLE_PREFIX, cleanup, mkWorld, runJob, plantStaleRunner, subjects, REFRESH,
  SHELL_TOOLS, withoutTools, settle,
} = require('./helpers');

describe('jobs/morning (local): no jq, awk, sed, base64 or timeout', () => {
  test('a whole morning runs every step', async (t) => {
    const world = mkWorld({
      home: 'owner/private-home',
      dispatch: true,
      homeClone: true,
      posted: [{ title: `${BRIEF_TITLE_PREFIX}2026-08-17` }],
    });
    plantStaleRunner(world);
    const ranFile = path.join(world.root, 'morning-d.log');
    const script = path.join(world.workflowHome, 'morning.d', '10-a.sh');
    fs.mkdirSync(path.dirname(script), { recursive: true });
    fs.writeFileSync(script, `#!/bin/bash\nprintf 'ran\\n' >> ${JSON.stringify(ranFile)}\n`, { mode: 0o755 });
    withoutTools(world);
    assert.deepStrictEqual(SHELL_TOOLS.filter((tool) => which(tool, world.env.PATH)), [], 'the PATH holds none of the five');

    const res = runJob(world);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    const logText = world.log();
    assert.ok(fs.existsSync(world.nightlyLog), `the summaries ran: ${logText}`);
    assert.ok(subjects(world.homeRemote).includes(REFRESH), `the runner was reconciled and pushed: ${logText}`);
    assert.strictEqual(world.dispatched().length, 1, `the day was handed to the cloud: ${logText}`);
    assert.ok(subjects(world.homeRemote).some((s) => /^chore\(home\): (sync the tower project|refresh the repo list)$/.test(s)), `the publish committed the repo list to the home repo: ${subjects(world.homeRemote).join(' | ')}`);
    assert.strictEqual(JSON.parse(world.marker() || '{}').lastBrief, '2026-08-17', `the marker read the board: ${logText}`);
    assert.ok(fs.existsSync(ranFile), `and the morning.d script ran: ${logText}`);
    await settle(t, world);
    cleanup(world.root);
  });
});
