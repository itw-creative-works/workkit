/**
 * workflow/deploy-event.js: a session's deploy or release event, or an `npx` event that is the repo's deploy, the part of
 * npm's script shell that judges a deploy run (script-shell.js `--deploy`), loaded for such an event alone, so a test event
 * loads no judge. An event of the root's deploy script, or an npx call of the command it runs (isDeployEvent), adds npm's
 * run to WORKKIT_RUN; any other keeps the runs it inherited. Where the deploy check rules (deployJudges, docs/hooks.md
 * § Where every hook stands down), its grant is taken before the script runs and given back as it fails.
 * Usage: const { deployEvent } = require('./deploy-event');
 */

const { spawnSync } = require('./lib/run');
const { repoRoot } = require('./lib/git');
const { readIfThere } = require('./lib/read');
const { END_SIGNALS } = require('./lib/detach');
const { sayAs, writeErr } = require('./lib/say');
const { plain, addedTo } = require('./lib/npm-script');
const {
  runId, procStart, startUnread, standingRuns, withRun,
} = require('./lib/run-id');
const { sessionFacts } = require('./lib/session-pass');
const { judged } = require('./githooks/judge');
const { deployCommand, isDeployEvent } = require('../hooks/mods/deploy-command.js');
const { deployJudges } = require('../hooks/mods/gate.js');
const { heldPass, sessionPassPath } = require('../hooks/mods/markers.js');
const { endRun, takeFor } = require('../hooks/mods/owner-pass.js');
const { deployVerdict } = require('../hooks/mods/ship-guard.js');
const { UNPARSED, deployName, unparsedRoot } = require('../hooks/mods/stages.js');

const say = sayAs('script-shell');

/**
 * Whether a deploy event's end gives back what its run took (endRun): it ended non-zero, or `--dry-run` stands after `--`
 * or after an npx call's command (which reaches this event alone). npm's own `--dry-run` took nothing at the run's start.
 * @param {string} script the script text npm handed the shell, what it appended included
 * @param {number} code the script's exit code
 * @returns {boolean}
 */
const givesBack = (script, code) => code !== 0 || /\s['"]?--dry-run(?![\w-]|=false)/.test(addedTo(script));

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
 * The run's start, judged: the guard's verdict (deployVerdict) on the session's ship pass, then its grant taken (takeFor),
 * so the event runs only on the owner's word or a run's record. No file, or no session id, holds nothing, which refuses.
 * @param {object} facts sessionFacts'
 * @param {string} root the repo root
 * @param {string} run npm's run (npmRun)
 * @returns {Promise<string|null>} null where the script may run, else the refusal in the guard's words
 */
const deployDenied = async (facts, root, run) => {
  const runs = standingRuns(process.env, spawnSync);
  const refused = deployVerdict({
    held: await heldPass('ship', facts), runs: [...runs, run], root, isSession: sessionPassPath('ship', process.env) !== null,
  });
  if (refused !== null) return refused.deny;
  // npx takes npm's own --dry-run too, and runs the program for real all the same.
  const dry = process.env.npm_config_dry_run === 'true' && process.env.npm_lifecycle_event !== 'npx';
  const took = await takeFor(facts, [{
    act: 'deploy', call: 'deploy', root, run, runs, dry,
  }]);
  if (took?.context) writeErr(`${took.context}\n`);
  return took?.deny ?? null;
};

/**
 * A session's deploy or release event, or an npx call that is the repo's deploy, script-shell.sh's. Such an event is a
 * deploy run's (isDeployEvent over the root package.json): npm's run (npmRun) joins WORKKIT_RUN, and where the deploy check
 * rules (deployJudges), its grant is taken before the script runs (deployDenied) and given back as it fails (givesBack),
 * the deploy's own code never changed; an npx call's refusal says first why it is the deploy, and a root package.json that
 * does not parse is refused there alone. A script a signal ended ends this process by the same signal, as `exec sh` would.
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
  const run = isDeploy ? npmRun() : null;
  const facts = judges ? sessionFacts(root) : null;
  const deny = judges ? await deployDenied(facts, root, run) : null;
  if (deny !== null) {
    if (event === 'npx') say(`this call is the repo's deploy, since its \`${name}\` script runs \`${deployCommand(text)}\``);
    writeErr(`${deny}\n`);
    return 1;
  }
  if (isDeploy) process.env.WORKKIT_RUN = withRun(process.env, run);
  let script;
  const rc = await plain(args, (child) => { script = child; });
  if (judges && givesBack(args[1] ?? '', rc)) for (const lost of await endRun(facts, run)) say(lost);
  if (script.signalCode) {
    for (const signal of END_SIGNALS) process.removeAllListeners(signal);
    process.kill(process.pid, script.signalCode);
  }
  return rc;
};

module.exports = { deployEvent };
