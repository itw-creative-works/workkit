// The ship hooks: the commands declared under `hooks.<event>` in the repo's
// merged settings (the kit defaults, then the machine's, then its tracked `.workkit/settings.json`),
// each run through `bash -c` from the repo root in order, stopping at the first
// failure, with the five context variables hookEnv builds. The ship's steps run
// them: commit.js, push.js, release.js, cut.js, publish.js, deploy.js and end.js.
// Usage: const { EVENTS, hookEnv, runHooks } = require('./hooks');

const { spawnSync } = require('../lib/run');
const { faultsUnder, repoSettingsFile } = require('../../hooks/mods/settings.js');
const { sayAs, endOf } = require('../lib/say');
const { settingsAt, faultsAt } = require('../lib/settings');
const { isCloud } = require('../lib/cloud');
const { isShallow } = require('../lib/git');
const { repoSlug } = require('../changelog/changelog-links');
const { HooksError, commandsOf } = require('./entries');
const { previousTag } = require('./release-commits');

// The events the ship runs; every known event, ciSetup and ciPostInstall (CI's)
// included, has its default in defaults/settings.json.
const EVENTS = [
  'beforeRelease', 'afterRelease', 'beforePublish', 'afterPublish', 'beforeDeploy', 'afterDeploy',
  'afterCommit', 'afterPush', 'afterShip',
];
const SETTINGS = '.workkit/settings.json';

const say = sayAs('ship-hooks');

/**
 * The repo's merged settings; a missing or empty file of its own declares
 * nothing. The loader takes a repo file that is no JSON object, or a hooks
 * value that is no object, as adding nothing, so its faults say them:
 * `misshapen` names the first such hooks key and its file.
 * @returns {{settings: object, misshapen: string|null}}
 * @throws {HooksError} when the repo's own file is no JSON object
 */
const readSettings = (root, event) => {
  const file = repoSettingsFile(root);
  const faults = faultsAt(root);
  if (faults.some((fault) => fault.key === null && fault.file === file)) {
    throw new HooksError(`${SETTINGS} is not a JSON object, so no ${event} hook ran`);
  }
  const [hooks] = faultsUnder(faults, 'hooks');
  const misshapen = hooks ? `${hooks.key} in ${hooks.file === file ? SETTINGS : hooks.file}` : null;
  return { settings: settingsAt(root), misshapen };
};

/**
 * The hooks' environment: this process's, each of the five context variables
 * set to this run's value, or dropped when it has none, so no outer value leaks in.
 * A variable with no value stays unset, never empty. A shallow clone with no
 * previous tag gets its line, since the release commit below may lie past its history.
 * @param {string} root - the repo root
 * @param {string} event - one of EVENTS
 * @param {string|null} version - the version the step ships, or null for none
 * @returns {object} WORKKIT_EVENT, WORKKIT_REPO (`owner/name`, a GitHub origin's),
 *   and with a version WORKKIT_VERSION, WORKKIT_TAG and WORKKIT_PREVIOUS_TAG (previousTag)
 */
const hookEnv = (root, event, version) => {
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
  };
  const env = { ...process.env };
  for (const [name, value] of Object.entries(context)) {
    if (value) env[name] = value;
    else delete env[name];
  }
  return env;
};

/**
 * Run the entries in order from the root; the first failure stops them.
 * A cloud session skips a `local` entry with its line and runs the rest.
 */
const runCommands = (root, event, entries, version) => {
  const cloud = isCloud();
  const env = hookEnv(root, event, version);
  for (const [i, { command, local }] of entries.entries()) {
    const step = `${event} [${i + 1}/${entries.length}] ${command}`;
    if (local && cloud) {
      say(`${step} skipped: local only, this is a cloud session`);
      continue;
    }
    say(step);
    const res = spawnSync('bash', ['-c', command], { cwd: root, stdio: 'inherit', env });
    if (res.status !== 0) {
      say(`${event} ${command} ${endOf(res)}`);
      return 1;
    }
  }
  return 0;
};

/**
 * Run a repo's hooks for one event. Nothing runs unless the repo's own
 * settings say `"enabled": true`.
 * @param {string} root - the repo root
 * @param {string} event - one of EVENTS
 * @param {string|null} [version] - the version the step ships, each hook's WORKKIT_VERSION (hookEnv)
 * @returns {number} 0 every hook passed or none ran, 1 a hook failed or the declaration could not be read
 */
const runHooks = (root, event, version = null) => {
  if (!EVENTS.includes(event)) throw new Error(`ship-hooks: ${event} is not an event; the events are ${EVENTS.join(', ')}`);
  try {
    const { settings, misshapen } = readSettings(root, event);
    // The merged view's `enabled` is the repo file's own (loadSettings).
    if (settings.enabled !== true) {
      const declared = settings.hooks[event];
      if (!(Array.isArray(declared) && declared.length === 0)) {
        say(`${event}: hooks run only where ${SETTINGS} says "enabled": true`);
      }
      return 0;
    }
    if (misshapen) throw new HooksError(`${misshapen} is not an object, so no ${event} hook ran`);
    const entries = commandsOf(settings, event);
    if (entries.length === 0) {
      say(`no ${event} hooks`);
      return 0;
    }
    return runCommands(root, event, entries, version);
  } catch (err) {
    if (!(err instanceof HooksError)) throw err;
    say(err.message);
    return 1;
  }
};

module.exports = { EVENTS, hookEnv, runHooks };
