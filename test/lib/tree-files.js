// The kit's own tree as its source checks read it: every file git tracks or
// would add (untracked and not ignored), so a new file is checked before its
// commit. The shell-list, one-home, run-home and env-names suites share it.

const fs = require('fs');
const path = require('path');
const { SPAWN_TIMEOUT } = require('./harness');
const { spawnSync } = require('./platform');

const KIT = path.join(__dirname, '..', '..');

/**
 * Every file git tracks or would add under the kit root, each still a file on disk.
 * @returns {string[]} each path from the kit root, with `/`, in git's order
 * @throws {Error} when git ls-files fails
 */
const treeFiles = () => {
  const res = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: KIT, encoding: 'utf8', timeout: SPAWN_TIMEOUT,
  });
  if (res.status !== 0) throw new Error(`git ls-files failed: ${res.error || res.stderr}`);
  return res.stdout.split('\0').filter((rel) => rel && fs.statSync(path.join(KIT, rel), { throwIfNoEntry: false })?.isFile());
};

module.exports = { treeFiles };
