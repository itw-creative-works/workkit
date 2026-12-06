// Tests for workflow/lib/run.js's output cap: a program printing past Node's 1 MiB default
// keeps its whole output through spawnSync and execFileSync, and a caller's own cap still wins.

const assert = require('node:assert/strict');
const { describe, test, SPAWN_DEADLINE } = require('../lib/harness');
const { spawnSync, execFileSync } = require('../../workflow/lib/run');

// Past Node's 1 MiB default, as `git show HEAD:package-lock.json` prints in an Expo brand.
const BIG = 3 * 1024 * 1024;
const PRINT_BIG = ['-e', `process.stdout.write('x'.repeat(${BIG}))`];

describe('run.js: output past 1 MiB', () => {
  test('spawnSync of a program printing 3 MiB returns all of it with status 0', () => {
    const res = spawnSync('node', PRINT_BIG, { encoding: 'utf8', timeout: SPAWN_DEADLINE });
    assert.strictEqual(res.status, 0, `the run's error, if any: ${res.error}`);
    assert.strictEqual(res.stdout.length, BIG, 'every byte the child wrote');
  });

  test('execFileSync of a program printing 3 MiB returns all of it', () => {
    const out = execFileSync('node', PRINT_BIG, { encoding: 'utf8', timeout: SPAWN_DEADLINE });
    assert.strictEqual(out.length, BIG, 'every byte the child wrote');
  });

  test('a caller\'s own maxBuffer still wins: 3 MiB past a 1 KiB cap fails the run', () => {
    const res = spawnSync('node', PRINT_BIG, { encoding: 'utf8', timeout: SPAWN_DEADLINE, maxBuffer: 1024 });
    assert.strictEqual(res.error && res.error.code, 'ENOBUFS', `the caller's cap held, got: ${res.error}`);
    assert.notStrictEqual(res.status, 0, 'the run is not a success');
  });
});
