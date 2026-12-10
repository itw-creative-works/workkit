/**
 * workflow/workkit/command-list.js: the kit's one list of its commands, each
 * with the permission its rule lands in and any verbs, and its four readers. The
 * route, the allow rules, the ship verbs and the command log read it here; it
 * needs no other piece of the command.
 * A command whose verbs share its permission lists them in `verbs` (`batch`); a
 * command whose verbs each need their own permission is one entry per verb,
 * `<command> <verb>` (`ship deploy`).
 * Usage: const { COMMANDS, commandsWith, commandListed, commandVerbs, verbCommands } = require('./command-list');
 */

// allow keeps `Bash(workkit <command>:*)` at permissions.allow, ask at
// permissions.ask, none keeps no rule (a command that runs other code). The
// entry refuses a first word with no entry here.
const COMMANDS = [
  { command: 'help', permission: 'allow' },
  { command: 'setup', permission: 'allow' },
  { command: 'update', permission: 'allow' },
  { command: 'doctor', permission: 'allow' },
  { command: 'publish', permission: 'allow' },
  { command: 'brief', permission: 'allow' },
  { command: 'log', permission: 'allow' },
  { command: 'test', permission: 'none' },
  { command: 'tools', permission: 'allow' },
  { command: 'public', permission: 'allow', verbs: ['intake', 'mirror', 'close'] },
  { command: 'issue', permission: 'allow', verbs: ['comment', 'create', 'edit', 'close', 'transfer', 'ask'] },
  { command: 'ship items', permission: 'allow' },
  { command: 'ship commit', permission: 'allow' },
  { command: 'ship push', permission: 'allow' },
  { command: 'ship release', permission: 'allow' },
  { command: 'ship watch', permission: 'allow' },
  { command: 'ship close', permission: 'allow' },
  { command: 'ship cut', permission: 'allow' },
  { command: 'ship consumers', permission: 'allow' },
  { command: 'ship plan', permission: 'allow' },
  { command: 'ship publish', permission: 'allow' },
  { command: 'ship deploy', permission: 'ask' },
  { command: 'ship end', permission: 'allow' },
  { command: 'review', permission: 'allow', verbs: ['covers', 'mark'] },
  { command: 'triage', permission: 'allow', verbs: ['mark'] },
  { command: 'batch', permission: 'allow', verbs: ['show', 'add', 'edit', 'remove', 'move', 'go'] },
  { command: 'proof red', permission: 'none' },
  { command: 'changelog', permission: 'allow', verbs: ['lint'] },
  { command: 'tower', permission: 'none' },
  { command: 'enable', permission: 'allow' },
  { command: 'decline', permission: 'allow' },
  { command: 'heal', permission: 'allow' },
  { command: 'state', permission: 'allow' },
  { command: 'note', permission: 'allow' },
  { command: 'prove', permission: 'none' },
  { command: 'supervise', permission: 'none' },
  { command: 'watch', permission: 'allow' },
];

/**
 * The commands with <permission>, in the list's order.
 * @param {'allow'|'ask'|'none'} permission
 * @returns {string[]} none for a permission no entry holds
 */
const commandsWith = (permission) => COMMANDS.filter((entry) => entry.permission === permission).map((entry) => entry.command);

/**
 * Whether an entry's first word is <word>: `ship` and
 * `proof` are, `red` is not, and an empty word never is.
 * @param {string} word
 * @returns {boolean}
 */
const commandListed = (word) => COMMANDS.some((entry) => entry.command.split(' ')[0] === word);

/**
 * The verbs of <word>: its entry's `verbs` (`batch`), else the second word of
 * each entry whose first word is <word>, in the list's order (`ship` gives its
 * twelve); `setup` none.
 * @param {string} word
 * @returns {string[]}
 */
const commandVerbs = (word) => {
  const entry = COMMANDS.find((each) => each.command === word);
  if (entry?.verbs) return entry.verbs;
  return COMMANDS
    .filter((each) => each.command.startsWith(`${word} `))
    .map((each) => each.command.slice(word.length + 1));
};

/**
 * The first words that have verbs, in the list's order: `public`, `issue`, `ship`, ...
 * @returns {string[]}
 */
const verbCommands = () => [...new Set(COMMANDS.map((entry) => entry.command.split(' ')[0]))]
  .filter((word) => commandVerbs(word).length > 0);

module.exports = {
  COMMANDS, commandsWith, commandListed, commandVerbs, verbCommands,
};
