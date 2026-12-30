/**
 * hooks/mods/state-check.js: docs:state-check's announcement of the upkeep a
 * repo owes: at a chat's first message a non-empty capture file, a repo CLAUDE.md, an
 * AGENTS.md past its budget; and what GitHub answers beside that message, told with the
 * next: open status:inbox issues, open issues out of the issue format (docs/hooks.md §
 * docs:state-check).
 */

import { AGENTS_MAX_BYTES, AGENTS_MAX_LINES, agentsBudget } from './board-guard.js';
import { unfiledCount } from './change-tracker.js';
import { GH_TIMEOUT_MS, changedIssuesArgv, stageList } from './gh.js';
import { homeOf } from './log.js';
import { onIssue } from './markers.js';
import { repoSlug } from './optin.js';
import { parseJson } from './settings.js';
import { plural, rowsOf } from './text.js';

/** The close of every nudge whose fix is mechanical: the agent makes it, never asks. */
export const FIX_NOW = "Make this fix now, in this session, without asking; it rides the session's next commit like any small fix found on the way.";

// How long what a chat's first message read of GitHub stands for its folder, in ms.
const CACHE_MS = 30 * 60 * 1000;

/**
 * The folder the inbox counts are cached in, one file per session folder:
 * WORKKIT_STATE_CHECK_CACHE, else <home>/.claude/logs/state-check.
 * @param {object} env the variables the module read
 * @returns {string}
 */
export const inboxCacheDir = (env) => env.WORKKIT_STATE_CHECK_CACHE || `${homeOf(env)}/.claude/logs/state-check`;

/**
 * The folder of the marks the look for issues out of the format leaves, one file per session folder: the inbox counts'
 * folder with `-format` after its name, so the one variable moves both.
 * @param {object} env the variables the module read
 * @returns {string}
 */
export const lookDir = (env) => `${inboxCacheDir(env)}-format`;

// The gh issue subcommands that can change an inbox count whatever labels they name.
const MOVES_ISSUE = new Set(['close', 'reopen', 'transfer', 'delete']);

// A gh journal line that changes an inbox count: an issue moved onto or off status:inbox, or one
// closed, reopened, transferred or deleted.
const changesInbox = (line) => onIssue(line)
  && (MOVES_ISSUE.has(line.sub) || line.add.includes('status:inbox') || line.remove.includes('status:inbox'));

// How many Bash calls of this chat moved an inbox: a count asked for before the last of them is old as it comes (askInbox).
let moves = 0;

/**
 * docs:state-check on the chain after a Bash call: a gh journal line that changes an inbox
 * count (changesInbox) empties every cached count, so the next chat's first message asks GitHub again
 * rather than say a count triage drained. It never blocks and adds no context.
 * @param {object} facts the chain's facts after a Bash call (bashFacts in facts.js): `lines`, `env`, `list`, `write`
 * @returns {Promise<null>}
 */
export async function inboxGuard(facts) {
  if (!facts.lines.some(changesInbox)) return null;
  moves += 1;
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
 * @param {object} facts what stateCheckGather found in the session's directory
 * @param {string} facts.cwd the session's directory
 * @param {number} [facts.inbox] open status:inbox issues
 * @param {string|null} [facts.format] the line of the open issues out of the issue format (lookLine in format-look.js)
 * @param {string|null} [facts.capture] `.workkit/capture.md`'s text
 * @param {string|null} [facts.claude] a repo CLAUDE.md's text
 * @param {string|null} [facts.agents] AGENTS.md's text
 * @param {boolean} [facts.isUserClaude] the directory is the user's own ~/.claude
 * @returns {string|null}
 */
export function stateCheckContext(facts) {
  const {
    cwd, inbox = 0, format = null, capture = null, claude = null, agents = null, isUserClaude = false,
  } = facts;
  if (!cwd) return null;
  const msg = [];
  if (inbox > 0) {
    msg.push(`ISSUES: ${inbox} open status:inbox issue${plural(inbox)}. Run triage (workkit:triage) to route them.`);
  }
  if (format !== null) msg.push(format);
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

// A cache file's text, null for one never written or older than CACHE_MS; one emptied reads as ''.
async function freshText(io, file) {
  const [text, stat] = await Promise.all([io.read(file), io.stat(file)]);
  return text !== null && stat !== null && (await io.now()) - stat.mtimeMs < CACHE_MS ? text : null;
}

// The file a folder's open inbox count is cached in, silence and a count alike, until a gh call changes one (inboxGuard).
const inboxCache = async (io, env, cwd) => `${inboxCacheDir(env)}/${await io.sha1(cwd)}`;

// The count a cache file's text holds; null for no file and for one inboxGuard emptied.
const countIn = (text) => (/^\d+$/.test(text ?? '') ? Number(text) : null);

// The cached count while it is fresh, else null.
const cachedInbox = async (io, env, cwd) => countIn(await freshText(io, await inboxCache(io, env, cwd)));

// The open inbox count asked of GitHub and cached; 0 for none to tell: no answer, his interrupt, or a gh call of this chat
// that moved the inbox meanwhile, each of which leaves it to be asked again. It names the origin's repo (repoSlug), as the
// look does: in a fork clone, gh's own pick is the upstream.
async function askInbox(io, env, cwd) {
  const before = moves;
  const { text } = await stageList(io.run, 'status:inbox', { repo: await repoSlug(cwd, io.run), cwd, timeoutMs: GH_TIMEOUT_MS });
  if (text === null || io.signal?.aborted || moves !== before) return 0;
  const count = inboxCount(text);
  await io.write(await inboxCache(io, env, cwd), String(count));
  return count;
}

// The look's line on the open issues changed last (`lookLine`), read once per folder in CACHE_MS. The mark goes down before
// the read, so a chat first written in meanwhile is told nothing. A read with no answer empties it, so the next chat asks
// again, and so does his interrupt, one during the count beside it (`inbox`) too, since that drops the step's whole answer.
async function lookOf(io, env, cwd, lookLine, inbox) {
  const mark = `${lookDir(env)}/${await io.sha1(cwd)}`;
  if (await freshText(io, mark)) return null;
  await io.write(mark, 'looked');
  const ran = await io.run(changedIssuesArgv(await repoSlug(cwd, io.run)), { cwd, timeoutMs: GH_TIMEOUT_MS });
  const issues = ran.exitCode === 0 ? parseJson(ran.stdout) : null;
  await inbox;
  if (Array.isArray(issues) && !io.signal?.aborted) return lookLine(issues);
  await io.write(mark, '');
  return null;
}

/** The name in the session's store of the answer to the two questions (stateCheckGather's `ask`) whose lines are due. */
export const STATE_DUE = 'state-due';

/**
 * The lines GitHub's answers gave beside an earlier message, as this one's entry: the count as its cache has it now, since
 * the chat may have emptied the inbox meanwhile, and however old, since no message told it yet. Nothing left to say drops
 * them at once.
 * @param {object} io the engine calls register.js hands over (`ioOf`), their store the session's
 * @param {object} env the variables the module read
 * @returns {Promise<{context: string, over: () => Promise<void>}|null>} null for none
 */
export async function stateDueGather(io, env) {
  const due = await io.storeGet(STATE_DUE);
  if (!due) return null;
  const { cwd, isCounted, format } = due;
  const held = isCounted ? countIn(await io.read(await inboxCache(io, env, cwd))) : null;
  const context = stateCheckContext({ cwd, inbox: held ?? 0, format });
  const over = () => io.storeDrop(STATE_DUE);
  if (context) return { context, over };
  await over();
  return null;
}

/**
 * The start's step: the announcement's facts gathered, asked only for an opted-in folder, so a repo holds it.
 * @param {object} io the engine calls register.js hands over (`ioOf`)
 * @param {object} env the variables the module read
 * @param {string|undefined} cwd the session's directory
 * @param {(issues: object[]) => string|null} lookLine format-look.js's, handed in since a Node program loads this file; its
 *   failure costs its own line alone
 * @returns {Promise<{context: string|null, ask: (calls: object) => Promise<{cwd: string, isCounted: boolean, format: string|null}|null>}|null>}
 *   `context` what the disk says, a count still fresh in its cache too (stateCheckContext); `ask` puts the two questions to
 *   GitHub and answers the lines they give, null for none, by `calls`, the engine calls of the message that asks, since his
 *   interrupt ends those of an earlier one
 */
export async function stateCheckGather(io, env, cwd, lookLine) {
  if (!cwd) return null;
  const [held, capture, claude, agents] = await Promise.all([
    cachedInbox(io, env, cwd), io.read(`${cwd}/.workkit/capture.md`), io.read(`${cwd}/CLAUDE.md`), io.read(`${cwd}/AGENTS.md`),
  ]);
  const here = claude === null ? null : await io.real(cwd);
  const isUserClaude = here !== null && here === (await io.real(`${homeOf(env)}/.claude`));
  const ask = async (calls) => {
    const count = held === null ? askInbox(calls, env, cwd) : 0;
    const look = lookOf(calls, env, cwd, lookLine, count).catch((err) => {
      calls.debug(`docs:state-check: the look for issues out of the format failed: ${err.message}`);
      return null;
    });
    const [inbox, format] = await Promise.all([count, look]);
    return inbox > 0 || format !== null ? { cwd, isCounted: inbox > 0, format } : null;
  };
  return { context: stateCheckContext({ cwd, inbox: held ?? 0, capture, claude, agents, isUserClaude }), ask };
}
