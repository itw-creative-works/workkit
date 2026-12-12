// Tests for standards.js: `--command-link`, the `workkit` command's link made
// alone, with no repo, no terminal and no wizard (a cloud session's bootstrap).
// The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp,
} = require('../../lib/harness');
const {
  IS_WINDOWS, SYSTEM_PATH, NODE_DIR, shellPath, joinPath, nodeHomeEnv, samePath,
} = require('../../lib/platform');
const { WORKFLOW_DIR, cleanup, heal } = require('./helpers');

const COMMAND = path.join(WORKFLOW_DIR, 'workkit.js');

// A scratch machine: HOME (where ~/.local/bin is read from) with a ~/.claude,
// so a stray engine-link step would have somewhere to write.
const mkMachine = ({ localBin = true } = {}) => {
  const root = mkTmp('wf-std-');
  const home = path.join(root, 'home');
  const claude = path.join(home, '.claude');
  fs.mkdirSync(claude, { recursive: true });
  if (localBin) fs.mkdirSync(path.join(home, '.local', 'bin'), { recursive: true });
  return { root, home, claude, link: path.join(home, '.local', 'bin', 'workkit') };
};

// The machine's env, each path native, as the node it is handed to reads it.
const machineEnv = (machine) => nodeHomeEnv(machine.home, {
  ...process.env,
  PATH: joinPath(SYSTEM_PATH, NODE_DIR),
  WORKKIT_USER_DIR: path.join(machine.root, 'workflow-home'),
  WORKKIT_CLAUDE_HOME: machine.claude,
});

// The mode as a cloud bootstrap runs it: from a folder that is no git repo,
// with stdin closed, so any prompt or wizard step would have no one to answer.
// `over` is laid over the machine's env last.
const runCommandLink = (machine, over = {}) => {
  const cwd = mkTmp('wf-std-');
  const env = { ...machineEnv(machine), ...over };
  const res = heal(['--command-link'], env, { cwd });
  cleanup(cwd);
  const out = res.stdout || '';
  const err = res.stderr || '';
  return { code: res.status, out, err, output: `${out}${err}` };
};

/** Whether <link> resolves to the kit's workflow/workkit.js. */
const linksCommand = (link) => samePath(fs.realpathSync(link), fs.realpathSync(COMMAND), process.platform);

describe('standards.js: --command-link', () => {
  test('links ~/.local/bin/workkit at workflow/workkit.js, outside any repo', () => {
    const machine = mkMachine();
    const { code, output } = runCommandLink(machine);
    assert.strictEqual(code, 0, `exits 0, got: ${output}`);
    assert.ok(fs.lstatSync(machine.link, { throwIfNoEntry: false })?.isSymbolicLink(), `the command is a symlink, got: ${output}`);
    assert.strictEqual(linksCommand(machine.link), true, `and it resolves to workflow/workkit.js, got: ${fs.realpathSync(machine.link)}`);
    cleanup(machine.root);
  });

  test('a second run exits 0 and leaves the link as it was', () => {
    const machine = mkMachine();
    runCommandLink(machine);
    const first = fs.readlinkSync(machine.link);
    const { code, output } = runCommandLink(machine);
    assert.strictEqual(code, 0, `the second run exits 0, got: ${output}`);
    assert.strictEqual(fs.readlinkSync(machine.link), first, 'the link is unchanged');
    cleanup(machine.root);
  });

  // A fresh cloud HOME has no ~/.local/bin at all.
  test('a HOME with no ~/.local/bin gets the folder and the link', () => {
    const machine = mkMachine({ localBin: false });
    const { code, output } = runCommandLink(machine);
    assert.strictEqual(code, 0, `exits 0, got: ${output}`);
    assert.ok(fs.lstatSync(machine.link, { throwIfNoEntry: false })?.isSymbolicLink(), `the folder is made and the command linked in it, got: ${output}`);
    assert.strictEqual(linksCommand(machine.link), true, `resolving to workflow/workkit.js, got: ${fs.realpathSync(machine.link)}`);
    cleanup(machine.root);
  });

  // The engine address and the gh shim have their own steps; this mode is the
  // command link alone.
  test('heals nothing else: no engine address, no gh shim', () => {
    const machine = mkMachine();
    const { code, output } = runCommandLink(machine);
    assert.strictEqual(code, 0, `exits 0, got: ${output}`);
    assert.ok(!fs.existsSync(path.join(machine.claude, 'workkit')), `no ~/.claude/workkit engine link appears, got: ${output}`);
    assert.deepStrictEqual(fs.readdirSync(path.dirname(machine.link)), ['workkit'], 'and ~/.local/bin holds the command only');
    cleanup(machine.root);
  });
});

describe('standards.js --command-link: a time variable outside the rule', () => {
  test('WORKKIT_PAGES_TIMEOUT=abc: the refusal line alone on stderr, no stack, exit 1, no link made', () => {
    const machine = mkMachine();
    const { code, out, err } = runCommandLink(machine, { WORKKIT_PAGES_TIMEOUT: 'abc' });
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(out, '', 'nothing on stdout');
    assert.match(err, /^.*WORKKIT_PAGES_TIMEOUT must be a positive whole number of milliseconds, got abc\n$/, 'the one line');
    assert.strictEqual(fs.existsSync(machine.link), false, 'no link made');
    cleanup(machine.root);
  });
});

describe('standards.js --command-link: a HOME no cygpath can read', () => {
  // The mode reads HOME through kitOf before any repo or git. PATH is node's
  // folder alone: Git's usr/bin, where cygpath lives, is left off.
  test('a HOME in the shell\'s spelling with no cygpath on PATH: the one line naming HOME and the fix, exit 1, no stack', {
    skip: !IS_WINDOWS && 'off Windows a home is never handed to cygpath',
  }, () => {
    const machine = mkMachine();
    const home = shellPath(machine.home);
    const { code, out, err } = runCommandLink(machine, { HOME: home, PATH: NODE_DIR });
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(out, '', 'nothing on stdout');
    assert.strictEqual(err, `workkit: cannot read HOME (${home}): cygpath could not convert it (ENOENT); start the command from Git Bash, or set HOME to a drive path (C:/Users/name)\n`, 'the one line');
    assert.doesNotMatch(err, /^ {4}at /m, `no stack line, got: ${err}`);
    cleanup(machine.root);
  });
});

describe('standards.js: a WORKKIT_USER_DIR no cygpath can read', () => {
  // --engine-link builds the heal's run, whose machine folder is user-dir.js's
  // read, before any repo. PATH is node's folder alone, so no cygpath starts.
  test('a WORKKIT_USER_DIR in the shell\'s spelling with no cygpath on PATH: the one line naming WORKKIT_USER_DIR and the fix, exit 1, no stack', {
    skip: !IS_WINDOWS && 'off Windows a machine folder is never handed to cygpath',
  }, () => {
    const machine = mkMachine();
    const folder = shellPath(path.join(machine.root, 'workflow-home'));
    const cwd = mkTmp('wf-std-');
    const res = heal(['--engine-link'], { ...machineEnv(machine), WORKKIT_USER_DIR: folder, PATH: NODE_DIR }, { cwd });
    cleanup(cwd);
    const out = res.stdout || '';
    const err = res.stderr || '';
    assert.strictEqual(res.status, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(out, '', 'nothing on stdout');
    assert.strictEqual(err, `workkit: cannot read WORKKIT_USER_DIR (${folder}): cygpath could not convert it (ENOENT); start the command from Git Bash, or set WORKKIT_USER_DIR to a drive path (C:/Users/name)\n`, 'the one line');
    assert.doesNotMatch(err, /^ {4}at /m, `no stack line, got: ${err}`);
    cleanup(machine.root);
  });
});
