/**
 * hooks/mods/writes.js: whether a shell command writes, the kit's one read of it for the hooks module and a plugin beside
 * it (the `$.workkit` noun's writesOf): a command's program past its assignments, shell keywords and wrappers (programOf),
 * the commands it runs, a shell's `-c` script read as its own commands (commandsRun), and the writes they make by git's
 * lists here, gh's argv read and list (argv.js, the gh shim's) and the router's own list of workkit's write commands
 * (commands.js), the engine's homes too.
 */

import {
  GH_WRITES, flagValues, flagWord, positionalsAt, spellingsOf, subOf,
} from './argv.js';
import { commandEntry, wrappedEvent } from './commands.js';
import { BUILDING } from './gh.js';
import { ASSIGNMENT, LEADERS, commandsIn } from './shell.js';
import { stagesCall } from './stages.js';
import { STASH_READS, gitSubcommand } from './tree-guard.js';

/** The git subcommands that write in every form, read past git's global options (gitSubcommand in tree-guard.js). */
export const GIT_WRITES = ['add', 'am', 'apply', 'checkout', 'cherry-pick', 'clean', 'commit', 'merge', 'mv', 'pull', 'push', 'rebase', 'reset', 'restore', 'revert', 'rm', 'switch'];

// The wrappers that run the command after them: each with its options that take the next word as their value, and how
// many words stand between those options and the command (`timeout`'s duration).
const WRAPPERS = new Map([
  ['sudo', { valued: ['-u', '-g', '-C', '-D', '-h', '-p', '-r', '-t', '-U', '-T'] }],
  ['env', { valued: ['-u', '--unset', '-C', '--chdir', '-S', '--split-string'] }],
  ['command', { valued: [] }],
  ['time', { valued: ['-f', '-o'] }],
  ['exec', { valued: ['-a'] }],
  ['xargs', { valued: ['-n', '-L', '-P', '-I', '-d', '-E', '-s', '-a'] }],
  ['timeout', { valued: ['-s', '--signal', '-k', '--kill-after'], operands: 1 }],
  ['nohup', { valued: [] }],
]);

// The shells whose `-c` script is the command they run.
const SHELLS = ['sh', 'bash', 'zsh', 'dash', 'ksh'];

/**
 * A command's program and the words after it: its leading assignments, the words that open a command (LEADERS and
 * ASSIGNMENT in shell.js) and wrappers (each with its value options and operands) passed over, the program as its
 * file's base name (`/usr/bin/git` is `git`).
 * @param {string[]} words the command's words (commandsIn in shell.js)
 * @returns {{program: string, args: string[]}|null} null for a command with no program
 */
export function programOf(words) {
  let at = 0;
  while (at < words.length) {
    const wrapper = WRAPPERS.get(words[at]);
    if (wrapper) {
      at += 1;
      while (words[at]?.startsWith('-')) at += wrapper.valued.includes(words[at]) ? 2 : 1;
      at += wrapper.operands ?? 0;
    } else if (ASSIGNMENT.test(words[at]) || LEADERS.has(words[at])) {
      at += 1;
    } else {
      return { program: words[at].split(/[\\/]/).pop(), args: words.slice(at + 1) };
    }
  }
  return null;
}

const found = (write, kind = 'write') => ({ write, kind });

// The flags that add labels to an issue, by the write: an edit's added labels, and a new issue's own.
const ADDS = { edit: ['--add-label'], create: spellingsOf('issue', ['--label']) };

// An issue write by gh or workkit records on its issue, but an edit adding BUILDING, or an issue created at it, starts a build.
const issueWrite = (program, verb, args) => {
  const added = Object.hasOwn(ADDS, verb) ? flagValues(args, ADDS[verb]) : [];
  const labels = added.flatMap((value) => value.split(',').map((label) => label.trim()));
  return found(`${program} issue ${verb}`, labels.includes(BUILDING) ? 'build' : 'record');
};

// The git subcommands that write in some forms alone, each by its flags: `writes` and `reads` those that make it a write
// or a read, `valued` those that take the next word as their value, in long and short spellings.
const TAG = {
  writes: ['-d', '--delete'],
  reads: ['-l', '--list', '-n', '-v', '--verify', '--contains', '--no-contains', '--merged', '--no-merged', '--points-at', '--column', '--sort', '--format'],
  valued: ['-m', '--message', '-F', '--file', '-u', '--local-user', '--cleanup', '--contains', '--no-contains', '--merged', '--no-merged', '--points-at', '--sort', '--format'],
};
const BRANCH = {
  writes: ['-d', '-D', '--delete', '-m', '-M', '--move', '-c', '-C', '--copy', '-u', '--set-upstream-to', '--unset-upstream', '--edit-description'],
  reads: ['-l', '--list', '-a', '--all', '-r', '--remotes', '-v', '--verbose', '--show-current', '--contains', '--no-contains', '--merged', '--no-merged', '--points-at', '--sort', '--format', '--column'],
  valued: ['-u', '--set-upstream-to', '--contains', '--no-contains', '--merged', '--no-merged', '--points-at', '--sort', '--format'],
};
const CONFIG = {
  writes: ['-e', '--edit', '--unset', '--unset-all', '--add', '--replace-all', '--rename-section', '--remove-section'],
  reads: ['-l', '--list', '--get', '--get-all', '--get-regexp', '--get-urlmatch', '--get-color', '--get-colorbool'],
  valued: ['-f', '--file', '--blob', '--type', '--default', '--comment'],
};
// `git config`'s own verbs, whether each writes.
const CONFIG_VERBS = new Map([['set', true], ['unset', true], ['rename-section', true], ['remove-section', true], ['edit', true], ['get', false], ['list', false]]);

// A call's form by its subcommand's flags (TAG, BRANCH, CONFIG): whether one that writes or one that reads is there, and
// its positional words. A short cluster is read letter by letter up to one that takes a value, the rest of it that value.
function formOf({ writes, reads, valued }, args) {
  const flags = [];
  const words = [];
  for (let i = 0; i < args.length; i++) {
    const word = args[i];
    if (word === '--') {
      words.push(...args.slice(i + 1));
      break;
    }
    if (word.startsWith('--')) {
      const { name, joined } = flagWord(word);
      flags.push(name);
      if (joined === null && valued.includes(name)) i++;
    } else if (word.length > 1 && word.startsWith('-')) {
      const letters = [...word.slice(1)].map((letter) => `-${letter}`);
      const at = letters.findIndex((letter) => valued.includes(letter));
      flags.push(...(at === -1 ? letters : letters.slice(0, at + 1)));
      if (at === letters.length - 1) i++;
    } else {
      words.push(word);
    }
  }
  return { isWrite: flags.some((flag) => writes.includes(flag)), isRead: flags.some((flag) => reads.includes(flag)), words };
}

// Whether a call of such a subcommand writes: a flag that writes, else, with none that reads, its positional words do
// (`names`: a tag or a branch named; a config key and its value, or a verb of its own that writes).
const formWrites = (form, args, names) => {
  const { isWrite, isRead, words } = formOf(form, args);
  return isWrite || (!isRead && names(words));
};

const FORM_WRITES = {
  tag: (args) => formWrites(TAG, args, (words) => words.length > 0),
  branch: (args) => formWrites(BRANCH, args, (words) => words.length > 0),
  config: (args) => formWrites(CONFIG, args, ([verb, ...rest]) => CONFIG_VERBS.get(verb) ?? rest.length > 0),
  stash: ([form]) => !STASH_READS.includes(form),
};

const gitWrite = (args) => {
  const { sub, rest } = gitSubcommand(args);
  const writes = GIT_WRITES.includes(sub) || (Object.hasOwn(FORM_WRITES, sub) && FORM_WRITES[sub](rest));
  return writes ? found(`git ${sub}`) : null;
};

// The flags that send a `gh api` call a body, each in any spelling gh takes.
const API_SENDS = [...spellingsOf('api', ['--field', '--raw-field']), '--input'];

// gh's verb and its subcommand as the gh shim reads them (subOf); `gh api` by its method and fields.
const ghWrite = (args) => {
  const [verb = ''] = args;
  const sub = subOf(args);
  if (verb === 'api') {
    const method = flagValues(args, spellingsOf('api', ['--method'])).at(-1) ?? 'GET';
    const sends = args.some((word) => word.startsWith('-') && API_SENDS.includes(flagWord(word).name));
    return method.toUpperCase() !== 'GET' || sends ? found('gh api') : null;
  }
  if (!GH_WRITES.includes(sub)) return null;
  return verb === 'issue' ? issueWrite('gh', sub, args) : found(`gh ${verb} ${sub}`);
};

// workkit's write commands: a build's start, a batch's go, a join, the ship's stages program and every command the
// router wraps in its write event (wrappedEvent in commands.js), an issue's among them.
const workkitWrite = (args) => {
  const [command = '', verb = ''] = args;
  if (command === 'batch' && verb === 'go') return found('workkit batch go', 'batch-go');
  // `batch add` with no `--batch` lists the open batches or makes a new waiting one, and starts nothing either way.
  if (command === 'batch' && verb === 'add') return flagValues(args, ['--batch']).length > 0 ? found('workkit batch add', 'join') : null;
  if (stagesCall(args)) return found(`workkit ${command}${verb && !verb.startsWith('-') ? ` ${verb}` : ''}`);
  if (wrappedEvent(args) === null) return null;
  if (command === 'issue') return issueWrite('workkit', verb, args);
  const entry = commandEntry(args);
  return found(`workkit ${entry.writes ? `${entry.command} ${verb}` : entry.command}`);
};

const PROGRAMS = new Map([['git', gitWrite], ['gh', ghWrite], ['workkit', workkitWrite]]);

// A shell's `-c` script: its first positional word, where a short cluster of its options before it holds `c`; else null.
const scriptOf = (args) => {
  const at = positionalsAt(args, ['-o', '-O'])[0];
  return at !== undefined && args.slice(0, at).some((word) => /^-[A-Za-z]*c[A-Za-z]*$/.test(word)) ? args[at] : null;
};

/**
 * The simple commands one command runs, in order: a shell's `-c` script (`bash -c`, `sh -c`, past its wrappers) each
 * command of its script (commandsIn in shell.js), each read the same way; any other command, a shell with no script
 * among them, itself. The one reading of a script, which writesOf and commandActs (owner-pass.js) share.
 * @param {string[]} words the command's words (commandsIn in shell.js)
 * @returns {string[][]}
 */
export function commandsRun(words) {
  const call = programOf(words);
  const script = call !== null && SHELLS.includes(call.program) ? scriptOf(call.args) : null;
  return script === null ? [words] : commandsIn(script).flatMap(commandsRun);
}

/**
 * Every write a command makes, in order: one for each command it runs (commandsRun) whose program's list names a write,
 * `words` that command's own words. `kind` is `build` for an issue edit adding BUILDING, or an issue created at it (`gh
 * issue edit`/`create`, `workkit issue edit`/`create`), `record` for every other `gh issue` or `workkit issue` write (a
 * create, a comment, a close, an edit), `batch-go` for `workkit batch go`, `join` for `workkit batch add --batch`, else
 * `write`; `write` names it as `<program> <words>`.
 * @param {string[]} words the command's words (commandsIn in shell.js)
 * @returns {Array<{write: string, kind: 'build'|'record'|'batch-go'|'join'|'write', words: string[]}>} none for a command that writes nothing
 */
export function writesOf(words) {
  return commandsRun(words).flatMap((run) => {
    const call = programOf(run);
    const write = call === null ? null : PROGRAMS.get(call.program)?.(call.args) ?? null;
    return write === null ? [] : [{ ...write, words: run }];
  });
}
