/**
 * hooks/mods/issue-tools.js: safety:spec-guard's half for the GitHub tools an
 * agent has beside `gh`, an MCP server's or a cloud session's built-in one:
 * one that files or edits an issue on a repo that takes part in the kit is
 * refused before it runs, since every check of an issue sits in the `gh` shim
 * (docs/hooks.md § safety:spec-guard).
 */

import { userDirOf } from './log.js';
import { repoSlug, takesPart } from './optin.js';

/** The matcher of those tools: an MCP tool whose own name, whatever its server's or a router's before it, writes an issue's text. */
export const ISSUE_TOOL = /^mcp__(?:.+__)?(?:issue_write|create_issue|update_issue(?:_title|_body)?)$/;

/**
 * The guard on `tool.call` for ISSUE_TOOL: a call naming, by `owner` and `repo`, a repo that takes part (takesPart, from
 * the chat folder's repo) is refused and sent to `gh`; one naming none, or a repo that does not, runs. A fault of its own
 * lets the call run on one line.
 * @param {{tool: string, input: {owner?: *, repo?: *}, cwd: string, env: object, read: function, run: function, top: function}} facts
 *   the chain's facts (runChain in guards.js), `input` the tool's own
 * @returns {Promise<{deny: string}|{context: string}|null>}
 */
export async function issueToolGuard(facts) {
  const {
    tool, input: { owner, repo }, cwd, env, read, run, top,
  } = facts;
  if (!owner || !repo) return null;
  const slug = `${owner}/${repo}`;
  try {
    // A roster that does not parse answers for no repo it holds, so the call runs, as at the shell.
    if ((await takesPart(slug, await top(cwd), { machine: userDirOf(env), read, slugOf: (dir) => repoSlug(dir, run) })) !== true) return null;
  } catch (err) {
    return { context: `spec-guard: could not tell whether ${slug} takes part in workkit (${err.message}), so the spec gate did not run on this ${tool} call.` };
  }
  return { deny: `spec-guard: BLOCKED this ${tool} call: an issue on ${slug} is filed, edited and closed through gh, where the checks run. Use gh issue create, gh issue edit or gh issue close, and workkit issue edit for a new body.` };
}
