// Tests for workflow/ship/close.js through the ship program (`workkit ship push --close N,M`):
// once the push lands on the default branch, each named issue still open is closed with the
// shipped comment, one closed already passed over, then one label edit takes off the work labels
// the closed ones carry, none when they carry none. The one-read case calls `closeShipped` in a
// node of its own (shipCall), so no other read of the ship's mixes in. The fake gh records each call.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const {
  mkShipWorld, runShip, shipCall, headOf, ghCallsOf, dirty,
} = require('../lib/ship-world');

// The work labels a shipped issue carries in most cases, and the edit's list of them.
const WORK = ['status:qa', 'agent:claimed'];
const LABELS = 'status:qa,agent:claimed';
// The refusal the gh shim's proof-guard gives a close, its first line the one a person reads.
const PROOF_REFUSAL = 'proof-guard: BLOCKED this close of #5: the issue has no Proof: line';

/** An issue as the fake's view answers it: its state and its labels. */
const issueAt = (state, labels = WORK) => ({ state, labels: labels.map((name) => ({ name })) });

// A message closing each of `numbers` on its own line.
const closing = (...numbers) => `fix(ship): the thing\n\n${numbers.map((n) => `Fixes #${n}`).join('\n')}\n`;

/** `ship push --close <numbers>` in a world whose issues are `issues`, the message closing `numbers`. */
const closeShip = (issues, numbers, { refuseClose = {}, list = numbers.join(',') } = {}) => {
  const w = mkShipWorld({ issues, refuseClose });
  dirty(w);
  const res = runShip(w, 'push', ['--close', list], { input: closing(...new Set(numbers)) });
  return { w, ...res };
};

const shipped = (w) => `Shipped in ${headOf(w).slice(0, 7)}: see CHANGELOG [Unreleased].`;

describe('ship close: the close', () => {
  test('open issues 4 and 5: each closed with the work sha\'s comment, then one edit takes the work labels off both, exit 0', () => {
    const { w, code, all } = closeShip({ 4: issueAt('OPEN'), 5: issueAt('OPEN') }, [4, 5]);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(ghCallsOf(w, 'issue', 'close'), [
      ['issue', 'close', '4', '--comment', shipped(w)],
      ['issue', 'close', '5', '--comment', shipped(w)],
    ], 'each issue closed with the shipped comment, in order');
    assert.deepStrictEqual(ghCallsOf(w, 'issue', 'edit'), [['issue', 'edit', '4', '5', '--remove-label', LABELS]], 'one edit naming both');
    const verbs = w.ghCalls().filter(([noun, verb]) => noun === 'issue' && ['close', 'edit'].includes(verb)).map(([, verb]) => verb);
    assert.deepStrictEqual(verbs, ['close', 'close', 'edit'], 'the edit comes after the closes');
  });

  test('issues 4, 5 and 6, 6 closed already: one issues read answers every state before any close, and 6 is passed over with its line', () => {
    const w = mkShipWorld({ issues: { 4: issueAt('OPEN'), 5: issueAt('OPEN'), 6: issueAt('CLOSED') } });
    const sha = headOf(w);
    const call = `async ({ closeShipped }) => {
      const said = [];
      const code = await closeShipped(process.cwd(), ${JSON.stringify(sha)}, ['4', '5', '6'], (line) => said.push(line));
      return { code, said };
    }`;
    const { answer } = shipCall(w.env, w.repo, 'close.js', call);
    assert.strictEqual(answer.code, 0, `0, said: ${answer.said}`);
    const reads = w.ghCalls().filter(([noun, verb]) => (noun === 'api' && verb === 'graphql') || (noun === 'issue' && verb === 'view'));
    assert.deepStrictEqual(reads.map((c) => c.slice(0, 2).join(' ')), ['api graphql'], 'one issues read for the three');
    assert.deepStrictEqual(w.ghCalls()[0].slice(0, 2), ['api', 'graphql'], 'the read comes first');
    assert.deepStrictEqual(ghCallsOf(w, 'issue', 'close').map((c) => c[2]), ['4', '5'], 'the two open ones closed');
    assert.ok(answer.said.includes('#6 was closed already'), `the closed-already line, got: ${answer.said}`);
  });

  test('issue 4 closed already and 5 open: no close for 4, and the edit names 4 and 5, exit 0', () => {
    const { w, code, all } = closeShip({ 4: issueAt('CLOSED'), 5: issueAt('OPEN') }, [4, 5]);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(ghCallsOf(w, 'issue', 'close').map((c) => c[2]), ['5'], 'only 5 is closed');
    assert.deepStrictEqual(ghCallsOf(w, 'issue', 'edit'), [['issue', 'edit', '4', '5', '--remove-label', LABELS]], 'the edit names both');
  });

  test('issue 4 carrying status:qa and agent:claimed, issue 5 carrying status:complete: the one edit removes the three, in the work labels\' order', () => {
    const { w, code, all } = closeShip({ 4: issueAt('OPEN', ['status:qa', 'agent:claimed', 'type:bug']), 5: issueAt('OPEN', ['status:complete']) }, [4, 5]);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.deepStrictEqual(ghCallsOf(w, 'issue', 'edit'), [['issue', 'edit', '4', '5', '--remove-label', 'status:complete,status:qa,agent:claimed']], 'the labels the two carry');
  });

  test('issue 5 named twice: closed once, one edit naming it once, exit 0', () => {
    const { w, code, all } = closeShip({ 5: issueAt('OPEN') }, [5], { list: '5,5' });
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(ghCallsOf(w, 'issue', 'close').length, 1, 'issue 5 closed once');
    assert.deepStrictEqual(ghCallsOf(w, 'issue', 'edit'), [['issue', 'edit', '5', '--remove-label', LABELS]], 'one edit naming 5 once');
  });

  test('issue 5 carrying none of the work labels: closed, no label edit, exit 0', () => {
    const { w, code, all } = closeShip({ 5: issueAt('OPEN', ['type:bug']) }, [5]);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(ghCallsOf(w, 'issue', 'close').length, 1, 'issue 5 closed');
    assert.deepStrictEqual(ghCallsOf(w, 'issue', 'edit'), [], 'no label edit');
  });
});

describe('ship close: a close that fails', () => {
  test('the close of 5 refused with a proof-guard line: that line shows, the edit names 4 alone, exit 1', () => {
    const { w, code, all } = closeShip({ 4: issueAt('OPEN'), 5: issueAt('OPEN') }, [4, 5], {
      refuseClose: { 5: `${PROOF_REFUSAL}\nAdd the Proof: line to the issue, then close it again.\n` },
    });
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.strictEqual(all.includes(PROOF_REFUSAL), true, `the refusal shows, got: ${all}`);
    assert.deepStrictEqual(ghCallsOf(w, 'issue', 'edit'), [['issue', 'edit', '4', '--remove-label', LABELS]], 'the edit names 4 alone, 5 keeps its labels');
  });

  test('issue 9 gh cannot read: no close and no label edit, exit 1', () => {
    const { w, code, all } = closeShip({}, [9]);
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.match(all, /^ship: #9 was not closed: \S/m, 'the close reached the read of #9 and says why it stopped');
    assert.deepStrictEqual(ghCallsOf(w, 'issue', 'close'), [], 'no close');
    assert.deepStrictEqual(ghCallsOf(w, 'issue', 'edit'), [], 'no label edit');
  });
});
