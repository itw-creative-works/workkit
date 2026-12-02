#!/usr/bin/env node
// workflow/batch/fill.js (`workkit batch fill [<owner/name>...]`): append each open issue of this repo
// (the plan root's origin) and of each named repo that the plan lacks, at a stage the plan holds, a new
// last batch of one at waiting each, in the fill's fixed order (planFilled in hooks/mods/batch.js); the
// same call's catch-up then sets each status. Every list is read at once with no lock held, and one
// that fails refuses the call: nothing is written.

const { sayAs } = require('../lib/say');
const { repoSlug } = require('../lib/repo');
const { SLUG_RE } = require('../public/lib');
const { verbRoot, planCall, askOpen } = require('./lib');
const {
  batchIndexOf, issuesText, planCaughtUp, planFilled,
} = require('../../hooks/mods/batch.js');

const USAGE = 'usage: workkit batch fill [<owner/name>...]';

const say = sayAs('batch');

/**
 * The repos the call lists: the plan root's origin first, then each named
 * repo in lower case, each once with letter case ignored; null, said, after a
 * name that is not owner/name or for a root with no origin.
 * @param {string} root the plan root
 * @param {string[]} args the named repos
 * @returns {string[]|null}
 */
const reposOf = (root, args) => {
  const bad = args.find((arg) => !SLUG_RE.test(arg));
  if (bad !== undefined) {
    say(`${bad} is not a repo: use owner/name`);
    return null;
  }
  const here = repoSlug(root);
  if (!here) {
    say(`${root} has no origin, so fill cannot list this repo's issues`);
    return null;
  }
  const slugs = [here, ...args.map((arg) => arg.toLowerCase())];
  return slugs.filter((slug, i) => slugs.findIndex((other) => other.toLowerCase() === slug.toLowerCase()) === i);
};

/**
 * The fill's change to the fresh, caught-up plan, pure: the open issues it
 * lacks appended (planFilled), then the plan caught up to the listed and open
 * answers together (planCaughtUp), so each new batch takes the status GitHub shows.
 * @param {{batches: object[]}} plan
 * @param {object[]} seen GitHub's answers for the listed issues read in this call
 * @param {object[]} open the open issues listed (askOpen)
 * @returns {{code: number, plan: object, out: string[]}}
 */
const filled = (plan, seen, open) => {
  const result = planCaughtUp(planFilled(plan, open), [...seen, ...open]);
  const added = result.batches.flatMap((batch, i) => (batchIndexOf(plan, batch.issues[0]) === -1 ? [`batch ${i + 1} ${batch.name}: ${issuesText(batch)}`] : []));
  return { code: 0, plan: result, out: added.length > 0 ? added : ['the plan holds every open issue'] };
};

/**
 * Fill the plan from the open issues, or say why not: every list is read
 * before the plan lock, the plan read again under it (planCall).
 * @param {string[]} argv
 * @returns {Promise<number>} the exit code
 */
const main = async (argv) => {
  if (argv.some((arg) => arg.startsWith('--'))) {
    say(USAGE);
    return 2;
  }
  const root = verbRoot(say);
  if (root === null) return 1;
  const repos = reposOf(root, argv);
  if (repos === null) return 1;
  const open = await askOpen(repos, root);
  if (!Array.isArray(open)) {
    say(`GitHub could not list the open issues of ${open.repo} (${open.error}), so nothing was added`);
    return 1;
  }
  return planCall(root, say, { change: (plan, extra, seen) => filled(plan, seen, open) });
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
