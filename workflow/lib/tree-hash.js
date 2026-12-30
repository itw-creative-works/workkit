#!/usr/bin/env node
/* eslint-disable no-console */
// workflow/lib/tree-hash.js: the one home of the tree ids the suite and package
// records hold: the working tree's, a package's own (less the workspace packages
// it cannot see, lib/workspaces.js), and the real index's, each less `.workkit`;
// of the disk's whole tree, which a test run in the cloud sends, and a package's in it;
// and of what the disk holds unlike HEAD, which the review marker records (review/).
// Run by the hooks (treeHash in hooks/mods/suite.js); npm's script shell
// (script-shell.js) and workflow/prove.js require it.
// Usage: node tree-hash.js <root> [<pkg>] | <root> -i

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('./run');
const { withScratch } = require('./scratch');

/** git in the root, under `index` and with `input` on its stdin when given; its stdout as printed, or null when it fails. */
const gitText = (root, args, index, input) => {
  const env = index ? { ...process.env, GIT_INDEX_FILE: index } : process.env;
  const res = spawnSync('git', ['-C', root, ...args], {
    env, input, encoding: 'utf8', stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'ignore'],
  });
  return res.status === 0 ? String(res.stdout) : null;
};

/** gitText trimmed, null when git fails. */
const git = (root, args, index) => gitText(root, args, index)?.trim() ?? null;

// The start of a scratch index's folder name.
const SCRATCH = 'suite-index.';

/**
 * `fn(dir)` in a scratch folder (lib/scratch.js). Its answer travels boxed, so
 * a null id stays an answer and a folder that cannot be made is thrown.
 */
const inScratch = (fn) => {
  const boxed = withScratch((dir) => [fn(dir)], SCRATCH);
  if (boxed === null) {
    // Loaded for this line alone: a tree id reaches nothing past lib/.
    const { nativePath } = require('./platform');
    throw new Error(`tree-hash: no scratch folder could be made in ${nativePath(os.tmpdir())}`);
  }
  return boxed[0];
};

/**
 * `from` copied to `to` with its times kept, which git's racy check reads: a
 * file edited in the index's own second is never trusted by its stat.
 */
const copyKept = (from, to) => {
  fs.copyFileSync(from, to);
  const { atimeMs, mtimeMs } = fs.statSync(from);
  fs.utimesSync(to, atimeMs / 1000, mtimeMs / 1000);
};

/**
 * The tree of a scratch index less `.workkit` and each folder in `drop`. `-f`,
 * since a copy of the real index may stage a file that differs from disk too.
 * @param {string} root the repo root
 * @param {string} index the scratch index, rewritten
 * @param {string[]} [drop] more folders to leave out
 * @returns {string|null} the id, null when it cannot be taken
 */
const writeTree = (root, index, drop = []) => {
  if (git(root, ['rm', '-r', '-q', '-f', '--cached', '--ignore-unmatch', '--', '.workkit', ...drop], index) === null) return null;
  return git(root, ['write-tree'], index) || null;
};

/**
 * A copy of the REAL index, the one a plain commit carries (GIT_INDEX_FILE in
 * a commit hook, absolute or from the root), at `<dir>/index`, so a write-tree
 * there never writes the real one. No index is no copy, the path still given.
 * @param {string} root the repo root
 * @param {string} dir the folder the copy goes in
 * @returns {string|null} the copy's path, null when the real one cannot be read
 */
const copyIndex = (root, dir) => {
  let real = process.env.GIT_INDEX_FILE || '';
  if (!real) {
    const gitDir = git(root, ['rev-parse', '--absolute-git-dir']);
    if (!gitDir) return null;
    real = path.join(gitDir, 'index');
  } else if (!path.isAbsolute(real) && !/^.:/.test(real)) {
    real = path.join(root, real);
  }
  const index = path.join(dir, 'index');
  if (fs.existsSync(real)) {
    try {
      copyKept(real, index);
    } catch {
      return null;
    }
  }
  return index;
};

/**
 * The disk as an index at `<dir>/index`, seeded from `<git dir>/index`, never
 * GIT_INDEX_FILE: untracked files in, ignored ones out, the real index never written.
 * @param {string} root the repo root
 * @param {string} dir the folder the index goes in
 * @returns {string|null} the index's path, null when git cannot take the disk in
 */
const diskIndex = (root, dir) => {
  const gitDir = git(root, ['rev-parse', '--absolute-git-dir']);
  if (!gitDir) return null;
  const index = path.join(dir, 'index');
  const real = path.join(gitDir, 'index');
  // A failed seed only costs speed: `git add -A` hashes every file instead.
  if (fs.existsSync(real)) {
    try { copyKept(real, index); } catch { fs.rmSync(index, { force: true }); }
  }
  return git(root, ['add', '-A'], index) === null ? null : index;
};

/**
 * The WORKING tree's id, the disk's (diskIndex) less `.workkit`. A package's id
 * also leaves out the workspace packages it cannot see.
 * @param {string} root the repo root
 * @param {string} [pkg] a package folder relative to the root; none or `.` the whole tree
 * @returns {string|null} the id, null when it cannot be taken
 */
const treeId = (root, pkg) => inScratch((dir) => {
  const index = diskIndex(root, dir);
  if (index === null) return null;
  // Loaded only for a package: the whole tree's id reaches nothing past lib/.
  const drop = pkg && pkg !== '.' ? require('./workspaces').excludedFor(root, pkg) : [];
  return writeTree(root, index, drop);
});

/**
 * The disk's tree (diskIndex) with the tracked files under `.workkit` in it, for a computer that is to test the code
 * (cloud/parcel.js). Any other file there is the kit's own state on this one, so it stays out.
 * @param {string} root the repo root
 * @returns {string|null} the id, null when it cannot be taken
 */
const diskTree = (root) => inScratch((dir) => {
  const index = diskIndex(root, dir);
  if (index === null) return null;
  const kitFiles = (at) => gitText(root, ['ls-files', '-z', '--', '.workkit'], at)?.split('\0').filter(Boolean) ?? null;
  const [all, tracked] = [kitFiles(index), kitFiles()];
  if (all === null || tracked === null) return null;
  const own = all.filter((rel) => !tracked.includes(rel));
  if (gitText(root, ['update-index', '--force-remove', '-z', '--stdin'], index, own.join('\0')) === null) return null;
  return git(root, ['write-tree'], index) || null;
});

/** What a package cannot see (excludedFor), by the package.json files in a scratch index, laid out in `<dir>/code`; null when git cannot. */
const excludedIn = (root, index, dir, pkg) => {
  const files = gitText(root, ['ls-files', '-z', '--', ':(glob)**/package.json'], index);
  const code = path.join(dir, 'code');
  if (files === null || gitText(root, ['checkout-index', '-z', '--stdin', `--prefix=${code}/`], index, files) === null) return null;
  return require('./workspaces').excludedFor(code, pkg);
};

/**
 * The id treeId gives of the code in a tree of diskTree's, read from that tree alone: a package.json edited on the disk
 * since would otherwise change which packages the id leaves out.
 * @param {string} root the repo root
 * @param {string} pkg a package folder relative to the root; '' or `.` the whole tree
 * @param {string} tree diskTree's answer
 * @returns {string|null} the id, null when it cannot be taken
 */
const codeId = (root, pkg, tree) => inScratch((dir) => {
  const index = path.join(dir, 'index');
  if (git(root, ['read-tree', tree], index) === null) return null;
  const drop = pkg && pkg !== '.' ? excludedIn(root, index, dir, pkg) : [];
  return drop && writeTree(root, index, drop);
});

/**
 * What the disk (diskIndex) holds unlike HEAD: each path changed, a rename as both
 * halves, every file with no commit yet; and what git would commit at each of those
 * and of `also`, as `<mode> <blob>`, or '' where git has no file there.
 * @param {string} root the repo root
 * @param {string[]} [also] more paths from the root
 * @returns {{changed: string[], entries: Object<string, string>}|null} null when it cannot be told, no scratch folder made included
 */
const diskChange = (root, also = []) => withScratch((dir) => {
  const index = diskIndex(root, dir);
  if (index === null) return null;
  // A moved submodule is a change even where the repo's settings tell `git diff` to pass over it.
  const diff = gitText(root, ['diff', '--cached', '--name-only', '--no-renames', '--ignore-submodules=none', '-z'], index);
  const listed = gitText(root, ['ls-files', '--stage', '-z'], index);
  if (diff === null || listed === null) return null;
  const changed = diff.split('\0').filter(Boolean);
  // Each line is `<mode> <blob> <stage>\t<path>`, its stage 0: `git add -A` leaves no path unmerged.
  const held = new Map(listed.split('\0').filter(Boolean).map((line) => {
    const tab = line.indexOf('\t');
    return [line.slice(tab + 1), line.slice(0, tab).replace(/ 0$/, '')];
  }));
  return { changed, entries: Object.fromEntries([...changed, ...also].map((rel) => [rel, held.get(rel) ?? ''])) };
}, SCRATCH);

/**
 * The real index's tree less `.workkit`, taken from its scratch copy (copyIndex).
 * @param {string} root the repo root
 * @returns {string|null} the id, null when it cannot be taken
 */
const indexTreeId = (root) => inScratch((dir) => {
  const index = copyIndex(root, dir);
  return index ? writeTree(root, index) : null;
});

/**
 * The CLI: the id on stdout; 1 with nothing there when it cannot be taken or
 * the call is refused.
 * @param {string[]} argv `<root> [<pkg> | -i]`
 * @returns {number} the exit code
 */
const main = (argv) => {
  const [root, ...rest] = argv;
  if (!root) {
    console.error('tree-hash: a repo root is required');
    return 1;
  }
  let out;
  if (rest[0] === '-i' && rest.length === 1) out = indexTreeId(root);
  else if (rest.includes('-i')) {
    console.error('tree-hash: -i takes no other flag or package');
    return 1;
  } else out = treeId(root, rest[0]);
  if (!out) return 1;
  console.log(out);
  return 0;
};

if (require.main === module) {
  // Set the code, never process.exit(): exiting discards output still buffered for a pipe.
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  treeId, diskTree, codeId, indexTreeId, diskChange, copyIndex, writeTree,
};
