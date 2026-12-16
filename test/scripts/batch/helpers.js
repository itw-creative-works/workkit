// The shared world of the `workkit batch` suites beside this one: two opted-in
// repos on a scratch home's roster, `app` (origin acme/app) and `lib` (origin
// acme/lib), each with one work folder WORK (.workkit/state/<WORK>/, its session.md
// seeded), a repo that has not opted in, `plain` (origin acme/plain, no
// .workkit/ at all), and a stateful fake GitHub on PATH, so each verb runs whole
// through workflow/workkit.js, the hook's program workflow/batch/feed.js runs
// whole too, and nothing reaches GitHub.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  WORKKIT_DIR: W, mkTmp, seeded, run: runProgram, start, SPAWN_TIMEOUT,
} = require('../../lib/harness');
const {
  NODE_DIR, SYSTEM_PATH, gitPath, homeEnv, joinPath, spawnSync,
} = require('../../lib/platform');
const { mkOriginRepo } = require('../../lib/git-repo');
const { mkGhWorld } = require('../../lib/gh-world');
const { planLockPath } = require('../../../workflow/batch/lib');

const CLI = path.join(__dirname, '..', '..', '..', 'workflow', 'workkit.js');
const FEED = path.join(__dirname, '..', '..', '..', 'workflow', 'batch', 'feed.js');
const LOCK_LIB = path.join(__dirname, '..', '..', '..', 'workflow', 'lib', 'lock.js');

// A node that takes the lock folder its argument names, says `held` once it has it,
// and keeps it until its stdin ends; `not taken` when the lock was not free.
const HOLDER = `const { takeLock, dropLock } = require(${JSON.stringify(LOCK_LIB)});
const lock = process.argv[1];
takeLock(lock).then((taken) => {
  process.stdout.write(taken ? 'held\\n' : 'not taken\\n');
  if (!taken) return;
  process.stdin.on('end', () => dropLock(lock));
  process.stdin.resume();
});`;
const APP = 'acme/app';
const LIB = 'acme/lib';
const PLAIN = 'acme/plain';
const SESSION = 'sess1';
const WORK = 'harness';

/** A repo's work folder WORK under `root`. */
const workDir = (root) => path.join(root, W, 'state', WORK);

/**
 * The plan lock `lock` held by a node of its own under `env`, from `cwd`, until its `release()`, so any run under the
 * same machine folder finds it taken; `t` the case's context, whose waitFor waits.
 */
const holdPlanLock = async (t, lock, env, cwd) => {
  const holder = start(process.execPath, ['-e', HOLDER, lock], { cwd, env, stdin: 'open' });
  let ended = false;
  holder.done.then(() => { ended = true; });
  await t.waitFor(() => assert.ok(ended || /held|not taken/.test(holder.stdout()), `the holder answered, got: ${holder.output()}`), { timeout: SPAWN_TIMEOUT });
  if (!holder.stdout().includes('held')) throw new Error(`the holder did not take the plan lock: ${holder.output()}`);
  return { release: () => { holder.child.stdin.end(); return holder.done; } };
};

const LOCK_HEAD = 'the plan lock at ';

/**
 * The lock the lock line in `text` names, a said line (`batch: ` first) or a note alike, the line ending
 * ` was not free; <undone>`; null when it holds no such line.
 */
const lockNamed = (text, undone = 'nothing was written') => {
  const tail = ` was not free; ${undone}`;
  const line = text.split('\n').map((l) => l.trimEnd().replace(/^batch: /, '')).find((l) => l.startsWith(LOCK_HEAD) && l.endsWith(tail));
  return line ? line.slice(LOCK_HEAD.length, line.length - tail.length) : null;
};

const seed = seeded((dir) => {
  for (const [name, slug] of [['app', APP], ['lib', LIB]]) {
    const repo = path.join(dir, name);
    fs.mkdirSync(path.join(repo, W), { recursive: true });
    mkOriginRepo(repo, `https://github.com/${slug}.git`);
    fs.writeFileSync(path.join(repo, W, 'settings.json'), `${JSON.stringify({ enabled: true }, null, 2)}\n`);
    fs.mkdirSync(workDir(repo), { recursive: true });
    fs.writeFileSync(path.join(workDir(repo), 'session.md'), '# Session\n');
  }
  fs.mkdirSync(path.join(dir, 'plain'));
  mkOriginRepo(path.join(dir, 'plain'), `https://github.com/${PLAIN}.git`);
  fs.mkdirSync(path.join(dir, 'home', '.workkit'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'tmp'));
});

/** `plan` with each batch's id left out, so a case compares names, statuses and issues; the cases about ids read `ids`. */
const bare = (plan) => ({ ...plan, batches: plan.batches.map((b) => Object.fromEntries(Object.entries(b).filter(([key]) => key !== 'id'))) });

/** Each batch's id in `plan`, in order. */
const idsOf = (plan) => plan.batches.map((b) => b.id);

/** A plan's file text: a string as given, else its JSON. */
const textOf = (plan) => (typeof plan === 'string' ? plan : `${JSON.stringify(plan, null, 2)}\n`);

/** A plan entry: one issue of `repo`. */
const issue = (number, repo = APP) => ({ repo, number });

/** A plan batch named `name` at `status` (`waiting`, `building` or `complete`). */
const batchOf = (name, status, ...issues) => ({ name, status, issues });

/**
 * A copied world: GitHub holding `issues` (`{ [slug]: fixtures }`, each label list as names), the slugs in
 * `unreadable` failing every issue read, each repo's plan file in its work folder WORK written from `plans` (`{ app, lib }`,
 * absent: no file; a string is the file's text as given), `app` and `lib` enabled on the machine's roster, `settings` the
 * keys `app`'s .workkit/settings.json holds beside its opt-in, and every issues read waiting `viewWaitMs`.
 * @returns {object} `run(args, { cwd, session, env })` runs `workkit batch <args>`, `env` laid over the world's, from a
 *   repo's folder (`app` by default), a session holding the folder `hold` gave it, else its cwd repo's work folder; `startRun` without
 *   waiting, `show(opts)` is a run of `show` asserted to exit 0; `feed(request)` runs the hook's program from `app` (a string request as given, else its JSON), `startFeed` without waiting; `closeIssue(number)` closes that issue of `app` on GitHub, `relabel(number, { add, remove })` changes its labels;
 *   `plan(name)` (each id left out), `ids(name)`, `planText(name)` read a plan back, `writePlan(plan, name)` writes one, `planFile(name)` its path;
 *   `hold(name, session)` writes that session's work marker holding repo `name`'s work folder, `folderOf(name)` that folder as a feed request names it; `listFile(session)`
 *   the file of that session's list, the terminal's for none; `holdLock(t)` is holdPlanLock under its env, `lockLeft()` whether the plan lock's folder is on disk
 */
const mkBatchWorld = ({
  issues = {}, unreadable = [], plans = {}, settings = null, viewWaitMs = 0,
} = {}) => {
  const dir = mkTmp('wk-batch-');
  seed(dir);
  const roots = Object.fromEntries(['app', 'lib', 'plain'].map((name) => [name, fs.realpathSync(path.join(dir, name))]));
  if (settings) fs.writeFileSync(path.join(roots.app, W, 'settings.json'), `${JSON.stringify({ enabled: true, ...settings }, null, 2)}\n`);
  const home = path.join(dir, 'home');
  const workflowHome = path.join(home, '.workkit');
  fs.writeFileSync(path.join(workflowHome, '.repos.json'),
    `${JSON.stringify({ repos: Object.fromEntries(['app', 'lib'].map((name) => [gitPath(roots[name]), 'enabled'])) })}\n`);
  const planFile = (name) => path.join(workDir(roots[name]), 'batch.json');
  for (const [name, plan] of Object.entries(plans)) {
    fs.mkdirSync(path.dirname(planFile(name)), { recursive: true });
    fs.writeFileSync(planFile(name), textOf(plan));
  }
  const gh = mkGhWorld(Object.fromEntries([APP, LIB, PLAIN].map((slug) => [slug, issues[slug] || []])), { unreadable, viewWaitMs });
  // Native paths: the command is a node, which reads a shell's /d/a/x as D:\d\a\x.
  const env = homeEnv(home, {
    PATH: joinPath(gh.binDir, SYSTEM_PATH, NODE_DIR),
    TMPDIR: path.join(dir, 'tmp'),
    WORKKIT_USER_DIR: workflowHome,
    WORKKIT_CLAUDE_HOME: path.join(home, '.claude'),
  });
  const markerFile = (session) => path.join(workflowHome, 'markers', 'claude-work', session);
  const hold = (name, session = SESSION) => {
    fs.mkdirSync(path.dirname(markerFile(session)), { recursive: true });
    fs.writeFileSync(markerFile(session), `${JSON.stringify({ folder: gitPath(workDir(roots[name])), held: true })}\n`);
  };
  // A session's run holds a work folder: the one hold() gave it, else the folder of the repo it runs in.
  const verbOpts = (cwd, session, extra = {}) => {
    if (session && !fs.existsSync(markerFile(session))) hold(cwd, session);
    return { cwd: roots[cwd], env: { ...env, ...(session ? { CLAUDE_CODE_SESSION_ID: session } : {}), ...extra }, input: '' };
  };
  const answer = (res) => ({ code: res.status, out: res.stdout || '', err: res.stderr || '' });
  const run = (args, { cwd = 'app', session = null, env: extra = {} } = {}) => answer(runProgram(process.execPath, [CLI, 'batch', ...args], verbOpts(cwd, session, extra)));
  const startRun = (args, { cwd = 'app', session = null } = {}) => start(process.execPath, [CLI, 'batch', ...args], verbOpts(cwd, session));
  const requestArg = (request) => (typeof request === 'string' ? request : JSON.stringify(request));
  const feed = (request) => answer(runProgram(process.execPath, [FEED, requestArg(request)], verbOpts('app', null)));
  const startFeed = (request) => start(process.execPath, [FEED, requestArg(request)], verbOpts('app', null));
  const planText = (name = 'app') => (fs.existsSync(planFile(name)) ? fs.readFileSync(planFile(name), 'utf8') : '');
  // An absent or empty file is the empty plan, as the Contract reads it.
  const filePlan = (name) => {
    const text = planText(name);
    return text.trim() === '' ? { batches: [] } : JSON.parse(text);
  };
  const plan = (name = 'app') => bare(filePlan(name));
  const ids = (name = 'app') => idsOf(filePlan(name));
  const show = (opts) => {
    const res = run(['show'], opts);
    assert.strictEqual(res.code, 0, `show exits 0, stdout: ${res.out.trim()}, stderr: ${res.err.trim()}`);
    return res;
  };
  const listFile = (session = null) => path.join(workflowHome, 'markers', 'claude-batch-list', session ?? 'terminal');
  const lock = planLockPath(workflowHome);
  const holdLock = (t) => holdPlanLock(t, lock, env, roots.app);
  const lockLeft = () => fs.existsSync(lock);
  const writePlan = (plan, name = 'app') => fs.writeFileSync(planFile(name), textOf(plan));
  const ghWrite = (verb, number, ...flags) => {
    const res = spawnSync('gh', ['issue', verb, String(number), '--repo', APP, ...flags], { cwd: roots.app, env, encoding: 'utf8' });
    assert.strictEqual(res.status, 0, `gh issue ${verb} ${number}: ${res.stderr}`);
  };
  const closeIssue = (number) => ghWrite('close', number);
  const relabel = (number, { add, remove }) => ghWrite('edit', number, '--add-label', add.join(','), '--remove-label', remove.join(','));
  return {
    roots, gh, closeIssue, relabel, run, startRun, show, feed, startFeed, plan, ids, listFile, planFile, planText, writePlan, hold, holdLock, lockLeft, workflowHome, folderOf: (name) => gitPath(workDir(roots[name])),
  };
};

/** A world of `opts` whose plan `show` has just printed outside a session, so there a batch's number is its place. */
const shownWorld = (opts) => {
  const world = mkBatchWorld(opts);
  world.show();
  return world;
};

/** A uuid of version 4, as `crypto.randomUUID` makes one. */
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** `plan` as a write leaves it: each batch given a typed id, in the key order the plan file holds, so a write that changes nothing keeps its text. */
const idsOn = (plan) => ({
  batches: plan.batches.map((b, i) => ({ id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, ...b })),
});

/** The refusal, as `saysInOrder` reads it, of a batch number the session's last list lacks. */
const UNLISTED = (n) => `this session's last list has no batch ${n}; run workkit batch show and give the number it prints`;

/** The `--name` and `--description` arguments of a new batch, each word its own argument, as a shell hands them. */
const naming = (name, description) => ['--name', ...name.split(' '), '--description', ...description.split(' ')];

/** A fake GitHub issue of number `number` carrying `labels`, open unless `state` says closed. */
const ghIssue = (number, labels, state = 'open') => ({
  number, title: `Issue ${number}`, labels, state,
});

/** One journal event of `repo#number`, worked under `session`. */
const event = (number, kind, session = SESSION, repo = APP) => ({
  repo, number, kind, session,
});

/** The hook program's `events` request over `world`'s app plan. */
const eventsOf = (world, events, session = SESSION) => ({
  op: 'events', folder: world.folderOf('app'), session, events,
});

/** A run's own words for an assertion message. */
const said = (res) => `exit ${res.code}, stdout: ${res.out.trim()}, stderr: ${res.err.trim()}`;

/** Each line of a run's stdout, trimmed, the empty ones left out. */
const outLines = (res) => res.out.split('\n').map((l) => l.trim()).filter(Boolean);

/** Whether `text` says each of `lines` as a whole line, `batch: ` first, in that order. */
const saysInOrder = (text, lines) => {
  const heard = text.split('\n').map((l) => l.trim());
  let from = 0;
  for (const line of lines) {
    const at = heard.indexOf(`batch: ${line}`, from);
    if (at < 0) return false;
    from = at + 1;
  }
  return true;
};

/** A started run's answer once it ended, as `run` answers: `{ code, out, err }`. */
const endedRun = async (started) => {
  const { status } = await started.done;
  return { code: status, out: started.stdout(), err: started.stderr() };
};

/** The ``**[<work> • Batch N/M • <name> • `<status>`]**`` line a run printed, trimmed, or null for none. */
const planLine = (res) => res.out.split('\n').map((l) => l.trim()).find((l) => /^\*\*\[[a-z0-9-]+ • Batch \d+\/\d+ • [^\]•]+ • `[a-z]+`\]\*\*$/.test(l)) ?? null;

/** The printed line of batch `n` in `show`'s output: the line whose first word's digits are n. */
const batchLine = (out, n) => out.split('\n').find((l) => l.trim().split(/\s+/)[0].replace(/\D/g, '') === String(n)) || '';

/** The catch-up's words for a listed issue GitHub could not read, up to its remedy's issue argument. */
const UNREAD_WORDS = (short) => `GitHub could not be read for ${short}; its batch stays as it is. If the issue is gone: workkit batch remove `;

/** The catch-up's words for two or more listed issues of one plan GitHub could not read, each `short` in plan order. */
const UNREAD_LIST = (shorts) => `GitHub could not be read for ${shorts.length} planned issues (${shorts.join(', ')}), so their batches stay as they are. If one is gone: workkit batch remove <owner/name>#<n>`;

/** The catch-up's said line for a listed issue GitHub could not read, up to its remedy's issue argument. */
const UNREAD = (short) => `batch: ${UNREAD_WORDS(short)}`;

/** `add`'s refusal of an issue it adds and GitHub could not read. */
const UNREAD_ADD = (short) => `GitHub could not be read for ${short}`;

/** The `workkit batch` arguments of the remedy the unread line for `short` names, or null when no such line was said. */
const remedyOf = (text, short) => {
  const line = text.split('\n').find((l) => l.includes(UNREAD(short)));
  if (!line) return null;
  return ['remove', line.slice(line.indexOf(UNREAD(short)) + UNREAD(short).length).trim().split(/\s+/)[0]];
};

module.exports = {
  mkBatchWorld, shownWorld, lockNamed, ghIssue, issue, batchOf, UNLISTED, UUID_V4, idsOn, event, eventsOf, naming, said, saysInOrder, outLines, endedRun, batchLine, planLine, UNREAD, UNREAD_WORDS, UNREAD_LIST, UNREAD_ADD, remedyOf, APP, LIB, PLAIN, SESSION, WORK,
};
