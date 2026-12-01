// Tests for workflow/workkit.js: `setup`, its site question, its site publish,
// and the schedule on each system.
// The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const {
  describe, test, expect, WORKKIT_DIR: W,
} = require('../../lib/harness');
const {
  IS_WINDOWS, NODE_DIR, WINDOWS_CSC, shellPath, gitPath, which, joinPath, stubToolJs, spawnSync, nodeTempEnv,
} = require('../../lib/platform');
const {
  isCall, fmtCalls, recordArgvJs, readArgv,
} = require('../../lib/argv-log');
const { handLock, claimNaming, tagOf } = require('../../lib/supervise');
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
    expect(code, `exit 0: stderr: ${out}`).toBe(0);
    const calls = world.claudeCalls();
    expect(calls.some((c) => isCall(c, 'plugin', 'marketplace', 'add', kit)), `the marketplace is the checkout setup ran from: ${fmtCalls(calls)}`).toBeTruthy();
    expect(calls.some((c) => isCall(c, 'plugin', 'install', 'workkit@workkit')), `and the plugin is installed: ${fmtCalls(calls)}`).toBeTruthy();
    cleanup(world.root); cleanup(kit);
  });

  test('a machine that already has it is left alone', () => {
    const world = mkWorld({ pluginInstalled: true });
    const { kit, script } = mkSetupKit();
    const { out } = runCli(world, ['setup'], { script });
    const calls = world.claudeCalls();
    expect(!calls.some((c) => isCall(c, 'plugin', 'install')), `nothing is reinstalled: ${fmtCalls(calls)}`).toBeTruthy();
    expect(out.includes('is installed'), `and it says so, got: ${out}`).toBeTruthy();
    cleanup(world.root); cleanup(kit);
  });

  test('a machine with no claude CLI is a named skip, not a failure', () => {
    const world = mkWorld({ claude: false });
    const { kit, script } = mkSetupKit();
    const { code, out } = runCli(world, ['setup'], { script });
    expect(code, 'exit 0').toBe(0);
    expect(out.includes('claude CLI is not on this machine'), `it names the skip, got: ${out}`).toBeTruthy();
    expect(fs.existsSync(world.link), 'and everything else still happens').toBeTruthy();
    cleanup(world.root); cleanup(kit);
  });

  test('an unauthenticated gh is reported with the command that fixes it', () => {
    const world = mkWorld({ ghAuthed: false });
    const { kit, script } = mkSetupKit();
    const { out } = runCli(world, ['setup'], { script });
    expect(out.includes('gh auth login'), `it prints the fix, got: ${out}`).toBeTruthy();
    cleanup(world.root); cleanup(kit);
  });

  test('without a terminal it prints the enable command instead of asking', () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const repo = mkRepo();
    const { code, out } = runCli(world, ['setup'], { cwd: repo, script, env: withNode(world) });
    expect(code, 'it finishes rather than waiting for an answer').toBe(0);
    expect(out.includes('`workkit enable` joins it'), `and hands over the command, got: ${out}`).toBeTruthy();
    expect(!fs.existsSync(path.join(repo, W)), 'a repo that never answered is not written to').toBeTruthy();
    cleanup(world.root); cleanup(kit); cleanup(repo);
  });

  test('a repo already in the workflow is not offered again', () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const repo = mkRepo({ optIn: true });
    const { out } = runCli(world, ['setup'], { cwd: repo, script, env: withNode(world) });
    expect(out.includes('is in the workflow'), `it reports the state, got: ${out}`).toBeTruthy();
    expect(!out.includes('`workkit enable` joins it'), 'and asks nothing').toBeTruthy();
    cleanup(world.root); cleanup(kit); cleanup(repo);
  });

  // `setup` at a terminal from an undecided repo, the answers on stdin.
  // The world has no home repo and no login, so its node answers the repo's state
  // and the one question before the repo's is the sign-in's, declined so no device
  // flow starts; the answer given goes to the repo's.
  const repoQuestion = (input) => {
    const world = mkWorld();
    const { kit } = mkSetupKit();
    const repo = mkRepo();
    const res = inNode(world, {
      engine: path.join(kit, 'workflow'), file: 'workkit/setup.js', fn: 'setup', kit: { interactive: true }, cwd: repo, input: `n\n${input}`, env: withNode(world),
    });
    return { ...res, repo, done: () => { cleanup(world.root); cleanup(kit); cleanup(repo); } };
  };

  test('the repo question answered YES enables the repo', () => {
    const { code, said, repo, done } = repoQuestion('YES\n');
    expect(code, `exit 0, got: ${said}`).toBe(0);
    const file = path.join(repo, W, 'settings.json');
    expect(fs.existsSync(file), `the repo now carries its yes, got: ${said}`).toBeTruthy();
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).enabled, 'enabled: true').toBe(true);
    done();
  });

  test('the repo question answered with Enter alone leaves the repo as it is', () => {
    const { code, said, repo, done } = repoQuestion('\n');
    expect(code, `exit 0, got: ${said}`).toBe(0);
    expect(!fs.existsSync(path.join(repo, W)), 'nothing is written to the repo').toBeTruthy();
    expect(/repo: left as it is/.test(said), `and the skip line says so, got: ${said}`).toBeTruthy();
    done();
  });

  test('a second setup reports nothing to do', () => {
    const world = mkWorld({ pluginInstalled: true, binOnPath: true });
    const { kit, script } = mkSetupKit();
    fs.mkdirSync(world.claudeHome, { recursive: true });
    const repo = mkRepo({ optIn: true });
    const env = withNode(world);
    runCli(world, ['setup'], { cwd: repo, script, env });
    const { code, said } = runCli(world, ['setup'], { cwd: repo, script, env });
    expect(code, 'exit 0').toBe(0);
    // `setup` has no quiet variant, so the verbs are the signal here: quiet is
    // off and an action and a skip are the same shape of line.
    expect(!ACTED.test(said), `an already-set-up machine acts on nothing, got: ${said}`).toBeTruthy();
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
    expect(code, 'exit 0').toBe(0);
    expect(/home:[^\n]*`workkit setup --home`/.test(out), `the home line names workkit setup --home, got: ${out}`).toBeTruthy();
    expect(!fs.existsSync(path.join(world.workflowHome, '.git')), 'and nothing was converted without an answer').toBeTruthy();
    cleanup(world.root); cleanup(kit);
  });

  test('setup --home runs the home step alone, and a gh with no login is exit 1', () => {
    // The gh shim answers `auth status` only, so the forced step has no login.
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const { code, said: out } = runCli(world, ['setup', '--home'], { script });
    expect(code, `exit 1, got: ${out}`).toBe(1);
    expect(out.includes('🏠 workkit setup --home: the home repo'), `the title line, got: ${out}`).toBeTruthy();
    expect(/^\s*\S+ home:/m.test(out), `the home line, got: ${out}`).toBeTruthy();
    for (const step of ['plugin', 'gh', 'tower', 'site', 'repo']) {
      expect(!new RegExp(`^\\s*\\S+ ${step}:`, 'm').test(out), `no ${step}: line, nothing else of setup ran, got: ${out}`).toBeTruthy();
    }
    cleanup(world.root); cleanup(kit);
  });

  test('setup --home on a kit without home.js names it and is exit 1', () => {
    const world = mkWorld();
    const { kit, script } = mkPartialKit();
    const { code, said: out } = runCli(world, ['setup', '--home'], { script });
    expect(code, `exit 1, got: ${out}`).toBe(1);
    const line = `  ⚠ home: home.js is missing at ${gitPath(path.join(kit, 'workflow', 'home.js'))}; the kit is incomplete`;
    expect(out.split('\n').includes(line), `it names the missing program, got: ${out}`).toBeTruthy();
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
    expect(code, 'exit 0').toBe(0);
    expect(/site: nobody has been asked/.test(out), `it says the question is still open, got: ${out}`).toBeTruthy();
    expect(/site: nobody has been asked[^\n]*`site\.publish`[^\n]*until then nothing is published/.test(out),
      `and it names site.publish as the answer without a terminal, nothing published until then, got: ${out}`).toBeTruthy();
    expect(fs.readFileSync(file, 'utf8'), 'nothing was written on the machine’s behalf').toBe(before);
    cleanup(world.root); cleanup(kit);
  });

  test('an answered switch is never asked again, either way', () => {
    for (const [answer, said] of [[true, 'publishing is on'], [false, 'publishing is off']]) {
      const world = mkWorld();
      const { kit, script } = mkSetupKit();
      const file = seedSettings(world, { repo: 'owner/workkit', publish: answer, url: null });
      const before = fs.readFileSync(file, 'utf8');
      const { out } = runCli(world, ['setup'], { script });
      expect(out.includes(`site: ${said}`), `${answer} reads back as the answer it is, got: ${out}`).toBeTruthy();
      expect(!/nobody has been asked/.test(out), 'and the question is not put again').toBeTruthy();
      expect(fs.readFileSync(file, 'utf8'), 'the file is left exactly as the owner has it').toBe(before);
      cleanup(world.root); cleanup(kit);
    }
  });

  test('no home repo, no question: there would be nowhere to publish from', () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    seedSettings(world, { repo: null, publish: null, url: null });
    const { out } = runCli(world, ['setup'], { script });
    expect(/site: no home repo yet/.test(out), `it names why it did not ask, got: ${out}`).toBeTruthy();
    expect(!/nobody has been asked/.test(out), 'and does not hold the question open against nothing').toBeTruthy();
    cleanup(world.root); cleanup(kit);
  });

  test('a settings file that does not parse is reported, never written over', () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const file = seedSettings(world, { repo: 'owner/workkit', publish: null, url: null });
    fs.writeFileSync(file, '{ "version": 1, "site": {\n');
    const { code, said } = runCli(world, ['setup'], { script });
    expect(code, 'a broken file is not a crash').toBe(0);
    expect(/site: .*does not parse as JSON/.test(said), `it says what is wrong, got: ${said}`).toBeTruthy();
    expect(fs.readFileSync(file, 'utf8'), 'and the owner’s file is untouched').toBe('{ "version": 1, "site": {\n');
    cleanup(world.root); cleanup(kit);
  });

  // One step of the site question, called in a node of its own.
  const siteStep = (world, fn, { args = [], terminal = false, input = '' } = {}) => inNode(world, {
    file: 'workkit/site.js', fn, args, kit: terminal ? { interactive: true } : {}, input,
  });

  test('the answer is recorded in the site options, and nothing else is', () => {
    // The write path the prompt calls, exercised directly: a terminal is the
    // one thing a test harness has no way to hand it.
    const world = mkWorld();
    const file = seedSettings(world, { repo: 'owner/workkit', publish: null, url: 'tower.example.com' });

    const yes = siteStep(world, 'setSitePublish', { args: ['true'] });
    expect(yes.code, `exit 0, got: ${yes.err}`).toBe(0);
    let site = JSON.parse(fs.readFileSync(file, 'utf8')).site;
    expect(site.publish, 'the yes is on disk').toBe(true);
    expect(site.repo, 'the home repo is still there').toBe('owner/workkit');
    expect(site.url, 'and the custom domain').toBe('tower.example.com');
    expect(/site: publishing is on/.test(yes.out), `and it says what it did, got: ${yes.out}`).toBeTruthy();

    const no = siteStep(world, 'setSitePublish', { args: ['false'] });
    site = JSON.parse(fs.readFileSync(file, 'utf8')).site;
    expect(site.publish, 'a no is an answer too: false, not a missing key').toBe(false);
    expect(/site: publishing stays off/.test(no.out), `and it says so, got: ${no.out}`).toBeTruthy();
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
    const held = siteStep(world, 'setSitePublish', { args: ['true'] });
    // Held by someone else: the write still happens (the engine never stops a
    // run on a lock), and the holder's lock is not removed by this one.
    expect(held.code, 'exit 0').toBe(0);
    expect(fs.existsSync(lock), 'the lock is left to whoever took it').toBeTruthy();
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).site.publish, 'and the answer landed').toBe(true);

    fs.rmSync(lock, { recursive: true });
    siteStep(world, 'setSitePublish', { args: ['false'] });
    expect(!fs.existsSync(lock), 'a run that took the lock drops it again').toBeTruthy();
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
    expect(code, `exit 0, got: ${out}`).toBe(0);
    expect(/Custom domain for the site\? \[enter for none\]/.test(out), `the follow-up is put, got: ${out}`).toBeTruthy();
    const site = JSON.parse(fs.readFileSync(file, 'utf8')).site;
    expect(site.publish, 'the yes landed').toBe(true);
    expect(site.url, 'and the domain beside it').toBe('tower.example.com');
    expect(site.repo, 'the rest of the site options are untouched').toBe('owner/workkit');
    expect(!fs.existsSync(lock), 'the domain write gave the state mutex back').toBeTruthy();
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
    expect(!/Publish the dashboard|Custom domain/.test(said), `no question is put, got: ${said}`).toBeTruthy();
    expect(said.split('\n').some((l) => l.includes('settings.json') && l.includes('does not parse')), `a warning names the file, got: ${said}`).toBeTruthy();
    expect(fs.readFileSync(file, 'utf8'), 'the file is untouched').toBe(before);
    cleanup(world.root);
  });

  test('an empty domain answer leaves the plain github.io address', () => {
    // Nothing written means `site.url` stays null, and the publish writes no
    // CNAME: enter is an answer.
    const world = mkWorld();
    const file = seedSettings(world, { repo: 'owner/workkit', publish: null, url: null });
    const { out } = siteStep(world, 'offerSitePublish', { terminal: true, input: 'y\n\n' });
    const site = JSON.parse(fs.readFileSync(file, 'utf8')).site;
    expect(/Custom domain for the site\? \[enter for none\]/.test(out), `the follow-up was put, got: ${out}`).toBeTruthy();
    expect(site.publish, 'the yes is still recorded').toBe(true);
    expect(site.url, 'and no domain is invented').toBe(null);
    expect(/publishing is on/.test(out), `the publish answer still speaks, got: ${out}`).toBeTruthy();
    cleanup(world.root);
  });

  test('a no is never asked about a domain', () => {
    const world = mkWorld();
    const file = seedSettings(world, { repo: 'owner/workkit', publish: null, url: null });
    const { code, out } = siteStep(world, 'offerSitePublish', { terminal: true, input: 'n\ntyped.example.com\n' });
    expect(code, `exit 0, got: ${out}`).toBe(0);
    expect(/site: publishing stays off/.test(out), `the no is answered, got: ${out}`).toBeTruthy();
    expect(!/Custom domain/.test(out), `no follow-up on the no leg, got: ${out}`).toBeTruthy();
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).site.url, 'and nothing was read into the file').toBe(null);
    cleanup(world.root);
  });

  test('an empty answer or a closed stdin records the publish switch as false', () => {
    for (const [label, input] of [['an empty answer', '\n'], ['a closed stdin', '']]) {
      const world = mkWorld();
      const file = seedSettings(world, { repo: 'owner/workkit', publish: null, url: null });
      const { code, said } = siteStep(world, 'offerSitePublish', { terminal: true, input });
      expect(code, `${label}: exit 0, got: ${said}`).toBe(0);
      expect(JSON.parse(fs.readFileSync(file, 'utf8')).site.publish, `${label} is a no on disk: false, not null`).toBe(false);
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
    expect(code, `exit 0, got: ${out}`).toBe(0);
    expect(/site: publishing is on; edit `site\.publish`/.test(out), `the answer is read back, got: ${out}`).toBeTruthy();
    expect(!/Custom domain/.test(out), `no question, got: ${out}`).toBeTruthy();
    expect(fs.readFileSync(file, 'utf8'), 'and the owner’s file is exactly as it was').toBe(before);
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
    expect(code, 'exit 0').toBe(0);
    expect(/publish: nothing is cloned at/.test(out), `publish.js ran and named its own skip, got: ${out}`).toBeTruthy();
    cleanup(world.root); cleanup(kit);
  });

  test('an off or unanswered switch adds no publish at all', () => {
    for (const [publish, siteLine] of [[false, 'site: publishing is off'], [null, 'site: nobody has been asked']]) {
      const world = mkWorld();
      const { kit, script } = mkSetupKit();
      seedSettings(world, { repo: 'owner/workkit', publish, url: null });
      const { code, out } = runCli(world, ['setup'], { script });
      expect(code, `${publish}: exit 0, got: ${out}`).toBe(0);
      expect(out.includes(siteLine), `${publish}: the site step speaks, got: ${out}`).toBeTruthy();
      expect(!/^.*publish: /m.test(out), `${publish} publishes nothing, got: ${out}`).toBeTruthy();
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
      expect(fresh.code, `exit 0, got: ${fresh.said}`).toBe(0);
      expect(sched.installs().length, `not installed: one install run: ${fmtCalls(sched.runs())}`).toBe(1);
      expect(fresh.said.includes(`schedule: ${LABEL} → installed (9:00 AM daily)`), `and its line, got: ${fresh.said}`).toBeTruthy();

      sched.check(`${LABEL} → out of date for this kit`);
      installCron(world, sched, platform);
      expect(sched.installs().length, `out of date: a second install run: ${fmtCalls(sched.runs())}`).toBe(2);

      sched.check('');
      const current = installCron(world, sched, platform);
      expect(sched.installs().length, `current: no install run: ${fmtCalls(sched.runs())}`).toBe(2);
      expect(current.said.includes(`schedule: ${LABEL} is installed and current`), `it says so, got: ${current.said}`).toBeTruthy();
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
      expect(res.code, `exit 0, got: ${res.said}`).toBe(0);
      expect(sched.installs().length, `one install run: ${fmtCalls(sched.runs())}`).toBe(1);
      const line = '  ✓ schedule: com.workkit.claude-daily → installed (9:00 AM daily)';
      expect(res.said.split('\n').includes(line), `setup's schedule line, got: ${res.said}`).toBeTruthy();
      cleanup(world.root); cleanup(sched.kit);
    });
  }

  test('any other system: the skip line, and the installer never runs', () => {
    const world = mkWorld();
    const sched = mkScheduleKit(`${LABEL} → not installed`);
    const { code, said } = installCron(world, sched, 'linux');
    expect(code, `exit 0, got: ${said}`).toBe(0);
    expect(said.includes('schedule: the 9am job runs on macOS and Windows; it is not available here'), `the skip line, got: ${said}`).toBeTruthy();
    expect(sched.runs(), `no installer run at all: ${fmtCalls(sched.runs())}`).toEqual([]);
    cleanup(world.root); cleanup(sched.kit);
  });

  test('no temp folder for the installer\'s output: one warning, exit 0, and the install never runs', () => {
    const world = mkWorld();
    const sched = mkScheduleKit(`${LABEL} → not installed`);
    const gone = path.join(world.root, 'no-tmp');
    const { code, said } = inNode(world, {
      engine: path.join(sched.kit, 'workflow'), file: 'workkit/schedule.js', fn: 'installCron', kit: { platform: 'darwin' }, env: nodeTempEnv(gone),
    });
    expect(code, `exit 0, got: ${said}`).toBe(0);
    const installer = gitPath(path.join(sched.kit, 'jobs', 'install.js'));
    expect(said.trim(), 'the one warning').toBe(`⚠ schedule: no temp folder for the installer's output, so the install did not run; run \`node ${installer}\` by hand`);
    expect(sched.installs(), `no install run: ${fmtCalls(sched.runs())}`).toEqual([]);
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
    expect(run.set !== '' && fs.realpathSync(run.set), `core.hooksPath is the kit's githooks, got: ${run.set}`)
      .toBe(fs.realpathSync(path.join(run.kit, 'workflow', 'githooks')));
    expect(run.outLines.includes(`  ✓ git hooks: set core.hooksPath → ${run.set}`), `the set line, got: ${run.out}`).toBe(true);
    expect(run.outLines.includes(`  ✓ git hooks: installed (${run.set})`), `the installed line names it, got: ${run.out}`).toBe(true);
    run.done();
  });

  test('hooks that cannot be set: the warning naming workkit setup, on stderr at its indent', () => {
    // git refuses every config write while another writer's lock file stands.
    const run = setupIn((repo) => fs.writeFileSync(path.join(repo, '.git', 'config.lock'), ''));
    expect(run.set, 'nothing was set').toBe('');
    expect(run.errLines.includes('  ⚠ git hooks: not installed; run `workkit setup`'), `the warning, got: ${run.err}`).toBe(true);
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
    expect(first.code, `exit 0, got: ${first.said}`).toBe(0);
    expect(npmrcShell(npmrc), 'the user npmrc names the wrapper through the engine address').toBe(want);
    expect(first.said.includes(`npm: script-shell set to ${want}`), `it says what it did, got: ${first.said}`).toBeTruthy();
    const second = runCli(world, ['setup'], { env, script });
    expect(second.said.includes('npm: script-shell is current'), `a second run is a skip, got: ${second.said}`).toBeTruthy();
    expect(!second.said.includes('script-shell set to'), 'and sets nothing').toBeTruthy();
    const doctor = runCli(world, ['doctor'], { env, script });
    expect(/^ *✓ npm: script-shell is current$/m.test(doctor.out), `doctor reports it at the ok level, got: ${doctor.said}`).toBeTruthy();
    expect(/^ *· npm: script-shell is current$/m.test(second.out), `setup keeps the skip level, got: ${second.said}`).toBeTruthy();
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
    expect(first.code, `exit 0, got: ${first.said}`).toBe(0);
    // A directory link to the folder the wanted path names the file through: a
    // junction on Windows, a symlink elsewhere (where the type is ignored).
    const dir = IS_WINDOWS ? world.workflowHome : world.engineLink;
    const file = IS_WINDOWS ? 'script-shell.exe' : 'script-shell.sh';
    const link = path.join(world.root, 'other-spelling');
    fs.symlinkSync(dir, link, 'junction');
    expect(fs.realpathSync(path.join(link, file)), 'both spellings reach one file').toBe(fs.realpathSync(path.join(dir, file)));
    const other = IS_WINDOWS ? gitPath(path.join(link, file)) : `${shellPath(link)}/${file}`;
    expect(other !== want, `the other spelling differs from the wanted one: ${other}`).toBeTruthy();
    fs.writeFileSync(npmrc, fs.readFileSync(npmrc, 'utf8').replace(/^script-shell=.*$/m, `script-shell=${other}`));
    expect(npmrcShell(npmrc), 'the npmrc names the file through the link').toBe(other);
    const second = runCli(world, ['setup'], { env, script });
    expect(second.code, `exit 0, got: ${second.said}`).toBe(0);
    expect(/^ *· npm: script-shell is current$/m.test(second.out), `setup reads it as current at the skip level, got: ${second.said}`).toBeTruthy();
    expect(!second.out.includes('set by someone else'), `no warning on stdout, got: ${second.out}`).toBeTruthy();
    expect(!second.err.includes('set by someone else'), `no warning on stderr, got: ${second.err}`).toBeTruthy();
    expect(!second.said.includes('npm config set script-shell'), `nor the command that changes it, got: ${second.said}`).toBeTruthy();
    expect(npmrcShell(npmrc), 'the value is left as written').toBe(other);
    const doctor = runCli(world, ['doctor'], { env, script });
    expect(/^ *✓ npm: script-shell is current$/m.test(doctor.out), `doctor reports it at the ok level, got: ${doctor.said}`).toBeTruthy();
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
    expect(code, 'exit 0').toBe(0);
    expect(err.includes(`npm: script-shell is ${value}`), `a warning naming what is there, got: ${err}`).toBeTruthy();
    expect(err.includes('npm config set script-shell'), `and the command that changes it, got: ${err}`).toBeTruthy();
    expect(npmrcShell(npmrc), 'the value is left as it is').toBe(value);
    cleanup(world.root); cleanup(kit);
  });

  test("a link to the kit's shell file itself, in another folder, is someone else's value", { skip: skipNpm() }, () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const { npmrc, env } = withNpm(world);
    // A claude home lets setup lay the engine address, so the shell file is real.
    fs.mkdirSync(world.claudeHome, { recursive: true });
    const first = runCli(world, ['setup'], { env, script });
    expect(first.code, `exit 0, got: ${first.said}`).toBe(0);
    // A hard link on Windows, where a file symlink may need a privilege.
    const shell = IS_WINDOWS ? path.join(world.workflowHome, 'script-shell.exe') : path.join(world.engineLink, 'script-shell.sh');
    const elsewhere = path.join(world.root, 'elsewhere');
    fs.mkdirSync(elsewhere);
    const link = path.join(elsewhere, path.basename(shell));
    if (IS_WINDOWS) fs.linkSync(shell, link); else fs.symlinkSync(shell, link);
    const value = IS_WINDOWS ? gitPath(link) : shellPath(link);
    fs.writeFileSync(npmrc, fs.readFileSync(npmrc, 'utf8').replace(/^script-shell=.*$/m, `script-shell=${value}`));
    expect(npmrcShell(npmrc), 'the npmrc names the link').toBe(value);
    const second = runCli(world, ['setup'], { env, script });
    expect(second.code, `exit 0, got: ${second.said}`).toBe(0);
    expect(second.err.includes('set by someone else'), `the warning, got: ${second.said}`).toBeTruthy();
    expect(second.err.includes(`npm: script-shell is ${value}`), `naming the value, got: ${second.err}`).toBeTruthy();
    expect(!second.said.includes('npm: script-shell is current'), `never read as current, got: ${second.said}`).toBeTruthy();
    expect(npmrcShell(npmrc), 'the value is left as written').toBe(value);
    cleanup(world.root); cleanup(kit);
  });

  test('no engine link: script-shell stays unset, and the skip names the missing link', { skip: skipNpm() }, () => {
    // No claude home, so setup lays no engine address and the wrapper it would
    // name (the Windows executable hands every call to it too) does not exist.
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const { npmrc, env } = withNpm(world);
    const { code, said, out } = runCli(world, ['setup'], { env, script });
    expect(code, `exit 0, got: ${said}`).toBe(0);
    expect(!fs.existsSync(world.engineLink), `the precondition: no engine link at ${world.engineLink}`).toBeTruthy();
    expect(npmrcShell(npmrc), 'npm is never pointed at a wrapper that is not there').toBe(undefined);
    expect(!said.includes('script-shell set to'), `and setup never says it was, got: ${said}`).toBeTruthy();
    expect(/^ *· npm:[^\n]*engine link[^\n]*missing/m.test(out), `a skip line naming the missing engine link, got: ${said}`).toBeTruthy();
    cleanup(world.root); cleanup(kit);
  });

  test('no npm on PATH: a named skip', { skip: NO_CSC || false }, () => {
    const world = mkWorld();
    const { kit, script } = mkSetupKit();
    const { code, said } = runCli(world, ['setup'], { script });
    expect(code, 'exit 0').toBe(0);
    expect(said.includes('npm: not on this machine'), `it names the skip, got: ${said}`).toBeTruthy();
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
    expect(code, `exit 0, got: ${said}`).toBe(0);
    expect(said.includes('npm: script-shell is current'), `the value is the wanted one, got: ${JSON.stringify(said)}`).toBeTruthy();
    expect(!said.includes('set by someone else'), `never someone else's, got: ${JSON.stringify(said)}`).toBeTruthy();
    cleanup(world.root);
  });

  test('an npm whose read fails: its warning, and nothing set or read as current', () => {
    const world = mkWorld();
    const { code, err, said } = withStubNpm(world, 'process.exit(1);');
    expect(code, `exit 0, got: ${said}`).toBe(0);
    expect(err.includes('npm: `npm config get script-shell` failed; run it to see why'), `the warning, got: ${said}`).toBeTruthy();
    expect(!said.includes('script-shell is current') && !said.includes('script-shell set to') && !said.includes('engine link'),
      `nothing else about script-shell, got: ${said}`).toBeTruthy();
    cleanup(world.root);
  });

  // The Windows branch driven from any machine: the kit handed to the step names
  // the system and a SYSTEMROOT holding a stand-in compiler that writes its -out:
  // file, read in either slash. The node keeps its real SystemRoot: a Windows Node
  // started with another aborts before the step runs.
  const winWorld = (world, { compiler = true } = {}) => {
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
        "  if (a.startsWith('-out:')) require('fs').writeFileSync(a.slice(5).replace(/\\\\/g, '/').replace(/^[A-Za-z]:/, ''), '');",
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

  test("Windows: builds the script shell with the machine's compiler and points npm at it in git's spelling; a second run is current", { skip: skipStubCompiler() }, () => {
    const world = mkWorld();
    const { npmrc, cscCalls, call } = winWorld(world);
    const exe = path.join(world.workflowHome, 'script-shell.exe');
    const first = scriptShell(world, call);
    expect(first.code, `exit 0, got: ${first.said}`).toBe(0);
    expect(fs.existsSync(exe), `the executable is built in the machine's own folder, got: ${first.said}`).toBeTruthy();
    const calls = cscCalls();
    expect(calls.length, `the compiler ran once: ${fmtCalls(calls)}`).toBe(1);
    expect(calls[0].includes('-target:exe'), `as a console program: ${fmtCalls(calls)}`).toBeTruthy();
    expect(calls[0].includes(`-out:${windowsForm(exe)}`), `into the executable, in its Windows form: ${fmtCalls(calls)}`).toBeTruthy();
    expect(calls[0][calls[0].length - 1], `from the kit's source, in its Windows form: ${fmtCalls(calls)}`)
      .toBe(windowsForm(path.join(fs.realpathSync(WORKFLOW_DIR), 'script-shell.cs')));
    expect(npmrcShell(npmrc), "npm names the executable in git's spelling").toBe(gitPath(exe));
    expect(first.said.includes('npm: built'), `it says what it built, got: ${first.said}`).toBeTruthy();
    const second = scriptShell(world, call);
    expect(second.said.includes('npm: script-shell is current'), `a second run is current, got: ${second.said}`).toBeTruthy();
    expect(cscCalls().length, 'and compiles nothing').toBe(1);
    cleanup(world.root);
  });

  test('Windows: --auto builds nothing and sets nothing', { skip: skipStubCompiler() }, () => {
    const world = mkWorld();
    const { npmrc, cscCalls, call } = winWorld(world);
    const { code, said } = scriptShell(world, call, { quiet: true });
    expect(code, `exit 0, got: ${said}`).toBe(0);
    expect(cscCalls().length, `the compiler never ran: ${fmtCalls(cscCalls())}`).toBe(0);
    expect(!fs.existsSync(path.join(world.workflowHome, 'script-shell.exe')), 'no executable was built').toBeTruthy();
    expect(npmrcShell(npmrc), 'and no npmrc was written').toBe(undefined);
    expect(!said.includes('npm:'), `and nothing is said about npm, got: ${said}`).toBeTruthy();
    cleanup(world.root);
  });

  test('Windows: doctor warns when the executable is older than its source', { skip: skipStubCompiler() }, () => {
    const world = mkWorld();
    const { call } = winWorld(world);
    const exe = path.join(world.workflowHome, 'script-shell.exe');
    const built = scriptShell(world, call);
    expect(fs.existsSync(exe), `the human path built it, got: ${built.said}`).toBeTruthy();
    const stale = fs.statSync(path.join(WORKFLOW_DIR, 'script-shell.cs')).mtimeMs / 1000 - 3600;
    fs.utimesSync(exe, stale, stale);
    const { code, err } = scriptShell(world, call, { args: ['doctor'] });
    expect(code, `doctor asks for attention, got: ${err}`).toBe(1);
    expect(err.includes('is missing or older than script-shell.cs; run `workkit update`'), `naming the fix, got: ${err}`).toBeTruthy();
    cleanup(world.root);
  });

  test('Windows: no compiler is a named skip, and nothing is set', () => {
    const world = mkWorld();
    const { npmrc, call } = winWorld(world, { compiler: false });
    const { code, said } = scriptShell(world, call);
    expect(code, `exit 0, got: ${said}`).toBe(0);
    expect(/npm: no C# compiler at .*csc\.exe, so the Windows script shell cannot be built and script-shell stays unset/.test(said),
      `the skip names the compiler, got: ${said}`).toBeTruthy();
    expect(npmrcShell(npmrc), 'and no npmrc was written').toBe(undefined);
    cleanup(world.root);
  });

  test('Windows: doctor warns when the executable is missing', () => {
    const world = mkWorld();
    const { call } = winWorld(world, { compiler: false });
    const { code, err } = scriptShell(world, call, { args: ['doctor'] });
    expect(code, `doctor asks for attention, got: ${err}`).toBe(1);
    expect(err.includes('is missing or older than script-shell.cs; run `workkit update`'), `naming the fix, got: ${err}`).toBeTruthy();
    cleanup(world.root);
  });
});
