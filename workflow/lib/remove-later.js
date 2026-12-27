/**
 * workflow/lib/remove-later.js: a folder nobody needs any more removed in the
 * background, CJS: its caller goes on at once, and the removal runs at a low
 * priority, since a big copy's files go one by one. A removal that was cut off
 * is the daily sweep's (lib/proof-dir.js, lib/snapshot.js).
 * Usage: const { removeSoon, removeLater, removeMarked } = require('./remove-later'); node remove-later.js <dir>
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('./run');
const { present } = require('./read');
const { markUse } = require('./in-use');
const { removeCopy } = require('./remove-copy');

// Below every program with the usual priority, a chat's own among them.
const LOW = os.constants.priority.PRIORITY_BELOW_NORMAL;

/**
 * The folder `dir`, renamed out of every reader's way by its caller, removed by
 * a process of its own; the sweep's when none can start.
 * @param {string} dir
 */
const removeLater = (dir) => {
  const child = spawn(process.execPath, [__filename, dir], {
    cwd: path.dirname(dir), detached: true, stdio: 'ignore', windowsHide: true,
  });
  child.on('error', () => {});
  child.unref();
};

/**
 * The folder `dir` gone from its place at once: renamed `<dir>.gone`, which
 * removeLater removes. A folder that will not rename (on Windows, one a
 * program still has open) is removed here; a missing one is no failure.
 * @param {string} dir
 * @throws {StuckLink|Error} removeCopy's, the folder in its place
 */
const removeSoon = (dir) => {
  if (!present(dir)) return;
  const gone = `${dir}.gone`;
  try {
    fs.renameSync(dir, gone);
  } catch {
    removeCopy(dir);
    return;
  }
  removeLater(gone);
};

/** Whether `dir` is a link: it is unlinked alone, nothing marked or removed where it leads. */
const isLink = (dir) => fs.lstatSync(dir).isSymbolicLink();

/** The folder `dir` this process marked used (markUse) removed, its mark last, so no sweep meets the removal. */
const removeMarked = (dir) => {
  const names = isLink(dir) ? [] : fs.readdirSync(dir);
  for (const name of names) if (name !== `used.${process.pid}`) removeCopy(path.join(dir, name));
  removeCopy(dir);
};

/** The background process. */
const main = (dir) => {
  os.setPriority(LOW);
  if (!isLink(dir)) markUse(dir);
  removeMarked(dir);
};

if (require.main === module) main(process.argv[2]);

module.exports = { removeSoon, removeLater, removeMarked };
