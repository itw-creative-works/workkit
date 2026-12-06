// Tests for jobs/morning.js as this machine runs it: reporting: the response
// printed, logged and notified, and the failures that still have to be.
// The shared prologue (world factory, job runner, notification waits) is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test,
} = require('../../lib/harness');
const {
  cleanup, mkWorld, runJob, notified, notifiedMatching, crashing,
} = require('./helpers');

// A Notifly installed for everyone, which a case must not fire for real.
const SYSTEM_NOTIFLY = '/Applications/Notifly.app';
const skipOnSystemNotifly = () => fs.existsSync(SYSTEM_NOTIFLY)
  && `${SYSTEM_NOTIFLY} is installed here, and the job would fire it for real`;

describe('jobs/morning (local): reporting', () => {
  test('the response is printed, logged, and its first line notified', async (t) => {
    const world = mkWorld();
    const res = runJob(world, ['hello']);
    assert.ok(res.stdout.includes('HEADLINE: one thing today.'), 'the response goes to stdout');

    const logText = world.log();
    assert.match(logText, /--- \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} ---/, 'one timestamped block');
    assert.ok(logText.includes('> hello'), 'the message is logged, truncated to its first 200 characters');
    assert.ok(logText.includes('IN FLIGHT: nothing.'), 'and the whole response');

    const notif = await notified(t, world);
    const after = (flag) => notif[notif.indexOf(flag) + 1];
    assert.strictEqual(after('--title'), 'Claude Daily', 'titled');
    assert.strictEqual(after('--message'), 'HEADLINE: one thing today.', 'the headline IS the notification');
    cleanup(world.root);
  });

  test('a home with no Library/Logs gets one: the exchange is still logged', () => {
    const world = mkWorld({ logsDir: false });
    const res = runJob(world, ['hello']);
    assert.strictEqual(res.status, 0, `the append cannot fail the job: ${res.stderr}`);
    assert.ok(world.log().includes('HEADLINE: one thing today.'), `the log was created and written: ${world.log()}`);
    cleanup(world.root);
  });

  test('a failed send exits with its status and says so on screen', async (t) => {
    const world = mkWorld({ response: 'budget exceeded', status: 3 });
    const res = runJob(world, ['hello']);
    assert.strictEqual(res.status, 3, 'the exit status carries through');
    assert.ok(world.log().includes('[exit 3]'), 'the log names the failure');
    const notif = await notified(t, world);
    const message = notif[notif.indexOf('--message') + 1];
    assert.match(message, /exit 3/, `the notification does too: ${message}`);
    cleanup(world.root);
  });

  test('a payload-builder crash still logs and notifies', async (t) => {
    const world = mkWorld();
    // The builder dies as it loads: the guard has to hold even when it cannot
    // run at all, not just when it returns ok:false.
    crashing(world, 'brief-payload.js', 7, 'boom: cannot find module');
    const res = runJob(world, ['--now']);
    assert.strictEqual(res.status, 7, 'the builder status carries through');
    assert.strictEqual(world.calls().length, 0, 'claude never ran: there was nothing to send');
    const logText = world.log();
    assert.ok(logText.includes('[brief-payload exit 7]'), 'the log names the failed stage');
    assert.ok(logText.includes('boom: cannot find module'), 'and carries the stderr');
    await notifiedMatching(t, world, /brief-payload exit 7/);
    cleanup(world.root);
  });

  test('with no seam, Notifly is found under ~/Applications first', async (t) => {
    // Where /Applications has one too, the per-user copy still wins: the
    // recorder only hears the call if the job picked the home one.
    const world = mkWorld({ notifier: 'home-app' });
    const res = runJob(world, ['hello']);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    const notif = await notified(t, world);
    assert.strictEqual(notif[notif.indexOf('--message') + 1], 'HEADLINE: one thing today.', 'the per-user app was fired');
    cleanup(world.root);
  });

  test('no Notifly in either Applications folder: a named skip line, exit 0', { skip: skipOnSystemNotifly() }, async () => {
    const world = mkWorld({ notifier: 'none' });
    const res = runJob(world, ['hello']);
    assert.strictEqual(res.status, 0, `a missing notifier never fails the job: ${res.stderr}`);
    assert.ok(res.stdout.includes('HEADLINE: one thing today.'), 'the response still goes to stdout');
    const skipped = world.log().split('\n').filter((l) => /notifly/i.test(l) && /skip/i.test(l));
    assert.strictEqual(skipped.length, 1, `one line naming the skipped notification: ${world.log()}`);
    cleanup(world.root);
  });

  test('the job runs from an empty scratch cwd, not from /', () => {
    const world = mkWorld();
    runJob(world, ['hello']);
    const scratch = path.join(world.home, 'Library', 'Caches', 'claude-daily');
    assert.ok(fs.existsSync(scratch), 'the empty cwd exists: launchd starts the job at / and TCC notices');
    assert.strictEqual(fs.readdirSync(scratch).length, 0, 'and stays empty, so there is nothing to scan');
    cleanup(world.root);
  });
});
