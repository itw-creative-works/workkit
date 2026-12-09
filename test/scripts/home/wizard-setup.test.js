// Tests for workflow/home/wizard.js: the setup wizard on a first machine (the repo
// created, cloned, seeded and recorded; a second run finds it and pulls nothing).
// The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { fmtCalls } = require('../../lib/argv-log');
const { cleanup, mkWorld, setup } = require('./helpers');
const { CREATE_REFUSED } = require('./home-answers');

describe('workflow/home: the wizard, a first machine', () => {
  test('setup creates the repo, clones it, seeds it, and records the slug', () => {
    const world = mkWorld({ login: 'owner' });
    const { code, out } = setup(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);

    const calls = world.ghCalls().map((c) => c.join(' '));
    assert.ok(calls.some((c) => c.includes('repo create owner/workkit --private')), `the private repo is created: ${fmtCalls(world.ghCalls())}`);
    assert.strictEqual(world.settings().site.repo, 'owner/workkit', 'the home slug is recorded');
    assert.ok(fs.existsSync(path.join(world.tower, 'targets', 'web', 'src', 'index.html')), 'the project is seeded');
    assert.ok(!fs.existsSync(path.join(world.tower, '.workkit')), 'and the clone carries no workflow folder of its own');

    assert.ok(world.npmCalls().some((c) => c.join(' ').includes('install')), `the dependencies are installed once, here: ${fmtCalls(world.npmCalls())}`);
    assert.ok(!fs.existsSync(path.join(world.workflowHome, '.git')), 'and ~/.workkit is still a plain folder');
    assert.ok(!fs.existsSync(path.join(world.workflowHome, 'workkit.json')), 'with nothing versioned seeded beside it');
    assert.ok(!fs.existsSync(path.join(world.workflowHome, '.gitignore')), 'and no ignore file of its own');

    // The first commit, read from the bottom of the log: the clone's own heal
    // installs the issue forms on top of it.
    const subjects = spawnSync('git', ['-C', world.tower, 'log', '--pretty=%s'], { encoding: 'utf8' }).stdout.trim().split('\n');
    assert.strictEqual(subjects[subjects.length - 1], 'chore(home): seed the tower project', 'the first commit says what it is');
    // The wiring itself, pinned: setup runs the clone's heal, so deleting the
    // heal's call in the wizard goes red here.
    assert.ok(subjects.includes('chore(home): install the issue templates'), `and setup healed the clone's issue forms, its log: ${subjects.join(' | ')}`);
    cleanup(world.root);
  });

  test("a repo gh refuses to create warns on gh's reason, and nothing is cloned or recorded", () => {
    const world = mkWorld({ login: 'owner', createFails: true });
    const { code, out } = setup(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    assert.ok(out.includes(`home: could not create owner/workkit: ${CREATE_REFUSED}`), `gh's reason, got: ${out}`);
    assert.ok(!fs.existsSync(world.tower), 'nothing was cloned');
    assert.notStrictEqual(world.settings().site.repo, 'owner/workkit', 'and no slug was recorded');
    cleanup(world.root);
  });

  test('a second setup finds the clone and re-seeds nothing', () => {
    const world = mkWorld({ login: 'owner', repoExists: true, discussionsOn: true, pagesOn: true });
    setup(world);
    fs.writeFileSync(path.join(world.tower, 'targets', 'web', 'src', 'index.html'), '<html>edited here</html>\n');
    const head = spawnSync('git', ['-C', world.tower, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout;

    const { code, out } = setup(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    assert.doesNotMatch(out, /created the private repo/, `nothing is created twice, got: ${out}`);
    assert.match(out, /is the clone of/, `it reports the clone it found, got: ${out}`);
    assert.strictEqual(fs.readFileSync(path.join(world.tower, 'targets', 'web', 'src', 'index.html'), 'utf8'), '<html>edited here</html>\n', 'and what the project already carried survives');
    assert.strictEqual(spawnSync('git', ['-C', world.tower, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout, head, 'the repo is untouched');
    cleanup(world.root);
  });

  test('a fresh clone attempts no pull', () => {
    // Every git the run spawns is traced to this file, so a pull shows up
    // whatever the output says.
    const world = mkWorld({ login: 'owner' });
    const trace = path.join(world.root, 'git-trace.log');
    world.env.GIT_TRACE = trace;
    const { code, out } = setup(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    const traced = fs.existsSync(trace) ? fs.readFileSync(trace, 'utf8') : '';
    assert.match(traced, /built-in: git /, 'the trace recorded the run');
    assert.doesNotMatch(traced, /built-in: git pull/, `no pull ran: ${traced.split('\n').filter((l) => /pull/.test(l)).join(' | ')}`);
    assert.doesNotMatch(out, /catching the tower clone up/, `no catch-up step is announced, got: ${out}`);
    assert.doesNotMatch(out, /could not catch up with its upstream/, `and no catch-up warning, got: ${out}`);
    cleanup(world.root);
  });
});
