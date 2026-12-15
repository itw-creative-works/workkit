/**
 * hooks/mods/state-check.js: docs:state-check's announcement of the upkeep a
 * repo owes at session start: open status:inbox issues, a non-empty capture
 * file, a repo CLAUDE.md, an AGENTS.md past its budget
 * (docs/hooks.md § docs:state-check).
 */

import { AGENTS_MAX_BYTES, AGENTS_MAX_LINES, agentsBudget } from './board-guard.js';
import { unfiledCount } from './change-tracker.js';
import { homeOf } from './log.js';
import { onIssue } from './markers.js';
import { parseJson } from './settings.js';
import { plural, rowsOf } from './text.js';

/** The close of every nudge whose fix is mechanical: the agent makes it, never asks. */
export const FIX_NOW = "Make this fix now, in this session, without asking; it rides the session's next commit like any small fix found on the way.";

/**
 * The folder the session start's inbox counts are cached in, one file per session folder:
 * WORKKIT_STATE_CHECK_CACHE, else <home>/.claude/logs/state-check.
 * @param {object} env the variables the module read
 * @returns {string}
 */
export const inboxCacheDir = (env) => env.WORKKIT_STATE_CHECK_CACHE || `${homeOf(env)}/.claude/logs/state-check`;

// The gh issue subcommands that can change an inbox count whatever labels they name.
const MOVES_ISSUE = new Set(['close', 'reopen', 'transfer', 'delete']);

// A gh journal line that changes an inbox count: an issue moved onto or off status:inbox, or one
// closed, reopened, transferred or deleted.
const changesInbox = (line) => onIssue(line)
  && (MOVES_ISSUE.has(line.sub) || line.add.includes('status:inbox') || line.remove.includes('status:inbox'));

/**
 * docs:state-check on the chain after a Bash call: a gh journal line that changes an inbox
 * count (changesInbox) empties every cached count, so the next session start asks GitHub again
 * rather than say a count triage drained. It never blocks and adds no context.
 * @param {object} facts the chain's facts after a Bash call (bashFacts in facts.js): `lines`, `env`, `list`, `write`
 * @returns {Promise<null>}
 */
export async function inboxGuard(facts) {
  if (!facts.lines.some(changesInbox)) return null;
  const dir = inboxCacheDir(facts.env);
  // A count that cannot be emptied keeps its window, as an unwritten count does.
  await Promise.all((await facts.list(dir)).map((name) => facts.write(`${dir}/${name}`, '').catch(() => null)));
  return null;
}

/**
 * The open inbox count the `status:inbox` issue list printed (`stageList`); 0 for
 * anything that is not a list.
 * @param {string} stdout what gh printed
 * @returns {number}
 */
export function inboxCount(stdout) {
  const issues = parseJson(stdout);
  return Array.isArray(issues) ? issues.length : 0;
}

/**
 * The announcement, or null when all is current.
 * @param {object} facts what the session start found in its directory
 * @param {string} facts.cwd the session's directory
 * @param {number} [facts.inbox] open status:inbox issues
 * @param {string|null} [facts.capture] `.workkit/capture.md`'s text
 * @param {string|null} [facts.claude] a repo CLAUDE.md's text
 * @param {string|null} [facts.agents] AGENTS.md's text
 * @param {boolean} [facts.isUserClaude] the directory is the user's own ~/.claude
 * @returns {string|null}
 */
export function stateCheckContext(facts) {
  const { cwd, inbox = 0, capture = null, claude = null, agents = null, isUserClaude = false } = facts;
  if (!cwd) return null;
  const msg = [];
  if (inbox > 0) {
    msg.push(`ISSUES: ${inbox} open status:inbox issue${plural(inbox)}. Run triage (workkit:triage) to route them.`);
  }
  if (unfiledCount(capture) > 0) {
    msg.push(`SCRATCH: the local capture file has entries (${cwd}/.workkit/capture.md): triage drains it.`);
  }
  // Claude Code reads AGENTS.md itself, and a project CLAUDE.md stops that read.
  if (typeof claude === 'string' && !isUserClaude) {
    if (rowsOf(claude).every((row) => /^\s*$|^\s*@AGENTS\.md\s*$/.test(row))) {
      msg.push(`CLAUDE.md is only the @AGENTS.md pointer, and Claude Code reads AGENTS.md itself. Delete it: git rm CLAUDE.md. ${FIX_NOW}`);
    } else if (typeof agents !== 'string') {
      msg.push(`CLAUDE.md holds content and no AGENTS.md sits beside it; a project CLAUDE.md stops Claude Code reading AGENTS.md. Rename it: git mv CLAUDE.md AGENTS.md (the rename keeps its history). ${FIX_NOW}`);
    } else {
      msg.push('CLAUDE.md holds content beside an AGENTS.md; a project CLAUDE.md stops Claude Code reading AGENTS.md. Merge it into AGENTS.md by hand, then git rm CLAUDE.md.');
    }
  }
  if (typeof agents === 'string') {
    const { lines, dense } = agentsBudget(agents);
    if (lines > AGENTS_MAX_LINES) {
      msg.push(`AGENTS.md is ${lines} lines (budget ${AGENTS_MAX_LINES}). Move deep references to docs/<topic>.md and keep pointer lines; the board-guard hook bounces writes until it fits. ${FIX_NOW}`);
    }
    if (dense > 0) {
      msg.push(`AGENTS.md has ${dense} line${plural(dense)} over ${AGENTS_MAX_BYTES} bytes (density rule). Bulletize them or move the detail to docs/<topic>.md; the board-guard hook bounces writes until it fits. ${FIX_NOW}`);
    }
  }
  return msg.length > 0 ? msg.join(' ') : null;
}
