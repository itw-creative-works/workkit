/**
 * workflow/lib/work-gate.js: safety:work-guard's refusal of a new issue or pull request one of the kit's own programs
 * makes (`workkit issue create`, `workkit public intake`, the ship's merge), asked before its first write, CJS. It is
 * judged as the gh shim's gate judges a bare create: only where a Claude session's checks rule for the repo
 * (judged), over the facts the gate builds (bashFacts, workCreateVerdict).
 * Usage: const { workRefusal } = require('./work-gate');
 */

const { ioIn } = require('./io');
const { judged } = require('../githooks/judge');
const { bashFacts } = require('../../hooks/mods/facts.js');
const { workCreateVerdict } = require('../../hooks/mods/work-guard.js');

/**
 * The work-guard's refusal of a create from the repo at <root>, while the session holds no work folder.
 * @param {string} root the repo root the program writes from
 * @param {string} [verb] `issue` or `pr`, which the refusal names
 * @param {object} [facts] the facts the caller already built, else built here (bashFacts)
 * @returns {Promise<string|null>} the refusal, or null
 */
const workRefusal = async (root, verb = 'issue', facts = null) => {
  const { env } = process;
  if (!judged(root)) return null;
  return (await workCreateVerdict(facts ?? bashFacts(ioIn(env), env, { cwd: root }), verb))?.deny ?? null;
};

module.exports = { workRefusal };
