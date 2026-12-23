// The session's ship pass as a real-git or ship-command case plants and reads it: the file of the session
// `sess-a.1` (`SESSION_ID`, its file named `sess_a_1`) under a world's machine folder, its text the pass's
// words, one per line, a pass file made readable and not writable, and the words of a pass edit's refusals
// (`isUnrecorded`, the one refusal of a grant that could not be recorded) and of the sentence that ends every refusal
// for want of an owner word (`OPENS`).
// Consumers: test/lib/ship-world.js, test/scripts/githooks.test.js, script-shell.test.js, ship-deploy.test.js,
// ship.test.js, lock.test.js, identity/gh-shim.test.js and gate.test.js, and test/hooks/ship-guard.test.js,
// findings-guard.test.js, owner-pass.test.js and reach-guard.test.js.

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

// A record, no grant and no ask: `used <commit|push> <root> <at>`, the last one-time grant of that act used in a
// repo; `used deploy <run>`, the deploy run that took the grant; `kept deploy <run>`, a run that took nothing.
const isRecord = (line) => line.startsWith('used ') || line.startsWith('kept ');
const linesOf = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean);

/**
 * The grants and asks a ship pass's text holds, one per line, its records left out.
 * @param {string} text
 * @returns {string[]}
 */
const grantLines = (text) => linesOf(text).filter((l) => !isRecord(l));

/**
 * grantLines of the world's pass file.
 * @param {{workflowHome: string}} world
 * @returns {string[]}
 */
const heldLines = (world) => grantLines(fs.readFileSync(passFile(world), 'utf8'));

/**
 * The records in the world's pass file, `used` and `kept` lines, in their order.
 * @param {{workflowHome: string}} world
 * @returns {string[]}
 */
const recordLines = (world) => linesOf(fs.readFileSync(passFile(world), 'utf8')).filter(isRecord);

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

/**
 * Whether `deny` is the one refusal of an act whose grant could not be recorded, as the Contract words it for `guard`
 * and `act`: `<guard>: BLOCKED this <act>: it passed every check, but <why the pass could not be written>, so the grant
 * it uses could not be recorded.`, then `Fix the file or its folder, then run it again.`
 * @param {string} deny - the refusal
 * @param {string} guard - ship-guard, findings-guard or reach-guard
 * @param {string} act - the act as the refusal names it
 * @returns {boolean}
 */
const isUnrecorded = (deny, guard, act) => {
  const [first = '', second, ...rest] = String(deny).split('\n');
  return rest.length === 0 && second === 'Fix the file or its folder, then run it again.'
    && first.startsWith(`${guard}: BLOCKED this ${act}: it passed every check, but `)
    && first.endsWith(', so the grant it uses could not be recorded.') && NOT_WRITTEN.test(first);
};

// The acts a `ship` word covers beside their own, so the sentence naming their word names ship too.
const SHIP_COVERS = ['commit', 'push', 'deploy'];

/**
 * The sentence that ends every refusal for want of the owner's word for `act`, as the Contract words it; for a new
 * issue or pull request on another repo (`create`), the repo's name in the place of the word, and on the home repo his
 * yes alone.
 * @param {string} act - commit, push, deploy, file, ship or create
 * @param {{repo?: string, home?: boolean}} [creation] - a creation's repo, and whether it is the home repo
 * @returns {string}
 */
const OPENS = (act, { repo, home = false } = {}) => {
  const question = act === 'create' ? `File it on ${repo}?` : `${act[0].toUpperCase()}${act.slice(1)} ...?`;
  const yes = `his yes, in any words, to a question of yours that asks for it ("${question}"), which the kit records from your reply`;
  if (home) return `Only ${yes}, opens it.`;
  const said = act === 'create' ? `name "${repo}"` : `word "${act}"${SHIP_COVERS.includes(act) ? ' or "ship"' : ''}`;
  const noun = act === 'create' ? 'name' : 'word';
  return `The ${said} in the owner's own message opens it, and the ${noun} alone on its line always does. So does ${yes}.`;
};

module.exports = {
  SESSION_ID, passFile, plantPass, grantLines, heldLines, recordLines, lockFile, lockPass, NOT_WRITTEN, USED_FIRST, isUnrecorded, OPENS,
};
