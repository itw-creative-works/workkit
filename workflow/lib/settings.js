// workflow/lib/settings.js: the settings loader (hooks/mods/settings.js) bound
// to the disk, for the kit's Node scripts: the kit's defaults, the machine's file, then the repo's, merged, read with
// fs; what that merge set aside; the home slug and the site options read through it; whether a repo opted in, with the
// refusal a verb gives where it has not; a repo's own file alone, as CI reads it, and the line for one that cannot be
// read; and the roster walk, the enabled roster repos that opted in.
// Usage: const { settingsAt, faultsAt, homeSlug, siteOption, optedIn, fileFault, repoOwnSettings, repoFault, unreadableLine,
//   notParticipating, participatingRoot, rosterRoots, ROSTER_UNPARSED } = require('../lib/settings');

const path = require('path');
const {
  homeSlugOf, loadSettings, parseJson, settingsFault, settingsFaults, repoSettingsFile,
} = require('../../hooks/mods/settings.js');
const { settingsOptedIn } = require('../../hooks/mods/gate.js');
const { userDir } = require('../user-dir');
const { isFile } = require('./lock');
const { readOrNull } = require('./read');
const { nativePath } = require('./platform');

const KIT = path.join(__dirname, '..', '..');

/**
 * The merged settings of a repo root, or of the machine alone with no root.
 * @param {string|null} root the repo root
 * @param {string} [user] the machine's settings file, `<user dir>/settings.json` by default
 * @returns {object}
 * @throws {Error} when the kit's defaults are missing or do not parse
 */
const settingsAt = (root, user = path.join(userDir(), 'settings.json')) => loadSettings(readOrNull, { kit: KIT, root, user });

/**
 * settingsFaults over the files settingsAt reads: one `{ file, key, line }`
 * per layer or value the merge set aside.
 * @param {string|null} root the repo root
 * @param {string} [user] the machine's settings file, `<user dir>/settings.json` by default
 * @returns {object[]}
 * @throws {Error} when the kit's defaults are missing or do not parse
 */
const faultsAt = (root, user = path.join(userDir(), 'settings.json')) => settingsFaults(readOrNull, { kit: KIT, root, user });

/**
 * The home repo a machine folder's settings name (`site.repo`), or null when
 * it names none or no `owner/name`.
 * @param {string} workflowHome the machine folder, ~/.workkit or a fixture
 * @returns {string|null}
 */
const homeSlug = (workflowHome) => homeSlugOf(settingsAt(null, path.join(workflowHome, 'settings.json')));

/**
 * A site option of the machine's merged view as the shell's setting read
 * prints it: a string as it is, any other value as JSON, '' for none.
 * @param {string} key the option under `site`
 * @param {string} [user] the machine's settings file, settingsAt's default by default
 * @returns {string}
 * @throws {Error} when the kit's defaults are missing or do not parse
 */
const siteOption = (key, user) => {
  const value = settingsAt(null, user).site?.[key];
  if (value === null || value === undefined) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
};

/**
 * Whether a repo root opted in, by its own settings file (settingsOptedIn):
 * the rule the batch verbs, the batch feed and the ship's write verbs refuse by.
 * @param {string} root the repo root
 * @returns {boolean}
 */
const optedIn = (root) => settingsOptedIn(readOrNull(repoSettingsFile(root)));

// Why a settings file cannot be read (settingsFault), null with no file there, as the heal reads a repo's state.
const faultOf = (file) => (isFile(file) ? settingsFault(readOrNull(file)) : null);

/**
 * What is wrong with one settings file, the machine's or a repo's, after its full path.
 * @param {string} file
 * @returns {string|null} null with no such file, or a sound one
 */
const fileFault = (file) => {
  const fault = faultOf(file);
  return fault === null ? null : `${nativePath(file)} ${fault}`;
};

/**
 * A repo's own `.workkit/settings.json` alone, as CI reads it on a runner, which
 * has no machine file: no file, a blank one or `null` is no settings.
 * @param {string} root the repo root
 * @returns {{settings: object}|{fault: string}} the fault names the file
 */
const repoOwnSettings = (root) => {
  const file = repoSettingsFile(root);
  const fault = faultOf(file);
  if (fault !== null) return { fault: `.workkit/settings.json ${fault}` };
  return { settings: parseJson(readOrNull(file)) ?? {} };
};

/** fileFault of a repo's own settings file, by its root. */
const repoFault = (root) => fileFault(repoSettingsFile(root));

/**
 * The line for a repo whose state is `unreadable`, its own settings file having a fault (repoFault).
 * @param {string} root the repo root
 * @returns {string}
 */
const unreadableLine = (root) => `${repoFault(root)}, so workkit is off in this repo; fix it or remove it`;

/**
 * The line for a repo root that has not opted in, or whose settings file cannot
 * be read to tell (repoFault), saying what was not done.
 * @param {string} root the repo root
 * @param {string} undone `nothing was committed`, `there is no batch plan here`
 * @returns {string}
 */
const notParticipating = (root, undone) => {
  const fault = repoFault(root);
  return fault === null
    ? `${nativePath(root)} is not a participating repo, so ${undone}; \`workkit enable\` joins it`
    : `${fault}, so ${undone}; fix it or remove it`;
};

/**
 * A verb's repo root when it opted in, else null, said through <say>: no root is
 * the folder outside every repo, and a root that has not opted in its own line.
 * @param {string|null} root the root the verb found for its folder
 * @param {string} undone what was not done, ending both lines
 * @param {(line: string) => void} say
 * @returns {string|null}
 */
const participatingRoot = (root, undone, say) => {
  if (root === null) {
    say(`${nativePath(process.cwd())} is not inside a git repo, so ${undone}`);
    return null;
  }
  if (optedIn(root)) return root;
  say(notParticipating(root, undone));
  return null;
};

/** The fact a roster that does not parse opens its line with; each caller adds its own consequence. */
const ROSTER_UNPARSED = 'the roster does not parse';

/**
 * The roster walk (rosterRootsSync): each enabled roster repo that opted in, in
 * the roster's order; no roster file is none, and null is a roster that does not parse.
 * @returns {string[]|null}
 */
const rosterRoots = () => {
  // At the call, not at load: the cloud runner loads this file with neither beside it.
  const { rosterRootsSync } = require('../../hooks/mods/optin.js');
  const { home } = require('./records');
  return rosterRootsSync(home(), readOrNull);
};

module.exports = {
  settingsAt, faultsAt, homeSlug, siteOption, optedIn, fileFault, repoOwnSettings, repoFault, unreadableLine, notParticipating,
  participatingRoot, rosterRoots, ROSTER_UNPARSED,
};
