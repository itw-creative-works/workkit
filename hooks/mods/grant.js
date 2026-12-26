/**
 * hooks/mods/grant.js: the passes Claude Code's note after the owner allows a command auto mode blocked
 * opens (safety:owner-pass). The note is no owner prompt (GRANT, isSystemPrompt in frame.js), but the
 * `git commit`, `git push`, `workkit ship` stage or deploy command it quotes is his grant for that call; no other word
 * of it is read.
 */

import { PASSES } from './acts.js';
import { NPM_RUNS, NPM_VALUED, positionalsAt } from './argv.js';
import { runsDeploy } from './deploy-command.js';
import { GRANT_HEAD } from './frame.js';
import { commandActs } from './owner-pass.js';
import { commandsIn } from './shell.js';
import { commandsRun, programOf } from './writes.js';

// What stands between two quoted commands of a list: a comma or a stop, and the space after it.
const BETWEEN = /^[,.]?\s*/;
// The words a granted call opens: the ship pass's own, but `ship`, which no one command runs.
const GRANT_PASSES = PASSES.ship.triggers.filter((word) => word !== 'ship');

// The JSON string opening at `at` (a `"`) through its first unescaped closing quote: its text and the index
// past it, or null where it never closes or does not parse, the note's text being Claude Code's to change.
function jsonStringAt(text, at) {
  let i = at + 1;
  while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
  if (i >= text.length) return null;
  try {
    return { command: JSON.parse(text.slice(at, i + 1)), end: i + 1 };
  } catch {
    return null;
  }
}

// The commands a grant note quotes after its opening, each a JSON string: the `this exact` form's one, the
// `these exact` form's each in turn; a note quoting none, all it holds there. A quoted one that does not read opens nothing.
function grantedCommands(text) {
  const head = GRANT_HEAD.exec(text);
  if (!head) return [];
  const rest = text.slice(head[0].length).trimStart();
  if (!rest.startsWith('"')) return [rest];
  const commands = [];
  let at = 0;
  while (rest[at] === '"') {
    const quoted = jsonStringAt(rest, at);
    if (!quoted) return [];
    commands.push(quoted.command);
    if (head[1] === 'this') break;
    at = quoted.end + rest.slice(quoted.end).match(BETWEEN)[0].length;
  }
  return commands;
}

// The words one simple command a grant quotes opens: the act it makes (commandActs in owner-pass.js: git's commit or
// push, or the stage a `workkit ship` call runs to, `deploy` only in a repo with a deploy script, the one a ship deploys),
// or `deploy` for the repo's own deploy script run through npm, or the command it runs (runsDeploy), however started.
const opensOf = (words, deployName, command) => {
  const acts = commandActs(words).filter((act) => act !== 'deploy' || deployName !== null);
  if (acts.length > 0) return acts;
  if (runsDeploy(words, command)) return ['deploy'];
  const call = programOf(words);
  if (call?.program !== 'npm' || deployName === null) return [];
  const [verb, script] = positionalsAt(call.args, NPM_VALUED).map((at) => call.args[at]);
  return NPM_RUNS.includes(verb) && script === deployName ? ['deploy'] : [];
};

/**
 * The passes a blocked command's grant note opens: the act each command it quotes runs makes (commandActs: `commit` for
 * `git commit`, `push` for `git push`, git's global options passed over; a `workkit ship` call's stage, so `deploy` for
 * `workkit ship deploy` where the repo has a deploy script), and `deploy` where one runs `npm run <deployName>` or `npm run-script <deployName>`, or
 * is `command`, the one that script runs (runsDeploy in deploy-command.js), each command's program found by programOf and
 * a shell's `-c` script read as the commands it runs (commandsRun in writes.js). Only the ship pass's words but `ship`
 * open (GRANT_PASSES); no other word of the note opens anything, and a prompt that is no grant note opens none.
 * @param {string} text the prompt
 * @param {string|null} [deployName] the repo's deploy script (deployName in stages.js), null for none
 * @param {string|null} [command] the command that script runs (deployCommand in deploy-command.js), null for none
 * @returns {Array<'commit'|'push'|'deploy'>} in the ship pass's order
 */
export function grantPasses(text, deployName = null, command = null) {
  const runs = grantedCommands(String(text ?? ''))
    .flatMap((quoted) => commandsIn(quoted))
    .flatMap(commandsRun)
    .flatMap((words) => opensOf(words, deployName, command));
  return GRANT_PASSES.filter((pass) => runs.includes(pass));
}
