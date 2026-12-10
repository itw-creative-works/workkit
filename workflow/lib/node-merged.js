/**
 * workflow/lib/node-merged.js: a Node program run whole by the running Node,
 * its stdout and stderr in the one order they came, as `2>&1` captures them.
 * Usage: const { runMerged } = require('../lib/node-merged');
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('./run');
const { withScratch } = require('./scratch');
const { chomp } = require('../../hooks/mods/text.js');

/**
 * `node <args>` from `cwd`, both streams into one scratch file so its lines
 * keep the order the program wrote them in.
 * @param {string[]} args - the argv after process.execPath: the program, then its arguments
 * @param {string} cwd - the folder it runs from
 * @returns {{rc: number, out: string}} its exit code, 1 when it had none, and its output, trailing newlines dropped
 * @throws {Error} when no scratch folder can be made for the output
 */
const runMerged = (args, cwd) => withScratch((scratch) => {
  const log = path.join(scratch, 'out.log');
  const fd = fs.openSync(log, 'w');
  let res;
  try {
    res = spawnSync(process.execPath, args, { cwd, stdio: ['ignore', fd, fd], windowsHide: true });
  } finally {
    fs.closeSync(fd);
  }
  return { rc: res.status ?? 1, out: chomp(fs.readFileSync(log, 'utf8')) };
}, 'workkit-run.', (err) => { throw err; });

module.exports = { runMerged };
