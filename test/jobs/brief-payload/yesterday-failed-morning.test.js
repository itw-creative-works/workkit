// Tests for jobs/morning/brief/brief-payload.js, the payload the 9am job hands
// to Claude: yesterday and the week, and a failed morning that is still a morning.
// The shared prologue (fixture worlds, composer seam) is ./helpers.js.

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  composeBrief, SLUG, STAMP, cleanup, mkWorld, captureStderr, composeIn, nameHomeRepo, discussion, MONDAY, TUESDAY,
} = require('./helpers');

describe('jobs/brief-payload: yesterday and the week', () => {
  test('the newest daily summary is the findings, every morning', async () => {
    const world = mkWorld();
    nameHomeRepo(world);
    world.discussions = [
      discussion('brief: 2026-08-03', '2026-08-03'),
      discussion('daily: 2026-08-02', '2026-08-02'),
      discussion('weekly: 2026-08-02', '2026-08-02'),
    ];
    const out = await composeIn(world, TUESDAY);
    assert.strictEqual(out.findings.title, 'daily: 2026-08-02', 'what yesterday produced, said by the artifact that recorded it');
    assert.ok(out.findings.url.includes('/discussions/'), `and its link: ${out.findings.url}`);
    assert.ok(!('week' in out), 'and a Tuesday carries no rollup at all');
    cleanup(world.root);
  });

  test('Monday, and only Monday, also carries the week', async () => {
    const world = mkWorld();
    nameHomeRepo(world);
    world.discussions = [discussion('daily: 2026-08-02', '2026-08-02'), discussion('weekly: 2026-08-02', '2026-08-02')];
    const monday = await composeIn(world, MONDAY);
    assert.strictEqual(monday.week.title, 'weekly: 2026-08-02', 'one brief a day, richer on a Monday');
    assert.strictEqual(monday.findings.title, 'daily: 2026-08-02', 'beside the day before');
    assert.ok(!('week' in await composeIn(world, TUESDAY)), 'the day after asks for no rollup');
    cleanup(world.root);
  });

  test('unreachable Discussions still compose a brief, and the gap is named', async (t) => {
    const world = mkWorld();
    nameHomeRepo(world);
    world.discussionsError = new Error('gh: not authenticated');
    let out;
    const stderr = await captureStderr(t, async () => { out = await composeIn(world, MONDAY); });
    assert.strictEqual(out.ok, true, 'the morning is not lost to a summary nobody could read');
    assert.strictEqual(out.counts.open, 2, 'and the board is all there');
    assert.strictEqual(out.findings, null, 'the key says there was nothing to read');
    assert.strictEqual(out.week, null, 'and so does the rollup');
    // The line carries the read's own reason, so the gap never reads as a
    // night that produced nothing.
    assert.match(stderr, /^brief: no daily summary could be read from owner\/private-home: gh graphql failed: /m, `the skip is named, with why: ${JSON.stringify(stderr)}`);
    assert.match(stderr, /^brief: it is Monday and no weekly rollup could be read from owner\/private-home: gh graphql failed: /m, `both of them: ${JSON.stringify(stderr)}`);
    cleanup(world.root);
  });

  test('a machine with no home repo says nothing about summaries', async (t) => {
    // It has no board to have read: a fact about the machine, not a gap in
    // this morning, and a line every day would be noise.
    const world = mkWorld();
    const stderr = await captureStderr(t, () => composeIn(world, MONDAY));
    assert.strictEqual(stderr, '', `nothing is said: ${JSON.stringify(stderr)}`);
    cleanup(world.root);
  });
});

describe('jobs/brief-payload: a failed morning is still a morning', () => {
  test('gh missing prints a failed sweep, not a quiet board', async () => {
    const world = mkWorld();
    world.ghMissing = true;
    const out = await composeIn(world);
    assert.strictEqual(out.ok, false, 'the brief is not ok');
    assert.strictEqual(out.reason, 'gh is not on this machine', 'and says why');
    assert.strictEqual(out.counts.open, 0, 'with no invented work');
    cleanup(world.root);
  });

  test('a repo the sweep could not read is named on stderr', async (t) => {
    // The shape a short token scope takes: the board answers, ok stays true, and
    // the repo it could not read is a per-repo error the payload never carries.
    const world = mkWorld();
    world.board = {
      data: { r0: null },
      errors: [{ type: 'NOT_FOUND', path: ['r0'], message: 'Could not resolve to a Repository' }],
    };
    let out;
    const stderr = await captureStderr(t, async () => { out = await composeIn(world); });
    assert.strictEqual(out.ok, true, 'the sweep itself answered: this is not a failed morning');
    assert.strictEqual(stderr, `brief: 1 repos unreadable: ${SLUG}\n`, `the gap is said out loud: ${JSON.stringify(stderr)}`);
    cleanup(world.root);
  });

  test('a clean sweep says nothing', async (t) => {
    const world = mkWorld();
    const stderr = await captureStderr(t, () => composeIn(world));
    assert.strictEqual(stderr, '', `no line when every repo answered: ${JSON.stringify(stderr)}`);
    cleanup(world.root);
  });

  test('a roster read that throws is reported as one', async () => {
    const out = await composeBrief({
      generatedAt: STAMP,
      exec: () => { throw new Error('never called'); },
      // The read swallows an unreadable file, so the throw has to come from
      // the argument itself: a getter is the one seam that reaches inside.
      get workflowHome() { throw new Error('the workflow home could not be read'); },
    });
    assert.strictEqual(out.ok, false, 'the brief is not ok');
    assert.match(out.reason, /roster read failed/, `and names the read: ${out.reason}`);
  });
});
