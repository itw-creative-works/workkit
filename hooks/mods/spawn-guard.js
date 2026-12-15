/**
 * hooks/mods/spawn-guard.js: manager:spawn-guard's warning, never a block: a
 * crew spawn carrying a hand-passed model (silent in advise mode, which asks
 * for one), a frontier session spawning the advisor, or a worker spawn whose
 * prompt names no issue and carries no `No issue:` line.
 */

import { crewClass, isAdvise, modelTier } from './manager.js';

// An issue a prompt names: `#<number>`, `<repo>#<number>`, `<owner>/<repo>#<number>` or a GitHub issue URL
// (an HTML entity's `&#` never counts); or the owner's word that the work has none, a line opening `No issue:`.
const NAMES_ISSUE = /(?:^|[^&\w.\/-])(?:[\w.-]+\/)?[\w.-]*#\d+|github\.com\/[^/\s]+\/[^/\s]+\/issues\/\d+|^\s*No issue:/m;

/**
 * The warning for a spawn, or null when there is nothing to say.
 * @param {object} config the effective config (managerConfig)
 * @param {string} subagentType the spawn's agent type
 * @param {string|undefined} givenModel the model the spawn was given
 * @param {string|undefined} parentModel the session's model
 * @param {string|undefined} prompt the spawn's dispatch prompt
 * @returns {string|null}
 */
export function spawnGuardWarning(config, subagentType, givenModel, parentModel, prompt) {
  const cls = crewClass(subagentType);
  if (!cls || config.enabled === false) return null;
  const warnings = [];
  if (Object.keys(config.ladder ?? {}).length > 0) {
    if (givenModel && !isAdvise(config)) {
      warnings.push(`the ${cls} spawn passed model: ${givenModel}. The manager:resolver hook owns crew models; drop the param and let the ladder resolve it.`);
    }
    const frontier = config.tiers?.frontier;
    const tier = modelTier(parentModel);
    if (cls === 'advisor' && tier && tier === frontier) {
      warnings.push('this session already runs the frontier model: the advisor is redundant here.');
    }
  }
  if (cls === 'worker' && !NAMES_ISSUE.test(prompt ?? '')) {
    warnings.push('the worker spawn names no issue. Every change starts as an issue: file it and name it in the dispatch line, or add a `No issue:` line quoting the owner\'s words.');
  }
  return warnings.length > 0 ? `manager:spawn-guard: ${warnings.join(' ')}` : null;
}
