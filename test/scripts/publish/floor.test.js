// Tests for workflow/publish.js under a Node below the kit's floor: the floor
// line and 1, before any step of the publish. The shared prologue is ./helpers.js.

const assert = require('node:assert/strict');
const { describe, test, run } = require('../../lib/harness');
const { cleanup, git, mkWorld, publishArgv, fromPages } = require('./helpers');
const { olderNode } = require('../../lib/node-fakes');

describe('workflow/publish under a Node below the floor', () => {
  test('a publish that would push: the floor line alone on stderr, exit 1, and no gh call, build, push or worktree', () => {
    const world = mkWorld();
    const head = git(world.tower, 'rev-parse', 'HEAD').stdout;
    const res = run(process.execPath, publishArgv(world, [], olderNode('20.15.1')), { env: world.env });
    assert.strictEqual(res.status, 1, `exit 1, got: ${res.output}`);
    assert.strictEqual(res.stderr, 'workkit: this Node is v20.15.1; the kit needs 22.22 or newer\n', 'the floor line, nothing else');
    assert.strictEqual(res.stdout, '', 'nothing on stdout');
    assert.deepStrictEqual(world.ghCalls(), [], 'no gh call');
    assert.strictEqual(world.buildPrefix(), null, 'no build');
    assert.strictEqual(fromPages(world), null, 'nothing pushed to gh-pages');
    assert.strictEqual(git(world.tower, 'rev-parse', 'HEAD').stdout, head, 'the home clone where it was');
    assert.strictEqual(git(world.tower, 'worktree', 'list').stdout.trim().split('\n').length, 1, 'and no worktree made');
    cleanup(world.root);
  });
});
