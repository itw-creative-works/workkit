// Tests for jobs/morning.js as a GitHub Actions runner runs it: publishing the
// digest as a Discussion, and the log that carries no digest body.
// The shared prologue (world factory, job runner) is ./helpers.js.

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { fmtCalls } = require('../../lib/argv-log');
const {
  cleanup, today, mkWorld, runJob,
} = require('./helpers');

describe('jobs/morning (cloud): publishing', () => {
  test('the digest is posted as a Discussion titled with the date', () => {
    const world = mkWorld({ ccChangelog: '# Changelog\n\n## 2.1.220\n\n- Added a `DirectoryAdded` hook\n' });
    const res = runJob(world);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    const created = world.created();
    assert.strictEqual(created.length, 1, `one createDiscussion mutation: ${fmtCalls(world.ghCalls()).slice(0, 400)}`);
    assert.ok(created[0].join(' ').includes(`title=brief: ${today()}`), 'the title carries the date');
    const body = world.postedBody();
    assert.match(body, /HEADLINE: one thing today\./, `the digest response is the body: ${body}`);
    assert.ok(!body.includes('You are producing the owner'), 'and never the payload it answered');
    assert.match(body, /<!-- cc-news: 2\.1\.220 -->/, `and the cursor the next morning reads: ${body}`);
    assert.ok(body.indexOf('HEADLINE') < body.indexOf('<!-- cc-news'), 'after the digest, never in front of it');
    assert.ok(res.stdout.includes(`posted brief: ${today()}`), `the log says it published: ${res.stdout}`);
    cleanup(world.root);
  });

  test('a run whose news could not be read publishes no version line', () => {
    // Nothing on the board and nothing upstream: there has never been a version,
    // so the brief carries none rather than inventing one.
    const world = mkWorld();
    runJob(world);
    assert.doesNotMatch(world.postedBody(), /cc-news:/, `no line at all: ${world.postedBody()}`);
    cleanup(world.root);
  });

  test('a failed upstream read carries the board’s version forward', () => {
    const world = mkWorld({ posted: [{ title: 'brief: 2026-07-01', body: '<!-- cc-news: 2.1.219 -->' }] });
    runJob(world);
    assert.match(world.postedBody(), /<!-- cc-news: 2\.1\.219 -->/, `the cursor holds rather than rewinding: ${world.postedBody()}`);
    cleanup(world.root);
  });

  test('the digest body never reaches the Actions log', () => {
    // The log belongs to a repo that could be public; the digest summarizes
    // private-repo issues. Proof of life is all the log gets.
    const world = mkWorld({ response: 'HEADLINE: one thing today.\nIN FLIGHT: acme/secret #4: the private thing.\n' });
    const res = runJob(world);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    assert.doesNotMatch(res.stdout + res.stderr, /acme\/secret/, `no digest body in the log: ${res.stdout}`);
    assert.match(res.stdout, /digest: HEADLINE: one thing today\./, `the headline is the proof of life: ${res.stdout}`);
    assert.match(res.stdout, /\(\d+ bytes\)/, `with how much there was of it: ${res.stdout}`);
    assert.match(world.postedBody(), /acme\/secret/, 'and the whole digest is on the Discussion, which is the delivery');
    cleanup(world.root);
  });

  test('a send that failed logs its status and stderr, never the payload', () => {
    const world = mkWorld({ response: 'budget exceeded', status: 3 });
    const res = runJob(world);
    assert.strictEqual(res.status, 3, 'the exit status carries through');
    assert.match(res.stderr, /the digest send exit 3/, `the status is named: ${res.stderr}`);
    assert.match(res.stderr, /budget exceeded/, `and what the CLI said: ${res.stderr}`);
    assert.doesNotMatch(res.stdout + res.stderr, /MORNING KICKOFF/, 'the payload it was handed is not echoed');
    assert.strictEqual(world.created().length, 0, 'and no Discussion carries the failure');
    cleanup(world.root);
  });

  test('today’s brief already on the board is not posted twice', () => {
    const world = mkWorld({ posted: [{ title: `brief: ${today()}` }] });
    const res = runJob(world);
    assert.strictEqual(res.status, 0, 'an overlap with the cron backup is an ordinary morning');
    assert.strictEqual(world.created().length, 0, `nothing was posted: ${fmtCalls(world.ghCalls()).slice(0, 400)}`);
    assert.ok(res.stdout.includes('already carries brief: '), `and it says so: ${res.stdout}`);
    cleanup(world.root);
  });

  test('a post that does not land is a red run', () => {
    const world = mkWorld({ ghFails: true });
    const res = runJob(world);
    assert.strictEqual(res.status, 1, 'in the cloud the log IS the delivery: a silent failure is invisible');
    // A post that did not land is the warning level, on stderr with the rest of
    // them; the Actions log carries both streams.
    assert.ok(res.stderr.includes('nothing posted'), `and the run says what happened: ${res.stdout}${res.stderr}`);
    cleanup(world.root);
  });
});
