// Tests for workflow/lib/io.js: the `run` of `ioIn(env)`, a real program run the way the engine's
// $.process.run answers, as the git hooks' judge and the gh shim's gate read it.

const assert = require('node:assert/strict');
const {
  describe, test, mkTmp,
} = require('../lib/harness');
const { nodeHomeEnv } = require('../lib/platform');
const { ioIn } = require('../../workflow/lib/io');
const { MAX_BUFFER } = require('../../workflow/lib/run');

// Past Node's 1 MiB spawnSync default, as `git show HEAD:package-lock.json` prints in an Expo brand.
const BIG = 3 * 1024 * 1024;

describe('io.js: run', () => {
  test('a child printing more than 1 MiB to stdout exits 0 with its whole output', async () => {
    const { run } = ioIn(nodeHomeEnv(mkTmp('lib-io-home-')));
    const res = await run(['node', '-e', `process.stdout.write('x'.repeat(${BIG}))`]);
    assert.strictEqual(res.exitCode, 0, `the run's error, if any: ${res.stderr.slice(0, 200)}`);
    assert.strictEqual(res.stdout.length, BIG, 'every byte the child wrote');
  });

  test('a child printing past the cap is a failed run, as the engine answers one: exit 1, started, the program named', async () => {
    const { run } = ioIn(nodeHomeEnv(mkTmp('lib-io-home-')));
    const res = await run(['node', '-e', `process.stdout.write('x'.repeat(${MAX_BUFFER + 1}))`]);
    assert.strictEqual(res.exitCode, 1, `a cut output is a failed run, stderr: ${res.stderr.slice(0, 200)}`);
    assert.strictEqual(res.isStarted, true, 'the child started');
    assert.match(res.stderr, /node/, `the line names the program, got: ${res.stderr.slice(0, 200)}`);
  });
});
