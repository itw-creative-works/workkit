// Tests for standards.js: the two claim sweeps, the stale-claim sweep and the
// claimed-spec flip.
// The shared prologue is ./helpers.js.

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { isCall, fmtCalls } = require('../../lib/argv-log');
const { OFFLINE } = require('../../lib/gh-stub-answers');
const { APP_REFUSAL, SHIM_REFUSAL } = require('../../lib/identity');
const {
  MANIFEST, desiredLabels, cleanup, makeRepo, makeGhStub, ghCalls, runScript,
} = require('./helpers');

// An agent that claimed an issue and then died leaves it locked against every
// other worker. The claim is the agent:claimed label and the assignee is a
// person, so the heal releases the label after 24 hours with no activity and
// leaves whoever is assigned where they are.
const CLAIM = 'agent:claimed';
// gh's stderr refusing a `--label` query.
const QUERY_REFUSAL = 'HTTP 403: API rate limit exceeded for user ID 1. (https://api.github.com/graphql)';
const hoursAgo = (h) => new Date(Date.now() - h * 3600 * 1000).toISOString().replace(/\.\d+Z$/, 'Z');
const claimStub = (carried, extra = {}) => makeGhStub({
  labels: desiredLabels(), labeled: { [CLAIM]: carried }, ...extra,
});
const issueEdits = (stub) => ghCalls(stub).filter((c) => isCall(c, 'issue', 'edit'));
const hasPair = (call, flag, value) => call.some((a, i) => a === flag && call[i + 1] === value);

describe('standards.js: the stale-claim sweep', () => {
  test('agent:claimed is a label the manifest creates', () => {
    assert.ok(desiredLabels().some((l) => l.name === CLAIM), 'the sweep queries a label the heal makes');
    assert.strictEqual(MANIFEST.groups.agent.exclusive, false, 'the claim marker is not exclusive with agent:ok');
    assert.ok(!Object.keys(MANIFEST.groups.status.values).includes('claimed'), 'a claim is not a status: the issue carries status:building while it is worked');
  });

  test('a claim with recent activity is left exactly as it is', () => {
    const repo = makeRepo();
    const stub = claimStub([{ number: 5, updatedAt: hoursAgo(2), assignees: [{ login: 'someone' }] }]);
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 0, 'exit 0');
    assert.strictEqual(issueEdits(stub).length, 0, `a live claim is never released, got: ${fmtCalls(ghCalls(stub))}`);
    assert.ok(!output.includes('claims:'), `and nothing is claimed about it, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a claim idle past 24 hours loses the label, keeps its assignee, and gets a comment', () => {
    const repo = makeRepo();
    const stub = claimStub([{ number: 8, updatedAt: hoursAgo(30), assignees: [{ login: 'someone' }] }]);
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 0, 'a release is a heal, not a failure');
    const edits = issueEdits(stub);
    assert.strictEqual(edits.length, 1, `one release, got: ${fmtCalls(ghCalls(stub))}`);
    assert.ok(hasPair(edits[0], '--remove-label', CLAIM), `the label comes off, got: ${fmtCalls(edits)}`);
    assert.ok(!edits[0].includes('--remove-assignee'), `the assignee stays: an assignee is a person, not the claim, got: ${fmtCalls(edits)}`);
    const comments = ghCalls(stub).filter((c) => isCall(c, 'issue', 'comment'));
    assert.strictEqual(comments.length, 1, `the release is recorded on the issue, got: ${fmtCalls(ghCalls(stub))}`);
    assert.ok(comments[0].some((a) => /stale-claim sweep/.test(a)), `naming the sweep, got: ${fmtCalls(comments)}`);
    assert.ok(output.includes('claims: released 1'), `and the run says so, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  // Releasing a building issue and leaving it building would keep it counted as
  // in flight by every surface reading the pipeline, with nobody working it. The
  // Spec is still written, so it goes back to specced, in the same edit, or
  // there is a window where it is unclaimed and still reads as in flight.
  test('a stale claim on a building issue goes back to specced in the same edit', () => {
    const repo = makeRepo();
    const stub = claimStub([{
      number: 12,
      updatedAt: hoursAgo(30),
      assignees: [{ login: 'someone' }],
      labels: [{ name: CLAIM }, { name: 'status:building' }, { name: 'type:enhancement' }],
    }]);
    const { code } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 0, 'a release is a heal, not a failure');
    const edits = issueEdits(stub);
    assert.strictEqual(edits.length, 1, `one edit, never two, got: ${fmtCalls(ghCalls(stub))}`);
    assert.ok(hasPair(edits[0], '--remove-label', CLAIM), `the claim comes off, got: ${fmtCalls(edits)}`);
    assert.ok(!edits[0].includes('--remove-assignee'), `the assignee stays, got: ${fmtCalls(edits)}`);
    assert.ok(hasPair(edits[0], '--remove-label', 'status:building'), `building ends, got: ${fmtCalls(edits)}`);
    assert.ok(hasPair(edits[0], '--add-label', 'status:specced'), `and specced resumes: the Spec is still written, got: ${fmtCalls(edits)}`);
    const comments = ghCalls(stub).filter((c) => isCall(c, 'issue', 'comment'));
    assert.strictEqual(comments.length, 1, `one comment, got: ${fmtCalls(ghCalls(stub))}`);
    assert.ok(comments[0].some((a) => /status:specced/.test(a)), `the trail says where the issue landed, got: ${fmtCalls(comments)}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a stale claim on an issue that is not building touches no status label', () => {
    const repo = makeRepo();
    const stub = claimStub([{
      number: 13,
      updatedAt: hoursAgo(30),
      assignees: [{ login: 'someone' }],
      labels: [{ name: CLAIM }, { name: 'status:blocked' }, { name: 'type:bug' }],
    }]);
    const { code } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 0, 'exit 0');
    const edits = issueEdits(stub);
    assert.strictEqual(edits.length, 1, `one release, got: ${fmtCalls(ghCalls(stub))}`);
    assert.ok(!edits[0].some((a) => /^status:/.test(a)), `the sweep releases a claim, it does not re-route a queue, got: ${fmtCalls(edits)}`);
    const comments = ghCalls(stub).filter((c) => isCall(c, 'issue', 'comment'));
    assert.ok(!comments[0].some((a) => /status:specced/.test(a)), `and the comment claims no flip, got: ${fmtCalls(comments)}`);
    cleanup(repo); cleanup(stub.dir);
  });

  // `gh issue edit` fails whole when it is handed a label the repo does not
  // have, so a flip added blind would cost the release itself on exactly the
  // repos least able to afford it: the ones whose labels never reached GitHub.
  test('a missing status:specced costs the flip, never the release', () => {
    const repo = makeRepo();
    const stub = claimStub([{
      number: 14,
      updatedAt: hoursAgo(30),
      assignees: [{ login: 'someone' }],
      labels: [{ name: CLAIM }, { name: 'status:building' }, { name: 'type:enhancement' }],
    }], { labels: desiredLabels().filter((l) => l.name !== 'status:specced') });
    const { code } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 0, 'exit 0');
    const edits = issueEdits(stub);
    assert.strictEqual(edits.length, 1, `the claim is still released, got: ${fmtCalls(ghCalls(stub))}`);
    assert.ok(hasPair(edits[0], '--remove-label', CLAIM), `the claim comes off, got: ${fmtCalls(edits)}`);
    assert.ok(!edits[0].includes('--remove-assignee'), `the assignee stays, got: ${fmtCalls(edits)}`);
    assert.ok(!edits[0].some((a) => /^status:/.test(a)), `and no status label is named at all: the edit must not fail on one, got: ${fmtCalls(edits)}`);
    const comments = ghCalls(stub).filter((c) => isCall(c, 'issue', 'comment'));
    assert.ok(!comments[0].some((a) => /status:specced/.test(a)), `the comment claims no flip either, got: ${fmtCalls(comments)}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a failed query releases nothing, names gh\'s reason and asks for another session', () => {
    const repo = makeRepo();
    const stub = claimStub([{ number: 8, updatedAt: hoursAgo(30), assignees: [] }], { labelQueryFails: QUERY_REFUSAL });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 1, 'an unfinished heal reports itself');
    assert.strictEqual(issueEdits(stub).length, 0, 'an unreachable GitHub is not an idle claim');
    assert.ok(output.includes(`claims: could not list the issues carrying ${CLAIM}: ${QUERY_REFUSAL}; every claim is left in place\n`), `says why and what it did not do, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a release gh refuses: left as it was, the run unfinished, its line ending on gh\'s cause', () => {
    const repo = makeRepo();
    const stub = claimStub([{ number: 8, updatedAt: hoursAgo(30), assignees: [] }], { issueEditFails: SHIM_REFUSAL });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 1, 'an unfinished heal reports itself');
    assert.ok(output.includes(`claims: could not release the stale claim on #8, left as it was: ${APP_REFUSAL}\n`), `names the issue and why, got: ${output}`);
    assert.strictEqual(ghCalls(stub).filter((c) => isCall(c, 'issue', 'comment')).length, 0, 'no comment on a release that did not happen');
    cleanup(repo); cleanup(stub.dir);
  });

  test('a release whose comment gh refuses: released, its line ending on gh\'s cause', () => {
    const repo = makeRepo();
    const stub = claimStub([{ number: 8, updatedAt: hoursAgo(30), assignees: [] }], { commentFails: SHIM_REFUSAL });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 0, 'the release itself is done');
    assert.ok(output.includes(`claims: released #8 but could not comment on it: ${APP_REFUSAL}\n`), `names the issue and why, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('an issue assigned without the label is never touched: a human claim is not swept', () => {
    const repo = makeRepo();
    const stub = makeGhStub({
      labels: desiredLabels(),
      // Nothing carries agent:claimed; the human claim is only in the whole-repo
      // report, which the sweep never reads.
      issues: [{
        number: 9,
        labels: [{ name: 'status:specced' }, { name: 'type:bug' }],
        assignees: [{ login: 'alice' }],
      }],
    });
    const { code } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 0, 'exit 0');
    assert.strictEqual(issueEdits(stub).length, 0, `a human claim has no expiry, got: ${fmtCalls(ghCalls(stub))}`);
    cleanup(repo); cleanup(stub.dir);
  });
});

describe('standards.js: the claimed-spec flip', () => {
  // status:specced means the Spec is written and agent:claimed is the
  // claim, so an issue carrying both has started, and the flip is what lets the
  // readers carry no claimed-specced tolerance. An assignee is a person, never a
  // claim, so an assignee alone moves nothing.
  const SPECCED = 'status:specced';
  const BUILDING = 'status:building';
  const carries = (entry, label) => (entry.labels || []).some((l) => l.name === label);
  // Each issue answers the status:specced query, and one carrying the claim
  // answers the agent:claimed query too, fresh, so the stale sweep leaves it be.
  const speccedStub = (carried, extra = {}) => makeGhStub({
    labels: desiredLabels(),
    labeled: {
      [SPECCED]: carried,
      [CLAIM]: carried.filter((e) => carries(e, CLAIM)).map((e) => ({ ...e, updatedAt: hoursAgo(1) })),
    },
    ...extra,
  });
  const claimedSpec = (number) => ({
    number,
    assignees: [],
    labels: [{ name: SPECCED }, { name: CLAIM }, { name: 'type:enhancement' }],
  });

  test('a specced issue carrying agent:claimed and no assignee moves to building, with a comment', () => {
    const repo = makeRepo();
    const stub = speccedStub([claimedSpec(21)]);
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 0, 'a flip is a heal, not a failure');
    const edits = issueEdits(stub);
    assert.strictEqual(edits.length, 1, `one flip, got: ${fmtCalls(ghCalls(stub))}`);
    assert.ok(edits[0].includes('21'), `the claimed issue is the one flipped, got: ${fmtCalls(edits)}`);
    assert.ok(hasPair(edits[0], '--remove-label', SPECCED), `specced ends, got: ${fmtCalls(edits)}`);
    assert.ok(hasPair(edits[0], '--add-label', BUILDING), `and building begins, got: ${fmtCalls(edits)}`);
    const comments = ghCalls(stub).filter((c) => isCall(c, 'issue', 'comment'));
    assert.strictEqual(comments.length, 1, `the flip is recorded on the issue, got: ${fmtCalls(ghCalls(stub))}`);
    assert.ok(comments[0].some((a) => /standards sweep/.test(a)), `naming the sweep, got: ${fmtCalls(comments)}`);
    assert.ok(output.includes('claims: flipped 1'), `and the run says so, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a specced issue with an assignee and no agent:claimed is left exactly as it is', () => {
    const repo = makeRepo();
    const stub = speccedStub([{
      number: 22,
      assignees: [{ login: 'someone' }],
      labels: [{ name: SPECCED }, { name: 'type:enhancement' }],
    }]);
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 0, 'exit 0');
    assert.strictEqual(issueEdits(stub).length, 0, `an assignee is a person, not a claim: the spec is still the ready queue, got: ${fmtCalls(ghCalls(stub))}`);
    assert.ok(!output.includes('claims: flipped'), `and nothing is claimed about it, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a repo without status:building is left alone rather than edited into a failure', () => {
    // `gh issue edit` fails whole when it is handed a label the repo does not
    // have, so a flip attempted blind is an error report on exactly the repos
    // whose labels never reached GitHub.
    const repo = makeRepo();
    const stub = speccedStub([claimedSpec(23)], {
      labels: desiredLabels().filter((l) => l.name !== BUILDING),
    });
    const { code } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 0, 'exit 0');
    assert.strictEqual(issueEdits(stub).length, 0, `no flip attempted, got: ${fmtCalls(ghCalls(stub))}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a released claim is not re-promoted by the flip that follows it', () => {
    // The two sweeps run in one session and move issues in opposite directions.
    // The release removes agent:claimed in the same edit that demotes the issue,
    // so what it hands back carries no claim for the flip to find, assignee or not.
    const repo = makeRepo();
    const stub = makeGhStub({
      labels: desiredLabels(),
      labeled: {
        [CLAIM]: [{
          number: 24,
          updatedAt: hoursAgo(30),
          assignees: [{ login: 'someone' }],
          labels: [{ name: CLAIM }, { name: BUILDING }, { name: 'type:bug' }],
        }],
        // What the release just made: specced again, still assigned, unclaimed.
        [SPECCED]: [{
          number: 24,
          assignees: [{ login: 'someone' }],
          labels: [{ name: SPECCED }, { name: 'type:bug' }],
        }],
      },
    });
    const { code } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 0, 'exit 0');
    const edits = issueEdits(stub);
    assert.strictEqual(edits.length, 1, `the release, and nothing after it, got: ${fmtCalls(ghCalls(stub))}`);
    assert.ok(hasPair(edits[0], '--add-label', SPECCED), `the issue stays where the release put it, got: ${fmtCalls(edits)}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a flip gh refuses: left as it was, the run unfinished, its line ending on gh\'s cause', () => {
    const repo = makeRepo();
    const stub = speccedStub([claimedSpec(21)], { issueEditFails: SHIM_REFUSAL });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 1, 'an unfinished heal reports itself');
    assert.ok(output.includes(`claims: could not flip #21 to ${BUILDING}, left as it was: ${APP_REFUSAL}\n`), `names the issue and why, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a flip GitHub never answers, the format gate\'s own notice first on stderr, is no refusal of that gate: the issue left as it was, the day not done', () => {
    const silent = `spec-guard: could not read issue #21 (${OFFLINE}), so the spec gate did not run on this command.\n${OFFLINE}`;
    const repo = makeRepo();
    const stub = speccedStub([claimedSpec(21)], { issueEditFails: silent });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 1, `an unfinished heal reports itself, got: ${output}`);
    assert.ok(output.includes(`claims: could not flip #21 to ${BUILDING}, left as it was: `), `names the issue, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('case 38: a flip the issue format refuses is one line naming what is missing, the next claimed issue is flipped, and the day is done', () => {
    const refusal = 'spec-guard: BLOCKED this flip: #21 is not in the issue format: ## Problem is missing. Rewrite it first (docs/project-state.md § Issue anatomy, the rewrite), then flip.';
    const repo = makeRepo();
    const stub = speccedStub([claimedSpec(21), claimedSpec(22)], { issueEditFails: { 21: refusal } });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    // The day's mark is written for a heal that exits 0, so the refusal is not met again at each session start.
    assert.strictEqual(code, 0, `the day is done, got: ${output}`);
    const said = output.split('\n').filter((line) => line.includes('## Problem is missing'));
    assert.strictEqual(said.length, 1, `one line for the refusal, got: ${output}`);
    assert.match(said[0], /#21\b/, 'naming the issue');
    assert.ok(output.includes('claims: flipped 1'), `the next one is flipped, got: ${output}`);
    const comments = ghCalls(stub).filter((c) => isCall(c, 'issue', 'comment'));
    assert.deepStrictEqual(comments.map((c) => c[2]), ['22'], 'and it alone gets the flip\'s comment');
    cleanup(repo); cleanup(stub.dir);
  });

  test('a failed specced query flips nothing, names gh\'s reason and asks for another session', () => {
    const repo = makeRepo();
    const stub = speccedStub([claimedSpec(25)], { labelQueryFails: QUERY_REFUSAL });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 1, 'an unfinished heal reports itself');
    assert.strictEqual(issueEdits(stub).length, 0, 'an unreachable GitHub is not a claimed spec');
    assert.ok(output.includes(`claims: could not list the issues carrying ${CLAIM}: ${QUERY_REFUSAL}; nothing was flipped\n`), `says why and what it did not do, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });
});
