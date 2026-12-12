/**
 * Process management for a suite: a child run to its end under the spawn
 * timeout, a child started and watched (its streams, its exit, a watchdog at
 * the timeout), and the end of the process group a child leads.
 */

import path from 'node:path';
import { inspect } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import { SPAWN_TIMEOUT, PIPE_GRACE_MS } from './process.js';
import { kitModule } from './kit-module.js';
import { groupEnded, groupMembers, survivedText } from './proc-state.js';
import { checkOptions } from './options.js';

// The kit's program starter: on Windows every argument goes quoted and verbatim.
const { spawn, spawnSync } = kitModule('run');
const IS_WINDOWS = process.platform === 'win32';

// The rungs `end()` climbs, INT first so the child can log its own end, then
// TERM, then KILL, END_GRACE apart: the kit's ladder, `endRun` in workflow/lib/run-lock.js.
const LADDER = ['SIGINT', 'SIGTERM', 'SIGKILL'];
const END_GRACE = 1500;

// The wait after KILL, the last rung: nothing is left to send, so it only
// bounds how late a loaded machine may end the target.
const KILL_GRACE = 10000;

// How often a rung's wait looks whether the target has ended.
const RUNG_POLL = 100;

// The options `run` and `start` take; any other key throws (lib/options.js).
const RUN_OPTIONS = ['cwd', 'env', 'input', 'timeout'];
const START_OPTIONS = ['cwd', 'env', 'input', 'stdin', 'timeout', 'detached'];

/**
 * Send <signal> to <target> (a pid, or a group as -pid).
 * @returns {'sent'|'gone'|'refused'} gone on ESRCH, refused on EPERM
 */
const trySignal = (target, signal) => {
  try {
    process.kill(target, signal);
    return 'sent';
  } catch (err) {
    if (err.code === 'ESRCH') return 'gone';
    if (err.code === 'EPERM') return 'refused';
    throw err;
  }
};

/**
 * trySignal, with a refusal thrown as `<who>: signal refused for pid <pid> (EPERM)`,
 * so a process not ours is never read as alive and waited on.
 * @returns {'sent'|'gone'}
 */
const send = (who, target, pid, signal) => {
  const outcome = trySignal(target, signal);
  if (outcome === 'refused') throw new Error(`${who}: signal refused for pid ${pid} (EPERM)`);
  return outcome;
};

// The group <pid> leads, else <pid> alone. kill(-1) is every process this user
// may signal, not a group, so pid 1 is signalled alone. A refused group falls
// through too: on macOS a leader that exited unreaped refuses its group, so only
// a refusal of the pid itself throws.
const signalTree = (who, pid, signal) => {
  if (pid === 1 || trySignal(-pid, signal) !== 'sent') send(who, pid, pid, signal);
};

// A rung's wait: look every RUNG_POLL until <lives()> turns false or <ms> pass.
// It runs outside any case, in `end()` and `endGroup`, where no `t.waitFor` exists.
const rungWait = async (lives, ms) => {
  const end = Date.now() + ms;
  while (Date.now() < end && lives()) await sleep(RUNG_POLL);
};

// Climb LADDER from <signal> while <lives()> holds, waiting END_GRACE after INT and
// TERM as the kit's `endRun` polls, KILL_GRACE after KILL: a group's rung reaches the
// group <pid> leads, else <pid> alone. Alive after that last wait throws `survivedText`.
const climb = async (who, pid, signal, group, lives) => {
  for (const rung of LADDER.slice(LADDER.indexOf(signal))) {
    if (!lives()) break;
    if (group) signalTree(who, pid, rung);
    else send(who, pid, pid, rung);
    await rungWait(lives, rung === 'SIGKILL' ? KILL_GRACE : END_GRACE);
  }
  if (lives()) throw new Error(survivedText(who, pid, group ? groupMembers(pid) : []));
};

// 0 or a negative pid signals the caller's own group or another, so it throws.
const checkPid = (who, pid) => {
  if (!Number.isInteger(pid) || pid <= 0) throw new Error(`${who}: pid must be a positive integer, got ${inspect(pid)}`);
};

/**
 * Whether the process group <pid> leads still has a member that has not ended;
 * false when every member ended and is not yet collected. Such a group answers
 * EPERM on macOS, so the zero probe reads it as gone, as the kit's `endRun` does;
 * a real rung's refusal throws. The members are read after the probe, so a member
 * collected between the two leaves none to read: a second probe has the last word.
 * @param {number} pid
 * @returns {boolean}
 */
export const groupLives = (pid) => trySignal(-pid, 0) === 'sent' && !groupEnded(pid) && trySignal(-pid, 0) === 'sent';

/**
 * End the tree a raw <pid> heads: the group it leads, else the pid; on Windows
 * `taskkill /T /F` from System32 under SystemRoot, never through PATH. A pid
 * that is not a positive integer throws, since 0 or a negative one signals the
 * caller's own group or another; a refused signal throws `endTree: signal
 * refused for pid <N> (EPERM)`. A taskkill that cannot start throws `endTree:
 * taskkill could not run (<message>)`, an unset SystemRoot `endTree: SystemRoot
 * is not set, so taskkill cannot be found`; a nonzero exit is no failure.
 * @param {number} pid
 * @param {string} [signal]
 * @param {{ platform?: string, run?: Function, systemRoot?: string }} [seams] - the platform, the spawnSync and the SystemRoot the end is for
 */
export const endTree = (pid, signal = 'SIGTERM', { platform = process.platform, run = spawnSync, systemRoot = process.env.SystemRoot } = {}) => {
  checkPid('endTree', pid);
  if (platform === 'win32') {
    if (!systemRoot) throw new Error('endTree: SystemRoot is not set, so taskkill cannot be found');
    const taskkill = path.win32.join(systemRoot, 'System32', 'taskkill.exe');
    const ended = run(taskkill, ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', timeout: SPAWN_TIMEOUT });
    if (ended.error) throw new Error(`endTree: taskkill could not run (${ended.error.message})`);
    return;
  }
  signalTree('endTree', pid, signal);
};

/**
 * End the process group a detached <pid> leads by the ladder `end()` climbs,
 * SIGINT first so its members can run their exit handlers; on Windows one
 * `taskkill` tree end. Throws as endTree does, and `endGroup: pid <N> survived SIGKILL`.
 * @param {number} pid
 * @returns {Promise<void>}
 */
export const endGroup = async (pid) => {
  checkPid('endGroup', pid);
  if (IS_WINDOWS) {
    endTree(pid);
    return;
  }
  await climb('endGroup', pid, 'SIGINT', true, () => groupLives(pid));
};

/**
 * Run <cmd> to its end under <timeout> ms, every stream piped; the timeout KILLs,
 * so a child that traps TERM cannot outlast it. An option off the list throws.
 * @param {string} cmd
 * @param {string[]} args
 * @param {{cwd?: string, env?: object, input?: string, timeout?: number}} [opts]
 * @returns {{status: ?number, signal: ?string, stdout: string, stderr: string, output: string, timedOut: boolean}}
 */
export const run = (cmd, args, opts = {}) => {
  checkOptions('run', opts, RUN_OPTIONS);
  const { cwd, env, input, timeout = SPAWN_TIMEOUT } = opts;
  const result = spawnSync(cmd, args, {
    cwd, env, input, timeout, killSignal: 'SIGKILL', encoding: 'utf8', stdio: 'pipe', windowsHide: true,
  });
  const timedOut = result.error?.code === 'ETIMEDOUT';
  if (result.error && !timedOut) throw result.error;
  // spawnSync hands the streams back apart, so the order kept is stdout's then stderr's.
  return {
    status: result.status,
    signal: result.signal,
    stdout: result.stdout,
    stderr: result.stderr,
    output: result.stdout + result.stderr,
    timedOut,
  };
};

/**
 * Start <cmd> without waiting, stdout and stderr piped. `done` resolves at the child's exit once its streams close, PIPE_GRACE_MS
 * later at most. A watchdog at <timeout> ms marks `timedOut` and calls `end()`, whose rejection rejects `done`. `end(signal)`
 * climbs the ladder from that rung while the target lives: a detached child's group, else the child alone; on Windows one
 * `taskkill` tree end, which misses a grandchild once a detached leader exits. A signal off the ladder rejects, a refused or
 * surviving rung as `endGroup` throws; a child never spawned ends at once, `done` rejecting with the error. Stdin is ignored;
 * `input` is written, then closed; `stdin: 'open'` leaves it open after any `input`, the caller's to end through `child.stdin`.
 * @param {string} cmd
 * @param {string[]} args
 * @param {{cwd?: string, env?: object, input?: string, stdin?: 'open', timeout?: number, detached?: boolean}} [opts]
 * @returns {{child: object, pid: number, output: Function, stdout: Function, stderr: Function, done: Promise, end: Function}}
 */
export const start = (cmd, args, opts = {}) => {
  checkOptions('start', opts, START_OPTIONS);
  const {
    cwd, env, input, stdin, timeout = SPAWN_TIMEOUT, detached = false,
  } = opts;
  if (stdin !== undefined && stdin !== 'open') throw new Error(`start: stdin must be 'open', got ${inspect(stdin)}`);
  const open = stdin === 'open';
  const piped = open || input !== undefined;
  const child = spawn(cmd, args, {
    cwd, env, detached, windowsHide: true, stdio: [piped ? 'pipe' : 'ignore', 'pipe', 'pipe'],
  });
  // A launch run.js refuses (Git Bash needed, found nowhere) is a child with no
  // streams that only emits its 'error', so `done` rejects with it.
  const refused = child.stdout === undefined;
  let out = '';
  let err = '';
  let all = '';
  if (!refused) {
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { out += chunk; all += chunk; });
    child.stderr.on('data', (chunk) => { err += chunk; all += chunk; });
  }

  let timedOut = false;
  let exit = {};
  const gone = () => child.exitCode !== null || child.signalCode !== null;
  const closePipes = () => {
    child.stdout.destroy();
    child.stderr.destroy();
  };
  const exited = new Promise((resolve) => {
    child.once('exit', (status, signal) => {
      exit = { status, signal };
      setTimeout(closePipes, PIPE_GRACE_MS).unref();
      resolve();
    });
  });
  const { promise: done, resolve: settleDone, reject: failDone } = Promise.withResolvers();
  child.once('error', failDone);
  if (piped && !refused) {
    // A child that exits without reading it all leaves the write unfinished: its exit answers, the broken pipe
    // (EPIPE, or EOF on Windows) does not.
    child.stdin.on('error', (error) => { if (error.code !== 'EPIPE' && error.code !== 'EOF') failDone(error); });
    if (!open) child.stdin.end(input);
    else if (input !== undefined) child.stdin.write(input);
  }
  child.once('close', () => settleDone({ ...exit, timedOut }));
  // `done` still rejects for whoever awaits it; a caller that only awaits
  // `end()` must not die of the unhandled rejection.
  done.catch(() => {});

  // A detached group outlives its leader, so its life is the group's, not the child's.
  // Windows has no process group: its one end is taskkill's tree end.
  const group = detached && !IS_WINDOWS;
  const lives = () => (group ? groupLives(child.pid) : !gone());

  const end = async (signal = 'SIGINT') => {
    if (!LADDER.includes(signal)) throw new Error(`end: signal must be one of ${LADDER.join(', ')}, got ${inspect(signal)}`);
    clearTimeout(watchdog);
    if (child.pid === undefined) return;
    if (IS_WINDOWS) {
      if (lives()) endTree(child.pid);
    } else {
      await climb('end', child.pid, signal, group, lives);
    }
    await exited;
    // The exit's own grace closes the streams, so output written while ending is read.
    await done;
  };

  const watchdog = setTimeout(() => {
    if (gone()) return;
    timedOut = true;
    // No caller awaits the watchdog's end, so its rejection fails `done` instead.
    end().catch(failDone);
  }, timeout);
  watchdog.unref();

  return {
    child, pid: child.pid, output: () => all, stdout: () => out, stderr: () => err, done, end,
  };
};
