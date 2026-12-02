#!/usr/bin/env node
// workflow/batch/go.js (`workkit batch go <n>...`): the owner's go, each named waiting batch set to
// building (planStarted in hooks/mods/batch.js), after bringing the plan up to date from GitHub. A
// batch already building or complete is said and passed over, so running it twice equals running it
// once; a number the plan lacks refuses the call, and nothing is written, the catch-up included.

const { sayAs } = require('../lib/say');
const { verbRoot, planCall, isBatchNumber } = require('./lib');
const { batchRefusal, planStarted } = require('../../hooks/mods/batch.js');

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

/**
 * The go's change to the fresh, caught-up plan, pure: each named waiting
 * batch started (planStarted) and printed, each other one said; or the
 * refusal of the first number the plan lacks, and nothing started.
 * @param {{batches: object[]}} plan
 * @param {number[]} numbers
 * @returns {{code: number, plan?: object, said?: string[], out?: string[]}}
 */
const started = (plan, numbers) => {
  const refused = numbers.map((n) => batchRefusal(plan, n)).find(Boolean);
  if (refused) return { code: 1, said: [refused] };
  const waiting = (n) => plan.batches[n - 1].status === 'waiting';
  return {
    code: 0,
    plan: planStarted(plan, numbers),
    said: numbers.filter((n) => !waiting(n)).map((n) => `batch ${n} is ${plan.batches[n - 1].status}, so the go changes nothing`),
    out: numbers.filter(waiting).map((n) => `batch ${n} ${plan.batches[n - 1].name}: building`),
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
  return planCall(root, say, { change: (plan) => started(plan, numbers) });
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
