/**
 * The small process that keeps one shared program (shared-program.js): it starts
 * the program in a process group of its own and ends that group once the run is
 * gone, however it went, or once the suite that asked is gone before the program
 * was ready. The runner ends the group itself on every end it lives to see.
 * Its first argument is the shared name, for whoever reads the process list. Its
 * pipe, descriptor 3, holds the job as one JSON line, then a second line when the
 * suite wants the program ended, and stays open for as long as the suite lives.
 */

import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { kitModule } from './kit-module.js';
import { alive, processId } from './proc-state.js';
import { endGroup } from './spawn.js';
import {
  dropFolderOf, isAnswered, ownerOf, passMaker,
} from './run-folder.js';

// The kit's program starter: on Windows every argument goes quoted and verbatim.
const { spawn } = kitModule('run');
const { whileHeld, writeWhole } = kitModule('whole-write');
const IS_WINDOWS = process.platform === 'win32';

// The descriptor of the suite's pipe. Never its stdin, which Node closes in the suite once
// the process the suite started is gone, as it is at once in the start by two steps (below).
const PIPE = 3;

// How often it looks whether the run still goes, which starts a `ps` on a Mac.
const OWNER_LOOK_MS = 2000;

/**
 * Starts the job's program and keeps it to its end.
 * @param {{dir: string, suite: number, maker: string, files: {log: string, pid: string, ended: string},
 *   command: string, args: string[], cwd: string, env?: object}} job `dir` the key's folder, `suite` the process that
 *   asked and `maker` its id, `files` where this one writes the program's output, its pid while it runs, and how it ended
 * @param {{once: Function}} lines the suite's pipe, its `close` the suite's end
 */
const keep = ({ dir, suite, maker, files, command, args, cwd, env }, lines) => {
  // A suite that ended meanwhile may have a successor starting its own by now.
  if (!passMaker(dir, maker, processId())) process.exit(0);
  const run = path.dirname(dir);
  const owner = ownerOf(run);
  let isOwnerGone = false;

  // How the program ended, for the suite that waits for it, or the next that asks for it.
  const tell = (ended) => {
    try { writeWhole(files.ended, JSON.stringify(ended)); } catch { /* the run's folder is gone already */ }
  };
  // The pid goes last, so the runner that waits for it finds nobody writing in the folder.
  const finish = () => {
    if (isOwnerGone || !alive(owner)) dropFolderOf(owner, run);
    whileHeld(() => fs.rmSync(files.pid, { force: true }));
    process.exit(0);
  };
  const notStarted = (err) => {
    tell({ error: err.message });
    finish();
  };

  const log = fs.openSync(files.log, 'a');
  let child;
  try {
    child = spawn(command, args, {
      cwd, env, detached: !IS_WINDOWS, windowsHide: true, stdio: ['ignore', log, log],
    });
  } catch (err) {
    // Node refuses some calls before it starts anything, an empty name or a zero byte.
    notStarted(err);
  }
  if (child.pid === undefined) {
    child.once('error', notStarted);
    return;
  }

  // One ladder whatever asks for it: a second SIGINT makes many programs drop what they still save.
  let ending = null;
  const end = () => {
    ending ??= endGroup(child.pid).catch((err) => console.error(err.message));
    return ending;
  };
  // A program is over once its first process is: what that left running goes with it.
  child.once('exit', async (code, signal) => {
    tell({ code, signal });
    await end();
    finish();
  });
  const look = setInterval(() => {
    if (alive(owner)) return;
    clearInterval(look);
    isOwnerGone = true;
    end();
  }, OWNER_LOOK_MS);
  // A second line is the suite's own call for the end, and the close is the suite gone.
  lines.once('line', end);
  lines.once('close', () => {
    isOwnerGone ||= owner === suite;
    if (isOwnerGone || !isAnswered(dir)) end();
  });
  // A folder that is gone by now is a run that ended meanwhile.
  try { writeWhole(files.pid, String(child.pid)); } catch { end(); }
};

// The start by two steps, a second argument's: this process starts the one that keeps, hands it the pipe, and is
// gone. On Windows a tree is found by each process's parent, so a suite's own end, a taskkill of its tree,
// would else take the program every other suite uses.
if (process.argv.length > 3) {
  spawn(process.execPath, [import.meta.filename, process.argv[2]], {
    detached: true, windowsHide: true, stdio: ['ignore', 'inherit', 'inherit', PIPE],
  }).unref();
} else {
  const lines = createInterface({ input: new net.Socket({ fd: PIPE }) });
  lines.once('line', (line) => keep(JSON.parse(line), lines));
}
