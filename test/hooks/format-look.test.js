// Tests for the look at a chat's first prompt for open issues out of the issue format, hooks/mods/format-look.js:
// rewriteDue(issue), whether a rewrite is due and can land now, and lookLine(issues), the one line that hands a chat
// the five changed last. An issue is `{ number, title, body, labels: [{ name }] }`, as changedIssuesArgv answers one
// (./gh.test.js). The read, its marks and the wiring: test/mods/session-start.test.ts.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');
const {
  TITLE, bodyOf, SMALL, filedWith, AS_FILED, WITHOUT_DONE, SMALL_ITEM, WITHOUT_CONTRACT, OLD_SHAPE,
} = require('../tower/spec-bodies');

/** An open issue at `status`, no label for null. */
const issueAt = (status, body, { number = 7, title = TITLE } = {}) => ({
  number, title, body, labels: status === null ? [] : [{ name: `status:${status}` }, { name: 'type:bug' }],
});

describe('format-look: the issues a rewrite is due on', () => {
  test('case 65: one that lacks a heading due at filing is due wherever it stands, but at status:building; at status:specced only when nothing a design or an answer gives is missing too', () => {
    const table = [
      ['at inbox with no ## Done', issueAt('inbox', WITHOUT_DONE), true],
      ['at blocked in the old shape', issueAt('blocked', OLD_SHAPE), true],
      ['at qa with no ## Done', issueAt('qa', WITHOUT_DONE), true],
      ['with no status', issueAt(null, WITHOUT_DONE), true],
      ['with no body at all, null as GitHub answers it', issueAt('inbox', null), true],
      ['at inbox in the format', issueAt('inbox', AS_FILED), false],
      ['at building with no ## Done', issueAt('building', WITHOUT_DONE), false],
      ['at specced with no Contract, its title amiss', issueAt('specced', WITHOUT_CONTRACT, { title: 'The window flickers' }), false],
      ['at specced with a question open, its title amiss', issueAt('specced', bodyOf([...filedWith('## Decisions', '- Open: which?'), SMALL]), { title: 'The window flickers' }), false],
      ['at specced with nothing amiss but its title', issueAt('specced', SMALL_ITEM, { title: 'The window flickers' }), true],
      ['at specced in the format', issueAt('specced', SMALL_ITEM), false],
    ];
    const { rewriteDue } = mods('format-look');
    assert.deepStrictEqual(table.map(([what, issue]) => [what, issue, rewriteDue(issue)]), table);
  });
});

describe('format-look: the line a chat is told', () => {
  const numbersIn = (line) => [...line.matchAll(/#(\d+)/g)].map(([, n]) => Number(n));

  test('case 66: of eight out of the format among others, it says 8 and names the five changed last, in that order', () => {
    const due = [31, 12, 40, 15, 41, 9, 8, 7];
    const issues = due.map((number) => issueAt('inbox', WITHOUT_DONE, { number }));
    issues.splice(1, 0, issueAt('inbox', AS_FILED, { number: 50 }), issueAt('building', WITHOUT_DONE, { number: 51 }));
    const line = mods('format-look').lookLine(issues);
    assert.deepStrictEqual(numbersIn(line), due.slice(0, 5), `the five, got: ${line}`);
    assert.match(line, /\b8\b/, `the count, got: ${line}`);
    assert.ok(line.includes('briefs/issue-rewriter.md'), `the brief, got: ${line}`);
  });

  test('case 64: with every issue in the format, or none open, there is no line', () => {
    const { lookLine } = mods('format-look');
    assert.deepStrictEqual([lookLine([issueAt('inbox', AS_FILED), issueAt('specced', SMALL_ITEM)]), lookLine([])], [null, null]);
  });
});
