// The stdout guard of workkit-core: under Node's runner (NODE_TEST_CONTEXT set), a child
// that would be handed the process's stdout is handed its stderr, so nothing but Node's
// own frames reaches the pipe the runner reads a suite's results from.

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, run, SPAWN_DEADLINE,
} = require('./lib/harness');
const { spawnSync, IS_WINDOWS } = require('./lib/platform');
const { aloneEnv } = require('./lib/alone-env');
const { RUNNER, HARNESS, mkWorld } = require('./lib/runner-world');

const GUARD = path.join(path.dirname(HARNESS), 'stdout-guard.js');
// The module's name apart from the import shape, so the run-home check reads no import in this file.
const CP = 'child_process';

// The env of a suite process Node's runner started, and of a plain `node file.js`.
const underRunner = () => aloneEnv({ NODE_TEST_CONTEXT: 'child-v8' });
const plain = () => aloneEnv();

// A child that prints its one argument on its stdout.
const KID = 'console.log(process.argv[2]);\n';

// A driver's first lines: the door first, then Node's own module object.
const PRELUDE = [
  `require(${JSON.stringify(HARNESS)});`,
  `const cp = require('node:${CP}');`,
  "const fs = require('fs');",
  "const path = require('path');",
  'const NODE = process.execPath;',
  "const KID = path.join(__dirname, 'kid.js');",
  "const exitOf = (child) => new Promise((done) => child.on('exit', done));",
  "const report = (value) => fs.writeFileSync(path.join(__dirname, 'report.json'), JSON.stringify(value));",
  '',
].join('\n');

/**
 * Run a driver under node in a scratch folder holding `kid.js` and `files`.
 * @param {object} files - each name's text; `entry` names the one node runs
 * @param {{ env?: object, input?: string, entry?: string }} [opts]
 * @returns {{ dir: string, status: ?number, stdout: string, stderr: string, output: string }}
 */
const drive = (files, { env = underRunner(), input, entry = 'driver.js' } = {}) => {
  const dir = mkTmp('stdout-guard-');
  for (const [name, text] of Object.entries({ 'kid.js': KID, ...files })) fs.writeFileSync(path.join(dir, name), text);
  return { dir, ...run(process.execPath, [path.join(dir, entry)], { cwd: dir, env, input }) };
};

const reportOf = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'report.json'), 'utf8'));

/** Each line is on the driver's stderr and none on its stdout. */
const onStderrOnly = (res, lines) => {
  for (const line of lines) {
    assert.ok(res.stderr.includes(line), `${line} on stderr; output: ${res.output}`);
    assert.ok(!res.stdout.includes(line), `${line} kept off stdout`);
  }
};

// A child that exits 0 when its fd 1 and fd 2 are one file, 3 when they differ.
const SAME_FD = [
  "const fs = require('fs');",
  'const out = fs.fstatSync(1);',
  'const err = fs.fstatSync(2);',
  'process.exitCode = out.dev === err.dev && out.ino === err.ino ? 0 : 3;',
  '',
].join('\n');
const SAME_FD_SKIP = IS_WINDOWS && 'Windows reports every pipe as one file, so the comparison cannot fail there';

/** The last few kilobytes of a file, where a run's totals line sits. */
const tailOf = (file) => {
  const size = fs.statSync(file).size;
  const buf = Buffer.alloc(Math.min(size, 4096));
  const fd = fs.openSync(file, 'r');
  fs.readSync(fd, buf, 0, buf.length, size - buf.length);
  fs.closeSync(fd);
  return buf.toString('utf8');
};

// The child's writing time: the shortest that broke the report every time without the guard.
const WRITER_MS = 300;

// The probe of the issue: a child writing on the inherited stdout while 3,000 cases report.
const PROBE = String.raw`const { spawn } = require('node:${CP}');
const assert = require('node:assert/strict');
const { test, before, after } = require(${JSON.stringify(HARNESS)});
let c;
before(() => {
  c = spawn(process.execPath, ['-e', "const s='w'.repeat(9000)+'\\n'; const t=setInterval(()=>{for(let k=0;k<20;k++)process.stdout.write(s)},1); setTimeout(()=>{clearInterval(t)},${WRITER_MS})"], { stdio: 'inherit' });
});
after(() => new Promise((r) => (c.exitCode !== null ? r() : c.on('exit', r))));
for (let i = 0; i < 3000; i++) {
  test('case ' + i + ' ' + 'n'.repeat(200), async () => {
    if (i % 7 === 0) process.stdout.write('log ' + i + ' ' + 'm'.repeat(3000) + '\n');
    await new Promise((r) => setImmediate(r));
    assert.strictEqual(i, i);
  });
}
`;

describe('stdout guard: a suite under the runner', () => {
  test('the probe, a child writing on the inherited stdout while 3,000 cases report, passes them all', () => {
    const dir = mkTmp('stdout-guard-probe-');
    fs.writeFileSync(path.join(dir, 'race.test.js'), PROBE);
    // The run prints tens of megabytes of the child's lines: they go to a file, and only its tail is read.
    const log = path.join(mkTmp('stdout-guard-log-'), 'run.log');
    const fd = fs.openSync(log, 'w');
    const res = spawnSync(process.execPath, [RUNNER], {
      cwd: dir, env: plain(), stdio: ['ignore', fd, fd], timeout: SPAWN_DEADLINE,
    });
    fs.closeSync(fd);
    const tail = tailOf(log);
    assert.strictEqual(res.status, 0, `the run's end: ${tail}`);
    assert.ok(tail.includes('3000 passed, 0 failed'));
  });

  test('a CommonJS suite that takes spawnSync before the door hands an inheriting child its stderr in slot 1', { skip: SAME_FD_SKIP }, () => {
    const w = mkWorld();
    w.write({
      'same-fd.js': SAME_FD,
      'early.test.js': [
        `const { spawnSync } = require('node:${CP}');`,
        "const path = require('path');",
        "const assert = require('node:assert/strict');",
        `const { test } = require(${JSON.stringify(HARNESS)});`,
        "test('one file at fd 1 and fd 2', () => {",
        "  const r = spawnSync(process.execPath, [path.join(__dirname, 'same-fd.js')], { stdio: 'inherit' });",
        '  assert.strictEqual(r.status, 0);',
        '});',
        '',
      ].join('\n'),
    });
    const { code, output } = w.run();
    assert.strictEqual(code, 0, output);
    assert.ok(output.includes('1 passed, 0 failed'));
  });

  test('a suite that never loads the door is guarded the same way', { skip: SAME_FD_SKIP }, () => {
    const w = mkWorld();
    w.write({
      'same-fd.js': SAME_FD,
      'doorless.test.js': [
        `const { spawnSync } = require('node:${CP}');`,
        "const path = require('path');",
        "const { test } = require('node:test');",
        "const assert = require('node:assert');",
        "test('one file at fd 1 and fd 2', () => {",
        "  const r = spawnSync(process.execPath, [path.join(__dirname, 'same-fd.js')], { stdio: 'inherit' });",
        '  assert.strictEqual(r.status, 0);',
        '});',
        '',
      ].join('\n'),
    });
    const { code, output } = w.run();
    assert.strictEqual(code, 0, output);
    assert.ok(output.includes('1 passed, 0 failed'));
  });
});

describe('stdout guard: a process that loads the door', () => {
  test('a spawnSync child given stdio inherit exits 0, its line on stderr and not on stdout', () => {
    const res = drive({
      'driver.js': `${PRELUDE}process.exitCode = cp.spawnSync(NODE, [KID, 'spawn-sync-line'], { stdio: 'inherit' }).status;\n`,
    });
    assert.strictEqual(res.status, 0, res.output);
    onStderrOnly(res, ['spawn-sync-line']);
  });

  test('spawn, execSync and execFileSync given stdio inherit, and fork given none, hand their child stderr', () => {
    const res = drive({
      'driver.js': `${PRELUDE}(async () => {
  const codes = [await exitOf(cp.spawn(NODE, [KID, 'spawn-line'], { stdio: 'inherit' }))];
  cp.execSync(JSON.stringify(NODE) + ' ' + JSON.stringify(KID) + ' exec-sync-line', { stdio: 'inherit' });
  cp.execFileSync(NODE, [KID, 'exec-file-sync-line'], { stdio: 'inherit' });
  codes.push(await exitOf(cp.fork(KID, ['fork-line'])));
  process.exitCode = codes.every((code) => code === 0) ? 0 : 1;
})();
`,
    });
    assert.strictEqual(res.status, 0, res.output);
    onStderrOnly(res, ['spawn-line', 'exec-sync-line', 'exec-file-sync-line', 'fork-line']);
  });

  test("a stdio array whose slot 1 is 'inherit', 1 or process.stdout hands the child stderr", () => {
    const res = drive({
      'driver.js': `${PRELUDE}const codes = [
  cp.spawnSync(NODE, [KID, 'slot-inherit-line'], { stdio: ['ignore', 'inherit', 'inherit'] }).status,
  cp.spawnSync(NODE, [KID, 'slot-one-line'], { stdio: ['ignore', 1, 'inherit'] }).status,
  cp.spawnSync(NODE, [KID, 'slot-stream-line'], { stdio: ['ignore', process.stdout, 'inherit'] }).status,
];
process.exitCode = codes.every((code) => code === 0) ? 0 : 1;
`,
    });
    assert.strictEqual(res.status, 0, res.output);
    onStderrOnly(res, ['slot-inherit-line', 'slot-one-line', 'slot-stream-line']);
  });

  test('spawnSync(file, { stdio: inherit }) with no arguments array is guarded too', () => {
    // The child is a bare node, which runs the program on the stdin it inherits.
    const res = drive({
      'driver.js': `${PRELUDE}process.exitCode = cp.spawnSync(NODE, { stdio: 'inherit' }).status;\n`,
    }, { input: "console.log('no-args-line');\n" });
    assert.strictEqual(res.status, 0, res.output);
    onStderrOnly(res, ['no-args-line']);
  });

  test('a forked child still sends a message the parent receives over IPC', () => {
    const res = drive({
      'ping.js': "process.send('ping-from-fork');\n",
      'driver.js': `${PRELUDE}const child = cp.fork(path.join(__dirname, 'ping.js'));
let heard = null;
child.on('message', (message) => { heard = message; });
child.on('close', (code) => { report({ code, heard }); });
`,
    });
    assert.strictEqual(res.status, 0, res.output);
    assert.deepStrictEqual(reportOf(res.dir), { code: 0, heard: 'ping-from-fork' });
  });

  test("a child given a pipe, a file's descriptor in slot 1, or fork's silent pipe writes where the caller asked", () => {
    const res = drive({
      'driver.js': `${PRELUDE}const piped = cp.spawnSync(NODE, [KID, 'pipe-line'], { stdio: 'pipe', encoding: 'utf8' }).stdout;
const FILE = path.join(__dirname, 'out.txt');
const fd = fs.openSync(FILE, 'w');
cp.spawnSync(NODE, [KID, 'file-line'], { stdio: ['ignore', fd, 'inherit'] });
fs.closeSync(fd);
const silent = cp.fork(KID, ['silent-line'], { silent: true });
let heard = '';
silent.stdout.on('data', (chunk) => { heard += chunk; });
silent.on('close', () => { report({ piped, filed: fs.readFileSync(FILE, 'utf8'), heard }); });
`,
    });
    assert.strictEqual(res.status, 0, res.output);
    assert.deepStrictEqual(reportOf(res.dir), { piped: 'pipe-line\n', filed: 'file-line\n', heard: 'silent-line\n' });
  });

  test("the caller's options object and its stdio array read the same after the call", () => {
    const res = drive({
      'driver.js': `${PRELUDE}const whole = { stdio: 'inherit' };
const slots = ['ignore', 1, 'inherit'];
const array = { stdio: slots };
const forked = {};
cp.spawnSync(NODE, [KID, 'whole'], whole);
exitOf(cp.spawn(NODE, [KID, 'array'], array)).then(() => exitOf(cp.fork(KID, ['forked'], forked))).then(() => {
  report({ whole, sameArray: array.stdio === slots, slots, forked });
});
`,
    });
    assert.strictEqual(res.status, 0, res.output);
    assert.deepStrictEqual(reportOf(res.dir), {
      whole: { stdio: 'inherit' }, sameArray: true, slots: ['ignore', 1, 'inherit'], forked: {},
    });
  });

  test('an ES module importing { spawnSync } from node:child_process gets the guarded call', () => {
    const res = drive({
      'driver.mjs': [
        `import ${JSON.stringify(pathToFileURL(HARNESS).href)};`,
        `import { spawnSync } from 'node:${CP}';`,
        "import path from 'node:path';",
        "const KID = path.join(import.meta.dirname, 'kid.js');",
        "process.exitCode = spawnSync(process.execPath, [KID, 'esm-line'], { stdio: 'inherit' }).status;",
        '',
      ].join('\n'),
    }, { entry: 'driver.mjs' });
    assert.strictEqual(res.status, 0, res.output);
    onStderrOnly(res, ['esm-line']);
  });

  test("the process's own console.log stays on its stdout", () => {
    const res = drive({ 'driver.js': `${PRELUDE}console.log('own-line');\n` });
    assert.strictEqual(res.status, 0, res.output);
    assert.ok(res.stdout.includes('own-line'));
    assert.ok(!res.stderr.includes('own-line'));
  });

  test('without NODE_TEST_CONTEXT an inheriting child and the console.log both land on stdout', () => {
    const res = drive({
      'driver.js': `${PRELUDE}console.log('plain-own-line');
process.exitCode = cp.spawnSync(NODE, [KID, 'plain-child-line'], { stdio: 'inherit' }).status;
`,
    }, { env: plain() });
    assert.strictEqual(res.status, 0, res.output);
    for (const line of ['plain-own-line', 'plain-child-line']) {
      assert.ok(res.stdout.includes(line), `${line} on stdout; output: ${res.output}`);
      assert.ok(!res.stderr.includes(line), `${line} kept off stderr`);
    }
  });
});

describe('stdout guard: guardedStdio', () => {
  test("turns 'inherit' into ['inherit', 2, 'inherit'], gives 2 for 1 or process.stdout, and leaves every other slot", (t) => {
    // Loaded here, so a missing guard fails this case alone.
    const { guardedStdio } = require(GUARD);
    assert.deepStrictEqual(guardedStdio('inherit'), ['inherit', 2, 'inherit']);
    const fd = fs.openSync(path.join(mkTmp('stdout-guard-fd-'), 'out.txt'), 'w');
    t.after(() => fs.closeSync(fd));
    const given = guardedStdio(['pipe', 1, 'ignore', fd, process.stdout, process.stderr]);
    assert.strictEqual(given.length, 6);
    assert.deepStrictEqual(given.slice(0, 5), ['pipe', 2, 'ignore', fd, 2]);
    assert.strictEqual(given[5], process.stderr);
  });
});
