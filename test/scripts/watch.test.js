// Tests for `workkit watch [--end] [suite|run|<pid>]`: the call attaches to the repo's
// live run, the suite's before the supervised one, or the narrowed run its pid names,
// prints the log's last 20 lines and follows it to the run's code; a run that ended
// with no call attached still gives its code once; with no live run it says so;
// `--end` ends the named run on request; a narrowed run's start clears this repo's
// day-old leftover slots and those a gone remover left; the color gate paints what
// it prints. The world is test/lib/supervise-world.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, alive, pidIn, run, start, SPAWN_TIMEOUT, waitTimedOut,
} = require('../lib/harness');
const {
  IS_WINDOWS, BASH, NO_RC, jsPath, shellPath, cygpathStub, joinPath,
} = require('../lib/platform');
const { nativePath } = require('../../workflow/lib/platform');
const { skipWithoutWrapper, wiredNpmEnv } = require('../lib/script-shell');
const { suiteLockPath } = require('../lib/suite-record');
const { runPathsUnder } = require('../lib/run-paths');
const {
  CHECK_MINUTES, skipOnWindows, pidOf, reap, silent, writesPid, ended, read, realOf, handLock, claimNaming, tagOf, deadPid,
  STAYS, SPINS,
} = require('../lib/supervise');
const {
  LONG_CHECK, COLOR_ON, mkWorld, runLog, suiteLog, workkitStart, workkit, linesToLast, waitsFor,
} = require('../lib/supervise-world');

const USAGE = 'usage: workkit watch [--end] [suite|run|<pid>]';
const REQUEST_LINE = 'detach: the run was ended on request (exit 143)';
const TWO_LIVE = 'watch: two runs are live; name one: workkit watch --end suite or workkit watch --end run';
const NO_RUN = /^watch: no run is live in (.+)$/m;
const ESC = '\u001b';

const superviseStart = (world, script, env = world.env) => workkitStart(['supervise', '--', 'node', '-e', script], { cwd: world.repo, env });

// Busy and silent, so the run asks for a look, until <go> exists; then it exits <code>.
const busyUntil = (pidFile, go, code) => `${writesPid(pidFile)}\nconst fs = require('fs');\n${SPINS} if (fs.existsSync(${jsPath(go)})) process.exit(${code});`;

// The supervised run's lock folder: the suite lock's per-repo recipe, under the run lock's name.
const runLock = (w) => {
  const suite = suiteLockPath(w.workflowHome, w.repo);
  return path.join(path.dirname(path.dirname(suite)), 'claude-run-lock', path.basename(suite));
};

/** A supervised run that asked for a look, then ended with 3 while no call was attached to it; <t> the case's context. */
const lookedThenEnded = async (t, w, pidFile) => {
  const go = path.join(w.out, 'go');
  const res = await workkit(['supervise', '--', 'node', '-e', busyUntil(pidFile, go, 3)], { cwd: w.repo, env: w.env });
  assert.strictEqual(res.code, 125, `the run asked for a look, got: ${res.output}`);
  fs.writeFileSync(go, '');
  await t.waitFor(() => assert.notStrictEqual(read(path.join(runLock(w), 'done')), '', `the run never ended; its log: ${JSON.stringify(read(runLog(w)))}`), { timeout: SPAWN_TIMEOUT });
};

/**
 * A world whose `npm test -- <name>` runs narrowed.js: it leaves its pid in
 * `<name>.pid`, writes `narrowed-marker`, then works in silence, so the run asks
 * for a look, until `<name>.go` exists; then it exits 3. A bare `npm test` is the
 * suite: `suite.pid`, a `suite-tick` line a quarter check apart, exit 6 on `suite.go`.
 * The env npm runs under, and each run's pid and go files by name. <check> sets
 * the check length, the short one unless a case needs no look.
 */
const narrowedWorld = ({ check = CHECK_MINUTES } = {}) => {
  const w = mkWorld({
    check,
    files: { 'package.json': `${JSON.stringify({ name: 'fixture', private: true, scripts: { test: 'node narrowed.js' } })}\n` },
  });
  fs.writeFileSync(path.join(w.repo, 'narrowed.js'), [
    "const fs = require('fs');",
    "const name = process.argv[2] || 'suite';",
    `const at = (ext) => ${jsPath(w.out)} + '/' + name + ext;`,
    "fs.writeFileSync(at('.pid'), String(process.pid));",
    `if (!process.argv[2]) { setInterval(() => { console.log('suite-tick'); if (fs.existsSync(at('.go'))) process.exit(6); }, 300); ${STAYS}; }`,
    `else { fs.writeSync(1, 'narrowed-marker\\n'); ${SPINS} if (fs.existsSync(at('.go'))) process.exit(3); }`,
  ].join('\n'));
  return {
    w, env: wiredNpmEnv(w), pidFile: (name) => path.join(w.out, `${name}.pid`), go: (name) => path.join(w.out, `${name}.go`),
  };
};

/** `npm test -- <name>` in a narrowedWorld, started and not waited on. */
const narrowedCall = ({ w, env }, name) => start(BASH, [...NO_RC, '-c', 'exec npm "$@"', 'npm', 'test', '--', name],
  { cwd: w.repo, env, detached: true });

/** `npm test -- <name>` in a narrowedWorld, run until its look ends the call: the pid its look line names. */
const lookedNarrowed = async (world, name) => {
  const call = narrowedCall(world, name);
  try {
    const { status } = await call.done;
    assert.strictEqual(status, 125, `the narrowed run ${name} asked for a look, got: ${call.output()}`);
    const said = /workkit watch (\d+)/.exec(call.output());
    assert.ok(said, `the look line names the watch call with a pid, got: ${call.output()}`);
    return said[1];
  } finally {
    await call.end('SIGKILL');
  }
};

/** The slot of the narrowed run whose look named <pid>: its log and its lock folder, from runPaths under the world's env. */
const slotOf = ({ w, env }, pid) => {
  const root = run('git', ['rev-parse', '--show-toplevel'], { cwd: w.repo }).stdout.trim();
  const [slot] = runPathsUnder(env, [[root, 'test', pid]]);
  return slot;
};

/**
 * The suite lock and the run lock of <w>'s repo from runPaths under <env>: the
 * spelling the run holding it writes in a `foreground` file.
 */
const lockPaths = (w, env = w.env) => {
  const root = run('git', ['rev-parse', '--show-toplevel'], { cwd: w.repo }).stdout.trim();
  const [{ lock: suite }, { lock: runLock }] = runPathsUnder(env, [[root, 'suite'], [root, 'run']]);
  return { suite, run: runLock };
};

/** The same two locks as Node opens them, where a planted lock goes on every platform. */
const lockFolders = (w) => ({ suite: suiteLockPath(w.workflowHome, w.repo), run: runLock(w) });

/** Plant <lock> as a run held in the foreground leaves it: a live pid, and the enclosing run's lock. */
const plantForeground = (lock, enclosing) => {
  fs.mkdirSync(lock, { recursive: true });
  fs.writeFileSync(path.join(lock, 'pid'), `${process.pid}\n`);
  fs.writeFileSync(path.join(lock, 'foreground'), `${enclosing}\n`);
};

/** Narrowed runs <names>, each left by a look and then let end with no call attached: their slots, each holding its done file; <t> the case's context. */
const finishedNarrowed = async (t, world, names) => {
  const pids = await Promise.all(names.map((name) => lookedNarrowed(world, name)));
  for (const name of names) fs.writeFileSync(world.go(name), '');
  const slots = pids.map((pid) => slotOf(world, pid));
  for (const { lock } of slots) await t.waitFor(() => assert.ok(fs.existsSync(path.join(lock, 'done')), `the run never ended: no done file in ${lock}`), { timeout: SPAWN_TIMEOUT });
  return slots;
};

/** A slot's log, lock folder and every file in it, last modified <ms> ago. */
const age = ({ log, lock }, ms) => {
  const then = new Date(Date.now() - ms);
  for (const file of [log, lock, ...fs.readdirSync(lock).map((name) => path.join(lock, name))]) fs.utimesSync(file, then, then);
};

const HOUR = 60 * 60 * 1000;

/** The pid of <parent>'s child whose command line names <needle>, or 0 while there is none. */
const childPid = (parent, needle) => {
  const row = run('ps', ['-A', '-ww', '-o', 'pid=,ppid=,command=']).stdout.split('\n').map((line) => line.trim().split(/\s+/))
    .find(([, ppid, ...cmd]) => Number(ppid) === parent && cmd.join(' ').includes(needle));
  return row ? Number(row[0]) : 0;
};

/** End every handle a case started, whichever of them it got to. */
const endAll = (...calls) => Promise.all(calls.filter(Boolean).map((call) => call.end('SIGKILL')));

/**
 * A world whose root `npm test` runs `suite.js`, a node script that leaves its own
 * pid, prints `suite-marker` and exits 6 once its go file exists; the env every
 * call there runs under, and both runs' pid files.
 */
const bothWorld = () => {
  const w = mkWorld({ files: { 'package.json': `${JSON.stringify({ name: 'fixture', private: true, scripts: { test: 'node suite.js' } })}\n` } });
  const suitePid = path.join(w.out, 'suite.pid');
  fs.writeFileSync(path.join(w.repo, 'suite.js'), waitsFor(suitePid, path.join(w.out, 'go-suite'), { lines: ['suite-marker'], code: 6 }));
  return { w, env: wiredNpmEnv(w), suitePid, runPid: path.join(w.out, 'cmd.pid') };
};

/**
 * Start a root `npm test` and a supervised run that prints `run-marker` and exits
 * 7 on its go file, then end the two calls that started them; both runs live on.
 * @param {object} t the case's context, whose waitFor waits
 * @returns {Promise<{suite: number, run: number}>} the two runs' pids
 */
const startBoth = async (t, { w, env, suitePid, runPid }) => {
  const suite = start(BASH, [...NO_RC, '-c', 'exec npm "$@"', 'npm', 'test'], { cwd: w.repo, env, detached: true });
  let supervised;
  try {
    await t.waitFor(() => assert.ok(read(suiteLog(w)).includes('suite-marker'), `the suite never started; npm said: ${suite.output()}`), { timeout: SPAWN_TIMEOUT });
    supervised = superviseStart(w, waitsFor(runPid, path.join(w.out, 'go-run'), { lines: ['run-marker'], code: 7 }), env);
    await t.waitFor(() => assert.ok(read(runLog(w)).includes('run-marker'), `the supervised run never started; it said: ${supervised.output()}`), { timeout: SPAWN_TIMEOUT });
  } finally {
    await endAll(suite, supervised);
  }
  const pids = { suite: pidIn(suitePid), run: pidIn(runPid) };
  const gone = Object.entries(pids).filter(([, pid]) => !(pid > 0 && alive(pid))).map(([name, pid]) => `the ${name}'s pid ${pid}`);
  assert.strictEqual(gone.length, 0, `both runs outlive the calls that started them; not alive: ${gone.join(', ')}`);
  return pids;
};

/**
 * `workkit supervise -- npm test` started in a world whose root `npm test` runs
 * suite.js, which leaves its pid and waits: the suite held in the foreground
 * under the supervised run. The world, its npm env, the pid file and the call.
 */
const foregroundSuite = () => {
  const w = mkWorld({ files: { 'package.json': `${JSON.stringify({ name: 'fixture', private: true, scripts: { test: 'node suite.js' } })}\n` } });
  const pidFile = path.join(w.out, 'suite.pid');
  fs.writeFileSync(path.join(w.repo, 'suite.js'), waitsFor(pidFile, path.join(w.out, 'go'), { lines: ['suite-marker'], code: 0 }));
  const env = wiredNpmEnv(w);
  return { w, env, pidFile, supervised: workkitStart(['supervise', '--', 'npm', 'test'], { cwd: w.repo, env }) };
};

describe('workkit watch: attaching to the live run', () => {
  test('a live supervised run: the log\'s last 20 lines, then the run followed to its own code', async (t) => {
    const w = mkWorld();
    const pidFile = path.join(w.out, 'cmd.pid');
    const go = path.join(w.out, 'go');
    const lines = Array.from({ length: 30 }, (_, i) => `line-${String(i + 1).padStart(2, '0')}`);
    const supervised = superviseStart(w, waitsFor(pidFile, go, { lines, after: 'after-attach', code: 5 }));
    let watch;
    try {
      await t.waitFor(() => assert.ok(read(runLog(w)).includes('line-30'), `the run never wrote its lines; it said: ${supervised.output()}`), { timeout: SPAWN_TIMEOUT });
      // Watch attaches again once the call that started the run is gone.
      await supervised.end('SIGKILL');
      assert.ok(alive(await pidOf(t, pidFile)), 'the run outlives the call that started it');
      watch = workkitStart(['watch'], { cwd: w.repo, env: w.env });
      await t.waitFor(() => assert.ok(watch.output().includes('line-30'), `watch never printed the log; it said: ${watch.output()}`), { timeout: SPAWN_TIMEOUT });
      fs.writeFileSync(go, '');
      const { status } = await watch.done;
      const said = linesToLast(watch.output());
      assert.strictEqual(status, 5, `the run's own code, got: ${watch.output()}`);
      const missing = lines.slice(10).filter((line) => !said.includes(line));
      assert.deepStrictEqual(missing, [], `the log's last 20 lines, got: ${watch.output()}`);
      assert.ok(!said.includes('line-10'), `and no line before them, got: ${watch.output()}`);
      assert.ok(said.includes('after-attach'), `then what the run wrote after the attach, got: ${watch.output()}`);
    } finally {
      reap(pidIn(pidFile));
      await endAll(supervised, watch);
    }
  });

  test('a live supervised run watched with the gate forced on: the backlog and the followed lines painted', async (t) => {
    const w = mkWorld();
    const pidFile = path.join(w.out, 'cmd.pid');
    const go = path.join(w.out, 'go');
    const supervised = superviseStart(w, waitsFor(pidFile, go, { lines: ['  ✓ backlog'], after: '  ✓ followed', code: 0 }));
    let watch;
    try {
      await t.waitFor(() => assert.ok(read(runLog(w)).includes('✓ backlog'), `the run never wrote its line; it said: ${supervised.output()}`), { timeout: SPAWN_TIMEOUT });
      watch = workkitStart(['watch'], { cwd: w.repo, env: { ...w.env, ...COLOR_ON } });
      const painted = (name) => `  ${ESC}[32m✓${ESC}[39m ${name}`;
      await t.waitFor(() => assert.ok(watch.output().includes(painted('backlog')), `watch never painted the backlog; it said: ${JSON.stringify(watch.output())}`), { timeout: SPAWN_TIMEOUT });
      fs.writeFileSync(go, '');
      const { status } = await watch.done;
      assert.strictEqual(status, 0, `the run's own code, got: ${watch.output()}`);
      assert.ok(linesToLast(watch.output()).includes(painted('followed')), `the followed line painted, got: ${JSON.stringify(watch.output())}`);
    } finally {
      reap(pidIn(pidFile));
      await endAll(supervised, watch);
    }
  });

  test('a watch attached beside the still-attached supervise call: both calls exit with the run\'s code', async (t) => {
    const w = mkWorld();
    const pidFile = path.join(w.out, 'cmd.pid');
    const go = path.join(w.out, 'go');
    const supervised = superviseStart(w, waitsFor(pidFile, go, { lines: ['run-marker'], code: 5 }));
    let watch;
    try {
      await t.waitFor(() => assert.ok(read(runLog(w)).includes('run-marker'), `the run never started; it said: ${supervised.output()}`), { timeout: SPAWN_TIMEOUT });
      watch = workkitStart(['watch'], { cwd: w.repo, env: w.env });
      await t.waitFor(() => assert.ok(watch.output().includes('run-marker'), `watch never printed the log; it said: ${watch.output()}`), { timeout: SPAWN_TIMEOUT });
      fs.writeFileSync(go, '');
      const [first, second] = await Promise.all([supervised.done, watch.done]);
      assert.strictEqual(first.status, 5, `the supervise call exits with the run's code, got: ${supervised.output()}`);
      assert.strictEqual(second.status, 5, `the watch call exits with the run's code, got: ${watch.output()}`);
    } finally {
      reap(pidIn(pidFile));
      await endAll(supervised, watch);
    }
  });

  // Only the cases with a live suite run need npm's script shell; a narrowed
  // run that asks for a look needs both the script shell and a process read.
  test('a live suite run and a live supervised run: watch and watch suite follow the suite\'s, watch run the supervised one', { skip: skipWithoutWrapper() }, async (t) => {
    const both = bothWorld();
    const { w, env } = both;
    const calls = {};
    try {
      await startBoth(t, both);
      for (const name of ['watch', 'suite', 'run']) {
        calls[name] = workkitStart(name === 'watch' ? ['watch'] : ['watch', name], { cwd: w.repo, env });
      }
      for (const [name, marker] of [['watch', 'suite-marker'], ['suite', 'suite-marker'], ['run', 'run-marker']]) {
        await t.waitFor(() => assert.ok(calls[name].output().includes(marker), `${name} never showed ${marker}; it said: ${calls[name].output()}`), { timeout: SPAWN_TIMEOUT });
      }
      fs.writeFileSync(path.join(w.out, 'go-suite'), '');
      fs.writeFileSync(path.join(w.out, 'go-run'), '');
      for (const [name, code, other] of [['watch', 6, 'run-marker'], ['suite', 6, 'run-marker'], ['run', 7, 'suite-marker']]) {
        const { status } = await calls[name].done;
        assert.strictEqual(status, code, `${name} ends with its run's code, got: ${calls[name].output()}`);
        assert.ok(!calls[name].output().includes(other), `${name} showed its own run's log alone, got: ${calls[name].output()}`);
      }
    } finally {
      reap(pidIn(both.suitePid), pidIn(both.runPid));
      await endAll(...Object.values(calls));
    }
  });

  test('a narrowed npm test a look left running: workkit watch <pid> from the look line follows it to its end and its code', { skip: skipOnWindows() || skipWithoutWrapper() }, async (t) => {
    const world = narrowedWorld();
    const { w, env } = world;
    let watch;
    try {
      const pid = await lookedNarrowed(world, 'one');
      assert.ok(alive(await pidOf(t, world.pidFile('one'))), 'the narrowed run outlives the call that started it');
      watch = workkitStart(['watch', pid], { cwd: w.repo, env });
      await t.waitFor(() => assert.ok(watch.output().includes('narrowed-marker'), `watch never printed the run's log; it said: ${watch.output()}`), { timeout: SPAWN_TIMEOUT });
      assert.ok(!ended(watch.child), `watch is still attached while the run goes on; it said: ${watch.output()}`);
      fs.writeFileSync(world.go('one'), '');
      const followed = await watch.done;
      assert.strictEqual(followed.status, 3, `watch returns the run's own code, got: ${watch.output()}`);
    } finally {
      reap(pidIn(world.pidFile('one')));
      await endAll(watch);
    }
  });

  test('two narrowed npm tests a look left running: workkit watch with no name exits 2, its line naming both', { skip: skipOnWindows() || skipWithoutWrapper() }, async () => {
    const world = narrowedWorld();
    const { w, env } = world;
    try {
      const pids = await Promise.all(['one', 'two'].map((name) => lookedNarrowed(world, name)));
      const res = await workkit(['watch'], { cwd: w.repo, env });
      assert.strictEqual(res.code, 2, `watch with two narrowed runs and no name exits 2, got: ${res.output}`);
      const names = (line) => pids.every((pid) => new RegExp(`\\b${pid}\\b`).test(line));
      assert.ok(linesToLast(res.output).some(names), `one line names both runs ${pids.join(' and ')}, got: ${res.output}`);
    } finally {
      reap(pidIn(world.pidFile('one')), pidIn(world.pidFile('two')));
    }
  });

  test('a narrowed run at its start clears a leftover slot of this repo whose done file is past a day old, and keeps an hour-old one', { skip: skipOnWindows() || skipWithoutWrapper() }, async (t) => {
    const world = narrowedWorld();
    try {
      const [old, recent] = await finishedNarrowed(t, world, ['old', 'recent']);
      age(old, 48 * HOUR);
      age(recent, HOUR);
      // Its go file first, so the new run ends at once.
      fs.writeFileSync(world.go('fresh'), '');
      const fresh = narrowedCall(world, 'fresh');
      const { status } = await fresh.done;
      assert.strictEqual(status, 3, `the new narrowed run ran to its own code, got: ${fresh.output()}`);
      assert.ok(!fs.existsSync(old.log) && !fs.existsSync(old.lock), `the day-old slot is gone: ${old.log}, ${old.lock}`);
      assert.ok(fs.existsSync(recent.log) && fs.existsSync(path.join(recent.lock, 'done')), `the hour-old slot is kept: ${recent.log}, ${recent.lock}`);
    } finally {
      reap(...['old', 'recent', 'fresh'].map((name) => pidIn(world.pidFile(name))));
    }
  });

  test('a narrowed run at its start clears a slot whose lock holds only the gone mark of a gone remover and no done file, and keeps one whose remover lives', { skip: skipOnWindows() || skipWithoutWrapper() }, async () => {
    const world = narrowedWorld();
    const [abandoned, removing] = [deadPid(), deadPid(1)].map((pid) => slotOf(world, pid));
    for (const [slot, remover] of [[abandoned, deadPid()], [removing, process.pid]]) {
      fs.mkdirSync(path.dirname(slot.log), { recursive: true });
      fs.writeFileSync(slot.log, '');
      handLock(slot.lock, { [`gone.${tagOf(remover)}`]: '' });
    }
    try {
      // Its go file first, so the new run ends at once.
      fs.writeFileSync(world.go('fresh'), '');
      const fresh = narrowedCall(world, 'fresh');
      const { status } = await fresh.done;
      assert.strictEqual(status, 3, `the new narrowed run ran to its own code, got: ${fresh.output()}`);
      assert.ok(!fs.existsSync(abandoned.lock), `the gone remover's slot lock is cleared: ${abandoned.lock}`);
      assert.deepStrictEqual(fs.readdirSync(removing.lock), [`gone.${tagOf(process.pid)}`], `the live remover's slot lock stays: ${removing.lock}`);
    } finally {
      reap(pidIn(world.pidFile('fresh')));
    }
  });
});

describe('workkit watch: no run to attach to', () => {
  test('no live run: the no-run line naming the root, exit 1', async () => {
    const w = mkWorld();
    const res = await workkit(['watch'], { cwd: w.repo, env: w.env });
    assert.strictEqual(res.code, 1, `exit 1, got: ${res.output}`);
    const said = NO_RUN.exec(res.output);
    assert.ok(said, `the no-run line, got: ${res.output}`);
    assert.strictEqual(realOf(said[1]), realOf(w.repo), `the line names the repo's root, got: ${said[0]}`);
  });

  test('a run that asked for a look and then ended with 3, no call attached: watch prints the log\'s last lines and exits 3, a second watch the no-run line', { skip: skipOnWindows() }, async (t) => {
    const w = mkWorld({ check: CHECK_MINUTES });
    const pidFile = path.join(w.out, 'cmd.pid');
    try {
      await lookedThenEnded(t, w, pidFile);
      const first = await workkit(['watch'], { cwd: w.repo, env: w.env });
      assert.strictEqual(first.code, 3, `the run's own code, got: ${first.output}`);
      assert.ok(linesToLast(first.output).includes('supervise: exit 3'), `the log's last lines, got: ${first.output}`);
      const second = await workkit(['watch'], { cwd: w.repo, env: w.env });
      assert.strictEqual(second.code, 1, `the second watch exits 1, got: ${second.output}`);
      assert.match(second.output, NO_RUN, `the second watch prints the no-run line, got: ${second.output}`);
    } finally {
      reap(pidIn(pidFile));
    }
  });

  test('a folder outside any git repo: the line that says so, exit 1', async () => {
    const w = mkWorld();
    const res = await workkit(['watch'], { cwd: mkTmp('watch-nogit-'), env: w.env });
    assert.strictEqual(res.code, 1, `exit 1, got: ${res.output}`);
    assert.ok(linesToLast(res.output).includes('watch: not inside a git repository'), `the line, got: ${res.output}`);
  });

  test('any other argument: the usage line, exit 2', async () => {
    const w = mkWorld();
    for (const args of [['nope'], ['--end', 'nope'], ['--stop']]) {
      const res = await workkit(['watch', ...args], { cwd: w.repo, env: w.env });
      assert.strictEqual(res.code, 2, `exit 2 for [${args}], got: ${res.output}`);
      assert.ok(linesToLast(res.output).includes(USAGE), `the usage line for [${args}], got: ${res.output}`);
    }
  });
});

describe('workkit watch --end', () => {
  test('a live run and watch --end: the request line, exit 0, the command is gone, the attached call exits 143, the lock dropped', async (t) => {
    const w = mkWorld();
    const pidFile = path.join(w.out, 'cmd.pid');
    const supervised = superviseStart(w, silent(pidFile));
    try {
      const cmd = await pidOf(t, pidFile);
      const res = await workkit(['watch', '--end'], { cwd: w.repo, env: w.env });
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.output}`);
      assert.ok(linesToLast(res.output).includes(REQUEST_LINE), `the request line, got: ${res.output}`);
      await t.waitFor(() => assert.ok(!alive(cmd), `the command ${cmd} outlived the request`), { timeout: SPAWN_TIMEOUT });
      const { status } = await supervised.done;
      assert.strictEqual(status, 143, `the still-attached supervise call gets the run's code, got: ${supervised.output()}`);
      const after = await workkit(['watch'], { cwd: w.repo, env: w.env });
      assert.strictEqual(after.code, 1, `a watch after the end exits 1, got: ${after.output}`);
      assert.match(after.output, NO_RUN, `a watch after the end prints the no-run line, got: ${after.output}`);
    } finally {
      reap(pidIn(pidFile));
      await endAll(supervised);
    }
  });

  test('a live suite run and a narrowed run a look left: watch --end with no name exits 2, names each, ends neither', { skip: skipOnWindows() || skipWithoutWrapper() }, async (t) => {
    const world = narrowedWorld();
    const { w, env } = world;
    const suite = start(BASH, [...NO_RC, '-c', 'exec npm "$@"', 'npm', 'test'], { cwd: w.repo, env, detached: true });
    try {
      await t.waitFor(() => assert.ok(read(suiteLog(w)).includes('suite-tick'), `the suite never started; npm said: ${suite.output()}`), { timeout: SPAWN_TIMEOUT });
      const pid = await lookedNarrowed(world, 'one');
      const runs = [pidIn(world.pidFile('suite')), pidIn(world.pidFile('one'))];
      const res = await workkit(['watch', '--end'], { cwd: w.repo, env });
      assert.strictEqual(res.code, 2, `watch --end with two runs and no name exits 2, got: ${res.output}`);
      assert.match(res.output, /\bsuite\b/, `the output names the suite, got: ${res.output}`);
      assert.match(res.output, new RegExp(`\\b${pid}\\b`), `the output names the narrowed run ${pid}, got: ${res.output}`);
      await assert.rejects(t.waitFor(() => assert.ok(runs.some((each) => !alive(each))), { interval: 1, timeout: 500 }), waitTimedOut, `both runs still live after the refusal: ${runs.join(', ')}`);
    } finally {
      reap(pidIn(world.pidFile('suite')), pidIn(world.pidFile('one')));
      await endAll(suite);
    }
  });

  test('a narrowed run with its own call attached and watch --end <pid>: the call exits 143 on its closing line, the slot gone', { skip: skipOnWindows() || skipWithoutWrapper() }, async (t) => {
    const world = narrowedWorld({ check: LONG_CHECK });
    const { w, env } = world;
    const attached = narrowedCall(world, 'one');
    try {
      await pidOf(t, world.pidFile('one'));
      let wrapper = 0;
      await t.waitFor(() => assert.ok((wrapper = childPid(attached.pid, 'script-shell')) > 0, `npm (pid ${attached.pid}) never showed a script-shell child`), { timeout: SPAWN_TIMEOUT });
      const slot = slotOf(world, wrapper);
      await t.waitFor(() => assert.ok(fs.existsSync(slot.log) && fs.existsSync(slot.lock), `the run's slot is there while it runs: ${slot.log}, ${slot.lock}`), { timeout: SPAWN_TIMEOUT });
      // The attached call is held stopped while watch --end runs, so watch reads the
      // end first: the order that left the attached call no record.
      process.kill(wrapper, 'SIGSTOP');
      const res = await workkit(['watch', '--end', String(wrapper)], { cwd: w.repo, env });
      process.kill(wrapper, 'SIGCONT');
      assert.strictEqual(res.code, 0, `watch --end exits 0, got: ${res.output}`);
      const { status } = await attached.done;
      assert.strictEqual(status, 143, `the attached call gets the run's code, got: ${attached.output()}`);
      assert.ok(linesToLast(attached.stdout()).includes('script-shell: exit 143'), `its closing line, got: ${attached.output()}`);
      assert.ok(!fs.existsSync(slot.log) && !fs.existsSync(slot.lock), `the slot is gone: ${slot.log}, ${slot.lock}`);
    } finally {
      reap(pidIn(world.pidFile('one')));
      await endAll(attached);
    }
  });

  test('a finished narrowed run nobody collected beside a live suite: watch --end with no name ends the suite, never exit 2', { skip: skipOnWindows() || skipWithoutWrapper() }, async (t) => {
    const world = narrowedWorld();
    const { w, env } = world;
    let suite;
    try {
      await finishedNarrowed(t, world, ['one']);
      suite = start(BASH, [...NO_RC, '-c', 'exec npm "$@"', 'npm', 'test'], { cwd: w.repo, env, detached: true });
      await t.waitFor(() => assert.ok(read(suiteLog(w)).includes('suite-tick'), `the suite never started; npm said: ${suite.output()}`), { timeout: SPAWN_TIMEOUT });
      const suitePid = await pidOf(t, world.pidFile('suite'));
      const res = await workkit(['watch', '--end'], { cwd: w.repo, env });
      assert.strictEqual(res.code, 0, `the finished run is no live run, so the suite alone is ended, got: ${res.output}`);
      assert.ok(linesToLast(res.output).includes(REQUEST_LINE), `the request line, got: ${res.output}`);
      await t.waitFor(() => assert.ok(!alive(suitePid), `the suite ${suitePid} outlived the request`), { timeout: SPAWN_TIMEOUT });
    } finally {
      reap(pidIn(world.pidFile('suite')), pidIn(world.pidFile('one')));
      await endAll(suite);
    }
  });

  test('a run that asked for a look and then ended with 3, no call attached: watch --end prints the ended line with its code, exit 0, the lock dropped', { skip: skipOnWindows() }, async (t) => {
    const w = mkWorld({ check: CHECK_MINUTES });
    const pidFile = path.join(w.out, 'cmd.pid');
    try {
      await lookedThenEnded(t, w, pidFile);
      const res = await workkit(['watch', '--end'], { cwd: w.repo, env: w.env });
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.output}`);
      assert.ok(linesToLast(res.output).includes('watch: the run ended already (exit 3)'), `the ended line, got: ${res.output}`);
      const after = await workkit(['watch'], { cwd: w.repo, env: w.env });
      assert.strictEqual(after.code, 1, `a watch after the end exits 1, got: ${after.output}`);
      assert.match(after.output, NO_RUN, `a watch after the end prints the no-run line, got: ${after.output}`);
    } finally {
      reap(pidIn(pidFile));
    }
  });

  test('a suite run held in the foreground under workkit supervise: watch --end with no name ends the supervised run, never exit 2', { skip: skipWithoutWrapper() }, async (t) => {
    const { w, env, pidFile, supervised } = foregroundSuite();
    try {
      const suite = await pidOf(t, pidFile);
      const res = await workkit(['watch', '--end'], { cwd: w.repo, env });
      assert.strictEqual(res.code, 0, `the foreground suite is no run to choose, so the supervised one is ended, got: ${res.output}`);
      assert.ok(linesToLast(res.output).includes(REQUEST_LINE), `the request line, got: ${res.output}`);
      await t.waitFor(() => assert.ok(!alive(suite), `the suite ${suite} outlived the end`), { timeout: SPAWN_TIMEOUT });
    } finally {
      reap(pidIn(pidFile));
      await endAll(supervised);
    }
  });

  test('a suite run held in the foreground under workkit supervise: watch --end suite says so, exit 1, no end file, the run goes on', { skip: skipWithoutWrapper() }, async (t) => {
    const { w, env, pidFile, supervised } = foregroundSuite();
    try {
      const suite = await pidOf(t, pidFile);
      const lock = suiteLockPath(w.workflowHome, w.repo);
      assert.ok(fs.existsSync(path.join(lock, 'pid')), `the foreground run holds the suite lock at ${lock}`);
      const refusal = await workkit(['watch', '--end', 'suite'], { cwd: w.repo, env });
      assert.strictEqual(refusal.code, 1, `exit 1, got: ${refusal.output}`);
      const said = linesToLast(refusal.output);
      assert.strictEqual(said.length, 1, `one line naming the foreground hold and the call that ends it, got: ${refusal.output}`);
      assert.match(said[0], /foreground/, `one line naming the foreground hold and the call that ends it, got: ${refusal.output}`);
      assert.ok(said[0].includes('workkit watch --end run'), `one line naming the foreground hold and the call that ends it, got: ${refusal.output}`);
      assert.ok(!fs.existsSync(path.join(lock, 'end')), 'no end request was written');
      assert.ok(alive(suite), `the suite ${suite} still runs`);
    } finally {
      reap(pidIn(pidFile));
      await endAll(supervised);
    }
  });

  test('a suite run held in the foreground under workkit supervise: watch --end run ends it', { skip: skipWithoutWrapper() }, async (t) => {
    const { w, env, pidFile, supervised } = foregroundSuite();
    try {
      const suite = await pidOf(t, pidFile);
      const res = await workkit(['watch', '--end', 'run'], { cwd: w.repo, env });
      assert.strictEqual(res.code, 0, `watch --end run exits 0, got: ${res.output}`);
      assert.ok(linesToLast(res.output).includes(REQUEST_LINE), `the request line, got: ${res.output}`);
      await t.waitFor(() => assert.ok(!alive(suite), `the suite ${suite} outlived the end`), { timeout: SPAWN_TIMEOUT });
    } finally {
      reap(pidIn(pidFile));
      await endAll(supervised);
    }
  });

  // Each lock is planted as its run leaves it: a live pid, and the marker naming
  // the enclosing run's lock. The line may quote the call it refuses, and names
  // no other call but the one that ends the enclosing run.
  for (const [typed, enclosing, ends] of [
    ['run', (locks) => locks.suite, 'workkit watch --end suite'],
    ['suite', (locks) => path.join(path.dirname(locks.run), 'another-run-lock'), null],
  ]) {
    test(`the ${typed} lock held in the foreground under ${ends ? 'the suite lock' : 'neither lock'}: watch --end ${typed} exits 1 on one line ${ends ? `naming ${ends}` : 'naming no other watch call'}, no end file`, async () => {
      const w = mkWorld();
      const lock = lockFolders(w)[typed];
      plantForeground(lock, enclosing(lockPaths(w)));
      const res = await workkit(['watch', '--end', typed], { cwd: w.repo, env: w.env });
      assert.strictEqual(res.code, 1, `exit 1, got: ${res.output}`);
      const said = linesToLast(res.output);
      assert.strictEqual(said.length, 1, `one line, got: ${res.output}`);
      if (ends) assert.ok(said[0].includes(ends), `the line names ${ends}, got: ${res.output}`);
      const others = (said[0].match(/workkit watch --end \w+/g) || []).filter((call) => call !== ends && call !== `workkit watch --end ${typed}`);
      assert.deepStrictEqual(others, [], `the line names no call that leaves the run going, got: ${res.output}`);
      assert.ok(!fs.existsSync(path.join(lock, 'end')), 'no end request was written');
    });
  }

  // On Windows a run may write the enclosing lock in another spelling of the folder
  // watch computes: the native one of a shell path, or the shell one of a native
  // path, which the real cygpath and shellPath give here. Node's watch folds spellings
  // by the platform it runs on, never by OSTYPE, so no other platform can stage it.
  for (const [typed, enclosing] of [['suite', 'run'], ['run', 'suite']]) {
    test(`the ${typed} lock held in the foreground under the ${enclosing} lock spelled another way: watch --end ${typed} exits 1 on one line naming the foreground hold and workkit watch --end ${enclosing}, no end file`, {
      skip: !IS_WINDOWS && 'the second spelling of a path is Windows\' own, and watch reads the platform it runs on',
    }, async () => {
      const w = mkWorld();
      const cyg = mkTmp('watch-cygpath-');
      cygpathStub(cyg);
      const env = { ...w.env, OSTYPE: 'msys', PATH: joinPath(cyg, w.env.PATH) };
      const enclosingShell = lockPaths(w, env)[enclosing];
      const spelled = [nativePath(enclosingShell), shellPath(enclosingShell)]
        .find((other) => other && other !== enclosingShell);
      assert.ok(spelled, `a second spelling of ${enclosingShell}`);
      const lock = lockFolders(w)[typed];
      plantForeground(lock, spelled);
      const res = await workkit(['watch', '--end', typed], { cwd: w.repo, env });
      assert.strictEqual(res.code, 1, `exit 1, got: ${res.output}`);
      const said = linesToLast(res.output);
      assert.strictEqual(said.length, 1, `one line naming the foreground hold and workkit watch --end ${enclosing}, got: ${res.output}`);
      assert.match(said[0], /foreground/, `one line naming the foreground hold and workkit watch --end ${enclosing}, got: ${res.output}`);
      assert.ok(said[0].includes(`workkit watch --end ${enclosing}`), `one line naming the foreground hold and workkit watch --end ${enclosing}, got: ${res.output}`);
      assert.ok(!fs.existsSync(path.join(lock, 'end')), 'no end request was written');
    });
  }

  test('a run lock holding a plain process that ends on the end file and writes no done file: watch --end run exits 1 on the gone line with its pid, never the did-not-end line', async () => {
    const w = mkWorld();
    const lock = lockFolders(w).run;
    const end = path.join(lock, 'end');
    const plain = start(process.execPath, ['-e', `const fs = require('fs'); setInterval(() => { if (fs.existsSync(${jsPath(end)})) process.exit(0); }, 50); ${STAYS};`]);
    try {
      handLock(lock, { claim: claimNaming('plain'), 'id.plain': '', pid: `${plain.pid}\n` });
      const res = await workkit(['watch', '--end', 'run'], { cwd: w.repo, env: w.env });
      assert.strictEqual(res.code, 1, `exit 1, got: ${res.output}`);
      const said = linesToLast(res.output);
      const goneLine = `watch: the run's supervisor (pid ${plain.pid}) is gone and left no answer`;
      assert.ok(said.includes(goneLine), `the line ${goneLine}, got: ${res.output}`);
      assert.ok(!said.some((line) => line.includes('did not end')), `not the line for a wait that ran out, got: ${res.output}`);
    } finally {
      await plain.end('SIGKILL');
    }
  });

  test('watch --end run under WORKKIT_RUN_END_TIMEOUT=abc: the refusal line, no stack, exit 1, no end request written and the run still going', async () => {
    const w = mkWorld();
    const lock = lockFolders(w).run;
    const plain = start(process.execPath, ['-e', STAYS]);
    try {
      handLock(lock, { claim: claimNaming('plain'), 'id.plain': '', pid: `${plain.pid}\n` });
      const res = await workkit(['watch', '--end', 'run'], { cwd: w.repo, env: { ...w.env, WORKKIT_RUN_END_TIMEOUT: 'abc' } });
      assert.strictEqual(res.code, 1, `exit 1, got: ${res.output}`);
      const said = linesToLast(res.output).filter((line) => line.trim() !== '');
      assert.strictEqual(said.length, 1, `one line, no stack, got: ${res.output}`);
      assert.ok(said[0].endsWith('WORKKIT_RUN_END_TIMEOUT must be a positive whole number of milliseconds, got abc'), `the refusal line, got: ${res.output}`);
      assert.deepStrictEqual([fs.existsSync(path.join(lock, 'end')), alive(plain.pid)], [false, true], 'no end request, the run as it was');
    } finally {
      await plain.end('SIGKILL');
    }
  });

  test('two live runs: watch --end with no name is refused, exit 2, both live; watch --end run ends the supervised one alone', { skip: skipWithoutWrapper() }, async (t) => {
    const both = bothWorld();
    const { w, env } = both;
    try {
      const { suite, run } = await startBoth(t, both);
      const refused = await workkit(['watch', '--end'], { cwd: w.repo, env });
      assert.strictEqual(refused.code, 2, `the refusal's code, got: ${refused.output}`);
      assert.ok(linesToLast(refused.output).includes(TWO_LIVE), `the refusal line, got: ${refused.output}`);
      await assert.rejects(t.waitFor(() => assert.ok(!alive(suite) || !alive(run)), { interval: 1, timeout: 500 }), waitTimedOut, 'both runs still live after the refusal');
      const ended = await workkit(['watch', '--end', 'run'], { cwd: w.repo, env });
      assert.strictEqual(ended.code, 0, `exit 0, got: ${ended.output}`);
      assert.ok(linesToLast(ended.output).includes(REQUEST_LINE), `the request line, got: ${ended.output}`);
      await t.waitFor(() => assert.ok(!alive(run), `the supervised command ${run} outlived the request`), { timeout: SPAWN_TIMEOUT });
      assert.ok(alive(suite), `the suite ${suite} still runs`);
    } finally {
      reap(pidIn(both.suitePid), pidIn(both.runPid));
    }
  });
});
