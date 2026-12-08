// Tests for the help flag after a workkit command (workflow/workkit/main.js and
// workflow/workkit/help.js): -h or --help after a listed command prints its map
// entries and runs nothing, a bare `help` there is a value, the words after a bare
// `--` are the command's, and usage() answers every listed command and verb.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, WORKKIT_DIR: W } = require('../../lib/harness');
const { NODE_DIR, joinPath } = require('../../lib/platform');
const { readArgv, fmtCalls } = require('../../lib/argv-log');
const { CALLER } = require('../../lib/checks-template');
const {
  makeRepo, PROTECTED, makeGhStub, ghCalls,
} = require('../workflow-standards/helpers');
const {
  WORKFLOW_DIR, SLUG, HELP, HELP_SHIP, HELP_SETUP, HELP_NOTE, HELP_PROVE, HELP_BATCH_ADD, HELP_PROOF_RED,
  recordCall, mkWorld, runCli, mkRepo, mkKit,
} = require('./helpers');

const { usage } = require(path.join(WORKFLOW_DIR, 'workkit', 'help.js'));
const { COMMANDS } = require(path.join(WORKFLOW_DIR, 'workkit', 'command-list.js'));

/** An opted-in repo with an origin, and a gh that answers ship protect's reads down to the swap. */
const protectWorld = () => {
  const world = mkWorld();
  const repo = makeRepo();
  const stub = makeGhStub({ repoRead: true, protection: 'present', remoteChecks: CALLER, protectionBody: PROTECTED });
  const env = { PATH: joinPath(stub.binDir, NODE_DIR, world.env.PATH) };
  return { world, repo, stub, at: (args) => runCli(world, args, { cwd: repo, env }) };
};

/** What usage(stream, command) writes to a stream of its own. */
const usageText = (command) => {
  let text = '';
  usage({ write: (chunk) => { text += chunk; return true; } }, command);
  return text;
};

describe('workkit <command> --help: the entries, and nothing run', () => {
  test('ship protect --help in an opted-in repo: its entry whole on stdout, nothing on stderr, exit 0, no gh call, no ship-protect.log', () => {
    const { repo, stub, at } = protectWorld();
    const { code, out, err } = at(['ship', 'protect', '--help']);
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.strictEqual(out, HELP_SHIP.protect, 'the ship protect entry, whole');
    assert.strictEqual(err, '', 'nothing on stderr');
    assert.deepStrictEqual(ghCalls(stub), [], `gh never asked, got: ${fmtCalls(ghCalls(stub))}`);
    assert.strictEqual(fs.existsSync(path.join(repo, W, 'logs', 'ship-protect.log')), false, 'no command log written');
  });

  test('ship protect -h and ship protect main --help: the same entry, exit 0, no gh call', () => {
    for (const args of [['ship', 'protect', '-h'], ['ship', 'protect', 'main', '--help']]) {
      const { stub, at } = protectWorld();
      const { code, out, err } = at(args);
      assert.strictEqual(code, 0, `[${args.join(' ')}]: exit 0, got: ${out}${err}`);
      assert.strictEqual(out, HELP_SHIP.protect, `[${args.join(' ')}]: the ship protect entry`);
      assert.deepStrictEqual(ghCalls(stub), [], `[${args.join(' ')}]: gh never asked, got: ${fmtCalls(ghCalls(stub))}`);
    }
  });

  test('ship --help and ship -h: the eleven ship entries in the map\'s order, exit 0', () => {
    const world = mkWorld();
    for (const flag of ['--help', '-h']) {
      const { code, out, err } = runCli(world, ['ship', flag]);
      assert.strictEqual(code, 0, `ship ${flag}: exit 0, got: ${out}${err}`);
      assert.strictEqual(out, Object.values(HELP_SHIP).join(''), `ship ${flag}: every ship entry, in order`);
    }
  });

  test('batch add --help is the batch add entry alone; proof red --help the proof red entry alone', () => {
    const world = mkWorld();
    for (const [args, entry] of [[['batch', 'add', '--help'], HELP_BATCH_ADD], [['proof', 'red', '--help'], HELP_PROOF_RED]]) {
      const { code, out, err } = runCli(world, args);
      assert.strictEqual(code, 0, `[${args.join(' ')}]: exit 0, got: ${out}${err}`);
      assert.strictEqual(out, entry, `[${args.join(' ')}]: its one entry`);
    }
  });

  test('setup --help: the six setup entries, exit 0, no gh or claude call', () => {
    const world = mkWorld();
    const { script } = mkKit(SLUG);
    const { code, out, err } = runCli(world, ['setup', '--help'], { script });
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.strictEqual(out, HELP_SETUP,'setup and its five flag forms');
    assert.deepStrictEqual(world.ghCalls(), [], `gh never asked, got: ${fmtCalls(world.ghCalls())}`);
    assert.deepStrictEqual(world.claudeCalls(), [], `claude never asked, got: ${fmtCalls(world.claudeCalls())}`);
  });

  test('prove --help: prove\'s entry, exit 0, and the kit\'s prove.js never starts', () => {
    const world = mkWorld();
    const { kit, script } = mkKit(SLUG);
    const log = path.join(world.root, 'prove-argv.log');
    fs.writeFileSync(path.join(kit, 'workflow', 'prove.js'), `${recordCall(log)}\n`);
    const { code, out, err } = runCli(world, ['prove', '--help'], { script });
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.strictEqual(out, HELP_PROVE,'prove\'s entry');
    assert.deepStrictEqual(readArgv(log), [], 'the program never started');
  });

  test('note --help in a repo: note\'s entry, exit 0, and no capture file written', () => {
    const world = mkWorld();
    const repo = mkRepo({ optIn: true });
    const { code, out, err } = runCli(world, ['note', '--help'], { cwd: repo });
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.strictEqual(out, HELP_NOTE,'note\'s entry');
    assert.strictEqual(fs.existsSync(path.join(repo, W, 'capture.md')), false, 'nothing noted');
  });
});

describe('workkit <command>: words that are no help request', () => {
  test('note help in a repo notes the word help into the capture file', () => {
    const world = mkWorld();
    const repo = mkRepo({ optIn: true });
    const { code, out, err } = runCli(world, ['note', 'help'], { cwd: repo });
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.ok(fs.readFileSync(path.join(repo, W, 'capture.md'), 'utf8').endsWith('- help\n'), 'one bullet holding help');
  });

  test('ship protect help in an opted-in repo prints no entry and reads the protection, help the branch', () => {
    const { stub, at } = protectWorld();
    const { out, err } = at(['ship', 'protect', 'help']);
    assert.strictEqual(out.includes('ship protect <branch>'), false, `no map entry, got: ${out}${err}`);
    const calls = ghCalls(stub).map((c) => c.join(' '));
    assert.ok(calls.some((c) => c.includes('workkit-checks.yml?ref=help')), `the caller read at the branch help, got: ${calls.join(' | ')}`);
    assert.ok(calls.some((c) => c.endsWith('/branches/main/protection')), `the protection read, got: ${calls.join(' | ')}`);
  });

  test('supervise -- node x.js --help starts the kit\'s supervise.js with the words after it, the flag included', () => {
    const world = mkWorld();
    const { kit, script } = mkKit(SLUG);
    const log = path.join(world.root, 'supervise-argv.log');
    fs.writeFileSync(path.join(kit, 'workflow', 'supervise.js'), `${recordCall(log)}\n`);
    const { code, out, err } = runCli(world, ['supervise', '--', 'node', 'x.js', '--help'], { script });
    assert.strictEqual(code, 0, `the program's own exit 0, got: ${out}${err}`);
    assert.deepStrictEqual(readArgv(log), [['--', 'node', 'x.js', '--help']], 'one start, the flag handed on');
  });

  test('ship nope --help: the one unknown-subcommand line naming the eleven verbs on stderr, nothing on stdout, exit 1', () => {
    const world = mkWorld();
    const { code, out, err } = runCli(world, ['ship', 'nope', '--help']);
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(out, '', 'nothing on stdout');
    const said = err.split('\n').filter(Boolean);
    assert.strictEqual(said.length, 1, `one line, got: ${err}`);
    assert.ok(said[0].includes('nope'), `it names the word, got: ${err}`);
    const missing = Object.keys(HELP_SHIP).filter((verb) => !new RegExp(`\\b${verb}\\b`).test(said[0]));
    assert.deepStrictEqual(missing, [], `the verbs the line leaves out, got: ${err}`);
  });

  test('nope --help: unknown command nope, an empty line and the map on stderr, nothing on stdout, exit 1', () => {
    const world = mkWorld();
    const { code, out, err } = runCli(world, ['nope', '--help']);
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(out, '', 'nothing on stdout');
    assert.strictEqual(err, `✖ unknown command nope\n\n${HELP}`, 'the refusal, the empty line, the map');
  });

  test('help --help, help ship and -h ship: the whole map, exit 0', () => {
    const world = mkWorld();
    for (const args of [['help', '--help'], ['help', 'ship'], ['-h', 'ship']]) {
      const { code, out, err } = runCli(world, args);
      assert.strictEqual(code, 0, `[${args.join(' ')}]: exit 0, got: ${out}${err}`);
      assert.strictEqual(out, HELP, `[${args.join(' ')}]: the whole map`);
    }
  });
});

describe('help.js: usage(stream, command)', () => {
  // Each listed command, the first word of each, and each verb a command lists.
  const LISTED = [...new Set(COMMANDS.flatMap(({ command, verbs = [] }) => [
    command, command.split(' ')[0], ...verbs.map((verb) => `${command} ${verb}`),
  ]))];

  test('every listed command and verb writes at least one entry, each starting with it, and nothing else', () => {
    for (const command of LISTED) {
      const text = usageText(command);
      const written = text.split('\n');
      assert.strictEqual(written.pop(), '', `${command}: the text ends in a newline, got: ${JSON.stringify(text)}`);
      const heads = written.filter((line) => /^ {2}\S/.test(line));
      assert.ok(heads.length >= 1, `${command}: at least one entry, got: ${JSON.stringify(text)}`);
      assert.ok(/^ {2}\S/.test(written[0]), `${command}: the text opens on an entry, got: ${JSON.stringify(text)}`);
      const strays = heads.filter((line) => line !== `  ${command}` && !line.startsWith(`  ${command} `));
      assert.deepStrictEqual(strays, [], `${command}: entries of another command`);
      const loose = written.filter((line) => !/^ {2}\S/.test(line) && !/^ {3,}\S/.test(line));
      assert.deepStrictEqual(loose, [], `${command}: lines that are no entry`);
    }
  });

  test('a command with no entry in the map throws, naming it', () => {
    assert.throws(() => usageText('nope'), { message: 'workkit: the map has no entry for nope' });
  });
});
