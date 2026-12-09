// Tests for jobs/morning/brief/brief-payload.js, the payload the 9am job hands
// to Claude: the composition, the fixture roster swept into a brief.
// The shared prologue (fixture worlds, composer seam) is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { gitPath } = require('../../lib/platform');
const {
  SLUG, STAMP, cleanup, issueNode, mkWorld, composeIn,
} = require('./helpers');

describe('jobs/brief-payload: composition', () => {
  test('the fixture roster sweeps into a real brief', async () => {
    const world = mkWorld();
    const out = await composeIn(world);
    assert.strictEqual(out.ok, true, 'the sweep answered');
    assert.strictEqual(out.generatedAt, STAMP, 'the stamp is the one passed in');
    assert.strictEqual(out.counts.open, 2, 'both open issues arrived');
    assert.strictEqual(out.waiting.length, 1, 'the blocked issue is waiting on the owner');
    assert.strictEqual(out.waiting[0].number, 18, 'that one');
    assert.strictEqual(out.ready.length, 1, 'the specced, unclaimed issue is ready');
    assert.match(out.headline, /waiting on a decision/, `the headline names it: ${out.headline}`);
    cleanup(world.root);
  });

  test('per-repo health rides along as the work sitting on the table', async () => {
    const world = mkWorld();
    const out = await composeIn(world);
    assert.strictEqual(out.warnings.length, 1, 'the one repo has work on the table');
    assert.strictEqual(out.warnings[0].repo, SLUG, 'named by its slug');
    assert.strictEqual(out.warnings[0].uncommitted, 1, 'the scratch file is uncommitted');
    assert.strictEqual(out.warnings[0].unreleased, 1, 'and the CHANGELOG entry is unreleased');
    cleanup(world.root);
  });

  test('a declined repo leaves the roster, and the brief', async () => {
    const world = mkWorld();
    fs.mkdirSync(path.join(world.home, '.workkit'), { recursive: true });
    fs.writeFileSync(path.join(world.home, '.workkit', '.repos.json'), JSON.stringify({
      repos: { [gitPath(world.repo)]: 'declined' },
    }));
    const out = await composeIn(world);
    assert.strictEqual(out.counts.open, 0, 'nothing is swept');
    assert.strictEqual(out.warnings.length, 0, 'and nothing is on the table');
    cleanup(world.root);
  });

  test('what to work on next rides through the whole composition', async () => {
    const world = mkWorld();
    const out = await composeIn(world);
    assert.strictEqual(out.nextUp.length, 1, 'the one repo has actionable work');
    assert.strictEqual(out.nextUp[0].repo, SLUG, 'named by its slug');
    assert.deepStrictEqual(out.nextUp[0].items.map((i) => i.number), [18, 17], 'the decision waiting on the owner leads, then the spec waiting on the go');
    cleanup(world.root);
  });

  test('a built item waiting on the owner is its own section, and ranks above the specs', async () => {
    // `status:qa` rides as it does in the tower: its own bucket and count, and
    // actionable in nextUp under the decisions.
    const world = mkWorld();
    world.board.data.r0.issues.totalCount = 3;
    world.board.data.r0.issues.nodes.push(issueNode(19, ['status:qa']));
    const out = await composeIn(world);
    assert.deepStrictEqual(out.qa.map((i) => i.number), [19], 'the parked item is the qa section');
    assert.strictEqual(out.counts.qa, 1, 'and its own count');
    assert.strictEqual(out.inFlight.length, 0, 'never counted as work somebody is still on');
    assert.deepStrictEqual(out.nextUp[0].items.map((i) => i.number), [18, 19, 17], 'the decision, then the check the owner owes, then the spec waiting on the go');
    cleanup(world.root);
  });

  test('a QA-passed item rides the morning as the thing that only needs shipping', async () => {
    // The stage above qa rides as it does in the tower: its own bucket and
    // count, and actionable in nextUp above the check still to be given.
    const world = mkWorld();
    world.board.data.r0.issues.totalCount = 3;
    world.board.data.r0.issues.nodes.push(issueNode(19, ['status:complete']));
    const out = await composeIn(world);
    assert.deepStrictEqual(out.complete.map((i) => i.number), [19], 'the QA-passed item is the complete section');
    assert.strictEqual(out.counts.complete, 1, 'and its own count');
    assert.strictEqual(out.qa.length, 0, 'the check it already passed is not still waiting');
    assert.deepStrictEqual(out.nextUp[0].items.map((i) => i.number), [18, 19, 17], 'the decision, then the ship, then the spec waiting on the go');
    cleanup(world.root);
  });
});
