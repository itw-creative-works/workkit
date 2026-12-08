/**
 * A stdin that reaches a started program slowly: the head written and the program seen waiting, then the tail
 * and the program's clean end. Consumers: test/scripts/issue-verbs.test.js and test/scripts/ship-commit.test.js.
 */

const assert = require('node:assert/strict');
const { waitTimedOut } = require('./harness');

/**
 * Feeds <head>, asserts the program is still running a short while later, feeds <tail> and ends its stdin,
 * then asserts it ended with exit 0 and no stack on stderr.
 * @param {object} t - the case's test context, for its `waitFor`
 * @param {object} started - the harness start handle, its stdin left open
 * @param {{head: string, tail: string, what: string}} feed - more than a pipe holds, then the rest; what the text is
 * @returns {Promise<void>} once the program ended clean
 */
const feedSlowly = async (t, started, { head, tail, what }) => {
  // More than a pipe holds, so the write finishes only once the program reads; the pipe then
  // stands empty and open while the tail is held back.
  await new Promise((resolve) => { started.child.stdin.write(head, resolve); });
  // A program killed by a signal keeps exitCode null, so its signalCode counts as an end too.
  const ended = () => assert.ok(started.child.exitCode !== null || started.child.signalCode !== null);
  await assert.rejects(t.waitFor(ended, { interval: 1, timeout: 300 }), waitTimedOut, `the program waits for the rest of its ${what}, got: ${started.output()}`);
  started.child.stdin.end(tail);
  const { status } = await started.done;
  assert.strictEqual(status, 0, `exit 0, got: ${started.output()}`);
  assert.doesNotMatch(started.stderr(), /^\s+at /m, `no stack on stderr, got: ${started.stderr()}`);
};

module.exports = { feedSlowly };
