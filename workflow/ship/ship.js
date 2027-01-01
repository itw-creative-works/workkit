#!/usr/bin/env node
// workflow/ship/ship.js: `workkit ship [<stage>]`, the whole mechanical ship in one
// program: every stage up to the one named (STAGES; bare `ship` goes through the repo's last), each
// stage's write between its own before and after hooks, the body between beforeShip and
// afterShip. The body runs detached with its log, `ship.log`, whose last line is `ship: exit
// <code>`; at a terminal it runs in the foreground. One ship runs per repo. Exits: 0 done,
// 1 a stop, 2 usage, 4 a body that never logged its exit line (no answer), 5 a ship already running here.
//   workkit ship [<stage>] [--version <x.y.z>] [--keep N,M] [--close N,M] [--add <path>]...
//     [--no-release] [--branch <name>]   the message on stdin (none: no commit; `ship commit` needs one)

const fs = require('fs');
const path = require('path');
const { isSemver } = require('./semver');
const {
  loadProgress, record, recordHooks, fire, failedBefore, doneBefore, stillLeft, recordPublish, publishedBefore, clearProgress,
} = require('./progress');
const { preflight } = require('./preflight');
const {
  pendingChanges, stageFiles, proveStaged, gitCommit,
} = require('./commit');
const { pushPending, gitPush } = require('./push');
const { releaseFiles, treeVersion } = require('./release');
const { releaseCommits, releaseMessage } = require('./release-commits');
const { releaseAll, endShipGrant } = require('./releases');
const {
  defaultBranch, landed, workLines, openPr, mergePr, followMerge,
} = require('./merge');
const { watchCi } = require('./watch');
const { closeShipped } = require('./close');
const { publishTree } = require('./publish');
const {
  deployScript, takeDeploy, returnDeploy, runDeploy,
} = require('./deploy');
const {
  DEFAULT_STAGE, STAGES, UNPARSED, unparsedRoot,
} = require('../../hooks/mods/stages.js');
const { andList } = require('../../hooks/mods/text.js');
const { runHooks, withHooks } = require('../lib/hooks');
const {
  repoRoot, headSha, currentBranch, gitIn, gitLine, ignored,
} = require('../lib/git');
const { participatingRoot } = require('../lib/settings');
const { askTerminals } = require('../lib/closed-pipe');
const { unreadPathStop } = require('../lib/platform');
const { sayAs, endOf } = require('../lib/say');
const { stdinText } = require('../lib/stdin');
const { isCloud } = require('../lib/cloud');
const { today } = require('../lib/day');
const { run } = require('../lib/runs');
const { runForeground } = require('../lib/attach');
const { bodyEnd, unfinished } = require('../lib/body');
const { runPaths, LogsDirError } = require('../lib/run-paths');
const { ownedFolder } = require('../lib/owned-temp');
const { eventName } = require('../../hooks/mods/commands.js');

const USAGE = 'usage: workkit ship [commit|push|merge|release|publish|deploy] [--version <x.y.z>] [--keep N,M] [--close N,M] [--add <path>]... [--no-release] [--branch <name>], the message on stdin';
const BODY = '--ship-body';
const DONE = {
  commit: 'committed', push: 'pushed', merge: 'merged', deploy: 'deployed',
};

const say = sayAs('ship');

/** Issue numbers from `N,M` (a leading `#` each allowed), or null when any is none. */
const numbersOf = (value) => {
  const numbers = String(value).split(',').map((n) => n.trim().replace(/^#/, ''));
  return numbers.every((n) => /^[0-9]+$/.test(n)) ? numbers : null;
};

/**
 * The call's inputs, or null for a call the program does not take.
 * @param {string[]} argv the arguments as typed, a stage word first or none
 * @returns {object|null} `{ stage, version, keep, close, add, noRelease, branch, message }`, the message null until read
 */
const parseArgs = (argv) => {
  const inputs = {
    stage: DEFAULT_STAGE, version: null, keep: [], close: [], add: [], noRelease: false, branch: null, message: null,
  };
  const rest = [...argv];
  if (STAGES.includes(rest[0])) inputs.stage = rest.shift();
  while (rest.length > 0) {
    const flag = rest.shift();
    if (flag === '--no-release') {
      inputs.noRelease = true;
      continue;
    }
    const value = rest.shift();
    if (value === undefined || value.startsWith('--')) return null;
    if (flag === '--version' && isSemver(value.replace(/^v/, ''))) inputs.version = value.replace(/^v/, '');
    else if ((flag === '--keep' || flag === '--close') && numbersOf(value)) inputs[flag.slice(2)].push(...numbersOf(value));
    else if (flag === '--add') inputs.add.push(value);
    else if (flag === '--branch') inputs.branch = value;
    else return null;
  }
  inputs.close = [...new Set(inputs.close)];
  return inputs;
};

/** Whether the stage asked for reaches <stage>. */
const reaches = (inputs, stage) => STAGES.indexOf(inputs.stage) >= STAGES.indexOf(stage);

/** Whether <sha> is HEAD or below it. */
const atHead = (root, sha) => gitIn(root, ['merge-base', '--is-ancestor', sha, 'HEAD'], { stdio: 'ignore' }).status === 0;

/** The work commit ship.json records, when HEAD's history still holds it, else null: the world wins. */
const standingCommit = (root, steps) => (steps.commit && atHead(root, steps.commit) ? steps.commit : null);

/** Whether HEAD's history holds the version's release commit. */
const releaseCommitted = (root, version) => releaseCommits(root).some((c) => c.version === version);

/** The newest commit at HEAD that is no release commit, the one CI's run answers for. */
const newestWork = (root) => gitLine(root, ['log', '-1', '--format=%H', '--invert-grep', '--grep=^chore(release): ']);

/** A stage's after hooks for <key>, the stand line said on a failure: 0 passed, 1 failed. */
const after = (ctx, stage, key, version, what) => {
  if (fire(ctx.progress, ctx.root, eventName('after', stage), key, version) === 0) return 0;
  say(`${what} stands; an ${eventName('after', stage)} hook failed`);
  return 1;
};

/** A stage's after hooks again where an earlier run of this ship recorded them failed. */
const retryAfter = (ctx, stage, key, version, what) => (failedBefore(ctx.progress, eventName('after', stage), key) ? after(ctx, stage, key, version, what) : 0);

/**
 * A stage's write between its hooks: before<Stage>, the write, after<Stage>.
 * @param {object} ctx the run
 * @param {string} stage the stage
 * @param {{key: string, version?: string|null, write: function(): (Promise<object|null>|object|null)}} unit the
 *   before hooks' key and version, and the write, answering `{ key, what }` (the after hooks' key, what stands) or null, said
 * @returns {Promise<number>}
 */
const between = async (ctx, stage, { key, version = null, write }) => {
  if (fire(ctx.progress, ctx.root, eventName('before', stage), key, version) !== 0) {
    say(`a ${eventName('before', stage)} hook failed; nothing was ${DONE[stage]}`);
    return 1;
  }
  // A write may start npm before it prints a line, and npm waits for ever on a terminal that went away.
  askTerminals();
  const done = await write();
  return done === null ? 1 : after(ctx, stage, done.key, version, done.what);
};

/**
 * The after hooks an earlier ship failed at (`left`), but those of a stage this run does not reach; a ship's
 * afterShip counts as its release's with a version, else as any stage's.
 * @param {object} ctx the run
 * @returns {{event: string, version: string|null, text: string}[]} each with its words for a line
 */
const leftHooks = ({ inputs, progress }) => progress.left
  .map((name) => name.split('@'))
  .map(([event, version = null]) => ({ event, version, text: `an earlier ship's ${event} hooks${version === null ? '' : ` for ${version}`}` }))
  .filter(({ event, version }) => reaches(inputs, STAGES.find((stage) => eventName('after', stage) === event) ?? (version === null ? STAGES[0] : 'release')));

/**
 * Those hooks run again before this ship's own steps, so an older version's come first. One that fails again stays in
 * `left` alone, never a failure of this run's own, so no stage stops at it, and the body tells it at the end.
 */
const retryLeft = (ctx) => {
  for (const { event, version, text } of leftHooks(ctx)) {
    say(`running ${text}, which failed`);
    if (runHooks(ctx.root, event, version) === 0) recordHooks(ctx.progress, event, version ?? headSha(ctx.root), 0);
  }
};

/** The work commit: the scope staged, proved and committed between the commit hooks. */
const commitStage = async (ctx) => {
  const { root, inputs, progress } = ctx;
  const made = standingCommit(root, progress.steps);
  if (made) return retryAfter(ctx, 'commit', made, null, `the commit ${made.slice(0, 7)}`);
  if (!ctx.plan.commit) return 0;
  return between(ctx, 'commit', {
    key: headSha(root) ?? 'HEAD',
    write: async () => {
      const unstaged = stageFiles(root, inputs.add);
      if (unstaged !== null) {
        say(`${unstaged}, so nothing was committed`);
        return null;
      }
      if (await proveStaged(root, ctx.plan.whole, say) !== 0) return null;
      const sha = gitCommit(root, inputs.message, say);
      if (sha === null) return null;
      record(progress, 'commit', sha);
      say(`committed ${sha}`);
      return { key: sha, what: `the commit ${sha.slice(0, 7)}` };
    },
  });
};

/** The branch pushed between the push hooks; a branch origin already holds is no push. */
const pushStage = (ctx) => {
  const { root, progress } = ctx;
  const head = headSha(root);
  if (head === null) {
    say('HEAD has no commit, so nothing was pushed');
    return 1;
  }
  if (!pushPending(root)) return retryAfter(ctx, 'push', head, null, `the push of ${head.slice(0, 7)}`);
  return between(ctx, 'push', {
    key: head,
    write: () => {
      const pushed = gitPush(root, say);
      if (pushed === null) return null;
      record(progress, 'push', pushed.sha);
      return { key: pushed.sha, what: `the push of ${pushed.sha.slice(0, 7)} to origin/${pushed.branch}` };
    },
  });
};

/**
 * The release commit written and committed, beforeRelease before its first write; a
 * commit not made puts its files back as they were, so a rerun's dry run passes.
 */
const releaseCommitStage = async (ctx) => {
  const { root, inputs, progress } = ctx;
  const { version } = inputs;
  if (releaseCommitted(root, version)) return 0;
  const { outcome, files, undo } = await releaseFiles(root, {
    version, keep: new Set(inputs.keep), dryRun: false, date: today(), before: () => fire(progress, root, 'beforeRelease', version, version),
  }, say);
  if (outcome === 'held') say('a beforeRelease hook failed; nothing was written');
  if (outcome !== 'written') return 1;
  const quiet = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] };
  // A version file the repo ignores (a lockfile) is bumped on disk, but git refuses to add it.
  const kept = files.filter((file) => !ignored(root, file));
  const added = gitIn(root, ['add', '--', ...kept], quiet);
  if (added.status !== 0) say(`git add ${endOf(added)}, so the release commit was not made`);
  const sha = added.status === 0 ? gitCommit(root, releaseMessage(version, inputs.noRelease), say) : null;
  if (sha === null) {
    undo();
    const reset = gitIn(root, ['reset', '-q', '--', ...kept], quiet);
    if (reset.status !== 0) say(`git reset ${endOf(reset)}, so the index still stages the release's files`);
    say(`${andList(files)} put back as they were before the release`);
    return 1;
  }
  record(progress, 'release-commit', sha);
  say(`committed ${sha}`);
  return 0;
};

/** CI's run on <sha> waited for: 0 green, else 1 with its answer said. */
const ciStage = async (ctx, sha) => {
  if (ctx.progress.steps.ci === sha) return 0;
  const code = await watchCi(sha, say);
  if (code !== 0) {
    say(`CI did not answer green for ${sha.slice(0, 7)} (the watch exited ${code}), so no later stage ran`);
    return 1;
  }
  record(ctx.progress, 'ci', sha);
  return 0;
};

/** The shipped issues closed with <given>, the version or the work commit's sha. */
const closeStage = async (ctx, given) => {
  const { root, inputs, progress } = ctx;
  if (inputs.close.length === 0 || progress.steps.close) return 0;
  if (await closeShipped(root, given, inputs.close, say) !== 0) return 1;
  record(progress, 'close', true);
  return 0;
};

/** The branch's pull request opened, its CI waited for, merged between the merge hooks, and the clone moved onto it. */
const mergeStage = async (ctx, base) => {
  const { root, progress } = ctx;
  if (progress.steps.merge || landed(root, base)) {
    const code = retryAfter(ctx, 'merge', progress.steps.merge || headSha(root), null, 'the merge');
    if (code !== 0 || currentBranch(root) === base) return code;
    return followMerge(root, base, ctx.cloud, say);
  }
  const branch = currentBranch(root);
  const lines = workLines(root, base);
  const pr = openPr(root, { branch, base, ...lines }, say);
  if (pr === null) return 1;
  const tip = headSha(root);
  if (await ciStage(ctx, tip) !== 0) return 1;
  const code = await between(ctx, 'merge', {
    key: tip,
    write: () => {
      if (mergePr(root, pr.number, lines, say) !== 0) return null;
      record(progress, 'merge', tip);
      return { key: tip, what: `the merge of #${pr.number}` };
    },
  });
  return code === 0 ? followMerge(root, base, ctx.cloud, say) : code;
};

/** Whether the release stage still owes the version's release wait and its afterRelease hooks. */
const releaseOwed = (inputs, steps) => inputs.version !== null && steps.release !== inputs.version;

/** Each version CI owes released and its afterRelease hooks run once. */
const releaseStage = (ctx) => {
  const { root, inputs, progress } = ctx;
  const { version } = inputs;
  if (!releaseOwed(inputs, progress.steps)) return 0;
  // One still left was tried as this run began.
  const afterRelease = (v) => (doneBefore(progress, 'afterRelease', v) || stillLeft(progress, 'afterRelease', v) ? 0 : fire(progress, root, 'afterRelease', v, v));
  if (releaseAll(root, version, afterRelease) !== 0) return 1;
  record(progress, 'release', version);
  return 0;
};

/** npm per package between the publish hooks; a run that publishes nothing fires neither. */
const publishStage = (ctx) => {
  const { root, progress } = ctx;
  const version = treeVersion(root);
  const key = version ?? headSha(root);
  const { code, published } = publishTree(root, {
    before: () => {
      if (fire(progress, root, 'beforePublish', key, version) === 0) return 0;
      say('a beforePublish hook failed; nothing was published');
      return 1;
    },
    after: (n) => after(ctx, 'publish', key, version, `the publish of ${n} ${n === 1 ? 'package' : 'packages'}`),
    isOut: ctx.plan.isOut,
    landed: (pack) => recordPublish(progress, pack),
  }, say);
  if (code !== 0) return 1;
  if (published === 0 && retryAfter(ctx, 'publish', key, version, 'the publish') !== 0) return 1;
  record(progress, 'publish', key);
  return 0;
};

/**
 * The deploy script between the deploy hooks, its grant taken for the ship's own run before the script runs and given back
 * when it fails; a repo with none deploys nothing and fires neither, a held deploy grant used up all the same, since his
 * word for a deploy has nothing left to run there.
 */
const deployStage = async (ctx) => {
  const { root, progress } = ctx;
  const version = treeVersion(root);
  const key = version ?? headSha(root);
  if (progress.steps.deploy) return retryAfter(ctx, 'deploy', key, version, 'the deploy');
  const name = deployScript(root);
  if (name === UNPARSED) {
    say(`${unparsedRoot(root)}, so nothing was deployed`);
    return 1;
  }
  if (name === null) {
    await takeDeploy(root, say);
    say('no deploy or release script, so nothing was deployed');
    return 0;
  }
  return between(ctx, 'deploy', {
    key,
    version,
    write: async () => {
      await takeDeploy(root, say);
      if (runDeploy(root, name, say) !== 0) {
        await returnDeploy(root, say);
        return null;
      }
      record(progress, 'deploy', true);
      return { key, what: 'the deploy' };
    },
  });
};

/** HEAD on <name>: made from where it is, unless it is on it already. */
const startBranch = (root, name) => {
  if (currentBranch(root) === name) return 0;
  const res = gitIn(root, ['switch', '-c', name], { stdio: 'inherit' });
  if (res.status === 0) return 0;
  say(`git switch -c ${name} ${endOf(res)}, so nothing was shipped`);
  return 1;
};

/**
 * What the run still writes, for preflight: a work commit (none with no message, the
 * tree's changes left where they are), a release commit, a release wait, and each
 * stage whose write needs the owner's word; `isOut` answers for a version a ship here published; `whole` preflight sets. <base> is the default
 * branch, or null when the run reaches no push; only a ship off it, from `branch`, merges.
 * A repo with no deploy script has no deploy to ask a word for.
 */
const planOf = (root, inputs, progress, base) => {
  const { steps } = progress;
  const reach = (stage) => reaches(inputs, stage);
  const branch = inputs.branch ?? currentBranch(root);
  const made = standingCommit(root, steps) !== null;
  const commit = !made && inputs.message !== null && pendingChanges(root, inputs.add);
  const releaseCommit = reach('release') && inputs.version !== null && !releaseCommitted(root, inputs.version);
  const releaseWait = reach('release') && releaseOwed(inputs, steps) && !inputs.noRelease;
  const todo = {
    commit: commit || releaseCommit,
    push: reach('push') && (commit || releaseCommit || pushPending(root)),
    merge: reach('merge') && branch !== base && !steps.merge,
    release: reach('release') && releaseOwed(inputs, steps),
    publish: reach('publish') && steps.publish === undefined,
    deploy: reach('deploy') && !steps.deploy && deployScript(root) !== null,
  };
  return {
    commit,
    releaseCommit,
    releaseWait,
    branch,
    words: STAGES.filter((stage) => todo[stage]),
    isOut: (pack) => publishedBefore(progress, pack),
    whole: null,
  };
};

/** The stages, in order, from preflight to the last one asked for. */
const stages = async (ctx) => {
  const { root, inputs, progress } = ctx;
  const reach = (stage) => reaches(inputs, stage);
  const base = reach('push') || inputs.branch ? defaultBranch(root) : null;
  if (reach('push') && base === null) {
    say('the default branch could not be read (GitHub, origin/HEAD and origin all gave none), so nothing was shipped');
    return 1;
  }
  if (reach('push') && !inputs.branch && currentBranch(root) === null) {
    say('HEAD is on no branch, so nothing was shipped');
    return 1;
  }
  ctx.plan = planOf(root, inputs, progress, base);
  const last = STAGES.filter((stage) => progress.steps[stage] !== undefined).pop();
  if (progress.resumed && last !== undefined) say(`resuming at ${STAGES[STAGES.indexOf(last) + 1] ?? last}`);
  if (await preflight(root, inputs, ctx.plan, say) !== 0) return 1;
  retryLeft(ctx);
  if (inputs.branch && startBranch(root, inputs.branch) !== 0) return 1;
  if (await commitStage(ctx) !== 0) return 1;
  if (!reach('push')) return 0;
  if (await pushStage(ctx) !== 0) return 1;
  const versioned = reach('release') && inputs.version !== null;
  if (versioned && (await releaseCommitStage(ctx) !== 0 || await pushStage(ctx) !== 0)) return 1;
  const work = standingCommit(root, progress.steps) ?? newestWork(root);
  const shipped = versioned ? inputs.version : work;
  if (currentBranch(root) === base) {
    if (versioned && await closeStage(ctx, shipped) !== 0) return 1;
    if (await ciStage(ctx, newestWork(root)) !== 0) return 1;
    if (!versioned && await closeStage(ctx, shipped) !== 0) return 1;
  } else {
    if (!reach('merge')) {
      say('a branch push runs no CI the ship waits for; the merge stage waits for its PR');
      return 0;
    }
    if (await mergeStage(ctx, base) !== 0 || await closeStage(ctx, shipped) !== 0) return 1;
  }
  if (!reach('release')) return 0;
  if (releaseStage(ctx) !== 0) return 1;
  if (reach('publish') && publishStage(ctx) !== 0) return 1;
  if (reach('deploy') && await deployStage(ctx) !== 0) return 1;
  return 0;
};

/**
 * The body: between beforeShip, its first act, and afterShip, its last, both
 * seeing the version only when the run reaches its release; once the run ends at
 * its stage, the run's record dropped (clearProgress), and at release or later the ship's grant
 * ended, so any stop keeps the grant for the rerun. An earlier ship's hook that still fails is one line: this ship is done.
 * @param {object} inputs parseArgs' answer with the message
 * @returns {Promise<number>}
 */
const body = async (inputs) => {
  const root = repoRoot(process.cwd());
  const version = reaches(inputs, 'release') ? inputs.version : null;
  const ctx = {
    root, inputs, progress: null, cloud: isCloud(), plan: null,
  };
  let ended = null;
  const code = await withHooks(root, 'Ship', async () => {
    ctx.progress = loadProgress(root, inputs);
    ended = await stages(ctx);
    return ended;
  }, version);
  // With the stages done the code is afterShip's own.
  if (ended === 0) recordHooks(ctx.progress, eventName('after', 'ship'), version ?? headSha(root), code);
  if (code !== 0) return code;
  if (reaches(inputs, 'release')) await endShipGrant(root);
  const still = leftHooks(ctx);
  if (still.length > 0) say(`${andList(still.map(({ text }) => text))} failed again; the next ship runs them again`);
  clearProgress(ctx.progress);
  return 0;
};

/**
 * The call: its inputs and message read, then the body detached, or at a terminal
 * in the foreground on the terminal's own streams (runForeground's `terminal`), for
 * npm's one-time password and a deploy script, under the repo's one ship lock. Either way
 * the computer is kept awake until the body's code is recorded.
 * @param {string[]} argv
 * @returns {Promise<number>} the exit code
 */
const main = async (argv) => {
  const inputs = parseArgs(argv);
  if (inputs === null) {
    say(USAGE);
    return 2;
  }
  const root = participatingRoot(repoRoot(process.cwd()), 'nothing was shipped', say);
  if (root === null) return 1;
  const text = stdinText();
  inputs.message = text === undefined || text.trim() === '' ? null : text.replace(/\s+$/, '');
  if (inputs.stage === 'commit' && inputs.message === null) {
    say('the commit message goes on stdin, as a quoted here-doc; nothing was shipped');
    return 2;
  }
  let paths;
  try {
    paths = await runPaths(root, 'ship');
  } catch (err) {
    if (!(err instanceof LogsDirError)) throw err;
    say(err.message);
    return 1;
  }
  const { log, lock, what } = paths;
  // The inputs travel in a file: a long message passes no system's argument limit.
  const inputsDir = ownedFolder('workkit-ship-');
  fs.writeFileSync(path.join(inputsDir, 'inputs.json'), JSON.stringify(inputs));
  const bodyArgv = [process.execPath, __filename, BODY, path.join(inputsDir, 'inputs.json')];
  let done;
  try {
    done = process.stdout.isTTY || process.stderr.isTTY
      ? await runForeground(log, lock, bodyArgv, { terminal: 'ship', what })
      : await run({ ...paths, root: null, argv: bodyArgv });
  } finally {
    // The body removes the folder once read; one that never started, or died first, leaves it here.
    fs.rmSync(inputsDir, { recursive: true, force: true });
  }
  if (done.held !== null && done.held !== undefined) {
    say(`a ship is already running here (pid ${done.held}); its output is in ${log}`);
    return 5;
  }
  if (unfinished(done, log, 'ship')) {
    say(`the ship did not finish, so there is no answer; its output is in ${log}`);
    return 4;
  }
  return done.rc;
};

if (require.main === module) {
  const argv = process.argv.slice(2);
  const stopped = (err) => { process.exitCode = unreadPathStop(err); };
  if (argv[0] === BODY) {
    bodyEnd('ship');
    const inputs = JSON.parse(fs.readFileSync(argv[1], 'utf8'));
    fs.rmSync(path.dirname(argv[1]), { recursive: true, force: true });
    body(inputs).then((code) => { process.exitCode = code; }, stopped);
  } else {
    main(argv).then((code) => { process.exitCode = code; }, stopped);
  }
}
