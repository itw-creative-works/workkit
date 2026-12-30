#!/usr/bin/env node
/* eslint-disable no-console */
// workflow/script-shell.js: npm's script shell, the part in Node, started by
// script-shell.sh: a `test` event with npm's `-c <script>`, `--git-hooks`
// after an install-time script, `--is-deploy -c <script>`, whether an `npx` event is the repo's deploy, and
// `--deploy -c <script>`, a session's deploy or release event or such an npx event, which
// workflow/deploy-event.js judges, loaded for it alone. Its detached bodies
// are this file again, `--suite-body <root> -c <script>` and `--test-body <root> <pkg> -c <script>`.

// The floor before every event but `--is-deploy`, ahead of every other require, in syntax an older Node reads.
// npm's shell serves every repo, so below it a test still runs plain and unrecorded and the hooks are left; a deploy
// event the judge rules on (deployJudges, isDeployEvent) does not run there, and any other runs plain. The line shows
// only where the kit is.

/**
 * Whether a Node below the floor refuses this deploy event: the deploy check rules for its repo (judgedAt over
 * deployJudges) and the judge rules on the event (isDeployEvent). A Node that cannot load those rules cannot tell, so it refuses.
 * @param {string} root the repo root
 * @param {string} [script] the text npm handed the shell
 * @returns {Promise<boolean>}
 */
async function refusedBelow(root, script) {
  const { readOrNull } = require('./lib/read');
  let rules;
  try {
    // import(), never require(): a require() of an ES module throws ERR_REQUIRE_ESM on a Node below 20.19 or 22.12.
    rules = await Promise.all([import('../hooks/mods/gate.js'), import('../hooks/mods/deploy-command.js')]);
  } catch {
    return true;
  }
  const [gate, command] = rules;
  return gate.judgedAt(gate.deployJudges, process.env, root, readOrNull)
    && command.isDeployEvent(readOrNull(`${root}/package.json`), process.env.npm_lifecycle_event, script);
}

/**
 * The run on a Node below the floor: a deploy event the judge rules on refused with the floor line, else the script
 * run plain, its code the answer, and the floor line where the kit is.
 * @param {string} below the floor's line
 * @returns {Promise<number>} the exit code
 */
async function belowFloor(below) {
  const fs = require('fs');
  const { repoRoot, dropRepoVars } = require('./lib/git');
  const argv = process.argv.slice(2);
  const hooks = argv[0] === '--git-hooks';
  const deploys = argv[0] === '--deploy';
  // A test event's, as main drops them.
  if (!hooks && !deploys) dropRepoVars();
  const root = repoRoot(process.cwd());
  if (deploys && root !== null && await refusedBelow(root, argv[2])) {
    fs.writeSync(2, `${below}, so this deploy cannot be judged and does not run\n`);
    return 1;
  }
  let code = 1;
  if (!hooks) {
    const { spawnSync } = require('./lib/run');
    const { codeOf } = require('./lib/detach');
    code = codeOf(spawnSync('sh', deploys ? argv.slice(1) : argv, { stdio: 'inherit', windowsHide: true }));
  }
  const kit = root !== null && fs.existsSync(`${root}/.workkit/settings.json`);
  if (kit && !deploys) fs.writeSync(2, `${hooks ? below : `${below.replace(/^workkit/, 'npm test')}, so this run is not recorded`}\n`);
  return code;
}

/**
 * Whether an `npx` event is the repo's deploy (isDeployEvent), which script-shell.sh asks before it hands one to `--deploy`.
 * A Node that cannot load the rule cannot compare the call, so it is none and runs plain.
 * @param {string} [script] the text npm handed the shell
 * @returns {Promise<boolean>}
 */
async function isDeployCall(script) {
  const { repoRoot } = require('./lib/git');
  const { readOrNull } = require('./lib/read');
  const root = repoRoot(process.cwd());
  if (root === null) return false;
  let command;
  try {
    command = await import('../hooks/mods/deploy-command.js');
  } catch {
    return false;
  }
  return command.isDeployEvent(readOrNull(`${root}/package.json`), process.env.npm_lifecycle_event, script);
}

/**
 * Ends the process with <answer>'s code, or 1 with one line where it throws: a Node below the floor may be one whose
 * unhandled rejection only warns and exits 0.
 * @param {Promise<number>} answer
 */
function endWith(answer) {
  answer.then((code) => process.exit(code), (err) => {
    require('fs').writeSync(2, `script-shell: ${err?.stack ?? err}\n`);
    process.exit(1);
  });
}

// Every npx call of a session in an opted-in repo asks this, so it is answered ahead of the floor check and of everything
// the rest of this file loads: 0 for the repo's deploy, else 1, nothing printed.
if (require.main === module && process.argv[2] === '--is-deploy') {
  endWith(isDeployCall(process.argv[4]).then((is) => (is ? 0 : 1)));
  return;
}

if (require.main === module) {
  const floor = require('./lib/floor');
  const below = floor.floorLine(process.version, floor.floorOf());
  if (below) {
    // The rest of this file loads ES modules this Node cannot require(), so the module stops here while the run goes on.
    endWith(belowFloor(below));
    return;
  }
}

const GIT_HOOKS = '--git-hooks';

/**
 * After an install-time script, which may set core.hooksPath itself (husky's
 * prepare): in a repo that opted in, the kit's hooks put back through the
 * heal's own step, its one line on stderr, flush left. Hooks that are a kit's
 * already are left, with no line, before anything heavy loads.
 * @returns {number} 1 when the step flagged the repo, else 0
 */
const hooksBack = () => {
  const { repoRoot } = require('./lib/git');
  const root = repoRoot(process.cwd());
  if (root === null) return 0;
  const { gitHooksInstalled } = require('./lib/participation');
  if (gitHooksInstalled(root) !== null) return 0;
  const { readOrNull } = require('./lib/read');
  const { settingsOptedIn } = require('../hooks/mods/gate.js');
  const { repoSettingsFile } = require('../hooks/mods/settings.js');
  if (!settingsOptedIn(readOrNull(repoSettingsFile(root)))) return 0;
  process.env.WORKKIT_LOG_STDERR = '1';
  process.env.WORKKIT_LOG_INDENT = '';
  const { newRun } = require('./standards');
  const { ensureGitHooks } = require('./standards/githooks');
  const heal = { ...newRun(), root };
  ensureGitHooks(heal);
  return heal.needsAttention ? 1 : 0;
};

// Every install-time script of an opted-in repo starts this, so it ends here,
// ahead of a test run's requires. Each write it makes is sync, so exit loses none.
if (require.main === module && process.argv[2] === GIT_HOOKS) {
  let code;
  try {
    code = hooksBack();
  } catch (err) {
    code = require('./lib/platform').unreadPathStop(err);
  }
  process.exit(code);
}

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('./lib/run');
const {
  repoRoot, gitIn, statusEntries, dropRepoVars,
} = require('./lib/git');
const { nativePath, unreadPathStop } = require('./lib/platform');
const { run } = require('./lib/runs');
const { bodyEnd, endTraps } = require('./lib/body');
const { readJsonOrNull } = require('./lib/read');
const { startFailed, isSupervised } = require('./lib/detach');
const { samePath, runHere } = require('./lib/attach');
const { runPaths, removeSlot, LogsDirError } = require('./lib/run-paths');
const { launchSaved, markStart, clearLeftSlots } = require('./lib/saved-runs');
const { ROOT_PACKAGE } = require('./lib/expand-workspaces');
const { treeId, diskTree, codeId } = require('./lib/tree-hash');
const { relIn } = require('./lib/tree-copy');
const { writeSuiteRecord, writePkgRecord } = require('./lib/records');
const { narrowedTo, startOf, filtered } = require('./lib/narrowed');
const {
  dropHanded, inRootRun, answered, watched, takeBack, goOn,
} = require('./lib/again');
const { watchCode, lookInterval } = require('./lib/code-watch');
const { keepRunTime } = require('./lib/run-times');
const { giveBack } = require('./cloud/starts');
const { stay } = require('./cloud/stay');
const { typedWay, planOf, isTimed } = require('./cloud/where');
const { lockTimeout } = require('./lib/lock');
const { suiteHold } = require('./lib/hold');
const { sayAs } = require('./lib/say');
const { optedIn } = require('./lib/settings');
const { sh, plain, shUnstarted } = require('./lib/npm-script');
const { isChangelog, linterPath } = require('../hooks/mods/changelog-guard.js');
const { lintText } = require('../hooks/mods/commit-gate.js');

const KIT = path.join(__dirname, '..');
const SUITE_BODY = '--suite-body';
const TEST_BODY = '--test-body';
const DEPLOY = '--deploy';

// The words a recorded run's lines use, the whole root suite's or a package run's.
const WORDS = {
  suite: {
    what: 'suite',
    record: 'record',
    changed: 'the tree changed during the run, so no record was written; run npm test again',
    edited: 'held another text for a while during the run, so no record was written; run npm test again',
    ci: 'CI is set, so no record was written; run npm test again without CI',
  },
  run: {
    what: 'run',
    record: 'package record',
    changed: 'the tree changed during it, so no record was written; run it again',
    edited: 'held another text for a while during it, so no record was written; run it again',
    ci: 'CI is set, so no record was written; run it again without CI',
  },
};

const WHO = 'script-shell';
const say = sayAs(WHO);

/**
 * `work(stop)` with a shell's traps, for a run under a supervisor: a HUP, INT or
 * TERM ends nothing at once and aborts `stop`, and once the work has ended the
 * call answers the first signal's code (129, 130, 143).
 */
const trapped = async (work) => {
  const traps = endTraps();
  const rc = await work(traps.stop);
  return traps.code() ?? rc;
};

/**
 * The repo root and the package npm is running, as a folder relative to the
 * root (`.` the root itself), or null for a run outside a git repo, with no
 * package file, or of a package outside the root. npm may hand a native Windows
 * path, so either separator ends the folder.
 */
const packageOf = (env, cwd) => {
  const root = repoRoot(cwd);
  const file = env.npm_package_json || '';
  const cut = file.search(/[/\\][^/\\]*$/);
  if (root === null || cut <= 0) return null;
  let dir;
  let realRoot;
  try {
    dir = fs.realpathSync(file.slice(0, cut));
    realRoot = fs.realpathSync(root);
  } catch {
    return null;
  }
  if (samePath(dir, realRoot)) return { root, rel: '.' };
  const rel = relIn(realRoot, dir);
  return rel === null ? null : { root, rel };
};

/**
 * The code of a run as it stands now: `before`, the tree id of <pkg>, the whole tree for '' or '.'; and for one that is to go to
 * cloud sessions `sent`, the whole tree it sends, the id read from it, so no edit comes between the two. Null for what cannot be taken.
 */
const codeNow = (root, pkg, isToGo = false) => {
  try {
    const sent = isToGo ? diskTree(root) : null;
    const before = sent === null ? treeId(root, pkg) : codeId(root, pkg, sent);
    return { sent: before && sent, before };
  } catch (err) {
    console.error(err.message);
    return { sent: null, before: null };
  }
};

/** The test script in the package.json of <pkg> as it stands now; undefined for none that can be read. */
const testScript = (root, pkg) => readJsonOrNull(path.join(root, pkg, 'package.json'))?.scripts?.test;

/**
 * A test run recorded: hash, run, hash, record, the whole root suite when <pkg> is '', which goes on from the runs
 * before it on the same code (goOn), its recorded time theirs too. Hashed before and after on <pkg>'s own id and its
 * files watched in between (watchCode), so an edit made while it runs is never proved, one put back neither; a failed
 * first hash is its own answer, never asked twice. A `stop` aborted by a signal ends it at its next step.
 * @param {string} root
 * @param {string} pkg '' for the root suite, else the package folder (`.` the root)
 * @param {string[]} args npm's `-c <script>`
 * @param {AbortSignal} stop bodyEnd's for a body, trapped's under a supervisor
 * @param {function(string[]): Promise<number>} [script] how the script runs, `sh` with this process's streams by default
 * @returns {Promise<number>} the exit code
 */
const recordedRun = async (root, pkg, args, stop, script = sh) => {
  const halted = () => stop.aborted;
  const words = pkg === '' ? WORDS.suite : WORDS.run;
  const passed = (text) => say(`the ${words.what} passed, but ${text}`);
  const text = args[1] ?? '';
  // Both read here for their refusal alone: the watch would ask the one only once the run's starts are taken, and the
  // record's lock the other once the whole run is over.
  lookInterval(process.env);
  lockTimeout(process.env);
  // Asked first, since a root run tells what it starts from here on.
  const isInside = inRootRun(root);
  // The file is held against itself, never against npm's text, which npm may have changed on the way.
  const was = testScript(root, pkg);
  // Whether the run goes to cloud sessions first. That asks the network, so the code is taken after it: an edit made
  // meanwhile is part of the run.
  const plan = await planOf(root, pkg, text);
  if (halted()) {
    if (plan !== null) await giveBack(plan.of);
    return 1;
  }
  const from = Date.now();
  const { sent, before } = codeNow(root, pkg, plan !== null);
  // The one edit that is no part of the run: npm handed over the script's old text, so what runs is not the code taken.
  const isOldScript = testScript(root, pkg) !== was;
  // Next to the id, so little can be edited between the two; a tree with none is never recorded.
  const code = before === null ? null : watchCode(root, pkg, before);
  const isAway = sent !== null;
  if (plan !== null && !isAway) {
    await giveBack(plan.of);
    stay(`git cannot take the code of ${nativePath(root)}`);
  }
  // A root run's own needs, and any run's that goes; what a run but the root's needs beside it is `watch`.
  const rest = pkg === '' || isAway ? await goOn(root, pkg, before, from, { isAway }) : null;
  const watch = pkg === '' ? null : watched(root, pkg, text, from);
  const started = Date.now();
  // What ended green there is in the file the script's runner goes by, so all the rest runs here.
  const back = isAway ? await require('./cloud/send').sendRun({
    root, pkg, script: text, code: sent, tree: before, plan, rest, stop,
  }) : { parts: 0, ms: 0 };
  const isStarted = !halted();
  const began = Date.now();
  const rc = isStarted ? await script(args) : 1;
  const [ms, own] = [started, began].map((at) => Date.now() - at);
  watch?.close();
  const edited = code === null ? null : await code.end();
  // One turn of the loop, so a signal that came before the script's end is seen
  // before its code is read, as bash runs a trap once its command ends.
  await new Promise(setImmediate);
  const isStopped = halted();
  if (isStopped || rc !== 0) {
    try {
      await takeBack(root, pkg, before, text);
    } catch (err) {
      say(`the ${words.what} did not pass, but a record of ${root} may still call it green: ${err.message}`);
    }
    // What ended green in it stands for the next root run only under the same seal and on a code nobody was seen to edit; what
    // was written on disk meanwhile, that run asks. One stopped on its way to the cloud with nothing back has nothing to leave.
    if (pkg === '' && edited !== null) say(`${edited} held another text for a while during the run, so the next one runs everything`);
    if (edited === null && !isOldScript && (!isAway || isStarted || back.parts > 0) && rest?.isSealed()) rest.keep(ms);
    else rest?.drop();
    return isStopped ? 1 : rc;
  }
  // Asked before the file it reads goes.
  const doubt = rest?.doubt() ?? null;
  rest?.drop();
  // A suite it left out may be red, so it never ends as a green one.
  if (doubt !== null) {
    passed(`${doubt}, so it counts as failed and no record was written; run npm test again, which runs everything`);
    return 1;
  }
  if (filtered(text)) {
    say('the run passed, but --filter left cases out, so no record was written');
    return 0;
  }
  const ran = [path.join(root, pkg), text];
  const { paths, unread } = narrowedTo(...ran);
  if (unread !== undefined) {
    passed(startOf(...ran) === null
      ? `the kit cannot follow the cd in this package's test script, so it cannot read ${unread}, and no record was written; run the package's tests whole`
      : `${unread} is no file or folder of this package and no flag the kit knows, so no record was written; run it again with files or folders alone`);
    return 0;
  }
  // One that went on from an earlier one took less than a whole one does, inside a root run nobody can tell, and with no time
  // from there the older one stands. A script that started no runner of the kit's has nothing to send, so an older time of it goes.
  if (paths.length === 0 && back.ms !== null && !rest?.ms && !isInside) keepRunTime(path.join(root, pkg), isTimed(root, pkg, text, began) ? own + back.ms : null);
  // CI set records nothing whatever the hashes say, so its line comes first.
  if (process.env.CI) {
    passed(words.ci);
    return 0;
  }
  const after = before === null ? null : codeNow(root, pkg).before;
  if (after === null) {
    passed(`the tree of ${root} could not be hashed, so no record was written`);
    return 1;
  }
  if (before !== after || isOldScript) {
    passed(words.changed);
    return 0;
  }
  if (code === null) {
    passed(`the files of ${root} could not be watched, so no record was written`);
    return 1;
  }
  if (edited !== null) {
    passed(`${edited} ${words.edited}`);
    return 0;
  }
  let written = false;
  try {
    written = pkg === ''
      ? await writeSuiteRecord(root, before, rest.ms + ms)
      : await writePkgRecord(root, before, pkg, paths, watch.mark());
  } catch (err) {
    console.error(`records: ${err.message}`);
  }
  if (!written) {
    passed(`the ${words.record} of ${root} could not be written`);
    return 1;
  }
  return 0;
};

/** A run's log and lock, or null once a bad `logs.dir` said its line. */
const pathsOf = async (root, which, slot) => {
  try {
    return await runPaths(root, which, slot);
  } catch (err) {
    if (!(err instanceof LogsDirError)) throw err;
    console.error(err.message);
    return null;
  }
};

/**
 * The tracked CHANGELOG.md files the working tree changes, read from
 * `git status -z`, so a path with a space reads as it is; a deleted one left out.
 */
const changedLogs = (root) => {
  const res = gitIn(root, ['status', '--porcelain', '-z', '--untracked-files=no'], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
  });
  return statusEntries((res.stdout || '').split('\0'))
    .filter(({ status, path: file }) => !status.includes('D') && isChangelog(file))
    .map(({ path: file }) => file);
};

/**
 * The commit gate's message for the first changed CHANGELOG whose added entries
 * fail the linter, run under this process's own Node; or null. No linter
 * stands aside.
 */
const changelogFault = (root) => {
  const linter = linterPath(process.env, KIT);
  if (!fs.existsSync(linter)) return null;
  for (const file of changedLogs(root)) {
    const res = spawnSync(process.execPath, [linter, `${root}/${file}`, '--added-only'], {
      encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true,
    });
    if (res.status !== 0) return lintText(res.stderr);
  }
  return null;
};

/**
 * A bare root run: the full-suite hold, the CHANGELOG check, then the suite
 * detached on the suite's log and lock in its own session, checked by the
 * root's tests.check (a frozen run exits 124, a look 125 with the run going on).
 * Once it launched it is saved as a copy, `suite.log` being read by its name
 * (the commit gate's bounce, `workkit watch`); a look saves it so far, and keeps
 * its start record for the save of the whole run.
 */
const rootRun = async (root, args) => {
  if (!(await suiteHold(root, treeId))) return 1;
  const fault = changelogFault(root);
  if (fault !== null) {
    say(fault);
    return 1;
  }
  const paths = await pathsOf(root, 'suite');
  if (paths === null) return 1;
  const suite = async () => {
    const done = await launchSaved(root, paths, (start) => run({
      ...paths, root, argv: [process.execPath, __filename, SUITE_BODY, root, ...args], start,
    }), (end) => ({ done: !end.look }), say);
    if (done.held !== null) {
      say(`a root npm test is already running (pid ${done.held}); its output is in ${paths.log}`);
      return 1;
    }
    return done.rc;
  };
  return isSupervised(process.env) ? trapped(suite) : suite();
};

/**
 * A narrowed or nested run, detached in a slot named by this process's pid, so
 * several run at once in one repo. Its log is saved and its slot goes once this
 * call reads the end or Ctrl-C ends it; a look, or a Ctrl-C whose end failed,
 * leaves them for `workkit watch <pid>` or a later run's sweep.
 */
const packageRun = async (root, rel, args) => {
  // The paths first: a bad `logs.dir` says its line before a sweep could throw on it.
  const paths = await pathsOf(root, 'test', process.pid);
  if (paths === null) return 1;
  await clearLeftSlots(root, say);
  // The name attachRun's look line gives `workkit watch`.
  process.env.WORKKIT_WATCH_NAME = String(process.pid);
  // Read once the call has its end: a look, or a Ctrl-C whose end failed, keeps the slot.
  const ended = (end) => (end.int ? !fs.existsSync(paths.lock) : !end.look);
  const done = await launchSaved(root, paths, (start) => run({
    ...paths, root, argv: [process.execPath, __filename, TEST_BODY, root, rel, ...args], start,
  }), (end) => (ended(end) ? { done: true } : null), say);
  if (done.held !== null) {
    say(`a run already holds this slot (pid ${done.held}); its output is in ${paths.log}`);
    return 1;
  }
  // At once, never awaited: a Ctrl-C before the supervisor's pid ends this process on the loop's next turn.
  if (ended(done)) removeSlot(paths);
  return done.rc;
};

/**
 * A package run under a supervisor already, recorded here in the foreground,
 * its script's output teed into its slot's log as well, which is saved once the
 * run ends, but for a package a root run started (<inRoot>), whose output the
 * root's saved run holds. A HUP, INT or TERM ends nothing at once (trapped).
 */
const supervisedRun = async (root, rel, args, stop, inRoot) => {
  const paths = await pathsOf(root, 'test', process.pid);
  if (paths === null) return 1;
  fs.mkdirSync(path.dirname(paths.log), { recursive: true });
  // Teed through runHere so the slot's log holds the output to save; sh's own stdio would bypass it.
  const teed = (script) => runHere(['sh', ...script], paths.log, true, (cmd, err) => ({ code: startFailed, line: `${WHO}: ${shUnstarted(err)}\n` }));
  const rc = await launchSaved(root, paths, (start) => {
    markStart(paths.lock, start);
    return recordedRun(root, rel, args, stop, teed);
  }, () => (inRoot ? null : { done: true }), say);
  removeSlot(paths);
  return rc;
};

/**
 * The call. npm appends a narrowed run's arguments to the script text, so only
 * the root's bare script is the whole suite; every other test run is a package
 * run, with no hold and no CHANGELOG check, and one already green on this code is
 * answered before anything starts (answered), but for one a root run started. Under a
 * supervisor already a package run runs here in the foreground, never detached again.
 * A typed `--cloud` or `--local` is first taken off the script of a repo that joined, so the run is the one it would be without it.
 * A deploy event is workflow/deploy-event.js's, loaded for it alone.
 * @param {string[]} called `-c <script>`, `--deploy -c <script>`, or a body's
 * @returns {Promise<number>} the exit code
 */
const main = async (called) => {
  if (called[0] === DEPLOY) return require('./deploy-event').deployEvent(called.slice(1));
  if (called[0] === SUITE_BODY) return recordedRun(called[1], '', called.slice(2), bodyEnd('script-shell'));
  if (called[0] === TEST_BODY) return recordedRun(called[1], called[2], called.slice(3), bodyEnd('script-shell'));
  // Read once and dropped, so no run this one starts reads it as its own.
  const inRoot = process.env[ROOT_PACKAGE] === '1';
  delete process.env[ROOT_PACKAGE];
  // A git hook hands on its commit's repo and index; the tests' own git calls are for the folder they run in.
  dropRepoVars();
  const at = packageOf(process.env, process.cwd());
  dropHanded(at?.root ?? null);
  if (at === null) return plain(called);
  // A repo that has not joined has its script as npm handed it.
  const argv = optedIn(at.root) ? typedWay(called) : called;
  const script = argv[1] ?? '';
  if (at.rel !== '.' || script !== (process.env.npm_lifecycle_script || '')) {
    if (!inRoot && await answered(at.root, at.rel, script)) return 0;
    if (isSupervised(process.env)) return trapped((stop) => supervisedRun(at.root, at.rel, argv, stop, inRoot));
    return packageRun(at.root, at.rel, argv);
  }
  return rootRun(at.root, argv);
};

if (require.main === module) {
  // Set the code, never process.exit(): a body's last line follows its output.
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (err) => { process.exitCode = unreadPathStop(err); });
}
