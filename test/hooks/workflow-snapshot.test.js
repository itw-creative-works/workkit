// Tests for workflow:snapshot: snapshotPlan({ lines, cwd, roster, run, read, env }) in hooks/mods/snapshot.js decides,
// over one Bash call's gh journal lines, a take at a claim and a drop at a release (a real gh call through the shim
// proves the line read); `node workflow/lib/snapshot.js take|add|stale|drop <root>` copies and judges for real in a
// temp repo with its own home and a fake gh. The wiring, the loader's take, a claim's mode:
// test/mods/post-tool-use-bash.test.ts. The machine's daily sweep of snapshots: test/scripts/leftovers.test.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, start, SPAWN_TIMEOUT, waitTimedOut,
} = require('../lib/harness');
const {
  NODE_DIR, shellPath, stubToolJs, joinPath, systemPathWith, homeEnv, spawnBash, spawnSync,
  IS_WINDOWS, skipWithoutModes, skipWithoutCaughtSignal,
} = require('../lib/platform');
const { makeGhStub, ghCalls } = require('../lib/gh-stub');
const { mkRepo, mkOriginRepo, commitGh } = require('../lib/git-repo');
const { queriedIn } = require('../lib/issues-read-answers');
const { heldGh } = require('../lib/held-gh');
const { kitUnder } = require('../lib/kit-under');
const {
  snapshotBase, snapshotKey, snapshotDir, treeOf,
} = require('../lib/red-snapshot');
const { homeOf, daysAgo, removalOver } = require('../lib/workflow-home');
const { scratchKit, shimArgv, journalFileText } = require('../lib/identity');
const { mods, ghEntry } = require('../lib/mods-inputs');
const { underEnv } = require('../lib/under-env');
const { followingRemoval } = require('../lib/link-follow');
const { reap, STAYS, SPINS } = require('../lib/supervise');

const KIT = path.join(__dirname, '..', '..');
const SNAPSHOT = path.join(KIT, 'workflow', 'lib', 'snapshot.js');

// The journal lines a successful gh write leaves, one per call.
const CLAIM = (n, over = {}) => ghEntry({ numbers: [n], add: ['status:building'], ...over });
const QA = (n) => ghEntry({ numbers: [n], add: ['status:qa'], remove: ['status:building'] });
const BLOCK = (n) => ghEntry({ numbers: [n], add: ['status:blocked'], remove: ['status:building'] });
const COMPLETE = (n) => ghEntry({ numbers: [n], add: ['status:complete'], remove: ['status:qa'] });
const CLOSE = (n) => ghEntry({ sub: 'close', numbers: [n] });

/** The `issue list` answer: each number open at status:building. */
const building = (...numbers) => numbers.map((number) => ({ number, labels: [{ name: 'status:building' }] }));
/** The `issue list` answer: each number open at status:qa. */
const atQa = (...numbers) => numbers.map((number) => ({ number, labels: [{ name: 'status:qa' }] }));
/** An open issue as an issues read answers it, at one status. */
const at = (stage) => ({ state: 'OPEN', labels: [{ name: `status:${stage}` }] });
const CLOSED = { state: 'CLOSED', labels: [] };

// The plan's world: the session repo and another, both on the roster.
const HERE = '/w/repo';
const OTHER = '/w/other';
const ROSTER = { repos: { [HERE]: 'enabled', [OTHER]: 'enabled' } };
const SLUGS = { [HERE]: 'acme/repo', [OTHER]: 'owner/other' };

/**
 * snapshotPlan over the journal `lines` of one Bash call from the session repo,
 * `ghSlugs` each folder's repo gh acts on where it is not its origin; hands back the plan.
 */
const planOf = (lines, {
  roster = ROSTER, cwd = HERE, slugs = SLUGS, ghSlugs = {},
} = {}) => mods('snapshot').snapshotPlan({
  lines,
  cwd,
  roster,
  // Each folder's remotes as git answers them: its slug as origin, and an upstream where gh acts on another repo.
  run: async (argv, { cwd: dir }) => {
    const origin = slugs[dir] ? `https://github.com/${slugs[dir]}.git` : null;
    if (argv.includes('get-url')) return origin ? { exitCode: 0, stdout: `${origin}\n` } : { exitCode: 2, stdout: '' };
    const upstream = ghSlugs[dir] ? `remote.upstream.url https://github.com/${ghSlugs[dir]}.git\n` : '';
    const remotes = `${origin ? `remote.origin.url ${origin}\n` : ''}${upstream}`;
    return remotes ? { exitCode: 0, stdout: remotes } : { exitCode: 1, stdout: '' };
  },
  env: {},
  // Each folder's git config naming its slug as origin, what the roster search reads.
  read: async (p) => {
    const slug = p.endsWith('/.git/config') ? slugs[p.slice(0, -'/.git/config'.length)] : null;
    return slug ? `[remote "origin"]\n\turl = https://github.com/${slug}.git\n` : null;
  },
});
// The plan as its steps, one per line in order (a lone answer is one step).
const stepsOf = (plan) => (Array.isArray(plan) ? plan : (plan ? [plan] : []));
const rootsOf = (plan, key) => stepsOf(plan).filter((s) => s && s[key]).map((s) => s[key]);
const takes = (plan) => rootsOf(plan, 'take');
const drops = (plan) => rootsOf(plan, 'drop');
// Every issue number the plan's takes record, sorted.
const takenIssues = (plan) => stepsOf(plan).filter((s) => s && s.take).flatMap((s) => s.issues.map(String)).sort();

// The shim's kit, copied once: a call through it writes nothing there.
let kit = null;
const shimDir = () => path.join(kit ??= scratchKit(), 'workflow', 'identity');

/**
 * A repo with origin acme/repo, its folder as the shim's cwd spells it, and a
 * home of its own; `other` a folder the roster below lists as other/rostered.
 */
const mkShimWorld = () => {
  const root = fs.realpathSync(mkTmp('snapshot-shim-'));
  const [here, other] = ['repo', 'other'].map((name) => path.join(root, name));
  for (const dir of [here, other]) fs.mkdirSync(dir);
  mkOriginRepo(here, 'https://github.com/acme/repo.git');
  const roster = { repos: { [here]: 'enabled', [other]: 'enabled' } };
  return {
    here, other, home: mkTmp('snapshot-shim-home-'), roster, slugs: { [here]: 'acme/repo', [other]: 'other/rostered' },
  };
};

/**
 * `gh <args>` through the shim from the world's repo in a Claude session, the
 * real gh a stub that exits 0, or 1 when `fails`; hands back the journal's
 * lines for the repo afterwards, parsed by the post-Bash hook's own reader.
 */
const viaShim = (w, args, { fails = false } = {}) => {
  let bin = makeGhStub().binDir;
  if (fails) {
    bin = mkTmp('snapshot-gh-fails-');
    stubToolJs(bin, 'gh', "process.stderr.write('HTTP 422: Validation Failed\\n'); process.exitCode = 1;");
  }
  const env = homeEnv(w.home, { PATH: systemPathWith(shimDir(), bin, NODE_DIR), CLAUDECODE: '1' });
  delete env.GH_TOKEN;
  delete env.GITHUB_TOKEN;
  const res = spawnBash(shimArgv(path.join(shimDir(), 'gh'), args), {
    cwd: w.here, env, encoding: 'utf8', timeout: SPAWN_TIMEOUT,
  });
  assert.strictEqual(res.status, fails ? 1 : 0, `the shim's exit is the real gh's (stderr: ${res.stderr})`);
  return mods('markers').journalLines(journalFileText(path.join(w.home, '.workkit'), w.here));
};

// The gh a world's engine asks unless a case names its own: issues 1 to 10, each at status:complete. Made once.
let doneGh = null;
const allDone = () => (doneGh ??= commitGh({
  issues: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i + 1, at('complete')])),
}).binDir);

/**
 * A repo with a root package.json, `src/x.js` and a test, committed; a
 * gitignored `dist/out.js`, `.env` and `node_modules/tiny` beside them.
 */
const mkWorld = (prefix = 'snapshot-') => {
  const w = mkRepo(prefix, {
    'package.json': `${JSON.stringify({ name: 'fixture', private: true })}\n`,
    '.gitignore': 'node_modules/\ndist/\n.env\n',
    'src/x.js': 'module.exports = 1;\n',
    'tests/x.test.js': "require('../src/x');\n",
  });
  w.write('dist/out.js', 'module.exports = 1;\n');
  w.write('.env', 'KEY="snap"\n');
  w.write('node_modules/tiny/index.js', 'module.exports = 5;\n');
  return { ...w, env: { ...w.env, PATH: joinPath(allDone(), w.env.PATH) } };
};

// The root as the hook hands it to the command: git's own top-level answer.
const rootOf = (w) => w.git('rev-parse', '--show-toplevel').trim();

/**
 * `node workflow/lib/snapshot.js <mode> <root> ...args` for world `w`, its PATH
 * `envPath` when given, any `extra` env on top.
 */
const mode = (w, name, args = [], envPath = null, extra = {}) => {
  const res = spawnSync(process.execPath, [SNAPSHOT, name, rootOf(w), ...args], {
    env: { ...w.env, ...(envPath ? { PATH: envPath } : {}), ...extra }, encoding: 'utf8', timeout: SPAWN_TIMEOUT,
  });
  return { code: res.status, stdout: res.stdout || '', stderr: res.stderr || '' };
};
const ok = (out, what) => assert.strictEqual(out.code, 0, `${what} exits 0: ${out.stderr}`);
const take = (w, ...nums) => {
  const out = mode(w, 'take', nums.map(String));
  ok(out, `take ${nums}`);
  assert.ok(fs.existsSync(path.join(snapshotDir(homeOf(w), w.repo), 'tree')), `take ${nums} left a snapshot: ${out.stderr}`);
  return out;
};

/**
 * World `w` with `cache/` ignored and committed so, holding a downloaded app:
 * its own ignored `package.json` and `cache/app/node_modules/x/index.js`.
 */
const withCache = (w) => {
  w.write('.gitignore', 'node_modules/\ndist/\n.env\ncache/\n');
  w.git('commit', '-q', '-am', 'ignore cache');
  w.write('cache/app/package.json', `${JSON.stringify({ name: 'app' })}\n`);
  w.write('cache/app/node_modules/x/index.js', 'module.exports = 9;\n');
  return w;
};
const CACHED = path.join('cache', 'app', 'node_modules', 'x', 'index.js');
const takenTree = (w) => treeOf(path.join(snapshotDir(homeOf(w), w.repo), 'tree'));
const modulesIn = (tree, under = '') => Object.keys(tree)
  .filter((k) => k.startsWith(under) && k.split(path.sep).includes('node_modules'));

const read = (snap, name) => fs.readFileSync(path.join(snap, name), 'utf8');
const issuesOf = (snap) => read(snap, 'issues').split('\n').filter(Boolean).sort();
// The snapshots of the world's home and their copies, by name: never a lock or a waiting list beside one.
const snapshots = (w) => {
  const dir = snapshotBase(homeOf(w));
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => /^[0-9a-f]{40}(\.[A-Za-z0-9]{6})?$/.test(name)) : [];
};
/** Wait until the snapshot of world `w` stands alone, since the old one a take replaced goes in the background. */
const standsAlone = (t, w) => t.waitFor(() => assert.deepStrictEqual(snapshots(w), [snapshotKey(w.repo)], 'nothing stands beside the snapshot'), { timeout: SPAWN_TIMEOUT });
/** The numbers on the waiting list beside the snapshot `snap`, sorted; null with no list there. */
const waitingFor = (snap) => {
  const list = `${snap}.waiting`;
  return fs.existsSync(list) ? fs.readFileSync(list, 'utf8').split('\n').filter(Boolean).sort() : null;
};
// Every path under `dir` named for the repo's snapshot, its temporary siblings included.
const keyedUnder = (dir, w) => Object.keys(treeOf(dir)).filter((k) => path.basename(k).startsWith(snapshotKey(w.repo)));
const workingPaths = (w) => w.git('diff', 'HEAD', '--name-only', '--no-renames', '-z')
  + w.git('ls-files', '--others', '--exclude-standard', '-z');

/**
 * A preload every node under a take loads through NODE_OPTIONS. In a copy's own node, the one
 * whose arguments name tree-copy.js, it marks that the copy started and then holds it until
 * `release()`, so a case acts while the take copies; `count()` is how many copies started, `pids()` whose.
 */
const heldCopies = () => {
  const dir = mkTmp('snapshot-hold-');
  const [started, go, preload] = ['started', 'go', 'hold.js'].map((name) => path.join(dir, name));
  fs.mkdirSync(started);
  fs.writeFileSync(preload, [
    "if (process.argv.slice(1).some((arg) => require('path').basename(arg) === 'tree-copy.js')) {",
    "  const fs = require('fs');",
    `  fs.writeFileSync(require('path').join(${JSON.stringify(started)}, String(process.pid)), '');`,
    `  ${SPINS} { if (fs.existsSync(${JSON.stringify(go)})) break; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5); }`,
    '}',
    '',
  ].join('\n'));
  return { count: () => fs.readdirSync(started).length, pids: () => fs.readdirSync(started).map(Number), release: () => fs.writeFileSync(go, ''), nodeOptions: `--require ${preload}` };
};

/**
 * Takes on world `w` whose copies are held (heldCopies): `take(n, env)` starts one for #n with `env` over the world's, and `underWay(...nums)` waits until
 * the waiting list holds those numbers, sorted, and a copy has started. The case's end ends each take, and each copy never released.
 */
const heldTakes = (t, w) => {
  const copies = heldCopies();
  const [root, snap] = [rootOf(w), snapshotDir(homeOf(w), w.repo)];
  const started = [];
  let held = true;
  t.after(async () => {
    await Promise.all(started.map((claim) => claim.end('SIGKILL')));
    if (held) reap(...copies.pids());
  });
  return {
    ...copies,
    release: () => {
      held = false;
      copies.release();
    },
    take: (n, env = {}) => {
      const claim = start(process.execPath, [SNAPSHOT, 'take', root, String(n)], { env: { ...w.env, NODE_OPTIONS: copies.nodeOptions, ...env } });
      started.push(claim);
      return claim;
    },
    underWay: (...nums) => t.waitFor(() => {
      assert.deepStrictEqual(waitingFor(snap), nums.map(String), 'each take has its number on the waiting list');
      assert.ok(copies.count() > 0, 'no take reached its copy');
    }, { timeout: SPAWN_TIMEOUT }),
  };
};

/** One mode of the engine's command with gh answering `issues`, exit 0: every call gh got. */
const modeWith = (w, issues, name, ...args) => {
  const gh = commitGh({ issues });
  ok(mode(w, name, args, joinPath(gh.binDir, w.env.PATH)), `${name} ${args.join(' ')}`);
  return gh.calls();
};

// The stale mode's answer with gh's building list stubbed (`fails` for a gh that cannot answer).
const stale = (w, list, fails = false) => {
  const stub = makeGhStub({ list, fails });
  const out = mode(w, 'stale', [], joinPath(stub.binDir, w.env.PATH));
  return { code: out.code, calls: ghCalls(stub) };
};

describe('workflow:snapshot: the claim', () => {
  test('a claim with no snapshot takes one: the plan is a take of the session repo', async () => {
    assert.deepStrictEqual(takes(await planOf([CLAIM(5)])), [HERE], 'the claim takes the session repo');
  });

  test('a claim with no snapshot takes one: the whole tree, gitignored files in, no node_modules, no .git, head, paths and issues recorded', () => {
    const w = mkWorld();
    w.write('src/x.js', 'module.exports = 2;\n');
    w.write('src/new.js', 'module.exports = 3;\n');
    w.write('pkg/package.json', `${JSON.stringify({ name: 'pkg' })}\n`);
    w.git('add', 'pkg/package.json');
    w.git('commit', '-q', '-m', 'pkg');
    w.write('pkg/node_modules/dep/index.js', 'module.exports = 7;\n');
    take(w, 5);
    const snap = snapshotDir(homeOf(w), w.repo);
    assert.ok(fs.existsSync(path.join(snap, 'tree')), `the snapshot's tree exists at ${snap}`);
    const tree = treeOf(path.join(snap, 'tree'));
    assert.deepStrictEqual(Object.keys(tree).filter((k) => k.split(path.sep).includes('node_modules')), [], 'no node_modules anywhere in the snapshot, on every platform');
    assert.deepStrictEqual(tree, treeOf(w.repo, { skipModules: true }), 'everything else is the repo folder');
    assert.strictEqual(tree[path.join('dist', 'out.js')], 'file module.exports = 1;\n', 'the gitignored dist/ is in it');
    assert.strictEqual(tree['.env'], 'file KEY="snap"\n', 'the gitignored .env is in it');
    assert.strictEqual(tree[path.join('src', 'x.js')], 'file module.exports = 2;\n', 'the working edit is in it');
    assert.ok(!('.git' in tree) && !fs.existsSync(path.join(snap, 'tree', '.git')), 'no .git in the snapshot');
    assert.strictEqual(read(snap, 'head'), `${w.git('rev-parse', 'HEAD').trim()}\n`, 'head is HEAD, one sha line');
    assert.strictEqual(read(snap, 'paths'), workingPaths(w), 'paths is the working-change list, NUL-separated');
    assert.deepStrictEqual(issuesOf(snap), ['5'], 'issues records the claim');
  });

  test('an untracked, not ignored pkg/package.json makes pkg/node_modules a package\'s: the take leaves it out', () => {
    const w = mkWorld();
    w.write('pkg/package.json', `${JSON.stringify({ name: 'pkg' })}\n`);
    w.write('pkg/node_modules/dep/index.js', 'module.exports = 7;\n');
    take(w, 5);
    const tree = takenTree(w);
    assert.strictEqual(tree[path.join('pkg', 'package.json')], 'file {"name":"pkg"}\n', 'the untracked package.json is in it');
    assert.deepStrictEqual(modulesIn(tree, 'pkg'), [], 'no pkg/node_modules path in the snapshot');
  });

  test('a node_modules inside an ignored folder, no package.json git sees above it: the take holds its file as a regular file', () => {
    const w = withCache(mkWorld());
    take(w, 5);
    assert.strictEqual(takenTree(w)[CACHED], 'file module.exports = 9;\n', 'the downloaded app\'s module is copied as it is');
  });

  test('a relative symlink in an ignored folder\'s node_modules: the take holds the link with its target', () => {
    const w = withCache(mkWorld());
    fs.symlinkSync('x', path.join(w.repo, 'cache', 'app', 'node_modules', 'y'), 'dir');
    take(w, 5);
    assert.strictEqual(takenTree(w)[path.join('cache', 'app', 'node_modules', 'y')], 'link x', 'the link is copied as a link');
  });

  test('pkg/node_modules beside no package.json git sees, pkg not ignored: the take holds it', () => {
    const w = mkWorld();
    w.write('pkg/node_modules/dep/index.js', 'module.exports = 7;\n');
    take(w, 5);
    assert.strictEqual(takenTree(w)[path.join('pkg', 'node_modules', 'dep', 'index.js')], 'file module.exports = 7;\n', 'a node_modules no package owns is copied as it is');
  });

  // World `w` whose home's .workkit is the repo's dotfiles/.workkit, `ignore`
  // its lines in .gitignore, settings.json tracked there.
  const homeInRepo = (w, ignore) => {
    w.write('.gitignore', `node_modules/\ndist/\n.env\n${ignore.join('\n')}\n`);
    w.write(path.join('dotfiles', '.workkit', 'settings.json'), '{}\n');
    w.git('add', '-A');
    w.git('commit', '-q', '-m', 'home in the repo');
    fs.symlinkSync(path.join(w.repo, 'dotfiles', '.workkit'), w.workflowHome, 'dir');
    return w;
  };
  const homeKeys = (tree, dir) => Object.keys(tree).filter((k) => k.startsWith(path.join('dotfiles', '.workkit', dir)));

  test('a home whose .workkit links into the repo: the take leaves out every path git ignores there and copies the rest', () => {
    const w = homeInRepo(mkWorld(), ['dotfiles/.workkit/*', '!dotfiles/.workkit/settings.json', '!dotfiles/.workkit/notes.md']);
    w.write(path.join('dotfiles', '.workkit', 'tower', 'README.md'), 'the home clone\n');
    w.write(path.join('dotfiles', '.workkit', 'hooks.log'), 'a hook line\n');
    w.write(path.join('dotfiles', '.workkit', 'identity', 'login.json'), '{}\n');
    w.write(path.join('dotfiles', '.workkit', 'notes.md'), 'not ignored\n');
    w.write(path.join('tower', 'README.md'), 'the repo\'s own\n');
    take(w, 5);
    const tree = takenTree(w);
    for (const dir of ['markers', 'tower', 'hooks.log', 'identity']) assert.deepStrictEqual(homeKeys(tree, dir), [], `no ${dir} path in the snapshot`);
    assert.strictEqual(tree[path.join('dotfiles', '.workkit', 'settings.json')], 'file {}\n', 'the tracked file is copied');
    assert.strictEqual(tree[path.join('dotfiles', '.workkit', 'notes.md')], 'file not ignored\n', 'the untracked file git does not ignore is copied');
    assert.strictEqual(tree[path.join('tower', 'README.md')], 'file the repo\'s own\n', 'the repo\'s own tower folder is copied');
  });

  test('a home whose .workkit links into a repo that ignores nothing there: the take writes nothing under the repo, its snapshot under HOME\'s .cache/workkit/snapshot, the markers folder left out', () => {
    const w = homeInRepo(mkWorld(), []);
    w.write(path.join('dotfiles', '.workkit', 'hooks.log'), 'a hook line\n');
    w.write(path.join('dotfiles', '.workkit', 'markers', 'claude-gh-journal', 'x'), 'a journal line\n');
    take(w, 5);
    assert.deepStrictEqual(keyedUnder(fs.realpathSync(w.repo), w), [], 'no snapshot folder and no temporary sibling under the repo');
    const tree = takenTree(w);
    assert.deepStrictEqual(homeKeys(tree, 'markers'), [], 'no markers path in the snapshot');
    assert.strictEqual(tree[path.join('dotfiles', '.workkit', 'hooks.log')], 'file a hook line\n', 'a file git does not ignore is copied');
  });

  test('WORKKIT_USER_DIR elsewhere does not move the snapshot; another HOME does', () => {
    const w = mkWorld();
    const elsewhere = mkTmp('snapshot-workflow-home-');
    ok(mode(w, 'take', ['5'], null, { WORKKIT_USER_DIR: shellPath(elsewhere) }), 'take 5 with WORKKIT_USER_DIR elsewhere');
    const snap = snapshotDir(homeOf(w), w.repo);
    assert.ok(fs.existsSync(path.join(snap, 'tree')), `the snapshot is under HOME's cache: ${snapshots(w)}`);
    assert.deepStrictEqual(keyedUnder(elsewhere, w), [], 'nothing of it under WORKKIT_USER_DIR');
    const other = mkTmp('snapshot-other-home-');
    ok(mode(w, 'take', ['6'], null, { HOME: shellPath(other), USERPROFILE: other, WORKKIT_USER_DIR: shellPath(elsewhere) }), 'take 6 with another HOME');
    assert.deepStrictEqual(issuesOf(snapshotDir(other, w.repo)), ['6'], 'the take under the other HOME records #6');
    assert.deepStrictEqual(issuesOf(snap), ['5'], 'the first HOME\'s snapshot is as it was');
  });

  test('a repo that is HOME, the snapshot\'s home inside it: the tree holds no .cache/workkit/snapshot, and a second take does not grow', () => {
    const w = mkWorld();
    w.write(path.join('.cache', 'other', 'keep.txt'), 'kept\n');
    const tookAt = (n) => {
      ok(mode(w, 'take', [n], null, { HOME: shellPath(w.repo), USERPROFILE: w.repo }), `take ${n} with HOME the repo`);
      return treeOf(path.join(snapshotDir(w.repo, w.repo), 'tree'));
    };
    const first = tookAt('5');
    assert.deepStrictEqual(Object.keys(first).filter((k) => k.startsWith(path.join('.cache', 'workkit', 'snapshot'))), [], 'no .cache/workkit/snapshot path in the tree');
    assert.strictEqual(first[path.join('.cache', 'other', 'keep.txt')], 'file kept\n', 'the rest of .cache is copied');
    assert.deepStrictEqual(tookAt('6'), first, 'the second take holds what the first did');
  });

  test('a finished take leaves the caller\'s signal handlers as they were: the take export under a caller\'s HUP and TERM handlers, none on INT', async () => {
    const w = mkWorld();
    const { take } = require(SNAPSHOT);
    const signals = ['SIGHUP', 'SIGINT', 'SIGTERM'];
    const callerHup = () => {};
    const callerTerm = () => {};
    process.on('SIGHUP', callerHup);
    process.on('SIGTERM', callerTerm);
    const before = signals.map((s) => process.listeners(s));
    // In process the take reads this process's env, so it gets the world's home.
    const home = { HOME: homeOf(w), USERPROFILE: homeOf(w), WORKKIT_USER_DIR: w.workflowHome };
    await underEnv(home, () => take(rootOf(w)));
    const after = signals.map((s) => process.listeners(s));
    process.off('SIGHUP', callerHup);
    process.off('SIGTERM', callerTerm);
    assert.deepStrictEqual(after, before, 'the handlers on HUP, INT and TERM read back unchanged');
    assert.strictEqual(read(snapshotDir(homeOf(w), w.repo), 'head'), `${w.git('rev-parse', 'HEAD').trim()}\n`, 'the take happened');
  });

  test('a second claim while the snapshot is live adds its number and leaves the tree alone: stale answers live, add records the number', () => {
    const w = mkWorld();
    take(w, 5);
    const snap = snapshotDir(homeOf(w), w.repo);
    const before = treeOf(path.join(snap, 'tree'));
    const head = read(snap, 'head');
    w.write('src/x.js', 'module.exports = 9;\n');
    w.write('src/late.js', 'module.exports = 4;\n');
    assert.strictEqual(stale(w, building(5, 6)).code, 1, 'a recorded issue still building: live');
    ok(mode(w, 'add', ['6']), 'add 6');
    assert.deepStrictEqual(treeOf(path.join(snap, 'tree')), before, 'the tree is as the first claim took it');
    assert.ok(!fs.existsSync(path.join(snap, 'tree', 'src', 'late.js')), 'the file made in between is not in it');
    assert.strictEqual(read(snap, 'head'), head, 'head is unchanged');
    assert.deepStrictEqual(issuesOf(snap), ['5', '6'], 'issues holds both claims');
    assert.strictEqual(snapshots(w).length, 1, `one snapshot for the repo: ${snapshots(w)}`);
  });

  test('a claim after every recorded issue left building replaces the snapshot: stale answers stale, the take replaces it', async (t) => {
    const w = mkWorld();
    take(w, 5);
    w.write('src/x.js', 'module.exports = 9;\n');
    assert.strictEqual(stale(w, building(6)).code, 0, 'no recorded issue still building: stale');
    take(w, 6);
    const snap = snapshotDir(homeOf(w), w.repo);
    assert.strictEqual(read(path.join(snap, 'tree'), path.join('src', 'x.js')), 'module.exports = 9;\n', 'the new tree carries the later change');
    assert.deepStrictEqual(treeOf(path.join(snap, 'tree')), treeOf(w.repo, { skipModules: true }), 'the tree is the repo now');
    assert.deepStrictEqual(issuesOf(snap), ['6'], 'issues is the new claim alone');
    await standsAlone(t, w);
  });

  test('a take on top of a live snapshot replaces it whole: nothing of the old tree left, and no temporary sibling soon after', async (t) => {
    const w = mkWorld();
    w.write('src/gone.js', 'module.exports = 8;\n');
    take(w, 5);
    const snap = snapshotDir(homeOf(w), w.repo);
    assert.ok(fs.existsSync(path.join(snap, 'tree', 'src', 'gone.js')), 'the first take holds src/gone.js');
    fs.rmSync(path.join(w.repo, 'src', 'gone.js'));
    w.write('src/x.js', 'module.exports = 9;\n');
    take(w, 6);
    assert.ok(!fs.existsSync(path.join(snap, 'tree', 'src', 'gone.js')), 'a file only the old tree held is gone');
    assert.deepStrictEqual(treeOf(path.join(snap, 'tree')), treeOf(w.repo, { skipModules: true }), 'the tree is the repo now');
    await standsAlone(t, w);
  });

  test('a stale snapshot folder that is a link to a folder elsewhere: the take puts its own in place, and the folder the link points at has nothing added or removed', async (t) => {
    const w = mkWorld();
    take(w, 5);
    const snap = snapshotDir(homeOf(w), w.repo);
    const elsewhere = path.join(w.dir, 'elsewhere');
    fs.renameSync(snap, elsewhere);
    fs.symlinkSync(elsewhere, snap, 'junction');
    const before = treeOf(elsewhere);
    take(w, 6);
    assert.ok(fs.lstatSync(snap).isDirectory(), 'the snapshot is a folder of its own');
    await standsAlone(t, w);
    assert.deepStrictEqual(treeOf(elsewhere), before, 'the folder the link pointed at is as it was');
  });

  test('a re-claim of a recorded issue after a block keeps the first tree, the number once: add records it once', () => {
    const w = mkWorld();
    take(w, 5);
    const snap = snapshotDir(homeOf(w), w.repo);
    const before = treeOf(path.join(snap, 'tree'));
    w.write('src/x.js', 'module.exports = 9;\n');
    ok(mode(w, 'add', ['5']), 'add 5 again');
    assert.deepStrictEqual(treeOf(path.join(snap, 'tree')), before, 'the tree is as the first claim found it');
    assert.deepStrictEqual(issuesOf(snap), ['5'], 'the number is recorded once');
  });

  test('a claim after every recorded issue left building replaces the snapshot though one sits at qa: stale answers stale', () => {
    const w = mkWorld();
    take(w, 5);
    assert.strictEqual(stale(w, atQa(5)).code, 0, 'the recorded #5 at qa, none building: stale');
  });

  test('a failed GitHub read at a claim keeps the live snapshot and adds the number: stale answers 2', () => {
    const w = mkWorld();
    take(w, 5);
    assert.strictEqual(stale(w, [], true).code, 2, 'GitHub cannot answer');
  });

  test('a claim whose number cannot be read records none, and a later claim keeps that snapshot: a take with no number', async () => {
    const w = mkWorld();
    take(w);
    const snap = snapshotDir(homeOf(w), w.repo);
    assert.deepStrictEqual(issuesOf(snap), [], 'no number recorded');
    const { code, calls } = stale(w, building(6));
    assert.strictEqual(code, 1, 'an empty recorded list is live');
    assert.strictEqual(calls.length, 0, 'and asks GitHub nothing');
  });

  test('a claim that replaces a stale snapshot hands its unfinished issues on: #1 at qa is recorded beside the new #3, #2 at complete is not', () => {
    const w = mkWorld();
    take(w, 1, 2);
    modeWith(w, { 1: at('qa'), 2: at('complete') }, 'take', '3');
    assert.deepStrictEqual(issuesOf(snapshotDir(homeOf(w), w.repo)), ['1', '3'], 'the batch still at qa keeps a snapshot to prove against');
  });
});

describe('workflow:snapshot: two users at one moment', () => {
  /** The old snapshot of world `w` stands with the tree it was taken with, recorded for `issues`, no copy and no waiting list beside it. */
  const oldStands = (w, ...issues) => {
    const snap = snapshotDir(homeOf(w), w.repo);
    assert.strictEqual(read(path.join(snap, 'tree'), path.join('src', 'x.js')), 'module.exports = 1;\n', 'the old tree stands');
    assert.deepStrictEqual(issuesOf(snap), issues, 'the old snapshot is recorded for both');
    assert.deepStrictEqual(snapshots(w), [path.basename(snap)], 'no copy stands beside it');
    assert.strictEqual(waitingFor(snap), null, 'no number waits any more');
  };

  test('#1 claimed again while a claim of #3 asks GitHub about the old snapshot\'s done #1: the old snapshot stays with its own tree, recorded for both, no copy and no waiting list beside it', async (t) => {
    const w = mkWorld();
    take(w, 1);
    const snap = snapshotDir(homeOf(w), w.repo);
    const then = new Date(Date.now() - 60 * 1000);
    fs.utimesSync(path.join(snap, 'issues'), then, then);
    w.write('src/x.js', 'module.exports = 9;\n');
    const gh = heldGh({ 1: at('complete') });
    const claim = start(process.execPath, [SNAPSHOT, 'take', rootOf(w), '3'], { env: { ...w.env, PATH: joinPath(gh.binDir, w.env.PATH) } });
    t.after(() => {
      gh.release();
      return claim.end('SIGKILL');
    });
    await t.waitFor(() => assert.ok(gh.asked(), `the claim never asked GitHub: ${claim.output()}`), { timeout: SPAWN_TIMEOUT });
    ok(mode(w, 'add', ['1']), 'add 1');
    gh.release();
    const { status } = await claim.done;
    assert.strictEqual(status, 0, `the claim is taken: ${claim.output()}`);
    oldStands(w, '1', '3');
  });

  test('#1 of a stale snapshot claimed again while a take of #6 copies: the old snapshot stays with its own tree, recorded for both, no copy and no waiting list beside it', async (t) => {
    const w = mkWorld();
    take(w, 1);
    w.write('src/x.js', 'module.exports = 9;\n');
    const held = heldTakes(t, w);
    const claim = held.take(6);
    await held.underWay(6);
    ok(mode(w, 'add', ['1']), 'add 1');
    held.release();
    const { status } = await claim.done;
    assert.strictEqual(status, 0, `the claim is taken: ${claim.output()}`);
    oldStands(w, '1', '6');
  });

  test('a claim that must replace a snapshot in use waits, and replaces it once the use ends', async (t) => {
    const w = mkWorld();
    take(w, 5);
    const snap = snapshotDir(homeOf(w), w.repo);
    const reader = start(process.execPath, ['-e', STAYS]);
    t.after(() => reader.end('SIGKILL'));
    fs.writeFileSync(path.join(snap, `used.${reader.pid}`), '');
    w.write('src/x.js', 'module.exports = 9;\n');
    const xIn = () => read(path.join(snap, 'tree'), path.join('src', 'x.js'));
    const claim = start(process.execPath, [SNAPSHOT, 'take', rootOf(w), '6'], { env: w.env });
    t.after(() => claim.end('SIGKILL'));
    await assert.rejects(t.waitFor(() => {
      assert.ok(claim.child.exitCode !== null || !fs.existsSync(path.join(snap, 'tree', 'src', 'x.js')) || xIn() !== 'module.exports = 1;\n');
    }, { interval: 1, timeout: 1500 }), waitTimedOut, 'the snapshot stands as its reader found it, and the claim still waits');
    await reader.end('SIGKILL');
    const { status } = await claim.done;
    assert.strictEqual(status, 0, `the claim is taken: ${claim.output()}`);
    assert.strictEqual(xIn(), 'module.exports = 9;\n', 'the new tree stands');
    assert.deepStrictEqual(issuesOf(snap), ['6'], 'recorded for the new claim');
  });

  const NO_ORPHAN = IS_WINDOWS && 'Windows ends the program that copies with the claim that started it';
  test('a claim killed while the program that copies for it lives on: the next claim leaves that copy, however old', { skip: NO_ORPHAN }, async (t) => {
    const w = mkWorld();
    const copies = heldCopies();
    const claim = start(process.execPath, [SNAPSHOT, 'take', rootOf(w), '5'], { env: { ...w.env, NODE_OPTIONS: copies.nodeOptions } });
    t.after(() => { reap(claim.pid, ...copies.pids()); });
    await t.waitFor(() => assert.strictEqual(copies.count(), 1, `the claim never reached its copy: ${claim.output()}`), { timeout: SPAWN_TIMEOUT });
    const [part] = snapshots(w);
    // A loaded machine may start the copier before the claim has named it there: the claim gets a moment to.
    await t.waitFor(() => assert.ok(fs.existsSync(path.join(snapshotBase(homeOf(w)), part, `used.${copies.pids()[0]}`))), { interval: 1, timeout: 1500 })
      .catch((err) => { if (!waitTimedOut(err)) throw err; });
    claim.child.kill('SIGKILL');
    await claim.done;
    const then = new Date(Date.now() - 20 * 60 * 1000);
    fs.utimesSync(path.join(snapshotBase(homeOf(w)), part), then, then);
    take(w, 6);
    assert.ok(snapshots(w).includes(part), `somebody still writes into it: ${snapshots(w)}`);
  });

  test('two claims of #5 and #6 at one moment on a stale snapshot: one copy starts, one snapshot recorded for both, no copy beside it, no notice', async (t) => {
    const w = mkWorld();
    // A wide tree, so a removal of the old one lasts long enough to meet another.
    for (let i = 0; i < 1200; i += 1) w.write(path.join('dist', String(i % 40), `${i}.js`), '');
    take(w, 1);
    const held = heldTakes(t, w);
    const claims = [5, 6].map(held.take);
    await held.underWay(5, 6);
    held.release();
    const ends = await Promise.all(claims.map((claim) => claim.done));
    assert.deepStrictEqual(ends.map(({ status }) => status), [0, 0], `both claims are taken: ${claims.map((claim) => claim.output())}`);
    assert.deepStrictEqual(claims.map((claim) => claim.output()), ['', ''], 'neither says a notice');
    assert.strictEqual(held.count(), 1, 'one copy started in all');
    assert.deepStrictEqual(issuesOf(snapshotDir(homeOf(w), w.repo)), ['5', '6'], 'the one snapshot is recorded for both');
    await standsAlone(t, w);
  });

  test('claims of #5, #6, #7 and #8 at one moment, no snapshot there: one copy starts, one snapshot recorded for all four, no copy and no waiting list beside it, no notice', async (t) => {
    const w = mkWorld();
    const held = heldTakes(t, w);
    const claims = [5, 6, 7, 8].map(held.take);
    await held.underWay(5, 6, 7, 8);
    held.release();
    const ends = await Promise.all(claims.map((claim) => claim.done));
    assert.deepStrictEqual(ends.map(({ status }) => status), [0, 0, 0, 0], `every claim is taken: ${claims.map((claim) => claim.output())}`);
    assert.deepStrictEqual(claims.map((claim) => claim.output()), ['', '', '', ''], 'none says a notice');
    assert.strictEqual(held.count(), 1, 'one copy started in all');
    const snap = snapshotDir(homeOf(w), w.repo);
    assert.deepStrictEqual(issuesOf(snap), ['5', '6', '7', '8'], 'the one snapshot is recorded for all four');
    assert.deepStrictEqual(snapshots(w), [path.basename(snap)], 'no copy stands beside it');
    assert.strictEqual(waitingFor(snap), null, 'no number waits any more');
  });

  test('a take of #6 while #5 of the snapshot is still at building: no copy starts, the tree stays as it was, and #6 goes on its list', () => {
    const w = mkWorld();
    take(w, 5);
    w.write('src/x.js', 'module.exports = 9;\n');
    const copies = heldCopies();
    copies.release();
    const gh = commitGh({ issues: { 5: at('building') } });
    ok(mode(w, 'take', ['6'], joinPath(gh.binDir, w.env.PATH), { NODE_OPTIONS: copies.nodeOptions }), 'take 6');
    const snap = snapshotDir(homeOf(w), w.repo);
    assert.strictEqual(copies.count(), 0, 'no copy started');
    assert.strictEqual(read(path.join(snap, 'tree'), path.join('src', 'x.js')), 'module.exports = 1;\n', 'the tree is as #5 took it');
    assert.deepStrictEqual(issuesOf(snap), ['5', '6'], 'recorded for both');
    assert.strictEqual(waitingFor(snap), null, 'no number waits any more');
  });

  for (const [signal, skip] of [['SIGTERM', skipWithoutCaughtSignal()], ['SIGKILL', false]]) {
    test(`a take of #5 ended by ${signal} while it copies and a take of #6 waits: the waiting one copies, its snapshot recorded for both`, { skip }, async (t) => {
      const w = mkWorld();
      const held = heldTakes(t, w);
      const first = held.take(5);
      await held.underWay(5);
      const [copier] = held.pids();
      const second = held.take(6);
      await held.underWay(5, 6);
      first.child.kill(signal);
      await first.done;
      await t.waitFor(() => assert.strictEqual(held.count(), 2, `the waiting take never copied: ${second.output()}`), { timeout: SPAWN_TIMEOUT });
      // Only a KILL leaves the program that copied for the first.
      if (signal === 'SIGKILL') reap(copier);
      held.release();
      const { status } = await second.done;
      assert.strictEqual(status, 0, `the waiting claim is taken: ${second.output()}`);
      assert.deepStrictEqual(issuesOf(snapshotDir(homeOf(w), w.repo)), ['5', '6'], 'recorded for both');
    });
  }

  test('a take of #6 ended by SIGTERM while it waits for the copy of #5: it exits 143 with no copy, and the snapshot is recorded for both', { skip: skipWithoutCaughtSignal() }, async (t) => {
    const w = mkWorld();
    const held = heldTakes(t, w);
    const first = held.take(5);
    await held.underWay(5);
    // A take that waits looks at its signal between two waits for the lock.
    const second = held.take(6, { WORKKIT_LOCK_TIMEOUT: '500' });
    await held.underWay(5, 6);
    second.child.kill('SIGTERM');
    const exit = await second.done;
    assert.strictEqual(exit.status, 143, `the waiting take's exit: ${JSON.stringify(exit)}`);
    held.release();
    const { status } = await first.done;
    assert.strictEqual(status, 0, `the running claim is taken: ${first.output()}`);
    assert.strictEqual(held.count(), 1, 'the first take\'s copy alone started');
    assert.deepStrictEqual(issuesOf(snapshotDir(homeOf(w), w.repo)), ['5', '6'], 'recorded for both');
  });
});

describe('workflow:snapshot: removal', () => {
  test('the qa flip of the last building issue leaves the snapshot: no step', async () => {
    assert.deepStrictEqual(stepsOf(await planOf([QA(5)])), [], 'no step');
  });

  for (const [flip, line] of [['the complete flip', COMPLETE(5)], ['the close', CLOSE(5)]]) {
    test(`a release is a drop step whatever else the repo holds: ${flip}`, async () => {
      assert.deepStrictEqual(drops(await planOf([line])), [HERE], 'the session repo\'s snapshot is judged');
    });
  }

  test('a snapshot recorded for #5, #5 at complete while #6 waits at qa: the drop removes it whole', () => {
    const w = mkWorld();
    take(w, 5);
    modeWith(w, { 5: at('complete'), 6: at('qa') }, 'drop');
    assert.deepStrictEqual(snapshots(w), [], 'another issue of the repo no longer holds it');
  });

  test('a snapshot recorded for #5 and #6, #5 closed and #6 at qa: the drop leaves it', () => {
    const w = mkWorld();
    take(w, 5, 6);
    modeWith(w, { 5: CLOSED, 6: at('qa') }, 'drop');
    assert.deepStrictEqual(issuesOf(snapshotDir(homeOf(w), w.repo)), ['5', '6'], 'a fix round of #6 still proves against it');
  });

  test('a snapshot whose issue is building, blocked, specced or back in the inbox: the drop leaves it', () => {
    const w = mkWorld();
    take(w, 5);
    for (const stage of ['building', 'blocked', 'specced', 'inbox']) {
      modeWith(w, { 5: at(stage) }, 'drop');
      assert.deepStrictEqual(snapshots(w), [snapshotKey(w.repo)], `#5 at ${stage} still needs it`);
    }
  });

  test('a snapshot of #5 at qa last claimed 8 days ago: the drop leaves it', () => {
    const w = mkWorld();
    take(w, 5);
    fs.utimesSync(path.join(snapshotDir(homeOf(w), w.repo), 'issues'), daysAgo(8), daysAgo(8));
    modeWith(w, { 5: at('qa') }, 'drop');
    assert.deepStrictEqual(snapshots(w), [snapshotKey(w.repo)], 'only the daily cleanup goes by age');
  });

  test('GitHub answers for #5 and not for #6: the drop leaves the snapshot, and the reason names #6', () => {
    const w = mkWorld();
    take(w, 5, 6);
    const snap = snapshotDir(homeOf(w), w.repo);
    const issues = { 5: at('complete') };
    modeWith(w, issues, 'drop');
    assert.deepStrictEqual(snapshots(w), [path.basename(snap)], 'a doubt keeps it');
    const env = { ...w.env, PATH: joinPath(commitGh({ issues }).binDir, w.env.PATH) };
    const [{ stays, why }] = kitUnder(env, 'snapshot-judge.js', 'snapshotVerdict', [[snap, rootOf(w)]]);
    assert.strictEqual(stays, true, 'the judge keeps it');
    assert.match(why, /^#6 could not be read: /, 'the issue in doubt, and why');
  });

  test('a snapshot that names no issue: the drop leaves it', () => {
    const w = mkWorld();
    take(w);
    ok(mode(w, 'drop'), 'drop');
    assert.deepStrictEqual(snapshots(w), [snapshotKey(w.repo)], 'nobody can say it is done');
  });

  test('a release in a repo with no snapshot: the drop asks GitHub nothing', () => {
    assert.deepStrictEqual(modeWith(mkWorld(), { 5: at('complete') }, 'drop'), [], 'no gh call');
  });

  test('a snapshot claimed for another repo than the folder\'s own: the drop reads its issue there', () => {
    const w = mkWorld();
    take(w, '--repo=acme/upstream', 5);
    assert.deepStrictEqual(queriedIn(modeWith(w, { 5: at('complete') }, 'drop')), ['acme/upstream#5'], 'the repo the claim named');
  });

  /** World `w` with its ignored dist/outside a folder link to a folder outside the repo: that folder. */
  const linkedOutside = (w) => {
    const outside = mkTmp('snapshot-outside-');
    fs.mkdirSync(path.join(outside, 'sub'));
    fs.writeFileSync(path.join(outside, 'a.txt'), 'a\n');
    fs.writeFileSync(path.join(outside, 'sub', 'b.txt'), 'b\n');
    fs.symlinkSync(outside, path.join(w.repo, 'dist', 'outside'), 'junction');
    return outside;
  };
  const OUTSIDE_TREE = { 'a.txt': 'file a\n', sub: 'dir', [path.join('sub', 'b.txt')]: 'file b\n' };

  for (const [route, remove, gone] of [
    ['a drop', (w, env) => ok(mode(w, 'drop', [], null, env), 'drop'), (t, w) => assert.deepStrictEqual(snapshots(w), [], 'the snapshot is gone')],
    ['a take replacing the live snapshot', (w, env) => ok(mode(w, 'take', ['6'], null, env), 'take 6'), async (t, w, snap) => {
      assert.deepStrictEqual(issuesOf(snap), ['6'], 'the new snapshot is in place');
      await standsAlone(t, w);
    }],
  ]) {
    test(`${route} under a removal that follows links: every file of a folder outside the repo, linked from an ignored link the take copied, kept`, async (t) => {
      const w = mkWorld();
      const outside = linkedOutside(w);
      take(w, 5);
      const snap = snapshotDir(homeOf(w), w.repo);
      assert.strictEqual(fs.lstatSync(path.join(snap, 'tree', 'dist', 'outside')).isSymbolicLink(), true, 'the take copied the link as a link');
      remove(w, followingRemoval());
      await gone(t, w, snap);
      assert.deepStrictEqual(treeOf(outside), OUTSIDE_TREE, 'every file in the outside folder is still there');
    });
  }

  test('a take clearing a stale sibling under a removal that follows links: every file of a folder outside the repo, linked from the sibling, kept', () => {
    const w = mkWorld();
    take(w, 5);
    const snap = snapshotDir(homeOf(w), w.repo);
    const old = `${snap}.abcdef`;
    const outside = linkedOutside(w);
    fs.mkdirSync(path.join(old, 'tree'), { recursive: true });
    fs.symlinkSync(outside, path.join(old, 'tree', 'outside'), 'junction');
    const then = new Date(Date.now() - 20 * 60 * 1000);
    for (const p of [path.join(old, 'tree'), old]) fs.utimesSync(p, then, then);
    ok(mode(w, 'take', ['6'], null, followingRemoval()), 'take 6');
    assert.deepStrictEqual(treeOf(outside), OUTSIDE_TREE, 'every file in the outside folder is still there');
    assert.ok(!fs.existsSync(old), `the stale sibling is gone: ${snapshots(w)}`);
  });

  test('WORKKIT_LOCK_TIMEOUT=abc: a take exits 1 with one line, the rule\'s, no snapshot', () => {
    const w = mkWorld();
    const { code, stdout, stderr } = mode(w, 'take', ['5'], null, { WORKKIT_LOCK_TIMEOUT: 'abc' });
    assert.strictEqual(code, 1, 'exit 1');
    assert.match(`${stdout}${stderr}`, /^.*WORKKIT_LOCK_TIMEOUT must be a positive whole number of milliseconds, got abc\n$/, 'the one line');
    assert.deepStrictEqual(snapshots(w), [], 'no snapshot');
  });

  test('the command with no root or an unknown mode: one snapshot: line, exit 64, no snapshot', () => {
    const w = mkWorld();
    for (const argv of [['take'], ['dance', rootOf(w)]]) {
      const res = spawnSync(process.execPath, [SNAPSHOT, ...argv], { env: w.env, encoding: 'utf8', timeout: SPAWN_TIMEOUT });
      assert.strictEqual(res.status, 64, `exit 64 for ${argv.join(' ')}: ${res.stderr}`);
      const said = (res.stderr || '').split('\n').filter(Boolean);
      assert.ok(said.length === 1 && said[0].startsWith('snapshot: '), `one snapshot: line for ${argv.join(' ')}: ${res.stderr}`);
    }
    assert.deepStrictEqual(snapshots(w), [], 'no snapshot taken');
  });

  for (const [flip, line] of [['the block', BLOCK(5)]]) {
    test(`a flip off building that adds neither qa nor complete leaves the snapshot: ${flip}`, async () => {
      assert.deepStrictEqual(stepsOf(await planOf([line])), [], 'no step');
    });
  }
});

describe('workflow:snapshot: which repo', () => {
  test('a claim naming another repo snapshots its roster folder, not the session repo', async () => {
    assert.deepStrictEqual(takes(await planOf([CLAIM(5, { repo: 'owner/other' })])), [OTHER], 'the take is the roster folder of owner/other');
  });

  test('a claim naming a repo off the roster: the notice names it, no snapshot', async () => {
    const plan = await planOf([CLAIM(5, { repo: 'owner/other' })], { roster: { repos: { [HERE]: 'enabled' } } });
    assert.deepStrictEqual([...takes(plan), ...drops(plan)], [], 'no snapshot taken or dropped');
  });

  test('a fork clone\'s claim journaled on its upstream, the repo gh acts on there, snapshots the session folder, though upstream is on no roster', async () => {
    const plan = await planOf([CLAIM(5, { repo: 'acme/upstream' })], { ghSlugs: { [HERE]: 'acme/upstream' } });
    assert.deepStrictEqual(takes(plan), [HERE], 'the take is the session folder');
  });
});

describe('workflow:snapshot: every journal line is a step, in order', () => {
  test('two claim lines from one Bash call are two steps on the session repo: issues [5, 6] both recorded', async () => {
    assert.deepStrictEqual(takes(await planOf([CLAIM(5), CLAIM(6)])), [HERE, HERE], 'one take step per claim, in order');
  });

  test('two claims in two repos, owner/other on the second line, take a snapshot of each repo', async () => {
    assert.deepStrictEqual(takes(await planOf([CLAIM(5), CLAIM(6, { repo: 'owner/other' })])), [HERE, OTHER], 'the session repo, then the roster folder of owner/other');
  });
});

describe('workflow:snapshot: a real gh call, read back from the journal', () => {
  test('case 1: gh issue edit 7 --add-label status:building through the shim yields the claim step for 7 in the cwd\'s repo', async () => {
    const w = mkShimWorld();
    const lines = viaShim(w, ['issue', 'edit', '7', '--add-label', 'status:building']);
    const plan = await planOf(lines, { cwd: w.here, roster: w.roster, slugs: w.slugs });
    assert.deepStrictEqual(takes(plan), [w.here], 'the take is the cwd\'s repo');
    assert.deepStrictEqual(takenIssues(plan), ['7'], 'the take records #7');
  });

  test('case 1: the same claim with --repo other/rostered places the take in that roster folder', async () => {
    const w = mkShimWorld();
    const lines = viaShim(w, ['issue', 'edit', '7', '--repo', 'other/rostered', '--add-label', 'status:building']);
    const plan = await planOf(lines, { cwd: w.here, roster: w.roster, slugs: w.slugs });
    assert.deepStrictEqual(takes(plan), [w.other], 'the take is the roster folder of other/rostered');
  });

  // A claim of #8 that gh answered sits in the same journal, so a reader that saw no line at all fails here too.
  test('case 1: the same claim the real gh fails (exit 1) yields no step: the journal holds the answered #8 alone', async () => {
    const w = mkShimWorld();
    viaShim(w, ['issue', 'edit', '8', '--add-label', 'status:building']);
    const lines = viaShim(w, ['issue', 'edit', '7', '--add-label', 'status:building'], { fails: true });
    const plan = await planOf(lines, { cwd: w.here, roster: w.roster, slugs: w.slugs });
    assert.deepStrictEqual(takes(plan), [w.here], 'the answered claim still takes the cwd\'s repo');
    assert.deepStrictEqual(takenIssues(plan), ['8'], 'the take records #8 and never the failed #7');
  });
});

describe('workflow:snapshot: anything else', () => {
  for (const [call, lines] of [
    ['a call that wrote nothing to gh', []],
    ['a priority label', [ghEntry({ numbers: [5], add: ['priority:high'] })]],
    ['a comment', [ghEntry({ sub: 'comment', numbers: [5] })]],
  ]) {
    test(`no claim and no release does nothing: ${call}`, async () => {
      assert.deepStrictEqual(stepsOf(await planOf(lines)), [], 'no step');
    });
  }
});

describe('workflow:snapshot: a failed take', () => {
  // The ignored dist/out.js made unreadable, so the copy fails on it partway,
  // the tree before it already under the temporary name for the take to clear.
  const UNREADABLE = path.join('dist', 'out.js');
  const failingCopy = (w) => fs.chmodSync(path.join(w.repo, UNREADABLE), 0o000);
  const NO_UNREADABLE = skipWithoutModes('a file with mode 0 still reads');

  test('a take whose copy fails leaves no snapshot folder and no temporary sibling', { skip: NO_UNREADABLE }, () => {
    const w = mkWorld();
    failingCopy(w);
    const out = mode(w, 'take', ['5']);
    assert.notStrictEqual(out.code, 0, `the failed take says so in its exit: ${out.code}`);
    assert.ok(out.stderr.includes(UNREADABLE), `the failure names the file the copy could not read: ${out.stderr}`);
    assert.deepStrictEqual(snapshots(w), [], 'no snapshot folder and no temporary sibling');
  });

  test('a take of #5 whose copy fails leaves its number waiting: the next take, of #6, is recorded for both', { skip: NO_UNREADABLE }, () => {
    const w = mkWorld();
    const snap = snapshotDir(homeOf(w), w.repo);
    failingCopy(w);
    const out = mode(w, 'take', ['5']);
    assert.strictEqual(out.code, 1, `the failed take's exit: ${out.stderr}`);
    assert.ok(!fs.existsSync(snap), 'no snapshot stands');
    assert.deepStrictEqual(waitingFor(snap), ['5'], '#5 still waits');
    fs.chmodSync(path.join(w.repo, UNREADABLE), 0o644);
    take(w, 6);
    assert.deepStrictEqual(issuesOf(snap), ['5', '6'], 'recorded for both');
    assert.strictEqual(waitingFor(snap), null, 'no number waits any more');
  });

  test('a take whose copy fails on top of a live snapshot keeps that one whole and leaves no temporary sibling', { skip: NO_UNREADABLE }, () => {
    const w = mkWorld();
    take(w, 5);
    const snap = snapshotDir(homeOf(w), w.repo);
    const before = { tree: treeOf(path.join(snap, 'tree')), head: read(snap, 'head'), issues: read(snap, 'issues') };
    w.write('src/x.js', 'module.exports = 9;\n');
    w.git('commit', '-q', '-am', 'later');
    failingCopy(w);
    const out = mode(w, 'take', ['6']);
    assert.notStrictEqual(out.code, 0, `the failed take says so in its exit: ${out.code}`);
    assert.ok(out.stderr.includes(UNREADABLE), `the failure names the file the copy could not read: ${out.stderr}`);
    assert.deepStrictEqual(treeOf(path.join(snap, 'tree')), before.tree, 'the live tree is as it was');
    assert.strictEqual(read(snap, 'head'), before.head, 'head is as it was');
    assert.strictEqual(read(snap, 'issues'), before.issues, 'issues is as it was');
    assert.deepStrictEqual(snapshots(w), [path.basename(snap)], 'one folder under the final name, no sibling');
  });

  for (const [signal, code] of [['SIGTERM', 143], ['SIGINT', 130], ['SIGHUP', 129]]) {
    test(`a take ended by ${signal} while it copies leaves no temporary sibling and exits ${code}`, { skip: skipWithoutCaughtSignal() }, async (t) => {
      const w = mkWorld();
      const copies = heldCopies();
      // The take leads its own group and the signal goes to the whole group, the way a cut ends a call.
      const run = start(process.execPath, [SNAPSHOT, 'take', rootOf(w), '5'], {
        env: { ...w.env, NODE_OPTIONS: copies.nodeOptions }, detached: true,
      });
      t.after(() => run.end('SIGKILL'));
      await t.waitFor(() => assert.ok(copies.count() === 1 && snapshots(w).length === 1, `the take never reached the copy with its temporary sibling made: ${snapshots(w)} ${run.stderr()}`), { timeout: SPAWN_TIMEOUT });
      process.kill(-run.pid, signal);
      const exit = await run.done;
      assert.strictEqual(exit.status, code, `the take's exit: ${JSON.stringify(exit)}`);
      assert.deepStrictEqual(snapshots(w), [], 'no snapshot folder and no temporary sibling');
    });
  }

  /** Every folder under `dir` made writable again, so the scratch can be removed. */
  const unlock = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const rel of ['', ...fs.readdirSync(dir, { recursive: true })]) {
      const full = path.join(dir, String(rel));
      if (fs.lstatSync(full).isDirectory()) fs.chmodSync(full, 0o755);
    }
  };

  const LOCK_SKIP = skipWithoutModes('a read-only folder does not stop the removal');
  const siblingsOf = (w, snap) => snapshots(w).filter((name) => name.startsWith(`${path.basename(snap)}.`));

  test('a take over an old snapshot that will not go: exit 0 with nothing said, the new one in place, the remains left in one sibling for the sweep', { skip: LOCK_SKIP }, async (t) => {
    const w = mkWorld();
    take(w, 5);
    const snap = snapshotDir(homeOf(w), w.repo);
    fs.chmodSync(path.join(snap, 'tree', 'src'), 0o555);
    try {
      w.write('src/x.js', 'module.exports = 9;\n');
      w.git('commit', '-q', '-am', 'later');
      w.write('src/late.js', 'module.exports = 4;\n');
      const out = take(w, 6);
      // The remains are judged, and unlocked after, once their removal has given up.
      await removalOver(t, `${path.basename(snap)}.`);
      assert.deepStrictEqual([out.stdout, out.stderr], ['', ''], 'the take says nothing');
      assert.deepStrictEqual(issuesOf(snap), ['6'], 'the take recorded the new number');
      assert.deepStrictEqual(treeOf(path.join(snap, 'tree')), treeOf(w.repo, { skipModules: true }), 'the tree is the new take');
      assert.strictEqual(read(snap, 'head'), `${w.git('rev-parse', 'HEAD').trim()}\n`, 'head is the new take\'s');
      assert.strictEqual(read(snap, 'paths'), workingPaths(w), 'paths is the new take\'s');
      const siblings = siblingsOf(w, snap);
      assert.strictEqual(siblings.length, 1, `exactly one sibling: ${snapshots(w)}`);
      assert.match(siblings[0].slice(path.basename(snap).length), /^\.[^.]{6}$/, `named <dir>.<six chars>: ${siblings[0]}`);
    } finally {
      unlock(snapshotBase(homeOf(w)));
    }
  });

  test('a take clears a sibling older than 10 minutes and keeps a fresh one', () => {
    const w = mkWorld();
    take(w, 5);
    const snap = snapshotDir(homeOf(w), w.repo);
    const old = `${snap}.abcdef`;
    const fresh = `${snap}.ghijkl`;
    const then = new Date(Date.now() - 20 * 60 * 1000);
    for (const dir of [old, fresh]) fs.mkdirSync(path.join(dir, 'tree'), { recursive: true });
    fs.writeFileSync(path.join(old, 'tree', 'left.js'), 'module.exports = 0;\n');
    fs.writeFileSync(path.join(fresh, 'tree', 'left.js'), 'module.exports = 0;\n');
    for (const p of [path.join(old, 'tree', 'left.js'), path.join(old, 'tree'), old]) fs.utimesSync(p, then, then);
    w.write('src/x.js', 'module.exports = 9;\n');
    take(w, 6);
    assert.ok(!fs.existsSync(old), `the stale sibling is gone: ${snapshots(w)}`);
    assert.ok(fs.existsSync(path.join(fresh, 'tree', 'left.js')), `the fresh sibling stays: ${snapshots(w)}`);
    assert.deepStrictEqual(issuesOf(snap), ['6'], 'the take happened');
  });
});
