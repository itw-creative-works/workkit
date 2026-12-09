// The issues read every fake gh answers (`gh api graphql`, issuesReadArgv in hooks/mods/gh.js), read
// apart from the kit's own reader: the numbers each alias asks, the fields its fragment selects, the
// repo its owner and name name (gh's `{owner}`/`{repo}` placeholders read as GH_REPO, else the origin),
// and GitHub's answer over a fake's issues. It loads only Node's modules and the kit's workflow/lib, so a
// stand-in on any PATH loads it (docs/tests.md § The shape).

const { spawnSync } = require('../../workflow/lib/run');

// gh's line for a number no issue or pull request of the repo has.
const NOT_FOUND = (n) => `Could not resolve to an issue or pull request with the number of ${n}.`;

// The words of a selection at its top level: each argument list and nested selection dropped.
const topWords = (selection) => {
  let text = selection.replace(/\([^)]*\)/g, '');
  while (/\{[^{}]*\}/.test(text)) text = text.replace(/\{[^{}]*\}/g, '');
  return text.split(/\s+/).filter(Boolean);
};

// The repo a placeholder names, as gh reads it: GH_REPO, else the folder's origin.
const placedRepo = () => {
  if (process.env.GH_REPO) return process.env.GH_REPO;
  const origin = spawnSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' });
  return origin.status === 0 ? origin.stdout.trim().replace(/\.git$/, '').split('/').slice(-2).join('/') : '';
};

/**
 * The issues read `argv` (from `api` on) asks, or null for any other graphql call: `{ slug, asked, fields }`,
 * `asked` each `{ alias, number }` in the query's order, `fields` the fragment's top-level words.
 * @param {string[]} argv
 * @returns {{slug: string, asked: Array<{alias: string, number: number}>, fields: string[]}|null}
 */
const issuesAsked = (argv) => {
  const fields = {};
  for (let i = 2; i < argv.length; i += 2) {
    if (argv[i] !== '-f' && argv[i] !== '-F') return null;
    const [key, value] = (argv[i + 1] ?? '').split(/=(.*)/s);
    fields[key] = value;
  }
  const seen = String(fields.query ?? '').match(/\.\.\. on Issue \{ (.*) \} \.\.\. on PullRequest/);
  if (!seen || !fields.owner || !fields.name) return null;
  const placed = fields.owner === '{owner}' && fields.name === '{repo}';
  return {
    slug: placed ? placedRepo() : `${fields.owner}/${fields.name}`,
    asked: [...fields.query.matchAll(/(i\d+): issueOrPullRequest\(number: (\d+)\)/g)].map(([, alias, n]) => ({ alias, number: Number(n) })),
    fields: topWords(seen[1]),
  };
};

// One issue as GraphQL answers the fields asked of it, from a fake's issue in `gh issue view --json`'s shape.
const nodeOf = (issue, fields, slug, n) => Object.fromEntries(fields.map((field) => {
  if (field === 'labels') return [field, { nodes: (issue.labels ?? []).map(({ name }) => ({ name })) }];
  if (field === 'comments') {
    const comments = issue.comments ?? [];
    return [field, { totalCount: comments.length, nodes: comments.slice(0, 100).map(({ body }) => ({ body })) }];
  }
  if (field === 'url') return [field, issue.url ?? `https://github.com/${slug}/issues/${n}`];
  if (field === 'body') return [field, issue.body ?? ''];
  return [field, issue[field]];
}));

/**
 * GitHub's answer to one issues read, as gh prints it: the JSON on stdout whatever the exit, each missing
 * issue null beside its NOT_FOUND error, and then `gh: <messages>` on stderr and exit 1.
 * @param {{slug: string, asked: object[], fields: string[]}} read issuesAsked's answer
 * @param {function(number): (object|null|undefined)} issueOf a number's issue in `gh issue view --json`'s shape, none when missing
 * @returns {{out: string, err: string, code: number}}
 */
const answerIssuesRead = ({ slug, asked, fields }, issueOf) => {
  const repository = {};
  const errors = [];
  for (const { alias, number } of asked) {
    const issue = issueOf(number);
    repository[alias] = issue ? nodeOf(issue, fields, slug, number) : null;
    if (!issue) errors.push({ type: 'NOT_FOUND', path: ['repository', alias], message: NOT_FOUND(number) });
  }
  const out = JSON.stringify(errors.length > 0 ? { data: { repository }, errors } : { data: { repository } });
  if (errors.length === 0) return { out, err: '', code: 0 };
  return { out, err: `gh: ${errors.map((e) => e.message).join('\n')}\n`, code: 1 };
};

/**
 * Answers `argv` when it is an issues read: prints answerIssuesRead's streams and returns its exit; null otherwise.
 * @param {string[]} argv
 * @param {function(number): (object|null|undefined)} issueOf
 * @returns {number|null}
 */
const servedIssuesRead = (argv, issueOf) => {
  const read = argv[0] === 'api' && argv[1] === 'graphql' ? issuesAsked(argv) : null;
  if (read === null) return null;
  const { out, err, code } = answerIssuesRead(read, issueOf);
  process.stdout.write(out);
  process.stderr.write(err);
  return code;
};

/** The `owner/name#n` each issues read among `calls` asked, in order. */
const queriedIn = (calls) => calls.flatMap((argv) => {
  const read = argv[0] === 'api' && argv[1] === 'graphql' ? issuesAsked(argv) : null;
  return read ? read.asked.map(({ number }) => `${read.slug}#${number}`) : [];
});

module.exports = {
  NOT_FOUND, issuesAsked, answerIssuesRead, servedIssuesRead, queriedIn,
};
