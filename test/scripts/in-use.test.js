// Tests for workflow/lib/in-use.js: the `used.<pid>` file a user of a snapshot or a run folder leaves in
// it, and when such a folder counts as in use. What each remover does with the answer is the
// workflow-snapshot, proof-dir, red-proof and leftovers suites'.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../lib/harness');
const { skipWithoutModes } = require('../lib/platform');
const { deadPid } = require('../lib/supervise');
const { markUse, inUse } = require('../../workflow/lib/in-use');

describe('in-use.js', () => {
  test('a folder is in use from the mark of a running process until that use ends, its file gone with it', () => {
    const dir = mkTmp('in-use-');
    assert.strictEqual(inUse(dir), false, 'nobody uses it yet');
    const end = markUse(dir);
    assert.deepStrictEqual(fs.readdirSync(dir), [`used.${process.pid}`], 'the one file, named by this process');
    assert.strictEqual(inUse(dir), true, 'this process uses it');
    end();
    assert.strictEqual(inUse(dir), false, 'the use is over');
    assert.deepStrictEqual(fs.readdirSync(dir), [], 'its file went with it');
  });

  test('a mark left by a process that has ended uses nothing; a running one\'s beside it does', () => {
    const dir = mkTmp('in-use-');
    markUse(dir, deadPid());
    assert.strictEqual(inUse(dir), false, 'the process named there is gone');
    markUse(dir);
    assert.strictEqual(inUse(dir), true, 'this process still runs');
  });

  test('a folder that cannot be read counts as in use', { skip: skipWithoutModes('a folder with mode 0 still reads') }, (t) => {
    const dir = path.join(mkTmp('in-use-'), 'locked');
    fs.mkdirSync(dir);
    fs.chmodSync(dir, 0o000);
    t.after(() => fs.chmodSync(dir, 0o755));
    assert.strictEqual(inUse(dir), true, 'nobody can say it is free');
  });
});
