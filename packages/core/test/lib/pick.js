// Which suites one run of the runner (test/run.js) runs: every suite a bare run
// finds, or the suites the paths after `--` name; and which of them wait for the
// serial tail, by their name. The door does not re-export it.

import path from 'node:path';
import { findSuites } from './suites.js';
import { inStart, namedPaths, narrowedPaths, patternOf, suitesAt, unmatchedLine } from './suite-path.js';
import { SERIAL_NAME } from './serial-name.js';

/**
 * The suites a written pattern picks, of those its folder typed as a path
 * names; none when it is no pattern. The walk is the pattern's own, so a path
 * git ignores that another argument names adds none to it.
 * @param {string} root the folder the runner starts in
 * @param {string} written the path as typed
 * @returns {string[]} absolute paths, sorted
 */
export const patternSuites = (root, written) => {
  const pattern = patternOf(root, written);
  return pattern === null ? [] : suitesAt(findSuites(root, [pattern.folder]), pattern.folder).filter(pattern.matches);
};

/**
 * The run's suites: a bare run's, or those the paths name, a named path git
 * ignores among them, a folder holding another named path stepping aside for it.
 * A path naming no suite is read as a pattern, standing for the suites it
 * matches. One naming nothing comes back as the line that stops the run.
 * @param {{root: string, paths: string[]}} run
 * @returns {{error: string} | {suites: string[], serial: string[]}}
 *   or the suites (sorted), and those of them named `*.serial.test.js` (`.mjs`, `.cjs`) in the same order
 */
export const pickSuites = ({ root, paths }) => {
  const all = findSuites(root, namedPaths(root, paths));
  const plain = [];
  const matched = [];
  for (const written of paths) {
    const at = inStart(root, written);
    if (at !== null && suitesAt(all, at).length > 0) {
      plain.push(at);
      continue;
    }
    const picked = patternSuites(root, written);
    if (picked.length === 0) return { error: unmatchedLine(written) };
    matched.push(...picked);
  }
  const named = [...narrowedPaths(plain, matched).flatMap((at) => suitesAt(all, at)), ...matched];
  const suites = paths.length === 0 ? all : [...new Set(named)].sort();
  return { suites, serial: suites.filter((suite) => SERIAL_NAME.test(path.basename(suite))) };
};
