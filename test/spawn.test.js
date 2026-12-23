// Tests for packages/core/test/lib/spawn.js through the one entry: run() keeps both streams and the exit, start()
// streams while its child runs and end() ends its group, climbing INT, TERM, KILL only while the child lives, its
// stdin carries the input given, else is empty, or with stdin 'open' stays open until the case ends it (any other
// stdin value throws), a timeout ends a child that never exits, an option neither takes throws before any child
// starts, and endTree() ends a group, refuses a pid that is not a positive integer and throws on a signal the system refuses; on its Windows arm, reached through its seams,
// it runs taskkill from System32 and throws when that cannot start or SystemRoot is unset. alive() is false for any
// pid but a positive integer and for one that ended uncollected, groupLives() for a group whose every member did, or whose last member is collected while it is read.
// And the error for a target that survives SIGKILL names each group member groupMembers saw (survivedText).

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const assert = require('node:assert/strict');
const {
  describe, test,
  run, start, endTree, alive, groupLives, readPid, mkTmp, SPAWN_TIMEOUT, waitTimedOut,
} = require('./lib/harness');
const { IS_WINDOWS, BASH, NO_RC, RUN_JS, recordingRun, withKill, signalsRefused, samePath } = require('./lib/platform');
const { savedEnv } = require('./lib/under-env');
const { startNeverCollects, childOf } = require('./lib/never-collects');
const { STAYS, SPINS } = require('./lib/supervise');
const { survivedText, groupMembers } = require(path.join(__dirname, '..', 'packages', 'core', 'test', 'lib', 'proc-state.js'));

// Writes one line to each stream, stdout first, then exits 3.
const BOTH = 'process.stdout.write("to stdout\\n", () => { process.stderr.write("to stderr\\n", () => process.exit(3)); });';

// Never exits on its own within a case.
const FOREVER = `${STAYS};`;

// Prints `first`, then `second` once the file `go` exists, then exits 0.
const STEPPED = (go) => `
  const fs = require("fs");
  process.stdout.write("first\\n");
  const t = setInterval(() => { if (fs.existsSync(${JSON.stringify(go)})) { clearInterval(t); process.stdout.write("second\\n"); } }, 20);
  ${STAYS}.unref();
`;

// Writes the grandchild `g`'s pid to `pidFile` whole, through a rename.
const WRITES_PID = (pidFile) => `
  fs.writeFileSync(${JSON.stringify(`${pidFile}.part`)}, String(g.pid));
  fs.renameSync(${JSON.stringify(`${pidFile}.part`)}, ${JSON.stringify(pidFile)});
`;

// Spawns a grandchild that never exits, writes its pid to `pidFile`, and waits.
const PARENT = (pidFile) => `
  const fs = require("fs");
  const { spawn } = require("child_process");
  const g = spawn(process.execPath, ["-e", "${STAYS};"], { stdio: "ignore" });
  ${WRITES_PID(pidFile)}
  ${STAYS};
`;

// Leaves a grandchild that never exits holding its stdout open, writes the
// grandchild's pid to `pidFile`, prints one line, and exits 0 at once.
const LEAVES_STDOUT = (pidFile) => `
  const fs = require("fs");
  const { spawn } = require("child_process");
  const g = spawn(process.execPath, ["-e", "${STAYS};"], { detached: true, stdio: ["ignore", "inherit", "ignore"] });
  ${WRITES_PID(pidFile)}
  process.stdout.write("from the child\\n", () => process.exit(0));
`;

// Records each INT and TERM it gets to `record`, one name a line, and lives on
// through both; prints `ready` once its traps are set.
const TRAPS = (record) => `
  const fs = require("fs");
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => fs.appendFileSync(${JSON.stringify(record)}, \`\${sig}\\n\`));
  ${STAYS};
  process.stdout.write("ready\\n");
`;

// Spins until the pid in its first argument is a zombie: exited, its parent not yet told.
const UNTIL_ZOMBIE = `
  const { spawnSync } = require(${JSON.stringify(RUN_JS)});
  ${SPINS} if (spawnSync("ps", ["-o", "stat=", "-p", process.argv[1]], { encoding: "utf8" }).stdout.includes("Z")) break;
`;

// Exits 0 at once, on its own.
const EXITS_0 = 'process.exit(0);';

// Leaves a mark at `file` the moment it starts, then exits 0.
const MARKS = (file) => `require("fs").writeFileSync(${JSON.stringify(file)}, "");`;

// Exits 4 at once, on its own.
const EXITS = 'process.exit(4);';

// Writes all its stdin back to stdout, then exits 0 once stdin ends.
const ECHOES = 'process.stdin.pipe(process.stdout);';

// Prints `ready`, then `echo <line>` for each line it reads, and exits 0 once stdin ends.
const ECHO_LINES = `
  require("readline").createInterface({ input: process.stdin }).on("line", (l) => process.stdout.write(\`echo \${l}\\n\`));
  process.stdout.write("ready\\n");
`;

// Prints `ready`, then lives until its stdin ends and exits 0.
const WAITS_ON_STDIN = 'process.stdout.write("ready\\n"); process.stdin.resume();';

// More than a pipe buffer holds, so a child that never reads leaves a write pending.
const BIG_INPUT = 'x'.repeat(1 << 20);

// A bound short enough that only a timeout can end the child first.
const SHORT = 300;

// How late the late KILL lands: past one rung's grace, well inside the wait after KILL.
const LATE = 2500;

// What `promise` resolved to within the shared timeout, waited on through the case's context `t`.
const settle = async (t, promise) => {
  let value;
  promise.then((v) => { value = v; });
  await t.waitFor(() => assert.notStrictEqual(value, undefined, 'the promise resolved'), { timeout: SPAWN_TIMEOUT });
  return value;
};

// The first pid above 1 whose real and saved uid are root's, as are those of every
// member of the group it leads, or null: the system lets a signal through by those
// two uids, and a group's once one member may be signalled. Pid 1 is never picked,
// since it may be this user's own entrypoint.
const rootOwnedPid = (skip = []) => {
  const rows = run('ps', ['-A', '-o', 'pid=,pgid=,ruid=,svuid=']).stdout.trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
  const root = ([, , ruid, svuid]) => ruid === 0 && svuid === 0;
  const row = rows.find((r) => root(r) && r[0] > 1 && !skip.includes(r[0])
    && rows.every((member) => member[1] !== r[0] || root(member)));
  return row ? row[0] : null;
};

// Kills each of `pids`, a gone one no error, so a failed case leaves no process behind.
const endAll = (...pids) => {
  for (const pid of pids) if (pid) endTree(pid, 'SIGKILL');
};

describe('spawn: run()', () => {
  test('run keeps both streams, stdout then stderr, and the status; a child past its timeout comes back timedOut with a signal', () => {
    const done = run(process.execPath, ['-e', BOTH]);
    assert.strictEqual(done.stdout, 'to stdout\n', 'stdout alone');
    assert.strictEqual(done.stderr, 'to stderr\n', 'stderr alone');
    assert.strictEqual(done.output, 'to stdout\nto stderr\n', 'output is stdout, then stderr');
    assert.strictEqual(done.status, 3, 'the exit status');
    assert.strictEqual(done.timedOut, false, 'an exit is no timeout');
    const late = run(process.execPath, ['-e', FOREVER], { timeout: SHORT });
    assert.strictEqual(late.timedOut, true, `the timeout ended it, got: ${JSON.stringify(late)}`);
    assert.ok(late.signal, `a signal is set, got: ${JSON.stringify(late)}`);
  });

  test('run with a deadline option throws, naming the options it takes, and starts no child', () => {
    const mark = path.join(mkTmp('spawn-'), 'started');
    assert.throws(() => run(process.execPath, ['-e', MARKS(mark)], { deadline: SHORT }), { message: 'run() takes cwd, env, input and timeout, not deadline' }, 'the throw names what run takes');
    assert.strictEqual(fs.existsSync(mark), false, 'no child started');
  });

  test('run hands the test bash an argument holding single quotes and no space whole', () => {
    const quoted = "console.log('kept')";
    const done = run(BASH, [...NO_RC, '-c', 'printf %s "$1"', 'bash', quoted]);
    assert.strictEqual(done.stdout, quoted, `the argument as given, got: ${JSON.stringify(done)}`);
  });

  test('run keeps a child\'s stdout past 1 MB whole', () => {
    const done = run(process.execPath, ['-e', 'process.stdout.write("x".repeat(2 * 1024 * 1024));']);
    assert.strictEqual(done.status, 0, `the exit status, stderr: ${done.stderr}`);
    assert.strictEqual(done.stdout.length, 2097152, 'all 2 MB of it');
  });
});

describe('spawn: start()', () => {
  test('start: output grows while the child runs, done resolves on exit, and end() ends a grandchild too', async (t) => {
    const dir = mkTmp('spawn-');
    const go = path.join(dir, 'go');
    const stepped = start(process.execPath, ['-e', STEPPED(go)]);
    await t.waitFor(() => assert.ok(stepped.output().includes('first'), `the first line arrives while the child runs, got: ${stepped.output()}`), { timeout: SPAWN_TIMEOUT });
    assert.ok(!stepped.output().includes('second') && alive(stepped.pid), 'the child is still running, the second line not yet written');
    fs.writeFileSync(go, '');
    const exit = await settle(t, stepped.done);
    assert.ok(exit, 'done resolved once the child exited');
    assert.strictEqual(exit.status, 0, 'the exit status');
    assert.strictEqual(stepped.output(), 'first\nsecond\n', 'output() grew by the second line');

    const pidFile = path.join(dir, 'grandchild.pid');
    const tree = start(process.execPath, ['-e', PARENT(pidFile)], { detached: true });
    let grand;
    try {
      await t.waitFor(() => assert.ok(fs.existsSync(pidFile), 'the child wrote its grandchild\'s pid'), { timeout: SPAWN_TIMEOUT });
      grand = readPid(pidFile);
      assert.ok(alive(tree.pid) && alive(grand), 'child and grandchild both alive before end()');
      await tree.end();
      assert.ok(!alive(tree.pid), 'the child is gone once end() resolves');
      await t.waitFor(() => assert.ok(!alive(grand), 'the grandchild is gone too'), { timeout: SPAWN_TIMEOUT });
    } finally {
      endAll(tree.pid, grand);
    }
  });

  test(
    'end() climbs INT, TERM, KILL while the child lives: a child trapping INT and TERM gets both in order and is ended by KILL; a child that exits on INT is ended by INT',
    { skip: IS_WINDOWS && 'Windows ends a child through one taskkill, no signal ladder' },
    async (t) => {
      const record = path.join(mkTmp('spawn-'), 'signals');
      const trapped = start(process.execPath, ['-e', TRAPS(record)]);
      const plain = start(process.execPath, ['-e', FOREVER]);
      try {
        await t.waitFor(() => assert.ok(trapped.output().includes('ready'), `the trapping child set its traps, got: ${trapped.output()}`), { timeout: SPAWN_TIMEOUT });
        await trapped.end();
        assert.ok(!alive(trapped.pid), 'the trapping child is gone once end() resolves');
        const trappedExit = await settle(t, trapped.done);
        assert.strictEqual(trappedExit?.signal, 'SIGKILL', `KILL ended the trapping child, got: ${JSON.stringify(trappedExit)}`);
        assert.strictEqual(fs.readFileSync(record, 'utf8'), 'SIGINT\nSIGTERM\n', 'the child got INT, then TERM, before the KILL');

        await plain.end();
        const plainExit = await settle(t, plain.done);
        assert.strictEqual(plainExit?.signal, 'SIGINT', `INT ended the plain child, the first rung, got: ${JSON.stringify(plainExit)}`);
      } finally {
        endAll(trapped.pid, plain.pid);
      }
    },
  );

  test(
    'end() waits out a KILL that lands late: a child ended past one rung\'s grace is still ended, and end() resolves',
    { skip: IS_WINDOWS && 'Windows ends a child through one taskkill, no signal ladder' },
    async (t) => {
      const child = start(process.execPath, ['-e', FOREVER]);
      // Forwards the child's KILL to the real process.kill LATE on, as a loaded machine ends a process late.
      const realKill = process.kill;
      let late;
      const lateKill = (pid, signal) => {
        if (pid !== child.pid || signal !== 'SIGKILL') return realKill.call(process, pid, signal);
        late = setTimeout(() => realKill.call(process, pid, signal), LATE);
        return true;
      };
      try {
        await withKill(t, lateKill, () => assert.doesNotReject(child.end('SIGKILL'), 'end() resolves once the late KILL lands'));
        const exit = await settle(t, child.done);
        assert.strictEqual(exit?.signal, 'SIGKILL', `the late KILL ended the child, got: ${JSON.stringify(exit)}`);
      } finally {
        clearTimeout(late);
        endAll(child.pid);
      }
    },
  );

  test('end() on a child already gone, plain or detached, sends nothing: done reports the child\'s own exit and end() resolves', async (t) => {
    for (const detached of [false, true]) {
      const child = start(process.execPath, ['-e', EXITS], { detached });
      try {
        const exit = await settle(t, child.done);
        assert.strictEqual(exit?.status, 4, `the child's own exit status (detached: ${detached}), got: ${JSON.stringify(exit)}`);
        assert.strictEqual(exit.signal, null, `no signal ended it (detached: ${detached})`);
        // Forwards every call to the real process.kill and only records: the one seam that shows nothing was sent.
        const sent = [];
        const realKill = process.kill;
        await withKill(t, (pid, signal) => { sent.push({ pid, signal }); return realKill.call(process, pid, signal); }, () => child.end());
        const rungs = sent.filter(({ pid, signal }) => (pid === child.pid || pid === -child.pid) && signal !== 0);
        assert.deepStrictEqual(rungs, [], `end() sent no signal but the alive probe to the child or its group (detached: ${detached})`);
      } finally {
        endAll(child.pid);
      }
    }
  });

  test(
    'end() on a detached child that exited and is not yet reaped resolves, and done reports its exit 0',
    { skip: IS_WINDOWS && 'Windows ends a child through one taskkill, no signal probe' },
    async (t) => {
      const child = start(process.execPath, ['-e', EXITS_0], { detached: true });
      // Blocks the loop until the child is a zombie, so the signal probe meets it unreaped.
      const stretch = run(process.execPath, ['-e', UNTIL_ZOMBIE, String(child.pid)]);
      assert.strictEqual(stretch.status, 0, `the child exited and waits unreaped, got: ${JSON.stringify(stretch)}`);
      await assert.doesNotReject(child.end(), 'end() resolves on a child that already exited');
      const exit = await settle(t, child.done);
      assert.strictEqual(exit?.status, 0, `done reports the child's own exit, got: ${JSON.stringify(exit)}`);
    },
  );

  test(
    'endTree on a detached child that exited and is not yet reaped ends quietly, and done reports its exit 0',
    { skip: IS_WINDOWS && 'Windows ends a tree through taskkill, not a signal' },
    async (t) => {
      const child = start(process.execPath, ['-e', EXITS_0], { detached: true });
      // Blocks the loop until the child is a zombie, so endTree meets it unreaped.
      const stretch = run(process.execPath, ['-e', UNTIL_ZOMBIE, String(child.pid)]);
      assert.strictEqual(stretch.status, 0, `the child exited and waits unreaped, got: ${JSON.stringify(stretch)}`);
      assert.doesNotThrow(() => endTree(child.pid, 'SIGKILL'), 'endTree does not throw on a leader that already exited');
      const exit = await settle(t, child.done);
      assert.strictEqual(exit?.status, 0, `done reports the child's own exit, got: ${JSON.stringify(exit)}`);
    },
  );

  test('the watchdog: a child that never exits is ended at its timeout and done reports timedOut', async (t) => {
    const forever = start(process.execPath, ['-e', FOREVER], { timeout: SHORT });
    const exit = await settle(t, forever.done);
    assert.ok(exit, 'done resolved');
    assert.strictEqual(exit.timedOut, true, `done reports timedOut, got: ${JSON.stringify(exit)}`);
    assert.ok(!alive(forever.pid), 'the child is gone');
  });

  test('done reports an exit, never timedOut, for a child that exited while its grandchild holds stdout open', async (t) => {
    const pidFile = path.join(mkTmp('spawn-'), 'grandchild.pid');
    const child = start(process.execPath, ['-e', LEAVES_STDOUT(pidFile)]);
    let grand;
    try {
      await t.waitFor(() => assert.ok(fs.existsSync(pidFile), 'the child wrote its grandchild\'s pid'), { timeout: SPAWN_TIMEOUT });
      grand = readPid(pidFile);
      const exit = await settle(t, child.done);
      assert.ok(exit, 'done resolved');
      assert.strictEqual(exit.status, 0, 'the child\'s own exit status');
      assert.strictEqual(exit.timedOut, false, `an exit before the timeout is no timeout, got: ${JSON.stringify(exit)}`);
      assert.ok(alive(grand), 'the grandchild still holds the stdout pipe');
      await t.waitFor(() => assert.strictEqual(child.output(), 'from the child\n', `output() holds what the child printed, got: ${JSON.stringify(child.output())}`), { timeout: SPAWN_TIMEOUT });
    } finally {
      endAll(grand);
    }
  });

  test('start with input: the child reads the string on its stdin, then stdin ends', async (t) => {
    const child = start(process.execPath, ['-e', ECHOES], { input: 'line one\nline two\n' });
    const exit = await settle(t, child.done);
    assert.strictEqual(exit?.status, 0, `the child exited once its stdin ended, got: ${JSON.stringify(exit)}`);
    assert.strictEqual(child.stdout(), 'line one\nline two\n', 'the child echoed its input');
  });

  test('start without input: the child sees an empty stdin at once, no hang', async (t) => {
    const child = start(process.execPath, ['-e', ECHOES]);
    const exit = await settle(t, child.done);
    assert.strictEqual(exit?.status, 0, `the child exited on its own, got: ${JSON.stringify(exit)}`);
    assert.strictEqual(exit.timedOut, false, 'no timeout ended it');
    assert.strictEqual(child.stdout(), '', 'its stdin was empty');
  });

  test('start with input a child exits without reading: done reports its exit, the unread write no crash', async (t) => {
    const child = start(process.execPath, ['-e', EXITS], { input: BIG_INPUT });
    const exit = await settle(t, child.done);
    assert.strictEqual(exit?.status, 4, `the child's own exit status, got: ${JSON.stringify(exit)}`);
  });

  test('a child that never spawned: end() resolves, done rejects with the spawn error, and the suite goes on', async () => {
    const missing = start(path.join(mkTmp('spawn-'), 'no-such-binary'), []);
    await missing.end();
    // A turn with no handler on done: an unhandled rejection here would end the worker.
    await new Promise((resolve) => setImmediate(resolve));
    await assert.rejects(missing.done, { code: 'ENOENT' }, 'done rejects with the spawn error');
  });

  test(
    'a launch run.js refuses (bash on an empty PATH): done rejects naming Git Bash, end() resolves',
    { skip: !IS_WINDOWS && 'run.js refuses a launch only on Windows' },
    async () => {
      const refused = start('bash', [], { env: { PATH: '' } });
      await refused.end();
      await assert.rejects(refused.done, { code: 'ENOENT', message: /Git Bash not found/ }, 'done rejects with the refusal, naming Git Bash');
    },
  );

  test('start with a deadline option throws, naming the options it takes, and starts no child', async (t) => {
    const mark = path.join(mkTmp('spawn-'), 'started');
    assert.throws(() => start(process.execPath, ['-e', MARKS(mark)], { deadline: SHORT }), { message: 'start() takes cwd, env, input, stdin, timeout and detached, not deadline' }, 'the throw names what start takes');
    await assert.rejects(t.waitFor(() => assert.ok(fs.existsSync(mark)), { interval: 1, timeout: SHORT }), waitTimedOut, 'no child started');
  });

  test('end() rejects a signal off the ladder before it sends anything', async () => {
    const child = start(process.execPath, ['-e', FOREVER]);
    try {
      await assert.rejects(child.end('SIGHUP'), /end: signal must be one of/, 'the ladder\'s own error');
      assert.ok(alive(child.pid), 'the child is untouched');
    } finally {
      await child.end('SIGKILL');
    }
  });
});

describe('spawn: start() with stdin open', () => {
  test('stdin open: a line written, a later one written, then stdin ended; both echo in order and done reports 0', async (t) => {
    const child = start(process.execPath, ['-e', ECHO_LINES], { stdin: 'open' });
    t.after(() => child.end('SIGKILL'));
    await t.waitFor(() => assert.ok(child.stdout().includes('ready'), `the child is ready, got: ${child.output()}`), { timeout: SPAWN_TIMEOUT });
    child.child.stdin.write('a\n');
    await t.waitFor(() => assert.ok(child.stdout().includes('echo a'), `the first line came back, got: ${child.output()}`), { timeout: SPAWN_TIMEOUT });
    child.child.stdin.write('b\n');
    child.child.stdin.end();
    const exit = await settle(t, child.done);
    assert.strictEqual(exit?.status, 0, `the child exited 0 once its stdin ended, got: ${JSON.stringify(exit)}`);
    assert.strictEqual(child.stdout(), 'ready\necho a\necho b\n', 'both lines echoed, in order');
  });

  test('stdin open with nothing written: the child still runs after its ready line, and exits 0 once the case ends stdin', async (t) => {
    const child = start(process.execPath, ['-e', WAITS_ON_STDIN], { stdin: 'open' });
    t.after(() => child.end('SIGKILL'));
    let exit;
    child.done.then((value) => { exit = value; });
    await t.waitFor(() => assert.ok(child.stdout().includes('ready'), `the child is ready, got: ${child.output()}`), { timeout: SPAWN_TIMEOUT });
    await assert.rejects(t.waitFor(() => assert.notStrictEqual(exit, undefined), { interval: 1, timeout: SHORT }), waitTimedOut, `done stayed pending while stdin is open, got: ${JSON.stringify(exit)}`);
    assert.strictEqual(alive(child.pid), true, 'the child is still running');
    child.child.stdin.end();
    await t.waitFor(() => assert.notStrictEqual(exit, undefined, 'done resolved once stdin ended'), { timeout: SPAWN_TIMEOUT });
    assert.strictEqual(exit.status, 0, `the child's own exit, got: ${JSON.stringify(exit)}`);
  });

  test('input with stdin open: the child reads the input, and a line written after it reaches the child too', async (t) => {
    const child = start(process.execPath, ['-e', ECHO_LINES], { input: 'x\n', stdin: 'open' });
    t.after(() => child.end('SIGKILL'));
    await t.waitFor(() => assert.ok(child.stdout().includes('echo x'), `the child read the input, got: ${child.output()}`), { timeout: SPAWN_TIMEOUT });
    child.child.stdin.write('y\n');
    await t.waitFor(() => assert.ok(child.stdout().includes('echo y'), `the later line reached the child, got: ${child.output()}`), { timeout: SPAWN_TIMEOUT });
    child.child.stdin.end();
    const exit = await settle(t, child.done);
    assert.strictEqual(exit?.status, 0, `the child exited 0 once its stdin ended, got: ${JSON.stringify(exit)}`);
    assert.strictEqual(child.stdout(), 'ready\necho x\necho y\n', 'the input, then the later line');
  });

  test('stdin open and a child that exits without reading: a large write right after the start does not fail done, which reports its own status', async (t) => {
    const child = start(process.execPath, ['-e', EXITS], { stdin: 'open' });
    t.after(() => child.end('SIGKILL'));
    child.child.stdin.write(BIG_INPUT);
    await assert.doesNotReject(child.done, 'done does not reject over the write');
    const exit = await child.done;
    assert.strictEqual(exit?.status, 4, `the child's own exit status, got: ${JSON.stringify(exit)}`);
  });

  test('stdin open, a child waiting on its stdin, and a short timeout: done reports timedOut and no exit 0 of the child\'s own, and the child is gone', async (t) => {
    const child = start(process.execPath, ['-e', WAITS_ON_STDIN], { stdin: 'open', timeout: SHORT });
    t.after(() => endAll(child.pid));
    const exit = await settle(t, child.done);
    assert.strictEqual(exit?.timedOut, true, `the timeout ended it, got: ${JSON.stringify(exit)}`);
    // A timeout that ended stdin instead would leave the child to exit 0.
    // A signal leaves no status; the Windows tree end leaves status 1.
    assert.notStrictEqual(exit.status, 0, `the child did not exit 0 on its own, got: ${JSON.stringify(exit)}`);
    assert.strictEqual(alive(child.pid), false, 'the child is gone');
  });

  test('a stdin value other than open: start throws, naming stdin', (t) => {
    let child;
    t.after(() => child?.end('SIGKILL'));
    assert.throws(() => { child = start(process.execPath, ['-e', WAITS_ON_STDIN], { stdin: 'bogus' }); }, { message: /\bstdin\b/ }, 'the throw names stdin');
  });
});

describe('spawn: endTree()', () => {
  test(
    'endTree on a raw pid ends the process group: the detached child and its grandchild',
    { skip: IS_WINDOWS && 'Windows ends a tree through taskkill, not a process group' },
    async (t) => {
      const pidFile = path.join(mkTmp('spawn-'), 'grandchild.pid');
      const child = spawn(process.execPath, ['-e', PARENT(pidFile)], { detached: true, stdio: 'ignore' });
      let grand;
      try {
        await t.waitFor(() => assert.ok(fs.existsSync(pidFile), 'the child wrote its grandchild\'s pid'), { timeout: SPAWN_TIMEOUT });
        grand = readPid(pidFile);
        assert.ok(alive(child.pid) && alive(grand), 'child and grandchild both alive before endTree()');
        endTree(child.pid);
        await t.waitFor(() => assert.ok(!alive(child.pid) && !alive(grand), 'endTree() ended the child and its grandchild'), { timeout: SPAWN_TIMEOUT });
      } finally {
        endAll(child.pid, grand);
      }
    },
  );

  test('endTree throws for a pid that is not a positive integer: 0, -1 and 1.5', () => {
    for (const pid of [0, -1, 1.5]) {
      // Signal 0 sends nothing, so a red run signals no process at all.
      assert.throws(() => endTree(pid, 0), { message: /endTree: pid must be a positive integer/ }, `endTree(${pid}) throws the guard's error`);
    }
  });

  test('endTree on its Windows arm runs taskkill from System32, and throws when it cannot start', async (t) => {
    const seamsOf = (recorded) => ({ platform: 'win32', run: recorded.run, systemRoot: 'C:\\Windows' });
    const starts = recordingRun(0);
    await signalsRefused(t, () => endTree(4242, 'SIGKILL', seamsOf(starts)));
    assert.strictEqual(starts.calls.length, 1, `one program was run, got: ${JSON.stringify(starts.calls)}`);
    assert.ok(samePath(starts.calls[0].file, 'C:\\Windows\\System32\\taskkill.exe', 'win32'), `the program is System32's taskkill, got: ${starts.calls[0].file}`);

    const missing = recordingRun(null);
    await signalsRefused(t, () => assert.throws(() => endTree(4242, 'SIGKILL', seamsOf(missing)), (err) => {
      assert.strictEqual(err.message, `endTree: taskkill could not run (spawnSync ${missing.calls[0]?.file} ENOENT)`, 'the throw carries the start error');
      return true;
    }));
  });

  test('endTree on its Windows arm with SystemRoot unset throws naming SystemRoot, and runs nothing', async (t) => {
    const unset = recordingRun(0);
    // The seam's default is the environment's SystemRoot, which a Windows runner sets, so the case removes it.
    const restore = savedEnv(['SystemRoot']);
    delete process.env.SystemRoot;
    try {
      await signalsRefused(t, () => assert.throws(() => endTree(4242, 'SIGKILL', { platform: 'win32', run: unset.run }), { message: /SystemRoot/ }, 'the throw names SystemRoot'));
      assert.strictEqual(unset.calls.length, 0, `no program was run, got: ${JSON.stringify(unset.calls)}`);
    } finally {
      restore();
    }
  });

  // Read when the file is collected: the case's skip value needs it.
  const rootPid = IS_WINDOWS || process.getuid() === 0 ? null : rootOwnedPid();
  test(
    'endTree throws when the system refuses the signal: a root process signalled by a user that is not root names EPERM and the pid',
    {
      skip: rootPid === null && (IS_WINDOWS ? 'Windows ends a tree through taskkill, not a signal'
        : process.getuid() === 0 ? 'root may signal any process, so nothing refuses the signal'
          : 'no process owned by root, pid above 1, is listed whose signal would reach only root\'s processes'),
    },
    () => {
      let threw;
      let pid = rootPid;
      const tried = [];
      // A pick can exit between the listing and the signal, so a silent one is drawn again, three in all.
      while (pid !== null && !threw) {
        tried.push(pid);
        try { endTree(pid, 'SIGTERM'); } catch (err) { threw = err; }
        if (threw || tried.length === 3) break;
        pid = rootOwnedPid(tried);
      }
      assert.match(threw?.message, /EPERM/, 'endTree throws naming EPERM');
      assert.match(threw?.message, new RegExp(`\\bpid ${pid}\\b`), `and naming pid ${pid}`);
    },
  );
});

describe('spawn: alive()', () => {
  test('alive is false for 0, -1 and NaN, and true for this process', () => {
    for (const pid of [0, -1, NaN]) assert.strictEqual(alive(pid), false, `alive(${pid})`);
    assert.strictEqual(alive(process.pid), true, 'alive(process.pid)');
  });

  test(
    'alive turns false for a child that ended while its parent, which never collects it, still lives',
    { skip: IS_WINDOWS && 'Windows has no ended process left for its parent to collect' },
    async (t) => {
      const parent = startNeverCollects();
      try {
        const child = await childOf(t, parent);
        await t.waitFor(() => assert.ok(!alive(child), `alive(${child}) turned false once the child ended`), { timeout: SPAWN_TIMEOUT });
        assert.strictEqual(alive(parent.pid), true, 'the parent that never collects it still lives');
      } finally {
        await parent.end('SIGKILL');
      }
    },
  );
});

describe('spawn: groupLives()', () => {
  test(
    'groupLives turns false for a group whose one member ended while its parent, which never collects it, still lives',
    { skip: IS_WINDOWS && 'Windows has no process group' },
    async (t) => {
      const parent = startNeverCollects('set -m; ');
      try {
        const leader = await childOf(t, parent);
        await t.waitFor(() => assert.ok(!groupLives(leader), `groupLives(${leader}) turned false once its member ended`), { timeout: SPAWN_TIMEOUT });
        assert.strictEqual(alive(parent.pid), true, 'the parent that never collects it still lives');
      } finally {
        await parent.end('SIGKILL');
      }
    },
  );

  test('groupLives is false for a group whose last member is collected between the probe and the read of its members', async (t) => {
    const child = start(process.execPath, ['-e', EXITS_0]);
    await settle(t, child.done);
    // The group's first zero probe answers, as an ended member's still does; every later one finds no such group.
    const realKill = process.kill;
    let probes = 0;
    const collectedAfterFirst = (pid, signal) => {
      if (pid !== -child.pid || signal !== 0) return realKill.call(process, pid, signal);
      probes += 1;
      if (probes > 1) throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' });
      return true;
    };
    const lives = await withKill(t, collectedAfterFirst,() => groupLives(child.pid));
    assert.strictEqual(lives, false, 'a group gone once its members were read does not live');
  });
});

describe('spawn: the survived error', () => {
  test('survivedText with no member seen is the bare text', () => {
    assert.strictEqual(survivedText('endGroup', 4242, []), 'endGroup: pid 4242 survived SIGKILL');
  });

  test('survivedText with members names each pid and its state, in the order given', () => {
    assert.strictEqual(survivedText('end', 4242, [{ pid: 4242, state: 'D' }, { pid: 4250, state: 'Z' }]), 'end: pid 4242 survived SIGKILL; still in its group: 4242 (D), 4250 (Z)');
  });

  test(
    'groupMembers lists a live detached child alone in the group it leads, with a state letter',
    { skip: process.platform !== 'linux' && 'no /proc off Linux, so CI runs it first' },
    (t) => {
      const child = start(process.execPath, ['-e', FOREVER], { detached: true });
      t.after(() => child.end('SIGKILL'));
      const members = groupMembers(child.pid);
      assert.deepStrictEqual(members.map((m) => m.pid), [child.pid], `the group ${child.pid} leads, got: ${JSON.stringify(members)}`);
      assert.match(members[0].state, /^[A-Za-z]$/);
    },
  );

  test(
    'groupMembers answers an empty list with no /proc, a live group or not',
    { skip: process.platform === 'linux' && 'Linux has /proc: the case above reads it' },
    (t) => {
      const child = start(process.execPath, ['-e', FOREVER], { detached: true });
      t.after(() => child.end('SIGKILL'));
      assert.deepStrictEqual(groupMembers(child.pid), []);
    },
  );
});
