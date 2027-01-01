/**
 * workflow/awake/awake.js: `workkit awake`, what keeps this computer awake: the list with no word, and the ask of any
 * program, in any language, with `hold` and `release`. `hold --json` is the ask the `$.workkit` method makes, its holds
 * owned by the chat that asked, else by the program that started this one (chatOwner in chats.js).
 * Usage: node awake.js | hold --pid <pid> --what <words> [--screen] | release --pid <pid> | hold --json <json>
 */

const { parseArgs } = require('util');
const { spawnSync } = require('../lib/run');
const {
  sayAs, writeOut, writeErr, errLine,
} = require('../lib/say');
const { readIfThere, readJsonOrNull } = require('../lib/read');
const { pidAlive } = require('../lib/proc-state');
const { home } = require('../lib/records');
const { errorStop } = require('../lib/platform');
const { canKeep } = require('./keep');
const { chatName, chatOwner } = require('./chats');
const {
  holdAwake, letSleep, runGoes, managerRun, holdFiles, idOf,
} = require('./hold');
const {
  awakePaths, awakeLines, recordOf, runPid, overWhy,
} = require('../../hooks/mods/awake.js');
const { parseJson } = require('../../hooks/mods/settings.js');

const USAGE = 'usage: workkit awake [hold --pid <pid> --what <words> [--screen] | release --pid <pid>]';
const NOT_HERE = 'workkit keeps nothing awake on this system.';
const TURNED_OFF = 'WORKKIT_AWAKE is off, so workkit keeps nothing awake.';
const ON_WINDOWS = 'For what else keeps Windows awake, run `powercfg /requests` in a terminal opened as administrator.';

const say = sayAs('awake');
const print = (lines) => writeOut(`${lines.join('\n')}\n`);

/** The usage line on stderr, 2. */
const usage = () => {
  writeErr(`${USAGE}\n`);
  return 2;
};

/** What `pmset` says holds this Mac, printed below the list: 0, or 1 with its failure on stderr. */
const printOthers = (manager) => {
  // Loaded here alone, so a call that holds loads none of it.
  const { otherLines } = require('./others');
  const res = spawnSync('pmset', ['-g', 'assertions'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (res.status !== 0) {
    say(`could not read what else keeps this Mac awake, pmset: ${errLine(res)}`);
    return 1;
  }
  const lines = otherLines(res.stdout, manager);
  print(['', ...(lines.length === 0 ? ['Nothing else keeps this Mac awake.'] : ['Also keeping this Mac awake:', ...lines])]);
  return 0;
};

/**
 * The holds that stand: what is over and a manager would take off at its next look is left out, since after a crash none
 * may run. A hold that cannot be read throws, as it does for the manager, so the list never leaves one out unsaid.
 */
const standing = (dir) => {
  const records = holdFiles(dir).map((file) => recordOf(readIfThere(file))).filter((record) => record !== null);
  const going = new Set([...new Set(records.map(({ owner }) => owner))].filter(runGoes));
  const now = Date.now();
  // Whether its files went quiet is the manager's to read: here they count as changed just now.
  return records.filter((record) => overWhy(record, { now, isOwnerAlive: going.has(record.owner), lastChange: now }) === null);
};

/** The list: each hold that stands, then what else keeps this computer awake, where a program can say. */
const list = () => {
  const { platform } = process;
  if (!canKeep(platform)) {
    print([NOT_HERE]);
    return 0;
  }
  const dir = home();
  const records = standing(dir);
  const owners = new Set(records.map(({ owner }) => runPid(owner)));
  const names = Object.fromEntries([...owners].map((pid) => [pid, chatName(pid)]));
  const state = readJsonOrNull(awakePaths(dir).state);
  print(awakeLines({
    records, state, isManagerAlive: managerRun(dir) !== null, names,
  }));
  if (platform === 'darwin') return printOthers(state === null ? null : runPid(state.run));
  print(['', ON_WINDOWS]);
  return 0;
};

/** `hold --json`: the answer of the ask as JSON, 0; 1 for a hold with a fault, whose field the line names. */
const holdJson = async (text) => {
  const holds = parseJson(text)?.holds;
  if (!Array.isArray(holds)) return usage();
  print([JSON.stringify(await holdAwake(holds, { owner: chatOwner(process.ppid) }))]);
  return 0;
};

/** `hold --pid`: that process's one hold, a second one replacing the first. */
const hold = async ({ pid, what, screen }) => {
  if (!pidAlive(pid, spawnSync)) {
    say(`no process ${pid} is running`);
    return 1;
  }
  const { held, why } = await holdAwake([{ what, screen }], { owner: Number(pid) });
  if (!held && why !== null) {
    say(why);
    return 1;
  }
  const none = process.env.WORKKIT_AWAKE === 'off' ? TURNED_OFF : NOT_HERE;
  print([held ? `Held awake until process ${pid} ends: ${what}` : none]);
  return 0;
};

/** `release --pid`: that process's one hold let go, there or not. */
const release = ({ pid }) => {
  letSleep([idOf({}, pid)]);
  print([`Let go: process ${pid}`]);
  return 0;
};

/** The options a call gives, or null for a word it does not take, or one of the text options given no text. */
const optionsOf = (args, options) => {
  try {
    const { values } = parseArgs({ args, options });
    const isWhole = Object.keys(options).every((name) => options[name].type !== 'string' || values[name]?.trim());
    return isWhole && (values.pid === undefined || /^[1-9]\d*$/.test(values.pid)) ? values : null;
  } catch {
    return null;
  }
};

/**
 * The command.
 * @param {string[]} argv the words after `awake`
 * @returns {Promise<number>} 0, 1 for what could not be held or read, 2 for a call it does not take
 */
const main = async ([word, ...args]) => {
  if (word === undefined) return list();
  if (word === 'hold' && args[0] === '--json' && args.length === 2) return holdJson(args[1]);
  const text = { type: 'string' };
  if (word === 'hold') {
    const call = optionsOf(args, { pid: text, what: text, screen: { type: 'boolean' } });
    return call === null ? usage() : hold(call);
  }
  const call = word === 'release' ? optionsOf(args, { pid: text }) : null;
  return call === null ? usage() : release(call);
};

if (require.main === module) {
  // Set the code, never process.exit(): exiting discards output still buffered for a pipe.
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (err) => { process.exitCode = errorStop(err, ({ message }) => `awake: ${message}`); });
}
