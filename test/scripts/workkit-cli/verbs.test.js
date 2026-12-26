// Tests for workflow/workkit/verbs.js, the script verbs' routing table:
// `workkit <verb> <sub>` runs workflow/<verb>/<sub>.js with the arguments it was
// given, and its output and exit code are the script's; bare `ship` and each stage
// word run workflow/ship/ship.js; an unknown or missing subcommand is one line
// naming the subcommands, exit 1. Each script's work, `review mark` and `triage
// mark` included, is its own suite's. The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp,
} = require('../../lib/harness');
const { NODE_DIR, joinPath } = require('../../lib/platform');
const { fmtCalls, recordArgvJs, readArgv } = require('../../lib/argv-log');
const { mkRepo: mkGitRepo } = require('../../lib/git-repo');
const {
  makeNpmStub, pub, mkPackages,
} = require('../../lib/publish-world');
const {
  SLUG, SHIP_STAGES, cleanup, mkWorld, runCli, mkRepo, mkKit, hookedRepo, hookMarks,
} = require('./helpers');

// Each verb and every subcommand it runs; ship's are below, since bare ship runs too.
const VERBS = {
  public: ['intake', 'mirror', 'close'],
  issue: ['comment', 'create', 'edit', 'close', 'transfer', 'check'],
  review: ['covers', 'mark'],
  triage: ['mark'],
  batch: ['show', 'add', 'edit', 'remove', 'move', 'go'],
  proof: ['red'],
  changelog: ['lint'],
};

// An hour back: a file dated here predates any marker written during the case.
const PAST = new Date(Date.now() - 3600 * 1000);

const lines = (text) => text.split('\n').filter(Boolean);

// The world's PATH with node on it, and `first` ahead of everything.
const withNode = (world, ...first) => ({ PATH: joinPath(...first, NODE_DIR, world.env.PATH) });

// A chain the plan orders c after b after a, whatever order the folders list in.
const chain = () => mkPackages({
  root: { name: 'family', version: '1.0.0', private: true, workspaces: ['packages/*'] },
  packages: {
    'packages/c': pub('@s/c', '1.0.0', { dependencies: { '@s/b': '1.0.0' } }),
    'packages/b': pub('@s/b', '1.0.0', { dependencies: { '@s/a': '1.0.0' } }),
    'packages/a': pub('@s/a', '1.0.0'),
  },
});
const CHAIN_PLAN = 'publish @s/a 1.0.0 scoped\npublish @s/b 1.0.0 scoped\npublish @s/c 1.0.0 scoped\n';

describe('workkit ship', () => {
  test('ship items hands its arguments to the script: an unknown one is its usage refusal, exit 2', () => {
    const world = mkWorld();
    const { code, out, err } = runCli(world, ['ship', 'items', '--nope'], { env: withNode(world) });
    assert.strictEqual(code, 2, `exit 2, got: ${out}${err}`);
    assert.ok(err.startsWith('ship-items: '), `the script's own line, got: ${err}`);
    assert.strictEqual(world.ghCalls().length, 0, `gh never asked, got: ${fmtCalls(world.ghCalls())}`);
    cleanup(world.root);
  });

  test('ship plan prints the plan in order and publishes nothing', () => {
    const world = mkWorld();
    const dir = chain();
    const npm = makeNpmStub();
    const { code, out, err } = runCli(world, ['ship', 'plan', '--dir', dir], { cwd: dir, env: withNode(world, npm.binDir) });
    assert.strictEqual(code, 0, `exit 0, stderr: ${err}`);
    assert.strictEqual(out, CHAIN_PLAN, 'the plan, and nothing after it');
    assert.strictEqual(npm.calls().length, 0, `npm never spawned, got: ${fmtCalls(npm.calls())}`);
    cleanup(npm.dir);
    cleanup(dir);
    cleanup(world.root);
  });

  test('bare ship and each stage word run workflow/ship/ship.js once, each argument as typed, the message on stdin, its exit the command\'s, and the router fires no hook', () => {
    const world = mkWorld();
    const { kit, script } = mkKit(SLUG);
    const argvLog = path.join(world.root, 'ship-argv.log');
    const stdinLog = path.join(world.root, 'ship-stdin.log');
    fs.writeFileSync(path.join(kit, 'workflow', 'ship', 'ship.js'), [
      "const fs = require('fs');",
      recordArgvJs(JSON.stringify(argvLog)),
      `fs.appendFileSync(${JSON.stringify(stdinLog)}, \`\${JSON.stringify(fs.readFileSync(0, 'utf8'))}\\n\`);`,
      'process.exit(3);',
    ].join('\n'));
    const repo = hookedRepo();
    const message = 'feat: a thing\n\nThe body, with "quotes" and $HOME.\n';
    const calls = [
      [[], []],
      [['--version', '1.2.0', '--close', '5'], ['--version', '1.2.0', '--close', '5']],
      ...SHIP_STAGES.map((stage) => [[stage, '--add', 'a b.js'], [stage, '--add', 'a b.js']]),
    ];
    for (const [args] of calls) {
      const { code, said } = runCli(world, ['ship', ...args], { script, cwd: repo, input: message });
      assert.strictEqual(code, 3, `[ship ${args.join(' ')}]: the program's exit, got: ${said}`);
    }
    assert.deepStrictEqual(readArgv(argvLog), calls.map(([, wanted]) => wanted), 'one run each, every argument as typed');
    const stdins = fs.readFileSync(stdinLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    assert.deepStrictEqual(stdins, calls.map(() => message), 'each run read the message whole');
    assert.strictEqual(hookMarks(repo), null, 'no hook fired in the router\'s process');
    cleanup(world.root); cleanup(kit); cleanup(repo);
  });

  test('ship with an unknown word is one line naming every stage, items and plan, exit 1', () => {
    const world = mkWorld();
    const { code, out, err } = runCli(world, ['ship', 'nope']);
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(out, '', 'nothing on stdout');
    assert.strictEqual(lines(err).length, 1, `one line, got: ${err}`);
    assert.ok(err.includes('unknown subcommand nope'), `the router's unknown-subcommand line, got: ${err}`);
    const missing = [...SHIP_STAGES, 'items', 'plan'].filter((word) => !new RegExp(`\\b${word}\\b`).test(err));
    assert.deepStrictEqual(missing, [], `the words the line leaves out, got: ${err}`);
    cleanup(world.root);
  });

  test('ship cut, end, consumers, watch and close: the router\'s unknown-subcommand line, exit 1, nothing run', () => {
    const world = mkWorld();
    const nope = runCli(world, ['ship', 'nope']);
    const calls = [['cut', '1.2.3'], ['end'], ['consumers'], ['watch', 'a'.repeat(40)], ['close', '1.2.3', '5']];
    for (const args of calls) {
      const { code, out, err } = runCli(world, ['ship', ...args], { env: withNode(world) });
      assert.strictEqual(code, 1, `[ship ${args.join(' ')}]: exit 1, got: ${out}${err}`);
      assert.strictEqual(out, '', `[ship ${args.join(' ')}]: nothing on stdout`);
      assert.strictEqual(err, nope.err.replace('nope', args[0]), `[ship ${args.join(' ')}]: the line ship nope gets, naming ${args[0]}`);
    }
    assert.strictEqual(world.ghCalls().length, 0, `gh never asked, got: ${fmtCalls(world.ghCalls())}`);
    cleanup(world.root);
  });
});

describe('workkit review', () => {
  test('review covers is stale before review mark full and covered after it', () => {
    const world = mkWorld();
    const g = mkGitRepo('wk-review-', { 'src/x.js': "module.exports = 'x';\n" }, PAST);
    // A new size: git's stat check would read the same size at the same date as clean.
    g.write('src/x.js', "module.exports = 'changed';\n", PAST);
    const opts = { cwd: g.repo, env: withNode(world) };
    const before = runCli(world, ['review', 'covers'], opts);
    assert.strictEqual(before.code, 1, `stale is exit 1, got: ${before.said}`);
    assert.strictEqual(before.out, 'review-covers: stale: no full-panel marker\n', 'no marker yet');
    const mark = runCli(world, ['review', 'mark', 'full'], opts);
    assert.strictEqual(mark.code, 0, `the marker is written, got: ${mark.said}`);
    const after = runCli(world, ['review', 'covers'], opts);
    assert.strictEqual(after.code, 0, `covered is exit 0, got: ${after.said}`);
    assert.strictEqual(after.out, 'review-covers: covered\n', 'the full marker covers the diff');
    cleanup(g.dir);
    cleanup(world.root);
  });
});

describe('workkit proof', () => {
  test('proof red hands its arguments to the script: outside a git repo it is not runnable, exit 2', () => {
    const world = mkWorld();
    const { code, out, err } = runCli(world, ['proof', 'red', 'src/x.js', '--', 'true'], { env: withNode(world) });
    assert.strictEqual(code, 2, `exit 2, got: ${out}${err}`);
    assert.strictEqual(out, '', 'no verdict');
    assert.strictEqual(lines(err).length, 1, `one line, got: ${err}`);
    assert.ok(err.startsWith('red-proof: ') && !err.includes('no node at or above'), `the script's own line, got: ${err}`);
    cleanup(world.root);
  });
});

describe('workkit changelog', () => {
  test('changelog lint hands the file and its flags to the linter', () => {
    const world = mkWorld();
    const file = path.join(world.root, 'CHANGELOG.md');
    fs.writeFileSync(file, [
      '# Changelog', '', '## [Unreleased]', '', '### Added', '', '- [#4](https://github.com/o/r/issues/4) - A short entry.', '',
      '## [1.0.0] - 2026-01-01', '', '### Added', '', '- A released entry with no issue link.', '',
    ].join('\n'));
    const whole = runCli(world, ['changelog', 'lint', file], { env: withNode(world) });
    assert.strictEqual(whole.code, 1, `the released entry violates, got: ${whole.said}`);
    assert.match(whole.said, /line \d+ \[issue-link\]/, `names the line and the rule, got: ${whole.said}`);
    const unreleased = runCli(world, ['changelog', 'lint', file, '--unreleased-only'], { env: withNode(world) });
    assert.strictEqual(unreleased.code, 0, `--unreleased-only reached the linter, got: ${unreleased.said}`);
    assert.strictEqual(unreleased.said.trim(), '', 'and a clean answer says nothing');
    cleanup(world.root);
  });
});

describe('workkit state', () => {
  test('state names a repo\'s participation, the current folder by default', () => {
    const world = mkWorld();
    const repo = mkRepo({ optIn: true });
    const named = runCli(world, ['state', repo], { env: withNode(world) });
    assert.strictEqual(named.code, 0, `exit 0, got: ${named.said}`);
    assert.strictEqual(named.out, 'enabled\n', 'an opted-in repo');
    const here = runCli(world, ['state'], { cwd: mkTmp('workkit-cli-'), env: withNode(world) });
    assert.strictEqual(here.out, 'nogit\n', `a folder outside every repo, got: ${here.said}`);
    cleanup(repo);
    cleanup(world.root);
  });
});

describe('workkit: a verb\'s subcommands', () => {
  for (const [verb, subs] of Object.entries(VERBS)) {
    test(`${verb} with an unknown or no subcommand is one line naming ${subs.join(', ')}, exit 1`, () => {
      const world = mkWorld();
      for (const args of [[verb, 'dance'], [verb]]) {
        const { code, out, err } = runCli(world, args);
        assert.strictEqual(code, 1, `exit 1 for [${args}], got: ${out}${err}`);
        assert.strictEqual(out, '', `nothing on stdout for [${args}]`);
        assert.strictEqual(lines(err).length, 1, `one line for [${args}], got: ${err}`);
        const missing = subs.filter((sub) => !new RegExp(`\\b${sub}\\b`).test(err));
        assert.deepStrictEqual(missing, [], `the subcommands the line leaves out for [${args}], got: ${err}`);
      }
      cleanup(world.root);
    });
  }
});
