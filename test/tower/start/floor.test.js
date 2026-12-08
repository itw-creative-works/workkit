//
// Tests for tower/start.js: the Node floor it checks before anything else, under
// a node that reads as older than the kit's floor. Prologue: ./helpers.js.
//

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, waitTimedOut,
} = require('../../lib/harness');
const { olderNode } = require('../../lib/node-fakes');
const {
  cleanup, start, nodeCmd,
} = require('./helpers');

// A half that marks <file> the moment it starts, then holds.
const marking = (file) => nodeCmd("require('fs').writeFileSync(process.argv[1], ''); setTimeout(() => {}, 30000);", file);

describe('tower/start: the Node floor', () => {
  test('started on a Node below the floor: the floor line on stderr and 1, with neither half started', async (t) => {
    const dir = mkTmp('tower-start-floor-');
    const marks = [path.join(dir, 'api.started'), path.join(dir, 'app.started')];
    // Every node under the run reads as older; the halves still mark, since they check no floor.
    const older = olderNode('20.15.1', dir);
    const tower = start(dir, marking(marks[0]), marking(marks[1]), '', { env: { NODE_OPTIONS: `--require ${older}` } });
    try {
      const { status } = await tower.done;
      assert.strictEqual(status, 1, `the floor's code: ${tower.output()}`);
      assert.strictEqual(tower.stderr(), 'workkit: this Node is v20.15.1; the kit needs 22.22 or newer\n', 'the one line');
      assert.strictEqual(tower.stdout(), '', 'nothing on stdout');
      await assert.rejects(t.waitFor(() => assert.ok(marks.some((mark) => fs.existsSync(mark))), { interval: 1, timeout: 1000 }), waitTimedOut, 'and no half started');
    } finally {
      await tower.end('SIGKILL');
      cleanup(dir);
    }
  });
});
