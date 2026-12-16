#!/usr/bin/env node
// workflow/ship/next.js: the program the workflow:next hook runs, never a verb. From its folder's repo it prints the
// pipeline's next-step line (nextLine in hooks/mods/stages.js), read through the ship's own reads, the batch plan of the
// chat's work folder, every work folder's plan and one GitHub list of the open issues, or nothing, and exits 0; a
// package.json that does not parse, or any other failure, is one `next:` line on stderr, exit 1.
// Usage: node next.js [<work folder>] (run from the repo root; no folder for a chat holding none)

const { sayAs, writeOut } = require('../lib/say');
const { repoRoot, hasOrigin } = require('../lib/git');
const { ioIn } = require('../lib/io');
const { ghRepoSlug } = require('../lib/repo');
const { pendingPaths } = require('./commit');
const { aheadCount } = require('./push');
const { unreleasedCount } = require('./release-commits');
const { treeVersion } = require('./release');
const { deployScript } = require('./deploy');
const { readPlan } = require('../batch/lib');
const { plansOf } = require('../work/lib');
const { GH_TIMEOUT_MS, stageList } = require('../../hooks/mods/gh.js');
const { issuesAt } = require('../../hooks/mods/proof.js');
const { currentIndex, unbatchedCount } = require('../../hooks/mods/batch.js');
const { nextLine } = require('../../hooks/mods/stages.js');

const say = sayAs('next');

// The stages an open issue waits at before a batch holds it.
const PLAN_STAGES = ['status:inbox', 'status:specced'];

/**
 * The open issues of the repo gh acts on from <root> at each PLAN_STAGES stage, from one
 * list of every open issue (stageList, no stage) bounded by GH_TIMEOUT_MS; null when no repo
 * is named or gh gave no list, an outside condition that leaves the plan step out of the line.
 * @param {string} root
 * @returns {Promise<Array<{repo: string, number: number}>|null>}
 */
const planStageIssues = async (root) => {
  const repo = ghRepoSlug(root, process.env);
  if (!repo) return null;
  const { text } = await stageList(ioIn(process.env).run, null, { repo, cwd: root, timeoutMs: GH_TIMEOUT_MS });
  if (text === null) return null;
  const [inbox, specced] = PLAN_STAGES.map((stage) => issuesAt(text, stage));
  if (inbox === null) return null;
  return [...inbox, ...specced].map((number) => ({ repo, number }));
};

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
 * The line for the repo the program runs in, printed when there is one: the batch in hand the chat's work
 * folder's, the open issues counted less every work folder's plan, so one chat never offers another's issues.
 * @param {string[]} argv the chat's work folder, or none
 * @returns {Promise<number>} 0, or 1 for a package.json that does not parse, said
 * @throws {Error} a work folder's plan that does not read, asked for only when the plan step needs every plan (plansOf)
 */
const main = async (argv) => {
  const root = repoRoot(process.cwd());
  let deploy;
  try {
    deploy = deployScript(root) !== null;
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    say('package.json does not parse as JSON');
    return 1;
  }
  const [folder] = argv;
  const batch = folder ? batchInHand(readPlan(folder)) : null;
  // A batch in hand comes before the plan step, so gh is asked only with none.
  const open = batch ? null : await planStageIssues(root);
  const line = nextLine({
    changed: pendingPaths(root, []).length,
    origin: hasOrigin(root),
    ahead: aheadCount(root),
    unreleased: unreleasedCount(root),
    version: treeVersion(root) !== null,
    deploy,
    batch,
    open: open === null ? 0 : unbatchedCount({ batches: plansOf(root).flatMap(({ plan }) => plan.batches) }, open),
  });
  if (line) writeOut(`${line}\n`);
  return 0;
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (err) => {
    say(err?.message ?? String(err));
    process.exitCode = 1;
  });
}
