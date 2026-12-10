// The session's ship pass as a real-git or ship-command case plants and reads it: the file of the session
// `sess-a.1` (`SESSION_ID`, its file named `sess_a_1`) under a world's machine folder, its text the pass's
// words, one per line, a pass file made readable and not writable, and the words of a pass edit's refusals.
// Consumers: test/lib/ship-world.js, test/scripts/githooks.test.js, ship.test.js, lock.test.js,
// identity/gh-shim.test.js and gate.test.js, and test/hooks/ship-guard.test.js and findings-guard.test.js.

const fs = require('fs');
const path = require('path');

const SESSION_ID = 'sess-a.1';

/**
 * The ship pass file of `SESSION_ID` under the world's machine folder.
 * @param {{workflowHome: string}} world - a world from mkRepo or mkShipWorld
 * @returns {string}
 */
const passFile = (world) => path.join(world.workflowHome, 'markers', 'claude-ship-pass', 'sess_a_1');

/**
 * Writes the pass holding `words`, joined by a newline, '' for none.
 * @param {{workflowHome: string}} world
 * @param {...string} words
 */
const plantPass = (world, ...words) => {
  fs.mkdirSync(path.dirname(passFile(world)), { recursive: true });
  fs.writeFileSync(passFile(world), words.join('\n'));
};

/**
 * The lines the pass file holds, each trimmed, a blank one dropped.
 * @param {{workflowHome: string}} world
 * @returns {string[]}
 */
const heldLines = (world) => fs.readFileSync(passFile(world), 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);

/**
 * Makes a pass file readable and not writable: the file and its folder read-only, so neither a write in place
 * nor a write beside it and a rename lands. The modes hold only off Windows and for a user who is not root
 * (`skipWithoutModes`). Call the answer to make both writable again, so the scratch folder can be removed.
 * @param {string} file - the pass file, already written
 * @returns {Function} the undo
 */
const lockFile = (file) => {
  fs.chmodSync(file, 0o444);
  fs.chmodSync(path.dirname(file), 0o555);
  return () => {
    fs.chmodSync(path.dirname(file), 0o755);
    fs.chmodSync(file, 0o644);
  };
};

/** lockFile over the world's planted ship pass. */
const lockPass = (world) => lockFile(passFile(world));

// A refusal's word that the pass could not be written, as a guard says it over a locked pass.
const NOT_WRITTEN = /could not be written|cannot be written|could not write|cannot write/i;

// The word of the deny a spend answers when another call used the grant first.
const USED_FIRST = /another call/i;

module.exports = {
  SESSION_ID, passFile, plantPass, heldLines, lockFile, lockPass, NOT_WRITTEN, USED_FIRST,
};
