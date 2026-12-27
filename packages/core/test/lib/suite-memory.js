// The memory limit of a suite file: the run's WORKKIT_SUITE_MEMORY, else
// LIMIT_MB, and one look every LOOK_MS at what all the run's suites hold. The
// runner (test/run.js) hands each worker over and ends the one past the limit.
// The door does not re-export it.

import fs from 'node:fs';
import os from 'node:os';
import { runValueOf } from './suite-timeout.js';
import { kitModule } from './kit-module.js';

// The kit's program starter: on Windows every argument goes quoted and verbatim.
const { spawn } = kitModule('run');
const {
  procStat, windowsTableStart, IS_WINDOWS, HAS_PROC,
} = kitModule('proc-state');

const MB = 1024 * 1024;

// The limit with no WORKKIT_SUITE_MEMORY, in MB, on a computer with twice as much or more.
const LIMIT_MB = 8192;
// How often the runner looks, and how long one program it asks may take. A read
// of the Windows table costs a PowerShell start, so it looks less often there.
const LOOK_MS = IS_WINDOWS ? 10_000 : 2_000;
const ASK_TIMEOUT_MS = 30_000;

// `footprint` counts what macOS compressed, at up to 30 ms of processor time per process. So it
// is asked for no group under GROUP_ASKED, nor for its small processes, whose resident number stands.
const GROUP_ASKED = 512 * MB;
const PROCESS_ASKED = 128 * MB;
const FOOTPRINT_LINE = /^.* \[(\d+)\]: .*\bFootprint: (\d+) B\b/gm;

// The process group among procStat's fields, and the resident memory in /proc/<pid>/status,
// in KB there, where stat counts it in pages of a size Node cannot read.
const STAT_PGRP = 2;
const RESIDENT_LINE = /^VmRSS:\s+(\d+) kB$/m;

/**
 * The memory one suite file may take, with all it started, in MB: the run's
 * WORKKIT_SUITE_MEMORY, else LIMIT_MB or half of the computer's memory, the
 * smaller. A value outside the rule is no limit but the line it stops a run with.
 * @returns {{limit: number|null, error: string|null}}
 */
export const suiteMemoryOf = () => {
  const { value, error } = runValueOf('WORKKIT_SUITE_MEMORY', 'megabytes');
  if (error !== null) return { limit: null, error };
  return { limit: value ?? Math.min(LIMIT_MB, Math.floor(os.totalmem() / 2 / MB)), error: null };
};

// The programs started and not yet done: the runner's exit ends each (watchMemory).
const running = new Set();

// What a program wrote on its stdout, without waiting for it: null when it did
// not start, failed or took too long. It never holds the runner's own end, which
// Node's own `timeout` would, so the bound is a timer of its own.
const bounded = (program, args) => new Promise((resolve) => {
  let child;
  try {
    child = spawn(program, args, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  } catch {
    // Node throws a start it has no event for, one with no memory left among them.
    resolve(null);
    return;
  }
  running.add(child);
  const answer = (text) => {
    clearTimeout(timer);
    running.delete(child);
    resolve(text);
  };
  const timer = setTimeout(() => {
    child.kill('SIGKILL');
    answer(null);
  }, ASK_TIMEOUT_MS).unref();
  child.on('error', () => answer(null));
  // The starter's refused child never started, so it has no streams to read.
  if (!child.stdout) return;
  let text = '';
  child.stdout.setEncoding('utf8').on('data', (chunk) => { text += chunk; });
  child.on('close', (code) => answer(code === 0 ? text : null));
  child.unref();
  child.stdout.unref();
});

// A process's resident memory from /proc, 0 for one that ended meanwhile.
const residentOf = (pid) => {
  try {
    return Number(RESIDENT_LINE.exec(fs.readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1] ?? 0) * 1024;
  } catch {
    return 0;
  }
};

// Each look below answers what a worker's pid holds, one `{ pid, bytes }` per process, or null when it failed.

// The members of the group the worker leads, from /proc, so a Linux image with no `ps` is looked at too.
const lookInProc = () => {
  let names;
  try {
    names = fs.readdirSync('/proc');
  } catch {
    return null;
  }
  const groups = Map.groupBy(names.filter((name) => /^\d+$/.test(name)), (name) => Number(procStat(name)?.[STAT_PGRP]));
  return (worker) => (groups.get(worker) ?? []).map((name) => ({ pid: Number(name), bytes: residentOf(name) }));
};

// The same from `ps`, in KB.
const lookByPs = async () => {
  const text = await bounded('ps', ['-axo', 'pid=,pgid=,rss=']);
  if (text === null) return null;
  const rows = text.split('\n').map((line) => line.trim().split(/\s+/).map(Number));
  return (worker) => rows.filter(([, group]) => group === worker).map(([pid, , size]) => ({ pid, bytes: size * 1024 }));
};

// The worker and each process under it by parent, since Windows has no groups. One created before the parent its
// row names is a stranger whose own parent's id came back, as membersOf in the kit's workflow/lib/tree.js reads it.
const lookInWindows = async () => {
  if (!process.env.SystemRoot) return null;
  const { file, args } = windowsTableStart(process.env.SystemRoot);
  let rows;
  try {
    rows = JSON.parse(await bounded(file, args));
  } catch {
    return null;
  }
  if (!Array.isArray(rows)) return null;
  const under = Map.groupBy(rows.filter((row) => row.created !== ''), (row) => row.ppid);
  return (worker) => {
    const tree = new Set(rows.filter((row) => row.pid === worker));
    // A set is walked in the order it grows, so each child added is walked too.
    for (const row of tree) {
      for (const child of under.get(row.pid) ?? []) if (child.created >= row.created) tree.add(child);
    }
    return [...tree];
  };
};

const processesNow = () => {
  if (IS_WINDOWS) return lookInWindows();
  return HAS_PROC ? lookInProc() : lookByPs();
};

const sizeOf = (rows) => rows.reduce((sum, row) => sum + row.bytes, 0);

// The footprint of each process in <pids> macOS answers for, one it refuses left out.
const footprintsOf = async (pids) => {
  const text = await bounded('/usr/bin/footprint', ['-f', 'bytes', ...pids.flatMap((pid) => ['-p', String(pid)])]);
  return new Map([...(text ?? '').matchAll(FOOTPRINT_LINE)].map(([, pid, bytes]) => [Number(pid), Number(bytes)]));
};

/**
 * Looks at the run's suites while one runs, all of them at once: what each
 * worker's process group holds (on Windows the processes under it), plus the
 * output the runner holds for it. A look never blocks the runner, one is passed
 * over while the last still runs, and a failed one counts for nothing.
 * @param {number} limit in MB
 * @returns {{watch: (pid: number, held: () => number, onPast: (how: string) => void) => {grew: () => void, end: () => void}, blindLine: () => string|null}}
 *   `watch` takes the worker <pid>, `held()` the bytes of its output the runner holds; `onPast` is called
 *   once, with what its failure says. `grew` asks of its output alone, between two looks; `end` ends the watch.
 *   `blindLine` is what a run says once when each look it made failed, else null
 */
export const watchMemory = (limit) => {
  const watched = new Map();
  let timer = null;
  let looking = false;
  let weighing = false;
  let failed = false;
  let answered = false;
  // A program left hanging ends with the run.
  process.on('exit', () => { for (const child of running) child.kill('SIGKILL'); });
  // Ends the watch of a suite past the limit with its line; one that ended meanwhile is watched no more.
  const judge = (pid, suite, taken) => {
    const bytes = taken + suite.held();
    if (bytes <= limit * MB || watched.get(pid) !== suite) return;
    watched.delete(pid);
    suite.onPast(`took more than ${limit} MB of memory (${Math.ceil(bytes / MB)} MB seen)`);
  };
  // The large groups' footprints, asked beside the looks, so a `footprint` that hangs never keeps the next look away.
  const weigh = async (seen) => {
    const large = new Set();
    for (const { suite, rows } of seen) {
      // Once large, asked from then on: what macOS compresses leaves the resident number.
      suite.large ||= sizeOf(rows) > GROUP_ASKED;
      for (const row of rows) if (row.bytes > PROCESS_ASKED) suite.asked.add(row.pid);
      if (suite.large) for (const row of rows) if (suite.asked.has(row.pid)) large.add(row.pid);
    }
    if (weighing || large.size === 0) return;
    weighing = true;
    const footprints = await footprintsOf([...large]);
    weighing = false;
    for (const { pid, suite, rows } of seen) {
      judge(pid, suite, sizeOf(rows.map((row) => ({ bytes: footprints.get(row.pid) ?? row.bytes }))));
    }
  };
  const look = async () => {
    if (looking) return;
    looking = true;
    const processesOf = await processesNow();
    looking = false;
    if (processesOf === null) {
      failed = true;
      return;
    }
    answered = true;
    const seen = [...watched].map(([pid, suite]) => ({ pid, suite, rows: processesOf(pid) }));
    // The resident memory alone is enough to end one.
    for (const { pid, suite, rows } of seen) judge(pid, suite, sizeOf(rows));
    if (process.platform === 'darwin') await weigh(seen);
  };
  return {
    watch: (pid, held, onPast) => {
      const suite = { held, onPast, large: false, asked: new Set() };
      watched.set(pid, suite);
      timer ??= setInterval(look, LOOK_MS).unref();
      return {
        grew: () => judge(pid, suite, 0),
        end: () => {
          if (watched.get(pid) === suite) watched.delete(pid);
          if (watched.size > 0) return;
          clearInterval(timer);
          timer = null;
        },
      };
    },
    blindLine: () => (failed && !answered
      ? `memory limit: no look at the suites' memory could be made, so nothing held them to ${limit} MB` : null),
  };
};
