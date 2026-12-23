/**
 * workflow/lib/proc-state.js: a process's state, CJS, requiring nothing beyond
 * Node so workkit-core ships a copy (`proc-state.cjs`): the fields of its
 * /proc entry, whether it has ended and waits for its parent to collect it, and
 * whether it still runs, the kit's one rule for that (`pidAlive`), and which read of a
 * process this machine has (`IS_WINDOWS`, `HAS_PROC`).
 * A program it starts goes through the caller's starter from lib/run.js.
 * Usage: const { ended, pidAlive } = require('./proc-state'); pidAlive(pid, spawnSync);
 */

const fs = require('fs');

/** Whether this is Windows, where no /proc entry and no `ps` state is read. */
const IS_WINDOWS = process.platform === 'win32';
/** Whether a process's state is read from /proc (Linux) rather than from `ps`. */
const HAS_PROC = !IS_WINDOWS && fs.existsSync('/proc/self/stat');

// The longest the `ps` read of one process's state may take.
const PS_TIMEOUT_MS = 60000;

/**
 * The fields of /proc/<pid>/stat after the command name, which may hold spaces
 * and brackets: [state, ppid, pgrp, ...].
 * @param {number|string} pid
 * @returns {string[]|null|undefined} null once the entry is gone, undefined when it cannot be read
 */
const procStat = (pid) => {
  let text;
  try {
    text = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
  } catch (err) {
    return err.code === 'ENOENT' || err.code === 'ESRCH' ? null : undefined;
  }
  return text.slice(text.lastIndexOf(')') + 2).split(' ');
};

/**
 * Whether <pid> has ended and is not yet collected: its /proc state, else the
 * one `ps` reports; a state starting with Z is ended. Never on Windows. An entry
 * gone reads as ended, one that cannot be read as not.
 * @param {number|string} pid
 * @param {Function} spawnSync the caller's starter from lib/run.js
 * @returns {boolean}
 */
const ended = (pid, spawnSync) => {
  if (IS_WINDOWS) return false;
  if (HAS_PROC) {
    const fields = procStat(pid);
    return fields === null || (fields !== undefined && fields[0].startsWith('Z'));
  }
  const ps = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: PS_TIMEOUT_MS,
  });
  return !ps.error && (ps.stdout ?? '').trim().startsWith('Z');
};

/**
 * Whether <pid> still runs: a positive integer that answers a zero signal and
 * has not ended (`ended`). Any refusal reads as gone: the kit waits only on its
 * own user's processes, so a pid another user holds (EPERM) is a reused one, and
 * a pid past the int range throws too. workkit-core's `alive` is this function.
 * @param {number|string} pid
 * @param {Function} spawnSync the caller's starter from lib/run.js
 * @returns {boolean}
 */
const pidAlive = (pid, spawnSync) => {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
  } catch {
    return false;
  }
  return !ended(n, spawnSync);
};

module.exports = {
  procStat, ended, pidAlive, IS_WINDOWS, HAS_PROC,
};
