#!/usr/bin/env node
// workflow/batch/edit.js (`workkit batch edit <n> [--name <words>] [--description <words>]`): rename
// batch n, one field or both (planEdited in hooks/mods/batch.js), after bringing the plan up to date
// from GitHub; n is the batch this session's list names (shownBatch), any batch, a complete one included.
// A number the list lacks, a batch out of the plan, or a field outside its words (namingRefusal)
// refuses the call, and nothing is written; the same edit run twice writes no new text.

const { unreadPathStop } = require('../lib/platform');
const { sayAs } = require('../lib/say');
const {
  planCall, refusedCall, isBatchNumber, NAMING_FLAGS, namingFlag, shownBatch,
} = require('./lib');
const { verbFolder } = require('../work/lib');
const { planEdited } = require('../../hooks/mods/batch.js');

const USAGE = 'usage: workkit batch edit <n> [--name <words>] [--description <words>] [--work <work>]';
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
 * The edit's change to the caught-up plan, pure: the batch's fields set (planEdited), printed
 * by its name as written; or the refusal and nothing changed.
 * @param {{batches: object[]}} plan
 * @param {object} shown the batch the call names (shownBatch)
 * @param {{name?: string, description?: string}} fields
 * @returns {{code: number, plan?: object, lines: function(object): {said?: string[], out?: string[]}}}
 */
const edited = (plan, shown, fields) => {
  if (!shown.n) return refusedCall([shown.refused ?? shown.gone, NOTHING]);
  const result = planEdited(plan, shown.n, fields);
  if (Array.isArray(result)) return refusedCall([...result, NOTHING]);
  return {
    code: 0,
    plan: result,
    lines: (landed) => {
      // The same place: new words change no batch's status, so the heal moves none.
      const { name, description } = landed.batches[shown.n - 1];
      return { out: [description ? `${name}: ${description}` : name] };
    },
  };
};

/**
 * Rename the batch of the work folder's plan (verbFolder), or say why not (planCall).
 * @param {string[]} args
 * @returns {Promise<number>} the exit code
 */
const main = async (args) => {
  const at = verbFolder(args, say);
  if (at === null) return 1;
  const { folder, argv } = at;
  const call = parsed(argv);
  if (call === null) {
    say(USAGE);
    return 2;
  }
  return planCall(folder, say, { change: (plan) => edited(plan, shownBatch(folder, plan, call.n), call.fields) });
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (err) => { process.exitCode = unreadPathStop(err); });
}
