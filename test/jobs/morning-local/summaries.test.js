// Tests for jobs/morning.js as this machine runs it: the summaries step, which
// runs first.
// The shared prologue (world factory, job runner, notification waits) is ./helpers.js.

const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { fmtCalls } = require('../../lib/argv-log');
const { INSTRUCTION, cleanup, mkWorld, runJob, notifiedMatching, settle } = require('./helpers');

describe('jobs/morning (local): the summaries step', () => {
  test('the summaries step runs, and with no home repo it only logs its skip', async (t) => {
    const world = mkWorld();
    const res = runJob(world);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);

    assert.strictEqual(world.calls().length, 0, `nothing was sent from this machine: ${fmtCalls(world.calls()).slice(0, 160)}`);
    assert.ok(fs.existsSync(world.nightlyLog), 'the step ran: it kept its own log');
    assert.match(fs.readFileSync(world.nightlyLog, 'utf8'), /summaries: no home repo configured; skipped/, 'and said why it had nothing to do');
    await settle(t, world);
    cleanup(world.root);
  });

  test('a machine with no session transcripts names the skip and never starts the step', async (t) => {
    // The capability gate from its red side: the summaries read
    // this machine's transcripts, and a machine without them has no day to write
    // up. The named skip is what tells that apart from a step that failed.
    const world = mkWorld({ transcripts: false });
    const res = runJob(world);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    assert.match(world.log(), /summaries: this machine has no session transcripts to read; skipped/, `the log names the gate: ${world.log()}`);
    assert.ok(!fs.existsSync(world.nightlyLog), 'and the step was never started');
    await settle(t, world);
    cleanup(world.root);
  });

  test('a summaries failure never stops the morning', async (t) => {
    const world = mkWorld({ home: 'owner/private-home', dispatch: true });
    // A directory where the step's log file belongs: its first append fails, and
    // the step exits non-zero: the shape of failure that costs the most to
    // swallow, since the morning would be lost to the night before.
    fs.mkdirSync(world.nightlyLog, { recursive: true });

    const res = runJob(world);
    assert.strictEqual(res.status, 0, 'the morning is not lost to the night before');
    assert.match(world.log(), /\[summaries exit \d+; the brief continues\]/, `the log names the failed step: ${world.log().slice(0, 300)}`);
    assert.strictEqual(world.dispatched().length, 1, 'and the day was still handed over');
    await settle(t, world);
    cleanup(world.root);
  });

  test('a summaries failure still produces the rehearsal brief', async (t) => {
    const world = mkWorld();
    fs.mkdirSync(world.nightlyLog, { recursive: true });

    const res = runJob(world, ['--now']);
    assert.strictEqual(res.status, 0, 'the morning is not lost to the night before');
    assert.ok(res.stdout.includes('HEADLINE: one thing today.'), 'the brief still printed');
    const calls = world.calls();
    assert.strictEqual(calls.length, 1, `and the brief was sent: ${calls.length}`);
    assert.ok(calls[0][1].startsWith(INSTRUCTION), 'the brief, not the flag');
    await notifiedMatching(t, world, /^HEADLINE: one thing today\.$/);
    cleanup(world.root);
  });

  test('a message argument runs the send alone, summaries and all skipped', () => {
    const world = mkWorld();
    const res = runJob(world, ['hello']);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    const calls = world.calls();
    assert.strictEqual(calls.length, 1, `one send: ${fmtCalls(calls).slice(0, 160)}`);
    assert.strictEqual(calls[0][1], 'hello', 'the generic headless runner is still generic');
    assert.ok(!fs.existsSync(world.nightlyLog), 'and the summaries step never ran at all');
    cleanup(world.root);
  });
});
