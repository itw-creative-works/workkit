/**
 * workflow/lib/run-id.js: a deploy run's id, which no later process reusing the process id ever matches: the process id
 * with its process's start (runId), the start as each platform reads it (procStart), and whether the process an id names
 * still runs (runAlive). A program it starts goes through the caller's starter from lib/run.js.
 * Usage: const { runId, procStart, runAlive, startUnread } = require('./run-id'); runAlive(run, spawnSync);
 */

const {
  procStat, pidAlive, IS_WINDOWS, HAS_PROC,
} = require('./proc-state');
const { scriptShellExeOf } = require('../../hooks/mods/log.js');

// The start field of /proc/<pid>/stat (its 22nd), as procStat's fields count from the state (its 3rd).
const PROC_START = 22 - 3;

// The longest one read of a process's start may take.
const START_TIMEOUT_MS = 60000;

/**
 * A run's id, one word: `<pid>-<start>`, each run of spaces in the start (macOS's `ps` spells one in words) an `_`, or
 * `<pid>` where the start could not be read.
 * @param {number|string} pid the process id
 * @param {string|null} start procStart's answer
 * @returns {string}
 */
const runId = (pid, start) => (start === null ? String(pid) : `${pid}-${start.replace(/\s+/g, '_')}`);

// A program's stdout, trimmed; null for a run that failed or said nothing.
const said = (res) => {
  const out = res.status === 0 && !res.error ? String(res.stdout ?? '').trim() : '';
  return out === '' ? null : out;
};

/**
 * A process's start as text: the start field of /proc/<pid>/stat on Linux, `ps -o lstart= -p <pid>` on macOS (in the C
 * locale and UTC, so every reader spells it alike), `script-shell.exe --started <pid>` on Windows.
 * @param {number|string} pid the process id
 * @param {Function} spawnSync the caller's starter from lib/run.js
 * @returns {string|null} null for no process, or a read that failed
 */
const procStart = (pid, spawnSync) => {
  const options = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: START_TIMEOUT_MS };
  if (IS_WINDOWS) return said(spawnSync(scriptShellExeOf(process.env), ['--started', String(pid)], options));
  if (HAS_PROC) return procStat(pid)?.[PROC_START] ?? null;
  return said(spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { ...options, env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } }));
};

/**
 * Whether the run an id names still goes: its process runs (pidAlive), and for an id with a start, the id its process
 * makes now (runId over procStart) is that id, so a process that reused the id is none. An id of any other shape is gone.
 * @param {string} run the run's id (runId)
 * @param {Function} spawnSync the caller's starter from lib/run.js
 * @returns {boolean}
 */
const runAlive = (run, spawnSync) => {
  const parts = /^([0-9]+)(-.+)?$/.exec(String(run));
  if (!parts) return false;
  const [, pid, start] = parts;
  return pidAlive(pid, spawnSync) && (start === undefined || runId(pid, procStart(pid, spawnSync)) === String(run));
};

/**
 * The line a deploy says when its run's start could not be read, so its id is the process id alone.
 * @param {number|string} pid the process id
 * @returns {string}
 */
const startUnread = (pid) => `the start of process ${pid} could not be read, so this deploy run is known by its process id alone, which a later process may reuse while it runs`;

module.exports = {
  runId, procStart, runAlive, startUnread,
};
