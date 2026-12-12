// workflow/user-dir.js: the machine's own workkit folder, for the engine.
// Beyond Node it requires lib/platform.js alone, so the engine stays self-contained.
// Usage: const { userDir, homeUserDir, towerDir, WORKKIT_DIR, USER_SETTINGS_SEED, USER_REPOS_SEED } = require('./user-dir');

const os = require('os');
const path = require('path');
const { nativePath } = require('./lib/platform');

// The folder's name, in a home and in every repo alike.
const WORKKIT_DIR = '.workkit';

// The first text of the folder's settings file and roster, whoever writes them.
const USER_SETTINGS_SEED = '{}\n';
const USER_REPOS_SEED = '{\n  "repos": {}\n}\n';

/**
 * The folder under <home>, WORKKIT_USER_DIR never read: the roster readers resolve
 * through os.homedir() alone, which is why jobs/morning.js pins WORKKIT_USER_DIR there.
 * @param {string} [home] overrides os.homedir()
 * @returns {string}
 */
const homeUserDir = (home) => path.join(home || os.homedir(), WORKKIT_DIR);

/**
 * The folder, WORKKIT_USER_DIR first, else ~/.workkit, the variable
 * read in its native spelling (nativePath), so a Git Bash `/c/...` is `C:/...`.
 * @param {string} [home] overrides os.homedir() for the default
 * @returns {string}
 * @throws {Error} nativePath's, when WORKKIT_USER_DIR cannot be read
 */
const userDir = (home) => (process.env.WORKKIT_USER_DIR
  ? nativePath(process.env.WORKKIT_USER_DIR, { variable: 'WORKKIT_USER_DIR' })
  : homeUserDir(home));

/**
 * The tower clone, the one git repo in the machine folder.
 * @param {string} [dir] the machine folder, userDir() by default
 * @returns {string}
 */
const towerDir = (dir = userDir()) => path.join(dir, 'tower');

module.exports = {
  userDir, homeUserDir, towerDir, WORKKIT_DIR, USER_SETTINGS_SEED, USER_REPOS_SEED,
};
