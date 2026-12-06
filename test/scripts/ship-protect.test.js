// Tests for workflow/ship/protect.js (`workkit ship protect <branch>`): when the
// named branch carries the kit's caller, the default branch's required `test` is
// swapped for `checks / test`. Each case runs the verb in a scratch repo on the
// heal suites' recording gh stand-in (makeGhStub).

const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { SYSTEM_PATH, NODE_DIR, joinPath } = require('../lib/platform');
const { OLD_CHECKS, CALLER, OLDER_CALLER } = require('../lib/checks-template');
const {
  WORKFLOW_DIR, makeRepo, kitRepo, PROTECTED, makeGhStub, ghCalls, patchOf, heal,
} = require('./workflow-standards/helpers');

const PROTECT = path.join(WORKFLOW_DIR, 'ship', 'protect.js');

const OK_LINE = 'protection: main now requires checks / test in place of test, the check the kit\'s caller reports';
const FLAG_LINE = 'protection: main still requires test, which the kit\'s caller reports as checks / test, so merges wait on it; swap it in the branch protection settings';

/** `node workflow/ship/protect.js <args>` from <repo>, the stub's gh first on PATH. */
const protect = (repo, stub, args) => {
  const res = heal(args, { ...process.env, PATH: joinPath(stub.binDir, SYSTEM_PATH, NODE_DIR) }, { engine: PROTECT, cwd: repo });
  return { code: res.status, output: `${res.stdout || ''}${res.stderr || ''}` };
};

const writes = (stub) => ghCalls(stub).filter((c) => c.includes('PATCH') || c.includes('PUT'));
const checksReads = (stub) => ghCalls(stub).map((c) => c.join(' ')).filter((c) => c.includes('contents/.github/workflows/checks.yml'));

describe('ship protect: the swap', () => {
  test('case 10: a branch carrying the caller, main requiring test beside lint: the required checks alone patched to checks / test, app and lint kept, the ok line, exit 0', () => {
    const repo = makeRepo();
    const stub = makeGhStub({ repoRead: true, protection: 'present', remoteChecks: CALLER, protectionBody: PROTECTED });
    const { code, output } = protect(repo, stub, ['issue/7-x']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    const patch = ghCalls(stub).find((c) => c.includes('PATCH'));
    assert.ok(patch && patch.join(' ').includes('repos/stub/repo/branches/main/protection/required_status_checks'), `main's required checks are patched, got: ${JSON.stringify(ghCalls(stub))}`);
    assert.ok(!ghCalls(stub).some((c) => c.includes('PUT')), 'no PUT');
    assert.deepStrictEqual(patchOf(stub), { checks: [{ context: 'checks / test', app_id: 15368 }, { context: 'lint' }] }, 'test renamed with its app kept, lint kept');
    assert.ok(output.includes(OK_LINE), `the ok line, got: ${output}`);
  });

  test('case 11: the caller is read at the pull request\'s branch, never at main', () => {
    const repo = makeRepo();
    const stub = makeGhStub({ repoRead: true, protection: 'present', remoteChecks: CALLER, protectionBody: PROTECTED });
    protect(repo, stub, ['issue/7-x']);
    const reads = checksReads(stub);
    assert.ok(reads.some((c) => c.includes('checks.yml?ref=issue%2F7-x')), `read at the branch, got: ${reads.join(' | ')}`);
    assert.strictEqual(reads.some((c) => c.includes('checks.yml?ref=main')), false, `never at main, got: ${reads.join(' | ')}`);
  });

  test('case 12: main carrying an older version of the caller, `ship protect main` swaps it, the ok line, exit 0', () => {
    const repo = makeRepo();
    const stub = makeGhStub({ repoRead: true, protection: 'present', remoteChecks: OLDER_CALLER, protectionBody: PROTECTED });
    const { code, output } = protect(repo, stub, ['main']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(patchOf(stub), { checks: [{ context: 'checks / test', app_id: 15368 }, { context: 'lint' }] }, 'swapped');
    assert.ok(output.includes(OK_LINE), `the ok line, got: ${output}`);
  });

  test('case 14: a refused PATCH prints the heal\'s still-requires-test warning, exit 1', () => {
    const repo = makeRepo();
    const stub = makeGhStub({ repoRead: true, protection: 'present', remoteChecks: CALLER, protectionBody: PROTECTED, patchFails: true });
    const { code, output } = protect(repo, stub, ['issue/7-x']);
    assert.strictEqual(code, 1, `exit 1, got: ${output}`);
    assert.ok(output.includes(FLAG_LINE), `the warning, got: ${output}`);
  });
});

describe('ship protect: nothing to swap', () => {
  test('case 13: a branch with no checks.yml, or with the old copy: nothing written, no protection: line, exit 0', () => {
    for (const [what, remoteChecks] of [['no checks.yml', null], ['the old copy', OLD_CHECKS]]) {
      const repo = makeRepo();
      const stub = makeGhStub({ repoRead: true, protection: 'present', remoteChecks, protectionBody: PROTECTED });
      const { code, output } = protect(repo, stub, ['issue/7-x']);
      assert.strictEqual(code, 0, `${what}: exit 0, got: ${output}`);
      assert.deepStrictEqual(writes(stub), [], `${what}: nothing written`);
      assert.strictEqual(output.includes('protection:'), false, `${what}: no protection: line, got: ${output}`);
    }
  });

  test('case 15: a protection on checks / test, or with no test: nothing written, exit 0', () => {
    for (const checks of [['checks / test', 'lint'], ['lint']]) {
      const repo = makeRepo();
      const body = JSON.stringify({ required_status_checks: { strict: false, contexts: checks } });
      const stub = makeGhStub({ repoRead: true, protection: 'present', remoteChecks: CALLER, protectionBody: body });
      const { code, output } = protect(repo, stub, ['issue/7-x']);
      assert.strictEqual(code, 0, `${checks}: exit 0, got: ${output}`);
      assert.deepStrictEqual(writes(stub), [], `${checks}: nothing written`);
    }
  });

  test('case 16: no protection (a 404): no PUT, exit 0', () => {
    const repo = makeRepo();
    const stub = makeGhStub({ repoRead: true, protection: 'absent', remoteChecks: CALLER });
    const { code, output } = protect(repo, stub, ['issue/7-x']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    assert.deepStrictEqual(writes(stub), [], 'no protection created');
  });

  test('case 17: the kit\'s own checkout: the protection read, no PATCH, exit 0', () => {
    const repo = kitRepo();
    const stub = makeGhStub({ repoRead: true, protection: 'present', remoteChecks: CALLER, protectionBody: PROTECTED });
    const { code, output } = protect(repo, stub, ['issue/7-x']);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
    const calls = ghCalls(stub).map((c) => c.join(' '));
    assert.strictEqual(calls.some((c) => c.endsWith('/branches/main/protection')), true, `the protection was read, got: ${calls.join(' | ')}`);
    assert.deepStrictEqual(writes(stub), [], `the kit keeps test, got: ${output}`);
  });
});

describe('ship protect: refused before gh', () => {
  test('case 18: a repo with no settings file, and one saying enabled false: the not-participating line, exit 1, gh never asked', () => {
    for (const [what, settings] of [['no .workkit/settings.json', null], ['"enabled": false', '{\n  "enabled": false\n}\n']]) {
      const repo = makeRepo({ settings });
      const stub = makeGhStub({ repoRead: true, protection: 'present', remoteChecks: CALLER, protectionBody: PROTECTED });
      const { code, output } = protect(repo, stub, ['issue/7-x']);
      assert.strictEqual(code, 1, `${what}: exit 1, got: ${output}`);
      assert.ok(output.includes('is not a participating repo'), `${what}: says so, got: ${output}`);
      assert.deepStrictEqual(ghCalls(stub), [], `${what}: gh never asked`);
    }
  });

  test('case 19: no argument, or two: the usage line, exit 2, gh never asked', () => {
    for (const args of [[], ['main', 'issue/7-x']]) {
      const repo = makeRepo();
      const stub = makeGhStub({ repoRead: true, protection: 'present', remoteChecks: CALLER, protectionBody: PROTECTED });
      const { code, output } = protect(repo, stub, args);
      assert.strictEqual(code, 2, `[${args}]: exit 2, got: ${output}`);
      assert.ok(output.includes('usage: workkit ship protect <branch>'), `[${args}]: the usage line, got: ${output}`);
      assert.deepStrictEqual(ghCalls(stub), [], `[${args}]: gh never asked`);
    }
  });
});
