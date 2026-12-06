// Tests for workflow/home/seed.js: the seed (the tower app becomes the project, its
// file: specs resolved and registry specs kept, and the first commit carries
// none of the working files) and the sync that keeps it current.
// The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { samePath } = require('../../lib/platform');
const { cleanup, mkRemote, mkWorld, inHome, runHomeSteps } = require('./helpers');

const CLONE_AND_SEED = [['repo', 'clone', ['owner/workkit']], ['seed', 'seed']];

describe('workflow/home: the seed', () => {
  test('the tower app becomes the project, minus everything a checkout accretes', () => {
    const world = mkWorld();
    world.env.WORKKIT_HOME_REMOTE = mkRemote(world.root);
    const { code, out } = runHomeSteps(world, CLONE_AND_SEED);
    assert.strictEqual(code, 0, `exit 0: ${out}`);

    assert.ok(fs.existsSync(path.join(world.tower, 'targets', 'web', 'src', 'index.html')), 'the app travels');
    assert.ok(fs.existsSync(path.join(world.tower, 'config', 'omega.json5')), 'and the brand config');
    assert.ok(fs.existsSync(path.join(world.tower, 'README.md')), 'the project’s README is its own doc, so it travels too');
    assert.ok(fs.existsSync(path.join(world.tower, 'AGENTS.md')), 'and its AGENTS.md');

    assert.ok(!fs.existsSync(path.join(world.tower, 'node_modules')), 'the installed dependencies do not');
    assert.ok(!fs.existsSync(path.join(world.tower, 'targets', 'web', 'node_modules')), 'at any depth');
    assert.ok(!fs.existsSync(path.join(world.tower, 'package-lock.json')), 'nor the lockfile');
    assert.ok(!fs.existsSync(path.join(world.tower, '.omega')), 'nor the omega run machinery');
    assert.ok(!fs.existsSync(path.join(world.tower, 'targets', 'web', 'dist')), 'nor a stale build');
    assert.ok(!fs.existsSync(path.join(world.tower, '.claude')), 'nor the checkout’s .claude folder');
    assert.match(out, /seeded the tower project/, `and it says what it did, got: ${out}`);
    cleanup(world.root);
  });

  test('every file: spec is rewritten to the absolute path it resolved to', () => {
    // The relative spec counts directories up from tower/app and is nonsense
    // from ~/.workkit/tower. Committing the absolute path is the local-era
    // acceptance the omega brand monorepo already makes for itself.
    const world = mkWorld();
    world.env.WORKKIT_HOME_REMOTE = mkRemote(world.root);
    runHomeSteps(world, CLONE_AND_SEED);

    // The spec holds the folder in the machine's own spelling, so the two are compared as paths.
    const manager = world.pkg().devDependencies['@omega.js/manager'];
    const web = world.pkg(path.join('targets', 'web', 'package.json')).dependencies['@omega.js/web'];
    assert.strictEqual(manager.startsWith('file:') && samePath(manager.slice(5), path.join(world.framework, 'manager'), process.platform), true, `the root manifest points at the framework this machine resolves it from, got: ${manager}`);
    assert.strictEqual(web.startsWith('file:') && samePath(web.slice(5), path.join(world.framework, 'web'), process.platform), true, `and so does every app, resolved from ITS own directory, got: ${web}`);
    cleanup(world.root);
  });

  test('a dot-named folder under targets/ is no target: its file: spec is left as it is', () => {
    // A `targets/*/package.json` glob matches no dot-named folder, and the
    // publish's install check skips one too; the seed agrees.
    const world = mkWorld();
    world.env.WORKKIT_HOME_REMOTE = mkRemote(world.root);
    const draft = path.join(world.towerApp, 'targets', '.draft');
    fs.mkdirSync(draft, { recursive: true });
    fs.writeFileSync(path.join(draft, 'package.json'), `${JSON.stringify({ name: 'draft', dependencies: { '@omega.js/web': 'file:../../../../../omega/packages/web' } })}\n`);
    const { code, out } = runHomeSteps(world, CLONE_AND_SEED);
    assert.strictEqual(code, 0, `exit 0: ${out}`);

    assert.strictEqual(world.pkg(path.join('targets', '.draft', 'package.json')).dependencies['@omega.js/web'], 'file:../../../../../omega/packages/web', 'the spec is the one the app holds');
    cleanup(world.root);
  });

  test('a registry spec passes the seed untouched, and the description gains no Local era note', () => {
    const world = mkWorld({ registryPin: '0.54.1' });
    world.env.WORKKIT_HOME_REMOTE = mkRemote(world.root);
    const { code, out } = runHomeSteps(world, CLONE_AND_SEED);
    assert.strictEqual(code, 0, `exit 0: ${out}`);

    assert.strictEqual(world.pkg().devDependencies['@omega.js/manager'], '0.54.1', 'the root manifest keeps its npm version');
    assert.strictEqual(world.pkg(path.join('targets', 'web', 'package.json')).dependencies['@omega.js/web'], '0.54.1', 'and so does the app');
    assert.doesNotMatch(world.pkg().description, /Local era/, `no Local era sentence, got: ${world.pkg().description}`);
    cleanup(world.root);
  });

  test('a spec nothing resolves is left alone and said out loud', () => {
    const world = mkWorld();
    world.env.WORKKIT_HOME_REMOTE = mkRemote(world.root);
    cleanup(path.join(world.framework, 'manager'));

    const { out } = runHomeSteps(world, CLONE_AND_SEED);
    assert.match(out, /@omega\.js\/manager still points at/, `it names the spec it could not resolve, got: ${out}`);
    assert.match(world.pkg().devDependencies['@omega.js/manager'], /file:\.\.\//, 'and the spec is untouched');
    cleanup(world.root);
  });

  test('the seed is the app and nothing else: no config file, no .workkit', () => {
    // The clone is engine territory: the site options are the
    // user's and live in the machine settings file, and the home repo is known
    // by path, so there is no opt-in to seed and no inbox to keep out.
    const world = mkWorld();
    world.env.WORKKIT_HOME_REMOTE = mkRemote(world.root);
    runHomeSteps(world, CLONE_AND_SEED);

    assert.ok(!fs.existsSync(path.join(world.tower, 'config', 'workkit.json')), 'no site options inside the project');
    assert.ok(!fs.existsSync(path.join(world.tower, '.workkit')), 'and no .workkit/ folder at all');

    const ignore = fs.readFileSync(path.join(world.tower, '.gitignore'), 'utf8').split('\n');
    assert.ok(ignore.includes('node_modules/'), 'the app’s own rules are kept');
    assert.ok(ignore.includes('dist/'), 'build output included');
    assert.ok(!ignore.some((l) => l.includes('.workkit')), `and nothing is ignored for a folder that never exists: ${ignore.join('\n')}`);
    cleanup(world.root);
  });

  test('a stray .workkit/ in the clone is never committed by the daily push', () => {
    // The clone carries no participation state, so anything under that name is
    // scratch someone or something left there, and an unattended commit must
    // not push it to the default branch.
    const world = mkWorld();
    const remote = mkRemote(world.root);
    world.env.WORKKIT_HOME_REMOTE = remote;
    runHomeSteps(world, CLONE_AND_SEED);
    inHome(world, ['set-slug', 'owner/workkit']);
    inHome(world, ['commit-push', 'chore(home): seed the tower project']);

    fs.mkdirSync(path.join(world.tower, '.workkit'), { recursive: true });
    fs.writeFileSync(path.join(world.tower, '.workkit', 'scratch.md'), '- a stray note\n');
    fs.writeFileSync(path.join(world.tower, 'README.md'), '# the tower, edited\n');
    inHome(world, ['commit-push', 'chore(home): publish the site']);

    const check = path.join(world.root, 'check');
    spawnSync('git', ['clone', '-q', remote, check], { encoding: 'utf8' });
    assert.match(fs.readFileSync(path.join(check, 'README.md'), 'utf8'), /edited/, 'the real change went');
    assert.ok(!fs.existsSync(path.join(check, '.workkit')), 'and the scratchpad stayed home');
    assert.ok(fs.existsSync(path.join(world.tower, '.workkit', 'scratch.md')), 'left where it was, not removed');
    cleanup(world.root);
  });
});

describe('workflow/home: the sync', () => {
  // Publish reads both answers in its own process: the code says whether to
  // commit and build, the manifest flag whether the build installs first.
  const sync = (world) => runHomeSteps(world, [['seed', 'sync']]).answers[0];
  const homed = () => {
    const world = mkWorld({ settings: { version: 1, site: { repo: 'owner/workkit', publish: false, url: null } } });
    world.env.WORKKIT_HOME_REMOTE = mkRemote(world.root);
    const { code, out } = runHomeSteps(world, CLONE_AND_SEED);
    assert.strictEqual(code, 0, `the clone was seeded: ${out}`);
    return world;
  };

  test('current is 2, a changed file 0, a changed manifest 0 with the flag, and a failed write 3', () => {
    const world = homed();
    assert.deepStrictEqual(sync(world), { code: 2, manifests: false }, 'a sync right after the seed finds the project current');

    fs.writeFileSync(path.join(world.towerApp, 'README.md'), '# the tower, moved on\n');
    assert.deepStrictEqual(sync(world), { code: 0, manifests: false }, 'an app file that changed is written, and no manifest was');
    assert.strictEqual(fs.readFileSync(path.join(world.tower, 'README.md'), 'utf8'), '# the tower, moved on\n', 'the clone holds the app’s new bytes');

    const manifest = JSON.parse(fs.readFileSync(path.join(world.towerApp, 'package.json'), 'utf8'));
    fs.writeFileSync(path.join(world.towerApp, 'package.json'), `${JSON.stringify({ ...manifest, description: 'The tower, moved on.' }, null, 2)}\n`);
    assert.deepStrictEqual(sync(world), { code: 0, manifests: true }, 'a manifest that changed is written, and the caller is told');

    // The folder a changed file lands in is a plain file in the clone, so the
    // write fails part way through the walk.
    fs.writeFileSync(path.join(world.towerApp, 'targets', 'web', 'src', 'index.html'), '<html>moved on</html>\n');
    fs.rmSync(path.join(world.tower, 'targets', 'web', 'src'), { recursive: true });
    fs.writeFileSync(path.join(world.tower, 'targets', 'web', 'src'), 'in the way\n');
    const failed = runHomeSteps(world, [['seed', 'sync']]);
    assert.strictEqual(failed.answers[0].code, 3, `a write that failed is part written, never current: ${failed.out}`);
    cleanup(world.root);
  });

  test('nothing cloned is 1, nothing to sync from', () => {
    const world = mkWorld({ settings: { version: 1, site: { repo: 'owner/workkit', publish: false, url: null } } });
    const { answers, out } = runHomeSteps(world, [['seed', 'sync']]);
    assert.strictEqual(answers[0].code, 1, `the sync had no clone to write into: ${out}`);
    assert.ok(!fs.existsSync(world.tower), 'and made none');
    cleanup(world.root);
  });
});
