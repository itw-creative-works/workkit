// A child's output held for the runner (test/run.js): a suite worker's and a
// workspace package's stdout and stderr, read into one buffer in arrival order.
// The door does not re-export it.

import { PIPE_GRACE_MS } from './process.js';

/**
 * Holds <child>'s stdout and stderr in one buffer, in arrival order, and closes
 * both pipes one grace (`PIPE_GRACE_MS`) after it exits, so a grandchild still
 * holding them never holds the caller. A child with no streams adds nothing.
 * @param {object} child a started child process, its stdout and stderr pipes or none
 * @returns {{chunks: Buffer[], text: () => string}} the chunks read so far, which a
 *   caller may add a line of its own to, and their text
 */
export const heldOutput = (child) => {
  const chunks = [];
  // The starter's refused child never started, so it has no streams to read.
  const pipes = child.stdout ? [child.stdout, child.stderr] : [];
  for (const pipe of pipes) pipe.on('data', (chunk) => chunks.push(chunk));
  child.on('exit', () => {
    if (pipes.length) setTimeout(() => { for (const pipe of pipes) pipe.destroy(); }, PIPE_GRACE_MS).unref();
  });
  return { chunks, text: () => Buffer.concat(chunks).toString() };
};
