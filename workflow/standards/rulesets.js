/**
 * workflow/standards/rulesets.js: the kit's own two GitHub rulesets on the
 * repo's default branch. Best effort, never a failure: every miss is a quiet
 * skip, and no ruleset the repo already has is changed.
 * Usage: const { ensureRulesets } = require('./rulesets');
 */

const { ok, skip } = require('../lib/voice');
const { ghSaid } = require('../public/lib');
const { CALLER_CHECK } = require('../ship/caller');
const { ghRead, ghStep, repoRead } = require('./labels');
const { readWhy } = require('../../hooks/mods/gh.js');

// GitHub's own word for the default branch, so a rule follows it to another name.
const conditions = { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } };

// GitHub's id of the repository role "admin".
const ADMIN_ROLE = 5;

/**
 * The two, each the body its POST sends, `name` what the heal finds it by. A
 * bypass covers its whole ruleset, so the rules an admin passes stand apart
 * from the ones nobody does.
 */
const RULESETS = [
  {
    name: 'workkit: tests must pass before a merge',
    target: 'branch',
    enforcement: 'active',
    bypass_actors: [{ actor_id: ADMIN_ROLE, actor_type: 'RepositoryRole', bypass_mode: 'always' }],
    conditions,
    rules: [{
      type: 'required_status_checks',
      parameters: {
        strict_required_status_checks_policy: false,
        // An empty repo's first push: nothing can have reported a check there yet.
        do_not_enforce_on_create: true,
        required_status_checks: [{ context: CALLER_CHECK }],
      },
    }],
  },
  {
    name: 'workkit: no force push or deletion',
    target: 'branch',
    enforcement: 'active',
    bypass_actors: [],
    conditions,
    rules: [{ type: 'non_fast_forward' }, { type: 'deletion' }],
  },
];

/**
 * Each of RULESETS the repo has none of by name, made. One already there is
 * left as found, a disabled or edited one too, and a list that does not read
 * makes none.
 * @param {{root: string}} run
 */
const ensureRulesets = (run) => {
  const { name: repo } = repoRead(run);
  if (!repo) return;
  // One page holds every ruleset GitHub lets a repo have; an organization's own are left out.
  const read = ghRead(run, ['api', `repos/${repo}/rulesets?includes_parents=false&per_page=100`]);
  if (!read.ok || !Array.isArray(read.list)) {
    skip(`rulesets: could not read the repo's list: ${readWhy(read)}; skipped`);
    return;
  }
  for (const ruleset of RULESETS) {
    if (read.list.some(({ name }) => name === ruleset.name)) {
      skip(`rulesets: "${ruleset.name}" already there`);
      continue;
    }
    const made = ghStep(run, ['api', '-X', 'POST', `repos/${repo}/rulesets`, '--input', '-'], JSON.stringify(ruleset));
    if (made.ok) ok(`rulesets: created "${ruleset.name}"`);
    else skip(`rulesets: could not create "${ruleset.name}": ${ghSaid(made)}`);
  }
};

module.exports = { ensureRulesets };
