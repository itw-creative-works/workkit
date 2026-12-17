/**
 * workflow/lib/proof-dir.js: a proof run's folder, CJS: `proof/` in the kit's
 * cache folder (cacheDirOf in hooks/mods/log.js), where `workkit prove`,
 * `workkit proof red` and `workkit ship publish` each make theirs, and the
 * sweep of the old ones; and the home of its own a run hands its copy.
 * Usage: const { proofBase, proofDir, proofHome, proofEnv } = require('./proof-dir');
 */

const fs = require('fs');
const path = require('path');
const { DAY_MS } = require('./lock');
const { removeCopy } = require('./remove-copy');
const { cacheDirOf, homeOf } = require('../../hooks/mods/log.js');
const { shellEnvOf } = require('../../hooks/mods/markers.js');

// The days a run folder outlives its last change; proofDir removes older.
const PROOF_KEEP_DAYS = 1;

// git's user-level config under a home: the file, and the folder git reads with XDG_CONFIG_HOME unset or empty.
const GIT_HOME_FILE = '.gitconfig';
const GIT_XDG_FILES = ['config', 'ignore', 'attributes'].map((name) => `.config/git/${name}`);

/**
 * The folder every proof run folder lives under, `~/.cache/workkit/proof`:
 * HOME moves it, TMPDIR and WORKKIT_USER_DIR do not.
 * @returns {string}
 */
const proofBase = () => `${cacheDirOf(shellEnvOf(process.env, process.platform))}/proof`;

/** Each run folder under `base` last changed over PROOF_KEEP_DAYS ago removed, its links unlinked first (removeCopy), save one holding `live` or one that will not go. */
const sweep = (base, now) => {
  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const run = path.join(base, entry.name);
    try {
      if (now - fs.lstatSync(run).mtimeMs <= PROOF_KEEP_DAYS * DAY_MS || fs.existsSync(path.join(run, 'live'))) continue;
      removeCopy(run);
    } catch {
      // A folder the sweep cannot remove waits for a later run.
    }
  }
};

/**
 * A new run folder, `<proofBase>/<six characters>`, made after the sweep, since
 * no system cleaner reaches the cache folder. A `--live` run that could not
 * restore the live tree keeps its only copy of the live files in `live`.
 * @returns {string|null} the folder, null when none can be made
 */
const proofDir = () => {
  const base = proofBase();
  try {
    fs.mkdirSync(base, { recursive: true });
    sweep(base, Date.now());
    return fs.mkdtempSync(`${base}/`);
  } catch {
    return null;
  }
};

/**
 * The home of what a proof run starts in its copy, `<dir>/home`, gone with the
 * run folder, so a tool that finds its machine state through the home (the
 * engine address among them) reads and changes the run's. It holds only a copy of
 * git's user-level config, each part when present, every link followed, so git
 * in the copy reads the ignore rules the copy was filled by and a write never
 * lands in the caller's file; `.config/git` only with XDG_CONFIG_HOME unset or
 * empty, and an empty `.gitconfig` when the caller has none.
 * @param {string} dir a run folder proofDir made
 * @returns {string|null} the folder, null when it cannot be made or seeded
 */
const proofHome = (dir) => {
  const home = `${dir}/home`;
  const real = homeOf(shellEnvOf(process.env, process.platform));
  const parts = process.env.XDG_CONFIG_HOME ? [GIT_HOME_FILE] : [GIT_HOME_FILE, ...GIT_XDG_FILES];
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
    return home;
  } catch {
    return null;
  }
};

/**
 * The environment of a command a proof run starts in its copy: `env` with HOME
 * and USERPROFILE both `home`, on every platform, and WORKKIT_USER_DIR and
 * WORKKIT_CLAUDE_HOME removed, so each falls to its place under that home.
 * @param {object} env the caller's environment, never changed
 * @param {string} home the home proofHome made
 * @returns {object}
 */
const proofEnv = (env, home) => {
  const out = { ...env, HOME: home, USERPROFILE: home };
  delete out.WORKKIT_USER_DIR;
  delete out.WORKKIT_CLAUDE_HOME;
  return out;
};

module.exports = {
  proofBase, proofDir, proofHome, proofEnv,
};
