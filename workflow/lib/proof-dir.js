/**
 * workflow/lib/proof-dir.js: a proof run's folder, CJS: `proof/` in the kit's
 * cache folder (cacheDirOf in hooks/mods/log.js), where `workkit prove`,
 * `workkit proof red` and `workkit ship publish` each make theirs, and the
 * sweep of the old ones; and the home of its own a run hands its copy.
 * Usage: const { proofBase, proofDir, proofHome, proofEnv, sweepRuns } = require('./proof-dir');
 */

const fs = require('fs');
const path = require('path');
const { linkBrowsers } = require('./browsers');
const { markUse, inUse } = require('./in-use');
const { DAY_MS } = require('./lock');
const { REFUSED_MS } = require('./platform');
const { entriesIn } = require('./read');
const { removeCopy } = require('./remove-copy');
const { execFileSync } = require('./run');
const { settingsAt } = require('./settings');
const { cacheDirOf, homeOf } = require('../../hooks/mods/log.js');
const { shellEnvOf } = require('../../hooks/mods/markers.js');
const { proofHomeFiles } = require('../../hooks/mods/settings.js');

// The days a run folder nobody uses outlives its last change; sweepRuns removes older.
const PROOF_KEEP_DAYS = 1;

// git's user-level config under a home: the file, and the folder git reads with XDG_CONFIG_HOME unset or empty.
const GIT_HOME_FILE = '.gitconfig';
const GIT_XDG_FILES = ['config', 'ignore', 'attributes'].map((name) => `.config/git/${name}`);

// Where mkcert keeps its root certificate under a home; on Windows, and with XDG_DATA_HOME set, a variable points at it.
const MKCERT_FOLDERS = { darwin: 'Library/Application Support/mkcert', linux: '.local/share/mkcert' };

/**
 * The folder every proof run folder lives under, `~/.cache/workkit/proof`:
 * HOME moves it, TMPDIR and WORKKIT_USER_DIR do not.
 * @returns {string}
 */
const proofBase = () => `${cacheDirOf(shellEnvOf(process.env, process.platform))}/proof`;

/**
 * Each run folder nobody uses (inUse), last changed over PROOF_KEEP_DAYS ago,
 * removed, its links unlinked first (removeCopy). One holding `live` stays: a
 * `--live` run that could not restore the live tree keeps its only copy of the
 * live files there. One that will not go waits for a later sweep.
 * @param {number} now the time, in ms
 * @param {function(string): void} [say] a line for each folder removed, and each kept for its `live`
 * @throws {Error} the read error of a proof folder that cannot be read
 */
const sweepRuns = (now, say = () => {}) => {
  for (const entry of entriesIn(proofBase())) {
    if (!entry.isDirectory()) continue;
    const run = `${proofBase()}/${entry.name}`;
    try {
      if (inUse(run)) continue;
      if (fs.existsSync(`${run}/live`)) {
        say(`kept ${run} (it holds live files a proof could not put back)`);
      } else if (now - fs.lstatSync(run).mtimeMs > PROOF_KEEP_DAYS * DAY_MS) {
        removeCopy(run);
        say(`removed ${run} (its proof is over)`);
      }
    } catch (err) {
      say(`could not remove ${run}: ${err.message}`);
    }
  }
};

/**
 * A new run folder, `<proofBase>/<six characters>`, made after the sweep, since
 * no system cleaner reaches the cache folder, and marked used by this process
 * (markUse) until the folder goes.
 * @returns {string|null} the folder, null when none can be made
 */
const proofDir = () => {
  const base = proofBase();
  try {
    fs.mkdirSync(base, { recursive: true });
    sweepRuns(Date.now());
    const dir = fs.mkdtempSync(`${base}/`);
    markUse(dir);
    return dir;
  } catch {
    return null;
  }
};

/**
 * An empty, unlocked keychain in `home`, set as the default one there, so an app
 * storing a key opens no "Keychain Not Found" window. It is never named login:
 * macOS tries that one's password on the person's own account, and a wrong one
 * turns Touch ID off. HOME keeps the caller's keychain list as it is: `security`
 * adds a keychain it makes to the list of the home it reads. Throws when a step fails.
 */
const makeKeychain = (home) => {
  const file = `${home}/Library/Keychains/proof.keychain-db`;
  const options = { env: { ...process.env, HOME: home }, stdio: 'ignore' };
  // macOS notes its keychain settings in Preferences.
  for (const name of ['Preferences', 'Keychains']) fs.mkdirSync(`${home}/Library/${name}`, { recursive: true });
  execFileSync('/usr/bin/security', ['create-keychain', '-p', '', file], options);
  // With no option it never locks itself.
  execFileSync('/usr/bin/security', ['set-keychain-settings', file], options);
  execFileSync('/usr/bin/security', ['default-keychain', '-s', file], options);
};

/** proof.homeFiles of the machine's settings, below the home <real>. One that does not fit ends the run in its own line, as a refused time variable does. */
const homeFiles = (real) => {
  try {
    const files = proofHomeFiles(settingsAt(null));
    const folder = files.find((file) => fs.statSync(`${real}/${file}`, { throwIfNoEntry: false })?.isDirectory());
    if (folder !== undefined) throw new Error(`proof.homeFiles names files, and ${folder} is a folder`);
    return files;
  } catch (err) {
    throw Object.assign(err, { code: REFUSED_MS });
  }
};

/**
 * The home of what a proof run starts in its copy, `<dir>/home`, gone with the
 * run folder, so a tool that finds its machine state through the home (the
 * engine address among them) reads and changes the run's. It holds only these. Copied when
 * present, every link followed, so a write never lands in the caller's file: git's user-level
 * config, so git in the copy reads the ignore rules the copy was filled by (`.config/git` only
 * with XDG_CONFIG_HOME unset or empty, an empty `.gitconfig` when the caller has none), and
 * each file proof.homeFiles names in the machine's own settings. Linked: the caller's downloaded
 * browsers (linkBrowsers). Made, on a Mac: an empty keychain (makeKeychain).
 * @param {string} dir a run folder proofDir made
 * @returns {string|null} the folder, null when it cannot be made or seeded
 * @throws {Error} a proof.homeFiles that does not fit
 */
const proofHome = (dir) => {
  const home = `${dir}/home`;
  const real = homeOf(shellEnvOf(process.env, process.platform));
  const parts = [GIT_HOME_FILE, ...(process.env.XDG_CONFIG_HOME ? [] : GIT_XDG_FILES), ...homeFiles(real)];
  try {
    fs.mkdirSync(home);
    for (const part of parts) {
      const from = `${real}/${part}`;
      if (!fs.existsSync(from)) continue;
      fs.mkdirSync(path.dirname(`${home}/${part}`), { recursive: true });
      fs.copyFileSync(from, `${home}/${part}`);
    }
    // git sends a global write to .gitconfig whenever it exists, never to $XDG_CONFIG_HOME/git/config.
    if (!fs.existsSync(`${home}/${GIT_HOME_FILE}`)) fs.writeFileSync(`${home}/${GIT_HOME_FILE}`, '');
    linkBrowsers(real, home);
    if (process.platform === 'darwin') makeKeychain(home);
    return home;
  } catch {
    return null;
  }
};

/** The folder of the root certificate mkcert made for the caller, null where a variable says it or there is none. */
const mkcertFolder = (env) => {
  const at = MKCERT_FOLDERS[process.platform];
  if (!at || env.CAROOT || env.XDG_DATA_HOME) return null;
  const folder = `${homeOf(shellEnvOf(env, process.platform))}/${at}`;
  return fs.existsSync(`${folder}/rootCA.pem`) ? folder : null;
};

/**
 * The environment of a command a proof run starts in its copy: `env` with HOME
 * and USERPROFILE both `home`, on every platform, and WORKKIT_USER_DIR and
 * WORKKIT_CLAUDE_HOME removed, so each falls to its place under that home. In an
 * empty home mkcert would make a new root certificate and ask for an administrator
 * to trust it, so it gets the caller's own (CAROOT), and puts none in any trust store.
 * @param {object} env the caller's environment, never changed
 * @param {string} home the home proofHome made
 * @returns {object}
 */
const proofEnv = (env, home) => {
  const root = mkcertFolder(env);
  const out = {
    ...env, HOME: home, USERPROFILE: home, TRUST_STORES: 'none', ...(root && { CAROOT: root }),
  };
  delete out.WORKKIT_USER_DIR;
  delete out.WORKKIT_CLAUDE_HOME;
  return out;
};

module.exports = {
  proofBase, proofDir, proofHome, proofEnv, sweepRuns,
};
