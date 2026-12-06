// The shared prologue of the tower sync and publish-wiring suites beside this
// one, in two layers, neither touching the real ~/.workkit: the sync as the
// library function it is (home/seed.js, in a node of its own), against fixture
// directories and a clone of a local bare "GitHub"; and the wiring (sync,
// install, mint, abort) end to end through publish.js with an `npm` shim and a
// stub `omega`. No omega, no network.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const { mkTmp, seeded, run } = require('../../lib/harness');
const {
  SYSTEM_PATH, NODE_DIR, jsPath, homeEnv, nodeHomeEnv, stubToolJs, joinPath,
} = require('../../lib/platform');
const {
  copyEngine, mkTowerRemote, omegaStub,
} = require('../publish/helpers');
const { recordArgvJs, readArgv } = require('../../lib/argv-log');

const REPO_ROOT = path.join(__dirname, '..', '..', '..');
const WORKFLOW_DIR = path.join(REPO_ROOT, 'workflow');
const cleanup = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} };
const git = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8' });

const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
};
const write = (file, body) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
};

/**
 * The checkout's `tower/app`, the real one's shape without its weight: a brand
 * root with targets/web, config/ and assets/, manifests carrying `file:` specs
 * into a sibling framework, and every accretion a copy must leave behind
 * (node_modules at both levels, a lockfile, .omega, dist, a .env).
 */
const mkTowerApp = (root) => {
  const app = path.join(root, 'checkout', 'tower', 'app');
  const framework = path.join(root, 'omega', 'packages');
  fs.mkdirSync(path.join(framework, 'manager'), { recursive: true });
  fs.mkdirSync(path.join(framework, 'web'), { recursive: true });

  writeJson(path.join(app, 'package.json'), {
    name: 'workkit-tower',
    private: true,
    description: 'The tower UI.',
    workspaces: ['targets/*'],
    scripts: { build: 'omega build' },
    devDependencies: { '@omega.js/manager': 'file:../../../omega/packages/manager' },
  });
  writeJson(path.join(app, 'targets', 'web', 'package.json'), {
    name: 'workkit-tower-web',
    private: true,
    dependencies: { '@omega.js/web': 'file:../../../../../omega/packages/web' },
    scripts: { build: 'omega build' },
  });
  write(path.join(app, '.gitignore'), 'node_modules/\npackage-lock.json\ndist/\n.omega/\n');
  write(path.join(app, '.env.example'), 'TOWER_ALLOW_HOST=\n');
  write(path.join(app, 'README.md'), '# the tower\n');
  write(path.join(app, 'config', 'omega.json5'), '{ brand: { id: "workkit" } }\n');
  write(path.join(app, 'assets', 'logo', 'brandmark.svg'), '<svg/>\n');
  write(path.join(app, 'targets', 'web', 'src', 'index.html'), '<html>the board</html>\n');
  write(path.join(app, 'targets', 'web', 'src', 'pages', 'board.js'), 'export default 1;\n');

  write(path.join(app, 'node_modules', '.bin', 'omega'), 'the installed omega\n');
  write(path.join(app, 'targets', 'web', 'node_modules', 'x.js'), 'nested\n');
  write(path.join(app, 'package-lock.json'), '{}\n');
  write(path.join(app, '.omega', 'runs', 'one.json'), '{}\n');
  write(path.join(app, 'targets', 'web', 'dist', 'index.html'), 'stale build\n');
  write(path.join(app, '.env'), 'SECRET=1\n');
  write(path.join(app, '.env.production'), 'SECRET=2\n');
  write(path.join(app, '.cache', 'one.json'), '{}\n');
  write(path.join(app, '.temp', 'scratch.txt'), 'temp\n');
  write(path.join(app, '.DS_Store'), 'finder\n');

  return { app, framework };
};

/**
 * A scratch machine for the library layer: a ~/.workkit whose `tower` is the
 * clone of a local bare repo, and a checkout to sync from.
 */
const mkSyncWorld = () => {
  const root = mkTmp('workkit-sync-');
  const homeDir = path.join(root, 'home');
  const workflowHome = path.join(root, 'workflow-home');
  fs.mkdirSync(homeDir, { recursive: true });
  fs.mkdirSync(workflowHome, { recursive: true });

  const tower = mkTowerApp(root);
  const bare = path.join(root, 'remote.git');
  spawnSync('git', ['init', '-q', '--bare', '-b', 'main', bare], { encoding: 'utf8' });
  writeJson(path.join(workflowHome, 'settings.json'), {
    version: 1, site: { repo: 'owner/workkit', publish: true },
  });
  const clone = path.join(workflowHome, 'tower');
  spawnSync('git', ['clone', '-q', bare, clone], { encoding: 'utf8' });

  return {
    root,
    clone,
    app: tower.app,
    // Native: only a node this suite starts itself reads it, and no Git Bash converts it.
    env: homeEnv(homeDir, {
      PATH: joinPath(SYSTEM_PATH, NODE_DIR),
      WORKFLOW_HOME: workflowHome,
      WORKKIT_TOWER_APP: tower.app,
      WORKKIT_HOME_REMOTE: bare,
    }),
  };
};

/**
 * Makes the sync world's `checkout` a git repo with `tower/app` committed on
 * main, the accretions left untracked the way a real checkout leaves them.
 * `app: false` commits only the root .gitignore, so HEAD lacks tower/app.
 */
const commitCheckout = (world, { app = true } = {}) => {
  const checkout = path.join(world.root, 'checkout');
  write(path.join(checkout, '.gitignore'), [
    'node_modules/', 'package-lock.json', 'dist/', '.omega/', '.env', '.env.production',
    '.cache/', '.temp/', '.DS_Store', '',
  ].join('\n'));
  git(checkout, 'init', '-q', '-b', 'main');
  git(checkout, 'add', ...(app ? ['-A'] : ['.gitignore']));
  const res = git(checkout, '-c', 'user.name=checkout', '-c', 'user.email=checkout@localhost',
    'commit', '-q', '-m', 'chore: the tower app');
  assert.strictEqual(res.status, 0, `the fixture checkout committed: ${res.stdout}${res.stderr}`);
  return checkout;
};

// The line a node below ends its stdout with: what the call handed back.
const ANSWER = '\nanswer=';

/**
 * `<name>()` of workflow/home/seed.js, awaited in a node of its own under the
 * world's env, as publish calls it in its own process. `out` is what the call
 * printed, `answer` what it handed back (undefined when it threw).
 */
const inHome = (world, name, { env = {} } = {}) => {
  const script = [
    `const seed = require(${jsPath(path.join(WORKFLOW_DIR, 'home', 'seed.js'))});`,
    '(async () => {',
    `  const answer = await seed[${JSON.stringify(name)}]();`,
    `  process.stdout.write(${JSON.stringify(ANSWER)} + JSON.stringify(answer) + '\\n');`,
    '})();',
  ].join('\n');
  const res = run(process.execPath, ['-e', script], { env: { ...world.env, ...env }, input: '' });
  assert.ok(!res.timedOut, `the ${name} call finished (no timeout)`);
  const stdout = res.stdout || '';
  const at = stdout.lastIndexOf(ANSWER);
  return {
    code: res.status,
    out: at === -1 ? stdout : stdout.slice(0, at),
    err: res.stderr || '',
    answer: at === -1 ? undefined : JSON.parse(stdout.slice(at + ANSWER.length)),
  };
};

/** The sync, its code as `rc`: 0 changed, 2 current, 1 nothing to sync from, 3 part written. */
const sync = (world, { env = {} } = {}) => {
  const res = inHome(world, 'sync', { env });
  return { ...res, rc: res.answer ? res.answer.code : null };
};

/** The seed, its answer as the shell's code: 0 seeded, 1 not. */
const seed = (world) => {
  const res = inHome(world, 'seed');
  return { ...res, rc: { true: 0, false: 1 }[res.answer] ?? null };
};

const mtimes = (dir) => {
  const seen = {};
  const walk = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      if (entry.name === '.git') continue;
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else seen[path.relative(dir, full)] = fs.statSync(full).mtimeMs;
    }
  };
  walk(dir);
  return seen;
};

// ── The wiring layer ─────────────────────────────────────────────────────────

// One seed per `registryPin`, built once per process: the copied engine with
// its tower/app, the bare "GitHub" with the project as first seeded, and its
// clone.
const copyPublishWorld = seeded((seed, registryPin) => {
  const kit = path.join(seed, 'kit');
  copyEngine(kit);

  // The app the sync reads: a sibling of the engine in the copied checkout,
  // exactly as it is in the real one. No `file:` specs: the manifest transform
  // has its own cases at the library layer, and here it would only add a
  // resolvable framework path to the fixture.
  const rootManifest = {
    name: 'workkit-tower', private: true, description: 'The tower UI.', scripts: { build: 'omega build' },
    ...(registryPin ? { devDependencies: { '@omega.js/manager': registryPin } } : {}),
  };
  const webManifest = {
    name: 'workkit-tower-web', private: true,
    ...(registryPin ? { dependencies: { '@omega.js/web': registryPin } } : {}),
  };
  const app = path.join(kit, 'tower', 'app');
  writeJson(path.join(app, 'package.json'), rootManifest);
  writeJson(path.join(app, 'targets', 'web', 'package.json'), webManifest);
  write(path.join(app, 'config', 'omega.json5'), '{ brand: { id: "workkit" } }\n');
  write(path.join(app, 'assets', 'logo', 'brandmark.svg'), '<svg/>\n');
  write(path.join(app, 'targets', 'web', 'src', 'index.html'), '<html>the current board</html>\n');
  write(path.join(app, '.gitignore'), 'node_modules/\ndist/\n.omega/\n');

  writeJson(path.join(seed, 'workflow-home', 'settings.json'), {
    version: 1, site: { repo: 'owner/workkit', publish: true, url: null },
  });

  // The clone, carrying what a seed left behind: the project as it looked the
  // day the home repo was made, the stale copy the sync has to bring current.
  mkTowerRemote(seed, {
    files: {
      'package.json': `${JSON.stringify(rootManifest, null, 2)}\n`,
      'targets/web/package.json': `${JSON.stringify(webManifest, null, 2)}\n`,
      'config/omega.json5': '{ brand: { id: "workkit" } }\n',
      'assets/logo/brandmark.svg': '<svg/>\n',
      'targets/web/src/index.html': '<html>the board, as it was seeded</html>\n',
      '.gitignore': 'node_modules/\ndist/\n.omega/\n',
    },
  });
});

/**
 * A publish world: a copied engine that carries a tower/app to sync from, a
 * scratch ~/.workkit, a bare "GitHub" with a project already on main, and the
 * stubs a publish needs: an `npm` that writes what a build writes, a `gh` that
 * answers everything, and the clone's `omega` binary, which is both the tooling
 * gate and the mint.
 *
 * `mintFails` makes that binary exit non-zero the way a mint over a broken SVG
 * would. `minted` seeds the clone with the output of a mint that already ran.
 * `installFails` makes the `npm install` half of the shim exit non-zero, the
 * way an unresolvable dependency would. `registryPin` is the npm version both
 * framework packages pin, in the app and the seed alike.
 */
const mkPublishWorld = ({
  mintFails = false, minted = false, installFails = false, registryPin = null,
} = {}) => {
  const root = mkTmp('workkit-sync-');
  const kit = path.join(root, 'kit');
  const bin = path.join(root, 'bin');
  const homeDir = path.join(root, 'home');
  const workflowHome = path.join(root, 'workflow-home');
  const tower = path.join(workflowHome, 'tower');
  const app = path.join(kit, 'tower', 'app');
  const bare = path.join(root, 'remote.git');
  copyPublishWorld(root, registryPin);
  fs.mkdirSync(homeDir, { recursive: true });
  // The copied clone still names the seed's bare; this world's own takes over.
  git(tower, 'remote', 'set-url', 'origin', bare);

  // The npm shim answers the install of the clone's dependencies and the build
  // of the app, recording its cwd and argv: `--prefix` names the project, the
  // cwd names the tree npm writes.
  const npmLog = path.join(root, 'npm.log');
  fs.mkdirSync(bin, { recursive: true });
  stubToolJs(bin, 'npm', [
    "const fs = require('fs');",
    "const path = require('path');",
    recordArgvJs(JSON.stringify(npmLog), '[process.cwd(), ...process.argv.slice(2)]'),
    'const args = process.argv.slice(2);',
    "const prefix = args[0] === '--prefix' ? args[1] : process.cwd();",
    'const answer = () => {',
    "  if (args.join(' ').includes('install')) {",
    ...(installFails
      ? ["    process.stderr.write('npm: ERESOLVE could not resolve @omega.js/web\\n');", '    return 1;']
      : [
        "    fs.mkdirSync(path.join(prefix, 'node_modules'), { recursive: true });",
        // A touch: the file made when missing, its time now either way, since that time is the install's stamp.
        "    const stamp = path.join(prefix, 'node_modules', '.package-lock.json');",
        "    fs.closeSync(fs.openSync(stamp, 'a'));",
        '    fs.utimesSync(stamp, new Date(), new Date());',
        '    return 0;',
      ]),
    '  }',
    "  fs.mkdirSync(path.join(prefix, 'dist'), { recursive: true });",
    "  const page = path.join(prefix, 'src', 'index.html');",
    "  if (fs.existsSync(page)) fs.copyFileSync(page, path.join(prefix, 'dist', 'index.html'));",
    '  return 0;',
    '};',
    'process.exitCode = answer();',
  ].join('\n'));
  stubToolJs(bin, 'gh', '');

  // The clone's own build tooling: the gate publish checks for, and the binary
  // the mint calls. It records where it ran and with what, and leaves what a
  // real mint leaves: the minted tree the "has it ever minted" check reads.
  const mintLog = path.join(root, 'mint.log');
  omegaStub(tower, mintLog, mintFails ? 'fails' : 'logo');
  if (minted) fs.mkdirSync(path.join(tower, '.omega', 'assets', 'logo', 'brandmark'), { recursive: true });

  return {
    root,
    kit,
    bare,
    tower,
    app,
    dist: path.join(tower, 'targets', 'web', 'dist'),
    // One call each, its working folder and then each argument.
    mints: () => readArgv(mintLog),
    npms: () => readArgv(npmLog),
    // Native, as the publish's node reads it.
    env: nodeHomeEnv(homeDir, {
      PATH: joinPath(bin, SYSTEM_PATH, NODE_DIR),
      WORKFLOW_HOME: workflowHome,
      WORKKIT_HOME_REMOTE: bare,
    }),
  };
};

// Run from the world's own root, never the caller's: the daily job invokes this
// from wherever it woke up, and a shim that keys anything off the cwd must key
// it off a scratch directory rather than this checkout.
const publish = (world, args = []) => {
  const res = run(process.execPath, [path.join(world.kit, 'workflow', 'publish.js'), ...args], {
    cwd: world.root, env: world.env,
  });
  assert.notStrictEqual(res.status, null, `publish finished (no timeout): ${res.output}`);
  return { code: res.status, out: res.stdout || '', err: res.stderr || '' };
};

/** What the published branch carries, as a fresh clone sees it. */
const fromPages = (world) => {
  const check = path.join(world.root, `check-${Math.random().toString(36).slice(2)}`);
  const res = spawnSync('git', ['clone', '-q', '-b', 'gh-pages', world.bare, check], { encoding: 'utf8' });
  return res.status === 0 ? check : null;
};

module.exports = {
  REPO_ROOT, cleanup, git, writeJson, write, mkSyncWorld, commitCheckout, sync, seed, mtimes,
  mkPublishWorld, publish, fromPages,
};
