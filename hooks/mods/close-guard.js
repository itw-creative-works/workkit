/**
 * hooks/mods/close-guard.js: manager:close-guard's warning, a stop note and
 * never a block, over the turn that just ended: rule 3, a frontier session making the edits
 * itself with no worker; rule 4, a worker spawned with no verifier
 * (docs/hooks.md § manager:close-guard).
 */

import { isSystemPrompt } from './frame.js';
import { modelTier } from './manager.js';
import { stopContinued, turnMessages } from './turn.js';

const DEFAULT_CLOSE_EDITS = 5;
const EDITS = new Set(['Edit', 'Write']);
const SPAWNS = new Set(['Task', 'Agent']);

/**
 * The turn's counts, over the entries after the last owner prompt (turnMessages).
 * @param {object[]} messages the transcript, the session's SessionMessage rows
 * @param {(text: string) => boolean} isSystemPrompt the frame test (mods/frame.js)
 * @returns {{edits: number, workers: number, verifiers: number}}
 */
export function turnFacts(messages, isSystemPrompt) {
  const facts = { edits: 0, workers: 0, verifiers: 0 };
  for (const message of turnMessages(messages, isSystemPrompt)) {
    for (const use of message.toolUses ?? []) {
      if (EDITS.has(use.tool)) facts.edits += 1;
      if (!SPAWNS.has(use.tool)) continue;
      const type = String(use.input?.subagent_type ?? '?').replace(/^workkit:/, '');
      if (type === 'worker') facts.workers += 1;
      if (type === 'verifier') facts.verifiers += 1;
    }
  }
  return facts;
}

/**
 * The warning for a turn, or null when there is nothing to say.
 * @param {{edits: number, workers: number, verifiers: number}} facts the turn's counts (turnFacts)
 * @param {object} options the session's reading
 * @param {string|null} options.tier the session model's family (modelTier)
 * @param {string} options.frontier the frontier rung (the config's `tiers.frontier`)
 * @param {number|string} [options.closeEdits] WORKKIT_MANAGER_CLOSE_EDITS; anything but digits reads 5
 * @returns {string|null}
 */
export function closeGuardWarning(facts, { tier, frontier, closeEdits }) {
  const bar = /^\d+$/.test(String(closeEdits ?? '')) ? Number(closeEdits) : DEFAULT_CLOSE_EDITS;
  const warnings = [];
  if (tier && tier === frontier && facts.edits >= bar && facts.workers === 0) {
    warnings.push(`the frontier model made ${facts.edits} edits itself this turn with no worker spawn: implementation belongs with workkit:worker`);
  }
  if (facts.workers >= 1 && facts.verifiers === 0) {
    warnings.push(`${facts.workers} worker spawn(s) this turn and no verifier: consider a verifier pass over the build`);
  }
  return warnings.length > 0 ? `manager:close-guard: ${warnings.join('; ')}.` : null;
}

/**
 * The hook: the turn read from the session and its warning answered as the
 * `note` the Stop holds; it logs nothing. A stop another plugin's Stop hook
 * already sent back (`stop_hook_active`) was judged at its first stop; no kit
 * Stop hook sends a turn back.
 * @param {object} io the engine calls as plain functions: `config(cwd)` (the
 *   effective manager config), `model()`, `messages()`
 * @param {object} env the variables the module read, for WORKKIT_MANAGER_CLOSE_EDITS
 * @param {object} e the Stop input
 * @returns {Promise<{note: string}|null>}
 */
export async function closeGuardGather(io, env, e) {
  if (stopContinued(e)) return null;
  const config = await io.config(e.cwd);
  if (config.enabled === false) return null;
  const [model, messages] = await Promise.all([io.model(), io.messages()]);
  const facts = turnFacts(messages, isSystemPrompt);
  const note = closeGuardWarning(facts, { tier: modelTier(model), frontier: config.tiers?.frontier, closeEdits: env.WORKKIT_MANAGER_CLOSE_EDITS });
  return note ? { note } : null;
}
