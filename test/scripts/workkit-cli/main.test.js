// Tests for workflow/workkit.js and workflow/workkit/main.js, the entry: the help
// and its text, the refusal of an unknown word, each argument handed on as typed
// through the links a machine reaches the command by, a kit missing one of the
// command's own files, a reader that leaves before the command or a program it
// starts has printed, and the entry started by its own path.
// The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, run,
} = require('../../lib/harness');
const {
  IS_WINDOWS, SYSTEM_PATH, NODE_DIR, joinPath, shellPath, samePath, skipWithoutFileLink, spawn,
} = require('../../lib/platform');
const { recordArgvJs, readArgv } = require('../../lib/argv-log');
const { recordingNode } = require('../../lib/node-fakes');
const {
  CLI, SLUG, HELP, mkWorld, runCli, mkKit, mkRepo,
} = require('./helpers');

const lines = (text) => text.split('\n').filter(Boolean);

describe('workkit: the help', () => {
  test('help, -h, --help, no argument and an empty one print the help on stdout, exit 0', () => {
    const world = mkWorld();
    for (const args of [[], ['help'], ['-h'], ['--help'], ['']]) {
      const { code, out, err } = runCli(world, args);
      assert.strictEqual(code, 0, `[${args.join(' ')}] exits 0, got: ${out}${err}`);
      assert.strictEqual(out, HELP, `[${args.join(' ')}] prints the help`);
      assert.strictEqual(err, '', `[${args.join(' ')}] prints nothing on stderr`);
    }
  });

  test('an unknown word: the error, an empty line and the help on stderr, nothing on stdout, exit 1', () => {
    const world = mkWorld();
    const { code, out, err } = runCli(world, ['nope']);
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(out, '', 'nothing on stdout');
    assert.strictEqual(err, `✖ unknown command nope\n\n${HELP}`, 'the error, the empty line, the help');
  });
});

describe('workkit: the arguments a routed program gets', () => {
  test('through ~/.local/bin/workkit, a link to the engine link\'s workkit.js, the kit behind them runs, each argument as typed', { skip: skipWithoutFileLink() }, () => {
    const world = mkWorld();
    const { kit } = mkKit(SLUG);
    const argvLog = path.join(world.root, 'prove-argv.log');
    const whereLog = path.join(world.root, 'prove-file');
    fs.writeFileSync(path.join(kit, 'workflow', 'prove.js'), [
      recordArgvJs(JSON.stringify(argvLog)),
      `require('fs').writeFileSync(${JSON.stringify(whereLog)}, __filename);`,
      'process.exit(3);',
    ].join('\n'));
    fs.mkdirSync(world.claudeHome, { recursive: true });
    fs.mkdirSync(world.localBin, { recursive: true });
    fs.symlinkSync(path.join(kit, 'workflow'), world.engineLink, 'junction');
    fs.symlinkSync(path.join(world.engineLink, 'workkit.js'), world.link, 'file');
    const typed = ['a b', "it's", '', 'say "hi"', '$HOME', '*'];
    const { code, out, err } = runCli(world, ['prove', ...typed], { script: world.link });
    assert.strictEqual(code, 3, `the program's own code, got: ${out}${err}`);
    assert.deepStrictEqual(readArgv(argvLog), [typed], 'each argument as typed, one call');
    const ran = fs.readFileSync(whereLog, 'utf8');
    const wanted = fs.realpathSync(path.join(kit, 'workflow', 'prove.js'));
    assert.strictEqual(samePath(ran, wanted, process.platform), true, `the kit behind the links ran, got: ${ran}`);
  });
});

describe('workkit: a kit missing one of the command\'s own files', () => {
  test('a verb routed through the missing file gives the one line and 1; help, which needs it not, still runs', () => {
    const world = mkWorld();
    const { kit, script } = mkKit(SLUG);
    const missing = path.join(kit, 'workflow', 'workkit', 'verbs.js');
    fs.rmSync(missing);
    const { code, out, err } = runCli(world, ['prove'], { script });
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(out, '', 'nothing on stdout');
    assert.strictEqual(lines(err).length, 1, `one line, got: ${err}`);
    const said = lines(err)[0].replace(/^✖ /, '').match(/^workkit: the kit is incomplete: (.+) is missing$/);
    assert.notStrictEqual(said, null, `the incomplete-kit line, got: ${err}`);
    assert.strictEqual(samePath(said[1], missing, process.platform), true, `it names ${missing}, got: ${said[1]}`);
    const help = runCli(world, ['help'], { script });
    assert.strictEqual(help.code, 0, `help exits 0, got: ${help.said}`);
    assert.strictEqual(help.out, HELP, 'and prints the help');
  });
});

describe('workkit: a HOME no cygpath can read', () => {
  // PATH is node's folder alone: Git's usr/bin, where cygpath lives, is left off.
  test('a HOME in the shell\'s spelling with no cygpath on PATH: the one line naming HOME and the fix, exit 1, no stack', {
    skip: !IS_WINDOWS && 'off Windows a home is never handed to cygpath',
  }, () => {
    const world = mkWorld();
    const home = shellPath(world.home);
    // help prints before the kit is read, so a command that reads the home asks it.
    const { code, out, err } = runCli(world, ['state'], { env: { HOME: home, PATH: NODE_DIR } });
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(out, '', 'nothing on stdout');
    assert.strictEqual(err, `workkit: cannot read HOME (${home}): cygpath could not convert it (ENOENT); start the command from Git Bash, or set HOME to a drive path (C:/Users/name)\n`, 'the one line');
    assert.doesNotMatch(err, /^ {4}at /m, `no stack line, got: ${err}`);
  });
});

describe('workkit: a kit under a folder whose name holds an apostrophe', () => {
  // Probed once: a system that refuses the name cannot answer the case.
  const refused = (() => {
    try {
      fs.mkdirSync(path.join(mkTmp('wk-main-apos-'), "it's probe"));
      return false;
    } catch (err) {
      return `this system refuses a folder named with an apostrophe (${err.code})`;
    }
  })();

  test('a missing file of the command\'s own: the one incomplete-kit line naming its path, exit 1, no stack', { skip: refused }, () => {
    const world = mkWorld();
    const { kit } = mkKit(SLUG);
    const moved = path.join(mkTmp('wk-main-apos-'), "it's kit");
    fs.renameSync(kit, moved);
    const missing = path.join(moved, 'workflow', 'workkit', 'verbs.js');
    fs.rmSync(missing);
    const { code, out, err } = runCli(world, ['prove'], { script: path.join(moved, 'workflow', 'workkit.js') });
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(lines(err).length, 1, `one line and no stack, got: ${err}`);
    const said = lines(err)[0].replace(/^✖ /, '').match(/^workkit: the kit is incomplete: (.+) is missing$/);
    assert.notStrictEqual(said, null, `the incomplete-kit line, got: ${err}`);
    assert.strictEqual(samePath(said[1], missing, process.platform), true, `it names ${missing}, got: ${said[1]}`);
  });
});

describe('workkit: the caller\'s environment and its reader', () => {
  const NO_LOG = /^· log: no hooks log at (.+) yet; the first hook fire writes it\n$/;

  test('WORKKIT_QUIET=1 in the caller\'s environment does not quiet the command: its skip line still prints', () => {
    const world = mkWorld();
    const plain = runCli(world, ['log']);
    const quieted = runCli(world, ['log'], { env: { WORKKIT_QUIET: '1' } });
    for (const [what, res] of [['plain', plain], ['WORKKIT_QUIET=1', quieted]]) {
      assert.strictEqual(res.code, 0, `${what}: exit 0, got: ${res.said}`);
      const named = res.out.match(NO_LOG);
      assert.notStrictEqual(named, null, `${what}: the skip line, got: ${JSON.stringify(res.out)}`);
      assert.strictEqual(samePath(named[1], path.join(world.workflowHome, 'hooks.log'), process.platform), true, `${what}: it names the hooks log, got: ${named[1]}`);
    }
  });

  /** `workkit <args>` from <cwd>, the reader of its stdout closed by <leave>: its code, and all it said on stderr. */
  const cutShort = async (world, args, leave, cwd = world.root) => {
    const child = spawn(process.execPath, [CLI, ...args], { cwd, env: world.env, stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { err += chunk; });
    leave(child.stdout);
    const { status } = await new Promise((resolve) => { child.once('close', (code, signal) => resolve({ status: code ?? signal })); });
    return { status, err };
  };

  test('a reader that closes after the first chunk: the command ends with 141, and says nothing of it on stderr', async () => {
    const world = mkWorld();
    fs.mkdirSync(world.workflowHome, { recursive: true });
    const count = 200000;
    fs.writeFileSync(path.join(world.workflowHome, 'hooks.log'), Array.from({ length: count }, (_, i) => `hook line ${i}\n`).join(''));
    const end = await cutShort(world, ['log', '-n', String(count)], (stdout) => stdout.once('data', () => stdout.destroy()));
    assert.deepStrictEqual(end, { status: 141, err: '' }, '141, and no EPIPE and no stack on stderr');
  });

  // The reader is gone before the program prints, since each of these prints less than a pipe holds.
  for (const [how, args] of [
    ['writes to the descriptor and prints the error its top caught', ['awake']],
    ['writes to the descriptor with no catch around it', ['work', 'show']],
    ['writes through process.stdout', ['state']],
  ]) {
    test(`a program the command starts that ${how} (workkit ${args.join(' ')}), its reader gone: 141, and nothing of it on stderr`, async () => {
      const end = await cutShort(mkWorld(), args, (stdout) => stdout.destroy(), mkRepo({ optIn: true }));
      assert.deepStrictEqual(end, { status: 141, err: '' }, '141, and no EPIPE and no stack on stderr');
    });
  }
});

describe('workkit.js started by its own path', () => {
  const NOT_HERE = IS_WINDOWS && 'Windows starts a .js file by its extension, never by its #! line or a mode';

  test('it runs as a program, under the first node on PATH', { skip: NOT_HERE }, () => {
    const bin = mkTmp('wk-main-bin-');
    const log = path.join(bin, 'node-argv.log');
    recordingNode(bin, { log });
    const res = run(CLI, ['help'], { env: { HOME: mkTmp('wk-main-home-'), PATH: joinPath(bin, SYSTEM_PATH) } });
    assert.strictEqual(res.status, 0, `exit 0, got: ${res.output}`);
    assert.strictEqual(res.stdout, HELP, 'the help');
    assert.deepStrictEqual(readArgv(log), [[CLI, 'help']], 'the node first on PATH ran the entry, once');
  });
});
