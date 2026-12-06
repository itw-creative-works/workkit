// Tests for workflow/home/repo.js: the clone (an absent path is cloned, an empty
// repo clones fine, and whatever is already at the path is left alone).
// The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { cleanup, git, mkRemote, mkWorld, runHomeSteps } = require('./helpers');

const clone = (world) => runHomeSteps(world, [['repo', 'clone', ['owner/workkit']]]);

describe('workflow/home: the clone', () => {
  test('an absent path is cloned, and ~/.workkit is never made a git repo', () => {
    const world = mkWorld();
    world.env.WORKKIT_HOME_REMOTE = mkRemote(world.root, { seed: { 'package.json': '{ "name": "tower" }\n' } });

    const { code, out } = clone(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    assert.ok(fs.existsSync(path.join(world.tower, '.git')), 'the tower folder is the git repo');
    assert.ok(fs.existsSync(path.join(world.tower, 'package.json')), 'carrying the remote’s files');
    assert.ok(!fs.existsSync(path.join(world.workflowHome, '.git')), 'and ~/.workkit stays a plain folder');
    assert.match(out, /cloned/, `and it says what it did, got: ${out}`);
    cleanup(world.root);
  });

  test('an EMPTY repo clones fine, and the warning it prints is not an error', () => {
    // A repo GitHub just created has no commit. git clones it with a warning on
    // stderr and no branch checked out: the ordinary first-setup case.
    const world = mkWorld();
    world.env.WORKKIT_HOME_REMOTE = mkRemote(world.root);
    const { code, out, err } = clone(world);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.doesNotMatch(out, /warning/i, `the warning is swallowed, got: ${out}`);
    assert.ok(fs.existsSync(path.join(world.tower, '.git')), 'and the clone is there to seed');
    cleanup(world.root);
  });

  test('a folder already at that path stops the home steps, whatever it is', () => {
    const world = mkWorld();
    world.env.WORKKIT_HOME_REMOTE = mkRemote(world.root);
    fs.mkdirSync(world.tower, { recursive: true });
    fs.writeFileSync(path.join(world.tower, 'someone-elses.txt'), 'mine\n');

    const { code, out } = clone(world);
    assert.strictEqual(code, 3, `the caller is told to stop, got: ${out}`);
    assert.match(out, /move it aside/, 'and nothing was converted');
    assert.ok(fs.existsSync(path.join(world.tower, 'someone-elses.txt')), 'the folder is exactly as it was');
    assert.ok(!fs.existsSync(path.join(world.tower, '.git')), 'and was never git init’d');
    cleanup(world.root);
  });

  test('a repo pointing at ANOTHER remote is named and left alone', () => {
    const world = mkWorld();
    world.env.WORKKIT_HOME_REMOTE = mkRemote(world.root);
    const theirs = path.join(world.root, 'theirs.git');
    spawnSync('git', ['init', '-q', '--bare', '-b', 'main', theirs], { encoding: 'utf8' });
    fs.mkdirSync(world.tower, { recursive: true });
    git(world.tower, 'init', '-q', '-b', 'main');
    git(world.tower, 'remote', 'add', 'origin', theirs);

    const { code, out } = clone(world);
    assert.strictEqual(code, 3, `the caller is told to stop, got: ${out}`);
    assert.match(out, /pointing at/, `it names what it found, got: ${out}`);
    assert.strictEqual(spawnSync('git', ['-C', world.tower, 'remote', 'get-url', 'origin'], { encoding: 'utf8' }).stdout.trim(), theirs, 'the other remote is exactly as it was');
    cleanup(world.root);
  });
});
