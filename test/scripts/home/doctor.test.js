// Tests for workflow/home/doctor.js through home.js: doctor, the home clone's
// state and the seeded runner's drift, read and never written. The shared
// prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  cleanup, git, mkRemote, mkWorld, inHome, runHomeSteps, mkKitCopy, commitKit, dropRunnerLine, STAMP,
} = require('./helpers');

/** The world's home cloned, seeded and pushed, as a first setup leaves it. */
const seedAndPush = (world) => {
  runHomeSteps(world, [['repo', 'clone', ['owner/workkit']], ['seed', 'seed']]);
  inHome(world, ['commit-push', 'chore(home): seed the tower project']);
};

describe('workflow/home: doctor', () => {
  test('no home configured is a notice naming the command', () => {
    const world = mkWorld();
    const { code, out } = inHome(world, ['doctor']);
    assert.match(out, /home: not set/, `it says so, got: ${out}`);
    assert.strictEqual(code, 0, 'exit 0: it counts as nothing needing attention');
    cleanup(world.root);
  });

  test('a home named but nothing cloned needs attention', () => {
    const world = mkWorld({ settings: { version: 1, site: { repo: 'owner/workkit', publish: false, url: null } } });
    const { code, out } = inHome(world, ['doctor']);
    assert.match(out, /nothing is cloned at/, `it names the state, got: ${out}`);
    assert.strictEqual(code, 1, 'and counts');
    cleanup(world.root);
  });

  test('a repo pointing at another remote is reported, never adopted', () => {
    const world = mkWorld({ settings: { version: 1, site: { repo: 'owner/workkit', publish: false, url: null } } });
    const theirs = path.join(world.root, 'theirs.git');
    spawnSync('git', ['init', '-q', '--bare', '-b', 'main', theirs], { encoding: 'utf8' });
    fs.mkdirSync(world.tower, { recursive: true });
    git(world.tower, 'init', '-q', '-b', 'main');
    git(world.tower, 'remote', 'add', 'origin', theirs);
    const { code, out } = inHome(world, ['doctor']);
    assert.match(out, /pointing at/, `it says what is in the way, got: ${out}`);
    assert.match(out, /move it aside/, `it says what is in the way, got: ${out}`);
    assert.strictEqual(code, 1, 'and counts');
    cleanup(world.root);
  });

  test('a plain folder in the way is reported for what it is', () => {
    const world = mkWorld({ settings: { version: 1, site: { repo: 'owner/workkit', publish: false, url: null } } });
    fs.mkdirSync(world.tower, { recursive: true });
    const { code, out } = inHome(world, ['doctor']);
    assert.match(out, /exists and is not a clone/, `it does not call a folder a repo, got: ${out}`);
    assert.strictEqual(code, 1, 'and counts');
    cleanup(world.root);
  });

  test('a clone in step with its upstream is green', () => {
    const world = mkWorld({ settings: { version: 1, site: { repo: 'owner/workkit', publish: false, url: null } } });
    world.env.WORKKIT_HOME_REMOTE = mkRemote(world.root);
    seedAndPush(world);
    const { code, out } = inHome(world, ['doctor']);
    assert.match(out, /is its clone/, `it reports the clone, got: ${out}`);
    assert.strictEqual(code, 0, 'and nothing needs attention');
    cleanup(world.root);
  });

  test('a clone with unpushed commits says the daily publish will push them', () => {
    const world = mkWorld({ settings: { version: 1, site: { repo: 'owner/workkit', publish: false, url: null } } });
    world.env.WORKKIT_HOME_REMOTE = mkRemote(world.root);
    seedAndPush(world);
    fs.writeFileSync(path.join(world.tower, 'README.md'), '# the tower, edited\n');
    git(world.tower, 'add', '-A');
    git(world.tower, '-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-q', '-m', 'chore(home): a project edit');

    const { code, out } = inHome(world, ['doctor']);
    assert.match(out, /unpushed commits/, `it says what is waiting, got: ${out}`);
    assert.strictEqual(code, 0, 'which is not a problem to fix');
    cleanup(world.root);
  });

  test('a clone behind its upstream is told which command catches it up', () => {
    const world = mkWorld({ settings: { version: 1, site: { repo: 'owner/workkit', publish: false, url: null } } });
    const remote = mkRemote(world.root);
    world.env.WORKKIT_HOME_REMOTE = remote;
    seedAndPush(world);

    // Someone else pushed. This machine only learns it on a fetch.
    const other = path.join(world.root, 'other');
    spawnSync('git', ['clone', '-q', remote, other], { encoding: 'utf8' });
    fs.writeFileSync(path.join(other, 'README.md'), '# the tower, from elsewhere\n');
    git(other, 'add', '-A');
    git(other, '-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-q', '-m', 'chore(home): elsewhere');
    git(other, 'push', '-q');
    git(world.tower, 'fetch', '-q');

    const { code, out } = inHome(world, ['doctor']);
    assert.match(out, /is behind/, `it names the fix, got: ${out}`);
    assert.match(out, /pull --rebase/, `it names the fix, got: ${out}`);
    assert.strictEqual(code, 1, 'and counts');
    cleanup(world.root);
  });

  test('a checkout older than the clone’s stamp is a finding naming the update', () => {
    // The same refusal the seed makes, reported by the one command
    // whose job is to say what needs attention.
    const world = mkWorld({ settings: { version: 1, site: { repo: 'owner/workkit', publish: false, url: null } } });
    world.env.WORKKIT_HOME_REMOTE = mkRemote(world.root);
    seedAndPush(world);
    fs.writeFileSync(path.join(world.tower, STAMP), '99.0.0\n');

    const { code, out, err } = inHome(world, ['doctor']);
    const said = out + err;
    assert.ok(said.includes('carries workkit 99.0.0'), `it names what the clone carries: ${said}`);
    assert.match(said, /workkit update/, `and the command that fixes it: ${said}`);
    assert.strictEqual(code, 1, `and counts as something needing attention: ${said}`);
    cleanup(world.root);
  });

  // The seeded runner drifts on a `git pull` of the checkout; setup and the
  // morning run write it back, and doctor is the read-only check that
  // reports drift the last morning could not heal.
  const runnerDoctor = (world) => inHome(world, ['runner-doctor']);

  /**
   * A world whose clone carries the runner, seeded from a copy of the checkout:
   * the world's git-backed one with `repo`, else a plain folder no repo tracks.
   */
  const withRunner = ({ repo = false } = {}) => {
    const world = mkWorld({ settings: { version: 1, site: { repo: 'owner/workkit', publish: false, url: null } } });
    world.env.WORKKIT_HOME_REMOTE = mkRemote(world.root);
    if (!repo) world.env.WORKKIT_KIT_DIR = mkKitCopy(world.root);
    runHomeSteps(world, [['repo', 'clone', ['owner/workkit']]]);
    inHome(world, ['seed-runner']);
    return world;
  };

  test('a seeded runner in step with the checkout is green', () => {
    const world = withRunner();
    const { code, out } = runnerDoctor(world);
    assert.match(out, /runner: the cloud brief's runner in/, `it reports current, got: ${out}`);
    assert.match(out, /is current/, `it reports current, got: ${out}`);
    assert.strictEqual(code, 0, 'and nothing needs attention');
    cleanup(world.root);
  });

  test('a seeded file the checkout has moved past is reported as behind', () => {
    const world = withRunner();
    // The checkout moved on: a `git pull` since the last setup.
    fs.appendFileSync(path.join(world.env.WORKKIT_KIT_DIR, 'jobs', 'morning.js'), '\n# a later change\n');
    const { code, out } = runnerDoctor(world);
    assert.match(out, /brief runner is behind this kit/, `it names the drift, got: ${out}`);
    assert.match(out, /1 of \d+ file\(s\) differ/, `and how much of it, got: ${out}`);
    assert.match(out, /workkit setup/, 'and the command that heals it');
    assert.strictEqual(code, 1, 'and counts');
    cleanup(world.root);
  });

  test('a git-backed kit: an uncommitted edit is not drift, the runner is current', () => {
    const world = withRunner({ repo: true });
    fs.appendFileSync(path.join(world.env.WORKKIT_KIT_DIR, 'jobs', 'morning.js'), '\n# an edit not yet committed\n');
    const { code, out } = runnerDoctor(world);
    assert.match(out, /runner: the cloud brief's runner in/, `it reports current, got: ${out}`);
    assert.match(out, /is current/, `it reports current, got: ${out}`);
    assert.strictEqual(code, 0, `and nothing needs attention, got: ${out}`);
    cleanup(world.root);
  });

  test('a git-backed kit: a commit the clone lacks is reported as behind', () => {
    const world = withRunner({ repo: true });
    fs.appendFileSync(path.join(world.env.WORKKIT_KIT_DIR, 'jobs', 'morning.js'), '\n# a committed change\n');
    commitKit(world.env.WORKKIT_KIT_DIR, 'fix: a later runner');
    const { code, out } = runnerDoctor(world);
    assert.match(out, /brief runner is behind this kit/, `it names the drift, got: ${out}`);
    assert.match(out, /1 of \d+ file\(s\) differ/, `and how much of it, got: ${out}`);
    assert.strictEqual(code, 1, `and counts, got: ${out}`);
    cleanup(world.root);
  });

  test('a retired file awaiting the prune is drift, not current', () => {
    // The seed removes what the manifest stopped naming, so a clone holding
    // such a file is one setup would still change: doctor must not call it current.
    const world = withRunner();
    const retired = path.join(world.tower, 'brief', 'jobs', 'claude-cloud.sh');
    fs.writeFileSync(retired, '# last month’s runner\n');
    const { code, out } = runnerDoctor(world);
    assert.match(out, /1 retired file\(s\) await pruning/, `it names the leftover, got: ${out}`);
    assert.match(out, /workkit setup/, `and warns, got: ${out}`);
    assert.strictEqual(code, 1, `and warns, got: ${out}`);
    assert.ok(fs.existsSync(retired), 'doctor only reads: the file is still there');
    cleanup(world.root);
  });

  test('a committed list naming a file HEAD lacks: the missing file is named, the prune waits', () => {
    // setup cannot remove the retired file while the kit is incomplete, so the
    // doctor names what the kit lacks instead of advising setup.
    const world = withRunner({ repo: true });
    const retired = path.join(world.tower, 'brief', 'jobs', 'claude-cloud.sh');
    fs.writeFileSync(retired, '# last month’s runner\n');
    const kit = world.env.WORKKIT_KIT_DIR;
    fs.rmSync(path.join(kit, 'jobs', 'morning', 'brief', 'stats.js'));
    commitKit(kit, 'chore: a kit missing a file');

    const { code, out } = runnerDoctor(world);
    assert.ok(out.includes('is missing') && out.includes('stats.js'), `it names the missing file, got: ${out}`);
    assert.ok(out.includes('retired files wait until the kit is whole'), `and says the prune waits, got: ${out}`);
    assert.ok(!out.includes('await pruning'), `with no retired count, got: ${out}`);
    assert.ok(!out.includes('workkit setup'), `and no setup advice, got: ${out}`);
    assert.strictEqual(code, 1, `and counts, got: ${out}`);
    assert.ok(fs.existsSync(retired), 'doctor only reads: the file is still there');
    cleanup(world.root);
  });

  test('a git-backed kit: a list line dropped but not committed is not drift', () => {
    const world = withRunner({ repo: true });
    dropRunnerLine(world.env.WORKKIT_KIT_DIR, 'jobs/morning/brief/stats.js');
    const { code, out } = runnerDoctor(world);
    assert.match(out, /runner: the cloud brief's runner in/, `it reports current, got: ${out}`);
    assert.match(out, /is current/, `it reports current, got: ${out}`);
    assert.strictEqual(code, 0, `and nothing needs attention, got: ${out}`);
    cleanup(world.root);
  });

  test('doctor only reads: it never writes the runner back or pushes', () => {
    const world = withRunner();
    const file = path.join(world.tower, 'brief', 'jobs', 'morning.js');
    fs.writeFileSync(file, '# an old copy\n');
    runnerDoctor(world);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), '# an old copy\n', 'the clone is untouched: the writers are setup and the morning run');
    cleanup(world.root);
  });

  test('no clone is a named skip, not a warning', () => {
    const world = mkWorld({ settings: { version: 1, site: { repo: 'owner/workkit', publish: false, url: null } } });
    const { code, out } = runnerDoctor(world);
    assert.match(out, /runner: no home clone at/, `it names what is missing, got: ${out}`);
    assert.strictEqual(code, 0, 'and nothing to fix here: the home line already said it');
    cleanup(world.root);
  });

  test('an unreadable checkout is a named skip', () => {
    const world = withRunner();
    world.env.WORKKIT_KIT_DIR = path.join(world.root, 'not-a-checkout');
    const { code, out } = runnerDoctor(world);
    assert.match(out, /the kit could not be resolved/, `it says why it cannot compare, got: ${out}`);
    assert.strictEqual(code, 0, 'and counts as nothing needing attention');
    cleanup(world.root);
  });
});
