// Tests for standards.js: branch protection.
// The shared prologue is ./helpers.js.

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  cleanup, makeRepo, kitRepo, PROTECTED, makeGhStub, ghCalls, putOf, patchOf, runScript,
} = require('./helpers');
const {
  OLD_CHECKS, CALLER, OLDER_CALLER, kitCallerOn,
} = require('../../lib/checks-template');

// A checks.yml whose `checks` job runs steps of its own, so GitHub reports it as `checks`.
const OWN_STEPS = [
  'name: checks',
  'on:',
  '  pull_request:',
  'jobs:',
  '  checks:',
  '    runs-on: ubuntu-latest',
  '    steps:',
  '      - run: npm test',
  '',
].join('\n');

const WAIT_LINE = 'protection: main keeps requiring test until the kit\'s caller is on main; the heal after that, or the ship of a pull request that brings the caller, swaps it for checks / test';
const WAITS = 'keeps requiring test until';

const putChecks = (stub) => putOf(stub).required_status_checks.contexts;

describe('standards.js: branch protection', () => {
  test('case 5: with none set and main\'s workkit-checks.yml carrying the caller, reads that file and asks GitHub to require the caller\'s checks / test check', () => {
    const repo = makeRepo();
    const stub = makeGhStub({ repoRead: true, protection: 'absent', remoteChecks: CALLER });
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.ok(ghCalls(stub).some((c) => c.join(' ').includes('contents/.github/workflows/workkit-checks.yml')), `main's workkit-checks.yml was read, got: ${JSON.stringify(ghCalls(stub))}`);
    assert.ok(output.includes('protection: main now requires the checks / test check'), `applied, got: ${output}`);
    const put = ghCalls(stub).find((c) => c.includes('api') && c.includes('PUT'));
    assert.ok(put, 'a PUT went to the protection endpoint');
    assert.ok(put.join(' ').includes('repos/stub/repo/branches/main/protection'), `right endpoint, got: ${put.join(' ')}`);
    assert.ok(!ghCalls(stub).some((c) => c[0] === 'repo'), 'the repo is read over REST, never the GraphQL gh repo view a cloud session refuses');
    const body = putOf(stub);
    assert.deepStrictEqual(body.required_status_checks.contexts, ['checks / test'], 'requires exactly the check the caller reports: its job `checks` running ci.yml\'s `test`');
    assert.strictEqual(body.enforce_admins, false, 'admins stay exempt, so the direct path keeps working');
    cleanup(repo); cleanup(stub.dir);
  });

  test('case 5: with none set and main holding no workkit-checks.yml or the old copy, asks GitHub to require test, the check main reports', () => {
    for (const [what, remoteChecks] of [['no workkit-checks.yml on main', null], ['the old copy on main', OLD_CHECKS]]) {
      const repo = makeRepo();
      const stub = makeGhStub({ repoRead: true, protection: 'absent', remoteChecks });
      const { output } = runScript(repo, { pathPrefix: stub.binDir });
      assert.ok(output.includes('protection: main now requires the test check'), `${what}: applied, got: ${output}`);
      assert.deepStrictEqual(putChecks(stub), ['test'], `${what}: requires test`);
      cleanup(repo); cleanup(stub.dir);
    }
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

  test('a rejected protection is a quiet skip, never a failed heal', () => {
    const repo = makeRepo();
    const stub = makeGhStub({ repoRead: true, protection: 'denied' });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 0, 'exit 0: advisory by design');
    assert.ok(output.includes('protection: not applied'), `says so quietly, got: ${output}`);
    assert.ok(!output.includes('not fully standardized'), 'needs_attention untouched');
    cleanup(repo); cleanup(stub.dir);
  });
});

describe('standards.js: a protection still requiring the copy\'s `test` check', () => {
  test('case 3: main carrying the caller, read at ref=main: `test` is swapped for `checks / test`, every other check kept, in one line, no wait line', () => {
    const repo = makeRepo();
    const stub = makeGhStub({ repoRead: true, protection: 'present', remoteChecks: CALLER, protectionBody: PROTECTED });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.ok(ghCalls(stub).some((c) => c.join(' ').includes('contents/.github/workflows/workkit-checks.yml?ref=main')), 'main\'s file was read');
    const patch = ghCalls(stub).find((c) => c.includes('PATCH'));
    assert.ok(patch && patch.join(' ').includes('repos/stub/repo/branches/main/protection/required_status_checks'), `the required checks alone are patched, got: ${JSON.stringify(ghCalls(stub))}`);
    assert.ok(!ghCalls(stub).some((c) => c.includes('PUT')), 'no PUT: the rest of the protection stands');
    assert.deepStrictEqual(patchOf(stub), { checks: [{ context: 'checks / test', app_id: 15368 }, { context: 'lint' }] }, 'test renamed with its app kept, lint kept, an app_id of null left out');
    const said = output.split('\n').filter((l) => l.includes('protection: main'));
    assert.strictEqual(said.length, 1, `one line, got: ${said.join(' | ')}`);
    assert.ok(said[0].includes('now requires checks / test in place of test'), `it says what changed, got: ${said[0]}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('case 4: main carrying an older version of the caller: swapped all the same, the ok line, no wait line', () => {
    const repo = makeRepo();
    const stub = makeGhStub({ repoRead: true, protection: 'present', remoteChecks: OLDER_CALLER, protectionBody: PROTECTED });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(patchOf(stub), { checks: [{ context: 'checks / test', app_id: 15368 }, { context: 'lint' }] }, 'the PATCH');
    assert.ok(output.includes('protection: main now requires checks / test in place of test'), `the ok line, got: ${output}`);
    assert.strictEqual(output.includes(WAITS), false, `no wait line, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('case 2: a protection already on `checks / test`, or with no `test`, is left as found, with no wait line', () => {
    for (const [checks, remoteChecks] of [[['checks / test', 'lint'], CALLER], [['lint'], CALLER], [['lint'], null]]) {
      const repo = makeRepo();
      const body = JSON.stringify({ required_status_checks: { strict: false, contexts: checks } });
      const stub = makeGhStub({ repoRead: true, protection: 'present', remoteChecks, protectionBody: body });
      const { output } = runScript(repo, { pathPrefix: stub.binDir });
      const what = `${checks}, ${remoteChecks === null ? 'no workkit-checks.yml' : 'the caller'} on main`;
      assert.ok(!ghCalls(stub).some((c) => c.includes('PATCH') || c.includes('PUT')), `${what}: nothing written, got: ${output}`);
      assert.ok(output.includes('protection: main already protected'), `${what}: a skip, got: ${output}`);
      assert.strictEqual(output.includes(WAITS), false, `${what}: no wait line, got: ${output}`);
      cleanup(repo); cleanup(stub.dir);
    }
  });

  test('a protection already requiring checks / test and main holding only the old checks.yml: left as found, and the old name is never read', () => {
    const repo = makeRepo();
    const body = JSON.stringify({ required_status_checks: { strict: false, contexts: ['checks / test', 'lint'] } });
    const stub = makeGhStub({ repoRead: true, protection: 'present', remoteChecks: null, remoteRetired: CALLER, protectionBody: body });
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.deepStrictEqual(ghCalls(stub).filter((c) => c.includes('PATCH') || c.includes('PUT')), [], `nothing written, got: ${output}`);
    assert.deepStrictEqual(ghCalls(stub).filter((c) => c.join(' ').includes('contents/.github/workflows/checks.yml')), [], 'no read of the caller\'s old name');
  });

  test('a protection naming `test` only in contexts is swapped there, both names never doubled', () => {
    const repo = makeRepo();
    const body = JSON.stringify({ required_status_checks: { contexts: ['test', 'checks / test'] } });
    const stub = makeGhStub({ repoRead: true, protection: 'present', remoteChecks: CALLER, protectionBody: body });
    runScript(repo, { pathPrefix: stub.binDir });
    assert.deepStrictEqual(patchOf(stub), { checks: [{ context: 'checks / test' }] }, 'one checks / test');
    cleanup(repo); cleanup(stub.dir);
  });

  test('a refused swap is a warning naming the fix, and flags the run', () => {
    const repo = makeRepo();
    const stub = makeGhStub({ repoRead: true, protection: 'present', remoteChecks: CALLER, protectionBody: PROTECTED, patchFails: true });
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.ok(output.includes('protection: main still requires test, which the kit\'s caller reports as checks / test'), `warned, got: ${output}`);
    assert.ok(output.includes('not fully standardized'), 'the run is flagged');
    cleanup(repo); cleanup(stub.dir);
  });

  test('case 1: before main carries the caller (no workkit-checks.yml, the old copy, a checks job with steps of its own), nothing written and the wait line said in place of already protected', () => {
    const table = [['no workkit-checks.yml on main', null], ['the old copy on main', OLD_CHECKS], ['a checks job with steps of its own on main', OWN_STEPS]];
    for (const [what, remoteChecks] of table) {
      const repo = makeRepo();
      const stub = makeGhStub({ repoRead: true, protection: 'present', remoteChecks, protectionBody: PROTECTED });
      const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
      assert.strictEqual(code, 0, `${what}: exit 0, got: ${output}`);
      assert.ok(!ghCalls(stub).some((c) => c.includes('PATCH') || c.includes('PUT')), `${what}: nothing written`);
      assert.ok(output.includes(WAIT_LINE), `${what}: the wait line, got: ${output}`);
      assert.strictEqual(output.includes('protection: main already protected'), false, `${what}: no already protected, got: ${output}`);
      assert.strictEqual(output.includes('not fully standardized'), false, `${what}: the run is not flagged, got: ${output}`);
      cleanup(repo); cleanup(stub.dir);
    }
  });

  test('the wait under QUIET=1, as the session-start heal runs: the wait line still said, the run not flagged', () => {
    const repo = makeRepo();
    const stub = makeGhStub({ repoRead: true, protection: 'present', remoteChecks: null, protectionBody: PROTECTED });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir, env: { QUIET: '1' } });
    assert.ok(output.includes(WAIT_LINE), `the wait line, got: ${output}`);
    assert.strictEqual(code, 0, `exit 0, so the day's heal is done, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });
});

describe('standards.js: protection in the kit\'s own repo, as in any repo', () => {
  test('unprotected, with workkit-checks.yml on main: asks for checks / test', () => {
    const repo = kitRepo();
    const stub = makeGhStub({ repoRead: true, protection: 'absent', remoteChecks: CALLER });
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.ok(output.includes('protection: main now requires the checks / test check'), `applied, got: ${output}`);
    assert.deepStrictEqual(putChecks(stub), ['checks / test'], 'the kit asks for the caller\'s check');
    cleanup(repo); cleanup(stub.dir);
  });

  test('a protection requiring test, with workkit-checks.yml on main: test swapped for checks / test, the swapped line', () => {
    const repo = kitRepo();
    const stub = makeGhStub({ repoRead: true, protection: 'present', remoteChecks: CALLER, protectionBody: PROTECTED });
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.deepStrictEqual(patchOf(stub), { checks: [{ context: 'checks / test', app_id: 15368 }, { context: 'lint' }] }, 'the PATCH');
    assert.ok(output.includes('protection: main now requires checks / test in place of test'), `the swapped line, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('unprotected, with the kit\'s own form on main, ci.yml by local path: asks for checks / test', () => {
    const repo = kitRepo();
    const stub = makeGhStub({ repoRead: true, protection: 'absent', remoteChecks: kitCallerOn('main') });
    runScript(repo, { pathPrefix: stub.binDir });
    assert.deepStrictEqual(putChecks(stub), ['checks / test'], 'the kit\'s own caller reports it too');
    cleanup(repo); cleanup(stub.dir);
  });

  test('a repo that is not the kit, the local form on main: asks for test, since its ./.github/workflows/ci.yml is its own', () => {
    const repo = makeRepo();
    const stub = makeGhStub({ repoRead: true, protection: 'absent', remoteChecks: kitCallerOn('main') });
    runScript(repo, { pathPrefix: stub.binDir });
    assert.deepStrictEqual(putChecks(stub), ['test'], 'no kit caller on main');
    cleanup(repo); cleanup(stub.dir);
  });
});
