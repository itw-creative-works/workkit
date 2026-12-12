// Tests for jobs/morning.js as this machine runs it: the job's bound on a child
// that never answers, held with no `timeout` program on the machine. A `gh`
// that never answers one call stands in for the network that does not either.
// The bound on a morning.d script is ./morning-d.test.js.
// The shared prologue (world factory, job runner, the bare PATH) is ./helpers.js.

const assert = require('node:assert/strict');
const { describe, test, alive, pidIn } = require('../../lib/harness');
const { fmtCalls } = require('../../lib/argv-log');
const {
  cleanup, mkWorld, runJob, plantStaleRunner, withoutTools, hangingGh, SHORT_BOUND, refusedWith,
} = require('./helpers');

describe('jobs/morning (local): the bound, with no timeout program', () => {
  test('a summaries run that outlasts the bound is ended, logged as 124, and the brief still goes', () => {
    const world = mkWorld({ home: 'owner/private-home' });
    withoutTools(world, ['timeout']);
    world.env.WORKKIT_JOB_TIMEOUT = SHORT_BOUND;
    // The summaries ask the board for a category before anything else; the
    // morning's own steps never do.
    const pidFile = hangingGh(world, '/discussionCategories|categoryId/');

    const res = runJob(world);
    assert.strictEqual(res.status, 0, `the morning is not lost to the night before: ${res.stderr}`);
    const logText = world.log();
    const ended = logText.indexOf('[summaries exit 124; the brief continues]');
    assert.ok(ended >= 0, `the block names the bound's code: ${logText}`);
    const handed = logText.indexOf('dispatched workkit-brief.yml on');
    assert.ok(handed > ended, `and the day went over after it: ${logText}`);
    const pid = pidIn(pidFile);
    assert.ok(pid > 0, `the summaries reached the call that never answers: ${fmtCalls(world.ghCalls())}\n${logText}`);
    assert.ok(!alive(pid), `the hung call ${pid} was ended with the run that made it`);
    cleanup(world.root);
  });

  test('a site publish that outlasts the bound is ended, logged as 124, and the marker still runs', () => {
    const world = mkWorld({ home: 'owner/private-home', homeClone: true });
    plantStaleRunner(world);
    withoutTools(world, ['timeout']);
    world.env.WORKKIT_JOB_TIMEOUT = SHORT_BOUND;
    // The publish heals the home repo's labels; no step before it reads them.
    const pidFile = hangingGh(world, '/^label list/');

    const res = runJob(world);
    assert.strictEqual(res.status, 0, `the morning is untouched: ${res.stderr}`);
    const logText = world.log();
    const handed = logText.indexOf('dispatched workkit-brief.yml on');
    const ended = logText.indexOf('[publish exit 124; the brief was already sent]');
    const marker = logText.indexOf('marker: ');
    assert.ok(handed >= 0, `the day went over first: ${logText}`);
    assert.ok(ended > handed, `then the publish's block names the bound's code: ${logText}`);
    assert.ok(marker > ended, `and the marker step ran after it: ${logText}`);
    const pid = pidIn(pidFile);
    assert.ok(pid > 0, `the publish reached the call that never answers: ${fmtCalls(world.ghCalls())}\n${logText}`);
    assert.ok(!alive(pid), `the hung call ${pid} was ended with the run that made it`);
    cleanup(world.root);
  });

  test('WORKKIT_JOB_TIMEOUT=15m stops the morning at its first bounded step: exit 1, the refusal line in its log and on stderr, no stack', () => {
    const world = mkWorld({ home: 'owner/private-home', dispatch: true });
    world.env.WORKKIT_JOB_TIMEOUT = '15m';
    const res = runJob(world);
    refusedWith(world, res, 'WORKKIT_JOB_TIMEOUT must be a positive whole number of milliseconds, got 15m');
    const logText = world.log();
    assert.strictEqual(logText.includes('dispatched workkit-brief.yml on'), false, `and the day was never handed over: ${logText}`);
    cleanup(world.root);
  });
});
