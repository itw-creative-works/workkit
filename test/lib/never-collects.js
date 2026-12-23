// The one home of a parent that never collects its child: the child ends at
// once and waits uncollected while the parent lives, the state a liveness check
// must read as gone.

const assert = require('node:assert/strict');
const { start, SPAWN_TIMEOUT } = require('./harness');
const { BASH, NO_RC } = require('./platform');
const { FAKE_LIFE_MS } = require('./supervise');

// Starts a short child, prints its pid and becomes a long `sleep`, a parent that never
// collects it; `set -m` as <prefix> makes the child lead its own group.
const NEVER_COLLECTS = (prefix) => `${prefix}sleep 0.1 & echo $!; exec sleep ${FAKE_LIFE_MS / 1000}`;

/**
 * Start the parent, its watchdog past the wait's bound, so only the child's own end turns it gone.
 * @param {string} [prefix] - shell run before the child starts
 * @returns {object} start()'s handle on the parent
 */
const startNeverCollects = (prefix = '') => start(BASH, [...NO_RC, '-c', NEVER_COLLECTS(prefix)], { timeout: 2 * SPAWN_TIMEOUT });

/**
 * The child's pid the parent printed, once it is whole.
 * @param {object} t - the case's context, whose waitFor waits
 * @param {object} parent - startNeverCollects()'s handle
 * @returns {Promise<number>}
 */
const childOf = async (t, parent) => {
  await t.waitFor(() => assert.match(parent.stdout(), /^\d+\n$/, `the parent printed its child's pid, got: ${parent.output()}`), { timeout: SPAWN_TIMEOUT });
  return Number(parent.stdout().trim());
};

module.exports = { startNeverCollects, childOf };
