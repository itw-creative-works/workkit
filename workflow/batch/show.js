#!/usr/bin/env node
// workflow/batch/show.js (`workkit batch show`): print the batch plan, one line
// per batch (its number, name, status and issues, each with the stage GitHub
// answered), its description indented under it when it has one, then its
// [Batch N/M • <name> • <status>] line, after bringing the plan up to date from GitHub. The plan printed
// is saved as this session's list (listOf), which every batch number it gives a verb is read from.

const { sayAs } = require('../lib/say');
const { verbRoot, planCall } = require('./lib');
const {
  batchLine, listOf, seenStage, shortForm,
} = require('../../hooks/mods/batch.js');

const USAGE = 'usage: workkit batch show';

const say = sayAs('batch');

/**
 * The lines a plan prints, pure.
 * A batch's description, when it has one, is one line under its row, indented two spaces.
 * @param {{batches: object[]}} plan the plan as written
 * @param {object[]} seen GitHub's answers for the listed issues read in this call
 * @returns {string[]}
 */
const shown = (plan, seen) => {
  if (plan.batches.length === 0) return ['batch: no plan'];
  const issues = (batch) => batch.issues.map((issue) => `${shortForm(issue)} ${seenStage(issue, seen)}`).join(', ');
  const rows = (batch, i) => [`${i + 1} ${batch.name} [${batch.status}]: ${issues(batch)}`, ...(batch.description ? [`  ${batch.description}`] : [])];
  return [...plan.batches.flatMap(rows), batchLine(plan)];
};

/**
 * Save the plan as this session's list, then print it and its line (planCall); a list not saved is said, no row printed.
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
  return planCall(root, say, {
    change: (plan, extra, seen) => ({ code: 0, list: (landed) => listOf(landed, root), lines: (landed) => ({ out: shown(landed, seen) }) }),
  });
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
