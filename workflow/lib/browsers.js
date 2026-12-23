/**
 * workflow/lib/browsers.js: the browsers Puppeteer and Playwright downloaded,
 * put in a proof run's own home, CJS: every folder down to a browser's program
 * folder is the run's own and every file on the way a copy; the program folder
 * alone is a link, so a download or a removal in the run stays in the run.
 * Usage: const { linkBrowsers } = require('./browsers');
 */

const fs = require('fs');
const path = require('path');

// `chromium-1234`, and `.links`: never the profiles of Playwright's browser-control server beside them.
const PLAYWRIGHT_NAMES = /^(\.links|[a-z0-9_]+-\d+)$/;

/**
 * The browser folders each library looks for under a home by default. On
 * Windows, and on Linux with XDG_CACHE_HOME set, Playwright looks where a
 * variable points, which a run finds with nothing made.
 * @param {{env?: object, platform?: string}} [machine] the process's own by default
 * @returns {{at: string, depth: number, names: RegExp|null}[]} `at` the path under a home, `depth` the
 *   folders above the program folder, `names` what a first-level name must match, null for any
 */
const browserFolders = ({ env = process.env, platform = process.platform } = {}) => {
  const folders = [{ at: '.cache/puppeteer', depth: 2, names: null }];
  const playwright = (at) => folders.push({ at, depth: 1, names: PLAYWRIGHT_NAMES });
  if (platform === 'darwin') playwright('Library/Caches/ms-playwright');
  if (platform === 'linux' && !env.XDG_CACHE_HOME) playwright('.cache/ms-playwright');
  return folders;
};

/** `from` made again at `to`: <depth> more folders real, the ones below them links, each file copied, a link to nothing left out. */
const lay = (from, to, depth, names) => {
  fs.mkdirSync(to, { recursive: true });
  for (const name of fs.readdirSync(from)) {
    if (names !== null && !names.test(name)) continue;
    const source = path.join(from, name);
    const dest = path.join(to, name);
    const stat = fs.statSync(source, { throwIfNoEntry: false });
    if (stat?.isFile()) fs.copyFileSync(source, dest, fs.constants.COPYFILE_FICLONE);
    else if (stat?.isDirectory() && depth > 0) lay(source, dest, depth - 1, null);
    // A junction needs no right on Windows; other systems ignore the type.
    else if (stat?.isDirectory()) fs.symlinkSync(source, dest, 'junction');
  }
};

/**
 * The browser folders of the home <real> made under <home>; one <real> lacks is not made.
 * @param {string} real the caller's home
 * @param {string} home the run's
 * @param {{env?: object, platform?: string}} [machine] browserFolders'
 * @throws {Error} a folder that cannot be read or made
 */
const linkBrowsers = (real, home, machine) => {
  for (const { at, depth, names } of browserFolders(machine)) {
    const from = path.join(real, at);
    if (fs.existsSync(from)) lay(from, path.join(home, at), depth, names);
  }
};

module.exports = { browserFolders, linkBrowsers };
