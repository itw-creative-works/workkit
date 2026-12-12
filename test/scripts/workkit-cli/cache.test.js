// Tests for workflow/workkit.js run from Claude's plugin cache: `setup` and
// `doctor` from a plugin install, a copy with no git under it.
// The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, SPAWN_TIMEOUT } = require('../../lib/harness');
const { gitPath, spawnSync } = require('../../lib/platform');
const {
  cleanup, mkWorld, runCli, mkCacheKit, mkKit, seedSettings,
} = require('./helpers');
const { KIT_DIR, runnerPairs, runHomeSteps } = require('../home/helpers');

// The cloud brief's runner sources, copied into a cache-shaped kit so the
// runner doctor has something of its own to compare a seeded clone against.
const withRunnerSources = (kit) => {
  for (const { src } of runnerPairs()) {
    const dest = path.join(kit, src);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(KIT_DIR, src), dest);
  }
};

// The home repo, cloned and seeded with the runner from the cache kit: the
// state a finished setup leaves, with a bare repo standing in for GitHub.
const seedHomeClone = (world, script) => {
  seedSettings(world, { repo: 'owner/home', publish: false, url: null });
  const remote = path.join(world.root, 'home-remote.git');
  spawnSync('git', ['init', '-q', '--bare', '-b', 'main', remote], { encoding: 'utf8' });
  world.env.WORKKIT_HOME_REMOTE = remote;
  // Both nodes are started here, not by Git Bash, so they are handed the native folder.
  const env = { ...world.env, WORKKIT_USER_DIR: world.workflowHome };
  const cloned = runHomeSteps({ ...world, env }, [['repo', 'clone', ['owner/home']]]);
  assert.strictEqual(cloned.code, 0, `the home is cloned, got: ${cloned.out}`);
  // The cache kit's own home program seeds it, as the engine's seed step starts it.
  const seeded = spawnSync(process.execPath, [path.join(path.dirname(script), 'home.js'), 'seed-runner'], {
    cwd: world.root, env, encoding: 'utf8', timeout: SPAWN_TIMEOUT,
  });
  assert.strictEqual(seeded.status, 0, `the clone is seeded, got: ${seeded.stdout}${seeded.stderr}`);
};

describe('workkit from the plugin cache', () => {
  test('setup from the cache links the engine and the command at the cached copy', () => {
    const world = mkWorld({ pluginInstalled: true, binOnPath: true });
    const { kit, script } = mkCacheKit(world);
    const { code, said } = runCli(world, ['setup'], { script });
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    const engine = fs.lstatSync(world.engineLink, { throwIfNoEntry: false });
    assert.ok(!!engine && engine.isSymbolicLink(), `the engine address is a symlink, got: ${said}`);
    assert.strictEqual(fs.realpathSync(world.engineLink), fs.realpathSync(path.join(kit, 'workflow')), 'and it points at the cached engine');
    const command = fs.lstatSync(world.link, { throwIfNoEntry: false });
    assert.ok(!!command && command.isSymbolicLink(), `the workkit command is a symlink, got: ${said}`);
    assert.strictEqual(fs.realpathSync(world.link), fs.realpathSync(script), 'and it points at the cached entry');
    cleanup(world.root);
  });

  test('doctor from the cache reports both current, and never calls it a checkout', () => {
    const world = mkWorld({ pluginInstalled: true, binOnPath: true });
    const { kit, script } = mkCacheKit(world);
    runCli(world, ['setup'], { script });
    const { said } = runCli(world, ['doctor'], { script });
    const lines = said.split('\n');
    const engineDir = gitPath(fs.realpathSync(path.join(kit, 'workflow')));
    const engine = lines.find((l) => l.includes('engine:')) || '';
    assert.ok(engine.includes(`→ ${engineDir}`), `the engine reads as current, got: ${engine}`);
    const command = lines.find((l) => l.includes('command:')) || '';
    assert.ok(command.includes(`→ ${engineDir}/workkit.js`), `and the command too, got: ${command}`);
    const checkout = lines.filter((l) => /checkout/i.test(l));
    assert.deepStrictEqual(checkout, [], 'a plugin install is never named a checkout');
    cleanup(world.root);
  });

  test('doctor from the cache with a seeded home clone: the home and runner lines never say checkout', () => {
    const world = mkWorld({ pluginInstalled: true, binOnPath: true });
    const { kit, script } = mkCacheKit(world);
    withRunnerSources(kit);
    runCli(world, ['setup'], { script });
    seedHomeClone(world, script);
    const { said } = runCli(world, ['doctor'], { script });
    const lines = said.split('\n');
    const runner = lines.find((l) => l.includes('runner:')) || '';
    assert.match(runner, /is current/, `the runner was compared, and is current, got: ${runner}`);
    assert.match(said, /home: owner\/home/, `the home clone is read, got: ${said}`);
    const checkout = lines.filter((l) => /checkout/i.test(l));
    assert.deepStrictEqual(checkout, [], 'a plugin install is never named a checkout');
    cleanup(world.root);
  });

  // A machine whose owner set up from a clone keeps it: a plugin install run
  // beside it takes neither link, and reads the clone's as current.
  test('update from the cache leaves a clone\'s command alone, and doctor reads both as current', () => {
    const world = mkWorld({ pluginInstalled: true, binOnPath: true });
    const clone = mkKit('owner/workkit');
    fs.mkdirSync(world.claudeHome, { recursive: true });
    runCli(world, ['setup'], { script: clone.script });
    assert.strictEqual(fs.readlinkSync(world.link), clone.script, 'the clone owns the command to begin with');
    assert.strictEqual(fs.realpathSync(world.engineLink), fs.realpathSync(path.join(clone.kit, 'workflow')), 'and the engine address');
    const { script } = mkCacheKit(world);
    const update = runCli(world, ['update'], { script });
    assert.strictEqual(update.code, 0, `exit 0, got: ${update.said}`);
    assert.strictEqual(fs.readlinkSync(world.link), clone.script, `the command still names the clone, got: ${update.said}`);
    assert.strictEqual(fs.realpathSync(world.engineLink), fs.realpathSync(path.join(clone.kit, 'workflow')), 'and so does the engine address');
    const { said } = runCli(world, ['doctor'], { script });
    const lines = said.split('\n');
    for (const name of ['engine:', 'command:']) {
      const line = lines.find((l) => l.includes(name)) || '';
      assert.ok(line.includes('✓'), `${name} reads as current, got: ${line}`);
    assert.doesNotMatch(line, /does not point|points elsewhere/, `${name} reads as current, got: ${line}`);
    }
    cleanup(world.root); cleanup(clone.kit);
  });
});
