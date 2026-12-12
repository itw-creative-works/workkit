// Tests for workflow:snapshot: snapshotPlan({ lines, cwd, roster, run, read, env, building }) in hooks/mods/snapshot.js decides,
// over one Bash call's gh journal lines, a take at a claim and a drop at a release leaving none building or at qa (a real gh
// call through the shim proves the line read); `node workflow/lib/snapshot.js take|add|stale|drop <root>` copies for
// real in a temp repo with its own home. The wiring, the loader's take, a claim's mode: test/mods/post-tool-use-bash.test.ts.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, start, SPAWN_TIMEOUT,
} = require('../lib/harness');
const {
  NODE_DIR, shellPath, stubToolJs, joinPath, systemPathWith, homeEnv, spawnBash, spawnSync,
  skipWithoutModes, skipWithoutCaughtSignal,
} = require('../lib/platform');
const { makeGhStub, ghCalls } = require('../lib/gh-stub');
const { mkRepo, mkOriginRepo } = require('../lib/git-repo');
const {
  snapshotBase, snapshotKey, snapshotDir, treeOf,
} = require('../lib/red-snapshot');
const { homeOf } = require('../lib/workflow-home');
const { scratchKit, shimArgv, journalFileText } = require('../lib/identity');
const { mods, ghEntry } = require('../lib/mods-inputs');
const { underEnv } = require('../lib/under-env');
const { followingRemoval } = require('../lib/link-follow');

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
const json = (o) => JSON.stringify(o);

// The plan's world: the session repo and another, both on the roster.
const HERE = '/w/repo';
const OTHER = '/w/other';
const ROSTER = { repos: { [HERE]: 'enabled', [OTHER]: 'enabled' } };
const SLUGS = { [HERE]: 'acme/repo', [OTHER]: 'owner/other' };

/**
 * snapshotPlan over the journal `lines` of one Bash call from the session repo,
 * gh's building or qa answer `list` (null when it cannot answer), `ghSlugs` each folder's
 * repo gh acts on where it is not its origin; hands back the plan and how often that list was read.
 */
const planOf = async (lines, {
  list = [], roster = ROSTER, cwd = HERE, slugs = SLUGS, ghSlugs = {},
} = {}) => {
  let asked = 0;
  const plan = await mods('snapshot').snapshotPlan({
    lines,
    cwd,
    roster,
    // Each folder's remotes as git answers them: its slug as origin, and an upstream where gh acts on another repo.
    run: async (argv, { cwd: dir }) => {
      const origin = slugs[dir] ? `https://github.com/${slugs[dir]}.git` : null;
      if (argv.includes('get-url')) return origin ? { exitCode: 0, stdout: `${origin}\n` } : { exitCode: 2, stdout: '' };
      const upstream = ghSlugs[dir] ? `remote.upstream.url https://github.com/${ghSlugs[dir]}.git\n` : '';
      const lines = `${origin ? `remote.origin.url ${origin}\n` : ''}${upstream}`;
      return lines ? { exitCode: 0, stdout: lines } : { exitCode: 1, stdout: '' };
    },
    env: {},
    // Each folder's git config naming its slug as origin, what the roster search reads.
    read: async (p) => {
      const slug = p.endsWith('/.git/config') ? slugs[p.slice(0, -'/.git/config'.length)] : null;
      return slug ? `[remote "origin"]\n\turl = https://github.com/${slug}.git\n` : null;
    },
    building: async () => { asked++; return list === null ? null : json(list); },
  });
  return { plan, asked };
};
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
  return w;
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
const snapshots = (w) => {
  const dir = snapshotBase(homeOf(w));
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
};
// Every path under `dir` named for the repo's snapshot, its temporary siblings included.
const keyedUnder = (dir, w) => Object.keys(treeOf(dir)).filter((k) => path.basename(k).startsWith(snapshotKey(w.repo)));
const workingPaths = (w) => w.git('diff', 'HEAD', '--name-only', '--no-renames', '-z')
  + w.git('ls-files', '--others', '--exclude-standard', '-z');

// The stale mode's answer with gh's building list stubbed (`fails` for a gh that cannot answer).
const stale = (w, list, fails = false) => {
  const stub = makeGhStub({ list, fails });
  const out = mode(w, 'stale', [], joinPath(stub.binDir, w.env.PATH));
  return { code: out.code, calls: ghCalls(stub) };
};

describe('workflow:snapshot: the claim', () => {
  test('a claim with no snapshot takes one: the plan is a take of the session repo', async () => {
    assert.deepStrictEqual(takes((await planOf([CLAIM(5)], { list: building(5) })).plan), [HERE], 'the claim takes the session repo');
  });

  test('a claim takes the snapshot with no building read, though GitHub lists nothing', async () => {
    const { plan, asked } = await planOf([CLAIM(10)], { list: [] });
    assert.deepStrictEqual(takenIssues(plan), ['10'], 'the take records #10');
    assert.strictEqual(asked, 0, 'no building read');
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

  test('a claim after every recorded issue left building replaces the snapshot: stale answers stale, the take replaces it', () => {
    const w = mkWorld();
    take(w, 5);
    w.write('src/x.js', 'module.exports = 9;\n');
    assert.strictEqual(stale(w, building(6)).code, 0, 'no recorded issue still building: stale');
    take(w, 6);
    const snap = snapshotDir(homeOf(w), w.repo);
    assert.strictEqual(read(path.join(snap, 'tree'), path.join('src', 'x.js')), 'module.exports = 9;\n', 'the new tree carries the later change');
    assert.deepStrictEqual(treeOf(path.join(snap, 'tree')), treeOf(w.repo, { skipModules: true }), 'the tree is the repo now');
    assert.deepStrictEqual(issuesOf(snap), ['6'], 'issues is the new claim alone');
    assert.strictEqual(snapshots(w).length, 1, `one snapshot for the repo: ${snapshots(w)}`);
  });

  test('a take on top of a live snapshot replaces it whole: nothing of the old tree left, no temporary sibling', () => {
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
    assert.deepStrictEqual(snapshots(w), [path.basename(snap)], 'one folder under the final name, no sibling');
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
});

describe('workflow:snapshot: removal', () => {
  test('the qa flip of the last building issue leaves the snapshot and asks GitHub nothing', async () => {
    const { plan, asked } = await planOf([QA(5)], { list: [] });
    assert.deepStrictEqual(stepsOf(plan), [], 'no step');
    assert.strictEqual(asked, 0, 'no building read');
  });

  for (const [flip, line] of [['the complete flip', COMPLETE(5)], ['the close', CLOSE(5)]]) {
    test(`a release leaving no issue building or at qa removes the snapshot: ${flip}: the plan is a drop`, async () => {
      const { plan, asked } = await planOf([line], { list: [] });
      assert.deepStrictEqual(drops(plan), [HERE], 'none left building or at qa drops the session repo\'s snapshot');
      assert.strictEqual(asked, 1, 'one building read');
    });

    test(`a release with another issue at qa leaves the snapshot: ${flip}`, async () => {
      const { plan, asked } = await planOf([line], { list: atQa(6) });
      assert.deepStrictEqual([...drops(plan), ...takes(plan)], [], 'neither a take nor a drop');
      assert.strictEqual(asked, 1, 'one building read');
    });
  }

  test('the last building issue leaving removes the snapshot: drop removes it whole', () => {
    const w = mkWorld();
    take(w, 5);
    const snap = snapshotDir(homeOf(w), w.repo);
    assert.ok(fs.existsSync(snap), `the take left a snapshot to drop: ${snapshots(w)}`);
    ok(mode(w, 'drop'), 'drop');
    assert.ok(!fs.existsSync(snap), `the snapshot is gone: ${snapshots(w)}`);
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
    ['a drop', (w, env) => ok(mode(w, 'drop', [], null, env), 'drop'), (w, snap) => !fs.existsSync(snap)],
    ['a take replacing the live snapshot', (w, env) => ok(mode(w, 'take', ['6'], null, env), 'take 6'), (w, snap) => issuesOf(snap).join() === '6'],
  ]) {
    test(`${route} under a removal that follows links: every file of a folder outside the repo, linked from an ignored link the take copied, kept`, () => {
      const w = mkWorld();
      const outside = linkedOutside(w);
      take(w, 5);
      const snap = snapshotDir(homeOf(w), w.repo);
      assert.strictEqual(fs.lstatSync(path.join(snap, 'tree', 'dist', 'outside')).isSymbolicLink(), true, 'the take copied the link as a link');
      remove(w, followingRemoval());
      assert.deepStrictEqual(treeOf(outside), OUTSIDE_TREE, 'every file in the outside folder is still there');
      assert.ok(gone(w, snap), `the old snapshot is gone: ${snapshots(w)}`);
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

  test('the complete flip with another issue still building leaves the snapshot', async () => {
    const { plan } = await planOf([COMPLETE(5)], { list: building(6) });
    assert.deepStrictEqual([...drops(plan), ...takes(plan)], [], 'neither a take nor a drop');
  });

  for (const [flip, line] of [['the block', BLOCK(5)]]) {
    test(`a flip off building that adds neither qa nor complete leaves the snapshot and calls no gh: ${flip}`, async () => {
      const { plan, asked } = await planOf([line], { list: [] });
      assert.deepStrictEqual(stepsOf(plan), [], 'no step');
      assert.strictEqual(asked, 0, 'no building read');
    });
  }

  test('a failed GitHub read at removal leaves the snapshot, exit 0', async () => {
    const { plan } = await planOf([COMPLETE(5)], { list: null });
    assert.deepStrictEqual([...drops(plan), ...takes(plan)], [], 'neither a take nor a drop');
  });
});

describe('workflow:snapshot: which repo', () => {
  test('a claim naming another repo snapshots its roster folder, not the session repo', async () => {
    assert.deepStrictEqual(takes((await planOf([CLAIM(5, { repo: 'owner/other' })], { list: building(5) })).plan), [OTHER], 'the take is the roster folder of owner/other');
  });

  test('a claim naming a repo off the roster: the notice names it, no snapshot', async () => {
    const { plan } = await planOf([CLAIM(5, { repo: 'owner/other' })],
      { list: building(5), roster: { repos: { [HERE]: 'enabled' } } });
    assert.deepStrictEqual([...takes(plan), ...drops(plan)], [], 'no snapshot taken or dropped');
  });

  test('a fork clone\'s claim journaled on its upstream, the repo gh acts on there, snapshots the session folder, though upstream is on no roster', async () => {
    const { plan } = await planOf([CLAIM(5, { repo: 'acme/upstream' })], { list: building(5), ghSlugs: { [HERE]: 'acme/upstream' } });
    assert.deepStrictEqual(takes(plan), [HERE], 'the take is the session folder');
  });
});

describe('workflow:snapshot: every journal line is a step, in order', () => {
  test('two claim lines from one Bash call are two steps on the session repo: issues [5, 6] both recorded', async () => {
    assert.deepStrictEqual(takes((await planOf([CLAIM(5), CLAIM(6)], { list: building(5, 6) })).plan), [HERE, HERE], 'one take step per claim, in order');
  });

  test('two claims in two repos, owner/other on the second line, take a snapshot of each repo', async () => {
    assert.deepStrictEqual(takes((await planOf([CLAIM(5), CLAIM(6, { repo: 'owner/other' })], { list: building(5, 6) })).plan), [HERE, OTHER], 'the session repo, then the roster folder of owner/other');
  });
});

describe('workflow:snapshot: a real gh call, read back from the journal', () => {
  test('case 1: gh issue edit 7 --add-label status:building through the shim yields the claim step for 7 in the cwd\'s repo', async () => {
    const w = mkShimWorld();
    const lines = viaShim(w, ['issue', 'edit', '7', '--add-label', 'status:building']);
    const { plan } = await planOf(lines, { cwd: w.here, roster: w.roster, slugs: w.slugs });
    assert.deepStrictEqual(takes(plan), [w.here], 'the take is the cwd\'s repo');
    assert.deepStrictEqual(takenIssues(plan), ['7'], 'the take records #7');
  });

  test('case 1: the same claim with --repo other/rostered places the take in that roster folder', async () => {
    const w = mkShimWorld();
    const lines = viaShim(w, ['issue', 'edit', '7', '--repo', 'other/rostered', '--add-label', 'status:building']);
    const { plan } = await planOf(lines, { cwd: w.here, roster: w.roster, slugs: w.slugs });
    assert.deepStrictEqual(takes(plan), [w.other], 'the take is the roster folder of other/rostered');
  });

  // A claim of #8 that gh answered sits in the same journal, so a reader that saw no line at all fails here too.
  test('case 1: the same claim the real gh fails (exit 1) yields no step: the journal holds the answered #8 alone', async () => {
    const w = mkShimWorld();
    viaShim(w, ['issue', 'edit', '8', '--add-label', 'status:building']);
    const lines = viaShim(w, ['issue', 'edit', '7', '--add-label', 'status:building'], { fails: true });
    const { plan } = await planOf(lines, { cwd: w.here, roster: w.roster, slugs: w.slugs, list: building(8) });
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
    test(`no claim and no park does nothing and calls no gh: ${call}`, async () => {
      const { plan, asked } = await planOf(lines, { list: building(5) });
      assert.deepStrictEqual(stepsOf(plan), [], 'no step');
      assert.strictEqual(asked, 0, 'no building read');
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

  // A preload every node under the take loads through NODE_OPTIONS. In the copy's
  // own node, the one whose arguments name tree-copy.js, it marks that the copy
  // started and then blocks, so a signal lands while the take copies.
  const stalledCopy = () => {
    const dir = mkTmp('snapshot-stall-');
    const started = path.join(dir, 'started');
    const preload = path.join(dir, 'stall.js');
    fs.writeFileSync(preload, [
      "if (process.argv.slice(1).some((arg) => require('path').basename(arg) === 'tree-copy.js')) {",
      `  require('fs').writeFileSync(${JSON.stringify(started)}, '');`,
      '  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);',
      '}',
      '',
    ].join('\n'));
    return { started, nodeOptions: `--require ${preload}` };
  };

  for (const [signal, code] of [['SIGTERM', 143], ['SIGINT', 130], ['SIGHUP', 129]]) {
    test(`a take ended by ${signal} while it copies leaves no temporary sibling and exits ${code}`, { skip: skipWithoutCaughtSignal() }, async (t) => {
      const w = mkWorld();
      const copy = stalledCopy();
      // The take leads its own group and the signal goes to the whole group, the way a cut ends a call.
      const run = start(process.execPath, [SNAPSHOT, 'take', rootOf(w), '5'], {
        env: { ...w.env, NODE_OPTIONS: copy.nodeOptions }, detached: true,
      });
      t.after(() => run.end('SIGKILL'));
      await t.waitFor(() => assert.ok(fs.existsSync(copy.started) && snapshots(w).length === 1, `the take never reached the copy with its temporary sibling made: ${snapshots(w)} ${run.stderr()}`), { timeout: SPAWN_TIMEOUT });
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

  test('a take over an old snapshot it cannot remove moves the remains to one sibling and takes the new one', { skip: LOCK_SKIP }, () => {
    const w = mkWorld();
    take(w, 5);
    const snap = snapshotDir(homeOf(w), w.repo);
    fs.chmodSync(path.join(snap, 'tree', 'src'), 0o555);
    try {
      w.write('src/x.js', 'module.exports = 9;\n');
      w.git('commit', '-q', '-am', 'later');
      w.write('src/late.js', 'module.exports = 4;\n');
      const out = take(w, 6);
      assert.ok(`${out.stdout}${out.stderr}`.includes('moved aside to'), `the take names where the remains went: ${out.stdout}${out.stderr}`);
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
