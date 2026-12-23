/**
 * workflow/lib/session-pass.js: one owner pass of the session in CLAUDE_CODE_SESSION_ID edited from the engine, under
 * its lock (editPass in hooks/mods/owner-pass.js), with the facts a guard reads (bashFacts over this machine's io), so
 * the ship, npm's script shell and the batch verbs edit a pass alike.
 * Usage: const { editSessionPass } = require('../lib/session-pass'); await editSessionPass('ship', root, edit);
 */

const { ioIn } = require('./io');
const { bashFacts } = require('../../hooks/mods/facts.js');
const { editPass } = require('../../hooks/mods/owner-pass.js');

/**
 * Edits the session's `name` pass for the repo at `cwd`; no session id or no pass file writes nothing.
 * @param {string} name the pass (`ship`, `marks`)
 * @param {string} cwd the folder the facts are read in, the repo root for a ship pass
 * @param {function((string|null)): (string|null)} edit the pass's text from its text
 * @returns {Promise<string|null>} null, or why the pass could not be written
 */
const editSessionPass = async (name, cwd, edit) => (await editPass(name, bashFacts(ioIn(process.env), process.env, { cwd }), edit)).failed;

module.exports = { editSessionPass };
