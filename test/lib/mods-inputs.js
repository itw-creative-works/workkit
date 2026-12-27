// The seam between the logic suites under test/hooks/ and the hooks module's
// pure functions (hooks/mods/*.js): plain data, and the real chain on a scratch
// folder (chainFacts). The Contract names each function and the shape of every argument;
// the arguments are built here, once, so every suite spells them the same way.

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
const { runResult, ioIn } = require('../../workflow/lib/io');
const { mkTmp } = require('./harness');
const { nodeHomeEnv } = require('./platform');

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
 * `participation` the engine's `--state` answer, `announced` its `--announce`
 * text. healResult and updateResult are process.run results, or null when
 * none ran.
 */
const standardsState = ({
  isSetUp = true, cliLink = '/w/home/.local/bin/workkit', engine = '/opt/kit/workflow', isInCache = false,
  root = '/w/repo', broken, participation = 'enabled', announced = '',
} = {}) => ({
  isSetUp, cliLink, engine, isInCache, root, ...(broken === undefined ? {} : { broken }), participation, announced,
});

const {
  MODELS, SESSION_NOW, daysBefore, briefMarker, row, ghEntry, planIssue, planBatch, ghView,
} = require('./mod-fixtures.mjs');

/**
 * sessionContext's facts: `state` the text of a work folder's session.md (null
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

// The owner-word table's words, in its order; the order words are its first six.
const WORDS = ['file', 'ship', 'commit', 'push', 'deploy', 'triage', 'pass', 'compact', 'issue'];
const ORDER_WORDS = WORDS.slice(0, 6);

/** A counts object: a count for every word of the table, 0 unless `given` names it. */
const counts = (given = {}) => Object.fromEntries(WORDS.map((w) => [w, given[w] ?? 0]));

/**
 * The reader's answer, and the counts, noes, repos and answers of what wordsIn resolves: `given` the counts, `noes`
 * the words said no to, `repos` the repo names granted, `approved` the repos pass's ask lines he said yes to, and
 * `refused` the ask and grant lines he said no to or took back.
 */
const said = (given = {}, noes = [], repos = [], approved = [], refused = []) => ({
  counts: counts(given), noes, repos, approved, refused,
});

/** The line the repos pass holds for the new issues of what he ships, until his next message. */
const shippingLine = 'ship';

/**
 * What wordsIn resolves for a message whose reader is `read`: `skip` the words left out, `names` repoNames' entries, each
 * on the list as `me/<name>`, `open` the open lines, `agent` what the agent said just before it, and `own` the names of the
 * chat's own repos, where a new issue needs no grant, so none opens there.
 */
const heard = (prompt, read, {
  skip = [], names = [], open = [], agent = '', own = [],
} = {}) => mods('triggers').wordsIn(
  prompt, read, skip, names, open, (slug) => names.some(({ name }) => slug === `me/${name}`), agent,
  (name) => (own.includes(name.split('/').pop()) ? null : `me/${name.split('/').pop()}`),
);

/** A stand-in clock for a model's reader (askUntilRead's in hooks/mods/owner-reader.js): a pause moves it on at once. */
const movingClock = () => {
  let at = 0;
  return {
    now: () => at,
    sleep: async (ms) => { at += ms; },
  };
};

/**
 * A model's reader built by `make(complete, log, clock)` (ownerReader, askReader) over a fake `$.model.complete`
 * and a movingClock: `replies` its results in turn, one past them no answer (`try <n>` its reason), or a function of the
 * ms gone giving each; an Error is what it rejects with. A result's `takes` is how long that call needs, in ms, the call
 * cut by its own time limit, and a reply longer than its cap is cut there, a token a word, a number or a mark. Each
 * request and each log line is kept; `elapsed()` is the ms gone.
 * @returns {{read: Function, requests: object[], logs: string[], elapsed: () => number}}
 */
const readerOver = (make, replies = []) => {
  const requests = [];
  const logs = [];
  const clock = movingClock();
  const complete = async (request) => {
    requests.push(request);
    const given = typeof replies === 'function' ? replies(clock.now()) : replies[requests.length - 1];
    const reply = given ?? { isAnswered: false, reason: `try ${requests.length}` };
    if (reply instanceof Error) throw reply;
    const { takes = 0, ...result } = reply;
    await clock.sleep(Math.min(takes, request.timeoutMs));
    if (takes > request.timeoutMs) return { isAnswered: false, reason: 'aborted' };
    return result.isAnswered ? { ...result, text: (result.text.match(/[a-z]+|\d+|\s+|[^a-z\d\s]/gi) ?? []).slice(0, request.maxTokens).join('') } : result;
  };
  return { read: make(complete, (line) => logs.push(line), clock), requests, logs, elapsed: clock.now };
};

// The machine folder and session of `passFacts`. Its first folder is longer than one letter:
// on Windows the facts read `/w/` as drive W, and the pass would sit under `W:/`.
const PASS_USER = '/pass/home';
const PASS_HOME = `${PASS_USER}/.workkit`;
const PASS_SID = 'sess-1';

/**
 * A session's pass facts, as a guard's (bashFacts in hooks/mods/facts.js): `sessionId` the CLAUDE_CODE_SESSION_ID
 * (null for none), `text` the pass's text in memory (null for no file), `writeFails` the facts' `editMarker`
 * rejecting as a read-only file does. Else `editMarker` runs the edit over the text (none runs for no file) and resolves
 * whether it changed it, as the real one does, an edit answering null removing the file (no file after, `held` null).
 * `edits` records each `{ path, edit }` handed to `editMarker`, in order.
 */
const passFacts = ({ sessionId = PASS_SID, text = '', writeFails = false } = {}) => {
  const edits = [];
  let held = text;
  const io = {
    pluginRoot: KIT,
    editMarker: async (p, edit) => {
      edits.push({ path: p, edit });
      if (writeFails) throw new Error(`EACCES: permission denied, open '${p}'`);
      if (held === null) return false;
      const next = edit(held);
      const changed = next !== held;
      held = next;
      return changed;
    },
  };
  const env = { HOME: PASS_USER, WORKKIT_USER_DIR: PASS_HOME, ...(sessionId === null ? {} : { CLAUDE_CODE_SESSION_ID: sessionId }) };
  return { facts: mods('facts').bashFacts(io, env, { cwd: '/w/repo' }), edits };
};

/** The run a call of `chainFacts` stands in, in its env's WORKKIT_RUN as the gh shim or git's hooks add one. */
const CHAIN_RUN = '4242-Sun_Dec_20_09:14:03_2026';

/**
 * A session's pass facts over the real chain (bashFacts on ioIn) in a scratch machine folder from mkTmp: the
 * session `s-1`, its <kind> pass (`ship`, `findings`, `repos` or `marks`) at `file` holding <text>, no file for null;
 * `root` the folder the call runs in, its run CHAIN_RUN.
 */
const chainFacts = (kind, text) => {
  const root = mkTmp('pass-chain-');
  const home = path.join(root, '.workkit');
  const file = path.join(home, 'markers', `claude-${kind}-pass`, 's_1');
  if (text !== null) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  const env = nodeHomeEnv(root, {
    PATH: process.env.PATH, WORKKIT_USER_DIR: home, CLAUDE_CODE_SESSION_ID: 's-1', WORKKIT_RUN: CHAIN_RUN,
  });
  return { facts: mods('facts').bashFacts(ioIn(env), env, { cwd: root }), file, root };
};

module.exports = {
  mods, textOf, mergedSettings, runResult, stateFacts, reminderFacts, standardsState, REMINDER_ROOT,
  sessionFacts, daysBefore, briefMarker, MODELS, row, ghEntry, planIssue, planBatch, ghView, WORDS, ORDER_WORDS, counts, said,
  shippingLine, heard, movingClock, readerOver, passFacts, PASS_HOME, chainFacts,
};
