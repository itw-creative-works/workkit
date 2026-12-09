// Tests for workflow/workkit.js's command logs: each command that does work writes
// one whole run to a file, plain text ending on `workkit <command>: exit <code>`,
// a machine command to ~/.workkit/logs/ and a repo command to the repo's log
// folder, while the terminal, the code and an answer on stdin stay the command's
// own; the quick commands write none, a secret step reaches the terminal alone,
// and a terminal step stays out of the log only at a terminal. The shared
// prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const { isDeepStrictEqual, stripVTControlCharacters } = require('util');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, seeded, run, start, SPAWN_DEADLINE, waitTimedOut,
} = require('../../lib/harness');
const {
  NODE_DIR, jsPath, joinPath, homeEnv, stubToolJs,
} = require('../../lib/platform');
const { atTerminal, NO_TERMINAL } = require('../../lib/terminal');
const { OPT_IN_SHAPES } = require('../../lib/git-repo');
const { takeSnapshot } = require('../../lib/red-snapshot');
const { deviceFlowRoutes, hostsOf, startServer } = require('../../lib/identity');
const {
  WORKFLOW_DIR, CLI, mkWorld, runCli, mkRepo, mkSetupKit, mkKit, seedSettings, signInEnv, SLUG, HOME,
} = require('./helpers');

/** A scratch machine whose machine folder is its home's `.workkit`, the `~/.workkit` the logs go under. */
const mkMachine = (opts) => {
  const world = mkWorld(opts);
  const workflowHome = path.join(world.home, '.workkit');
  return { ...world, workflowHome, env: { ...world.env, WORKFLOW_HOME: workflowHome } };
};

const machineLog = (world, name) => path.join(world.home, '.workkit', 'logs', name);

// A terminal's answers: the repo question answered yes, any other yes/no question no.
const ANSWERS = [['to the issue workflow\\? \\[y/N\\] ', 'y'], ['\\[[yYnN]/[yYnN]\\] $', 'n']];

// A committed repo holding <files>, built once per shape.
const seedRepo = seeded((seed, files) => {
  const repo = path.join(seed, 'repo');
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
    fs.writeFileSync(path.join(repo, rel), body);
  }
  const env = homeEnv(mkTmp('command-logs-git-home-'), { PATH: process.env.PATH });
  for (const args of [['init', '-q', '-b', 'main'], ['config', 'user.email', 'test@example.com'], ['config', 'user.name', 'Test'],
    ['add', '-A'], ['commit', '-q', '-m', 'seed']]) {
    const res = run('git', args, { cwd: repo, env });
    if (res.status !== 0) throw new Error(`git ${args.join(' ')}: ${res.stderr}`);
  }
});

/**
 * A scratch machine and a copy of the seeded repo holding <files>, which ignores
 * `.workkit/`, so the repo's log folder is its `.workkit/logs/`; `repoEnv` puts node on PATH.
 */
const mkRepoWorld = (files) => {
  const world = mkMachine();
  const dir = mkTmp('command-logs-repo-');
  seedRepo(dir, { '.gitignore': 'node_modules/\n.workkit/*\n', ...files });
  const repo = path.join(dir, 'repo');
  const git = (...args) => run('git', args, { cwd: repo, env: world.env }).stdout;
  return {
    ...world, dir, repo, git, repoEnv: { PATH: joinPath(NODE_DIR, world.env.PATH) },
  };
};

const repoLog = (w, name) => path.join(w.repo, '.workkit', 'logs', name);
const readOr = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
const linesOf = (text) => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));

/**
 * <log> is the call's printed lines as a terminal leaves them, a CRLF's end
 * dropped, then <closing>: the same lines as the call, sorted, and one more.
 * A tee per stream writes the log, so how the two interleave goes unasserted.
 */
const holdsTheCall = (log, { out, err }, closing, what) => {
  assert.notStrictEqual(log, null, `${what}: the log was written`);
  const lines = linesOf(log);
  assert.strictEqual(lines[lines.length - 1], closing, `${what}: the log's last line, got: ${JSON.stringify(log)}`);
  const printed = [...linesOf(out), ...linesOf(err)].map((line) => line.replace(/\r$/, '')).sort();
  assert.deepStrictEqual(lines.slice(0, -1).sort(), printed, `${what}: the log holds the lines the call printed and no other, log: ${JSON.stringify(log)}, call: ${JSON.stringify(out + err)}`);
};

const PKG = (name, version) => `${JSON.stringify({ name, version, private: false, files: ['dist'] })}\n`;
const shipPlan = (w, args = []) => runCli(w, ['ship', 'plan', ...args], { cwd: w.repo, env: w.repoEnv });

describe('workkit-cli: the machine commands log to ~/.workkit/logs/', () => {
  test('workkit doctor: doctor.log holds the lines the call printed, no escape byte, then workkit doctor: exit 0', () => {
    const world = mkMachine({ pluginInstalled: false, ghAuthed: false });
    const call = runCli(world, ['doctor']);
    assert.strictEqual(call.code, 0, `a report is exit 0, got: ${call.said}`);
    assert.ok(call.said.includes('gh auth login'), `the call prints its report, got: ${call.said}`);
    const log = readOr(machineLog(world, 'doctor.log'));
    assert.ok(log !== null && !log.includes('\x1b'), `doctor.log is written, plain, got: ${JSON.stringify(log)}`);
    holdsTheCall(log, call, 'workkit doctor: exit 0', 'doctor');
  });

  test('workkit doctor with color forced on: the call\'s output holds color codes, doctor.log holds the same lines with none', () => {
    const world = mkMachine({ pluginInstalled: false, ghAuthed: false });
    // The voice's gate forced on: WORKKIT_COLOR in place of a terminal, and a TERM that takes color.
    const call = runCli(world, ['doctor'], { env: { WORKKIT_COLOR: '1', TERM: 'xterm' } });
    assert.ok(call.said.includes('\x1b['), `the terminal gets its color, got: ${JSON.stringify(call.said)}`);
    const log = readOr(machineLog(world, 'doctor.log'));
    assert.ok(log !== null && !log.includes('\x1b'), `doctor.log holds no escape byte, got: ${JSON.stringify(log)}`);
    holdsTheCall(log, { out: stripVTControlCharacters(call.out), err: stripVTControlCharacters(call.err) }, 'workkit doctor: exit 0', 'doctor in color');
  });

  test('workkit setup running its publish step: setup.log holds the publish lines and no publish.log is written', () => {
    const world = mkMachine();
    const { script } = mkSetupKit();
    seedSettings(world, { repo: 'owner/workkit', publish: true, url: null });
    const call = runCli(world, ['setup'], { script });
    assert.strictEqual(call.code, 0, `exit 0, got: ${call.said}`);
    const log = readOr(machineLog(world, 'setup.log'));
    assert.notStrictEqual(log, null, 'setup.log is written');
    const published = linesOf(log).filter((l) => /^\s*\S+ publish: /.test(l));
    assert.ok(published.length > 0, `setup.log holds the publish step's lines, got: ${JSON.stringify(log)}`);
    assert.strictEqual(linesOf(log).pop(), 'workkit setup: exit 0', 'and ends on setup\'s closing line');
    assert.strictEqual(fs.existsSync(machineLog(world, 'publish.log')), false, 'the inner publish writes no log of its own');
  });
});

describe('workkit-cli: the repo commands log to the repo\'s log folder', () => {
  test('workkit ship plan: ship-plan.log holds the run; a plan that exits 1 exits 1 and its log ends exit 1', () => {
    const green = mkRepoWorld({ 'package.json': PKG('widget', '1.0.0') });
    const ok = shipPlan(green);
    assert.strictEqual(ok.code, 0, `a plan is exit 0, got: ${ok.said}`);
    assert.ok(ok.out.includes('publish widget 1.0.0 unscoped'), `the call prints the plan, got: ${ok.said}`);
    holdsTheCall(readOr(repoLog(green, 'ship-plan.log')), ok, 'workkit ship plan: exit 0', 'a plan');

    const red = mkRepoWorld({ 'package.json': PKG('widget', '1.0') });
    const refused = shipPlan(red);
    assert.strictEqual(refused.code, 1, `the step's own code, got: ${refused.said}`);
    holdsTheCall(readOr(repoLog(red, 'ship-plan.log')), refused, 'workkit ship plan: exit 1', 'a refused plan');
  });

  test('workkit proof red: proof-red.log holds the command\'s lines and the verdict', () => {
    const testOf = (value) => `const x = require('../src/x');\nif (x !== ${value}) throw new Error('x is ' + x);\n`;
    const w = mkRepoWorld({ 'src/x.js': 'module.exports = 1;\n', 'tests/x.test.js': testOf(1) });
    takeSnapshot(w);
    fs.writeFileSync(path.join(w.repo, 'src', 'x.js'), 'module.exports = 2;\n');
    fs.writeFileSync(path.join(w.repo, 'tests', 'x.test.js'), testOf(2));
    const call = runCli(w, ['proof', 'red', 'src/x.js', '--', 'node', 'tests/x.test.js'], { cwd: w.repo, env: w.repoEnv });
    assert.strictEqual(call.code, 0, `a red verdict is exit 0, got: ${call.said}`);
    const log = readOr(repoLog(w, 'proof-red.log'));
    holdsTheCall(log, call, 'workkit proof red: exit 0', 'proof red');
    assert.ok(linesOf(log).some((l) => l.includes('x is 1')), `the command's own lines, got: ${JSON.stringify(log)}`);
    assert.ok(linesOf(log).includes('red-proof: red'), `and the verdict, got: ${JSON.stringify(log)}`);
  });

  test('two workkit ship plan runs at once in one repo: ship-plan.log is one run\'s whole output', async (t) => {
    const w = mkRepoWorld({ 'package.json': PKG('widget', '1.0.0'), 'sub/package.json': PKG('gadget', '2.0.0') });
    // Loaded by every node of the runs, it holds the plan program alone until the
    // go file, so both runs are live together.
    const held = path.join(w.dir, 'held');
    const hold = path.join(w.dir, 'hold-plan.js');
    fs.mkdirSync(held);
    fs.writeFileSync(hold, [
      "const fs = require('fs');",
      "const path = require('path');",
      "if (path.basename(process.argv[1] || '') === 'plan.js') {",
      `  fs.writeFileSync(path.join(${jsPath(held)}, \`plan.\${process.pid}\`), '');`,
      `  const { pause } = require(${jsPath(path.join(WORKFLOW_DIR, 'lib', 'pause.js'))});`,
      `  while (!fs.existsSync(path.join(${jsPath(held)}, 'go'))) pause(0.05);`,
      '}',
    ].join('\n'));
    const env = { ...w.env, ...w.repoEnv, NODE_OPTIONS: `--require ${JSON.stringify(hold.replace(/\\/g, '/'))}` };
    const calls = [[], ['--dir', 'sub']].map((args) => start(process.execPath, [CLI, 'ship', 'plan', ...args], { cwd: w.repo, env, input: '' }));
    const holding = () => fs.readdirSync(held).filter((n) => n.startsWith('plan.')).length;
    try {
      await t.waitFor(() => assert.ok(holding() >= 1, `no plan started; said: ${calls.map((c) => c.output()).join(' | ')}`), { timeout: SPAWN_DEADLINE });
      // A logger that runs them one at a time is still within the case: the second may not start yet,
      // so a wait that times out stands.
      await t.waitFor(() => assert.strictEqual(holding(), 2), { timeout: 5000 }).catch((err) => { if (!waitTimedOut(err)) throw err; });
      fs.writeFileSync(path.join(held, 'go'), '');
      const ends = await Promise.all(calls.map((c) => c.done));
      assert.deepStrictEqual(ends.map((e) => e.status), [0, 0], `both plans exit 0, said: ${calls.map((c) => c.output()).join(' | ')}`);
    } finally {
      fs.writeFileSync(path.join(held, 'go'), '');
      await Promise.all(calls.map((c) => c.end('SIGKILL')));
    }
    assert.ok(calls[0].stdout().includes('widget') && calls[1].stdout().includes('gadget'), 'the two runs print different plans');
    const log = readOr(repoLog(w, 'ship-plan.log'));
    assert.notStrictEqual(log, null, 'ship-plan.log is written');
    const body = linesOf(log).slice(0, -1).sort();
    const runs = calls.map((c) => [...linesOf(c.stdout()), ...linesOf(c.stderr())].sort());
    assert.ok(runs.some((run) => isDeepStrictEqual(run, body)), `the log is one run's lines whole, got: ${JSON.stringify(log)}`);
    assert.strictEqual(linesOf(log).pop(), 'workkit ship plan: exit 0', 'ending on one closing line');
  });

  test('a second run of one command: the log is the second run\'s alone', () => {
    const w = mkRepoWorld({ 'package.json': PKG('widget', '1.0.0') });
    assert.strictEqual(shipPlan(w).code, 0, 'the first run is exit 0');
    fs.writeFileSync(path.join(w.repo, 'package.json'), PKG('widget', '2.0.0'));
    const second = shipPlan(w);
    assert.ok(second.out.includes('publish widget 2.0.0 unscoped'), `the second run prints its own plan, got: ${second.said}`);
    holdsTheCall(readOr(repoLog(w, 'ship-plan.log')), second, 'workkit ship plan: exit 0', 'the second run');
  });
});

describe('workkit-cli: ship commit reads its message on stdin through the log', () => {
  const MESSAGE = 'docs: note the change\n\nThe body says why.\n';
  // A repo opted in, a change staged.
  const stagedWorld = () => {
    const w = mkRepoWorld({ '.workkit/settings.json': OPT_IN_SHAPES.current });
    fs.writeFileSync(path.join(w.repo, 'note.md'), '# note\n');
    w.git('add', 'note.md');
    return w;
  };
  const headOf = (w) => w.git('rev-parse', 'HEAD').trim();

  test('workkit ship commit on a pipe, the message on stdin: the commit holds the message, and ship-commit.log ends exit 0', () => {
    const w = stagedWorld();
    const before = headOf(w);
    const res = run(process.execPath, [CLI, 'ship', 'commit'], { cwd: w.repo, env: { ...w.env, ...w.repoEnv }, input: MESSAGE });
    assert.strictEqual(res.status, 0, `exit 0, said: ${res.stdout}${res.stderr}`);
    assert.notStrictEqual(headOf(w), before, 'a commit landed');
    assert.strictEqual(w.git('log', '-1', '--format=%B'), `${MESSAGE}\n`, 'HEAD holds the message given on stdin');
    const log = readOr(repoLog(w, 'ship-commit.log'));
    assert.strictEqual(log !== null && linesOf(log).pop(), 'workkit ship commit: exit 0', `ship-commit.log ends on its closing line, got: ${JSON.stringify(log)}`);
  });

  test('workkit ship commit at a terminal with no stdin of its own: the stdin line, exit 2, HEAD unchanged', { skip: NO_TERMINAL }, () => {
    const w = stagedWorld();
    const before = headOf(w);
    const res = atTerminal(CLI, ['ship', 'commit'], { cwd: w.repo, env: { ...w.env, ...w.repoEnv }, answers: ANSWERS });
    assert.strictEqual(res.status, 2, `exit 2, said: ${res.stdout}${res.stderr}`);
    const shown = res.stdout.split('\n').map((l) => l.replace(/\r$/, ''));
    assert.strictEqual(shown.includes('ship-commit: the message goes on stdin, as a quoted here-doc; nothing was committed'), true, `the stdin line, said: ${res.stdout}`);
    assert.strictEqual(headOf(w), before, 'HEAD did not move');
  });
});

describe('workkit-cli: what writes no log, and what a log leaves alone', () => {
  test('workkit help, workkit state and workkit note write no log file', () => {
    const w = mkRepoWorld({ '.workkit/settings.json': OPT_IN_SHAPES.current });
    const logs = () => [w.home, w.repo].flatMap((root) => fs.readdirSync(root, { recursive: true })
      .map(String).filter((p) => !p.startsWith('.git') && /\.log\b/.test(p)).map((p) => path.join(root, p)));
    const before = logs();
    for (const args of [['help'], ['state'], ['note', 'a', 'thing']]) {
      const call = runCli(w, args, { cwd: w.repo, env: w.repoEnv });
      assert.strictEqual(call.code, 0, `workkit ${args[0]} is exit 0, got: ${call.said}`);
    }
    assert.deepStrictEqual(logs().filter((p) => !before.includes(p)), [], 'no log file was written');
  });

  test('workkit setup at a terminal: the question it asks gets the answer typed on stdin', { skip: NO_TERMINAL }, () => {
    const world = mkMachine();
    const { script } = mkSetupKit();
    const repo = mkRepo();
    const res = atTerminal(script, ['setup'], { cwd: repo, env: world.env, answers: ANSWERS });
    assert.strictEqual(res.status, 0, `setup at a terminal is exit 0, said: ${res.stdout}${res.stderr}`);
    const settings = readOr(path.join(repo, '.workkit', 'settings.json'));
    assert.ok(settings !== null && JSON.parse(settings).enabled === true, `the yes typed at the question enabled the repo, said: ${res.stdout}`);
  });
});

describe('workkit-cli: a secret step runs outside the log', () => {
  // The stand-in for the secret.
  const SECRET = 'FAKEsecretMARKERvalue0123456789';

  test('workkit setup --token at a terminal: the terminal shows the minted secret, setup.log does not hold it', { skip: NO_TERMINAL }, () => {
    // A home repo whose Claude token is young, so the flag re-mints it; the mint draws the secret last.
    const world = mkMachine({ secrets: [{ name: 'CLAUDE_CODE_OAUTH_TOKEN', days: 3 }] });
    seedSettings(world, { repo: HOME, publish: false, url: null });
    stubToolJs(world.bin, 'claude',
      `if (process.argv[2] === 'setup-token') process.stdout.write(${JSON.stringify(`Paste the authorization code here:\n${SECRET}\n`)});`);
    const { script } = mkKit(SLUG);
    const res = atTerminal(script, ['setup', '--token'], { cwd: world.root, env: world.env, answers: ANSWERS });
    const log = readOr(machineLog(world, 'setup.log'));
    assert.ok(res.stdout.includes(SECRET), `the terminal shows the mint's screen, said: ${res.stdout}${res.stderr}`);
    assert.notStrictEqual(log, null, 'setup.log is written');
    assert.strictEqual(log.includes(SECRET), false, `setup.log holds no part of the secret, got: ${JSON.stringify(log)}`);
  });

  // The device sign-in's stand-in GitHub, and the device-code requests it got.
  const signInServer = (t, world) => startServer(t, deviceFlowRoutes({ userCode: 'LOGX-0540', accessToken: 'ghu_fromlog', login: 'hubot' }), world.root);
  const deviceAsks = (server) => server.requests().filter((r) => r.method === 'POST' && r.url === '/login/device/code');

  test('workkit setup --login: the device sign-in\'s one-time code shows in the call\'s output and is not in setup.log', async (t) => {
    const world = mkMachine();
    const { script } = mkSetupKit();
    const repo = mkRepo({ optIn: true });
    const server = await signInServer(t, world);
    try {
      const call = runCli(world, ['setup', '--login'], { cwd: repo, script, env: signInEnv(world, { extra: hostsOf(server) }) });
      assert.strictEqual(call.code, 0, `the sign-in finishes, exit 0, got: ${call.said}`);
      assert.ok(call.said.includes('LOGX-0540'), `the call shows the code, got: ${call.said}`);
      assert.strictEqual(deviceAsks(server).length, 1, `the device flow ran, got: ${JSON.stringify(server.requests())}`);
      assert.strictEqual(call.said.includes('\x1b]workkit:secret:'), false, `no mark byte reaches the call's output, got: ${JSON.stringify(call.said)}`);
      const log = readOr(machineLog(world, 'setup.log'));
      assert.notStrictEqual(log, null, 'setup.log is written');
      assert.strictEqual(log.includes('LOGX-0540'), false, `setup.log holds no part of the code, got: ${JSON.stringify(log)}`);
      assert.match(log, /^workkit: .*sign-in.* not in this log$/m, `setup.log holds the note line, got: ${JSON.stringify(log)}`);
    } finally {
      await server.close();
    }
  });

  test('workkit setup --login at a terminal: the device sign-in\'s one-time code shows on the terminal and is not in setup.log', { skip: NO_TERMINAL }, async (t) => {
    const world = mkMachine();
    const { script } = mkSetupKit();
    const repo = mkRepo({ optIn: true });
    const server = await signInServer(t, world);
    try {
      const res = atTerminal(script, ['setup', '--login'], { cwd: repo, env: { ...world.env, ...signInEnv(world, { extra: hostsOf(server) }) }, answers: ANSWERS });
      assert.strictEqual(res.status, 0, `the sign-in finishes, exit 0, said: ${res.stdout}${res.stderr}`);
      assert.ok(res.stdout.includes('LOGX-0540'), `the terminal shows the code, said: ${res.stdout}`);
      const log = readOr(machineLog(world, 'setup.log'));
      assert.notStrictEqual(log, null, 'setup.log is written');
      assert.strictEqual(log.includes('LOGX-0540'), false, `setup.log holds no part of the code, got: ${JSON.stringify(log)}`);
    } finally {
      await server.close();
    }
  });
});

describe('workkit-cli: a terminal step runs outside the log only at a terminal', () => {
  // A deploy script that says whether its stdout is a terminal, in Node so every platform's npm runs it alike.
  const DEPLOYS = {
    '.workkit/settings.json': `${JSON.stringify({ enabled: true })}\n`,
    'tty.js': "console.log(process.stdout.isTTY ? 'stdout-is: tty' : 'stdout-is: pipe');\n",
    'package.json': `${JSON.stringify({ name: 'fixture', private: true, scripts: { deploy: 'node tty.js' } })}\n`,
  };
  const deployWorld = () => {
    const w = mkRepoWorld(DEPLOYS);
    const npmrc = path.join(w.dir, 'npmrc');
    // npm's own wait frame, drawn on a terminal under load, would land in front of the script's line.
    fs.writeFileSync(npmrc, 'progress=false\n');
    return { ...w, deployEnv: { ...w.env, ...w.repoEnv, NPM_CONFIG_USERCONFIG: npmrc } };
  };

  test('workkit ship deploy at a terminal: the script sees a terminal, its line is on the terminal and not in ship-deploy.log', { skip: NO_TERMINAL }, () => {
    const w = deployWorld();
    const res = atTerminal(CLI, ['ship', 'deploy'], { cwd: w.repo, env: w.deployEnv, answers: ANSWERS });
    assert.strictEqual(res.status, 0, `exit 0, said: ${res.stdout}${res.stderr}`);
    // Whole lines only, so no line npm echoes around the script can stand in for its answer.
    const shown = res.stdout.split('\n').map((l) => l.replace(/\r$/, ''));
    assert.ok(shown.includes('stdout-is: tty'), `the deploy script ran on the terminal, said: ${res.stdout}`);
    const log = readOr(repoLog(w, 'ship-deploy.log'));
    assert.notStrictEqual(log, null, 'ship-deploy.log is written');
    assert.deepStrictEqual(linesOf(log).filter((l) => /^stdout-is: /.test(l)), [], `ship-deploy.log holds none of the script's output, got: ${JSON.stringify(log)}`);
    assert.strictEqual(linesOf(log).pop(), 'workkit ship deploy: exit 0', 'and ends on the closing line');
  });

  test('workkit ship deploy on a pipe: the script sees a pipe, and the output and ship-deploy.log both hold its line', () => {
    const w = deployWorld();
    const call = runCli(w, ['ship', 'deploy'], { cwd: w.repo, env: w.deployEnv });
    assert.strictEqual(call.code, 0, `exit 0, got: ${call.said}`);
    assert.ok(call.out.split('\n').includes('stdout-is: pipe'), `the output holds the script's line, got: ${call.said}`);
    const log = readOr(repoLog(w, 'ship-deploy.log'));
    assert.ok(linesOf(log || '').includes('stdout-is: pipe'), `and so does ship-deploy.log, got: ${JSON.stringify(log)}`);
  });
});
