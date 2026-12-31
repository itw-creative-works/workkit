// Tests for scripts/after-ship-core.js, the kit repo's own afterShip hook: it starts its `run` in the background, which, once
// npm has the version that shipped, sets workkit-core to it in every other roster repo naming the package, a line per repo.
// Each starts as its caller starts it, under a scratch home. npm is the real one, its registry a small one in this
// process, so every npm run here is started and awaited: a sync one would keep the registry from answering.

const fs = require('fs');
const http = require('http');
const path = require('path');
const { createHash } = require('crypto');
const { once } = require('events');
const assert = require('node:assert/strict');
const {
  describe, test, before, after, mkTmp, seeded, run, start, endGroup, SPAWN_TIMEOUT,
} = require('../lib/harness');
const { gitPath, nodeHomeEnv } = require('../lib/platform');
const {
  initRepo, gitIn, writeAt, TESTER, FIXTURE_ORIGIN, OPT_IN_SHAPES,
} = require('../lib/git-repo');
const { npmEnv, skipWithoutNpm } = require('../lib/core-repo');
const { mkRosterHome } = require('../lib/roster');
const { linesOf } = require('../lib/run-lists');

const SCRIPT = path.join(__dirname, '..', '..', 'scripts', 'after-ship-core.js');
const CORE = 'workkit-core';
// A range of BEFORE never takes the other two; one of OLD takes NEW.
const [BEFORE, OLD, NEW] = ['0.9.0', '1.0.0', '1.1.0'];
// A package whose install script leaves a file `built` in its folder.
const NATIVE = 'native';
// Packages with nothing to run.
const PLAINS = ['plain-a', 'plain-b', 'plain-c', 'plain-d', 'plain-e', 'plain-f'];
// What the registry holds: each package's versions.
const HELD = { [CORE]: [BEFORE, OLD, NEW],[NATIVE]: [OLD], ...Object.fromEntries(PLAINS.map((name) => [name, [OLD]])) };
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
 * it got, as `<npm's command> <what>`; anything it does not hold is a 404. `outAt` is read at each ask, so a case lets NEW out.
 */
const openRegistry = async () => {
  const dir = mkTmp('after-ship-core-registry-');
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
  await npm(dir, envAt(mkTmp('after-ship-core-home-'), feed(Infinity).url), 'pack', ...packed.map(({ name, version }) => `./${name}/${version}`));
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
  const env = envAt(mkTmp('after-ship-core-home-'), registry.feed(version === NEW ? 0 : Infinity).url);
  await layRepo(seed, env, { 'package.json': manifest({ dependencies: { [NATIVE]: OLD }, ...naming(`^${version}`) }) });
}, { share: 'after-ship-core-consumer' });

// The repos a case lays, each `(dir, env) => Promise`.
const behind = (dir) => copyConsumer(dir, OLD);
const current = (dir) => copyConsumer(dir, NEW);
const holding = (text) => (dir, env) => layRepo(dir, env, { 'package.json': text }, { installed: false });
/** The repo that shipped: it names workkit-core too, and git ignores its `.workkit/logs/`, so its logs go there. */
const shipped = (dir, env) => layRepo(dir, env, {
  'package.json': manifest(naming(`^${OLD}`)), '.gitignore': 'node_modules/\n.workkit/*\n!.workkit/settings.json\n',
}, { installed: false });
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
 * A world of its own: the repo that shipped (`ship`) first on the roster, then a repo per entry of `lays`, in order, the env
 * the hook runner gives the script, and the case's own feed, NEW out at `outAt`. `log` is the background runs' log, `begun` their count.
 */
const mkWorld = async (lays, { outAt = 1, vars = {} } = {}) => {
  const dir = fs.realpathSync.native(mkTmp('after-ship-core-'));
  const all = { ship: shipped, ...lays };
  const repos = Object.fromEntries(Object.keys(all).map((name) => [name, path.join(dir, name)]));
  const home = mkRosterHome(Object.values(repos).map((repo) => [repo, 'enabled']));
  const feed = registry.feed(outAt);
  const env = {
    ...envAt(home, feed.url),
    WORKKIT_USER_DIR: path.join(home, '.workkit'),
    WORKKIT_CLAUDE_HOME: path.join(home, '.claude'),
    WORKKIT_EVENT: 'afterShip',
    WORKKIT_REPO: repos.ship,
    WORKKIT_VERSION: NEW,
    WORKKIT_TAG: `v${NEW}`,
    WORKKIT_PREVIOUS_TAG: `v${OLD}`,
    ...vars,
  };
  await Promise.all(Object.entries(all).map(([name, lay]) => lay(repos[name], env)));
  const changed = (name) => gitIn(repos[name], env, 'status', '--porcelain', '--untracked-files=all').split('\n').filter(Boolean);
  return {
    dir, repos, home, env, feed, changed, log: path.join(repos.ship, '.workkit', 'logs', 'after-ship-core.log'), begun: 0,
  };
};

/** The filled lines of a text. */
const filled = (text) => linesOf(text).filter((line) => line.trim());

/** The repo of `w` a line is about and its state, `[name, state]`, or null for any other line. */
const stateIn = (w, line) => {
  const name = Object.keys(w.repos).find((repo) => line.startsWith(`after-ship-core: ${gitPath(w.repos[repo])}: `));
  return name ? [name, line.slice(`after-ship-core: ${gitPath(w.repos[name])}: `.length)] : null;
};

/**
 * `after-ship-core.js run` from `cwd`: its exit code, its whole output, its lines but the last, which is always its exit
 * line, `states` each repo's `[name, state]` in the order printed, and `under(name)` the lines between that repo's and the next's.
 */
const runCore = async (w, cwd = w.repos.ship) => {
  const going = start(process.execPath, [SCRIPT, 'run'], { cwd, env: w.env });
  const { status: code } = await going.done;
  const all = going.output();
  const lines = filled(all);
  assert.strictEqual(lines.pop(), `after-ship-core: exit ${code}`, `the last line is its exit, got: ${all}`);
  const read = lines.map((line) => stateIn(w, line));
  const under = (name) => {
    const at = read.findIndex((state) => state?.[0] === name);
    return lines.slice(at + 1, read.findIndex((state, index) => state && index > at));
  };
  return {
    code, all, lines, states: read.filter(Boolean), under,
  };
};

const isExit = (line) => /^after-ship-core: exit \d+$/.test(line);

/** The lines of the log of `w`'s background runs, none while there is no log. */
const logged = (w) => (fs.existsSync(w.log) ? filled(fs.readFileSync(w.log, 'utf8')) : []);

/** The wait for each background run `w`'s hooks began to end, one exit line apiece; it answers the log's lines. */
const ended = async (t, w) => {
  await t.waitFor(() => assert.strictEqual(logged(w).filter(isExit).length, w.begun, `the log holds: ${logged(w).join(' | ')}`), { timeout: SPAWN_TIMEOUT });
  return logged(w);
};

/**
 * The script as the hook runner starts it, from `cwd` with no argument, leading a process group of its own: its pid, its exit
 * code, its lines. At the case's end NEW is let out and the run it began has ended, so none outlives its case, a failed one either.
 */
const asHook = async (t, w, cwd = w.repos.ship) => {
  const hook = start(process.execPath, [SCRIPT], { cwd, env: w.env, detached: true });
  const { status: code } = await hook.done;
  const lines = filled(hook.output());
  if (lines.some((line) => line.includes('in the background'))) {
    w.begun += 1;
    t.after(() => {
      w.feed.outAt = 0;
      return ended(t, w);
    });
  }
  return { pid: hook.pid, code, lines };
};

const inBackground = (w) => `after-ship-core: the other repos get ${CORE} ${NEW} in the background; its log is ${gitPath(w.log)}`;

// A run that asks npm again and again, for as long as a case holds NEW back.
const ASKING = { WORKKIT_NPM_TIMEOUT: String(SPAWN_TIMEOUT), WORKKIT_NPM_POLL_INTERVAL: '10' };
// A run whose time is up after a few asks.
const GIVING_UP = { WORKKIT_NPM_TIMEOUT: '500', WORKKIT_NPM_POLL_INTERVAL: '10' };

/** The wait for the background run going in `w` to ask npm `more` times from here on, so it has seen NEW missing. */
const askedAgain = async (t, w, more) => {
  const asked = w.feed.count('view');
  await t.waitFor(() => assert.ok(w.feed.count('view') >= asked + more, `npm was asked ${w.feed.count('view')} times, the log holds: ${logged(w).join(' | ')}`), { timeout: SPAWN_TIMEOUT });
};

const updated = (count) => `updated in ${count} package.json file(s), uncommitted: they ride its next ship`;
const closing = (counts, others) => `after-ship-core: v${NEW}: ${counts}; ${others} of the other repos do not use workkit-core`;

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
  const version = run('npm', ['--version'], { env: npmEnv(mkTmp('after-ship-core-home-')) }).stdout.trim();
  return Number(version.split('.')[0]) < 11 && `npm ${version} runs a linked folder's prepare even with --ignore-scripts`;
};

describe('after-ship-core: the kit\'s hook that takes the other repos to the workkit-core that shipped', { skip: skipWithoutNpm() }, () => {
  before(async () => { registry = await openRegistry(); });
  after(() => registry?.close());

  test('the hook, npm still without the version: it ends at exit 0 with no repo changed; once npm has it, each repo gets it and the log ends on exit 0', async (t) => {
    const w = await mkWorld({ one: behind, two: behind }, { outAt: Infinity, vars: ASKING });
    const hook = await asHook(t, w);
    assert.strictEqual(hook.code, 0, `exit 0, got: ${hook.lines.join(' | ')}`);
    assert.deepStrictEqual(hook.lines, [inBackground(w)], 'its one line names the log');
    // As when the terminal that shipped is closed: the run has a session of its own, so this reaches nothing.
    await endGroup(hook.pid);
    await askedAgain(t, w, 2);
    assert.deepStrictEqual(['ship', 'one', 'two'].flatMap(w.changed), [], 'no repo has changed');
    w.feed.outAt = 0;
    const log = await ended(t, w);
    assert.strictEqual(log.at(-1), 'after-ship-core: exit 0', `the log's last line, got: ${log.join(' | ')}`);
    for (const name of ['one', 'two']) assert.deepStrictEqual(coreOf(w.repos[name]), AT_NEW, `${name} has the new version`);
  });

  test('the hook of a ship with no version: its one line, exit 0, and no log', async (t) => {
    const w = await mkWorld({ one: behind });
    delete w.env.WORKKIT_VERSION;
    const hook = await asHook(t, w);
    assert.deepStrictEqual(hook.lines, ['after-ship-core: a ship with no version runs nothing'], 'its one line');
    assert.strictEqual(hook.code, 0, 'exit 0');
    assert.strictEqual(fs.existsSync(w.log), false, 'nothing was started, so there is no log');
  });

  test('the hook started in no git repo: one line, exit 1, and nothing started', async (t) => {
    const w = await mkWorld({});
    delete w.env.WORKKIT_REPO;
    const hook = await asHook(t, w, mkTmp('after-ship-core-nowhere-'));
    assert.strictEqual(hook.lines.length, 1, `one line, got: ${hook.lines.join(' | ')}`);
    assert.ok(hook.lines[0].startsWith('after-ship-core: '), `the line is the script's, got: ${hook.lines[0]}`);
    assert.strictEqual(hook.code, 1, 'exit 1');
    assert.strictEqual(w.begun, 0, `no run was started, got: ${hook.lines[0]}`);
  });

  test('the hook whose run cannot start, a folder standing where its log goes: one line saying why, exit 1, and no repo changed', async (t) => {
    const w = await mkWorld({ one: behind });
    fs.mkdirSync(w.log, { recursive: true });
    const hook = await asHook(t, w);
    assert.strictEqual(hook.lines.length, 1, `one line, got: ${hook.lines.join(' | ')}`);
    // The system's own code for it differs by platform, and a line may say it in words.
    assert.match(hook.lines[0], /^after-ship-core: .*\b(EISDIR|EINVAL|EPERM|EACCES|directory|folder)\b/, 'the line is the script\'s and says why');
    assert.strictEqual(hook.code, 1, 'exit 1');
    assert.deepStrictEqual(['ship', 'one'].flatMap(w.changed), [], 'no repo has changed');
  });

  test('the hook, npm never with the version: it still ends at exit 0; the log holds one line and exit 1, and nothing changed', async (t) => {
    const w = await mkWorld({ one: behind }, { outAt: Infinity, vars: GIVING_UP });
    const hook = await asHook(t, w);
    assert.strictEqual(hook.code, 0, `exit 0, got: ${hook.lines.join(' | ')}`);
    assert.deepStrictEqual(hook.lines, [inBackground(w)], 'its one line names the log');
    const log = await ended(t, w);
    assert.strictEqual(log.length, 2, `one line and the exit, got: ${log.join(' | ')}`);
    assert.ok(log[0].startsWith('after-ship-core: '), `the line is the script's, got: ${log[0]}`);
    assert.strictEqual(log[1], 'after-ship-core: exit 1', 'the exit');
    assert.deepStrictEqual(coreOf(w.repos.one), AT_OLD, 'the repo holds the old version');
    assert.deepStrictEqual(w.changed('one'), [], 'the repo is as it was');
  });

  test('two hooks over an older ship\'s log, the second while the first\'s run still waits for npm: the first starts the log fresh, the second keeps what is there, and its run waits for the first to end, then does its own', async (t) => {
    // The bound every lock of the kit has is far shorter than the hour a run may wait for npm.
    const w = await mkWorld({ one: behind, two: behind }, { outAt: Infinity, vars: { ...ASKING, WORKKIT_LOCK_TIMEOUT: '200' } });
    // No exit line: left in the log, it would pass for the end of a run this case began.
    writeAt(w.repos.ship, '.workkit/logs/after-ship-core.log', 'after-ship-core: said by an older ship\n');
    const hooked = async (which) => {
      const hook = await asHook(t, w);
      assert.strictEqual(hook.code, 0, `the ${which}: exit 0, got: ${hook.lines.join(' | ')}`);
      assert.deepStrictEqual(hook.lines, [inBackground(w)], `the ${which}: its one line`);
    };
    await hooked('first');
    await askedAgain(t, w, 1);
    assert.deepStrictEqual(logged(w), [], 'no run was going, so the older ship\'s lines are gone');
    // A run says nothing while npm lacks the version, so the case writes the line it has said by then.
    const SAID = 'after-ship-core: said by the first run';
    fs.appendFileSync(w.log, `${SAID}\n`);
    await hooked('second');
    await askedAgain(t, w, 8);
    assert.deepStrictEqual(logged(w), [SAID], 'the first run is going, so its line is kept, and neither has given up');
    w.feed.outAt = 0;
    const log = await ended(t, w);
    const said = log.map((line) => (isExit(line) ? line : stateIn(w, line))).filter(Boolean);
    assert.deepStrictEqual(said, [
      ['one', updated(1)], ['two', updated(1)], 'after-ship-core: exit 0',
      ['one', 'current'], ['two', 'current'], 'after-ship-core: exit 0',
    ], `one run whole, then the other, got: ${log.join(' | ')}`);
    for (const name of ['one', 'two']) assert.deepStrictEqual(coreOf(w.repos[name]), AT_NEW, `${name} has the new version`);
  });

  test('case 1: two repos behind and one current: one line each in roster order, the two at the new version and uncommitted, none for the shipping repo, the counts last, exit 0', async () => {
    const w = await mkWorld({
      one: behind, now: current, two: behind, other: holding(manifest({})),
    });
    const { code, all, lines, states } = await runCore(w);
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
    const { code, all, states } = await runCore(w);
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
    const { code, all, states } = await runCore(w);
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
    const { code, all, states } = await runCore(w);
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
    const { code, all, lines } = await runCore(w);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(lines, [closing('0 updated, 0 current, 0 needs attention', 3)], 'the last line alone');
    assert.deepStrictEqual(['folder', 'hosted', 'peer'].flatMap(w.changed), [], 'no repo changed');
    assert.deepStrictEqual(w.feed.asks, [], 'the registry was asked nothing');
  });

  test('case 6: npm fails in the first repo: its line with npm\'s cause under it, at most 5 lines, the second still updated, exit 0', async () => {
    const w = await mkWorld({ fails: holding(manifest({ dependencies: { gone: '1.0.0' }, ...naming(`^${OLD}`) })), next: behind });
    const {
      code, all, lines, states, under,
    } = await runCore(w);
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
    const first = await runCore(w);
    assert.deepStrictEqual(first.states, [['one', updated(1)], ['plain', updated(2)]], `the first run updated both, got: ${first.all}`);
    const files = { one: ['package.json', LOCK], plain: ['package.json', LOCK, 'packages/a/package.json', 'packages/b/package.json', 'packages/c/package.json'] };
    const bytes = () => Object.entries(files).flatMap(([name, rels]) => rels.map((rel) => fs.readFileSync(path.join(w.repos[name], rel), 'utf8')));
    const held = bytes();
    const installs = w.feed.count('install');
    const { code, all, lines, states } = await runCore(w);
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
      return mkTmp('after-ship-core-nowhere-');
    },
    'no WORKKIT_VERSION': (w) => { delete w.env.WORKKIT_VERSION; },
    'a roster that does not parse': (w) => {
      const roster = path.join(w.home, '.workkit', '.repos.json');
      fs.writeFileSync(roster, fs.readFileSync(roster, 'utf8').trim().slice(0, -2));
    },
  };
  for (const [what, refuse] of Object.entries(REFUSED)) {
    test(`case 8: ${what}: one after-ship-core line, npm never asked, nothing changed, exit 1`, async () => {
      const w = await mkWorld({ one: behind });
      const { code, all, lines } = await runCore(w, refuse(w));
      assert.strictEqual(code, 1, `exit 1, got: ${all}`);
      assert.strictEqual(lines.length, 1, `one line, got: ${all}`);
      assert.ok(lines[0].startsWith('after-ship-core: '), `the line is the script's, got: ${all}`);
      assert.deepStrictEqual(w.feed.asks, [], 'the registry was asked nothing');
      assert.deepStrictEqual(w.changed('one'), [], 'the repo is as it was');
    });
  }

  test('case 9: a version npm never has: one line once the time is up, nothing changed, exit 1', async () => {
    const w = await mkWorld({ one: behind }, { outAt: Infinity, vars: GIVING_UP });
    const { code, all, lines } = await runCore(w);
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.strictEqual(lines.length, 1, `one line, got: ${all}`);
    assert.ok(lines[0].startsWith('after-ship-core: '), `the line is the script's, got: ${all}`);
    assert.deepStrictEqual(coreOf(w.repos.one), AT_OLD, 'the repo holds the old version');
    assert.deepStrictEqual(w.changed('one'), [], 'the repo is as it was');
  });

  test('case 11: a package.json that does not parse: that repo needs attention in its place in the roster, and the repos around it get theirs, exit 0', async () => {
    const w = await mkWorld({ now: current, broken: holding(manifest(naming(`^${OLD}`)).trimEnd().slice(0, -1)), then: current });
    const { code, all, lines, states } = await runCore(w);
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
    const { code, all, lines, states } = await runCore(w);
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
        const pulled = mkTmp('after-ship-core-pulled-');
        await current(pulled);
        for (const file of ['package.json', LOCK]) fs.copyFileSync(path.join(pulled, file), path.join(dir, file));
      },
      own: async (dir, env) => {
        await workspaces({}, `^${NEW}`)(dir, env);
        layOld(dir, 'packages/a');
        fs.rmSync(path.join(dir, 'node_modules', '.package-lock.json'));
      },
    }, { outAt: 0 });
    const { code, all, states } = await runCore(w);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    const line = `installed ${NEW}, which its package.json already asked for`;
    assert.deepStrictEqual(states, [['root', line], ['own', line]], `each line says what was done, got: ${all}`);
    assert.deepStrictEqual(coreOf(w.repos.root), AT_NEW, 'the root loads the new version');
    assert.ok(!fs.existsSync(path.join(w.repos.own, 'packages', 'a', 'node_modules', CORE)), 'the package loads the root\'s copy');
  });

  test('case 14: npm ends well and leaves the older copy: the repo needs attention, never updated', async () => {
    // A dry run is npm's own way to end well with nothing done.
    const w = await mkWorld({ kept: behind }, { vars: { npm_config_dry_run: 'true' } });
    const { code, all, states } = await runCore(w);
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
    const { code, all, states } = await runCore(w);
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

  test('npm already has a later version than the one that shipped, and installs that one: the repo is updated and needs no attention, exit 0', async () => {
    // OLD is the version that shipped here, NEW the later one its range takes, and the repo is behind both.
    const w = await mkWorld({
      one: async (dir, env) => {
        await holding(manifest(naming(`^${BEFORE}`)))(dir, env);
        writeAt(dir, `node_modules/${CORE}/package.json`, JSON.stringify({ name: CORE, version: BEFORE }));
      },
    }, { outAt: 0, vars: { WORKKIT_VERSION: OLD, WORKKIT_TAG: `v${OLD}`, WORKKIT_PREVIOUS_TAG: `v${BEFORE}` } });
    const { code, all, states } = await runCore(w);
    assert.strictEqual(coreOf(w.repos.one).installed, NEW, `npm put the later version in, got: ${all}`);
    assert.deepStrictEqual(states, [['one', updated(1)]], `it was updated, got: ${all}`);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
  });

  test('a late run of an older version over a repo that already has a later one: the repo is current, and its range, lock and installed copy stay, exit 0', async () => {
    const w = await mkWorld({ ahead: current }, { outAt: 0, vars: { WORKKIT_VERSION: BEFORE, WORKKIT_TAG: `v${BEFORE}`, WORKKIT_PREVIOUS_TAG: 'v0.8.0' } });
    const { code, all, states } = await runCore(w);
    assert.deepStrictEqual(coreOf(w.repos.ahead), AT_NEW, `it still has the later version, got: ${all}`);
    assert.deepStrictEqual(w.changed('ahead'), [], 'its package.json and its lock are as they were');
    assert.deepStrictEqual(states, [['ahead', 'current']], `its line, got: ${all}`);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
  });

  test('a late run over a repo where one package.json already asks for a later version: the repo is current, and none of its files change', async () => {
    const w = await mkWorld({ mixed: workspaces(naming(`^${NEW}`), `^${BEFORE}`) }, { outAt: 0, vars: { WORKKIT_VERSION: OLD, WORKKIT_TAG: `v${OLD}`, WORKKIT_PREVIOUS_TAG: `v${BEFORE}` } });
    const { code, all, states } = await runCore(w);
    assert.deepStrictEqual(states, [['mixed', 'current']], `its line, got: ${all}`);
    assert.deepStrictEqual(w.changed('mixed'), [], 'the later run did that repo, so this one leaves it');
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
  });

  test('npm has the version only at the second ask: the script asks again, then updates', async () => {
    const w = await mkWorld({ one: behind }, { outAt: 2, vars: ASKING });
    const { code, all, states } = await runCore(w);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(w.feed.count('view'), 2, `two asks, got: ${w.feed.asks}`);
    assert.deepStrictEqual(states, [['one', updated(1)]], `it was updated, got: ${all}`);
    assert.deepStrictEqual(coreOf(w.repos.one), AT_NEW, 'the new version is in');
  });
});
