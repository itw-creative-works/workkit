// Tests for workflow/changelog/job.js run as a program: the retired CHANGELOG
// linter copies, whether a workflow text runs one, and checks.yml as the heal
// writes it. Started by path: the heal and the commit gate both ask it.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const { describe, test, mkTmp, SPAWN_DEADLINE } = require('../lib/harness');
const { SYSTEM_PATH, stubToolJs, joinPath } = require('../lib/platform');
const { recordArgvJs, readArgv } = require('../lib/argv-log');

const ROOT = path.join(__dirname, '..', '..');
const JOB = path.join(ROOT, 'workflow', 'changelog', 'job.js');
const HOME = mkTmp('cl-job-home-');

/** `node job.js <args>`: its exit code, stdout and stderr. */
const job = (args, { input, cwd, env = { PATH: SYSTEM_PATH, HOME } } = {}) => {
  const res = spawnSync(process.execPath, [JOB, ...args], { cwd, input, env, encoding: 'utf8', timeout: SPAWN_DEADLINE });
  assert.notStrictEqual(res.status, null, `the job finished (no timeout): ${res.error || ''}`);
  return { code: res.status, out: res.stdout || '', err: res.stderr || '' };
};

const cleanup = (dir) => fs.rmSync(dir, { recursive: true, force: true });

describe('changelog-job: the program', () => {
  test('no mode, an unknown one, or names with no file: the usage line on stderr and 64', () => {
    for (const args of [[], ['bogus'], ['names']]) {
      const { code, out, err } = job(args);
      assert.strictEqual(code, 64, `${JSON.stringify(args)}: exit 64, stderr: ${err}`);
      assert.strictEqual(out, '', `${JSON.stringify(args)}: nothing on stdout`);
      assert.ok(err.startsWith('changelog-job: usage: '), `${JSON.stringify(args)}: the usage line, got: ${err}`);
    }
  });

  test('copies names the linter copies, both of them, one per line', () => {
    const { code, out, err } = job(['copies']);
    assert.strictEqual(code, 0, `it answers, stderr: ${err}`);
    assert.strictEqual(out, '.github/changelog-lint.cjs\n.github/changelog-lint.js\n', 'the two names');
  });
});

describe('changelog-job names: what runs the copy', () => {
  test('a comment naming the copy is not a run of it; a run: line is', () => {
    const names = (text) => job(['names', '-'], { input: text }).code;
    assert.strictEqual(names('# changelog.js the heal vendors to .github/changelog-lint.js on every run.\njobs:\n'), 1, 'a column-0 comment');
    assert.strictEqual(names('jobs:\n  x:\n    steps:\n      # node .github/changelog-lint.cjs was here\n      - run: npm test\n'), 1, 'an indented comment');
    assert.strictEqual(names('jobs:\n  x:\n    steps:\n      - run: node .github/changelog-lint.cjs CHANGELOG.md\n'), 0, 'a run: line');
    assert.strictEqual(names('jobs:\r\n  x:\r\n    steps:\r\n      - run: node .github/changelog-lint.js\r\n'), 0, 'a run: line in a CRLF file');
  });

  test('`names -` reads the text from its own stdin; a file argument, the file; a copy argument asks for that copy alone', () => {
    const runs = 'jobs:\n  x:\n    steps:\n      - run: node .github/changelog-lint.cjs CHANGELOG.md\n';
    const hit = job(['names', '-', '.github/changelog-lint.cjs'], { input: runs });
    assert.strictEqual(hit.code, 0, `a text naming the copy, stderr: ${hit.err}`);
    assert.strictEqual(job(['names', '-', '.github/changelog-lint.js'], { input: runs }).code, 1, 'a text naming another copy');
    assert.strictEqual(job(['names', '-'], { input: 'jobs:\n  x:\n    steps:\n      - run: npm test\n' }).code, 1, 'a text naming no copy');
    const dir = mkTmp('cl-job-');
    const file = path.join(dir, 'checks.yml');
    fs.writeFileSync(file, runs);
    assert.strictEqual(job(['names', file, '.github/changelog-lint.cjs'], { input: '' }).code, 0, 'a file argument reads the file');
    cleanup(dir);
  });

  test('an input it cannot read is its own code, never a yes or a no: names 2, rewrite 1', () => {
    const dir = mkTmp('cl-job-');
    const missing = path.join(dir, 'missing.yml');
    const names = job(['names', missing]);
    assert.strictEqual(names.code, 2, `an unread file is 2, stderr: ${names.err}`);
    assert.ok(names.err.startsWith('changelog-job: cannot read '), `it says so, got: ${names.err}`);
    cleanup(dir);
    const w = branchWorld({ answer: 'develop' });
    const rewrite = job(['rewrite', missing], { cwd: w.repo, env: w.env });
    assert.strictEqual(rewrite.code, 1, `an unread template is 1, stderr: ${rewrite.err}`);
    assert.strictEqual(rewrite.out, '', 'and prints no caller');
    cleanup(w.dir);
  });
});

// A template naming the default branch twice, for the rewrite to fill in.
const TEMPLATE = 'on:\n  push:\n    branches: [__DEFAULT_BRANCH__]\n# runs on __DEFAULT_BRANCH__\n';
const filled = (branch) => TEMPLATE.split('__DEFAULT_BRANCH__').join(branch);

/**
 * A repo whose origin/HEAD names trunk unless `originHead` is false, and a gh
 * on PATH answering `answer` to the REST read (no gh when it is null).
 */
function branchWorld({ answer, originHead = true }) {
  const dir = mkTmp('cl-job-branch-');
  const repo = path.join(dir, 'repo');
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(repo);
  fs.mkdirSync(bin);
  const git = (...args) => assert.strictEqual(spawnSync('git', args, { cwd: repo, encoding: 'utf8' }).status, 0, `git ${args.join(' ')}`);
  git('init', '-q');
  git('remote', 'add', 'origin', 'https://example.invalid/acme/repo.git');
  if (originHead) git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk');
  const log = path.join(dir, 'gh.log');
  if (answer !== null) {
    stubToolJs(bin, 'gh', [
      recordArgvJs(JSON.stringify(log)),
      answer === 'fail' ? 'process.exitCode = 1;' : `process.stdout.write(${JSON.stringify(`${answer}\n`)});`,
    ].join('\n'));
  }
  const template = path.join(dir, 'checks.yml');
  fs.writeFileSync(template, TEMPLATE);
  const asked = () => readArgv(log);
  return { dir, repo, template, asked, env: { PATH: joinPath(bin, SYSTEM_PATH), HOME } };
}

/** `rewrite <template>` at a branchWorld's repo. */
const rewriteAt = (opts) => {
  const w = branchWorld(opts);
  const res = job(['rewrite', w.template], { cwd: w.repo, env: w.env });
  const asked = w.asked();
  cleanup(w.dir);
  return { ...res, asked };
};

describe('changelog-job rewrite: the default branch the caller and branch protection share', () => {
  test('GitHub\'s answer wins over origin/HEAD, read as branch protection reads it, at every placeholder', () => {
    const { code, out, err, asked } = rewriteAt({ answer: 'develop' });
    assert.strictEqual(code, 0, `exit 0, stderr: ${err}`);
    assert.strictEqual(out, filled('develop'), 'the template on GitHub\'s default branch');
    assert.deepStrictEqual(asked, [['api', 'repos/{owner}/{repo}', '--jq', '.default_branch']], 'one REST read of the repo');
  });

  test('no answer from GitHub (gh failing, empty, or absent): origin/HEAD\'s branch', () => {
    for (const answer of ['fail', '', null]) {
      const { out, err } = rewriteAt({ answer });
      assert.strictEqual(out, filled('trunk'), `gh ${answer === null ? 'absent' : JSON.stringify(answer)}: origin/HEAD, stderr: ${err}`);
    }
  });

  test('neither GitHub nor origin/HEAD: 2 naming the fix, never a guessed main', () => {
    for (const answer of ['fail', '', null]) {
      const what = `gh ${answer === null ? 'absent' : JSON.stringify(answer)}`;
      const { code, out, err } = rewriteAt({ answer, originHead: false });
      assert.strictEqual(code, 2, `${what}: exit 2`);
      assert.strictEqual(out, '', `${what}: and no caller`);
      assert.ok(err.startsWith('changelog-job: no default branch: ') && err.includes('git remote set-head origin -a'), `${what}: the line names the fix, got: ${err}`);
    }
  });
});
