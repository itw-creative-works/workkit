/**
 * workflow/lib/seal.js: the seal, what a run knows beside the code's id, CJS: the Node version, the environment, the
 * installed packages, the tracked files under `.workkit` and the files git ignores that packages hand to each other,
 * one text per part. The id leaves all of it out, so a run is known to be the same only where both are (lib/again.js).
 * Usage: const { sealOf, sealParts, changed, differing, packageLinks, isOutside } = require('./seal');
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { codeOf, listed } = require('./code-files');
const { gitIn } = require('./git');
const { relSlashed } = require('./platform');
const { entriesIn, readJsonOrNull, readOrNull } = require('./read');
const { holds } = require('./workspaces');
const { envMark } = require('../../packages/core/test/lib/done-suites.js');
const { PATTERN_CHAR } = require('../../packages/core/test/lib/suite-path.js');

// Each part, and what a run is told when it differs.
const PARTS = {
  node: 'the Node version',
  env: 'the environment',
  packages: 'the installed packages',
  linked: 'a package linked from outside the repo',
  innerRepo: 'a repo inside the repo',
  kit: 'the tracked files under .workkit',
  built: 'built files',
};

// The most built files a seal reads.
const MOST_FILES = 20000;
const BLOCK_BYTES = 1024 * 1024;

const digestOf = (texts) => {
  const hash = crypto.createHash('sha256');
  for (const text of texts) hash.update(`${text}\n`);
  return hash.digest('hex');
};

// A file's content as a hash; the error's code for one this account cannot read, since its tests cannot either.
const contentOf = (file, block) => {
  const hash = crypto.createHash('sha256');
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    for (let n = fs.readSync(fd, block); n > 0; n = fs.readSync(fd, block)) hash.update(block.subarray(0, n));
  } catch (err) {
    return err.code;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  return hash.digest('hex');
};

const filesText = (root, files) => {
  const block = Buffer.alloc(BLOCK_BYTES);
  return digestOf([...files].sort().map((file) => JSON.stringify([file, contentOf(path.join(root, file), block)])));
};

// The package folders the code covers, the root and the run's own among them: each holding a package.json git does not ignore.
const coveredPackages = (code, pkg) => [...new Set(['.', pkg,
  ...code.files.filter((file) => path.posix.basename(file) === 'package.json').map((file) => path.posix.dirname(file))])];

const packagesText = (root, folders) => digestOf(folders
  .map((folder) => JSON.stringify([folder, readOrNull(path.join(root, folder, 'node_modules', '.package-lock.json'))])));

// The links in a node_modules, its scopes' too.
const linksIn = (dir) => entriesIn(dir).flatMap((entry) => {
  const at = path.join(dir, entry.name);
  if (entry.isSymbolicLink()) return [at];
  return entry.name.startsWith('@') ? linksIn(at) : [];
});

// Where <at> leads, as a list; empty for a link that leads nowhere, since it loads nothing.
const leadsTo = (at) => {
  try {
    return [fs.realpathSync(at)];
  } catch {
    return [];
  }
};

/**
 * Each link in the node_modules of a repo's packages, which npm or a person made for a package that is no copy of npm's.
 * @param {string} root the repo root
 * @param {{files: string[]}} code codeOf's answer
 * @param {string} pkg the package folder relative to the root, `.` the root
 * @returns {Array<{at: string, to: string}>} the link and the folder it leads to, both absolute; none for one that leads nowhere
 */
const packageLinks = (root, code, pkg) => coveredPackages(code, pkg)
  .flatMap((folder) => linksIn(path.join(root, folder, 'node_modules')))
  .flatMap((at) => leadsTo(at).map((to) => ({ at, to })));

const isOutside = (rel) => rel === '..' || rel.startsWith('../') || path.isAbsolute(rel);

// '' where every package is the repo's own or npm's copy; null for one linked from outside the repo, or from a
// folder git ignores, whose code neither the id nor the seal reads.
const linkedText = (root, folders) => {
  const realRoot = fs.realpathSync(root);
  const modules = folders.map((folder) => path.join(root, folder, 'node_modules'));
  const targets = modules.flatMap((dir) => [dir, ...linksIn(dir)]).flatMap(leadsTo).map((to) => relSlashed(realRoot, to));
  if (targets.some(isOutside)) return null;
  // A copy inside a node_modules is an installed package, and '' is the root itself.
  const own = targets.filter((rel) => rel !== '' && !rel.split('/').includes('node_modules'));
  return own.length === 0 || gitIn(root, ['check-ignore', '--', ...own], { stdio: 'ignore' }).status === 1 ? '' : null;
};

// Every text a package.json field holds, at any depth.
const textsIn = (value) => {
  if (typeof value === 'string') return [value];
  return value && typeof value === 'object' ? Object.values(value).flatMap(textsIn) : [];
};

// The parts of a package.json path before its first pattern.
const fixedParts = (written) => {
  const parts = path.posix.normalize(written).split('/').filter((part) => part !== '' && part !== '.');
  const pattern = parts.findIndex((part) => PATTERN_CHAR.test(part));
  return pattern === -1 ? parts : parts.slice(0, pattern);
};

// What the package.json of <folder> names, from the root: each `files` path, and the first folder on the way to
// each `main`, `bin` and `exports` file, since a module loads others beside it at any depth.
const namedBy = (root, folder) => {
  const {
    files, main, bin, exports,
  } = readJsonOrNull(path.join(root, folder, 'package.json')) ?? {};
  return [...textsIn(files).map(fixedParts), ...textsIn([main, bin, exports]).map((written) => fixedParts(written).slice(0, 1))]
    .map((parts) => path.posix.join(folder, ...parts));
};

// No built file: the system's own and a log, an installed package (a part of its own), and what the code's id leaves out as well.
const passed = (name) => name === '.DS_Store' || name.endsWith('.log') || ['node_modules', '.git', '.workkit'].includes(name);

// The files at <rel>, a file or a folder git ignores, from the root; null where a folder there is a link, since what it
// leads to may be in no mark.
const filesAt = (root, rel) => {
  const at = path.join(root, rel);
  const stat = fs.statSync(at, { throwIfNoEntry: false });
  if (!stat?.isDirectory()) return stat?.isFile() ? [rel] : [];
  if (fs.lstatSync(at).isSymbolicLink()) return null;
  const found = [];
  for (const { name } of entriesIn(at).filter((entry) => !passed(entry.name))) {
    const inside = filesAt(root, `${rel}/${name}`);
    if (inside === null) return null;
    for (const file of inside) found.push(file);
  }
  return found;
};

// The files git ignores that lie directly in one of <folders> or under a path its package.json names, as one hash;
// null past MOST_FILES, for a built folder that is a link, or when git cannot list them.
const builtText = (root, folders) => {
  const ignored = listed(root, ['--others', '--ignored', '--directory']);
  if (ignored === null) return null;
  const named = [...new Set(folders.flatMap((folder) => namedBy(root, folder)))];
  // A folder git ignores whole is one entry, with a `/`: all of it is read, or the named part of it alone.
  const tops = ignored.filter((entry) => !entry.split('/').some(passed)).flatMap((entry) => {
    const rel = entry.replace(/\/$/, '');
    if (named.some((at) => holds(at, rel)) || (rel === entry && folders.includes(path.posix.dirname(rel)))) return [rel];
    return named.filter((at) => holds(rel, at));
  });
  const found = tops.map((top) => filesAt(root, top));
  if (found.includes(null)) return null;
  const files = new Set(found.flat());
  return files.size > MOST_FILES ? null : filesText(root, files);
};

// What <read> answers, or null where a folder it lists cannot be read.
const orNull = (read) => {
  try {
    return read();
  } catch (err) {
    // A filesystem error has a code; any other is a bug of ours, and throws.
    if (err.code === undefined) throw err;
    return null;
  }
};

/**
 * The seal's parts now, for a run of a package on the code its id covers.
 * @param {string} root the repo root
 * @param {string} pkg the package folder relative to the root, `.` the root
 * @param {object|null} [code] codeOf's answer, for a caller that has it
 * @returns {Object<string, string|null>} each part's text, by PARTS' names; null for one that cannot be known: a package linked
 *   from outside, a repo inside the repo, a built folder that is a link, too many built files, a list git or the disk refuses
 */
const sealParts = (root, pkg, code = codeOf(root, pkg)) => {
  const parts = { node: process.version, env: envMark(process.env) };
  if (code === null) {
    return {
      ...parts, packages: null, linked: null, innerRepo: null, kit: null, built: null,
    };
  }
  const folders = coveredPackages(code, pkg);
  return {
    ...parts,
    packages: packagesText(root, folders),
    linked: orNull(() => linkedText(root, folders)),
    innerRepo: code.innerRepo === null ? '' : null,
    kit: filesText(root, code.kit),
    built: orNull(() => builtText(root, folders)),
  };
};

/**
 * The seal of a package's code now: one text per part, each the same as before only where nothing in it changed.
 * @param {string} root the repo root
 * @param {string} pkg the package folder relative to the root, `.` the root
 * @param {object|null} [code] codeOf's answer, for a caller that has it
 * @returns {object|null} sealParts' answer; null when a part cannot be known, so nothing is taken from an earlier run
 */
const sealOf = (root, pkg, code) => {
  const parts = sealParts(root, pkg, code);
  return Object.values(parts).includes(null) ? null : parts;
};

const wordsOf = (isDue) => Object.keys(PARTS).filter(isDue).map((part) => PARTS[part]);

/**
 * What changed between two seals, in the words a run is told.
 * @param {object} held the earlier sealParts
 * @param {object} now the later one
 * @returns {string[]} one text per part; [] when nothing did
 */
const changed = (held, now) => wordsOf((part) => held[part] !== now[part]);

/**
 * What keeps an earlier run from standing for one now: what changed, and what cannot be known now.
 * @param {object} held the earlier run's sealParts
 * @param {object} now sealParts' answer now
 * @returns {string[]} one text per part; [] when all is known to be the same
 */
const differing = (held, now) => wordsOf((part) => now[part] === null || held[part] !== now[part]);

module.exports = {
  sealOf, sealParts, changed, differing, packageLinks, isOutside,
};
