// Tests for hooks/engine.js's run($, argv, init): a $.process.run result whose output the
// engine cut is answered as a failed run, and a whole one is handed back as it came.

const assert = require('node:assert/strict');
const path = require('path');
const { describe, test } = require('../lib/harness');
const { runResult } = require('../lib/mods-inputs');

const { run } = require(path.join(__dirname, '..', '..', 'hooks', 'engine.js'));

/** A stand-in $ whose process.run resolves `result` for any call. */
const dollarOf = (result) => ({ process: { run: async () => result } });

const ARGV = ['git', 'show', 'HEAD:package-lock.json'];

describe('engine: run', () => {
  test('a result marked isStdoutTruncated answers exit code 1 and a stderr line naming the program', async () => {
    const cut = { ...runResult({ exitCode: 0, stdout: '{"name":"half a lockf', stderr: '' }), isStdoutTruncated: true };
    const res = await run(dollarOf(cut), ARGV, { cwd: '/w/repo' });
    assert.strictEqual(res.exitCode, 1, 'a cut output is a failed run');
    assert.match(res.stderr, /git/, `the line names the program, got: ${res.stderr}`);
  });

  test('a result marked isStderrTruncated, its stdout whole, answers exit code 1 and a stderr line naming the program', async () => {
    const cut = { ...runResult({ exitCode: 0, stdout: '{"name":"remy"}\n', stderr: '' }), isStderrTruncated: true };
    const res = await run(dollarOf(cut), ARGV, { cwd: '/w/repo' });
    assert.strictEqual(res.exitCode, 1, 'a cut stderr is a failed run');
    assert.match(res.stderr, /git/, `the line names the program, got: ${res.stderr}`);
  });

  test('an untruncated result is returned unchanged', async () => {
    const whole = runResult({ exitCode: 0, stdout: '{"name":"remy"}\n', stderr: 'a warning\n' });
    const res = await run(dollarOf(whole), ARGV, { cwd: '/w/repo' });
    assert.deepStrictEqual(res, runResult({ exitCode: 0, stdout: '{"name":"remy"}\n', stderr: 'a warning\n' }));
  });
});
