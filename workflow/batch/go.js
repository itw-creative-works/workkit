#!/usr/bin/env node
// workflow/batch/go.js (`workkit batch go <n>...`): the owner's go, each named waiting batch set to
// building (planStarted in hooks/mods/batch.js), after bringing the plan up to date from GitHub. A
// batch already building or complete is said and passed over, so running it twice equals running it
// once. Each number is the batch the owner was shown (shownBatch), one the catch-up took out passed
// over the same way. A named waiting batch holding an issue at status:inbox or one GitHub could not read
// (unspecced) is refused alone, exit 1, the rest started and written with the catch-up; a call that
// starts nothing for such a refusal, or names a number the plan lacks, writes nothing.

const { sayAs } = require('../lib/say');
const {
  verbRoot, planCall, isBatchNumber, shownBatch,
} = require('./lib');
const { planStarted, shortForm, unspecced } = require('../../hooks/mods/batch.js');

const USAGE = 'usage: workkit batch go <n>...';

const say = sayAs('batch');

/**
 * The call's batch numbers, each once in the order named; null for a call
 * that does not read.
 * @param {string[]} argv
 * @returns {number[]|null}
 */
const parsed = (argv) => {
  if (argv.length === 0 || !argv.every(isBatchNumber)) return null;
  return [...new Set(argv.map(Number))];
};

// The refusal line of one issue that holds batch <named> back.
const heldLine = (held, named) => (held.stage === 'inbox'
  ? `${shortForm(held)} in ${named} is at status:inbox: its Spec is not written yet`
  : `${shortForm(held)} in ${named} could not be read, so the go cannot tell it is specced`);

// The lines said for batch n, named by its number and name: each issue that holds it back, then its
// closing line; or, for one already building or complete, that the go changes nothing; none for a
// batch the go starts.
const saidFor = (plan, n, held) => {
  const mine = held.filter((h) => h.batch === n);
  const { name, status } = plan.batches[n - 1];
  const named = `batch ${n} ${name}`;
  if (mine.length > 0) return [...mine.map((h) => heldLine(h, named)), `${named} was not started: a go starts only batches whose every issue is specced`];
  return status === 'waiting' ? [] : [`${named} is ${status}, so the go changes nothing`];
};

/**
 * The go's change to the caught-up plan, pure: each number the batch of <before>
 * the owner was shown (shownBatch); each named waiting batch all specced started
 * (planStarted), printed under its number in <plan>; each other one said, one taken
 * out passed over; exit 1 for one refused for an issue not specced (unspecced), no plan
 * when none started; or the first number <before> lacks refused, and no plan.
 * @param {{batches: object[]}} plan
 * @param {number[]} numbers
 * @param {object[]} seen GitHub's answers for the listed issues read in this call
 * @param {{batches: object[]}} before the plan before the catch-up
 * @returns {{code: number, plan?: object, said?: string[], out?: string[]}}
 */
const started = (plan, numbers, seen, before) => {
  const shown = numbers.map((n) => shownBatch(before, plan, n));
  const refused = shown.find((s) => s.refused);
  if (refused) return { code: 1, said: [refused.refused] };
  const live = shown.filter((s) => s.n).map((s) => s.n);
  const held = unspecced(plan, live, seen);
  const go = live.filter((n) => plan.batches[n - 1].status === 'waiting' && !held.some((h) => h.batch === n));
  return {
    code: held.length > 0 ? 1 : 0,
    // No batch started: settle writes the caught-up plan on exit 0, nothing on a refusal.
    plan: go.length > 0 ? planStarted(plan, go) : undefined,
    said: shown.flatMap((s) => (s.gone ? [`${s.gone}, so the go changes nothing`] : saidFor(plan, s.n, held))),
    out: go.map((n) => `batch ${n} ${plan.batches[n - 1].name}: building`),
  };
};

/**
 * Start the named batches, or say why not (planCall).
 * @param {string[]} argv
 * @returns {Promise<number>} the exit code
 */
const main = async (argv) => {
  const numbers = parsed(argv);
  if (numbers === null) {
    say(USAGE);
    return 2;
  }
  const root = verbRoot(say);
  if (root === null) return 1;
  return planCall(root, say, { change: (plan, extra, seen, before) => started(plan, numbers, seen, before) });
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
