#!/usr/bin/env node
// workflow/batch/show.js (`workkit batch show`): print the batch plan, one line
// per batch (its number, name, state and issues, each with the stage GitHub
// answered), then its [Batch N/M] line, after bringing the plan up to date from GitHub.

const { sayAs } = require('../lib/say');
const { verbRoot, planCall } = require('./lib');
const { batchLine, seenStage, shortForm } = require('../../hooks/mods/batch.js');

const USAGE = 'usage: workkit batch show';

const say = sayAs('batch');

/**
 * The lines the fresh, caught-up plan prints, pure; the plan itself unchanged.
 * @param {{batches: object[]}} plan
 * @param {object[]} seen GitHub's answers for the listed issues read in this call
 * @returns {{code: number, out: string[]}}
 */
const shown = (plan, seen) => {
  if (plan.batches.length === 0) return { code: 0, out: ['batch: no plan'] };
  const line = batchLine(plan);
  const issues = (batch) => batch.issues.map((issue) => `${shortForm(issue)} ${seenStage(issue, seen)}`).join(', ');
  return {
    code: 0,
    out: [...plan.batches.map((batch, i) => `${i + 1} ${batch.name} [${batch.parked ? 'parked' : 'open'}]: ${issues(batch)}`), ...(line === null ? [] : [line])],
  };
};

/**
 * Print the plan and its line (planCall).
 * @param {string[]} argv
 * @returns {Promise<number>} the exit code
 */
const main = async (argv) => {
  if (argv.length !== 0) {
    say(USAGE);
    return 2;
  }
  const root = verbRoot(say);
  if (root === null) return 1;
  return planCall(root, say, { change: (plan, extra, seen) => shown(plan, seen) });
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
