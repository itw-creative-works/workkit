#!/usr/bin/env node
// workflow/batch/move.js (`workkit batch move <n> <place>`): put batch n at a place, a number or
// `last` (the plan's count), the batches between shifting one (planMoved in hooks/mods/batch.js),
// after bringing the plan up to date from GitHub; n is the batch the owner was shown (shownBatch), a
// place a place in the caught-up plan. A number the plan lacks, or a batch the catch-up took out, refuses
// the call, and nothing is written, the catch-up included; a batch put at its own place changes nothing.

const { sayAs } = require('../lib/say');
const {
  verbRoot, planCall, isBatchNumber, shownBatch,
} = require('./lib');
const { issuesText, planMoved } = require('../../hooks/mods/batch.js');

const USAGE = 'usage: workkit batch move <n> <place>';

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
 * The move's change to the fresh, caught-up plan, pure: n read as the batch of
 * <before> the owner was shown (shownBatch), the place and `last` (the plan's
 * count) as places in <plan>, then the move (planMoved); or its refusal and nothing moved.
 * @param {{batches: object[]}} plan
 * @param {{n: number, place: string}} call
 * @param {{batches: object[]}} before the plan before the catch-up
 * @returns {{code: number, plan?: object, said?: string[], out?: string[]}}
 */
const moved = (plan, { n, place }, before) => {
  const shown = shownBatch(before, plan, n);
  if (!shown.n) return { code: 1, said: [shown.refused ?? shown.gone] };
  const at = place === 'last' ? plan.batches.length : Number(place);
  const result = planMoved(plan, shown.n, at);
  if (typeof result === 'string') return { code: 1, said: [result] };
  const batch = result.batches[at - 1];
  return { code: 0, plan: result, out: [`batch ${at} ${batch.name}: ${issuesText(batch)}`] };
};

/**
 * Move the batch, or say why not (planCall).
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
  return planCall(root, say, { change: (plan, extra, seen, before) => moved(plan, call, before) });
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
