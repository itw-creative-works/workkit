/**
 * hooks/mods/stages.js: the ship's stage words and which `workkit` calls run its
 * stages program, one home for both sides: the mods import it (the `$.workkit`
 * noun's stagesCall), the engine `require()`s it (workflow/ship/stages.js,
 * workflow/workkit/command-list.js).
 */

/** The command whose stages program `workkit <command> [<stage>]` runs. */
export const STAGES_COMMAND = 'ship';

/** The stages in the order the ship runs them; bare `workkit ship` goes through publish. */
export const STAGES = ['commit', 'push', 'merge', 'release', 'publish', 'deploy'];

/**
 * Whether the call <argv> runs the stages program: STAGES_COMMAND bare, with a
 * flag first or with a stage word (`ship`, `ship --version 1.2.0`, `ship push`);
 * `ship items` and `ship nope` do not.
 * @param {string[]} argv the command's arguments
 * @returns {boolean}
 */
export const stagesCall = ([word = '', sub]) => word === STAGES_COMMAND
  && (sub === undefined || sub.startsWith('-') || STAGES.includes(sub));
