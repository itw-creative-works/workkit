// Tests for scripts/after-publish.js, the kit repo's own afterPublish hook: once npm has the version that shipped,
// npm sets workkit-core to it in every other roster repo that names the package, one `after-publish: ` line per repo.
// It runs as the hook runner starts it, under a scratch home. npm is the real one, its registry a small one in this
// process, so every npm run here is started and awaited: a sync one would keep the registry from answering.

const fs = require('fs');
const http = require('http');
const path = require('path');
const { createHash } = require('crypto');
const { once } = require('events');
const assert = require('node:assert/strict');
const {
  describe, test, before, after, mkTmp, seeded, run, start, SPAWN_TIMEOUT,
} = require('../lib/harness');
const { gitPath, nodeHomeEnv } = require('../lib/platform');
const {
  initRepo, gitIn, writeAt, TESTER, FIXTURE_ORIGIN, OPT_IN_SHAPES,
} = require('../lib/git-repo');
const { npmEnv, skipWithoutNpm } = require('../lib/core-repo');
const { mkRosterHome } = require('../lib/roster');
const { linesOf } = require('../lib/run-lists');

const SCRIPT = path.join(__dirname, '..', '..', 'scripts', 'after-publish.js');
const CORE = 'workkit-core';
const [OLD, NEW] = ['1.0.0', '1.1.0'];
// A package whose install script leaves a file `built` in its folder.
const NATIVE = 'native';
// Packages with nothing to run.
const PLAINS = ['plain-a', 'plain-b', 'plain-c', 'plain-d', 'plain-e', 'plain-f'];
// What the registry holds: each package's versions.
const HELD = { [CORE]: [OLD, NEW], [NATIVE]: [OLD], ...Object.fromEntries(PLAINS.map((name) => [name, [OLD]])) };
const LOCK = 'package-lock.json';

/** The env npm and the script run under: the scratch home `home`, its own npm cache and npmrc, the registry at `url`. */
const envAt = (home, url) => nodeHomeEnv(home, npmEnv(home, {
  npm_config_registry: url,
  npm_config_cache: path.join(home, 'npm-cache'),
  npm_config_update_notifier: 'false',
  npm_config_fetch_retries: '0',
}));

/** `npm <args>` in `cwd` under `env`, to its end; any exit but 0 throws with npm's output. */
const npm = async (cwd, env, ...args) => {
  const started = start('npm', args, { cwd, env });
  const { status } = await started.done;
  if (status !== 0) throw new Error(`npm ${args.join(' ')}: ${started.output()}`);
};

/**
 * The registry, on a port the system picks, holding HELD as `npm pack` makes it. `feed(outAt)` is an address of
 * its own on it, where workkit-core's NEW is out from the `outAt`th ask of `npm view` on, and `asks` is every ask
 * it got, as `<npm's command> <what>`; anything it does not hold is a 404.
 */
const openRegistry = async () => {
  const dir = mkTmp('after-publish-registry-');
  const feeds = [];
  const packed = Object.entries(HELD).flatMap(([name, versions]) => versions.map((version) => ({ name, version, file: `${name}-${version}.tgz` })));
  const tarball = (file) => fs.readFileSync(path.join(dir, file));
  const packument = ({ url }, held) => ({
    name: held[0].name,
    'dist-tags': { latest: held.at(-1).version },
    versions: Object.fromEntries(held.map(({ name, version, file }) => [version, {
      name,
      version,
      hasInstallScript: name === NATIVE,
      dist: { tarball: `${url}${file}`, integrity: `sha512-${createHash('sha512').update(tarball(file)).digest('base64')}` },
    }])),
  });
  const server = http.createServer((req, res) => {
    const [, index, what] = req.url.split('/');
    const feed = feeds[index];
    feed.asks.push(`${req.headers['npm-command']} ${what}`);
    if (HELD[what]) {
      const isOut = ({ name, version }) => name === what && (version !== NEW || feed.count('view') >= feed.outAt);
      // The age npm's own registry gives a packument, so an npm that reads its cache first misses the new version.
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'public, max-age=300' });
      res.end(JSON.stringify(packument(feed, packed.filter(isOut))));
      return;
    }
    const isHeld = packed.some(({ file }) => file === what);
    res.writeHead(isHeld ? 200 : 404);
    res.end(isHeld ? tarball(what) : '{}');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const feed = (outAt) => {
    const asks = [];
    const made = {
      url: `http://127.0.0.1:${server.address().port}/${feeds.length}/`,
      outAt,
      asks,
      count: (command) => asks.filter((ask) => ask === `${command} ${CORE}`).length,
    };
    feeds.push(made);
    return made;
  };
  for (const { name, version } of packed) {
    const scripts = name === NATIVE ? { install: 'node install.js' } : {};
    writeAt(dir, `${name}/${version}/package.json`, JSON.stringify({ name, version, scripts }));
  }
  writeAt(dir, `${NATIVE}/${OLD}/install.js`, "require('fs').writeFileSync('built', '');\n");
  await npm(dir, envAt(mkTmp('after-publish-home-'), feed(Infinity).url), 'pack', ...packed.map(({ name, version }) => `./${name}/${version}`));
  const close = () => {
    server.close();
    server.closeAllConnections();
  };
  return { feed, close };
};

let registry;

/** A package.json's text, `fields` its dependency fields and its workspaces. */
const manifest = (fields) => `${JSON.stringify({ name: 'consumer', private: true, ...fields }, null, 2)}\n`;

/** The dependency field that names workkit-core by `range`. */
const naming = (range) => ({ devDependencies: { [CORE]: range } });

/** An opted-in repo at `dir` holding `files`, npm's install of them done first unless told otherwise, in one commit. */
const layRepo = async (dir, env, files, { installed = true } = {}) => {
  initRepo(dir, { config: TESTER, origin: FIXTURE_ORIGIN });
  const held = { '.workkit/settings.json': OPT_IN_SHAPES.current, '.gitignore': 'node_modules/\n', ...files };
  for (const [rel, text] of Object.entries(held)) writeAt(dir, rel, text);
  if (installed) await npm(dir, env, 'install', '--ignore-scripts', '--no-audit', '--no-fund');
  gitIn(dir, env, 'add', '-A');
  gitIn(dir, env, 'commit', '-q', '-m', 'chore: init');
};

// A repo with workkit-core installed at `version` and named by `^<version>`, and NATIVE beside it, the one install of each version.
const copyConsumer = seeded(async (seed, version) => {
  const env = envAt(mkTmp('after-publish-home-'), registry.feed(version === NEW ? 0 : Infinity).url);
  await layRepo(seed, env, { 'package.json': manifest({ dependencies: { [NATIVE]: OLD }, ...naming(`^${version}`) }) });
}, { share: 'after-publish-consumer' });

// The repos a case lays, each `(dir, env) => Promise`.
const behind = (dir) => copyConsumer(dir, OLD);
const current = (dir) => copyConsumer(dir, NEW);
const holding = (text) => (dir, env) => layRepo(dir, env, { 'package.json': text }, { installed: false });
/** A workspace root, `root` its own dependency fields: packages a and b name workkit-core, each in a field of its own, c does not. */
const workspaces = (root = {}, range = `^${OLD}`) => (dir, env) => layRepo(dir, env, {
  'package.json': manifest({ workspaces: ['packages/*'], ...root }),
  'packages/a/package.json': manifest({ name: 'a', ...naming(range) }),
  'packages/b/package.json': manifest({ name: 'b', dependencies: { [CORE]: range } }),
  'packages/c/package.json': manifest({ name: 'c' }),
});
/** A copy of workkit-core at OLD, laid by hand in the node_modules of `folder`. */
const layOld = (dir, folder = '') => writeAt(dir, path.posix.join(folder, 'node_modules', CORE, 'package.json'), JSON.stringify({ name: CORE, version: OLD }));

/**
 * A world of its own: the repo that shipped (`ship`, which names workkit-core too) first on the roster, then a repo
 * per entry of `lays`, in order, the env the hook runner gives the script, and the case's own feed, NEW out at `outAt`.
 */
const mkWorld = async (lays, { outAt = 1, vars = {} } = {}) => {
  const dir = fs.realpathSync.native(mkTmp('after-publish-'));
  const all = { ship: holding(manifest(naming(`^${OLD}`))), ...lays };
  const repos = Object.fromEntries(Object.keys(all).map((name) => [name, path.join(dir, name)]));
  const home = mkRosterHome(Object.values(repos).map((repo) => [repo, 'enabled']));
  const feed = registry.feed(outAt);
  const env = {
    ...envAt(home, feed.url),
    WORKKIT_USER_DIR: path.join(home, '.workkit'),
    WORKKIT_CLAUDE_HOME: path.join(home, '.claude'),
    WORKKIT_EVENT: 'afterPublish',
    WORKKIT_REPO: repos.ship,
    WORKKIT_VERSION: NEW,
    WORKKIT_TAG: `v${NEW}`,
    WORKKIT_PREVIOUS_TAG: `v${OLD}`,
    ...vars,
  };
  await Promise.all(Object.entries(all).map(([name, lay]) => lay(repos[name], env)));
  const changed = (name) => gitIn(repos[name], env, 'status', '--porcelain', '--untracked-files=all').split('\n').filter(Boolean);
  return {
    dir, repos, home, env, feed, changed,
  };
};

/**
 * The script run from `cwd`: its exit code, its whole output, its lines, `states` each repo's `[name, state]` in the
 * order printed, and `under(name)` the lines between that repo's own and the next repo's.
 */
const afterPublish = async (w, cwd = w.repos.ship) => {
  const hook = start(process.execPath, [SCRIPT], { cwd, env: w.env });
  const { status: code } = await hook.done;
  const all = hook.output();
  const lines = linesOf(all).filter((line) => line.trim());
  const read = lines.map((line) => {
    const name = Object.keys(w.repos).find((repo) => line.startsWith(`after-publish: ${gitPath(w.repos[repo])}: `));
    return name ? [name, line.slice(`after-publish: ${gitPath(w.repos[name])}: `.length)] : null;
  });
  const under = (name) => {
    const at = read.findIndex((state) => state?.[0] === name);
    return lines.slice(at + 1, read.findIndex((state, index) => state && index > at));
  };
  return {
    code, all, lines, states: read.filter(Boolean), under,
  };
};

const updated = (count) => `updated in ${count} package.json file(s), uncommitted: they ride its next ship`;
const closing = (counts, others) => `after-publish: v${NEW}: ${counts}; ${others} of the other repos do not use workkit-core`;

const jsonAt = (repo, rel) => JSON.parse(fs.readFileSync(path.join(repo, rel), 'utf8'));

/** The workkit-core of a repo that names it at its root: the range, the locked version, the installed one or null. */
const coreOf = (repo) => ({
  range: jsonAt(repo, 'package.json').devDependencies[CORE],
  locked: jsonAt(repo, LOCK).packages[`node_modules/${CORE}`].version,
  installed: fs.existsSync(path.join(repo, 'node_modules')) ? jsonAt(repo, `node_modules/${CORE}/package.json`).version : null,
});
const AT_OLD = { range: `^${OLD}`, locked: OLD, installed: OLD };
const AT_NEW = { range: `^${NEW}`, locked: NEW, installed: NEW };

/** The skip value of the case about a linked folder's prepare script, which npm before 11 runs whatever it is told. */
const skipBeforeNpm11 = () => {
  const version = run('npm', ['--version'], { env: npmEnv(mkTmp('after-publish-home-')) }).stdout.trim();
  return Number(version.split('.')[0]) < 11 && `npm ${version} runs a linked folder's prepare even with --ignore-scripts`;
};

describe('after-publish: the kit\'s afterPublish hook', { skip: skipWithoutNpm() }, () => {
  before(async () => { registry = await openRegistry(); });
  after(() => registry?.close());

  test('case 1: two repos behind and one current: one line each in roster order, the two at the new version and uncommitted, none for the shipping repo, the counts last, exit 0', async () => {
    const w = await mkWorld({
      one: behind, now: current, two: behind, other: holding(manifest({})),
    });
    const { code, all, lines, states } = await afterPublish(w);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(states, [['one', updated(1)], ['now', 'current'], ['two', updated(1)]], `one line per repo that names it, got: ${all}`);
    assert.strictEqual(lines.at(-1), closing('2 updated, 1 current, 0 needs attention', 1), 'the last line');
    for (const name of ['one', 'two']) {
      assert.deepStrictEqual(coreOf(w.repos[name]), AT_NEW, `${name} has the new version in its package.json, its lock and its node_modules`);
      assert.deepStrictEqual(w.changed(name), [` M ${LOCK}`, ' M package.json'], `${name}: those two files changed, uncommitted`);
    }
    assert.deepStrictEqual(['ship', 'now', 'other'].flatMap(w.changed), [], 'the other three are as they were');
  });

  test('case 2: a workspace root: one npm call sets it in each package that names it, and in the root only when the root does, the third package untouched', async () => {
    const w = await mkWorld({ plain: workspaces(), rooted: workspaces(naming(`^${OLD}`)) });
    const laid = w.feed.count('install');
    const { code, all, states } = await afterPublish(w);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(states, [['plain', updated(2)], ['rooted', updated(3)]], `the files that name it, counted, got: ${all}`);
    assert.strictEqual(w.feed.count('install') - laid, 2, `one npm install per repo, got: ${w.feed.asks}`);
    const packages = [' M packages/a/package.json', ' M packages/b/package.json'];
    assert.deepStrictEqual(w.changed('plain'), [` M ${LOCK}`, ...packages], 'plain: a and b, not the root, not c');
    assert.deepStrictEqual(w.changed('rooted'), [` M ${LOCK}`, ' M package.json', ...packages], 'rooted: the root, a and b, not c');
    for (const name of ['plain', 'rooted']) {
      assert.strictEqual(jsonAt(w.repos[name], 'packages/a/package.json').devDependencies[CORE], `^${NEW}`, `${name}: the range in a`);
      assert.deepStrictEqual(jsonAt(w.repos[name], 'packages/b/package.json').dependencies, { [CORE]: `^${NEW}` }, `${name}: the range in b, in the field it had`);
      assert.strictEqual(jsonAt(w.repos[name], `node_modules/${CORE}/package.json`).version, NEW, `${name}: the installed version`);
    }
    assert.deepStrictEqual(coreOf(w.repos.rooted), AT_NEW, 'the root that names it is at the new version');
  });

  test('case 3: a dependency linked from another folder with a prepare script: the script does not run and the link stays', { skip: skipBeforeNpm11() }, async () => {
    const w = await mkWorld({
      linked: (dir, env) => {
        writeAt(dir, '../helper/package.json', JSON.stringify({ name: 'helper', version: '1.0.0', scripts: { prepare: 'node prepare.js' } }));
        writeAt(dir, '../helper/prepare.js', "require('fs').writeFileSync('built', '');\n");
        return layRepo(dir, env, { 'package.json': manifest({ dependencies: { helper: 'file:../helper' }, ...naming(`^${OLD}`) }) });
      },
    });
    const helper = path.join(w.dir, 'helper');
    const { code, all, states } = await afterPublish(w);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(states, [['linked', updated(1)]], `it was updated, got: ${all}`);
    assert.deepStrictEqual(coreOf(w.repos.linked), AT_NEW, 'the new version is in');
    assert.deepStrictEqual(fs.readdirSync(helper).sort(), ['package.json', 'prepare.js'], 'the linked folder was not built');
    assert.strictEqual(fs.realpathSync.native(path.join(w.repos.linked, 'node_modules', 'helper')), helper, 'the link still leads to it');
  });

  test('case 4: no node_modules: the package.json and the lock move, and no node_modules appears', async () => {
    const w = await mkWorld({
      bare: async (dir) => {
        await behind(dir);
        fs.rmSync(path.join(dir, 'node_modules'), { recursive: true });
      },
    });
    const { code, all, states } = await afterPublish(w);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(states, [['bare', updated(1)]], `it was updated, got: ${all}`);
    assert.deepStrictEqual(coreOf(w.repos.bare), { ...AT_NEW, installed: null }, 'the range and the lock moved, with nothing installed');
  });

  test('case 5: a range naming a folder or a hosted repo, or a peer range, is left alone: no line, npm never asked, the repo counted among those that do not use it', async () => {
    const w = await mkWorld({
      folder: holding(manifest(naming('file:../core'))),
      hosted: holding(manifest(naming('acme/workkit-core'))),
      peer: holding(manifest({ peerDependencies: { [CORE]: `^${OLD}` } })),
    });
    const { code, all, lines } = await afterPublish(w);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(lines, [closing('0 updated, 0 current, 0 needs attention', 3)], 'the last line alone');
    assert.deepStrictEqual(['folder', 'hosted', 'peer'].flatMap(w.changed), [], 'no repo changed');
    assert.deepStrictEqual(w.feed.asks, [], 'the registry was asked nothing');
  });

  test('case 6: npm fails in the first repo: its line with npm\'s cause under it, at most 5 lines, the second still updated, exit 0', async () => {
    const w = await mkWorld({ fails: holding(manifest({ dependencies: { gone: '1.0.0' }, ...naming(`^${OLD}`) })), next: behind });
    const {
      code, all, lines, states, under,
    } = await afterPublish(w);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(states.map(([name]) => name), ['fails', 'next'], `a line each, got: ${all}`);
    assert.match(states[0][1], /^needs attention \(.+\)$/, 'the first says why');
    assert.ok(under('fails').some((line) => line.includes('E404')), `npm's error code is under the line, got: ${all}`);
    assert.ok(under('fails').length <= 5, `at most 5 of npm's lines, got: ${all}`);
    assert.strictEqual(states[1][1], updated(1), 'the second was updated');
    assert.deepStrictEqual(coreOf(w.repos.next), AT_NEW, 'the second has the new version');
    assert.strictEqual(lines.at(-1), closing('1 updated, 0 current, 1 needs attention', 0), 'the last line');
  });

  test('case 7: a second run: every repo current, no npm install, nothing changed', async () => {
    const w = await mkWorld({ one: behind, plain: workspaces() });
    const first = await afterPublish(w);
    assert.deepStrictEqual(first.states, [['one', updated(1)], ['plain', updated(2)]], `the first run updated both, got: ${first.all}`);
    const files = { one: ['package.json', LOCK], plain: ['package.json', LOCK, 'packages/a/package.json', 'packages/b/package.json', 'packages/c/package.json'] };
    const bytes = () => Object.entries(files).flatMap(([name, rels]) => rels.map((rel) => fs.readFileSync(path.join(w.repos[name], rel), 'utf8')));
    const held = bytes();
    const installs = w.feed.count('install');
    const { code, all, lines, states } = await afterPublish(w);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(states, [['one', 'current'], ['plain', 'current']], `both current, got: ${all}`);
    assert.strictEqual(lines.at(-1), closing('0 updated, 2 current, 0 needs attention', 0), 'the last line');
    assert.strictEqual(w.feed.count('install'), installs, `no npm install ran, got: ${w.feed.asks}`);
    assert.deepStrictEqual(bytes(), held, 'every file as the first run left it');
  });

  // Each start the script refuses, as what is changed in a good world and where it then starts.
  const REFUSED = {
    'started outside every repo': (w) => {
      delete w.env.WORKKIT_REPO;
      return mkTmp('after-publish-nowhere-');
    },
    'no WORKKIT_VERSION': (w) => { delete w.env.WORKKIT_VERSION; },
    'a roster that does not parse': (w) => {
      const roster = path.join(w.home, '.workkit', '.repos.json');
      fs.writeFileSync(roster, fs.readFileSync(roster, 'utf8').trim().slice(0, -2));
    },
  };
  for (const [what, refuse] of Object.entries(REFUSED)) {
    test(`case 8: ${what}: one after-publish line, npm never asked, nothing changed, exit 1`, async () => {
      const w = await mkWorld({ one: behind });
      const { code, all, lines } = await afterPublish(w, refuse(w));
      assert.strictEqual(code, 1, `exit 1, got: ${all}`);
      assert.strictEqual(lines.length, 1, `one line, got: ${all}`);
      assert.ok(lines[0].startsWith('after-publish: '), `the line is the script's, got: ${all}`);
      assert.deepStrictEqual(w.feed.asks, [], 'the registry was asked nothing');
      assert.deepStrictEqual(w.changed('one'), [], 'the repo is as it was');
    });
  }

  test('case 9: a version npm never has: one line once the time is up, nothing changed, exit 1', async () => {
    const w = await mkWorld({ one: behind }, { outAt: Infinity, vars: { WORKKIT_NPM_TIMEOUT: '500', WORKKIT_NPM_POLL_INTERVAL: '10' } });
    const { code, all, lines } = await afterPublish(w);
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.strictEqual(lines.length, 1, `one line, got: ${all}`);
    assert.ok(lines[0].startsWith('after-publish: '), `the line is the script's, got: ${all}`);
    assert.deepStrictEqual(coreOf(w.repos.one), AT_OLD, 'the repo holds the old version');
    assert.deepStrictEqual(w.changed('one'), [], 'the repo is as it was');
  });

  test('case 11: a package.json that does not parse: that repo needs attention in its place in the roster, and the repos around it get theirs, exit 0', async () => {
    const w = await mkWorld({ now: current, broken: holding(manifest(naming(`^${OLD}`)).trimEnd().slice(0, -1)), then: current });
    const { code, all, lines, states } = await afterPublish(w);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(states.map(([name]) => name), ['now', 'broken', 'then'], `one line per repo in roster order, got: ${all}`);
    assert.match(states[1][1], /^needs attention \(.+\)$/, 'the broken one says why');
    assert.strictEqual(lines.at(-1), closing('0 updated, 2 current, 1 needs attention', 0), 'the last line');
  });

  test('case 12: npm also puts in a package that has an install script: the repo\'s line names it, and the script did not run, exit 0', async () => {
    const w = await mkWorld({
      stale: async (dir) => {
        await behind(dir);
        // An older copy than the lock says, and none of npm's own record of what is installed, so npm reads the folder.
        writeAt(dir, `node_modules/${NATIVE}/package.json`, JSON.stringify({ name: NATIVE, version: '0.9.0' }));
        fs.rmSync(path.join(dir, 'node_modules', '.package-lock.json'));
      },
      // Its folder is gone, and npm's own record still names it.
      gone: async (dir) => {
        await behind(dir);
        fs.rmSync(path.join(dir, 'node_modules', NATIVE), { recursive: true });
      },
    });
    const { code, all, lines, states } = await afterPublish(w);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    const why = `npm also installed ${NATIVE}, whose install scripts did not run; run npm rebuild ${NATIVE} there`;
    assert.deepStrictEqual(states, ['stale', 'gone'].map((name) => [name, `needs attention (${why})`]), `each line names the package, got: ${all}`);
    assert.strictEqual(lines.at(-1), closing('0 updated, 0 current, 2 needs attention', 0), 'the last line');
    assert.deepStrictEqual(coreOf(w.repos.stale), AT_NEW, 'the new version is in all the same');
    assert.strictEqual(jsonAt(w.repos.stale, `node_modules/${NATIVE}/package.json`).version, OLD, 'npm put in the version the lock says');
    assert.deepStrictEqual(fs.readdirSync(path.join(w.repos.stale, 'node_modules', NATIVE)).sort(), ['install.js', 'package.json'], 'its install script did not run');
  });

  test('case 13: the range is new and an older copy is installed, at the root or in a package\'s own node_modules: the repo is no current one, and the new version goes in', async () => {
    const w = await mkWorld({
      // As after a git pull: the files of the new version, the node_modules of the old one.
      root: async (dir) => {
        await behind(dir);
        const pulled = mkTmp('after-publish-pulled-');
        await current(pulled);
        for (const file of ['package.json', LOCK]) fs.copyFileSync(path.join(pulled, file), path.join(dir, file));
      },
      own: async (dir, env) => {
        await workspaces({}, `^${NEW}`)(dir, env);
        layOld(dir, 'packages/a');
        fs.rmSync(path.join(dir, 'node_modules', '.package-lock.json'));
      },
    }, { outAt: 0 });
    const { code, all, states } = await afterPublish(w);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    const line = `installed ${NEW}, which its package.json already asked for`;
    assert.deepStrictEqual(states, [['root', line], ['own', line]], `each line says what was done, got: ${all}`);
    assert.deepStrictEqual(coreOf(w.repos.root), AT_NEW, 'the root loads the new version');
    assert.ok(!fs.existsSync(path.join(w.repos.own, 'packages', 'a', 'node_modules', CORE)), 'the package loads the root\'s copy');
  });

  test('case 14: npm ends well and leaves the older copy: the repo needs attention, never updated', async () => {
    // A dry run is npm's own way to end well with nothing done.
    const w = await mkWorld({ kept: behind }, { vars: { npm_config_dry_run: 'true' } });
    const { code, all, states } = await afterPublish(w);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    const why = `npm ended well, but node_modules/${CORE} holds ${OLD}; remove that folder and run npm install there`;
    assert.deepStrictEqual(states, [['kept', `needs attention (${why})`]], `its line names the copy still there and its version, got: ${all}`);
    assert.deepStrictEqual(coreOf(w.repos.kept), AT_OLD, 'the older copy is still there');
  });

  test('case 15: another package moves with it: the repo is updated, its line naming what changed on the disk, at most 5 of them, and nothing npm only had wrong in its record', async () => {
    const asking = (names) => async (dir) => {
      await behind(dir);
      const held = jsonAt(dir, 'package.json');
      writeAt(dir, 'package.json', manifest({ ...held, dependencies: { ...held.dependencies, ...Object.fromEntries(names.map((name) => [name, OLD])) } }));
    };
    const RECORD = 'node_modules/.package-lock.json';
    const w = await mkWorld({
      asks: asking(PLAINS.slice(0, 1)),
      many: asking(PLAINS),
      // A link laid by hand where npm had put the package, npm's record gone with it.
      linked: async (dir, env) => {
        await layRepo(dir, env, { 'package.json': manifest({ dependencies: { [PLAINS[0]]: OLD }, ...naming(`^${OLD}`) }) });
        const mine = path.join(dir, '..', 'mine');
        writeAt(mine, 'package.json', JSON.stringify({ name: PLAINS[0], version: OLD }));
        fs.rmSync(path.join(dir, 'node_modules', PLAINS[0]), { recursive: true });
        fs.symlinkSync(mine, path.join(dir, 'node_modules', PLAINS[0]), 'junction');
        fs.rmSync(path.join(dir, RECORD));
      },
      // npm's record lacks a package that is there.
      unrecorded: async (dir) => {
        await behind(dir);
        const record = jsonAt(dir, RECORD);
        delete record.packages[`node_modules/${NATIVE}`];
        writeAt(dir, RECORD, JSON.stringify(record));
      },
      next: behind,
    });
    const { code, all, states } = await afterPublish(w);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    const moved = (names) => `${updated(1)}; npm also moved ${names}`;
    assert.deepStrictEqual(states, [
      ['asks', moved(PLAINS[0])],
      ['many', moved(`${PLAINS.slice(0, 5).join(', ')} and 1 more`)],
      ['linked', moved(PLAINS[0])],
      ['unrecorded', updated(1)],
      ['next', updated(1)],
    ], `each line names what moved there, got: ${all}`);
  });

  test('npm has the version only at the second ask: the script asks again, then updates', async () => {
    const w = await mkWorld({ one: behind }, { outAt: 2, vars: { WORKKIT_NPM_TIMEOUT: String(SPAWN_TIMEOUT), WORKKIT_NPM_POLL_INTERVAL: '10' } });
    const { code, all, states } = await afterPublish(w);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(w.feed.count('view'), 2, `two asks, got: ${w.feed.asks}`);
    assert.deepStrictEqual(states, [['one', updated(1)]], `it was updated, got: ${all}`);
    assert.deepStrictEqual(coreOf(w.repos.one), AT_NEW, 'the new version is in');
  });
});
