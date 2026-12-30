// workflow/work/fork.js: the chat a new chat was forked from, read from the new chat's transcript, since no field of
// a session start names it: Claude Code marks each row it copies with the chat it came from.
// Usage: const { forkedFrom } = require('./fork');

const fs = require('fs');

/** How long after its transcript was made a chat's opening still counts as the fork's first, in milliseconds. */
const FORK_MS = 3600000;

// A file's lines, read piece by piece; a caller that stops ends the read. readline would also split a row at a
// U+2028 its text holds, and read on after the caller stopped.
async function* linesIn(file) {
  let rest = '';
  for await (const piece of fs.createReadStream(file, 'utf8')) {
    const lines = piece.split('\n');
    lines[0] = rest + lines[0];
    rest = lines.pop();
    yield* lines;
  }
  yield rest;
}

// A transcript line's row, or null for one that does not parse.
const rowOf = (line) => {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
};

/**
 * The session id of the chat a transcript was forked from: the one its first row with a `uuid` was copied from. It
 * reads no further than that row, since a transcript can reach hundreds of megabytes.
 * @param {string|null} transcript the chat's transcript, by its path
 * @param {number} at the moment the chat was opened, in milliseconds
 * @returns {Promise<string|null>} null for no path, no file, one made more than FORK_MS before <at>, or no such row copied
 * @throws {Error} a transcript that is there but cannot be read
 */
const forkedFrom = async (transcript, at) => {
  const stat = transcript ? fs.statSync(transcript, { throwIfNoEntry: false }) : undefined;
  if (!stat || at - stat.birthtimeMs > FORK_MS) return null;
  for await (const line of linesIn(transcript)) {
    const row = rowOf(line);
    if (row?.uuid) return row.forkedFrom?.sessionId ?? null;
  }
  return null;
};

module.exports = { forkedFrom };
