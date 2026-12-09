/**
 * workflow/lib/repo.js: what a repo is, for the kit's Node scripts: its origin
 * slug, whether it is a checkout of the kit itself (and the file that tells),
 * and whether its package.json takes the kit's test runner.
 * Usage: const { repoSlug, KIT_FILE, isKitCheckout, hasCorePackage } = require('../lib/repo');
 */

const path = require('path');
const { gitIn, repoRoot } = require('./git');
const { isFile } = require('./lock');
const { readJsonOrNull } = require('./read');
const { slugFromRemote } = require('../slug');

// The file only the kit's own tree holds, its command, by its path from the
// tree's top; the kit's CI copy (.github/scripts/ci-kit.js) checks the same path.
const KIT_FILE = 'workflow/workkit.js';

/**
 * The origin slug of the git working tree at `dir`, `''` when
 * it has none.
 * @param {string} [dir] the cwd by default
 * @returns {string}
 */
const repoSlug = (dir = '.') => {
  const res = gitIn(dir, ['remote', 'get-url', 'origin'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  return res.status === 0 ? slugFromRemote(res.stdout) ?? '' : '';
};

/**
 * Whether `dir` lies in a git working tree whose top holds KIT_FILE: a checkout
 * of the kit itself, under any origin or none. A copy outside git is not one.
 * @param {string} dir
 * @returns {boolean}
 */
const isKitCheckout = (dir) => {
  const top = dir ? repoRoot(dir) : null;
  return top !== null && isFile(path.join(top, KIT_FILE));
};

/**
 * Whether `<dir>/package.json` names workkit-core, the kit's test runner, in
 * its devDependencies; an absent or null devDependencies is none.
 * @param {string} [dir] the cwd by default
 * @returns {boolean}
 */
const hasCorePackage = (dir = '.') => {
  // At the call, not at load: this file must load with no hooks/ beside it.
  const { isPlain } = require('../../hooks/mods/settings.js');
  const pkg = readJsonOrNull(path.join(dir, 'package.json'));
  if (!isPlain(pkg)) return false;
  const dev = pkg.devDependencies ?? {};
  return isPlain(dev) && Object.hasOwn(dev, 'workkit-core');
};

module.exports = { repoSlug, KIT_FILE, isKitCheckout, hasCorePackage };
