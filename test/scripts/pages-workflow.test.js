// Tests for the central dashboard's deploy (.github/workflows/pages.yml): built
// from tower/app by workflow/publish/build.js and deployed to this repo's own
// Pages. The shape is read off the lines, since the kit has no YAML dependency;
// the build steps' run: lines are also run, against a scratch checkout.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp,
} = require('../lib/harness');
const {
  SYSTEM_PATH, NODE_DIR, NO_RC, shellPath, homeEnv, joinPath, samePath, spawnBash, stubToolJs, jsPath, RUN_JS,
} = require('../lib/platform');
const {
  indentOf, isComment, isContent, childrenOf, runLines,
} = require('../lib/workflow-yaml');
const {
  recordArgvJs, readArgv, fmtCalls,
} = require('../lib/argv-log');
const { copyEngine } = require('./publish/helpers');

const ROOT = path.join(__dirname, '..', '..');
const PAGES = path.join(ROOT, '.github', 'workflows', 'pages.yml');

const text = () => fs.readFileSync(PAGES, 'utf8');
const lines = () => text().split('\n');

// The direct children of a block, as `key: value` with the indent dropped.
const entriesOf = (block) => {
  const real = block.filter(isContent);
  if (!real.length) return [];
  const depth = indentOf(real[0]);
  return real.filter((l) => indentOf(l) === depth).map((l) => l.trim());
};

const topLevel = (all, key) => all.indexOf(`${key}:`);

// Every line a step's shell runs, as its text.
const shellLines = () => runLines(text()).map((run) => run.text);

describe('pages.yml: when it runs and what it may touch', () => {
  test('it runs on a published release and on a manual dispatch, nothing else, with no tabs', () => {
    assert.ok(fs.existsSync(PAGES), '.github/workflows/pages.yml exists');
    const all = lines();
    assert.ok(!all.some((l) => l.includes('\t')), 'no tab characters, which YAML rejects');
    const on = topLevel(all, 'on');
    assert.notStrictEqual(on, -1, 'a top-level on: key');
    const triggers = entriesOf(childrenOf(all, on)).map((e) => e.replace(/:.*$/, ''));
    assert.deepStrictEqual(triggers.sort(), ['release', 'workflow_dispatch'], 'the two triggers');
    const release = all.findIndex((l, i) => i > on && /^\s+release:\s*$/.test(l));
    assert.deepStrictEqual(entriesOf(childrenOf(all, release)), ['types: [published]'], 'a release only once it is published');
  });

  test('its permissions are contents read, pages write and id-token write', () => {
    const all = lines();
    const blocks = all.map((l, i) => (/^\s*permissions:\s*$/.test(l) ? i : -1)).filter((i) => i !== -1);
    assert.strictEqual(blocks.length, 1, 'one permissions: block');
    assert.deepStrictEqual(entriesOf(childrenOf(all, blocks[0])).sort(), ['contents: read', 'id-token: write', 'pages: write'], 'exactly the three a Pages deploy needs');
  });

  test('one concurrency group, which never cancels a deploy in flight', () => {
    const all = lines();
    const at = all.map((l, i) => (/^\s*concurrency:/.test(l) && !isComment(l) ? i : -1)).filter((i) => i !== -1);
    assert.strictEqual(at.length, 1, 'one concurrency: key');
    // A bare `concurrency: <group>` cancels nothing; a block says so itself.
    if (/^\s*concurrency:\s*\S/.test(all[at[0]])) return;
    const block = entriesOf(childrenOf(all, at[0]));
    assert.ok(block.some((e) => /^group: \S/.test(e)), `the key names a group, got: ${block.join(', ')}`);
    const cancel = block.filter((e) => /^cancel-in-progress:/.test(e));
    assert.ok(cancel.every((e) => e === 'cancel-in-progress: false'), `a run in flight is never cancelled, got: ${cancel}`);
  });
});

describe('pages.yml: the build steps', () => {
  test('each of its three run: lines reaches the stand-in with the arguments the build gives it, the install through sfw', () => {
    // A scratch checkout: the engine copied as the publish suites copy it, and a
    // project at tower/app whose omega stub records its calls, as npm's does.
    const root = mkTmp('workkit-pages-');
    const checkout = path.join(root, 'checkout');
    const app = path.join(checkout, 'tower', 'app');
    copyEngine(checkout);
    fs.mkdirSync(path.join(app, 'targets', 'web'), { recursive: true });
    // Each call records the tool, its working folder and OMEGA_PATH_PREFIX, then its arguments.
    const log = path.join(root, 'calls.log');
    const record = (who) => [
      "const fs = require('fs');",
      "const path = require('path');",
      'const argv = process.argv.slice(2);',
      recordArgvJs(JSON.stringify(log), `[${JSON.stringify(who)}, process.cwd(), process.env.OMEGA_PATH_PREFIX || 'unset', ...argv]`),
    ];
    const bin = path.join(root, 'bin');
    const appBin = path.join(app, 'node_modules', '.bin');
    for (const dir of [bin, appBin]) fs.mkdirSync(dir, { recursive: true });
    stubToolJs(bin, 'npm', [...record('npm'),
      "if (argv[0] === '--prefix') fs.mkdirSync(path.resolve(argv[1], 'dist'), { recursive: true });"].join('\n'));
    // Socket Firewall, as its action puts it on a runner's PATH: it starts the command it is handed.
    stubToolJs(bin, 'sfw', [...record('sfw'),
      `process.exitCode = require(${jsPath(RUN_JS)}).spawnSync(argv[0], argv.slice(1), { stdio: 'inherit' }).status;`].join('\n'));
    stubToolJs(appBin, 'omega', [...record('omega'),
      "fs.mkdirSync(path.join(process.cwd(), '.omega', 'assets', 'logo'), { recursive: true });"].join('\n'));
    // pages.yml runs on Linux, where `/workkit/` reaches node as written; Git Bash
    // would rewrite that argument as a path for the native node, so it alone is left as it is.
    const env = homeEnv(path.join(root, 'home'), {
      PATH: joinPath(bin, SYSTEM_PATH, NODE_DIR),
      WORKKIT_USER_DIR: shellPath(path.join(root, 'home', '.workkit')),
      MSYS2_ARG_CONV_EXCL: '/workkit/',
    });

    const commands = shellLines();
    assert.strictEqual(commands.length, 3, `three run: lines, got: ${commands.join(' | ')}`);
    for (const command of commands) {
      const res = spawnBash([...NO_RC, '-c', command], { cwd: checkout, env, encoding: 'utf8' });
      assert.strictEqual(res.status, 0, `${command} exits 0: ${res.stdout}${res.stderr}`);
    }

    const calls = readArgv(log);
    assert.strictEqual(calls.length, 4, `sfw, then three calls: ${fmtCalls(calls)}`);
    const [firewall, install, mint, built] = calls;
    const toolAndArgs = ([who, , , ...args]) => [who, ...args];
    assert.deepStrictEqual(toolAndArgs(firewall), ['sfw', 'node', 'workflow/publish/build.js', 'install', 'tower/app'], 'Socket Firewall starts the install');
    assert.deepStrictEqual(toolAndArgs(install), ['npm', 'install'], 'the install is npm install');
    assert.deepStrictEqual(toolAndArgs(mint), ['omega', 'manage', '--service=assets'], 'the mint is the project\'s omega');
    assert.ok([install, mint].every(([, cwd]) => samePath(cwd, app, process.platform)), `both run in tower/app: ${fmtCalls(calls)}`);
    const [who, , prefix, ...words] = built;
    assert.deepStrictEqual({ who, flag: words[0], script: words.slice(2) }, { who: 'npm', flag: '--prefix', script: ['run', 'build'] }, `the build is the web target's build script: ${fmtCalls([built])}`);
    const target = path.isAbsolute(words[1]) ? words[1] : path.join(checkout, words[1]);
    assert.ok(samePath(target, path.join(app, 'targets', 'web'), process.platform), `in tower/app's web target: ${fmtCalls([built])}`);
    assert.strictEqual(prefix, '/workkit/', 'told the prefix the central copy serves at');
  });
});

describe('pages.yml: the deploy', () => {
  test('no run: line writes a home.json, a repos.json or a CNAME', () => {
    const named = shellLines().filter((l) => /home\.json|repos\.json|CNAME/.test(l));
    assert.deepStrictEqual(named, [], 'the central copy carries no home pointer, no repo list and no domain');
  });
});
