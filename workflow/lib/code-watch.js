/**
 * workflow/lib/code-watch.js: the files of the code watched while a test run goes, CJS, for npm's script shell: an edit
 * made and undone during the run leaves the code's id (lib/tree-hash.js) as it was. A file's times only say when to read
 * it, and its text alone decides, since an honest run writes a file again with the text it had.
 * Usage: const { watchCode, lookInterval } = require('./lib/code-watch');
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { setTimeout: sleep } = require('timers/promises');
const { msOf } = require('./bounded');
const { codeOf, listed } = require('./code-files');
const { gitIn } = require('./git');
const { slashed } = require('../../hooks/mods/text.js');

// The ms between two looks, unless WORKKIT_CODE_LOOK_INTERVAL sets it.
const CODE_LOOK_INTERVAL = 5000;

// A file being written is half there for a moment, so another text is read a second time this much later.
const REREAD_MS = 200;

// An edit may land between the id and the note of a file, so one written this short before is not known to hold what the
// id has: the first look reads it.
const RECENT_MS = 60_000;

// What tells that a file was touched: its times, its size and its number on disk.
const MARKS = ['mtimeMs', 'ctimeMs', 'size', 'ino'];

// An entry of `git ls-tree -r`, its id and its path; and one of `git ls-files -v` that git was told to pass over
// (skip-worktree, assume-unchanged), so the id knows nothing of what the disk has there.
const TREE_ENTRY = /^\d{6} blob ([0-9a-f]+)\t(.*)$/s;
const PASSED_OVER = /^[Sa-z] (.*)$/s;

// The hash an id of git's was made with, by the id's length.
const ID_HASHES = { 40: 'sha1', 64: 'sha256' };

/**
 * The ms between two looks. A test run asks it before anything else, for its refusal alone.
 * @param {object} env the variables
 * @returns {number}
 * @throws {Error} msOf's line for a value outside the rule
 */
const lookInterval = (env) => msOf(env, 'WORKKIT_CODE_LOOK_INTERVAL', CODE_LOOK_INTERVAL);

/** A file's marks now; null for one that is gone or cannot be asked. */
const marksOf = (file) => {
  try {
    return fs.lstatSync(file);
  } catch {
    return null;
  }
};

/** Whether a file stands as noted; never one noted as null, which was gone or whose text at the note is not known. */
const isUntouched = (was, now) => was !== null && MARKS.every((mark) => was[mark] === now?.[mark]);

/** What git keeps of each file of <tree>: its id by its path from the root; null when git cannot tell. */
const heldIn = (root, tree) => {
  const res = gitIn(root, ['ls-tree', '-r', '-z', '--full-tree', tree], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const tagged = listed(root, ['-v']);
  if (res.status !== 0 || tagged === null) return null;
  const held = new Map();
  for (const entry of res.stdout.split('\0')) {
    const [, id, rel] = TREE_ENTRY.exec(entry) ?? [];
    if (id !== undefined) held.set(rel, id);
  }
  for (const entry of tagged) held.delete(PASSED_OVER.exec(entry)?.[1]);
  return held;
};

/** git's own id of what each plain file holds now, the repo's filters run, by its path; none from the first git cannot read on. */
const idsOf = (root, files) => {
  if (files.length === 0) return new Map();
  // git reads a quoted path as C spells one, so a line break in a name ends no line.
  const input = files.map((rel) => `${JSON.stringify(rel)}\n`).join('');
  const res = gitIn(root, ['hash-object', '--stdin-paths'], { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] });
  const ids = (res.stdout ?? '').split('\n');
  return new Map(files.map((rel, i) => [rel, ids[i]]));
};

/** Where a link leads, as git keeps it: with `/` on Windows too. */
const linkText = (file) => {
  const target = fs.readlinkSync(file);
  return path.sep === '/' ? target : slashed(target);
};

/**
 * The same id of the bytes as they lie there, for the two that call answers otherwise than `git add`: a link, whose text
 * is where it leads, and a file whose CRLF git keeps since its last commit has it. Null for one gone or unreadable.
 */
const bytesId = (file, algorithm) => {
  try {
    const bytes = marksOf(file)?.isSymbolicLink() ? Buffer.from(linkText(file)) : fs.readFileSync(file);
    return crypto.createHash(algorithm).update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
  } catch {
    return null;
  }
};

/** The files among <files> whose text is another than <held> has; one <held> does not know is never told of. */
const unlike = (root, held, files) => {
  const at = (rel) => path.join(root, rel);
  const known = files.filter((rel) => held.has(rel));
  const ids = idsOf(root, known.filter((rel) => marksOf(at(rel))?.isFile()));
  return known.filter((rel) => {
    const was = held.get(rel);
    return ids.get(rel) !== was && bytesId(at(rel), ID_HASHES[was.length]) !== was;
  });
};

/**
 * The files of the code a package's id covers, looked at every few seconds until one is seen with another text than that
 * id has. A look asks the disk for each file's times, size and number, and reads only a file where one of them moved.
 * Not seen: an edit undone between two looks, a file one look alone misses, and a file with no text in the id.
 * @param {string} root the repo root
 * @param {string} pkg the package folder relative to the root, '' or `.` the root
 * @param {string} tree the package's id, taken just before
 * @param {{every?: number}} [options] `every`, the ms between two looks, lookInterval's by default
 * @returns {{end: function(): Promise<string|null>}|null} `end()` stops the looks and answers the first such file, from the
 *   root, or null; null itself when git cannot list the files, so nothing is watched
 * @throws {Error} lookInterval's
 */
const watchCode = (root, pkg, tree, { every = lookInterval(process.env) } = {}) => {
  const code = codeOf(root, pkg || '.');
  if (code === null) return null;
  const recent = Date.now() - RECENT_MS;
  const noted = new Map(code.files.filter((rel) => !code.kit.includes(rel)).map((rel) => {
    const marks = marksOf(path.join(root, rel));
    return [rel, marks && Math.max(marks.mtimeMs, marks.ctimeMs) < recent ? marks : null];
  }));
  let held = null;
  let missing = new Set();

  /** The files touched since they were last noted, each noted as it stands now, before its text is read. */
  const touched = () => {
    const files = [];
    for (const [rel, was] of noted) {
      const now = marksOf(path.join(root, rel));
      if (isUntouched(was, now)) continue;
      noted.set(rel, now);
      files.push(rel);
    }
    return files;
  };

  /** The files among <files> with another text; all of them where git cannot tell what the id has. */
  const others = (files) => {
    if (files.length === 0) return [];
    held ??= heldIn(root, tree);
    return held === null ? files : unlike(root, held, files);
  };

  const isGone = (rel) => marksOf(path.join(root, rel)) === null;

  /** One look: the first file that is told of, or null. */
  const look = async () => {
    const files = others(touched());
    // A build empties its folder and fills it again, so a missing file counts only once the next look misses it too.
    const gone = new Set(files.filter(isGone));
    const stillGone = files.find((rel) => gone.has(rel) && missing.has(rel));
    if (stillGone !== undefined) return stillGone;
    missing = gone;
    const edited = files.filter((rel) => !gone.has(rel));
    if (edited.length === 0) return null;
    await sleep(REREAD_MS);
    return others(edited).find((rel) => !isGone(rel)) ?? null;
  };

  const stop = new AbortController();
  const looks = async () => {
    for (;;) {
      try {
        // Unref'd, so a run that throws is not held open.
        await sleep(every, undefined, { signal: stop.signal, ref: false });
      } catch {
        // It rejects for the abort of end() alone.
        return null;
      }
      const file = await look();
      if (file !== null) return file;
    }
  };
  const seen = looks();
  return {
    end: () => {
      stop.abort();
      return seen;
    },
  };
};

module.exports = { watchCode, lookInterval };
