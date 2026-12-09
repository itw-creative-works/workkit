// Tests for workflow/ship/close.js (`workkit ship close <x.y.z|sha> <N>...`): each
// named issue still open closed with the shipped comment, one closed already passed
// over, then one label edit taking off the work labels the closed ones carry, none
// when they carry none. The `gh` is a recording stand-in answering each issue's state
// and labels; a call refused before gh asks it nothing.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp,
} = require('../lib/harness');
const { stubToolJs } = require('../lib/platform');
const { recordArgvJs, readArgv } = require('../lib/argv-log');
const {
  mkShipRepo, runShip, lines, OPT_OUTS,
} = require('../lib/ship-world');
const { NOT_FOUND } = require('../lib/issues-read-answers');

// The work labels a shipped issue carries in most cases, and the edit's list of them.
const WORK = ['status:qa', 'agent:claimed'];
const LABELS = 'status:qa,agent:claimed';
const V123 = 'Shipped in v1.2.3: see CHANGELOG [1.2.3].';
const SHA = 'abcdef0123456789abcdef0123456789abcdef01';
// The refusal the gh shim's proof-guard gives a close, its first line the one a person reads.
const PROOF_REFUSAL = 'proof-guard: BLOCKED this close of #5: the issue has no Proof: line';

/** An issue as the stub's view answers it: its state and the names of its labels. */
const issueAt = (state, labels = WORK) => ({ state, labels });

/**
 * A recording `gh` on its own bin folder: an issues read answers each `issues[N]`
 * (issueAt's state and labels) as GitHub does, an unknown issue null beside its error and exit 1;
 * `issue close <N>` with `refused[N]` on stderr exits 1;
 * every other call exits 0 saying nothing.
 * @param {object} issues - issue number to issueAt's answer
 * @param {object} [refused] - issue number to the stderr its close is refused with
 * @returns {{binDir: string, calls: Function}} `calls()` is every argv, in order
 */
const closeGh = (issues, refused = {}) => {
  const dir = mkTmp('ship-close-gh-');
  const binDir = path.join(dir, 'bin');
  fs.mkdirSync(binDir);
  const log = path.join(dir, 'gh.log');
  stubToolJs(binDir, 'gh', [
    recordArgvJs(JSON.stringify(log)),
    `const issues = ${JSON.stringify(issues)};`,
    `const refused = ${JSON.stringify(refused)};`,
    `const { servedIssuesRead } = require(${JSON.stringify(require.resolve('../lib/issues-read-answers'))});`,
    'const [noun, verb, n] = process.argv.slice(2);',
    'const read = servedIssuesRead(process.argv.slice(2), (k) => issues[k] && { state: issues[k].state, labels: issues[k].labels.map((name) => ({ name })) });',
    'if (read !== null) process.exitCode = read;',
    "else if (noun === 'issue' && verb === 'close' && refused[n]) {",
    '  process.stderr.write(refused[n]);',
    '  process.exitCode = 1;',
    '}',
  ].join('\n'));
  return { binDir, calls: () => readArgv(log) };
};

// The `gh issue <verb>` calls among `calls`, in order.
const issueCalls = (calls, verb) => calls.filter(([noun, v]) => noun === 'issue' && v === verb);

const close = (g, gh, args) => runShip(g, 'close', args, { binDirs: [gh.binDir] });

describe('ship close: the close', () => {
  test('open issues 4 and 5 and version 1.2.3: each closed with the version\'s comment, then one edit takes the work labels off both, exit 0', () => {
    const g = mkShipRepo();
    const gh = closeGh({ 4: issueAt('OPEN'), 5: issueAt('OPEN') });
    const { code, out, err } = close(g, gh, ['1.2.3', '4', '5']);
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.deepStrictEqual(issueCalls(gh.calls(), 'close'), [
      ['issue', 'close', '4', '--comment', V123],
      ['issue', 'close', '5', '--comment', V123],
    ], 'each issue closed with the shipped comment, in order');
    assert.deepStrictEqual(issueCalls(gh.calls(), 'edit'), [['issue', 'edit', '4', '5', '--remove-label', LABELS]], 'one edit naming both');
    const order = gh.calls().map(([, verb]) => verb).filter((verb) => verb !== 'graphql');
    assert.deepStrictEqual(order, ['close', 'close', 'edit'], 'the edit comes after the closes');
  });

  test('issues 4, 5 and 6, 6 closed already: one issues read answers every state before any close, the same lines and closes as one view each', () => {
    const g = mkShipRepo();
    const gh = closeGh({ 4: issueAt('OPEN'), 5: issueAt('OPEN'), 6: issueAt('CLOSED') });
    const { code, out, err } = close(g, gh, ['1.2.3', '4', '5', '6']);
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    const reads = gh.calls().filter(([noun, verb]) => (noun === 'api' && verb === 'graphql') || (noun === 'issue' && verb === 'view'));
    assert.deepStrictEqual(reads.map((c) => c.slice(0, 2).join(' ')), ['api graphql'], 'one issues read for the three');
    assert.deepStrictEqual(gh.calls()[0].slice(0, 2), ['api', 'graphql'], 'the read comes first');
    assert.deepStrictEqual(issueCalls(gh.calls(), 'close').map((c) => c[2]), ['4', '5'], 'the two open ones closed');
    assert.strictEqual(lines(err).includes('ship-close: #6 was closed already'), true, `the closed-already line, got: ${err}`);
  });

  test('a sha and open issue 4: the comment names the sha\'s first seven and the Unreleased section', () => {
    const g = mkShipRepo();
    const gh = closeGh({ 4: issueAt('OPEN') });
    const { code, out, err } = close(g, gh, [SHA, '4']);
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.deepStrictEqual(issueCalls(gh.calls(), 'close'), [
      ['issue', 'close', '4', '--comment', 'Shipped in abcdef0: see CHANGELOG [Unreleased].'],
    ], 'the sha\'s comment');
  });

  test('issue 4 closed already and 5 open: no close for 4, its closed-already line, and the edit names 4 and 5, exit 0', () => {
    const g = mkShipRepo();
    const gh = closeGh({ 4: issueAt('CLOSED'), 5: issueAt('OPEN') });
    const { code, out, err } = close(g, gh, ['1.2.3', '4', '5']);
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.deepStrictEqual(issueCalls(gh.calls(), 'close'), [['issue', 'close', '5', '--comment', V123]], 'only 5 is closed');
    assert.strictEqual(lines(err).includes('ship-close: #4 was closed already'), true, `the closed-already line, got: ${err}`);
    assert.deepStrictEqual(issueCalls(gh.calls(), 'edit'), [['issue', 'edit', '4', '5', '--remove-label', LABELS]], 'the edit names both');
  });

  test('the close of 5 refused with a proof-guard line: the not-closed line quoting it, the edit names 4 alone, exit 1', () => {
    const g = mkShipRepo();
    const gh = closeGh({ 4: issueAt('OPEN'), 5: issueAt('OPEN') }, { 5: `${PROOF_REFUSAL}\nAdd the Proof: line to the issue, then close it again.\n` });
    const { code, out, err } = close(g, gh, ['1.2.3', '4', '5']);
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(lines(err).includes(`ship-close: #5 was not closed: ${PROOF_REFUSAL}`), true, `the not-closed line, got: ${err}`);
    assert.deepStrictEqual(issueCalls(gh.calls(), 'edit'), [['issue', 'edit', '4', '--remove-label', LABELS]], 'the edit names 4 alone, 5 keeps its labels');
  });

  test('v1.2.3 #4 reads as version 1.2.3 and issue 4', () => {
    const g = mkShipRepo();
    const gh = closeGh({ 4: issueAt('OPEN') });
    const { code, out, err } = close(g, gh, ['v1.2.3', '#4']);
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.deepStrictEqual(issueCalls(gh.calls(), 'close'), [['issue', 'close', '4', '--comment', V123]], 'issue 4 closed with the version\'s comment');
    assert.deepStrictEqual(issueCalls(gh.calls(), 'edit'), [['issue', 'edit', '4', '--remove-label', LABELS]], 'and its labels taken off');
  });

  test('issue 4 carrying status:qa and agent:claimed, issue 5 carrying status:complete: the one edit removes the three, in the work labels\' order', () => {
    const g = mkShipRepo();
    const gh = closeGh({ 4: issueAt('OPEN', ['status:qa', 'agent:claimed', 'type:bug']), 5: issueAt('OPEN', ['status:complete']) });
    const { code, out, err } = close(g, gh, ['1.2.3', '4', '5']);
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.deepStrictEqual(issueCalls(gh.calls(), 'edit'), [['issue', 'edit', '4', '5', '--remove-label', 'status:complete,status:qa,agent:claimed']], 'the labels the two carry');
  });

  test('issue 7 named twice, as 7 and #7: closed once, one closed line, one edit naming it once, exit 0', () => {
    const g = mkShipRepo();
    const gh = closeGh({ 7: issueAt('OPEN') });
    const { code, out, err } = close(g, gh, ['1.2.3', '7', '#7']);
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.deepStrictEqual(issueCalls(gh.calls(), 'close'), [['issue', 'close', '7', '--comment', V123]], 'issue 7 closed once');
    assert.deepStrictEqual(lines(err).filter((l) => l === 'ship-close: closed #7'), ['ship-close: closed #7'], `one closed line, got: ${err}`);
    assert.deepStrictEqual(issueCalls(gh.calls(), 'edit'), [['issue', 'edit', '7', '--remove-label', LABELS]], 'one edit naming 7 once');
  });

  test('issue 4 carrying none of the work labels: closed, no label edit, exit 0', () => {
    const g = mkShipRepo();
    const gh = closeGh({ 4: issueAt('OPEN', ['type:bug']) });
    const { code, out, err } = close(g, gh, ['1.2.3', '4']);
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.deepStrictEqual(issueCalls(gh.calls(), 'close'), [['issue', 'close', '4', '--comment', V123]], 'issue 4 closed');
    assert.deepStrictEqual(issueCalls(gh.calls(), 'edit'), [], 'no label edit');
  });

  test('issue 9 gh cannot view: the not-closed line naming the view and gh\'s own line, no label edit, exit 1', () => {
    const g = mkShipRepo();
    const gh = closeGh({});
    const { code, out, err } = close(g, gh, ['1.2.3', '9']);
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(lines(err).includes(`ship-close: #9 was not closed: gh api graphql failed: ${NOT_FOUND(9)}`), true, `the not-closed line, got: ${err}`);
    assert.deepStrictEqual(issueCalls(gh.calls(), 'edit'), [], 'no label edit');
  });
});

describe('ship close: refused before gh', () => {
  test('a first argument neither a version nor a sha, no issue after it, or an issue x: the usage line, exit 2, no gh call', () => {
    const g = mkShipRepo();
    const gh = closeGh({ 4: issueAt('OPEN') });
    for (const args of [['main', '4'], ['abcdef', '4'], ['1.2.3'], ['1.2.3', 'x']]) {
      const { code, out, err } = close(g, gh, args);
      assert.strictEqual(code, 2, `[${args}] exit 2, got: ${out}${err}`);
      assert.strictEqual(lines(err).some((l) => l.endsWith('usage: workkit ship close <x.y.z|sha> <N>...')), true, `[${args}] the usage line, got: ${err}`);
    }
    assert.deepStrictEqual(gh.calls(), [], 'gh was never asked');
  });

  test('a folder outside any repo: the not-a-repo line, exit 1', () => {
    const g = mkShipRepo();
    const gh = closeGh({ 4: issueAt('OPEN') });
    const outside = mkTmp('ship-close-outside-');
    const { code, out, err } = runShip(g, 'close', ['1.2.3', '4'], { cwd: outside, binDirs: [gh.binDir] });
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(lines(err).includes(`ship-close: ${outside} is not inside a git repo, so no issue was closed`), true, `the not-a-repo line, got: ${err}`);
  });

  test('a repo with no settings file, and one saying enabled false, issue 4 open: the not-participating line naming workkit enable, exit 1, no gh call', () => {
    for (const [name, optOut] of OPT_OUTS) {
      const g = mkShipRepo();
      optOut(g);
      const root = g.git('rev-parse', '--show-toplevel').trim();
      const gh = closeGh({ 4: issueAt('OPEN') });
      const { code, out, err } = close(g, gh, ['1.2.3', '4']);
      assert.strictEqual(code, 1, `${name}: exit 1, got: ${out}${err}`);
      assert.deepStrictEqual(lines(err), [`ship-close: ${root} is not a participating repo, so no issue was closed; \`workkit enable\` joins it`], `${name}: the one not-participating line, got: ${err}`);
      assert.deepStrictEqual(gh.calls(), [], `${name}: gh was never asked`);
    }
  });
});
