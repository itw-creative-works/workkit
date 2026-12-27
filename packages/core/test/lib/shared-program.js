/**
 * One started program for every suite of a run that asks for it by name, an
 * emulator or a server: the first suite starts it and waits until it is ready,
 * every other gets what that one was answered, and it ends with the run. A small
 * process of its own keeps it (keep-program.js), so no suite's end takes it along
 * and a killed runner leaves none behind. The door re-exports `sharedProgram` alone.
 */

import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { SPAWN_TIMEOUT, pidIn } from './process.js';
import { processId } from './proc-state.js';
import { endGroup } from './spawn.js';
import { howEnded } from './node-test.js';
import { checkOptions } from './options.js';
import { kitModule } from './kit-module.js';
import {
  checkName, dropAnswer, keyDir, once, ownerOf, runFolder, triesIn,
} from './run-folder.js';

const { spawn } = kitModule('run');

const KEEPER = path.join(import.meta.dirname, 'keep-program.js');
const OPTIONS = ['command', 'args', 'cwd', 'env', 'ready', 'timeout'];

// The kind the run's folder keeps the programs under.
const KIND = 'program';

// How often a starting program is asked whether it is ready.
const READY_LOOK_MS = 100;
// How many of the last lines of its log a program that failed is told with.
const LOG_LINES = 20;
// How long the end of a run waits for a keeper to be done after its program, and how often it looks.
const KEEPER_GRACE_MS = 2000;
const KEEPER_LOOK_MS = 20;

// A try's files: the program's output, its pid until its keeper is done with it, and how it ended.
const filesOf = (dir) => ({ log: path.join(dir, 'log'), pid: path.join(dir, 'pid'), ended: path.join(dir, 'ended') });

// The end of what the program printed.
const endOf = (log) => {
  const said = fs.readFileSync(log, 'utf8').trimEnd();
  return said === '' ? 'it printed nothing' : `the end of its log:\n${said.split('\n').slice(-LOG_LINES).join('\n')}`;
};

// A caller's failure over the program <command> named <name>: <how> it went, then the end of its log.
const failure = (name, command, how, log, cause) => new Error(`sharedProgram '${name}': ${command} ${how}; ${endOf(log)}`, cause === undefined ? {} : { cause });

// How the program ended, <when> it did, null while its keeper says nothing of an end.
const endedIn = (file, when) => {
  if (!fs.existsSync(file)) return null;
  const { error, code, signal } = JSON.parse(fs.readFileSync(file, 'utf8'));
  return error === undefined ? `${howEnded({ code, signal })} ${when}` : `did not start: ${error}`;
};

// The program's keeper, started and handed its job, and the pipe to it. The pipe tells it that this suite lives, and
// neither holds this suite's own process open. On Windows it starts by two steps (keep-program.js).
const startKeeper = (name, files, job, platform) => {
  const log = fs.openSync(files.log, 'a');
  const keeper = spawn(process.execPath, [KEEPER, name, ...(platform === 'win32' ? ['by two steps'] : [])], {
    detached: true, windowsHide: true, stdio: ['ignore', log, log, 'pipe'],
  });
  fs.closeSync(log);
  const pipe = keeper.stdio[3];
  // A keeper that ended without reading its job leaves the why in the log.
  pipe.on('error', () => {});
  pipe.write(`${JSON.stringify({ ...job, files, suite: process.pid, maker: processId() })}\n`);
  pipe.unref();
  keeper.unref();
  return pipe;
};

// The program started in <dir>, this try's folder, and what its `ready` answered.
const startProgram = async (name, dir, {
  command, args = [], cwd = process.cwd(), env, ready, timeout = SPAWN_TIMEOUT,
}, platform) => {
  const files = filesOf(dir);
  const pipe = startKeeper(name, files, { dir: path.dirname(dir), command, args, cwd, env }, platform);
  const fail = (how, cause) => failure(name, command, how, files.log, cause);

  // One look, its throw or rejection kept until the program's own end was looked at, which may be why.
  const look = async (pid) => {
    try {
      return { answer: await ready({ pid, log: files.log }) };
    } catch (error) {
      return { error };
    }
  };
  // One timer over all the looks, so a look that never settles ends at it too.
  const { promise: late, resolve } = Promise.withResolvers();
  let isLate = false;
  const timer = setTimeout(() => {
    isLate = true;
    resolve({});
  }, timeout);
  try {
    for (;;) {
      const pid = pidIn(files.pid);
      const said = await Promise.race([pid === 0 ? {} : look(pid), late]);
      const how = endedIn(files.ended, 'before it was ready');
      if (how !== null) throw fail(how, said.error);
      if ('error' in said) throw fail(`is not ready, since ready() failed: ${said.error?.message ?? said.error}`, said.error);
      const { answer } = said;
      if (answer !== undefined) {
        if (JSON.stringify(answer) === undefined) throw new TypeError(`sharedProgram '${name}': ready() answers plain JSON, got a ${typeof answer}`);
        return answer;
      }
      if (isLate) throw fail(`was not ready after ${timeout}ms`);
      await sleep(READY_LOOK_MS);
    }
  } catch (err) {
    // Any second line has the keeper end the program, and the next caller starts its own once the keeper is gone.
    pipe.write('end\n');
    throw err;
  } finally {
    clearTimeout(timer);
  }
};

// Each program this process's run shares that its keeper is not done with, its pid and the file that says so; none
// in a run whose folder is another's, as a package's of a root run.
const running = () => {
  const run = runFolder();
  // A folder somebody cleared names nobody: its programs' keepers end them once this process is gone.
  if (ownerOf(run) !== process.pid || !fs.existsSync(run)) return [];
  return fs.readdirSync(run).filter((name) => name.startsWith(`${KIND}-`))
    .flatMap((name) => triesIn(path.join(run, name)))
    .map((dir) => ({ file: filesOf(dir).pid, pid: pidIn(filesOf(dir).pid) }))
    .filter(({ pid }) => pid !== 0);
};

/** The pid of each program this process's run shares that still runs, every one the leader of a process group of its own. */
export const programPids = () => running().map(({ pid }) => pid);

/**
 * Ends every program this process's run shares, each with its whole group, by endGroup's ladder, then waits until its
 * keeper is done, since nothing writes in the run's folder after it. One that will not end is said, and stops nothing.
 */
export const endPrograms = async () => {
  await Promise.all(running().map(async ({ pid, file }) => {
    await endGroup(pid).catch((err) => console.error(err.message));
    const deadline = Date.now() + KEEPER_GRACE_MS;
    while (fs.existsSync(file) && Date.now() < deadline) await sleep(KEEPER_LOOK_MS);
  }));
};

// No runner ends the programs of a suite run alone: this does once the cases are done, one end
// for all of them however many it starts, and their keepers do on any other end.
let endsAtExit = false;
const endAtExit = () => {
  if (endsAtExit || ownerOf(runFolder()) !== process.pid) return;
  endsAtExit = true;
  process.once('beforeExit', endPrograms);
};

/**
 * The program every suite of the run shares under <name>, started by the first that asks and
 * ended, its whole group, when the run ends; under `node <file>` alone, when the suite does.
 * @param {string} name
 * @param {{command: string, args?: string[], cwd?: string, env?: object, timeout?: number,
 *   ready: (program: {pid: number, log: string}) => any}} options the program as `start` takes it, in the foreground; `ready`, plain or async, is
 *   handed its pid and the path of its log file, and asked again until its answer, awaited, is not `undefined`, for `timeout` ms at most (SPAWN_TIMEOUT)
 * @param {{platform?: string}} [seams] the platform whose way of starting it is taken
 * @returns {Promise<any>} what `ready` answered, as JSON brings it, the first caller's to every one. It rejects with the end of the log when the
 *   program ended, ready or not, when `timeout` passed, and when `ready` failed; the next caller then starts it again
 */
export const sharedProgram = async (name, options = {}, { platform = process.platform } = {}) => {
  checkName('sharedProgram', name);
  checkOptions('sharedProgram', options, OPTIONS);
  if (typeof options.command !== 'string' || typeof options.ready !== 'function') throw new TypeError('sharedProgram() needs a command and a ready function');
  for (;;) {
    const { answer, tryDir } = await once(keyDir(KIND, name), `sharedProgram '${name}'`, (dir) => {
      endAtExit();
      return startProgram(name, dir, options, platform);
    });
    const { ended, log } = filesOf(tryDir);
    const how = endedIn(ended, 'after it was ready');
    if (how === null) return answer;
    // Of all that find it gone, the one that takes its answer away says so, and the others ask again.
    if (dropAnswer(tryDir)) throw failure(name, options.command, how, log);
  }
};
