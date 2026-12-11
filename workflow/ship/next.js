#!/usr/bin/env node
// workflow/ship/next.js: the program the workflow:next hook runs, never a verb. From its folder's repo it prints the
// pipeline's next-step line (nextLine in hooks/mods/stages.js), read through the ship's own reads, the batch plan and
// the open-issues file, or nothing, and exits 0; a package.json that does not parse, or any other failure, is one
// `next:` line on stderr, exit 1.
// Usage: node next.js (run from the repo root)

const { sayAs, writeOut } = require('../lib/say');
const { repoRoot, hasOrigin } = require('../lib/git');
const { pendingPaths } = require('./commit');
const { aheadCount } = require('./push');
const { unreleasedCount } = require('./release-commits');
const { treeVersion } = require('./release');
const { deployScript } = require('./deploy');
const { readPlan, readOpenIssues } = require('../batch/lib');
const { currentIndex, unbatchedCount } = require('../../hooks/mods/batch.js');
const { nextLine } = require('../../hooks/mods/stages.js');

const say = sayAs('next');

/**
 * The plan's batch in hand as the line names it, or null with none.
 * @param {{batches: object[]}} plan
 * @returns {{number: number, name: string, status: string}|null}
 */
const batchInHand = (plan) => {
  const at = currentIndex(plan);
  return at === -1 ? null : { number: at + 1, name: plan.batches[at].name, status: plan.batches[at].status };
};

/**
 * The line for the repo the program runs in, printed when there is one.
 * @returns {number} 0, or 1 for a package.json that does not parse, said
 */
const main = () => {
  const root = repoRoot(process.cwd());
  let deploy;
  try {
    deploy = deployScript(root) !== null;
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    say('package.json does not parse as JSON');
    return 1;
  }
  const plan = readPlan(root);
  const line = nextLine({
    changed: pendingPaths(root, []).length,
    origin: hasOrigin(root),
    ahead: aheadCount(root),
    unreleased: unreleasedCount(root),
    version: treeVersion(root) !== null,
    deploy,
    batch: batchInHand(plan),
    open: unbatchedCount(plan, readOpenIssues(root)),
  });
  if (line) writeOut(`${line}\n`);
  return 0;
};

if (require.main === module) {
  try {
    process.exitCode = main();
  } catch (err) {
    say(err?.message ?? String(err));
    process.exitCode = 1;
  }
}
