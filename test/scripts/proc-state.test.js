// Tests for workflow/lib/proc-state.js: ended(), handed the kit's spawnSync, reads
// a running child as not ended, and a child that exited while its parent never
// collects it as ended.

const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, alive, start, SPAWN_DEADLINE,
} = require('../lib/harness');
const { IS_WINDOWS, spawnSync } = require('../lib/platform');
const { startNeverCollects, childOf } = require('../lib/never-collects');

const LIB = path.join(__dirname, '..', '..', 'workflow', 'lib');
const { ended } = require(path.join(LIB, 'proc-state.js'));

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
    const child = start(process.execPath, ['-e', 'setInterval(() => {}, 1000);']);
    t.after(() => child.end('SIGKILL'));
    assert.strictEqual(ended(child.pid, spawnSync), false, `ended(${child.pid}) of a running child`);
  });

  test('a child that exited while its parent, which never collects it, still lives: true, the pid still answering signal 0', async (t) => {
    const parent = startNeverCollects();
    try {
      const child = await childOf(t, parent);
      await t.waitFor(() => assert.ok(ended(child, spawnSync), `ended(${child}) turned true once the child exited`), { timeout: SPAWN_DEADLINE });
      assert.strictEqual(answers(child), true, `the pid ${child} is not yet collected`);
      assert.strictEqual(alive(parent.pid), true, 'the parent that never collects it still lives');
    } finally {
      await parent.end('SIGKILL');
    }
  });
});
