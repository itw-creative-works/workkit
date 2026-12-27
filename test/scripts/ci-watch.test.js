// Tests for workflow/ship/watch.js, the ship program's CI wait. Its answer cases call `watchCi`
// in a node of its own (shipCall), a sha in and one code out, so each asserts the code and the
// line together; their `gh` is a stub answering from fixture files the case writes. The program
// cases run `workkit ship push` and later stages in a ship world (test/lib/ship-world.js), where
// every stage after the push runs only on green. The retries are env overrides: two tries, no wait.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, alive, pidIn, start, endTree, SPAWN_TIMEOUT, waitTimedOut,
} = require('../lib/harness');
const {
  IS_WINDOWS, BASH, NODE_DIR, NO_RC, shellPath, gitPath, homeEnv, stubToolJs, systemPathWith, skipWithoutModes, spawnSync,
} = require('../lib/platform');
const { recordArgvJs, readArgv, isCall, eqArgv, fmtCalls } = require('../lib/argv-log');
const { ciLockPath, suiteLogPath } = require('../lib/suite-record');
const {
  CALLER, SHIP_SAY, mkShipWorld, ship, orderOf, headOf, ghCallsOf, dirty, noting, shipCall, shipCallArgv, startShipCall,
} = require('../lib/ship-world');

const PAUSE = path.join(__dirname, '..', '..', 'workflow', 'lib', 'pause.js');
const SHA = '0123456789abcdef0123456789abcdef01234567';
const OTHER_SHA = 'fedcba9876543210fedcba9876543210fedcba98';
const LIST_ARGV = ['run', 'list', '--commit', SHA, '--json', 'databaseId,name,status,conclusion,url'];
const RUN_URL = 'https://github.com/owner/repo/actions/runs/42';

const cleanup = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} };

const runRow = (id, name) => ({
  databaseId: id, name, status: 'in_progress', conclusion: '', url: `https://github.com/o/r/actions/runs/${id}`,
});

/**
 * A scratch world: a git repo (`workflows` a map of file name to body under its `.github/workflows/`)
 * and a `gh` stub answering from fixtures. `runs` is the list `gh run list` answers once it answers anything,
 * after `empty` empty answers; `red` the run ids whose watch exits 1; `views` and `logs` a run id's
 * `--json conclusion,jobs` answer and `--log-failed` text; `down` the run ids whose watch AND view fail the
 * way an unreachable GitHub does; `listFails` a `gh run list` that fails (a string: its stderr), and `listRaw` one that answers that
 * text instead of a list. `watches` gives a run id one exit code per watch, the last repeated, a failing one
 * with GitHub's 502 on stderr; `viewFails` the run ids whose `--json` view fails with it. `prs` is what
 * `gh pr list` answers, `prFails` one that fails, `prRaw` one that answers that text instead. `held`
 * hangs every `gh run watch` until the case lets it answer (`letGo`), and each watch writes its pid to
 * `watch-<id>.pid` first. The repo gitignores `.workkit/*`, so the watch log is `.workkit/logs/ci.log`.
 */
const makeWorld = ({
  runs = [], empty = 0, red = [], views = {}, logs = {}, down = [], listFails = false, listRaw = null, workflows = null,
  held = false, prs = [], prFails = false, prRaw = null, watches = {}, viewFails = [],
} = {}) => {
  const dir = mkTmp('ci-watch-');
  const repo = path.join(dir, 'repo');
  const bin = path.join(dir, 'bin');
  const fx = path.join(dir, 'fixtures');
  const logFile = path.join(dir, 'gh-argv.log');
  for (const d of [path.join(repo, 'sub'), bin, fx, path.join(dir, 'home'), path.join(dir, 'tmp')]) fs.mkdirSync(d, { recursive: true });
  spawnSync('git', ['init', '-q', '-b', 'main', repo], { encoding: 'utf8' });
  fs.writeFileSync(path.join(repo, '.gitignore'), '.workkit/*\n');
  if (workflows) {
    const wf = path.join(repo, '.github', 'workflows');
    fs.mkdirSync(wf, { recursive: true });
    for (const [file, body] of Object.entries(workflows)) fs.writeFileSync(path.join(wf, file), body);
  }

  fs.writeFileSync(path.join(fx, 'list.json'), listRaw === null ? JSON.stringify(runs) : listRaw);
  fs.writeFileSync(path.join(fx, 'list.empty'), String(empty));
  if (listFails) fs.writeFileSync(path.join(fx, 'list.fail'), listFails === true ? 'HTTP 401: Bad credentials\n' : listFails);
  fs.writeFileSync(path.join(fx, 'pr.json'), prRaw === null ? JSON.stringify(prs) : prRaw);
  if (prFails) fs.writeFileSync(path.join(fx, 'pr.fail'), '');
  if (held) fs.writeFileSync(path.join(fx, 'watch-held'), '');
  for (const r of runs) {
    fs.writeFileSync(path.join(fx, `watch-${r.databaseId}.exit`), red.includes(r.databaseId) || down.includes(r.databaseId) ? '1' : '0');
  }
  for (const [id, body] of Object.entries(views)) fs.writeFileSync(path.join(fx, `view-${id}.json`), JSON.stringify(body));
  for (const id of down) fs.writeFileSync(path.join(fx, `down-${id}`), '');
  for (const [id, codes] of Object.entries(watches)) fs.writeFileSync(path.join(fx, `watch-${id}.seq`), JSON.stringify(codes));
  for (const id of viewFails) fs.writeFileSync(path.join(fx, `view-${id}.fail`), '');
  for (const [id, body] of Object.entries(logs)) fs.writeFileSync(path.join(fx, `log-${id}.txt`), body);

  stubToolJs(bin, 'gh', [
    recordArgvJs(JSON.stringify(logFile)),
    "const fs = require('fs');",
    "const path = require('path');",
    `const F = ${JSON.stringify(fx)};`,
    'const argv = process.argv.slice(2);',
    'const at = (name) => path.join(F, name);',
    // A fixture printed as `cat` prints it: a missing one is cat's line and exit 1.
    'const cat = (name) => {',
    '  if (fs.existsSync(at(name))) return process.stdout.write(fs.readFileSync(at(name)));',
    '  process.stderr.write(`cat: ${at(name)}: No such file or directory\\n`);',
    '  process.exitCode = 1;',
    '};',
    // Both drain stdin first, the way any child that reads it would: a script
    // that hands them its own stdin loses whatever it was reading there.
    'const drain = () => fs.readFileSync(0);',
    "const command = `${argv[0] ?? ''} ${argv[1] ?? ''}`;",
    // A failure's line is written and the code set, never process.exit: a pipe's write may still be queued.
    'const fail = (line) => { process.stderr.write(line); process.exitCode = 1; };',
    'const counted = (name) => {',
    "  const n = (fs.existsSync(at(name)) ? Number(fs.readFileSync(at(name), 'utf8')) : 0) + 1;",
    '  fs.writeFileSync(at(name), String(n));',
    '  return n;',
    '};',
    "const BAD_GATEWAY = 'HTTP 502: Bad Gateway\\nwhile reading the annotations\\n';",
    "if (command === 'run list') {",
    "  if (fs.existsSync(at('list.fail'))) fail(fs.readFileSync(at('list.fail'), 'utf8'));",
    "  else if (counted('list.count') <= Number(fs.readFileSync(at('list.empty'), 'utf8'))) process.stdout.write('[]\\n');",
    "  else cat('list.json');",
    "} else if (command === 'run watch') {",
    '  drain();',
    '  fs.writeFileSync(at(`watch-${argv[2]}.pid`), String(process.pid));',
    // The bound ends a stub whose case went without letting it go.
    "  for (let left = 120000; left > 0 && fs.existsSync(at('watch-held')); left -= 50) {",
    `    require(${JSON.stringify(PAUSE)}).pause(50);`,
    '  }',
    '  process.stdout.write(`watching ${argv[2]}\\n`);',
    "  if (fs.existsSync(at(`down-${argv[2]}`))) process.stderr.write('error connecting to api.github.com\\n');",
    '  if (fs.existsSync(at(`watch-${argv[2]}.seq`))) {',
    "    const seq = JSON.parse(fs.readFileSync(at(`watch-${argv[2]}.seq`), 'utf8'));",
    '    const code = seq[Math.min(counted(`watch-${argv[2]}.count`), seq.length) - 1];',
    '    if (code !== 0) fail(BAD_GATEWAY);',
    '  } else {',
    "    process.exitCode = Number(fs.readFileSync(at(`watch-${argv[2]}.exit`), 'utf8'));",
    '  }',
    "} else if (command === 'pr list') {",
    "  if (fs.existsSync(at('pr.fail'))) fail('HTTP 403: Resource not accessible by integration\\nsecond line\\n');",
    "  else cat('pr.json');",
    "} else if (command === 'run view') {",
    '  drain();',
    "  if (fs.existsSync(at(`down-${argv[2]}`))) fail('error connecting to api.github.com\\n');",
    "  else if (fs.existsSync(at(`view-${argv[2]}.fail`)) && !argv.includes('--log-failed')) fail(BAD_GATEWAY);",
    "  else cat(argv.includes('--log-failed') ? `log-${argv[2]}.txt` : `view-${argv[2]}.json`);",
    '} else {',
    "  process.stderr.write(`gh stub: unexpected ${argv.join(' ')}\\n`);",
    '  process.exitCode = 9;',
    '}',
  ].join('\n'));

  return {
    dir, repo, sub: path.join(repo, 'sub'), bin, fx, home: path.join(dir, 'home'), tmp: path.join(dir, 'tmp'),
    ciLog: path.join(repo, '.workkit', 'logs', 'ci.log'),
    calls: () => readArgv(logFile),
    letGo: () => fs.rmSync(path.join(fx, 'watch-held')),
  };
};

// The suite's node on PATH, as a shell that runs workkit has one; HOME and TMPDIR
// are the world's, so the watch lock never lands on the machine.
const watchEnv = (w, env = {}) => homeEnv(w.home, {
  PATH: systemPathWith(w.bin, NODE_DIR),
  TMPDIR: shellPath(w.tmp),
  WORKKIT_CI_WATCH_TRIES: '2',
  WORKKIT_CI_WATCH_INTERVAL: '1',
  ...env,
});

/** The call watching <sha>, the source shipCall hands watch.js's exports, the foreground's lines the ship's. */
const watching = (sha) => `({ watchCi }) => watchCi(${JSON.stringify(sha)}, ${SHIP_SAY})`;

/** watchCi(<sha>) from `cwd` (the repo by default) under the world's env: its code and what it printed. */
const runWatch = (w, sha, { cwd = w.repo, env = {} } = {}) => {
  const { answer, out, err } = shipCall(watchEnv(w, env), cwd, 'watch.js', watching(sha));
  return { code: answer, out, err };
};

// The same call, started without waiting as the harness `start()` handle: a case
// that signals it or races it. `result()` resolves once it exits (null when the
// spawn timeout ended it), with what it printed.
const startWatch = (w, sha = SHA, { env = {} } = {}) => {
  const handle = startShipCall(watchEnv(w, env), w.repo, 'watch.js', watching(sha));
  const result = () => handle.done.then(({ status, signal, timedOut }) => (timedOut
    ? null
    : { code: status, signal, out: handle.stdout(), err: handle.stderr() }));
  return { ...handle, result };
};

// The body's answer as the call shows it: stdout must open with the
// watching line and end with the exit line naming the run's own code, and what
// comes between, from either stream, is the answer. `sha` is the one watched.
const answered = ({ code, out, err }, sha = SHA) => {
  const firstLine = `ci-watch: watching ${sha}\n`;
  const exitLine = `ci-watch: exit ${code}\n`;
  assert.ok(out.startsWith(firstLine), `stdout opens with ${JSON.stringify(firstLine)}, got: ${JSON.stringify(out)} (stderr: ${err})`);
  assert.ok(out.endsWith(exitLine), `stdout ends with ${JSON.stringify(exitLine)}, got: ${JSON.stringify(out)} (stderr: ${err})`);
  return out.slice(firstLine.length, -exitLine.length) + err;
};

const readLog = (w) => (fs.existsSync(w.ciLog) ? fs.readFileSync(w.ciLog, 'utf8') : null);

// Git in the world's repo, under the world's HOME so no machine git config reaches it.
const gitIn = (w, ...args) => spawnSync('git', ['-C', w.repo, ...args], { encoding: 'utf8', env: homeEnv(w.home, { PATH: process.env.PATH }) });

// One commit of an empty file in the world's repo; answers the commit's full id.
const commitOne = (w) => {
  const git = (...args) => gitIn(w, ...args);
  git('config', 'user.name', 'wk');
  git('config', 'user.email', 'wk@localhost');
  fs.writeFileSync(path.join(w.repo, 'empty'), '');
  git('add', 'empty');
  git('commit', '-q', '-m', 'chore: seed');
  const full = git('rev-parse', 'HEAD').stdout.trim();
  assert.match(full, /^[0-9a-f]{40}$/, `the world's repo holds a commit, got: ${JSON.stringify(full)}`);
  return full;
};

const listCalls = (w) => w.calls().filter((c) => isCall(c, 'run', 'list'));
const watchCalls = (w) => w.calls().filter((c) => isCall(c, 'run', 'watch'));
const prCalls = (w) => w.calls().filter((c) => isCall(c, 'pr', 'list'));

const PR_BRANCH = 'claude/session-1';
const OPEN_PR = { number: 7, url: 'https://github.com/o/r/pull/7' };
const PR_ONLY = { 'workkit-checks.yml': 'name: Checks\non:\n  pull_request:\njobs: {}\n' };
const PUSH_TOO = { 'workkit-checks.yml': 'name: Checks\non:\n  pull_request:\n  push:\n    branches: [main]\njobs: {}\n' };

// The world's repo with one commit, checked out on PR_BRANCH: the sha a ship
// just pushed to a session branch. Answers the commit's full id.
const onPrBranch = (w) => {
  const full = commitOne(w);
  const r = gitIn(w, 'checkout', '-q', '-b', PR_BRANCH);
  assert.strictEqual(r.status, 0, `the branch is made: ${r.stderr}`);
  return full;
};

// The supervisor of a detached body the case left running, ended before the world goes.
const endBody = async (t, w, call) => {
  const pidFile = path.join(ciLockPath(path.join(w.home, '.workkit'), w.repo), 'pid');
  await call.end('SIGKILL');
  const supervisor = pidIn(pidFile);
  if (supervisor > 0) endTree(supervisor, 'SIGKILL');
  await t.waitFor(() => assert.ok(!alive(supervisor), `the watch's body (pid ${supervisor}) outlived the case`), { timeout: SPAWN_TIMEOUT });
  cleanup(w.dir);
};

describe('ship watch: green', () => {
  test('one green run prints one line naming the workflow and the URL, exit 0', () => {
    const w = makeWorld({ runs: [runRow(11, 'Checks')] });
    const r = runWatch(w, SHA);
    assert.strictEqual(r.code, 0, `exit 0 (stderr: ${r.err})`);
    assert.strictEqual(answered(r), 'ci-watch: green: Checks https://github.com/o/r/actions/runs/11\n', 'the one line, and nothing of the watch');
    const watched = watchCalls(w);
    assert.strictEqual(watched.length, 1, 'one watch');
    assert.ok(eqArgv(watched[0], ['run', 'watch', '11', '--exit-status']), `the watch argv: ${fmtCalls(watched)}`);
    cleanup(w.dir);
  });

  test('two green runs are both watched, in order, one line each', () => {
    const w = makeWorld({ runs: [runRow(21, 'Checks'), runRow(22, 'CHANGELOG')] });
    const r = runWatch(w, SHA);
    assert.strictEqual(r.code, 0, 'exit 0');
    assert.strictEqual(answered(r), [
      'ci-watch: green: Checks https://github.com/o/r/actions/runs/21',
      'ci-watch: green: CHANGELOG https://github.com/o/r/actions/runs/22',
      '',
    ].join('\n'), 'one line per run');
    assert.deepStrictEqual(watchCalls(w).map((c) => c[2]), ['21', '22'], 'both watched in list order');
    cleanup(w.dir);
  });
});

describe('ship watch: red', () => {
  test('a red run names the workflow, the failing job and the URL, prints the log tail, exit 1', () => {
    const tail = Array.from({ length: 50 }, (_, i) => `log line ${i + 1}`).join('\n');
    const w = makeWorld({
      runs: [runRow(31, 'Checks'), runRow(32, 'CHANGELOG')],
      red: [32],
      views: { 32: { conclusion: 'failure', jobs: [{ name: 'lint', conclusion: 'success' }, { name: 'changelog', conclusion: 'failure' }, { name: 'late', conclusion: 'failure' }] } },
      logs: { 32: `${tail}\n` },
    });
    const r = runWatch(w, SHA);
    assert.strictEqual(r.code, 1, 'exit 1');
    const shown = answered(r);
    const lines = shown.split('\n');
    assert.strictEqual(lines[0], 'ci-watch: green: Checks https://github.com/o/r/actions/runs/31', 'the green run still reports');
    assert.strictEqual(lines[1], 'ci-watch: RED: CHANGELOG, job changelog: https://github.com/o/r/actions/runs/32', `the RED line, got: ${shown}`);
    assert.strictEqual(lines[2], 'log line 11', 'the tail starts 40 lines from the end');
    assert.ok(shown.includes('log line 50'), 'and runs to the last line');
    assert.doesNotMatch(shown, /log line 10\n/, 'nothing before the last 40 lines');
    assert.deepStrictEqual(watchCalls(w).map((c) => c[2]), ['31', '32'], 'each run watched once, the red one never again');
    cleanup(w.dir);
  });

  test('a red run with no failed job names the job unknown, exit 1', () => {
    const w = makeWorld({
      runs: [runRow(33, 'Checks')],
      red: [33],
      views: { 33: { conclusion: 'cancelled', jobs: [{ name: 'test', conclusion: 'success' }] } },
      logs: { 33: '' },
    });
    const r = runWatch(w, SHA);
    assert.strictEqual(r.code, 1, 'exit 1');
    const shown = answered(r);
    assert.strictEqual(shown.split('\n')[0], 'ci-watch: RED: Checks, job unknown: https://github.com/o/r/actions/runs/33', `the RED line, got: ${shown}`);
    const views = w.calls().filter((c) => isCall(c, 'run', 'view') && !c.includes('--log-failed'));
    assert.strictEqual(views.length, 1, `one view answers the conclusion and the job: ${fmtCalls(views)}`);
    assert.ok(eqArgv(views[0], ['run', 'view', '33', '--json', 'conclusion,jobs']), `the view argv: ${fmtCalls(views)}`);
    cleanup(w.dir);
  });

  test('a watch that fails for want of GitHub on every try is a gh failure, exit 4, never red', () => {
    const w = makeWorld({ runs: [runRow(34, 'Checks')], down: [34] });
    const r = runWatch(w, SHA);
    assert.strictEqual(r.code, 4, `exit 4 (stderr: ${r.err})`);
    assert.strictEqual(answered(r), [
      'ci-watch: gh run watch 34 failed: error connecting to api.github.com; watching again (2 of 2)',
      'ci-watch: gh run watch 34 failed: error connecting to api.github.com',
      '',
    ].join('\n'), 'the watch again line, then the one gh line');
    assert.strictEqual(watchCalls(w).length, 2, `two tries, two watches: ${fmtCalls(watchCalls(w))}`);
    cleanup(w.dir);
  });

  test('a watch that fails on every try while its run is still going is a gh failure after exactly the tries, exit 4', () => {
    const w = makeWorld({ runs: [runRow(35, 'Checks')], watches: { 35: [1] }, views: { 35: { conclusion: '', jobs: [] } } });
    const r = runWatch(w, SHA, { env: { WORKKIT_CI_WATCH_TRIES: '3' } });
    assert.strictEqual(r.code, 4, `exit 4 (stdout: ${r.out}, stderr: ${r.err})`);
    assert.strictEqual(answered(r), [
      'ci-watch: gh run watch 35 failed: HTTP 502: Bad Gateway; watching again (2 of 3)',
      'ci-watch: gh run watch 35 failed: HTTP 502: Bad Gateway; watching again (3 of 3)',
      'ci-watch: gh run watch 35 failed: HTTP 502: Bad Gateway',
      '',
    ].join('\n'), 'a watch again line before each new watch, then the gh line naming the first line of the error');
    const watched = watchCalls(w);
    assert.strictEqual(watched.length, 3, `three tries, three watches: ${fmtCalls(watched)}`);
    assert.ok(watched.every((c) => eqArgv(c, ['run', 'watch', '35', '--exit-status'])), `each the same run: ${fmtCalls(watched)}`);
    cleanup(w.dir);
  });
});

describe('ship watch: a watch that fails', () => {
  test('a run still going is watched again, and the next watch answers green, exit 0', () => {
    const w = makeWorld({ runs: [runRow(36, 'Checks')], watches: { 36: [1, 0] }, views: { 36: { conclusion: '', jobs: [] } } });
    const r = runWatch(w, SHA, { env: { WORKKIT_CI_WATCH_TRIES: '3' } });
    assert.strictEqual(r.code, 0, `exit 0 (stdout: ${r.out}, stderr: ${r.err})`);
    assert.strictEqual(answered(r), [
      'ci-watch: gh run watch 36 failed: HTTP 502: Bad Gateway; watching again (2 of 3)',
      'ci-watch: green: Checks https://github.com/o/r/actions/runs/36',
      '',
    ].join('\n'), 'one watch again line, then the green line');
    assert.strictEqual(watchCalls(w).length, 2, `two watches: ${fmtCalls(watchCalls(w))}`);
    cleanup(w.dir);
  });

  test('a run that ended green is green, exit 0, never red, and never watched again', () => {
    const w = makeWorld({
      runs: [runRow(37, 'Checks')],
      watches: { 37: [1] },
      views: { 37: { conclusion: 'success', jobs: [{ name: 'test', conclusion: 'success' }] } },
    });
    const r = runWatch(w, SHA);
    assert.strictEqual(r.code, 0, `exit 0 (stdout: ${r.out}, stderr: ${r.err})`);
    assert.strictEqual(answered(r), 'ci-watch: green: Checks https://github.com/o/r/actions/runs/37\n', 'the green line alone, no RED line');
    assert.strictEqual(watchCalls(w).length, 1, `one watch: ${fmtCalls(watchCalls(w))}`);
    cleanup(w.dir);
  });

  test('a run whose view fails too is watched again, and the next watch answers green, exit 0', () => {
    const w = makeWorld({ runs: [runRow(38, 'Checks')], watches: { 38: [1, 0] }, viewFails: [38] });
    const r = runWatch(w, SHA);
    assert.strictEqual(r.code, 0, `exit 0 (stdout: ${r.out}, stderr: ${r.err})`);
    assert.strictEqual(answered(r), [
      'ci-watch: gh run watch 38 failed: HTTP 502: Bad Gateway; watching again (2 of 2)',
      'ci-watch: green: Checks https://github.com/o/r/actions/runs/38',
      '',
    ].join('\n'), 'one watch again line, then the green line');
    assert.strictEqual(watchCalls(w).length, 2, `two watches: ${fmtCalls(watchCalls(w))}`);
    cleanup(w.dir);
  });

  test('a run still going, under WORKKIT_CI_WATCH_INTERVAL=10000, is watched again only after the wait: no second watch comes at once', async (t) => {
    const w = makeWorld({ runs: [runRow(39, 'Checks')], watches: { 39: [1, 0] }, views: { 39: { conclusion: '', jobs: [] } } });
    const watch = startWatch(w, SHA, { env: { WORKKIT_CI_WATCH_INTERVAL: '10000' } });
    const pidFile = path.join(ciLockPath(path.join(w.home, '.workkit'), w.repo), 'pid');
    t.after(() => endBody(t, w, watch));
    const again = 'ci-watch: gh run watch 39 failed: HTTP 502: Bad Gateway; watching again (2 of 2)\n';
    await t.waitFor(() => assert.ok((readLog(w) || '').includes(again) && pidIn(pidFile) > 0, `the watch again line reached the log: ${JSON.stringify(readLog(w))}`), { timeout: SPAWN_TIMEOUT });
    await assert.rejects(t.waitFor(() => assert.ok(watchCalls(w).length >= 2), { interval: 1, timeout: 500 }), waitTimedOut, `the second watch waits out the wait: ${fmtCalls(watchCalls(w))}`);
  });
});

describe('ship watch: finding the run', () => {
  test('a list that is empty first is asked again, and the run it then finds is watched', () => {
    const w = makeWorld({ runs: [runRow(41, 'Checks')], empty: 1 });
    const { code, out } = runWatch(w, SHA);
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(out.includes('ci-watch: green: Checks'), `green, got: ${out}`);
    const lists = listCalls(w);
    assert.strictEqual(lists.length, 2, `two list calls: ${fmtCalls(lists)}`);
    assert.ok(lists.every((c) => eqArgv(c, LIST_ARGV)), `the list argv: ${fmtCalls(lists)}`);
    cleanup(w.dir);
  });

  test('a run that never shows up is asked for exactly the retry count', () => {
    const w = makeWorld({ empty: 99 });
    runWatch(w, SHA, { env: { WORKKIT_CI_WATCH_TRIES: '3' } });
    assert.strictEqual(listCalls(w).length, 3, 'three tries reach the stub');
    assert.strictEqual(watchCalls(w).length, 0, 'nothing watched');
    cleanup(w.dir);
  });

  test('a retry count that is no whole number of 1 or more is the default six tries', () => {
    for (const tries of ['abc', '0', '2.5']) {
      const w = makeWorld({ empty: 99 });
      runWatch(w, SHA, { env: { WORKKIT_CI_WATCH_TRIES: tries } });
      assert.strictEqual(listCalls(w).length, 6, `${JSON.stringify(tries)}: six tries reach the stub`);
      cleanup(w.dir);
    }
  });

  test('WORKKIT_CI_WATCH_INTERVAL=abc: the watch stops before its first ask with the refusal line, exit 1', async () => {
    const w = makeWorld({ empty: 99 });
    const res = await startWatch(w, SHA, { env: { WORKKIT_CI_WATCH_INTERVAL: 'abc' } }).result();
    assert.notStrictEqual(res, null, 'the call ended on its own');
    assert.strictEqual(res.code, 1, `exit 1 (stdout: ${res.out}, stderr: ${res.err})`);
    assert.ok(`${res.out}${res.err}`.includes('WORKKIT_CI_WATCH_INTERVAL must be a positive whole number of milliseconds, got abc'), `the refusal line, got: ${res.out}${res.err}`);
    assert.strictEqual(listCalls(w).length, 0, `no ask reached gh: ${fmtCalls(listCalls(w))}`);
    cleanup(w.dir);
  });
});

describe('ship watch: no run', () => {
  const DISPATCH = 'name: Manual\non:\n  workflow_dispatch:\njobs:\n  x:\n    runs-on: ubuntu-latest\n';
  const PR_BRANCH_PUSH = 'name: PR\non:\n  pull_request:\n    branches:\n      - push\njobs: {}\n';
  const noCi = [
    ['no workflows folder', null],
    ['a workflow with only workflow_dispatch', { 'manual.yml': DISPATCH }],
    ['a pull_request trigger whose branch is called push', { 'pr.yaml': PR_BRANCH_PUSH }],
    ['a push named only in a comment after the on: key', { 'ci.yml': 'name: CI\non: pull_request # push comes later\njobs: {}\n' }],
  ];
  for (const [label, workflows] of noCi) {
    test(`${label}: no CI configured for push, exit 0`, () => {
      const w = makeWorld({ empty: 99, workflows });
      const r = runWatch(w, SHA);
      assert.strictEqual(r.code, 0, `exit 0 (stderr: ${r.err})`);
      assert.strictEqual(answered(r), 'ci-watch: no CI configured for push\n', 'the one quiet line');
      cleanup(w.dir);
    });
  }

  test('a folder named like a workflow, which cannot be read: no trigger, no CI configured for push, exit 0', () => {
    const w = makeWorld({ empty: 99, workflows: {} });
    fs.mkdirSync(path.join(w.repo, '.github', 'workflows', 'ci.yml'));
    const r = runWatch(w, SHA);
    assert.strictEqual(r.code, 0, `exit 0 (stderr: ${r.err})`);
    assert.strictEqual(answered(r), 'ci-watch: no CI configured for push\n', 'the one quiet line');
    cleanup(w.dir);
  });

  test('a workflows folder that cannot be read: the watch fails loudly, never no CI configured', {
    skip: skipWithoutModes('a folder without read permission still lists'),
  }, () => {
    const w = makeWorld({ empty: 99, workflows: { 'ci.yml': 'name: CI\non: push\njobs: {}\n' } });
    const wf = path.join(w.repo, '.github', 'workflows');
    fs.chmodSync(wf, 0o000);
    try {
      const r = runWatch(w, SHA);
      assert.notStrictEqual(r.code, 0, `a non-zero exit (stdout: ${r.out})`);
      assert.ok(!`${r.out}${r.err}`.includes('no CI configured'), `no quiet line, got: ${r.out}${r.err}`);
    } finally {
      fs.chmodSync(wf, 0o755);
    }
    cleanup(w.dir);
  });

  const pushForms = [
    ['the block form', { 'workkit-checks.yml': 'name: Checks\non:\n  pull_request:\n  push:\n    branches: [main]\njobs: {}\n' }],
    ['`on: push` in a .yaml', { 'ci.yaml': 'name: CI\non: push\njobs: {}\n' }],
    ['`on: [pull_request, push]`', { 'ci.yml': 'name: CI\non: [pull_request, push]\njobs: {}\n' }],
    ['the list form beside a dispatch-only file', { 'a.yml': DISPATCH, 'b.yml': 'on:\n  - push\n' }],
    ["a CRLF file with a quoted 'on': key", { 'crlf.yml': "name: CI\r\n'on':\r\n  push:\r\n    branches: [main]\r\njobs: {}\r\n" }],
    ['a quoted `"on" :` key, a space before its colon', { 'ci.yml': 'name: CI\n"on" :\n  push:\njobs: {}\n' }],
    ['a block whose first lines are a comment and a blank', { 'ci.yml': 'name: CI\non:\n# the triggers\n\n      # one deeper\n  push:\njobs: {}\n' }],
  ];
  for (const [label, workflows] of pushForms) {
    test(`a push trigger in ${label}: run not queued yet, exit 3`, () => {
      const w = makeWorld({ empty: 99, workflows });
      // From a subdirectory, since the workflows are the repo's, not the cwd's.
      const r = runWatch(w, SHA, { cwd: w.sub });
      assert.strictEqual(r.code, 3, `exit 3 (stdout: ${r.out})`);
      assert.strictEqual(answered(r), `ci-watch: run not queued yet for ${SHA}\n`, 'the line names the sha');
      cleanup(w.dir);
    });
  }
});

describe('ship watch: a branch with an open PR', () => {
  test('an open PR for the branch whose tip is the sha: the waiting line, the list asked again, and the run it finds watched', () => {
    // Two tries come back empty, so only the second round can find the run.
    const w = makeWorld({ runs: [runRow(61, 'Checks')], empty: 2, prs: [OPEN_PR], workflows: PR_ONLY });
    const full = onPrBranch(w);
    const r = runWatch(w, full);
    assert.strictEqual(r.code, 0, `exit 0 (stdout: ${r.out}, stderr: ${r.err})`);
    assert.strictEqual(answered(r, full), [
      `ci-watch: waiting for PR #7's run for ${full}`,
      'ci-watch: green: Checks https://github.com/o/r/actions/runs/61',
      '',
    ].join('\n'), 'the waiting line, then the run watched as any other');
    const prs = prCalls(w);
    assert.strictEqual(prs.length, 1, `one PR lookup: ${fmtCalls(prs)}`);
    assert.ok(eqArgv(prs[0], ['pr', 'list', '--head', PR_BRANCH, '--state', 'open', '--json', 'number,url', '--limit', '1']), `the lookup argv: ${fmtCalls(prs)}`);
    assert.strictEqual(listCalls(w).length, 3, `the list asked past the first round's two tries: ${fmtCalls(listCalls(w))}`);
    cleanup(w.dir);
  });

  test('an open PR whose run never comes: one more round of tries, then exit 3 naming the PR', () => {
    const w = makeWorld({ empty: 99, prs: [OPEN_PR], workflows: PR_ONLY });
    const full = onPrBranch(w);
    const r = runWatch(w, full);
    assert.strictEqual(r.code, 3, `exit 3 (stdout: ${r.out}, stderr: ${r.err})`);
    assert.strictEqual(answered(r, full), [
      `ci-watch: waiting for PR #7's run for ${full}`,
      `ci-watch: run not queued yet for ${full} (PR #7)`,
      '',
    ].join('\n'), 'the waiting line, then the not-queued line naming the PR');
    assert.strictEqual(listCalls(w).length, 4, `two rounds of two tries: ${fmtCalls(listCalls(w))}`);
    assert.strictEqual(watchCalls(w).length, 0, 'nothing watched');
    cleanup(w.dir);
  });

  // Each world holds an open PR the lookup would find, save the first, so a
  // lookup run where it must not shows as the waiting line.
  const offPrPath = [
    ['no open PR for the branch', { prs: [] }, (w) => onPrBranch(w), 1],
    ['a detached HEAD at the sha', { prs: [OPEN_PR] }, (w) => {
      const full = onPrBranch(w);
      assert.strictEqual(gitIn(w, 'checkout', '-q', '--detach').status, 0, 'HEAD detached');
      return full;
    }, 0],
    ['a branch whose tip is not the sha', { prs: [OPEN_PR] }, (w) => { onPrBranch(w); return SHA; }, 0],
  ];
  for (const [label, world, setup, lookups] of offPrPath) {
    test(`${label}, a push workflow and no run: exit 3, the plain not-queued line`, () => {
      const w = makeWorld({ empty: 99, workflows: PUSH_TOO, ...world });
      const sha = setup(w);
      const r = runWatch(w, sha);
      assert.strictEqual(r.code, 3, `exit 3 (stdout: ${r.out}, stderr: ${r.err})`);
      assert.strictEqual(answered(r, sha), `ci-watch: run not queued yet for ${sha}\n`, 'the one line, no PR named');
      assert.strictEqual(prCalls(w).length, lookups, `PR lookups: ${fmtCalls(prCalls(w))}`);
      assert.strictEqual(listCalls(w).length, 2, `one round of tries: ${fmtCalls(listCalls(w))}`);
      cleanup(w.dir);
    });
  }

  test('no open PR for the branch and no push workflow: no CI configured for push, exit 0', () => {
    const w = makeWorld({ empty: 99, workflows: PR_ONLY });
    const full = onPrBranch(w);
    const r = runWatch(w, full);
    assert.strictEqual(r.code, 0, `exit 0 (stdout: ${r.out}, stderr: ${r.err})`);
    assert.strictEqual(answered(r, full), 'ci-watch: no CI configured for push\n', 'the one quiet line');
    assert.strictEqual(prCalls(w).length, 1, `the PR looked up: ${fmtCalls(prCalls(w))}`);
    cleanup(w.dir);
  });

  // An open PR the lookup would find, but no workflow runs on a PR, so no
  // run can come from it and the watch answers as a branch with no PR does.
  const noPrTrigger = [
    ['no workflow at all', null, 0, 'ci-watch: no CI configured for push\n'],
    ['a push-only workflow', { 'ci.yml': 'name: CI\non: push\njobs: {}\n' }, 3, null],
  ];
  for (const [label, workflows, code, line] of noPrTrigger) {
    test(`an open PR and ${label}: no PR wait, exit ${code} as off the PR path`, () => {
      const w = makeWorld({ empty: 99, prs: [OPEN_PR], workflows });
      const full = onPrBranch(w);
      const r = runWatch(w, full);
      assert.strictEqual(r.code, code, `exit ${code} (stdout: ${r.out}, stderr: ${r.err})`);
      assert.strictEqual(answered(r, full), line || `ci-watch: run not queued yet for ${full}\n`, 'the one line, no PR wait');
      assert.strictEqual(prCalls(w).length, 0, `no PR lookup: ${fmtCalls(prCalls(w))}`);
      assert.strictEqual(listCalls(w).length, 2, `one round of tries: ${fmtCalls(listCalls(w))}`);
      cleanup(w.dir);
    });
  }

  test('a failing `gh pr list` is one ci-watch: gh line naming the branch and its first stderr line, exit 4', () => {
    const w = makeWorld({ empty: 99, prFails: true, workflows: PUSH_TOO });
    const full = onPrBranch(w);
    const r = runWatch(w, full);
    assert.strictEqual(r.code, 4, `exit 4 (stdout: ${r.out}, stderr: ${r.err})`);
    assert.strictEqual(answered(r, full), `ci-watch: gh pr list --head ${PR_BRANCH} failed: HTTP 403: Resource not accessible by integration\n`, 'the one gh line');
    assert.strictEqual(watchCalls(w).length, 0, 'nothing watched');
    cleanup(w.dir);
  });

  for (const raw of ['not json', '{}', 'null']) {
    test(`a \`gh pr list\` answer of ${raw} is no PR list: one ci-watch: gh line, exit 4`, () => {
      const w = makeWorld({ empty: 99, prRaw: `${raw}\n`, workflows: PUSH_TOO });
      const full = onPrBranch(w);
      const r = runWatch(w, full);
      assert.strictEqual(r.code, 4, `exit 4 (stdout: ${r.out}, stderr: ${r.err})`);
      assert.strictEqual(answered(r, full), `ci-watch: gh pr list --head ${PR_BRANCH} answered no PR list: ${raw}\n`, 'the one gh line');
      assert.strictEqual(watchCalls(w).length, 0, 'nothing watched');
      cleanup(w.dir);
    });
  }
});

describe('ship watch: gh failing', () => {
  test('a failing `gh run list` is one ci-watch: gh line, exit 4', () => {
    const w = makeWorld({ listFails: true });
    const r = runWatch(w, SHA);
    assert.strictEqual(r.code, 4, 'exit 4');
    const shown = answered(r);
    assert.ok(shown.startsWith('ci-watch: gh '), `the line, got: ${shown}`);
    assert.ok(shown.includes('HTTP 401: Bad credentials'), 'carrying what gh said');
    assert.strictEqual(shown.trim().split('\n').length, 1, 'one line');
    assert.strictEqual(listCalls(w).length, 1, 'not retried: a failure is not an empty list');
    cleanup(w.dir);
  });

  test('a failing `gh run list` whose stderr opens on a blank line names gh failed, never an empty cause', () => {
    const w = makeWorld({ listFails: '\n' });
    const r = runWatch(w, SHA);
    assert.strictEqual(r.code, 4, 'exit 4');
    assert.strictEqual(answered(r), `ci-watch: gh run list --commit ${SHA} failed: gh failed\n`, 'the one gh line');
    cleanup(w.dir);
  });

  test('a `gh run list` answer that is not a run list is a gh failure too, exit 4', () => {
    const w = makeWorld({ listRaw: 'Welcome to GitHub CLI!\n' });
    const r = runWatch(w, SHA);
    assert.strictEqual(r.code, 4, `exit 4 (stderr: ${r.err})`);
    const shown = answered(r);
    assert.ok(shown.startsWith('ci-watch: gh ') && shown.includes('Welcome to GitHub CLI!'), `the line, got: ${shown}`);
    assert.strictEqual(shown.trim().split('\n').length, 1, 'one line');
    cleanup(w.dir);
  });
});

describe('ship watch: the detached watch', () => {
  test('the answer reaches stdout and .workkit/logs/ci.log alike, from the watching line to the exit line', () => {
    const w = makeWorld({ runs: [runRow(81, 'Checks')] });
    const { code, out, err } = runWatch(w, SHA);
    const lines = [
      `ci-watch: watching ${SHA}`,
      'ci-watch: green: Checks https://github.com/o/r/actions/runs/81',
      'ci-watch: exit 0',
      '',
    ].join('\n');
    assert.strictEqual(code, 0, `exit 0 (stderr: ${err})`);
    assert.strictEqual(out, lines, 'stdout is the watching line, the green line and the exit line');
    const logText = readLog(w);
    assert.notStrictEqual(logText, null, `the log is at ${w.ciLog}`);
    assert.strictEqual(logText, lines, 'the log holds the same lines');
    cleanup(w.dir);
  });

  test('logs.dir logs, git ignoring logs/: the watch logs to logs/ci.log and writes nothing under .workkit/', () => {
    const w = makeWorld({ runs: [runRow(88, 'Checks')] });
    fs.writeFileSync(path.join(w.repo, '.gitignore'), '.workkit/*\nlogs/\n');
    fs.mkdirSync(path.join(w.repo, '.workkit'), { recursive: true });
    fs.writeFileSync(path.join(w.repo, '.workkit', 'settings.json'), `${JSON.stringify({ logs: { dir: 'logs' } })}\n`);
    const r = runWatch(w, SHA);
    assert.strictEqual(r.code, 0, `exit 0 (stdout: ${r.out}, stderr: ${r.err})`);
    const logFile = path.join(w.repo, 'logs', 'ci.log');
    const logText = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : null;
    assert.strictEqual(logText, r.out, `the log is ${logFile}, holding what stdout showed`);
    assert.strictEqual(readLog(w), null, 'nothing at .workkit/logs/ci.log');
    cleanup(w.dir);
  });

  test('logs.dir logs, git not ignoring logs/: the watch logs under the machine\'s markers folder, nothing in the repo', () => {
    const w = makeWorld({ runs: [runRow(89, 'Checks')] });
    fs.mkdirSync(path.join(w.repo, '.workkit'), { recursive: true });
    fs.writeFileSync(path.join(w.repo, '.workkit', 'settings.json'), `${JSON.stringify({ logs: { dir: 'logs' } })}\n`);
    const r = runWatch(w, SHA);
    assert.strictEqual(r.code, 0, `exit 0 (stdout: ${r.out}, stderr: ${r.err})`);
    // The CI log's marker, shaped as the suite log's: <machine folder>/markers/claude-ci.log/<sha1 of the root>.
    const suite = suiteLogPath(path.join(w.home, '.workkit'), w.repo);
    const marker = path.join(path.dirname(path.dirname(suite)), 'claude-ci.log', path.basename(suite));
    assert.strictEqual(fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8') : null, r.out, `the log is ${marker}, holding what stdout showed`);
    assert.strictEqual(fs.existsSync(path.join(w.repo, 'logs')), false, 'nothing in logs/');
    assert.strictEqual(readLog(w), null, 'nothing at .workkit/logs/ci.log');
    cleanup(w.dir);
  });

  test('a TERM to the invoking shell\'s group leaves the watch to write its exit line to the log', {
    skip: IS_WINDOWS && 'Node cannot deliver TERM or INT to a Git Bash process on Windows',
  }, async (t) => {
    const w = makeWorld({ runs: [runRow(82, 'Checks')], held: true });
    // The invoking shell leads its own group and the TERM goes to the whole
    // group, the call's node included, the way a tool's cut ends a call.
    const [flag, source] = shipCallArgv('watch.js', watching(SHA), 'exit');
    const shell = start(BASH, [...NO_RC, '-c', '"$0" "$1" "$2"; exit $?', process.execPath, flag, source], {
      cwd: w.repo, env: watchEnv(w), detached: true,
    });
    t.after(() => shell.end('SIGKILL'));
    await t.waitFor(() => assert.strictEqual(watchCalls(w).length, 1, 'the watch never reached gh'), { timeout: SPAWN_TIMEOUT });
    process.kill(-shell.child.pid, 'SIGTERM');
    await t.waitFor(() => assert.ok(shell.child.signalCode !== null || shell.child.exitCode !== null, 'the invoking shell never ended'), { timeout: SPAWN_TIMEOUT });
    assert.strictEqual(shell.child.signalCode, 'SIGTERM', 'the invoking shell died of the TERM, not of the watch ending');
    w.letGo();
    await t.waitFor(() => assert.ok((readLog(w) || '').endsWith('ci-watch: exit 0\n'), `the log never ended with the exit line, got: ${JSON.stringify(readLog(w))}`), { timeout: SPAWN_TIMEOUT });
    await shell.done;
    cleanup(w.dir);
  });

  test('a second watch while one is in flight refuses, exit 5, naming the watched sha and the log', async (t) => {
    const w = makeWorld({ runs: [runRow(83, 'Checks')], held: true });
    const first = startWatch(w);
    t.after(() => first.end('SIGKILL'));
    await t.waitFor(() => assert.strictEqual(watchCalls(w).length, 1, 'the first watch never reached gh'), { timeout: SPAWN_TIMEOUT });
    // The same sha, then another: both refusals name the sha being watched.
    for (const sha of [SHA, OTHER_SHA]) {
      const second = runWatch(w, sha);
      assert.strictEqual(second.code, 5, `exit 5 for ${sha} (stdout: ${second.out}, stderr: ${second.err})`);
      const line = /^ship: a watch is already running for (\S+) \(pid (\d+)\); its output is in (.+)\n$/.exec(second.err);
      assert.ok(line, `the already-running line on stderr for ${sha}, got: ${JSON.stringify(second.err)}`);
      assert.strictEqual(line[1], SHA, `asked for ${sha}, it names the watched sha`);
      assert.ok([w.ciLog, shellPath(w.ciLog), gitPath(w.ciLog)].includes(line[3]), `it names the log ${w.ciLog}, got: ${line[3]}`);
    }
    w.letGo();
    const r = await first.result();
    assert.notStrictEqual(r, null, 'the first watch never answered');
    assert.strictEqual(r.code, 0, `the first watch still answers green (stderr: ${r.err})`);
    assert.strictEqual(watchCalls(w).length, 1, `one run watch reached gh: ${fmtCalls(watchCalls(w))}`);
    cleanup(w.dir);
  });

  test('an INT to the foreground ends the watch, exit 130', {
    skip: IS_WINDOWS && 'Node cannot deliver TERM or INT to a Git Bash process on Windows',
  }, async (t) => {
    // Nothing lets the watch go, so only the INT can end it.
    const w = makeWorld({ runs: [runRow(84, 'Checks')], held: true });
    const fg = startWatch(w);
    const pidFile = path.join(w.fx, 'watch-84.pid');
    let stub = null;
    try {
      await t.waitFor(() => assert.ok(pidIn(pidFile) > 0, 'the watch never reached gh'), { timeout: SPAWN_TIMEOUT });
      stub = pidIn(pidFile);
      fg.child.kill('SIGINT');
      await t.waitFor(() => assert.ok(!alive(stub), `the stub's run watch (pid ${stub}) outlived the INT`), { timeout: SPAWN_TIMEOUT });
      const r = await fg.result();
      assert.notStrictEqual(r, null, 'the foreground never exited after the INT');
      assert.strictEqual(r.code, 130, `exit 130 (signal: ${r.signal}, stderr: ${r.err})`);
      const ending = 'ci-watch: exit 143\ndetach: the run was ended on request (exit 143)\n';
      await t.waitFor(() => assert.ok((readLog(w) || '').endsWith(ending), `the log never ended with the exit line and then the request line, got: ${JSON.stringify(readLog(w))}`), { timeout: SPAWN_TIMEOUT });
    } finally {
      if (stub) endTree(stub, 'SIGKILL');
      await fg.end('SIGKILL');
    }
    cleanup(w.dir);
  });

  test('a runner that cannot start is no answer, never red: exit 4 and the line naming the log', () => {
    const w = makeWorld({ runs: [runRow(85, 'Checks')] });
    // logs.dir names a folder git ignores, and a plain file stands where it goes, so the run's log cannot be made.
    fs.writeFileSync(path.join(w.repo, '.gitignore'), '.workkit/*\nlogs/\n');
    fs.mkdirSync(path.join(w.repo, '.workkit'), { recursive: true });
    fs.writeFileSync(path.join(w.repo, '.workkit', 'settings.json'), `${JSON.stringify({ logs: { dir: 'logs' } })}\n`);
    fs.writeFileSync(path.join(w.repo, 'logs'), 'not a folder\n');
    const r = runWatch(w, SHA);
    assert.strictEqual(r.code, 4, `exit 4, never the red code (stdout: ${r.out}, stderr: ${r.err})`);
    assert.ok(r.err.includes('ship: the watch did not finish, so there is no answer; its output is in '), `the line says there is no answer, got: ${JSON.stringify(r.err)}`);
    assert.strictEqual(watchCalls(w).length, 0, 'no watch ran');
    cleanup(w.dir);
  });

  test('a lock that cannot be taken, over the log an earlier red watch left, is no answer, never red: exit 4', () => {
    const w = makeWorld({ runs: [runRow(87, 'Checks')] });
    // A plain file at the CI lock path: no mkdir can take it.
    const lock = ciLockPath(path.join(w.home, '.workkit'), w.repo);
    fs.mkdirSync(path.dirname(lock), { recursive: true });
    fs.writeFileSync(lock, 'not a lock\n');
    fs.mkdirSync(path.dirname(w.ciLog), { recursive: true });
    fs.writeFileSync(w.ciLog, `ci-watch: watching ${OTHER_SHA}\nci-watch: exit 1\n`);
    const r = runWatch(w, SHA);
    assert.strictEqual(r.code, 4, `exit 4, never the red code (stdout: ${r.out}, stderr: ${r.err})`);
    assert.ok(r.err.includes('the watch did not finish'), `the line says the watch did not finish, got: ${JSON.stringify(r.err)}`);
    assert.strictEqual(watchCalls(w).length, 0, 'no watch ran');
    cleanup(w.dir);
  });
});

/** `ship <stage> --close 5 <args>` in a world whose CI run is `run`, its hooks `hooks`. */
const watched = (run, { stage = 'push', args = [], files = {}, hooks = noting('afterRelease', 'afterShip') } = {}) => {
  const w = mkShipWorld({
    run, files, hooks, publishable: true,
  });
  dirty(w);
  return { w, ...ship(w, stage, ['--close', '5', ...args]) };
};

describe('ship watch: the program waits on the work commit', () => {
  test('a green run: the work commit\'s run is the one watched, then the close and afterShip, exit 0', () => {
    const { w, code, all } = watched({});
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    const asked = ghCallsOf(w, 'run', 'list').map((c) => c[c.indexOf('--commit') + 1]);
    assert.ok(asked.includes(headOf(w)), `the run list asked for the work commit ${headOf(w)}, got: ${asked}`);
    assert.deepStrictEqual(ghCallsOf(w, 'run', 'watch').map((c) => c[2]), ['42'], 'its run watched');
    assert.strictEqual(orderOf(w, 'close #5').length, 1, 'the close ran');
  });

  test('a watch that fails once for want of GitHub, then answers: no stop, the ship goes on, exit 0', () => {
    const { w, code, all } = watched({ watches: [1, 0] });
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, 'afterShip'), ['afterShip'], 'the ship ran to its end');
  });

  test('a red run under ship push: the run named, no afterShip, exit 1', () => {
    const { w, code, all } = watched({ conclusion: 'failure' });
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.ok(all.includes(RUN_URL), `the run's URL shows, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, 'afterShip'), [], 'no afterShip');
  });

  test('a red run under bare ship --version 1.2.0: no release wait, no afterRelease, no publish, exit 1', () => {
    const { w, code, all } = watched({ conclusion: 'failure' }, { stage: null, args: ['--version', '1.2.0'] });
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.deepStrictEqual(ghCallsOf(w, 'run', 'watch').map((c) => c[2]), ['42'], 'the program reached the watch of its run');
    assert.ok(all.includes(RUN_URL), `the red run's URL shows, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, 'afterRelease', 'publish', 'afterShip'), [], 'no stage after the push ran');
  });

  test('a run list that fails: a stop, never green, exit 1', () => {
    const { w, code, all } = watched({ listFails: true });
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.match(all, new RegExp(`^ci-watch: gh run list --commit ${headOf(w)} failed: HTTP 401: Bad credentials$`, 'm'), 'the watch asked gh for the work commit\'s runs');
    assert.deepStrictEqual(orderOf(w, 'afterShip'), [], 'no afterShip');
  });

  test('a push workflow whose run never comes: a stop, never green, exit 1', () => {
    const { w, code, all } = watched({ none: true });
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.match(all, new RegExp(`^ci-watch: run not queued yet for ${headOf(w)}$`, 'm'), 'the watch asked for the work commit\'s run and found none');
    assert.deepStrictEqual(orderOf(w, 'afterShip'), [], 'no afterShip');
  });

  test('no workflow at all and no run: no CI configured, the ship goes on to the close, exit 0', () => {
    const { w, code, all } = watched({ none: true }, { files: { [CALLER]: null } });
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(ghCallsOf(w, 'run', 'watch'), [], 'nothing watched');
    assert.strictEqual(orderOf(w, 'close #5').length, 1, 'the close ran');
  });
});
