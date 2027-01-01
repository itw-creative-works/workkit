// Tests for workflow/lib/detach.js, the detached runner: a bad argument list is
// a usage error, and a command it launches outlives the process that launched
// it, leaving its output in the log and its exit code in the done file. And for
// a run started through `run` of runs.js on top of it, as the script shell starts one: whose lock a run drops, when a finished run's
// lock is taken over, the code two attached calls get (one through attachRun), the whole run an
// INT ends, and askEnd's answers. Then the supervisor's
// checks (frozen, busy, a look, an end on request or one that fails, a failed process read), the hold
// that keeps the computer awake while it runs, codeOf's reading of a spawnSync result, and body.js's signal codes.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, alive, pidIn, run, start, SPAWN_TIMEOUT, waitTimedOut,
} = require('../lib/harness');
const {
  IS_WINDOWS, BASH, NO_RC, NODE_DIR, jsPath, stubToolJs, systemPathWith, homeEnv,
} = require('../lib/platform');
const {
  CHECK_MINUTES, skipOnWindows, FROZEN_LINE, checkSettings, rootHolding, rootWith, pidOf, reap,
  writesPid, silent, busy, ended, read, lastLine, realOf, handLock, claimNaming, actsAfter, writesAfter, deadPid, holding,
  attachArgv, underEndWait, ridesSignals, nodeBody, launchBody, STAYS, SPINS,
} = require('../lib/supervise');
const { scratchWorkflowHome } = require('../lib/workflow-home');
const { runJob, runUnder, startRun } = require('../lib/kit-under');
const { mkWorld, workkitStart, waitsFor } = require('../lib/supervise-world');
const { repoMarkerPath } = require('../lib/suite-record');
const {
  skipWithoutKeeper, mkWorld: awakeWorld, idsIn, recordOf, runOf, kept, psRows,
} = require('../lib/awake-world');

const LIB = path.join(__dirname, '..', '..', 'workflow', 'lib');
const DETACH = path.join(LIB, 'detach.js');

const detach = (...args) => run(process.execPath, [DETACH, ...args]);

/** attachRun's node argv on the run runJob placed in <dir>, <marker> touched first; it exits with the attach's rc. */
const attachTo = (dir, pid, marker) => attachArgv(path.join(dir, 'log'), path.join(dir, 'lock'), pid, marker);
// It names no home, so a run under it alone would ask the machine's own manager to keep the computer awake: that is off.
const RUN_ENV = { PATH: systemPathWith(NODE_DIR), WORKKIT_AWAKE: 'off' };

/**
 * A scratch machine folder, so no case reads the machine's own settings: the env
 * naming it, holding <settings> as its settings file when given.
 */
const machineEnv = (settings) => {
  const { workflowHome, env } = scratchWorkflowHome('detach-home-');
  if (settings) {
    fs.mkdirSync(workflowHome, { recursive: true });
    fs.writeFileSync(path.join(workflowHome, 'settings.json'), settings);
  }
  return homeEnv(path.dirname(workflowHome), { PATH: process.env.PATH, WORKKIT_USER_DIR: env.WORKKIT_USER_DIR });
};

/** A machine env whose PATH finds a `ps` that fails, ahead of node and the system tools. */
const failingPsEnv = (dir) => {
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  stubToolJs(bin, 'ps', 'process.exitCode = 1;');
  return { ...machineEnv(), PATH: systemPathWith(bin, NODE_DIR) };
};

// The fake commands beside the shared ones, each writing its own pid to <pidFile>.
// One short busy child after another, each about 0.4 seconds on one core, nothing written.
const shortBusyChildren = (pidFile) => [
  "const { spawnSync } = require('child_process');",
  writesPid(pidFile),
  "const child = 'const end = Date.now() + 400; while (Date.now() < end) {}';",
  `${SPINS} spawnSync(process.execPath, ['-e', child]);`,
].join('\n');
const ignoresTerm = (pidFile) => `process.on('SIGTERM', () => {});\n${silent(pidFile)}`;
// A silent parent of a child running <childScript>, in its own session when <detached>.
const parentOf = (pidFile, childScript, detached) => [
  "const { spawn } = require('child_process');",
  `spawn(process.execPath, ['-e', ${JSON.stringify(childScript)}], { detached: ${detached}, stdio: 'ignore' });`,
  silent(pidFile),
].join('\n');
// A line to the log a quarter check apart, then exit 3, about ten checks in.
const TICKS = "let n = 0; setInterval(() => { console.log('tick'); n += 1; if (n === 40) process.exit(3); }, 300);";

/** launchBody of node -e <script>, under a scratch machine folder unless <env> names one; the supervisor's pid. */
const launch = (dir, script, { env = machineEnv(), ...opts } = {}) => launchBody(dir, [process.execPath, '-e', script], { env, ...opts });

// An evidence line naming <pid>: `detach:   <pid> <seconds>s <command>`.
const evidenceOf = (pid) => new RegExp(`(?:^|\\n)detach: {3}${pid} [0-9.]+s \\S`);
const LOOK_LINE = /^detach: the run goes on; read (.+), then run workkit watch to keep waiting or workkit watch --end to end it \(exit 125\)$/m;
const BAD_VALUE_LINE = /^detach: tests\.check must be a number of minutes above 0 \(got (.+)\)$/m;

const REQUEST_LINE = 'detach: the run was ended on request (exit 143)';

describe('detach: the argument list', () => {
  test('a bad argument list: exit 2, nothing launched', () => {
    const dir = mkTmp('detach-usage-');
    const logFile = path.join(dir, 'log');
    const done = path.join(dir, 'done');
    const ran = path.join(dir, 'ran');
    const cmd = [process.execPath, '-e', `require('fs').writeFileSync(${JSON.stringify(ran)}, '')`];
    const bad = [[], [logFile], [logFile, done], [logFile, done, '--'], [logFile, done, ...cmd]];
    for (const args of bad) {
      const res = detach(...args);
      assert.strictEqual(res.status, 2, `usage error for argv ${JSON.stringify(args)}, stderr: ${res.stderr}`);
    }
    assert.ok(!fs.existsSync(ran), 'no bad list ran its command');
    assert.ok(!fs.existsSync(done), 'no bad list wrote a done file');
  });
});

describe('detach: the command outlives its launcher', () => {
  test('a parent that launches detach.js and exits at once: the command completes, done holds its code', async (t) => {
    const dir = mkTmp('detach-run-');
    const logFile = path.join(dir, 'log');
    const done = path.join(dir, 'done');
    fs.writeFileSync(logFile, 'stale line from an earlier run\n');
    const cmd = [process.execPath, '-e', "setTimeout(() => { console.log('finished'); process.exit(4); }, 2000)"];
    // The parent hands detach.js its own argv and exits with its code, at once.
    const parent = run(process.execPath, ['-e', [
      "const r = require('child_process').spawnSync(process.execPath, process.argv.slice(1), { encoding: 'utf8' });",
      'process.stdout.write(r.stdout || ""); process.stderr.write(r.stderr || "");',
      'process.exit(r.status === null ? 1 : r.status);',
    ].join(' '), DETACH, logFile, done, '--', ...cmd]);
    assert.strictEqual(parent.status, 0, `detach.js exits 0, stderr: ${parent.stderr}`);
    assert.match(parent.stdout, /^\d+\s*$/, `detach.js prints the supervisor's pid, got: ${JSON.stringify(parent.stdout)}`);
    const pid = Number(parent.stdout.trim());
    assert.ok(alive(pid), 'the supervisor is alive after its launcher exited');
    assert.ok(!fs.existsSync(done), 'the command was still running when its launcher had exited');
    await t.waitFor(() => assert.ok(fs.existsSync(done), `the done file never appeared at ${done}`), { timeout: SPAWN_TIMEOUT });
    assert.strictEqual(fs.readFileSync(done, 'utf8'), '4\n', "the done file holds the command's exit code");
    const text = fs.readFileSync(logFile, 'utf8');
    assert.ok(text.includes('finished'), `the log holds the command's output, got: ${JSON.stringify(text)}`);
    assert.ok(!text.includes('stale line'), `the log was truncated first, got: ${JSON.stringify(text)}`);
  });

  test('a shell command under the supervisor: its output reaches the log, its code the done file', async (t) => {
    // The suite and the CI watch are both shell commands, and on Windows a
    // shell child writes nothing to a log the supervisor opened append-only.
    const dir = mkTmp('detach-shell-');
    const logFile = path.join(dir, 'log');
    const done = path.join(dir, 'done');
    const res = detach(logFile, done, '--', BASH, ...NO_RC, '-c', 'echo from-the-shell; echo to-stderr >&2; exit 3');
    assert.strictEqual(res.status, 0, `detach.js exits 0, stderr: ${res.stderr}`);
    await t.waitFor(() => assert.ok(fs.existsSync(done), `the done file never appeared at ${done}`), { timeout: SPAWN_TIMEOUT });
    assert.strictEqual(fs.readFileSync(done, 'utf8'), '3\n', "the done file holds the shell's exit code");
    const text = fs.readFileSync(logFile, 'utf8');
    assert.ok(text.includes('from-the-shell'), `the log holds the shell's stdout, got: ${JSON.stringify(text)}`);
    assert.ok(text.includes('to-stderr'), `the log holds the shell's stderr, got: ${JSON.stringify(text)}`);
  });
});

describe('detach: a run through runs.js and its lock', () => {
  test('a lock whose pid was rewritten mid-run: the command\'s own code comes back and the lock stays', async (t) => {
    // The lock taken over by a newer run while this one still ran: the pid in it
    // is no longer this run's, so the lock is no longer this run's to drop.
    const dir = mkTmp('detach-owner-');
    const lock = path.join(dir, 'lock');
    const go = path.join(dir, 'go');
    const script = `const fs=require('fs');setInterval(()=>{if(fs.existsSync(${jsPath(go)}))process.exit(7)},50);${STAYS}`;
    const runner = startRun(runJob(dir, script), { env: RUN_ENV });
    try {
      const pidFile = path.join(lock, 'pid');
      await t.waitFor(() => assert.ok(pidIn(pidFile) > 0, `the run wrote its pid into the lock, stderr: ${runner.stderr()}`), { timeout: SPAWN_TIMEOUT });
      fs.writeFileSync(pidFile, `${process.pid}\n`);
      fs.writeFileSync(go, '');
      await t.waitFor(() => assert.notStrictEqual(runner.child.exitCode, null, `the run never returned, stdout: ${runner.stdout()}`), { timeout: SPAWN_TIMEOUT });
      await runner.done;
      assert.strictEqual(runner.child.exitCode, 7, `the command's own code, output: ${runner.output()}`);
      assert.ok(fs.existsSync(lock), 'the lock the newer pid holds is still there');
    } finally {
      await runner.end('SIGKILL');
    }
  });

  test('a lock holding a done file and a gone pid is taken over: the command runs and its code comes back', () => {
    // A finished run whose foreground never came to collect it.
    const dir = mkTmp('detach-done-');
    const lock = path.join(dir, 'lock');
    const ran = path.join(dir, 'ran');
    handLock(lock, { claim: claimNaming('old'), 'id.old': '', pid: `${deadPid()}\n`, done: '0\n' });
    const script = `require('fs').writeFileSync(${jsPath(ran)},'');process.exit(6)`;
    const { res } = runUnder(runJob(dir, script), { env: RUN_ENV });
    assert.strictEqual(res.status, 6, `the command's code, output: ${res.output}`);
    assert.ok(fs.existsSync(ran), 'the command ran');
  });

  test('a run that starts on the lock the moment an earlier run\'s done file appears: each gets its own code', async (t) => {
    // A race, so it runs a few times: B spins on A's done file and calls the
    // moment it appears, while A's foreground is still collecting it.
    for (let round = 1; round <= 5; round += 1) {
      const dir = mkTmp('detach-race-');
      const lock = path.join(dir, 'lock');
      const go = path.join(dir, 'go');
      const first = startRun(runJob(dir,
        `const fs=require('fs');setInterval(()=>{if(fs.existsSync(${jsPath(go)}))process.exit(0)},20);${STAYS}`), { env: RUN_ENV });
      // B marks the moment its spin starts: under load its node can come up
      // after A would otherwise have finished and dropped the lock. It spins
      // with runs.js already loaded, so no start lies between.
      const spinning = `${lock}.spinning`;
      const second = startRun(runJob(dir, 'process.exit(5)'), {
        env: RUN_ENV,
        before: [
          "const fs = require('fs');",
          `fs.writeFileSync(${jsPath(spinning)}, '');`,
          'let seen = false;',
          `${SPINS} { if (fs.existsSync(${jsPath(path.join(lock, 'done'))})) break; if (fs.existsSync(${jsPath(lock)})) seen = true; else if (seen) break; }`,
        ].join('\n'),
      });
      try {
        await t.waitFor(() => assert.ok(fs.existsSync(path.join(lock, 'pid')), `round ${round}: run A took the lock`), { timeout: SPAWN_TIMEOUT });
        await t.waitFor(() => assert.ok(fs.existsSync(spinning), `round ${round}: run B is spinning on the done file`), { timeout: SPAWN_TIMEOUT });
        fs.writeFileSync(go, '');
        await t.waitFor(() => assert.ok(first.child.exitCode !== null && second.child.exitCode !== null, `round ${round}: both runs returned`), { timeout: SPAWN_TIMEOUT });
        await Promise.all([first.done, second.done]);
        assert.strictEqual(first.child.exitCode, 0, `round ${round}: run A's own code, output: ${first.output()}`);
        assert.strictEqual(second.child.exitCode, 5, `round ${round}: run B's own code, output: ${second.output()}`);
      } finally {
        await Promise.all([first.end('SIGKILL'), second.end('SIGKILL')]);
      }
    }
  });

  test('a lock whose parent folder cannot be made: 1 with the could-not-take line, the command never ran', () => {
    const base = mkTmp('detach-no-lock-');
    const ran = path.join(base, 'ran');
    fs.writeFileSync(path.join(base, 'plain'), '');
    const { res } = runUnder(runJob(path.join(base, 'plain', 'under'), `require('fs').writeFileSync(${jsPath(ran)}, '')`), { env: RUN_ENV });
    assert.strictEqual(res.status, 1, `the lock cannot be made, so 1, output: ${res.output}`);
    assert.ok(res.stderr.includes('detach: could not take the lock'), `the line, stderr: ${res.stderr}`);
    assert.ok(!fs.existsSync(ran), 'the command never ran');
  });

  test('a run that asks for a look: the evidence and the look\'s last line, 125 with rc 125 and look and no code in what run resolved, the lock held, the run alive', { skip: skipOnWindows() }, () => {
    const dir = mkTmp('detach-look-sh-');
    const pidFile = path.join(dir, 'cmd.pid');
    const lockPid = path.join(dir, 'lock', 'pid');
    try {
      const { res, answers } = runUnder(runJob(dir, busy(pidFile), { root: rootWith(CHECK_MINUTES) }),
        { env: { ...machineEnv(), ...RUN_ENV } });
      assert.strictEqual(res.status, 125, `the look's code, output: ${res.output}`);
      assert.deepStrictEqual({ rc: answers?.rc, look: answers?.look }, { rc: 125, look: true }, `rc 125 and look, got: ${JSON.stringify(answers)}`);
      assert.strictEqual(answers.code ?? null, null, 'no code: the run goes on');
      const cmd = pidIn(pidFile);
      assert.match(res.output, evidenceOf(cmd), `the evidence names the command ${cmd}, got: ${res.output}`);
      const said = LOOK_LINE.exec(res.output);
      assert.ok(said, `the look's last line, got: ${res.output}`);
      assert.strictEqual(realOf(said[1]), realOf(path.join(dir, 'log')), `the line names the log, got: ${said[0]}`);
      const holder = pidIn(lockPid);
      assert.ok(holder > 0 && alive(holder), `the lock is still held by a live supervisor, pid: ${holder}`);
      assert.ok(cmd > 0 && alive(cmd), `the run ${cmd} still lives`);
    } finally {
      reap(pidIn(pidFile), pidIn(lockPid));
    }
  });

  test('two calls attached to one run: when the command exits 5, both return 5', async (t) => {
    const dir = mkTmp('detach-two-');
    const go = path.join(dir, 'go');
    const marker = path.join(dir, 'attached');
    const lockPid = path.join(dir, 'lock', 'pid');
    const env = { ...machineEnv(), ...RUN_ENV };
    const script = `const fs=require('fs');setInterval(()=>{if(fs.existsSync(${jsPath(go)}))process.exit(5)},50);${STAYS}`;
    const first = startRun(runJob(dir, script), { env });
    let second;
    try {
      const supervisor = await pidOf(t, lockPid);
      second = start(process.execPath, attachTo(dir, supervisor, marker), { env });
      await t.waitFor(() => assert.ok(fs.existsSync(marker), `the second call never started, stderr: ${second.stderr()}`), { timeout: SPAWN_TIMEOUT });
      fs.writeFileSync(go, '');
      await t.waitFor(() => assert.ok(first.child.exitCode !== null && second.child.exitCode !== null, 'both calls returned'), { timeout: SPAWN_TIMEOUT });
      await Promise.all([first.done, second.done]);
      assert.strictEqual(first.child.exitCode, 5, `the starting call's code, output: ${first.output()}`);
      assert.strictEqual(second.child.exitCode, 5, `the attached call's code, output: ${second.output()}`);
    } finally {
      reap(pidIn(lockPid));
      await Promise.all([first.end('SIGKILL'), second && second.end('SIGKILL')]);
    }
  });
});

describe('detach: a run with no output and no processor use is ended', () => {
  test('a command that waits in silence: the evidence, then the frozen line, done 124, the command gone', { skip: skipOnWindows() }, async (t) => {
    const dir = mkTmp('detach-frozen-');
    const pidFile = path.join(dir, 'cmd.pid');
    const logFile = path.join(dir, 'log');
    const done = path.join(dir, 'done');
    let supervisor;
    try {
      supervisor = launch(dir, silent(pidFile), { root: rootWith(CHECK_MINUTES) });
      const cmd = await pidOf(t, pidFile);
      await t.waitFor(() => assert.match(lastLine(read(logFile)), FROZEN_LINE, `the log never ended with the frozen line, got: ${JSON.stringify(read(logFile))}`), { timeout: SPAWN_TIMEOUT });
      assert.match(read(logFile), evidenceOf(cmd), `the log holds an evidence line for ${cmd}, got: ${JSON.stringify(read(logFile))}`);
      await t.waitFor(() => assert.notStrictEqual(read(done), '', `the done file never appeared at ${done}`), { timeout: SPAWN_TIMEOUT });
      assert.strictEqual(read(done), '124\n', 'the done file holds 124');
      await t.waitFor(() => assert.ok(!alive(cmd), `the command ${cmd} is gone`), { timeout: SPAWN_TIMEOUT });
    } finally {
      reap(pidIn(pidFile), supervisor);
    }
  });

  test('a frozen command\'s child in its own session is gone too', { skip: skipOnWindows() }, async (t) => {
    const dir = mkTmp('detach-session-');
    const pidFile = path.join(dir, 'cmd.pid');
    const childFile = path.join(dir, 'child.pid');
    let supervisor;
    try {
      supervisor = launch(dir, parentOf(pidFile, silent(childFile), true), { root: rootWith(CHECK_MINUTES) });
      await pidOf(t, pidFile);
      const child = await pidOf(t, childFile);
      await t.waitFor(() => assert.ok(!alive(child), `the child ${child} in its own session outlived the run`), { timeout: SPAWN_TIMEOUT });
    } finally {
      reap(pidIn(childFile), pidIn(pidFile), supervisor);
    }
  });

  test('a frozen command\'s child that ignores the terminate signal is gone after the forced end', { skip: skipOnWindows() }, async (t) => {
    const dir = mkTmp('detach-ignores-');
    const pidFile = path.join(dir, 'cmd.pid');
    const childFile = path.join(dir, 'child.pid');
    let supervisor;
    try {
      supervisor = launch(dir, parentOf(pidFile, ignoresTerm(childFile), false), { root: rootWith(CHECK_MINUTES) });
      await pidOf(t, pidFile);
      const child = await pidOf(t, childFile);
      await t.waitFor(() => assert.ok(!alive(child), `the child ${child} that ignores the terminate signal outlived the run`), { timeout: SPAWN_TIMEOUT });
    } finally {
      reap(pidIn(childFile), pidIn(pidFile), supervisor);
    }
  });

  test('a busy run made of short-lived children, nothing written: still running after four checks, no frozen line', { skip: skipOnWindows() }, async (t) => {
    const dir = mkTmp('detach-short-');
    const pidFile = path.join(dir, 'cmd.pid');
    const logFile = path.join(dir, 'log');
    let supervisor;
    try {
      supervisor = launch(dir, shortBusyChildren(pidFile), { root: rootWith(CHECK_MINUTES) });
      const cmd = await pidOf(t, pidFile);
      const fourChecks = CHECK_MINUTES * 60000 * 4;
      const ended = () => !alive(cmd) || read(logFile).split('\n').some((l) => FROZEN_LINE.test(l));
      await assert.rejects(t.waitFor(() => assert.ok(ended()), { interval: 1, timeout: fourChecks }), waitTimedOut, `the run was ended, log: ${JSON.stringify(read(logFile))}`);
    } finally {
      reap(pidIn(pidFile), supervisor);
    }
  });
});

describe('detach: a run with work and no output asks for a look', () => {
  test('a silent command that keeps a processor busy: after six checks the look file holds its evidence, and it still runs', { skip: skipOnWindows() }, async (t) => {
    const dir = mkTmp('detach-look-');
    const pidFile = path.join(dir, 'cmd.pid');
    const look = path.join(dir, 'look');
    let supervisor;
    try {
      supervisor = launch(dir, busy(pidFile), { root: rootWith(CHECK_MINUTES) });
      const cmd = await pidOf(t, pidFile);
      await t.waitFor(() => assert.match(read(look), evidenceOf(cmd), `the look file never held ${cmd}'s evidence, got: ${JSON.stringify(read(look))}`), { timeout: SPAWN_TIMEOUT });
      assert.ok(alive(cmd), `the command ${cmd} still runs`);
      assert.ok(!fs.existsSync(path.join(dir, 'done')), 'and the run has no done file');
    } finally {
      reap(pidIn(pidFile), supervisor);
    }
  });

  test('a command that writes to its log at every check and runs past six checks: its own code, no look file', async (t) => {
    const dir = mkTmp('detach-ticks-');
    const done = path.join(dir, 'done');
    let supervisor;
    try {
      supervisor = launch(dir, TICKS, { root: rootWith(CHECK_MINUTES) });
      await t.waitFor(() => assert.notStrictEqual(read(done), '', `the done file never appeared at ${done}`), { timeout: SPAWN_TIMEOUT });
      assert.strictEqual(read(done), '3\n', 'the done file holds the command\'s own code');
      assert.ok(!fs.existsSync(path.join(dir, 'look')), 'no look was asked');
    } finally {
      reap(supervisor);
    }
  });
});

describe('detach: an end request', () => {
  test('an end file beside the done file: the command is gone, the log ends with the request line, done holds 143', async (t) => {
    // A check far longer than the case, so only the request can end the run.
    const dir = mkTmp('detach-end-');
    const pidFile = path.join(dir, 'cmd.pid');
    const logFile = path.join(dir, 'log');
    const done = path.join(dir, 'done');
    let supervisor;
    try {
      supervisor = launch(dir, silent(pidFile), { root: rootWith(10) });
      const cmd = await pidOf(t, pidFile);
      fs.writeFileSync(path.join(dir, 'end'), '');
      await t.waitFor(() => assert.ok(!alive(cmd), `the command ${cmd} outlived the request`), { timeout: SPAWN_TIMEOUT });
      await t.waitFor(() => assert.notStrictEqual(read(done), '', `the done file never appeared at ${done}`), { timeout: SPAWN_TIMEOUT });
      assert.strictEqual(read(done), '143\n', 'the done file holds 143');
      assert.strictEqual(lastLine(read(logFile)), REQUEST_LINE, 'the log ends with the request line');
    } finally {
      reap(pidIn(pidFile), supervisor);
    }
  });

  test('an end file while the process read fails: the failed end line, no done file, the end file gone, the command still runs', {
    skip: process.platform !== 'darwin' && 'the process read is ps on macOS alone: Linux reads /proc, Windows reads nothing',
  }, async (t) => {
    // A check far longer than the case, so only the request acts on the run.
    const dir = mkTmp('detach-end-nops-');
    const pidFile = path.join(dir, 'cmd.pid');
    const logFile = path.join(dir, 'log');
    const end = path.join(dir, 'end');
    const failed = /^detach: the run could not be ended \((.+)\), so it goes on$/m;
    let supervisor;
    try {
      supervisor = launch(dir, silent(pidFile), { root: rootWith(10), env: failingPsEnv(dir) });
      const cmd = await pidOf(t, pidFile);
      fs.writeFileSync(end, '');
      await t.waitFor(() => assert.match(read(logFile), failed, `the log never held the failed end line, got: ${JSON.stringify(read(logFile))}`), { timeout: SPAWN_TIMEOUT });
      await t.waitFor(() => assert.ok(!fs.existsSync(end), 'the end file was removed'), { timeout: SPAWN_TIMEOUT });
      await assert.rejects(t.waitFor(() => assert.ok(fs.existsSync(path.join(dir, 'done'))), { interval: 1, timeout: 500 }), waitTimedOut, 'no done file was written');
      assert.ok(alive(cmd), `the command ${cmd} still runs`);
    } finally {
      reap(pidIn(pidFile), supervisor);
    }
  });
});

describe('run-lock.js: askEnd', () => {
  const { askEnd } = require(path.join(LIB, 'run-lock.js'));
  // In process, so a child of the case is collected the moment it ends; a wait far past
  // the shared timeout unless a case sets its own, so a call that waited it out never returns in time.
  const ask = (lock, pid, wait = 600000) => underEndWait(wait, () => askEnd(lock, pid));
  /** A lock a take claimed, its `claim` naming its mark `id.held`, holding <files> besides. */
  const claimedLockOf = (files) => handLock(path.join(mkTmp('detach-ask-'), 'lock'), { claim: claimNaming('held'), 'id.held': '', ...files });

  test('a gone pid in the lock and no done file: 2 well inside the wait, the lock folder as it was', async () => {
    const dead = deadPid();
    const lock = claimedLockOf({ pid: `${dead}\n` });
    assert.strictEqual(await ask(lock, dead), 2, 'a supervisor gone with no answer is 2');
    assert.deepStrictEqual(holding(lock), ['claim', 'id.held', 'pid'], 'the lock folder as it was');
    assert.strictEqual(pidIn(path.join(lock, 'pid')), dead, 'still holding the gone pid');
  });

  test('a gone pid in the lock and its done file there: 0', async () => {
    const dead = deadPid();
    assert.strictEqual(await ask(claimedLockOf({ pid: `${dead}\n`, done: '3\n' }), dead), 0, 'the run ended, so 0');
  });

  test('a live pid that never writes a done file and a one second wait: 1', async () => {
    assert.strictEqual(await ask(claimedLockOf({ pid: `${process.pid}\n` }), process.pid, 1000), 1, 'the wait ran out, so 1');
  });

  test('a lock holding another pid than the one asked about, both alive: 0 at once, no end file written', async () => {
    const other = start(process.execPath, ['-e', STAYS]);
    try {
      assert.ok(alive(other.pid), `the other process ${other.pid} lives`);
      const lock = claimedLockOf({ pid: `${other.pid}\n` });
      assert.strictEqual(await ask(lock, process.pid), 0, 'the lock is another run\'s, so 0');
      assert.ok(!fs.existsSync(path.join(lock, 'end')), `no end request in the other run's lock, it holds: ${holding(lock)}`);
    } finally {
      await other.end('SIGKILL');
    }
  });

  // A writer of 0 to <lock>'s done file about three seconds after the end request is there.
  const doneLater = (lock) => writesAfter(path.join(lock, 'end'), path.join(lock, 'done'), 3000, "'0\\n'");
  /** A claimed lock holding a real supervisor's log, done file and pid; its command, its pid in <pidFile>, ignores the terminate signal. */
  const supervisedLock = (pidFile) => {
    const lock = claimedLockOf({});
    const supervisor = launch(lock, ignoresTerm(pidFile));
    fs.writeFileSync(path.join(lock, 'pid'), `${supervisor}\n`);
    return { lock, supervisor };
  };

  test('a live pid and an ending file, a one second wait, the done file written about three seconds after the request: 0', async () => {
    const lock = claimedLockOf({ pid: `${process.pid}\n`, ending: '' });
    const writer = doneLater(lock);
    try {
      assert.strictEqual(await ask(lock, process.pid, 1000), 0, 'a supervisor that answered is waited for, so 0');
    } finally {
      await writer.end('SIGKILL');
    }
  });

  test('a live pid and no ending file, a one second wait, the done file written about three seconds after the request: 1', async () => {
    const lock = claimedLockOf({ pid: `${process.pid}\n` });
    const writer = doneLater(lock);
    try {
      assert.strictEqual(await ask(lock, process.pid, 1000), 1, 'a supervisor that never answered, so 1 when the wait runs out');
    } finally {
      await writer.end('SIGKILL');
    }
  });

  test('a live pid and an ending file removed about two seconds after the request, a one second wait: 1', async () => {
    const lock = claimedLockOf({ pid: `${process.pid}\n`, ending: '' });
    // The end failed: the supervisor takes its ending file back, the run going on.
    const remover = actsAfter(path.join(lock, 'end'), 2000, `fs.rmSync(${jsPath(path.join(lock, 'ending'))});`);
    try {
      assert.strictEqual(await ask(lock, process.pid, 1000), 1, 'a failed end is back on the wait counted from the request, so 1');
    } finally {
      await remover.end('SIGKILL');
    }
  });

  test('an ending file and a pid that goes with no done file written: 2', async () => {
    const lock = claimedLockOf({ ending: '' });
    const end = path.join(lock, 'end');
    const plain = start(process.execPath, ['-e', `const fs = require('fs'); setInterval(() => { if (fs.existsSync(${jsPath(end)})) process.exit(0); }, 50); ${STAYS};`]);
    try {
      fs.writeFileSync(path.join(lock, 'pid'), `${plain.pid}\n`);
      assert.strictEqual(await ask(lock, plain.pid), 2, 'a supervisor gone with no answer is 2');
    } finally {
      await plain.end('SIGKILL');
    }
  });

  test('a real supervisor whose end outlasts a three second wait, its command ignoring the terminate signal: the lock folder holds ending meanwhile, then 0, and the done file holds 143', async (t) => {
    const pidFile = path.join(mkTmp('detach-ask-cmd-'), 'cmd.pid');
    let supervisor;
    try {
      let lock;
      ({ lock, supervisor } = supervisedLock(pidFile));
      await pidOf(t, pidFile);
      const asking = ask(lock, supervisor, 3000);
      const ending = () => fs.existsSync(path.join(lock, 'ending')) && !fs.existsSync(path.join(lock, 'done'));
      await t.waitFor(() => assert.ok(ending(), `no ending file while the run ended, it holds: ${holding(lock)}`), { timeout: SPAWN_TIMEOUT });
      assert.strictEqual(await asking, 0, 'the run ended on the request, so 0');
      assert.strictEqual(read(path.join(lock, 'done')), '143\n', 'the done file holds the ended code');
    } finally {
      reap(pidIn(pidFile), supervisor);
    }
  });
});

describe('detach: an INT to the attached call ends the whole run', () => {
  // Each run checks far less often than the case lasts, so only the INT ends it.
  test('a command with a child in its own session: both gone, the log ends with the request line, the lock gone, exit 130', {
    skip: IS_WINDOWS && 'Windows delivers no INT to one process',
  }, async (t) => {
    const dir = mkTmp('detach-int-');
    const pidFile = path.join(dir, 'cmd.pid');
    const childFile = path.join(dir, 'child.pid');
    const lock = path.join(dir, 'lock');
    const runner = startRun(runJob(dir, parentOf(pidFile, silent(childFile), true), { root: rootWith(10) }),
      { env: { ...machineEnv(), ...RUN_ENV } });
    let supervisor;
    try {
      supervisor = await pidOf(t, path.join(lock, 'pid'));
      const cmd = await pidOf(t, pidFile);
      const child = await pidOf(t, childFile);
      process.kill(runner.pid, 'SIGINT');
      await t.waitFor(() => assert.ok(ended(runner.child), `the call never returned after the INT, output: ${runner.output()}`), { timeout: SPAWN_TIMEOUT });
      await runner.done;
      assert.strictEqual(runner.child.exitCode, 130, `the call exits 130, output: ${runner.output()}`);
      await t.waitFor(() => assert.ok(!alive(cmd), `the command ${cmd} outlived the INT`), { timeout: SPAWN_TIMEOUT });
      await t.waitFor(() => assert.ok(!alive(child), `the child ${child} in its own session outlived the INT`), { timeout: SPAWN_TIMEOUT });
      assert.strictEqual(lastLine(read(path.join(dir, 'log'))), REQUEST_LINE, 'the log ends with the request line');
      assert.ok(!fs.existsSync(lock), 'the lock is gone');
    } finally {
      reap(pidIn(childFile), pidIn(pidFile), supervisor);
      await runner.end('SIGKILL');
    }
  });

  test('a call that attaches to the run once the INT\'d call has left: it returns 143', {
    skip: IS_WINDOWS && 'Windows delivers no INT to one process',
  }, async (t) => {
    // The first call has dropped the lock, so the code can come from the record alone.
    const dir = mkTmp('detach-int-after-');
    const pidFile = path.join(dir, 'cmd.pid');
    const lock = path.join(dir, 'lock');
    const env = { ...machineEnv(), ...RUN_ENV };
    const first = startRun(runJob(dir, silent(pidFile), { root: rootWith(10) }), { env });
    let supervisor;
    try {
      supervisor = await pidOf(t, path.join(lock, 'pid'));
      await pidOf(t, pidFile);
      process.kill(first.pid, 'SIGINT');
      await t.waitFor(() => assert.ok(ended(first.child), `the first call never returned, output: ${first.output()}`), { timeout: SPAWN_TIMEOUT });
      await first.done;
      assert.ok(!fs.existsSync(lock), 'the first call dropped the lock');
      const later = run(process.execPath, attachTo(dir, supervisor), { env });
      assert.strictEqual(later.status, 143, `the later call's code, output: ${later.output}`);
    } finally {
      reap(pidIn(pidFile), supervisor);
      await first.end('SIGKILL');
    }
  });

  test('a supervisor that does not answer the end request: once the wait runs out the command is gone, exit 130', {
    skip: IS_WINDOWS && 'Windows delivers no INT to one process',
  }, async (t) => {
    // A stopped supervisor answers nothing; a one second wait keeps the case short.
    const dir = mkTmp('detach-int-stopped-');
    const pidFile = path.join(dir, 'cmd.pid');
    const runner = startRun(runJob(dir, silent(pidFile), { root: rootWith(10) }),
      { env: { ...machineEnv(), ...RUN_ENV, WORKKIT_RUN_END_TIMEOUT: '1000' } });
    let supervisor;
    try {
      supervisor = await pidOf(t, path.join(dir, 'lock', 'pid'));
      const cmd = await pidOf(t, pidFile);
      process.kill(supervisor, 'SIGSTOP');
      process.kill(runner.pid, 'SIGINT');
      await t.waitFor(() => assert.ok(ended(runner.child), `the call never returned after the INT, output: ${runner.output()}`), { timeout: SPAWN_TIMEOUT });
      await runner.done;
      assert.strictEqual(runner.child.exitCode, 130, `the call exits 130, output: ${runner.output()}`);
      await t.waitFor(() => assert.ok(!alive(cmd), `the command ${cmd} outlived the INT`), { timeout: SPAWN_TIMEOUT });
    } finally {
      reap(pidIn(pidFile), supervisor);
      await runner.end('SIGKILL');
    }
  });

  test('a supervisor gone with no done file: the call exits 130 with the wait not run out', {
    skip: IS_WINDOWS && 'Windows delivers no INT to one process',
  }, async (t) => {
    // A wait far past the shared timeout, so only an early end of it returns in time. The
    // INT follows the forced end at once, well before the attach loop sees the supervisor gone.
    const dir = mkTmp('detach-int-gone-');
    const pidFile = path.join(dir, 'cmd.pid');
    const runner = startRun(runJob(dir, silent(pidFile), { root: rootWith(10) }),
      { env: { ...machineEnv(), ...RUN_ENV, WORKKIT_RUN_END_TIMEOUT: '600000' } });
    let supervisor;
    try {
      supervisor = await pidOf(t, path.join(dir, 'lock', 'pid'));
      await pidOf(t, pidFile);
      process.kill(supervisor, 'SIGKILL');
      await t.waitFor(() => assert.ok(!alive(supervisor), `the supervisor ${supervisor} outlived its forced end`), { timeout: SPAWN_TIMEOUT });
      process.kill(runner.pid, 'SIGINT');
      await t.waitFor(() => assert.ok(ended(runner.child), `the call never returned after the INT, output: ${runner.output()}`), { timeout: SPAWN_TIMEOUT });
      await runner.done;
      assert.strictEqual(runner.child.exitCode, 130, `the call exits 130, output: ${runner.output()}`);
    } finally {
      reap(pidIn(pidFile), supervisor);
      await runner.end('SIGKILL');
    }
  });
});

describe('detach: the checks and their setting', () => {
  test('no --root: a command that waits in silence runs to its own code, though the machine and the folder set a short check', async (t) => {
    const dir = mkTmp('detach-noroot-');
    const done = path.join(dir, 'done');
    const short = checkSettings(0.01);
    const script = 'setTimeout(() => process.exit(5), 4000);';
    let supervisor;
    try {
      supervisor = launch(dir, script, { env: machineEnv(short), cwd: rootWith(0.01) });
      await t.waitFor(() => assert.notStrictEqual(read(done), '', `the done file never appeared at ${done}`), { timeout: SPAWN_TIMEOUT });
      assert.strictEqual(read(done), '5\n', 'the done file holds the command\'s own code');
    } finally {
      reap(supervisor);
    }
  });

  test('a ps that fails: the could-not-read line, and a silent command runs on to its own code', {
    skip: process.platform !== 'darwin' && 'the process read is ps on macOS alone: Linux reads /proc, Windows reads nothing',
  }, async (t) => {
    const dir = mkTmp('detach-nops-');
    const env = failingPsEnv(dir);
    const logFile = path.join(dir, 'log');
    const done = path.join(dir, 'done');
    let supervisor;
    try {
      supervisor = launch(dir, 'setTimeout(() => process.exit(6), 4000);', { root: rootWith(CHECK_MINUTES), env });
      await t.waitFor(() => assert.notStrictEqual(read(done), '', `the done file never appeared at ${done}`), { timeout: SPAWN_TIMEOUT });
      assert.strictEqual(read(done), '6\n', 'the done file holds the command\'s own code');
      const said = /^detach: could not read the run's processes \((.+)\), so the checks are off$/m;
      assert.match(read(logFile), said, `the log holds the could-not-read line, got: ${JSON.stringify(read(logFile))}`);
    } finally {
      reap(supervisor);
    }
  });

  test('tests.check of 0, a negative number, an infinite number or a word: the bad value line, exit 2, nothing runs', async (t) => {
    const dir = mkTmp('detach-bad-');
    const ran = path.join(dir, 'ran');
    const done = path.join(dir, 'done');
    const cmd = [process.execPath, '-e', `require('fs').writeFileSync(${jsPath(ran)}, '')`];
    // JSON has no infinite number, so 1e999 is the file's own text, and the line names what it reads as: Infinity.
    const bad = [
      ...[0, -1, 'five'].map((value) => ({ name: JSON.stringify(value), body: checkSettings(value), shown: JSON.stringify(value) })),
      { name: '1e999', body: '{ "tests": { "check": 1e999 } }\n', shown: 'Infinity' },
    ];
    for (const { name, body, shown } of bad) {
      const res = run(process.execPath, [DETACH, path.join(dir, 'log'), done, '--root', rootHolding(body), '--', ...cmd],
        { env: machineEnv() });
      assert.strictEqual(res.status, 2, `exit 2 for ${name}, output: ${res.output}`);
      const said = BAD_VALUE_LINE.exec(res.output.replace(/\r/g, ''));
      assert.ok(said, `the bad value line for ${name}, got: ${res.output}`);
      assert.strictEqual(said[1], shown, `the line names the value ${name}`);
    }
    await assert.rejects(t.waitFor(() => assert.ok(fs.existsSync(ran)), { interval: 1, timeout: 500 }), waitTimedOut, 'no bad value ran its command');
    assert.ok(!fs.existsSync(done), 'no bad value wrote a done file');
  });
});

describe('detach: a run on the list of what keeps the computer awake', { skip: skipWithoutKeeper() }, () => {
  /** A run of node -e <script> under <env> to its end, its words `A run`: the code its done file holds, and its log. */
  const ranUnder = async (t, env, script) => {
    const dir = mkTmp('detach-asks-');
    const [log, done] = [path.join(dir, 'log'), path.join(dir, 'done')];
    const res = run(process.execPath, [DETACH, log, done, '--what', 'A run', '--', process.execPath, '-e', script], { env });
    assert.strictEqual(res.status, 0, `detach.js exits 0, stderr: ${res.stderr}`);
    await t.waitFor(() => assert.notStrictEqual(read(done), '', `the done file never appeared at ${done}`), { timeout: SPAWN_TIMEOUT });
    return { code: read(done), log: read(log) };
  };

  test('case 31: a `workkit supervise` call: the list holds its supervisor\'s one hold, "Supervised run in <folder>", kept by the manager while the command runs and off the list after it, and the supervisor starts no caffeinate', async (t) => {
    const awake = awakeWorld(t);
    const { repo, out, env } = mkWorld();
    const pidFile = path.join(out, 'cmd.pid');
    const go = path.join(out, 'go');
    const lockPid = path.join(repoMarkerPath(awake.userDir, 'claude-run-lock', repo), 'pid');
    const call = workkitStart(['supervise', '--', 'node', '-e', waitsFor(pidFile, go, { lines: [], code: 4 })], { cwd: repo, env: { ...env, ...awake.env } });
    try {
      const supervisor = await pidOf(t, lockPid);
      await pidOf(t, pidFile);
      const wanted = [{ what: `Supervised run in ${path.basename(repo)}`, owner: runOf(awake, supervisor) }];
      const holds = () => idsIn(awake).map((id) => recordOf(awake, id)).map(({ what, owner }) => ({ what, owner }));
      await t.waitFor(() => assert.deepStrictEqual(holds(), wanted, `the run's hold is on the list, output: ${call.output()}`), { timeout: SPAWN_TIMEOUT });
      await kept(t, awake);
      // The Mac's program alone: no other system has a caffeinate to start.
      const own = IS_WINDOWS ? [] : psRows('-A').filter(({ ppid, command }) => ppid === supervisor && /^(?:\S*\/)?caffeinate /.test(command));
      assert.deepStrictEqual(own, [], 'the supervisor started none of its own');
      fs.writeFileSync(go, '');
      const { status } = await call.done;
      assert.strictEqual(status, 4, `the command's own code, output: ${call.output()}`);
      await t.waitFor(() => assert.deepStrictEqual(holds(), [], 'the hold left the list'), { timeout: SPAWN_TIMEOUT });
    } finally {
      reap(pidIn(pidFile), pidIn(lockPid));
      await call.end('SIGKILL');
    }
  });

  test('case 32: an ask that fails, its user folder under a plain file: one line in the log gives the reason, and the done file holds the command\'s own code', async (t) => {
    const plain = path.join(mkTmp('detach-refused-'), 'plain');
    fs.writeFileSync(plain, '');
    const { env } = awakeWorld(t, { WORKKIT_USER_DIR: path.join(plain, 'user') });
    const { code, log } = await ranUnder(t, env, 'process.exit(3)');
    assert.strictEqual(code, '3\n', 'the command\'s own code');
    const said = log.split('\n').filter((line) => /^detach: the computer may sleep during the run \(.+\)$/.test(line));
    assert.strictEqual(said.length, 1, `the line, once, got: ${JSON.stringify(log)}`);
  });

  test('case 33: a run under homeEnv, and one under a suite\'s own environment: no list and no manager in the user folder of either', async (t) => {
    const world = machineEnv();
    const own = mkTmp('detach-suite-home-');
    for (const [who, env, userDir] of [
      ['homeEnv', world, path.join(world.USERPROFILE, '.workkit')],
      ['the suite', { ...process.env, WORKKIT_USER_DIR: own }, own],
    ]) {
      const { code, log } = await ranUnder(t, env, 'process.exit(0)');
      assert.strictEqual(code, '0\n', `${who}: the run ended by itself, log: ${JSON.stringify(log)}`);
      assert.strictEqual(fs.existsSync(path.join(userDir, 'awake')), false, `${who}: the run asked for nothing`);
    }
  });
});

describe('detach: codeOf, a spawnSync result as a shell\'s code', () => {
  test('a status is the code, a signal with no status is the signal\'s, and neither is 127', () => {
    const { codeOf } = require(DETACH);
    assert.strictEqual(codeOf({ status: 3, signal: null }), 3, 'a status of 3');
    assert.strictEqual(codeOf({ status: 0, signal: null }), 0, 'a status of 0');
    assert.strictEqual(codeOf({ status: null, signal: 'SIGTERM' }), 143, 'ended by TERM');
    assert.strictEqual(codeOf({ status: null, signal: null, error: new Error('spawnSync nowhere ENOENT') }), 127, 'never started');
  });
});

describe('body.js: a detached body\'s end on a signal', () => {
  // A body under bodyEnd('probe') whose cleanup prints `cleaned`, its command riding out every signal until <go>.
  const bodyOf = (pidFile, go, ended) => nodeBody(pidFile, ridesSignals(go, ended), "() => { require('fs').writeSync(1, 'cleaned\\n'); }");

  for (const [signal, code] of [['SIGHUP', 129], ['SIGINT', 130], ['SIGTERM', 143]]) {
    test(`a ${signal} to the body while its command runs: the body ends once the command has, ${code}, its cleanup and then \`probe: exit ${code}\` the log's last lines`, {
      skip: IS_WINDOWS && 'Windows delivers no signal to one process',
    }, async (t) => {
      const dir = mkTmp('detach-body-');
      const pidFile = path.join(dir, 'body.pid');
      const go = path.join(dir, 'go');
      const ended = path.join(dir, 'ended');
      const done = path.join(dir, 'done');
      let supervisor;
      try {
        supervisor = launchBody(dir, bodyOf(pidFile, go, ended), { env: machineEnv() });
        process.kill(await pidOf(t, pidFile), signal);
        await assert.rejects(t.waitFor(() => assert.notStrictEqual(read(done), ''), { interval: 1, timeout: 500 }), waitTimedOut, `the body ended before its command did, log: ${JSON.stringify(read(path.join(dir, 'log')))}`);
        fs.writeFileSync(go, '');
        await t.waitFor(() => assert.notStrictEqual(read(done), '', `the done file never appeared at ${done}`), { timeout: SPAWN_TIMEOUT });
        assert.strictEqual(fs.existsSync(ended), true, 'the command ended first');
        assert.strictEqual(read(done), `${code}\n`, `the body's code is the ${signal}'s`);
        const lines = read(path.join(dir, 'log')).replace(/\n$/, '').split('\n');
        assert.deepStrictEqual(lines.slice(-2), ['cleaned', `probe: exit ${code}`], 'the cleanup, then the closing line, last in the log');
      } finally {
        reap(pidIn(pidFile), supervisor);
      }
    });
  }
});

describe('body.js: a detached body\'s last line', () => {
  test('a body whose reader is gone, as a typed ship\'s piped into `head`: its command\'s own code, and nothing on stderr', async () => {
    const [node, ...args] = nodeBody(path.join(mkTmp('detach-cut-'), 'body.pid'), 'process.exit(3)');
    const body = start(node, args, { env: machineEnv() });
    body.child.stdout.destroy();
    const { status } = await body.done;
    assert.deepStrictEqual({ status, err: body.stderr() }, { status: 3, err: '' });
  });
});
