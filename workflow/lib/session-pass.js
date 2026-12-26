/**
 * workflow/lib/session-pass.js: the owner passes of the session in CLAUDE_CODE_SESSION_ID, for the engine's own
 * programs: the facts a guard reads (bashFacts over this machine's io), which takeFor and endRun of
 * hooks/mods/owner-pass.js take, and one pass edited under its lock (editPass there), so the ship, npm's script shell and
 * the batch verbs use a pass alike.
 * Usage: const { sessionFacts, editSessionPass } = require('../lib/session-pass'); await editSessionPass('ship', root, edit);
 */

const { ioIn } = require('./io');
const { bashFacts } = require('../../hooks/mods/facts.js');
const { editPass } = require('../../hooks/mods/owner-pass.js');

/**
 * The facts of this process's own call, as a guard reads them.
 * @param {string} cwd the folder they are read in, the repo root for a ship pass
 * @returns {object}
 */
const sessionFacts = (cwd) => bashFacts(ioIn(process.env), process.env, { cwd });

/**
 * Edits the session's `name` pass for the repo at `cwd`; no session id or no pass file writes nothing.
 * @param {string} name the pass (`ship`, `marks`)
 * @param {string} cwd sessionFacts'
 * @param {function((string|null)): (string|null)} edit the pass's text from its text
 * @returns {Promise<string|null>} null, or why the pass could not be written
 */
const editSessionPass = async (name, cwd, edit) => (await editPass(name, sessionFacts(cwd), edit)).failed;

module.exports = { sessionFacts, editSessionPass };
