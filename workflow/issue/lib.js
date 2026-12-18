// workflow/issue/lib.js: what the six `workkit issue` verbs share: the arguments read against the verb's fixed
// flags, the target `owner/name` and the words after it, the opening every kit verb keeps (`verbMain`: stdin, the
// caller's opted-in root), the reach (`inReach`, lib/reach.js), and the one `gh` run, by name from the caller's repo
// root, a piped body handed over as its stdin (`withStdinFile`), stdout and stderr passed through, so the `gh` shim
// judges it as it judges a bare call. Each verb checks its arguments, then stdin, then the caller's repo and its
// opt-in, then the reach (none for `ask`), then its gate (`create`: safety:work-guard's refusal while the chat holds
// no work folder), all before any `gh` call (docs/project-state.md § Labels, the cross-repo bullet).
// Usage: const { issueVerb } = require('./lib');

const { spawnSync } = require('../lib/run');
const { endOf } = require('../lib/say');
const { withStdinFile } = require('../lib/stdin');
const { ROSTER_UNPARSED } = require('../lib/settings');
const { inReach } = require('../lib/reach');
const { verbMain } = require('../lib/verb');
const { SLUG_RE } = require('../public/lib');

// A flag that takes a value, and one that stands alone (`--body`).
const VALUE = 'value';
const SWITCH = 'switch';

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
 * An issue verb's step, once verbMain read the call, stdin and the caller's opted-in
 * root: the reach of every repo it names (none under `anyRepo`), the verb's gate, then the verb's own step or the one `gh` run.
 * @returns {Promise<number>} the exit code: 1 refused or gh failed
 */
const issueStep = async ({
  verb, undone, call, run, root, text, say,
}) => {
  const reach = (run.anyRepo ? [] : [call.slug, ...(run.reach ?? [])]).map((slug) => ({ slug, at: inReach(slug, root) }));
  if (reach.some(({ at }) => at === null)) {
    say(`${ROSTER_UNPARSED}, so ${undone}`);
    return 1;
  }
  const out = reach.filter(({ at }) => !at);
  for (const { slug } of out) {
    say(`${slug} is not in reach: not this repo, an opted-in repo on this machine's workkit roster, or the home repo, so ${undone}`);
  }
  if (out.length > 0) return 1;
  const refused = run.gate ? await run.gate(root) : null;
  if (refused) {
    process.stderr.write(`${refused}\n`);
    return 1;
  }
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

/**
 * A verb's main on verbMain, in the order every verb keeps: the arguments, stdin, the caller's
 * repo and its opt-in, the reach of every repo it names (none under `anyRepo`), the verb's gate, then the one `gh` run.
 * @param {{verb: string, usage: string, undone: string, flags: Object<string, string>, plan: function}} spec
 *   `plan(call)` (callOf's) answers `{ reads, piped, reach, args(text), done }` or null for a call the
 *   verb does not take: `reads` what stdin holds or null, `piped` whether gh reads it on its stdin,
 *   `reach` the repos it names beside the target, each needing the reach too (absent, none), `anyRepo` true for a
 *   verb that writes on no repo and so needs no reach (`ask`), `gate(root)` a refusal's text or null, run after the
 *   reach (`create`: safety:work-guard), and `act(say)` the verb's own step in place of the `gh` run (`ask`), resolving its exit code
 * @returns {function(string[]): Promise<number>} the exit code: 2 usage or stdin, 1 refused or gh failed
 */
const issueVerb = ({
  verb, usage, undone, flags, plan,
}) => {
  const main = verbMain({
    who: `issue-${verb}`,
    usage,
    undone,
    plan: (argv) => {
      const call = callOf(argv, flags);
      const run = call && plan(call);
      if (!run) return null;
      return {
        reads: run.reads,
        step: (root, text, say) => issueStep({
          verb, undone, call, run, root, text, say,
        }),
      };
    },
  });
  return async (argv) => main(argv);
};

module.exports = {
  VALUE, SWITCH, issueVerb,
};
