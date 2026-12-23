// Tests for safety:commit-gate's logic, preCommitVerdict(facts) in hooks/mods/commit-gate.js: heal
// bookkeeping skips the review and new-file checks, and a heal arm whose tool fails or never starts
// is held by name; `jobRewrite` runs the real `node job.js rewrite`, whose answer is the kit's
// caller on the root's default branch. The shared prologue (repo, facts, texts) is ./helpers.js.

const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  TEMPLATE, PREFIX, T, NOTICE, mkRepo, stage, commit, proveTree,
  judge, denyOf, blocks, passes, realRewrite, startsJob,
} = require('./helpers');
const { callerOn, CALLER_FILE } = require('../../lib/checks-template');

// What the heal writes at workkit-checks.yml: the kit's caller on main, the
// default branch the world's root names unless a case sets another.
const CALLER_JOB = '  checks:\n    uses: itw-creative-works/workkit/.github/workflows/ci.yml@main\n    secrets: inherit\n';
const healedChecks = () => {
  const caller = callerOn('main');
  assert.ok(caller.includes(CALLER_JOB) && caller.includes('    branches: [main]\n'), `the caller calls ci.yml on main, got: ${caller}`);
  return caller;
};

// A repo with package.json committed and `text` (the caller by default) staged at workkit-checks.yml.
const withCaller = (text = healedChecks()) => {
  const r = mkRepo();
  stage(r, 'package.json', '{ "scripts": { "test": "exit 0" } }\n');
  commit(r);
  stage(r, CALLER_FILE, text);
  return r;
};

const HELD = '. Its answer is unknown, so the commit is held; fix what failed, then commit.';

describe('commit-gate: heal bookkeeping skips review + new-file checks (issue #15)', () => {
  test('a first caller, where HEAD has no workkit-checks.yml, is the heal\'s output, no marker: exit 0', async () => {
    const r = withCaller();
    proveTree(r);
    passes(await judge(r, 'chore(workflow): the kit\'s CI caller'), NOTICE.proved, 'the caller added alone needs no review');
  });

  test('workkit-checks.yml written but for a trailing newline, no marker: exit 2', async () => {
    const r = withCaller(`${healedChecks()}\n\n`);
    blocks(await judge(r, 'chore: heal plus blank lines'), T.noReview, 'byte for byte means the trailing newlines too');
  });

  test('a hand edit to the caller undone by the heal, no marker: exit 0', async () => {
    const r = mkRepo();
    stage(r, 'package.json', '{ "scripts": { "test": "exit 0" } }\n');
    stage(r, CALLER_FILE, `${healedChecks()}  extra:\n    uses: someone/else/.github/workflows/x.yml@main\n`);
    commit(r);
    stage(r, CALLER_FILE, healedChecks());
    proveTree(r);
    passes(await judge(r, 'chore(workflow): restore the caller'), NOTICE.proved, 'restoring the caller is the heal\'s output');
  });

  test('the gate asks the changelog job its rewrite by starting job.js with node', async () => {
    const r = withCaller();
    proveTree(r);
    await judge(r, 'chore(workflow): the kit\'s CI caller');
    const modes = new Set(r.calls.run.filter((c) => startsJob(c.argv)).map((c) => c.argv[2]));
    assert.deepStrictEqual([...modes], ['rewrite'], 'the mode the heal arms ask, started as node job.js');
  });

  test('workkit-checks.yml written with one more changed line, no marker: exit 2', async () => {
    const r = withCaller(healedChecks().replace('branches: [main]', 'branches: [develop]'));
    blocks(await judge(r, 'chore: heal plus an edit'), T.noReview, 'only the heal\'s exact rewrite is bookkeeping');
  });

  test('a caller on another branch than the repo\'s default is not the heal\'s output, no marker: exit 2', async () => {
    const r = withCaller();
    r.defaultBranch = 'trunk';
    blocks(await judge(r, 'chore: a caller on main'), T.noReview, 'the rewrite names trunk, the staged file main');
  });
});

describe('commit-gate: a heal-output check whose tool fails is held by name', () => {
  test('a git read that fails inside the rewrite check is named with its stderr, never read as code', async () => {
    const r = withCaller();
    proveTree(r);
    r.failOn = (argv) => (path.basename(argv[0]) === 'git' && argv.includes(`:${CALLER_FILE}`)
      ? { exitCode: 128, stderr: 'fatal: the stub cannot read this folder\n' } : null);
    const deny = denyOf(await judge(r, 'chore(workflow): the kit\'s CI caller'));
    const shape = new RegExp(`^${PREFIX}the workkit-checks\\.yml rewrite check could not run \\(git .+: 128, fatal: the stub cannot read this folder\\)`);
    assert.match(deny, shape, `the check, the command and its stderr are named, got: ${deny}`);
    assert.ok(deny.endsWith(HELD), `the check, the command and its stderr are named, got: ${deny}`);
    assert.ok(!deny.includes('no review has run'), `never the review bounce: ${deny}`);
  });

  test('a tool that did not start inside the rewrite check holds the commit naming the check, the command and did not start', async () => {
    const r = withCaller();
    proveTree(r);
    r.failOn = (argv) => (startsJob(argv) && argv.includes('rewrite')
      ? { isStarted: false, stderr: 'spawn node ENOENT' } : null);
    const deny = denyOf(await judge(r, 'chore(workflow): the kit\'s CI caller'));
    const shape = new RegExp(`^${PREFIX}the workkit-checks\\.yml rewrite check could not run \\(job\\.js rewrite: did not start, spawn node ENOENT\\)`);
    assert.match(deny, shape, `the check, the command and did not start, got: ${deny}`);
    assert.ok(deny.endsWith(HELD), `the check, the command and did not start, got: ${deny}`);
  });

  test('a tool that started and ended with no exit code inside the rewrite check holds the commit naming its exit as null, never a pass', async () => {
    const r = withCaller();
    proveTree(r);
    r.failOn = (argv) => (startsJob(argv) && argv.includes('rewrite')
      ? { exitCode: null, isStarted: true, stdout: '', stderr: '' } : null);
    const deny = denyOf(await judge(r, 'chore(workflow): the kit\'s CI caller'));
    const shape = new RegExp(`^${PREFIX}the workkit-checks\\.yml rewrite check could not run \\(job\\.js rewrite: null\\)`);
    assert.match(deny, shape, `the check, the command and its null exit, got: ${deny}`);
    assert.ok(deny.endsWith(HELD), `the check, the command and its null exit, got: ${deny}`);
  });

  test('no default branch to read holds the commit naming the rewrite and the fix, never a pass or the review bounce', async () => {
    const r = withCaller();
    r.defaultBranch = null;
    proveTree(r);
    const deny = denyOf(await judge(r, 'chore(workflow): the kit\'s CI caller'));
    const shape = new RegExp(`^${PREFIX}the workkit-checks\\.yml rewrite check could not run \\(job\\.js rewrite: 2, changelog-job: no default branch: [^)]*git remote set-head origin -a\\)`);
    assert.match(deny, shape, `held, naming the fix, got: ${deny}`);
    assert.ok(deny.endsWith(HELD), `held, naming the fix, got: ${deny}`);
  });
});

describe('changelog-job rewrite: the caller, its branch the repo\'s', () => {
  test('`node job.js rewrite` prints the template on the root\'s default branch, and fails 2 naming the fix with none', () => {
    const on = realRewrite(undefined, 'trunk');
    assert.strictEqual(on.exitCode, 0, `exit 0, stderr: ${on.stderr}`);
    assert.strictEqual(on.stdout, callerOn('trunk'), 'the caller on trunk');
    const none = realRewrite(undefined, null);
    assert.strictEqual(none.exitCode, 2, 'no branch is 2');
    assert.strictEqual(none.stdout, '', 'and prints no caller');
    assert.ok(none.stderr.includes('git remote set-head origin -a'), `it names the fix, got: ${none.stderr}`);
    assert.strictEqual(realRewrite(TEMPLATE, 'main').stdout, healedChecks(), 'a template named by path reads the same');
  });
});
