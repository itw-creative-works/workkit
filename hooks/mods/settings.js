/**
 * hooks/mods/settings.js: the one settings loader, the kit defaults under the
 * machine's file under the repo's (workflow/README.md § The two settings
 * files), for the mods and the engine's Node scripts alike, and the
 * autoEnable, findings.file, commit.attribution and docs.bullets predicates, the
 * docs.paths, tests.check, proof.homeFiles, tests.cloud, snapshot.keepDays and batch caps readers and the two
 * sentences read through it: a finding's route (findingsRoute) and the owner's level (askRule).
 */

import { userDirOf } from './log.js';

/**
 * Text as JSON, null when it is absent or does not parse: the module's one
 * safe parse, settings files and gh's answers alike.
 * @param {string|null} text the file's text
 * @returns {*}
 */
export function parseJson(text) {
  if (typeof text !== 'string') return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Whether a value is a plain object: not null, not an array.
 * @param {*} value the value
 * @returns {boolean}
 */
export const isPlain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Why a settings file's text cannot be read, the words that follow the file's name in a line.
 * @param {string|null|undefined} text the file's text, null when it cannot be opened
 * @returns {string|null} `cannot be opened`, `is not valid JSON: ` with the parser's words on one line, or `is not a
 *   JSON object`; null for a text that is blank, `null` or a JSON object
 */
export function settingsFault(text) {
  if (typeof text !== 'string') return 'cannot be opened';
  if (text.trim() === '') return null;
  let value;
  try {
    value = JSON.parse(text);
  } catch (err) {
    return `is not valid JSON: ${err.message.replace(/\s+/g, ' ')}`;
  }
  return value === null || isPlain(value) ? null : 'is not a JSON object';
}

// The fault of a value set aside at the dotted `key` of `file`.
const keyFault = (file, key) => ({ file, key, line: `${file}: ${key} is not an object, so the value below it stands` });

// Objects merge key by key; a null, absent or non-object value over an object
// leaves the lower one's, so no layer blanks a block of defaults; any other
// value, an array included, replaces it. Each non-null value so set aside is
// pushed on `faults` as `{ file, key, line }`, key the dotted path.
const mergeLayer = (base, over, faults, file, prefix = '') => {
  if (!isPlain(over)) return base;
  const out = { ...base };
  for (const [key, value] of Object.entries(over)) {
    if (value === null || value === undefined) continue;
    if (isPlain(out[key])) {
      if (isPlain(value)) out[key] = mergeLayer(out[key], value, faults, file, `${prefix}${key}.`);
      else faults.push(keyFault(file, `${prefix}${key}`));
    } else {
      out[key] = value;
    }
  }
  return out;
};

// A layer file's parse, its fault (settingsFault) pushed on `faults`, key null:
// such a file adds nothing. No text at all is an absent layer, no fault.
const layerOf = (text, file, faults) => {
  const fault = typeof text === 'string' ? settingsFault(text) : null;
  if (fault !== null) faults.push({ file, key: null, line: `${file} ${fault}, so it adds nothing` });
  return parseJson(text);
};

// The three texts as one view: the kit defaults, the machine file, the repo
// file, each beating the one before; `enabled` is the repo file's alone. The
// faults are every layer and value the merge set aside, in walk order.
const mergedView = ([file, userFile, repoFile], [defaultsText, userText, repoText]) => {
  const defaults = parseJson(defaultsText);
  if (!isPlain(defaults)) {
    throw new Error(`workkit: the kit's settings defaults ${file} ${defaultsText === null ? 'is missing' : 'is not a JSON object'}; reinstall the kit`);
  }
  const faults = [];
  const user = layerOf(userText, userFile, faults);
  const below = mergeLayer(defaults, user, faults, userFile);
  const repo = layerOf(repoText, repoFile, faults);
  const view = mergeLayer(below, repo, faults, repoFile);
  const own = isPlain(repo) ? repo.enabled : undefined;
  return { view: { ...view, enabled: own ?? defaults.enabled }, faults };
};

/**
 * The repo's own settings file at a root, the one spelling the loader reads
 * and its fault lines name.
 * @param {string} root the repo root
 * @returns {string}
 */
export const repoSettingsFile = (root) => `${root}/.workkit/settings.json`;

/** The repo's committed add-ons folder, one `<name>.md` per kit agent, from the repo root. */
export const ADDONS_DIR = '.workkit/agents';

/** The repo's ignored folder of everything the agents keep, from the repo root. */
export const STATE_DIR = '.workkit/state';

/** A work folder's session queue file, by its name in the folder (workFolder in work.js). */
export const SESSION_NAME = 'session.md';

// The three files read and walked once: mergedView's answer, a promise of it
// when `read` is async.
const walk = (read, { kit, root, user }) => {
  const files = [`${kit}/defaults/settings.json`, user, root ? repoSettingsFile(root) : null];
  const texts = [read(files[0]), read(user), root ? read(files[2]) : null];
  return texts.some((t) => typeof t?.then === 'function')
    ? Promise.all(texts).then((done) => mergedView(files, done))
    : mergedView(files, texts);
};

// `fn` of a walk's answer, a promise of it when the walk is one.
const after = (walked, fn) => (typeof walked?.then === 'function' ? walked.then(fn) : fn(walked));

/**
 * The settings every reader sees: `<kit>/defaults/settings.json`, then the
 * machine's file, then the `.workkit/settings.json` at `root`, merged key by
 * key (docs/project-state.md § The model). A layer that is absent or does not
 * parse adds nothing, the second named by settingsFaults; missing or broken
 * defaults throw, naming the file.
 * @param {function} read a file's text or null, sync (fs) or async (io.read)
 * @param {{kit: string, root: string|null, user: string}} where the kit root,
 *   the repo root (null outside a repo), the machine file's path
 * @returns {object|Promise<object>} the merged view, a promise when `read` is async
 */
export function loadSettings(read, where) {
  return after(walk(read, where), ({ view }) => view);
}

/**
 * What the merge loadSettings makes set aside, one `{ file, key, line }` each:
 * a layer file whose text has a fault (settingsFault; key null), and a non-null
 * value that is no object where the layers below hold one (key its dotted path). `line` is the sentence naming it. Missing or broken defaults throw.
 * @param {function} read a file's text or null, sync (fs) or async (io.read)
 * @param {{kit: string, root: string|null, user: string}} where as loadSettings takes it
 * @returns {object[]|Promise<object[]>} the faults, a promise when `read` is async
 */
export function settingsFaults(read, where) {
  return after(walk(read, where), ({ faults }) => faults);
}

/**
 * The settingsFaults faults whose key is `prefix` or under `prefix.`, in order;
 * a whole-file fault has no key, so none of them.
 * @param {object[]} faults settingsFaults' answer
 * @param {string} prefix a dotted key
 * @returns {object[]}
 */
export function faultsUnder(faults, prefix) {
  return faults.filter(({ key }) => key !== null && (key === prefix || key.startsWith(`${prefix}.`)));
}

// The files a mod's io reads its settings from: the machine file the one under the user dir.
const whereOf = (root, env, pluginRoot) => ({ kit: pluginRoot, root, user: `${userDirOf(env)}/settings.json` });

/**
 * The merged settings of a repo root through the hooks' io, the machine file
 * the one under the user dir.
 * @param {string|null} root the repo root, null for none
 * @param {object} env the variables the module read
 * @param {{read: function, pluginRoot: string}} io a file's text, the kit root
 * @returns {Promise<object>}
 */
export async function rootSettings(root, env, { read, pluginRoot }) {
  return loadSettings(read, whereOf(root, env, pluginRoot));
}

/**
 * settingsFaults of a repo root through the hooks' io, as rootSettings reads it.
 * @param {string|null} root the repo root, null for none
 * @param {object} env the variables the module read
 * @param {{read: function, pluginRoot: string}} io a file's text, the kit root
 * @returns {Promise<object[]>}
 */
export async function rootFaults(root, env, { read, pluginRoot }) {
  return settingsFaults(read, whereOf(root, env, pluginRoot));
}

/**
 * The merged settings for a folder: rootSettings of the repo holding it.
 * @param {string|null} cwd the folder
 * @param {object} env the variables the module read
 * @param {{top: function, read: function, pluginRoot: string}} io the git root asked from a folder, a file's text, the kit root
 * @returns {Promise<object>}
 */
export async function settingsOf(cwd, env, io) {
  return rootSettings(cwd ? await io.top(cwd) : null, env, io);
}

/**
 * The home repo the merged settings name (`site.repo`), null unless it is an
 * `owner/name` string: the one rule every home-slug reader applies.
 * @param {object} settings the merged view (loadSettings)
 * @returns {string|null}
 */
export function homeSlugOf(settings) {
  const repo = settings.site?.repo;
  return typeof repo === 'string' && repo.includes('/') ? repo : null;
}

/**
 * Whether autoEnable is on, so workflow:standards sets workkit up in every repo
 * that has not answered: off unless the machine's file says true
 * (docs/project-state.md § The model).
 * @param {object} settings the merged view with no repo root (rootSettings(null, ...)), so no repo's own file turns it on
 * @returns {boolean}
 */
export function autoEnableOn(settings) {
  return settings.autoEnable === true;
}

// The cloud brief's workflow on the home repo, as the runner seed names it.
export const BRIEF_WORKFLOW = 'workkit-brief.yml';

/**
 * Whether findings.file is on: off unless a settings file says true
 * (docs/project-state.md § How big is one issue).
 * @param {object} settings the merged view (loadSettings)
 * @returns {boolean}
 */
export function findingsOn(settings) {
  return String(settings.findings?.file) === 'true';
}

/**
 * Whether commit.attribution is off: on unless a settings file says false
 * (docs/hooks.md § safety:commit-attribution).
 * @param {object} settings the merged view (loadSettings)
 * @returns {boolean}
 */
export function attributionOff(settings) {
  return String(settings.commit?.attribution) === 'false';
}

/**
 * Whether docs.bullets is on: off unless a settings file says true
 * (docs/hooks.md § docs:board-guard).
 * @param {object} settings the merged view (loadSettings)
 * @returns {boolean}
 */
export function bulletsOn(settings) {
  return String(settings.docs?.bullets) === 'true';
}

/**
 * The repo's log folder, the `logs.dir` setting walked to a path from the
 * root ('' the root itself, empty read as `.workkit/logs`).
 * @param {object} settings the merged view (loadSettings)
 * @returns {{dir: string}|{error: string}} the folder, or the line naming the key
 */
export function logDirOf(settings) {
  const raw = settings.logs?.dir;
  const value = (typeof raw === 'string' ? raw : raw == null ? '' : JSON.stringify(raw)) || '.workkit/logs';
  const error = { error: `workkit: logs.dir must be a folder inside the repo, written from its root (got ${value})` };
  if (/^([/\\]|[A-Za-z]:)/.test(value)) return error;
  const kept = [];
  for (const part of value.replace(/\\/g, '/').split('/')) {
    if (part === '' || part === '.') continue;
    if (part !== '..') kept.push(part);
    else if (kept.length === 0) return error;
    else kept.pop();
  }
  return { dir: kept.join('/') };
}

/**
 * The doc set docs.paths names, the paths from the repo root the markdown
 * shape check judges (docs/hooks.md § docs:board-guard), or null when the
 * value is not an array of strings or an entry can match nothing: one ending
 * in neither `/` nor `.md`, starting with `/`, or holding a backslash.
 * @param {object} settings the merged view (loadSettings)
 * @returns {string[]|null}
 */
export function shapePaths(settings) {
  const paths = settings.docs?.paths;
  const usable = (path) => typeof path === 'string' && (path.endsWith('/') || path.endsWith('.md'))
    && !path.startsWith('/') && !path.includes('\\');
  return Array.isArray(paths) && paths.every(usable) ? paths : null;
}

// A setting's value as a refusal names it: its JSON form, or as written when it
// is a number JSON cannot spell (Infinity).
const shownValue = (value) => (typeof value === 'number' ? String(value) : JSON.stringify(value));

/**
 * The minutes between a supervised run's checks, tests.check (docs/tests.md
 * § The checks).
 * @param {object} settings the merged view (loadSettings)
 * @returns {number}
 * @throws {Error} when the value is not a finite number above 0, naming it (shownValue)
 */
export function checkMinutes(settings) {
  const minutes = settings.tests?.check;
  if (typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0) return minutes;
  throw new Error(`tests.check must be a number of minutes above 0 (got ${shownValue(minutes)})`);
}

/** Whether a value is the path of something below a folder, written from that folder. */
const isBelow = (value) => typeof value === 'string' && value !== '' && !/^(?:[/\\~]|[A-Za-z]:)/.test(value) && !value.split(/[/\\]/).includes('..');

/**
 * The files of the person's home a proof run's own home gets a copy of, proof.homeFiles
 * (docs/project-state.md § The model, the settings bullet).
 * @param {object} settings the merged view (loadSettings)
 * @returns {string[]} each a path from the home
 * @throws {Error} a value that is no list of such paths, naming it (shownValue)
 */
export function proofHomeFiles(settings) {
  const files = settings.proof?.homeFiles;
  if (Array.isArray(files) && files.every(isBelow)) return files;
  throw new Error(`proof.homeFiles must be a list of files below your home, each written from there (got ${shownValue(files)})`);
}

const CLOUD_WHEN = ['never', 'busy', 'always'];

// Each tests.cloud setting: whether a value fits, and what one must be.
const CLOUD_TESTS = {
  provider: [(value) => typeof value === 'string' && value !== '', 'the name of a cloud'],
  when: [(value) => CLOUD_WHEN.includes(value), 'never, busy or always'],
  minutes: [(value) => Number.isFinite(value) && value > 0, 'a number of minutes above 0'],
  load: [(value) => Number.isFinite(value) && value > 0, 'a number above 0'],
  parts: [(value) => Number.isInteger(value) && value >= 1 && value <= 30, 'a whole number from 1 to 30'],
  maxPerHour: [(value) => Number.isInteger(value) && value > 0, 'a whole number above 0'],
};

/**
 * When a long test run goes to cloud sessions and in how many, tests.cloud
 * (docs/tests.md § A run in the cloud).
 * @param {object} settings the merged view (loadSettings)
 * @returns {{provider: string, when: 'never'|'busy'|'always', minutes: number, load: number, parts: number, maxPerHour: number}} which
 *   names a provider can be is its own file's to say (workflow/cloud/provider.js)
 * @throws {Error} the first value that does not fit, naming it (shownValue)
 */
export function cloudTests(settings) {
  const cloud = settings.tests?.cloud;
  return Object.fromEntries(Object.entries(CLOUD_TESTS).map(([key, [fits, what]]) => {
    const value = cloud?.[key];
    if (!fits(value)) throw new Error(`tests.cloud.${key} must be ${what} (got ${shownValue(value)})`);
    return [key, value];
  }));
}

/**
 * The days the daily cleanup keeps a snapshot nobody claimed, snapshot.keepDays
 * (docs/hooks.md § workflow:snapshot).
 * @param {object} settings the merged view (loadSettings)
 * @returns {number|null} null for `false`, no age limit
 * @throws {Error} when the value is neither `false` nor a finite number above 0, naming it (shownValue)
 */
export function snapshotDays(settings) {
  const days = settings.snapshot?.keepDays;
  if (days === false) return null;
  if (Number.isFinite(days) && days > 0) return days;
  throw new Error(`snapshot.keepDays must be a number of days above 0, or false (got ${shownValue(days)})`);
}

/**
 * One cap of the batch plan, batch.<key>; a claim reads maxSize alone.
 * @param {object} settings the merged view (loadSettings)
 * @param {'maxBatches'|'maxSize'} key
 * @returns {number}
 * @throws {Error} when the value is not a whole number above 0, naming it (shownValue)
 */
export function batchCap(settings, key) {
  const value = settings.batch?.[key];
  if (Number.isInteger(value) && value > 0) return value;
  throw new Error(`batch.${key} must be a whole number above 0 (got ${shownValue(value)})`);
}

/**
 * The batch plan's two caps, batch.maxBatches and batch.maxSize
 * (docs/hooks.md § workflow:batch, the add).
 * @param {object} settings the merged view (loadSettings)
 * @returns {{maxBatches: number, maxSize: number}}
 * @throws {Error} the first bad one, maxBatches first (batchCap)
 */
export const batchCaps = (settings) => ({ maxBatches: batchCap(settings, 'maxBatches'), maxSize: batchCap(settings, 'maxSize') });

/**
 * The one sentence naming where a finding outside the issue in hand goes: a
 * status:inbox issue while findings.file is on, said in chat under 🧭 Findings
 * for the owner to answer file or drop while it is off.
 * @param {object} settings the merged view (loadSettings)
 * @returns {string}
 */
export function findingsRoute(settings) {
  return findingsOn(settings)
    ? 'File a finding as a status:inbox issue with gh instead; where GitHub cannot be reached, put it in chat and let the owner decide.'
    : 'Say findings in chat under 🧭 Findings instead, one bullet each, for the owner to answer file or drop; file nothing on your own.';
}

// The levels decisions.ask takes; what each one asks is docs/project-state.md § Who decides.
const ASK_LEVELS = ['all', 'some', 'few'];

/**
 * The one sentence naming how often the owner is asked, decisions.ask, and the
 * home of the rule. A value that is no level asks him every choice and says so;
 * it never throws, since that would drop the manager's whole reminder.
 * @param {object} settings the merged view (loadSettings)
 * @returns {string}
 */
export function askRule(settings) {
  const level = settings.decisions?.ask;
  return ASK_LEVELS.includes(level)
    ? `decisions.ask is ${level}: ask the owner by docs/project-state.md § Who decides.`
    : `decisions.ask must be all, some or few (got ${shownValue(level)}), so ask the owner every choice and tell him (docs/project-state.md § Who decides).`;
}
