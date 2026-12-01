/**
 * workflow/standards/logs.js: the old run logs at the top of a repo's
 * `.workkit/` removed once the repo's log folder is elsewhere. A step of the
 * heal, taking the run object standards.js builds.
 * Usage: const { removeTopLogs } = require('./logs');
 */

const fs = require('fs');
const path = require('path');
const { logDirOf } = require('../../hooks/mods/settings.js');
const { isKitLog } = require('../../hooks/mods/workkit-guard.js');
const { isDir, isFile } = require('../lib/lock');
const { settingsAt } = require('../lib/settings');
const { ok } = require('../lib/voice');
const { WORKKIT_DIR } = require('../user-dir');
const { flag } = require('./flag');

/**
 * The kit's own logs (isKitLog) at the top of the repo root's `.workkit/`,
 * removed, nothing else; none when the repo's log folder is `.workkit` itself
 * or a `logs.dir` that names no folder leaves it unknown. One line names what
 * went; a log that would not go flags the run.
 * @param {{root: string, userDir: string, needsAttention: boolean}} run - the heal's run object
 */
const removeTopLogs = (run) => {
  const folder = logDirOf(settingsAt(run.root, path.join(run.userDir, 'settings.json')));
  if ('error' in folder || folder.dir === WORKKIT_DIR) return;
  const top = path.join(run.root, WORKKIT_DIR);
  if (!isDir(top)) return;
  const removed = [];
  for (const name of fs.readdirSync(top).filter(isKitLog).sort()) {
    const file = path.join(top, name);
    if (!isFile(file)) continue;
    try {
      fs.rmSync(file, { force: true });
      removed.push(name);
    } catch {
      flag(run, `logs: could not remove ${WORKKIT_DIR}/${name}, an old log at the top of ${WORKKIT_DIR}/; remove it by hand`);
    }
  }
  if (removed.length > 0) ok(`logs: removed the old logs at the top of ${WORKKIT_DIR}/ (${removed.join(', ')}); the logs live in ${folder.dir ? `${folder.dir}/` : 'the repo root'} now`);
};

module.exports = { removeTopLogs };
