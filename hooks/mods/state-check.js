/**
 * hooks/mods/state-check.js: docs:state-check's announcement of the upkeep a
 * repo owes at a chat's first message: open status:inbox issues, open issues out of
 * the issue format, a non-empty capture file, a repo CLAUDE.md, an AGENTS.md
 * past its budget (docs/hooks.md § docs:state-check).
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

/**
 * docs:state-check on the chain after a Bash call: a gh journal line that changes an inbox
 * count (changesInbox) empties every cached count, so the next chat's first message asks GitHub again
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
 * @param {object} facts what stateCheckGather found in the session's directory
 * @param {string} facts.cwd the session's directory
 * @param {number|null} [facts.inbox] open status:inbox issues, null for no answer
 * @param {string|null} [facts.format] the line of the open issues out of the issue format (lookLine in format-look.js), '' or null for none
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
  if (format) msg.push(format);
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

// The open inbox count, cached per session folder, silence and a count alike, until a gh call changes one (inboxGuard);
// null for no answer. It names the origin's repo (repoSlug), as the look does: in a fork clone, gh's own pick is the upstream.
async function inboxOf(io, env, cwd) {
  const cache = `${inboxCacheDir(env)}/${await io.sha1(cwd)}`;
  const held = await freshText(io, cache);
  if (/^\d+$/.test(held ?? '')) return Number(held);
  const { text } = await stageList(io.run, 'status:inbox', { repo: await repoSlug(cwd, io.run), cwd, timeoutMs: GH_TIMEOUT_MS });
  if (text === null) return null;
  const count = inboxCount(text);
  await io.write(cache, String(count));
  return count;
}

// The look's line on the open issues changed last (`lookLine`), '' for nothing to say, null for no answer: read once per
// folder in CACHE_MS. The mark goes down before the read, so a chat first written in meanwhile is told nothing. No answer
// empties it, and so does his interrupt, one during the count beside it (`inbox`) too, since that drops the step's whole
// answer.
async function lookOf(io, env, cwd, lookLine, inbox) {
  const mark = `${lookDir(env)}/${await io.sha1(cwd)}`;
  if (await freshText(io, mark)) return '';
  await io.write(mark, 'looked');
  const ran = await io.run(changedIssuesArgv(await repoSlug(cwd, io.run)), { cwd, timeoutMs: GH_TIMEOUT_MS });
  const issues = ran.exitCode === 0 ? parseJson(ran.stdout) : null;
  await inbox;
  if (Array.isArray(issues) && !io.signal?.aborted) return lookLine(issues) ?? '';
  await io.write(mark, '');
  return null;
}

// The name in the session's store of the questions GitHub has not answered: `{ cwd, count, look }`, true for each, and
// `format`, the look's line once found, until Claude got it.
const OWED = 'state-owed';

// The questions `owed` names, put to GitHub at once: the count and the look's line, null for no answer, and `keep`, which
// leaves the names of those with none in the session's store.
async function askOwed(io, env, owed, lookLine) {
  const { cwd } = owed;
  const counting = owed.count ? inboxOf(io, env, cwd) : 0;
  const looking = owed.format ?? (owed.look ? lookOf(io, env, cwd, lookLine, counting).catch((err) => {
    io.debug(`docs:state-check: the look for issues out of the format failed: ${err.message}`);
    return '';
  }) : '');
  const [inbox, format] = await Promise.all([counting, looking]);
  const left = { cwd, count: inbox === null, look: format === null };
  return { inbox, format, keep: () => (left.count || left.look ? io.storeSet(OWED, left) : io.storeDrop(OWED)) };
}

/**
 * The start's step: the announcement's facts gathered, asked only for an opted-in folder, so a repo holds it. A question
 * GitHub did not answer is left for the next message (stateOwedGather).
 * @param {object} io the engine calls register.js hands over (`ioOf`), their store the session's
 * @param {object} env the variables the module read
 * @param {string|undefined} cwd the session's directory
 * @param {(issues: object[]) => string|null} lookLine format-look.js's, handed in since a Node program loads this file; its
 *   failure costs its own line alone
 * @returns {Promise<string|null>} stateCheckContext's
 */
export async function stateCheckGather(io, env, cwd, lookLine) {
  if (!cwd) return null;
  // A compaction's start may stand behind a message that found the look's line and never reached Claude.
  const held = (await io.storeGet(OWED))?.format;
  const [{ inbox, format, keep }, capture, claude, agents] = await Promise.all([
    askOwed(io, env, { cwd, count: true, look: true, format: held }, lookLine),
    io.read(`${cwd}/.workkit/capture.md`), io.read(`${cwd}/CLAUDE.md`), io.read(`${cwd}/AGENTS.md`),
  ]);
  await keep();
  const here = claude === null ? null : await io.real(cwd);
  const isUserClaude = here !== null && here === (await io.real(`${homeOf(env)}/.claude`));
  return stateCheckContext({ cwd, inbox, format, capture, claude, agents, isUserClaude });
}

/**
 * A later message's step: what GitHub has not answered asked again, as an entry the message carries once.
 * @param {object} io stateCheckGather's
 * @param {object} env the variables the module read
 * @param {(issues: object[]) => string|null} lookLine stateCheckGather's
 * @returns {Promise<{context: string|null, over: () => Promise<void>}|null>} null with nothing owed; `over` drops the name of each question answered
 */
export async function stateOwedGather(io, env, lookLine) {
  const owed = await io.storeGet(OWED);
  if (!owed) return null;
  const { inbox, format, keep } = await askOwed(io, env, owed, lookLine);
  if (format) await io.storeSet(OWED, { ...owed, format });
  return { context: stateCheckContext({ cwd: owed.cwd, inbox, format }), over: keep };
}
