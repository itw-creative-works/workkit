#!/usr/bin/env node
// workflow/batch/move.js (`workkit batch move <n> <place>`): put batch n beside the batch at <place>
// (planMoved in hooks/mods/batch.js), after bringing the plan up to date from GitHub; both are batches this
// session's list names (shownBatch): n goes right ahead of one ahead of it in the list, right behind one
// behind it, and `last` puts it behind the plan's last batch. A number the list lacks, a batch out of the
// plan, or a target of another status refuses the call, and nothing is written, the catch-up included; a
// batch already there changes nothing. A move that changed the order blanks the session's list, so the
// next number comes from a new `show`.

const { unreadPathStop } = require('../lib/platform');
const { sayAs } = require('../lib/say');
const {
  planCall, refusedCall, isBatchNumber, shownBatch,
} = require('./lib');
const { verbFolder } = require('../work/lib');
const { issuesText, listOf, planMoved } = require('../../hooks/mods/batch.js');

const USAGE = 'usage: workkit batch move <n> <place> [--work <work>]';

const say = sayAs('batch');

/**
 * The call's batch and place, the place a number's digits or `last`; null
 * for a call that does not read.
 * @param {string[]} argv
 * @returns {{n: number, place: string}|null}
 */
const parsed = (argv) => {
  const [n, place] = argv;
  if (argv.length !== 2 || !isBatchNumber(n) || !(isBatchNumber(place) || place === 'last')) return null;
  return { n: Number(n), place };
};

/**
 * The call's target against <plan>: the batch the list names at <place> (shownBatch), ahead of it when the
 * list has it ahead of batch n; or, for `last`, behind the plan's last batch.
 * @param {string} folder the work folder whose plan the call acts on
 * @param {{batches: object[]}} plan
 * @param {{n: number, place: string}} call
 * @returns {object} shownBatch's answer, with `ahead`
 */
const targetAt = (folder, plan, { n, place }) => (place === 'last'
  ? { n: plan.batches.length, ahead: false }
  : { ...shownBatch(folder, plan, Number(place)), ahead: Number(place) < n });

/**
 * The move's change to the fresh, caught-up plan, pure: the batch put beside its target (planMoved),
 * the session's list blanked when the order changed; or its refusal and nothing moved.
 * @param {string} folder the work folder whose plan the call acts on
 * @param {{batches: object[]}} plan
 * @param {object} shown the batch the call names (shownBatch)
 * @param {object} target the batch it goes beside (targetAt)
 * @returns {{code: number, plan?: object, list?: function(): object, lines: function(): {said?: string[], out?: string[]}}}
 */
const moved = (folder, plan, shown, target) => {
  const unnamed = [shown, target].find((s) => !s.n);
  if (unnamed) return refusedCall([unnamed.refused ?? unnamed.gone]);
  const result = planMoved(plan, shown.n, target.n, target.ahead);
  if (typeof result === 'string') return refusedCall([result]);
  const batch = plan.batches[shown.n - 1];
  const stays = result.batches[shown.n - 1].id === batch.id;
  return {
    code: 0,
    plan: result,
    ...(stays ? {} : { list: () => listOf({ batches: [] }, folder) }),
    lines: () => ({ out: [`${batch.name}: ${issuesText(batch)}`] }),
  };
};

/**
 * Move the batch of the work folder's plan (verbFolder), or say why not (planCall).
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
  return planCall(folder, say, { change: (plan) => moved(folder, plan, shownBatch(folder, plan, call.n), targetAt(folder, plan, call)) });
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (err) => { process.exitCode = unreadPathStop(err); });
}
