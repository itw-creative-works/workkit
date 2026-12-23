// Tests for workflow/lib/proc-state.js: ended(), handed the kit's spawnSync, reads
// a running child as not ended, and a child that exited while its parent never
// collects it as ended; pidAlive(), the kit's one rule for a live pid, reads that
// child, a pid no process can have and another user's process (EPERM) as gone.

const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, alive, start, SPAWN_TIMEOUT,
} = require('../lib/harness');
const { IS_WINDOWS, spawnSync } = require('../lib/platform');
const { startNeverCollects, childOf } = require('../lib/never-collects');
const { STAYS } = require('../lib/supervise');

const LIB = path.join(__dirname, '..', '..', 'workflow', 'lib');
const { ended, pidAlive } = require(path.join(LIB, 'proc-state.js'));

/** Whether <pid> still answers signal 0, as a process its parent has yet to collect does. */
const answers = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe('proc-state.js: ended', { skip: IS_WINDOWS && 'Windows has no ended process left for its parent to collect' }, () => {
  test('a running child: false', (t) => {
    const child = start(process.execPath, ['-e', STAYS]);
    t.after(() => child.end('SIGKILL'));
    assert.strictEqual(ended(child.pid, spawnSync), false, `ended(${child.pid}) of a running child`);
  });

  test('a child that exited while its parent, which never collects it, still lives: true, the pid still answering signal 0', async (t) => {
    const parent = startNeverCollects();
    try {
      const child = await childOf(t, parent);
      await t.waitFor(() => assert.ok(ended(child, spawnSync), `ended(${child}) turned true once the child exited`), { timeout: SPAWN_TIMEOUT });
      assert.strictEqual(answers(child), true, `the pid ${child} is not yet collected`);
      assert.strictEqual(alive(parent.pid), true, 'the parent that never collects it still lives');
    } finally {
      await parent.end('SIGKILL');
    }
  });
});

describe('proc-state.js: pidAlive', () => {
  test('this process, as a number or its digits: true; 0, a negative pid and one past the int range: false', () => {
    const got = [process.pid, String(process.pid), 0, -1, '2147483648'].map((pid) => pidAlive(pid, spawnSync));
    assert.deepStrictEqual(got, [true, true, false, false, false]);
  });

  test('pid 1, another user\'s process that refuses the zero signal (EPERM): false', { skip: (IS_WINDOWS || process.getuid() === 0) && 'pid 1 answers a Windows or root caller' }, () => {
    assert.throws(() => process.kill(1, 0), { code: 'EPERM' }, 'pid 1 lives and refuses this user');
    assert.strictEqual(pidAlive(1, spawnSync), false);
  });

  test('a child that ended while its parent, which never collects it, still lives: false', { skip: IS_WINDOWS && 'Windows has no ended process left for its parent to collect' }, async (t) => {
    const parent = startNeverCollects();
    try {
      const child = await childOf(t, parent);
      await t.waitFor(() => assert.strictEqual(pidAlive(child, spawnSync), false, `pidAlive(${child}) turned false once the child ended`), { timeout: SPAWN_TIMEOUT });
      assert.strictEqual(answers(child), true, `the pid ${child} still answers signal 0`);
    } finally {
      await parent.end('SIGKILL');
    }
  });
});
