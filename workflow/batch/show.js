#!/usr/bin/env node
// workflow/batch/show.js (`workkit batch show`): print the batch plan, one line
// per batch (its number, name, status and issues, each with the stage GitHub
// answered), its description indented under it when it has one, then its
// **[<work> • Batch N/M • <name> • `<status>`]** line, after bringing the plan up to date from GitHub. The plan printed
// is saved as this session's list (listOf), which every batch number it gives a verb is read from.

const { unreadPathStop } = require('../lib/platform');
const { sayAs } = require('../lib/say');
const { planCall } = require('./lib');
const { verbFolder } = require('../work/lib');
const {
  batchLine, listOf, seenStage, shortForm,
} = require('../../hooks/mods/batch.js');
const { workOf } = require('../../hooks/mods/work.js');

const USAGE = 'usage: workkit batch show [--work <work>]';

const say = sayAs('batch');

/**
 * The lines a plan prints, pure.
 * A batch's description, when it has one, is one line under its row, indented two spaces.
 * @param {{batches: object[]}} plan the plan as written
 * @param {object[]} seen GitHub's answers for the listed issues read in this call
 * @param {string} work the name of the work folder holding the plan
 * @returns {string[]}
 */
const shown = (plan, seen, work) => {
  if (plan.batches.length === 0) return ['batch: no plan'];
  const issues = (batch) => batch.issues.map((issue) => `${shortForm(issue)} ${seenStage(issue, seen)}`).join(', ');
  const rows = (batch, i) => [`${i + 1} ${batch.name} [${batch.status}]: ${issues(batch)}`, ...(batch.description ? [`  ${batch.description}`] : [])];
  return [...plan.batches.flatMap(rows), batchLine(plan, work)];
};

/**
 * Save the plan of the work folder (verbFolder) as this session's list, then print it and its line (planCall); a list
 * not saved is said, no row printed.
 * @param {string[]} args
 * @returns {Promise<number>} the exit code
 */
const main = async (args) => {
  const at = verbFolder(args, say);
  if (at === null) return 1;
  const { folder, argv } = at;
  if (argv.length !== 0) {
    say(USAGE);
    return 2;
  }
  return planCall(folder, say, {
    change: (plan, extra, seen) => ({ code: 0, list: (landed) => listOf(landed, folder), lines: (landed) => ({ out: shown(landed, seen, workOf(folder)) }) }),
  });
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (err) => { process.exitCode = unreadPathStop(err); });
}
