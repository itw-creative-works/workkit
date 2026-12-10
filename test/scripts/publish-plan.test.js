// Tests for workflow/ship/plan.js (`workkit ship plan`) and workflow/ship/publish.js, the ship
// program's publish stage: the publish reads the plan it prints, so the plan is most of the
// question. The plan cases stub nothing; the publish cases run `workkit ship publish` in a ship
// world (test/lib/ship-world.js), whose fake npm records every view and publish and the folder
// it ran in. The plan alone speaks as `publish-plan:`; under the ship every line is its `ship:` line.

const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, SPAWN_DEADLINE,
} = require('../lib/harness');
const {
  gitPath, pathWith, stubToolJs, skipWithoutModes,
} = require('../lib/platform');
const { fmtCalls } = require('../lib/argv-log');
const { followingRemoval } = require('../lib/link-follow');
const {
  homeOf, proofBase, runFolders, unlockRuns,
} = require('../lib/workflow-home');
const {
  MESSAGE, SHIP_SAY, mkShipWorld, runShip, shipCall, orderOf, dirty, noting, versionSeen,
} = require('../lib/ship-world');
const {
  mkPackages, mkPackagesRepo, makeNpmStub, view, pub, SPEC, SPEC_FIXTURE,
} = require('../lib/publish-world');

const PLAN = path.join(__dirname, '..', '..', 'workflow', 'ship', 'plan.js');
const { plan } = require(PLAN);

const cleanup = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} };

const runPlan = (dir, ...extra) => {
  const res = spawnSync('node', [PLAN, '--dir', dir, ...extra], { encoding: 'utf8', timeout: SPAWN_DEADLINE });
  return { code: res.status, stdout: res.stdout || '', stderr: res.stderr || '' };
};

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

/**
 * `publishTree` of `dir` called in a node of its own (shipCall) with the stub's npm first on PATH,
 * under `env` (a git world's own scratch home), each hook passing, its lines the ship's.
 */
const runPublish = (dir, stub, env = process.env) => {
  const call = `({ publishTree }) => publishTree(${JSON.stringify(dir)}, { before: () => 0, after: () => 0 }, ${SHIP_SAY})`;
  const { answer, out, err } = shipCall({ ...env, PATH: pathWith(stub.binDir) }, dir, 'publish.js', call);
  return { code: answer.code, stdout: out, stderr: err };
};

// The plan line and the published line of the one-package widget repo.
const WIDGET_PLAN = 'ship: publish widget 2.1.0 unscoped\n';
const WIDGET_PUBLISHED = 'ship: published widget 2.1.0\n';

/** The line a publish from a copy prints first, for `n` changed paths and the world's HEAD. */
const differs = (w, n) => `ship: the folder differs from HEAD (${n} ${n === 1 ? 'path' : 'paths'}), so this publishes from a copy of ${w.git('rev-parse', 'HEAD').trim().slice(0, 7)}.\n`;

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

describe('ship publish: the publish itself', () => {
  test('a single root package gets a plain npm publish', () => {
    const w = mkPackagesRepo({ root: pub('widget', '2.1.0') });
    const stub = makeNpmStub();
    const { code, stdout, stderr } = runPublish(w.repo, stub, w.env);
    assert.strictEqual(code, 0, `exit 0, stderr: ${stderr}`);
    assert.strictEqual(stdout, '', 'nothing on stdout');
    assert.strictEqual(stderr, `${WIDGET_PLAN}${WIDGET_PUBLISHED}`, 'the plan, then the publish');
    assert.strictEqual(fmtCalls(stub.calls()), fmtCalls([view('widget@2.1.0'), ['publish']]), 'no --workspace at a root with no workspaces');
    cleanup(w.dir);
    cleanup(stub.dir);
  });

  test('a registry check that cannot be made says so and still publishes', () => {
    const w = mkPackagesRepo({ root: pub('widget', '2.1.0') });
    const stub = makeNpmStub({ viewBreaks: true });
    const { code, stdout, stderr } = runPublish(w.repo, stub, w.env);
    assert.strictEqual(code, 0, `a stand-down is not a failure, stderr: ${stderr}`);
    assert.strictEqual(stdout, '', 'nothing on stdout');
    assert.strictEqual(stderr, `${WIDGET_PLAN}ship: the npm check stood down for widget@2.1.0: npm error code ETIMEDOUT; publishing anyway, npm refuses a taken version.\n${WIDGET_PUBLISHED}`,
      'the plan, the stand-down line, first stderr line only, then the publish went ahead');
    assert.strictEqual(fmtCalls(stub.calls()), fmtCalls([view('widget@2.1.0'), ['publish']]), 'asked, then published');
    cleanup(w.dir);
    cleanup(stub.dir);
  });

  test('a refused plan publishes nothing', () => {
    const w = mkPackagesRepo({ root: pub('widget', '1.0') });
    const stub = makeNpmStub();
    const { code, stdout, stderr } = runPublish(w.repo, stub, w.env);
    assert.strictEqual(code, 1, 'refused');
    assert.strictEqual(stdout, '', 'no plan printed');
    assert.strictEqual(stderr, 'ship: publish-plan: widget has the version 1.0, which is not a semver version.\n', 'the refusal, alone, on the ship\'s line');
    assert.strictEqual(stub.calls().length, 0, 'npm never spawned');
    cleanup(w.dir);
    cleanup(stub.dir);
  });
});

describe('ship publish: what HEAD holds, never the folder, from a copy', () => {
  test('a folder equal to HEAD publishes in place, with no copy line', () => {
    const w = widgetRepo();
    const stub = makeNpmStub();
    const { code, stdout, stderr } = runPublish(w.repo, stub, w.env);
    assert.strictEqual(code, 0, `exit 0, stderr: ${stderr}`);
    assert.strictEqual(stdout, '', 'nothing on stdout');
    assert.strictEqual(stderr, `${WIDGET_PLAN}${WIDGET_PUBLISHED}`, 'the plan, the publish, and no copy line');
    assert.deepStrictEqual(publishes(stub).map((r) => r.cwd), [w.repo], 'npm published from the repo itself');
    cleanup(w.dir);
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
      assert.ok(stderr.startsWith(`${differs(w, 1)}${WIDGET_PLAN}`), `${label}: the copy line, then the plan, got: ${stderr}`);
      assert.strictEqual(stdout, '', `${label}: nothing on stdout`);
      assert.ok(stderr.endsWith(WIDGET_PUBLISHED), `${label}: the publish, got: ${stderr}`);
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

  test('npm failing in the copy is the failure line, exit 1, and the copy is removed', () => {
    const w = mkPackagesRepo(SPEC);
    w.write('notes.txt', 'held\n');
    const stub = makeNpmStub({ failPublish: '@s/b' });
    const { code, stderr } = runPublish(w.repo, stub, w.env);
    assert.strictEqual(code, 1, 'a failed publish is exit 1');
    assert.ok(stderr.endsWith('ship: npm publish failed for @s/b@0.5.0 (npm exited 1); 1 published, 1 not attempted: @s/c.\n'), `the stop line, got: ${stderr}`);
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
    assert.strictEqual(stderr, `ship: could not make a copy of ${sha7} to publish from (could not make a run folder under ${gitPath(homeOf(w))}/.cache/workkit/proof); nothing was published.\n`, 'the refusal, alone');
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
    assert.strictEqual(stderr, `ship: could not make a copy of ${sha7} to publish from (the copy holds a file HEAD's ignore rules do not ignore); nothing was published.\n`, 'the refusal, alone');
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
      `ship: could not unlink ${path.join(run, 'copy', 'node_modules', 'tiny')} in the copy (EACCES); ${run} is kept`,
    ], `one kept line: ${res.stderr}`);
    assert.strictEqual(fs.readFileSync(path.join(w.repo, 'node_modules', 'tiny', 'index.js'), 'utf8'), 'module.exports = 5;\n', 'the live node_modules/tiny/index.js is still there');
    cleanup(w.dir);
  });
});

// The publish cases' marks: each publish, and the publish hooks and afterShip noting their names.
const MARKS = ['publish', 'beforePublish', 'afterPublish', 'later', 'afterShip'];

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

/** A ship world whose packages are `packages` (folder to package.json) under a private workspace root at 1.1.0. */
const workspaceWorld = (packages, opts = {}) => mkShipWorld({
  files: {
    'package.json': json({
      name: 'family', version: '1.1.0', private: true, workspaces: ['packages/*'], scripts: { test: 'node mark.js test' },
    }),
    ...Object.fromEntries(Object.entries(packages).map(([rel, pkg]) => [`${rel}/package.json`, json(pkg)])),
  },
  ...opts,
});

// Three public packages in a chain, c needing b and b needing a.
const CHAIN = {
  'packages/c': pub('@s/c', '1.1.0', { dependencies: { '@s/b': '1.1.0' } }),
  'packages/b': pub('@s/b', '1.1.0', { dependencies: { '@s/a': '1.1.0' } }),
  'packages/a': pub('@s/a', '1.1.0'),
};
const TAKEN = ['@s/a@1.1.0', '@s/b@1.1.0', '@s/c@1.1.0'];

/** `ship publish <args>` in world `w`, a change in its tree. */
const publishShip = (w, args = []) => {
  dirty(w);
  return runShip(w, 'publish', args, { input: MESSAGE });
};

describe('ship publish: the publish stage', () => {
  test('publishes in plan order, asking the registry first, with --workspace and --access public only when scoped', () => {
    const w = workspaceWorld({
      'packages/ui': pub('@s/ui', '1.1.0', { dependencies: { core: '1.1.0' } }),
      'packages/core': pub('core', '1.1.0'),
    });
    const { code, all } = publishShip(w);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    const want = [
      view('core@1.1.0'),
      ['publish', '--workspace=core'],
      view('@s/ui@1.1.0'),
      ['publish', '--workspace=@s/ui', '--access', 'public'],
    ];
    assert.strictEqual(fmtCalls(w.npmCalls()), fmtCalls(want), 'every npm call, in order');
  });

  test('a package already on npm is skipped and the rest publish', () => {
    const w = workspaceWorld(CHAIN, { taken: ['@s/a@1.1.0'] });
    const { code, all } = publishShip(w);
    assert.strictEqual(code, 0, `a skip is not a failure, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, 'publish'), ['publish @s/b', 'publish @s/c'], 'the taken one is never published');
  });

  test('every package already on npm: the publish writes nothing and fires neither hook, exit 0', () => {
    const w = workspaceWorld(CHAIN, { taken: TAKEN, hooks: noting('beforePublish', 'afterPublish', 'afterShip') });
    const { code, all } = publishShip(w);
    assert.strictEqual(code, 0, `nothing to do is not a failure, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, ...MARKS), ['afterShip'], 'nothing published, no publish hook');
  });

  test('a failed publish stops the ship: the packages after it never asked, no afterPublish and no afterShip, exit 1', () => {
    const w = workspaceWorld(CHAIN, { failPublish: '@s/b', hooks: noting('afterPublish', 'afterShip') });
    const { code, all } = publishShip(w);
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.ok(all.includes('npm error code E403'), `npm's own output shows, got: ${all}`);
    assert.match(all, /^ship: npm publish failed for @s\/b@1\.1\.0 \(npm exited 1\); 1 published, 1 not attempted: @s\/c\.$/m, 'the stop line names what was and was not done');
    assert.deepStrictEqual(orderOf(w, ...MARKS), ['publish @s/a'], 'a alone published, no hook after');
    assert.ok(!w.npmCalls().some((c) => c.some((arg) => arg.includes('@s/c'))), `c is never asked about, got: ${fmtCalls(w.npmCalls())}`);
  });
});

describe('ship publish: the publish hooks', () => {
  test('a beforePublish hook exiting 1: nothing publishes, its line, exit 1', () => {
    const w = mkShipWorld({ publishable: true, hooks: (g) => ({ beforePublish: ['exit 1'], afterShip: [g.note('afterShip')] }) });
    const { code, all } = publishShip(w);
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.match(all, /^ship: a beforePublish hook failed; nothing was \S/m, 'the before-hook line');
    assert.deepStrictEqual(orderOf(w, ...MARKS), [], 'npm publish never ran, no afterShip');
  });

  test('a publish and then a failing afterPublish hook: the publish stands, its line, exit 1, the later hooks never run', () => {
    const w = mkShipWorld({ publishable: true, hooks: (g) => ({ afterPublish: ['exit 4', g.note('later')], afterShip: [g.note('afterShip')] }) });
    const { code, all } = publishShip(w);
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.match(all, /^ship: .+ stands; an afterPublish hook failed$/m, 'the after-hook line');
    assert.deepStrictEqual(orderOf(w, ...MARKS), ['publish fixture'], 'the publish ran; nothing after the failure');
  });

  test('a versioned ship: beforePublish runs once before the first npm publish and afterPublish after, each seeing v1.2.0 and the release before it', () => {
    const w = mkShipWorld({
      publishable: true,
      hooks: (g) => ({ beforePublish: [versionSeen(g, 'beforePublish')], afterPublish: [versionSeen(g, 'afterPublish')] }),
    });
    const { code, all } = publishShip(w, ['--version', '1.2.0']);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(orderOf(w, ...MARKS), [
      'beforePublish 1.2.0 v1.2.0 v1.1.0', 'publish fixture', 'afterPublish 1.2.0 v1.2.0 v1.1.0',
    ], 'before, the publish, after, each with the version');
  });
});

describe('ship publish: what HEAD holds, never the folder', () => {
  test('a folder that differs from HEAD by the time the publish comes publishes from a copy of HEAD, removed after, its afterPublish hooks run in the repo root', () => {
    const w = mkShipWorld({
      publishable: true,
      hooks: (g) => ({ afterPush: ['echo held > index.js'], afterPublish: [g.note('"afterPublish $(node -p "process.cwd()")"')] }),
    });
    const { code, all } = publishShip(w);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    const [run] = w.npmRuns().filter((r) => r.argv[0] === 'publish');
    assert.ok(run, `npm published, got: ${JSON.stringify(w.npmRuns())}`);
    assert.notStrictEqual(run.cwd, w.repo, 'npm published from another folder');
    assert.strictEqual(run.held, 'module.exports = 1;\n', 'the copy holds HEAD\'s text, never the folder\'s');
    assert.strictEqual(fs.existsSync(run.cwd), false, 'the copy is gone');
    assert.deepStrictEqual(orderOf(w, 'afterPublish'), [`afterPublish ${fs.realpathSync(w.repo)}`], 'the hook ran in the real repo root, never the copy');
  });
});
