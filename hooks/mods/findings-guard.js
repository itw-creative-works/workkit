/**
 * hooks/mods/findings-guard.js: safety:findings-guard. Holds the ship's
 * review-notes issue to findings.file: a `gh issue create` whose title starts
 * `review notes from` bounces while the setting reads anything but true and
 * the session's findings pass holds no `file` grant (safety:owner-pass,
 * owner-pass.js), so the off default holds on the ship path; the gh shim's gate runs it
 * (workflow/identity/gate.js, docs/hooks.md § safety:findings-guard).
 */

import { editPass, heldPass } from './markers.js';
import { holds, spend } from './owner-pass.js';
import { findingsRoute, settingsOf } from './settings.js';
import { lowered } from './text.js';

// ASCII, so the ASCII fold (lowered) matches it.
const PHRASE = 'review notes from';
// The route findingsRoute gives while findings.file is on: the one answer that files.
const FILING_ROUTE = findingsRoute({ findings: { file: true } });

/**
 * findings-guard's verdict on a call's steps: the block when a create step's
 * title starts with the phrase while findings.file is off; else null. The
 * gate drops the block on a `file` grant (findingsPassOf), and every create
 * that passes spends one held (spendFindingsPass).
 * @param {{steps: object[], cwd: string, repo: ?string, facts: {route: string}}} call
 *   one step per issue, a create's `{ sub: 'create', number: null, add, remove,
 *   title }` with the title as gh receives it, and `facts.route` the
 *   findingsRoute answer for the call's folder's settings
 * @returns {{deny: string}|null}
 */
export function findingsVerdict({ steps, facts }) {
  const { route } = facts;
  // A create with no --title has a null title, and no phrase to start with.
  const gated = steps.some((s) => s.sub === 'create' && lowered(s.title ?? '').startsWith(PHRASE));
  if (!gated || route === FILING_ROUTE) return null;
  return { deny: `findings-guard: BLOCKED this gh issue create: a review notes issue files findings, and findings.file is not on for this repo.\n${route} findings.file: true in the settings file (the repo's .workkit/settings.json, or ~/.workkit/settings.json) turns filing on. The owner's own order to file in a message also opens one create for each filing ordered, and the word alone on its line always does.` };
}

/**
 * The findingsRoute answer for a folder: the merged settings of the repo at
 * its root (settingsOf).
 * @param {{cwd: string, env: object, top: function, read: function, pluginRoot: string}} facts the call's facts (facts.js bashFacts)
 * @returns {Promise<string>}
 */
export async function findingsRouteOf(facts) {
  return findingsRoute(await settingsOf(facts.cwd, facts.env, facts));
}

/**
 * Whether the call's session holds a filing grant: the session's findings
 * pass (heldPass) holding a `file` line. No session id is no pass, and reads
 * nothing.
 * @param {{env: object, read: function}} facts the call's facts (facts.js bashFacts)
 * @returns {Promise<boolean>}
 */
export async function findingsPassOf(facts) {
  return holds(await heldPass('findings', facts), 'file');
}

/**
 * Uses one filing grant up once an issue create, of any title, passed every
 * gate while the pass holds `file`: one `file` line out of the session's
 * findings pass (spend, through editPass). The locked edit decides a create
 * the grant let through: one that removed no `file` lets nothing through.
 * @param {{env: object, editMarker: function}} facts the call's facts (facts.js bashFacts)
 * @param {boolean} needed whether the grant dropped findingsVerdict's block for this create
 * @returns {Promise<{deny: string}|null>} the deny, its own line, when the pass could not be
 *   written, or when a needed grant was already used by another call
 */
export async function spendFindingsPass(facts, needed) {
  const { wrote, failed } = await editPass('findings', facts, (held) => spend(held, 'file'));
  if (failed !== null) {
    return { deny: `findings-guard: BLOCKED this gh issue create: it passed every gate and uses a file grant, but ${failed}, so the grant it uses could not be recorded.\nFix the file or its folder, then run the create again.` };
  }
  if (wrote || !needed) return null;
  return { deny: `findings-guard: BLOCKED this gh issue create: another call used the grant first, so no file grant is left for this review notes issue.\nThe owner's own order to file in a message opens one create for each filing ordered, and the word alone on its line always does.` };
}
