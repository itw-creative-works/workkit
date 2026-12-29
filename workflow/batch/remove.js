#!/usr/bin/env node
// workflow/batch/remove.js (`workkit batch remove <issue>...`): take issues out
// of the plan, a batch left empty with them. An issue the plan does not hold
// is said and passed over, so running it twice equals running it once.

const { unreadPathStop } = require('../lib/platform');
const { sayAs } = require('../lib/say');
const { planCall, issuesOf } = require('./lib');
const { verbFolder } = require('../work/lib');
const { batchIndexOf, planAfter, shortForm } = require('../../hooks/mods/batch.js');
const { andList } = require('../../hooks/mods/text.js');

const USAGE = 'usage: workkit batch remove <issue>... [--work <work>]';

const say = sayAs('batch');

/**
 * The removal's change to the fresh, caught-up plan, pure.
 * @param {{batches: object[]}} plan
 * @param {Array<{repo: string, number: number}>} named the issues the call names
 * @returns {{code: number, plan: object, lines: function(): {said: string[], out: string[]}}}
 */
const removed = (plan, named) => {
  const held = named.filter((issue) => batchIndexOf(plan, issue) !== -1);
  const said = named.filter((each) => !held.includes(each)).map((issue) => `${shortForm(issue)} is not in the plan`);
  const out = held.length > 0 ? [`removed ${andList(held.map(shortForm))}`] : [];
  return {
    code: 0,
    plan: held.reduce((at, issue) => planAfter(at, { ...issue, kind: 'leave' }), plan),
    lines: () => ({ said, out }),
  };
};

/**
 * Remove the issues the work folder's plan (verbFolder) holds, and say each one it does not (planCall).
 * @param {string[]} args
 * @returns {Promise<number>} the exit code
 */
const main = async (args) => {
  const at = verbFolder(args, say);
  if (at === null) return 1;
  const { folder, argv } = at;
  if (argv.length === 0 || argv.some((arg) => arg.startsWith('--'))) {
    say(USAGE);
    return 2;
  }
  const named = issuesOf(argv, say);
  if (named === null) return 1;
  return planCall(folder, say, { change: (plan) => removed(plan, named) });
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (err) => { process.exitCode = unreadPathStop(err); });
}
