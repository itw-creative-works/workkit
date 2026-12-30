/**
 * hooks/register.js: the workkit hooks module, the thirty-two in-process
 * hooks on fourteen events (docs/hooks.md § The hooks module); ten guards run in
 * the `gh` and `git` shims, git's hooks and npm's script shell instead. With hooks/engine.js
 * (the engine's readers), one of the two files that touch `$`: each hook's logic is
 * plain functions in hooks/mods/<name>.js, and this file gathers their facts
 * (or hands a mods gatherer the engine calls as plain functions), gates them,
 * logs each fire and answers.
 */

import {
  caught, configOf, engineLine, envOf, exists, ioLoud, ioOf, logFires, now, pause, physicalPath, quiet, readText, rewriteLog, runBeside,
  sessionCwd, sessionId, sessionModel, sessionNames, storeDrop, storeGet, storeKey, storeSet,
} from './engine.js';
import { REMINDERS } from './mods/acts.js';
import { addonContext, addonPaths } from './mods/addon.js';
import {
  askPromptGather, askStopGather, isRostered, openAsks, repoPlacer,
} from './mods/ask-hook.js';
import { askReader } from './mods/ask-reader.js';
import { backgroundLeftGather, backgroundRecordGather, backgroundStopGather } from './mods/background-guard.js';
import { batchPromptGather, batchRoot, batchStopGather } from './mods/batch-hook.js';
import { CAPTURE_PATH } from './mods/changed.js';
import { checkpointContext } from './mods/checkpoint.js';
import { closeGuardGather } from './mods/close-guard.js';
import { crewEndGather, crewGather } from './mods/crew.js';
import { deployCommand } from './mods/deploy-command.js';
import { featureContext } from './mods/feature.js';
import { lookLine } from './mods/format-look.js';
import { GRANT, isOwnerOrigin, isOwnerPrompt } from './mods/frame.js';
import { grantPasses } from './mods/grant.js';
import { isExempt, rootOptedIn } from './mods/gate.js';
import {
  BASH_GUARDS, FILE_GUARDS, GUARDS_FAILED, ISSUE_TOOL_GUARDS, POST_BASH_GUARDS, READ_GUARDS, callRoots, callSince, folderOpted, markCall, runChain,
} from './mods/guards.js';
import { ISSUE_TOOL } from './mods/issue-tools.js';
import { pad, userDirOf } from './mods/log.js';
import { crewClass, isAdvise } from './mods/manager.js';
import { absolutePath, sessionPath, windowsKit } from './mods/markers.js';
import { OPEN_ISSUES, nextPromptGather, nextStopGather } from './mods/next.js';
import { workkit } from './mods/noun.js';
import { dirOf, repoNames, rootOf } from './mods/optin.js';
import { ownerReader } from './mods/owner-reader.js';
import { passContext } from './mods/pass.js';
import { profileContext } from './mods/profile.js';
import { reloadPluginsGather, reloadPromptGather, reloadStampGather } from './mods/reload-guard.js';
import { resolverAdvice, resolverModel } from './mods/resolver.js';
import { WRITE_CHECKS, globalAgentsCheck, writeChecks } from './mods/script-write.js';
import { sessionGather } from './mods/session.js';
import { isGlobalAgents } from './mods/session-guard.js';
import { spawnGuardWarning } from './mods/spawn-guard.js';
import { UNPARSED, deployName, unparsedRoot } from './mods/stages.js';
import { afterCallStandards, standardsGather, startSetup } from './mods/standards.js';
import {
  compactedStart, endStart, holdStart, onlyOpened, runStep, waitingStart,
} from './mods/start.js';
import { STATE_DUE, stateCheckGather, stateDueGather } from './mods/state-check.js';
import { duringPrompt, duringStop, lastAsking, stopsBegun } from './mods/stops.js';
import { wordsIn, wordsVerdict } from './mods/triggers.js';
import {
  STOP_NOTES, agentWords, holdStopNotes, stopNotesGather,
} from './mods/turn.js';
import {
  startFollows, workEndGather, workFolderAt, workPromptGather, workStartGather,
} from './mods/work-hook.js';
import { filingForm } from '../tower/app/targets/web/src/assets/js/libs/tower/github/issue-format.js';

// Each hook as settings and the hooks log name it; the five write checks are WRITE_CHECKS.
const HOOK = {
  stateCheck: 'docs:state-check',
  session: 'docs:session',
  standards: 'workflow:standards',
  reloadGuard: 'workflow:reload-guard',
  profile: 'manager:profile',
  checkpoint: 'docs:checkpoint',
  feature: 'workflow:feature',
  pass: 'workflow:pass',
  ownerPass: 'safety:owner-pass',
  addon: 'manager:addon',
  resolver: 'manager:resolver',
  spawnGuard: 'manager:spawn-guard',
  closeGuard: 'manager:close-guard',
  backgroundGuard: 'safety:background-guard',
  batch: 'workflow:batch',
  crew: 'workflow:crew',
  next: 'workflow:next',
  work: 'workflow:work',
};

// The Bash calls, by tool_use_id, whose record tool.call could not store and
// said so: their after-call event adds no line of its own (postBashFacts).
const unmarked = new Set();

// The prompts on their way in, each `{ text, origin, stops }`, the oldest first: prompt.submit holds one while
// its `next` runs, and the classic event, raised inside it, reads it (arrivedAs).
const arriving = new Set();

// The arriving prompt of that text, its note taken: its origin, and the stops that had begun when he sent it. With none
// of that text (a hook beneath rewrote it), any origin there that is not the owner's, since it may be this prompt's,
// undefined where every one is his; and the fewest stops any there had seen.
function arrivedAs(text) {
  const notes = [...arriving];
  const own = notes.find((note) => note.text === text);
  arriving.delete(own);
  if (own) return own;
  return {
    origin: notes.find((note) => !isOwnerOrigin(note.origin))?.origin,
    stops: Math.min(stopsBegun(), ...notes.map(({ stops }) => stops)),
  };
}

const verdictOf = (hook, opted) => (isExempt(hook) || opted ? 'run' : 'stood-down');

// The written file, absolute and in one spelling, every backslash a slash (as
// optin.js folds it), so the mods see `C:/...` on Windows too; a
// relative one is the session directory's.
const filePathOf = (e) => {
  const path = e.tool_input?.file_path?.replace(/\\/g, '/');
  if (!path) return null;
  return absolutePath(path) ? path : `${String(e.cwd ?? '').replace(/\\/g, '/')}/${path}`;
};

// Our contexts lead what the hooks beneath added; the result passes on whole.
const withContext = (result, contexts) => (contexts.length === 0
  ? result
  : { ...result, additionalContext: [...contexts, ...(result?.additionalContext ?? [])] });

// The contexts handed on, and what they carry once told: each function of `over` drops or marks one such thing. Claude gets
// nothing of an event he interrupted or one a hook beneath blocks, so there all of it stays for the next message.
async function carry(e, next, contexts, over) {
  const result = await next(e);
  if (!next.signal.aborted && !result?.block) await Promise.all(over.map((told) => told()));
  return withContext(result, contexts);
}

// `run` once `earlier` is done, at once for none.
const after = async (earlier, run) => {
  await earlier;
  return run();
};

// The engine calls of a gatherer that leaves a program running (runBeside in engine.js).
const leaving = (io) => ({ ...io, run: io.runBeside });

// Our blocks lead any block from beneath, joined as one; none passes the event on.
const withBlocks = (e, next, blocks) => (blocks.length === 0
  ? next(e)
  : next(e).then((r) => ({ ...r, block: [...blocks, r?.block].filter(Boolean).join('\n\n') })));

// The session's PATH with the git shim's folder first (sessionPath); a PATH
// that already leads with it is left alone.
async function sessionPathHook($) {
  const current = await $.env.get('PATH');
  if (!current) throw new Error('the session has no PATH to put the git shim on');
  const next = sessionPath(current, `${$.plugin.root}/workflow/gitshim`, windowsKit($.plugin.root) ? 'win32' : 'posix');
  if (next !== current) await $.env.set('PATH', next);
}

// The sources of a start that loads the session's surfaces, the only ones the reload stamp is taken at.
const LOADS = new Set(['startup', 'resume']);

// The steps of a start, each run once (runStep), its event `start` waitingStart's or compactedStart's: the setup, then
// the take, since all that follows reads what the two leave; then the rest, already going when this answers: `healed` and
// `texts` are the ones a prompt's own hook waits for, `contexts` all of them (docs/hooks.md § The hooks module, the
// start's steps).
async function startSteps($, env, start, signal) {
  // Marked ahead of every step, since his interrupt may drop them all from a chat he wrote in (onlyOpened).
  start.isAsked = true;
  const step = (name, run) => runStep(start, name, signal, () => caught($, name, run()));
  // The repo is set up before any hook reads it, so this start already runs as in an opted-in one; the signal tells a
  // step a run his interrupt ended from one with no answer.
  const io = { ...ioOf($, env, start.session_id), signal };
  const { opted = false, setUp = null } = (await step('setup', () => startSetup(io, env, start.cwd))) ?? {};
  const took = await step(HOOK.work, () => workStartGather(io, env, start));
  const going = {
    healed: step(HOOK.standards, () => standardsGather(io, env, start, setUp, step)),
    texts: LOADS.has(start.source) ? step(HOOK.reloadGuard, async () => {
      await start.landing;
      return reloadPluginsGather(ioOf($, env, start.session_id), start.at);
    }) : null,
  };
  return { ...going, contexts: startContexts($, env, start, { io, step, opted, took, going }) };
}

// What docs:state-check asks of GitHub, a step nobody waits for: its answer is held for the next message (stateDueGather).
async function askBeside(io, step, upkeep) {
  const { ask } = (await upkeep) ?? {};
  if (!ask) return;
  await step(STATE_DUE, async () => {
    const due = await ask(leaving(io));
    if (due) await io.storeSet(STATE_DUE, due);
  });
}

// The contexts of a start's steps, in their order: those that are going and the rest; then the start's lines in the hooks log.
async function startContexts($, env, start, { io, step, opted, took, going }) {
  const batchAt = await caught($, HOOK.batch, batchRoot(io));
  // docs:session tells the folder the chat holds (workFolderAt) whatever the cwd; holding none, the prompt's no-folder root.
  const held = (await caught($, HOOK.work, workFolderAt(io, env, start.session_id, batchAt))) ?? {};
  const upkeep = opted ? step(HOOK.stateCheck, () => stateCheckGather(io, env, start.cwd, lookLine)) : null;
  askBeside(io, step, upkeep);
  const contexts = await Promise.all([
    opted ? step('engine-floor', () => engineLine($)) : null,
    Promise.resolve(upkeep).then((found) => found?.context),
    going.healed,
    going.texts,
    held.root ? step(HOOK.session, () => sessionGather(io, env, start, held)) : null,
  ]);
  const fires = [[HOOK.work, Boolean(took)], [HOOK.stateCheck, opted], [HOOK.standards, true]];
  fires.push(...(LOADS.has(start.source) ? [[HOOK.reloadGuard, true]] : []), [HOOK.session, Boolean(held.root)]);
  await step('hooks-log', () => logFires($, env, 'SessionStart', start, fires.map(([hook, isOn]) => [hook, verdictOf(hook, isOn)])));
  return contexts.filter(Boolean);
}

async function profileHook($, env, e) {
  return profileContext(await configOf($, env, e.cwd), await sessionModel($));
}

// The passes a grant note opens (grantPasses), its repo's deploy script and the command it runs read off the session
// folder's root package.json (deployName, deployCommand): none there is no deploy script, and one that does not parse is
// one owner line, then none.
async function grantsOf($, env, e) {
  if (!GRANT.test(e.prompt ?? '')) return [];
  const root = await ioOf($, env).top(e.cwd);
  const text = root === null ? null : await readText($, `${root}/package.json`);
  const deploy = deployName(text);
  if (deploy !== UNPARSED) return grantPasses(e.prompt, deploy, deployCommand(text));
  $.ui.log(`${HOOK.ownerPass}: ${unparsedRoot(root)}, so no command in this grant note opens a deploy`);
  return grantPasses(e.prompt);
}

// The clock the readers' tries and a waiting prompt pause by, with the event's `signal`, which his interrupt aborts.
const clockOf = ($, signal) => ({ now: () => now($), sleep: (ms) => pause($, ms), signal });
const complete = ($) => (request) => $.model.complete(request);

// safety:owner-pass's prompt step: the passes written for the prompt's read (promptWords) or a grant note's passes
// (askPromptGather), its entry for the agent the answer.
const ownerPassHook = ($, env, e, whose, words, signal) => caught($, HOOK.ownerPass, words.then((read) => askPromptGather(ioOf($, env), env, e, whose, read, signal)));

// safety:owner-pass's stop step: the final reply's asks recorded (askStopGather); its log verdict the answer.
const askStopHook = async ($, io, env, e, signal) => (await caught($, HOOK.ownerPass, askStopGather(io, env, e, askReader(complete($), clockOf($, signal))))) ?? 'none';

// The prompt's one read of the owner's words and repo names (wordsIn), for every hook that acts on a word, and its
// verdict for safety:owner-pass's log line; a prompt not `isOwners` is read as an empty one. The reminder words are
// skipped where their hooks stand down, `issue` once the session had the feature reminder; with no session id no model is asked.
async function promptWords($, env, e, { opted, isOwners, isUnseen, isReply, signal }) {
  // What is open in the session's passes, the asks and the unused grants the message may answer: of the asks only the
  // older ones where he typed it before the newest reply (`isUnseen`).
  const all = isOwners && e.session_id ? await openAsks((path) => readText($, path), e.session_id, userDirOf(env)) : [];
  const open = all.filter(({ isGrant, when }) => !isUnseen || isGrant || when === 'old');
  // A repo the agent's words name counts where he had seen them (`isReply`), in a repo with workkit on.
  const isNaming = isOwners && Boolean(e.session_id) && opted && isReply;
  const heard = open.length > 0 || isNaming ? await caught($, HOOK.ownerPass, $.session.messages().then((rows) => agentWords(rows, e.prompt))) : null;
  const agentSaid = heard ?? '';
  const asked = [];
  const log = (text) => $.ui.log(`${HOOK.ownerPass}: ${text}`);
  const reader = e.session_id ? ownerReader(complete($), log, agentSaid, clockOf($, signal), isNaming) : async () => ({ why: 'no session id' });
  const read = (prompt, words, names, lines) => {
    asked.push(...words);
    return reader(prompt, words, names, lines);
  };
  const skip = opted ? [] : REMINDERS;
  if (opted && (await storeGet($, e.session_id, 'feature'))) skip.push('issue');
  const names = await repoNames(env, (path) => readText($, path));
  const place = repoPlacer(ioOf($, env), env, e, names);
  const said = await wordsIn(isOwners ? e.prompt : '', read, skip, names, open, (slug) => isRostered(ioOf($, env), names, slug), isNaming ? agentSaid : '', async (name) => (await place(name)).slug);
  return { said, names, verdict: wordsVerdict(said, asked) };
}

async function checkpointHook($, e, words) {
  const context = checkpointContext((await words).said.counts.compact, await storeGet($, e.session_id, 'checkpoint'));
  return context && { context, over: async () => storeSet($, e.session_id, 'checkpoint', await now($)) };
}

// A reader that gave no answer spends no marker, so a later issue ask is still read.
async function featureHook($, e, words) {
  const { said } = await words;
  const context = featureContext(said.counts.issue);
  return context && { context, over: said.outcome === 'unanswered' ? null : () => storeSet($, e.session_id, 'feature', true) };
}

// workflow:pass: the pass reminder for the prompt's `pass` count.
async function passHook(words) {
  return passContext((await words).said.counts.pass);
}

// Run only in an opted-in repo, so the spawn's folder has a root.
async function addonHook($, env, e) {
  const io = ioOf($, env);
  const root = await rootOf(e.cwd, io.top, io.exists);
  for (const path of addonPaths(root, userDirOf(env), e.agent_type)) {
    if (!(await exists($, path))) continue;
    const text = await readText($, path);
    if (text === null) {
      $.ui.log(`manager:addon: ${path} exists but cannot be read; fix its permissions or remove it`);
      continue;
    }
    const context = addonContext(text, e.agent_type, path);
    if (context) return context;
  }
  return null;
}

async function spawnGuardHook($, env, e, cwd) {
  const warning = spawnGuardWarning(await configOf($, env, cwd), e.subagent_type, e.model, await sessionModel($), e.prompt);
  if (warning) $.ui.log(warning);
  return warning;
}

async function resolverHook($, env, e, cwd) {
  const config = await configOf($, env, cwd);
  const model = resolverModel(config, e.subagentType, e.parentModel, e.model);
  if (!model) return null;
  if (env.WORKKIT_MANAGER_DEBUG === '1') {
    const at = new Date(await now($));
    const line = `${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())} class=${crewClass(e.subagentType)} mode=${isAdvise(config) ? 'advise' : 'rewrite'} model=${model} session=${e.parentModel || '?'}\n`;
    const path = `${env.TMPDIR}/claude-manager-resolver.log`;
    await quiet(rewriteLog($, path, (text) => `${text}${line}`));
  }
  return { model, isAdvise: isAdvise(config) };
}

async function dropSessionKeys($, sid) {
  if (!sid) return null;
  await Promise.all((await sessionNames($, sid)).map((name) => storeDrop($, storeKey(sid, name))));
  return null;
}

// A hook that never refuses passes the event on when it fails.
const passOn = ($, e, next) => next(e);
const NOT_INPUT = new Set(['tool', 'tool_use_id', 'agentId']);
// A guard chain that failed before its answer refuses, naming the failure's kind.
const failClosed = ($, e, next) => (next.called ? next(e) : { deny: `${GUARDS_FAILED}${next.error.kind}` });
// One guard chain (guards.js) over the facts `facts(env)` gathers: every fire
// logged, a guard's throw rethrown for the .catch, the first deny answered,
// else the event passed on with the notices as one entry and the chain's `say` as one owner line; after a Bash call
// workflow:standards runs last, once the hooks beneath have.
async function guardChain($, e, next, event, guards, facts) {
  const env = await envOf($);
  if (env.WORKKIT_HOOKS_OFF === '1') return next(e);
  const sid = await sessionId($, e);
  // After a call only the write rejects (ioLoud's), so docs:change-tracker names a failed marker write;
  // every other io call stays ioOf's, so background-guard's store write never fails closed.
  const io = event === 'tool.call' ? ioOf($, env, sid) : { ...ioOf($, env, sid), write: ioLoud($, env, sid).write };
  const given = await facts(env);
  const chain = await runChain(io, env, guards, given);
  await logFires($, env, event === 'tool.call' ? 'PreToolUse' : event, e, chain.fires);
  if (chain.error) throw chain.error;
  if (chain.deny) return { deny: chain.deny };
  if (chain.notice) $.ui.log(chain.say);
  const result = await next(e);
  // After a Bash call the first root is the one it began in, or, begun outside every repo, the one it ended in.
  if (event !== 'tool.call') return withContext(result, [chain.notice, await standardsLook($, env, event, e, given.roots[0])].filter(Boolean));
  return chain.notice ? { ...result, context: [chain.notice, ...(result?.context ?? [])] } : result;
}

// workflow:standards after a call that worked in the repo at `root`, or, in none, wrote `file` or left a new name: its report,
// and its hooks-log line when the engine ran.
const standardsLook = ($, env, event, e, root, file) => afterCallStandards(ioOf($, env), env, root, (rows) => logFires($, env, event, e, rows), file);

// A file guard's facts. `tool.call` carries the input flat beside `tool`, `tool_use_id` and `agentId`, and no
// folder: the cwd is the session's. An Edit or Write is gated by the file's repo, a Read or Grep by the cwd's.
// `file` is where the file really is, `typed` the path as the input spells it; `session` the engine's session id,
// `agent` the calling subagent's id (`agentId`), null on the main loop.
async function fileFacts($, e) {
  const input = Object.fromEntries(Object.entries(e).filter(([key]) => !NOT_INPUT.has(key)));
  const cwd = await $.session.cwd();
  const file = await physicalPath($, filePathOf({ tool_input: input, cwd }));
  const dir = file ? dirOf(file) : cwd;
  return {
    tool: e.tool, input, cwd, file, typed: filePathOf({ tool_input: input, cwd }), dir, gateDir: e.tool === 'Read' || e.tool === 'Grep' ? cwd : dir, session: (await sessionId($, e)) || null, agent: e.agentId ?? null,
  };
}

// The facts of a Bash call that already ran (callSince, over its record in the
// session's store): gh journal lines, start time, roots, session id; no command
// text. A failed read is one owner line; so is a record missing for an id that
// ended in an opted-in repo, unless tool.call already said it could not store it.
const postBashFacts = ($, e) => async (env) => {
  const sid = await sessionId($, e);
  const io = ioOf($, env, sid);
  const told = unmarked.delete(e.tool_use_id);
  const call = await callSince(io, env, e.tool_use_id).catch((err) => {
    $.ui.log(`workkit: the after-call checks were skipped for this Bash call, since its mark could not be read: ${err?.message ?? err}`);
    return null;
  });
  if (call?.since === null && e.tool_use_id && !told && (await folderOpted(io, e.cwd))) {
    $.ui.log('workkit: the after-call checks were skipped for this Bash call, since its mark was not found');
  }
  const { lines, since, began } = call ?? { lines: [], since: null, began: null };
  const roots = since === null ? [] : await callRoots(io, began, e.cwd);
  return { cwd: e.cwd ?? '', lines, since, roots, session: sid || null };
};

// The one chain after a Bash call, under its two events.
const afterBash = ($, e, next, event) => guardChain($, e, next, event, POST_BASH_GUARDS, postBashFacts($, e));

// An Edit or Write is gated by the file's repo, its `root` answered beside the checks for workflow:standards. The
// global AGENTS.md usually sits in no repo, so the call's folder gates docs:session-guard's reminder alone for it.
async function editWriteChecks($, env, e, file) {
  const io = ioOf($, env, e.session_id);
  const root = await rootOf(file ? dirOf(file) : (e.cwd ?? ''), io.top, io.exists);
  if (root !== null && (await rootOptedIn(root, io.read))) return { ...(await writeChecks(io, env, { file, cwd: e.cwd || (await sessionCwd($)) })), root };
  if ((await isGlobalAgents(file, env, io)) && (await folderOpted(io, e.cwd))) return { ...(await globalAgentsCheck(io, env, file)), root };
  return { fires: WRITE_CHECKS.map((hook) => [hook, 'stood-down']), block: null, contexts: [], root };
}

// A subagent's Bash call that left a background task: the task recorded under
// the agent. tool.call carries no session id, so the store is the engine's
// session's (sessionId), the one the stop events name.
async function backgroundRecordHook($, e, answer) {
  const id = answer?.result?.backgroundTaskId;
  if (!e.agentId || !id) return null;
  const env = await envOf($);
  if (env.WORKKIT_HOOKS_OFF === '1' || !(await folderOpted(ioOf($, env), await sessionCwd($)))) return null;
  return backgroundRecordGather(ioOf($, env, await sessionId($, e)), e.agentId, id);
}

export function register(on) {
  // The `workkit` noun, in every folder and under WORKKIT_HOOKS_OFF=1: it only answers the kit's rules.
  on('engine.create', async ($, e, next) => ({ ...(await next(e)), workkit }));

  // The noun's one method that runs a program. A stream with no pieces, since Claude Code holds his next message back while
  // a plain call of a noun still goes, as it does for a $.process.run.
  on('workkit.runBeside', async function* ($, { argv, ...init }) {
    return { value: await runBeside($, argv, init) };
  });

  on('classic.PostToolUse', { tool_name: ['Edit', 'Write'] }, async ($, e, next) => {
    const env = await envOf($);
    if (env.WORKKIT_HOOKS_OFF === '1') return next(e);
    const checked = await editWriteChecks($, env, e, await physicalPath($, filePathOf(e)));
    await logFires($, env, 'PostToolUse', e, checked.fires);
    if (checked.block) return withBlocks(e, next, [checked.block.text]);
    const result = await next(e);
    const report = await standardsLook($, env, 'PostToolUse', e, checked.root, filePathOf(e));
    return withContext(result, [...checked.contexts.map((said) => said.text), report].filter(Boolean));
  }).catch(($, e, next) => (next.called ? next(e)
    : { block: 'workkit: the PostToolUse guards failed before they could judge this write; check the file by hand.' }));

  // Opening a chat starts no program and waits for no write: the PATH, the start held for the first prompt, which runs its
  // steps, and the reload stamp, by file reads alone. It writes no line in the hooks log, since a log another chat is
  // writing is waited for by a program. After a compaction the turn may go on with no new prompt, so the steps run at once.
  on('classic.SessionStart', async ($, e, next) => {
    const env = await envOf($);
    if (env.WORKKIT_HOOKS_OFF === '1') return next(e);
    await sessionPathHook($).catch((err) => $.ui.log(`workkit: the git shim is not on this session's PATH, so safety:tree-guard is off: ${err?.message ?? err}`));
    const store = ioOf($, env, await sessionId($, e));
    const previous = startFollows(e);
    if (e.source === 'compact') {
      const { contexts } = await startSteps($, env, await compactedStart(store, e), next.signal);
      const opening = await contexts;
      // Each prompt writes the crew record, and after a compaction none may come.
      await caught($, HOOK.crew, crewGather(ioLoud($, env), env, e.session_id, { transcript: e.transcript_path }));
      await logFires($, env, 'SessionStart', e, [[HOOK.crew, 'run']]);
      return carry(e, next, opening, [() => endStart(store, e.session_id)]);
    }
    const at = await now($);
    // A chat closed by force left what GitHub told it, old by now: one opened again starts with nothing heard.
    const writes = [OPEN_ISSUES, STATE_DUE].map((name) => store.storeDrop(name));
    if (LOADS.has(e.source)) writes.push(caught($, HOOK.reloadGuard, reloadStampGather(store, env)));
    holdStart(store, e, previous, at, writes);
    return next(e);
  }).catch(passOn);

  // The classic event carries no origin, so this holds it for the handler below, which fires inside `next`.
  on('prompt.submit', async ($, e, next) => {
    const note = { text: e.text, origin: e.origin, stops: stopsBegun() };
    arriving.add(note);
    try {
      return await next(e);
    } finally {
      arriving.delete(note);
    }
  }).catch(passOn);

  on('classic.UserPromptSubmit', ($, e, next) => duringPrompt(async (turn) => {
    // The one answer to whose prompt it is, its origin's and its frame's, for every hook of the chain, and the
    // passes a grant note from one of his origins opens.
    const arrived = arrivedAs(e.prompt);
    const fromOwner = isOwnerOrigin(arrived.origin);
    const isOwners = isOwnerPrompt(e.prompt, arrived.origin);
    // Nothing of his message is read before the stop still running has recorded what its reply asked, and its notes, nor
    // before his message ahead is read and written. His interrupt ends that stop, and Claude Code then runs this hook again
    // for the message, so its note goes back.
    if (isOwners) await turn(clockOf($, next.signal));
    if (next.signal.aborted) {
      if (arrived.text !== undefined) arriving.add(arrived);
      return next(e);
    }
    const isUnseen = arrived.stops < lastAsking();
    const isReply = arrived.stops === stopsBegun();
    const env = await envOf($);
    const grants = fromOwner ? await grantsOf($, env, e) : [];
    // His words are recorded under the switch too, since the deploy check no switch stands aside reads them: his own lines
    // and the prompt's entry show as ever, and only the hooks log gets no line.
    if (env.WORKKIT_HOOKS_OFF === '1') {
      const context = await ownerPassHook($, env, e, { isOwners, grants, form: null }, promptWords($, env, e, { opted: false, isOwners, isUnseen, isReply, signal: next.signal }), next.signal);
      return withContext(await next(e), context ? [context] : []);
    }
    // A start that waits runs its setup and its take ahead of the prompt's own hooks, which read what the two leave, and
    // the rest of its steps beside them.
    const store = ioOf($, env, await sessionId($, e));
    const start = await waitingStart(store, e.session_id);
    // What GitHub answered beside an earlier message, looked for before the steps ask it anew, once the opening's writes landed.
    const due = await after(start?.landing, () => caught($, HOOK.stateCheck, stateDueGather(store, env)));
    const steps = start ? await startSteps($, env, start, next.signal) : {};
    const opted = await folderOpted(ioOf($, env), e.cwd);
    const batchAt = await caught($, HOOK.batch, batchRoot(ioOf($, env)));
    // The read of his words takes the session's project root off the crew record, so it waits for that write.
    const recorded = caught($, HOOK.crew, crewGather(ioLoud($, env), env, e.session_id, { transcript: e.transcript_path }));
    const words = after(recorded, () => promptWords($, env, e, { opted, isOwners, isUnseen, isReply, signal: next.signal }));
    const fires = [HOOK.stateCheck, HOOK.profile, HOOK.reloadGuard, HOOK.checkpoint, HOOK.feature, HOOK.pass].map((hook) => [hook, verdictOf(hook, opted)]);
    // The work folder the chat holds comes first: the batch line is its plan's, and holding none is no line. The
    // marker's keep and the lines run whatever the cwd; a chat holding none has the next line in an opted-in project alone.
    const work = caught($, HOOK.work, workPromptGather(ioOf($, env), env, e.session_id, batchAt));
    const folderOf = work.then((held) => held?.folder ?? null);
    const rootOf = work.then((held) => held?.root ?? null);
    const batchLine = folderOf.then((folder) => (folder ? caught($, HOOK.batch, batchPromptGather(leaving(ioLoud($, env)), env, e.session_id, folder)) : null));
    // The next line reads files the day's heal writes, so it waits for it.
    const nextLine = after(steps.healed, async () => ((await rootOf) ? caught($, HOOK.next, nextPromptGather(store, env, await rootOf, await folderOf)) : null));
    const entries = await Promise.all([
      caught($, STOP_NOTES, stopNotesGather(store)),
      opted ? due : null,
      work.then((held) => held?.context ?? null),
      opted ? caught($, HOOK.profile, profileHook($, env, e)) : null,
      e.session_id ? after(steps.texts, () => caught($, HOOK.reloadGuard, reloadPromptGather(store, env))) : null,
      opted ? caught($, HOOK.checkpoint, checkpointHook($, e, words)) : null,
      opted ? caught($, HOOK.feature, featureHook($, e, words)) : null,
      opted ? caught($, HOOK.pass, passHook(words)) : null,
      nextLine,
      ownerPassHook($, env, e, { isOwners, grants, form: opted ? filingForm() : null }, words, next.signal),
      batchLine,
      recorded,
    ]);
    // An entry the message carries once is `{ context, over }` (carry); any other is its context, made anew for each message.
    const own = entries.filter(Boolean).map((entry) => (typeof entry === 'string' ? { context: entry } : entry));
    const contexts = [...((await steps.contexts) ?? []), ...own.map(({ context }) => context)];
    const over = own.map((entry) => entry.over).filter(Boolean);
    if (start) over.push(() => endStart(store, e.session_id));
    // safety:owner-pass's verdict is the read's outcome: none, bare, read or unanswered.
    const lined = Boolean(await rootOf);
    fires.push(...[HOOK.work, HOOK.next].map((hook) => [hook, verdictOf(hook, lined)]), [HOOK.ownerPass, (await words).verdict], [HOOK.batch, verdictOf(HOOK.batch, Boolean(await folderOf))], [HOOK.crew, 'run']);
    await logFires($, env, 'UserPromptSubmit', e, fires);
    return carry(e, next, contexts, over);
  })).catch(passOn);

  on('classic.SubagentStart', { agent_type: /^workkit:/ }, async ($, e, next) => {
    const env = await envOf($);
    if (env.WORKKIT_HOOKS_OFF === '1') return next(e);
    const opted = await folderOpted(ioOf($, env), e.cwd);
    const context = opted ? await caught($, HOOK.addon, addonHook($, env, e)) : null;
    await logFires($, env, 'SubagentStart', e, [[HOOK.addon, verdictOf(HOOK.addon, opted)]]);
    return withContext(await next(e), context ? [context] : []);
  }).catch(passOn);

  on('classic.PreToolUse', { tool: ['Task', 'Agent'] }, async ($, e, next) => {
    const env = await envOf($);
    if (env.WORKKIT_HOOKS_OFF === '1') return next(e);
    const cwd = await sessionCwd($);
    const opted = await folderOpted(ioOf($, env), cwd);
    const warning = opted ? await caught($, HOOK.spawnGuard, spawnGuardHook($, env, e, cwd)) : null;
    await logFires($, env, 'PreToolUse', e, [[HOOK.spawnGuard, verdictOf(HOOK.spawnGuard, opted)]]);
    return withContext(await next(e), warning ? [warning] : []);
  }).catch(passOn);

  // tool.call carries no cwd: the folder is the session's, or the subagent's in a
  // subagent. The call's record goes first into the engine's session's store, for
  // the PostToolUse to read past. The capture path match is the one read of the
  // command's text. The background record runs after the call, caught, so the .catch never runs the call twice.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const answer = await guardChain($, e, next, 'tool.call', BASH_GUARDS, async (env) => {
      const cwd = await $.session.cwd();
      await markCall(ioLoud($, env, await sessionId($, e)), env, e.tool_use_id, cwd).catch((err) => {
        unmarked.add(e.tool_use_id);
        $.ui.log(`workkit: the after-call checks will be skipped for this Bash call, since its mark could not be written: ${err?.message ?? err}`);
      });
      return { cwd, background: e.run_in_background === true, agent: e.agentId ?? null, namesCapture: String(e.command ?? '').includes(CAPTURE_PATH) };
    });
    await caught($, HOOK.backgroundGuard, backgroundRecordHook($, e, answer));
    return answer;
  }).catch(failClosed);

  on('tool.call', { tool: ['Edit', 'Write'] }, ($, e, next) => guardChain($, e, next, 'tool.call', FILE_GUARDS, () => fileFacts($, e))).catch(failClosed);

  on('tool.call', { tool: ['Read', 'Grep'] }, ($, e, next) => guardChain($, e, next, 'tool.call', READ_GUARDS, () => fileFacts($, e))).catch(failClosed);

  // A fault of this check lets the call run, said in one line: the look at the next chat's first message finds what it left.
  on('tool.call', { tool: ISSUE_TOOL }, ($, e, next) => guardChain($, e, next, 'tool.call', ISSUE_TOOL_GUARDS, () => fileFacts($, e))).catch(($, e, next) => {
    if (!next.called) $.ui.log(`safety:spec-guard: could not judge this ${e.tool} call (${next.error.kind}), so it ran unjudged`);
    return next(e);
  });

  // Never a block: a hook here acts after the command ran. A failed call fires
  // PostToolUseFailure instead, though a gh write before the failure may have landed.
  on('classic.PostToolUse', { tool_name: 'Bash' }, ($, e, next) => afterBash($, e, next, 'PostToolUse')).catch(passOn);

  on('classic.PostToolUseFailure', { tool_name: 'Bash' }, ($, e, next) => afterBash($, e, next, 'PostToolUseFailure')).catch(passOn);

  on('agent.spawn', async ($, e, next) => {
    const env = await envOf($);
    if (env.WORKKIT_HOOKS_OFF === '1') return next(e);
    const cwd = await sessionCwd($);
    const opted = await folderOpted(ioOf($, env), cwd);
    await logFires($, env, 'agent.spawn', e, [[HOOK.resolver, verdictOf(HOOK.resolver, opted)]]);
    // A resumed run or a fork keeps the model it has.
    if (!opted || e.resume || e.fork) return next(e);
    const decision = await caught($, HOOK.resolver, resolverHook($, env, e, cwd));
    if (!decision) return next(e);
    if (decision.isAdvise) return { deny: resolverAdvice(e.subagentType, decision.model) };
    return next({ ...e, model: decision.model });
  }).catch(($, e, next) => (next.called ? next(e)
    : { deny: 'manager:resolver failed before this spawn started; re-issue the Agent call.' }));

  // Every finding is a note, never a block, so nothing lands under the final
  // reply: one owner line now, and the next prompt's first context (STOP_NOTES).
  on('classic.Stop', async ($, e, next) => {
    let nextStep = () => {};
    await duringStop(async () => {
      const env = await envOf($);
      const io = ioOf($, env, e.session_id);
      // The reply's asks are recorded under the switch too, as the prompt records his words.
      if (env.WORKKIT_HOOKS_OFF === '1') return (await askStopHook($, io, env, e, next.signal)) !== 'none';
      const opted = await folderOpted(io, e.cwd);
      const warned = opted ? await caught($, HOOK.closeGuard, closeGuardGather(io, env, e)) : null;
      const left = opted ? await caught($, HOOK.backgroundGuard, backgroundLeftGather(io, e)) : null;
      const batchAt = await caught($, HOOK.batch, batchRoot(io));
      const { folder, root } = (await caught($, HOOK.work, workFolderAt(io, env, e.session_id, batchAt))) ?? {};
      const unlined = folder ? await caught($, HOOK.batch, batchStopGather(io, env, e, folder)) : null;
      // The stop is the one event the crew record's effort level is read from.
      await caught($, HOOK.crew, crewGather(ioLoud($, env), env, e.session_id, { transcript: e.transcript_path, effort: e.effort?.level }));
      // The final reply's asks of the owner, in every folder; safety:owner-pass's verdict names them.
      const asked = await askStopHook($, io, env, e, next.signal);
      const fires = [HOOK.closeGuard, HOOK.backgroundGuard].map((hook) => [hook, verdictOf(hook, opted)]);
      fires.push([HOOK.batch, verdictOf(HOOK.batch, Boolean(folder))], [HOOK.crew, 'run'], [HOOK.ownerPass, asked], [HOOK.next, verdictOf(HOOK.next, Boolean(root))]);
      await logFires($, env, 'Stop', e, fires);
      await caught($, STOP_NOTES, holdStopNotes(io, [warned?.note, left?.note, unlined?.note].filter(Boolean)));
      if (root) nextStep = () => caught($, HOOK.next, nextStopGather(leaving(io), env, e, root, folder));
      return asked !== 'none';
    });
    // workflow:next's line comes after the notes, and is no note: the next prompt reads the repo again. It asks GitHub, so it
    // starts once the part a message he sends waits for is over, and nothing waits for it.
    nextStep();
    return next(e);
  }).catch(passOn);

  // Every subagent's stop, not only the crew's: sent back once while a task
  // recorded under it still runs.
  on('classic.SubagentStop', async ($, e, next) => {
    const env = await envOf($);
    if (env.WORKKIT_HOOKS_OFF === '1') return next(e);
    const opted = await folderOpted(ioOf($, env), e.cwd);
    const held = opted ? await caught($, HOOK.backgroundGuard, backgroundStopGather(ioOf($, env, e.session_id), e)) : null;
    await logFires($, env, 'SubagentStop', e, [[HOOK.backgroundGuard, verdictOf(HOOK.backgroundGuard, opted)]]);
    return withBlocks(e, next, held ? [held.block] : []);
  }).catch(passOn);

  // The store's keys dropped; workflow:work releases the session's work folder, workflow:crew ends its record. A chat
  // only opened took no folder and has no record, so neither is touched.
  on('session.end', async ($, e, next) => {
    const env = await envOf($);
    if (env.WORKKIT_HOOKS_OFF === '1') return next(e);
    const isUnwritten = await onlyOpened(ioOf($, env, e.sessionId), e.sessionId);
    await caught($, 'session.end', dropSessionKeys($, e.sessionId));
    // The release follows the work marker, whatever the cwd.
    const released = isUnwritten ? false : await caught($, HOOK.work, workEndGather(ioOf($, env), env, e));
    if (!isUnwritten) await caught($, HOOK.crew, crewEndGather(ioLoud($, env), env, e.sessionId));
    await logFires($, env, 'session.end', e, [[HOOK.work, verdictOf(HOOK.work, Boolean(released))], [HOOK.crew, isUnwritten ? 'stood-down' : 'run']]);
    return next(e);
  });
}
