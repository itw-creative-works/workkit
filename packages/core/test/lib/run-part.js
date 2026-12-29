// A run several computers test together, for the runner (test/run.js), by the shared
// file of what ended (lib/done-suites.js): the part one of them takes, and here,
// afterwards, a suite's skipped cases alone. The door does not re-export it.

import os from 'node:os';
import { suiteName, POOL } from './suites.js';
import { cut } from './suite-times.js';

// The most suites, or packages, a part runs at once with no `--pool`: two for each core, since nothing else runs on its machine.
const PART_POOL = 2 * os.availableParallelism();

/**
 * How many workers a run may take with no `--pool`, and shares with the computer's other runs.
 * @param {{isInPart: boolean}} done doneSuites'
 * @returns {number}
 */
export const widthOf = ({ isInPart }) => (isInPart ? PART_POOL : POOL);

/**
 * What a run takes of all it covers, cut by time (lib/suite-times.js), and the line that says so.
 * @param {string} root the folder the runner starts in
 * @param {{suites: string[], serial: string[], packages: Array<{rel: string}>}} whole its suites, those of them in the serial tail, and its packages
 * @param {{index: number, of: number, times: object|null}|null} part null takes the whole
 * @returns {{suites: string[], serial: string[], packages: object[], line: string|null}} each in <whole>'s order, the line null for the whole
 */
export const takePart = (root, { suites, serial, packages }, part) => {
  if (part === null) {
    return {
      suites, serial, packages, line: null,
    };
  }
  const nameOf = (suite) => suiteName(root, suite);
  const names = cut([...suites.map(nameOf), ...packages.map((pkg) => pkg.rel)], part);
  const isMine = (suite) => names.has(nameOf(suite));
  const mine = {
    suites: suites.filter(isMine), serial: serial.filter(isMine), packages: packages.filter((pkg) => names.has(pkg.rel)),
  };
  return {
    ...mine,
    line: `part ${part.index} of ${part.of}: ${mine.suites.length} of ${suites.length} suites and ${mine.packages.length} of ${packages.length} packages`,
  };
};

/**
 * What is left of a suite that ended well there: the cases it skipped, alone, and at once the whole file, after one line,
 * where one of them is red, which may need what a case before it did, or none of the suite's by its name here, or where
 * another number of cases ran there and now than this computer knows, since a case only it registers leaves no other trace there.
 * @param {string} name the suite's printed name
 * @param {{cases: string[], ran: number, known: number|undefined}} left the skipped ones' full names, how many ran there and how many are known here
 * @param {(filter: string[]|null) => Promise<object>} start one run of the suite, of the cases named or of every one
 * @param {(line: string) => void} say
 * @returns {Promise<object>} the end that counts, for one of the cases alone with `ran`, how many ran there and now
 */
export const casesFirst = async (name, { cases, ran, known }, start, say) => {
  let seen = ran;
  if (cases.length > 0) {
    const end = await start(cases);
    if (end.cut !== null || end.result?.failed !== 0 || end.result.missing) {
      say(`${name}: a case that was skipped there is red alone, or has another name here, so the whole file runs`);
      return start(null);
    }
    // Not all that passed: a nested case with the bare name of a listed one runs too, and ran there already.
    const { named, skips } = end.result;
    seen += named + skips.length;
    if (known === undefined || seen === known) return { ...end, ran: ran + named };
  }
  say(`${name}: ${seen} case${seen === 1 ? '' : 's'} ran there and ${known} are known here, so the whole file runs`);
  return start(null);
};
