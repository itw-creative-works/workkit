// Tests for workflow/workkit/command-list.js, the one list of the kit's commands
// with the permission each one's rule lands in and the verbs that share it: the
// list and its readers in this process, the dispatch that refuses a command the
// list does not hold, and the route that reads each command's verbs from it.
// The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { gitPath } = require('../../lib/platform');
const {
  WORKFLOW_DIR, COMMAND_TABLE: TABLE, cleanup, mkWorld, runCli, mkPartialKit, mkSetupKit,
} = require('./helpers');

const {
  COMMANDS, commandsWith, commandListed, commandVerbs, verbCommands,
} = require(path.join(WORKFLOW_DIR, 'workkit', 'command-list.js'));

const tableWith = (permission, table = TABLE) => table.filter(([, p]) => p === permission).map(([c]) => c);

// One entry of the list file in a kit copy, `{ command: '<command>', permission: '<permission>' }` in any spacing or quote.
const entryOf = (command, permission) => new RegExp(`\\{\\s*command:\\s*(['"])${command}\\1\\s*,\\s*permission:\\s*(['"])${permission}\\2\\s*\\}\\s*,?`);

// The verbs of batch's entry in a kit copy, up to and holding its last verb `go`, in any spacing or quote.
const BATCH_ENTRY_UP_TO_GO =/(command:\s*(['"])batch\2[^}]*?verbs:\s*\[[^\]]*?(['"])go\3)/;

describe('command-list.js', () => {
  test('the list holds exactly the table\'s entries, in its order, each { command, permission }, verbs on the six commands only', () => {
    assert.deepStrictEqual(COMMANDS, TABLE.map(([command, permission, verbs]) => (verbs ? { command, permission, verbs } : { command, permission })));
  });

  test('commandVerbs answers an entry\'s verbs, else the second words of the entries a command starts, in order, else none', () => {
    assert.deepStrictEqual(commandVerbs('batch'), ['show', 'add', 'edit', 'remove', 'move', 'go'], 'batch\'s verbs');
    assert.deepStrictEqual(commandVerbs('issue'), ['comment', 'create', 'edit', 'close', 'transfer', 'ask'], 'issue\'s verbs');
    assert.deepStrictEqual(commandVerbs('ship'), ['items', 'commit', 'push', 'release', 'watch', 'close', 'cut', 'consumers', 'plan', 'publish', 'deploy', 'end'], 'ship\'s second words');
    assert.deepStrictEqual(commandVerbs('proof'), ['red'], 'proof\'s second words');
    assert.deepStrictEqual(commandVerbs('setup'), [], 'a command with none');
  });

  test('verbCommands answers the first words with verbs, in the list\'s order', () => {
    assert.deepStrictEqual(verbCommands(), ['public', 'issue', 'ship', 'review', 'triage', 'batch', 'proof', 'changelog']);
  });

  test('commandsWith(allow) holds each command with verbs once, by its one word and never a verb of its own, and ship deploy is still the one ask', () => {
    const allowed = commandsWith('allow');
    assert.deepStrictEqual(allowed, tableWith('allow'), 'the allow commands, in order');
    for (const [command, , verbs] of TABLE.filter(([, , v]) => v)) {
      assert.strictEqual(allowed.filter((c) => c === command).length, 1, `${command} once`);
      const own = verbs.map((verb) => `${command} ${verb}`).filter((c) => allowed.includes(c));
      assert.deepStrictEqual(own, [], `the verbs of ${command} the allow list names`);
    }
    assert.deepStrictEqual(commandsWith('ask'), ['ship deploy']);
  });

  test('the readers answer from the list: the none commands in order, a permission no entry has, and which first words have an entry', () => {
    assert.deepStrictEqual(commandsWith('none'), tableWith('none'), 'the none commands, in order');
    assert.deepStrictEqual(commandsWith('deny'), [], 'a permission no entry has');
    // `red` is a second word and `shi` a prefix: neither is an entry's first word.
    for (const [word, listed] of [['ship', true], ['proof', true], ['help', true], ['nope', false], ['red', false], ['shi', false], ['', false]]) {
      assert.strictEqual(commandListed(word), listed, `commandListed(${JSON.stringify(word)})`);
    }
  });
});

describe('workkit: the dispatch reads the list', () => {
  test('a kit whose list lacks a command the dispatch has a branch for refuses it, and runs nothing of it', () => {
    const world = mkWorld();
    const { kit, script } = mkPartialKit();
    const copy = path.join(kit, 'workflow', 'workkit', 'command-list.js');
    assert.ok(fs.existsSync(copy), 'the kit copy holds the list file');
    const text = fs.readFileSync(copy, 'utf8');
    const edited = text.replace(entryOf('doctor', 'allow'), '');
    assert.notStrictEqual(edited, text, `the copy's doctor entry was taken out, got: ${text}`);
    fs.writeFileSync(copy, edited);
    const { code, out, err } = runCli(world, ['doctor'], { script });
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.ok(err.includes('unknown command doctor'), `names the command, got: ${err}`);
    assert.ok(err.includes('usage: workkit'), `and shows the map, got: ${err}`);
    assert.strictEqual(out, '', 'no report on stdout');
    assert.strictEqual(world.ghCalls().length + world.claudeCalls().length, 0, 'and none of doctor\'s checks asked gh or claude');
    cleanup(world.root); cleanup(kit);
  });

  test('every way to ask for the map prints it, and a word with no entry is refused with it', () => {
    const world = mkWorld();
    const map = runCli(world, []);
    assert.strictEqual(map.code, 0, `no arguments exit 0, got: ${map.said}`);
    assert.ok(map.out.includes('usage: workkit'), `and print the map, got: ${map.said}`);
    for (const args of [['help'], ['-h'], ['--help']]) {
      const { code, out, said } = runCli(world, args);
      assert.strictEqual(code, 0, `${args[0]} exits 0, got: ${said}`);
      assert.strictEqual(out, map.out, `${args[0]} prints the same map`);
    }
    const { code, out, err, said } = runCli(world, ['nope']);
    assert.strictEqual(code, 1, `nope exits 1, got: ${said}`);
    assert.ok(err.includes('unknown command nope'), `names the word, got: ${err}`);
    assert.ok(err.includes('usage: workkit'), `beside the map, got: ${err}`);
    assert.strictEqual(out, '', 'and nothing on stdout');
    cleanup(world.root);
  });

  test('case 20: an unknown ship verb is one line naming the twelve verbs in their order', () => {
    const world = mkWorld();
    const { code, err, said } = runCli(world, ['ship', 'nope']);
    assert.strictEqual(code, 1, `exit 1, got: ${said}`);
    assert.strictEqual(err.split('\n').filter(Boolean).length, 1, `one line, got: ${err}`);
    assert.ok(err.includes('items, commit, push, release, watch, close, cut, consumers, plan, publish, deploy or end'), `the verbs in order, got: ${err}`);
    cleanup(world.root);
  });

  test('case 44: an unknown issue verb is one line naming comment, create, edit, close, transfer and ask in their order, exit 1', () => {
    const world = mkWorld();
    const { code, out, err } = runCli(world, ['issue', 'nope']);
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(out, '', 'nothing on stdout');
    assert.strictEqual(err.split('\n').filter(Boolean).length, 1, `one line, got: ${err}`);
    assert.ok(err.includes('comment, create, edit, close, transfer or ask'), `the verbs in order, got: ${err}`);
    cleanup(world.root);
  });
});

describe('workkit: the route reads each command\'s verbs from the list', () => {
  /** A kit copy whose batch entry's verbs gain `dance` after `go`, and nothing else changed. */
  const danceKit = () => {
    const { kit, script } = mkPartialKit();
    const copy = path.join(kit, 'workflow', 'workkit', 'command-list.js');
    const text = fs.readFileSync(copy, 'utf8');
    const edited = text.replace(BATCH_ENTRY_UP_TO_GO,'$1, \'dance\'');
    assert.notStrictEqual(edited, text, `the copy's batch verbs gained dance, got: ${text}`);
    fs.writeFileSync(copy, edited);
    return { kit, script };
  };

  test('a kit whose batch verbs gain dance: batch nope is the one refusal line naming dance after go, exit 1', () => {
    const world = mkWorld();
    const { kit, script } = danceKit();
    const { code, out, err } = runCli(world, ['batch', 'nope'], { script });
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(out, '', 'nothing on stdout');
    assert.strictEqual(err, '✖ batch: unknown subcommand nope; use show, add, edit, remove, move, go or dance\n', 'the one refusal line');
    cleanup(world.root); cleanup(kit);
  });

  test('the same kit: batch dance is routed to its file, and the kit lacking dance.js is the one line naming it, exit 1', () => {
    const world = mkWorld();
    const { kit, script } = danceKit();
    const { code, out, err } = runCli(world, ['batch', 'dance'], { script });
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    const file = gitPath(path.join(kit, 'workflow', 'batch', 'dance.js'));
    assert.strictEqual(err, `✖ batch dance: dance.js is missing at ${file}; the kit is incomplete\n`, 'the one line');
    cleanup(world.root); cleanup(kit);
  });
});

describe('workkit setup: a list with no ask entry', () => {
  test('the deploy moved to allow still keeps every allow rule, warns of nothing, and makes no ask list', () => {
    const world = mkWorld({ pluginInstalled: true });
    const settings = path.join(world.claudeHome, 'settings.json');
    fs.mkdirSync(world.claudeHome, { recursive: true });
    fs.writeFileSync(settings, `${JSON.stringify({ model: 'opus' }, null, 2)}\n`);
    const { kit, script } = mkSetupKit();
    const copy = path.join(kit, 'workflow', 'workkit', 'command-list.js');
    const text = fs.readFileSync(copy, 'utf8');
    const deploy = text.match(entryOf('ship deploy', 'ask'));
    assert.notStrictEqual(deploy, null, `the copy holds the deploy's ask entry, got: ${text}`);
    fs.writeFileSync(copy, text.replace(deploy[0], deploy[0].replace(/(['"])ask\1/, '$1allow$1')));
    const { code, said } = runCli(world, ['setup'], { script });
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    const moved = TABLE.map(([c, p]) => [c, c === 'ship deploy' ? 'allow' : p]);
    const written = JSON.parse(fs.readFileSync(settings, 'utf8'));
    assert.ok(Array.isArray(written.permissions && written.permissions.allow), `an allow list is written, got: ${said}`);
    assert.deepStrictEqual(written.permissions.allow, tableWith('allow', moved).map((c) => `Bash(workkit ${c}:*)`),
      `every allow rule, the deploy's among them, got: ${said}`);
    const warned = said.split('\n').filter((l) => l.includes('⚠') && l.includes('allow:'));
    assert.deepStrictEqual(warned, [], 'no warning about the rules');
    assert.deepStrictEqual(Object.keys(written.permissions), ['allow'], 'and no permissions.ask key');
    cleanup(world.root); cleanup(kit);
  });
});
