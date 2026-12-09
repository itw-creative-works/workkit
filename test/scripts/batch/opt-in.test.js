// Tests for `workkit batch` in a repo that has not opted in: `show`, `add`,
// `edit`, `remove`, `move` and `go` each refuse with one line, the same for all
// six, and make no .workkit/ there. Each case runs the verb whole against the
// fake GitHub in ./helpers.js, from its `plain` repo.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  mkBatchWorld, ghIssue, said, PLAIN, SESSION,
} = require('./helpers');

describe('workkit batch in a repo that has not opted in', () => {
  test('show, add, edit, remove, move and go each refuse with the same one line, and no .workkit/ is made there', () => {
    // A ready issue there, so the opt-in is the one thing add can refuse it for.
    const world = mkBatchWorld({ issues: { [PLAIN]: [ghIssue(12, ['status:specced'])] } });
    // Each call parses, since one that does not prints the usage line before the opt-in check.
    const calls = [['add', '12'], ['edit', '1', '--name', 'ship', 'the', 'fix'], ['remove', '12'], ['show'], ['move', '1', '1'], ['go', '1']];
    const lines = calls.map((args) => {
      const res = world.run(args, { cwd: 'plain', session: SESSION });
      assert.notStrictEqual(res.code, 0, `${args.join(' ')} is refused (${said(res)})`);
      assert.strictEqual(res.err.trim().split('\n').length, 1, `${args.join(' ')}: one line (${said(res)})`);
      assert.strictEqual(fs.existsSync(path.join(world.roots.plain, '.workkit')), false, `${args.join(' ')}: no .workkit/ made`);
      return res.err.trim();
    });
    assert.strictEqual(lines[0].length > 0, true, `add says its line (${lines[0]})`);
    assert.deepStrictEqual(lines, calls.map(() => lines[0]), 'the one opt-in line, whatever the verb');
  });
});
