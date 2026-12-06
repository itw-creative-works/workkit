#!/usr/bin/env node
// workflow/batch/go.js (`workkit batch go <n>...`): the owner's go, each named waiting batch set to
// building (planStarted in hooks/mods/batch.js), after bringing the plan up to date from GitHub. A
// batch already building or complete is said and passed over, so running it twice equals running it
// once. A named waiting batch holding an issue at status:inbox or one GitHub could not read
// (unspecced) is refused alone, exit 1, the rest started and written with the catch-up; a call that
// starts nothing for such a refusal, or names a number the plan lacks, writes nothing.

const { sayAs } = require('../lib/say');
const { verbRoot, planCall, isBatchNumber } = require('./lib');
const {
  batchRefusal, planStarted, shortForm, unspecced,
} = require('../../hooks/mods/batch.js');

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

// The refusal line of one issue that holds the go back.
const heldLine = (held) => (held.stage === 'inbox'
  ? `${shortForm(held)} in batch ${held.batch} is at status:inbox: its Spec is not written yet`
  : `${shortForm(held)} in batch ${held.batch} could not be read, so the go cannot tell it is specced`);

// The lines said for batch n: each issue that holds it back, then its closing line; or, for one
// already building or complete, that the go changes nothing; none for a batch the go starts.
const saidFor = (plan, n, held) => {
  const mine = held.filter((h) => h.batch === n);
  if (mine.length > 0) return [...mine.map(heldLine), `batch ${n} was not started: a go starts only batches whose every issue is specced`];
  const { status } = plan.batches[n - 1];
  return status === 'waiting' ? [] : [`batch ${n} is ${status}, so the go changes nothing`];
};

/**
 * The go's change to the fresh, caught-up plan, pure: each named waiting
 * batch whose every issue is specced started (planStarted) and printed, each
 * other one said, exit 1 when a batch was refused for an issue not yet specced
 * (unspecced), and no plan when none started; or the refusal of the first
 * number the plan lacks, and no plan.
 * @param {{batches: object[]}} plan
 * @param {number[]} numbers
 * @param {object[]} seen GitHub's answers for the listed issues read in this call
 * @returns {{code: number, plan?: object, said?: string[], out?: string[]}}
 */
const started = (plan, numbers, seen) => {
  const refused = numbers.map((n) => batchRefusal(plan, n)).find(Boolean);
  if (refused) return { code: 1, said: [refused] };
  const held = unspecced(plan, numbers, seen);
  const go = numbers.filter((n) => plan.batches[n - 1].status === 'waiting' && !held.some((h) => h.batch === n));
  return {
    code: held.length > 0 ? 1 : 0,
    // No batch started: settle writes the caught-up plan on exit 0, nothing on a refusal.
    plan: go.length > 0 ? planStarted(plan, go) : undefined,
    said: numbers.flatMap((n) => saidFor(plan, n, held)),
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
  return planCall(root, say, { change: (plan, extra, seen) => started(plan, numbers, seen) });
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
