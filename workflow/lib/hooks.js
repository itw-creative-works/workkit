// workflow/lib/hooks.js: the one hook mechanism. Every event, a command's, a ship
// stage's, CI's or a cloud test run's, runs the commands declared under `hooks.<event>`
// in the repo's merged settings (the kit defaults, then the machine's, then its tracked
// `.workkit/settings.json`), each through `bash -c` from the repo root in order,
// stopping at the first failure, with the context variables hookEnv builds.
// withHooks wraps a command's run in its before<Name> and after<Name>.
// Usage: const { EVENTS, runHooks, withHooks } = require('../lib/hooks');

const { spawnSync } = require('./run');
const { faultsUnder, repoSettingsFile } = require('../../hooks/mods/settings.js');
const { andList } = require('../../hooks/mods/text.js');
const { sayAs, endOf, writeOut } = require('./say');
const { settingsAt, faultsAt, optedIn } = require('./settings');
const { isCloud, inActions } = require('./cloud');
const { isShallow } = require('./git');
const { repoSlug } = require('../changelog/changelog-links');
const { HooksError, commandsOf } = require('./hook-entries');
const { previousTag } = require('../ship/release-commits');
const { commandEvents, eventName } = require('../../hooks/mods/commands.js');
const { STAGES } = require('../../hooks/mods/stages.js');

// CI's dependency install, the one event no command or stage fires.
const CI_NAMES = ['Install'];

// A test run that started cloud sessions (workflow/cloud/send.js), the one event with no before.
const CLOUD_TEST = 'afterCloudTest';

// Every event, each <Name> as its before and after: the commands' (COMMANDS), the
// ship stages' and CI's, then CLOUD_TEST; defaults/settings.json holds each one's [].
const EVENTS = [...[...commandEvents(), ...STAGES.map((stage) => eventName('', stage)), ...CI_NAMES]
  .flatMap((name) => [eventName('before', name), eventName('after', name)]), CLOUD_TEST];
const SETTINGS = '.workkit/settings.json';
const PLATFORM = process.platform;

const say = sayAs('hooks');

/**
 * The first hooks key the settings merge set aside as no object, with its
 * file, or null: the loader takes such a value as adding nothing, so only its
 * faults say it.
 * @param {string} root - the repo root
 * @returns {string|null}
 */
const misshapenHooks = (root) => {
  const [hooks] = faultsUnder(faultsAt(root), 'hooks');
  if (!hooks) return null;
  return `${hooks.key} in ${hooks.file === repoSettingsFile(root) ? SETTINGS : hooks.file}`;
};

/**
 * The hooks' environment: this process's, each of the six context variables
 * set to this run's value, or dropped when it has none, so no outer value leaks in.
 * A variable with no value stays unset, never empty. A shallow clone with no
 * previous tag gets its line, since the release commit below may lie past its history.
 * @param {string} root - the repo root
 * @param {string} event - one of EVENTS
 * @param {string|null} version - the version the step ships, or null for none
 * @param {string[]} sessions - WORKKIT_CLOUD_SESSIONS, CLOUD_TEST's cloud sessions by id, a space between two
 * @returns {object} WORKKIT_EVENT, WORKKIT_REPO (`owner/name`, a GitHub origin's),
 *   and with a version WORKKIT_VERSION, WORKKIT_TAG and WORKKIT_PREVIOUS_TAG (previousTag)
 */
const hookEnv = (root, event, version, sessions) => {
  const previous = version ? previousTag(root, version) : null;
  if (version && previous === null && isShallow(root)) {
    say('this clone is shallow, so WORKKIT_PREVIOUS_TAG is unset; git fetch --unshallow gives the hooks the full history');
  }
  const context = {
    WORKKIT_EVENT: event,
    WORKKIT_REPO: repoSlug(root),
    WORKKIT_VERSION: version,
    WORKKIT_TAG: version ? `v${version}` : null,
    WORKKIT_PREVIOUS_TAG: previous,
    WORKKIT_CLOUD_SESSIONS: sessions.join(' '),
  };
  const env = { ...process.env };
  for (const [name, value] of Object.entries(context)) {
    if (value) env[name] = value;
    else delete env[name];
  }
  return env;
};

/** Why a `local` entry does not run here, or null on the developer's machine. */
const notLocal = () => {
  if (isCloud()) return 'this is a cloud session';
  return inActions() ? 'this is CI' : null;
};

/**
 * One hook's command run to its end by bash. Past `timeout` it is killed, and
 * off Windows its whole group with it, so nothing it started holds the caller's output.
 * @returns {string|null} why it failed, the words after the command in its line; null when it passed
 */
const runCommand = (command, options, timeout) => {
  const ownGroup = PLATFORM !== 'win32';
  const res = spawnSync('bash', ['-c', command], { ...options, ...(timeout && { timeout, killSignal: 'SIGKILL', detached: ownGroup }) });
  if (res.error?.code !== 'ETIMEDOUT') return res.status === 0 ? null : endOf(res);
  if (ownGroup) {
    try {
      process.kill(-res.pid, 'SIGKILL');
    } catch (err) {
      // Its last member ended with it: no group is left to end.
      if (err.code !== 'ESRCH') throw err;
    }
  }
  return `took longer than ${timeout / 1000} s, so it was ended`;
};

/**
 * Run the entries in order from the root; the first failure stops them, or is told once all have run where it `goesOn`. A
 * cloud session and CI skip a `local` entry with its line and run the rest; in
 * GitHub Actions each command's output folds under its own group.
 */
const runCommands = (root, event, entries, version, { sessions = [], timeout, goesOn = false }) => {
  const away = notLocal();
  const fold = inActions();
  const env = hookEnv(root, event, version, sessions);
  let code = 0;
  for (const [i, { command, local }] of entries.entries()) {
    const step = `${event} [${i + 1}/${entries.length}] ${command}`;
    if (local && away) {
      say(`${step} skipped: local only, ${away}`);
      continue;
    }
    say(step);
    // On stdout, so the markers land in order with the command's own output.
    if (fold) writeOut(`::group::${command}\n`);
    const failed = runCommand(command, { cwd: root, stdio: 'inherit', env }, timeout);
    if (fold) writeOut('::endgroup::\n');
    if (failed !== null) {
      say(`${event} ${command} ${failed}`);
      code = 1;
      if (!goesOn) break;
    }
  }
  return code;
};

/**
 * Run a repo's hooks for one event. Nothing runs unless the repo's own file
 * parses and says `"enabled": true` (optedIn, the kit's one opt-in reader).
 * @param {string} root - the repo root
 * @param {string} event - one of EVENTS
 * @param {string|null} [version] - the version the step ships, each hook's WORKKIT_VERSION (hookEnv)
 * @param {{sessions?: string[], timeout?: number, goesOn?: boolean}} [options] - the cloud sessions a test run started, each hook's
 *   WORKKIT_CLOUD_SESSIONS; the ms one command may take, no limit by default; and whether the ones after a failed one run too
 * @returns {number} 0 every hook passed or none ran, 1 a hook failed or the declaration could not be read
 */
const runHooks = (root, event, version = null, options = {}) => {
  if (!EVENTS.includes(event)) throw new Error(`hooks: ${event} is not an event; the events are ${andList(EVENTS)}`);
  if (!optedIn(root)) {
    const declared = settingsAt(root).hooks[event];
    if (!(Array.isArray(declared) && declared.length === 0)) {
      say(`${event}: hooks run only where ${SETTINGS} says "enabled": true`);
    }
    return 0;
  }
  try {
    const misshapen = misshapenHooks(root);
    if (misshapen) throw new HooksError(`${misshapen} is not an object, so no ${event} hook ran`);
    const entries = commandsOf(settingsAt(root), event);
    return entries.length === 0 ? 0 : runCommands(root, event, entries, version, options);
  } catch (err) {
    if (!(err instanceof HooksError)) throw err;
    say(err.message);
    return 1;
  }
};

/**
 * A command's run between its hooks: before<name>, then <work>, then after<name>
 * once the work exits 0.
 * @param {string} root - the repo root the command runs in
 * @param {string} name - the event's <Name> (`IssueComment`, `Ship`)
 * @param {() => (number|Promise<number>)} work - the command's run, answering its code
 * @param {string|null} [version] - the version the run ships, both hooks' WORKKIT_VERSION (hookEnv)
 * @returns {Promise<number>} the work's code; 1 after a failed hook's line, and
 *   a failed before<name> means the work never ran
 */
const withHooks = async (root, name, work, version = null) => {
  if (runHooks(root, eventName('before', name), version) !== 0) return 1;
  const code = await work();
  if (code !== 0) return code;
  return runHooks(root, eventName('after', name), version);
};

module.exports = {
  EVENTS, runHooks, withHooks,
};
