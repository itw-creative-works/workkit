/**
 * hooks/mods/deploy-command.js: which command is a repo's deploy, read off its root package.json's deploy script
 * (deployName in stages.js), so no list names one: the command that script ends on (deployCommand), whether another
 * command is the same one (runsDeploy), and whether an npm event is the repo's deploy (isDeployEvent). npm's script shell
 * and the grant note ask it. Two commands are the same when their program and their words are, whatever their flags.
 */

import { NPM_RUNS, NPM_VALUED, positionalsAt } from './argv.js';
import { commandsIn } from './shell.js';
import { UNPARSED, deployName } from './stages.js';
import { commandsRun, programOf } from './writes.js';

// npm's verbs that run a command of a package, as npx does.
const NPM_EXECS = ['exec', 'x'];
// npm's verbs that run a package script, its own name for one of them included.
const NPM_SCRIPTS = [...NPM_RUNS, 'test', 'start', 'stop', 'restart'];

// What a deploy script may end on once the deploy ran: the shell's own commands (`|| true`, `&& echo done`), the words
// that close a block (`fi`), and `tee`, which copies the deploy's output to a log. None deploys.
const SHELL_ENDS = ['echo', 'printf', 'true', 'false', 'exit', 'test', '[', ':', 'cd', 'fi', 'done', 'esac', '}', 'tee'];

// A redirection from where it starts in a word (`2>&1`, `>d.log`, `deploy>d.log`).
const REDIRECT = /(?:^\d*|&?)[<>].*$/s;

const isFlag = (word) => word.startsWith('-');

// A command's words without its redirections, the file named in the word after an operator (`> d.log`) among them.
const plainWords = (words) => words.filter((_, i) => !/[<>]$/.test(words[i - 1] ?? ''))
  .map((word) => word.replace(REDIRECT, '')).filter(Boolean);

// A simple command's program and arguments (programOf), its redirections left out and an `npx` or `npm exec` in front
// passed over with its own flags; null for a command with no program, or none after the npx.
function callOf(words) {
  const call = programOf(plainWords(words));
  if (call === null) return null;
  const at = positionalsAt(call.args, NPM_VALUED);
  const isExec = call.program === 'npm' && NPM_EXECS.includes(call.args[at[0]]);
  if (call.program !== 'npx' && !isExec) return call;
  const start = isExec ? at[1] : at[0];
  return start === undefined ? null : callOf(call.args.slice(start));
}

// Whether a call runs an npm script by its name, so npm starts that script as an event of its own.
const runsScript = ({ program, args }) => program === 'npm' && NPM_SCRIPTS.includes(args[positionalsAt(args, NPM_VALUED)[0]]);

// A call's program and its words: those in a row after it, the flags before them passed over and the first flag after
// them ending them, so the value of a flag after them is never read as a word.
function nameOf({ program, args }) {
  const first = args.findIndex((word) => !isFlag(word));
  const words = first === -1 ? [] : args.slice(first);
  const end = words.findIndex(isFlag);
  return [program, ...(end === -1 ? words : words.slice(0, end))].join(' ');
}

// Every simple command of a shell text, a shell's `-c` script read as its own.
const commandsOf = (text) => commandsIn(text).flatMap(commandsRun);

/**
 * The command a repo's deploy is: the last one of its deploy script that is no SHELL_ENDS, as its program and its words
 * (`omega deploy`).
 * @param {string|null} text the root package.json's text, null where there is none
 * @returns {string|null} null for no deploy script, a text that does not parse, or a script that ends on an npm script,
 *   which npm starts by its name
 */
export function deployCommand(text) {
  const name = deployName(text);
  if (name === null || name === UNPARSED) return null;
  const calls = commandsOf(String(JSON.parse(text).scripts[name])).map(callOf);
  const call = calls.filter((each) => each !== null && !SHELL_ENDS.includes(each.program)).at(-1) ?? null;
  return call === null || runsScript(call) ? null : nameOf(call);
}

/**
 * Whether one simple command is the repo's deploy: its program and its words are the deploy's. One asking for help is none.
 * @param {string[]} words the command's words (commandsIn in shell.js)
 * @param {string|null} command deployCommand's answer
 * @returns {boolean}
 */
export function runsDeploy(words, command) {
  if (command === null || words.includes('--help')) return false;
  const call = callOf(words);
  return call !== null && nameOf(call) === command;
}

// The script an npm event runs: its name less a `pre` or `post` (`predeploy` runs around `deploy`).
const lifecycleScript = (event) => String(event ?? '').replace(/^(?:pre|post)/, '');

/**
 * Whether the deploy judge rules on an npm event: an `npx` event (npx's and `npm exec`'s) where a command of its script is
 * the repo's deploy (runsDeploy); any other where it is one of the root's deploy script, its `pre` and `post` too, in any
 * package, or where the root package.json does not parse (UNPARSED), since then it cannot be told. Every other event runs plain.
 * @param {string|null} text the root package.json's text, null where there is none
 * @param {string|undefined} event npm_lifecycle_event
 * @param {string} [script] the text npm hands the shell, read for an `npx` event alone
 * @returns {boolean}
 */
export function isDeployEvent(text, event, script = '') {
  if (event === 'npx') {
    const command = deployCommand(text);
    return command !== null && commandsOf(script).some((words) => runsDeploy(words, command));
  }
  const name = deployName(text);
  return name === UNPARSED || (name !== null && lifecycleScript(event) === name);
}
