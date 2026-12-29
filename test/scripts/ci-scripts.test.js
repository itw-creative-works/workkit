// Tests for the scripts the kit's reusable ci.yml runs beside a repo's checkout:
// .github/scripts/ci-env.js (the variables it appends to GITHUB_ENV), ci-node-version.js
// (the Node version), ci-hooks.js (the repo's beforeInstall and afterInstall hooks),
// ci-os.js (the runners), ci-install.js (the install) and ci-test.js (the suite).
// Each runs for real under this Node, given a scratch repo, from a folder outside it
// or, as the workflow starts the install, from the repo's root.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, WORKKIT_DIR, SPAWN_TIMEOUT,
} = require('../lib/harness');
const {
  NODE_DIR, RUN_JS, EMPTY_PATH, shellPath, stubToolJs, joinPath, homeEnv, basePathWithout, spawnSync,
} = require('../lib/platform');
const {
  recordArgvJs, readArgv, eqArgv, fmtCalls,
} = require('../lib/argv-log');
const { enabledWith } = require('../lib/ship-world');
const { mkOriginRepo } = require('../lib/git-repo');

const SCRIPTS = path.join(__dirname, '..', '..', '.github', 'scripts');

/** A scratch world: a repo folder, a home, a folder to start from, a bin for stubs. */
const mkWorld = (files = {}) => {
  const dir = mkTmp('ci-scripts-');
  const w = {
    dir,
    repo: path.join(dir, 'repo'),
    home: path.join(dir, 'home'),
    away: path.join(dir, 'away'),
    bin: path.join(dir, 'bin'),
  };
  for (const d of [w.repo, w.home, w.away, w.bin]) fs.mkdirSync(d, { recursive: true });
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(w.repo, rel)), { recursive: true });
    fs.writeFileSync(path.join(w.repo, rel), body);
  }
  w.read = (rel) => {
    const file = path.join(w.repo, rel);
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  };
  return w;
};

// A Linux runner carries xvfb-run in /usr/bin, so every case starts from a PATH
// without it, built once, and the xvfb cases put their stub first.
let mirror = null;
const basePath = () => {
  if (!mirror) mirror = joinPath(basePathWithout(mkTmp('ci-scripts-'), 'xvfb-run'), NODE_DIR);
  return mirror;
};

/** `node .github/scripts/<name> <args>` (default the repo) from `cwd` (default a folder outside the repo); `all` is stdout then stderr. */
const run = (w, name, {
  PATH = basePath(), env = {}, args = [w.repo], cwd = w.away,
} = {}) => {
  const res = spawnSync(process.execPath, [path.join(SCRIPTS, name), ...args], {
    cwd,
    env: homeEnv(w.home, { ...env, PATH, NPM_CONFIG_UPDATE_NOTIFIER: 'false' }),
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT,
  });
  assert.notStrictEqual(res.status, null, `${name} finished (no timeout): ${res.error || ''}`);
  const out = res.stdout || '';
  const err = res.stderr || '';
  return { code: res.status, out, err, all: out + err };
};

// A GitHub Actions runner as it tells itself, which is where ci-hooks.js runs.
const RUNNER = { CI: 'true', GITHUB_ACTIONS: 'true' };

/**
 * `node .github/scripts/ci-hooks.js <event> <repo>` on a RUNNER (`env` laid over
 * it), from a folder outside the repo: its exit, and both streams in one file in
 * the order written (`all`).
 */
const hooks = (w, event, { PATH = basePath(), env = {} } = {}) => {
  const outFile = path.join(w.dir, `ci-hooks-${event}.log`);
  const fd = fs.openSync(outFile, 'w');
  let res;
  try {
    res = spawnSync(process.execPath, [path.join(SCRIPTS, 'ci-hooks.js'), event, w.repo], {
      cwd: w.away,
      env: homeEnv(w.home, { ...RUNNER, ...env, PATH }),
      stdio: ['ignore', fd, fd],
      timeout: SPAWN_TIMEOUT,
    });
  } finally {
    fs.closeSync(fd);
  }
  assert.notStrictEqual(res.status, null, `ci-hooks.js finished (no timeout): ${res.error || ''}`);
  return { code: res.status, all: fs.readFileSync(outFile, 'utf8') };
};

const SETTINGS = `${WORKKIT_DIR}/settings.json`;
/** The repo's settings text: workkit on, `hooks` as given. */
const settings = (hooks) => ({ [SETTINGS]: `${JSON.stringify({ enabled: true, ...(hooks ? { hooks } : {}) })}\n` });

/** A package.json whose test script writes ran.txt and exits `code`. */
const withTestScript = (code = 0) => ({
  'package.json': `${JSON.stringify({
    name: 'fixture',
    private: true,
    scripts: { test: `node -e "require('fs').writeFileSync('ran.txt', 'ran'); process.exit(${code})"` },
  })}\n`,
});

// A stand-in, not the real xvfb-run: a Mac has none, and this is the only way to see
// the wrapper there. It records its argv, then runs the command after `-a`, passing its exit on.
const xvfbStub = (w) => {
  const log = path.join(w.dir, 'xvfb-argv.log');
  stubToolJs(w.bin, 'xvfb-run', [
    recordArgvJs(JSON.stringify(log)),
    'const args = process.argv.slice(2);',
    "if (args[0] === '-a') args.shift();",
    `const res = require(${JSON.stringify(RUN_JS)}).spawnSync(args[0], args.slice(1), { stdio: 'inherit' });`,
    'process.exit(res.status === null ? 1 : res.status);',
  ].join('\n'));
  return { PATH: joinPath(w.bin, basePath()), calls: () => readArgv(log) };
};

/** A scratch file holding `seed`, as the runner's GITHUB_ENV or GITHUB_OUTPUT file; `read()` is its text. */
const runnerFile = (w, name, seed = 'seed=1\n') => {
  const file = path.join(w.dir, name);
  fs.writeFileSync(file, seed);
  return { file, seed, read: () => fs.readFileSync(file, 'utf8') };
};

/** ci-node-version.js over `files`: the version line it appended after the output file's seed, or its failure. */
const nodeVersion = (files) => {
  const w = mkWorld(files);
  const output = runnerFile(w, 'github-output');
  const res = run(w, 'ci-node-version.js', { env: { GITHUB_OUTPUT: output.file } });
  assert.strictEqual(res.code, 0, `${JSON.stringify(files)}: exit 0, got: ${res.all}`);
  const text = output.read();
  assert.ok(text.startsWith(output.seed), `${JSON.stringify(files)}: appended after the file's own lines, got: ${JSON.stringify(text)}`);
  return text.slice(output.seed.length);
};

describe('ci-node-version.js: which Node the job sets up, appended to GITHUB_OUTPUT', () => {
  test('a root .nvmrc is the version, over a root .node-version', () => {
    assert.strictEqual(nodeVersion({ '.nvmrc': '20.11.1\n', '.node-version': '18.19.0\n' }), 'version=20.11.1\n', 'the .nvmrc value');
  });

  test('only a root .node-version: its value', () => {
    assert.strictEqual(nodeVersion({ '.node-version': '22.3.0\n' }), 'version=22.3.0\n', 'the .node-version value');
  });

  test('neither at the root, a targets/web/.nvmrc below it: lts/*', () => {
    assert.strictEqual(nodeVersion({ 'targets/web/.nvmrc': '20\n' }), 'version=lts/*\n', 'no folder below the root is read');
  });

  test('nvm\'s spellings: vN/* and vN are N; lts/*, node and a plain version pass through', () => {
    const forms = [
      ['v22/*\n', '22'], ['v22\n', '22'], ['v20.11.1\n', '20.11.1'], ['lts/*\n', 'lts/*'], ['node\n', 'node'],
      ['22.3.0\n', '22.3.0'], ['lts/iron\n', 'lts/iron'],
    ];
    for (const [body, want] of forms) {
      assert.strictEqual(nodeVersion({ '.nvmrc': body }), `version=${want}\n`, `${JSON.stringify(body)}: the version setup-node takes`);
    }
  });

  test('blank and comment lines are skipped, a trailing comment and a CR stripped', () => {
    const forms = [
      ['\n# the version\n\nv22/*\n', '22'], ['  v22/* # current LTS\r\n', '22'], ['20 # pinned\n', '20'],
      ['\r\n#only\r\n18\r\n', '18'],
    ];
    for (const [body, want] of forms) {
      assert.strictEqual(nodeVersion({ '.nvmrc': body }), `version=${want}\n`, `${JSON.stringify(body)}`);
    }
    assert.strictEqual(nodeVersion({ '.nvmrc': '# nothing\n\n', '.node-version': '21\n' }), 'version=21\n', 'an .nvmrc of comments alone falls through to .node-version');
  });

  test('GITHUB_OUTPUT unset: the line naming it, exit 1', () => {
    const { code, all } = run(mkWorld({ '.nvmrc': '22\n' }), 'ci-node-version.js');
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.ok(all.split(/\r?\n/).includes('ci-node-version: GITHUB_OUTPUT names no file'), `the line, got: ${all}`);
  });
});

describe('ci-env.js: the variables a job\'s later steps read, appended to GITHUB_ENV', () => {
  test('node appends exactly WORKKIT_NODE=<the Node that ran it>, never the first node on PATH', () => {
    const w = mkWorld();
    stubToolJs(w.bin, 'node', 'process.exit(0);');
    const env = runnerFile(w, 'github-env');
    const { code, all } = run(w, 'ci-env.js', { args: ['node'], PATH: joinPath(w.bin, basePath()), env: { GITHUB_ENV: env.file } });
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(env.read(), `${env.seed}WORKKIT_NODE=${process.execPath}\n`, 'the seed, then the one line');
  });

  test('temp appends TEMP= and TMPDIR=, each the runner\'s temp folder', () => {
    const w = mkWorld();
    const runnerTemp = path.join(w.dir, 'runner temp');
    const env = runnerFile(w, 'github-env');
    const { code, all } = run(w, 'ci-env.js', { args: ['temp'], env: { GITHUB_ENV: env.file, RUNNER_TEMP: runnerTemp } });
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(env.read(), `${env.seed}TEMP=${runnerTemp}\nTMPDIR=${runnerTemp}\n`, 'the seed, then the two lines');
  });

  test('another word, no word, GITHUB_ENV unset or temp with no RUNNER_TEMP: exit 1, nothing appended', () => {
    const w = mkWorld();
    const shapes = {
      'another word': { args: ['path'], set: true, line: true },
      'no word': { args: [], set: true, line: true },
      'GITHUB_ENV unset': { args: ['node'], set: false, says: 'ci-env: GITHUB_ENV names no file' },
      'temp with no RUNNER_TEMP': { args: ['temp'], set: true },
    };
    for (const [name, { args, set, line, says }] of Object.entries(shapes)) {
      const env = runnerFile(w, 'github-env');
      const { code, all } = run(w, 'ci-env.js', { args, env: set ? { GITHUB_ENV: env.file } : {} });
      assert.strictEqual(code, 1, `${name}: exit 1, got: ${all}`);
      assert.strictEqual(env.read(), env.seed, `${name}: nothing appended`);
      if (line) assert.strictEqual(all.trim().split(/\r?\n/).length, 1, `${name}: one usage line, got: ${all}`);
      if (says) assert.ok(all.split(/\r?\n/).includes(says), `${name}: the line, got: ${all}`);
    }
  });
});

// An npm ahead of the real one on PATH, recording each start and exiting `exit`.
const npmStandIn = (w, exit = 0) => {
  const log = path.join(w.dir, 'npm.argv');
  stubToolJs(w.bin, 'npm', `${recordArgvJs(JSON.stringify(log))}\nprocess.exit(${exit});`);
  return { PATH: joinPath(w.bin, basePath()), calls: () => readArgv(log) };
};

/** ci-install.js started as the workflow starts it, from the repo's root, with no argument. */
const install = (w, npm) => run(w, 'ci-install.js', { PATH: npm.PATH, args: [], cwd: w.repo });

describe('ci-install.js: the install the lockfile picks, on PATH\'s npm', () => {
  test('a lockfile starts npm ci, a package.json alone npm install, each once', () => {
    const shapes = [
      ['a lockfile', { 'package.json': '{}\n', 'package-lock.json': '{}\n' }, ['ci', '--no-audit', '--no-fund']],
      ['a package.json alone', { 'package.json': '{}\n' }, ['install', '--no-audit', '--no-fund']],
    ];
    for (const [name, files, want] of shapes) {
      const w = mkWorld(files);
      const npm = npmStandIn(w);
      const { code, all } = install(w, npm);
      assert.strictEqual(code, 0, `${name}: exit 0, got: ${all}`);
      assert.strictEqual(fmtCalls(npm.calls()), fmtCalls([want]), `${name}: npm's one start`);
    }
  });

  test('neither file: npm never starts, exit 0', () => {
    const w = mkWorld();
    const npm = npmStandIn(w);
    const { code, all } = install(w, npm);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(fmtCalls(npm.calls()), '', 'no npm start');
  });

  test('npm\'s failure is the script\'s exit code', () => {
    const w = mkWorld({ 'package.json': '{}\n', 'package-lock.json': '{}\n' });
    const npm = npmStandIn(w, 7);
    const { code, all } = install(w, npm);
    assert.strictEqual(code, 7, `npm's exit 7 passed on, got: ${all}`);
    assert.strictEqual(npm.calls().length, 1, 'npm started once');
  });
});

const INSTALL_EVENTS = ['beforeInstall', 'afterInstall'];

/** The lines of `all` that open or close a log group, in order. */
const groupLines = (all) => all.split(/\r?\n/).filter((l) => l.startsWith('::group::') || l === '::endgroup::');

describe('ci-hooks.js: the repo\'s beforeInstall and afterInstall hooks, through the one mechanism', () => {
  test('two commands run in order from the repo root, each announced by its hooks: line and folded in a log group of its own', () => {
    const first = 'echo one >> order.txt';
    const second = 'echo two >> order.txt && pwd -P > where.txt';
    for (const event of INSTALL_EVENTS) {
      const w = mkWorld({ [SETTINGS]: enabledWith({ [event]: [first, second] }) });
      const { code, all } = hooks(w, event);
      assert.strictEqual(code, 0, `${event}: exit 0, got: ${all}`);
      assert.strictEqual(w.read('order.txt'), 'one\ntwo\n', `${event}: both ran, first then second`);
      assert.strictEqual(w.read('where.txt'), `${shellPath(fs.realpathSync(w.repo))}\n`, `${event}: from the repo root, not the folder the step started in`);
      for (const [i, command] of [[1, first], [2, second]]) {
        assert.ok(all.includes(`hooks: ${event} [${i}/2] ${command}`), `${event}: the [${i}/2] line, got: ${all}`);
      }
      const groups = groupLines(all);
      assert.deepStrictEqual(groups.map((l) => (l === '::endgroup::' ? l : '::group::')), ['::group::', '::endgroup::', '::group::', '::endgroup::'], `${event}: one group per command, opened and closed in order, got: ${all}`);
      assert.ok(groups[0].includes(first) && groups[2].includes(second), `${event}: each group names its command, got: ${groups.join(' | ')}`);
    }
  });

  test('the group markers go to stdout around the command\'s own output, the hooks: line to stderr', () => {
    const command = 'echo out-mark';
    const w = mkWorld(settings({ beforeInstall: [{ command }] }));
    const { code, out, err } = run(w, 'ci-hooks.js', { env: RUNNER, args: ['beforeInstall', w.repo] });
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.strictEqual(out, `::group::${command}\nout-mark\n::endgroup::\n`, 'stdout: the group, the command\'s line inside it');
    assert.strictEqual(err, `hooks: beforeInstall [1/1] ${command}\n`, 'stderr: the hooks: line alone');
  });

  test('a command that fails: the ones after it do not run, and with --go-on they do; either way the step exits 1', () => {
    const w = mkWorld({ [SETTINGS]: enabledWith({ beforeInstall: ['exit 3', 'echo two >> order.txt'] }) });
    const ranBy = (...more) => {
      const { code, all } = run(w, 'ci-hooks.js', { env: RUNNER, args: ['beforeInstall', w.repo, ...more] });
      return [code, fs.existsSync(path.join(w.repo, 'order.txt')), all.includes('hooks: beforeInstall exit 3 exited 3')];
    };
    assert.deepStrictEqual(ranBy(), [1, false, true]);
    assert.deepStrictEqual(ranBy('--go-on'), [1, true, true]);
  });

  test('a local: true entry: its skip line in its place, and the entries after it run', () => {
    const local = 'echo local >> order.txt';
    const w = mkWorld(settings({ beforeInstall: [{ command: local, local: true }, { command: 'echo two >> order.txt' }] }));
    const { code, all } = hooks(w, 'beforeInstall');
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    const skip = all.split(/\r?\n/).filter((l) => l.includes(`hooks: beforeInstall [1/2] ${local}`));
    assert.strictEqual(skip.length, 1, `the local entry's line, got: ${all}`);
    assert.ok(skip[0].includes('skipped: local only'), `it says skipped, got: ${skip[0]}`);
    assert.strictEqual(w.read('order.txt'), 'two\n', 'the local entry alone did not run');
  });

  test('each hook sees WORKKIT_EVENT and WORKKIT_REPO, and the three version variables unset', () => {
    const seen = `printf '%s\\n' "$WORKKIT_EVENT" "$WORKKIT_REPO" "\${WORKKIT_VERSION-unset}" "\${WORKKIT_TAG-unset}" "\${WORKKIT_PREVIOUS_TAG-unset}" >> seen.txt`;
    for (const event of INSTALL_EVENTS) {
      const w = mkWorld({ [SETTINGS]: enabledWith({ [event]: [seen] }) });
      mkOriginRepo(w.repo, 'https://github.com/acme/app.git');
      const { code, all } = hooks(w, event, { env: { WORKKIT_VERSION: 'outer', WORKKIT_EVENT: 'outer' } });
      assert.strictEqual(code, 0, `${event}: exit 0, got: ${all}`);
      assert.strictEqual(w.read('seen.txt'), `${event}\nacme/app\nunset\nunset\nunset\n`, `${event}: the context the hook saw`);
    }
  });

  test('a failing command: its exited line, exit 1, the later commands never run', () => {
    for (const event of INSTALL_EVENTS) {
      const w = mkWorld({ [SETTINGS]: enabledWith({ [event]: ['echo one >> order.txt', 'exit 3', 'echo three >> order.txt'] }) });
      const { code, all } = hooks(w, event);
      assert.strictEqual(code, 1, `${event}: exit 1, got: ${all}`);
      assert.ok(all.split(/\r?\n/).includes(`hooks: ${event} exit 3 exited 3`), `${event}: the exited line, got: ${all}`);
      assert.strictEqual(w.read('order.txt'), 'one\n', `${event}: the first ran, the third never did`);
    }
  });

  test('a command appending FOO=1 to $GITHUB_ENV leaves it there for the later steps', () => {
    const w = mkWorld({ [SETTINGS]: enabledWith({ beforeInstall: ['echo FOO=1 >> "$GITHUB_ENV"'] }) });
    const envFile = path.join(w.dir, 'github-env');
    fs.writeFileSync(envFile, '');
    const { code, all } = hooks(w, 'beforeInstall', { env: { GITHUB_ENV: shellPath(envFile) } });
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(fs.readFileSync(envFile, 'utf8'), 'FOO=1\n', 'the runner\'s env file holds the line');
  });

  test('no hooks for the event, or a repo not enabled: nothing runs, exit 0', () => {
    const shapes = {
      'no settings file': {},
      'settings with no hooks': settings(),
      'hooks for a ship event only': { [SETTINGS]: enabledWith({ afterRelease: ['echo ran >> ran.txt'] }) },
      '"enabled": false': { [SETTINGS]: `${JSON.stringify({ enabled: false, hooks: { beforeInstall: [{ command: 'echo ran >> ran.txt' }], afterInstall: [{ command: 'echo ran >> ran.txt' }] } })}\n` },
    };
    for (const [name, files] of Object.entries(shapes)) {
      for (const event of INSTALL_EVENTS) {
        const w = mkWorld(files);
        const { code, all } = hooks(w, event);
        assert.strictEqual(code, 0, `${name}, ${event}: exit 0, got: ${all}`);
        assert.strictEqual(w.read('ran.txt'), null, `${name}, ${event}: nothing ran`);
      }
    }
  });

  test('a repo still declaring ciSetup and ciPostInstall: neither event runs them', () => {
    const files = { [SETTINGS]: enabledWith({ ciSetup: ['echo setup >> ran.txt'], ciPostInstall: ['echo post >> ran.txt'] }) };
    for (const event of INSTALL_EVENTS) {
      const w = mkWorld(files);
      const { code, all } = hooks(w, event);
      assert.strictEqual(code, 0, `${event}: exit 0, got: ${all}`);
      assert.strictEqual(w.read('ran.txt'), null, `${event}: nothing ran`);
    }
  });
});

describe('ci-hooks.js: the event', () => {
  test('no event, or a word that is neither: exit 1 naming beforeInstall and afterInstall, nothing run', () => {
    const w = mkWorld({ [SETTINGS]: enabledWith({ afterRelease: ['echo ran >> ran.txt'] }) });
    const calls = { 'no event': [], 'afterRelease': ['afterRelease', w.repo], 'ciTeardown': ['ciTeardown', w.repo] };
    for (const [name, args] of Object.entries(calls)) {
      const { code, all } = run(w, 'ci-hooks.js', { args, env: RUNNER });
      assert.strictEqual(code, 1, `${name}: exit 1, got: ${all}`);
      assert.ok(all.includes('beforeInstall') && all.includes('afterInstall'), `${name}: both events named, got: ${all}`);
      assert.strictEqual(w.read('ran.txt'), null, `${name}: nothing ran`);
    }
  });
});

/** ci-os.js over the repo's `settings` text (none when null): its exit, its lines, and what it appended to GITHUB_OUTPUT. */
const runners = (settingsText) => {
  const w = mkWorld(settingsText === null ? {} : { [SETTINGS]: settingsText });
  const output = runnerFile(w, 'github-output');
  const res = run(w, 'ci-os.js', { env: { GITHUB_OUTPUT: output.file } });
  return { ...res, appended: output.read().slice(output.seed.length) };
};

describe('ci-os.js: the runners the suite fans out over, appended to GITHUB_OUTPUT', () => {
  test('no settings file, no ci key, ci null and ci.windows false: Linux alone, exit 0', () => {
    const shapes = {
      'no settings file': null,
      'no ci key': '{ "enabled": true }\n',
      'ci null': '{ "enabled": true, "ci": null }\n',
      'ci.windows false': '{ "enabled": true, "ci": { "windows": false } }\n',
    };
    for (const [name, text] of Object.entries(shapes)) {
      const { code, all, appended } = runners(text);
      assert.strictEqual(code, 0, `${name}: exit 0, got: ${all}`);
      assert.strictEqual(appended, 'os=["ubuntu-latest"]\n', `${name}: the one Linux runner`);
    }
  });

  test('ci.windows true: Linux and Windows', () => {
    const { code, all, appended } = runners('{ "enabled": true, "ci": { "windows": true } }\n');
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(appended, 'os=["ubuntu-latest","windows-latest"]\n', 'both runners');
  });

  test('ci.windows "yes" and ci 3: the line naming the value, exit 1, nothing appended', () => {
    const shapes = [
      ['ci.windows "yes"', '{ "ci": { "windows": "yes" } }\n', 'ci-os: ci.windows in .workkit/settings.json is true or false, got: "yes"'],
      ['ci 3', '{ "ci": 3 }\n', 'ci-os: ci in .workkit/settings.json is not an object'],
    ];
    for (const [name, text, line] of shapes) {
      const { code, all, appended } = runners(text);
      assert.strictEqual(code, 1, `${name}: exit 1, got: ${all}`);
      assert.ok(all.split(/\r?\n/).includes(line), `${name}: the line, got: ${all}`);
      assert.strictEqual(appended, '', `${name}: nothing appended`);
    }
  });

  test('a settings file that is not JSON, or not an object: the line naming the file, exit 1, nothing appended', () => {
    for (const [name, text, wanted] of [['not JSON', '{ nope\n', /^ci-os: \.workkit\/settings\.json is not valid JSON: \S/], ['an array', '[]\n', /^ci-os: \.workkit\/settings\.json is not a JSON object$/]]) {
      const { code, all, appended } = runners(text);
      assert.strictEqual(code, 1, `${name}: exit 1, got: ${all}`);
      assert.ok(all.split(/\r?\n/).some((l) => wanted.test(l)), `${name}: the line, got: ${all}`);
      assert.strictEqual(appended, '', `${name}: nothing appended`);
    }
  });
});

describe('ci-test.js: the suite', () => {
  test('a test script with xvfb-run on PATH: the suite runs as xvfb-run -a npm test', () => {
    const w = mkWorld(withTestScript());
    const xvfb = xvfbStub(w);
    const { code, all } = run(w, 'ci-test.js', { PATH: xvfb.PATH });
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(fmtCalls(xvfb.calls()), fmtCalls([['-a', 'npm', 'test']]), 'the wrapper got -a npm test');
    assert.strictEqual(w.read('ran.txt'), 'ran', 'and the repo\'s test script ran');
  });

  test('a test script without xvfb-run: plain npm test, its failure the step\'s', () => {
    const w = mkWorld(withTestScript());
    const { code, all } = run(w, 'ci-test.js');
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(w.read('ran.txt'), 'ran', 'the repo\'s test script ran');
    const red = mkWorld(withTestScript(4));
    const failed = run(red, 'ci-test.js');
    assert.notStrictEqual(failed.code, 0, `a failing suite fails the step, got ${failed.code}: ${failed.all}`);
  });

  test('a folder and words after --: npm test in that folder, its script handed exactly those words, through xvfb-run or without it; none after -- is none', () => {
    const words = ['test/a b.test.js', '--filter=two words'];
    const shapes = { 'plain': words, 'through xvfb-run': words, 'nothing after --': [] };
    for (const [name, given] of Object.entries(shapes)) {
      const w = mkWorld({
        'package.json': '{ "name": "root", "private": true, "scripts": { "test": "exit 1" } }\n',
        'pkg/package.json': '{ "name": "pkg", "private": true, "scripts": { "test": "node words.js" } }\n',
        'pkg/words.js': "require('fs').writeFileSync('words.json', JSON.stringify(process.argv.slice(2)));\n",
      });
      const PATH = name === 'through xvfb-run' ? xvfbStub(w).PATH : basePath();
      const { code, all } = run(w, 'ci-test.js', { PATH, args: [path.join(w.repo, 'pkg'), '--', ...given] });
      assert.strictEqual(code, 0, `${name}: exit 0, got: ${all}`);
      assert.deepStrictEqual(JSON.parse(w.read('pkg/words.json')), given, `${name}: the words the folder's own script got, got: ${all}`);
    }
  });

  test('no test script: one line, exit 0, nothing wrapped', () => {
    const shapes = {
      'no package.json': {},
      'a package.json with no test script': { 'package.json': '{ "name": "fixture", "private": true, "scripts": { "build": "exit 1" } }\n' },
    };
    for (const [name, files] of Object.entries(shapes)) {
      const w = mkWorld(files);
      const xvfb = xvfbStub(w);
      const { code, all } = run(w, 'ci-test.js', { PATH: xvfb.PATH });
      assert.strictEqual(code, 0, `${name}: exit 0, got: ${all}`);
      assert.strictEqual(all.trim().split('\n').length, 1, `${name}: one line, got: ${all}`);
      assert.notStrictEqual(all.trim(), '', `${name}: a line, not silence`);
      assert.strictEqual(fmtCalls(xvfb.calls()), '', `${name}: xvfb-run never called`);
    }
  });
});

// A PATH where bash cannot start: nothing but this suite's node, which runs the script.
const NO_BASH = joinPath(EMPTY_PATH, NODE_DIR);

/** A run's stderr holds no detach: line and no stack frame. */
const noStack = (err) => !err.split(/\r?\n/).some((line) => line.startsWith('detach:') || /^\s+at /.test(line));

describe('ci-hooks.js and ci-test.js: a shell that cannot start fails the step, with no stack', () => {
  test('ci-hooks.js: exit 1, nothing run, no stack', () => {
    const w = mkWorld({ [SETTINGS]: enabledWith({ beforeInstall: ['echo one >> order.txt'] }) });
    const { code, all } = hooks(w, 'beforeInstall', { PATH: NO_BASH });
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.strictEqual(w.read('order.txt'), null, 'the command never ran');
    assert.ok(noStack(all), `no detach: line and no stack, got: ${all}`);
  });

  test('ci-test.js: exit 127, no stack', () => {
    const w = mkWorld(withTestScript());
    const { code, err, all } = run(w, 'ci-test.js', { PATH: NO_BASH });
    assert.strictEqual(code, 127, `exit 127, got: ${all}`);
    assert.ok(noStack(err), `no detach: line and no stack, got: ${err}`);
  });
});

// A node and an npm ahead of the real ones on PATH, each recording its start. The
// scripts run under this suite's Node, so a command that reached it instead leaves no record.
const pathTools = (w) => {
  const logs = { node: path.join(w.dir, 'node.argv'), npm: path.join(w.dir, 'npm.argv') };
  for (const [name, log] of Object.entries(logs)) stubToolJs(w.bin, name, recordArgvJs(JSON.stringify(log)));
  return { PATH: joinPath(w.bin, basePath()), calls: (name) => readArgv(logs[name]) };
};

describe('ci-hooks.js and ci-test.js: the repo runs on PATH\'s Node, not the one that started the script', () => {
  test('a beforeInstall or afterInstall command starting node reaches PATH\'s node', () => {
    for (const event of INSTALL_EVENTS) {
      const w = mkWorld({ [SETTINGS]: enabledWith({ [event]: [`node --probe ${event}`] }) });
      const tools = pathTools(w);
      const { code, all } = hooks(w, event, { PATH: tools.PATH });
      assert.strictEqual(code, 0, `${event}: exit 0, got: ${all}`);
      const calls = tools.calls('node');
      assert.ok(calls.some((c) => eqArgv(c, ['--probe', event])), `${event}: PATH's node ran the command, got: ${fmtCalls(calls)}`);
    }
  });

  test('the suite runs as PATH\'s npm test', () => {
    const w = mkWorld(withTestScript());
    const tools = pathTools(w);
    const { code, all } = run(w, 'ci-test.js', { PATH: tools.PATH });
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    const calls = tools.calls('npm');
    assert.ok(calls.some((c) => eqArgv(c, ['test'])), `PATH's npm ran test, got: ${fmtCalls(calls)}`);
  });
});
