#!/usr/bin/env node
// workflow/batch/edit.js (`workkit batch edit <n> [--name <words>] [--description <words>]`): rename
// batch n, one field or both (planEdited in hooks/mods/batch.js), after bringing the plan up to date
// from GitHub; n is the batch the owner was shown (shownBatch), any batch, a complete one included.
// A number the shown plan lacks, a batch the catch-up took out, or a field outside its words
// (namingRefusal) refuses the call, and nothing is written; the same edit run twice writes no new text.

const { sayAs } = require('../lib/say');
const {
  verbRoot, planCall, isBatchNumber, NAMING_FLAGS, namingFlag, shownBatch,
} = require('./lib');
const { planEdited } = require('../../hooks/mods/batch.js');

const USAGE = 'usage: workkit batch edit <n> [--name <words>] [--description <words>]';
// The line every refused edit ends on.
const NOTHING = 'nothing was changed';

const say = sayAs('batch');

/**
 * The call's batch and fields, each field every word up to the next flag
 * (namingFlag); null for a call that does not read or names no field.
 * @param {string[]} argv
 * @returns {{n: number, fields: {name?: string, description?: string}}|null}
 */
const parsed = (argv) => {
  if (!isBatchNumber(argv[0])) return null;
  const fields = {};
  for (let i = 1; i < argv.length; i += 1) {
    if (!Object.hasOwn(NAMING_FLAGS, argv[i])) return null;
    const last = namingFlag(argv, i, fields);
    if (last === null) return null;
    i = last;
  }
  return Object.keys(fields).length > 0 ? { n: Number(argv[0]), fields } : null;
};

/**
 * The edit's change to the caught-up plan, pure: n read as the batch of <before>
 * the owner was shown (shownBatch), then its fields set (planEdited), printed
 * under its number in the plan written; or the refusal and nothing changed.
 * @param {{batches: object[]}} plan
 * @param {{n: number, fields: {name?: string, description?: string}}} call
 * @param {{batches: object[]}} before the plan before the catch-up
 * @returns {{code: number, plan?: object, said?: string[], out?: string[]}}
 */
const edited = (plan, { n, fields }, before) => {
  const shown = shownBatch(before, plan, n);
  if (!shown.n) return { code: 1, said: [shown.refused ?? shown.gone, NOTHING] };
  const result = planEdited(plan, shown.n, fields);
  if (Array.isArray(result)) return { code: 1, said: [...result, NOTHING] };
  const { name, description } = result.batches[shown.n - 1];
  return { code: 0, plan: result, out: [description ? `batch ${shown.n} ${name}: ${description}` : `batch ${shown.n} ${name}`] };
};

/**
 * Rename the batch, or say why not (planCall).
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
  return planCall(root, say, { change: (plan, extra, seen, before) => edited(plan, call, before) });
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
