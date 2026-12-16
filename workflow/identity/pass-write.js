/**
 * workflow/identity/pass-write.js: safety:owner-pass's write of an owner prompt's passes, the hooks module's
 * program, never a verb: `node pass-write.js '{"session","home","said"}'`, `home` the machine folder and `said`
 * the prompt's read (wordsIn's, its `repos` the granted slugs), or a blocked command's grant note's (grantRead's,
 * outcome `grant`). The stamp first, then each pass under its own lock (editMarker in lib/lock.js), the lock every
 * guard's spend and give-back takes, so neither is written over; a grant note's run writes the ship pass alone, no
 * stamp. Its lock waits end by one deadline inside the hook's limit. Exit 0 once all are written; a failure is
 * one stderr line and 1. CJS.
 */

const fs = require('fs');
const { performance } = require('perf_hooks');
const { editMarker } = require('../lib/lock');
const { sayAs } = require('../lib/say');
const { promptEdits } = require('../../hooks/mods/markers.js');
const { READER_LIMIT_MS } = require('../../hooks/mods/owner-reader.js');

// The hook's limit not spent on lock waits: the node start before this process's clock, and the writes after.
const START_ROOM_MS = 1000;

/**
 * The run's one budget, spent across its locks: the hook's limit on the run (READER_LIMIT_MS) from the
 * process's start, less START_ROOM_MS.
 * @param {number} origin the process's start, a `Date.now()` time (`performance.timeOrigin`)
 * @returns {number} the deadline every lock wait ends by
 */
const budgetDeadline = (origin) => origin + READER_LIMIT_MS - START_ROOM_MS;

// One of promptEdits under its lock: null leaves no file; a text that leaves the file as it was moves
// the file's time on, as a write would, so the marker sweep spares a pass in use.
const locked = (file, edit) => (held) => {
  const text = edit(held);
  if (text !== null && text === held) {
    const now = new Date();
    fs.utimesSync(file, now, now);
  }
  return text;
};

/**
 * Writes an owner prompt's passes: each of promptEdits in order (the stamp, then every pass; a grant note's
 * read, the ship pass alone) through its file's locked edit, so a spend or give-back that holds the lock
 * first is carried as a held line.
 * @param {{session: string, home: string, said: object}} request the session id, the machine folder, the prompt's
 *   read (wordsIn's, or grantRead's for a grant note)
 * @param {{deadline?: number}} [options] `deadline`: the time past which no lock is waited for, each edit
 *   made anyway (takeLock's); none by default
 * @returns {Promise<void>} rejects on the first write that failed, naming its file
 */
async function writePasses({ session, home, said }, { deadline } = {}) {
  for (const { path, edit } of promptEdits(session, home, said)) {
    await editMarker(path, home, locked(path, edit), { create: true, deadline });
  }
}

if (require.main === module) {
  const deadline = budgetDeadline(performance.timeOrigin);
  Promise.resolve().then(() => writePasses(JSON.parse(process.argv[2]), { deadline })).catch((err) => {
    sayAs('pass-write')(err?.message ?? String(err));
    process.exitCode = 1;
  });
}

module.exports = { writePasses, budgetDeadline, START_ROOM_MS };
