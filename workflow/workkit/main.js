/**
 * workflow/workkit/main.js: the command's run once the floor is met: the help
 * asked, the list guard, the hand-off to the command log, then the route. Each
 * piece is loaded where it is needed, so a missing one stops only the commands
 * that need it, with one line naming it.
 * Usage: const { main, dispatch, helpAsked } = require('./main');
 */

const path = require('path');
const { writeErr } = require('../lib/say');
const { nativePath, unreadPathStop } = require('../lib/platform');

// The commands with a file of their own here, and the function each runs;
// every other listed word is the routing table's (verbs.js).
const ROUTES = {
  setup: ['setup', 'setup'],
  update: ['update', 'update'],
  doctor: ['doctor', 'doctor'],
  publish: ['commands', 'publish'],
  brief: ['commands', 'brief'],
  test: ['commands', 'test'],
  tools: ['commands', 'tools'],
  log: ['log', 'log'],
  repos: ['repos', 'repos'],
};

// The help words: all three in the command's place, only the flags after a
// command, where a bare `help` is a value (a branch, a note, a label).
const HELP_FLAGS = ['-h', '--help'];
const HELP_WORDS = ['help', ...HELP_FLAGS];

/** One of the command's own files, loaded now; a missing one throws as require does. */
const own = (rel) => require(path.join(__dirname, rel));

/**
 * The file of the kit a failed require found missing, or null for any other
 * failure (a missing package is not the kit's own file).
 * @param {Error} err
 * @returns {string|null}
 */
const missingOf = (err) => {
  if (err.code !== 'MODULE_NOT_FOUND' || !Array.isArray(err.requireStack)) return null;
  // The whole first line between its first and last quote, so a path holding `'` stays whole.
  const request = (/^Cannot find module '(.*)'$/m.exec(err.message) || [])[1];
  if (!request || !/^(\.|\/|[A-Za-z]:[\\/])/.test(request)) return null;
  const file = path.resolve(path.dirname(err.requireStack[0]), request);
  return path.extname(file) ? file : `${file}.js`;
};

/**
 * The help <argv> asks for, read before anything runs: a help flag after a
 * command, up to a bare `--`, asks for that command's entries of the map.
 * @param {string[]} argv the command's arguments
 * @returns {string|null} '' the whole map, '<command>' or '<command> <verb>'
 *   that command's entries, null no help asked (or a word the route refuses)
 */
const helpAsked = (argv) => {
  const [word = '', ...rest] = argv;
  if (word === '' || HELP_WORDS.includes(word)) return '';
  const list = own('../../hooks/mods/commands.js');
  if (!list.commandListed(word)) return null;
  const cut = rest.indexOf('--');
  const words = cut < 0 ? rest : rest.slice(0, cut);
  if (!words.some((each) => HELP_FLAGS.includes(each))) return null;
  const verbs = list.commandVerbs(word);
  // A flag first (`ship --version 1.2.0 --help`) names no verb, as a help flag first does not.
  if (verbs.length === 0 || words[0].startsWith('-')) return word;
  // An unknown verb asks for no entries: the route's refusal answers it.
  return verbs.includes(words[0]) ? `${word} ${words[0]}` : null;
};

/** The command <argv> run by its own file or the routing table. */
const routeOf = (kit, [verb, ...args]) => {
  if (!(verb in ROUTES)) return own('verbs.js').route(kit, verb, args);
  const [file, fn] = ROUTES[verb];
  return own(`${file}.js`)[fn](kit, ...args);
};

/**
 * The command <argv> routed, unlogged, in this process: a write command between
 * its before and after hooks (withHooks, for the repo holding the folder it acts
 * on, commandDir), so every one is wrapped here, once.
 * @param {object} kit
 * @param {string[]} argv the command's arguments, a listed command first
 * @returns {Promise<number>} the code the command ends with
 */
const dispatch = async (kit, argv) => {
  const name = own('../../hooks/mods/commands.js').wrappedEvent(argv);
  const [verb, ...args] = argv;
  // Outside a repo no hook runs, so the hooks' pieces are not loaded there.
  const root = name === null ? null : own('../lib/git.js').repoRoot(own('verbs.js').commandDir(verb, args));
  if (root === null) return routeOf(kit, argv);
  return own('../lib/hooks.js').withHooks(root, name, () => routeOf(kit, argv));
};

/** The refusal of a word the list does not hold: the error, an empty line and the map on stderr, 1. */
const unknownCommand = (word) => {
  own('../lib/voice.js').error(`unknown command ${word}`);
  process.stderr.write('\n');
  own('help.js').usage(process.stderr);
  return 1;
};

/** The command log, or the route here; a call made inside a logged command is in that log already. */
const routed = (kit, argv) => {
  if (!kit.env.WORKKIT_COMMAND_LOG) {
    const log = own('../lib/command-log.js');
    const name = log.logName(argv);
    if (name !== null) return log.runLogged(kit, name, argv, dispatch);
  }
  return dispatch(kit, argv);
};

/** The help asked, the guard, the command log and the route, in that order, then what the run left for its end. */
const run = async (argv) => {
  const asked = helpAsked(argv);
  if (asked !== null) {
    own('help.js').usage(process.stdout, asked);
    return 0;
  }
  if (!own('../../hooks/mods/commands.js').commandListed(argv[0])) return unknownCommand(argv[0]);
  const kit = own('kit.js').kitOf();
  const code = await routed(kit, argv);
  // Each answers a promise (the handover page's wait), awaited in turn while signals still land.
  for (const atEnd of kit.run.atEnd) await atEnd();
  return code;
};

// The code a shell gives a command whose reader went away (128 + SIGPIPE's 13).
const PIPE_CLOSED = 141;

/**
 * A reader that closed early (`| head`) ends the command quietly with 141,
 * whether the failed write threw in a timer, a stream's error event or a
 * promise no one awaited; any other uncaught error ends it as Node's default does.
 */
const endOnClosedPipe = () => {
  process.on('uncaughtException', (err) => {
    if (err && err.code === 'EPIPE') process.exit(PIPE_CLOSED);
    writeErr(`${err && err.stack ? err.stack : err}\n`);
    process.exit(1);
  });
};

/**
 * The command: print the help asked, refuse a word the command list does not
 * hold, hand a logged command to the command log, else route it here.
 * @param {string[]} argv the command's arguments
 * @returns {Promise<number>} the code the command ends with; 1 with one line
 *   for a kit missing one of the command's own files, a path nativePath could
 *   not read or a time value msOf refused; 141 when its reader closed early
 */
const main = async (argv) => {
  // The command starts loud whatever its caller set; update --auto quiets itself.
  process.env.WORKKIT_QUIET = '0';
  endOnClosedPipe();
  try {
    return await run(argv);
  } catch (err) {
    if (err && err.code === 'EPIPE') return PIPE_CLOSED;
    const missing = missingOf(err);
    if (missing === null) return unreadPathStop(err);
    writeErr(`workkit: the kit is incomplete: ${nativePath(missing)} is missing\n`);
    return 1;
  }
};

module.exports = { main, dispatch, helpAsked };
