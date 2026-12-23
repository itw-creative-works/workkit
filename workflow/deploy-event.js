/**
 * workflow/deploy-event.js: a session's deploy or release event, or an `npx` event that is the repo's deploy, the part of
 * npm's script shell that judges a deploy run (script-shell.js `--deploy`), loaded for such an event alone, so a test event
 * loads no judge. An event of the root's deploy script, or an npx call of the command it runs (isDeployEvent), is a deploy
 * run's, WORKKIT_DEPLOY its run's id; a run inside a deploy run keeps the outer run's id, whatever its script. Where the
 * deploy check rules (deployJudges, docs/hooks.md § Where every hook stands down), its grant is taken before the script
 * runs and given back as it fails.
 * Usage: const { deployEvent } = require('./deploy-event');
 */

const { spawnSync } = require('./lib/run');
const { repoRoot } = require('./lib/git');
const { readIfThere } = require('./lib/read');
const { END_SIGNALS } = require('./lib/detach');
const { sayAs, writeErr } = require('./lib/say');
const { plain, addedTo } = require('./lib/npm-script');
const { runId, procStart, startUnread } = require('./lib/run-id');
const { editSessionPass } = require('./lib/session-pass');
const { judged } = require('./githooks/judge');
const { deployCommand, isDeployEvent } = require('../hooks/mods/deploy-command.js');
const { deployJudges } = require('../hooks/mods/gate.js');
const { sessionPassPath } = require('../hooks/mods/markers.js');
const { deployKept, deployStart, unrecorded } = require('../hooks/mods/owner-pass.js');
const { deployVerdict } = require('../hooks/mods/ship-guard.js');
const { UNPARSED, deployName, unparsedRoot } = require('../hooks/mods/stages.js');

const say = sayAs('script-shell');

/**
 * What a deploy event's end owes the session's ship pass: `keep` for an event that ended non-zero, or one under
 * `--dry-run` after `--` or after an npx call's command (which reaches this event alone), whose run gives back what it took
 * and takes nothing again (deployKept); else none, the grant staying taken. An event inside another run has no dry run of
 * its own, its flags being that run's script's, and an npx call inside one owes nothing, since that run's own end decides.
 * npm's own `--dry-run` took nothing at the run's start (deployStart).
 * @param {object} env the event's env
 * @param {string} script the script text npm handed the shell, what it appended included
 * @param {number} code the script's exit code
 * @param {boolean} isInside whether the event started inside a deploy run
 * @returns {'keep'|null}
 */
const deployEnd = (env, script, code, isInside) => {
  if (isInside && env.npm_lifecycle_event === 'npx') return null;
  if (code !== 0) return 'keep';
  if (isInside) return null;
  return /\s['"]?--dry-run(?![\w-]|=false)/.test(addedTo(script, env.npm_lifecycle_script || '')) ? 'keep' : null;
};

/**
 * The id of the run npm's process makes (runId): every event and workspace of one npm command shares it. npm's process
 * id is the one script-shell.exe hands down on Windows (WORKKIT_NPM_PID, its start WORKKIT_NPM_START), else this
 * process's parent's, bash having exec'd into it; a start that could not be read is said.
 * @returns {string}
 */
const npmRun = () => {
  const pid = process.env.WORKKIT_NPM_PID || String(process.ppid);
  const start = process.env.WORKKIT_NPM_START || procStart(pid, spawnSync);
  if (start === null) say(startUnread(pid));
  return runId(pid, start);
};

/**
 * The run's start, judged: one locked edit of the session's ship pass reads the guard's verdict (deployVerdict) and,
 * where it passes, takes the grant (deployStart), so the event runs only on the owner's word or its run's own record.
 * An edit that reads no pass (no file, no session id) leaves the verdict on none, which refuses.
 * @param {string} root the repo root
 * @param {string} run the deploy run's id (WORKKIT_DEPLOY)
 * @returns {Promise<string|null>} null where the script may run, else the refusal in the guard's words
 */
const deployDenied = async (root, run) => {
  const isSession = sessionPassPath('ship', process.env) !== null;
  const denyOf = (held) => deployVerdict({
    held, run, root, isSession,
  })?.deny ?? null;
  let deny = denyOf(null);
  // npx takes npm's own --dry-run too, and runs the program for real all the same.
  const dry = process.env.npm_config_dry_run === 'true' && process.env.npm_lifecycle_event !== 'npx';
  const failed = await editSessionPass('ship', root, (held) => {
    deny = denyOf(held);
    return deny === null ? deployStart(held, run, root, { dry }) : held;
  });
  return deny === null && failed !== null ? unrecorded('ship-guard', 'deploy', failed) : deny;
};

/**
 * What a deploy event's end owes its run (deployEnd), written as deployKept. It never changes the deploy's code, so a
 * failure is one line.
 * @param {string} root the repo root
 * @param {string} run the deploy run's id (WORKKIT_DEPLOY)
 */
const settleDeploy = async (root, run) => {
  let failed;
  try {
    failed = await editSessionPass('ship', root, (held) => deployKept(held, run));
  } catch (err) {
    failed = err.message;
  }
  if (failed !== null) say(`the deploy event ended, but what its run took could not be given back: ${failed}`);
};

/**
 * A session's deploy or release event, or an npx call that is the repo's deploy, script-shell.sh's. Such an event is a
 * deploy run's (isDeployEvent over the root package.json): WORKKIT_DEPLOY its run's id (npmRun) unless it runs inside one,
 * and where the deploy check rules (deployJudges), its grant taken before the script runs (deployDenied) and given back as
 * it fails (deployEnd); an npx call's refusal says first why it is the deploy, and a root package.json that does not parse
 * is refused there alone. Any other event keeps the WORKKIT_DEPLOY it inherited, so a run inside a deploy run belongs to
 * it. A script a signal ended ends this process by the same signal, as `exec sh` would.
 * @param {string[]} args npm's `-c <script>`
 * @returns {Promise<number>} the exit code
 */
const deployEvent = async (args) => {
  const root = repoRoot(process.cwd());
  const text = root === null ? null : readIfThere(`${root}/package.json`);
  const name = deployName(text);
  const event = process.env.npm_lifecycle_event;
  const isDeploy = isDeployEvent(text, event, args[1]);
  const judges = isDeploy && judged(root, deployJudges);
  if (judges && name === UNPARSED) {
    say(`${unparsedRoot(root)}, so this deploy cannot be judged and does not run`);
    return 1;
  }
  const isInside = Boolean(process.env.WORKKIT_DEPLOY);
  if (isDeploy && !isInside) process.env.WORKKIT_DEPLOY = npmRun();
  const run = process.env.WORKKIT_DEPLOY;
  const deny = judges ? await deployDenied(root, run) : null;
  if (deny !== null) {
    if (event === 'npx') say(`this call is the repo's deploy, since its \`${name}\` script runs \`${deployCommand(text)}\``);
    writeErr(`${deny}\n`);
    return 1;
  }
  let script;
  const rc = await plain(args, (child) => { script = child; });
  if (judges && deployEnd(process.env, args[1] ?? '', rc, isInside) === 'keep') await settleDeploy(root, run);
  if (script.signalCode) {
    for (const signal of END_SIGNALS) process.removeAllListeners(signal);
    process.kill(process.pid, script.signalCode);
  }
  return rc;
};

module.exports = { deployEvent };
