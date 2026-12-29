// Tests for standards.js: the two rulesets a heal makes on the default branch.
// The shared prologue is ./helpers.js.

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { isCall, fmtCalls } = require('../../lib/argv-log');
const { linesOf } = require('../../lib/run-lists');
const {
  RULESET_NAMES, desiredLabels, makeRepo, makeGhStub, ghCalls, rulesetsOf, runScript,
} = require('./helpers');
const { PLAN_DENIED } = require('./standards-answers');

const [TESTS_PASS, NO_FORCE] = RULESET_NAMES;

// The two bodies as GitHub has to get them, written out by hand.
const BODIES = [
  {
    name: 'workkit: tests must pass before a merge',
    target: 'branch',
    enforcement: 'active',
    bypass_actors: [{ actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'always' }],
    conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
    rules: [{
      type: 'required_status_checks',
      parameters: {
        strict_required_status_checks_policy: false,
        do_not_enforce_on_create: true,
        required_status_checks: [{ context: 'checks / test' }],
      },
    }],
  },
  {
    name: 'workkit: no force push or deletion',
    target: 'branch',
    enforcement: 'active',
    bypass_actors: [],
    conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
    rules: [{ type: 'non_fast_forward' }, { type: 'deletion' }],
  },
];

const REPO_READ = ['api', 'repos/{owner}/{repo}'];
const LIST = ['api', 'repos/stub/repo/rulesets?includes_parents=false&per_page=100'];
const MAKE = ['api', '-X', 'POST', 'repos/stub/repo/rulesets', '--input', '-'];

/** A repo and a gh signed in to a GitHub that holds every label and answers the repo read, `opts` laid over. */
const worldWith = (opts = {}) => ({ repo: makeRepo(), stub: makeGhStub({ repoRead: true, labels: desiredLabels(), ...opts }) });

/** The heal of `world`: its exit, its output, and each line of the rulesets step, trimmed. */
const healed = ({ repo, stub }) => {
  const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
  const lines = linesOf(output).map((line) => line.trim()).filter((line) => line.includes('rulesets:'));
  return { code, output, lines };
};

/** Every `gh api` call the heal made, the repo read without its `--jq`. */
const apiCalls = (stub) => ghCalls(stub).filter((c) => isCall(c, 'api')).map((c) => (isCall(c, ...REPO_READ) ? c.slice(0, 2) : c));

const made = (stub) => rulesetsOf(stub).map(({ name }) => name);

/** Asserts a heal that could not finish the step still passed: exit 0, and never called unfinished. */
const passes = ({ code, output }, what) => {
  assert.strictEqual(code, 0, `${what}: exit 0, got: ${output}`);
  assert.ok(!output.includes('not fully standardized'), `${what}: not called unfinished, got: ${output}`);
};

describe('standards.js: the rulesets', () => {
  test('case 1: a repo GitHub holds none for gets the two, whole and in order, a line for each, exit 0', () => {
    const world = worldWith();
    const { code, output, lines } = healed(world);
    assert.deepStrictEqual(rulesetsOf(world.stub), BODIES, `the two bodies, got: ${output}`);
    assert.deepStrictEqual(ghCalls(world.stub).filter((c) => c.includes('POST')), [MAKE, MAKE], 'each POSTed to the repo\'s rulesets');
    assert.deepStrictEqual(lines, [`✓ rulesets: created "${TESTS_PASS}"`, `✓ rulesets: created "${NO_FORCE}"`], `both lines, got: ${output}`);
    assert.strictEqual(code, 0, `exit 0, got: ${output}`);
  });

  test('case 2: the same heal asks GitHub\'s API for the repo and the list once each, and posts twice', () => {
    const world = worldWith();
    const { output } = healed(world);
    const calls = apiCalls(world.stub);
    assert.deepStrictEqual(calls, [REPO_READ, LIST, MAKE, MAKE], `these calls and no other, got: ${fmtCalls(calls)}\n${output}`);
  });

  test('case 3: a second heal finds the two the first one made, makes none, and says so', () => {
    const world = worldWith();
    healed(world);
    assert.deepStrictEqual(made(world.stub), RULESET_NAMES, 'the first heal made both');
    const { output, lines } = healed(world);
    assert.deepStrictEqual(made(world.stub), RULESET_NAMES, `nothing more is POSTed, got: ${output}`);
    assert.deepStrictEqual(lines, [`· rulesets: "${TESTS_PASS}" already there`, `· rulesets: "${NO_FORCE}" already there`], `both lines, got: ${output}`);
  });

  test('case 4: with one of the two there, only the other is made, a repo\'s own near its name notwithstanding', () => {
    for (const [there, missing] of [[TESTS_PASS, NO_FORCE], [NO_FORCE, TESTS_PASS]]) {
      const world = worldWith({ rulesets: [{ name: there }, { name: `${missing} (ours)` }] });
      const { output } = healed(world);
      assert.deepStrictEqual(made(world.stub), [missing], `"${there}" there: the other alone, got: ${output}`);
    }
  });

  test('case 5: ours switched off by hand, beside the repo\'s own: GitHub is read and never written', () => {
    const world = worldWith({
      rulesets: [{ name: 'protect the release tags' }, ...RULESET_NAMES.map((name) => ({ name, enforcement: 'disabled' })), { name: 'two reviews', enforcement: 'evaluate' }],
    });
    const { output } = healed(world);
    const calls = apiCalls(world.stub);
    assert.deepStrictEqual(calls, [REPO_READ, LIST], `the two reads and no write, got: ${fmtCalls(calls)}\n${output}`);
  });

  test('case 6: an organization\'s ruleset under one of our names: the repo still gets both of its own', () => {
    const world = worldWith({ rulesets: [{ name: NO_FORCE, source_type: 'Organization' }] });
    const { output } = healed(world);
    assert.deepStrictEqual(made(world.stub), RULESET_NAMES, `both are made, got: ${output}`);
  });

  test('case 7: ours last of 60 rulesets: both are found', () => {
    const others = Array.from({ length: 58 }, (_, i) => ({ name: `rule ${i + 1}` }));
    const world = worldWith({ rulesets: [...others, ...RULESET_NAMES.map((name) => ({ name }))] });
    const { output, lines } = healed(world);
    assert.deepStrictEqual(made(world.stub), [], `nothing is POSTed, got: ${output}`);
    assert.deepStrictEqual(lines, [`· rulesets: "${TESTS_PASS}" already there`, `· rulesets: "${NO_FORCE}" already there`], `both are there, got: ${output}`);
  });

  test('case 8: a plan with no rulesets: none is made, one line gives GitHub\'s reason, and the heal passes', () => {
    const world = worldWith({ rulesetsFail: PLAN_DENIED });
    const res = healed(world);
    assert.deepStrictEqual(made(world.stub), [], `nothing is POSTed, got: ${res.output}`);
    assert.deepStrictEqual(res.lines, [`· rulesets: could not read the repo's list: ${PLAN_DENIED}; skipped`], `the one line, got: ${res.output}`);
    passes(res, 'the plan refused');
  });

  test('case 9: a list gh answers with nothing, or with no array: none is made, and the line names each one\'s why', () => {
    for (const [what, opts, why] of [
      ['answered with nothing', { rulesetsSay: '' }, 'gh returned nothing'],
      ['a text that is no JSON', { rulesetsSay: '<html>502 Bad Gateway</html>\n' }, "gh's answer did not parse"],
      ['a JSON object', { rulesetsSay: '{"message":"Server Error"}\n' }, "gh's answer did not parse"],
    ]) {
      const world = worldWith(opts);
      const { output, lines } = healed(world);
      assert.deepStrictEqual(made(world.stub), [], `${what}: nothing is POSTed, got: ${output}`);
      assert.deepStrictEqual(lines, [`· rulesets: could not read the repo's list: ${why}; skipped`], `${what}: its why, got: ${output}`);
    }
  });

  test('case 10: each POST refused: both are tried, each line gives the reason, and the heal passes', () => {
    const REFUSAL = 'gh: Not Found (HTTP 404)';
    const world = worldWith({ rulesetCreateFails: REFUSAL });
    const res = healed(world);
    assert.deepStrictEqual(made(world.stub), RULESET_NAMES, `both are tried, got: ${res.output}`);
    assert.deepStrictEqual(
      res.lines,
      RULESET_NAMES.map((name) => `· rulesets: could not create "${name}": ${REFUSAL}`),
      `a line for each, got: ${res.output}`,
    );
    passes(res, 'each POST refused');
  });

  test('case 11: gh signed out, or an origin GitHub does not name: no rulesets call and no rulesets line', () => {
    for (const [what, opts] of [['signed out', { authed: false }], ['no name', { repoRead: false }]]) {
      const world = worldWith(opts);
      const { output, lines } = healed(world);
      const calls = ghCalls(world.stub).filter((c) => c.some((arg) => arg.includes('rulesets')));
      assert.deepStrictEqual(calls, [], `${what}: no call reaches a rulesets route, got: ${fmtCalls(calls)}`);
      assert.deepStrictEqual(lines, [], `${what}: no line, got: ${output}`);
    }
  });
});
