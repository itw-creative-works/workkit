// A run of the kit's ci.yml as GitHub would make it: what the event and `scope` say, the legs of a job on their machines,
// the steps that run on one, and what a step sees in its `env`. It reads the workflow over workflow-jobs.js and answers
// each `${{ }}` over workflow-expr.js.
// Consumers: test/scripts/ci-workflow.test.js, test/scripts/ci-workflow-parts.test.js and test/lib/ci-leg.js.

const path = require('path');
const assert = require('node:assert/strict');
const {
  jobKey, jobValue, parseSteps, kitCalls, matrixOf,
} = require('./workflow-jobs');
const { valueIn, runsIf } = require('./workflow-expr');

const CI = path.join(__dirname, '..', '..', '.github', 'workflows', 'ci.yml');
const LINUX = 'ubuntu-latest';
const WINDOWS = 'windows-latest';
// What GitHub says of a machine of each system, where it checks the repo out and where its user's home is.
const MACHINES = {
  [LINUX]: { runner: { os: 'Linux', temp: '/home/runner/work/_temp' }, workspace: '/home/runner/work/app/app', home: '/home/runner' },
  [WINDOWS]: { runner: { os: 'Windows', temp: 'D:\\a\\_temp' }, workspace: 'D:\\a\\app\\app', home: 'C:\\Users\\runneradmin' },
};

/** The steps of <job>, parsed. */
const ciSteps = (job) => parseSteps(jobKey(CI)(job, 'steps'));
/** Whether a step starts the kit script <script>. */
const starts = (step, script) => kitCalls(step).some((call) => call.script === script);
/** Whether a step uses <action>, at whatever version. */
const uses = (step, action) => (step.uses || '').startsWith(`${action}@`);
/** What a step is: the kit script it starts, else its action without the version. */
const whatIs = (step) => kitCalls(step)[0]?.script ?? (step.uses || step.run || '').replace(/@.*$/, '');
/** The one step of <job> that `is` picks. */
const stepOf = (job, is) => {
  const found = ciSteps(job).filter(is);
  assert.strictEqual(found.length, 1, `one such step in jobs.${job}, got: ${JSON.stringify(ciSteps(job).map(whatIs))}`);
  return found[0];
};

/**
 * A pull request's run as the jobs after `scope` see it.
 * @param {string[]} legs - what `scope` answered, each `<system> <part>`, or `<system>` alone for a whole
 * @param {object} [options] - `github` over what GitHub says of the run; `suite` how that job ended, `success` unless given
 * @returns {object} its contexts
 */
const runOf = (legs, { github = {}, suite = 'success' } = {}) => {
  const list = legs.map((leg) => leg.split(' ')).map(([os, part]) => (part === undefined ? { os } : { os, part }));
  const split = [...new Set(list.filter(({ part }) => part !== undefined).map(({ os }) => os))];
  return {
    github: {
      workflow: 'workkit checks', event_name: 'pull_request', ref: 'refs/pull/7/merge', sha: 'a'.repeat(40), run_id: '501', run_attempt: '1', ...github,
    },
    needs: { scope: { result: 'success', outputs: { run: 'true', legs: JSON.stringify(list), split: JSON.stringify(split) } }, suite: { result: suite } },
  };
};

/** Each leg <job> makes of a run: what GitHub tells there, and `system`, the runner it starts on. */
const legsIn = (job, run) => matrixOf(CI, job, run).map((matrix, i, { length }) => {
  const system = valueIn(jobValue(CI, job, 'runs-on'), { ...run, matrix });
  assert.ok(system in MACHINES, `a runner of the kit's, got: ${system}`);
  const { runner, workspace } = MACHINES[system];
  return {
    ...run, github: { ...run.github, workspace }, strategy: { 'job-index': i, 'job-total': length }, matrix, runner, system,
  };
});

/** What a suite leg knows of its own steps once its tests ended as `tests`, where ci-times.js answered `keep`. */
const endedOn = (leg, tests, keep = 'true') => ({
  ...leg,
  steps: Object.fromEntries(ciSteps('suite').map((step) => {
    const how = starts(step, 'ci-test.js') ? tests : 'success';
    return [step.id, { outcome: how, conclusion: how, outputs: starts(step, 'ci-times.js') ? { keep } : {} }];
  })),
});

/** The steps that run on a suite leg before its tests and after them, where those ended as `tests` and ci-times.js answered `keep`. */
const ranOn = (leg, tests, keep) => {
  const steps = ciSteps('suite');
  const at = steps.findIndex((step) => starts(step, 'ci-test.js'));
  assert.ok(at >= 0, 'a step that starts ci-test.js');
  const known = endedOn(leg, tests, keep);
  return {
    before: steps.slice(0, at).filter((step) => runsIf(step.if, known)),
    after: steps.slice(at + 1).filter((step) => runsIf(step.if, known, tests)),
  };
};

/**
 * The variables ci.yml hands the step that starts ci-times.js, on a check whose tests ended as `tests`.
 * @param {string} job - `suite` for a leg that is a whole system, `times` for one that ran in parts
 * @param {string} tests - `success` or `failure`
 * @returns {object}
 */
const timesEnv = (job, tests) => {
  const [leg] = legsIn(job, runOf(job === 'suite' ? [LINUX] : [`${LINUX} 1/2`, `${LINUX} 2/2`], { suite: tests }));
  const known = job === 'suite' ? endedOn(leg, tests) : leg;
  const { env } = stepOf(job, (step) => starts(step, 'ci-times.js'));
  return Object.fromEntries(Object.entries(env).map(([name, value]) => [name, String(valueIn(value, known) ?? '')]));
};

module.exports = {
  CI, LINUX, WINDOWS, MACHINES, ciSteps, starts, uses, whatIs, stepOf, runOf, legsIn, ranOn, timesEnv,
};
