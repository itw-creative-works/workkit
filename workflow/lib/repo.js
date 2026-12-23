/**
 * workflow/lib/repo.js: what a repo is, for the kit's Node scripts: its origin
 * slug, the repo gh acts on from it and whether there may be one, whether it is a
 * checkout of the kit itself (and the file that tells), whether its package.json
 * takes the kit's test runner, and whether a file is that runner's own.
 * Usage: const { repoSlug, ghRepoSlug, ghMayFindRepo, ghCountedHosts, KIT_FILE, isKitCheckout, namesCorePackage, hasCorePackage, isCoreFile } = require('../lib/repo');
 */

const path = require('path');
const { gitIn, gitLine, repoRoot } = require('./git');
const { isFile } = require('./lock');
const { readJsonOrNull, readOrNull } = require('./read');
const { isCloud } = require('./cloud');
const { depNamesOf } = require('./dep-names');
const { slugFromRemote, remoteHost, ghDefaultRepo, ghHostsOf } = require('../slug');

// The file only the kit's own tree holds, its command, by its path from the
// tree's top; the kit's CI copy (.github/scripts/ci-kit.js) checks the same path.
const KIT_FILE = 'workflow/workkit.js';

// The kit's test runner's package name.
const CORE_PACKAGE = 'workkit-core';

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
 * The `owner/repo` gh acts on from `dir` for a call naming no repo, `''` when
 * none: ghDefaultRepo over its remotes, each on a host ghCountedHosts counts.
 * The hooks module's twin: ghRepoSlug in hooks/mods/optin.js.
 * @param {string} [dir] the cwd by default
 * @param {object} [env] the variables, process.env by default
 * @returns {string}
 */
const ghRepoSlug = (dir = '.', env = process.env) => {
  const res = gitIn(dir, ['config', '--get-regexp', '^remote\\.'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  return res.status === 0 ? ghDefaultRepo(res.stdout, countedHosts(env)) ?? '' : '';
};

/**
 * Whether gh may find a repo from `dir` for a call naming none, told with no gh asked: under GH_REPO, with a remote on
 * a host ghCountedHosts counts, and with an ssh one on any other, whose host may be an alias only gh resolves. It may
 * not where every remote is a path on the disk or a web address on another host.
 * @param {string} dir
 * @param {object} [env] the variables, process.env by default
 * @returns {boolean}
 */
const ghMayFindRepo = (dir, env = process.env) => {
  const hosts = countedHosts(env);
  if (env.GH_REPO || hosts === null) return true;
  // `git remote -v`, which gh reads too: each address with git's own `insteadOf` rewrites in it.
  const addresses = (gitLine(dir, ['remote', '-v']) ?? '').split('\n').map((line) => line.split(/\s+/)[1]);
  return addresses.some((url) => remoteHost(url) !== null && (hosts.includes(remoteHost(url)) || !/^https?:/i.test(url)));
};

/**
 * The hosts gh resolves a folder's remotes on (ghHostsOf over its hosts file's
 * text and GH_HOST), or null to count every host in a cloud session, whose
 * origin is its proxy's. The hooks module's twin: ghCountedHosts in hooks/mods/optin.js.
 * @param {string|null} text the hosts file's text, null when there is none
 * @param {object} env the variables: GH_HOST and CLAUDE_CODE_REMOTE
 * @returns {string[]|null}
 */
const ghCountedHosts = (text, env) => (isCloud(env) ? null : ghHostsOf(text, env.GH_HOST));

// ghCountedHosts over this machine's hosts file, which goes unread in a cloud session, where every host counts.
const countedHosts = (env) => ghCountedHosts(isCloud(env) ? null : ghHostsText(env), env);

/**
 * The text of gh's hosts file on this machine, null when there is none.
 * @param {object} env the variables
 * @returns {string|null}
 */
const ghHostsText = (env) => {
  // At the call, not at load, and never in a cloud session: an engine-only copy has no hooks/ beside it.
  const { ghHostsPath } = require('../../hooks/mods/optin.js');
  const { shellEnvOf } = require('../../hooks/mods/markers.js');
  return readOrNull(ghHostsPath(shellEnvOf(env, process.platform), process.platform));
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
 * Whether a parsed package.json names workkit-core, the kit's test runner, in
 * any dependency field (depNamesOf of lib/dep-names.js); a value that is not an
 * object names none.
 * @param {*} pkg the parsed package.json
 * @returns {boolean}
 */
const namesCorePackage = (pkg) => {
  // At the call, not at load: this file must load with no hooks/ beside it.
  const { isPlain } = require('../../hooks/mods/settings.js');
  return isPlain(pkg) && depNamesOf(pkg).includes(CORE_PACKAGE);
};

/**
 * Whether `<dir>/package.json` names workkit-core in any dependency field
 * (namesCorePackage).
 * @param {string} [dir] the cwd by default
 * @returns {boolean}
 */
const hasCorePackage = (dir = '.') => namesCorePackage(readJsonOrNull(path.join(dir, 'package.json')));

/**
 * Whether `file` is one of workkit-core's own, the kit's test runner and its
 * harness: the nearest package.json at or above its folder names it.
 * @param {string} file an absolute path; '' is none
 * @returns {boolean}
 */
const isCoreFile = (file) => {
  if (!file) return false;
  for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
    const manifest = path.join(dir, 'package.json');
    if (isFile(manifest)) return readJsonOrNull(manifest)?.name === CORE_PACKAGE;
    if (path.dirname(dir) === dir) return false;
  }
};

module.exports = {
  repoSlug, ghRepoSlug, ghMayFindRepo, ghCountedHosts, KIT_FILE, isKitCheckout, namesCorePackage, hasCorePackage, isCoreFile,
};
