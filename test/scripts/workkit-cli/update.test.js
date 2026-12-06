// Tests for workflow/workkit.js: `update`: the three links, the quiet
// `--auto` variant, the schedule on each system, and a checkout or an
// installer that cannot answer.
// The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp,
} = require('../../lib/harness');
const {
  IS_WINDOWS, NODE_DIR, WINDOWS_CSC, gitPath, which,
} = require('../../lib/platform');
const { isCall, fmtCalls } = require('../../lib/argv-log');
const {
  WORKFLOW_DIR, CLI, LABEL, cleanup, mkWorld, withNpm, runCli, signInEnv, ACTED, mkRepo, installSchedule,
  mkPartialKit, mkSetupKit, signIn, mkInstallerKit, mkScheduleKit, inNode, copyHooks, windowsForm,
} = require('./helpers');
const { writeLogin } = require('../../lib/identity');

/** `update(kit, ...args)` of the kit at `script`, called in a node of its own as `platform` runs it. */
const updateOn = (world, script, platform, args = []) => inNode(world, {
  engine: path.dirname(script), file: 'workkit/update.js', fn: 'update', args, kit: { platform },
});

describe('workkit update: the three links', () => {
  test('the engine address is pointed at this checkout', () => {
    const world = mkWorld();
    fs.mkdirSync(world.claudeHome, { recursive: true });
    const { code, out } = runCli(world, ['update']);
    assert.strictEqual(code, 0, `exit 0: stderr says: ${out}`);
    assert.strictEqual(fs.realpathSync(world.engineLink), fs.realpathSync(WORKFLOW_DIR), 'the address resolves to the engine');
    assert.ok(out.includes('engine:'), `and it reported the link, got: ${out}`);
    cleanup(world.root);
  });

  test('a second run reads the address back before calling it current', () => {
    const world = mkWorld();
    fs.mkdirSync(world.claudeHome, { recursive: true });
    runCli(world, ['update']);
    const { out } = runCli(world, ['update']);
    assert.ok(out.includes(`engine: ${gitPath(world.engineLink)} is current`), `an address that resolves here IS current, got: ${out}`);
    cleanup(world.root);
  });

  test('an engine that refuses the address never reports "is current"', () => {
    // A copy of the engine outside any checkout: standards.js declines to take
    // the machine's address and says nothing, and silence is not agreement.
    // hooks/ goes beside it, as the command loads its modules from there.
    const world = mkWorld();
    fs.mkdirSync(world.claudeHome, { recursive: true });
    const kit = mkTmp('workkit-cli-');
    fs.cpSync(WORKFLOW_DIR, path.join(kit, 'workflow'), { recursive: true });
    copyHooks(kit);
    const { code, out } = runCli(world, ['update'], { script: path.join(kit, 'workflow', 'workkit.js') });
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(!fs.existsSync(world.engineLink), 'nothing was written at the address');
    assert.ok(!out.includes('is current'), `a refusal never reads as up to date, got: ${out}`);
    assert.ok(out.includes('was left as it is'), `and the run says the address went unwritten, got: ${out}`);
    cleanup(world.root); cleanup(kit);
  });

  test('the command is linked into ~/.local/bin', () => {
    const world = mkWorld();
    const { out } = runCli(world, ['update']);
    assert.strictEqual(fs.readlinkSync(world.link), CLI, 'the symlink points at this script');
    assert.ok(out.includes('linked'), `and says so, got: ${out}`);
    cleanup(world.root);
  });

  test('a link left by a moved checkout is repointed', () => {
    const world = mkWorld();
    fs.mkdirSync(world.localBin, { recursive: true });
    fs.symlinkSync('/somewhere/else/workflow/workkit.sh', world.link);
    const { out } = runCli(world, ['update']);
    assert.strictEqual(fs.readlinkSync(world.link), CLI, 'repointed at this checkout');
    assert.ok(out.includes('repointed'), `and says so, got: ${out}`);
    cleanup(world.root);
  });

  test('a real file at the address is reported, never replaced', () => {
    const world = mkWorld();
    fs.mkdirSync(world.localBin, { recursive: true });
    fs.writeFileSync(world.link, 'someone else’s script\n');
    const { code, said } = runCli(world, ['update']);
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(said.includes('is a real file'), `it says what is in the way, got: ${said}`);
    assert.strictEqual(fs.readFileSync(world.link, 'utf8'), 'someone else’s script\n', 'and the file is untouched');
    cleanup(world.root);
  });

  test('run THROUGH the symlink, it still stands in the real checkout', () => {
    // The failure this guards: taking the dirname before resolving the link
    // makes ~/.local/bin the checkout, so every path under it (the engine, the
    // installer, the symlink itself) names a file that does not exist, and the
    // command repoints its own address at nothing.
    const world = mkWorld({ pluginInstalled: true, binOnPath: true });
    fs.mkdirSync(world.claudeHome, { recursive: true });
    const repo = mkRepo({ optIn: true });
    const { kit, script } = mkSetupKit();
    runCli(world, ['setup'], { cwd: repo, script });

    const viaLink = runCli(world, ['update'], { cwd: repo, script: world.link });
    assert.strictEqual(viaLink.code, 0, `exit 0: stderr: ${viaLink.err}`);
    assert.ok(viaLink.out.includes(gitPath(kit)), `it names the real checkout, got: ${viaLink.out}`);
    assert.strictEqual(fs.readlinkSync(world.link), script, 'and its own address still points at the real CLI');

    // Signed in, the identity check counts nothing; the repo has no origin, so
    // no installation is asked.
    signIn(world);
    const doctor = runCli(world, ['doctor'], { cwd: repo, script: world.link });
    assert.ok(doctor.out.includes('Everything this command can see is current'), `no invented drift through the link, got: ${doctor.out}`);
    cleanup(world.root); cleanup(kit); cleanup(repo);
  });

  test('a PATH without ~/.local/bin gets the line to add, and no rc file is touched', () => {
    const world = mkWorld();
    const { out } = runCli(world, ['update']);
    // Windows keeps the user PATH in its own settings, so its line names those.
    const wanted = IS_WINDOWS
      ? `${windowsForm(world.localBin)} is not on your PATH; add it to your user PATH in Windows' settings`
      : 'export PATH=';
    assert.ok(out.includes(wanted), `it prints the line to add, got: ${out}`);
    assert.ok(!fs.existsSync(path.join(world.home, '.zshrc')), 'and writes nobody’s shell rc');
    cleanup(world.root);
  });

  test('a second update reports nothing to do', () => {
    const world = mkWorld({ binOnPath: true });
    fs.mkdirSync(world.claudeHome, { recursive: true });
    fs.mkdirSync(world.localBin, { recursive: true });
    const first = runCli(world, ['update']);
    assert.match(first.said, ACTED, `the first run had something to do, got: ${first.said}`);
    // The answer is structural, not a word list: `--auto` is the same run with
    // quiet on, which silences every skip and note, so an empty stdout is
    // "nothing was done".
    const { code, out } = runCli(world, ['update', '--auto']);
    assert.strictEqual(code, 0, 'exit 0');
    assert.strictEqual(out, '', `nothing was done the second time, got: ${out}`);
    cleanup(world.root);
  });
});

describe('workkit update --auto: the quiet variant', () => {
  test('it introduces no ~/.local/bin to a machine that has none', () => {
    // The same restraint the engine shows with ~/.claude: the automatic path
    // keeps an address current, and never invents a convention at session start.
    const world = mkWorld();
    const { code, out } = runCli(world, ['update', '--auto']);
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(!fs.existsSync(world.localBin), 'the directory is a human’s to ask for');
    assert.strictEqual(out, '', `and nothing is said about it, got: ${out}`);
    cleanup(world.root);
  });

  test('an existing ~/.local/bin gets the link kept current', () => {
    const world = mkWorld();
    fs.mkdirSync(world.localBin, { recursive: true });
    const { out } = runCli(world, ['update', '--auto']);
    assert.strictEqual(fs.readlinkSync(world.link), CLI, 'a machine with the convention gets the address');
    assert.ok(out.includes('command:'), `and hears about it, got: ${out}`);
    cleanup(world.root);
  });

  const scriptShellSkip = (IS_WINDOWS && !fs.existsSync(WINDOWS_CSC)
    && `no C# compiler at ${WINDOWS_CSC}, so the script shell cannot be built`)
    || (!which('npm', NODE_DIR) && 'no npm beside this node');
  test('an unset npm script-shell is left unset and unsaid; a human update sets it', { skip: scriptShellSkip }, () => {
    // The automatic path runs at session start, so the machine's npm config is
    // changed only on a human's run, and the commit gate is where it is named.
    const world = mkWorld();
    // A claude home lets the update lay the engine address the wrapper is named through.
    fs.mkdirSync(world.claudeHome, { recursive: true });
    const { npmrc, env } = withNpm(world);
    const auto = runCli(world, ['update', '--auto'], { env });
    assert.strictEqual(auto.code, 0, 'exit 0');
    assert.ok(!auto.said.includes('npm:'), `session start hears nothing about npm, got: ${auto.said}`);
    assert.ok(!fs.existsSync(npmrc), 'and no npm config was written');
    runCli(world, ['update'], { env });
    assert.ok(fs.readFileSync(npmrc, 'utf8').includes('script-shell='), 'a human update sets it');
    const again = runCli(world, ['update', '--auto'], { env });
    assert.ok(!again.said.includes('npm:'), `a current value is silent under --auto, got: ${again.said}`);
    cleanup(world.root);
  });

  test('a foreign npm script-shell is unsaid under --auto and warned about on a human update', { skip: scriptShellSkip }, () => {
    const world = mkWorld();
    const { npmrc, env } = withNpm(world);
    fs.writeFileSync(npmrc, 'script-shell=/opt/other/shell\n');
    const auto = runCli(world, ['update', '--auto'], { env });
    assert.strictEqual(auto.code, 0, 'exit 0');
    assert.ok(!auto.said.includes('npm:'), `session start hears nothing about npm, got: ${auto.said}`);
    const human = runCli(world, ['update'], { env });
    assert.match(human.err, /npm: script-shell is \/opt\/other\/shell, set by someone else/, `a human hears it, got: ${human.said}`);
    assert.ok(human.err.includes('`npm config set script-shell'), `with the command that changes it, got: ${human.err}`);
    cleanup(world.root);
  });

  test('an exported npm_config_script_shell is named as the source, not npm config set', { skip: scriptShellSkip }, () => {
    // npm's environment outranks every npmrc, so `npm config set` would change
    // nothing npm sees. The value is git's spelling, which Git Bash leaves alone
    // in a child's env: it rewrites only a value starting with `/`.
    const world = mkWorld();
    const other = gitPath(path.join(world.root, 'other-shell'));
    const { env } = withNpm(world);
    const { code, err, said } = runCli(world, ['update'], { env: { ...env, npm_config_script_shell: other } });
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(err.includes(`npm: script-shell is ${other}, exported as npm_config_script_shell by your shell`), `the export is named, got: ${said}`);
    assert.ok(!said.includes('npm config set'), `and no config command is offered, got: ${said}`);
    cleanup(world.root);
  });

  test('an unknown option is refused', () => {
    const world = mkWorld();
    const { code, err } = runCli(world, ['update', '--everything']);
    assert.strictEqual(code, 1, 'exit 1');
    assert.ok(err.includes('unknown option'), `says so, got: ${err}`);
    cleanup(world.root);
  });

  test('with no schedule installed, launchd is never asked', () => {
    const world = mkWorld();
    const { code, out } = runCli(world, ['update', '--auto']);
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(!fs.existsSync(world.plist()), 'the quiet path never installs a schedule fresh');
    assert.strictEqual(world.launchctl().length, 0, `and launchd is not touched: ${fmtCalls(world.launchctl())}`);
    assert.ok(!out.includes('schedule'), `the missing schedule is not news at session start, got: ${out}`);
    cleanup(world.root);
  });
});

describe('workkit update: the sign-in line', () => {
  test('--auto with no login file warns naming workkit setup --login and still exits 0', () => {
    const world = mkWorld();
    try {
      const { code, said } = runCli(world, ['update', '--auto'], { env: signInEnv(world) });
      assert.strictEqual(code, 0, `exit 0, got: ${said}`);
      assert.ok(said.includes('identity: not signed in; run `workkit setup --login`'), `session start hears the sign-in is missing, got: ${said}`);
    } finally {
      cleanup(world.root);
    }
  });

  test('--auto with a login file holding a token prints no identity line', () => {
    const world = mkWorld();
    try {
      writeLogin(world.home, { token: 'ghu_updateuser', login: 'octocat' });
      const { code, said } = runCli(world, ['update', '--auto'], { env: signInEnv(world) });
      assert.strictEqual(code, 0, `exit 0, got: ${said}`);
      assert.ok(!said.includes('identity:'), `a signed-in machine hears nothing about it at session start, got: ${said}`);
    } finally {
      cleanup(world.root);
    }
  });

  test('a human update with a login file holding octocat names the login', () => {
    const world = mkWorld();
    try {
      writeLogin(world.home, { token: 'ghu_updateuser', login: 'octocat' });
      const { code, said } = runCli(world, ['update'], { env: signInEnv(world) });
      assert.strictEqual(code, 0, `exit 0, got: ${said}`);
      assert.ok(said.includes('identity: signed in as @octocat'), `a human run prints the ok line, got: ${said}`);
    } finally {
      cleanup(world.root);
    }
  });
});

// These run the real installer, whose launchd half lints the plist with
// plutil; the schedule on each system, through a stand-in installer, is below.
describe('workkit update: the schedule (macOS)', { skip: process.platform !== 'darwin' && 'the real installer\'s launchd half needs plutil, a macOS tool' }, () => {
  test('run by a human, a missing schedule names the command that installs it', () => {
    const world = mkWorld();
    const { out } = runCli(world, ['update']);
    assert.ok(out.includes('`workkit setup` installs the 9am job'), `it points at setup, got: ${out}`);
    assert.ok(!fs.existsSync(world.plist()), 'and still installs nothing');
    cleanup(world.root);
  });

  test('a current schedule is left alone, and launchd is not asked', () => {
    const world = mkWorld();
    installSchedule(world);
    const before = world.launchctl().length;
    const { code, out, said } = runCli(world, ['update', '--auto']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.strictEqual(world.launchctl().length, before, `no launchctl call for a current schedule: ${fmtCalls(world.launchctl())}`);
    assert.ok(!out.includes('schedule'), `and nothing to report, got: ${out}`);
    cleanup(world.root);
  });

  test('a schedule that drifted is re-rendered and reloaded', () => {
    const world = mkWorld();
    installSchedule(world);
    fs.appendFileSync(world.plist(), '\n<!-- from an older checkout -->\n');
    const before = world.launchctl().length;

    const { code, out } = runCli(world, ['update', '--auto']);
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(!fs.readFileSync(world.plist(), 'utf8').includes('older checkout'), 'the stale plist is replaced');
    const added = world.launchctl().slice(before);
    assert.ok(added.some((c) => isCall(c, 'bootstrap')), `and it is reloaded: ${fmtCalls(added)}`);
    assert.ok(out.includes('schedule:'), `the session hears what changed, got: ${out}`);
    cleanup(world.root);
  });
});

// The update asks the installer alone whether the job is installed, so no case
// plants a file of the installed job; each hands the update a Mac.
describe('workkit: a checkout or an installer that cannot answer', () => {
  test('a checkout missing its installer says so, never "current"', () => {
    const world = mkWorld();
    const { kit, script } = mkPartialKit();
    const { code, said } = updateOn(world, script, 'darwin');
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(said.includes('standards.js is missing'), `the missing engine is named, got: ${said}`);
    assert.ok(said.includes('installer is missing'), `and so is the missing installer, got: ${said}`);
    assert.ok(!said.includes('is current'), 'an incomplete checkout never reads as up to date');
    cleanup(world.root); cleanup(kit);
  });

  test('an address step that fails names the node command that shows why, and the run still finishes', () => {
    const world = mkWorld();
    const { kit, script } = mkPartialKit();
    const standards = path.join(kit, 'workflow', 'standards.js');
    fs.writeFileSync(standards, 'process.exit(3);\n');
    const { code, said } = updateOn(world, script, 'darwin');
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(said.includes(`could not run (exit 3); run \`node ${gitPath(standards)} --engine-link ${gitPath(kit)}\` to see why`), `the hint, got: ${said}`);
    cleanup(world.root); cleanup(kit);
  });

  test('an installer that fails is reported, and the run still finishes', () => {
    // install.js exits 1 on a missing template or a plist that fails lint.
    // Unreported, that exit is invisible inside the hook, which discards
    // stderr, and retries silently every day.
    const world = mkWorld();
    const sched = mkInstallerKit([
      `if (process.argv[2] === '--check') { console.log('${LABEL} → out of date for this kit'); process.exit(0); }`,
      "console.error('template missing');",
      'process.exit(1);',
    ]);
    const { code, said } = updateOn(world, sched.script, 'darwin', ['--auto']);
    assert.strictEqual(code, 0, `a failed install never aborts the caller, got: ${said}`);
    assert.deepStrictEqual(sched.runs(), [['--check'], []], `the check, then one install run: ${fmtCalls(sched.runs())}`);
    assert.ok(said.includes('the install did not finish (exit 1)'), `it says the install failed with its exit, got: ${said}`);
    assert.ok(said.includes('install.js'), `and names the command to run by hand, got: ${said}`);
    cleanup(world.root); cleanup(sched.kit);
  });

  test('a drift check that cannot answer is not "current" either', () => {
    const world = mkWorld();
    const sched = mkInstallerKit(['process.exit(3);']);
    const { code, said } = updateOn(world, sched.script, 'darwin', ['--auto']);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.deepStrictEqual(sched.runs(), [['--check']], `the check alone ran: ${fmtCalls(sched.runs())}`);
    assert.ok(said.includes('drift check did not finish'), `it says the check failed, got: ${said}`);
    cleanup(world.root); cleanup(sched.kit);
  });
});

// The road a Mac and a Windows machine share, read from the installer's
// `--check` alone: the system handed to the update, the installer a stand-in.
describe('workkit update: the schedule on each system', () => {
  for (const [system, platform] of [['a Mac', 'darwin'], ['Windows', 'win32']]) {
    test(`${system}: a job not installed is named, and the installer is never run to install it`, () => {
      const world = mkWorld();
      const sched = mkScheduleKit(`${LABEL} → not installed`);
      const { code, out, said } = updateOn(world, sched.script, platform);
      assert.strictEqual(code, 0, `exit 0, got: ${said}`);
      assert.ok(out.includes('schedule: not installed on this machine; `workkit setup` installs the 9am job'), `it points at setup, got: ${out}`);
      assert.deepStrictEqual(sched.installs(), [], `no install run: ${fmtCalls(sched.runs())}`);
      cleanup(world.root); cleanup(sched.kit);
    });

    test(`${system}: a job out of date is installed again`, () => {
      const world = mkWorld();
      const sched = mkScheduleKit(`${LABEL} → out of date for this kit`);
      const { code, out, said } = updateOn(world, sched.script, platform, ['--auto']);
      assert.strictEqual(code, 0, `exit 0, got: ${said}`);
      assert.strictEqual(sched.installs().length, 1, `one install run: ${fmtCalls(sched.runs())}`);
      assert.ok(out.includes(`schedule: ${LABEL} → installed (9:00 AM daily)`), `the session hears what changed, got: ${out}`);
      cleanup(world.root); cleanup(sched.kit);
    });

    test(`${system}: a current job is left alone`, () => {
      const world = mkWorld();
      const sched = mkScheduleKit('');
      const { code, out, said } = updateOn(world, sched.script, platform);
      assert.strictEqual(code, 0, `exit 0, got: ${said}`);
      assert.ok(out.includes(`schedule: ${LABEL} is current`), `it says so, got: ${out}`);
      assert.deepStrictEqual(sched.installs(), [], `no install run: ${fmtCalls(sched.runs())}`);
      cleanup(world.root); cleanup(sched.kit);
    });
  }

  test('any other system: the skip line, and the installer never runs', () => {
    const world = mkWorld();
    const sched = mkScheduleKit(`${LABEL} → out of date for this kit`);
    const { code, out, said } = updateOn(world, sched.script, 'linux');
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(out.includes('schedule: the 9am job runs on macOS and Windows; nothing to keep current here'), `the skip line, got: ${out}`);
    assert.deepStrictEqual(sched.runs(), [], `no installer run at all: ${fmtCalls(sched.runs())}`);
    cleanup(world.root); cleanup(sched.kit);
  });
});
