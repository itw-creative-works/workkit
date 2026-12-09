// Tests for workflow/lib/child-end.js's childEnd on a start that throws: the
// throw is its answer, and the signals it held are let go. Its wait on a real
// child under a Ctrl-C is the nodeRun suite's (test/scripts/workkit-cli/kit.test.js).

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { childEnd } = require('../../workflow/lib/child-end');

const SIGNALS = ['SIGINT', 'SIGHUP', 'SIGTERM'];

const listenerCounts = () => SIGNALS.map((signal) => process.listenerCount(signal));

describe('lib/child-end: childEnd', () => {
  test('a start that throws: childEnd rejects with that error, and no signal listener is left behind', async () => {
    const before = listenerCounts();
    const thrown = new Error('the start threw');
    await assert.rejects(childEnd(() => {
      throw thrown;
    }), (err) => err === thrown, 'the start\'s own error');
    assert.deepStrictEqual(listenerCounts(), before, 'SIGINT, SIGHUP and SIGTERM listener counts as before the call');
  });
});
