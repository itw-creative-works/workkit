/**
 * hooks/mods/ship-guard.js: safety:ship-guard. Holds a Claude session's `git
 * commit` and `git push` to the owner's word: a grant in the session's ship
 * pass (safety:owner-pass, owner-pass.js), or a commit whose `Fixes` lines
 * name only `agent:ok` issues; a merge commit is not judged. git's commit-msg
 * and pre-push hooks run it through the judge (workflow/githooks/judge.js,
 * docs/hooks.md § safety:ship-guard).
 */

import { closedIssues } from './commit-gate/checks.js';
import { editPass, heldPass } from './markers.js';
import {
  grantFor, holds, openShip, spend,
} from './owner-pass.js';
import { hasLabel } from './proof.js';
import { parseJson } from './settings.js';

/**
 * The guard's verdict on one commit or push: null lets it through using
 * nothing up (a cloud session, no pass file or no session id, or `ship`
 * covering the repo, no line of the call's word held); `{ spend: true }` on
 * its one-time word, `ship: true` beside it where `ship` covers it and the held
 * word goes too; `{ grant: true }` a commit on `agent:ok`; else the deny line.
 * The caller settles the pass for a spend or a grant (settleShipPass).
 * @param {{kind: 'commit'|'push', held: string|null, root: string, cloud: boolean, agentOk: boolean}} call
 *   `held` the ship pass's text, null for no file or no session id; `root` the
 *   repo root; `agentOk` whether every issue the `Fixes` lines name (at least one) carries `agent:ok`
 * @returns {{deny: string}|{spend: true, ship?: true}|{grant: true}|null}
 */
export function shipGuardVerdict({ kind, held, root, cloud, agentOk }) {
  if (cloud || held === null) return null;
  const grant = grantFor(held, kind, root);
  if (grant === 'ship') return holds(held, kind) ? { spend: true, ship: true } : null;
  if (grant === kind) return { spend: true };
  if (kind === 'commit' && agentOk) return { grant: true };
  const okLine = kind === 'commit' ? ' A commit whose Fixes lines name only agent:ok issues goes through too.' : '';
  return { deny: `ship-guard: BLOCKED this ${kind}: the owner has not asked for it.\nThe word "${kind}" or "ship" in the owner's own message opens it, and the word alone on its line always does.${okLine}` };
}

// The commit gate's wording for an issue gh could not answer for, naming why.
const unreadLine = (n, why) => `ship-guard: could not read issue #${n} (${why}), so its agent:ok label could not be checked.`;

// Whether the message's Fixes lines name at least one issue, each carrying
// agent:ok, and a line for each issue gh could not answer for.
async function agentOkOf(message, issueViews) {
  const fixes = closedIssues(message);
  const read = await issueViews(fixes);
  const views = fixes.map((n) => read.get(n));
  return {
    ok: fixes.length > 0 && views.every((view) => hasLabel(parseJson(view.text), 'agent:ok')),
    unread: fixes.flatMap((n, i) => (views[i].text === null ? [unreadLine(n, views[i].why)] : [])),
  };
}

// Whether a merge is in progress in the repo at `root`: git itself resolves
// MERGE_HEAD in the worktree's own git folder, a linked worktree's included.
async function merging(run, root) {
  const r = await run(['git', 'rev-parse', '-q', '--verify', 'MERGE_HEAD'], { cwd: root });
  return r.exitCode === 0;
}

/**
 * The guard's verdict for the hook's session: its ship pass (heldPass, none
 * read without a session id), and a cloud session (CLAUDE_CODE_REMOTE true)
 * not judged. A commit no `ship` covers is let through using nothing up while
 * a merge is in progress, so a merging pull finishes; a commit it would deny
 * has its `Fixes` issues asked about `agent:ok`, and one gh cannot answer for
 * keeps the deny, named.
 * @param {{env: object, read: function, run: function}} g the judge's facts (facts.js bashFacts)
 * @param {{kind: 'commit'|'push', root: string, message?: string, issueViews?: function}} call
 *   `root` the repo root the judge resolved; `message` and `issueViews(numbers)` (commitFacts in commit-gate.js) for a commit
 * @returns {Promise<{deny: string}|{spend: true, ship?: true}|{grant: true}|null>}
 */
export async function shipGuardOf(g, { kind, root, message = '', issueViews }) {
  const cloud = g.env.CLAUDE_CODE_REMOTE === 'true';
  const held = await heldPass('ship', g);
  const verdict = shipGuardVerdict({ kind, held, root, cloud, agentOk: false });
  if (verdict === null || verdict.ship || kind !== 'commit') return verdict;
  if (await merging(g.run, root)) return null;
  if (!verdict.deny) return verdict;
  const { ok, unread } = await agentOkOf(message, issueViews);
  if (unread.length > 0) return { deny: [verdict.deny, ...unread].join('\n') };
  return shipGuardVerdict({ kind, held, root, cloud, agentOk: ok });
}

/**
 * Writes what a passed call owes the ship pass: a spend removes one line of
 * its word (spend), a grant opens the ship (openShip); else nothing. A spend
 * that removed no word, or whose pass cannot be written, is refused, but a
 * call `ship` covers passes, the latter with a notice (as spendReachPass does).
 * @param {{env: object, editMarker: function}} g the judge's facts (facts.js bashFacts)
 * @param {'commit'|'push'} kind the call
 * @param {string} root the repo root the judge resolved
 * @param {{spend?: true, ship?: true, grant?: true}|null} verdict the guard's verdict (shipGuardOf)
 * @returns {Promise<{deny: string}|{context: string}|null>} the deny, or the notice that the word is still held
 */
export async function settleShipPass(g, kind, root, verdict) {
  let edit = null;
  if (verdict?.spend) edit = (held) => spend(held, kind);
  if (verdict?.grant) edit = (held) => openShip(held, root);
  if (edit === null) return null;
  const { wrote, failed } = await editPass('ship', g, edit);
  if (failed !== null && verdict.ship) {
    return { context: `ship-guard: "ship" covers this ${kind}, but ${failed}, so the "${kind}" grant it would use up is still held.` };
  }
  if (failed !== null) {
    return { deny: `ship-guard: BLOCKED this ${kind}: it passed every ruling, but ${failed}, so the grant it uses could not be recorded.\nFix the file or its folder, then run the ${kind} again.` };
  }
  if (wrote || verdict.grant || verdict.ship) return null;
  return { deny: `ship-guard: BLOCKED this ${kind}: another call used the word "${kind}" first, so no grant is left for this one.\nThe word "${kind}" or "ship" in the owner's own message opens it again, and the word alone on its line always does.` };
}
