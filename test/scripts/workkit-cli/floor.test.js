// Tests for workflow/lib/floor.js, the entry's Node floor: the line a Node
// below 22.22 gets and the code each command stops with, in this process; and the
// entry started under a Node that reads as older, so the check runs first.
// The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, run,
} = require('../../lib/harness');
const { SYSTEM_PATH, nodeHomeEnv } = require('../../lib/platform');
const { olderNode } = require('../../lib/node-fakes');
const { WORKFLOW_DIR, CLI } = require('./helpers');

const { floorOf, floorLine, floorCode } = require(path.join(WORKFLOW_DIR, 'lib', 'floor.js'));

const LINE = (version) => `workkit: this Node is ${version}; the kit needs 22.22 or newer`;

describe('floor.js', () => {
  test('the floor is the root package.json\'s engines value, 22.22', () => {
    assert.deepStrictEqual(floorOf(), [22, 22]);
  });

  test('workkit-core, published alone, asks for the same floor: packages/core/package.json\'s engines.node is the root\'s', () => {
    const engines = (...parts) => JSON.parse(fs.readFileSync(path.join(WORKFLOW_DIR, '..', ...parts, 'package.json'), 'utf8')).engines.node;
    assert.strictEqual(engines('packages', 'core'), engines(), 'the package\'s floor');
  });

  test('a Node below 22.22 gets the line naming its version, one at 22.22.0 or above none', () => {
    for (const version of ['v20.15.1', 'v22.21.9', 'v8.17.0']) {
      assert.strictEqual(floorLine(version, [22, 22]), LINE(version), `${version} is below the floor`);
    }
    for (const version of ['v22.22.0', 'v22.22.0-nightly20261101a1b2c3d4e5', 'v22.23.0', 'v23.0.0', 'v24.11.1']) {
      assert.strictEqual(floorLine(version, [22, 22]), '', `${version} is at or above the floor`);
    }
  });

  test('review covers and proof red stop with 2, since their 1 is an answer; every other command with 1', () => {
    assert.strictEqual(floorCode(['review', 'covers']), 2, 'review covers');
    assert.strictEqual(floorCode(['proof', 'red', 'src/x.js', '--', 'true']), 2, 'proof red');
    for (const argv of [['review', 'mark'], ['proof'], ['doctor'], ['ship', 'push', '--close', '5'], []]) {
      assert.strictEqual(floorCode(argv), 1, `[${argv.join(' ')}]`);
    }
  });
});

describe('workkit.js under a Node below the floor', () => {
  test('review covers prints the one line on stderr and stops with 2, doctor with 1, nothing on stdout', () => {
    const preload = olderNode('20.15.1');
    const env = nodeHomeEnv(mkTmp('wk-floor-home-'), { PATH: SYSTEM_PATH });
    for (const [args, code] of [[['review', 'covers'], 2], [['doctor'], 1]]) {
      const res = run(process.execPath, ['-r', preload, CLI, ...args], { env });
      assert.strictEqual(res.status, code, `${args.join(' ')}: the floor's code, got: ${res.output}`);
      assert.strictEqual(res.stderr, `${LINE('v20.15.1')}\n`, `${args.join(' ')}: the one line`);
      assert.strictEqual(res.stdout, '', `${args.join(' ')}: nothing on stdout`);
    }
  });
});
