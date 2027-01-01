// Tests for `workkit supervise -- <command>`: the command runs detached under the
// supervisor, its output the call's and in `.workkit/logs/run.log`, the call exiting with
// its code, 124 on a frozen end or 125 on a look, the run going on when the call's
// reader leaves, a script with no #! line run by the shell, 126 and 127 for a file it
// cannot run or find; one supervised run per repo, inside a git repo only; a narrowed
// npm test or a second supervise inside it runs under it alone, and a root npm test inside it holds the suite slot; the call
// paints the plain log's lines when the color gate says yes.
// The world is test/lib/supervise-world.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, alive, pidIn, run, start, waitTimedOut, SPAWN_TIMEOUT,
} = require('../lib/harness');
const {
  IS_WINDOWS, NO_EXEC_BIT, BASH, NO_RC, jsPath, joinPath,
} = require('../lib/platform');
const { skipWithoutWrapper, wiredNpmEnv } = require('../lib/script-shell');
const { workkitBin } = require('../lib/workkit-bin');
const {
  CHECK_MINUTES, skipOnWindows, FROZEN_LINE, pidOf, reap, silent, busy, ended, read, lastLine, realOf,
} = require('../lib/supervise');
const {
  COLOR_ON, mkWorld, runLog, suiteLog, workkitStart, workkit, linesToLast, touches, prints, waitsFor,
} = require('../lib/supervise-world');

const USAGE = 'usage: workkit supervise -- <command> [args...]';

const ESC = '\u001b';
// A pass line, and the same line with its mark painted green.
const PASS_LINE = '  ✓ a';
const PAINTED_PASS = `  ${ESC}[32m✓${ESC}[39m a`;
const REFUSAL = /^supervise: a supervised run is already running \(pid (\d+)\); its output is in (.+)$/m;

const supervise = (world, script, cwd = world.repo) => workkit(['supervise', '--', 'node', '-e', script], { cwd, env: world.env });

// The live supervisor processes of a world's runs: each detach.js whose command line names the world's folder.
const supervisorsIn = (w) => run('ps', ['-A', '-ww', '-o', 'command=']).stdout
  .split('\n').filter((line) => line.includes('detach.js') && line.includes(path.basename(w.dir))).length;

describe('workkit supervise: a command node cannot start itself', () => {
  /** A script in <w>'s out folder printing `ran-by-the-shell` and exiting 5, with no `#!` line, its mode <mode>. */
  const bareScript = (w, mode) => {
    const file = path.join(w.out, 'bare-script');
    fs.writeFileSync(file, 'echo ran-by-the-shell\nexit 5\n');
    fs.chmodSync(file, mode);
    return file;
  };

  test('an executable script with no #! line: run as a shell script, its line printed, the call exits 5, the log ends supervise: exit 5', {
    skip: IS_WINDOWS && NO_EXEC_BIT,
  }, async () => {
    const w = mkWorld();
    const res = await workkit(['supervise', '--', bareScript(w, 0o755)], { cwd: w.repo, env: w.env });
    assert.strictEqual(res.code, 5, `the script's own code, got: ${res.output}`);
    assert.ok(linesToLast(res.output).includes('ran-by-the-shell'), `the script's line, got: ${res.output}`);
    assert.strictEqual(lastLine(read(runLog(w))), 'supervise: exit 5', 'the run log ends with the exit line');
  });

  test('a script with no #! line reached by a bare name on PATH: run by the shell with its arguments, the call exits 6, the log ends supervise: exit 6', {
    skip: IS_WINDOWS && 'Node on Windows starts a bare name only as a .com or .exe, and a file there carries no executable bit',
  }, async () => {
    const w = mkWorld();
    const bin = mkTmp('supervise-bare-bin-');
    const file = path.join(bin, 'bare-on-path');
    fs.writeFileSync(file, 'echo "bare-args:$1,$2"\nexit 6\n');
    fs.chmodSync(file, 0o755);
    const res = await workkit(['supervise', '--', 'bare-on-path', 'one', 'two'], { cwd: w.repo, env: { ...w.env, PATH: joinPath(bin, w.env.PATH) } });
    assert.strictEqual(res.code, 6, `the script's own code, got: ${res.output}`);
    assert.ok(linesToLast(res.output).includes('bare-args:one,two'), `the script ran with its arguments, got: ${res.output}`);
    assert.strictEqual(lastLine(read(runLog(w))), 'supervise: exit 6', 'the run log ends with the exit line');
  });

  for (const [label, command, code, skip] of [
    ['a file that is not executable', (w) => bareScript(w, 0o644), 126, IS_WINDOWS && NO_EXEC_BIT],
    ['a command that is not found', () => 'workkit-no-such-command', 127, false],
  ]) {
    test(`${label}: the call exits ${code}, the log ends supervise: exit ${code}`, { skip }, async () => {
      const w = mkWorld();
      const res = await workkit(['supervise', '--', command(w)], { cwd: w.repo, env: w.env });
      assert.strictEqual(res.code, code, `exit ${code}, got: ${res.output}`);
      assert.strictEqual(lastLine(read(runLog(w))), `supervise: exit ${code}`, 'the run log ends with the exit line');
    });
  }
});

describe('workkit supervise: the run and its code', () => {
  test('a command that exits 3: the call exits 3, the output is the call\'s, and .workkit/logs/run.log holds it and its exit line', async () => {
    const w = mkWorld();
    const res = await supervise(w, prints(3, { out: 'supervised-out', err: 'supervised-err' }));
    assert.strictEqual(res.code, 3, `the command's own code, got: ${res.output}`);
    const said = linesToLast(res.output);
    assert.ok(said.includes('supervised-out') && said.includes('supervised-err'), `the call shows both streams, got: ${res.output}`);
    const log = read(runLog(w));
    assert.ok(log.includes('supervised-out\n') && log.includes('supervised-err\n'), `the run log holds both, got: ${JSON.stringify(log)}`);
    assert.strictEqual(lastLine(log), 'supervise: exit 3', 'the run log ends with the exit line');
  });

  test('a call whose reader leaves: it waits for the run all the same, and the run goes on to its own end, its code the log\'s last line', async (t) => {
    const w = mkWorld();
    const pidFile = path.join(w.out, 'cmd.pid');
    const go = path.join(w.out, 'go');
    const call = workkitStart(['supervise', '--', 'node', '-e', waitsFor(pidFile, go, { lines: ['supervised-out'], after: 'more', code: 4 })], { cwd: w.repo, env: w.env });
    try {
      await t.waitFor(() => assert.ok(call.stdout().includes('supervised-out'), `the call shows the run, got: ${call.output()}`), { timeout: SPAWN_TIMEOUT });
      call.child.stdout.destroy();
      await assert.rejects(t.waitFor(() => assert.ok(ended(call.child)), { interval: 1, timeout: 1000 }), waitTimedOut, `the call ended with its reader, stderr: ${call.stderr()}`);
      fs.writeFileSync(go, '');
      await call.done;
      assert.strictEqual(call.stderr(), '', 'nothing of it on stderr');
      assert.strictEqual(lastLine(read(runLog(w))), 'supervise: exit 4', 'the run log ends with the exit line');
    } finally {
      reap(pidIn(pidFile));
      await call.end('SIGKILL');
    }
  });

  test('a command that freezes: the call exits 124 and its last line is the frozen line', { skip: skipOnWindows() }, async () => {
    const w = mkWorld({ check: CHECK_MINUTES });
    const pidFile = path.join(w.out, 'cmd.pid');
    try {
      const res = await supervise(w, silent(pidFile));
      assert.strictEqual(res.code, 124, `the frozen run's code, got: ${res.output}`);
      assert.match(lastLine(res.output), FROZEN_LINE, `the call's last line is the frozen line, got: ${JSON.stringify(linesToLast(res.output).slice(-3))}`);
    } finally {
      reap(pidIn(pidFile));
    }
  });

  test('a command that asks for a look: the call exits 125 and the command still runs', { skip: skipOnWindows() }, async () => {
    const w = mkWorld({ check: CHECK_MINUTES });
    const pidFile = path.join(w.out, 'cmd.pid');
    try {
      const res = await supervise(w, busy(pidFile));
      assert.strictEqual(res.code, 125, `the look's code, got: ${res.output}`);
      const cmd = pidIn(pidFile);
      assert.ok(cmd > 0 && alive(cmd), `the command still runs, pid: ${cmd}`);
    } finally {
      reap(pidIn(pidFile));
    }
  });
});

describe('workkit supervise: the terminal view', () => {
  const printsPass = `console.log(${JSON.stringify(PASS_LINE)});`;

  test('a command printing `  ✓ a` with the gate forced on: the call shows the mark green, run.log holds no escape byte', async () => {
    const w = mkWorld();
    const res = await workkit(['supervise', '--', 'node', '-e', printsPass], { cwd: w.repo, env: { ...w.env, ...COLOR_ON } });
    assert.strictEqual(res.code, 0, `the command's own code, got: ${res.output}`);
    assert.ok(linesToLast(res.output).includes(PAINTED_PASS), `the call paints the line, got: ${JSON.stringify(res.output)}`);
    const log = read(runLog(w));
    assert.ok(log.includes(`${PASS_LINE}\n`), `the run log holds the line, got: ${JSON.stringify(log)}`);
    assert.strictEqual(log.includes(ESC), false, `the run log holds no escape byte, got: ${JSON.stringify(log)}`);
  });

  test('the same with the gate off: the call\'s output is the log\'s bytes', async () => {
    const w = mkWorld();
    const res = await workkit(['supervise', '--', 'node', '-e', printsPass], { cwd: w.repo, env: { ...w.env, WORKKIT_COLOR: '0' } });
    assert.strictEqual(res.code, 0, `the command's own code, got: ${res.output}`);
    const log = read(runLog(w)).replace(/\r/g, '');
    assert.ok(log.includes(`${PASS_LINE}\n`), `the run log holds the line, got: ${JSON.stringify(log)}`);
    assert.strictEqual(res.output, log, 'the call prints the log as it is');
  });
});

describe('workkit supervise: one supervised run per repo', () => {
  test('a second supervise while one runs: the refusal with the live pid and the run log, exit 1, its command never runs', async (t) => {
    const w = mkWorld();
    const pidFile = path.join(w.out, 'cmd.pid');
    const marker = path.join(w.out, 'second-ran');
    const first = workkitStart(['supervise', '--', 'node', '-e', silent(pidFile)], { cwd: w.repo, env: w.env });
    try {
      await pidOf(t, pidFile);
      const second = await supervise(w, touches(marker));
      assert.strictEqual(second.code, 1, `the refusal's code, got: ${second.output}`);
      const said = REFUSAL.exec(second.output);
      assert.ok(said, `the refusal line, got: ${second.output}`);
      assert.ok(alive(Number(said[1])), `the pid it names is a live process, got: ${said[0]}`);
      assert.strictEqual(realOf(said[2]), realOf(runLog(w)), `the line names the run log, got: ${said[0]}`);
      await assert.rejects(t.waitFor(() => assert.ok(fs.existsSync(marker)), { interval: 1, timeout: 500 }), waitTimedOut, 'the second command never ran');
    } finally {
      reap(pidIn(pidFile));
      await first.end('SIGKILL');
    }
  });
});

describe('workkit supervise: how and where it is called', () => {
  test('no -- or no command: the usage line, exit 2, nothing runs', async (t) => {
    const w = mkWorld();
    const marker = path.join(w.out, 'ran');
    for (const args of [['supervise'], ['supervise', 'node', '-e', touches(marker)], ['supervise', '--']]) {
      const res = await workkit(args, { cwd: w.repo, env: w.env });
      assert.strictEqual(res.code, 2, `exit 2 for [${args.slice(0, 2)}], got: ${res.output}`);
      assert.ok(linesToLast(res.output).includes(USAGE), `the usage line for [${args.slice(0, 2)}], got: ${res.output}`);
    }
    await assert.rejects(t.waitFor(() => assert.ok(fs.existsSync(marker)), { interval: 1, timeout: 500 }), waitTimedOut, 'no call ran its command');
  });

  test('a folder outside any git repo: the line that says so, exit 1, nothing runs', async (t) => {
    const w = mkWorld();
    const marker = path.join(w.out, 'ran');
    const res = await supervise(w, touches(marker), mkTmp('supervise-nogit-'));
    assert.strictEqual(res.code, 1, `exit 1, got: ${res.output}`);
    assert.ok(linesToLast(res.output).includes('supervise: not inside a git repository'), `the line, got: ${res.output}`);
    await assert.rejects(t.waitFor(() => assert.ok(fs.existsSync(marker)), { interval: 1, timeout: 500 }), waitTimedOut, 'the command never ran');
  });
});

describe('workkit supervise: a supervised call inside it', () => {
  // Only the cases with a real npm test need npm's script shell.
  test('workkit supervise -- npm test -- <file>: one supervisor, the narrowed run in the foreground under it, the script\'s code', { skip: skipWithoutWrapper() }, async () => {
    const w = mkWorld({ files: { 'package.json': `${JSON.stringify({ name: 'fixture', private: true, scripts: { test: 'node narrowed.js' } })}\n` } });
    fs.writeFileSync(path.join(w.repo, 'narrowed.js'), prints(3, { out: 'narrowed-out', err: 'narrowed-err' }));
    const res = await workkit(['supervise', '--', 'npm', 'test', '--', 'only/one.test.js'], { cwd: w.repo, env: wiredNpmEnv(w) });
    assert.strictEqual(res.code, 3, `the script's own code, got: ${res.output}`);
    const said = linesToLast(res.output);
    assert.ok(said.includes('narrowed-out') && said.includes('narrowed-err'), `the call shows the script's output, got: ${res.output}`);
    const closing = said.filter((line) => /^(supervise|script-shell): exit \d+$/.test(line));
    assert.deepStrictEqual(closing, ['supervise: exit 3'], `one supervisor closed the run, the inner run none of its own, got: ${res.output}`);
  });

  test('workkit supervise -- npm test at the root holds the suite slot: a second root npm test is refused, the suite log is there', { skip: skipWithoutWrapper() }, async (t) => {
    const w = mkWorld({ files: { 'package.json': `${JSON.stringify({ name: 'fixture', private: true, scripts: { test: 'node suite.js' } })}\n` } });
    const pidFile = path.join(w.out, 'suite.pid');
    const marker = path.join(w.out, 'second-ran');
    // The first run waits for its go file; a second one that ran would leave the marker.
    fs.writeFileSync(path.join(w.repo, 'suite.js'), [
      `if (require('fs').existsSync(${jsPath(pidFile)})) require('fs').writeFileSync(${jsPath(marker)}, '');`,
      waitsFor(pidFile, path.join(w.out, 'go'), { lines: ['suite-marker'], code: 0 }),
    ].join('\n'));
    const env = wiredNpmEnv(w);
    const first = workkitStart(['supervise', '--', 'npm', 'test'], { cwd: w.repo, env });
    let firstPid;
    let second;
    try {
      firstPid = await pidOf(t, pidFile);
      second = start(BASH, [...NO_RC, '-c', 'exec npm "$@"', 'npm', 'test'], { cwd: w.repo, env, detached: true });
      const { status } = await second.done;
      assert.strictEqual(status, 1, `the second root run is refused, got: ${second.output()}`);
      assert.match(second.output(), /^script-shell: a root npm test is already running \(pid \d+\)/m, `the suite's one-run refusal, got: ${second.output()}`);
      assert.ok(!fs.existsSync(marker), 'the second run never started the suite');
      assert.ok(fs.existsSync(suiteLog(w)), `the supervised root run writes the suite log at ${suiteLog(w)}`);
    } finally {
      reap(firstPid, pidIn(pidFile));
      await Promise.all([first, second].filter(Boolean).map((call) => call.end('SIGKILL')));
    }
  });

  test('workkit supervise -- workkit supervise -- <script> that exits 3: as many supervisors as a plain supervise, the call exits 3', { skip: skipOnWindows() }, async (t) => {
    const plain = mkWorld();
    const nestedWorld = mkWorld();
    const envOf = (w) => ({ ...w.env, PATH: joinPath(workkitBin(), w.env.PATH) });
    const pidFile = (w) => path.join(w.out, 'cmd.pid');
    const go = (w) => path.join(w.out, 'go');
    const script = (w) => waitsFor(pidFile(w), go(w), { lines: ['inner-out'], code: 3 });
    const calls = [
      workkitStart(['supervise', '--', 'node', '-e', script(plain)], { cwd: plain.repo, env: envOf(plain) }),
      workkitStart(['supervise', '--', 'workkit', 'supervise', '--', 'node', '-e', script(nestedWorld)], { cwd: nestedWorld.repo, env: envOf(nestedWorld) }),
    ];
    try {
      for (const w of [plain, nestedWorld]) await pidOf(t, pidFile(w));
      const one = supervisorsIn(plain);
      assert.ok(one > 0, 'a plain supervise shows its supervisor in the process list');
      assert.strictEqual(supervisorsIn(nestedWorld), one, 'the nested call starts no supervisor beyond a plain one\'s');
      for (const w of [plain, nestedWorld]) fs.writeFileSync(go(w), '');
      const { status } = await calls[1].done;
      assert.strictEqual(status, 3, `the script's own code, got: ${calls[1].output()}`);
      assert.ok(linesToLast(calls[1].output()).includes('inner-out'), `the call shows the script's output, got: ${calls[1].output()}`);
    } finally {
      reap(pidIn(pidFile(plain)), pidIn(pidFile(nestedWorld)));
      await Promise.all(calls.map((call) => call.end('SIGKILL')));
    }
  });

  test('a supervised command that prints a line, then runs workkit supervise -- <script> printing three: the run log holds all four once, in order, no NUL byte', async () => {
    const w = mkWorld();
    const env = { ...w.env, PATH: joinPath(workkitBin(), w.env.PATH) };
    const nested = ['nested-1', 'nested-2', 'nested-3'];
    const script = `${nested.map((line) => `console.log(${JSON.stringify(line)});`).join(' ')} process.exit(3);`;
    // The outer command writes first, so the inner supervise starts on a log already written to.
    const outer = ['bash', '-c', 'echo pre-line; workkit supervise -- node -e "$1"', 'bash', script];
    const res = await workkit(['supervise', '--', ...outer], { cwd: w.repo, env });
    assert.strictEqual(res.code, 3, `the script's own code, got: ${res.output}`);
    const log = read(runLog(w));
    assert.ok(!log.includes('\0'), `the run log holds no NUL byte, got: ${JSON.stringify(log)}`);
    const lines = ['pre-line', ...nested];
    assert.deepStrictEqual(linesToLast(log).filter((line) => lines.includes(line)), lines, `the run log holds each line once, in order, got: ${JSON.stringify(log)}`);
  });
});
