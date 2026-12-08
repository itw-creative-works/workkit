/**
 * workflow/standards/agents-move.js: the agents' working files moved out of a
 * repo's committed `.workkit/agents/`, which holds the repo's add-ons alone,
 * into the ignored `.workkit/state/`. A step of the heal, taking the run object
 * standards.js builds.
 * Usage: const { moveAgentsScratch } = require('./agents-move');
 */

const fs = require('fs');
const path = require('path');
const { kitAgentFile } = require('../../hooks/mods/addon.js');
const { ADDONS_DIR, STATE_DIR } = require('../../hooks/mods/settings.js');
const { gitIn } = require('../lib/git');
const { isDir, isFile } = require('../lib/lock');
const { ok } = require('../lib/voice');
const { flag } = require('./flag');

// The top entries of the add-ons folder git tracks: a committed one never moves.
const trackedEntries = (root) => {
  const res = gitIn(root, ['ls-files', '-z', '--', ADDONS_DIR], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  return new Set(String(res.stdout ?? '').split('\0').filter(Boolean).map((file) => file.slice(ADDONS_DIR.length + 1).split('/')[0]));
};

/**
 * Each top entry of `.workkit/agents/` renamed to the same name under
 * `.workkit/state/`, but an entry git tracks and a kit agent's `<name>.md`;
 * with `session.md` there at the start (the layout before the add-ons) a
 * `<name>.md` is scratch too and moves. One line names what went; an entry
 * both folders hold, or one whose rename fails, stays and flags the run.
 * @param {{root: string, kit: string, needsAttention: boolean}} run - the heal's run object
 */
const moveAgentsScratch = (run) => {
  const from = path.join(run.root, ADDONS_DIR);
  if (!isDir(from)) return;
  const to = path.join(run.root, STATE_DIR);
  const entries = fs.readdirSync(from).sort();
  const oldLayout = entries.includes('session.md');
  const tracked = trackedEntries(run.root);
  const isAddon = (name) => {
    const kitFile = kitAgentFile(run.kit, name);
    return !oldLayout && kitFile !== null && isFile(kitFile);
  };
  const moved = [];
  for (const name of entries.filter((entry) => !tracked.has(entry) && !isAddon(entry))) {
    try {
      if (fs.lstatSync(path.join(to, name), { throwIfNoEntry: false })) {
        flag(run, `state: ${ADDONS_DIR}/${name} not moved: ${STATE_DIR}/${name} is there too; keep the one you need in ${STATE_DIR}/ and remove the other`);
        continue;
      }
      fs.mkdirSync(to, { recursive: true });
      fs.renameSync(path.join(from, name), path.join(to, name));
      moved.push(name);
    } catch (err) {
      flag(run, `state: could not move ${ADDONS_DIR}/${name} to ${STATE_DIR}/ (${err.message}); move it by hand`);
    }
  }
  if (moved.length > 0) ok(`state: moved ${moved.join(', ')} from ${ADDONS_DIR}/ to ${STATE_DIR}/`);
};

module.exports = { moveAgentsScratch };
