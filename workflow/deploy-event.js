/**
 * workflow/deploy-event.js: a session's deploy or release event, the part of npm's script shell that judges a deploy run
 * (script-shell.js `--deploy`), loaded for such an event alone, so a test event loads no judge. An event of the root's
 * deploy script (deployScript, isDeployEvent) is a deploy run's, WORKKIT_DEPLOY its run's id; a run inside a deploy run
 * keeps the outer run's id, whatever its script. Where the deploy check rules (deployJudges, docs/hooks.md § Where every
 * hook stands down), its grant is taken before the script runs and given back as it fails.
 * Usage: const { deployEvent } = require('./deploy-event');
 */

const { spawnSync } = require('./lib/run');
const { repoRoot } = require('./lib/git');
const { END_SIGNALS } = require('./lib/detach');
const { sayAs, writeErr } = require('./lib/say');
const { plain, addedTo } = require('./lib/npm-script');
const { runId, procStart, startUnread } = require('./lib/run-id');
const { editSessionPass } = require('./lib/session-pass');
const { deployScript } = require('./ship/deploy');
const { judged } = require('./githooks/judge');
const { deployJudges } = require('../hooks/mods/gate.js');
const { sessionPassPath } = require('../hooks/mods/markers.js');
const { deployKept, deployStart, unrecorded } = require('../hooks/mods/owner-pass.js');
const { deployVerdict } = require('../hooks/mods/ship-guard.js');
const { UNPARSED, isDeployEvent, unparsedRoot } = require('../hooks/mods/stages.js');

const say = sayAs('script-shell');

/**
 * The repo of the folder npm runs the event in, and its root's deploy script (deployScript): UNPARSED where its root
 * package.json does not parse, null in no repo.
 * @param {string} cwd the event's folder
 * @returns {{root: string|null, name: string|null|symbol}}
 */
const rootScriptOf = (cwd) => {
  const root = repoRoot(cwd);
  return { root, name: root === null ? null : deployScript(root) };
};

/**
 * What a deploy event's end owes the session's ship pass: `keep` for an event that ended non-zero, or one under
 * `--dry-run` after `--` (which reaches this event alone), whose run gives back what it took and takes nothing again
 * (deployKept); else none, the grant staying taken. npm's own `--dry-run` took nothing at the run's start (deployStart).
 * @param {object} env the event's env
 * @param {string} script the script text npm handed the shell, what it appended included
 * @param {number} code the script's exit code
 * @returns {'keep'|null}
 */
const deployEnd = (env, script, code) => {
  if (code !== 0) return 'keep';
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
 * @returns {Promise<boolean>} whether the script may run; a refusal is said in the guard's words
 */
const deployBegun = async (root, run) => {
  const isSession = sessionPassPath('ship', process.env) !== null;
  const denyOf = (held) => deployVerdict({
    held, run, root, isSession,
  })?.deny ?? null;
  let deny = denyOf(null);
  const failed = await editSessionPass('ship', root, (held) => {
    deny = denyOf(held);
    return deny === null ? deployStart(held, run, root, { dry: process.env.npm_config_dry_run === 'true' }) : held;
  });
  if (deny === null && failed !== null) deny = unrecorded('ship-guard', 'deploy', failed);
  if (deny !== null) writeErr(`${deny}\n`);
  return deny === null;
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
 * A session's deploy or release event, script-shell.sh's. An event of the root's deploy script is a deploy run's:
 * WORKKIT_DEPLOY its run's id (npmRun) unless it runs inside one, and where the deploy check rules (deployJudges), its
 * grant taken before the script runs (deployBegun) and given back as it fails (deployEnd); a root package.json that does
 * not parse is refused there alone. Any other event keeps the WORKKIT_DEPLOY it inherited, so a run inside a deploy run
 * belongs to it. A script a signal ended ends this process by the same signal, as `exec sh` would.
 * @param {string[]} args npm's `-c <script>`
 * @returns {Promise<number>} the exit code
 */
const deployEvent = async (args) => {
  const { root, name } = rootScriptOf(process.cwd());
  const isDeploy = isDeployEvent(name, process.env.npm_lifecycle_event);
  const judges = isDeploy && judged(root, deployJudges);
  if (judges && name === UNPARSED) {
    say(`${unparsedRoot(root)}, so this deploy cannot be judged and does not run`);
    return 1;
  }
  if (isDeploy) process.env.WORKKIT_DEPLOY ||= npmRun();
  const run = process.env.WORKKIT_DEPLOY;
  if (judges && !(await deployBegun(root, run))) return 1;
  let script;
  const rc = await plain(args, (child) => { script = child; });
  if (judges && deployEnd(process.env, args[1] ?? '', rc) === 'keep') await settleDeploy(root, run);
  if (script.signalCode) {
    for (const signal of END_SIGNALS) process.removeAllListeners(signal);
    process.kill(process.pid, script.signalCode);
  }
  return rc;
};

module.exports = { deployEvent };
