// Tests for workflow/lib/command-log.js, the command log: the plain text a log
// keeps and the names it is kept under, in this process; the logger around a
// small Node program that plays the command, in a node of its own; the entry's
// hand-off for the edges a real command shows; a secret step's two stdio, and a
// terminal step on a pipe and at a terminal.
// The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, run, SPAWN_DEADLINE,
} = require('../../lib/harness');
const {
  SYSTEM_PATH, nodeHomeEnv, jsPath, samePath, skipWithoutCaughtSignal, RUN_JS,
} = require('../../lib/platform');
const { atTerminal, NO_TERMINAL } = require('../../lib/terminal');
const { recordArgvJs, readArgv } = require('../../lib/argv-log');
const {
  WORKFLOW_DIR, CLI, mkWorld, mkRepo, runCli, inNode, startInNode,
} = require('./helpers');

const COMMAND_LOG = path.join(WORKFLOW_DIR, 'lib', 'command-log.js');
const { logName, plainLog, terminalDevice } = require(COMMAND_LOG);

const linesOf = (text) => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));
const readOr = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
const machineLog = (world, name) => path.join(world.workflowHome, 'logs', name);

/** Every file under <roots> whose name holds `.log`, for the cases where none may be written. */
const logsUnder = (...roots) => roots.filter((root) => fs.existsSync(root)).flatMap((root) => fs.readdirSync(root, { recursive: true })
  .map(String).filter((p) => !p.startsWith('.git') && /\.log\b/.test(p)).map((p) => path.join(root, p)));

/** A git repo that ignores `.workkit/`, so its log folder is `.workkit/logs/`, holding <files> too. */
const logRepo = (files = {}) => {
  const repo = mkRepo();
  for (const [rel, body] of Object.entries({ '.gitignore': '.workkit/*\n', ...files })) {
    fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
    fs.writeFileSync(path.join(repo, rel), body);
  }
  return repo;
};

/**
 * The program a log is kept around: it records its arguments and the variables
 * the logger hands it, prints a line on each stream, holds until its go file is
 * there (made at once unless `held`), then prints a rewritten colored line and
 * a second error line and ends with <code>.
 */
const playProgram = (code, { held = false } = {}) => {
  const dir = mkTmp('wk-log-play-');
  const file = path.join(dir, 'play.js');
  const go = path.join(dir, 'go');
  const ran = path.join(dir, 'ran');
  const seen = path.join(dir, 'seen.json');
  if (!held) fs.writeFileSync(go, '');
  fs.writeFileSync(file, [
    "const fs = require('fs');",
    recordArgvJs(jsPath(ran)),
    'const logged = process.env.WK_COMMAND_LOGGED;',
    `fs.writeFileSync(${jsPath(seen)}, JSON.stringify({`,
    '  logged: logged ?? null, there: Boolean(logged) && fs.existsSync(logged),',
    '  terminal: process.env.WK_COMMAND_TERMINAL ?? null, color: process.env.WORKKIT_COLOR ?? null,',
    '}));',
    "process.stdout.write('out 1\\n');",
    "process.stderr.write('err 1\\n');",
    'const finish = () => {',
    "  process.stdout.write('step\\rout 2 \\u001b[0;32mok\\u001b[0m\\n');",
    "  process.stderr.write('err 2\\n');",
    `  process.exitCode = ${code};`,
    '};',
    `const wait = () => (fs.existsSync(${jsPath(go)}) ? finish() : setTimeout(wait, 20));`,
    'wait();',
  ].join('\n'));
  return {
    file,
    go,
    runs: () => readArgv(ran),
    seen: () => JSON.parse(fs.readFileSync(seen, 'utf8')),
  };
};

// What playProgram prints, as each stream carries it and as its log keeps it.
const PLAY_OUT = 'out 1\nstep\rout 2 \u001b[0;32mok\u001b[0m\n';
const PLAY_ERR = 'err 1\nerr 2\n';
const PLAY_LOGGED = ['err 1', 'err 2', 'out 1', 'out 2 ok'];

/**
 * runLogged(kit, name, argv) of a kit whose entry is <program>, in a node of its
 * own; no dispatch is handed, since each such call is logged and never runs unlogged.
 */
const logged = (program, name, argv) => ({
  file: 'lib/command-log.js', fn: 'runLogged', args: [name, argv], kit: { files: { entry: program.file } },
});

/** <log>'s body, its lines sorted (two pipes interleave freely), and its closing line. */
const logParts = (log) => {
  const lines = linesOf(log);
  return { body: lines.slice(0, -1).sort(), closing: lines[lines.length - 1] };
};

describe('command-log.js: plainLog, what a terminal leaves', () => {
  test('a rewritten line keeps its last text, color and title codes go, a line of spaces is empty, every line ends in a newline', () => {
    const PAIRS = [
      ['frame 1\rframe 2\rlast text\n', 'last text\n'],
      ['50%\rdone\r\n', 'done\n'],
      ['working\r                    \r\n', '\n'],
      ['\u001b[1m\u001b[0;32m✓\u001b[0m ok: linked\n', '✓ ok: linked\n'],
      ['\u001b[?25lcursor hidden\u001b[?25h\n', 'cursor hidden\n'],
      ['\u001b]0;workkit setup\u0007setup\n', 'setup\n'],
      ['\u001b]2;a title\u001b\\after it\n', 'after it\n'],
      ['\u001b[0m   \n', '\n'],
      ['   \n \t \n', '\n\n'],
      ['one\ntwo', 'one\ntwo\n'],
      ['', ''],
    ];
    for (const [raw, plain] of PAIRS) assert.strictEqual(plainLog(raw), plain, JSON.stringify(raw));
  });
});

describe('command-log.js: which commands are logged, under which name', () => {
  test('the machine commands, proof red and each ship verb but watch have a name; the rest none', () => {
    const NAMED = [
      [['setup'], 'setup'], [['update', '--auto'], 'update'], [['doctor'], 'doctor'], [['publish'], 'publish'],
      [['proof', 'red', 'src/x.js', '--', 'true'], 'proof red'], [['ship', 'cut', '1.2.3'], 'ship cut'], [['ship', 'items'], 'ship items'],
    ];
    for (const [argv, name] of NAMED) assert.strictEqual(logName(argv), name, `[${argv.join(' ')}]`);
    for (const argv of [['ship', 'watch', 'abc123'], ['brief'], ['help'], ['proof'], ['note', 'a']]) {
      assert.ok(!logName(argv), `[${argv.join(' ')}] is not logged`);
    }
  });

  test('the terminal device is CONOUT$ on Windows and /dev/tty elsewhere', () => {
    assert.strictEqual(terminalDevice('win32'), 'CONOUT$');
    assert.strictEqual(terminalDevice('darwin'), '/dev/tty');
    assert.strictEqual(terminalDevice('linux'), '/dev/tty');
  });
});

describe('command-log.js: runLogged around a program', () => {
  test('both streams arrive as they come, each in order; the log holds their plain text and the closing line; the exit is the child\'s', async (t) => {
    const world = mkWorld();
    const program = playProgram(3, { held: true });
    const call = startInNode(world, logged(program, 'doctor', ['doctor', '--x']));
    try {
      await t.waitFor(() => assert.deepStrictEqual({ stdout: call.stdout(), stderr: call.stderr() }, { stdout: 'out 1\n', stderr: 'err 1\n' }, `the first lines arrived while the program held, got: ${JSON.stringify(call.output())}`), { timeout: SPAWN_DEADLINE });
      fs.writeFileSync(program.go, '');
      const end = await call.done;
      assert.strictEqual(end.status, 3, `the program's code, got: ${call.output()}`);
    } finally {
      fs.writeFileSync(program.go, '');
      await call.end('SIGKILL');
    }
    assert.strictEqual(call.stdout(), PLAY_OUT, 'stdout as the program wrote it');
    assert.strictEqual(call.stderr(), PLAY_ERR, 'stderr as the program wrote it');
    assert.deepStrictEqual(program.runs(), [['doctor', '--x']], 'the program ran once, with the command\'s arguments');
    assert.deepStrictEqual(logParts(readOr(machineLog(world, 'doctor.log')) || ''), { body: PLAY_LOGGED, closing: 'workkit doctor: exit 3' });
  });

  test('the program sees WK_COMMAND_LOGGED naming the raw log, there while it runs and gone after; a pipe hands it no terminal and no color', () => {
    const world = mkWorld();
    const program = playProgram(0);
    const res = inNode(world, logged(program, 'doctor', ['doctor']));
    assert.strictEqual(res.code, 0, `exit 0, got: ${res.said}`);
    const seen = program.seen();
    assert.strictEqual(typeof seen.logged === 'string' && seen.there, true, `a raw log path that is there, got: ${JSON.stringify(seen)}`);
    assert.strictEqual(fs.existsSync(seen.logged), false, 'the raw log is removed once the log is written');
    assert.strictEqual(seen.terminal, null, 'no WK_COMMAND_TERMINAL off a terminal');
    assert.strictEqual(seen.color, null, 'no WORKKIT_COLOR off a terminal');
  });

  test('a stale WK_COMMAND_TERMINAL in the caller\'s env does not reach the program: the logger\'s stderr is no terminal', () => {
    const world = mkWorld();
    const stale = path.join(mkTmp('wk-log-stale-'), 'tty');
    fs.writeFileSync(stale, '');
    const program = playProgram(0);
    const res = inNode(world, { ...logged(program, 'doctor', ['doctor']), env: { WK_COMMAND_TERMINAL: stale } });
    assert.strictEqual(res.code, 0, `exit 0, got: ${res.said}`);
    assert.strictEqual(program.seen().terminal, null, 'the program sees no terminal device');
    assert.strictEqual(fs.readFileSync(stale, 'utf8'), '', 'and nothing was drawn on the stale one');
  });

  test('a machine command logs under the user folder, a repo command in the repo\'s log folder by its dashed name', () => {
    const world = mkWorld();
    const repo = logRepo();
    const program = playProgram(0);
    const machine = inNode(world, { ...logged(program, 'update', ['update']), cwd: repo });
    assert.strictEqual(machine.code, 0, `update exits 0, got: ${machine.said}`);
    assert.strictEqual(logParts(readOr(machineLog(world, 'update.log')) || '').closing, 'workkit update: exit 0', 'update.log in the user folder');
    const inRepo = inNode(world, { ...logged(program, 'ship plan', ['ship', 'plan']), cwd: repo });
    assert.strictEqual(inRepo.code, 0, `ship plan exits 0, got: ${inRepo.said}`);
    assert.deepStrictEqual(logParts(readOr(path.join(repo, '.workkit', 'logs', 'ship-plan.log')) || ''), { body: PLAY_LOGGED, closing: 'workkit ship plan: exit 0' });
    assert.deepStrictEqual(logsUnder(path.join(repo, '.workkit')).map((p) => path.basename(p)), ['ship-plan.log'], 'the repo holds the repo command\'s log alone');
    assert.strictEqual(fs.existsSync(machineLog(world, 'ship-plan.log')), false, 'and the user folder none of it');
  });
});

describe('command-log.js: a signal to the logger', { skip: skipWithoutCaughtSignal() }, () => {
  // A program that says which signal reached it and ends 7 on it; INT it leaves to its default.
  const signalProgram = () => {
    const dir = mkTmp('wk-log-sig-');
    const file = path.join(dir, 'held.js');
    const got = path.join(dir, 'got');
    fs.writeFileSync(file, [
      "const fs = require('fs');",
      "for (const sig of ['SIGTERM', 'SIGHUP']) {",
      `  process.on(sig, () => { fs.writeFileSync(${jsPath(got)}, sig); fs.writeSync(1, \`got \${sig}\\n\`); process.exit(7); });`,
      '}',
      "process.stdout.write('ready\\n');",
      'setInterval(() => {}, 1000);',
    ].join('\n'));
    return { file, got: () => readOr(got) };
  };

  for (const [signal, code] of [['SIGTERM', 143], ['SIGHUP', 129]]) {
    test(`${signal}: the program gets it, the log is written, and the logger exits ${code}`, async (t) => {
      const world = mkWorld();
      const program = signalProgram();
      const call = startInNode(world, logged(program, 'doctor', ['doctor']));
      let end;
      try {
        await t.waitFor(() => assert.ok(call.stdout().includes('ready\n'), `the program started, got: ${call.output()}`), { timeout: SPAWN_DEADLINE });
        process.kill(call.pid, signal);
        end = await call.done;
      } finally {
        await call.end('SIGKILL');
      }
      assert.strictEqual(end.status, code, `exit ${code}, got: ${call.output()}`);
      assert.strictEqual(program.got(), signal, 'the program got the same signal');
      const { body, closing } = logParts(readOr(machineLog(world, 'doctor.log')) || '');
      assert.deepStrictEqual(body, [`got ${signal}`, 'ready'], 'the log holds the program\'s lines');
      assert.strictEqual(closing, 'workkit doctor: exit 7', 'and its closing line, the program\'s own 7');
    });
  }

  test('SIGINT to the whole group: the program ends, the logger stays to write the log, and exits 130', async (t) => {
    const world = mkWorld();
    const program = signalProgram();
    const call = startInNode(world, { ...logged(program, 'doctor', ['doctor']), detached: true });
    let end;
    try {
      await t.waitFor(() => assert.ok(call.stdout().includes('ready\n'), `the program started, got: ${call.output()}`), { timeout: SPAWN_DEADLINE });
      process.kill(-call.pid, 'SIGINT');
      end = await call.done;
    } finally {
      await call.end('SIGKILL');
    }
    assert.strictEqual(end.status, 130, `exit 130, got: ${call.output()}`);
    assert.deepStrictEqual(logParts(readOr(machineLog(world, 'doctor.log')) || ''), { body: ['ready'], closing: 'workkit doctor: exit 130' });
  });
});

describe('workkit: the entry\'s hand-off to the log', () => {
  const ITEMS_REFUSAL = 'ship-items: unknown argument: --nope (usage: workkit ship items [--repo owner/name])';

  test('a logged command under a logged command is not logged again', () => {
    const world = mkWorld();
    const repo = logRepo();
    const log = path.join(repo, '.workkit', 'logs', 'ship-items.log');
    const first = runCli(world, ['ship', 'items', '--nope'], { cwd: repo });
    assert.strictEqual(first.code, 2, `the script's code, got: ${first.said}`);
    assert.strictEqual(readOr(log), `${ITEMS_REFUSAL}\nworkkit ship items: exit 2\n`, 'a plain run is logged');
    fs.rmSync(log);
    const inner = runCli(world, ['ship', 'items', '--nope'], { cwd: repo, env: { WK_COMMAND_LOGGED: path.join(world.root, 'outer-raw.log') } });
    assert.strictEqual(inner.code, 2, `the script's code, got: ${inner.said}`);
    assert.strictEqual(inner.err, `${ITEMS_REFUSAL}\n`, 'the script\'s line alone');
    assert.strictEqual(fs.existsSync(log), false, 'and no second log');
  });

  test('a repo command outside a repo runs once, unlogged, with its own code', () => {
    const world = mkWorld();
    const away = mkTmp('wk-log-nogit-');
    const res = runCli(world, ['ship', 'items', '--nope'], { cwd: away });
    assert.strictEqual(res.code, 2, `the script's code, got: ${res.said}`);
    assert.strictEqual(res.err, `${ITEMS_REFUSAL}\n`, 'its line, once');
    assert.deepStrictEqual(logsUnder(away, world.workflowHome), [], 'no log anywhere');
  });

  test('a log folder that cannot be made: one line, and the command still runs once with its own code', () => {
    const world = mkWorld();
    // logs.dir is out/logs, and out is a file: the folder cannot be made.
    const repo = logRepo({
      '.gitignore': 'out\n',
      '.workkit/settings.json': `${JSON.stringify({ enabled: true, logs: { dir: 'out/logs' } })}\n`,
      out: '',
    });
    const res = runCli(world, ['ship', 'items', '--nope'], { cwd: repo });
    assert.strictEqual(res.code, 2, `the script's code, got: ${res.said}`);
    const [line, ...rest] = linesOf(res.err);
    const named = (line || '').match(/^workkit: could not write (.+), so ship items runs without its log$/);
    assert.notStrictEqual(named, null, `the one line, got: ${res.err}`);
    assert.strictEqual(samePath(named[1], path.join(repo, 'out', 'logs', 'ship-items.log'), process.platform), true, `it names the log, got: ${named[1]}`);
    assert.deepStrictEqual(rest, [ITEMS_REFUSAL], 'then the script\'s line, once');
  });
});

describe('command-log.js: secretStep', () => {
  const SKIPPED = '· token mint: skipped; this command\'s output is not on a terminal\n';
  const NOTE = 'workkit: token mint ran on the terminal and is not in this log\n';

  /**
   * secretStep(kitOf({}), 'token mint', start) in a node of its own under <vars>:
   * start records the stdio it is handed, runs a program printing a secret line
   * on each, and answers 4; the node prints what secretStep answered.
   */
  const secretRun = (vars) => {
    const dir = mkTmp('wk-log-secret-');
    const mark = path.join(dir, 'start-calls');
    const secret = path.join(dir, 'secret.js');
    const driver = path.join(dir, 'driver.js');
    fs.writeFileSync(secret, "process.stdout.write('SECRET-out\\n');\nprocess.stderr.write('SECRET-err\\n');\n");
    fs.writeFileSync(driver, [
      "const fs = require('fs');",
      `const { secretStep } = require(${jsPath(COMMAND_LOG)});`,
      `const { kitOf } = require(${jsPath(path.join(WORKFLOW_DIR, 'workkit', 'kit.js'))});`,
      `const { spawnSync } = require(${jsPath(RUN_JS)});`,
      'const start = (stdio) => {',
      `  fs.appendFileSync(${jsPath(mark)}, \`\${JSON.stringify(stdio)}\\n\`);`,
      `  const res = spawnSync(process.execPath, [${jsPath(secret)}], { stdio: ['ignore', stdio.stdout, stdio.stderr] });`,
      '  return res.status === 0 ? 4 : 99;',
      '};',
      "Promise.resolve(secretStep(kitOf({}), 'token mint', start))",
      '  .then((answer) => process.stdout.write(`answer: ${JSON.stringify(answer)}\\n`));',
    ].join('\n'));
    const res = run(process.execPath, [driver], { env: nodeHomeEnv(mkTmp('wk-log-secret-home-'), { PATH: SYSTEM_PATH, WORKKIT_COLOR: '0', ...vars }) });
    return { res, calls: () => linesOf(readOr(mark) || '').map((line) => JSON.parse(line)) };
  };

  const rawLog = () => {
    const raw = path.join(mkTmp('wk-log-raw-'), 'raw.log');
    fs.writeFileSync(raw, 'before\n');
    return raw;
  };

  test('under a logged command with a device: the program writes on the device, the log gains the note line and none of its output', () => {
    const raw = rawLog();
    const device = path.join(mkTmp('wk-log-tty-'), 'tty');
    fs.writeFileSync(device, '');
    const { res, calls } = secretRun({ WK_COMMAND_LOGGED: raw, WK_COMMAND_TERMINAL: device });
    assert.strictEqual(res.status, 0, `the driver ends clean, got: ${res.output}`);
    assert.strictEqual(res.stdout, 'answer: 4\n', 'secretStep answers the program\'s code, and nothing of it reached stdout');
    assert.strictEqual(res.stderr, '', 'nor stderr');
    assert.strictEqual(fs.readFileSync(raw, 'utf8'), `before\n${NOTE}`, 'the raw log: its own line, then the note');
    const shown = linesOf(fs.readFileSync(device, 'utf8'));
    assert.deepStrictEqual([...shown].sort(), ['SECRET-err', 'SECRET-out'], 'the device holds the program\'s stdout line and its stderr line');
    const [stdio] = calls();
    assert.deepStrictEqual({ stdout: typeof stdio.stdout, stderr: typeof stdio.stderr }, { stdout: 'number', stderr: 'number' }, `start got two descriptors, got: ${JSON.stringify(calls())}`);
  });

  // secretRun's env is nodeHomeEnv's alone, so WK_COMMAND_MARKS is unset here: nothing reads the marks.
  test('under a logged command with no WK_COMMAND_MARKS and no device, or one that does not open: the skip line, start never called, the log untouched', () => {
    const raw = rawLog();
    const closed = path.join(mkTmp('wk-log-tty-'), 'no-such-folder', 'tty');
    for (const vars of [{ WK_COMMAND_LOGGED: raw }, { WK_COMMAND_LOGGED: raw, WK_COMMAND_TERMINAL: closed }]) {
      const { res, calls } = secretRun(vars);
      const what = vars.WK_COMMAND_TERMINAL ? 'a device that does not open' : 'no device';
      assert.strictEqual(res.status, 0, `${what}: the driver ends clean, got: ${res.output}`);
      assert.strictEqual(res.stdout, `${SKIPPED}answer: null\n`, `${what}: the skip line, and secretStep answers null`);
      assert.deepStrictEqual(calls(), [], `${what}: start never called`);
      assert.strictEqual(fs.readFileSync(raw, 'utf8'), 'before\n', `${what}: the raw log untouched`);
    }
  });

  test('in an unlogged command: start gets inherit twice and the program runs as any step', () => {
    const { res, calls } = secretRun({});
    assert.strictEqual(res.status, 0, `the driver ends clean, got: ${res.output}`);
    assert.deepStrictEqual(calls(), [{ stdout: 'inherit', stderr: 'inherit' }], 'start got the inherited stdio');
    assert.strictEqual(res.stdout, 'SECRET-out\nanswer: 4\n', 'the program\'s line, then the answer');
    assert.strictEqual(res.stderr, 'SECRET-err\n', 'the program\'s error line');
  });
});

describe('command-log.js: a secret step\'s marks, with no device', () => {
  const BEGIN = '\u001b]workkit:secret:begin\u0007';
  const END = '\u001b]workkit:secret:end\u0007';

  /** A program at a scratch path running <lines> after `const fs = require('fs')`, every write fs.writeSync's, so the order is the program's. */
  const writeProgram = (lines) => {
    const file = path.join(mkTmp('wk-log-marks-'), 'program.js');
    fs.writeFileSync(file, ["const fs = require('fs');", ...lines].join('\n'));
    return { file };
  };

  // Pauses between writes, so a logger reading as the bytes come sees each part apart.
  const pacedWrites = (writes) => [
    `const writes = ${JSON.stringify(writes)};`,
    'const next = (i) => { if (i === writes.length) return; fs.writeSync(writes[i][0], writes[i][1]); setTimeout(() => next(i + 1), 50); };',
    'next(0);',
  ];

  test('secretStep under runLogged: its output reaches the caller as it comes, no mark byte does, and the log holds the note line and the lines around it alone', async (t) => {
    const world = mkWorld();
    const dir = mkTmp('wk-log-marks-');
    const go = path.join(dir, 'go');
    const seen = path.join(dir, 'marks-seen');
    const secret = path.join(dir, 'secret.js');
    fs.writeFileSync(secret, [
      "const fs = require('fs');",
      "fs.writeSync(1, 'SECRET-out\\n');",
      "fs.writeSync(2, 'SECRET-err\\n');",
      `const wait = () => (fs.existsSync(${jsPath(go)}) ? fs.writeSync(1, 'SECRET-late\\n') : setTimeout(wait, 20));`,
      'wait();',
    ].join('\n'));
    const program = writeProgram([
      `const { secretStep } = require(${jsPath(COMMAND_LOG)});`,
      `const { kitOf } = require(${jsPath(path.join(WORKFLOW_DIR, 'workkit', 'kit.js'))});`,
      `const { spawn } = require(${jsPath(RUN_JS)});`,
      `fs.writeFileSync(${jsPath(seen)}, String(process.env.WK_COMMAND_MARKS));`,
      "fs.writeSync(1, 'before out\\n');",
      "fs.writeSync(2, 'before err\\n');",
      'const start = (stdio) => new Promise((resolve) => {',
      `  spawn(process.execPath, [${jsPath(secret)}], { stdio: ['ignore', stdio.stdout, stdio.stderr] }).on('close', (code) => resolve(code === 0 ? 4 : 99));`,
      '});',
      "Promise.resolve(secretStep(kitOf({}), 'token mint', start)).then((answer) => {",
      '  fs.writeSync(1, `after out ${answer}\\n`);',
      "  fs.writeSync(2, 'after err\\n');",
      '});',
    ]);
    const call = startInNode(world, logged(program, 'doctor', ['doctor']));
    try {
      await t.waitFor(() => assert.ok(call.stdout().includes('SECRET-out\n') && call.stderr().includes('SECRET-err\n'), `the step's lines arrived while it held, got: ${JSON.stringify(call.output())}`), { timeout: SPAWN_DEADLINE });
      fs.writeFileSync(go, '');
      const end = await call.done;
      assert.strictEqual(end.status, 0, `the program's code, got: ${call.output()}`);
    } finally {
      fs.writeFileSync(go, '');
      await call.end('SIGKILL');
    }
    assert.strictEqual(readOr(seen), '1', 'the logger handed the program WK_COMMAND_MARKS=1');
    assert.strictEqual(call.stdout(), 'before out\nSECRET-out\nSECRET-late\nafter out 4\n', 'stdout: the lines around the step and the step\'s own, no mark');
    assert.strictEqual(call.stderr(), 'before err\nSECRET-err\nafter err\n', 'stderr: the same, no mark');
    const { body, closing } = logParts(readOr(machineLog(world, 'doctor.log')) || '');
    assert.strictEqual(closing, 'workkit doctor: exit 0', 'the closing line');
    assert.deepStrictEqual(body.filter((line) => !line.startsWith('workkit: token mint')), ['after err', 'after out 4', 'before err', 'before out'], 'the lines around the step');
    assert.strictEqual(body.filter((line) => line.startsWith('workkit: token mint')).length, 1, `one note line naming the step, got: ${JSON.stringify(body)}`);
    assert.strictEqual(body.some((line) => line.includes('SECRET')), false, 'and none of the step\'s output');
  });

  test('a mark written in two parts, with a pause between, is still read: nothing between the marks is logged, and no mark byte reaches the caller', () => {
    const world = mkWorld();
    const program = writeProgram(pacedWrites([
      [1, 'shown before\n'], [1, BEGIN.slice(0, 12)], [1, BEGIN.slice(12)], [1, 'hidden\n'],
      [1, END.slice(0, 15)], [1, END.slice(15)], [1, 'shown after\n'],
    ]));
    const res = inNode(world, logged(program, 'doctor', ['doctor']));
    assert.strictEqual(res.code, 0, `exit 0, got: ${JSON.stringify(res.said)}`);
    assert.strictEqual(res.out, 'shown before\nhidden\nshown after\n', 'the bytes between the marks pass on, the marks do not');
    const { body, closing } = logParts(readOr(machineLog(world, 'doctor.log')) || '');
    assert.strictEqual(closing, 'workkit doctor: exit 0', 'the closing line');
    assert.strictEqual(body.includes('shown before') && body.includes('shown after'), true, `the lines around the pair are logged, got: ${JSON.stringify(body)}`);
    assert.strictEqual(body.some((line) => line.includes('hidden') || line.includes('workkit:secret')), false, `nothing of the pair is, got: ${JSON.stringify(body)}`);
  });

  test('a stream ending outside a pair on what began like a BEGIN mark: the held bytes reach the caller and the log as plain bytes', () => {
    const world = mkWorld();
    const tail = BEGIN.slice(0, 13);
    const program = writeProgram(pacedWrites([[1, 'plain\n'], [1, tail]]));
    const res = inNode(world, logged(program, 'doctor', ['doctor']));
    assert.strictEqual(res.code, 0, `exit 0, got: ${JSON.stringify(res.said)}`);
    assert.strictEqual(res.out, `plain\n${tail}`, 'the held bytes passed on at the end');
    const log = readOr(machineLog(world, 'doctor.log')) || '';
    assert.strictEqual(log.startsWith(`plain\n${tail}`), true, `and logged after the plain line, got: ${JSON.stringify(log)}`);
  });

  test('a stream ending inside a pair on what began like an END mark: the held bytes reach the caller alone, never the log', () => {
    const world = mkWorld();
    const tail = END.slice(0, 19);
    const program = writeProgram(pacedWrites([[1, 'plain\n'], [1, BEGIN], [1, 'hidden\n'], [1, tail]]));
    const res = inNode(world, logged(program, 'doctor', ['doctor']));
    assert.strictEqual(res.code, 0, `exit 0, got: ${JSON.stringify(res.said)}`);
    assert.strictEqual(res.out, `plain\nhidden\n${tail}`, 'the pair\'s bytes and the held tail passed on, the BEGIN mark not');
    const { body, closing } = logParts(readOr(machineLog(world, 'doctor.log')) || '');
    assert.strictEqual(closing, 'workkit doctor: exit 0', 'the closing line');
    assert.strictEqual(body.includes('plain'), true, `the plain line is logged, got: ${JSON.stringify(body)}`);
    assert.strictEqual(body.some((line) => line.includes('hidden') || line.includes('workkit:secret')), false, `nothing of the pair or its tail is, got: ${JSON.stringify(body)}`);
  });
});

describe('the steps that run ship hooks, terminal steps', () => {
  test('at a terminal ship commit, push, release and end each run on the terminal, and each log holds the note line and the closing line', { skip: NO_TERMINAL }, () => {
    const world = mkWorld();
    // Each call a usage refusal, so it moves nothing whatever the repo holds.
    for (const [step, args] of [['commit', ['-m', 'x']], ['push', ['--force']], ['release', []], ['end', ['1.2']]]) {
      const repo = logRepo();
      const res = atTerminal(CLI, ['ship', step, ...args], { cwd: repo, env: world.env });
      assert.notStrictEqual(res.status, null, `ship ${step} ended, said: ${res.stdout}${res.stderr}`);
      assert.strictEqual(readOr(path.join(repo, '.workkit', 'logs', `ship-${step}.log`)), `workkit: ship ${step} ran on the terminal and is not in this log\nworkkit ship ${step}: exit ${res.status}\n`, `ship ${step}: the note line and the closing line`);
    }
  });
});

describe('workkit ship cut, a terminal step', () => {
  const cutRepo = () => logRepo({ 'CHANGELOG.md': '# Changelog\n\n## [1.2.3] - 2026-11-01\n\n### Added\n\n- A thing.\n' });

  test('away from a terminal it is logged whole: the log holds the lines the call printed, then the closing line', () => {
    const world = mkWorld();
    const repo = cutRepo();
    const call = runCli(world, ['ship', 'cut', '1.2'], { cwd: repo });
    assert.strictEqual(call.code, 2, `the script's usage code, got: ${call.said}`);
    const printed = [...linesOf(call.out), ...linesOf(call.err)].sort();
    assert.strictEqual(printed.length > 0, true, 'the script printed its usage');
    assert.deepStrictEqual(logParts(readOr(path.join(repo, '.workkit', 'logs', 'ship-cut.log')) || ''), { body: printed, closing: 'workkit ship cut: exit 2' });
  });

  test('at a terminal it runs on the terminal, and its log holds the note line and the closing line', { skip: NO_TERMINAL }, () => {
    const world = mkWorld();
    const repo = cutRepo();
    const res = atTerminal(CLI, ['ship', 'cut', '1.2'], { cwd: repo, env: world.env });
    assert.strictEqual(res.status, 2, `the script's usage code, said: ${res.stdout}${res.stderr}`);
    assert.match(res.stdout, /usage/i, `the terminal showed the script's usage, said: ${res.stdout}`);
    assert.strictEqual(readOr(path.join(repo, '.workkit', 'logs', 'ship-cut.log')), 'workkit: ship cut ran on the terminal and is not in this log\nworkkit ship cut: exit 2\n', 'the note line and the closing line');
  });

  test('at a terminal the step\'s program gets the terminal and no WK_COMMAND_MARKS: nothing reads marks there', { skip: NO_TERMINAL }, () => {
    const world = mkWorld();
    const repo = cutRepo();
    const dir = mkTmp('wk-log-exp-');
    const seen = path.join(dir, 'seen.json');
    const program = path.join(dir, 'program.js');
    fs.writeFileSync(program, [
      "const fs = require('fs');",
      `fs.writeFileSync(${jsPath(seen)}, JSON.stringify({ marks: process.env.WK_COMMAND_MARKS ?? null, tty: Boolean(process.stdout.isTTY) }));`,
    ].join('\n'));
    const caller = path.join(dir, 'caller.js');
    fs.writeFileSync(caller, [
      `const { runLogged } = require(${jsPath(COMMAND_LOG)});`,
      `const { kitOf } = require(${jsPath(path.join(WORKFLOW_DIR, 'workkit', 'kit.js'))});`,
      `const { dispatch } = require(${jsPath(path.join(WORKFLOW_DIR, 'workkit', 'main.js'))});`,
      `Promise.resolve(runLogged(kitOf({ files: { entry: ${jsPath(program)} } }), 'ship cut', ['ship', 'cut'], dispatch)).then((code) => process.exit(code));`,
    ].join('\n'));
    const res = atTerminal(caller, [], { cwd: repo, env: world.env });
    assert.strictEqual(res.status, 0, `exit 0, said: ${res.stdout}${res.stderr}`);
    assert.deepStrictEqual(JSON.parse(readOr(seen) || 'null'), { marks: null, tty: true }, 'the program ran on the terminal, with no marks variable');
    assert.strictEqual(readOr(path.join(repo, '.workkit', 'logs', 'ship-cut.log')), 'workkit: ship cut ran on the terminal and is not in this log\nworkkit ship cut: exit 0\n', 'the terminal road: the note line and the closing line');
  });
});
