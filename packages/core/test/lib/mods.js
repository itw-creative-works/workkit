/**
 * A plugin's own tests as one case of a Node suite: `claude plugin test` over
 * the plugin's folder, started through the kit's program starter, so on
 * Windows a `claude.cmd` npm installed starts too.
 */

import fs from 'node:fs';
import path from 'node:path';
import { hostCase } from './tool-case.js';
import { filesOnPath } from './on-path.js';

// Why the case skips when no file named claude is on the PATH.
const NO_CLAUDE = 'no claude binary on PATH';

// The tool's line for one failed test: `(fail) <name>`, then its time when it gives one.
const FAIL_LINE = /^\(fail\) (.+?)(?: \[[\d.]+ms\])?$/;

// The failure's line naming each failed test the tool's output names, when there is one.
const failedNotes = (output) => {
  const failed = output.split(/\r?\n/).map((line) => line.match(FAIL_LINE)?.[1]).filter(Boolean);
  return failed.length > 0 ? [`failed: ${failed.join(', ')}`] : [];
};

/**
 * One case, `claude plugin test (<the folder's own name>)`, which runs
 * `claude plugin test <folder>` in that folder and passes when it exits 0.
 * Any other end fails it, naming each `(fail)` test, the exit and the output;
 * with no `claude` on the PATH it skips. One case holds the whole tool run, so
 * its timeout is the file's suite timeout (lib/suite-timeout.js), and the tool is
 * ended a little before it, its output kept. A missing folder throws at the call.
 * @param {string} folder the plugin's folder, from the cwd when relative
 * @returns {void}
 */
export const modCase = (folder) => {
  const dir = path.resolve(folder);
  if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`modCase: no folder ${dir}`);
  hostCase(`claude plugin test (${path.basename(dir)})`, {
    program: 'claude',
    args: ['plugin', 'test', dir],
    lead: 'claude plugin test',
    cwd: dir,
    notesOf: failedNotes,
    notStarted: (err, t) => {
      // A found claude can fail ENOENT too (a `#!` line naming a missing program), so the PATH decides.
      if (filesOnPath('claude').length > 0) throw new Error(`claude did not start: ${err.message}`);
      t.skip(NO_CLAUDE);
    },
  });
};
