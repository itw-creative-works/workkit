// Tests for workflow/script-shell.sh's root `npm test`: the suite runs detached,
// its output in the suite log (plain text) and on the terminal, one run at a time, and the
// CHANGELOG check runs before it starts; a narrowed run is supervised too, each in
// a slot of its own that Ctrl-C clears, and under a supervisor already a TERM waits for its script;
// a suite that freezes is ended, and one that works in silence
// asks for a look and runs on. The world all three script-shell suites run npm in is
// test/lib/script-shell.js.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const {
  describe, test, alive, pidIn, start, SPAWN_TIMEOUT, waitTimedOut,
} = require('../lib/harness');
const {
  IS_WINDOWS, BASH, NO_RC, shellPath, jsPath,
} = require('../lib/platform');
const { suiteLogPath, suiteLockPath, treeHash } = require('../lib/suite-record');
const { CHANGELOG, ISSUE } = require('../hooks/commit-gate/helpers');
const {
  cleanup, git, skipWithoutWrapper, mkRepo, mkWorld, npm, recorded, assertRecord, packaged,
} = require('../lib/script-shell');
const { runPathsUnder } = require('../lib/run-paths');
const {
  CHECK_MINUTES, skipOnWindows, FROZEN_LINE, checkSettings, reap, realOf, ended, silent, deadPid, STAYS, SPINS,
} = require('../lib/supervise');
const { COLOR_ON, linesToLast, prints } = require('../lib/supervise-world');
const { RUNNER, SUITE } = require('../lib/runner-world');

// The suite log of a repo that does not ignore .workkit/, the lock's pid, and
// the log of one that does.
const tmpLog = (world, repo) => suiteLogPath(world.workflowHome, repo);
const lockPid = (world, repo) => path.join(suiteLockPath(world.workflowHome, repo), 'pid');
const repoLog = (repo) => path.join(repo, '.workkit', 'logs', 'suite.log');
const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined);
const lineCount = (file) => (read(file) || '').split('\n').filter(Boolean).length;

// A folder outside the repo the suite scripts write to (a counter, their pid),
// so nothing they leave changes the tree they prove; `env` hands it over and
// `letEnd` lets an IN_FLIGHT suite end.
const mkOut = (world) => {
  const dir = path.join(world.root, 'out');
  fs.mkdirSync(dir, { recursive: true });
  return { dir, env: { WORKKIT_CASE_OUT: shellPath(dir) }, letEnd: () => fs.writeFileSync(path.join(dir, 'let-end'), '') };
};

// A suite that announces itself, counts its runs, leaves its pid, and ends once the
// case lets it, or after two minutes, so a case that failed leaves none behind.
const IN_FLIGHT = 'echo start; echo x >> "$WORKKIT_CASE_OUT/counter"; echo $$ > "$WORKKIT_CASE_OUT/suite.pid"; '
  + 'n=0; while [ ! -e "$WORKKIT_CASE_OUT/let-end" ] && [ $n -lt 480 ]; do sleep 0.25; n=$((n+1)); done; echo end';

// npm started without waiting for it, as an agent's tool starts a job: the
// harness handle, whose caller polls `child.exitCode`, reads both streams
// through `output` and ends npm through `end`.
const npmStart = (world, cwd, args, extra = {}) => start(
  BASH, [...NO_RC, '-c', 'exec npm "$@"', 'npm', `--script-shell=${world.wrapper}`, ...args],
  { cwd, env: { ...world.env, ...extra } },
);

// A repo's settings setting a check of about a second.
const SHORT_CHECK = { '.workkit/settings.json': checkSettings(CHECK_MINUTES) };

// The pid of <parent>'s child whose command line names <needle>, or undefined.
const childPid = (parent, needle) => {
  const res = spawnSync('ps', ['-A', '-o', 'pid=,ppid=,command='], { encoding: 'utf8' });
  const row = res.stdout.split('\n').map((l) => l.trim().split(/\s+/))
    .find(([, ppid, ...cmd]) => Number(ppid) === parent && cmd.join(' ').includes(needle));
  return row ? Number(row[0]) : undefined;
};

// An engine for WORKKIT_ENGINE_DIR to name whose CHANGELOG linter adds a line per
// start and passes, so a case can tell whether the check started it.
const lintStandIn = (world) => {
  const engine = path.join(world.root, 'lint-engine');
  const starts = path.join(world.root, 'lint-starts');
  fs.mkdirSync(path.join(engine, 'changelog'), { recursive: true });
  fs.writeFileSync(path.join(engine, 'changelog', 'lint.js'), `require('fs').appendFileSync(${jsPath(starts)}, 'start\\n');\n`);
  return { env: { WORKKIT_ENGINE_DIR: shellPath(engine) }, starts: () => lineCount(starts) };
};

// A CHANGELOG entry of <words> words after its issue link.
const entryOf = (words) => CHANGELOG(`- ${ISSUE} - ${new Array(words - 1).fill('word').join(' ')} end.`);

describe('script-shell detached', { skip: skipWithoutWrapper() }, () => {
  describe('script-shell: the root test runs detached, its output in the suite log', () => {
    test('a red root npm test: the output on the terminal and in the log, its code, no record', () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { test: 'echo red-start && echo red-end && exit 3' } });
      const res = npm(world, repo, ['test']);
      assert.strictEqual(res.code, 3, `the script's code comes back, got: ${res.code} ${res.err}`);
      assert.ok(res.out.includes('red-start\nred-end\n'), `the terminal shows the output, got: ${res.out}`);
      const logText = read(tmpLog(world, repo));
      assert.notStrictEqual(logText, undefined, `the suite log exists at ${tmpLog(world, repo)}`);
      assert.ok(logText.includes('red-start\nred-end\n'), `the log holds the output, got: ${JSON.stringify(logText)}`);
      assert.ok(logText.endsWith('red-end\nscript-shell: exit 3\n'), `the log ends on the closing line, got: ${JSON.stringify(logText)}`);
      assert.ok(res.out.includes(logText), `the terminal shows the log's output whole, log: ${JSON.stringify(logText)}, out: ${res.out}`);
      assert.strictEqual(recorded(world, repo), undefined, 'a red run proves nothing');
      cleanup(world.root); cleanup(repo);
    });

    test('a root npm test under WORKKIT_RUN_END_TIMEOUT=abc: the refusal line, no stack, exit 1, the suite never started', () => {
      const world = mkWorld();
      const out = mkOut(world);
      const repo = mkRepo({ scripts: { test: 'echo x >> "$WORKKIT_CASE_OUT/counter"' } });
      const res = npm(world, repo, ['test'], world.wrapper, { ...out.env, WORKKIT_RUN_END_TIMEOUT: 'abc' });
      assert.strictEqual(res.code, 1, `exit 1, got: ${res.out} ${res.err}`);
      assert.match(res.err, /^.*WORKKIT_RUN_END_TIMEOUT must be a positive whole number of milliseconds, got abc$/m, `the refusal line, got: ${res.err}`);
      assert.doesNotMatch(res.err, /^\s+at /m, 'no stack');
      assert.strictEqual(fs.existsSync(path.join(out.dir, 'counter')), false, 'the suite never started');
      cleanup(world.root); cleanup(repo);
    });

    test('a root npm test on the kit\'s runner with the color gate forced on: the suite log holds no escape byte', () => {
      const world = mkWorld();
      const repo = mkRepo(
        { scripts: { test: `node "${shellPath(RUNNER)}"` } },
        { 'test/x.test.js': SUITE("test('adds', () => {});") },
      );
      const res = npm(world, repo, ['test'], world.wrapper, COLOR_ON);
      assert.strictEqual(res.code, 0, `the run is green, got: ${res.code} ${res.out} ${res.err}`);
      assert.ok(res.out.includes('\u001b[32m✓'), `the gate was on: the terminal view is painted, got: ${JSON.stringify(res.out)}`);
      const logText = read(tmpLog(world, repo)) || '';
      assert.ok(logText.includes('✓ adds'), `the log holds the run's lines, got: ${JSON.stringify(logText)}`);
      assert.strictEqual(logText.includes('\u001b'), false, `the log holds no escape byte, got: ${JSON.stringify(logText)}`);
      cleanup(world.root); cleanup(repo);
    });

    test('npm sent TERM mid-run: the suite still finishes, the log holds its last line, the record is written', {
      skip: IS_WINDOWS && 'Windows sends npm no TERM it can forward or survive',
    }, async (t) => {
      const world = mkWorld();
      const out = mkOut(world);
      const repo = mkRepo({ scripts: { test: IN_FLIGHT } });
      const tree = treeHash(repo);
      const logFile = tmpLog(world, repo);
      const { child, output, end } = npmStart(world, repo, ['test'], out.env);
      try {
        await t.waitFor(() => assert.ok((read(logFile) || '').includes('start'), `the suite never wrote "start" to ${logFile}; npm said: ${output()}`), { timeout: SPAWN_TIMEOUT });
        child.kill('SIGTERM');
        await t.waitFor(() => assert.ok(ended(child), 'npm never ended after TERM'), { timeout: SPAWN_TIMEOUT });
        assert.ok(!read(logFile).split('\n').includes('end'), 'npm ended while the suite still ran');
        out.letEnd();
        await t.waitFor(() => assert.ok(read(logFile).endsWith('script-shell: exit 0\n'), `the suite never finished; log: ${JSON.stringify(read(logFile))}`), { timeout: SPAWN_TIMEOUT });
        assert.ok(read(logFile).endsWith('\nend\nscript-shell: exit 0\n'), `the log holds the suite's last line, then the closing line, got: ${JSON.stringify(read(logFile))}`);
        assertRecord(recorded(world, repo), tree, 'the record holds the tree it proved');
      } finally {
        await end('SIGKILL');
      }
      cleanup(world.root); cleanup(repo);
    });

    test('a second root npm test while one is in flight: exit 1, the line names the pid and the log, one run', async (t) => {
      const world = mkWorld();
      const out = mkOut(world);
      const repo = mkRepo({ scripts: { test: IN_FLIGHT } });
      const counter = path.join(out.dir, 'counter');
      const { child, output, end } = npmStart(world, repo, ['test'], out.env);
      try {
        await t.waitFor(() => assert.ok(fs.existsSync(counter), `the first suite never started; npm said: ${output()}`), { timeout: SPAWN_TIMEOUT });
        const second = npm(world, repo, ['test'], world.wrapper, out.env);
        assert.strictEqual(second.code, 1, `the second run refuses, got: ${second.code} ${second.err}`);
        const pid = read(lockPid(world, repo));
        assert.notStrictEqual(pid, undefined, `the lock holds a pid at ${lockPid(world, repo)}`);
        // The wrapper's bash spells the log as its WORKKIT_USER_DIR reached it, so the
        // path is held to the file node resolves, never to one spelling.
        const said = second.err.match(/^script-shell: a root npm test is already running \(pid (\d+)\); its output is in (.+)$/m);
        assert.ok(said && said[1] === pid.trim(), `the line names the lock's pid ${pid.trim()}, got: ${second.err}`);
        assert.strictEqual(realOf(said[2]), realOf(tmpLog(world, repo)), `the line names the suite log, got: ${second.err}`);
        out.letEnd();
        await t.waitFor(() => assert.ok(ended(child), `the first run never ended; npm said: ${output()}`), { timeout: SPAWN_TIMEOUT });
        assert.strictEqual(child.exitCode, 0, `the first run is green; npm said: ${output()}`);
        assert.strictEqual(lineCount(counter), 1, 'the script ran once');
      } finally {
        await end('SIGKILL');
      }
      cleanup(world.root); cleanup(repo);
    });

    test('the wrapper sent INT mid-run: the suite is gone, exit 130, no record', {
      skip: IS_WINDOWS && 'Windows delivers no INT to one process',
    }, async (t) => {
      const world = mkWorld();
      const out = mkOut(world);
      const repo = mkRepo({ scripts: { test: 'echo $$ > "$WORKKIT_CASE_OUT/suite.pid"; sleep 10; echo x >> "$WORKKIT_CASE_OUT/counter"' } });
      const pidFile = path.join(out.dir, 'suite.pid');
      const { child, output, end } = npmStart(world, repo, ['test'], out.env);
      let wrapper;
      let suite;
      try {
        await t.waitFor(() => assert.ok(pidIn(pidFile) > 0, `the suite never wrote its pid; npm said: ${output()}`), { timeout: SPAWN_TIMEOUT });
        suite = pidIn(pidFile);
        await t.waitFor(() => assert.notStrictEqual((wrapper = childPid(child.pid, 'script-shell')), undefined, `npm (pid ${child.pid}) never showed a script-shell child`), { timeout: SPAWN_TIMEOUT });
        process.kill(wrapper, 'SIGINT');
        await t.waitFor(() => assert.ok(!alive(suite), `the suite (pid ${suite}) outlived the INT`), { timeout: SPAWN_TIMEOUT });
        await t.waitFor(() => assert.ok(ended(child), `npm never ended after the wrapper's INT; npm said: ${output()}`), { timeout: SPAWN_TIMEOUT });
        assert.strictEqual(child.exitCode, 130, `the run's code is 130; npm said: ${output()}`);
        assert.strictEqual(recorded(world, repo), undefined, 'an interrupted run proves nothing');
        assert.strictEqual(lineCount(path.join(out.dir, 'counter')), 0, 'the suite never reached its end');
      } finally {
        reap(suite, wrapper);
        await end('SIGKILL');
      }
      cleanup(world.root); cleanup(repo);
    });

    test('.workkit/ ignored: the log is .workkit/logs/suite.log; not ignored: under the workflow home; the record holds either tree', () => {
      const world = mkWorld();
      const ignored = mkRepo({ scripts: { test: 'echo logged-in-repo' } }, { '.gitignore': '.workkit/*\n' });
      const plain = mkRepo({ scripts: { test: 'echo logged-in-tmp' } });
      const ignoredTree = treeHash(ignored);
      const plainTree = treeHash(plain);
      assert.strictEqual(npm(world, ignored, ['test']).code, 0, 'the ignoring repo ran green');
      assert.strictEqual(npm(world, plain, ['test']).code, 0, 'the plain repo ran green');
      assert.ok((read(repoLog(ignored)) || '').includes('logged-in-repo'), `the log is ${repoLog(ignored)}`);
      assert.strictEqual(read(tmpLog(world, ignored)), undefined, 'and not under the workflow home');
      assert.ok((read(tmpLog(world, plain)) || '').includes('logged-in-tmp'), `the log is ${tmpLog(world, plain)}`);
      assert.strictEqual(read(repoLog(plain)), undefined, 'and not in the repo, where it would change the tree');
      assertRecord(recorded(world, ignored), ignoredTree, 'the ignored log leaves the tree as it was proved');
      assertRecord(recorded(world, plain), plainTree, 'the workflow home log leaves the tree as it was proved');
      cleanup(world.root); cleanup(ignored); cleanup(plain);
    });
  });

  describe('script-shell: a lock left behind is taken over', () => {
    test('after a TERM-cut run has finished, the next root npm test runs: exit 0, its own log, the second count', {
      skip: IS_WINDOWS && 'Windows sends npm no TERM it can forward or survive',
    }, async (t) => {
      const world = mkWorld();
      const out = mkOut(world);
      const repo = mkRepo({ scripts: { test: IN_FLIGHT } });
      const logFile = tmpLog(world, repo);
      const { child, output, end } = npmStart(world, repo, ['test'], out.env);
      let supervisor;
      try {
        await t.waitFor(() => assert.ok((read(logFile) || '').includes('start') && pidIn(lockPid(world, repo)) > 0, `the first suite never started under its lock; npm said: ${output()}`), { timeout: SPAWN_TIMEOUT });
        supervisor = pidIn(lockPid(world, repo));
        child.kill('SIGTERM');
        await t.waitFor(() => assert.ok(ended(child), 'npm never ended after TERM'), { timeout: SPAWN_TIMEOUT });
        out.letEnd();
        // The supervisor writes the done file and then exits, so its exit is the done file's arrival.
        await t.waitFor(() => assert.ok(!alive(supervisor), `the first run's supervisor (pid ${supervisor}) never ended`), { timeout: SPAWN_TIMEOUT });
        const second = npm(world, repo, ['test'], world.wrapper, out.env);
        assert.strictEqual(second.code, 0, `the second run goes green, got: ${second.code} ${second.out} ${second.err}`);
        assert.strictEqual(lineCount(path.join(out.dir, 'counter')), 2, 'the suite ran twice, once per run');
        const text = read(logFile);
        assert.strictEqual(text.split('\n').filter((l) => l === 'start').length, 1, `the log is the second run's own, got: ${JSON.stringify(text)}`);
        assert.ok(text.endsWith('\nend\nscript-shell: exit 0\n'), `and it ran to its end, got: ${JSON.stringify(text)}`);
      } finally {
        await end('SIGKILL');
        reap(supervisor);
      }
      cleanup(world.root); cleanup(repo);
    });

    test('a lock whose supervisor is gone and left no done file is taken over: the run goes green', () => {
      const world = mkWorld();
      const repo = mkRepo({ scripts: { test: 'echo after-takeover' } });
      const tree = treeHash(repo);
      const lock = suiteLockPath(world.workflowHome, repo);
      // A pid no process holds: the supervisor that died mid-run.
      const dead = deadPid();
      fs.mkdirSync(lock, { recursive: true });
      fs.writeFileSync(path.join(lock, 'pid'), `${dead}\n`);
      const res = npm(world, repo, ['test']);
      assert.strictEqual(res.code, 0, `the stale lock does not refuse the run, got: ${res.code} ${res.out} ${res.err}`);
      assert.ok(!res.err.includes('already running'), `no refusal, got: ${res.err}`);
      assert.ok((read(tmpLog(world, repo)) || '').includes('after-takeover'), 'the suite ran and logged');
      assertRecord(recorded(world, repo), tree, 'the record holds the tree it proved');
      cleanup(world.root); cleanup(repo);
    });
  });

  describe('script-shell: the CHANGELOG check runs before the suite', () => {
    test('a 62-word entry: exit 1, the gate\'s message with the word-cap line, the suite never ran, no record', () => {
      const world = mkWorld();
      const out = mkOut(world);
      const repo = mkRepo({ scripts: { test: 'echo x >> "$WORKKIT_CASE_OUT/counter"' } }, { 'CHANGELOG.md': CHANGELOG() });
      fs.writeFileSync(path.join(repo, 'CHANGELOG.md'), entryOf(62));
      const res = npm(world, repo, ['test'], world.wrapper, out.env);
      assert.strictEqual(res.code, 1, `the run refuses, got: ${res.code} ${res.err}`);
      assert.ok(res.err.includes('script-shell: the CHANGELOG entry does not match the format (see docs/project-state.md). '), `the gate's message, got: ${res.err}`);
      assert.ok(res.err.includes('[word-cap] 62 words (max 50)'), `with the linter's word-cap line, got: ${res.err}`);
      assert.strictEqual(lineCount(path.join(out.dir, 'counter')), 0, 'the suite never ran');
      assert.strictEqual(recorded(world, repo), undefined, 'no record');
      cleanup(world.root); cleanup(repo);
    });

    test('a clean 20-word entry: the linter runs, then the suite, and the record is written', () => {
      const world = mkWorld();
      const out = mkOut(world);
      const lint = lintStandIn(world);
      const repo = mkRepo({ scripts: { test: 'echo x >> "$WORKKIT_CASE_OUT/counter"' } }, { 'CHANGELOG.md': CHANGELOG() });
      fs.writeFileSync(path.join(repo, 'CHANGELOG.md'), entryOf(20));
      const tree = treeHash(repo);
      const res = npm(world, repo, ['test'], world.wrapper, { ...out.env, ...lint.env });
      assert.strictEqual(res.code, 0, `the run is green, got: ${res.code} ${res.err}`);
      assert.strictEqual(lint.starts(), 1, 'the CHANGELOG linter ran once');
      assert.strictEqual(lineCount(path.join(out.dir, 'counter')), 1, 'the suite ran once');
      assertRecord(recorded(world, repo), tree, 'the record holds the tree it proved');
      cleanup(world.root); cleanup(repo);
    });

    test('no CHANGELOG change: the suite runs and no linter is started', () => {
      const world = mkWorld();
      const out = mkOut(world);
      const lint = lintStandIn(world);
      const repo = mkRepo({ scripts: { test: 'echo x >> "$WORKKIT_CASE_OUT/counter"' } }, { 'CHANGELOG.md': entryOf(62) });
      fs.writeFileSync(path.join(repo, 'app.js'), 'const x = 2;\n');
      const tree = treeHash(repo);
      const res = npm(world, repo, ['test'], world.wrapper, { ...out.env, ...lint.env });
      assert.strictEqual(res.code, 0, `the run is green, got: ${res.code} ${res.err}`);
      assert.strictEqual(lint.starts(), 0, 'no CHANGELOG linter ran');
      assert.strictEqual(lineCount(path.join(out.dir, 'counter')), 1, 'the suite ran once');
      assertRecord(recorded(world, repo), tree, 'the record holds the tree it proved');
      cleanup(world.root); cleanup(repo);
    });

    test('a 62-word entry in a workspace path with a space: caught before the suite, no record', () => {
      const world = mkWorld();
      const out = mkOut(world);
      const repo = mkRepo({ scripts: { test: 'echo x >> "$WORKKIT_CASE_OUT/counter"' } }, { 'my pkg/CHANGELOG.md': CHANGELOG() });
      fs.writeFileSync(path.join(repo, 'my pkg', 'CHANGELOG.md'), entryOf(62));
      const res = npm(world, repo, ['test'], world.wrapper, out.env);
      assert.strictEqual(res.code, 1, `the run refuses, got: ${res.code} ${res.err}`);
      assert.ok(res.err.includes('script-shell: the CHANGELOG entry does not match the format (see docs/project-state.md). '), `the gate's message, got: ${res.err}`);
      // The linter names only the file's basename; its word-cap line proves the
      // whole spaced path reached it, where a split path fails to read instead.
      assert.ok(res.err.includes('[word-cap] 62 words (max 50)'), `the linter judged my pkg/CHANGELOG.md, got: ${res.err}`);
      assert.strictEqual(lineCount(path.join(out.dir, 'counter')), 0, 'the suite never ran');
      assert.strictEqual(recorded(world, repo), undefined, 'no record');
      cleanup(world.root); cleanup(repo);
    });

    test('no linter where WORKKIT_ENGINE_DIR points: the check stands aside, the suite runs and records', () => {
      const world = mkWorld();
      const out = mkOut(world);
      const empty = path.join(world.root, 'empty-engine');
      fs.mkdirSync(empty);
      const repo = mkRepo({ scripts: { test: 'echo x >> "$WORKKIT_CASE_OUT/counter"' } }, { 'CHANGELOG.md': CHANGELOG() });
      fs.writeFileSync(path.join(repo, 'CHANGELOG.md'), entryOf(62));
      const tree = treeHash(repo);
      const res = npm(world, repo, ['test'], world.wrapper, { ...out.env, WORKKIT_ENGINE_DIR: shellPath(empty) });
      assert.strictEqual(res.code, 0, `the run is green, got: ${res.code} ${res.out} ${res.err}`);
      assert.strictEqual(lineCount(path.join(out.dir, 'counter')), 1, 'the suite ran once');
      assertRecord(recorded(world, repo), tree, 'the record holds the tree it proved');
      cleanup(world.root); cleanup(repo);
    });
  });

  describe('script-shell: a narrowed run runs supervised, in a slot of its own', () => {
    test('a narrowed npm test that exits 3: the call exits 3, its output holds both streams, its last line the closing line', () => {
      const world = mkWorld();
      // node, so the file npm appends to the script is an argument and never exit's.
      const repo = mkRepo({ scripts: { test: 'node narrowed.js' } }, { 'narrowed.js': prints(3, { out: 'narrowed-out', err: 'narrowed-err' }) });
      const res = npm(world, repo, ['test', '--', 'only/one.test.js']);
      assert.strictEqual(res.code, 3, `the script's own code, got: ${res.code} ${res.out} ${res.err}`);
      const said = linesToLast(res.out);
      assert.ok(said.includes('narrowed-out') && said.includes('narrowed-err'), `the output holds the script's stdout and stderr, got: ${res.out}`);
      assert.strictEqual(said[said.length - 1], 'script-shell: exit 3', `the last line is the closing line, got: ${res.out}`);
      cleanup(world.root); cleanup(repo);
    });

    test('two narrowed npm tests started at once in one repo: both run to their end, each with its own code', async (t) => {
      const world = mkWorld();
      const out = mkOut(world);
      const go = path.join(out.dir, 'go');
      // Leaves its own pid by the code it was given, then exits with that code once the go file exists.
      const waits = [
        "const fs = require('fs');",
        'const code = Number(process.argv[2]);',
        `fs.writeFileSync(${jsPath(out.dir)} + '/' + code + '.pid', String(process.pid));`,
        `setInterval(() => { if (fs.existsSync(${jsPath(go)})) process.exit(code); }, 50); ${STAYS};`,
      ].join('\n');
      const repo = mkRepo({ scripts: { test: 'node waits.js' } }, { 'waits.js': waits });
      const runs = [4, 5].map((code) => ({ code, pid: path.join(out.dir, `${code}.pid`), call: npmStart(world, repo, ['test', '--', String(code)]) }));
      try {
        for (const { code, pid, call } of runs) {
          await t.waitFor(() => assert.ok(pidIn(pid) > 0, `the run given ${code} never started beside the other; npm said: ${call.output()}`), { timeout: SPAWN_TIMEOUT });
        }
        fs.writeFileSync(go, '');
        for (const { code, call } of runs) {
          const { status } = await call.done;
          assert.strictEqual(status, code, `the run given ${code} exits with it, got: ${call.output()}`);
          const said = linesToLast(call.stdout());
          assert.strictEqual(said[said.length - 1], `script-shell: exit ${code}`, `its own supervisor saw its end, got: ${call.output()}`);
        }
      } finally {
        reap(...runs.map(({ pid }) => pidIn(pid)));
        await Promise.all(runs.map(({ call }) => call.end('SIGKILL')));
      }
      cleanup(world.root); cleanup(repo);
    });

    test('a narrowed npm test that Ctrl-C ends: the call exits 130, the run\'s log and lock are gone', {
      skip: IS_WINDOWS && 'Windows delivers no INT to one process',
    }, async (t) => {
      const world = mkWorld();
      const out = mkOut(world);
      const pidFile = path.join(out.dir, 'narrowed.pid');
      const repo = mkRepo({ scripts: { test: 'node waits.js' } }, { 'waits.js': silent(pidFile) });
      const root = git(repo, 'rev-parse', '--show-toplevel');
      const { child, output, end } = npmStart(world, repo, ['test', '--', 'only/one.test.js']);
      let wrapper;
      let run;
      try {
        await t.waitFor(() => assert.ok(pidIn(pidFile) > 0, `the narrowed run never wrote its pid; npm said: ${output()}`), { timeout: SPAWN_TIMEOUT });
        run = pidIn(pidFile);
        await t.waitFor(() => assert.notStrictEqual((wrapper = childPid(child.pid, 'script-shell')), undefined, `npm (pid ${child.pid}) never showed a script-shell child`), { timeout: SPAWN_TIMEOUT });
        const [{ log, lock }] = runPathsUnder(world.env, [[root, 'test', wrapper]]);
        assert.ok(fs.existsSync(log) && fs.existsSync(lock), `the run's slot is there while it runs: ${log}, ${lock}`);
        process.kill(wrapper, 'SIGINT');
        await t.waitFor(() => assert.ok(!alive(run), `the narrowed run (pid ${run}) outlived the INT`), { timeout: SPAWN_TIMEOUT });
        await t.waitFor(() => assert.ok(ended(child), `npm never ended after the INT; npm said: ${output()}`), { timeout: SPAWN_TIMEOUT });
        assert.strictEqual(child.exitCode, 130, `the call's code is 130; npm said: ${output()}`);
        assert.ok(!fs.existsSync(log), `the run's log is gone: ${log}`);
        assert.ok(!fs.existsSync(lock), `the run's lock is gone: ${lock}`);
      } finally {
        reap(run, wrapper);
        await end('SIGKILL');
      }
      cleanup(world.root); cleanup(repo);
    });

    test('a supervised narrowed npm test whose script shell gets TERM: it waits for its script to end, then exits 143, no package record', {
      skip: IS_WINDOWS && 'Windows delivers no TERM to one process',
    }, async (t) => {
      const world = mkWorld();
      const out = mkOut(world);
      const pidFile = path.join(out.dir, 'script.pid');
      const go = path.join(out.dir, 'go');
      const done = path.join(out.dir, 'done');
      // Says it started, then ends green, leaving its marker, once the case makes the go file.
      const waits = [
        "const fs = require('fs');",
        `fs.writeFileSync(${jsPath(pidFile)}, String(process.pid));`,
        `setInterval(() => { if (fs.existsSync(${jsPath(go)})) { fs.writeFileSync(${jsPath(done)}, ''); process.exit(0); } }, 50); ${STAYS};`,
      ].join('\n');
      // The file it is given is there, so only the TERM keeps its record from being written.
      const repo = mkRepo({ scripts: { test: 'node waits.js' } }, { 'waits.js': waits, 'only/one.test.js': '' });
      const { child, output, end } = npmStart(world, repo, ['test', '--', 'only/one.test.js'], { WORKKIT_SUPERVISED: '1' });
      let wrapper;
      let script;
      try {
        await t.waitFor(() => assert.ok(pidIn(pidFile) > 0, `the script never said it started; npm said: ${output()}`), { timeout: SPAWN_TIMEOUT });
        script = pidIn(pidFile);
        await t.waitFor(() => assert.notStrictEqual((wrapper = childPid(child.pid, 'script-shell')), undefined, `npm (pid ${child.pid}) never showed a script-shell child`), { timeout: SPAWN_TIMEOUT });
        process.kill(wrapper, 'SIGTERM');
        await assert.rejects(t.waitFor(() => assert.ok(ended(child)), { interval: 1, timeout: 1000 }), waitTimedOut, `the call ended before its script did; npm said: ${output()}`);
        assert.strictEqual(alive(script), true, `the script (pid ${script}) still runs`);
        fs.writeFileSync(go, '');
        await t.waitFor(() => assert.ok(ended(child), `npm never ended once its script could; npm said: ${output()}`), { timeout: SPAWN_TIMEOUT });
        assert.strictEqual(fs.existsSync(done), true, 'the script ran to its end');
        assert.strictEqual(child.exitCode, 143, `the TERM's code; npm said: ${output()}`);
        assert.strictEqual(packaged(world, repo), undefined, 'a run cut by TERM writes no package record');
      } finally {
        reap(script, wrapper);
        await end('SIGKILL');
      }
      cleanup(world.root); cleanup(repo);
    });
  });

  describe('script-shell: the supervisor\'s checks', () => {
    test('a root npm test whose suite freezes: exit 124, the log\'s last line the frozen line', { skip: skipOnWindows() }, () => {
      const world = mkWorld();
      const out = mkOut(world);
      const repo = mkRepo({ scripts: { test: 'echo $$ > "$WORKKIT_CASE_OUT/suite.pid"; exec sleep 600' } }, SHORT_CHECK);
      const pidFile = path.join(out.dir, 'suite.pid');
      try {
        const res = npm(world, repo, ['test'], world.wrapper, out.env);
        assert.strictEqual(res.code, 124, `the frozen run's code, got: ${res.code} ${res.err}`);
        const lines = (read(tmpLog(world, repo)) || '').replace(/\n$/, '').split('\n');
        assert.match(lines[lines.length - 1], FROZEN_LINE, `the log's last line is the frozen line, got: ${JSON.stringify(lines.slice(-3))}`);
      } finally {
        reap(pidIn(pidFile));
      }
      cleanup(world.root); cleanup(repo);
    });

    test('a root npm test that asks for a look: exit 125, the suite runs on, and its green end still writes the record', { skip: skipOnWindows() }, async (t) => {
      const world = mkWorld();
      const out = mkOut(world);
      // Busy and silent until the case writes its go file, then green; exec
      // keeps the pid it wrote, so a red case ends the busy loop itself.
      const busy = `exec node -e 'const fs = require("fs"); ${SPINS} if (fs.existsSync(process.env.WORKKIT_CASE_OUT + "/go")) break;'`;
      const repo = mkRepo({ scripts: { test: `echo $$ > "$WORKKIT_CASE_OUT/suite.pid"; ${busy}` } }, SHORT_CHECK);
      const tree = treeHash(repo);
      const pidFile = path.join(out.dir, 'suite.pid');
      const { child, output, end } = npmStart(world, repo, ['test'], out.env);
      try {
        await t.waitFor(() => assert.ok(ended(child), `npm never returned; npm said: ${output()}`), { timeout: SPAWN_TIMEOUT });
        assert.strictEqual(child.exitCode, 125, `the look's code; npm said: ${output()}`);
        const suite = pidIn(pidFile);
        assert.ok(suite > 0 && alive(suite), `the suite runs on, pid: ${suite}`);
        fs.writeFileSync(path.join(out.dir, 'go'), '');
        await t.waitFor(() => assert.notStrictEqual(recorded(world, repo), undefined, 'the green end never wrote its record'), { timeout: SPAWN_TIMEOUT });
        assertRecord(recorded(world, repo), tree, 'the record holds the tree it proved');
      } finally {
        reap(pidIn(pidFile));
        await end('SIGKILL');
      }
      cleanup(world.root); cleanup(repo);
    });
  });
});
