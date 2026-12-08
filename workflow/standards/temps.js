/**
 * workflow/standards/temps.js: the heal's sweep of the temp files killed writes
 * of a file it owns left (leftTemps), one line per removal; a write still in
 * flight is never swept; repoSpell names a repo file's temps from the repo root.
 * Usage: const { removeLeftTemps, repoSpell } = require('./temps');
 */

const fs = require('fs');
const path = require('path');
const { ok } = require('../lib/voice');
const { relSlashed } = require('../lib/platform');
const { leftTemps } = require('../lib/temp');
const { flag } = require('./flag');

/**
 * The `spell` for a file in the repo: its path from the repo root, with `/`.
 * @param {{root: string}} run - the heal's run object
 * @returns {function(string): string}
 */
const repoSpell = (run) => (p) => relSlashed(run.root, p);

/**
 * Removes each temp file a killed write of `file` left, nothing else in its
 * folder; a folder that cannot be read, or a temp that cannot be removed, flags the run.
 * @param {object} run - the heal's run object
 * @param {string} task - the lines' task
 * @param {string} file - the file the heal owns
 * @param {function(string): string} spell - a path as the lines name it
 * @returns {boolean} false when the folder could not be read
 */
const removeLeftTemps = (run, task, file, spell) => {
  let temps;
  try {
    temps = leftTemps(file);
  } catch {
    flag(run, `${task}: could not read ${spell(path.dirname(file))} for the temp files an interrupted write left`);
    return false;
  }
  for (const temp of temps) {
    try {
      // A temp another heal removed first is gone all the same.
      fs.rmSync(temp, { force: true });
    } catch {
      flag(run, `${task}: could not remove ${spell(temp)}, a temp file an interrupted write left; remove it by hand`);
      continue;
    }
    ok(`${task}: removed ${spell(temp)}, a temp file an interrupted write left`);
  }
  return true;
};

module.exports = { removeLeftTemps, repoSpell };
