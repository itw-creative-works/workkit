// workflow/public/lib.js: what the three `workkit public` verbs share: the
// pairing key, the `Public:` link line, the status labels, the line writers, and
// `gh` called by name so the shim and a test's stub answer it, its issue view
// bound here alone (workflow/README.md, the
// public/ row; docs/project-state.md § Capture, the public pairing).
// Usage: const { pairing, publicLink, gh } = require('./lib');

const { spawnSync } = require('../lib/run');
const git = require('../lib/git');
const { unreadPathStop } = require('../lib/platform');
const { settingsAt } = require('../lib/settings');
const { bounded, ghTimeout } = require('../lib/bounded');
const { isCloud } = require('../lib/cloud');
// ghSaid's one home is gh.js, the guards' as well; it is handed on here to the verbs and the heal.
const {
  GH_TIMEOUT_MS, issueViewArgv, ghSaid, boundedGh, readIssues, issuesReadBound,
} = require('../../hooks/mods/gh.js');

// An owner/name slug, the pairing key's and the heal's (standards/labels.js).
const SLUG = '[A-Za-z0-9-]+/[A-Za-z0-9._-]+';
const SLUG_RE = new RegExp(`^${SLUG}$`);
// The one link every step reads: the private issue's first body line.
const LINK_RE = new RegExp(`^Public: https://github\\.com/(${SLUG})/issues/([0-9]+)\\s*$`);
const STATUS = 'status:';

/** A refusal the verb prints on stderr before it exits 1. */
class PublicError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PublicError';
  }
}

/**
 * Runs `gh` by name with the arguments as given, `input` its stdin when given; given `timeoutMs`,
 * a run past the bound (ghTimeout, `timeoutMs` its fallback) is ended and fails on the bound's line (boundedGh).
 * @param {string[]} args
 * @param {{cwd: string, input?: string, timeoutMs?: number}} opts
 * @returns {{ok: boolean, stdout: string, stderr: string}}
 */
const runGh = (args, { cwd, input, timeoutMs }) => {
  const bound = timeoutMs === undefined ? undefined : ghTimeout(process.env, timeoutMs);
  const r = spawnSync('gh', args, {
    cwd, input, encoding: 'utf8', timeout: bound,
  });
  const timedOut = r.error?.code === 'ETIMEDOUT';
  if (r.error && !timedOut) return { ok: false, stdout: r.stdout || '', stderr: r.error.message };
  return boundedGh({
    status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', timedOut,
  }, bound);
};

/**
 * A gh write, or a PublicError naming it and gh's own words.
 * @param {function} gh the runner
 * @param {string[]} args
 * @param {string} cwd
 * @param {{timeoutMs?: number}} [opts] passed on to the runner beside `cwd`
 * @returns {string} gh's stdout
 */
const ghWrite = (gh, args, cwd, opts = {}) => {
  const r = gh(args, { ...opts, cwd });
  if (!r.ok) throw new PublicError(`gh ${args.slice(0, 2).join(' ')} failed: ${ghSaid(r)}`);
  return r.stdout;
};

/**
 * A gh call's JSON answer: ghWrite's call, its stdout parsed, or a PublicError
 * naming the call when it answered no JSON.
 * @param {function} gh the runner (runGh's shape)
 * @param {string[]} args
 * @param {string} cwd
 * @param {{timeoutMs?: number}} [opts] passed on to the runner beside `cwd`
 * @returns {any}
 */
const ghJson = (gh, args, cwd, opts = {}) => {
  const stdout = ghWrite(gh, args, cwd, opts);
  try {
    return JSON.parse(stdout);
  } catch {
    throw new PublicError(`gh ${args.slice(0, 2).join(' ')} answered no JSON`);
  }
};

// `gh issue view <n> [--repo <repo>] --json <fields>`'s arguments, `gh` left off (issueViewArgv).
const viewArgs = (n, fields, repo) => issueViewArgv(n, fields, repo).slice(1);

/**
 * The bounded issue view: an issue's JSON through the runner, a read past
 * runGh's bound, GH_TIMEOUT_MS by default, a failed one.
 * @param {function} gh the runner (runGh's shape)
 * @param {string|number} n the issue
 * @param {string} fields the `--json` fields, comma-joined
 * @param {string} repo owner/name; '' for the folder's
 * @param {string} cwd
 * @returns {any}
 * @throws {PublicError} gh's refusal or timeout, or an answer that is no JSON
 */
const ghView = (gh, n, fields, repo, cwd) => ghJson(gh, viewArgs(n, fields, repo), cwd, { timeoutMs: GH_TIMEOUT_MS });

/**
 * The issues read's runner in `cwd` (readIssues in hooks/mods/gh.js): each gh run a child of its own
 * (`bounded`), bound from its own start by issuesReadBound, so the reads run at once.
 * @param {string} cwd the folder gh runs in
 * @returns {function(string[]): Promise<{ok: boolean, stdout: string, stderr: string}>} `gh` first, boundedGh's shape
 */
const boundedRead = (cwd) => async ([gh, ...args]) => {
  const bound = issuesReadBound(isCloud(), ghTimeout(process.env, GH_TIMEOUT_MS));
  return boundedGh(await bounded(gh, args, { bound, cwd }), bound);
};

/**
 * Many issues of one repo (readIssues through boundedRead): each issue's asked fields, or
 * readIssues' `error`, its cause, beside its number.
 * @param {Array<string|number>} numbers the issues
 * @param {string} fields the ISSUE_READ_FIELDS asked, comma-joined
 * @param {string} cwd
 * @param {string} [repo] the repo they are in, owner/name; the folder's own when empty
 * @returns {Promise<object[]>} in the numbers' order, `{ number, <field>: value }` or `{ number, error }`
 */
const ghIssues = async (numbers, fields, cwd, repo = '') => (await readIssues(boundedRead(cwd), numbers.map((number) => ({ repo, number })), fields))
  .map(({ repo: _, ...answer }) => answer);

/**
 * The line naming an issue ghIssues could not read, as ghWrite names a failed call.
 * @param {string} error the issue's `error`
 * @returns {string}
 */
const issueReadFailed = (error) => `gh api graphql failed: ${error}`;

/** A verb's default line writer to stdout. */
const outLine = (line) => process.stdout.write(`${line}\n`);

/** A verb's default line writer to stderr. */
const warnLine = (line) => process.stderr.write(`${line}\n`);

/**
 * The repo root holding `cwd`, or a PublicError outside every repo.
 * @param {string} cwd
 * @returns {string}
 */
const repoRoot = (cwd) => {
  const root = git.repoRoot(cwd);
  if (root === null) throw new PublicError(`${cwd} is not inside a git repo`);
  return root;
};

/**
 * The `public` setting of the repo's merged settings: `{ repo }` for a slug,
 * `{ invalid }` for any other value, null when there is none.
 * @param {string} root the repo root
 * @returns {{repo: string}|{invalid: string}|null}
 */
const publicKey = (root) => {
  const value = settingsAt(root).public;
  if (value === null || value === '') return null;
  return typeof value === 'string' && SLUG_RE.test(value) ? { repo: value } : { invalid: JSON.stringify(value) };
};

/**
 * The pairing a verb acts on: the root and the public slug, or null when the
 * repo has none. A key that is no slug leaves the pairing off, said on stderr.
 * @param {string} cwd
 * @returns {{root: string, repo: string}|null}
 */
const pairing = (cwd) => {
  const root = repoRoot(cwd);
  const key = publicKey(root);
  if (key && key.invalid) {
    process.stderr.write(`public: the public key in the settings is ${key.invalid}, not an owner/name slug, so the pairing is off\n`);
    return null;
  }
  return key ? { root, repo: key.repo } : null;
};

/**
 * The public issue a private body links to, read off its first line.
 * @param {string} body the private issue's body
 * @returns {{repo: string, number: string, url: string}|null}
 */
const publicLink = (body) => {
  const first = String(body || '').replace(/^\s+/, '').split('\n')[0].replace(/\r$/, '');
  const m = LINK_RE.exec(first);
  return m ? { repo: m[1], number: m[2], url: `https://github.com/${m[1]}/issues/${m[2]}` } : null;
};

/**
 * The link line for a public issue.
 * @param {string} url the public issue's URL
 * @returns {string}
 */
const linkLine = (url) => `Public: ${url}`;

/**
 * The status labels among gh's `labels` field, by name.
 * @param {Array<{name: string}>} labels
 * @returns {string[]}
 */
const statusLabels = (labels) => (labels || []).map((l) => l.name).filter((n) => n.startsWith(STATUS));

/**
 * The issue number of an `N` or `#N` argument, or null for anything else.
 * @param {string} arg
 * @returns {string|null}
 */
const issueNumberOf = (arg) => {
  const n = String(arg).replace(/^#/, '');
  return /^[0-9]+$/.test(n) ? n : null;
};

/**
 * Issue numbers from `N` or `#N` arguments, as `N`; null when any is neither.
 * @param {string[]} args
 * @returns {string[]|null}
 */
const numbersOf = (args) => {
  const numbers = args.map(issueNumberOf);
  return numbers.includes(null) ? null : numbers;
};

/**
 * Issue numbers from `N` or `#N` arguments, or a PublicError naming the first
 * that is neither.
 * @param {string[]} args
 * @returns {string[]}
 */
const issueNumbers = (args) => args.map((a) => {
  const n = issueNumberOf(a);
  if (n === null) throw new PublicError(`${a} is not an issue number`);
  return n;
});

/**
 * A verb's entry: runs it, prints a PublicError's message after `public:`,
 * and exits with the code it answered (1 for a refusal); a path nativePath
 * could not read, a time value msOf refused and a write nobody reads any more
 * are unreadPathStop's: its line and 1, or 141 with nothing said.
 * @param {function(): (number|Promise<number>)} verb
 * @returns {Promise<void>}
 */
const main = async (verb) => {
  try {
    process.exitCode = await verb();
  } catch (err) {
    // unreadPathStop throws on any error that is none of the three above.
    if (!(err instanceof PublicError)) {
      process.exitCode = unreadPathStop(err);
      return;
    }
    process.stderr.write(`public: ${err.message}\n`);
    process.exitCode = 1;
  }
};

module.exports = {
  SLUG_RE, STATUS, PublicError, runGh, ghSaid, ghJson, ghWrite, ghView, boundedRead, ghIssues, issueReadFailed, outLine, warnLine, repoRoot, publicKey, pairing, publicLink,
  linkLine, statusLabels, issueNumberOf, numbersOf, issueNumbers, main,
};
