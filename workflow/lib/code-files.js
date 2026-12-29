/**
 * workflow/lib/code-files.js: the files of the code a package's id covers (lib/tree-hash.js), as git lists them now, CJS,
 * and whether one of them or a folder of theirs was written on disk since a moment: an edit made and undone while suites
 * ran leaves the id as it was, and the times tell of it.
 * Usage: const { codeOf, writtenSince, listed } = require('./code-files');
 */

const fs = require('fs');
const path = require('path');
const { gitIn } = require('./git');
const { readJsonOrNull } = require('./read');
const { excludedFor, holds } = require('./workspaces');

// A tracked entry of `git ls-files --stage`: its mode, then its path. An untracked one is its path alone.
const TRACKED = /^(\d{6}) [0-9a-f]+ \d\t(.*)$/s;
// The mode of another repo's commit, a submodule.
const REPO_MODE = '160000';

// The folder the id leaves out, whose tracked files the seal holds.
const KIT_FOLDER = '.workkit/';

// How far behind the computer's clock a disk may stamp a write: Linux stamps by its tick, 10 ms at most.
const TICK_MS = 20;

// The mode bits that let every account run a file.
const RUNS = 0o111;

/**
 * What `git ls-files` lists in a repo, what git ignores by the standard rules known to it.
 * @param {string} root the repo root
 * @param {string[]} args the listing's own flags
 * @returns {string[]|null} each entry as git spells it; null when git fails
 */
const listed = (root, args) => {
  const res = gitIn(root, ['ls-files', '-z', '--exclude-standard', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  return res.status === 0 ? res.stdout.split('\0').filter(Boolean) : null;
};

/**
 * The files of the code a package's id covers: tracked and not yet tracked, less what git ignores and the workspace
 * packages the id leaves out.
 * @param {string} root the repo root
 * @param {string} pkg the package folder relative to the root, `.` the root
 * @returns {{files: string[], kit: string[], innerRepo: string|null, left: string[]}|null} from the root: every file, the tracked
 *   ones under `.workkit` among them; those alone; a repo inside the repo, whose files git does not list; and the packages left
 *   out. Null when git cannot list them
 */
const codeOf = (root, pkg) => {
  const entries = listed(root, ['--cached', '--others', '--stage']);
  if (entries === null) return null;
  const left = excludedFor(root, pkg);
  const files = new Set();
  let innerRepo = null;
  for (const entry of entries) {
    const [, mode, tracked] = TRACKED.exec(entry) ?? [];
    const rel = tracked ?? entry;
    if (left.some((out) => holds(out, rel)) || (tracked === undefined && rel.startsWith(KIT_FOLDER))) continue;
    // A clone git has no record of is one entry, a folder.
    if (mode === REPO_MODE || rel.endsWith('/')) innerRepo ??= rel;
    else files.add(rel);
  }
  return {
    files: [...files], kit: [...files].filter((rel) => rel.startsWith(KIT_FOLDER)), innerRepo, left,
  };
};

// Every folder a file of the code sits in, each parent up to the root, `.`: a folder ahead of the one that holds it.
// `.workkit` is left out, since the kit writes there itself in every run.
const foldersOf = (files) => {
  const folders = new Set();
  for (const file of files.filter((rel) => !rel.startsWith(KIT_FOLDER))) {
    for (let dir = path.posix.dirname(file); dir !== '.' && !folders.has(dir); dir = path.posix.dirname(dir)) folders.add(dir);
  }
  return [...[...folders].sort((a, b) => b.length - a.length), '.'];
};

// The folders where a file of the code could stand and none does, empty or with ignored files alone: git lists each
// outermost one with a `/`. None when git cannot list them, which codeOf's own listing would have told.
const bareFolders = (root, left) => (listed(root, ['--others', '--directory']) ?? [])
  .filter((entry) => entry.endsWith('/') && !entry.startsWith(KIT_FOLDER) && !left.some((out) => holds(out, entry)))
  .map((entry) => entry.slice(0, -1));

// The files a package.json of the code names as its programs (`bin`). An `npm ci` sets the mode of each one
// it links again, the mode it has too, which moves the time of its last change and nothing in it.
const programsOf = (root, files) => new Set(files.filter((rel) => path.posix.basename(rel) === 'package.json').flatMap((rel) => {
  const { bin } = readJsonOrNull(path.join(root, rel)) ?? {};
  return Object.values(typeof bin === 'string' ? [bin] : bin ?? {}).map((file) => path.posix.join(path.posix.dirname(rel), String(file)));
}));

/**
 * What of the code was written on disk since a moment, by the time of its last write or of its last change of any kind,
 * whatever it holds now: a file, else a folder where a file of the code sits or could. A file that came and went, and a
 * folder swapped for another and back, leave every file as it was, and only their folder's times tell of them. A program
 * of a package whose last change alone is later was only made one again by npm, and counts for nothing.
 * @param {string} root the repo root
 * @param {{files: string[], left: string[]}} code codeOf's answer
 * @param {number} from the moment, `Date.now()`'s
 * @returns {string|null} the first one in the words of a line: a file's path from the root, `the folder <path>`, or `the
 *   repo's own folder`; null for none
 */
const writtenSince = (root, { files, left }, from) => {
  let programs = null;
  const isLater = (rel) => {
    const at = fs.lstatSync(path.join(root, rel), { throwIfNoEntry: false });
    // One that is gone is told of by the code's id.
    if (at === undefined || Math.max(at.mtimeMs, at.ctimeMs) <= from - TICK_MS) return false;
    if (at.mtimeMs > from - TICK_MS || !at.isFile() || (at.mode & RUNS) !== RUNS) return true;
    programs ??= programsOf(root, files);
    return !programs.has(rel);
  };
  const file = files.find(isLater);
  if (file !== undefined) return file;
  const folder = foldersOf(files).find(isLater) ?? bareFolders(root, left).find(isLater);
  if (folder === undefined) return null;
  return folder === '.' ? 'the repo\'s own folder' : `the folder ${folder}`;
};

module.exports = { codeOf, writtenSince, listed };
