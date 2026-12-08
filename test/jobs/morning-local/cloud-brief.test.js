// Tests for jobs/morning.js as this machine runs it: the brief is the cloud
// one, so the morning here is the dispatch and nothing else.
// The shared prologue (world factory, job runner, notification waits) is ./helpers.js.

const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test, waitTimedOut } = require('../../lib/harness');
const { fmtCalls } = require('../../lib/argv-log');
const { cleanup, mkWorld, runJob } = require('./helpers');

describe('jobs/morning (local): the brief is the cloud’s', () => {
  // Everything below is about the day going over, or not going over, which is
  // a briefless morning and never a local compose.

  test('a dispatch that lands hands the day to the cloud and composes nothing here', () => {
    const world = mkWorld({ home: 'owner/private-home', dispatch: true });
    const res = runJob(world);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);

    const sent = world.dispatched();
    assert.strictEqual(sent.length, 1, `one workflow run: ${fmtCalls(world.ghCalls()).slice(0, 400)}`);
    assert.strictEqual(sent[0][2], 'workkit-brief.yml', 'and it names the brief workflow');
    assert.strictEqual(sent[0][3], '--repo', 'on a repo');
    // The home repo, which is where setup seeded the workflow and
    // wrote the secrets, never this checkout's own, which is distributed.
    assert.strictEqual(sent[0][4], 'owner/private-home', 'the home repo this machine is configured for');

    assert.strictEqual(world.calls().length, 0, `claude never ran here: ${fmtCalls(world.calls()).slice(0, 200)}`);
    assert.strictEqual(world.created().length, 0, 'and nothing was published from this machine');
    assert.match(world.log(), /dispatched workkit-brief\.yml on /, `the log records the dispatch: ${world.log()}`);
    assert.ok(res.stdout.includes('dispatched workkit-brief.yml on'), 'and says so on screen');
    cleanup(world.root);
  });

  test('the summaries step still runs before the dispatch', () => {
    const world = mkWorld({ home: 'owner/private-home', dispatch: true });
    runJob(world);
    assert.ok(fs.existsSync(world.nightlyLog), 'yesterday is written up whether or not the day goes over');
    cleanup(world.root);
  });

  test('a dispatch that does not land is a logged, briefless morning', async (t) => {
    // The brief needs the sweep token and the roster, which live on the home
    // repo, so a morning the day cannot be handed over has no brief, and the
    // log is the only place that says why.
    const world = mkWorld({ home: 'owner/private-home' });
    const res = runJob(world);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    assert.strictEqual(world.dispatched().length, 1, 'the trigger was tried');
    assert.strictEqual(world.calls().length, 0, `and nothing was composed here: ${fmtCalls(world.calls()).slice(0, 200)}`);
    assert.strictEqual(world.created().length, 0, 'nothing was published from this machine');
    assert.match(world.log(), /no brief this morning/, `the log says the morning is briefless: ${world.log()}`);
    assert.match(world.log(), /did not land/, `and names the reason: ${world.log()}`);
    assert.match(res.stderr, /no brief this morning/, `it reaches the plist log too: ${res.stderr}`);
    await assert.rejects(t.waitFor(() => assert.ok(world.notifs().length > 0), { interval: 1, timeout: 500 }), waitTimedOut, 'and nothing was announced: there is no digest to announce');
    cleanup(world.root);
  });

  test('--now never dispatches: a rehearsal must not hand the day to a runner', () => {
    const world = mkWorld({ home: 'owner/private-home', dispatch: true });
    const res = runJob(world, ['--now']);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    assert.strictEqual(world.dispatched().length, 0, 'the cloud was never asked');
    assert.strictEqual(world.calls().length, 1, 'the rehearsal ran here');
    assert.strictEqual(world.created().length, 0, 'and published nothing, as it always did');
    cleanup(world.root);
  });

  test('a message argument never dispatches: the generic runner stays generic', () => {
    const world = mkWorld({ home: 'owner/private-home', dispatch: true });
    runJob(world, ['hello']);
    assert.strictEqual(world.dispatched().length, 0, 'no workflow was triggered');
    assert.strictEqual(world.calls()[0][1], 'hello', 'the message went straight to claude');
    cleanup(world.root);
  });
});
