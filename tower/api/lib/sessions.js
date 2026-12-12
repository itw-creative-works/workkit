// The live crew: every Claude session on this machine, read from the kit's own
// crew records (one per session, written by the `workflow:crew` hook under the
// machine folder's markers, read through the hook's own `crewRecordOf`) and
// Claude Code's transcripts. It starts no program.
//
// Usage:
//   listSessions();                        // live
//   listSessions({ workflowHome, home }); // offline, from fixtures

const fs = require('fs');
const path = require('path');
const { readOrNull } = require('../../../workflow/lib/read');
const { gitPath } = require('./repos');
const { userDir } = require('../../../workflow/user-dir');
const { crewRecordDir } = require('../../../hooks/mods/markers.js');
const { crewRecordOf } = require('../../../hooks/mods/crew.js');
const { msOf } = require('../../../workflow/lib/bounded');

// The idle window when WORKKIT_TOWER_IDLE_TIMEOUT names none: 45 minutes, in ms.
const TOWER_IDLE_TIMEOUT = 2700000;

// How long a transcript may stay quiet before its session reads stale: one day.
const STALE_MS = 24 * 60 * 60 * 1000;

// Bytes read from each end of a transcript when looking for its title. A
// transcript is unbounded and a title line is short; 256KB covers many messages
// at either end and costs the same on a 4KB file as on a 4GB one.
const NAME_READ_BYTES = 256 * 1024;

/**
 * How long a transcript may stay quiet before its writer counts as finished, in
 * ms: the one liveness rule, read by `listSessions` and telemetry.js alike.
 * @param {object} opts the caller's options: `idleTimeout` (ms) overrides
 *   WORKKIT_TOWER_IDLE_TIMEOUT, which overrides TOWER_IDLE_TIMEOUT
 * @returns {number} milliseconds
 * @throws {Error} a WORKKIT_TOWER_IDLE_TIMEOUT outside msOf's rule, read only when no `idleTimeout` is given
 */
const idleWindowMs = (opts) => (typeof opts.idleTimeout === 'number'
  ? opts.idleTimeout
  : msOf(process.env, 'WORKKIT_TOWER_IDLE_TIMEOUT', TOWER_IDLE_TIMEOUT));

/** The last custom title in a chunk of transcript, else the last generated one. */
const titleIn = (text) => {
  const last = (re) => {
    let found = null;
    for (const m of text.matchAll(re)) found = m[1];
    return found;
  };
  return last(/"customTitle":"((?:[^"\\]|\\.)*)"/g) || last(/"aiTitle":"((?:[^"\\]|\\.)*)"/g) || null;
};

/**
 * The chat's name: the last title the transcript carries, a custom title over a
 * generated one. Read in bounded windows, never whole: a busy transcript passes
 * the 512MB string cap. Tail first (a rename lands late), head only when the
 * tail has none; a title straddling a window's edge is missed.
 * @param {string} file
 * @param {number} [budget] bytes per window
 * @returns {string|null}
 */
const chatNameFrom = (file, budget = NAME_READ_BYTES) => {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
  } catch {
    return null;
  }
  try {
    const { size } = fs.fstatSync(fd);
    const readAt = (start, length) => {
      const buf = Buffer.alloc(length);
      const read = fs.readSync(fd, buf, 0, length, start);
      return buf.subarray(0, read).toString('utf8');
    };
    const tailLength = Math.min(budget, size);
    const tail = titleIn(readAt(size - tailLength, tailLength));
    if (tail) return tail;
    // Only what the tail did not already cover.
    const headLength = Math.min(budget, size - tailLength);
    if (headLength <= 0) return null;
    return titleIn(readAt(0, headLength));
  } catch {
    return null;
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      // The read already answered; a failed close changes nothing for the caller.
    }
  }
};

/** mtime in ms, or null when the file cannot be probed. */
const mtimeMs = (file) => {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return null;
  }
};

/**
 * When a file was created, in ms, or null when it cannot be probed.
 *
 * A filesystem with no birth time answers 0 (Node's documented fallback), which
 * is not a time anything happened: it reads as unknown rather than as 1970.
 *
 * @param {string} file
 * @returns {number|null}
 */
const birthMs = (file) => {
  try {
    const { birthtimeMs } = fs.statSync(file);
    return birthtimeMs > 0 ? birthtimeMs : null;
  } catch {
    return null;
  }
};

/**
 * A session's state by how long its transcript has been quiet: `working`
 * inside the idle window, `idle` past it, `stale` past STALE_MS.
 * @param {number|null} quietMs ms since the last write, null when unknown
 * @param {number} idleMs the idle window (idleWindowMs)
 * @returns {'working'|'idle'|'stale'}
 */
const stateOf = (quietMs, idleMs) => {
  if (quietMs === null || quietMs <= idleMs) return 'working';
  return quietMs > STALE_MS ? 'stale' : 'idle';
};

/**
 * Every session with a crew record in the machine folder, `state` working,
 * idle or stale. An empty, unparseable or partial record is not listed, and
 * no record folder is an empty crew.
 * @param {object} [opts]
 * @param {string} [opts.workflowHome] the machine folder the hooks write to, userDir(home) by default
 * @param {string} [opts.home] overrides ~ for the default machine folder
 * @param {number} [opts.idleTimeout] override the idle threshold, in ms
 * @param {number} [opts.now] override "now" in ms
 * @param {number} [opts.nameReadBytes] bytes read from each end of a transcript
 * @returns {Array<{cwd: string, session: string, chatName: string|null, state: string, model: string|null, effort: string|null, transcript: string, lastActivity: number|null, aliveSince: number|null}>}
 */
const listSessions = (opts = {}) => {
  const workflowHome = opts.workflowHome || userDir(opts.home);
  const recordDir = crewRecordDir(workflowHome);
  const idleMs = idleWindowMs(opts);
  const now = opts.now || Date.now();
  const nameReadBytes = opts.nameReadBytes || NAME_READ_BYTES;

  let names;
  try {
    names = fs.readdirSync(recordDir);
  } catch {
    return [];
  }

  const out = [];
  for (const name of names.sort()) {
    const file = path.join(recordDir, name);
    const record = crewRecordOf(readOrNull(file));
    if (!record) continue;

    // The record's own times are when the hook last wrote it: the right
    // fallback when the transcript cannot be read.
    const { transcript } = record;
    const probed = mtimeMs(transcript);
    const lastActivity = probed === null ? mtimeMs(file) : probed;
    const born = birthMs(transcript);
    const aliveSince = born === null ? birthMs(file) : born;

    const state = stateOf(lastActivity === null ? null : now - lastActivity, idleMs);
    const chatName = state === 'stale' ? null : chatNameFrom(transcript, nameReadBytes);

    // The cwd is published in git's spelling, the roster key's, so a reader
    // compares like with like; the transcript is as the record names it.
    out.push({
      cwd: gitPath(record.cwd), session: record.session, chatName, state, model: record.model, effort: record.effort, transcript, lastActivity, aliveSince,
    });
  }
  return out;
};

module.exports = {
  listSessions, chatNameFrom, idleWindowMs, TOWER_IDLE_TIMEOUT, NAME_READ_BYTES, STALE_MS,
};
