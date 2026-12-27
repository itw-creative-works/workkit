/**
 * workflow/lib/proc-state.js: a process's state, CJS, requiring nothing beyond
 * Node so workkit-core ships a copy (`proc-state.cjs`): the fields of its
 * /proc entry, whether it has ended and waits for its parent to collect it, and
 * whether it still runs, the kit's one rule for that (`pidAlive`), its start and the id
 * made of it (`procStart`, `runId`), and which read of a process this machine has
 * (`IS_WINDOWS`, `HAS_PROC`, `windowsTableStart`).
 * A program it starts goes through the caller's starter from lib/run.js.
 * Usage: const { ended, pidAlive } = require('./proc-state'); pidAlive(pid, spawnSync);
 */

const fs = require('fs');
const path = require('path');

/** Whether this is Windows, where no /proc entry and no `ps` state is read. */
const IS_WINDOWS = process.platform === 'win32';
/** Whether a process's state is read from /proc (Linux) rather than from `ps`. */
const HAS_PROC = !IS_WINDOWS && fs.existsSync('/proc/self/stat');

// The longest one read of a process's state or start may take.
const PS_TIMEOUT_MS = 60000;

// The start field of /proc/<pid>/stat (its 22nd), as procStat's fields count from the state (its 3rd).
const PROC_START = 22 - 3;

// The Windows table as a JSON array, one row per process: its creation time in UTC as
// a fixed-width string ('' when there is none), and the memory it holds in bytes. No
// cmdlet: one loads a module, which is slow under a home folder PowerShell has not seen.
const WINDOWS_TABLE_PS = [
  "$ErrorActionPreference = 'Stop'",
  "$rows = foreach ($p in ([wmisearcher]'SELECT ProcessId, ParentProcessId, CreationDate, WorkingSetSize FROM Win32_Process').Get()) {",
  "  $created = if ($p.CreationDate) { [Management.ManagementDateTimeConverter]::ToDateTime($p.CreationDate).ToUniversalTime().ToString('o') } else { '' }",
  '  \'{"pid":\' + [int]$p.ProcessId + \',"ppid":\' + [int]$p.ParentProcessId + \',"created":"\' + $created + \'","bytes":\' + [long]$p.WorkingSetSize + \'}\'',
  '}',
  "'[' + ($rows -join ',') + ']'",
].join('\n');

/**
 * What starts the one reader of the Windows process table: PowerShell from System32 under <systemRoot>,
 * never through PATH. It prints a JSON array of `{ pid, ppid, created, bytes }`.
 * @param {string} systemRoot
 * @returns {{file: string, args: string[]}}
 */
const windowsTableStart = (systemRoot) => ({
  file: path.win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
  args: [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-EncodedCommand', Buffer.from(WINDOWS_TABLE_PS, 'utf16le').toString('base64'),
  ],
});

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

/**
 * A process's id that no later process reusing its pid ever has, one word: `<pid>-<start>`, each run of spaces in the
 * start (macOS's `ps` spells one in words) an `_`, or `<pid>` where the start could not be read.
 * @param {number|string} pid
 * @param {string|null} start procStart's answer
 * @returns {string}
 */
const runId = (pid, start) => (start === null ? String(pid) : `${pid}-${start.replace(/\s+/g, '_')}`);

/** A program's stdout, trimmed; null for a run that failed or said nothing. */
const said = (res) => {
  const out = res.status === 0 && !res.error ? String(res.stdout ?? '').trim() : '';
  return out === '' ? null : out;
};

/**
 * A process's start as text: the start field of /proc/<pid>/stat on Linux, `ps -o lstart= -p <pid>` on macOS (in the C
 * locale and UTC, so every reader spells it alike), `<windowsReader> --started <pid>` on Windows.
 * @param {number|string} pid
 * @param {Function} spawnSync the caller's starter from lib/run.js
 * @param {string|null} [windowsReader] the kit's script-shell.exe (lib/run-id.js), null where there is none, as in workkit-core
 * @returns {string|null} null for no process, a read that failed, or Windows with no reader
 */
const procStart = (pid, spawnSync, windowsReader = null) => {
  const options = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: PS_TIMEOUT_MS };
  if (IS_WINDOWS) return windowsReader === null ? null : said(spawnSync(windowsReader, ['--started', String(pid)], options));
  if (HAS_PROC) return procStat(pid)?.[PROC_START] ?? null;
  return said(spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { ...options, env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } }));
};

module.exports = {
  procStat, ended, pidAlive, runId, procStart, windowsTableStart, IS_WINDOWS, HAS_PROC,
};
