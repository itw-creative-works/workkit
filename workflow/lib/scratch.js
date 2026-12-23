/**
 * workflow/lib/scratch.js: the scratch folder's one frame, a folder under the
 * temp folder made for one piece of work and removed whatever the work did.
 * Usage: const { withScratch } = require('../lib/scratch');
 */

const fs = require('fs');
const { ownedFolder } = require('./owned-temp');

/**
 * A scratch folder for `run`, removed whatever `run` did, a throw included;
 * an async `run`'s folder goes once its promise settles.
 * @template T
 * @param {(scratch: string) => T} run
 * @param {string} [prefix] the start of the folder's name, before its owner and mkdtemp's random tail (ownedFolder)
 * @param {(err: Error) => *} [unmade] the answer, given mkdtemp's error, when no folder could be made
 * @returns {T|*} what `run` handed back; when no folder could be made, `run` never called, what `unmade` answered (null by default)
 */
const withScratch = (run, prefix = 'workkit.', unmade = () => null) => {
  let scratch;
  try {
    scratch = ownedFolder(prefix);
  } catch (err) {
    return unmade(err);
  }
  const remove = () => fs.rmSync(scratch, { recursive: true, force: true });
  let out;
  try {
    out = run(scratch);
  } catch (err) {
    remove();
    throw err;
  }
  if (out instanceof Promise) return out.finally(remove);
  remove();
  return out;
};

module.exports = { withScratch };
