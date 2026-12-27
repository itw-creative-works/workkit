// workflow/lib/records.js: the proved-tree records' rules (hooks/mods/suite.js)
// bound to the disk, CJS: the suite record and the package record, where each is
// kept, their writes and their reads.
// Usage: const { writeSuiteRecord, suiteHolds } = require('./records');

const fs = require('fs');
const path = require('path');
const { readOrNull, readIfThere } = require('./read');
const { writeWhole } = require('./write');
const {
  takeLock, dropLock, sweepMarkers, writeMarker,
} = require('./lock');
const { pkgMarkerPath, shellEnvOf, suiteMarkerPath } = require('../../hooks/mods/markers.js');
const { userDirOf } = require('../../hooks/mods/log.js');
const { parseJson } = require('../../hooks/mods/settings.js');
const {
  pkgMarks, pkgProved, pkgRecordText, pkgRedText, suiteProved, suiteRecordText,
} = require('../../hooks/mods/suite.js');

/** The machine folder as the hooks read it, the shell's spelling of its paths translated. */
const home = () => userDirOf(shellEnvOf(process.env, process.platform));

/** The suite record's file for a repo root. */
const suiteRecordPath = (root) => suiteMarkerPath(root, home());

/** The package record's file for a repo root, never the suite's. */
const pkgRecordPath = (root) => pkgMarkerPath(root, home());

/**
 * Write the suite record afresh: <tree>, hashed BEFORE the green run, and the
 * run's wall time, through writeMarker, which then sweeps the old markers.
 * @param {string} root the repo root
 * @param {string} tree the tree id; empty is refused, nothing written
 * @param {number|string} ms the run's milliseconds
 * @returns {Promise<boolean>} whether it was written
 */
const writeSuiteRecord = async (root, tree, ms) => {
  if (!tree) return false;
  writeMarker(await suiteRecordPath(root), home(), suiteRecordText(tree, ms));
  return true;
};

/**
 * Change the package record's text under `<record>.lock` and through a temp file moved onto
 * the record, so overlapping writers each keep their line. The old markers are swept first.
 * @param {string} file the record
 * @param {function(string|null): string} edit the text edit, handed null for no record
 * @returns {Promise<void>}
 * @throws {Error} a record that is there but cannot be read, left as it is; a failed write or move, the temp file removed
 */
const editPkgRecord = async (file, edit) => {
  sweepMarkers(home());
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const lock = `${file}.lock`;
  // A lock not taken in time writes anyway.
  const locked = await takeLock(lock);
  try {
    writeWhole(file, edit(readIfThere(file)));
  } finally {
    if (locked) dropLock(lock);
  }
};

/**
 * Write a green run's line to the package record (pkgRecordText), the other packages' lines kept (editPkgRecord).
 * @param {string} root the repo root
 * @param {string} tree the package's own tree id, hashed before its green run
 * @param {string} pkg the package folder relative to the root, `.` the root
 * @param {string[]} [paths] what the run was narrowed to (narrowedTo), none for a whole run
 * @param {object|null} [mark] what the run knew beside the code (watched in lib/again.js), null for none
 * @returns {Promise<boolean>} true once written; false for empty arguments, nothing written
 * @throws {Error} editPkgRecord's
 */
const writePkgRecord = async (root, tree, pkg, paths = [], mark = null) => {
  if (!tree || !pkg) return false;
  await editPkgRecord(await pkgRecordPath(root), (text) => pkgRecordText(text, tree, pkg, paths, mark && JSON.stringify(mark)));
  return true;
};

/**
 * Take the green lines a red run ends out of the package record (pkgRedText); a repo with no record gets none.
 * @param {string} root the repo root
 * @param {string} tree the package's own tree id, hashed before its red run
 * @param {string} pkg the package folder relative to the root, `.` the root
 * @param {string[]} [paths] what the run was narrowed to, none for a whole run
 * @returns {Promise<void>}
 * @throws {Error} editPkgRecord's
 */
const dropPkgGreens = async (root, tree, pkg, paths = []) => {
  const file = await pkgRecordPath(root);
  if (fs.existsSync(file)) await editPkgRecord(file, (text) => pkgRedText(text, tree, pkg, paths));
};

/**
 * The marks of the green runs on <tree> that named what a run names (pkgMarks), as writePkgRecord was handed them.
 * @param {string} root the repo root
 * @param {string} tree the package's own tree id
 * @param {string} pkg the package folder relative to the root, `.` the root
 * @param {string[]} paths what the run is narrowed to, none for a whole run
 * @returns {Promise<object[]|null>} each path's newest mark; null when one has none, or one that does not parse
 */
const pkgGreens = async (root, tree, pkg, paths) => {
  const marks = pkgMarks(readOrNull(await pkgRecordPath(root)), tree, pkg, paths)?.map(parseJson);
  return marks === undefined || marks.includes(null) ? null : marks;
};

/**
 * Whether the suite record's first line is <tree>.
 * @param {string} root the repo root
 * @param {string} tree the tree id
 * @returns {Promise<boolean>}
 */
const suiteHolds = async (root, tree) => suiteProved(readOrNull(await suiteRecordPath(root)), tree);

/**
 * Whether the package record says a file ran green on <tree>; with no file, whether the whole package did (pkgProved).
 * @param {string} root the repo root
 * @param {string} tree the package's own tree id
 * @param {string} pkg the package folder relative to the root, `.` the root
 * @param {string} [file] the file, from the package's folder with `/` between its parts
 * @returns {Promise<boolean>}
 */
const pkgHolds = async (root, tree, pkg, file) => pkgProved(readOrNull(await pkgRecordPath(root)), tree, pkg, file);

module.exports = {
  home, suiteRecordPath, pkgRecordPath, writeSuiteRecord, writePkgRecord, dropPkgGreens, suiteHolds, pkgHolds, pkgGreens,
};
