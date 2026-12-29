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
const { makeRepo, makeGhStub, ghCalls } = require('../workflow-standards/helpers');
const {
  WORKFLOW_DIR, SLUG, SHIP_STAGES, HELP, HELP_SHIP, HELP_SETUP, HELP_NOTE, HELP_PROVE, HELP_BATCH_ADD, HELP_PROOF_RED,
  recordCall, mkWorld, runCli, mkRepo, mkKit,
} = require('./helpers');

const { usage } = require(path.join(WORKFLOW_DIR, 'workkit', 'help.js'));
const { COMMANDS } = require(path.join(WORKFLOW_DIR, '..', 'hooks', 'mods', 'commands.js'));

/** An opted-in repo with an origin, and a gh that records every call a ship would make. */
const shipWorld = () => {
  const world = mkWorld();
  const repo = makeRepo();
  const stub = makeGhStub({ repoRead: true });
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
  test('ship push --help in an opted-in repo: the ship entry whole on stdout, nothing on stderr, exit 0, no gh call, no ship.log', () => {
    const { repo, stub, at } = shipWorld();
    const { code, out, err } = at(['ship', 'push', '--help']);
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.strictEqual(out, HELP_SHIP.ship, 'the ship entry, whole');
    assert.strictEqual(err, '', 'nothing on stderr');
    assert.deepStrictEqual(ghCalls(stub), [], `gh never asked, got: ${fmtCalls(ghCalls(stub))}`);
    assert.strictEqual(fs.existsSync(path.join(repo, W, 'logs', 'ship.log')), false, 'no command log written');
  });

  test('ship deploy -h and ship release --version 1.0.0 --close 7 --help: the ship entry, exit 0, no gh call', () => {
    for (const args of [['ship', 'deploy', '-h'], ['ship', 'release', '--version', '1.0.0', '--close', '7', '--help']]) {
      const { stub, at } = shipWorld();
      const { code, out, err } = at(args);
      assert.strictEqual(code, 0, `[${args.join(' ')}]: exit 0, got: ${out}${err}`);
      assert.strictEqual(out, HELP_SHIP.ship, `[${args.join(' ')}]: the ship entry`);
      assert.deepStrictEqual(ghCalls(stub), [], `[${args.join(' ')}]: gh never asked, got: ${fmtCalls(ghCalls(stub))}`);
    }
  });

  test('ship --help and ship -h: the three ship entries in the map\'s order, exit 0', () => {
    const world = mkWorld();
    for (const flag of ['--help', '-h']) {
      const { code, out, err } = runCli(world, ['ship', flag]);
      assert.strictEqual(code, 0, `ship ${flag}: exit 0, got: ${out}${err}`);
      assert.strictEqual(out, Object.values(HELP_SHIP).join(''), `ship ${flag}: every ship entry, in order`);
    }
  });

  test('ship --version 1.2.0 --help, a flag before the help flag: every ship entry as ship --help prints them, exit 0, no gh call', () => {
    const { stub, at } = shipWorld();
    const { code, out, err } = at(['ship', '--version', '1.2.0', '--help']);
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.strictEqual(out, Object.values(HELP_SHIP).join(''), `every ship entry, in order, got: ${out}${err}`);
    assert.deepStrictEqual(ghCalls(stub), [], `the ship program never ran, gh never asked, got: ${fmtCalls(ghCalls(stub))}`);
  });

  test('batch add --help is the batch add entry alone; proof red --help the proof red entry alone', () => {
    const world = mkWorld();
    for (const [args, entry] of [[['batch', 'add', '--help'], HELP_BATCH_ADD], [['proof', 'red', '--help'], HELP_PROOF_RED]]) {
      const { code, out, err } = runCli(world, args);
      assert.strictEqual(code, 0, `[${args.join(' ')}]: exit 0, got: ${out}${err}`);
      assert.strictEqual(out, entry, `[${args.join(' ')}]: its one entry`);
    }
  });

  test('setup --help: the seven setup entries, exit 0, no gh or claude call', () => {
    const world = mkWorld();
    const { script } = mkKit(SLUG);
    const { code, out, err } = runCli(world, ['setup', '--help'], { script });
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.strictEqual(out, HELP_SETUP,'setup and its six flag forms');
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

  test('supervise -- node x.js --help starts the kit\'s supervise.js with the words after it, the flag included', () => {
    const world = mkWorld();
    const { kit, script } = mkKit(SLUG);
    const log = path.join(world.root, 'supervise-argv.log');
    fs.writeFileSync(path.join(kit, 'workflow', 'supervise.js'), `${recordCall(log)}\n`);
    const { code, out, err } = runCli(world, ['supervise', '--', 'node', 'x.js', '--help'], { script });
    assert.strictEqual(code, 0, `the program's own exit 0, got: ${out}${err}`);
    assert.deepStrictEqual(readArgv(log), [['--', 'node', 'x.js', '--help']], 'one start, the flag handed on');
  });

  test('ship nope --help: the one unknown-subcommand line naming the six stages, items and plan on stderr, nothing on stdout, exit 1', () => {
    const world = mkWorld();
    const { code, out, err } = runCli(world, ['ship', 'nope', '--help']);
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(out, '', 'nothing on stdout');
    const said = err.split('\n').filter(Boolean);
    assert.strictEqual(said.length, 1, `one line, got: ${err}`);
    assert.ok(said[0].includes('nope'), `it names the word, got: ${err}`);
    const missing = [...SHIP_STAGES, 'items', 'plan'].filter((verb) => !new RegExp(`\\b${verb}\\b`).test(said[0]));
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
      // A head's word is the command's word, or a `[a|b|c]` choice holding it (the ship's stages).
      const holds = (lead, word) => lead === word || (/^\[[^\]]*\]$/.test(lead) && lead.slice(1, -1).split('|').includes(word));
      const strays = heads.filter((line) => {
        const lead = line.trim().split(/\s+/);
        return !command.split(' ').every((word, i) => holds(lead[i], word));
      });
      assert.deepStrictEqual(strays, [], `${command}: entries of another command`);
      const loose = written.filter((line) => !/^ {2}\S/.test(line) && !/^ {3,}\S/.test(line));
      assert.deepStrictEqual(loose, [], `${command}: lines that are no entry`);
    }
  });

  test('a command with no entry in the map throws, naming it', () => {
    assert.throws(() => usageText('nope'), { message: 'workkit: the map has no entry for nope' });
  });
});
