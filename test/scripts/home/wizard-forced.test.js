// Tests for workflow/home/wizard.js: the setup wizard forced (`workkit setup
// --home`), asking nothing with or without a terminal. The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { fmtCalls } = require('../../lib/argv-log');
const { RETURNED_NOTHING } = require('../../lib/gh-stub-answers');
const {
  cleanup, mkRemote, mkWorld, inHome, runHomeSteps,
} = require('./helpers');

describe('workflow/home: the wizard, forced', () => {
  // `force` is `workkit setup --home`: the yes already given, so nothing asks
  // and no terminal is needed. Through home.js, whose hand-off has no terminal.
  const forced = (world) => {
    if (!world.env.WORKKIT_HOME_REMOTE) world.env.WORKKIT_HOME_REMOTE = mkRemote(world.root);
    return inHome(world, ['setup', 'force']);
  };

  test('forced without a terminal, it creates and records, asking nothing', () => {
    const world = mkWorld({ login: 'owner' });
    const { code, out } = forced(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    const calls = world.ghCalls().map((c) => c.join(' '));
    assert.ok(calls.some((c) => c.includes('repo create owner/workkit --private')), `the private repo is created: ${fmtCalls(world.ghCalls())}`);
    assert.strictEqual(world.settings().site.repo, 'owner/workkit', 'the home slug is recorded');
    assert.doesNotMatch(out, /\[y\/N\]|Create the private home repo/, `no question is put, got: ${out}`);
    assert.doesNotMatch(out, /no home repo is configured/, `and no hand-over line, got: ${out}`);
    cleanup(world.root);
  });

  test('forced at a terminal, it asks nothing and the stages run', () => {
    // A no is typed, so a question that slipped through would stop the run.
    const world = mkWorld({ login: 'owner' });
    world.env.WORKKIT_HOME_REMOTE = mkRemote(world.root);
    const { code, out } = runHomeSteps(world, [['wizard', 'setup', ['force']]], { input: 'n\n', terminal: true });
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    assert.doesNotMatch(out, /\[y\/N\]|Create the private home repo/, `no question is put, got: ${out}`);
    assert.doesNotMatch(out, /left as it is/, `and nothing reads the typed no, got: ${out}`);
    const calls = world.ghCalls().map((c) => c.join(' '));
    assert.ok(calls.some((c) => c.includes('repo create owner/workkit --private')), `the private repo is created: ${fmtCalls(world.ghCalls())}`);
    assert.strictEqual(world.settings().site.repo, 'owner/workkit', 'the home slug is recorded');
    assert.ok(fs.existsSync(path.join(world.tower, 'targets', 'web', 'src', 'index.html')), 'and the project is seeded');
    cleanup(world.root);
  });

  test('forced again with the clone there, it finds it and creates nothing twice', () => {
    const world = mkWorld({ login: 'owner', repoExists: true, discussionsOn: true, pagesOn: true });
    forced(world);
    const head = spawnSync('git', ['-C', world.tower, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout;

    const before = world.ghCalls().length;
    const { code, out } = forced(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    assert.match(out, /is the clone of/, `it reports the clone it found, got: ${out}`);
    // The world's repo already exists, so the create line can never print; the
    // calls are what say nothing was created twice.
    assert.ok(!world.ghCalls().slice(before).some((c) => c.join(' ').includes('repo create')), `nothing is created twice, got: ${fmtCalls(world.ghCalls().slice(before))}`);
    assert.strictEqual(spawnSync('git', ['-C', world.tower, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout, head, 'the repo is untouched');
    cleanup(world.root);
  });

  test('forced, a gh that cannot say who you are is the login line and exit 1; unforced, the same line and exit 0', () => {
    const world = mkWorld({ login: '' });
    const hard = forced(world);
    assert.strictEqual(hard.code, 1, `forced: exit 1, got: ${hard.out}`);
    assert.ok(hard.out.includes(`home: gh could not say who you are: ${RETURNED_NOTHING}; run \`gh auth login\``), `forced: why, never a cause gh did not give, then the fix, got: ${hard.out}`);
    const soft = inHome(world, ['setup']);
    assert.strictEqual(soft.code, 0, `unforced: exit 0, got: ${soft.out}`);
    assert.match(soft.out, /gh auth login/, `unforced: the same fix, got: ${soft.out}`);
    cleanup(world.root);
  });

  test('forced, something in the way of the clone stops it with exit 1 before it writes anything', () => {
    const world = mkWorld({ login: 'owner' });
    fs.mkdirSync(world.tower, { recursive: true });
    fs.writeFileSync(path.join(world.tower, 'mine.txt'), 'mine\n');
    const { code, out } = forced(world);
    assert.strictEqual(code, 1, `exit 1, got: ${out}`);
    assert.match(out, /move it aside/, `it names what is in the way, got: ${out}`);
    assert.doesNotMatch(out, /Discussions/, 'and no later step ran');
    assert.ok(!fs.existsSync(path.join(world.tower, 'package.json')), 'nothing was seeded over it');
    cleanup(world.root);
  });
});
