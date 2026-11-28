/**
 * hooks/mods/findings-guard.js: safety:findings-guard. Holds the ship's
 * review-notes issue to findings.file: a `gh issue create` whose title starts
 * `review notes from` bounces while the setting reads anything but true and
 * the session holds no fresh findings pass (safety:findings-pass,
 * findings-pass.js), so the off default holds on the ship path; the gh shim's gate runs it
 * (workflow/identity/gate.js, docs/hooks.md § safety:findings-guard).
 */

import { userDirOf } from './log.js';
import { findingsPassFresh, findingsPassPath } from './markers.js';
import { findingsRoute, settingsOf } from './settings.js';
import { lowered } from './text.js';

// ASCII, so the ASCII fold (lowered) matches it.
const PHRASE = 'review notes from';
// The route findingsRoute gives while findings.file is on: the one answer that files.
const FILING_ROUTE = findingsRoute({ findings: { file: true } });

/**
 * findings-guard's verdict on a call's steps: the block when a create step's
 * title starts with the phrase while findings.file is off; else null. The
 * gate drops the block when the session holds a fresh pass (findingsPassOf).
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
  return { deny: `findings-guard: BLOCKED this gh issue create: a review notes issue files findings, and findings.file is not on for this repo.\n${route} findings.file: true in the settings file (the repo's .workkit/settings.json, or ~/.workkit/settings.json) turns filing on. The owner's own "file" in a message also opens this create, until their next message.` };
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
 * Whether the call's session holds a fresh findings pass: the file
 * findingsPassPath names for CLAUDE_CODE_SESSION_ID, judged by
 * findingsPassFresh. No session id is no pass, and reads nothing.
 * @param {{env: object, read: function}} facts the call's facts (facts.js bashFacts)
 * @param {number} nowMs the time now
 * @returns {Promise<boolean>}
 */
export async function findingsPassOf(facts, nowMs) {
  const session = facts.env.CLAUDE_CODE_SESSION_ID;
  if (!session) return false;
  return findingsPassFresh(await facts.read(findingsPassPath(session, userDirOf(facts.env))), nowMs);
}
