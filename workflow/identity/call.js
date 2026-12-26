/**
 * workflow/identity/call.js: the gh shim's call at or above the kit's floor, handed over by ./shim.js
 * with the real gh found. Every call but `gh auth` and one under WORKKIT_IDENTITY_OFF=1 passes
 * ./gate.js first, which may bounce it. A cloud session's issue, label, auth, pr and release verbs go
 * through ./rest.js; elsewhere in a Claude session a bookkeeping verb on a rostered repo, or on the
 * public repo a rostered one pairs with, runs as the workkit App (GH_TOKEN, one process) or not at all;
 * the rest run the real gh as the owner. In a Claude session a write that succeeded leaves the gate's
 * line in the cwd repo's gh journal, its time the call's end; one the gate passed that ended non-zero gets
 * back every grant the gate took for it (`undo`, judge's answer in ./gate.js), and what the real gh starts
 * stands in the shim's run (WORKKIT_RUN).
 * Usage: const { call } = require('./call');
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { isatty } = require('tty');
const {
  subOf, spellingsOf, filesOf, flagRepo, asksHelp, postsNothing, cloudServed, ISSUE_URL,
} = require('../../hooks/mods/argv.js');
const { handOver, isOpen, FD_PATH } = require('./shim');
const { slugFromGhRepo } = require('../slug');
const { ghRepoSlug } = require('../lib/repo');
const { repoRoot } = require('../lib/git');
const { readOrNull } = require('../lib/read');
const { cwdOf } = require('../lib/link');
const { withRun } = require('../lib/run-id');
const { isCloud } = require('../lib/cloud');
const { drained, writeErr } = require('../lib/say');
const { END_SIGNALS, signalCode } = require('../lib/detach');
const { ownedTemp } = require('../lib/owned-temp');

// The bookkeeping verbs, and the subcommands of each that stay the owner's.
// A transfer stays his: the App's token covers only the repo the call names, never the destination.
const OWNER_SUBCOMMANDS = {
  issue: new Set(['transfer']),
  label: new Set(),
  pr: new Set(['create', 'merge', 'checkout', 'revert', 'update-branch']),
};
const BOT_VERBS = new Set(Object.keys(OWNER_SUBCOMMANDS));
// The flags whose value is prose, never the repo a URL in it names: under every verb, as gh's issue and pr spell them.
const PROSE_FLAGS = new Set(spellingsOf('pr', ['--body', '--body-file', '--title']));
// The names of stdin that hold no number, gh's own `-` and its device file, and the whole path of a numbered one.
const STDIN_NAMES = new Set(['-', '/dev/stdin']);
const DESCRIPTOR = new RegExp(`^${FD_PATH}$`);

/**
 * The owner/repo of the first argument that is a github.com issue or pull
 * request URL, a flag's value included but a body's or a title's, which is
 * prose; null for none.
 * @param {string[]} args
 * @returns {string|null}
 */
const urlRepo = (args) => {
  for (let i = 0; i < args.length; i++) {
    if (PROSE_FLAGS.has(args[i])) {
      i++;
      continue;
    }
    const url = args[i].match(ISSUE_URL);
    if (url) return `${url[1]}/${url[2]}`;
  }
  return null;
};

/**
 * The repo a call acts on: the flag, else GH_REPO, else an issue or pull
 * request URL among the arguments, else the cwd's remote gh takes (ghRepoSlug); '' when none answers.
 * A flag's value goes through the slug rule, so every spelling gh takes reads.
 * @param {string[]} args
 * @param {object} env
 * @returns {string}
 */
const repoOf = (args, env) => {
  const flag = flagRepo(args) ?? (env.GH_REPO || '');
  if (flag) return slugFromGhRepo(flag) ?? '';
  return urlRepo(args) ?? ghRepoSlug('.', env);
};

/**
 * Whether the call is bookkeeping: a bot verb whose call posts something
 * (postsNothing) and whose subcommand (subOf, its real name) is none the owner keeps (OWNER_SUBCOMMANDS);
 * no subcommand, or a help flag left on (asksHelp), is the owner's.
 * @param {string[]} args gh's argv, the verb first
 * @returns {boolean}
 */
const botVerb = (args) => {
  const [verb = '', ...rest] = args;
  if (!BOT_VERBS.has(verb) || asksHelp(rest)) return false;
  const sub = subOf(args);
  if (sub === '' || postsNothing(args)) return false;
  return !OWNER_SUBCOMMANDS[verb].has(sub);
};

/**
 * What a file argument names that can be read only once, so the gate's read would leave gh an empty body: a descriptor's
 * number (0 for stdin), or a named pipe's path, whole. Null for any other file, one that cannot be looked at too.
 * @param {string} file
 * @returns {number|string|null}
 */
const sourceOf = (file) => {
  if (STDIN_NAMES.has(file)) return 0;
  const named = DESCRIPTOR.exec(file);
  if (named !== null) return Number(named[1]);
  try {
    return fs.statSync(file).isFIFO() ? path.resolve(file) : null;
  } catch {
    return null;
  }
};

/**
 * The temp files that hold what the call's bodies read only once (sourceOf), one for each source, made at its first use
 * and all removed at the call's end or at an end signal that comes first; `release` hands the signals to the child's wait.
 * @returns {{at: function((number|string), Buffer): string, release: function(): void, remove: function(): void}} `at`
 *   answers a source's file, which holds the text read from it
 */
const heldFiles = () => {
  const files = new Map();
  const release = () => {
    for (const signal of END_SIGNALS) process.removeListener(signal, onSignal);
  };
  const remove = () => {
    release();
    for (const file of files.values()) fs.rmSync(file, { force: true });
  };
  // A signal before a child holds the signals: the files go, then the signal
  // ends this process as it would have (on Windows, which has none to end by, its code).
  function onSignal(signal) {
    remove();
    if (process.platform === 'win32') process.exit(signalCode(signal));
    process.kill(process.pid, signal);
  }
  return {
    at: (source, text) => {
      if (!files.has(source)) {
        const made = `${ownedTemp('workkit-gh-body.')}${crypto.randomBytes(3).toString('hex')}`;
        if (files.size === 0) for (const signal of END_SIGNALS) process.on(signal, onSignal);
        fs.writeFileSync(made, text, { flag: 'wx', mode: 0o600 });
        files.set(source, made);
      }
      return files.get(source);
    },
    release,
    remove,
  };
};

/**
 * A call's argv with each text it sends that can be read only once (filesOf, sourceOf) held in a temp file, so the gate
 * reads the very text gh sends. A source that cannot be read throws, before any file is made.
 * @param {string[]} argv gh's argv, the verb first
 * @param {{at: function((number|string), Buffer): string}} files heldFiles' answer
 * @returns {{args: string[], typed: string[], held: Map<number, string>}} `args`, every such word pointed at its file, is
 *   what the gate and rest.js read; `typed` is what the real gh gets, a word as it was typed where `held` has its number
 */
const heldBodies = (argv, files) => {
  const isGist = argv[0] === 'gist';
  const named = filesOf(argv).map(({ file, at, lead }) => ({ at, lead, source: sourceOf(file) })).filter(({ at, source }) => {
    // gh reads a gist from a stdin no word names only where it is no terminal, and says itself that a number is not open.
    if (isGist && ((at === null && isatty(0)) || (typeof source === 'number' && !isOpen(source)))) return false;
    return source !== null;
  });
  // All read before the first file: a read can wait on its writer, and no handler of a signal runs meanwhile.
  const texts = new Map();
  for (const { source } of named) if (!texts.has(source)) texts.set(source, fs.readFileSync(source));
  const [args, typed, held] = [[...argv], [...argv], new Map()];
  for (const { at, lead, source } of named) {
    const file = files.at(source, texts.get(source));
    args[at ?? args.length] = `${lead}${file}`;
    // gh names a gist's file after its path, so that word stays as typed; a release's notes stay so too, but from stdin,
    // whose device file a Windows program cannot open.
    if (typeof source === 'number' && (isGist || (argv[0] === 'release' && source > 2))) held.set(source, file);
    else typed[at] = args[at];
  }
  return { args, typed, held };
};

/** One turn of the event loop, in which a signal caught during the sync work before it reaches its handler. */
const loopTurn = () => new Promise((resolve) => { setImmediate(resolve); });

// The variables with each folder the shell spelled read as Node opens it (shellEnvOf).
const shellEnv = (env) => require('../../hooks/mods/markers.js').shellEnvOf(env, process.platform);

/**
 * Whether the repo is the bot's: a rostered one (rosterPath), or the public
 * repo an enabled rostered one pairs with, its merged settings' `public` (settingsAt).
 * @param {string} repo owner/name
 * @param {object} env the call's variables
 * @returns {Promise<boolean>}
 */
const rostered = async (repo, env) => {
  const { enabledRoots, ghRepoIsHere, rosterOf, rosterPath } = require('../../hooks/mods/optin.js');
  const { settingsAt } = require('../lib/settings');
  const { repoSlug } = require('../lib/repo');
  const read = async (file) => readOrNull(file);
  const roster = await rosterOf(shellEnv(env), read);
  if ((await rosterPath(repo, roster, read, async (dir) => repoSlug(dir))) !== null) return true;
  return enabledRoots(roster).some((dir) => {
    const value = settingsAt(dir).public;
    return typeof value === 'string' && ghRepoIsHere(repo, value);
  });
};

/**
 * The journal line appended to the gh journal of `root`, its time this moment, the call's end, then the
 * markers swept, so the sweep never removes the journal just written. A journal that
 * cannot take it is said, never fatal.
 * @param {string} line the gate's, its first field the time before the real gh ran
 * @param {string} root the cwd's git toplevel, else the cwd
 * @param {object} env the call's variables
 */
const journalAppend = async (line, root, env) => {
  // Over the gate's time: a batch plan caught up while gh ran would count the move as older than GitHub's answer.
  const timed = `${Date.now()}${line.slice(line.indexOf('\t'))}`;
  let home = null;
  try {
    home = require('../../hooks/mods/log.js').userDirOf(shellEnv(env));
    const journal = await require('../../hooks/mods/markers.js').journalPath(root, home);
    fs.mkdirSync(path.dirname(journal), { recursive: true });
    fs.appendFileSync(journal, `${timed}\n`);
  } catch {
    writeErr('gh: the call ran, but the workkit gh journal could not take its line\n');
  }
  // sweepMarkers catches every read and remove it makes, so it cannot throw here.
  if (home !== null) require('../lib/lock').sweepMarkers(home);
};

/**
 * One gh call at or above the floor, `gh` the real one.
 * @param {string[]} argv gh's argv, the verb first
 * @param {object} env the call's variables
 * @param {string} gh the real gh's native path
 * @returns {Promise<number>} the exit code
 */
const call = async (argv, env, gh) => {
  const auth = argv[0] === 'auth';
  const off = env.WORKKIT_IDENTITY_OFF === '1';
  const cwd = cwdOf(env);
  const repo = auth ? '' : repoOf(argv, env);
  const files = heldFiles();
  let { args, typed, held } = { args: argv, typed: argv, held: new Map() };
  let line = '';
  let root = null;
  // Gives back what the gate took for the call (judge's `undo`).
  let undo = null;
  // A call interrupted while it was judged ends in the turn right before the real gh, so it sends nothing.
  const runGh = async (runEnv) => {
    await drained(process.stdout);
    await drained(process.stderr);
    await loopTurn();
    return handOver(gh, typed, { ...runEnv, WORKKIT_RUN: withRun(env, process.pid) }, { onHeld: files.release, onExit: files.remove, held });
  };
  // The call's code: the gate's bounce, else the token client's, the cloud's REST run's or the real gh's.
  const ran = async () => {
    if (!off && !auth) {
      // The gate and the hooks modules load here, where the gate runs.
      const { judge, gateFailed } = require('./gate');
      const { judgedAt, sessionJudges } = require('../../hooks/mods/gate.js');
      ({ args, typed, held } = heldBodies(argv, files));
      root = repoRoot(cwd);
      // The session half rules where the session rule holds for the cwd's git toplevel; elsewhere
      // the gate asks it of the session's own root, and judges the call from there (reachJudges).
      const gateEnv = { ...env, WORKKIT_REAL_GH: gh, WORKKIT_GATE_REPO: repo };
      delete gateEnv.WORKKIT_GATE_JUDGES;
      if (judgedAt(sessionJudges, env, root, readOrNull)) gateEnv.WORKKIT_GATE_JUDGES = '1';
      let verdict;
      try {
        verdict = await judge([cwd, ...args], gateEnv);
      } catch (err) {
        return gateFailed(err);
      }
      if (verdict.code !== 0) return verdict.code;
      ({ line, undo } = verdict);
    }
    // A cloud session's proxy serves REST alone and signs every call as the
    // account, so no bot token is fetched there; every other verb is given the
    // repo, whatever host the clone's proxy origin names.
    if (isCloud(env)) {
      // The gate's calls (cloudServed), and `auth`, which the gate never sees.
      if (auth || cloudServed(args)) {
        await drained(process.stderr);
        await loopTurn();
        // The real gh rest.js starts reads the repo from GH_REPO; this process's env keeps none.
        return require('./rest').served(args, {
          gh, repo, env: { ...env, GH_REPO: repo }, onHeld: files.release, onExit: files.remove,
        });
      }
      return runGh(repo ? { ...env, GH_REPO: repo } : env);
    }
    if (!env.CLAUDECODE || off || auth || !botVerb(args)) return runGh(env);
    if (!repo || !(await rostered(repo, env))) return runGh(env);
    // The client's code says what to do: 0 hands over the token, in the
    // environment alone; any other stops here with the client's message, so
    // such a call never runs as the owner.
    const { tokenAnswer } = require('./token');
    let answer;
    try {
      answer = await tokenAnswer(repo);
    } catch (err) {
      return require('../lib/platform').errorStop(err);
    }
    if (answer.code !== 0) return answer.code;
    return runGh({ ...env, GH_TOKEN: answer.token });
  };
  // A throw ends the call as a non-zero code would. Neither end step throws (journalAppend and `undo`
  // each answer their failure as a line), so neither masks the call's own code or error.
  let code = 1;
  try {
    code = await ran();
  } finally {
    try {
      if (code === 0 && line && env.CLAUDECODE === '1') await journalAppend(line, root || cwd, env);
      // Every end past the gate but 0 made nothing, so each grant it took is given back.
      if (code !== 0 && undo !== null) for (const lost of await undo()) writeErr(`${lost}\n`);
    } finally {
      // Every run above has ended, so the files outlive the real gh's read.
      files.remove();
    }
  }
  return code;
};

module.exports = { call };
