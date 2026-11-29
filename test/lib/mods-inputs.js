// The plain-data seam between the logic suites under test/hooks/ and the
// hooks module's pure functions (hooks/mods/*.js). The Contract names each
// function and the shape of every argument; the arguments are built here,
// once, so every suite spells them the same way.

const fs = require('fs');
const path = require('path');

const KIT = path.join(__dirname, '..', '..');
const MODS = path.join(KIT, 'hooks', 'mods');

/** One hooks/mods/<name>.js module, an ES module Node 22 requires directly. */
const mods = (name) => require(path.join(MODS, `${name}.js`));

/**
 * The text a function answered, whatever it is wrapped in: a string, a list
 * of strings, `{ block }`, `{ additionalContext }`, or nothing (silence).
 */
const textOf = (result) => {
  if (result === undefined || result === null || result === false) return '';
  if (typeof result === 'string') return result;
  if (Array.isArray(result)) return result.map(textOf).filter(Boolean).join('\n');
  for (const key of ['block', 'additionalContext', 'context', 'text', 'warning', 'deny']) {
    if (result[key] !== undefined) return textOf(result[key]);
  }
  return '';
};

/** A process.run result, the shape $.process.run resolves with. */
const { runResult } = require('../../workflow/lib/io');

/**
 * stateCheckContext's facts: `cwd` the session's directory (required),
 * `inbox` the open status:inbox count (0 when gh is missing or failed),
 * `capture` the text of .workkit/capture.md, `claude` the repo CLAUDE.md,
 * `agents` the repo AGENTS.md (each null when absent), `isUserClaude` true
 * when the directory is the user's own ~/.claude.
 */
const stateFacts = ({
  cwd = '/w/repo', inbox = 0, capture = null, claude = null, agents = null, isUserClaude = false,
} = {}) => ({
  cwd, inbox, capture, claude, agents, isUserClaude,
});

/**
 * testReminderContext's facts: `root` the repo root, `rel` the written file
 * relative to it, `files` every tracked and untracked repo file relative to
 * the root, `tests` the test-shaped ones as a path-to-text map. The seen list
 * the function takes beside them holds `${root}/${rel}` strings.
 */
const REMINDER_ROOT = '/w/repo';
const reminderFacts = (rel, repoFiles) => ({
  root: REMINDER_ROOT,
  rel,
  files: Object.keys(repoFiles).sort(),
  tests: Object.fromEntries(Object.entries(repoFiles)
    .filter(([name]) => /(^|\/)(tests?|__tests__)\/|\.(test|spec)\.|_test\./.test(name))),
});

/**
 * standardsContext's state: `isSetUp` whether setup has run, `cliLink` the
 * CLI link setup makes, `engine` the engine's physical path, `isInCache`
 * whether that path is in the plugin cache, `root` the repo root (null
 * outside a repo), `broken` a broken install's line (absent when whole),
 * `participation` the engine's `--state` answer, `offer` its `--announce`
 * text. healResult and updateResult are process.run results, or null when
 * none ran.
 */
const standardsState = ({
  isSetUp = true, cliLink = '/w/home/.local/bin/workkit', engine = '/opt/kit/workflow', isInCache = false,
  root = '/w/repo', broken, participation = 'enabled', offer = '',
} = {}) => ({
  isSetUp, cliLink, engine, isInCache, root, ...(broken === undefined ? {} : { broken }), participation, offer,
});

const {
  MODELS, SESSION_NOW, daysBefore, briefMarker, row, ghEntry,
} = require('./mod-fixtures.mjs');

/**
 * sessionContext's facts: `state` the text of .workkit/agents/session.md (null
 * when absent), `brief` the parsed ~/.workkit/brief-status.json (null when
 * absent or unparsed), `repoSlug` the machine settings' `site.repo` (null when
 * unset), `now` the clock in milliseconds since the epoch.
 */
const sessionFacts = ({
  state = null, brief = null, repoSlug = null, now = SESSION_NOW,
} = {}) => ({
  state, brief, repoSlug, now,
});

/**
 * The merged settings view (loadSettings in hooks/mods/settings.js) over the kit's real
 * defaults, `user` the machine file and `repo` the repo file: an object as JSON, a
 * string as written, null or undefined for no file.
 */
const mergedSettings = ({ user, repo } = {}) => {
  const text = (body) => {
    if (body === undefined || body === null) return null;
    return typeof body === 'string' ? body : JSON.stringify(body);
  };
  const files = { '/w/home/.workkit/settings.json': text(user), '/w/repo/.workkit/settings.json': text(repo) };
  const read = (p) => (p in files ? files[p] : fs.readFileSync(p, 'utf8'));
  return mods('settings').loadSettings(read, { kit: KIT, root: '/w/repo', user: '/w/home/.workkit/settings.json' });
};

// The order words, in the table's order.
const ORDER_WORDS = ['file', 'ship', 'commit', 'push'];

/** An orders object: a count for every order word, 0 unless `given` names it. */
const counts = (given = {}) => Object.fromEntries(ORDER_WORDS.map((w) => [w, given[w] ?? 0]));

/** What ordersIn resolves, and the reader's seam with it: `given` the counts, `noes` the words said no to. */
const said = (given = {}, noes = []) => ({ orders: counts(given), noes });

// The machine folder and session of `passFacts`. Its first folder is longer than one letter:
// on Windows the facts read `/w/` as drive W, and the pass would sit under `W:/`.
const PASS_USER = '/pass/home';
const PASS_HOME = `${PASS_USER}/.workkit`;
const PASS_SID = 'sess-1';

/**
 * A session's pass facts over files in memory, as a guard's (bashFacts in hooks/mods/facts.js): `files` path to
 * text, `sessionId` the CLAUDE_CODE_SESSION_ID (null for none), `writeFails` every write rejecting as a read-only
 * file does. `reads` and `writes` record each path read and each `{ path, text }` written, in order.
 */
const passFacts = ({ files = {}, sessionId = PASS_SID, writeFails = false } = {}) => {
  const disk = new Map(Object.entries(files));
  const reads = [];
  const writes = [];
  const io = {
    pluginRoot: KIT,
    read: async (p) => { reads.push(p); return disk.has(p) ? disk.get(p) : null; },
    exists: async (p) => { reads.push(p); return disk.has(p); },
    stat: async (p) => { reads.push(p); return disk.has(p) ? { isFile: true, size: disk.get(p).length } : null; },
    write: async (p, text) => {
      if (writeFails) throw new Error(`EACCES: permission denied, open '${p}'`);
      writes.push({ path: p, text });
      disk.set(p, text);
    },
    top: async () => null,
    list: async () => [],
    run: async () => null,
    real: async (p) => p,
    now: () => 0,
  };
  const env = { HOME: PASS_USER, WORKFLOW_HOME: PASS_HOME, ...(sessionId === null ? {} : { CLAUDE_CODE_SESSION_ID: sessionId }) };
  return {
    facts: mods('facts').bashFacts(io, env, { cwd: '/w/repo' }), reads, writes, disk,
  };
};

module.exports = {
  mods, textOf, mergedSettings, runResult, stateFacts, reminderFacts, standardsState, REMINDER_ROOT,
  sessionFacts, daysBefore, briefMarker, MODELS, row, ghEntry, ORDER_WORDS, counts, said, passFacts, PASS_HOME,
};
