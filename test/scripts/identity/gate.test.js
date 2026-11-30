// Tests for workflow/identity/gate.js's classifier, classify(argv, repo): the gh
// argv the shim hands the gate, read into one step per judged issue ({ sub, number,
// add, remove }), the call's kind (`write` or `read`) and the repo it acts on
// (`repo` when argv names none). A unit case; the wiring is gh-shim.test.js's.
// And for sessionGates(call, facts), the findings spend of a create whose grant
// another call used between the gate's read and its locked edit.

const path = require('path');
const { isDeepStrictEqual } = require('util');
const {
  describe, test, expect,
} = require('../../lib/harness');
const { chainFacts } = require('../../lib/mods-inputs');
const { USED_FIRST } = require('../../lib/ship-pass');

const GATE = path.join(__dirname, '..', '..', '..', 'workflow', 'identity', 'gate.js');

// The repo the shim resolved from the cwd, which an argv naming its own repo overrides.
const CWD_REPO = 'cwd/repo';

/** The classifier's answer, its kind, repo and steps alone, each number as text. */
const read = (argv) => {
  const { kind, repo, steps } = require(GATE).classify(argv, CWD_REPO);
  return {
    kind,
    repo,
    steps: steps.map(({
      sub, number, add, remove,
    }) => ({
      sub, number: String(number), add, remove,
    })),
  };
};

const step = (sub, number, add = [], remove = []) => ({
  sub, number: String(number), add, remove,
});

describe('identity/gate: the classifier', () => {
  test('case 10: every argv maps to its steps, its write or read kind, and its repo', async () => {
    const table = [
      [['issue', 'edit', '7', '8', '--add-label', 'a,b', '--remove-label', 'c'],
        { kind: 'write', repo: CWD_REPO, steps: [step('edit', 7, ['a', 'b'], ['c']), step('edit', 8, ['a', 'b'], ['c'])] }],
      // -R, --repo and a URL are the shim's to resolve; the classifier keeps the repo it was given.
      [['issue', 'edit', '5', '-R', 'o/n', '--add-label', 'status:qa'],
        { kind: 'write', repo: CWD_REPO, steps: [step('edit', 5, ['status:qa'])] }],
      [['issue', 'close', '5', '--repo=o/n'],
        { kind: 'write', repo: CWD_REPO, steps: [step('close', 5)] }],
      [['issue', 'edit', 'https://github.com/o/n/issues/9', '--add-label', 'status:qa'],
        { kind: 'write', repo: CWD_REPO, steps: [step('edit', 9, ['status:qa'])] }],
      [['pr', 'merge', '3'], { kind: 'write', repo: CWD_REPO }],
      [['api', '-X', 'PATCH', 'repos/o/n/issues/7', '-F', 'state=closed'],
        { kind: 'write', repo: 'o/n', steps: [step('close', 7)] }],
      [['issue', 'view', '7'], { kind: 'read', repo: CWD_REPO }],
    ];
    // A call no verdict judges (a pull request, a read) is held to its kind and repo alone.
    const misses = table.map(([argv, expected]) => [argv, expected, read(argv)])
      .map(([argv, expected, got]) => [argv, expected, expected.steps ? got : { kind: got.kind, repo: got.repo }])
      .filter(([, expected, got]) => !isDeepStrictEqual(got, expected))
      .map(([argv, expected, got]) => `gh ${argv.join(' ')}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`);
    expect(misses.length === 0, misses.join('\n')).toBeTruthy();
  });
});

describe('identity/gate: a file grant another call used first', () => {
  /** The session gates' verdicts for one create: the pass reads as holding `file`, and its locked edit writes nothing. */
  const usedUp = (title) => {
    const { facts } = chainFacts('findings', 'file');
    const call = require(GATE).classify(['issue', 'create', '--title', title, '--body', 'notes'], CWD_REPO);
    return require(GATE).sessionGates(call, { ...facts, editMarker: async () => false });
  };

  test('a review notes create is blocked, its line saying another call used the grant', async () => {
    const verdicts = await usedUp('review notes from the 0.3.0 ship');
    const deny = verdicts.find((verdict) => verdict?.deny)?.deny ?? '';
    expect(USED_FIRST.test(deny), `the grant was used first, got: ${JSON.stringify(verdicts)}`).toBe(true);
  });

  test('a create with any other title passes', async () => {
    const verdicts = await usedUp('feat: a thing to build');
    expect(verdicts.some((verdict) => verdict?.deny), `no block, got: ${JSON.stringify(verdicts)}`).toBe(false);
  });
});
