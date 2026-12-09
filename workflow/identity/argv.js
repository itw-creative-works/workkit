/**
 * workflow/identity/argv.js: what the shim and its gate know of gh's argv: the
 * subcommand's place and real name, the subcommands that post nothing, the short
 * flags that take a value as their long names, the repo flag and the help flag as
 * gh reads them, an issue or pull request URL, a `gh api` endpoint's repo route, and the calls a cloud session hands
 * to rest.js. It requires nothing, so a call the gate never sees loads no gate.
 * Usage: const { subOf, spellingsOf, ISSUE_URL } = require('./argv');
 */

// The subcommands that post nothing, so they stay the owner's under every verb.
const READ_SUBCOMMANDS = ['list', 'view', 'status', 'checks', 'diff'];

// gh's own aliases of the subcommands the kit reads, by verb, each to its real name.
const SUB_ALIASES = {
  issue: { new: 'create', ls: 'list' },
  pr: { new: 'create', ls: 'list', co: 'checkout' },
  label: { ls: 'list' },
  release: { new: 'create', ls: 'list' },
};

// The verbs a cloud session's shim hands to rest.js, so the gate's reads go there too.
const CLOUD_VERBS = new Set(['issue', 'label', 'pr', 'release']);

// The short flags the gate reads that take a value, as their long names, by verb.
const PR_ALIASES = { '-R': '--repo', '-b': '--body', '-F': '--body-file', '-t': '--title', '-l': '--label' };
const ALIASES = {
  issue: { ...PR_ALIASES, '-r': '--reason' },
  pr: PR_ALIASES,
  label: { '-R': '--repo' },
  api: { '-X': '--method', '-f': '--raw-field', '-F': '--field' },
};

const ISSUE_URL = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/(issues|pull)\/([0-9]+)([/?#].*)?$/;

/** A repo's issues or pull requests route, as a `gh api` endpoint names it after the repo (repoRoute). */
const THREADS_ROUTE = '(?:issues|pulls)';

/**
 * A `gh api` endpoint pattern: `repos/<owner>/<name>/` from the start, then `route`; the owner
 * and name are its first two groups, so a group in `route` is the third on.
 * @param {string} route the pattern's source after the repo (THREADS_ROUTE, `issues/([0-9]+)`)
 * @returns {RegExp}
 */
const repoRoute = (route) => new RegExp(`^repos/([^/]+)/([^/]+)/${route}`);

/**
 * The subcommand's place: the first word after the verb that is neither a
 * flag nor the value of `-R`/`--repo`, -1 for none. The rule's one home:
 * ./gate.js and ./rest.js call it, and subOf.
 * @param {string[]} rest gh's argv after the verb
 * @returns {number}
 */
function subAt(rest) {
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '-R' || rest[i] === '--repo') i++;
    else if (!rest[i].startsWith('-')) return i;
  }
  return -1;
}

/**
 * The subcommand under its real name, gh's alias of one read as the name it
 * stands for (`gh issue new` is `create`), '' for none. The rule's one home:
 * ./gate.js, ./rest.js, postsNothing and the shim's bookkeeping test (`botVerb` in ./call.js) call it.
 * @param {string[]} argv gh's argv, the verb first
 * @returns {string}
 */
function subOf([verb = '', ...rest]) {
  const at = subAt(rest);
  if (at < 0) return '';
  const aliases = Object.hasOwn(SUB_ALIASES, verb) ? SUB_ALIASES[verb] : {};
  return Object.hasOwn(aliases, rest[at]) ? aliases[rest[at]] : rest[at];
}

/**
 * Whether a cloud session's shim hands the call to ./rest.js: a CLOUD_VERBS verb, or `gh api graphql`,
 * whose issues read rest.js answers over REST (any other query it hands to the real gh).
 * ./call.js and ./gate.js's reads ask it.
 * @param {string[]} argv gh's argv, the verb first
 * @returns {boolean}
 */
function cloudServed(argv) {
  return CLOUD_VERBS.has(argv[0]) || (argv[0] === 'api' && subOf(argv) === 'graphql');
}

/**
 * Every spelling of some long flags under a verb: the long names, then each
 * short one ALIASES gives that verb for one of them.
 * @param {string} verb a key of ALIASES
 * @param {string[]} longs the long names
 * @returns {string[]}
 */
const spellingsOf = (verb, longs) => [
  ...longs,
  ...Object.keys(ALIASES[verb]).filter((short) => longs.includes(ALIASES[verb][short])),
];

/**
 * One flag word read whole: its name (`--title`, `-R`) and the value joined to it,
 * `--title=<value>`, `-R<value>` or `-R=<value>` (gh drops the `=` right after a
 * short flag), null for none. The rule's one home: ./gate.js's argsOf, ./call.js's
 * flagRepo, ./rest.js's parse, each taking a value from the next word itself.
 * @param {string} word a word that starts with `-`
 * @returns {{name: string, joined: string|null}}
 */
function flagWord(word) {
  if (word.startsWith('--')) {
    const eq = word.indexOf('=');
    return eq > 0 ? { name: word.slice(0, eq), joined: word.slice(eq + 1) } : { name: word, joined: null };
  }
  return { name: word.slice(0, 2), joined: word.length > 2 ? word.slice(word[2] === '=' ? 3 : 2) : null };
}

/**
 * The last `--repo`/`-R` value in any spelling gh takes, null for none: gh reads
 * a repeated flag's last. The rule's one home: ./call.js's repo and ./gate.js's
 * hand-over of a read to ./rest.js.
 * @param {string[]} args
 * @returns {string|null}
 */
function flagRepo(args) {
  let repo = null;
  for (let i = 0; i < args.length; i++) {
    if (!args[i].startsWith('-')) continue;
    const { name, joined } = flagWord(args[i]);
    if (name !== '-R' && name !== '--repo') continue;
    if (joined !== null) repo = joined;
    else if (i + 1 < args.length) repo = args[++i];
  }
  return repo;
}

// A boolean flag's value that turns it off, as gh reads one (`--help=false`, `-h=0`, `--list=f`).
const OFF = /^(?:0|f|false)$/i;

/**
 * Whether a boolean flag is on, from its values in order: its last, a bare flag
 * (`true`) or a value no OFF spelling, as gh reads a repeated one; off with none.
 * @param {Array<string|true>} [values] the flag's values, a bare one as `true`
 * @returns {boolean}
 */
const flagOn = (values = []) => values.length > 0 && (values.at(-1) === true || !OFF.test(values.at(-1)));

/**
 * A boolean flag's values among the words, in order (a bare one `true`), by
 * its spellings. A value word of another flag is not told apart.
 * @param {string[]} words gh's argv after the verb
 * @param {string[]} names the flag's spellings (`-h`, `--help`)
 * @returns {Array<string|true>}
 */
const boolValues = (words, names) => words.filter((word) => word.startsWith('-'))
  .map(flagWord).filter(({ name }) => names.includes(name)).map(({ joined }) => joined ?? true);

/**
 * Whether a call asks gh for help: its last `-h`/`--help` on (flagOn). The
 * reading of ./rest.js and the shim's bookkeeping test; ./gate.js reads the flag
 * from its own parse, where a flag's value is told apart.
 * @param {string[]} rest gh's argv after the verb
 * @returns {boolean}
 */
const asksHelp = (rest) => flagOn(boolValues(rest, ['-h', '--help']));

/**
 * Whether a call posts nothing: a read subcommand (READ_SUBCOMMANDS), or
 * `gh issue develop --list` (`-l`) left on, which lists the issue's linked branches. The
 * rule's one home: ./gate.js's kind and the shim's bookkeeping test (`botVerb` in ./call.js).
 * @param {string[]} argv gh's argv, the verb first
 * @returns {boolean}
 */
function postsNothing(argv) {
  const sub = subOf(argv);
  if (READ_SUBCOMMANDS.includes(sub)) return true;
  return argv[0] === 'issue' && sub === 'develop' && flagOn(boolValues(argv.slice(1), ['-l', '--list']));
}

module.exports = {
  subAt, subOf, spellingsOf, flagWord, flagRepo, flagOn, asksHelp, postsNothing, cloudServed, ALIASES, ISSUE_URL, THREADS_ROUTE, repoRoute,
};
