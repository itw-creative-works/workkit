/**
 * hooks/register.js: the workkit hooks module, the twenty-eight in-process
 * hooks on eleven events (docs/hooks.md § The hooks module); ten guards run in
 * the `gh` and `git` shims and git's hooks instead. With hooks/engine.js (the
 * engine's readers), one of the two files that touch `$`: each hook's logic is
 * plain functions in hooks/mods/<name>.js, and this file gathers their facts
 * (or hands a mods gatherer the engine calls as plain functions), gates them,
 * logs each fire and answers.
 */

import {
  caught, configOf, engineLine, envOf, exists, gitTop, ioLoud, ioOf, logFires, now, physicalPath, quiet, readText, realPath, run,
  sessionCwd, sessionId, sessionModel, sessionNames, storeDrop, storeGet, storeKey, storeSet,
} from './engine.js';
import { addonContext, addonPath } from './mods/addon.js';
import { backgroundLeftGather, backgroundRecordGather, backgroundStopGather } from './mods/background-guard.js';
import { batchEndGather, batchPromptGather, batchRoot, batchStartGather, batchStopGather } from './mods/batch-hook.js';
import { CAPTURE_PATH } from './mods/changed.js';
import { changeTrackerGather } from './mods/change-tracker.js';
import { checkpointContext } from './mods/checkpoint.js';
import { closeGuardGather } from './mods/close-guard.js';
import { featureContext } from './mods/feature.js';
import { isSystemPrompt } from './mods/frame.js';
import { isExempt } from './mods/gate.js';
import { GH_TIMEOUT_MS } from './mods/gh.js';
import { BASH_GUARDS, FILE_GUARDS, GUARDS_FAILED, POST_BASH_GUARDS, READ_GUARDS, callRoots, callSince, folderOpted, journalSize, markCall, runChain } from './mods/guards.js';
import { homeOf, pad, userDirOf } from './mods/log.js';
import { crewClass, isAdvise } from './mods/manager.js';
import { absolutePath, journalFor, passPath, sessionPath, sha1Hex, windowsKit } from './mods/markers.js';
import { nextContext } from './mods/next.js';
import { PASSES, passText } from './mods/owner-pass.js';
import { ownerReader } from './mods/owner-reader.js';
import { passContext } from './mods/pass.js';
import { profileContext } from './mods/profile.js';
import { reloadFingerprint, reloadGuardContext, surfacePaths } from './mods/reload-guard.js';
import { resolverAdvice, resolverModel } from './mods/resolver.js';
import { WRITE_CHECKS, dirOf, writeChecks } from './mods/script-write.js';
import { sessionGather } from './mods/session.js';
import { spawnGuardWarning } from './mods/spawn-guard.js';
import { standardsGather } from './mods/standards.js';
import { inboxCount, stateCheckContext } from './mods/state-check.js';
import { wordsIn, wordsVerdict } from './mods/triggers.js';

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
  next: 'workflow:next',
  ownerPass: 'safety:owner-pass',
  addon: 'manager:addon',
  resolver: 'manager:resolver',
  spawnGuard: 'manager:spawn-guard',
  closeGuard: 'manager:close-guard',
  changeTracker: 'docs:change-tracker',
  backgroundGuard: 'safety:background-guard',
  batch: 'workflow:batch',
};

const INBOX_CACHE_MS = 30 * 60 * 1000;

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

// The open inbox count; only silence is cached, about 30 minutes per repo,
// since a count worth announcing can be drained at any moment.
async function inboxOf($, env, cwd) {
  if ((await run($, ['git', 'rev-parse', '--is-inside-work-tree'], { cwd })).exitCode !== 0) return 0;
  const cache = `${env.STATE_CHECK_CACHE || `${homeOf(env)}/.claude/logs/state-check`}/${await sha1Hex(cwd)}`;
  try {
    if ((await now($)) - (await $.fs.stat(cache)).mtimeMs < INBOX_CACHE_MS && (await readText($, cache)) === '0') return 0;
  } catch {
    // No cache yet: ask.
  }
  const gh = await run($, ['gh', 'issue', 'list', '--state', 'open', '--label', 'status:inbox', '--json', 'number', '--limit', '1000'], { cwd, timeoutMs: GH_TIMEOUT_MS });
  if (gh.exitCode !== 0 || !gh.stdout.trim()) return 0;
  const count = inboxCount(gh.stdout);
  try {
    await $.fs.write(cache, count === 0 ? '0' : '');
  } catch {
    // An unwritten cache asks again next session.
  }
  return count;
}

async function stateCheckHook($, env, e) {
  const { cwd } = e;
  if (!cwd) return null;
  const [inbox, capture, claude, agents] = await Promise.all([
    inboxOf($, env, cwd), readText($, `${cwd}/.workkit/capture.md`),
    readText($, `${cwd}/CLAUDE.md`), readText($, `${cwd}/AGENTS.md`),
  ]);
  const here = claude === null ? null : await realPath($, cwd);
  const isUserClaude = here !== null && here === (await realPath($, `${homeOf(env)}/.claude`));
  return stateCheckContext({ cwd, inbox, capture, claude, agents, isUserClaude });
}

// The load-time surfaces' fingerprint, digested: the files a session reads
// once, this module's own among them.
async function fingerprintOf($, env) {
  const root = env.RELOAD_GUARD_ROOT || $.plugin.root;
  const listed = async (dir) => {
    try {
      return await $.fs.list(`${root}/${dir}`);
    } catch {
      return [];
    }
  };
  const [paths, hooksJson] = await Promise.all([surfacePaths(listed), readText($, `${root}/hooks/hooks.json`)]);
  const surfaces = await Promise.all(paths.map(async (path) => {
    try {
      return { path, mtimeMs: (await $.fs.stat(`${root}/${path}`)).mtimeMs };
    } catch {
      return null;
    }
  }));
  return sha1Hex(reloadFingerprint(hooksJson ?? '', surfaces.filter(Boolean)));
}

async function reloadStampHook($, env, e) {
  if (!e.session_id) return null;
  await storeSet($, e.session_id, 'reload-guard', { stamp: await fingerprintOf($, env) });
  return null;
}

async function reloadPromptHook($, env, e) {
  if (!e.session_id) return null;
  const [held, fingerprint] = await Promise.all([storeGet($, e.session_id, 'reload-guard'), fingerprintOf($, env)]);
  if (!held?.stamp) {
    await storeSet($, e.session_id, 'reload-guard', { stamp: fingerprint });
    return null;
  }
  const context = reloadGuardContext(held, fingerprint);
  if (context) await storeSet($, e.session_id, 'reload-guard', { ...held, notified: fingerprint });
  return context;
}

async function profileHook($, env, e) {
  return profileContext(await configOf($, env, e.cwd), await sessionModel($));
}

// The prompt's one read of the owner's words (wordsIn), for every hook that
// acts on a word, and its verdict for safety:owner-pass's log line. The
// reminder words are skipped where their hooks stand down, `issue` once the
// session had the feature reminder; with no session id no model is asked.
async function promptWords($, e, opted) {
  const asked = [];
  const reader = e.session_id
    ? ownerReader((request) => $.model.complete(request), (text) => $.ui.log(`${HOOK.ownerPass}: ${text}`))
    : async () => ({ why: 'no session id' });
  const read = (prompt, words) => {
    asked.push(...words);
    return reader(prompt, words);
  };
  const skip = opted ? [] : ['pass', 'compact', 'issue', 'next'];
  if (opted && (await storeGet($, e.session_id, 'feature'))) skip.push('issue');
  const said = await wordsIn(e.prompt, read, skip);
  return { said, verdict: wordsVerdict(said, asked) };
}

async function checkpointHook($, e, words) {
  const context = checkpointContext((await words).said.counts.compact, await storeGet($, e.session_id, 'checkpoint'));
  if (context) await storeSet($, e.session_id, 'checkpoint', await now($));
  return context;
}

// A reader that gave no answer spends no marker, so a later issue ask is still read.
async function featureHook($, e, words) {
  const { said } = await words;
  const context = featureContext(said.counts.issue);
  if (context && said.outcome !== 'unanswered') await storeSet($, e.session_id, 'feature', true);
  return context;
}

// workflow:pass: the pass reminder for the prompt's `pass` count.
async function passHook(words) {
  return passContext((await words).said.counts.pass);
}

// workflow:next: the plan reminder for the prompt's `next` count, every prompt.
async function nextHook(words) {
  return nextContext((await words).said.counts.next);
}

// safety:owner-pass, in every folder: each session pass written with the text
// passText gives for the prompt's read; a harness frame or a payload with no
// session id leaves every pass.
async function ownerPassHook($, env, e, words) {
  const { said } = await words;
  if (!e.session_id || isSystemPrompt(e.prompt)) return null;
  await Promise.all(Object.keys(PASSES).map(async (pass) => {
    const path = passPath(pass, e.session_id, userDirOf(env));
    await $.fs.write(path, passText(pass, await readText($, path), said));
  }));
  return null;
}

async function addonHook($, env, e) {
  const path = addonPath(userDirOf(env), e.agent_type);
  if (!path || !(await exists($, path))) return null;
  const text = await readText($, path);
  if (text === null) {
    $.ui.log(`manager:addon: ${path} exists but cannot be read; fix its permissions or remove it`);
    return null;
  }
  return addonContext(text, e.agent_type, path);
}

async function spawnGuardHook($, env, e, cwd) {
  const warning = spawnGuardWarning(await configOf($, env, cwd), e.subagent_type, e.model, await sessionModel($));
  if (warning) $.ui.log(warning);
  return warning;
}

async function resolverHook($, env, e, cwd) {
  const config = await configOf($, env, cwd);
  const model = resolverModel(config, e.subagentType, e.parentModel, e.model);
  if (!model) return null;
  if (env.MANAGER_DEBUG === '1') {
    const at = new Date(await now($));
    const line = `${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())} class=${crewClass(e.subagentType)} mode=${isAdvise(config) ? 'advise' : 'rewrite'} model=${model} session=${e.parentModel || '?'}\n`;
    const path = `${env.TMPDIR}/claude-manager-resolver.log`;
    await quiet($.fs.write(path, `${(await readText($, path)) ?? ''}${line}`));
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
// else the event passed on with the notices as one entry and one owner line.
async function guardChain($, e, next, event, guards, facts) {
  const env = await envOf($);
  if (env.HOOK_DISABLE === '1') return next(e);
  const chain = await runChain(ioOf($, env, await sessionId($, e)), env, guards, await facts(env));
  await logFires($, env, event === 'tool.call' ? 'PreToolUse' : event, e, chain.fires);
  if (chain.error) throw chain.error;
  if (chain.deny) return { deny: chain.deny };
  if (!chain.notice) return next(e);
  $.ui.log(chain.notice);
  const result = await next(e);
  return event === 'tool.call' ? { ...result, context: [chain.notice, ...(result?.context ?? [])] } : withContext(result, [chain.notice]);
}

// A file guard's facts. `tool.call` carries the input flat beside `tool`,
// `tool_use_id` and `agentId`, and no folder: the cwd is the session's. An
// Edit or Write is gated by the file's repo, a Read or Grep by the cwd's.
// `file` is where the file really is, `typed` the path as the input spells it.
async function fileFacts($, e) {
  const input = Object.fromEntries(Object.entries(e).filter(([key]) => !NOT_INPUT.has(key)));
  const cwd = await $.session.cwd();
  const file = await physicalPath($, filePathOf({ tool_input: input, cwd }));
  const dir = file ? dirOf(file) : cwd;
  return { tool: e.tool, input, cwd, file, typed: filePathOf({ tool_input: input, cwd }), dir, gateDir: e.tool === 'Read' || e.tool === 'Grep' ? cwd : dir };
}

// The gh journal of the folder's repo root (journalFor), under the machine folder.
const journalAt = ($, env, cwd) => journalFor((dir) => gitTop($, dir), cwd, userDirOf(env));

// The owner prompt's turn start: the time and the length of the journal of its
// cwd's root, for the Stop to read the turn's lines past. A harness frame (a
// hand-back, a task notification) opens no turn, so it moves nothing.
async function turnJournalHook($, env, e) {
  if (!e.cwd || isSystemPrompt(e.prompt)) return null;
  const journal = await journalAt($, env, e.cwd);
  await storeSet($, e.session_id, 'turn-journal', { ms: await now($), bytes: await journalSize(ioOf($, env), journal) });
  return null;
}

// The facts of a Bash call that already ran (callSince): its gh journal lines,
// start time, the roots it began and ended in, and the session's id; no
// command text. A failed read skips the after-call checks, said in one owner line.
const postBashFacts = ($, e) => async (env) => {
  const io = ioOf($, env);
  const call = await callSince(io, env, e.tool_use_id).catch((err) => {
    $.ui.log(`workkit: the after-call checks were skipped for this Bash call, since its mark could not be read: ${err?.message ?? err}`);
    return { lines: [], since: null, began: null };
  });
  const roots = call.since === null ? [] : await callRoots(io, call.began, e.cwd);
  return { cwd: e.cwd ?? '', lines: call.lines, since: call.since, roots, session: (await sessionId($, e)) || null };
};

// A subagent's Bash call that left a background task: the task recorded under
// the agent. tool.call carries no session id, so the store is the engine's
// session's (sessionId), the one the stop events name.
async function backgroundRecordHook($, e, answer) {
  const id = answer?.result?.backgroundTaskId;
  if (!e.agentId || !id) return null;
  const env = await envOf($);
  if (env.HOOK_DISABLE === '1' || !(await folderOpted(ioOf($, env), await sessionCwd($)))) return null;
  return backgroundRecordGather(ioOf($, env, await sessionId($, e)), e.agentId, id);
}

export function register(on) {
  on('classic.PostToolUse', { tool_name: ['Edit', 'Write'] }, async ($, e, next) => {
    const env = await envOf($);
    if (env.HOOK_DISABLE === '1') return next(e);
    const file = await physicalPath($, filePathOf(e));
    const opted = await folderOpted(ioOf($, env), file ? dirOf(file) : e.cwd);
    const checked = opted
      ? await writeChecks(ioOf($, env, e.session_id), env, { file, cwd: e.cwd || (await sessionCwd($)) })
      : { fires: WRITE_CHECKS.map((hook) => [hook, 'stood-down']), block: null, contexts: [] };
    await logFires($, env, 'PostToolUse', e, checked.fires);
    if (checked.block) return withBlocks(e, next, [checked.block.text]);
    return withContext(await next(e), checked.contexts.map((said) => said.text));
  }).catch(($, e, next) => (next.called
    ? next(e)
    : { block: 'workkit: the PostToolUse guards failed before they could judge this write; check the file by hand.' }));

  on('classic.SessionStart', async ($, e, next) => {
    const env = await envOf($);
    if (env.HOOK_DISABLE === '1') return next(e);
    await sessionPathHook($).catch((err) => $.ui.log(`workkit: the git shim is not on this session's PATH, so safety:tree-guard is off: ${err?.message ?? err}`));
    const opted = await folderOpted(ioOf($, env), e.cwd);
    const batchAt = await caught($, HOOK.batch, batchRoot(ioOf($, env)));
    // The reload stamp is taken only where the session loads its surfaces.
    const stamps = e.source === 'startup' || e.source === 'resume';
    const fires = [[HOOK.stateCheck, verdictOf(HOOK.stateCheck, opted)], [HOOK.standards, 'run']];
    if (stamps) fires.push([HOOK.reloadGuard, 'run']);
    fires.push([HOOK.session, verdictOf(HOOK.session, opted)], [HOOK.batch, verdictOf(HOOK.batch, Boolean(batchAt))]);
    const contexts = await Promise.all([
      opted ? engineLine($) : null,
      opted ? caught($, HOOK.stateCheck, stateCheckHook($, env, e)) : null,
      caught($, HOOK.standards, standardsGather(ioOf($, env), env, e)),
      stamps ? caught($, HOOK.reloadGuard, reloadStampHook($, env, e)) : null,
      opted ? caught($, HOOK.session, sessionGather(ioOf($, env), env, e)) : null,
      batchAt ? caught($, HOOK.batch, batchStartGather(ioLoud($, env), env, e.session_id, batchAt)) : null,
    ]);
    await logFires($, env, 'SessionStart', e, fires);
    return withContext(await next(e), contexts.filter(Boolean));
  }).catch(passOn);

  on('classic.UserPromptSubmit', async ($, e, next) => {
    const env = await envOf($);
    if (env.HOOK_DISABLE === '1') return next(e);
    const opted = await folderOpted(ioOf($, env), e.cwd);
    const batchAt = await caught($, HOOK.batch, batchRoot(ioOf($, env)));
    const words = promptWords($, e, opted);
    const fires = [HOOK.profile, HOOK.reloadGuard, HOOK.checkpoint, HOOK.feature, HOOK.pass, HOOK.next].map((hook) => [hook, verdictOf(hook, opted)]);
    const contexts = await Promise.all([
      opted ? caught($, HOOK.profile, profileHook($, env, e)) : null,
      caught($, HOOK.reloadGuard, reloadPromptHook($, env, e)),
      opted ? caught($, HOOK.checkpoint, checkpointHook($, e, words)) : null,
      opted ? caught($, HOOK.feature, featureHook($, e, words)) : null,
      opted ? caught($, HOOK.pass, passHook(words)) : null,
      opted ? caught($, HOOK.next, nextHook(words)) : null,
      caught($, HOOK.ownerPass, ownerPassHook($, env, e, words)),
      caught($, HOOK.changeTracker, turnJournalHook($, env, e)),
      batchAt ? caught($, HOOK.batch, batchPromptGather(ioLoud($, env), env, e.session_id, batchAt)) : null,
    ]);
    // safety:owner-pass's verdict is the read's outcome: none, bare, read or unanswered.
    fires.push([HOOK.ownerPass, (await words).verdict], [HOOK.batch, verdictOf(HOOK.batch, Boolean(batchAt))]);
    await logFires($, env, 'UserPromptSubmit', e, fires);
    return withContext(await next(e), contexts.filter(Boolean));
  }).catch(passOn);

  on('classic.SubagentStart', { agent_type: /^workkit:/ }, async ($, e, next) => {
    const env = await envOf($);
    if (env.HOOK_DISABLE === '1') return next(e);
    const opted = await folderOpted(ioOf($, env), e.cwd);
    const context = opted ? await caught($, HOOK.addon, addonHook($, env, e)) : null;
    await logFires($, env, 'SubagentStart', e, [[HOOK.addon, verdictOf(HOOK.addon, opted)]]);
    return withContext(await next(e), context ? [context] : []);
  }).catch(passOn);

  on('classic.PreToolUse', { tool: ['Task', 'Agent'] }, async ($, e, next) => {
    const env = await envOf($);
    if (env.HOOK_DISABLE === '1') return next(e);
    const cwd = await sessionCwd($);
    const opted = await folderOpted(ioOf($, env), cwd);
    const warning = opted ? await caught($, HOOK.spawnGuard, spawnGuardHook($, env, e, cwd)) : null;
    await logFires($, env, 'PreToolUse', e, [[HOOK.spawnGuard, verdictOf(HOOK.spawnGuard, opted)]]);
    return withContext(await next(e), warning ? [warning] : []);
  }).catch(passOn);

  // tool.call carries no cwd: the folder is the session's, or the subagent's in a
  // subagent. The call's mark is left first, for the PostToolUse to read past.
  // The capture path match is the one read of the command's text. The record
  // runs after the call, caught, so the .catch never runs the call twice.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const answer = await guardChain($, e, next, 'tool.call', BASH_GUARDS, async (env) => {
      const cwd = await $.session.cwd();
      await markCall(ioLoud($, env), env, e.tool_use_id, cwd).catch((err) => $.ui.log(`workkit: the after-call checks will be skipped for this Bash call, since its mark could not be written: ${err?.message ?? err}`));
      return { cwd, background: e.run_in_background === true, agent: e.agentId ?? null, namesCapture: String(e.command ?? '').includes(CAPTURE_PATH) };
    });
    await caught($, HOOK.backgroundGuard, backgroundRecordHook($, e, answer));
    return answer;
  }).catch(failClosed);

  on('tool.call', { tool: ['Edit', 'Write'] }, ($, e, next) => guardChain($, e, next, 'tool.call', FILE_GUARDS, () => fileFacts($, e))).catch(failClosed);

  on('tool.call', { tool: ['Read', 'Grep'] }, ($, e, next) => guardChain($, e, next, 'tool.call', READ_GUARDS, () => fileFacts($, e))).catch(failClosed);

  // Never a block: a hook here acts after the command ran. A failed call fires
  // PostToolUseFailure instead, though a gh write before the failure may have landed.
  on('classic.PostToolUse', { tool_name: 'Bash' }, ($, e, next) => guardChain($, e, next, 'PostToolUse', POST_BASH_GUARDS,
    postBashFacts($, e))).catch(passOn);

  on('classic.PostToolUseFailure', { tool_name: 'Bash' }, ($, e, next) => guardChain($, e, next, 'PostToolUseFailure', POST_BASH_GUARDS,
    postBashFacts($, e))).catch(passOn);

  on('agent.spawn', async ($, e, next) => {
    const env = await envOf($);
    if (env.HOOK_DISABLE === '1') return next(e);
    const cwd = await sessionCwd($);
    const opted = await folderOpted(ioOf($, env), cwd);
    await logFires($, env, 'agent.spawn', e, [[HOOK.resolver, verdictOf(HOOK.resolver, opted)]]);
    // A resumed run or a fork keeps the model it has.
    if (!opted || e.resume || e.fork) return next(e);
    const decision = await caught($, HOOK.resolver, resolverHook($, env, e, cwd));
    if (!decision) return next(e);
    if (decision.isAdvise) return { deny: resolverAdvice(e.subagentType, decision.model) };
    return next({ ...e, model: decision.model });
  }).catch(($, e, next) => (next.called
    ? next(e)
    : { deny: 'manager:resolver failed before this spawn started; re-issue the Agent call.' }));

  // close-guard's warning reaches the owner alone, since a Stop context would
  // continue the turn; the change tracker's nag, background-guard's line and
  // workflow:batch's are blocks, continuing it on purpose.
  on('classic.Stop', async ($, e, next) => {
    const env = await envOf($);
    if (env.HOOK_DISABLE === '1') return next(e);
    const io = ioOf($, env, e.session_id);
    const opted = await folderOpted(io, e.cwd);
    if (opted) await caught($, HOOK.closeGuard, closeGuardGather(io, env, e));
    const turn = opted ? await storeGet($, e.session_id, 'turn-journal') : undefined;
    const nag = opted ? await caught($, HOOK.changeTracker, changeTrackerGather(io, env, e, turn)) : null;
    const left = opted ? await caught($, HOOK.backgroundGuard, backgroundLeftGather(io, e)) : null;
    const batchAt = await caught($, HOOK.batch, batchRoot(io));
    const unlined = batchAt ? await caught($, HOOK.batch, batchStopGather(io, e, batchAt)) : null;
    const fires = [HOOK.closeGuard, HOOK.changeTracker, HOOK.backgroundGuard].map((hook) => [hook, verdictOf(hook, opted)]);
    await logFires($, env, 'Stop', e, [...fires, [HOOK.batch, verdictOf(HOOK.batch, Boolean(batchAt))]]);
    return withBlocks(e, next, [nag?.block, left?.block, unlined?.block].filter(Boolean));
  }).catch(passOn);

  // Every subagent's stop, not only the crew's: sent back once while a task
  // recorded under it still runs.
  on('classic.SubagentStop', async ($, e, next) => {
    const env = await envOf($);
    if (env.HOOK_DISABLE === '1') return next(e);
    const opted = await folderOpted(ioOf($, env), e.cwd);
    const held = opted ? await caught($, HOOK.backgroundGuard, backgroundStopGather(ioOf($, env, e.session_id), e)) : null;
    await logFires($, env, 'SubagentStop', e, [[HOOK.backgroundGuard, verdictOf(HOOK.backgroundGuard, opted)]]);
    return withBlocks(e, next, held ? [held.block] : []);
  }).catch(passOn);

  // The store's keys dropped; workflow:batch ends the session's marker.
  on('session.end', async ($, e, next) => {
    const env = await envOf($);
    if (env.HOOK_DISABLE === '1') return next(e);
    await caught($, 'session.end', dropSessionKeys($, e.sessionId));
    const batchAt = await caught($, HOOK.batch, batchRoot(ioOf($, env)));
    if (batchAt) await caught($, HOOK.batch, batchEndGather(ioLoud($, env), env, e.sessionId));
    await logFires($, env, 'session.end', e, [[HOOK.batch, verdictOf(HOOK.batch, Boolean(batchAt))]]);
    return next(e);
  });
}
