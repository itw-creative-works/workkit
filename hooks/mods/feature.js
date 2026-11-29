/**
 * hooks/mods/feature.js: workflow:feature's instruction, fired by a line about
 * working an issue, once per session after a strong match
 * (docs/hooks.md § workflow:feature).
 */

import { triggered } from './triggers.js';

const CONTEXT = '[Issue work detected (#374): load the workkit:feature skill before working the issue.]';

/**
 * How strongly a prompt reads as issue work: `strong` (the `feature` owner
 * word, triggers.js), `weak` (`featureWeak`), or null for no match and for a
 * prompt Claude Code delivered itself.
 * @param {string} prompt the prompt
 * @returns {'strong'|'weak'|null}
 */
export function featureMatch(prompt) {
  if (triggered('feature', prompt)) return 'strong';
  return triggered('featureWeak', prompt) ? 'weak' : null;
}

/**
 * The instruction for a prompt, or null for no match, or once a strong match
 * has set the session's marker.
 * @param {string} prompt the prompt
 * @param {boolean|undefined} marker whether a strong match fired this session
 * @returns {string|null}
 */
export function featureContext(prompt, marker) {
  if (marker) return null;
  return featureMatch(prompt) ? CONTEXT : null;
}
