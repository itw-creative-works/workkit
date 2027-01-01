/**
 * workflow/awake/keep.js: the system's keep-awake program, the one the manager runs for every hold together: its command
 * line on a Mac and on Windows, whether this system has one, and the keeper that starts it, changes it, starts it again
 * after it ended by itself, and ends it.
 * Usage: const { keepArgv, canKeep, keeperOf } = require('./keep');   (workflow/awake/manager.js runs it)
 */

const { setTimeout: sleep } = require('timers/promises');
const { spawn } = require('../lib/run');
const { nativePath } = require('../lib/platform');

// How long the Windows program gets to say it holds, and either one to end once told to.
const ANSWER_MS = 10000;

// What the Windows program prints once Windows took the call.
const HELD = 'held';

/**
 * The command line that keeps this computer awake for what the holds ask. On a Mac it ends with the process <pid>, even
 * one that is killed hard; on Windows once its input closes, which that process's end does.
 * @param {{screen?: boolean, strict?: boolean}} want `strict` refuses more than idle sleep, which Windows has no call for
 * @param {{platform: string, pid?: number, shellExe?: string}} on `shellExe`: the kit's Windows program (scriptShellExeOf)
 * @returns {string[]|null} null on a system the kit keeps nothing awake on
 */
const keepArgv = ({ screen, strict }, { platform, pid, shellExe }) => ({
  darwin: ['caffeinate', '-i', screen && '-d', strict && '-s', '-w', String(pid)].filter(Boolean),
  win32: [shellExe, '--hold', screen && 'screen'].filter(Boolean),
})[platform] ?? null;

/**
 * Whether the kit can keep a computer on <platform> awake.
 * @param {string} platform
 * @returns {boolean}
 */
const canKeep = (platform) => keepArgv({}, { platform }) !== null;

/**
 * How a keep-awake program ended, and whether that means it cannot hold here, rather than that somebody ended it: on
 * Windows an end before it said that it holds, on a Mac an exit code of its own.
 */
const endingOf = (code, signal, { isAnswering, hasHeld }) => ({
  why: signal === null ? `exited ${code}` : `was ended (${signal})`,
  isFault: isAnswering ? !hasHeld : code > 0,
});

/**
 * The one keep-awake program over the manager's life.
 * @param {{shellExe: string, retryMs: number, say: function(string): void}} options `retryMs`: the wait after a start that
 *   failed; `say` writes one line to the log
 * @returns {{keep: function(object): Promise<void>, end: function(): Promise<void>, fault: function(): (string|null)}}
 *   `keep` makes what runs fit what the holds want; `fault` is why nothing holds, null while it does
 */
const keeperOf = ({ shellExe, retryMs, say }) => {
  const { platform } = process;
  const isAnswering = platform === 'win32';
  // The program that runs, its command line, and the promise of its end.
  let running = null;
  let fault = null;
  let retryAt = 0;
  // The fault last said, so one that comes back at each try is one line.
  let said = null;

  const fail = (cmd, why) => {
    const hint = isAnswering ? '; `workkit update` builds that program again' : '';
    fault = `${isAnswering ? nativePath(cmd) : cmd} ${why}${hint}`;
    retryAt = Date.now() + retryMs;
    if (fault !== said) say(`nothing holds: ${fault}`);
    said = fault;
  };

  const end = async () => {
    if (running === null) return;
    const { proc, ended } = running;
    // Taken off first, so this end is none the watcher below reads as its own.
    running = null;
    if (isAnswering) proc.stdin.end();
    else proc.kill();
    if (await Promise.race([ended, sleep(ANSWER_MS, null, { ref: false })]) !== null) return;
    proc.kill('SIGKILL');
    await ended;
  };

  const start = async (argv) => {
    const [cmd, ...args] = argv;
    const proc = spawn(cmd, args, { stdio: isAnswering ? ['pipe', 'pipe', 'inherit'] : ['ignore', 'ignore', 'inherit'], windowsHide: true });
    let hasHeld = false;
    const holding = new Promise((resolve) => {
      const hold = () => {
        hasHeld = true;
        resolve(true);
      };
      if (!isAnswering) proc.once('spawn', hold);
      // A program that never started has no streams.
      proc.stdout?.once('data', (chunk) => String(chunk).startsWith(HELD) && hold());
      proc.stdin?.on('error', () => {});
    });
    const ended = new Promise((resolve) => {
      proc.on('error', (err) => resolve({ why: `could not start (${err.message})`, isFault: true }));
      proc.once('exit', (code, signal) => resolve(endingOf(code, signal, { isAnswering, hasHeld })));
    });
    running = { proc, line: argv.join(' '), ended };
    // Its own end: the next look starts it again, after the wait where it cannot hold here.
    const watched = ended.then(({ why, isFault }) => {
      if (running?.proc !== proc) return false;
      running = null;
      if (isFault) fail(cmd, why);
      else say(`${cmd} ${why}, so the next look starts it again`);
      return false;
    });
    const isHeld = await Promise.race([holding, watched, sleep(ANSWER_MS, null, { ref: false })]);
    if (isHeld === true) fault = null;
    if (isHeld !== null) return;
    await end();
    fail(cmd, 'gave no answer');
  };

  const keep = async (want) => {
    const argv = keepArgv(want, { platform, pid: process.pid, shellExe });
    if (running?.line === argv.join(' ')) {
      // It has lasted a look, so a fault that comes back is a new one.
      said = null;
      return;
    }
    if (running === null && fault !== null && Date.now() < retryAt) return;
    await end();
    await start(argv);
  };

  return { keep, end, fault: () => fault };
};

module.exports = { keepArgv, canKeep, keeperOf };
