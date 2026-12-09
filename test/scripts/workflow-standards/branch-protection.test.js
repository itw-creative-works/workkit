// Tests for standards.js: branch protection.
// The shared prologue is ./helpers.js.

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  cleanup, makeRepo, makeGhStub, ghCalls, putOf, runScript,
} = require('./helpers');
const { PUT_DENIED } = require('./standards-answers');

describe('standards.js: branch protection', () => {
  test('case 5: with none set and main holding no workkit-checks.yml yet, asks GitHub to require checks / test, the check its caller will report', () => {
    const repo = makeRepo();
    const stub = makeGhStub({ repoRead: true, protection: 'absent' });
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.ok(output.includes('protection: main now requires the checks / test check'), `applied, got: ${output}`);
    const put = ghCalls(stub).find((c) => c.includes('api') && c.includes('PUT'));
    assert.ok(put, 'a PUT went to the protection endpoint');
    assert.ok(put.join(' ').includes('repos/stub/repo/branches/main/protection'), `right endpoint, got: ${put.join(' ')}`);
    assert.ok(!ghCalls(stub).some((c) => c[0] === 'repo'), 'the repo is read over REST, never the GraphQL gh repo view a cloud session refuses');
    const body = putOf(stub);
    assert.deepStrictEqual(body.required_status_checks.contexts, ['checks / test'], 'requires the caller\'s check, never test, which nothing swaps later');
    assert.strictEqual(body.enforce_admins, false, 'admins stay exempt, so the direct path keeps working');
    cleanup(repo); cleanup(stub.dir);
  });

  test('a GET that fails for any reason but 404 writes nothing', () => {
    // "protected but unreadable" (rate limit, outage) must not be answered by
    // PUTting the minimal payload over whatever configuration exists.
    const repo = makeRepo();
    const stub = makeGhStub({ repoRead: true, protection: 'unreadable' });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(!ghCalls(stub).some((c) => c.includes('PUT')), `no PUT after an unexplained GET failure, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('an existing protection is left exactly as found', () => {
    const repo = makeRepo();
    const stub = makeGhStub({ repoRead: true, protection: 'present' });
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.ok(output.includes('protection: main already protected'), `reported as a skip, got: ${output}`);
    assert.ok(!ghCalls(stub).some((c) => c.includes('PUT')), 'no PUT: never overwrites a configured protection');
    cleanup(repo); cleanup(stub.dir);
  });

  test('a rejected protection is a quiet skip ending on gh\'s reason, never a failed heal', () => {
    const repo = makeRepo();
    const stub = makeGhStub({ repoRead: true, protection: 'denied' });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 0, 'exit 0: advisory by design');
    assert.ok(output.includes(`protection: not applied to main (needs admin, and GitHub enforces it on private repos only on paid plans): ${PUT_DENIED}\n`), `says so quietly, with gh's reason, got: ${output}`);
    assert.ok(!output.includes('not fully standardized'), 'needs_attention untouched');
    cleanup(repo); cleanup(stub.dir);
  });
});
