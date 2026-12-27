/**
 * workflow/lib/clone.js: macOS's copy of a whole folder in one system call, CJS:
 * `clonefile` makes the folder and all it holds at a new path, and both share
 * the disk's blocks until one of them changes, so neither ever sees the other's
 * edits. Node has no way to that call, so osascript makes it, once for every pair.
 * Usage: const { cloneAll, keepTimes } = require('./clone');
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('./run');
const { pastLocks } = require('./remove-copy');

// The pairs as JSON on stdin, each call's answer as JSON on stdout: 0 for a
// clone, -1 for a pair it refused. The flag 1 (CLONE_NOFOLLOW) clones a link as a link.
const SCRIPT = `
ObjC.import('Foundation');
ObjC.bindFunction('clonefile', ['int', ['char *', 'char *', 'unsigned int']]);
function run() {
  const bytes = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
  const pairs = JSON.parse($.NSString.alloc.initWithDataEncoding(bytes, $.NSUTF8StringEncoding).js);
  return JSON.stringify(pairs.map(([from, to]) => $.clonefile(from, to, 1)));
}`;

/** `stat`'s times set on `to`, in seconds, which keep the source's `mtimeMs` where a Date keeps only whole milliseconds. */
const keepTimes = (to, stat) => fs.utimesSync(to, stat.atimeMs / 1000, stat.mtimeMs / 1000);

/**
 * What a clone does not carry as the per-file copy does, put right: each
 * folder's times, which the clone sets to now, and a FIFO, a socket or a device, which a copy leaves out.
 * It walks the clone, since the source may change meanwhile.
 */
const settle = (from, to) => {
  for (const entry of fs.readdirSync(to, { withFileTypes: true })) {
    const at = path.join(to, entry.name);
    if (entry.isDirectory()) settle(path.join(from, entry.name), at);
    else if (!entry.isFile() && !entry.isSymbolicLink()) fs.rmSync(at, { force: true });
  }
  const stat = fs.statSync(from, { throwIfNoEntry: false });
  if (stat) keepTimes(to, stat);
};

/**
 * Each pair cloned whole, on a Mac.
 * @param {Array<[string, string]>} pairs `[from, to]`, a folder, a file or a link each, the parent of `to` there
 * @returns {Array<[string, string]>} the pairs still to copy: every one elsewhere, and on a Mac each whose `to`
 *   stands, which the call refuses, or that the disk refused (another disk, or one that cannot clone)
 */
const cloneAll = (pairs) => {
  if (process.platform !== 'darwin' || pairs.length === 0) return pairs;
  const res = spawnSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', SCRIPT], { input: JSON.stringify(pairs), encoding: 'utf8', maxBuffer: Infinity });
  if (res.status !== 0) return pairs;
  const codes = JSON.parse(res.stdout);
  for (const [i, [from, to]] of pairs.entries()) {
    if (codes[i] === 0 && fs.lstatSync(to).isDirectory()) pastLocks(to, () => settle(from, to));
  }
  return pairs.filter((_, i) => codes[i] !== 0);
};

module.exports = { cloneAll, keepTimes };
