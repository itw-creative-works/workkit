// Tests for workflow/lib/tree.js: treeOf, the processes under a pid by parent,
// a child in its own session included and an unrelated process left out, each
// with the processor time it has used so far; parentsOf, the processes above one;
// and endTreeOf, the one home of the Windows tree end, its Windows arm reached on
// any machine through its seams, and this machine's own arm ending a live process.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, start, pidIn, alive,
  endTree, SPAWN_TIMEOUT,
} = require('../lib/harness');
const {
  pathWith, windowsTables, PS_HEADER, samePath, spawn, spawnSync, IS_WINDOWS,
} = require('../lib/platform');
const {
  skipOnWindows, reap, STAYS, SPINS,
} = require('../lib/supervise');
const { savedEnv, underEnv } = require('../lib/under-env');
const { startNeverCollects, childOf } = require('../lib/never-collects');

const LIB = path.join(__dirname, '..', '..', 'workflow', 'lib');
const TREE = path.join(LIB, 'tree.js');
const { treeOf, parentsOf, endTreeOf } = require(TREE);
const { ended } = require(path.join(LIB, 'proc-state.js'));

const PLATFORM = path.join(__dirname, '..', 'lib', 'platform.js');

const SYSTEM_ROOT = 'C:\\Windows';
const POWERSHELL = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';

/** A creation time at `time` on one fixed day, as .NET's 'o' format prints one in UTC. */
const at = (time) => `2026-11-15T${time}Z`;

// Process rows recorded from a windows-latest run of a supervised `npm test`: the
// Windows rows and Git Bash's `ps -el` rows as recorded, creation times written to
// fit the links. 9064's parent, and 7196's and 3804's Windows rows, were not
// recorded: each parent named is a pid no row holds.
const RECORDED = [
  { pid: 9064, ppid: 6140, created: at('02:51:01.8123456') },
  { pid: 7612, ppid: 3512, created: at('02:51:03.1804567'), ps: '     1530       1    1530       7612  ?         197108 02:51:03 /usr/bin/bash' },
  { pid: 7196, ppid: 5208, created: at('02:51:02.3101234'), ps: '     1510    1502    1502       7196  ?         197108 02:51:02 /usr/bin/bash' },
  { pid: 6116, ppid: 6916, created: at('02:51:03.4105678'), ps: '     1563    1530    1530       6116  ?         197108 02:51:03 /usr/bin/bash' },
  { pid: 7652, ppid: 6808, created: at('02:51:03.4306789'), ps: '     1564    1530    1530       7652  ?         197108 02:51:03 /usr/bin/tee' },
  { pid: 3804, ppid: 5932, created: at('02:51:02.6502345'), ps: '     1523    1510    1502       3804  ?         197108 02:51:02 /c/hostedtoolcache/windows/node/26.13.1/x64/node' },
  { pid: 872, ppid: 9064, created: at('02:51:02.0412345'), ps: '     1502       1    1502        872  ?         197108 02:51:02 /usr/bin/bash' },
  { pid: 6660, ppid: 872, created: at('02:51:02.0598765') },
  { pid: 3512, ppid: 3804, created: at('02:51:03.1203456') },
  { pid: 1252, ppid: 3452, created: at('02:51:03.9207890') },
  { pid: 8748, ppid: 1252, created: at('02:51:04.1234567'), ps: '     1589    1563    1530       8748  ?         197108 02:51:04 /c/hostedtoolcache/windows/node/26.13.1/x64/node' },
];

/** End `pid`'s tree on the Windows arm against `world`'s tables and signals, through the case's `t.mock`. */
const endIn = (t, world, pid, seams = { systemRoot: SYSTEM_ROOT }) => world.during(
  t,
  () => endTreeOf(pid, { platform: 'win32', run: world.run, ...seams }),
);

/** The pids `world` signalled, in order. */
const signalled = (world) => world.signals.map((s) => s.pid);

/** Every call `world` saw to the program `name` (any folder, `.exe` or not), at least one. */
const callsTo = (world, name) => {
  const found = world.calls.filter((c) => c.file.split(/[\\/]/).pop().toLowerCase().replace(/\.exe$/, '') === name);
  assert.ok(found.length > 0, `${name} was run, got: ${JSON.stringify(world.calls)}`);
  return found;
};

// A process that writes its pid to <dir>/<name>, starts each child [name, detached,
// children] in turn through the suites' platform seam, and then waits, or keeps a
// processor busy when its name says so.
const NODE = [
  `const { spawn } = require(${JSON.stringify(PLATFORM)});`,
  "const fs = require('fs');",
  "const path = require('path');",
  'const [dir, name, kids] = process.argv.slice(2);',
  'for (const [kid, detached, grand] of JSON.parse(kids)) {',
  "  spawn(process.execPath, [__filename, dir, kid, JSON.stringify(grand)], { detached, stdio: 'ignore' });",
  '}',
  'fs.writeFileSync(path.join(dir, name), String(process.pid));',
  `if (name.startsWith('busy')) ${SPINS} {}`,
  `else ${STAYS};`,
  '',
].join('\n');

/**
 * The tree <kids> describes under a root named `root`, started from <dir>, and
 * the pids of <names> once each has written its own, waited on through the
 * case's context <t>.
 */
const startTree = async (t, dir, kids, names) => {
  const program = path.join(dir, 'node.js');
  fs.writeFileSync(program, NODE);
  const handle = start(process.execPath, [program, dir, 'root', JSON.stringify(kids)]);
  const pidOf = (name) => pidIn(path.join(dir, name));
  await t.waitFor(() => assert.ok(names.every(pidOf), `every process wrote its pid: ${names.filter((n) => !pidOf(n)).join(', ')} did not`), { timeout: SPAWN_TIMEOUT });
  return { handle, pids: Object.fromEntries(names.map((name) => [name, pidOf(name)])) };
};

describe('tree: treeOf', () => {
  test('a grandchild and a child in its own session are listed, each by its parent; an unrelated process is not', { skip: skipOnWindows() }, async (t) => {
    const dir = mkTmp('tree-list-');
    const other = mkTmp('tree-other-');
    const kids = [['child', false, [['grandchild', false, []]]], ['session', true, []]];
    const { handle, pids } = await startTree(t, dir, kids, ['root', 'child', 'grandchild', 'session']);
    const unrelated = await startTree(t, other, [], ['root']);
    try {
      const entries = treeOf(pids.root);
      const byPid = (pid) => entries.find((e) => e.pid === pid);
      const listed = entries.map((e) => e.pid).join(', ');
      assert.ok(byPid(pids.grandchild), `the grandchild ${pids.grandchild} is listed, got: ${listed}`);
      assert.strictEqual(byPid(pids.grandchild).ppid, pids.child, 'the grandchild\'s parent is the child');
      assert.ok(byPid(pids.session), `the child in its own session ${pids.session} is listed, got: ${listed}`);
      assert.strictEqual(byPid(pids.session).ppid, pids.root, 'its parent is the root');
      assert.ok(!byPid(unrelated.pids.root), `the unrelated ${unrelated.pids.root} is not listed, got: ${listed}`);
      const named = entries.filter((e) => typeof e.command === 'string' && e.command.includes('node'));
      assert.strictEqual(named.length, entries.length, `every entry names its command, got: ${JSON.stringify(entries)}`);
    } finally {
      reap(...Object.values(pids), unrelated.pids.root);
      await Promise.all([handle.end('SIGKILL'), unrelated.handle.end('SIGKILL')]);
    }
  });

  test('a process that keeps a processor busy shows a growing cpu', { skip: skipOnWindows() }, async (t) => {
    const dir = mkTmp('tree-busy-');
    const { handle, pids } = await startTree(t, dir, [['busy', false, []]], ['root', 'busy']);
    try {
      const cpuOf = () => (treeOf(pids.root).find((e) => e.pid === pids.busy) || {}).cpu;
      const first = cpuOf();
      assert.strictEqual(typeof first, 'number', `the busy process is listed with a cpu, got: ${JSON.stringify(treeOf(pids.root))}`);
      await t.waitFor(() => assert.ok(cpuOf() > first, `its cpu never grew past ${first}`), { timeout: SPAWN_TIMEOUT });
    } finally {
      reap(...Object.values(pids));
      await handle.end('SIGKILL');
    }
  });
});

describe('tree: parentsOf', () => {
  test('on Windows the processes above one, the nearest first, up to the one a later process took the id of', () => {
    const world = windowsTables([
      { pid: 100, ppid: 4, created: at('03:00:09.0000000') },
      { pid: 200, ppid: 100, created: at('03:00:01.0000000') },
      { pid: 300, ppid: 200, created: at('03:00:02.0000000') },
      { pid: 400, ppid: 300, created: at('03:00:03.0000000') },
    ]);
    assert.deepStrictEqual(parentsOf(400, { platform: 'win32', run: world.run, systemRoot: SYSTEM_ROOT }), [300, 200], 'never 100, which began after its child');
  });
});

describe('tree: endTreeOf on the Windows arm', () => {
  test('rows recorded from a supervised npm test on Windows: the end of the body shell signals every process of the run, the suite\'s node included, and none outside it', async (t) => {
    const world = windowsTables(RECORDED);
    await assert.doesNotReject(endIn(t, world,872), 'the end resolves');
    const got = [...signalled(world)].sort((a, b) => a - b);
    assert.deepStrictEqual(got, [872, 3512, 3804, 6116, 6660, 7196, 7612, 7652, 8748], 'the body shell, its conhost, npm\'s bash and node, the script shell and its bash, the suite-body bash, tee and the suite node, each once');
    assert.ok(world.signals.every((s) => s.signal === 'SIGKILL'), `each a forced end, got: ${JSON.stringify(world.signals)}`);
  });

  test('a ps row led by a state letter still links its process into the tree', async (t) => {
    // 300's Windows parent is gone, so only its Git Bash row, waiting on the terminal, links it.
    const world = windowsTables([
      { pid: 100, ppid: 4, created: at('03:00:00.0000000'), ps: '       10       1      10        100  pty0      197108 03:00:00 /usr/bin/bash' },
      { pid: 300, ppid: 999, created: at('03:00:01.0000000'), ps: 'I      11      10      10        300  pty0      197108 03:00:01 /usr/bin/bash' },
    ]);
    await assert.doesNotReject(endIn(t, world,100), 'the end resolves');
    assert.deepStrictEqual([...signalled(world)].sort((a, b) => a - b), [100, 300], 'the root and its Git Bash child 300');
  });

  test('a process whose Windows parent pid names a member but that is older than it is not signalled', async (t) => {
    const world = windowsTables([
      { pid: 100, ppid: 4, created: at('03:00:00.0000000') },
      { pid: 200, ppid: 100, created: at('03:00:01.0000000') },
      { pid: 300, ppid: 100, created: at('02:59:59.0000000') },
    ]);
    await assert.doesNotReject(endIn(t, world,100), 'the end resolves');
    assert.deepStrictEqual([...signalled(world)].sort((a, b) => a - b), [100, 200], 'the root and its child, never the older 300');
  });

  test('a newer process holding a gone member\'s pid is not signalled, nor its child; the member\'s own child still is', async (t) => {
    const world = windowsTables([
      { pid: 100, ppid: 4, created: at('03:00:00.0000000') },
      { pid: 200, ppid: 100, created: at('03:00:01.0000000') },
    ], {
      // Read 2, the first to find 200 gone: 300, which 200 started before it went, and a
      // newer process holding the pid 200 with its child 400.
      onRead: (n, w) => {
        if (n !== 2) return;
        w.add(
          { pid: 300, ppid: 200, created: at('03:00:02.0000000') },
          { pid: 200, ppid: 4, created: at('03:00:05.0000000') },
          { pid: 400, ppid: 200, created: at('03:00:06.0000000') },
        );
      },
    });
    await assert.doesNotReject(endIn(t, world,100), 'the end resolves');
    assert.deepStrictEqual([...signalled(world)].sort((a, b) => a - b), [100, 200, 300], 'the root, the member 200 once, and its child 300; never the newer 200 or its 400');
  });

  test('a process first seen after a read found its parent member gone is not signalled', async (t) => {
    const world = windowsTables([
      { pid: 100, ppid: 4, created: at('03:00:00.0000000') },
      { pid: 200, ppid: 100, created: at('03:00:01.0000000') },
    ], {
      // Read 2 finds 100 and 200 gone and only 150, a child of 100, new, so the end
      // reads a third time; 300, a child of 200, shows from read 3.
      onRead: (n, w) => {
        if (n === 2) w.add({ pid: 150, ppid: 100, created: at('03:00:01.5000000') });
        if (n === 3) w.add({ pid: 300, ppid: 200, created: at('03:00:02.0000000') });
      },
    });
    await assert.doesNotReject(endIn(t, world,100), 'the end resolves');
    assert.deepStrictEqual([...signalled(world)].sort((a, b) => a - b), [100, 150, 200], 'the root, 150 and 200, never the later 300');
    assert.strictEqual(callsTo(world, 'powershell').length, 3, 'the end read the table that showed 300');
  });

  test('a Windows child of a member with no creation time is not signalled', async (t) => {
    const world = windowsTables([
      { pid: 100, ppid: 4, created: at('03:00:00.0000000') },
      { pid: 200, ppid: 100, created: at('03:00:01.0000000') },
      { pid: 300, ppid: 100, created: '' },
    ]);
    await assert.doesNotReject(endIn(t, world,100), 'the end resolves');
    assert.deepStrictEqual([...signalled(world)].sort((a, b) => a - b), [100, 200], 'the root and its timed child, never 300');
  });

  test('a tree whose every member goes at its signal: the end reads each table twice and resolves', async (t) => {
    const world = windowsTables(RECORDED);
    await assert.doesNotReject(endIn(t, world,872), 'the end resolves');
    assert.deepStrictEqual([callsTo(world, 'powershell').length, callsTo(world, 'bash').length], [2, 2], 'one read to find the tree, one to find it gone');
  });

  test('a root not in the Windows table is a tree already gone: the end resolves and signals nothing', async (t) => {
    const world = windowsTables([{ pid: 100, ppid: 4, created: at('03:00:00.0000000') }]);
    await assert.doesNotReject(endIn(t, world,4242), 'the end resolves');
    assert.deepStrictEqual(world.signals, [], 'nothing is signalled');
  });

  test('a process a member starts between two reads is signalled after the next read, each member once, and the end resolves on a read with no member', async (t) => {
    // LIVE outlives its signal for two asks, and starts 300 meanwhile. It is this process: the poll reads a pid
    // that answers in /proc, past any seam, so a made-up pid reads as gone there; the world's kill keeps every signal from it.
    const LIVE = process.pid;
    const world = windowsTables([
      { pid: 100, ppid: 4, created: at('03:00:00.0000000') },
      { pid: LIVE, ppid: 100, created: at('03:00:01.0000000'), lingers: 2 },
    ], {
      onSignal: (pid, w) => { if (pid === LIVE) w.add({ pid: 300, ppid: LIVE, created: at('03:00:02.0000000') }); },
    });
    await assert.doesNotReject(endIn(t, world,100), 'the end resolves');
    const got = signalled(world);
    assert.deepStrictEqual([...got].sort((a, b) => a - b), [100, LIVE, 300].sort((a, b) => a - b), 'each member signalled once');
    assert.strictEqual(got.indexOf(300), 2, `the new process is signalled after the first two, got: ${got.join(', ')}`);
    assert.deepStrictEqual([callsTo(world, 'powershell').length, callsTo(world, 'bash').length], [3, 3], 'three reads of each table: the first, the one that finds 300, the one that finds no member');
  });

  test('the poll reads the state of a member that answers through the run seam the end was given', {
    skip: (IS_WINDOWS || fs.existsSync('/proc/self/stat')) && 'the state is read from /proc here, or never, on Windows',
  }, async (t) => {
    const world = windowsTables([
      { pid: 100, ppid: 4, created: at('03:00:00.0000000') },
      { pid: process.pid, ppid: 100, created: at('03:00:01.0000000'), lingers: 1 },
    ]);
    await assert.doesNotReject(endIn(t, world, 100), 'the end resolves');
    assert.deepStrictEqual(callsTo(world, 'ps')[0].args, ['-o', 'stat=', '-p', String(process.pid)], 'the state read went to the world');
  });

  test('one member\'s refused signal: every other member gets its own, and the end rejects naming the refused pid', async (t) => {
    const world = windowsTables([
      { pid: 100, ppid: 4, created: at('03:00:00.0000000') },
      { pid: 200, ppid: 100, created: at('03:00:01.0000000'), refuse: 'EPERM' },
      { pid: 300, ppid: 100, created: at('03:00:02.0000000') },
    ]);
    await assert.rejects(endIn(t, world,100), { message: 'could not signal 200 (kill EPERM)' }, 'the reject line');
    assert.deepStrictEqual([...signalled(world)].sort((a, b) => a - b), [100, 200, 300], 'each member was signalled');
  });

  test('a member whose zero signal another user\'s process answers (EPERM) reads as gone at the poll\'s first ask', async (t) => {
    const world = windowsTables([
      { pid: 100, ppid: 4, created: at('03:00:00.0000000') },
      { pid: 200, ppid: 100, created: at('03:00:01.0000000'), ghost: 'EPERM' },
    ]);
    await assert.doesNotReject(endIn(t, world, 100), 'the end resolves');
    assert.deepStrictEqual(world.asked.filter((pid) => pid === 200), [200], 'asked once, never waited on');
  });

  test('a member that ended while its parent never collects it reads as gone at the poll\'s first ask', { skip: IS_WINDOWS && 'Windows has no ended process left for its parent to collect' }, async (t) => {
    const parent = startNeverCollects();
    try {
      const zombie = await childOf(t, parent);
      await t.waitFor(() => assert.ok(ended(zombie, spawnSync), `${zombie} ended uncollected`), { timeout: SPAWN_TIMEOUT });
      // The world answers its zero signal forever, as the real one does; only its state reads it gone.
      const world = windowsTables([
        { pid: 100, ppid: 4, created: at('03:00:00.0000000') },
        { pid: zombie, ppid: 100, created: at('03:00:01.0000000'), ghost: true },
      ]);
      await assert.doesNotReject(endIn(t, world, 100), 'the end resolves');
      assert.deepStrictEqual(world.asked.filter((pid) => pid === zombie), [zombie], 'asked once, never waited on');
    } finally {
      await parent.end('SIGKILL');
    }
  });

  for (const [how, answer, code] of [['cannot start', null, 'ENOENT'], ['runs to its timeout', 'hang', 'ETIMEDOUT']]) {
    test(`a PowerShell that ${how} rejects the end, naming why, and signals nothing`, async (t) => {
      const world = windowsTables([{ pid: 100, ppid: 4, created: at('03:00:00.0000000') }], { answers: { powershell: answer } });
      await assert.rejects(endIn(t, world,100), (err) => {
        const cause = `spawnSync ${callsTo(world, 'powershell')[0].file} ${code}`;
        assert.strictEqual(err.message, `tree.js: powershell could not run (${cause})`, 'the reject line carries the start error');
        return true;
      });
      assert.deepStrictEqual(world.signals, [], 'nothing is signalled');
    });
  }

  test('a ps that exits nonzero with three stderr lines rejects the end on one line with its code and the first of them, and signals nothing', async (t) => {
    const stderr = 'ps: cannot read the process table\n  at /proc/1530/stat\nps: giving up\n';
    const world = windowsTables([{ pid: 100, ppid: 4, created: at('03:00:00.0000000') }],
      { answers: { ps: { status: 1, stderr } } });
    await assert.rejects(endIn(t, world,100), { message: 'tree.js: ps exited 1: ps: cannot read the process table' }, 'the one reject line');
    assert.deepStrictEqual(world.signals, [], 'nothing is signalled');
  });

  const BAD_ROW = '     1530       -    1530       7612  ?         197108 02:51:03 /usr/bin/bash';
  for (const [what, program, answers, holds] of [
    ['a PowerShell error in place of the JSON', 'powershell', { powershell: { status: 0, stdout: 'Get-CimInstance : Access denied\r\n' } }, null],
    ['one process as a JSON object, not an array', 'powershell', { powershell: { status: 0, stdout: '{"pid":100,"ppid":4,"created":"2026-11-15T03:00:00.0000000Z"}\r\n' } }, null],
    ['a ps row whose PPID is no number', 'ps', { ps: { status: 0, stdout: `${[PS_HEADER, BAD_ROW].join('\n')}\n` } }, BAD_ROW.trim()],
  ]) {
    test(`${what}: the end rejects with ${program}'s unreadable-table line and signals nothing`, async (t) => {
      const world = windowsTables([{ pid: 100, ppid: 4, created: at('03:00:00.0000000') }], { answers });
      const prefix = `tree.js: ${program} printed a table it cannot read: `;
      await assert.rejects(endIn(t, world,100), (err) => {
        assert.ok(err.message.startsWith(prefix), `the reject line starts ${JSON.stringify(prefix)}, got: ${err.message}`);
        if (holds) assert.ok(err.message.includes(holds), `the line names the row, got: ${err.message}`);
        return true;
      });
      assert.deepStrictEqual(world.signals, [], 'nothing is signalled');
    });
  }

  test('with no SystemRoot the end rejects with the line that names it and starts no program', async (t) => {
    const world = windowsTables([{ pid: 100, ppid: 4, created: at('03:00:00.0000000') }]);
    const restore = savedEnv(['SystemRoot']);
    delete process.env.SystemRoot;
    try {
      await assert.rejects(endIn(t, world,100, {}), { message: 'tree.js: SystemRoot is not set, so powershell cannot be found' }, 'the reject names SystemRoot');
    } finally {
      restore();
    }
    assert.deepStrictEqual(world.calls, [], 'no program was started');
    assert.deepStrictEqual(world.signals, [], 'nothing is signalled');
  });

  test('PowerShell runs from System32 under SystemRoot whatever PATH holds, ps through bash, each read bounded at 60 seconds', async (t) => {
    const shadow = mkTmp('tree-path-');
    fs.writeFileSync(path.join(shadow, 'powershell.exe'), '');
    const world = windowsTables([{ pid: 100, ppid: 4, created: at('03:00:00.0000000') }]);
    await underEnv({ PATH: pathWith(shadow) }, () => endIn(t, world,100));
    for (const call of callsTo(world, 'powershell')) {
      assert.ok(samePath(call.file, POWERSHELL, 'win32'), `the program is ${POWERSHELL}, got: ${call.file}`);
      assert.deepStrictEqual(call.args.slice(0, 5), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand'], 'no profile, no prompt, no policy, then the encoded script');
      assert.strictEqual(call.args.length, 6, `the encoded script is the last argument, got: ${JSON.stringify(call.args)}`);
      const script = Buffer.from(call.args[5], 'base64').toString('utf16le');
      assert.ok(script.includes('Win32_Process'), `the script reads as UTF-16LE and asks Win32_Process, got: ${JSON.stringify(script)}`);
    }
    for (const call of callsTo(world, 'bash')) {
      assert.deepStrictEqual(call.args, ['--noprofile', '--norc', '-c', '/usr/bin/ps -el'], 'Git Bash\'s own ps, no rc files');
    }
    const unbounded = world.calls.filter((c) => c.options.timeout !== 60000);
    assert.deepStrictEqual(unbounded, [], 'every read runs under a 60000 ms timeout');
  });
});

describe('tree: endTreeOf on this machine', () => {
  test('endTreeOf of a live process: it is gone and the end resolves', async (t) => {
    // No start() watchdog: it would end the child at the `SPAWN_TIMEOUT` the `t.waitFor` below waits on.
    const child = spawn(process.execPath, ['-e', STAYS], { detached: true, stdio: 'ignore' });
    try {
      assert.ok(alive(child.pid), 'the process is alive before the end');
      await endTreeOf(child.pid);
      await t.waitFor(() => assert.ok(!alive(child.pid), `the process ${child.pid} is gone`), { timeout: SPAWN_TIMEOUT });
    } finally {
      endTree(child.pid, 'SIGKILL');
    }
  });
});
