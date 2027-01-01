// Tests for workflow/workkit.js: `setup`, its site question, its site publish,
// the schedule on each system, and npm's script shell, on Windows a program that
// also keeps the computer awake and is built again while it does.
// The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const {
  describe, test, start, waitTimedOut, SPAWN_TIMEOUT, WORKKIT_DIR: W,
} = require('../../lib/harness');
const {
  IS_WINDOWS, NODE_DIR, WINDOWS_CSC, shellPath, gitPath, which, joinPath, stubToolJs, spawnSync, nodeTempEnv,
} = require('../../lib/platform');
const {
  isCall, fmtCalls, recordArgvJs, readArgv,
} = require('../../lib/argv-log');
const {
  handLock, claimNaming, tagOf, ended,
} = require('../../lib/supervise');
const { BOB, BOBS, plantGh } = require('../workflow-standards/own-world');
const {
  WORKFLOW_DIR, LABEL, cleanup, mkWorld, withNpm, runCli, ACTED, mkRepo, seedSettings, inNode,
  mkSetupKit, mkPartialKit, mkScheduleKit, windowsForm,
} = require('./helpers');

// The world's env with a scratch npmrc and this suite's node on PATH after the
// world's stubs, so a global gh or claude beside that node never answers.
const withNode = (world) => ({ ...withNpm(world).env, PATH: joinPath(world.env.PATH, NODE_DIR) });

describe('workkit setup', () => {
  test('a machine without the plugin has it installed from this checkout', () => {
    const world = mkWorld({ pluginInstalled: false });
    const { kit, script } = mkSetupKit();
    const { code, out } = runCli(world, ['setup'], { script });
    assert.strictEqual(code, 0, `exit 0: stderr: ${out}`);
    const calls = world.claudeCalls();
    assert.ok(calls.some((c) => isCall(c, 'plugin', 'marketplace', 'add', kit)), `the marketplace is the checkout setup ran from: ${fmtCalls(calls)}`);
    assert.ok(calls.some((c) => isCall(c, 'plugin', 'install', 'workkit@workkit')), `and the plugin is installed: ${fmtCalls(calls)}`);
    cleanup(world.root); cleanup(kit);
  });

  test('a machine that already has it is left alone', () => {
    const world = mkWorld({ pluginInstalled: true });
    const { kit, script } = mkSetupKit();
    const { out } = runCli(world, ['setup'], { script });
    const calls = world.claudeCalls();
    assert.ok(!calls.some((c) => isCall(c, 'plugin', 'install')), `nothing is reinstalled: ${fmtCalls(calls)}`);
    assert.ok(out.includes('is installed'), `and it says so, got: ${out}`);
    cleanup(world.root); cleanup(kit);
  });

  test('a machine with no claude CLI is a named skip, not a failure', () => {
    const world = mkWorld({ claude: false });
    const { kit, script } = mkSetupKit();
    const { code, out } = runCli(world, ['setup'], { script });
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(out.includes('claude CLI is not on this machine'), `it names the skip, got: ${out}`);
    assert.ok(fs.existsSync(world.link), 'and everything else still happens');
    cleanup(world.root); cleanup(kit);
  });

  test('an unauthenticated gh is reported with the command that fixes it', () => {
    const world = mkWorld({ ghAuthed: false });
    const { kit, script } = mkSetupKit();
    const { out } = runCli(world, ['setup'], { script });
    assert.ok(out.includes('gh auth login'), `it prints the fix, got: ${out}`);
    cleanup(world.root); cleanup(kit);
  });

  test('without a terminal it prints the enable command instead of asking', () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const repo = mkRepo();
    const { code, out } = runCli(world, ['setup'], { cwd: repo, script, env: withNode(world) });
    assert.strictEqual(code, 0, 'it finishes rather than waiting for an answer');
    assert.ok(out.includes('`workkit enable` joins it'), `and hands over the command, got: ${out}`);
    assert.ok(!fs.existsSync(path.join(repo, W)), 'a repo that never answered is not written to');
    cleanup(world.root); cleanup(kit); cleanup(repo);
  });

  test('a repo already in the workflow is not offered again', () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const repo = mkRepo({ optIn: true });
    const { out } = runCli(world, ['setup'], { cwd: repo, script, env: withNode(world) });
    assert.ok(out.includes('is in the workflow'), `it reports the state, got: ${out}`);
    assert.ok(!out.includes('`workkit enable` joins it'), 'and asks nothing');
    cleanup(world.root); cleanup(kit); cleanup(repo);
  });

  // `setup` at a terminal from an undecided repo. With no home repo and no login the one question
  // before the repo's is the sign-in's, declined so no device flow starts; `input` goes to the repo's.
  // `machine` is the machine's settings file, none unless given; `origin` the repo's one remote, `knows` what GitHub says of it.
  const repoQuestion = (input, { machine = null, origin = null, knows = null } = {}) => {
    const world = mkWorld();
    const { kit } = mkSetupKit();
    const repo = mkRepo();
    const env = withNode(world);
    if (knows) {
      const gh = plantGh(path.join(world.root, 'own-gh'));
      gh.github(knows);
      env.PATH = joinPath(gh.bin, env.PATH);
    }
    // With a file of its own, since a repo holding nothing but .git waits to be set up.
    fs.writeFileSync(path.join(repo, 'index.html'), '<!doctype html>\n');
    if (origin) spawnSync('git', ['remote', 'add', 'origin', origin], { cwd: repo });
    if (machine) {
      fs.mkdirSync(world.workflowHome, { recursive: true });
      fs.writeFileSync(path.join(world.workflowHome, 'settings.json'), `${JSON.stringify(machine)}\n`);
    }
    const res = inNode(world, {
      engine: path.join(kit, 'workflow'), file: 'workkit/setup.js', fn: 'setup', kit: { interactive: true }, cwd: repo, input: `n\n${input}`, env,
    });
    const state = () => runCli(world, ['state'], { cwd: repo, env }).out.trim();
    return { ...res, repo, state, done: () => { cleanup(world.root); cleanup(kit); cleanup(repo); } };
  };

  test('the repo question answered YES enables the repo', () => {
    const { code, said, repo, done } = repoQuestion('YES\n');
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    const file = path.join(repo, W, 'settings.json');
    assert.ok(fs.existsSync(file), `the repo now carries its yes, got: ${said}`);
    assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).enabled, true, 'enabled: true');
    done();
  });

  test('the repo question answered with Enter alone leaves the repo as it is', () => {
    const { code, said, repo, done } = repoQuestion('\n');
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(!fs.existsSync(path.join(repo, W)), 'nothing is written to the repo');
    assert.match(said, /repo: left as it is/, `and the skip line says so, got: ${said}`);
    done();
  });

  test('autoEnable on: a repo of the owner\'s is set up with no repo question, another person\'s is asked about as ever', () => {
    const QUESTION = /Add .+ to the issue workflow\?/;
    const machine = { autoEnable: true };
    const his = repoQuestion('', { machine });
    assert.strictEqual(his.code, 0, `exit 0, got: ${his.said}`);
    assert.doesNotMatch(his.said, QUESTION, `nothing is asked about his repo, got: ${his.said}`);
    assert.strictEqual(his.state(), 'enabled', `his repo ends enabled, got: ${his.said}`);
    his.done();
    const theirs = repoQuestion('\n', { machine, origin: BOB, knows: BOBS });
    assert.match(theirs.said, QUESTION, `another person's repo gets the question, got: ${theirs.said}`);
    assert.strictEqual(theirs.state(), 'undecided', 'and Enter leaves it as it was');
    theirs.done();
  });

  test('a second setup reports nothing to do', () => {
    const world = mkWorld({ pluginInstalled: true, binOnPath: true });
    const { kit, script } = mkSetupKit();
    fs.mkdirSync(world.claudeHome, { recursive: true });
    const repo = mkRepo({ optIn: true });
    const env = withNode(world);
    runCli(world, ['setup'], { cwd: repo, script, env });
    const { code, said } = runCli(world, ['setup'], { cwd: repo, script, env });
    assert.strictEqual(code, 0, 'exit 0');
    // `setup` has no quiet variant, so the verbs are the signal here: quiet is
    // off and an action and a skip are the same shape of line.
    assert.doesNotMatch(said, ACTED, `an already-set-up machine acts on nothing, got: ${said}`);
    cleanup(world.root); cleanup(kit); cleanup(repo);
  });

  test('setup offers the home repo, and a non-interactive run names workkit setup --home', () => {
    // The gh shim says who you are, so the home step reaches its question and,
    // with no terminal to put it to, hands over the command that answers it.
    // What this proves is the offer: the wizard reaches the home steps and
    // creates nothing without a terminal (workflow/home.js's suites have the rest).
    const world = mkWorld({ login: 'owner' });
    const { kit, script } = mkSetupKit();
    const { code, said: out } = runCli(world, ['setup'], { script });
    assert.strictEqual(code, 0, 'exit 0');
    assert.match(out, /home:[^\n]*`workkit setup --home`/, `the home line names workkit setup --home, got: ${out}`);
    assert.ok(!fs.existsSync(path.join(world.workflowHome, '.git')), 'and nothing was converted without an answer');
    cleanup(world.root); cleanup(kit);
  });

  test('setup --home runs the home step alone, and a gh with no login is exit 1', () => {
    // The gh shim answers `auth status` only, so the forced step has no login.
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const { code, said: out } = runCli(world, ['setup', '--home'], { script });
    assert.strictEqual(code, 1, `exit 1, got: ${out}`);
    assert.ok(out.includes('🏠 workkit setup --home: the home repo'), `the title line, got: ${out}`);
    assert.match(out, /^\s*\S+ home:/m, `the home line, got: ${out}`);
    for (const step of ['plugin', 'gh', 'tower', 'site', 'repo']) {
      assert.doesNotMatch(out, new RegExp(`^\\s*\\S+ ${step}:`, 'm'), `no ${step}: line, nothing else of setup ran, got: ${out}`);
    }
    cleanup(world.root); cleanup(kit);
  });

  test('setup --home on a kit without home.js names it and is exit 1', () => {
    const world = mkWorld();
    const { kit, script } = mkPartialKit();
    const { code, said: out } = runCli(world, ['setup', '--home'], { script });
    assert.strictEqual(code, 1, `exit 1, got: ${out}`);
    const line = `  ⚠ home: home.js is missing at ${gitPath(path.join(kit, 'workflow', 'home.js'))}; the kit is incomplete`;
    assert.ok(out.split('\n').includes(line), `it names the missing program, got: ${out}`);
    cleanup(world.root); cleanup(kit);
  });
});

describe('workkit setup: the site question', () => {
  test('an unanswered switch is left unanswered where nobody can answer it', () => {
    // Non-interactive is the piped run: the question waits for a terminal
    // rather than being decided by silence, so a later `workkit setup` asks.
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const file = seedSettings(world, { repo: 'owner/workkit', publish: null, url: null });
    const before = fs.readFileSync(file, 'utf8');
    const { code, out } = runCli(world, ['setup'], { script });
    assert.strictEqual(code, 0, 'exit 0');
    assert.match(out, /site: nobody has been asked/, `it says the question is still open, got: ${out}`);
    assert.match(out, /site: nobody has been asked[^\n]*`site\.publish`[^\n]*until then nothing is published/, `and it names site.publish as the answer without a terminal, nothing published until then, got: ${out}`);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), before, 'nothing was written on the machine’s behalf');
    cleanup(world.root); cleanup(kit);
  });

  test('an answered switch is never asked again, either way', () => {
    for (const [answer, said] of [[true, 'publishing is on'], [false, 'publishing is off']]) {
      const world = mkWorld();
      const { kit, script } = mkSetupKit();
      const file = seedSettings(world, { repo: 'owner/workkit', publish: answer, url: null });
      const before = fs.readFileSync(file, 'utf8');
      const { out } = runCli(world, ['setup'], { script });
      assert.ok(out.includes(`site: ${said}`), `${answer} reads back as the answer it is, got: ${out}`);
      assert.doesNotMatch(out, /nobody has been asked/, 'and the question is not put again');
      assert.strictEqual(fs.readFileSync(file, 'utf8'), before, 'the file is left exactly as the owner has it');
      cleanup(world.root); cleanup(kit);
    }
  });

  test('no home repo, no question: there would be nowhere to publish from', () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    seedSettings(world, { repo: null, publish: null, url: null });
    const { out } = runCli(world, ['setup'], { script });
    assert.match(out, /site: no home repo yet/, `it names why it did not ask, got: ${out}`);
    assert.doesNotMatch(out, /nobody has been asked/, 'and does not hold the question open against nothing');
    cleanup(world.root); cleanup(kit);
  });

  test('a settings file that does not parse is reported, never written over', () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const file = seedSettings(world, { repo: 'owner/workkit', publish: null, url: null });
    fs.writeFileSync(file, '{ "site": {\n');
    const { code, said } = runCli(world, ['setup'], { script });
    assert.strictEqual(code, 0, 'a broken file is not a crash');
    assert.match(said, /site: .*settings\.json is not valid JSON: \S/, `it says what is wrong, got: ${said}`);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), '{ "site": {\n', 'and the owner’s file is untouched');
    cleanup(world.root); cleanup(kit);
  });

  // One step of the site question, called in a node of its own.
  const siteStep = (world, fn, { args = [], terminal = false, input = '', env = {} } = {}) => inNode(world, {
    file: 'workkit/site.js', fn, args, kit: terminal ? { interactive: true } : {}, input, env,
  });

  test('the answer is recorded in the site options, and nothing else is', () => {
    // The write path the prompt calls, exercised directly: a terminal is the
    // one thing a test harness has no way to hand it.
    const world = mkWorld();
    const file = seedSettings(world, { repo: 'owner/workkit', publish: null, url: 'tower.example.com' });

    const yes = siteStep(world, 'setSitePublish', { args: ['true'] });
    assert.strictEqual(yes.code, 0, `exit 0, got: ${yes.err}`);
    let site = JSON.parse(fs.readFileSync(file, 'utf8')).site;
    assert.strictEqual(site.publish, true, 'the yes is on disk');
    assert.strictEqual(site.repo, 'owner/workkit', 'the home repo is still there');
    assert.strictEqual(site.url, 'tower.example.com', 'and the custom domain');
    assert.match(yes.out, /site: publishing is on/, `and it says what it did, got: ${yes.out}`);

    const no = siteStep(world, 'setSitePublish', { args: ['false'] });
    site = JSON.parse(fs.readFileSync(file, 'utf8')).site;
    assert.strictEqual(site.publish, false, 'a no is an answer too: false, not a missing key');
    assert.match(no.out, /site: publishing stays off/, `and it says so, got: ${no.out}`);
    cleanup(world.root);
  });

  test('the write takes the state mutex, and gives it back', () => {
    // The same whole-file read-modify-write every other writer of this file
    // does, so it takes the one lock they all take (stateLockPath, workflow/lib/lock.js).
    const world = mkWorld();
    const file = seedSettings(world, { repo: 'owner/workkit', publish: null, url: null });
    const lock = path.join(world.workflowHome, '.state.lock');
    // The holder is this suite's own process, so the lock names a holder that still runs.
    const tag = tagOf(process.pid);
    handLock(lock, { claim: claimNaming(tag), [`id.${tag}`]: '' });
    const held = siteStep(world, 'setSitePublish', { args: ['true'], env: { WORKKIT_LOCK_TIMEOUT: '500' } });
    // Held by someone else: the write still happens (the engine never stops a
    // run on a lock), and the holder's lock is not removed by this one.
    assert.strictEqual(held.code, 0, 'exit 0');
    assert.ok(fs.existsSync(lock), 'the lock is left to whoever took it');
    assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).site.publish, true, 'and the answer landed');

    fs.rmSync(lock, { recursive: true });
    siteStep(world, 'setSitePublish', { args: ['false'] });
    assert.ok(!fs.existsSync(lock), 'a run that took the lock drops it again');
    cleanup(world.root);
  });

  test('a fresh yes is asked for the custom domain, and what is typed is written', () => {
    // The terminal check is the one thing a piped test cannot satisfy, so the
    // question step is called with the kit at a terminal and the answers
    // arriving on stdin: everything else is the real function.
    const world = mkWorld();
    const file = seedSettings(world, { repo: 'owner/workkit', publish: null, url: null });
    const lock = path.join(world.workflowHome, '.state.lock');

    const { code, out } = siteStep(world, 'offerSitePublish', { terminal: true, input: 'y\ntower.example.com\n' });
    assert.strictEqual(code, 0, `exit 0, got: ${out}`);
    assert.match(out, /Custom domain for the site\? \[enter for none\]/, `the follow-up is put, got: ${out}`);
    const site = JSON.parse(fs.readFileSync(file, 'utf8')).site;
    assert.strictEqual(site.publish, true, 'the yes landed');
    assert.strictEqual(site.url, 'tower.example.com', 'and the domain beside it');
    assert.strictEqual(site.repo, 'owner/workkit', 'the rest of the site options are untouched');
    assert.ok(!fs.existsSync(lock), 'the domain write gave the state mutex back');
    cleanup(world.root);
  });

  test('a file with a severed tail is named and left alone, never asked over', () => {
    // A tail that does not parse makes the whole file unreadable, so the run
    // says so, asks nothing and writes nothing over the owner's file.
    const world = mkWorld();
    const file = seedSettings(world, { repo: 'owner/workkit', publish: null, url: null });
    fs.appendFileSync(file, '{\n');
    const before = fs.readFileSync(file, 'utf8');
    const { said } = siteStep(world, 'offerSitePublish', { terminal: true, input: 'y\ntower.example.com\n' });
    assert.doesNotMatch(said, /Publish the dashboard|Custom domain/, `no question is put, got: ${said}`);
    assert.ok(said.split('\n').some((l) => /settings\.json is not valid JSON: \S/.test(l)), `a warning names the file and the fault, got: ${said}`);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), before, 'the file is untouched');
    cleanup(world.root);
  });

  test('case 36: a machine settings file that holds null is no broken one: the site step says nothing against it', () => {
    const world = mkWorld();
    const file = seedSettings(world, { repo: 'owner/workkit', publish: null, url: null });
    fs.writeFileSync(file, 'null\n');
    const { code, said } = siteStep(world, 'offerSitePublish', { terminal: true, input: '\n\n' });
    assert.strictEqual(code, 0, `the step ends well, got: ${said}`);
    assert.doesNotMatch(said, /not valid JSON|not a JSON object|does not parse|cannot be/, `no fault named, got: ${said}`);
    cleanup(world.root);
  });

  test('an empty domain answer leaves the plain github.io address', () => {
    // Nothing written means `site.url` stays null, and the publish writes no
    // CNAME: enter is an answer.
    const world = mkWorld();
    const file = seedSettings(world, { repo: 'owner/workkit', publish: null, url: null });
    const { out } = siteStep(world, 'offerSitePublish', { terminal: true, input: 'y\n\n' });
    const site = JSON.parse(fs.readFileSync(file, 'utf8')).site;
    assert.match(out, /Custom domain for the site\? \[enter for none\]/, `the follow-up was put, got: ${out}`);
    assert.strictEqual(site.publish, true, 'the yes is still recorded');
    assert.strictEqual(site.url, null, 'and no domain is invented');
    assert.match(out, /publishing is on/, `the publish answer still speaks, got: ${out}`);
    cleanup(world.root);
  });

  test('a no is never asked about a domain', () => {
    const world = mkWorld();
    const file = seedSettings(world, { repo: 'owner/workkit', publish: null, url: null });
    const { code, out } = siteStep(world, 'offerSitePublish', { terminal: true, input: 'n\ntyped.example.com\n' });
    assert.strictEqual(code, 0, `exit 0, got: ${out}`);
    assert.match(out, /site: publishing stays off/, `the no is answered, got: ${out}`);
    assert.doesNotMatch(out, /Custom domain/, `no follow-up on the no leg, got: ${out}`);
    assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).site.url, null, 'and nothing was read into the file');
    cleanup(world.root);
  });

  test('an empty answer or a closed stdin records the publish switch as false', () => {
    for (const [label, input] of [['an empty answer', '\n'], ['a closed stdin', '']]) {
      const world = mkWorld();
      const file = seedSettings(world, { repo: 'owner/workkit', publish: null, url: null });
      const { code, said } = siteStep(world, 'offerSitePublish', { terminal: true, input });
      assert.strictEqual(code, 0, `${label}: exit 0, got: ${said}`);
      assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).site.publish, false, `${label} is a no on disk: false, not null`);
      cleanup(world.root);
    }
  });

  test('an already-answered machine is asked about the domain no more than about the switch', () => {
    // The domain question rides the fresh yes only: a machine that said yes
    // last week changes its domain by hand edit, as it does today.
    const world = mkWorld();
    const file = seedSettings(world, { repo: 'owner/workkit', publish: true, url: null });
    const before = fs.readFileSync(file, 'utf8');
    const { code, out } = siteStep(world, 'offerSitePublish', { terminal: true, input: 'sneaky.example.com\n' });
    assert.strictEqual(code, 0, `exit 0, got: ${out}`);
    assert.match(out, /site: publishing is on; edit `site\.publish`/, `the answer is read back, got: ${out}`);
    assert.doesNotMatch(out, /Custom domain/, `no question, got: ${out}`);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), before, 'and the owner’s file is exactly as it was');
    cleanup(world.root);
  });
});

describe('workkit setup: the site publish', () => {
  test('the switch ending on publishes before setup exits', () => {
    // Already true is an answer, and a piped run is not a reason to hold the
    // site back: the publish is not a question. The engine's own
    // script names why it stopped, which is how the call is seen from here.
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    seedSettings(world, { repo: 'owner/workkit', publish: true, url: null });
    const { code, out } = runCli(world, ['setup'], { script });
    assert.strictEqual(code, 0, 'exit 0');
    assert.match(out, /publish: nothing is cloned at/, `publish.js ran and named its own skip, got: ${out}`);
    cleanup(world.root); cleanup(kit);
  });

  test('an off or unanswered switch adds no publish at all', () => {
    for (const [publish, siteLine] of [[false, 'site: publishing is off'], [null, 'site: nobody has been asked']]) {
      const world = mkWorld();
      const { kit, script } = mkSetupKit();
      seedSettings(world, { repo: 'owner/workkit', publish, url: null });
      const { code, out } = runCli(world, ['setup'], { script });
      assert.strictEqual(code, 0, `${publish}: exit 0, got: ${out}`);
      assert.ok(out.includes(siteLine), `${publish}: the site step speaks, got: ${out}`);
      assert.doesNotMatch(out, /^.*publish: /m, `${publish} publishes nothing, got: ${out}`);
      cleanup(world.root); cleanup(kit);
    }
  });
});

// The road a Mac and a Windows machine share, read from the installer's
// `--check` alone: the system handed to the schedule step, the installer a stand-in.
describe('workkit setup: the schedule on each system', () => {
  const installCron = (world, sched, platform) => inNode(world, {
    engine: path.join(sched.kit, 'workflow'), file: 'workkit/schedule.js', fn: 'installCron', kit: { platform },
  });

  for (const [system, platform] of [['a Mac', 'darwin'], ['Windows', 'win32']]) {
    test(`${system}: a job not installed or out of date is installed, a current one is left`, () => {
      const world = mkWorld();
      const sched = mkScheduleKit(`${LABEL} → not installed`);
      const fresh = installCron(world, sched, platform);
      assert.strictEqual(fresh.code, 0, `exit 0, got: ${fresh.said}`);
      assert.strictEqual(sched.installs().length, 1, `not installed: one install run: ${fmtCalls(sched.runs())}`);
      assert.ok(fresh.said.includes(`schedule: ${LABEL} → installed (9:00 AM daily)`), `and its line, got: ${fresh.said}`);

      sched.check(`${LABEL} → out of date for this kit`);
      installCron(world, sched, platform);
      assert.strictEqual(sched.installs().length, 2, `out of date: a second install run: ${fmtCalls(sched.runs())}`);

      sched.check('');
      const current = installCron(world, sched, platform);
      assert.strictEqual(sched.installs().length, 2, `current: no install run: ${fmtCalls(sched.runs())}`);
      assert.ok(current.said.includes(`schedule: ${LABEL} is installed and current`), `it says so, got: ${current.said}`);
      cleanup(world.root); cleanup(sched.kit);
    });
  }

  for (const [system, platform] of [['a Mac', 'darwin'], ['Windows', 'win32']]) {
    test(`${system}: setup itself runs the schedule step, installing a job not installed`, () => {
      const world = mkWorld();
      const sched = mkScheduleKit(`${LABEL} → not installed`);
      const res = inNode(world, {
        engine: path.join(sched.kit, 'workflow'), file: 'workkit/setup.js', fn: 'setup', kit: { platform },
      });
      assert.strictEqual(res.code, 0, `exit 0, got: ${res.said}`);
      assert.strictEqual(sched.installs().length, 1, `one install run: ${fmtCalls(sched.runs())}`);
      const line = '  ✓ schedule: com.workkit.claude-daily → installed (9:00 AM daily)';
      assert.ok(res.said.split('\n').includes(line), `setup's schedule line, got: ${res.said}`);
      cleanup(world.root); cleanup(sched.kit);
    });
  }

  test('any other system: the skip line, and the installer never runs', () => {
    const world = mkWorld();
    const sched = mkScheduleKit(`${LABEL} → not installed`);
    const { code, said } = installCron(world, sched, 'linux');
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(said.includes('schedule: the 9am job runs on macOS and Windows; it is not available here'), `the skip line, got: ${said}`);
    assert.deepStrictEqual(sched.runs(), [], `no installer run at all: ${fmtCalls(sched.runs())}`);
    cleanup(world.root); cleanup(sched.kit);
  });

  test('no temp folder for the installer\'s output: one warning, exit 0, and the install never runs', () => {
    const world = mkWorld();
    const sched = mkScheduleKit(`${LABEL} → not installed`);
    const gone = path.join(world.root, 'no-tmp');
    const { code, said } = inNode(world, {
      engine: path.join(sched.kit, 'workflow'), file: 'workkit/schedule.js', fn: 'installCron', kit: { platform: 'darwin' }, env: nodeTempEnv(gone),
    });
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    const installer = gitPath(path.join(sched.kit, 'jobs', 'install.js'));
    assert.strictEqual(said.trim(), `⚠ schedule: no temp folder for the installer's output, so the install did not run; run \`node ${installer}\` by hand`, 'the one warning');
    assert.deepStrictEqual(sched.installs(), [], `no install run: ${fmtCalls(sched.runs())}`);
    cleanup(world.root); cleanup(sched.kit);
  });
});

describe('workkit setup: the git hooks line for this repo', () => {
  // `setup` from an enabled repo, node and a scratch npmrc on the world's PATH,
  // and the repo's core.hooksPath after it, '' when unset.
  const setupIn = (prepare) => {
    const world = mkWorld({ pluginInstalled: true });
    const { kit, script } = mkSetupKit();
    const repo = mkRepo({ optIn: true });
    prepare(repo);
    const res = runCli(world, ['setup'], { cwd: repo, script, env: withNode(world) });
    const set = spawnSync('git', ['config', '--local', 'core.hooksPath'], { cwd: repo, encoding: 'utf8' }).stdout.trim();
    const lines = (text) => text.split('\n');
    return { ...res, set, kit, outLines: lines(res.out), errLines: lines(res.err), done: () => { cleanup(world.root); cleanup(kit); cleanup(repo); } };
  };

  test('hooks not set: setup sets the kit\'s, and its set and installed lines name the path on stdout at its indent', () => {
    const run = setupIn(() => {});
    assert.strictEqual(run.set !== '' && fs.realpathSync(run.set), fs.realpathSync(path.join(run.kit, 'workflow', 'githooks')), `core.hooksPath is the kit's githooks, got: ${run.set}`);
    assert.strictEqual(run.outLines.includes(`  ✓ git hooks: set core.hooksPath → ${run.set}`), true, `the set line, got: ${run.out}`);
    assert.strictEqual(run.outLines.includes(`  ✓ git hooks: installed (${run.set})`), true, `the installed line names it, got: ${run.out}`);
    run.done();
  });

  test('hooks that cannot be set: the warning naming workkit setup, on stderr at its indent', () => {
    // git refuses every config write while another writer's lock file stands.
    const run = setupIn((repo) => fs.writeFileSync(path.join(repo, '.git', 'config.lock'), ''));
    assert.strictEqual(run.set, '', 'nothing was set');
    assert.strictEqual(run.errLines.includes('  ⚠ git hooks: not installed; run `workkit setup`'), true, `the warning, got: ${run.err}`);
    run.done();
  });
});

describe('workkit setup: npm script-shell', () => {
  const npmrcShell = (npmrc) => (fs.existsSync(npmrc)
    ? (fs.readFileSync(npmrc, 'utf8').match(/^script-shell=(.*)$/m) || [])[1] : undefined);
  const HAS_NPM = Boolean(which('npm', NODE_DIR));
  // On Windows the step builds the script shell first, so a case there needs
  // the machine's compiler.
  const NO_CSC = IS_WINDOWS && !fs.existsSync(WINDOWS_CSC)
    ? `no C# compiler at ${WINDOWS_CSC}, so the script shell cannot be built` : '';
  const skipNpm = () => NO_CSC || (!HAS_NPM && 'no npm beside this node');
  // What npm is pointed at: the wrapper through the engine address, or on
  // Windows the built executable in git's spelling.
  const wantShell = (world) => (IS_WINDOWS
    ? gitPath(path.join(world.workflowHome, 'script-shell.exe'))
    : `${shellPath(world.engineLink)}/script-shell.sh`);

  test('unset: set to the wrapper at the engine address, then current on a second run', { skip: skipNpm() }, () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const { npmrc, env } = withNpm(world);
    const want = wantShell(world);
    // A claude home lets setup lay the engine address the wrapper is named through.
    fs.mkdirSync(world.claudeHome, { recursive: true });
    const first = runCli(world, ['setup'], { env, script });
    assert.strictEqual(first.code, 0, `exit 0, got: ${first.said}`);
    assert.strictEqual(npmrcShell(npmrc), want, 'the user npmrc names the wrapper through the engine address');
    assert.ok(first.said.includes(`npm: script-shell set to ${want}`), `it says what it did, got: ${first.said}`);
    const second = runCli(world, ['setup'], { env, script });
    assert.ok(second.said.includes('npm: script-shell is current'), `a second run is a skip, got: ${second.said}`);
    assert.ok(!second.said.includes('script-shell set to'), 'and sets nothing');
    const doctor = runCli(world, ['doctor'], { env, script });
    assert.match(doctor.out, /^ *✓ npm: script-shell is current$/m, `doctor reports it at the ok level, got: ${doctor.said}`);
    assert.match(second.out, /^ *· npm: script-shell is current$/m, `setup keeps the skip level, got: ${second.said}`);
    cleanup(world.root); cleanup(kit);
  });

  test('another spelling of the same file reads as current, and is left as written', { skip: skipNpm() }, () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const { npmrc, env } = withNpm(world);
    const want = wantShell(world);
    // A claude home lets setup lay the engine address, so the wanted path names
    // a real file for the other spelling to reach.
    fs.mkdirSync(world.claudeHome, { recursive: true });
    const first = runCli(world, ['setup'], { env, script });
    assert.strictEqual(first.code, 0, `exit 0, got: ${first.said}`);
    // A directory link to the folder the wanted path names the file through: a
    // junction on Windows, a symlink elsewhere (where the type is ignored).
    const dir = IS_WINDOWS ? world.workflowHome : world.engineLink;
    const file = IS_WINDOWS ? 'script-shell.exe' : 'script-shell.sh';
    const link = path.join(world.root, 'other-spelling');
    fs.symlinkSync(dir, link, 'junction');
    assert.strictEqual(fs.realpathSync(path.join(link, file)), fs.realpathSync(path.join(dir, file)), 'both spellings reach one file');
    const other = IS_WINDOWS ? gitPath(path.join(link, file)) : `${shellPath(link)}/${file}`;
    assert.notStrictEqual(other, want, `the other spelling differs from the wanted one: ${other}`);
    fs.writeFileSync(npmrc, fs.readFileSync(npmrc, 'utf8').replace(/^script-shell=.*$/m, `script-shell=${other}`));
    assert.strictEqual(npmrcShell(npmrc), other, 'the npmrc names the file through the link');
    const second = runCli(world, ['setup'], { env, script });
    assert.strictEqual(second.code, 0, `exit 0, got: ${second.said}`);
    assert.match(second.out, /^ *· npm: script-shell is current$/m, `setup reads it as current at the skip level, got: ${second.said}`);
    assert.ok(!second.out.includes('set by someone else'), `no warning on stdout, got: ${second.out}`);
    assert.ok(!second.err.includes('set by someone else'), `no warning on stderr, got: ${second.err}`);
    assert.ok(!second.said.includes('npm config set script-shell'), `nor the command that changes it, got: ${second.said}`);
    assert.strictEqual(npmrcShell(npmrc), other, 'the value is left as written');
    const doctor = runCli(world, ['doctor'], { env, script });
    assert.match(doctor.out, /^ *✓ npm: script-shell is current$/m, `doctor reports it at the ok level, got: ${doctor.said}`);
    cleanup(world.root); cleanup(kit);
  });

  test('a foreign value is warned about, named, and left', { skip: skipNpm() }, () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const { npmrc, env } = withNpm(world);
    fs.mkdirSync(world.claudeHome, { recursive: true });
    // A file that exists, so the warning is for another file, not a missing one.
    const foreign = path.join(world.root, 'other-shell');
    fs.writeFileSync(foreign, '');
    const value = IS_WINDOWS ? gitPath(foreign) : shellPath(foreign);
    fs.writeFileSync(npmrc, `script-shell=${value}\n`);
    const { code, err } = runCli(world, ['setup'], { env, script });
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(err.includes(`npm: script-shell is ${value}`), `a warning naming what is there, got: ${err}`);
    assert.ok(err.includes('npm config set script-shell'), `and the command that changes it, got: ${err}`);
    assert.strictEqual(npmrcShell(npmrc), value, 'the value is left as it is');
    cleanup(world.root); cleanup(kit);
  });

  test("a link to the kit's shell file itself, in another folder, is someone else's value", { skip: skipNpm() }, () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const { npmrc, env } = withNpm(world);
    // A claude home lets setup lay the engine address, so the shell file is real.
    fs.mkdirSync(world.claudeHome, { recursive: true });
    const first = runCli(world, ['setup'], { env, script });
    assert.strictEqual(first.code, 0, `exit 0, got: ${first.said}`);
    // A hard link on Windows, where a file symlink may need a privilege.
    const shell = IS_WINDOWS ? path.join(world.workflowHome, 'script-shell.exe') : path.join(world.engineLink, 'script-shell.sh');
    const elsewhere = path.join(world.root, 'elsewhere');
    fs.mkdirSync(elsewhere);
    const link = path.join(elsewhere, path.basename(shell));
    if (IS_WINDOWS) fs.linkSync(shell, link); else fs.symlinkSync(shell, link);
    const value = IS_WINDOWS ? gitPath(link) : shellPath(link);
    fs.writeFileSync(npmrc, fs.readFileSync(npmrc, 'utf8').replace(/^script-shell=.*$/m, `script-shell=${value}`));
    assert.strictEqual(npmrcShell(npmrc), value, 'the npmrc names the link');
    const second = runCli(world, ['setup'], { env, script });
    assert.strictEqual(second.code, 0, `exit 0, got: ${second.said}`);
    assert.ok(second.err.includes('set by someone else'), `the warning, got: ${second.said}`);
    assert.ok(second.err.includes(`npm: script-shell is ${value}`), `naming the value, got: ${second.err}`);
    assert.ok(!second.said.includes('npm: script-shell is current'), `never read as current, got: ${second.said}`);
    assert.strictEqual(npmrcShell(npmrc), value, 'the value is left as written');
    cleanup(world.root); cleanup(kit);
  });

  test('no engine link: script-shell stays unset, and the skip names the missing link', { skip: skipNpm() }, () => {
    // No claude home, so setup lays no engine address and the wrapper it would
    // name (the Windows executable hands every call to it too) does not exist.
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const { npmrc, env } = withNpm(world);
    const { code, said, out } = runCli(world, ['setup'], { env, script });
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(!fs.existsSync(world.engineLink), `the precondition: no engine link at ${world.engineLink}`);
    assert.strictEqual(npmrcShell(npmrc), undefined, 'npm is never pointed at a wrapper that is not there');
    assert.ok(!said.includes('script-shell set to'), `and setup never says it was, got: ${said}`);
    assert.match(out, /^ *· npm:[^\n]*engine link[^\n]*missing/m, `a skip line naming the missing engine link, got: ${said}`);
    cleanup(world.root); cleanup(kit);
  });

  test('no npm on PATH: a named skip', { skip: NO_CSC || false }, () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const { code, said } = runCli(world, ['setup'], { script });
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(said.includes('npm: not on this machine'), `it names the skip, got: ${said}`);
    cleanup(world.root); cleanup(kit);
  });

  // The step called in a node of its own off Windows, a stand-in npm first on
  // PATH running `source` for `npm config get script-shell`.
  const withStubNpm = (world, source) => {
    const dir = path.join(world.root, 'npm-bin');
    fs.mkdirSync(dir, { recursive: true });
    stubToolJs(dir, 'npm', source);
    return inNode(world, {
      file: 'workkit/npm-shell.js', fn: 'scriptShell', kit: { platform: 'linux' }, env: { PATH: joinPath(dir, world.env.PATH) },
    });
  };

  test("an npm whose value ends in a carriage return and a newline: the value alone, read as the kit's", () => {
    const world = mkWorld();
    // The value as the kit sets it: its engine link in the native spelling.
    const want = `${gitPath(world.engineLink)}/script-shell.sh`;
    const { code, said } = withStubNpm(world, `process.stdout.write(${JSON.stringify(`${want}\r\n`)});`);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(said.includes('npm: script-shell is current'), `the value is the wanted one, got: ${JSON.stringify(said)}`);
    assert.ok(!said.includes('set by someone else'), `never someone else's, got: ${JSON.stringify(said)}`);
    cleanup(world.root);
  });

  test('an npm whose read fails: its warning, and nothing set or read as current', () => {
    const world = mkWorld();
    const { code, err, said } = withStubNpm(world, 'process.exit(1);');
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(err.includes('npm: `npm config get script-shell` failed; run it to see why'), `the warning, got: ${said}`);
    assert.ok(!said.includes('script-shell is current') && !said.includes('script-shell set to') && !said.includes('engine link'), `nothing else about script-shell, got: ${said}`);
    cleanup(world.root);
  });

  // The Windows branch driven from any machine: the kit handed to the step names
  // the system and a SYSTEMROOT holding a stand-in compiler that writes its -out:
  // file, read in either slash, or with no `output` ends well and writes none. The node keeps its
  // real SystemRoot: a Windows Node started with another aborts before the step runs.
  const NEW_PROGRAM = 'the new program';
  const winWorld = (world, { compiler = true, output = true } = {}) => {
    const { npmrc, env } = withNpm(world);
    // The engine address the built executable hands every call through.
    fs.mkdirSync(world.claudeHome, { recursive: true });
    fs.symlinkSync(WORKFLOW_DIR, world.engineLink, 'junction');
    const systemRoot = path.join(world.root, 'windows');
    const cscDir = path.join(systemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
    fs.mkdirSync(cscDir, { recursive: true });
    const cscLog = path.join(world.root, 'csc-argv.log');
    if (compiler) {
      stubToolJs(cscDir, 'csc.exe', [
        recordArgvJs(JSON.stringify(cscLog)),
        'for (const a of process.argv.slice(2)) {',
        `  if (${output} && a.startsWith('-out:')) require('fs').writeFileSync(a.slice(5).replace(/\\\\/g, '/').replace(/^[A-Za-z]:/, ''), '${NEW_PROGRAM}');`,
        '}',
      ].join('\n'));
    }
    return {
      npmrc,
      cscCalls: () => readArgv(cscLog),
      call: { env, kit: { platform: 'win32', env: { SYSTEMROOT: systemRoot } } },
    };
  };
  const skipStubCompiler = () => (IS_WINDOWS && 'a stand-in compiler cannot be csc.exe on Windows, which starts only a real program by that name')
    || (!HAS_NPM && 'no npm beside this node');
  // The npm script-shell step, called in a node of its own as a Windows machine runs it.
  const scriptShell = (world, call, { args = [], quiet = false } = {}) => inNode(world, {
    file: 'workkit/npm-shell.js', fn: 'scriptShell', args, quiet, ...call,
  });

  /** What each program named for the script shell in the world's machine folder holds, by its name. */
  const programsIn = (world) => Object.fromEntries(fs.readdirSync(world.workflowHome).filter((name) => name.includes('script-shell'))
    .map((name) => [name, fs.readFileSync(path.join(world.workflowHome, name), 'utf8')]));

  /** An old program in the script shell's place, older than its source. */
  const plantOldExe = (world) => {
    const exe = path.join(world.workflowHome, 'script-shell.exe');
    fs.mkdirSync(world.workflowHome, { recursive: true });
    fs.writeFileSync(exe, 'the old program');
    const stale = fs.statSync(path.join(WORKFLOW_DIR, 'script-shell.cs')).mtimeMs / 1000 - 3600;
    fs.utimesSync(exe, stale, stale);
  };

  test("Windows: builds the script shell with the machine's compiler and points npm at it in git's spelling; a second run is current; one older than its source is replaced", { skip: skipStubCompiler() }, () => {
    const world = mkWorld();
    const { npmrc, cscCalls, call } = winWorld(world);
    const exe = path.join(world.workflowHome, 'script-shell.exe');
    const first = scriptShell(world, call);
    assert.strictEqual(first.code, 0, `exit 0, got: ${first.said}`);
    assert.deepStrictEqual(programsIn(world), { 'script-shell.exe': NEW_PROGRAM }, `the executable stands in the machine's own folder, got: ${first.said}`);
    const calls = cscCalls();
    assert.strictEqual(calls.length, 1, `the compiler ran once: ${fmtCalls(calls)}`);
    assert.ok(calls[0].includes('-target:exe'), `as a console program: ${fmtCalls(calls)}`);
    assert.ok(calls[0].includes(`-out:${windowsForm(path.join(world.workflowHome, 'new-script-shell.exe'))}`), `beside the executable, never over one that may be running, in its Windows form: ${fmtCalls(calls)}`);
    assert.strictEqual(calls[0][calls[0].length - 1], windowsForm(path.join(fs.realpathSync(WORKFLOW_DIR), 'script-shell.cs')), `from the kit's source, in its Windows form: ${fmtCalls(calls)}`);
    assert.strictEqual(npmrcShell(npmrc), gitPath(exe), "npm names the executable in git's spelling");
    assert.ok(first.said.includes('npm: built'), `it says what it built, got: ${first.said}`);
    const second = scriptShell(world, call);
    assert.ok(second.said.includes('npm: script-shell is current'), `a second run is current, got: ${second.said}`);
    assert.strictEqual(cscCalls().length, 1, 'and compiles nothing');
    plantOldExe(world);
    const third = scriptShell(world, call);
    assert.deepStrictEqual(programsIn(world), { 'script-shell.exe': NEW_PROGRAM }, `the new one took its place and the old one is gone, got: ${third.said}`);
    cleanup(world.root);
  });

  test('Windows: a new program that cannot take the place, since the compiler left none: the old one stands there again, and a warning names it', { skip: skipStubCompiler() }, () => {
    const world = mkWorld();
    const { cscCalls, call } = winWorld(world, { output: false });
    plantOldExe(world);
    const { err, said } = scriptShell(world, call);
    assert.strictEqual(cscCalls().length, 1, `the compiler ran, got: ${said}`);
    assert.deepStrictEqual(programsIn(world), { 'script-shell.exe': 'the old program' });
    assert.match(err, /script-shell\.exe/);
    cleanup(world.root);
  });

  test('Windows: --auto builds nothing and sets nothing', { skip: skipStubCompiler() }, () => {
    const world = mkWorld();
    const { npmrc, cscCalls, call } = winWorld(world);
    const { code, said } = scriptShell(world, call, { quiet: true });
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.strictEqual(cscCalls().length, 0, `the compiler never ran: ${fmtCalls(cscCalls())}`);
    assert.ok(!fs.existsSync(path.join(world.workflowHome, 'script-shell.exe')), 'no executable was built');
    assert.strictEqual(npmrcShell(npmrc), undefined, 'and no npmrc was written');
    assert.ok(!said.includes('npm:'), `and nothing is said about npm, got: ${said}`);
    cleanup(world.root);
  });

  test('Windows: doctor warns when the executable is older than its source', { skip: skipStubCompiler() }, () => {
    const world = mkWorld();
    const { call } = winWorld(world);
    const exe = path.join(world.workflowHome, 'script-shell.exe');
    const built = scriptShell(world, call);
    assert.ok(fs.existsSync(exe), `the human path built it, got: ${built.said}`);
    const stale = fs.statSync(path.join(WORKFLOW_DIR, 'script-shell.cs')).mtimeMs / 1000 - 3600;
    fs.utimesSync(exe, stale, stale);
    const { code, err } = scriptShell(world, call, { args: ['doctor'] });
    assert.strictEqual(code, 1, `doctor asks for attention, got: ${err}`);
    assert.ok(err.includes('is missing or older than script-shell.cs; run `workkit update`'), `naming the fix, got: ${err}`);
    cleanup(world.root);
  });

  test('Windows: no compiler is a named skip, and nothing is set', () => {
    const world = mkWorld();
    const { npmrc, call } = winWorld(world, { compiler: false });
    const { code, said } = scriptShell(world, call);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.match(said, /npm: no C# compiler at .*csc\.exe, so the Windows script shell cannot be built and script-shell stays unset/, `the skip names the compiler, got: ${said}`);
    assert.strictEqual(npmrcShell(npmrc), undefined, 'and no npmrc was written');
    cleanup(world.root);
  });

  test('Windows: doctor warns when the executable is missing', () => {
    const world = mkWorld();
    const { call } = winWorld(world, { compiler: false });
    const { code, err } = scriptShell(world, call, { args: ['doctor'] });
    assert.strictEqual(code, 1, `doctor asks for attention, got: ${err}`);
    assert.ok(err.includes('is missing or older than script-shell.cs; run `workkit update`'), `naming the fix, got: ${err}`);
    cleanup(world.root);
  });

  // The program itself, which only Windows builds and runs.
  const skipWithoutExe = () => (!IS_WINDOWS && 'only Windows builds and runs script-shell.exe') || NO_CSC || false;

  /** The program built into the world's machine folder by the machine's own compiler, by its path. */
  const builtExe = (world) => {
    const { code, said } = inNode(world, { file: 'workkit/npm-shell.js', fn: 'scriptShellExe' });
    assert.strictEqual(code, 0, `built or current, got: ${said}`);
    return path.join(world.workflowHome, 'script-shell.exe');
  };

  /** The program at `exe` once it says it holds the computer awake, its input left open. */
  const holding = async (t, exe) => {
    const program = start(exe, ['--hold'], { stdin: 'open' });
    t.after(() => program.end('SIGKILL'));
    await t.waitFor(() => assert.strictEqual(program.stdout().trim(), 'held', `stderr: ${program.stderr()}`), { timeout: SPAWN_TIMEOUT });
    return program;
  };

  /** Closes the program's input and waits for its end: its exit code. */
  const letGo = async (program) => {
    program.child.stdin.end();
    const { status } = await program.done;
    return status;
  };

  test('case 34: Windows: script-shell.exe --hold prints held, and ends 0 when its input closes, not before', { skip: skipWithoutExe() }, async (t) => {
    const program = await holding(t, builtExe(mkWorld()));
    await assert.rejects(t.waitFor(() => assert.ok(ended(program.child)), { interval: 10, timeout: 300 }), waitTimedOut, 'it holds while its input is open');
    assert.strictEqual(await letGo(program), 0);
  });

  test('case 35: Windows: a running script-shell.exe --hold older than its source: the new one is built, and the running one goes on', { skip: skipWithoutExe() }, async (t) => {
    const world = mkWorld();
    const exe = builtExe(world);
    const old = fs.statSync(path.join(WORKFLOW_DIR, 'script-shell.cs')).mtimeMs / 1000 - 3600;
    fs.utimesSync(exe, old, old);
    const running = await holding(t, exe);
    builtExe(world);
    assert.ok(fs.statSync(exe).mtimeMs / 1000 > old, 'a new one stands in its place');
    const next = await holding(t, exe);
    assert.strictEqual(ended(running.child), false, 'the running one goes on');
    assert.deepStrictEqual([await letGo(running), await letGo(next)], [0, 0]);
  });
});
