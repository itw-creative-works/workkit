// Tests for `workkit batch` in a repo that has not opted in: `show`, `add`,
// `remove`, `fill`, `move` and `go` each refuse with one line, the same for all
// six, and make no .workkit/ there. Each case runs the verb whole against the fake
// GitHub in ./helpers.js, from its `plain` repo.

const fs = require('fs');
const path = require('path');
const { describe, test, expect } = require('../../lib/harness');
const {
  mkBatchWorld, ghIssue, said, PLAIN, SESSION,
} = require('./helpers');

describe('workkit batch in a repo that has not opted in', () => {
  test('show, add, remove, fill, move and go each refuse with the same one line, and no .workkit/ is made there', () => {
    // A ready issue there, so the opt-in is the one thing add or fill can refuse it for.
    const world = mkBatchWorld({ issues: { [PLAIN]: [ghIssue(12, ['status:specced'])] } });
    const calls = [['add', '12'], ['remove', '12'], ['show'], ['fill'], ['move', '1', '1'], ['go', '1']];
    const lines = calls.map((args) => {
      const res = world.run(args, { cwd: 'plain', session: SESSION });
      expect(res.code !== 0, `${args.join(' ')} is refused (${said(res)})`).toBe(true);
      expect(res.err.trim().split('\n'), `${args.join(' ')}: one line (${said(res)})`).toHaveLength(1);
      expect(fs.existsSync(path.join(world.roots.plain, '.workkit')), `${args.join(' ')}: no .workkit/ made`).toBe(false);
      return res.err.trim();
    });
    expect(lines[0].length > 0, `add says its line (${lines[0]})`).toBe(true);
    expect(lines, 'the one opt-in line, whatever the verb').toEqual(calls.map(() => lines[0]));
  });
});
