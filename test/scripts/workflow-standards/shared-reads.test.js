// Tests for standards.js: the answers the heal's steps share, each asked of
// GitHub once a heal: gh's sign-in, the repo read, the claimed-issue list.
// The shared prologue is ./helpers.js.

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { isCall, fmtCalls } = require('../../lib/argv-log');
const {
  desiredLabels, cleanup, makeRepo, makeGhStub, ghCalls, runScript,
} = require('./helpers');

const CLAIM = 'agent:claimed';
const hoursAgo = (h) => new Date(Date.now() - h * 3600 * 1000).toISOString().replace(/\.\d+Z$/, 'Z');
const issueEdits = (stub) => ghCalls(stub).filter((c) => isCall(c, 'issue', 'edit'));
const claimLists = (stub) => ghCalls(stub).filter((c) => isCall(c, 'issue', 'list') && c.includes(CLAIM));

describe('standards.js: the answers the steps share', () => {
  test('a full heal makes one auth check, one repo read and one claimed list, with the same lines', () => {
    const repo = makeRepo();
    const stub = makeGhStub({
      repoRead: true,
      labels: desiredLabels(),
      labeled: {
        [CLAIM]: [
          { number: 8, updatedAt: hoursAgo(30), labels: [{ name: CLAIM }, { name: 'status:building' }] },
          { number: 21, updatedAt: hoursAgo(1), labels: [{ name: CLAIM }, { name: 'status:specced' }] },
        ],
      },
    });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 0, `a clean heal, got: ${output}`);
    const calls = ghCalls(stub);
    assert.strictEqual(calls.filter((c) => isCall(c, 'auth', 'status')).length, 1, `one sign-in check, got: ${fmtCalls(calls)}`);
    assert.strictEqual(calls.filter((c) => isCall(c, 'api', 'repos/{owner}/{repo}')).length, 1, `one repo read, got: ${fmtCalls(calls)}`);
    assert.strictEqual(claimLists(stub).length, 1, `one claimed list, got: ${fmtCalls(calls)}`);
    // The origin names alice/repo; stub/repo is the full name the repo read gave.
    assert.deepStrictEqual(
      calls.filter((c) => isCall(c, 'api', '-X', 'POST')).map((c) => c[3]),
      ['repos/stub/repo/rulesets', 'repos/stub/repo/rulesets'],
      `both rulesets made on that read's full name, got: ${fmtCalls(calls)}`,
    );
    assert.ok(output.includes('claims: released 1 stale'), `the release still runs, got: ${output}`);
    assert.ok(output.includes('claims: flipped 1 claimed'), `and so does the flip, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a stale claim on a specced issue is released and never flipped to building from the shared list', () => {
    const repo = makeRepo();
    const stub = makeGhStub({
      labels: desiredLabels(),
      labeled: { [CLAIM]: [{ number: 30, updatedAt: hoursAgo(30), labels: [{ name: CLAIM }, { name: 'status:specced' }] }] },
    });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 0, `a clean heal, got: ${output}`);
    const edits = issueEdits(stub);
    assert.strictEqual(edits.length, 1, `the release alone: the issue it unclaimed is no claim the flip may read, got: ${fmtCalls(edits)}`);
    assert.ok(edits[0].includes('--remove-label') && edits[0].includes(CLAIM), `the release, got: ${fmtCalls(edits)}`);
    assert.ok(!output.includes('claims: flipped'), `no flip line, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });
});
