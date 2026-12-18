// A chat holding a work folder, planted on disk as `workkit work new` leaves it: the folder's session.md under the
// repo's .workkit/state/<work>/, and the chat's work marker in the machine folder naming it held, so the work-guard
// and every other reader of workFolderAt see the folder held. Consumers: test/lib/ship-world.js,
// test/scripts/issue-verbs.test.js, identity/gate.test.js and public/intake.test.js.

const fs = require('fs');
const path = require('path');
const { mods } = require('./mods-inputs');

/**
 * Marks chat <session> as holding the work folder <work> of the repo at <root>, its session.md seeded.
 * @param {string} root - the repo root, as the marker names it (`/` separated)
 * @param {string} session - the chat's session id
 * @param {string} machine - the machine folder (WORKKIT_USER_DIR)
 * @param {string} [work] - the work folder's name
 * @returns {string} the folder
 */
const holdWork = (root, session, machine, work = 'harness') => {
  const folder = `${root}/.workkit/state/${work}`;
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'session.md'), '# Session\n');
  const marker = mods('markers').workMarkerPath(session, machine);
  fs.mkdirSync(path.dirname(marker), { recursive: true });
  fs.writeFileSync(marker, mods('work').workMarkerText({ folder, held: true }));
  return folder;
};

module.exports = { holdWork };
