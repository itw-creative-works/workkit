/**
 * hooks/mods/addon.js: manager:addon's add-on, the text stacked onto a
 * `workkit:<name>` spawn from two layers, the repo's committed
 * `.workkit/agents/<name>.md` first and the machine folder's `agents/<name>.md`
 * under it, the first holding text winning whole (docs/agents.md § Personal add-ons).
 */

import { ADDONS_DIR } from './settings.js';
import { chomp } from './text.js';

/**
 * A spawn's add-on files in the order tried, the repo's then the machine's;
 * none for a type that is not `workkit:<name>`.
 * @param {string} root the repo root
 * @param {string} userDir the machine folder (userDir in ./log.js)
 * @param {string} agentType the spawn's agent type
 * @returns {string[]}
 */
export function addonPaths(root, userDir, agentType) {
  const match = /^workkit:(.+)$/.exec(String(agentType ?? ''));
  return match ? [`${root}/${ADDONS_DIR}/${match[1]}.md`, `${userDir}/agents/${match[1]}.md`] : [];
}

/**
 * The kit's agent file an add-on entry would name, `<kit>/agents/<name>.md`,
 * or null for an entry that is no `<name>.md` with no slash; the caller asks
 * whether it is there, the one test of an add-on's name.
 * @param {string} kit the kit root
 * @param {string} entry the entry's name inside `.workkit/agents/`
 * @returns {string|null}
 */
export function kitAgentFile(kit, entry) {
  return /^[^/\\]+\.md$/.test(String(entry ?? '')) ? `${kit}/agents/${entry}` : null;
}

/**
 * The added context for an add-on's text under its one-line header, or null
 * for a missing or blank file, the normal case.
 * @param {string|null|undefined} text the add-on file's text
 * @param {string} agentType the spawn's agent type
 * @param {string} path the add-on file's path
 * @returns {string|null}
 */
export function addonContext(text, agentType, path) {
  if (typeof text !== 'string' || text.trim() === '') return null;
  return `Personal add-on for ${agentType} (from ${path}):\n${chomp(text)}`;
}
