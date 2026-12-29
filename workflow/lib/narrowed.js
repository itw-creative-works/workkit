/**
 * workflow/lib/narrowed.js: what a test run was narrowed to, read off the words
 * npm added to the package's own script, by the path rules of the kit's runner
 * (packages/core/test/lib/), for the package record npm's script shell writes and answers from.
 * Usage: const { addedWords, narrowedTo, startOf, filtered } = require('./lib/narrowed');
 */

const fs = require('fs');
const path = require('path');
const { isDir } = require('./lock');
const { addedTo } = require('./npm-script');
const { commandsIn } = require('../../hooks/mods/shell.js');
const { patternSuites } = require('../../packages/core/test/lib/pick.js');
const {
  inStart, narrowedPaths, readFilter, readPool, writtenPaths,
} = require('../../packages/core/test/lib/suite-path.js');
const { suiteName } = require('../../packages/core/test/lib/suites.js');

// What ends a path, or its line, in the package record.
const RECORD_BREAK = /[\t\n\r]/;

/**
 * The words npm appended to the package's own script (addedTo), as the shell reads them. `npm` stands in for the script,
 * so no added word is taken for one that opens a command.
 * @param {string} script the text npm handed the shell
 * @returns {string[]}
 */
const addedWords = (script) => commandsIn(`npm${addedTo(script)}`)[0].slice(1);

/**
 * The folder the package's own script leaves its last command in: `dir`, its `cd`s walked.
 * @param {string} dir the package's folder, where its script ran
 * @param {string} script the text npm handed the shell
 * @returns {string|null} null for a `cd` that cannot be followed: a variable, no such folder, or any in a script holding
 *   a parenthesis, since a subshell's `cd` ends with it
 */
const startOf = (dir, script) => {
  const own = script.slice(0, script.length - addedTo(script).length);
  const moves = commandsIn(own).filter(([program]) => program === 'cd').map(([, folder]) => folder);
  if (moves.length === 0) return dir;
  if (own.includes('(') || !moves.every(Boolean)) return null;
  const at = path.resolve(dir, ...moves);
  return isDir(at) ? at : null;
};

/**
 * The absolute paths one word names from the folder `start`: the file or folder
 * it spells, else the suites it matches as a pattern; none for a flag.
 */
const namedBy = (start, word) => {
  if (word.startsWith('-')) return [];
  const at = inStart(start, word);
  return at !== null && fs.existsSync(at) ? [at] : patternSuites(start, word);
};

/**
 * Whether the run was narrowed by the runner's `--filter=`, which leaves cases out of the paths it names.
 * @param {string} script the text npm handed the shell
 * @returns {boolean}
 */
const filtered = (script) => /\s['"]?--filter=/.test(addedTo(script));

/**
 * The paths a run is given: `--`, `--pool=<n>` and `--filter=<text>` (filtered)
 * name none, and a folder beside a path inside it steps aside for that path.
 * A word is read from the folder the script's own `cd` leads to (startOf), none where that is not known.
 * @param {string} dir the package's folder, where its script runs
 * @param {string} script the text npm handed the shell
 * @returns {{paths: string[]}|{unread: string}} the paths from `dir` with `/` between their parts, `[]` for a whole run
 *   and `.` for the folder itself; or the first word that is no such path and no flag the kit knows
 */
const narrowedTo = (dir, script) => {
  const start = startOf(dir, script);
  const isRecordable = (at) => inStart(dir, at) !== null && !RECORD_BREAK.test(suiteName(dir, at));
  const named = [];
  for (const word of writtenPaths(addedWords(script))) {
    if (readPool([word]).pool !== null || readFilter([word]).filter !== null) continue;
    const found = start === null ? [] : namedBy(start, word);
    if (found.length === 0 || !found.every(isRecordable)) return { unread: word };
    named.push(...found);
  }
  return { paths: [...new Set(narrowedPaths(named, []).map((at) => suiteName(dir, at) || '.'))] };
};

module.exports = {
  addedWords, narrowedTo, startOf, filtered,
};
