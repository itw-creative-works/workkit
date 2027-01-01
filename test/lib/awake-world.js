/**
 * The keep-awake suites' world: a machine folder and a Claude home of a case's own with the ask turned on, idle
 * programs that own the holds, the asks made in this process, the manager its own manager.json names with the one
 * child it holds, the waits for its looks, and the end of all of it however the case went.
 * Consumers: test/scripts/awake/hold.test.js, manager.test.js and awake.test.js, and test/scripts/detach.test.js and ship.test.js.
 */

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  mkTmp, start, alive, waitTimedOut, SPAWN_TIMEOUT, CASE_TIMEOUT,
} = require('./harness');
const {
  IS_WINDOWS, NODE_DIR, SYSTEM_PATH, WINDOWS_CSC, joinPath, nodeHomeEnv, spawn, spawnSync,
} = require('./platform');
const { STAYS } = require('./supervise');
const { underEnv } = require('./under-env');
const { runId, procStart } = require('../../workflow/lib/proc-state');
const { readJsonOrNull, namesIn } = require('../../workflow/lib/read');
const { pause } = require('../../workflow/lib/pause');
const { holdAwake, letSleep } = require('../../workflow/awake/hold');

// The gap between two looks of a case's manager, by WORKKIT_AWAKE_INTERVAL.
const LOOK_MS = 100;

// How long a manager gets to end by itself once its list is gone, before the case ends it.
const END_WAIT_MS = 20 * LOOK_MS;

// How far a stopped process is let on at a time.
const STEP_MS = 0.2;

// Every world of this suite, for the last look that none left a manager.
const worlds = [];

/** The skip value of a case that needs a manager: false, or why no program keeps this system awake here. */
const skipWithoutKeeper = () => {
  if (IS_WINDOWS) return !fs.existsSync(WINDOWS_CSC) && 'no C# compiler on this Windows, so the program that keeps it awake cannot be built';
  return process.platform !== 'darwin' && 'the kit keeps nothing awake on this system, so no manager runs';
};

/** <pid>'s run, its process id and its start, as a hold's owner and manager.json name one. */
const runOf = (w, pid) => runId(pid, procStart(pid, spawnSync, w.exe));

/** The process id a run names. */
const pidOfRun = (run) => Number.parseInt(run, 10);

/** Whether the run <run> still goes: its process runs and started when the run says. */
const runLives = (w, run) => alive(pidOfRun(run)) && runOf(w, pidOfRun(run)) === run;

/** manager.json as it stands, null for none; the run it names is kept, so the case's end can end it. */
const stateOf = (w) => {
  const state = readJsonOrNull(w.state);
  if (typeof state?.run === 'string') w.runs.add(state.run);
  return state;
};

/** The process id of the manager manager.json names, null when none is named or its run is over. */
const managerOf = (w) => {
  const run = stateOf(w)?.run;
  return run !== undefined && runLives(w, run) ? pidOfRun(run) : null;
};

// Every row of the Mac's process table, read past any ps a case put on a PATH; <flags> ahead of the columns.
const psRows = (...flags) => spawnSync('/bin/ps', [...flags, '-ww', '-o', 'pid=,ppid=,pgid=,command='], {
  encoding: 'utf8', maxBuffer: Infinity, timeout: SPAWN_TIMEOUT,
}).stdout.split('\n').map((line) => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(line)).filter(Boolean)
  .map(([, pid, ppid, pgid, command]) => ({
    pid: Number(pid), ppid: Number(ppid), pgid: Number(pgid), command,
  }));

// The same of the children of <pid> on Windows. No cmdlet: one loads a module, which is slow under a scratch home.
const windowsChildren = (pid) => {
  const script = [
    `$rows = foreach ($p in ([wmisearcher]'SELECT ProcessId, CommandLine FROM Win32_Process WHERE ParentProcessId = ${pid}').Get()) {`,
    "  '' + $p.ProcessId + ' ' + $p.CommandLine",
    '}',
    '$rows -join "`n"',
  ].join('\n');
  const powershell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const res = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { encoding: 'utf8', timeout: SPAWN_TIMEOUT });
  return res.stdout.split(/\r?\n/).map((line) => /^(\d+) (.*)$/.exec(line)).filter(Boolean)
    .map(([, child, command]) => ({ pid: Number(child), command }));
};

const KEEPER = IS_WINDOWS ? /script-shell\.exe"?\s+"?--hold\b/ : /^(?:\S*\/)?caffeinate /;

/** The keep-awake programs <pid> is the parent of, each with what it keeps: the screen on too, a strict one. */
const keepersOf = (pid) => (IS_WINDOWS ? windowsChildren(pid) : psRows('-A').filter((row) => row.ppid === pid))
  .filter(({ command }) => KEEPER.test(command))
  .map((row) => ({
    pid: row.pid,
    command: row.command,
    screen: IS_WINDOWS ? /\bscreen\b/.test(row.command) : row.command.split(' ').includes('-d'),
    strict: row.command.split(' ').includes('-s'),
  }));

/**
 * The managers running or starting for the worlds given, read from their variables, which a Mac's `ps -E` shows of a
 * person's own processes. Elsewhere it is the manager each world's own manager.json names.
 */
const managersIn = (...given) => {
  if (process.platform !== 'darwin') return given.map(managerOf).filter((pid) => pid !== null);
  return psRows('-A', '-E')
    .filter(({ command }) => /\bmanager\.js (?:start|run)\b/.test(command)
      && given.some((w) => `${command} `.includes(` WORKKIT_USER_DIR=${w.userDir} `)))
    .map(({ pid }) => pid);
};

/** When the manager last looked, its sign of life: the change time of manager.json, 0 with none there. */
const signOf = (w) => fs.statSync(w.state, { throwIfNoEntry: false })?.mtimeMs ?? 0;

/** Waits for a sign of life past <after>, caught on sight, and answers its time. */
const signAfter = async (t, w, after) => {
  await t.waitFor(() => assert.ok(signOf(w) > after, 'the manager looked again'), { interval: 1, timeout: SPAWN_TIMEOUT });
  return signOf(w);
};

/** Waits for <times> more looks. Two hold one that began after the call, whatever the manager was at. */
const looked = async (t, w, times = 2) => {
  for (let n = 0; n < times; n += 1) await signAfter(t, w, signOf(w));
};

/** The ids on the list: each hold's file with a text in it, sorted. */
const idsIn = (w) => namesIn(w.holds)
  .filter((name) => name.endsWith('.json') && fs.statSync(path.join(w.holds, name), { throwIfNoEntry: false })?.size > 0)
  .map((name) => name.slice(0, -'.json'.length)).sort();

/** A hold as its file has it, null for none. */
const recordOf = (w, id) => readJsonOrNull(path.join(w.holds, `${id}.json`));

// The access time a planted hold is born with, in seconds: any read of it moves that on.
const NEVER_READ = 1;

/** A hold put on the list by hand, for one no ask would write now: asked hours ago, or by a program of another kind. */
const plant = (w, record) => {
  const aside = path.join(w.dir, `${record.id}.json`);
  fs.writeFileSync(aside, `${JSON.stringify(record)}\n`);
  fs.utimesSync(aside, NEVER_READ, Date.now() / 1000);
  fs.mkdirSync(w.holds, { recursive: true });
  fs.renameSync(aside, path.join(w.holds, `${record.id}.json`));
};

/** Whether anybody read the planted hold <id> since, or took it off. */
const isRead = (w, id) => fs.statSync(path.join(w.holds, `${id}.json`), { throwIfNoEntry: false })?.atimeMs !== NEVER_READ * 1000;

/** The session file of the Claude chat that runs as <pid>, named <name>. */
const named = (w, pid, name) => {
  const dir = path.join(w.claudeHome, 'sessions');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${pid}.json`), JSON.stringify({ pid, sessionId: `session-${pid}`, name }));
};

/**
 * Waits for the manager that runs with one keep-awake child, holding what <want> says and no more.
 * @returns {Promise<{pid: number, child: {pid: number, command: string}}>}
 */
const kept = async (t, w, { screen = false, strict = false } = {}) => {
  let found;
  await t.waitFor(() => {
    const pid = managerOf(w);
    assert.notStrictEqual(pid, null, 'a manager runs');
    const children = keepersOf(pid);
    assert.deepStrictEqual(children.map((child) => ({ screen: child.screen, strict: child.strict })),
      [{ screen, strict: strict && !IS_WINDOWS }], 'its one child, and what it holds');
    found = { pid, child: children[0] };
  }, { timeout: SPAWN_TIMEOUT });
  return found;
};

// The asks lay a world's variables on this process, so they go one at a time: two cases may run side by side.
let last = Promise.resolve();

/** <fn> run in this process under the world's variables, and what it answered. */
const under = (w, fn) => {
  const answer = last.then(() => underEnv(w.env, fn));
  last = answer.catch(() => {});
  return answer;
};

/** The holds asked for in this process, <owner> the started program they belong to. */
const ask = (w, holds, owner) => under(w, () => holdAwake([].concat(holds), { owner: owner.pid }));

/** The holds of these ids let go. */
const letGo = (w, ...ids) => under(w, () => letSleep(ids));

/** A program that does nothing until the case ends it, to own a hold: its bound is the case's own, never one wait's. */
const idle = (t) => {
  const program = start(process.execPath, ['-e', STAYS], { timeout: CASE_TIMEOUT });
  t.after(() => program.end('SIGKILL'));
  return program;
};

/** The manager <pid> ended with no warning, as a crash or a person would, and gone when this answers. */
const endHard = async (t, w, pid) => {
  assert.strictEqual(managerOf(w), pid, 'it is the run manager.json names');
  process.kill(pid, 'SIGKILL');
  await t.waitFor(() => assert.strictEqual(alive(pid), false, 'the manager is gone'), { timeout: SPAWN_TIMEOUT });
};

// A stopped process cannot end itself, and a run ended from outside runs no cleanup. So a program in a session of its
// own is told of each one, a line `<pid> <1 stopped, 0 not>`, and lets them go on once this process and its pipe are gone.
const LETS_GO_ON = [
  "for (const name of ['SIGHUP', 'SIGINT', 'SIGTERM']) process.on(name, () => {});",
  'const stopped = new Set();',
  "require('readline').createInterface({ input: process.stdin }).on('line', (line) => {",
  "  const [pid, isStopped] = line.split(' ').map(Number);",
  "  stopped[isStopped ? 'add' : 'delete'](pid);",
  "}).on('close', () => {",
  "  for (const pid of stopped) try { process.kill(pid, 'SIGCONT'); } catch { /* it ended */ }",
  '});',
].join('\n');

let guard;

/** Tells the program above, started at the first stop, that <pid> stands still or goes on. */
const tellGuard = (pid, isStopped) => {
  if (guard === undefined) {
    guard = spawn(process.execPath, ['-e', LETS_GO_ON], { detached: true, stdio: ['pipe', 'ignore', 'ignore'] });
    guard.unref();
    guard.stdin.unref();
  }
  guard.stdin.write(`${pid} ${isStopped ? 1 : 0}\n`);
};

/**
 * <fn> run while <pid> stands still, so all of it falls between two steps of that process: it is let on a fraction of
 * a millisecond at a time until <reached> says it stands where the case wants it, then <further> ms. Windows has no
 * such signal, and a process that ended meanwhile needs none: there <fn> runs beside it.
 */
const whileStopped = async (pid, fn, { reached = () => true, further = 0 } = {}) => {
  const signal = (name) => {
    try {
      if (!IS_WINDOWS) process.kill(pid, name);
    } catch (err) {
      if (err.code !== 'ESRCH') throw err;
    }
  };
  const letOn = (ms) => {
    signal('SIGCONT');
    pause(ms);
    signal('SIGSTOP');
  };
  const giveUp = Date.now() + SPAWN_TIMEOUT;
  if (!IS_WINDOWS) tellGuard(pid, true);
  signal('SIGSTOP');
  try {
    while (!IS_WINDOWS && !reached() && Date.now() < giveUp) letOn(STEP_MS);
    if (further > 0) letOn(further);
    return await fn();
  } finally {
    signal('SIGCONT');
    if (!IS_WINDOWS) tellGuard(pid, false);
  }
};

// The world's end: its list goes, which ends a manager and one still starting, and a run its manager.json named that
// goes on all the same is ended by its id.
const endWorld = async (t, w) => {
  stateOf(w);
  fs.rmSync(w.awake, { recursive: true, force: true, maxRetries: 20 });
  const going = () => {
    stateOf(w);
    return [...w.runs].filter((run) => runLives(w, run));
  };
  await t.waitFor(() => assert.deepStrictEqual(going(), []), { timeout: END_WAIT_MS })
    .catch((err) => { if (!waitTimedOut(err)) throw err; });
  for (const run of going()) process.kill(pidOfRun(run), 'SIGKILL');
};

/** Waits until no world of this suite has a manager left, for the file's last hook. */
const noneLeft = (t) => t.waitFor(() => assert.deepStrictEqual(managersIn(...worlds), [], 'managers the suite left running'), { timeout: SPAWN_TIMEOUT });

/**
 * A world of the case's own, ended with it: <vars> laid over its variables, `bin` a folder first on its PATH.
 * @returns {object} the folders and files, `env` its variables, `runs` each manager's run seen in it
 */
const mkWorld = (t, vars = {}) => {
  const dir = mkTmp('awake-');
  const home = path.join(dir, 'home');
  const userDir = path.join(home, '.workkit');
  const claudeHome = path.join(home, '.claude');
  const bin = path.join(dir, 'bin');
  for (const folder of [userDir, claudeHome, bin]) fs.mkdirSync(folder, { recursive: true });
  // Loaded there alone: it builds the program as it loads.
  if (IS_WINDOWS) require('./script-shell').wireShell(userDir);
  const awake = path.join(userDir, 'awake');
  const w = {
    dir,
    home,
    userDir,
    claudeHome,
    bin,
    awake,
    holds: path.join(awake, 'holds'),
    state: path.join(awake, 'manager.json'),
    lock: path.join(awake, 'manager.lock'),
    exe: IS_WINDOWS ? path.join(userDir, 'script-shell.exe') : null,
    runs: new Set(),
    env: nodeHomeEnv(home, {
      PATH: joinPath(bin, NODE_DIR, SYSTEM_PATH),
      WORKKIT_USER_DIR: userDir,
      WORKKIT_CLAUDE_HOME: claudeHome,
      WORKKIT_AWAKE: 'on',
      WORKKIT_AWAKE_INTERVAL: String(LOOK_MS),
      // The kit's own wait, not the suites' long one: a second manager gives up as it would on a person's machine.
      WORKKIT_LOCK_TIMEOUT: '5000',
      ...vars,
    }),
  };
  worlds.push(w);
  t.after((after) => endWorld(after ?? t, w));
  return w;
};

module.exports = {
  LOOK_MS, skipWithoutKeeper, mkWorld, noneLeft, idle, ask, letGo, under, plant, isRead, named, recordOf, idsIn, stateOf, managerOf, managersIn,
  psRows, runOf, signAfter, looked, kept, endHard, whileStopped,
};
