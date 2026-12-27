// A child's output held for the runner (test/run.js): a suite worker's and a
// workspace package's stdout and stderr, read into one buffer in arrival order.
// The door does not re-export it.

import { PIPE_GRACE_MS } from './process.js';

const MB = 1024 * 1024;
// The most of one child's output the runner holds, its end: well under what one
// string takes (node's MAX_STRING_LENGTH), so no child's output ends the run.
const MOST = 256 * MB;

/**
 * Holds <child>'s stdout and stderr in one buffer, in arrival order, and closes
 * both pipes one grace (`PIPE_GRACE_MS`) after it exits, so a grandchild still
 * holding them never holds the caller. A child with no streams adds nothing.
 * Past MOST bytes the start goes, and the text says how much of it.
 * @param {object} child a started child process, its stdout and stderr pipes or none
 * @param {() => void} [grew] called after each chunk
 * @returns {{add: (chunk: Buffer) => void, bytes: () => number, keepLast: (most: number) => void, text: () => string}}
 *   `add` puts the caller's own line after what was read so far, `bytes` is how
 *   much is held now, `keepLast` lets go of all but the last <most> bytes, now and from now on
 */
export const heldOutput = (child, grew = () => {}) => {
  const chunks = [];
  let held = 0;
  let gone = 0;
  let most = MOST;
  // Whole chunks from the front, as long as <most> bytes stay.
  const trim = () => {
    let from = 0;
    while (from < chunks.length && held - chunks[from].length >= most) {
      held -= chunks[from].length;
      gone += chunks[from].length;
      from += 1;
    }
    if (from > 0) chunks.splice(0, from);
  };
  const add = (chunk) => {
    chunks.push(chunk);
    held += chunk.length;
    trim();
    grew();
  };
  // The starter's refused child never started, so it has no streams to read.
  const pipes = child.stdout ? [child.stdout, child.stderr] : [];
  for (const pipe of pipes) pipe.on('data', add);
  child.on('exit', () => {
    if (pipes.length) setTimeout(() => { for (const pipe of pipes) pipe.destroy(); }, PIPE_GRACE_MS).unref();
  });
  return {
    add,
    bytes: () => held,
    keepLast: (bytes) => {
      most = bytes;
      trim();
    },
    text: () => `${gone > 0 ? `... the first ${Math.ceil(gone / MB)} MB of this output are left out\n` : ''}${Buffer.concat(chunks).toString()}`,
  };
};
