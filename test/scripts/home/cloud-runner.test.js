// Tests for workflow/home/runner.js and its list, workflow/home/runner-files.js:
// the cloud brief runner seeded onto the home repo, its drift healed, its
// retired files pruned. The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, SPAWN_DEADLINE,
} = require('../../lib/harness');
const {
  NODE_DIR, joinPath, spawnSync,
} = require('../../lib/platform');
const {
  block, inlineValue, listItems, childrenOf, isContent, indentOf,
} = require('../../lib/workflow-yaml');
const {
  KIT_DIR, cleanup, mkRemote, mkWorld, setup, runnerPairs, seeded, mkKitCopy, commitKit, kitCommitted,
  dropRunnerLine, inHome,
} = require('./helpers');
const {
  mkWorld: mkCloudWorld, runJob: runCloud, today,
} = require('../../jobs/morning-cloud/helpers');
const { relSlashed } = require('../../../workflow/lib/platform');

// The shell an older kit seeded under brief/, none of it on the list.
const RETIRED_SHELL = [
  'jobs/morning.sh', 'workflow/lib/platform.sh',
  'jobs/morning/brief-publish.sh', 'workflow/lib.sh', 'workflow/home.sh', 'workflow/lib/participation.sh',
  'workflow/lib/slug.sh', 'workflow/lib/suite.sh', 'workflow/lib/voice.sh', 'workflow/lib/flows.sh',
  'workflow/lib/state.sh', 'workflow/lib/discussions.sh', 'workflow/lib/command-log.sh',
];

/** Every file under a folder, relative to it, `/` between its parts. */
const filesUnder = (dir) => fs.readdirSync(dir, { recursive: true })
  .filter((rel) => fs.statSync(path.join(dir, rel)).isFile())
  .map((rel) => relSlashed(dir, path.join(dir, rel)));

// The brief workflow in a home clone, and the name an older kit seeded it under.
const BRIEF = ['.github', 'workflows', 'workkit-brief.yml'];
const OLD_BRIEF = ['.github', 'workflows', 'brief.yml'];

/**
 * The command the seeded workflow's last step runs, read off the clone's
 * workkit-brief.yml: the `run:` value on its own line, or the lines of its block.
 */
const composeRun = (clone) => {
  const lines = fs.readFileSync(path.join(clone, ...BRIEF), 'utf8').split(/\r?\n/);
  const jobs = block(lines, 'jobs', 0);
  const steps = block(jobs, 'steps', indentOf(jobs.slice(1).find(isContent)) + 2);
  const last = listItems(steps).pop();
  const run = block(last, 'run', indentOf(last[0]));
  const value = inlineValue(run);
  return /^[|>]/.test(value) ? childrenOf(run, 0).filter(isContent).map((l) => l.trim()).join('\n') : value;
};

describe('workflow/home: the cloud brief runner', () => {
  // The runner is seeded onto the home repo because a consumer cannot set
  // secrets on the distributed plugin repo. The checkout stays the one source;
  // the clone carries a copy that a later setup refreshes.

  test('every file the runner needs lands in the clone, at the path the workflow names, in HEAD’s bytes with core.autocrlf on', () => {
    // A git on Windows checks text out with CRLF, and an export that honoured
    // it would hand the runner scripts bash cannot read: the world's git says
    // core.autocrlf=true, and the clone must still hold HEAD's bytes.
    const world = mkWorld();
    Object.assign(world.env, { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.autocrlf', GIT_CONFIG_VALUE_0: 'true' });
    const { code, out } = seeded(world);
    assert.strictEqual(code, 0, `it wrote something: ${out}`);
    for (const { src, dest } of runnerPairs()) {
      assert.ok(fs.existsSync(path.join(world.tower, dest)), `${dest} is in the clone`);
      assert.strictEqual(fs.readFileSync(path.join(world.tower, dest), 'utf8'), kitCommitted(world, src), `${dest} is the kit's committed ${src}, byte for byte`);
    }
    assert.ok(fs.existsSync(path.join(world.tower, ...BRIEF)), 'the workflow is where Actions looks for it');
    cleanup(world.root);
  });

  test('the manifest names every module the composer requires, the stats line included', () => {
    // The stats line is composed on the runner, out of jobs/morning/brief/stats.js
    // and the lib that owns its pattern: a manifest missing either publishes a
    // brief without the block and a history that quietly stops accruing.
    const dests = runnerPairs().map((pair) => pair.dest);
    for (const dest of ['brief/jobs/morning/brief/stats.js', 'brief/tower/api/lib/history.js']) {
      assert.ok(dests.includes(dest), `${dest} is on the runner's list`);
    }
  });

  test('the seeded runner composes without reaching back into the checkout', () => {
    // The closure is the whole point: a require the seed missed would only fail
    // on a runner, a morning later. Loading the seeded composer from the clone
    // with the checkout invisible is what proves the list is complete.
    const world = mkWorld();
    seeded(world);
    const entry = path.join(world.tower, 'brief', 'jobs', 'morning', 'brief', 'brief-payload.js');
    const res = spawnSync(process.execPath, ['-e', `require(${JSON.stringify(entry)})`], {
      encoding: 'utf8', timeout: SPAWN_DEADLINE,
    });
    assert.strictEqual(res.status, 0, `the seeded composer loads from the clone alone: ${res.stderr}`);
    cleanup(world.root);
  });

  test('the seeded board reads its label groups from the clone alone', () => {
    // The board finds the label vocabulary by a path beside itself, so a list
    // without the vocabulary hands the runner a board with no groups.
    const world = mkWorld();
    seeded(world);
    const board = path.join(world.tower, 'brief', 'tower', 'api', 'lib', 'board.js');
    const res = spawnSync(process.execPath, ['-e', `process.stdout.write(JSON.stringify([...require(${JSON.stringify(board)}).labelGroups()]))`], {
      encoding: 'utf8', timeout: SPAWN_DEADLINE,
    });
    assert.strictEqual(res.status, 0, `the seeded board loads from the clone alone: ${res.stderr}`);
    assert.ok(JSON.parse(res.stdout).includes('status'), `the copy's board reads the status group: ${res.stdout}`);
    cleanup(world.root);
  });

  test('the seeded workflow\'s command, run in the clone alone, runs a cloud morning through to the publish', () => {
    // The closure whole: the command the seeded brief.yml runs, from the
    // clone's root as Actions runs a step, with the checkout out of its reach.
    // A file the list misses, or a command naming none it seeds, fails here.
    const world = mkWorld();
    seeded(world);
    const cloud = mkCloudWorld();
    // The runner's node, after the fake tools so a global `claude` beside it stays hidden.
    const env = { ...cloud.env, PATH: joinPath(path.join(cloud.root, 'bin'), NODE_DIR, cloud.env.PATH) };
    const command = composeRun(world.tower);
    assert.match(command, /^\S+( \S+)*$/, `the step is one program start, its words plain, got: ${command}`);
    const [program, ...args] = command.split(' ');
    const res = spawnSync(program, args, {
      cwd: world.tower, encoding: 'utf8', timeout: SPAWN_DEADLINE, env,
    });
    assert.strictEqual(res.status, 0, `the seeded morning ran: ${res.stdout}${res.stderr}`);
    assert.strictEqual(cloud.calls().length, 1, 'the brief was composed and sent');
    assert.strictEqual(cloud.created().length, 1, 'and posted as a Discussion');
    assert.ok(res.stdout.includes(`posted brief: ${today()}`), `which the run says: ${res.stdout}`);
    cleanup(cloud.root);
    cleanup(world.root);
  });

  test('every file a cloud morning loads is on the list', () => {
    const pairs = runnerPairs();
    const onTheList = (src) => {
      const pair = pairs.find((p) => p.src === src);
      assert.ok(pair, `${src} is on the runner's list`);
      // The entry loads the piece beside itself, so the copy must land at the
      // same relative place under brief/.
      assert.strictEqual(pair.dest, `brief/${src}`, `${src} lands beside its entry`);
    };

    // Read off the run itself: every node the morning starts
    // writes the modules in its cache as it ends, never read off the source.
    const cloud = mkCloudWorld();
    const loaded = path.join(cloud.root, 'loaded.jsonl');
    const recorder = path.join(cloud.root, 'record-loads.js');
    fs.writeFileSync(recorder, `process.on('exit', () => require('fs').appendFileSync(${JSON.stringify(loaded)}, JSON.stringify(Object.keys(require.cache)) + '\\n'));\n`);
    cloud.env.NODE_OPTIONS = `--require ${recorder}`;
    const res = runCloud(cloud);
    assert.strictEqual(res.status, 0, `the cloud morning ran: ${res.stdout}${res.stderr}`);
    const kitFiles = [...new Set(fs.readFileSync(loaded, 'utf8').split('\n').filter(Boolean).flatMap((line) => JSON.parse(line)))]
      .map((file) => relSlashed(KIT_DIR, file))
      .filter((rel) => !rel.startsWith('..') && !path.isAbsolute(rel));
    assert.ok(kitFiles.includes('jobs/morning.js'), `the recorder saw the morning: ${kitFiles.join(', ')}`);
    for (const rel of kitFiles) onTheList(rel);
    cleanup(cloud.root);
  });

  test('a clone the older kit seeded loses its retired shell at the next seed, each counted as retired, and holds no shell after it', () => {
    const world = mkWorld();
    seeded(world);
    const old = RETIRED_SHELL.map((rel) => path.join(world.tower, 'brief', ...rel.split('/')));
    for (const file of old) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, '# a file the older kit seeded\n');
    }

    const { code, out } = seeded(world);
    assert.strictEqual(code, 0, `the removal counts as a change: ${out}`);
    assert.ok(out.includes(`${RETIRED_SHELL.length} retired`), `and each is counted: ${out}`);
    assert.ok(!out.includes('missing'), `with no missing warning: ${out}`);
    for (const file of old) assert.ok(!fs.existsSync(file), `${path.relative(world.tower, file)} is gone`);
    const shell = filesUnder(path.join(world.tower, 'brief')).filter((rel) => rel.endsWith('.sh'));
    assert.deepStrictEqual(shell, [], 'the runner the seed leaves is Node alone');
    cleanup(world.root);
  });

  test('a clone an older kit seeded loses the nine shell steps at the next seed, each counted as retired', () => {
    // An older kit listed the home steps as shell files, so a clone it seeded
    // carries them under brief/; the list names the Node files now, and the
    // shell ones are what a rename left behind.
    const world = mkWorld();
    seeded(world);
    const steps = ['doctor', 'install', 'options', 'repo', 'runner', 'seed', 'services', 'stamp', 'wizard'];
    const old = steps.map((step) => path.join(world.tower, 'brief', 'workflow', 'home', `${step}.sh`));
    for (const file of old) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, '# a step the older kit seeded\n');
    }

    const { code, out } = seeded(world);
    assert.strictEqual(code, 0, `the removal counts as a change: ${out}`);
    assert.ok(out.includes('9 retired'), `and each is counted: ${out}`);
    assert.ok(!out.includes('missing'), `with no missing warning: ${out}`);
    for (const file of old) assert.ok(!fs.existsSync(file), `${path.basename(file)} is gone`);
    cleanup(world.root);
  });

  test('a second seed writes nothing, and a changed source is picked up', () => {
    const world = mkWorld();
    seeded(world);
    const dest = path.join(world.tower, 'brief', 'jobs', 'morning.js');
    const before = fs.statSync(dest).mtimeMs;

    const again = seeded(world);
    assert.strictEqual(again.code, 2, `nothing was written the second time: ${again.out}`);
    assert.match(again.out, /is current/, `and it says so: ${again.out}`);
    assert.strictEqual(fs.statSync(dest).mtimeMs, before, 'the file was not rewritten');

    // Drift, the only reason the copy is ever touched again: the file in the
    // clone differs from the checkout it came from.
    fs.writeFileSync(dest, '# an older runner\n');
    const refreshed = seeded(world);
    assert.strictEqual(refreshed.code, 0, `the drift is healed: ${refreshed.out}`);
    assert.strictEqual(fs.readFileSync(dest, 'utf8'), kitCommitted(world, 'jobs/morning.js'), 'back to the kit’s committed copy');
    cleanup(world.root);
  });

  test('a file the manifest stopped naming is pruned from the clone', () => {
    // `brief/` in the clone is engine territory, so a file the manifest does
    // not name is what a rename left behind.
    const world = mkWorld();
    seeded(world);
    const retired = path.join(world.tower, 'brief', 'jobs', 'claude-cloud.sh');
    const retiredDeep = path.join(world.tower, 'brief', 'gone', 'nested', 'old.js');
    fs.writeFileSync(retired, '# last month’s runner\n');
    fs.mkdirSync(path.dirname(retiredDeep), { recursive: true });
    fs.writeFileSync(retiredDeep, '// also gone\n');

    const pruned = seeded(world);
    assert.strictEqual(pruned.code, 0, `the removal counts as a change: ${pruned.out}`);
    assert.ok(!fs.existsSync(retired), 'the retired script is gone');
    assert.ok(!fs.existsSync(retiredDeep), 'and so is one under a folder of its own');
    assert.ok(!fs.existsSync(path.join(world.tower, 'brief', 'gone')), 'the folder it emptied went with it');
    for (const { dest } of runnerPairs()) {
      assert.ok(fs.existsSync(path.join(world.tower, dest)), `${dest}, which the manifest names, survived`);
    }

    // Idempotent: with nothing left to prune the run is a no-op again.
    const again = seeded(world);
    assert.strictEqual(again.code, 2, `a second run removes nothing: ${again.out}`);
    cleanup(world.root);
  });

  test('the prune touches nothing outside the runner folder', () => {
    const world = mkWorld();
    seeded(world);
    const mine = path.join(world.tower, 'targets', 'web', 'src', 'notes.md');
    fs.mkdirSync(path.dirname(mine), { recursive: true });
    fs.writeFileSync(mine, '# the project’s own\n');
    fs.writeFileSync(path.join(world.tower, 'README.md'), '# the home repo\n');

    const again = seeded(world);
    assert.strictEqual(again.code, 2, `nothing in the clone counted as a change: ${again.out}`);
    assert.strictEqual(fs.readFileSync(mine, 'utf8'), '# the project’s own\n', 'the project’s file is untouched');
    assert.ok(fs.existsSync(path.join(world.tower, 'README.md')), 'and so is what sits at the root');
    cleanup(world.root);
  });

  test('an incomplete checkout warns and seeds what it has', () => {
    const world = mkWorld();
    // The list travels with the kit's workflow/ folder, so a partial kit keeps
    // that folder and loses the composer's.
    const partial = mkKitCopy(world.root, 'partial-kit');
    fs.rmSync(path.join(partial, 'jobs', 'morning', 'brief'), { recursive: true });
    world.env.WORKKIT_KIT_DIR = partial;

    const { out } = seeded(world);
    assert.match(out, /runner is incomplete/, `it names the state: ${out}`);
    assert.match(out, /brief-payload\.js/, `and what is missing: ${out}`);
    assert.ok(fs.existsSync(path.join(world.tower, 'brief', 'jobs', 'morning.js')), 'what was there still landed');
    cleanup(world.root);
  });

  test('a git-backed kit: an uncommitted edit is not the runner, the clone keeps the committed bytes', () => {
    const world = mkWorld();
    const script = path.join(world.env.WORKKIT_KIT_DIR, 'jobs', 'morning.js');
    const before = fs.readFileSync(script, 'utf8');
    const first = seeded(world);
    assert.strictEqual(first.code, 0, `the first seed wrote the runner: ${first.out}`);

    fs.appendFileSync(script, '# an edit not yet committed\n');
    const again = seeded(world);
    assert.strictEqual(again.code, 2, `the refresh is already current: ${again.out}`);
    const clone = fs.readFileSync(path.join(world.tower, 'brief', 'jobs', 'morning.js'), 'utf8');
    assert.ok(!clone.includes('# an edit not yet committed'), 'the edit stayed in the kit folder');
    assert.strictEqual(clone, before, 'the clone holds the committed bytes');
    cleanup(world.root);
  });

  test('a git-backed kit: a new commit is the runner the refresh writes', () => {
    const world = mkWorld();
    seeded(world);

    fs.writeFileSync(path.join(world.env.WORKKIT_KIT_DIR, 'jobs', 'morning.js'), '# a committed runner\n');
    commitKit(world.env.WORKKIT_KIT_DIR, 'fix: a newer runner');
    const { code, out } = seeded(world);
    assert.strictEqual(code, 0, `the refresh wrote it: ${out}`);
    assert.match(out, /seeded the cloud brief/, `and said so: ${out}`);
    assert.strictEqual(fs.readFileSync(path.join(world.tower, 'brief', 'jobs', 'morning.js'), 'utf8'), '# a committed runner\n', 'the clone holds the new commit');
    cleanup(world.root);
  });

  test('a kit missing a listed file prunes nothing: the retired file and the old brief.yml wait, the rest lands', () => {
    // A missing file is a broken kit, not a retirement, so the prune holds off
    // until the kit is whole again.
    const world = mkWorld();
    const first = seeded(world);
    assert.strictEqual(first.code, 0, `the whole kit seeded first: ${first.out}`);
    const retired = path.join(world.tower, 'brief', 'jobs', 'claude-cloud.sh');
    fs.writeFileSync(retired, '# last month’s runner\n');
    const oldBrief = path.join(world.tower, ...OLD_BRIEF);
    fs.writeFileSync(oldBrief, 'name: brief\n');
    const kit = world.env.WORKKIT_KIT_DIR;
    fs.rmSync(path.join(kit, 'jobs', 'morning', 'brief', 'stats.js'));
    fs.writeFileSync(path.join(kit, 'jobs', 'morning.js'), '# a committed runner\n');
    commitKit(kit, 'chore: a kit missing a file');

    const { out } = seeded(world);
    assert.ok(out.includes('this kit is missing'), `it warns: ${out}`);
    assert.ok(out.includes('stats.js'), `and names what is missing: ${out}`);
    assert.ok(fs.existsSync(retired), 'the retired file is still there: the prune waited');
    assert.strictEqual(fs.readFileSync(retired, 'utf8'), '# last month’s runner\n', 'untouched');
    assert.strictEqual(fs.readFileSync(oldBrief, 'utf8'), 'name: brief\n', 'and so is the old brief.yml');
    assert.strictEqual(fs.readFileSync(path.join(world.tower, 'brief', 'jobs', 'morning.js'), 'utf8'), '# a committed runner\n', 'what the kit has still landed');
    cleanup(world.root);
  });

  // The list is read from the same tree as the files: a pair dropped from the
  // kit's runner-files.js changes the runner only once it is committed.
  const STATS = 'jobs/morning/brief/stats.js';

  test('a git-backed kit: a list line dropped but not committed retires nothing', () => {
    const world = mkWorld();
    const first = seeded(world);
    assert.strictEqual(first.code, 0, `the whole kit seeded first: ${first.out}`);
    dropRunnerLine(world.env.WORKKIT_KIT_DIR, STATS);

    const { code, out } = seeded(world);
    assert.strictEqual(code, 2, `the refresh is current: ${out}`);
    assert.match(out, /is current/, `the refresh is current: ${out}`);
    assert.ok(!out.includes('missing'), `with no missing warning: ${out}`);
    const copy = path.join(world.tower, 'brief', 'jobs', 'morning', 'brief', 'stats.js');
    assert.ok(fs.existsSync(copy), 'the clone keeps the copy HEAD still ships');
    assert.strictEqual(fs.readFileSync(copy, 'utf8'), kitCommitted(world, STATS), 'byte for byte as committed');
    cleanup(world.root);
  });

  test('a git-backed kit: a commit that drops a line and its file prunes the clone’s copy', () => {
    const world = mkWorld();
    seeded(world);
    const kit = world.env.WORKKIT_KIT_DIR;
    dropRunnerLine(kit, STATS);
    fs.rmSync(path.join(kit, ...STATS.split('/')));
    commitKit(kit, 'refactor: retire the stats module');

    const { code, out } = seeded(world);
    assert.strictEqual(code, 0, `the removal counts as a change: ${out}`);
    assert.ok(out.includes('1 retired'), `and is counted: ${out}`);
    assert.ok(!out.includes('missing'), `with no missing warning: ${out}`);
    assert.ok(!fs.existsSync(path.join(world.tower, 'brief', 'jobs', 'morning', 'brief', 'stats.js')), 'the clone’s copy is gone');
    cleanup(world.root);
  });

  test('a clone carrying the old brief.yml: the seed writes workkit-brief.yml, removes brief.yml, one chore(home) commit carries both, and the next seed writes nothing', () => {
    const world = mkWorld({ login: 'owner' });
    world.env.WORKKIT_HOME_REMOTE = mkRemote(world.root);
    world.env.WORKKIT_KIT_DIR = mkKitCopy(world.root);
    setup(world);
    // The clone as an older kit left it: the workflow under its old name.
    const tower = (...args) => spawnSync('git', ['-C', world.tower, ...args], { encoding: 'utf8' });
    assert.strictEqual(tower('mv', path.join(...BRIEF), path.join(...OLD_BRIEF)).status, 0, 'the workflow moved to its old name');
    assert.strictEqual(tower('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'chore(home): an older runner').status, 0, 'and committed');

    const { out } = setup(world);
    assert.match(fs.readFileSync(path.join(world.tower, ...BRIEF), 'utf8'), /^name: workkit brief$/m, `workkit-brief.yml written, named workkit brief: ${out}`);
    assert.strictEqual(fs.existsSync(path.join(world.tower, ...OLD_BRIEF)), false, 'brief.yml removed');
    assert.strictEqual(tower('log', '-1', '--pretty=%s').stdout.trim(), 'chore(home): refresh the cloud brief runner', 'the refresh commit');
    const carried = tower('show', '--no-renames', '--name-status', '--pretty=', 'HEAD').stdout.split('\n').filter(Boolean).map((l) => l.split('\t').join(' '));
    assert.ok(carried.includes('A .github/workflows/workkit-brief.yml') && carried.includes('D .github/workflows/brief.yml'), `the one commit carries both: ${carried.join(' | ')}`);
    const again = inHome(world, ['seed-runner']);
    assert.strictEqual(again.code, 2, `the next seed writes nothing: ${again.out}`);
    cleanup(world.root);
  });

  test('a clone still carrying the old brief.yml: the runner doctor counts it among the retired files', () => {
    const world = mkWorld({ settings: { version: 1, site: { repo: 'owner/workkit', publish: false, url: null } } });
    seeded(world);
    fs.writeFileSync(path.join(world.tower, ...OLD_BRIEF), 'name: brief\n');
    const { out } = inHome(world, ['runner-doctor']);
    assert.match(out, /1 retired file\(s\) await pruning/, `it counts the old workflow, got: ${out}`);
    cleanup(world.root);
  });

  test('setup pushes the runner, and a checkout that moved on is its own commit', () => {
    const world = mkWorld({ login: 'owner' });
    const remote = mkRemote(world.root);
    world.env.WORKKIT_HOME_REMOTE = remote;
    world.env.WORKKIT_KIT_DIR = mkKitCopy(world.root);
    setup(world);

    const check = path.join(world.root, 'check');
    spawnSync('git', ['clone', '-q', remote, check], { encoding: 'utf8' });
    assert.ok(fs.existsSync(path.join(check, ...BRIEF)), 'the workflow reached the home repo');
    assert.ok(fs.existsSync(path.join(check, 'brief', 'jobs', 'morning.js')), 'and the script it runs');

    // The checkout moves on, the way it does between releases. The next setup
    // finds a seeded clone, refreshes the copy, and pushes that on its own.
    fs.writeFileSync(path.join(world.env.WORKKIT_KIT_DIR, 'jobs', 'morning.js'), '# a newer runner\n');
    const { out } = setup(world);
    assert.match(out, /seeded the cloud brief/, `the refresh happened: ${out}`);
    assert.strictEqual(fs.readFileSync(path.join(world.tower, 'brief', 'jobs', 'morning.js'), 'utf8'), '# a newer runner\n', 'the clone carries the new one');
    const subject = spawnSync('git', ['-C', world.tower, 'log', '-1', '--pretty=%s'], { encoding: 'utf8' }).stdout.trim();
    assert.strictEqual(subject, 'chore(home): refresh the cloud brief runner', 'in a commit that says what it is');
    cleanup(world.root);
  });
});
