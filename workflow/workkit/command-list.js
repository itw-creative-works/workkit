/**
 * workflow/workkit/command-list.js: the kit's one list of its commands, each
 * with the permission its rule lands in, any verbs or stages, and the event a
 * write command fires, and its readers. The route, the allow rules, the ship's
 * stages, the hooks and the command log read it here.
 * A command whose verbs share its permission lists them in `verbs` (`batch`); a
 * command whose verbs each need their own permission is one entry per verb,
 * `<command> <verb>` (`ship deploy`).
 * Usage: const { COMMANDS, commandsWith, commandListed, commandVerbs, verbCommands,
 *   eventName, commandEvents, stagesCall, wrappedEvent } = require('./command-list');
 */

const { STAGES } = require('../ship/stages');

// allow keeps `Bash(workkit <command>:*)` at permissions.allow, ask at
// permissions.ask, none keeps no rule (a command that runs other code); `event`
// names a write command's before<Name> and after<Name>, one per `writes` verb
// joined to it (`IssueComment`). The entry refuses a first word with no entry here.
const COMMANDS = [
  { command: 'help', permission: 'allow' },
  { command: 'setup', permission: 'allow', event: 'Setup' },
  { command: 'update', permission: 'allow', event: 'Update' },
  { command: 'doctor', permission: 'allow' },
  { command: 'publish', permission: 'allow', event: 'SitePublish' },
  { command: 'brief', permission: 'allow', event: 'Brief' },
  { command: 'log', permission: 'allow' },
  { command: 'test', permission: 'none' },
  { command: 'tools', permission: 'allow' },
  {
    command: 'public',
    permission: 'allow',
    verbs: ['intake', 'mirror', 'close'],
    event: 'Public',
    writes: ['intake', 'mirror', 'close'],
  },
  {
    command: 'issue',
    permission: 'allow',
    verbs: ['comment', 'create', 'edit', 'close', 'transfer', 'ask'],
    event: 'Issue',
    writes: ['comment', 'create', 'edit', 'close', 'transfer'],
  },
  {
    command: 'ship', permission: 'allow', stages: STAGES, event: 'Ship',
  },
  { command: 'ship items', permission: 'allow' },
  { command: 'ship plan', permission: 'allow' },
  { command: 'ship deploy', permission: 'ask' },
  { command: 'review', permission: 'allow', verbs: ['covers', 'mark'] },
  { command: 'triage', permission: 'allow', verbs: ['mark'] },
  { command: 'batch', permission: 'allow', verbs: ['show', 'add', 'edit', 'remove', 'move', 'go'] },
  { command: 'proof red', permission: 'none' },
  { command: 'changelog', permission: 'allow', verbs: ['lint'] },
  { command: 'tower', permission: 'none' },
  { command: 'enable', permission: 'allow', event: 'Enable' },
  { command: 'decline', permission: 'allow' },
  { command: 'heal', permission: 'allow', event: 'Heal' },
  { command: 'state', permission: 'allow' },
  { command: 'repos', permission: 'allow' },
  { command: 'note', permission: 'allow', event: 'Note' },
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
 * The verbs of <word>: its entry's `verbs` (`batch`), else its `stages`, then
 * the second word of each entry whose first word is <word>, once each, in the
 * list's order (`ship` gives its six stages, then `items` and `plan`); `setup` none.
 * @param {string} word
 * @returns {string[]}
 */
const commandVerbs = (word) => {
  const entry = COMMANDS.find((each) => each.command === word);
  if (entry?.verbs) return entry.verbs;
  const seconds = COMMANDS
    .filter((each) => each.command.startsWith(`${word} `))
    .map((each) => each.command.slice(word.length + 1));
  return [...new Set([...(entry?.stages || []), ...seconds])];
};

/**
 * The first words that have verbs, in the list's order: `public`, `issue`, `ship`, ...
 * @returns {string[]}
 */
const verbCommands = () => [...new Set(COMMANDS.map((entry) => entry.command.split(' ')[0]))]
  .filter((word) => commandVerbs(word).length > 0);

/**
 * An event's <Name>: <prefix> then <word> with its first letter raised (`Issue`
 * and `comment` give `IssueComment`, '' and `push` give `Push`).
 * @param {string} prefix
 * @param {string} word
 * @returns {string}
 */
const eventName = (prefix, word) => `${prefix}${word.charAt(0).toUpperCase()}${word.slice(1)}`;

/** An entry's <Name>s: its event, or one per `writes` verb; none for an entry with no event. */
const namesOf = (entry) => {
  if (!entry.event) return [];
  return entry.writes ? entry.writes.map((verb) => eventName(entry.event, verb)) : [entry.event];
};

/**
 * Every <Name> a command fires, in the list's order (`Setup`, ..., `IssueComment`, ..., `Ship`, ...).
 * @returns {string[]}
 */
const commandEvents = () => COMMANDS.flatMap(namesOf);

/**
 * Whether the call <argv> runs a command's stages program: a command with
 * `stages` bare, with a flag first or with a stage word (`ship`, `ship
 * --version 1.2.0`, `ship push`); `ship items` and `ship nope` do not.
 * @param {string[]} argv the command's arguments
 * @returns {boolean}
 */
const stagesCall = ([word = '', sub]) => {
  const entry = COMMANDS.find((each) => each.command === word);
  if (!entry?.stages) return false;
  return sub === undefined || sub.startsWith('-') || entry.stages.includes(sub);
};

/**
 * The <Name> the router wraps the call <argv> in, or null: a read, marker or
 * plan command, a verb not in `writes`, and a command with `stages`, whose own
 * program fires its events where its work runs, get none.
 * @param {string[]} argv the command's arguments, a listed command first
 * @returns {string|null}
 */
const wrappedEvent = ([word = '', sub = '']) => {
  const entry = COMMANDS.find((each) => each.command === `${word} ${sub}`)
    || COMMANDS.find((each) => each.command === word);
  if (!entry || !entry.event || entry.stages) return null;
  if (!entry.writes) return entry.event;
  return entry.writes.includes(sub) ? eventName(entry.event, sub) : null;
};

module.exports = {
  COMMANDS, commandsWith, commandListed, commandVerbs, verbCommands, eventName, commandEvents, stagesCall, wrappedEvent,
};
