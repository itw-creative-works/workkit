// Tests for workflow/lib/run.js: the one Node home for starting a program. The
// Windows rules are answered on every machine, since launchOf takes the platform
// and the parent env; the last cases start real programs here.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, mkTmp, SPAWN_TIMEOUT } = require('../lib/harness');
const {
  IS_WINDOWS, NODE_DIR, SYSTEM_PATH, RUN_JS, joinPath, asWindows,
} = require('../lib/platform');
const { launchOf, windowsQuoted, spawnSync, execFileSync } = require('../../workflow/lib/run');

// A Windows parent's env: what a child of it needs to start cmd.exe and keep a temp folder.
const WIN_PARENT = {
  Path: 'C:\\Windows\\system32',
  ComSpec: 'C:\\Windows\\system32\\cmd.exe',
  SystemRoot: 'C:\\Windows',
  LOCALAPPDATA: 'C:\\Users\\x\\AppData\\Local',
  PATHEXT: '.COM;.EXE;.BAT;.CMD',
  TEMP: 'C:\\Users\\x\\AppData\\Local\\Temp',
  TMP: 'C:\\Users\\x\\AppData\\Local\\Temp',
};

const onWin32 = (cmd, args, options, parentEnv = WIN_PARENT) => launchOf(cmd, args, options, { platform: 'win32', parentEnv });

/** run.js as Windows loads it: this one on Windows, elsewhere a fresh copy loaded under a faked win32. */
const win32Run = (t) => {
  if (IS_WINDOWS) return require(RUN_JS);
  const kept = require.cache[RUN_JS];
  delete require.cache[RUN_JS];
  try {
    return asWindows(t, () => require(RUN_JS));
  } finally {
    require.cache[RUN_JS] = kept;
  }
};

// A shell script and a node script, as a `#!` line opens each.
const SH_SCRIPT = '#!/bin/sh\nexit 0\n';
const NODE_SCRIPT = '#!/usr/bin/env node\nprocess.exit(0);\n';

/** Write `name` into `dir` (made when missing) holding `text`, empty by default. */
const put = (dir, name, text = '') => {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, text);
  return file;
};

/** A scratch Git Bash: its folder and its bash.exe. */
const gitBash = (root) => {
  const dir = path.join(root, 'Git', 'usr', 'bin');
  return { dir, bash: put(dir, 'bash.exe') };
};

/** Every value `env` holds under `key`, matched without case as Windows does. */
const valuesOf = (env, key) => Object.keys(env).filter((k) => k.toLowerCase() === key.toLowerCase()).map((k) => env[k]);

const ARGS = ['api', 'labels[]=x', 'a b'];
const QUOTED = ['"api"', '"labels[]=x"', '"a b"'];

describe('run.js: launchOf off Windows', () => {
  test('on darwin and linux the launch is the input, args and options unchanged', () => {
    const dir = mkTmp('wk-run-');
    put(dir, 'gh', SH_SCRIPT);
    for (const platform of ['darwin', 'linux']) {
      const options = { env: { PATH: dir }, cwd: dir };
      const launch = launchOf('gh', [...ARGS], options, { platform, parentEnv: WIN_PARENT });
      assert.deepStrictEqual(launch, { file: 'gh', args: ARGS, options: { env: { PATH: dir }, cwd: dir } }, `${platform}: untouched`);
    }
  });
});

describe('run.js: launchOf on win32', () => {
  test('a #! script first on PATH runs through Git Bash, ahead of a later gh.exe', () => {
    const root = mkTmp('wk-run-');
    const script = put(path.join(root, 'shim'), 'gh', SH_SCRIPT);
    put(path.join(root, 'gh-cli'), 'gh.exe');
    const { dir, bash } = gitBash(root);
    const launch = onWin32('gh', ARGS, { env: { PATH: [path.join(root, 'shim'), path.join(root, 'gh-cli'), dir].join(';') } });
    assert.strictEqual(launch.file, bash, 'Git Bash starts the shim');
    assert.deepStrictEqual(launch.args, [`"${script}"`, ...QUOTED], 'the script path first, every argument quoted');
    assert.strictEqual(launch.options.windowsVerbatimArguments, true, 'handed over verbatim');
  });

  test('a dir holding only gh.exe: that file, every argument quoted, verbatim', () => {
    const root = mkTmp('wk-run-');
    const exe = put(path.join(root, 'gh-cli'), 'gh.exe');
    const launch = onWin32('gh', ARGS, { env: { PATH: path.join(root, 'gh-cli') } });
    assert.strictEqual(launch.file, exe, 'the exe itself');
    assert.deepStrictEqual(launch.args, QUOTED, 'every argument quoted');
    assert.strictEqual(launch.options.windowsVerbatimArguments, true, 'handed over verbatim');
  });

  test('npm: a #! npm beside npm.cmd runs through Git Bash; npm.cmd alone runs through ComSpec', () => {
    const root = mkTmp('wk-run-');
    const { dir, bash } = gitBash(root);
    const both = path.join(root, 'both');
    const script = put(both, 'npm', SH_SCRIPT);
    put(both, 'npm.cmd');
    const shim = onWin32('npm', ['--version'], { env: { PATH: [both, dir].join(';') } });
    assert.strictEqual(shim.file, bash, 'the bare name wins its folder, so Git Bash starts it');
    assert.deepStrictEqual(shim.args, [`"${script}"`, '"--version"'], 'the script, then its argument');

    const cmd = put(path.join(root, 'cmd-only'), 'npm.cmd');
    const batch = onWin32('npm', ['--version'], { env: { PATH: path.join(root, 'cmd-only') } });
    assert.strictEqual(batch.file, 'C:\\Windows\\system32\\cmd.exe', "the parent's ComSpec");
    assert.strictEqual(batch.args.join(' '), `/d /s /c "${cmd} ^^^"--version^^^""`, 'one quoted line for cmd.exe, the argument escaped twice');
    assert.strictEqual(batch.options.windowsVerbatimArguments, true, 'handed over verbatim');
  });

  test("bash is Git Bash: System32's and a WindowsApps bash.exe are passed over", () => {
    const root = mkTmp('wk-run-');
    const systemRoot = path.join(root, 'Windows');
    const system32 = path.join(systemRoot, 'System32');
    put(system32, 'bash.exe');
    const apps = path.join(root, 'Users', 'x', 'AppData', 'Local', 'Microsoft', 'WindowsApps');
    put(apps, 'bash.exe');
    const { dir, bash } = gitBash(root);
    const launch = onWin32('bash', ['-c', 'true'], { env: { PATH: [system32, apps, dir].join(';') } },
      { ...WIN_PARENT, SystemRoot: systemRoot, LOCALAPPDATA: path.join(root, 'Users', 'x', 'AppData', 'Local') });
    assert.strictEqual(launch.file, bash, 'the later Git Bash, never WSL');
  });

  test('a folder is passed over by its SystemRoot prefix, without case, never by its name', () => {
    const root = mkTmp('wk-run-');
    const systemRoot = path.join(root, 'Windows');
    const wsl = path.join(systemRoot, 'Sysnative');
    put(wsl, 'bash.exe');
    const lookalike = path.join(root, 'tools', 'System32');
    const bash = put(lookalike, 'bash.exe');
    const launch = onWin32('bash', [], { env: { PATH: [wsl, lookalike].join(';') } },
      { ...WIN_PARENT, SystemRoot: systemRoot.toUpperCase() });
    assert.strictEqual(launch.file, bash, 'a System32 outside SystemRoot is Git Bash; a folder under it of any name is not');
  });

  test('a PATH entry in quotes is read without them', () => {
    const root = mkTmp('wk-run-');
    const { dir, bash } = gitBash(root);
    assert.strictEqual(onWin32('bash', [], { env: { PATH: `"${dir}"` } }).file, bash, 'Git Bash in a quoted entry');
    const exe = put(path.join(root, 'gh-cli'), 'gh.exe');
    assert.strictEqual(onWin32('gh', [], { env: { PATH: `"${path.dirname(exe)}"` } }).file, exe, 'a program in a quoted entry');
  });

  test('with no bash.exe on PATH, the bash.exe in bin beside git.exe is Git Bash', () => {
    const root = mkTmp('wk-run-');
    const cmdDir = path.join(root, 'Git', 'cmd');
    put(cmdDir, 'git.exe');
    const bash = put(path.join(root, 'Git', 'bin'), 'bash.exe');
    assert.strictEqual(onWin32('bash', ['-c', 'true'], { env: { PATH: cmdDir } }).file, bash, 'Git\\cmd gives Git\\bin\\bash.exe');
  });

  test('with Git Bash nowhere, a #! npm is passed over for the npm.cmd beside it, its argument escaped twice', () => {
    const root = mkTmp('wk-run-');
    const both = path.join(root, 'both');
    put(both, 'npm', SH_SCRIPT);
    const cmd = put(both, 'npm.cmd');
    const launch = onWin32('npm', ['--version'], { env: { PATH: both } });
    assert.strictEqual(launch.file, WIN_PARENT.ComSpec, 'cmd.exe starts the npm.cmd');
    assert.strictEqual(launch.args[3], `"${cmd} ^^^"--version^^^""`, 'the npm.cmd line');
  });

  test('with Git Bash nowhere, bash by name and a #! file by path fail loudly, naming Git Bash', () => {
    const root = mkTmp('wk-run-');
    const empty = path.join(root, 'empty');
    fs.mkdirSync(empty);
    assert.throws(() => onWin32('bash', ['-c', 'true'], { env: { PATH: empty } }), { message: /Git Bash not found/ }, 'bash by name throws');
    const script = put(path.join(root, 'kit', 'bin'), 'workkit', SH_SCRIPT);
    assert.throws(() => onWin32(script, ['test'], { env: { PATH: empty } }), { message: /Git Bash not found/ }, 'a #! file by path throws');
  });

  test('an extensionless file with no #! line is passed over for the gh.exe beside it', () => {
    const root = mkTmp('wk-run-');
    const dir = path.join(root, 'gh-cli');
    put(dir, 'gh', 'not a script\n');
    const exe = put(dir, 'gh.exe');
    assert.strictEqual(onWin32('gh', ARGS, { env: { PATH: dir } }).file, exe, 'the exe, not the plain file');
  });

  test('a #! script and gh.exe in one folder: the bare name wins, through Git Bash', () => {
    const root = mkTmp('wk-run-');
    const dir = path.join(root, 'shim');
    const script = put(dir, 'gh', SH_SCRIPT);
    put(dir, 'gh.exe');
    const { dir: bashDir, bash } = gitBash(root);
    const launch = onWin32('gh', ARGS, { env: { PATH: [dir, bashDir].join(';') } });
    assert.strictEqual(launch.file, bash, 'Git Bash starts the bare name');
    assert.strictEqual(launch.args[0], `"${script}"`, 'the script first');
  });

  test('a node #! line launches through this node, script first; any other #! through Git Bash', () => {
    const root = mkTmp('wk-run-');
    const envDir = path.join(root, 'env-node');
    const viaEnv = put(envDir, 'tool', NODE_SCRIPT);
    const viaPath = put(path.join(root, 'path-node'), 'tool', '#!/usr/local/bin/node\n');
    // The line a Git Bash spelling of a Windows node.exe makes, as stubToolJs writes one there.
    const viaExe = put(path.join(root, 'exe-node'), 'tool', '#!/c/hostedtoolcache/windows/node/22.22.0/x64/node.exe\n');
    const other = put(path.join(root, 'other'), 'tool', '#!/usr/bin/env nodejs\n');
    const { dir, bash } = gitBash(root);
    const byEnv = onWin32('tool', ARGS, { env: { PATH: [envDir, dir].join(';') } });
    assert.strictEqual(byEnv.file, process.execPath, '#!/usr/bin/env node runs under this node');
    assert.deepStrictEqual(byEnv.args, [`"${viaEnv}"`, ...QUOTED], 'the script first, every argument quoted');
    assert.strictEqual(onWin32(viaPath, [], { env: { PATH: dir } }).file, process.execPath, 'a path ending /node runs under this node');
    assert.strictEqual(onWin32(viaExe, [], { env: { PATH: dir } }).file, process.execPath, 'a path ending /node.exe runs under this node');
    const viaUpper = put(path.join(root, 'upper-node'), 'tool', '#!/c/nodejs/NODE.EXE\n');
    assert.strictEqual(onWin32(viaUpper, [], { env: { PATH: dir } }).file, process.execPath, 'a path ending /NODE.EXE runs under this node');
    assert.strictEqual(onWin32(other, [], { env: { PATH: dir } }).file, bash, 'any other #! line runs through Git Bash');
    assert.strictEqual(onWin32('tool', [], { env: { PATH: envDir } }).file, process.execPath, 'a node script needs no Git Bash');
  });

  test('the kit\'s own gh, whose line 2 hands it from sh to node, launches through this node: --, the script, then every argument', () => {
    const gh = path.join(__dirname, '..', '..', 'workflow', 'identity', 'gh');
    const { dir } = gitBash(mkTmp('wk-run-'));
    const launch = onWin32(gh, ARGS, { env: { PATH: dir } });
    assert.strictEqual(launch.file, process.execPath, 'this node starts it, no Git Bash between');
    assert.deepStrictEqual(launch.args, ['"--"', `"${gh}"`, ...QUOTED]);
  });

  test('an env of only PATH takes what a Windows child needs from the parent; a given value wins', () => {
    const root = mkTmp('wk-run-');
    const ghDir = path.join(root, 'gh-cli');
    const exe = put(ghDir, 'gh.exe');
    const bare = onWin32('gh', [], { env: { PATH: ghDir } });
    for (const key of ['ComSpec', 'SystemRoot', 'PATHEXT', 'TEMP', 'TMP']) {
      assert.deepStrictEqual(valuesOf(bare.options.env, key), [WIN_PARENT[key]], `${key} from the parent`);
    }
    assert.deepStrictEqual(valuesOf(bare.options.env, 'PATH'), [ghDir], 'the given PATH kept');

    const given = onWin32('gh', [], { env: { PATH: ghDir, comspec: 'D:\\mine\\cmd.exe' } });
    assert.deepStrictEqual(valuesOf(given.options.env, 'ComSpec'), ['D:\\mine\\cmd.exe'], 'the given ComSpec, matched without case, wins');

    const fromParent = onWin32('gh', [], { env: { FOO: '1' } }, { ...WIN_PARENT, Path: ghDir });
    assert.strictEqual(fromParent.file, exe, "with no PATH given, the parent's Path is searched");
  });

  test('a name given in two cases is read as Node hands it the child: the first in sorted order', () => {
    const root = mkTmp('wk-run-');
    const lower = path.join(root, 'lower');
    put(lower, 'gh.exe');
    const upper = path.join(root, 'upper');
    const exe = put(upper, 'gh.exe');
    assert.strictEqual(onWin32('gh', [], { env: { Path: lower, PATH: upper } }).file, exe, 'PATH sorts before Path');
    assert.strictEqual(onWin32('gh', [], { env: { FOO: '1' } }, { ...WIN_PARENT, Path: lower, PATH: upper }).file, exe, "the parent's PATH the same way");
    const tool = path.join(root, 'tool');
    put(tool, 'tool.cmd');
    const batch = onWin32('tool', [], { env: { PATH: tool, comspec: 'D:\\b\\cmd.exe', ComSpec: 'D:\\a\\cmd.exe' } });
    assert.strictEqual(batch.file, 'D:\\a\\cmd.exe', 'ComSpec sorts before comspec');
  });

  test('a .cmd line escapes every cmd.exe metacharacter, so no argument ends early or chains a command', () => {
    const root = mkTmp('wk-run-');
    const cmd = put(root, 'tool.cmd');
    const line = onWin32('tool', ['a"b & calc'], { env: { PATH: root } }).args[3];
    assert.strictEqual(line, `"${cmd} ^"a\\^"b ^& calc^""`, 'quoted, then each metacharacter escaped');
    assert.doesNotMatch(line.slice(1, -1), /[^^]"/, `no unescaped quote inside the line, got: ${line}`);
  });

  test("an npm cmd-shim's argument is escaped twice, since the shim's %* parses the line again", () => {
    const line = onWin32('C:\\p\\node_modules\\.bin\\tool.cmd', ['a"b & calc'], {}).args[3];
    assert.strictEqual(line, '"C:\\p\\node_modules\\.bin\\tool.cmd ^^^"a\\^^^"b ^^^& calc^^^""', 'each metacharacter carries a doubled caret escape');
  });

  test("npm.cmd's argument is escaped twice, since its %* parses the line again", () => {
    const line = onWin32('C:\\Program Files\\nodejs\\npm.cmd', ['a"b & calc'], {}).args[3];
    assert.strictEqual(line, '"C:\\Program^ Files\\nodejs\\npm.cmd ^^^"a\\^^^"b ^^^& calc^^^""', 'the command escaped once, the argument twice');
  });

  test("npx.cmd's argument is escaped twice, since its %* parses the line again", () => {
    const line = onWin32('C:\\Program Files\\nodejs\\npx.cmd', ['a"b & calc'], {}).args[3];
    assert.strictEqual(line, '"C:\\Program^ Files\\nodejs\\npx.cmd ^^^"a\\^^^"b ^^^& calc^^^""', 'the command escaped once, the argument twice');
  });

  test('npm.cmd is matched by file name in any folder and any letter case', () => {
    const line = onWin32('D:\\tools\\NPM.CMD', ['a"b & calc'], {}).args[3];
    assert.strictEqual(line, '"D:\\tools\\NPM.CMD ^^^"a\\^^^"b ^^^& calc^^^""', 'the argument escaped twice');
  });

  test('a name only like npm.cmd, npm.bat, and another .cmd beside npm.cmd keep the single escape', () => {
    // A batch file that reads %1 itself would see a second escape's carets.
    for (const file of ['C:\\nodejs\\xnpm.cmd', 'C:\\nodejs\\npm.bat', 'C:\\nodejs\\tool.cmd']) {
      const line = onWin32(file, ['a"b & calc'], {}).args[3];
      assert.strictEqual(line, `"${file} ^"a\\^"b ^& calc^""`, `${file}: escaped once`);
    }
  });

  test('a .cmd in a folder with a space stays one command word: each space and metacharacter escaped, no quotes', () => {
    const line = onWin32('C:\\Program Files (x86)\\nodejs\\npm.cmd', ['a b'], {}).args[3];
    assert.strictEqual(line, '"C:\\Program^ Files^ ^(x86^)\\nodejs\\npm.cmd ^^^"a b^^^""', 'the command escaped, the argument quoted and escaped twice');
  });

  test('argv0 is the quoted program unless the caller passes one', () => {
    const root = mkTmp('wk-run-');
    const exe = put(root, 'gh.exe');
    assert.strictEqual(onWin32('gh', [], { env: { PATH: root } }).options.argv0, `"${exe}"`, 'the program, quoted');
    assert.strictEqual(onWin32('gh', [], { env: { PATH: root }, argv0: 'gh' }).options.argv0, 'gh', "the caller's own");
  });

  test('a name found on no PATH dir is left as given', () => {
    const root = mkTmp('wk-run-');
    put(path.join(root, 'gh-cli'), 'gh.exe');
    const launch = onWin32('no-such-tool', ['x'], { env: { PATH: path.join(root, 'gh-cli') } });
    assert.strictEqual(launch.file, 'no-such-tool', 'the start fails as it would have');
  });

  test('a bare name PATH lacks is never read as a #! script in the current folder', () => {
    const root = mkTmp('wk-run-');
    put(root, 'no-such-tool', NODE_SCRIPT);
    const was = process.cwd();
    process.chdir(root);
    try {
      const launch = onWin32('no-such-tool', ['x'], { env: { PATH: path.join(root, 'empty') } });
      assert.strictEqual(launch.file, 'no-such-tool', 'the bare name, so the start fails as it would have');
      assert.deepStrictEqual(launch.args, ['"x"'], 'its arguments alone');
    } finally {
      process.chdir(was);
    }
  });

  test('an absolute path to an extensionless #! file runs through Git Bash', () => {
    const root = mkTmp('wk-run-');
    const script = put(path.join(root, 'kit', 'bin'), 'workkit', SH_SCRIPT);
    const { dir, bash } = gitBash(root);
    const launch = onWin32(script, ['test'], { env: { PATH: dir } });
    assert.strictEqual(launch.file, bash, 'Git Bash starts it');
    assert.deepStrictEqual(launch.args, [`"${script}"`, '"test"'], 'the script path first');
  });
});

describe('run.js: windowsQuoted', () => {
  test('a value comes back one quoted argument, its quotes and trailing backslashes escaped', () => {
    assert.strictEqual(windowsQuoted('labels[]=x'), '"labels[]=x"', 'brackets kept whole');
    assert.strictEqual(windowsQuoted('a"b'), '"a\\"b"', 'an inner quote escaped');
    assert.strictEqual(windowsQuoted('C:\\dir\\'), '"C:\\dir\\\\"', 'a trailing backslash doubled');
  });
});

describe('run.js: the three calls on a Windows launch with no Git Bash', () => {
  test('spawnSync answers a failed start, execFileSync throws it and spawn errors, each naming Git Bash', async (t) => {
    // Nothing starts: with no Git Bash on the child PATH, launchOf refuses before any start.
    const run = win32Run(t);
    const options = { env: { PATH: mkTmp('wk-run-') } };
    const res = run.spawnSync('bash', ['-c', 'true'], options);
    assert.match(res.error?.message, /Git Bash not found/, `the refusal in error, got: ${res.error}`);
    assert.strictEqual(res.error.code, 'ENOENT', 'its code');
    for (const [key, want] of [['pid', 0], ['status', null], ['signal', null], ['output', null], ['stdout', undefined], ['stderr', undefined]]) {
      assert.strictEqual(res[key], want, `${key} as child_process answers a failed start`);
    }
    assert.throws(() => run.execFileSync('bash', ['-c', 'true'], options), { message: /Git Bash not found/, code: 'ENOENT', status: null }, 'execFileSync throws the refusal, its code, and the result riding the error as child_process puts it');
    const err = await new Promise((resolve) => run.spawn('bash', ['-c', 'true'], options).on('error', resolve));
    assert.match(err.message, /Git Bash not found/, `the child errors, got: ${err.message}`);
  });
});

describe('run.js: real starts on this machine', () => {
  test('the platform is read once at load: faking process.platform later changes no start', (t) => {
    // npm is a #! script beside a .cmd on Windows: the other platform's launch fails it.
    const options = { env: { PATH: joinPath(NODE_DIR, SYSTEM_PATH) }, encoding: 'utf8', timeout: SPAWN_TIMEOUT };
    t.mock.property(process, 'platform', IS_WINDOWS ? 'darwin' : 'win32');
    const res = spawnSync('npm', ['--version'], options);
    assert.doesNotThrow(() => execFileSync('npm', ['--version'], options), 'execFileSync took the load-time launch');
    assert.strictEqual(res.status, 0, `spawnSync took the load-time launch, error: ${res.error || ''} stderr: ${res.stderr}`);
  });

  test('an argument reaches node whole, never globbed', () => {
    // A file the glob would match, so a shell in the way would show.
    const dir = mkTmp('wk-run-');
    put(dir, 'aXb');
    const res = spawnSync('node', ['-e', 'console.log(process.argv[1])', 'a*b'], { cwd: dir, encoding: 'utf8', timeout: SPAWN_TIMEOUT });
    assert.strictEqual(res.status, 0, `node ran, error: ${res.error || ''} stderr: ${res.stderr}`);
    assert.strictEqual(res.stdout.trim(), 'a*b', 'the argument as given');
  });

  test('npm starts from an env holding only PATH', () => {
    // npm's own folder and the system tools: no machine shim that needs more env.
    const res = spawnSync('npm', ['--version'], {
      env: { PATH: joinPath(NODE_DIR, SYSTEM_PATH) }, encoding: 'utf8', timeout: SPAWN_TIMEOUT,
    });
    assert.strictEqual(res.status, 0, `npm answered, error: ${res.error || ''} stderr: ${res.stderr}`);
    assert.match(res.stdout.trim(), /^\d+\.\d+\.\d+/, `a version, got: ${JSON.stringify(res.stdout)}`);
  });

  test('with Git Bash hidden, npm.cmd sets a value holding a quote and an ampersand whole',
    { skip: !IS_WINDOWS && 'npm.cmd and cmd.exe run only on Windows' }, () => {
      // Node's folder alone: no bash.exe or git.exe, so the starter falls to npm.cmd.
      const dir = mkTmp('wk-run-');
      const pkg = put(dir, 'package.json', `${JSON.stringify({ name: 'scratch', version: '1.0.0' })}\n`);
      const options = { cwd: dir, env: { PATH: NODE_DIR, NODE_DISABLE_COMPILE_CACHE: '1' }, encoding: 'utf8', timeout: SPAWN_TIMEOUT };
      const args = ['pkg', 'set', 'k=a"b & c'];
      const launch = launchOf('npm', args, options, { platform: 'win32', parentEnv: process.env });
      assert.match(launch.file, /cmd\.exe$/i, `cmd.exe starts npm.cmd, got: ${launch.file}`);
      const res = spawnSync('npm', args, options);
      assert.strictEqual(res.status, 0, `npm pkg set ran, error: ${res.error || ''} stderr: ${res.stderr}`);
      assert.strictEqual(JSON.parse(fs.readFileSync(pkg, 'utf8')).k, 'a"b & c', 'the value as given');
    });
});
