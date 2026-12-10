// Tests for workflow/ship/plan.js (`workkit ship plan`) and workflow/ship/publish.js
// (`workkit ship publish`): the ship's publish step reads the plan it prints, so the
// plan is the whole question here. Each case builds a fixture repo; the plan cases
// stub nothing, and the publish cases put a fake `npm` first on PATH and read back
// every argv it was handed and the folder it ran in. Both speak as `publish-plan:`.

const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, SPAWN_DEADLINE, WORKKIT_DIR,
} = require('../lib/harness');
const {
  gitPath, pathWith, stubToolJs, skipWithoutModes,
} = require('../lib/platform');
const { fmtCalls } = require('../lib/argv-log');
const { followingRemoval } = require('../lib/link-follow');
const { enabledWith } = require('../lib/ship-world');
const { homeOf, proofBase, runFolders, unlockRuns } = require('../lib/workflow-home');
const {
  mkPackages, mkPackagesRepo, makeNpmStub, view, pub, SPEC, SPEC_FIXTURE,
} = require('../lib/publish-world');

const SHIP = path.join(__dirname, '..', '..', 'workflow', 'ship');
const PLAN = path.join(SHIP, 'plan.js');
const PUBLISH = path.join(SHIP, 'publish.js');
const { plan } = require(PLAN);

const cleanup = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} };

/**
 * The package repo `spec` committed, enabled and declaring one afterPublish
 * hook, by default one that marks ran.txt in the folder it runs in; `ran()`
 * reads the repo root's mark, null when it never ran there.
 */
const withAfterPublish = (spec, command = 'echo hook >> ran.txt') => {
  const w = mkPackagesRepo(spec, { [`${WORKKIT_DIR}/settings.json`]: enabledWith({ afterPublish: [command] }) });
  const mark = path.join(w.repo, 'ran.txt');
  return { w, ran: () => (fs.existsSync(mark) ? fs.readFileSync(mark, 'utf8') : null) };
};

const runPlan = (dir, ...extra) => {
  const res = spawnSync('node', [PLAN, '--dir', dir, ...extra], { encoding: 'utf8', timeout: SPAWN_DEADLINE });
  return { code: res.status, stdout: res.stdout || '', stderr: res.stderr || '' };
};

/** The publish with the stub's npm first on PATH, under `env` (a git world's own scratch home). */
const runPublish = (dir, stub, env = process.env) => {
  const res = spawnSync('node', [PUBLISH, '--dir', dir], {
    env: { ...env, PATH: pathWith(stub.binDir) },
    encoding: 'utf8',
    timeout: SPAWN_DEADLINE,
  });
  return { code: res.status, stdout: res.stdout || '', stderr: res.stderr || '' };
};

/** The line a publish from a copy prints first, for `n` changed paths and the world's HEAD. */
const differs = (w, n) => `publish-plan: the folder differs from HEAD (${n} ${n === 1 ? 'path' : 'paths'}), so this publishes from a copy of ${w.git('rev-parse', 'HEAD').trim().slice(0, 7)}.\n`;

/** The stub's `npm publish` runs, each with the folder it ran in and the text it read there. */
const publishes = (stub) => stub.runs().filter((r) => r.argv[0] === 'publish');

/** That the copy a run used is gone: its folder, its run folder and git's worktree entry. */
const assertCopyGone = (w, copyDir, label) => {
  assert.strictEqual(fs.existsSync(copyDir), false, `${label}: the copy's folder ${copyDir} is gone`);
  assert.deepStrictEqual(runFolders(homeOf(w)), [], `${label}: proof/ holds no run folder`);
  const listed = w.git('worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree '));
  assert.strictEqual(listed.length, 1, `${label}: git lists only the repo, got: ${listed.join(', ')}`);
};

/** A committed one-package repo whose index.js says `committed`. */
const widgetRepo = (extra = {}) => mkPackagesRepo({ root: pub('widget', '2.1.0') }, { 'index.js': 'committed\n', ...extra });

describe('ship plan: which packages, in which order', () => {
  test('the CLI prints the publish lines in order, then the skips, and exits 0', () => {
    const dir = SPEC_FIXTURE();
    const { code, stdout, stderr } = runPlan(dir);
    assert.strictEqual(code, 0, `a plan is exit 0, stderr: ${stderr}`);
    assert.strictEqual(stdout, [
      'publish @s/a 0.5.0 scoped',
      'publish @s/b 0.5.0 scoped',
      'publish @s/c 0.5.0 scoped',
      'skip @s/app 0.5.0 no publish signal',
      'skip @s/secret 0.5.0 private',
      '',
    ].join('\n'), 'the printed plan');
    assert.strictEqual(stderr, '', 'nothing on stderr');
    cleanup(dir);
  });

  test('a workspace with no private key is skipped as private absent', () => {
    const dir = mkPackages({
      root: { name: 'family', version: '1.0.0', private: true, workspaces: ['packages/*'] },
      packages: { 'packages/loose': { name: 'loose', version: '1.0.0', files: ['dist'] } },
    });
    const { code, stdout } = runPlan(dir);
    assert.strictEqual(code, 0, 'a skip is not a refusal');
    assert.strictEqual(stdout, 'skip loose 1.0.0 private absent\n', 'the reason names the missing key');
    cleanup(dir);
  });

  test('a devDependency, a peerDependency and an optionalDependency order the publish too', () => {
    const dir = mkPackages({
      root: { name: 'family', version: '1.0.0', private: true, workspaces: ['packages/*'] },
      packages: {
        'packages/a': pub('a', '1.0.0', { devDependencies: { b: '^1.0.0' } }),
        'packages/b': pub('b', '1.0.0', { peerDependencies: { c: '*' } }),
        'packages/c': pub('c', '1.0.0', { optionalDependencies: { d: '*' } }),
        'packages/d': pub('d', '1.0.0'),
      },
    });
    // By name alone c would go before d; the optional dependency puts d first.
    assert.deepStrictEqual(plan(dir).publish.map((p) => p.name), ['d', 'c', 'b', 'a'], 'every dependency field orders');
    cleanup(dir);
  });

  test('independent candidates break their tie by name', () => {
    const dir = mkPackages({
      root: { name: 'family', version: '1.0.0', private: true, workspaces: ['packages/*'] },
      packages: {
        'packages/z': pub('zeta', '1.0.0'),
        'packages/m': pub('alpha', '1.0.0'),
        'packages/q': pub('mid', '1.0.0', { dependencies: { zeta: '1.0.0' } }),
      },
    });
    assert.deepStrictEqual(plan(dir).publish.map((p) => p.name), ['alpha', 'zeta', 'mid'], 'name order among the ready');
    cleanup(dir);
  });

  test('a single-package repo is its own one candidate', () => {
    const dir = mkPackages({ root: pub('widget', '2.1.0') });
    const { code, stdout } = runPlan(dir);
    assert.strictEqual(code, 0, 'exit 0');
    assert.strictEqual(stdout, 'publish widget 2.1.0 unscoped\n', 'the root publishes, unscoped');
    cleanup(dir);
  });

  test('a literal workspace package and a dir/* pattern in the same array are both read, the root never', () => {
    const dir = mkPackages({
      root: { name: 'family', version: '1.0.0', private: false, files: ['x'], workspaces: ['tools/cli', 'packages/*'] },
      packages: {
        'tools/cli': pub('cli', '1.0.0', { dependencies: { core: '1.0.0' } }),
        'packages/core': pub('core', '1.0.0'),
      },
    });
    const result = plan(dir);
    assert.deepStrictEqual(result.publish.map((p) => p.name), ['core', 'cli'], 'both packages, in order');
    assert.strictEqual(result.skip.length, 0, 'the root is not a candidate, not even a skipped one');
    cleanup(dir);
  });

  test('the object form of workspaces reads its packages', () => {
    const dir = mkPackages({
      root: { name: 'family', version: '1.0.0', private: true, workspaces: { packages: ['packages/*'] } },
      packages: { 'packages/core': pub('core', '1.0.0') },
    });
    assert.deepStrictEqual(plan(dir).publish.map((p) => p.name), ['core'], 'the packages key');
    cleanup(dir);
  });

  // The kit read as it stands: its one workspace package publishes at the plugin's version.
  test('on the kit itself: publish workkit-core at the kit\'s version, unscoped, and never the root', () => {
    const kit = path.join(__dirname, '..', '..');
    const { version } = JSON.parse(fs.readFileSync(path.join(kit, '.claude-plugin', 'plugin.json'), 'utf8'));
    const { code, stdout, stderr } = runPlan(kit);
    assert.strictEqual(code, 0, `a plan is exit 0, stderr: ${stderr}`);
    const lines = stdout.split('\n').filter(Boolean);
    assert.deepStrictEqual(lines.filter((l) => l.startsWith('publish ')), [`publish workkit-core ${version} unscoped`], `the one publish line, got: ${stdout}`);
    assert.ok(!lines.some((l) => l.split(' ')[1] === 'workkit'), `the root is in no line, got: ${stdout}`);
  });

  test('a dependency on a skipped package orders nothing, and a loop through one is no cycle', () => {
    const dir = mkPackages({
      root: { name: 'family', version: '1.0.0', private: true, workspaces: ['packages/*'] },
      packages: {
        'packages/a': pub('a', '1.0.0', { dependencies: { secret: '1.0.0', app: '1.0.0' } }),
        'packages/b': pub('b', '1.0.0'),
        'packages/secret': { name: 'secret', version: '1.0.0', private: true, dependencies: { a: '1.0.0' } },
        'packages/app': { name: 'app', version: '1.0.0', private: false },
      },
    });
    const { code, stdout, stderr } = runPlan(dir);
    assert.strictEqual(code, 0, `a loop through a private package is not a cycle, stderr: ${stderr}`);
    assert.strictEqual(stdout, [
      'publish a 1.0.0 unscoped',
      'publish b 1.0.0 unscoped',
      'skip app 1.0.0 no publish signal',
      'skip secret 1.0.0 private',
      '',
    ].join('\n'), 'the skipped packages order nothing: a and b fall back to name order');
    cleanup(dir);
  });
});

describe('ship plan: refusals', () => {
  test('an argument the plan does not take, such as --run, is refused with exit 2, naming it', () => {
    const dir = mkPackages({ root: pub('widget', '1.0.0') });
    const { code, stdout, stderr } = runPlan(dir, '--run');
    assert.strictEqual(code, 2, `refused as usage, stderr: ${stderr}`);
    assert.strictEqual(stdout, '', 'no plan printed');
    assert.match(stderr, /^publish-plan: .*--run.*\n$/, `one publish-plan line naming --run, got: ${stderr}`);
    cleanup(dir);
  });

  test('a candidate whose version is not semver refuses, naming the package', () => {
    const dir = mkPackages({ root: pub('widget', '1.0') });
    const { code, stdout, stderr } = runPlan(dir);
    assert.strictEqual(code, 1, 'refused');
    assert.strictEqual(stdout, '', 'no plan printed');
    assert.strictEqual(stderr, 'publish-plan: widget has the version 1.0, which is not a semver version.\n', 'the line names the package');
    cleanup(dir);
  });

  test('a root package.json that is not a JSON object refuses, never a stack trace', () => {
    for (const [what, repo] of [
      ['a null root', () => {
        const dir = mkPackages({ root: pub('widget', '1.0.0') });
        fs.writeFileSync(path.join(dir, 'package.json'), 'null');
        return dir;
      }],
      ['an array root', () => {
        const dir = mkPackages({ root: pub('widget', '1.0.0') });
        fs.writeFileSync(path.join(dir, 'package.json'), '[]');
        return dir;
      }],
    ]) {
      const dir = repo();
      const { code, stdout, stderr } = runPlan(dir);
      assert.strictEqual(code, 1, `${what} is refused, stderr: ${stderr}`);
      assert.strictEqual(stdout, '', `${what}: no plan printed`);
      assert.match(stderr, /^publish-plan: .*\n$/, `${what}: one publish-plan line, got: ${stderr}`);
      cleanup(dir);
    }
  });

  test('a cycle refuses with the cycle spelled, and nothing on stdout', () => {
    const dir = mkPackages({
      root: { name: 'family', version: '1.0.0', private: true, workspaces: ['packages/*'] },
      packages: {
        'packages/a': pub('a', '1.0.0', { dependencies: { b: '1.0.0' } }),
        'packages/b': pub('b', '1.0.0', { dependencies: { a: '1.0.0' } }),
      },
    });
    const { code, stdout, stderr } = runPlan(dir);
    assert.strictEqual(code, 1, 'a cycle has no order');
    assert.strictEqual(stdout, '', 'no plan printed');
    assert.ok(stderr.startsWith('publish-plan: '), `speaks as itself, got: ${stderr}`);
    assert.ok(stderr.includes('a -> b -> a'), `spells the cycle, got: ${stderr}`);
    cleanup(dir);
  });

  test('an unexpanded pattern refuses, naming the pattern', () => {
    const dir = mkPackages({
      root: { name: 'family', version: '1.0.0', private: true, workspaces: ['packages/**'] },
      packages: { 'packages/deep/core': pub('core', '1.0.0') },
    });
    const { code, stdout, stderr } = runPlan(dir);
    assert.strictEqual(code, 1, 'a plan that leaves packages out is refused');
    assert.strictEqual(stdout, '', 'no plan printed');
    assert.ok(stderr.includes('packages/**'), `names the pattern, got: ${stderr}`);
    cleanup(dir);
  });

  test('a dir/* pattern that matches no package says so on stderr, and the plan stands', () => {
    const dir = mkPackages({
      root: { name: 'family', version: '1.0.0', private: true, workspaces: ['packges/*', 'packages/*'] },
      packages: { 'packages/a': pub('a', '1.0.0') },
    });
    const { code, stdout, stderr } = runPlan(dir);
    assert.strictEqual(code, 0, 'a pattern matching nothing is not a refusal');
    assert.strictEqual(stdout, 'publish a 1.0.0 unscoped\n', 'the packages that were found are still planned');
    assert.ok(stderr.includes('packges/*'), `names the pattern, got: ${stderr}`);
    assert.strictEqual(plan(dir).notes.length, 1, 'the module returns the note too');
    cleanup(dir);
  });

  test('a literal workspace package with no package.json refuses, naming it', () => {
    const dir = mkPackages({
      root: { name: 'family', version: '1.0.0', private: true, workspaces: ['packages/gone'] },
    });
    const { code, stdout, stderr } = runPlan(dir);
    assert.strictEqual(code, 1, 'refused');
    assert.strictEqual(stdout, '', 'no plan printed');
    assert.ok(stderr.includes('packages/gone'), `names the package, got: ${stderr}`);
    cleanup(dir);
  });
});

describe('ship publish', () => {
  test('publishes in plan order, asking the registry first, with --workspace and --access public only when scoped', () => {
    const dir = mkPackages({
      root: { name: 'family', version: '1.0.0', private: true, workspaces: ['packages/*'] },
      packages: {
        'packages/ui': pub('@s/ui', '1.0.0', { dependencies: { core: '1.0.0' } }),
        'packages/core': pub('core', '1.0.0'),
      },
    });
    const stub = makeNpmStub();
    const { code, stdout, stderr } = runPublish(dir, stub);
    assert.strictEqual(code, 0, `a clean run is exit 0, stderr: ${stderr}`);
    assert.strictEqual(stdout, [
      'publish core 1.0.0 unscoped',
      'publish @s/ui 1.0.0 scoped',
      'published core 1.0.0',
      'published @s/ui 1.0.0',
      '',
    ].join('\n'), 'the plan, then one line per package published');
    const want = [
      view('core@1.0.0'),
      ['publish', '--workspace=core'],
      view('@s/ui@1.0.0'),
      ['publish', '--workspace=@s/ui', '--access', 'public'],
    ];
    assert.strictEqual(fmtCalls(stub.calls()), fmtCalls(want), 'every npm call, in order');
    cleanup(dir);
    cleanup(stub.dir);
  });

  test('a single root package gets a plain npm publish', () => {
    const dir = mkPackages({ root: pub('widget', '2.1.0') });
    const stub = makeNpmStub();
    const { code, stdout, stderr } = runPublish(dir, stub);
    assert.strictEqual(code, 0, `exit 0, stderr: ${stderr}`);
    assert.strictEqual(stdout, 'publish widget 2.1.0 unscoped\npublished widget 2.1.0\n', 'the plan and the publish');
    assert.strictEqual(fmtCalls(stub.calls()), fmtCalls([view('widget@2.1.0'), ['publish']]), 'no --workspace at a root with no workspaces');
    cleanup(dir);
    cleanup(stub.dir);
  });

  test('a package already on npm is skipped and the rest publish', () => {
    const dir = SPEC_FIXTURE();
    const stub = makeNpmStub({ taken: ['@s/a@0.5.0'] });
    const { code, stdout, stderr } = runPublish(dir, stub);
    assert.strictEqual(code, 0, `a skip is not a failure, stderr: ${stderr}`);
    assert.ok(stdout.endsWith([
      'skipped @s/a 0.5.0 already on npm',
      'published @s/b 0.5.0',
      'published @s/c 0.5.0',
      '',
    ].join('\n')), `the skip, then the publishes, got: ${stdout}`);
    const published = stub.calls().filter((c) => c[0] === 'publish').map((c) => c[1]);
    assert.deepStrictEqual(published, ['--workspace=@s/b', '--workspace=@s/c'], 'the taken one is never published');
    cleanup(dir);
    cleanup(stub.dir);
  });

  test('every package already on npm is one line and exit 0', () => {
    const dir = SPEC_FIXTURE();
    const stub = makeNpmStub({ taken: ['@s/a@0.5.0', '@s/b@0.5.0', '@s/c@0.5.0'] });
    const { code, stdout, stderr } = runPublish(dir, stub);
    assert.strictEqual(code, 0, `nothing to do is not a failure, stderr: ${stderr}`);
    assert.ok(stdout.endsWith([
      'skipped @s/c 0.5.0 already on npm',
      'nothing to publish: every package is already on npm at its version',
      '',
    ].join('\n')), `the closing line, got: ${stdout}`);
    assert.strictEqual(stub.calls().filter((c) => c[0] === 'publish').length, 0, 'nothing published');
    cleanup(dir);
    cleanup(stub.dir);
  });

  test('a failed publish stops the run, names what was and was not done, and exits 1', () => {
    const dir = SPEC_FIXTURE();
    const stub = makeNpmStub({ failPublish: '@s/b' });
    const { code, stdout, stderr } = runPublish(dir, stub);
    assert.strictEqual(code, 1, 'a failed publish is exit 1');
    assert.ok(stdout.endsWith('published @s/a 0.5.0\n'), `only a published, got: ${stdout}`);
    assert.ok(stderr.includes('npm error code E403\n'), `npm's own output reaches the terminal, got: ${stderr}`);
    assert.ok(stderr.endsWith('publish-plan: npm publish failed for @s/b@0.5.0 (npm exited 1); 1 published, 1 not attempted: @s/c.\n'), `the stop line, got: ${stderr}`);
    assert.ok(!stub.calls().some((c) => c.some((arg) => arg.includes('@s/c'))), `c is never asked about, got: ${fmtCalls(stub.calls())}`);
    cleanup(dir);
    cleanup(stub.dir);
  });

  test('a registry check that cannot be made says so and still publishes', () => {
    const dir = mkPackages({ root: pub('widget', '2.1.0') });
    const stub = makeNpmStub({ viewBreaks: true });
    const { code, stdout, stderr } = runPublish(dir, stub);
    assert.strictEqual(code, 0, `a stand-down is not a failure, stderr: ${stderr}`);
    assert.strictEqual(stderr, 'publish-plan: the npm check stood down for widget@2.1.0: npm error code ETIMEDOUT; publishing anyway, npm refuses a taken version.\n', 'the stand-down line, first stderr line only');
    assert.ok(stdout.endsWith('published widget 2.1.0\n'), `the publish went ahead, got: ${stdout}`);
    assert.strictEqual(fmtCalls(stub.calls()), fmtCalls([view('widget@2.1.0'), ['publish']]), 'asked, then published');
    cleanup(dir);
    cleanup(stub.dir);
  });

  test('a refused plan publishes nothing', () => {
    const dir = mkPackages({ root: pub('widget', '1.0') });
    const stub = makeNpmStub();
    const { code, stdout, stderr } = runPublish(dir, stub);
    assert.strictEqual(code, 1, 'refused');
    assert.strictEqual(stdout, '', 'no plan printed');
    assert.strictEqual(stderr, 'publish-plan: widget has the version 1.0, which is not a semver version.\n', 'the refusal, alone');
    assert.strictEqual(stub.calls().length, 0, 'npm never spawned');
    cleanup(dir);
    cleanup(stub.dir);
  });
});

describe('ship publish: the afterPublish hooks', () => {
  test('a run that publishes a package runs the afterPublish hooks, exit 0', () => {
    const { w, ran } = withAfterPublish({ root: pub('widget', '2.1.0') });
    const stub = makeNpmStub();
    const { code, stdout, stderr } = runPublish(w.repo, stub, w.env);
    assert.strictEqual(code, 0, `exit 0, stderr: ${stderr}`);
    assert.ok(stdout.includes('published widget 2.1.0\n'), `the publish ran, got: ${stdout}`);
    assert.strictEqual(ran(), 'hook\n', 'the hook ran once');
    cleanup(w.dir);
    cleanup(stub.dir);
  });

  test('a run from a workspace package folder runs the afterPublish hooks the repo root declares', () => {
    const { w, ran } = withAfterPublish({
      root: { name: 'family', version: '2.1.0', private: true, workspaces: ['packages/*'] },
      packages: { 'packages/widget': pub('widget', '2.1.0') },
    });
    const stub = makeNpmStub();
    const { code, stdout, stderr } = runPublish(path.join(w.repo, 'packages', 'widget'), stub, w.env);
    assert.strictEqual(code, 0, `exit 0, stderr: ${stderr}`);
    assert.ok(stdout.includes('published widget 2.1.0\n'), `the package published, got: ${stdout}`);
    assert.strictEqual(ran(), 'hook\n', 'the root hook ran once');
    cleanup(w.dir);
    cleanup(stub.dir);
  });

  test('a run that publishes a package and then fails an afterPublish hook names the count and exits 1', () => {
    const { w } = withAfterPublish({ root: pub('widget', '2.1.0') }, 'exit 4');
    const stub = makeNpmStub();
    const { code, stdout, stderr } = runPublish(w.repo, stub, w.env);
    assert.strictEqual(code, 1, `exit 1, stderr: ${stderr}`);
    assert.ok(stdout.includes('published widget 2.1.0\n'), `the publish ran, got: ${stdout}`);
    assert.ok(stderr.endsWith('publish-plan: 1 published; an afterPublish hook failed.\n'), `the published-but line, got: ${stderr}`);
    cleanup(w.dir);
    cleanup(stub.dir);
  });

  test('a run that publishes nothing, or fails, runs no afterPublish hook', () => {
    const runs = {
      'every package already on npm': [0, { taken: ['@s/a@0.5.0', '@s/b@0.5.0', '@s/c@0.5.0'] }],
      'a publish failing after one published': [1, { failPublish: '@s/b' }],
    };
    for (const [name, [exit, opts]] of Object.entries(runs)) {
      const { w, ran } = withAfterPublish(SPEC);
      const stub = makeNpmStub(opts);
      const { code, stderr } = runPublish(w.repo, stub, w.env);
      assert.strictEqual(code, exit, `${name}: the run's own exit, stderr: ${stderr}`);
      assert.strictEqual(ran(), null, `${name}: no hook ran, stderr: ${stderr}`);
      cleanup(w.dir);
      cleanup(stub.dir);
    }
  });

  test('a publish from a copy runs the afterPublish hooks in the real repo root, never the copy', () => {
    const { w, ran } = withAfterPublish({ root: pub('widget', '2.1.0') });
    w.write('index.js', 'held\n');
    const stub = makeNpmStub();
    const { code, stdout, stderr } = runPublish(w.repo, stub, w.env);
    assert.strictEqual(code, 0, `exit 0, stderr: ${stderr}`);
    assert.ok(stderr.startsWith(differs(w, 1)), `the publish used a copy, got: ${stderr}`);
    assert.ok(stdout.includes('published widget 2.1.0\n'), `the publish ran, got: ${stdout}`);
    assert.strictEqual(ran(), 'hook\n', `the hook marked the repo root, stderr: ${stderr}`);
    cleanup(w.dir);
    cleanup(stub.dir);
  });
});

describe('ship publish: the beforePublish hooks, and the version the hooks see', () => {
  // A hook noting the version it sees beside the repo, where the fake npm reads it back from the repo root.
  const NOTE_VERSION = 'echo "$WORKKIT_VERSION" >> ../hook.txt';
  const SEEN = '../hook.txt';

  /** The package repo `spec` committed, enabled, with `hooks` (an event to its commands). */
  const withHooks = (spec, hooks) => mkPackagesRepo(spec, { [`${WORKKIT_DIR}/settings.json`]: enabledWith(hooks) });
  const hookMarks = (w) => {
    const file = path.join(w.dir, 'hook.txt');
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  };

  test('a plan whose first package npm lacks: the hook runs once, before the first npm publish, seeing the tree\'s version', () => {
    const w = withHooks(SPEC, { beforePublish: [NOTE_VERSION] });
    const stub = makeNpmStub({ taken: ['@s/a@0.5.0'], read: [SEEN] });
    const { code, stderr } = runPublish(w.repo, stub, w.env);
    assert.strictEqual(code, 0, `exit 0, stderr: ${stderr}`);
    const seen = publishes(stub).map((r) => r.text[SEEN]);
    assert.deepStrictEqual(seen, ['0.5.0\n', '0.5.0\n'], 'each npm publish found the one mark already there');
    assert.strictEqual(hookMarks(w), '0.5.0\n', 'the hook ran once');
    cleanup(w.dir);
    cleanup(stub.dir);
  });

  test('every package already on npm: no beforePublish hook runs', () => {
    const w = withHooks(SPEC, { beforePublish: [NOTE_VERSION] });
    const stub = makeNpmStub({ taken: ['@s/a@0.5.0', '@s/b@0.5.0', '@s/c@0.5.0'] });
    const { code, stderr } = runPublish(w.repo, stub, w.env);
    assert.strictEqual(code, 0, `exit 0, stderr: ${stderr}`);
    assert.strictEqual(hookMarks(w), null, 'no hook ran');
    cleanup(w.dir);
    cleanup(stub.dir);
  });

  test('a beforePublish hook exiting 1: nothing publishes, its line, exit 1', () => {
    const w = withHooks({ root: pub('widget', '2.1.0') }, { beforePublish: ['exit 1'] });
    const stub = makeNpmStub();
    const { code, stderr } = runPublish(w.repo, stub, w.env);
    assert.strictEqual(code, 1, `exit 1, stderr: ${stderr}`);
    assert.ok(stderr.endsWith('publish-plan: a beforePublish hook failed; nothing was published.\n'), `the line, got: ${stderr}`);
    assert.deepStrictEqual(publishes(stub), [], 'npm publish never ran');
    cleanup(w.dir);
    cleanup(stub.dir);
  });

  test('a repo at 2.0.0: an afterPublish hook sees WORKKIT_VERSION=2.0.0', () => {
    const w = withHooks({ root: pub('widget', '2.0.0') }, { afterPublish: [NOTE_VERSION] });
    const stub = makeNpmStub();
    const { code, stderr } = runPublish(w.repo, stub, w.env);
    assert.strictEqual(code, 0, `exit 0, stderr: ${stderr}`);
    assert.strictEqual(hookMarks(w), '2.0.0\n', 'the tree\'s version');
    cleanup(w.dir);
    cleanup(stub.dir);
  });
});

describe('ship publish: what HEAD holds, never the folder', () => {
  test('a folder equal to HEAD publishes in place, with no copy line', () => {
    const w = widgetRepo();
    const stub = makeNpmStub();
    const { code, stdout, stderr } = runPublish(w.repo, stub, w.env);
    assert.strictEqual(code, 0, `exit 0, stderr: ${stderr}`);
    assert.strictEqual(stdout, 'publish widget 2.1.0 unscoped\npublished widget 2.1.0\n', 'the plan and the publish');
    assert.strictEqual(stderr.includes('differs from HEAD'), false, `no copy line, got: ${stderr}`);
    assert.deepStrictEqual(publishes(stub).map((r) => r.cwd), [w.repo], 'npm published from the repo itself');
    cleanup(w.dir);
    cleanup(stub.dir);
  });

  test('a root in no git repo publishes in place, with no copy line', () => {
    const dir = mkPackages({ root: pub('widget', '2.1.0') });
    const stub = makeNpmStub();
    const { code, stderr } = runPublish(dir, stub);
    assert.strictEqual(code, 0, `exit 0, stderr: ${stderr}`);
    assert.strictEqual(stderr.includes('differs from HEAD'), false, `no copy line, got: ${stderr}`);
    assert.deepStrictEqual(publishes(stub).map((r) => r.cwd), [dir], 'npm published from the folder itself');
    cleanup(dir);
    cleanup(stub.dir);
  });

  test('held work publishes from a copy of HEAD: an unstaged edit, a staged one, an untracked file', () => {
    const holds = {
      'an unstaged edit': (w) => w.write('index.js', 'held\n'),
      'a staged edit': (w) => {
        w.write('index.js', 'held\n');
        w.git('add', 'index.js');
      },
      'an untracked file': (w) => w.write('extra.js', 'held\n'),
    };
    for (const [label, hold] of Object.entries(holds)) {
      const w = widgetRepo();
      hold(w);
      const stub = makeNpmStub({ read: ['index.js', 'extra.js'] });
      const { code, stdout, stderr } = runPublish(w.repo, stub, w.env);
      assert.strictEqual(code, 0, `${label}: exit 0, stderr: ${stderr}`);
      assert.ok(stderr.startsWith(differs(w, 1)), `${label}: the copy line first, got: ${stderr}`);
      assert.strictEqual(stdout, 'publish widget 2.1.0 unscoped\npublished widget 2.1.0\n', `${label}: the plan and the publish`);
      const [run] = publishes(stub);
      assert.notStrictEqual(run.cwd, w.repo, `${label}: npm published from another folder, got: ${run.cwd}`);
      assert.ok(stub.runs().every((r) => r.cwd === run.cwd), `${label}: the npm check ran in the copy too, got: ${JSON.stringify(stub.runs())}`);
      assert.deepStrictEqual(run.text, { 'index.js': 'committed\n', 'extra.js': null }, `${label}: the copy holds the committed text and no untracked file`);
      assertCopyGone(w, run.cwd, label);
      cleanup(w.dir);
      cleanup(stub.dir);
    }
  });

  test('a gitignored build output is in the copy, filled from the folder', () => {
    const w = widgetRepo({ '.gitignore': 'dist/\n' });
    w.write('dist/out.js', 'built\n');
    w.write('index.js', 'held\n');
    const stub = makeNpmStub({ read: ['dist/out.js', 'index.js'] });
    const { code, stderr } = runPublish(w.repo, stub, w.env);
    assert.strictEqual(code, 0, `exit 0, stderr: ${stderr}`);
    assert.ok(stderr.startsWith(differs(w, 1)), `the copy line counts the edit, never the ignored file, got: ${stderr}`);
    const [run] = publishes(stub);
    assert.deepStrictEqual(run.text, { 'dist/out.js': 'built\n', 'index.js': 'committed\n' }, 'the build output beside the committed text');
    assertCopyGone(w, run.cwd, 'ignored');
    cleanup(w.dir);
    cleanup(stub.dir);
  });

  test('a --dir workspace package of a repo that differs publishes from the same package inside the copy', () => {
    const w = mkPackagesRepo({
      root: { name: 'family', version: '2.1.0', private: true, workspaces: ['packages/*'] },
      packages: { 'packages/widget': pub('widget', '2.1.0') },
    }, { 'packages/widget/index.js': 'committed\n' });
    w.write('packages/widget/index.js', 'held\n');
    w.write('notes.txt', 'held\n');
    const stub = makeNpmStub({ read: ['index.js'] });
    const { code, stderr } = runPublish(path.join(w.repo, 'packages', 'widget'), stub, w.env);
    assert.strictEqual(code, 0, `exit 0, stderr: ${stderr}`);
    assert.ok(stderr.startsWith(differs(w, 2)), `the copy line counts the whole repo, got: ${stderr}`);
    const [run] = publishes(stub);
    assert.ok(run.cwd.endsWith(path.join('copy', 'packages', 'widget')), `npm ran in the copy's package, got: ${run.cwd}`);
    assert.strictEqual(run.text['index.js'], 'committed\n', 'the package\'s committed text');
    assertCopyGone(w, path.dirname(path.dirname(run.cwd)), 'package');
    cleanup(w.dir);
    cleanup(stub.dir);
  });

  test('a workspaces repo that differs runs each npm publish --workspace in the copy\'s root', () => {
    const w = mkPackagesRepo(SPEC);
    w.write('notes.txt', 'held\n');
    const stub = makeNpmStub();
    const { code, stderr } = runPublish(w.repo, stub, w.env);
    assert.strictEqual(code, 0, `exit 0, stderr: ${stderr}`);
    const runs = publishes(stub);
    assert.deepStrictEqual(runs.map((r) => r.argv), [
      ['publish', '--workspace=@s/a', '--access', 'public'],
      ['publish', '--workspace=@s/b', '--access', 'public'],
      ['publish', '--workspace=@s/c', '--access', 'public'],
    ], 'every package, in plan order');
    assert.strictEqual(path.basename(runs[0].cwd), 'copy', `the copy's root, got: ${runs[0].cwd}`);
    assert.ok(runs.every((r) => r.cwd === runs[0].cwd), `every publish in one folder, got: ${runs.map((r) => r.cwd).join(', ')}`);
    assertCopyGone(w, runs[0].cwd, 'workspaces');
    cleanup(w.dir);
    cleanup(stub.dir);
  });

  test('npm failing in the copy is today\'s failure line, exit 1, and the copy is removed', () => {
    const w = mkPackagesRepo(SPEC);
    w.write('notes.txt', 'held\n');
    const stub = makeNpmStub({ failPublish: '@s/b' });
    const { code, stderr } = runPublish(w.repo, stub, w.env);
    assert.strictEqual(code, 1, 'a failed publish is exit 1');
    assert.ok(stderr.endsWith('publish-plan: npm publish failed for @s/b@0.5.0 (npm exited 1); 1 published, 1 not attempted: @s/c.\n'), `the stop line, got: ${stderr}`);
    assertCopyGone(w, publishes(stub)[0].cwd, 'failed');
    cleanup(w.dir);
    cleanup(stub.dir);
  });

  test('a copy that cannot be made refuses, exit 1, and npm never runs', () => {
    const w = widgetRepo();
    w.write('index.js', 'held\n');
    // A file where the cache folder goes: no run folder can be made under it.
    fs.writeFileSync(path.join(homeOf(w), '.cache'), '');
    const stub = makeNpmStub();
    const { code, stdout, stderr } = runPublish(w.repo, stub, w.env);
    const sha7 = w.git('rev-parse', 'HEAD').trim().slice(0, 7);
    assert.strictEqual(code, 1, `refused, stderr: ${stderr}`);
    assert.strictEqual(stdout, '', 'no plan printed');
    assert.strictEqual(stderr, `publish-plan: could not make a copy of ${sha7} to publish from (could not make a run folder under ${gitPath(homeOf(w))}/.cache/workkit/proof); nothing was published.\n`, 'the refusal, alone');
    assert.strictEqual(stub.calls().length, 0, `npm never spawned, got: ${fmtCalls(stub.calls())}`);
    cleanup(w.dir);
    cleanup(stub.dir);
  });

  test('a file only the folder\'s uncommitted .gitignore ignores refuses the copy, exit 1, and npm never runs', () => {
    const w = widgetRepo({ '.gitignore': 'dist/\n' });
    w.write('.gitignore', 'dist/\nheld.txt\n');
    w.write('held.txt', 'held\n');
    const stub = makeNpmStub();
    const { code, stdout, stderr } = runPublish(w.repo, stub, w.env);
    const sha7 = w.git('rev-parse', 'HEAD').trim().slice(0, 7);
    assert.strictEqual(code, 1, `refused, stderr: ${stderr}`);
    assert.strictEqual(stdout, '', 'no plan printed');
    assert.strictEqual(stderr, `publish-plan: could not make a copy of ${sha7} to publish from (the copy holds a file HEAD's ignore rules do not ignore); nothing was published.\n`, 'the refusal, alone');
    assert.strictEqual(stub.calls().length, 0, `npm never spawned, got: ${fmtCalls(stub.calls())}`);
    assert.deepStrictEqual(runFolders(homeOf(w)), [], 'proof/ holds no run folder');
    const listed = w.git('worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree '));
    assert.strictEqual(listed.length, 1, `git lists only the repo, got: ${listed.join(', ')}`);
    cleanup(w.dir);
    cleanup(stub.dir);
  });

  test('an npm that took write permission off the copy\'s node_modules, under a removal that follows links: the publish\'s exit, one kept line, the run folder kept, the live node_modules whole', {
    skip: skipWithoutModes('a folder without write permission still lets its link go'),
  }, () => {
    const w = widgetRepo({ '.gitignore': 'node_modules/\n' });
    w.write('node_modules/tiny/index.js', 'module.exports = 5;\n');
    w.write('index.js', 'held\n');
    // An npm that finds no version on the registry, and whose publish locks the copy's node_modules.
    const bin = mkTmp('pplan-lock-');
    stubToolJs(bin, 'npm', [
      "if (process.argv[2] === 'view') { process.stderr.write('npm error code E404\\n'); process.exit(1); }",
      "require('fs').chmodSync('node_modules', 0o555);",
    ].join('\n'));
    let res;
    try {
      res = runPublish(w.repo, { binDir: bin }, { ...w.env, ...followingRemoval() });
    } finally {
      unlockRuns(homeOf(w));
    }
    assert.strictEqual(res.code, 0, `the publish's exit 0, stderr: ${res.stderr}`);
    const runs = runFolders(homeOf(w));
    assert.strictEqual(runs.length, 1, `the run folder is kept: ${res.stderr}`);
    const run = `${proofBase(homeOf(w))}/${runs[0]}`;
    assert.deepStrictEqual(res.stderr.split('\n').filter((l) => l.includes(' is kept')), [
      `publish-plan: could not unlink ${path.join(run, 'copy', 'node_modules', 'tiny')} in the copy (EACCES); ${run} is kept`,
    ], `one kept line: ${res.stderr}`);
    assert.strictEqual(fs.readFileSync(path.join(w.repo, 'node_modules', 'tiny', 'index.js'), 'utf8'), 'module.exports = 5;\n', 'the live node_modules/tiny/index.js is still there');
    cleanup(w.dir);
  });
});
