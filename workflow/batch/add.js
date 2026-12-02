#!/usr/bin/env node
// workflow/batch/add.js (`workkit batch add <issue>... [--batch <n>] [--name <words>]`):
// put issues at a stage the plan holds in a new last batch at waiting, or in batch n not complete,
// where an issue the plan holds moves from its batch; each judged by GitHub's labels (admit in
// hooks/mods/batch.js), then the batch's status set from GitHub in the same call (planCaughtUp).
// One refused issue refuses the call, and nothing is written; so does an added issue GitHub cannot read.

const { sayAs } = require('../lib/say');
const {
  verbRoot, planCall, issuesOf, isBatchNumber,
} = require('./lib');
const {
  admit, batchIndexOf, issuesText, planCaughtUp, shortForm,
} = require('../../hooks/mods/batch.js');

const USAGE = 'usage: workkit batch add <issue>... [--batch <n>] [--name <words>]';

const say = sayAs('batch');

/**
 * The call's issues and target: `--batch` takes one number, `--name` every
 * word up to the next flag; null for a call that does not read.
 * @param {string[]} argv
 * @returns {{issues: string[], target: {batch?: number, name?: string}}|null}
 */
const parsed = (argv) => {
  const issues = [];
  const target = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--batch') {
      if (!isBatchNumber(argv[i + 1])) return null;
      target.batch = Number(argv[i += 1]);
    } else if (argv[i] === '--name') {
      const words = [];
      while (i + 1 < argv.length && !argv[i + 1].startsWith('--')) words.push(argv[i += 1]);
      if (words.length === 0) return null;
      target.name = words.join(' ');
    } else if (argv[i].startsWith('--')) return null;
    else issues.push(argv[i]);
  }
  return issues.length > 0 ? { issues, target } : null;
};

/**
 * The add's change to the fresh, caught-up plan, pure: the issues added
 * (admit), then the plan caught up to the added and listed answers together
 * (planCaughtUp), so the batch takes the status GitHub shows; or each refusal
 * and nothing added. An added issue GitHub could not read refuses the call.
 * @param {{batches: object[]}} plan
 * @param {object[]} answers GitHub's answer for each named issue, `error` on one not read
 * @param {object[]} seen GitHub's answers for the listed issues read in this call
 * @param {{batch?: number, name?: string}} target
 * @returns {{code: number, plan?: object, said?: string[], out?: string[]}}
 */
const added = (plan, answers, seen, target) => {
  const unread = answers.find((answer) => answer.error);
  if (unread) return { code: 1, said: [`GitHub could not be read for ${shortForm(unread)} (${unread.error}), so nothing was added`] };
  const admitted = admit(plan, answers, target);
  if (Array.isArray(admitted)) {
    return { code: 1, said: [...admitted.map((refusal) => (refusal.repo ? `${shortForm(refusal)}: ${refusal.reason}` : refusal.reason)), 'nothing was added'] };
  }
  const result = planCaughtUp(admitted, [...seen, ...answers]);
  const at = batchIndexOf(result, answers[0]);
  return { code: 0, plan: result, out: [`batch ${at + 1} ${result.batches[at].name}: ${issuesText(result.batches[at])}`] };
};

/**
 * Add the issues, or say each refusal and add nothing: GitHub is asked before
 * the plan lock, the plan read again under it (planCall).
 * @param {string[]} argv
 * @returns {Promise<number>} the exit code
 */
const main = async (argv) => {
  const call = parsed(argv);
  if (call === null) {
    say(USAGE);
    return 2;
  }
  const root = verbRoot(say);
  if (root === null) return 1;
  const named = issuesOf(call.issues, say);
  if (named === null) return 1;
  return planCall(root, say, { extra: named, change: (plan, answers, seen) => added(plan, answers, seen, call.target) });
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
