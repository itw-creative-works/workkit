// workflow/issue/lib.js: what the six `workkit issue` verbs share: the arguments read against
// the verb's fixed flags, the target `owner/name` and the words after it, the stdin read
// (`stdinText`), the reach (`inReach`), and the one `gh` run, by name from the caller's repo root,
// a piped body handed over as its stdin (`withStdinFile`), stdout and stderr passed through,
// so the `gh` shim judges it as it judges a bare call. Each verb checks its arguments, then stdin, then the caller's repo and its opt-in, then
// the reach, all before any `gh` call (docs/project-state.md § Labels, the cross-repo bullet).
// Usage: const { issueVerb, inReach } = require('./lib');

const { spawnSync } = require('../lib/run');
const { repoRoot } = require('../lib/git');
const { repoSlug } = require('../lib/repo');
const { sayAs, endOf } = require('../lib/say');
const { stdinText, withStdinFile } = require('../lib/stdin');
const {
  homeSlug, participatingRoot, rosterRoots, ROSTER_UNPARSED,
} = require('../lib/settings');
const { userDir } = require('../user-dir');
const { SLUG_RE } = require('../public/lib');
const { ghRepoIsHere } = require('../../hooks/mods/optin.js');

// A flag that takes a value, and one that stands alone (`--body`).
const VALUE = 'value';
const SWITCH = 'switch';

/**
 * Whether <slug> is in reach of a call from <root>, any letter case: the origin
 * slug of <root>, of a roster repo enabled and opted in (rosterRoots), or the home
 * repo (`site.repo` of the machine's settings).
 * @param {string} slug owner/name
 * @param {string} root the caller's repo root
 * @returns {boolean|null} null when the roster does not parse and <slug> is neither <root>'s nor the home repo's
 */
const inReach = (slug, root) => {
  if (ghRepoIsHere(slug, repoSlug(root)) || ghRepoIsHere(slug, homeSlug(userDir()))) return true;
  const roots = rosterRoots();
  if (roots === null) return null;
  return roots.some((dir) => ghRepoIsHere(slug, repoSlug(dir)));
};

/**
 * The words of a call read against <flags>: the target, the words after it, which
 * the verb's plan reads, and the flags given; null for anything the verb does not
 * take: an unknown flag, one given twice, a value missing, a target that is no owner/name.
 * @param {string[]} argv
 * @param {Object<string, string>} flags each flag the verb takes, VALUE or SWITCH
 * @returns {{slug: string, words: string[], given: Object<string, string|true>}|null}
 */
const callOf = (argv, flags) => {
  const words = [];
  const given = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('-')) {
      words.push(arg);
      continue;
    }
    if (!Object.hasOwn(flags, arg) || Object.hasOwn(given, arg)) return null;
    if (flags[arg] === SWITCH) {
      given[arg] = true;
      continue;
    }
    // A value is taken whatever it starts with: gh reads it the same way, after the verb's own --repo.
    const value = argv[i + 1];
    if (value === undefined) return null;
    given[arg] = value;
    i += 1;
  }
  const [slug, ...rest] = words;
  if (slug === undefined || !SLUG_RE.test(slug)) return null;
  return { slug, words: rest, given };
};

/**
 * A verb's main, in the order every verb keeps: the arguments, stdin, the caller's
 * repo and its opt-in, the reach of every repo it names, then the one `gh` run.
 * @param {{verb: string, usage: string, undone: string, flags: Object<string, string>, plan: function}} spec
 *   `plan(call)` (callOf's) answers `{ reads, piped, reach, args(text), done }` or null for a call the
 *   verb does not take: `reads` what stdin holds or null, `piped` whether gh reads it on its stdin,
 *   `reach` the repos it names beside the target, each needing the reach too (absent, none), and `act(say)`
 *   the verb's own step in place of the `gh` run (`ask`), resolving its exit code
 * @returns {function(string[]): Promise<number>} the exit code: 2 usage or stdin, 1 refused or gh failed
 */
const issueVerb = ({
  verb, usage, undone, flags, plan,
}) => async (argv) => {
  const say = sayAs(`issue-${verb}`);
  const call = callOf(argv, flags);
  const run = call && plan(call);
  if (!run) {
    say(usage);
    return 2;
  }
  // A terminal, or a stdin holding nothing but blanks, carries no body: gh would post or close with none.
  const text = run.reads ? stdinText() : undefined;
  if (run.reads && (text === undefined || text.trim() === '')) {
    say(`${run.reads} goes on stdin, as a quoted here-doc; ${undone}`);
    return 2;
  }
  const root = participatingRoot(repoRoot(process.cwd()), undone, say);
  if (root === null) return 1;
  const reach = [call.slug, ...(run.reach ?? [])].map((slug) => ({ slug, at: inReach(slug, root) }));
  if (reach.some(({ at }) => at === null)) {
    say(`${ROSTER_UNPARSED}, so ${undone}`);
    return 1;
  }
  const out = reach.filter(({ at }) => !at);
  for (const { slug } of out) {
    say(`${slug} is not in reach: not this repo, an opted-in repo on this machine's workkit roster, or the home repo, so ${undone}`);
  }
  if (out.length > 0) return 1;
  if (run.act) {
    const code = await run.act(say);
    if (code === 0) say(run.done);
    return code;
  }
  // An edit with no --body is piped yet reads none: gh gets no stdin then.
  const gh = (stdin) => spawnSync('gh', run.args(text), { cwd: root, stdio: [stdin, 'inherit', 'inherit'] });
  const res = run.piped && text !== undefined ? withStdinFile(text, gh) : gh('ignore');
  if (res.status !== 0) {
    say(`gh issue ${verb} ${endOf(res)}`);
    return 1;
  }
  say(run.done);
  return 0;
};

module.exports = {
  VALUE, SWITCH, inReach, issueVerb,
};
