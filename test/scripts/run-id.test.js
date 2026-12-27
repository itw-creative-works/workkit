// Tests for workflow/lib/run-id.js: a run's id, a process id with that process's start (runId), the start read as text
// (procStart: /proc on Linux, ps on macOS), whether the run an id names still goes (runAlive): that process id alive and,
// for an id with a start, the same start, so a later process that takes the id is never the old run; and the runs a
// program stands in, read off WORKKIT_RUN (runsOf).
// The start on Windows, read through script-shell.exe, and the id a deploy event forms: script-shell-deploy.test.js.

const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, start } = require('../lib/harness');
const { IS_WINDOWS, spawnSync } = require('../lib/platform');
const { deadPid, STAYS } = require('../lib/supervise');

const {
  runId, procStart, runAlive, runsOf,
} = require(path.join(__dirname, '..', '..', 'workflow', 'lib', 'run-id.js'));

// On Windows a start is read through script-shell.exe, which only npm's script shell suites build.
const NO_EXE = IS_WINDOWS && 'Windows reads a start through script-shell.exe; its cases are test/scripts/script-shell-deploy.test.js\'s';

describe('run-id: runId', () => {
  test('a process id and its start make <pid>-<start>, one word whatever spaces the start holds; with no start the id is the process id alone', () => {
    assert.strictEqual(runId(4242, 'Sun Dec  1 09:14:03 2026'), '4242-Sun_Dec_1_09:14:03_2026', 'macOS\'s ps start');
    assert.strictEqual(runId(4242, '2026-12-01T09:14:03.1234567Z'), '4242-2026-12-01T09:14:03.1234567Z', 'script-shell.exe\'s start');
    assert.strictEqual(runId(4242, '87211'), '4242-87211', '/proc\'s start');
    assert.strictEqual(runId(4242, null), '4242');
  });
});

describe('run-id: procStart and runAlive over real processes', { skip: NO_EXE }, () => {
  test('procStart reads a running process\'s start as text, the same each time, and null for a process id with no process', () => {
    const first = procStart(process.pid, spawnSync);
    assert.strictEqual(typeof first, 'string', `a start, got: ${JSON.stringify(first)}`);
    assert.notStrictEqual(first.trim(), '', 'a start with text');
    assert.strictEqual(procStart(process.pid, spawnSync), first, 'the second read');
    assert.strictEqual(procStart(deadPid(), spawnSync), null, 'no process');
  });

  test('case 23: the id of a running process reads alive while it runs, and gone once it ended', async (t) => {
    const child = start(process.execPath, ['-e', STAYS]);
    t.after(() => child.end('SIGKILL'));
    const id = runId(child.pid, procStart(child.pid, spawnSync));
    assert.doesNotMatch(id, /\s/, `the id is one word: ${id}`);
    assert.strictEqual(runAlive(id, spawnSync), true, `while it runs: ${id}`);
    await child.end('SIGKILL');
    assert.strictEqual(runAlive(id, spawnSync), false, `once it ended: ${id}`);
  });

  test('case 24: an id whose process id is alive with another start reads gone', () => {
    assert.strictEqual(runAlive(runId(process.pid, 'a start no process had'), spawnSync), false);
  });

  test('runsOf gives the runs of WORKKIT_RUN outermost first, each bare process id, as a git hook adds one, completed with its process\'s start', () => {
    const own = runId(process.pid, procStart(process.pid, spawnSync));
    assert.deepStrictEqual(runsOf({ WORKKIT_RUN: `4242-Sun_Dec_20_09:14:03_2026 ${process.pid}` }, spawnSync), ['4242-Sun_Dec_20_09:14:03_2026', own]);
  });
});

describe('run-id: a program in no run, and a run Git Bash cannot see', () => {
  test('runsOf is empty with no WORKKIT_RUN', () => {
    assert.deepStrictEqual(runsOf({}, spawnSync), []);
  });

  test('the id a git hook marks its run with under Git Bash is kept as it is, and reads gone, so its record ends at his next message', () => {
    assert.deepStrictEqual(runsOf({ WORKKIT_RUN: 'hook-812-20931' }, spawnSync), ['hook-812-20931']);
    assert.strictEqual(runAlive('hook-812-20931', spawnSync), false);
  });
});

describe('run-id: an id with no start', () => {
  test('case 27: it reads alive while that process id lives, and gone for a process id with no process', () => {
    assert.strictEqual(runAlive(runId(process.pid, null), spawnSync), true, 'this process');
    assert.strictEqual(runAlive(runId(deadPid(), null), spawnSync), false, 'no process');
  });
});
