// Tests for workflow/workkit/kit.js, the one context every step of the command
// takes: the fields kitOf builds from a fixed env and platform, asked in a node
// of its own so this process's env never answers, an override deep-merged, and
// the kit found through a linked engine folder as the command finds it.
// The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, run, start, SPAWN_TIMEOUT,
} = require('../../lib/harness');
const {
  IS_WINDOWS, SYSTEM_PATH, nodeHomeEnv, jsPath, samePath, shellPath, skipWithoutCaughtSignal,
} = require('../../lib/platform');
const { kitUnder } = require('../../lib/kit-under');
const { STAYS } = require('../../lib/supervise');
const { WORKFLOW_DIR, mkWorld, runCli } = require('./helpers');

// The stalling caller's module, named apart from the import shape so run-home's check never reads it as this file's own.
const CP = 'child_process';

const REAL_ROOT = fs.realpathSync(path.dirname(WORKFLOW_DIR));
const REAL_ENGINE = path.join(REAL_ROOT, 'workflow');

/** kitOf(over) for each of <overs>, in one node whose whole env is <env>. */
const kitsUnder = (env, ...overs) => kitUnder(env, '../workkit/kit.js', 'kitOf', overs.map((over) => [over]));

const same = (actual, wanted, what) => {
  assert.ok(samePath(String(actual), wanted, process.platform), `${what}: ${actual} names ${wanted}`);
};

describe('kitOf: the fields of a fixed env', () => {
  test('the home and the addresses under it; with no WORKKIT_CLAUDE_HOME the Claude home is <home>/.claude', () => {
    const home = mkTmp('wk-kit-home-');
    const [kit] = kitsUnder({ HOME: home, PATH: SYSTEM_PATH }, { platform: 'linux' });
    assert.strictEqual(kit.platform, 'linux', 'the platform given');
    same(kit.home, home, 'home');
    same(kit.binDir, `${home}/.local/bin`, 'binDir');
    same(kit.binLink, `${home}/.local/bin/workkit`, 'binLink');
    same(kit.cmdLink, `${home}/.local/bin/workkit.cmd`, 'cmdLink');
    same(kit.ghShimLink, `${home}/.local/bin/gh`, 'ghShimLink');
    same(kit.claudeHome, `${home}/.claude`, 'claudeHome');
    same(kit.engineLink, `${home}/.claude/workkit`, 'engineLink');
    same(kit.userDir, `${home}/.workkit`, 'userDir, the machine folder');
    same(kit.shellExe, `${home}/.workkit/script-shell.exe`, 'shellExe');
    same(kit.hooksLog, `${home}/.workkit/hooks.log`, 'hooksLog');
    assert.strictEqual(kit.interactive, false, 'stdin is no terminal here');
  });

  test('WORKKIT_USER_DIR is the machine folder, and the files in it follow', () => {
    const home = mkTmp('wk-kit-home-');
    const machine = mkTmp('wk-kit-machine-');
    const [kit] = kitsUnder({ HOME: home, PATH: SYSTEM_PATH, WORKKIT_USER_DIR: machine }, {});
    same(kit.userDir, machine, 'userDir');
    same(kit.shellExe, `${machine}/script-shell.exe`, 'shellExe');
    same(kit.hooksLog, `${machine}/hooks.log`, 'hooksLog');
  });

  test('WORKKIT_CLAUDE_HOME is the Claude home, and the engine link sits in it', () => {
    const home = mkTmp('wk-kit-home-');
    const claude = mkTmp('wk-kit-claude-');
    const [kit] = kitsUnder({ HOME: home, PATH: SYSTEM_PATH, WORKKIT_CLAUDE_HOME: claude }, {});
    same(kit.claudeHome, claude, 'claudeHome');
    same(kit.engineLink, `${claude}/workkit`, 'engineLink');
    same(kit.binLink, `${home}/.local/bin/workkit`, 'binLink, still under the home');
  });

  test('the Claude home of an overridden env is claudeHome\'s for that env and home, the node\'s own never read', () => {
    const home = mkTmp('wk-kit-home-');
    const claude = mkTmp('wk-kit-claude-');
    const env = { HOME: home, PATH: SYSTEM_PATH, WORKKIT_CLAUDE_HOME: mkTmp('wk-kit-node-claude-') };
    const [moved, unmoved] = kitsUnder(env, { env: { WORKKIT_CLAUDE_HOME: claude } }, { env: { WORKKIT_CLAUDE_HOME: '' } });
    const [fnMoved, fnUnmoved] = kitUnder(env, 'platform.js', 'claudeHome', [
      [{ env: { WORKKIT_CLAUDE_HOME: claude }, home }], [{ env: { WORKKIT_CLAUDE_HOME: '' }, home }],
    ]);
    same(moved.claudeHome, claude, 'kitOf, WORKKIT_CLAUDE_HOME given');
    same(fnMoved, claude, 'claudeHome, WORKKIT_CLAUDE_HOME given');
    same(unmoved.claudeHome, `${home}/.claude`, 'kitOf, WORKKIT_CLAUDE_HOME empty');
    same(fnUnmoved, `${home}/.claude`, 'claudeHome, WORKKIT_CLAUDE_HOME empty');
  });

  test('the two timeouts in ms: 10000 and 180000 by default, WORKKIT_GH_TIMEOUT=3000 and WORKKIT_PAGES_TIMEOUT=7000 when set', () => {
    const home = mkTmp('wk-kit-home-');
    const [plain] = kitsUnder({ HOME: home, PATH: SYSTEM_PATH }, {});
    assert.strictEqual(plain.secrets.timeout, 10000, 'the gh timeout by default');
    assert.strictEqual(plain.pagesTimeout, 180000, 'the Pages timeout by default');
    const [set] = kitsUnder({
      HOME: home, PATH: SYSTEM_PATH, WORKKIT_GH_TIMEOUT: '3000', WORKKIT_PAGES_TIMEOUT: '7000',
    }, {});
    assert.strictEqual(set.secrets.timeout, 3000, 'WORKKIT_GH_TIMEOUT');
    assert.strictEqual(set.pagesTimeout, 7000, 'WORKKIT_PAGES_TIMEOUT');
  });

  test('a WORKKIT_PAGES_TIMEOUT of 0, soon, -5 or blank: a workkit command stops at its start with the refusal line, exit 1', () => {
    const world = mkWorld();
    for (const value of ['0', 'soon', '-5', ' ']) {
      const res = runCli(world, ['log'], { env: { WORKKIT_PAGES_TIMEOUT: value } });
      assert.strictEqual(res.code, 1, `${JSON.stringify(value)}: exit 1, got: ${res.said}`);
      assert.ok(res.said.includes(`WORKKIT_PAGES_TIMEOUT must be a positive whole number of milliseconds, got ${value}`), `${JSON.stringify(value)}: the refusal line, got: ${res.said}`);
      assert.doesNotMatch(res.said, /hooks log/, `${JSON.stringify(value)}: the command never ran, got: ${res.said}`);
    }
  });

  test('workkit doctor under WORKKIT_GH_TIMEOUT=abc: the refusal line alone on stderr, no stack, exit 1', () => {
    const { code, out, err } = runCli(mkWorld(), ['doctor'], { env: { WORKKIT_GH_TIMEOUT: 'abc' } });
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(out, '', 'nothing on stdout');
    assert.match(err, /^.*WORKKIT_GH_TIMEOUT must be a positive whole number of milliseconds, got abc\n$/, 'the one line');
  });

  test('the names the steps share: the plugin, the daily job and the two secrets', () => {
    const [kit] = kitsUnder({ HOME: mkTmp('wk-kit-home-'), PATH: SYSTEM_PATH }, {});
    assert.strictEqual(kit.PLUGIN_ID, 'workkit@workkit');
    assert.strictEqual(kit.DAILY_LABEL, 'com.workkit.claude-daily');
    const { claude, home, maxAgeDays } = kit.secrets;
    assert.deepStrictEqual({ claude, home, maxAgeDays }, { claude: 'CLAUDE_CODE_OAUTH_TOKEN', home: 'WORKKIT_GITHUB_TOKEN', maxAgeDays: 330 });
  });

  test('an override is deep-merged: the field given wins and its siblings stay', () => {
    const home = mkTmp('wk-kit-home-');
    const other = mkTmp('wk-kit-other-');
    const [kit] = kitsUnder({ HOME: home, PATH: SYSTEM_PATH }, {
      env: { HOME: other }, secrets: { home: 'GITHUB_TOKEN' }, files: { entry: '/x/program.js' }, interactive: true,
    });
    same(kit.home, other, 'the home of the env given');
    same(kit.binLink, `${other}/.local/bin/workkit`, 'and the addresses under it');
    const { claude, home: secret, maxAgeDays } = kit.secrets;
    assert.deepStrictEqual({ claude, home: secret, maxAgeDays }, {
      claude: 'CLAUDE_CODE_OAUTH_TOKEN', home: 'GITHUB_TOKEN', maxAgeDays: 330,
    }, 'the secret name given, its siblings kept');
    assert.strictEqual(kit.secrets.timeout, 10000, 'the gh wait kept');
    assert.strictEqual(kit.files.entry, '/x/program.js', 'the entry given');
    same(kit.files.installer, path.join(REAL_ROOT, 'jobs', 'install.js'), 'the installer kept');
    assert.strictEqual(kit.interactive, true, 'the terminal answer given');
  });

  // The scratch home is under TEMP, so its shell spelling is `/tmp/...`, which Node
  // would read from the drive root; the home is read as the lines print it instead.
  test('a HOME in the shell\'s spelling is the same home: the addresses under it are its native ones', {
    skip: !IS_WINDOWS && 'off Windows the shell spells a home as Node reads it',
  }, () => {
    const home = mkTmp('wk-kit-home-');
    const native = home.replace(/\\/g, '/');
    const [kit] = kitsUnder({ HOME: shellPath(home), USERPROFILE: home, PATH: SYSTEM_PATH }, {});
    assert.strictEqual(kit.home, native, 'home, the native folder in / separators');
    assert.strictEqual(kit.binLink, `${native}/.local/bin/workkit`, 'binLink');
    assert.strictEqual(kit.engineLink, `${native}/.claude/workkit`, 'engineLink');
    assert.strictEqual(kit.userDir, `${native}/.workkit`, 'userDir, the machine folder');
  });

  // The same `/tmp/...` spelling, handed as the Claude home this time.
  test('a WORKKIT_CLAUDE_HOME in the shell\'s spelling is the same folder: the Claude home and the engine link are its native ones', {
    skip: !IS_WINDOWS && 'off Windows the shell spells a folder as Node reads it',
  }, () => {
    const home = mkTmp('wk-kit-home-');
    const claude = mkTmp('wk-kit-claude-');
    const native = claude.replace(/\\/g, '/');
    const [kit] = kitsUnder({ HOME: home, WORKKIT_CLAUDE_HOME: shellPath(claude), PATH: SYSTEM_PATH }, {});
    assert.strictEqual(kit.claudeHome, native, 'claudeHome, the native folder in / separators');
    assert.strictEqual(kit.engineLink, `${native}/workkit`, 'engineLink');
  });
});

describe('nodeRun: Ctrl-C during a program', { skip: skipWithoutCaughtSignal() }, () => {
  /**
   * A caller of nodeRun around a held program, at the head of its own process
   * group: it prints `after <code>` once nodeRun answers. The program says ready,
   * then holds; with <catches> it ends 0 on SIGINT, else SIGINT ends it. With
   * <stall> the caller blocks 500 ms once child_process.spawn has started the
   * program, so a Ctrl-C lands where a preempted caller would take it.
   */
  const startCaller = (catches, { stall = false } = {}) => {
    const dir = mkTmp('wk-kit-int-');
    const program = path.join(dir, 'program.js');
    fs.writeFileSync(program, [
      "const fs = require('fs');",
      ...(catches ? ["process.on('SIGINT', () => process.exit(0));"] : []),
      "fs.writeSync(1, 'ready\\n');",
      `${STAYS};`,
    ].join('\n'));
    const caller = path.join(dir, 'caller.js');
    fs.writeFileSync(caller, [
      "const fs = require('fs');",
      ...(stall ? [
        `const childProcess = require('${CP}');`,
        `const { pause } = require(${jsPath(path.join(WORKFLOW_DIR, 'lib', 'pause.js'))});`,
        'const realSpawn = childProcess.spawn;',
        'childProcess.spawn = (...args) => {',
        '  const child = realSpawn(...args);',
        '  pause(500);',
        '  return child;',
        '};',
      ] : []),
      `const { kitOf, nodeRun } = require(${jsPath(path.join(WORKFLOW_DIR, 'workkit', 'kit.js'))});`,
      `Promise.resolve(nodeRun(kitOf({}), ${jsPath(program)}, [])).then((code) => fs.writeSync(1, \`after \${code}\\n\`));`,
    ].join('\n'));
    return start(process.execPath, [caller], { env: nodeHomeEnv(mkTmp('wk-kit-int-home-'), { PATH: SYSTEM_PATH }), detached: true });
  };

  /** SIGINT to <call>'s whole group once its program said ready, waited on through <t>; what the call ended with. */
  const interrupt = async (t, call) => {
    try {
      await t.waitFor(() => assert.ok(call.stdout().includes('ready\n'), `the program started, got: ${call.output()}`), { timeout: SPAWN_TIMEOUT });
      process.kill(-call.pid, 'SIGINT');
      return await call.done;
    } finally {
      await call.end('SIGKILL');
    }
  };

  test('a program SIGINT ends: the caller does not go on, and ends by that INT', async (t) => {
    const call = startCaller(false);
    const end = await interrupt(t, call);
    assert.ok(end.signal === 'SIGINT' || end.status === 130, `a death by SIGINT or 130, got: ${JSON.stringify(end)} ${call.output()}`);
    assert.ok(!call.stdout().includes('after'), `the caller printed nothing after the call, got: ${call.stdout()}`);
  });

  test('a program that catches SIGINT and ends 0 by itself: the caller goes on with 0', async (t) => {
    const call = startCaller(true);
    const end = await interrupt(t, call);
    assert.strictEqual(end.status, 0, `exit 0, got: ${call.output()}`);
    assert.strictEqual(call.stdout(), 'ready\nafter 0\n', 'the caller went on past the call');
  });

  test('a Ctrl-C while the caller stalls just past the start, on a program SIGINT ends: the caller ends by that INT', async (t) => {
    const call = startCaller(false, { stall: true });
    const end = await interrupt(t, call);
    assert.ok(end.signal === 'SIGINT' || end.status === 130, `a death by SIGINT or 130, got: ${JSON.stringify(end)} ${call.output()}`);
    assert.ok(!call.stdout().includes('after'), `the caller printed nothing after the call, got: ${call.stdout()}`);
  });

  test('a Ctrl-C while the caller stalls just past the start, on a program that catches it and ends 0: the caller goes on with 0', async (t) => {
    const call = startCaller(true, { stall: true });
    const end = await interrupt(t, call);
    assert.strictEqual(end.status, 0, `exit 0, got: ${JSON.stringify(end)} ${call.output()}`);
    assert.strictEqual(call.stdout(), 'ready\nafter 0\n', 'the caller went on past the call');
  });
});

describe('workkit.js through a linked engine folder', () => {
  // The engine as ~/.claude/workkit reaches it: a link to the kit's workflow/.
  const linkedEngine = () => {
    const link = path.join(mkTmp('wk-kit-link-'), 'workkit');
    fs.symlinkSync(WORKFLOW_DIR, link, 'junction');
    return link;
  };

  test('the entry started through the link runs help and exits 0', () => {
    const link = linkedEngine();
    const res = run(process.execPath, [path.join(link, 'workkit.js'), 'help'], {
      env: { HOME: mkTmp('wk-kit-home-'), PATH: SYSTEM_PATH },
    });
    assert.strictEqual(res.status, 0, `exit 0, got: ${res.output}`);
    assert.ok(res.stdout.startsWith('workkit: an agent orchestration and issue pipeline workflow system, one command.\n'), `the help, got: ${res.output}`);
  });

  test('kitOf loaded through the link names the real kit\'s installer, tower and core program', () => {
    const link = linkedEngine();
    const res = run(process.execPath, ['-e', [
      `const kit = require(${jsPath(path.join(link, 'workkit', 'kit.js'))}).kitOf({});`,
      'process.stdout.write(JSON.stringify({ engine: kit.engine, root: kit.root, files: kit.files }));',
    ].join('\n')], { env: { HOME: mkTmp('wk-kit-home-'), PATH: SYSTEM_PATH } });
    assert.strictEqual(res.status, 0, `kitOf answered, stderr: ${res.stderr}`);
    const kit = JSON.parse(res.stdout);
    same(kit.engine, REAL_ENGINE, 'engine');
    same(kit.root, REAL_ROOT, 'root');
    same(kit.files.installer, path.join(REAL_ROOT, 'jobs', 'install.js'), 'installer');
    same(kit.files.tower, path.join(REAL_ROOT, 'tower', 'start.js'), 'tower');
    same(kit.files.coreBin, path.join(REAL_ROOT, 'packages', 'core', 'bin', 'workkit.js'), 'coreBin');
  });
});
