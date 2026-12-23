// Tests for the saved test runs: every `npm test` npm's script shell runs, the
// root's or a narrowed one, and every `workkit prove`, leaves its whole output in
// a file of its own beside the other logs, `test-run.log.<start>-<pid>`, named by
// its real start however it ended, and each run keeps the newest 20; a package a root
// run started saves none of its own, and two savers of one run never fail. The world is
// test/lib/supervise-world.js, npm wired to the kit's script shell.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, run, start, pidIn, mkTmp, SPAWN_TIMEOUT,
} = require('../lib/harness');
const {
  BASH, NO_RC, IS_WINDOWS, joinPath, jsPath,
} = require('../lib/platform');
const { skipWithoutWrapper, wiredNpmEnv } = require('../lib/script-shell');
const { SUITE } = require('../lib/runner-world');
const { coreBin } = require('../lib/workkit-bin');
const { suiteLogPath } = require('../lib/suite-record');
const { runPathsUnder } = require('../lib/run-paths');
const {
  CHECK_MINUTES, skipOnWindows, read, lastLine, reap, ended, deadPid, STAYS, SPINS,
} = require('../lib/supervise');
const { agedFile } = require('../lib/workflow-home');
const { LONG_CHECK, mkWorld, workkit } = require('../lib/supervise-world');

const PKG = `${JSON.stringify({ name: 'fixture', private: true, scripts: { test: 'node probe.js' } })}\n`;

// Prints probe-ran; WORKKIT_CASE_PROBE_MODE=busy then works in silence, so the run asks for a look,
// and WORKKIT_CASE_PROBE_MODE=wait waits idle, each until WORKKIT_CASE_PROBE_GO exists, then prints probe-end.
const PROBE = [
  "const fs = require('fs');",
  "console.log('probe-ran');",
  'const { WORKKIT_CASE_PROBE_MODE: mode, WORKKIT_CASE_PROBE_GO: go, WORKKIT_CASE_PROBE_PID: pidFile } = process.env;',
  'if (pidFile) fs.writeFileSync(pidFile, String(process.pid));',
  "const end = () => { console.log('probe-end'); process.exit(0); };",
  `if (mode === 'busy') { ${SPINS} if (fs.existsSync(go)) end(); }`,
  `if (mode === 'wait') { setInterval(() => { if (fs.existsSync(go)) end(); }, 50); ${STAYS}; }`,
  '',
].join('\n');

// A saved run's name in the repo's log folder, its start captured.
const SAVED = /^test-run\.log\.(\d{8}T\d{9}Z)-\d+$/;

const LIB = path.join(__dirname, '..', '..', 'workflow', 'lib');

// The one run two kinds of saver save at once, its id, and how long they go on.
const ONE_RUN = '20261204T101530123Z-4242';
const SPAN_MS = 1500;

/**
 * A saver of ONE_RUN in slot 4242 of <root>, from the time <at> for SPAN_MS, each line it is
 * said printed: `own` saves it as its call does once it reads the end (the log written, its
 * start recorded, saveStarted, the slot removed), `left` as a watch or a sweep does (saveLeft).
 */
const saverJs = (role, root, at) => `
const fs = require('fs');
const path = require('path');
const { runPaths, removeSlot } = require(${jsPath(path.join(LIB, 'run-paths.js'))});
const { markStart, saveStarted, saveLeft, savedRunPath } = require(${jsPath(path.join(LIB, 'saved-runs.js'))});
const say = (line) => console.log(line);
(async () => {
  const root = ${jsPath(root)};
  const paths = await runPaths(root, 'test', 4242);
  const saved = await savedRunPath(root, '${ONE_RUN}');
  while (Date.now() < ${at}) await new Promise((resolve) => setTimeout(resolve, 5));
  while (Date.now() < ${at + SPAN_MS}) {
    if ('${role}' === 'left') {
      await saveLeft(root, paths, say);
      continue;
    }
    fs.mkdirSync(path.dirname(paths.log), { recursive: true });
    fs.writeFileSync(paths.log, 'the run\\n'.repeat(2000));
    markStart(paths.lock, '${ONE_RUN}');
    saveStarted(paths, '${ONE_RUN}', saved, say);
    removeSlot(paths);
  }
})();
`;

const DAY = 24 * 60 * 60 * 1000;

/**
 * A scratch machine and repo on the kit's script shell, its log folder `.workkit/logs/` unless <logs> says otherwise;
 * <files> over the probe's, and the `workkit` of the package bin first on PATH with <core>.
 */
const mkRunWorld = ({
  ignore = '.workkit/*\n', logs, check = LONG_CHECK, files = {}, core = false,
} = {}) => {
  const settings = { enabled: true, tests: { check }, ...(logs === undefined ? {} : { logs }) };
  const w = mkWorld({
    check,
    files: {
      '.gitignore': ignore, '.workkit/settings.json': `${JSON.stringify(settings)}\n`, 'package.json': PKG, 'probe.js': PROBE, ...files,
    },
  });
  const wired = wiredNpmEnv(w);
  const env = core ? { ...wired, PATH: joinPath(coreBin(), wired.PATH) } : wired;
  const probe = (mode) => ({
    ...env, WORKKIT_CASE_PROBE_MODE: mode, WORKKIT_CASE_PROBE_GO: path.join(w.out, 'go'), WORKKIT_CASE_PROBE_PID: path.join(w.out, 'probe.pid'),
  });
  return {
    ...w, env, probe, go: path.join(w.out, 'go'), pidFile: path.join(w.out, 'probe.pid'), logs: path.join(w.repo, '.workkit', 'logs'),
  };
};

const npmArgs = (args) => [...NO_RC, '-c', 'exec npm "$@"', 'npm', 'test', ...args];
const npmTest = (w, args = [], env = w.env) => run(BASH, npmArgs(args), { cwd: w.repo, env });
const npmStart = (w, args, env) => start(BASH, npmArgs(args), { cwd: w.repo, env, detached: true });
const names = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []);
const savedIn = (dir) => names(dir).filter((name) => SAVED.test(name));
const textsIn = (dir) => savedIn(dir).map((name) => read(path.join(dir, name)));

/** A time as a saved run's name spells its start, so two compare as text. */
const stamp = (date) => date.toISOString().replace(/[-:.]/g, '');

/** The pid of <parent>'s child whose command line names <needle>, or 0 while there is none. */
const childPid = (parent, needle) => {
  const row = run('ps', ['-A', '-ww', '-o', 'pid=,ppid=,command=']).stdout.split('\n').map((line) => line.trim().split(/\s+/))
    .find(([, ppid, ...cmd]) => Number(ppid) === parent && cmd.join(' ').includes(needle));
  return row ? Number(row[0]) : 0;
};

/** <w>'s slot for the narrowed run whose call was <pid>: its log and lock, from runPaths under the world's env. */
const slotOf = (w, pid) => {
  const root = run('git', ['rev-parse', '--show-toplevel'], { cwd: w.repo }).stdout.trim();
  return runPathsUnder(w.env, [[root, 'test', pid]])[0];
};

/** A narrowed npm test busy until its go file: the call ends at the look, 125; the pid its look line names. */
const looked = (w) => {
  const res = npmTest(w, ['--', 'only/one.test.js'], w.probe('busy'));
  assert.strictEqual(res.status, 125, `the run asked for a look, got: ${res.output}`);
  const said = /workkit watch (\d+)/.exec(res.output);
  assert.ok(said, `the look line names its call's pid, got: ${res.output}`);
  return said[1];
};

/**
 * An npm test started with WORKKIT_CASE_PROBE_MODE=wait, its call's script shell sent INT once the
 * probe runs: the call's code, and its output; <t> the case's context.
 */
const interrupted = async (t, w, args) => {
  const call = npmStart(w, args, w.probe('wait'));
  try {
    await t.waitFor(() => assert.ok(pidIn(w.pidFile) > 0, `the probe never ran; npm said: ${call.output()}`), { timeout: SPAWN_TIMEOUT });
    let wrapper = 0;
    await t.waitFor(() => assert.ok((wrapper = childPid(call.pid, 'script-shell')) > 0, `npm showed no script-shell child; npm said: ${call.output()}`), { timeout: SPAWN_TIMEOUT });
    process.kill(wrapper, 'SIGINT');
    await t.waitFor(() => assert.ok(ended(call.child), `npm never ended after the INT; npm said: ${call.output()}`), { timeout: SPAWN_TIMEOUT });
    return { code: call.child.exitCode, output: call.output() };
  } finally {
    reap(pidIn(w.pidFile));
    await call.end('SIGKILL');
  }
};

describe('saved test runs', { skip: skipWithoutWrapper() }, () => {
  test('a narrowed npm test: once it ends, .workkit/logs/ holds one saved run with its whole output, and no test.log.<pid>', () => {
    const w = mkRunWorld();
    const res = npmTest(w, ['--', 'only/one.test.js']);
    assert.strictEqual(res.status, 0, `the narrowed run is green, got: ${res.output}`);
    const saved = savedIn(w.logs);
    assert.strictEqual(saved.length, 1, `one saved run, got: ${names(w.logs).join()}`);
    const text = read(path.join(w.logs, saved[0]));
    assert.ok(text.includes('probe-ran\n'), `the saved run holds the script's output, got: ${text}`);
    assert.strictEqual(lastLine(text), 'script-shell: exit 0', 'and ends on its closing line');
    assert.deepStrictEqual(names(w.logs).filter((name) => name.startsWith('test.log')), [], 'no narrowed log is left');
  });

  test('a root npm test: suite.log stays, and the saved run holds the same bytes', () => {
    const w = mkRunWorld();
    const res = npmTest(w);
    assert.strictEqual(res.status, 0, `the root run is green, got: ${res.output}`);
    const saved = savedIn(w.logs);
    assert.strictEqual(saved.length, 1, `one saved run, got: ${names(w.logs).join()}`);
    const suite = read(path.join(w.logs, 'suite.log'));
    assert.ok(suite.includes('probe-ran\n'), `suite.log holds the run, got: ${suite}`);
    assert.strictEqual(read(path.join(w.logs, saved[0])), suite, 'the saved run is suite.log\'s bytes');
  });

  test('20 saved runs already there: one more run removes the oldest, and the newest 20 stay, its own among them', () => {
    const w = mkRunWorld();
    fs.mkdirSync(w.logs, { recursive: true });
    const older = Array.from({ length: 20 }, (_, i) => `test-run.log.20200101T000000${String(i).padStart(3, '0')}Z-1`);
    for (const name of older) fs.writeFileSync(path.join(w.logs, name), `${name}\n`);
    const res = npmTest(w, ['--', 'only/one.test.js']);
    assert.strictEqual(res.status, 0, `the run is green, got: ${res.output}`);
    const saved = savedIn(w.logs);
    assert.strictEqual(saved.length, 20, `20 saved runs, got: ${saved.join()}`);
    assert.strictEqual(saved.includes(older[0]), false, `the oldest went, got: ${saved.join()}`);
    assert.deepStrictEqual(saved.slice(0, 19), older.slice(1), 'the 19 newer of the old ones stay');
    assert.ok(read(path.join(w.logs, saved[19])).includes('probe-ran\n'), 'the newest is this run\'s');
  });

  test('a log folder git does not ignore: the saved run goes under the machine\'s markers folder, none in the repo', () => {
    const w = mkRunWorld({ ignore: '.workkit/*\n', logs: { dir: 'logs' } });
    const res = npmTest(w, ['--', 'only/one.test.js']);
    assert.strictEqual(res.status, 0, `the run is green, got: ${res.output}`);
    const suite = suiteLogPath(w.workflowHome, w.repo);
    const markers = path.join(path.dirname(path.dirname(suite)), 'claude-test-run.log');
    const own = names(markers).filter((name) => name.startsWith(`${path.basename(suite)}.`));
    assert.strictEqual(own.length, 1, `one saved run under the markers folder, got: ${names(markers).join()}`);
    assert.ok(read(path.join(markers, own[0])).includes('probe-ran\n'), 'it holds the run');
    assert.deepStrictEqual(names(path.join(w.repo, 'logs')), [], 'nothing in the repo\'s logs/');
  });

  test('a narrowed npm test a look left: once workkit watch reads its end, one saved run holds it whole, named by the start of its call', { skip: skipOnWindows() }, async () => {
    const w = mkRunWorld({ check: CHECK_MINUTES });
    const before = stamp(new Date());
    try {
      const pid = looked(w);
      const after = stamp(new Date());
      fs.writeFileSync(w.go, '');
      const watched = await workkit(['watch', pid], { cwd: w.repo, env: w.env });
      assert.strictEqual(watched.code, 0, `watch follows the run to its code, got: ${watched.output}`);
      const saved = savedIn(w.logs);
      assert.strictEqual(saved.length, 1, `one saved run, got: ${names(w.logs).join()}`);
      const text = read(path.join(w.logs, saved[0]));
      assert.ok(text.includes('probe-ran\n') && text.includes('probe-end\n'), `the saved run holds the whole run, got: ${text}`);
      const [, started] = SAVED.exec(saved[0]);
      assert.ok(before <= started && started <= after, `named by its start, between ${before} and ${after}, got: ${started}`);
      assert.deepStrictEqual(names(w.logs).filter((name) => name.startsWith('test.log')), [], 'no narrowed log is left');
    } finally {
      reap(pidIn(w.pidFile));
    }
  });

  test('a narrowed run a look left, ended and a day old: the next narrowed run\'s sweep saves it beside its own', { skip: skipOnWindows() }, async (t) => {
    const w = mkRunWorld({ check: CHECK_MINUTES });
    try {
      const pid = looked(w);
      fs.writeFileSync(w.go, '');
      const { lock } = slotOf(w, pid);
      const done = path.join(lock, 'done');
      await t.waitFor(() => assert.ok(fs.existsSync(done), `the run never ended: no done file in ${lock}`), { timeout: SPAWN_TIMEOUT });
      const then = new Date(Date.now() - 2 * DAY);
      fs.utimesSync(done, then, then);
      const res = npmTest(w, ['--', 'only/two.test.js']);
      assert.strictEqual(res.status, 0, `the next run is green, got: ${res.output}`);
      const texts = textsIn(w.logs);
      assert.strictEqual(texts.length, 2, `two saved runs, got: ${names(w.logs).join()}`);
      assert.ok(texts[0].includes('probe-end\n'), `the older is the left run, whole, got: ${texts[0]}`);
      assert.strictEqual(fs.existsSync(lock), false, `its slot is gone: ${lock}`);
    } finally {
      reap(pidIn(w.pidFile));
    }
  });

  test('a killed run\'s log two days old with no lock and no process: the next narrowed run clears it and its start record', () => {
    const w = mkRunWorld();
    const { log, lock } = slotOf(w, deadPid());
    agedFile(log, 2);
    fs.mkdirSync(path.dirname(lock), { recursive: true });
    fs.writeFileSync(`${lock}.start`, `${ONE_RUN}\n`);
    const res = npmTest(w, ['--', 'only/one.test.js']);
    assert.strictEqual(res.status, 0, `the next run is green, got: ${res.output}`);
    assert.deepStrictEqual([log, `${lock}.start`].filter((file) => fs.existsSync(file)), [], 'neither is left');
  });

  test('a narrowed npm test under workkit supervise: its output saved once it ends', async () => {
    const w = mkRunWorld();
    const res = await workkit(['supervise', '--', 'npm', 'test', '--', 'only/one.test.js'], { cwd: w.repo, env: w.env });
    assert.strictEqual(res.code, 0, `the supervised run is green, got: ${res.output}`);
    const texts = textsIn(w.logs);
    assert.strictEqual(texts.length, 1, `one saved run, got: ${names(w.logs).join()}`);
    assert.ok(texts[0].includes('probe-ran\n'), `it holds the script's output, got: ${texts[0]}`);
    assert.deepStrictEqual(names(w.logs).filter((name) => name.startsWith('test.log')), [], 'no narrowed log is left');
  });

  test('a narrowed npm test that Ctrl-C ends: exit 130, and its output saved', { skip: IS_WINDOWS && 'Windows delivers no INT to one process' }, async (t) => {
    const w = mkRunWorld();
    const { code, output } = await interrupted(t, w, ['--', 'only/one.test.js']);
    assert.strictEqual(code, 130, `the INT's code; npm said: ${output}`);
    const texts = textsIn(w.logs);
    assert.strictEqual(texts.length, 1, `one saved run, got: ${names(w.logs).join()}`);
    assert.ok(texts[0].includes('probe-ran\n'), `it holds the run, got: ${texts[0]}`);
  });

  test('a root npm test that Ctrl-C ends once it launched: exit 130, and its output saved', { skip: IS_WINDOWS && 'Windows delivers no INT to one process' }, async (t) => {
    const w = mkRunWorld();
    const { code, output } = await interrupted(t, w, []);
    assert.strictEqual(code, 130, `the INT's code; npm said: ${output}`);
    const texts = textsIn(w.logs);
    assert.strictEqual(texts.length, 1, `one saved run, got: ${names(w.logs).join()}`);
    assert.ok(texts[0].includes('probe-ran\n'), `it holds the run, got: ${texts[0]}`);
  });

  test('a root npm test that asks for a look: exit 125, and its output so far saved', { skip: skipOnWindows() }, () => {
    const w = mkRunWorld({ check: CHECK_MINUTES });
    try {
      const res = npmTest(w, [], w.probe('busy'));
      assert.strictEqual(res.status, 125, `the run asked for a look, got: ${res.output}`);
      const texts = textsIn(w.logs);
      assert.strictEqual(texts.length, 1, `one saved run, got: ${names(w.logs).join()}`);
      assert.ok(texts[0].includes('probe-ran\n'), `it holds the run so far, got: ${texts[0]}`);
    } finally {
      fs.writeFileSync(w.go, '');
      reap(pidIn(w.pidFile));
    }
  });

  test('workkit prove: its root run saved, ending on its closing line', async () => {
    const w = mkRunWorld();
    const res = await workkit(['prove'], { cwd: w.repo, env: w.env });
    assert.strictEqual(res.code, 0, `the proof is green, got: ${res.output}`);
    const texts = textsIn(w.logs);
    assert.strictEqual(texts.length, 1, `one saved run, got: ${names(w.logs).join()}`);
    assert.ok(texts[0].includes('probe-ran\n'), `it holds the suite's output, got: ${texts[0]}`);
    assert.strictEqual(lastLine(texts[0]), 'prove: exit 0', 'and ends on its closing line');
  });

  test('a save that fails: its one line, and the run\'s own code stands', () => {
    const w = mkRunWorld({ logs: { dir: 'logs' } });
    const markers = path.dirname(path.dirname(suiteLogPath(w.workflowHome, w.repo)));
    fs.mkdirSync(markers, { recursive: true });
    fs.writeFileSync(path.join(markers, 'claude-test-run.log'), 'a file where the saved runs\' folder goes\n');
    const res = npmTest(w, ['--', 'only/one.test.js']);
    assert.strictEqual(res.status, 0, `the run's own code, got: ${res.output}`);
    const lines = res.output.split('\n').filter((line) => line.includes('could not be saved'));
    assert.strictEqual(lines.length, 1, `one line says so, got: ${res.output}`);
    assert.match(lines[0], /^script-shell: the run's log could not be saved to /, `the script shell's line, got: ${lines[0]}`);
  });

  test('a root npm test over workspace packages a and b: one saved run, the root\'s, holding both packages\' output', () => {
    const pkg = (name) => ({
      [`packages/${name}/package.json`]: `${JSON.stringify({ name, private: true, scripts: { test: 'workkit test' } })}\n`,
      [`packages/${name}/test/${name}.test.js`]: SUITE(`test('the ${name} case', () => {});`),
    });
    const w = mkRunWorld({
      core: true,
      files: {
        'package.json': `${JSON.stringify({
          name: 'fixture', private: true, workspaces: ['packages/*'], scripts: { test: 'workkit test' },
        })}\n`,
        'test/root.test.js': SUITE("test('the root case', () => {});"),
        ...pkg('a'),
        ...pkg('b'),
      },
    });
    const res = npmTest(w);
    assert.strictEqual(res.status, 0, `the root run is green, got: ${res.output}`);
    const texts = textsIn(w.logs);
    assert.strictEqual(texts.length, 1, `one saved run, got: ${names(w.logs).join()}`);
    assert.ok(texts[0].includes('the a case') && texts[0].includes('the b case'), `it holds both packages' output, got: ${texts[0]}`);
  });

  test('two kinds of saver saving one run at once, a call that read its end and four watches, for 1.5 s: no line said, one saved file, no temp file', async () => {
    const w = mkRunWorld();
    const at = Date.now() + 1000;
    const savers = ['own', 'left', 'left', 'left', 'left'].map((role) => start(process.execPath, ['-e', saverJs(role, w.repo, at)], { env: w.env }));
    const ends = await Promise.all(savers.map((saver) => saver.done));
    ends.forEach((end, i) => assert.strictEqual(end.status, 0, `saver ${i} exits 0, it said: ${savers[i].output()}`));
    const said = savers.map((saver) => saver.output()).join('');
    assert.strictEqual(said, '', `no saver said a line, got: ${said}`);
    assert.deepStrictEqual(names(w.logs), [`test-run.log.${ONE_RUN}`], 'the one saved run, no temp file and no slot log left');
    assert.strictEqual(read(path.join(w.logs, `test-run.log.${ONE_RUN}`)), 'the run\n'.repeat(2000), 'it holds the run whole');
  });
});

describe('saved-runs.js saveLeft: a start record a new run took meanwhile', () => {
  const { markStart, saveLeft } = require(path.join(LIB, 'saved-runs.js'));
  const { startOf } = require(path.join(LIB, 'run-paths.js'));

  test('a saveLeft of run A under way when a new run records B: the record still holds B, and A\'s log is saved under A', async () => {
    const root = mkTmp('saved-left-taken-');
    const init = run('git', ['init', '-q', root]);
    assert.strictEqual(init.status, 0, `git init: ${init.output}`);
    fs.writeFileSync(path.join(root, '.gitignore'), 'logs/\n');
    fs.mkdirSync(path.join(root, '.workkit'));
    fs.writeFileSync(path.join(root, '.workkit', 'settings.json'), `${JSON.stringify({ logs: { dir: 'logs' } })}\n`);
    const paths = { log: path.join(root, 'slot', 'test.log'), lock: path.join(root, 'slot', 'lock') };
    const [A, B] = ['20261204T101530123Z-4242', '20261204T101531456Z-4343'];
    markStart(paths.lock, A);
    fs.writeFileSync(paths.log, 'run A\n');
    const said = [];
    // saveLeft reads A, then awaits its saved path: B lands in that window.
    const saving = saveLeft(root, paths, (line) => said.push(line));
    markStart(paths.lock, B);
    await saving;
    assert.deepStrictEqual(said, [], 'the save said nothing');
    assert.strictEqual(read(startOf(paths.lock)), `${B}\n`, 'the record still names the new run');
    assert.strictEqual(read(path.join(root, 'logs', `test-run.log.${A}`)), 'run A\n', 'run A saved under its own id');
  });
});
