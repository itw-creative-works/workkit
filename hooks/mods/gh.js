/**
 * hooks/mods/gh.js: the gh reads the guards make, each spelled once: an
 * issue's JSON view's argv, the open issues at a status: label, all of them or those changed last, and the repos some
 * graphql Repository node ids are, and the texts a gh guard answers with around them, the cause a
 * failed or empty read names among them (ghSaid, readWhy, boundedGh, the engine's too). Plain
 * functions over the `run` a gatherer hands them; the answers' readers are
 * proof.js's, the node read's reach-guard.js's (nodeReposOf), which runs it for a graphql creation alone.
 * Beside them, the graphql issues read of every caller that reads many issues at once: its argv, its
 * query's reader, its answers' reader and its one reader (readIssues).
 */

import { isPlain, parseJson } from './settings.js';
import { firstErrLine } from './text.js';

/** The bound on one gh read, in ms, an issue view or an issues read; a program takes WORKKIT_GH_TIMEOUT over it. */
export const GH_TIMEOUT_MS = 5000;

// The most issues one issues read asks for (issuesReadArgv): readIssues makes one request per this many of a repo (readRuns).
const ISSUES_PER_READ = 100;

/**
 * The most REST reads the cloud's answer to one issues read runs at once (workflow/identity/rest.js): a wider
 * fan-out from one process measured slower on a Mac, so a read of 100 issues runs in waves of this many.
 * settledAtMost holds every fan-out to it, the tower's repo health reads too.
 */
export const READS_AT_ONCE = 16;

/**
 * Each job started once fewer than READS_AT_ONCE of them run, in the jobs' order, every one run.
 * @param {Array<function(): Promise<*>>} jobs
 * @returns {Promise<Array<{status: string, value?: *, reason?: *}>>} Promise.allSettled's answers, in the jobs' order
 */
export async function settledAtMost(jobs) {
  const settled = [];
  let next = 0;
  const lane = async () => {
    while (next < jobs.length) {
      const at = next++;
      settled[at] = await jobs[at]().then((value) => ({ status: 'fulfilled', value }), (reason) => ({ status: 'rejected', reason }));
    }
  };
  await Promise.all(Array.from({ length: Math.min(READS_AT_ONCE, jobs.length) }, lane));
  return settled;
}

// The most REST reads the cloud makes for one issue of an issues read: the issue, then its first page of comments.
const READS_PER_ISSUE = 2;

/**
 * The bound on one issues read, in ms: <bound>, the one GraphQL request's; in a cloud session, where the
 * shim answers it with READS_PER_ISSUE REST reads per issue, READS_AT_ONCE issues at a time and each read under
 * <bound>, the bound of every wave a read of ISSUES_PER_READ takes, so the read fails only where its own reads would.
 * @param {boolean} cloud whether the read runs in a cloud session
 * @param {number} [bound] the bound on one request, GH_TIMEOUT_MS by default
 * @returns {number}
 */
export const issuesReadBound = (cloud, bound = GH_TIMEOUT_MS) => (cloud ? Math.ceil(ISSUES_PER_READ / READS_AT_ONCE) * READS_PER_ISSUE * bound : bound);

/** The cause a gh read that succeeded with nothing names, since gh gave none. */
export const GH_EMPTY = 'gh returned nothing';

/** The cause a gh answer that does not parse names. */
export const GH_UNPARSED = "gh's answer did not parse";

/** The cause a step that needs gh names when it is not on PATH. */
export const GH_MISSING = 'gh is not on this machine';

/**
 * gh's first stderr line of a failed gh call, its cause; a hint may follow it.
 * @param {{stderr?: string|Buffer, error?: Error}} res the call's result, `error` a spawn's own
 * @returns {string} GH_MISSING when gh never started (ENOENT), `gh failed` when stderr says nothing
 */
export const ghSaid = (res) => (res.error?.code === 'ENOENT' ? GH_MISSING : firstErrLine(res.stderr, 'gh failed'));

/**
 * Why a gh read gave its reader no answer: gh's own cause when the call failed, GH_EMPTY
 * when it printed nothing, else GH_UNPARSED.
 * @param {{ok: boolean, text: string, stderr?: string|Buffer, error?: Error}} read the read, `ok` whether gh exited 0, `text` what it printed
 * @returns {string}
 */
export const readWhy = (read) => {
  if (!read.ok) return ghSaid(read);
  return read.text.trim() ? GH_UNPARSED : GH_EMPTY;
};

/**
 * A `bounded` gh run (workflow/lib/bounded.js), or a timed sync one (runGh's), in the read shape. A run cut off
 * at its bound said nothing of its own, so its stderr is the line naming the bound.
 * @param {{status: number|null, stdout: string, stderr: string, timedOut: boolean}} r
 * @param {number} bound the bound it ran under, in ms
 * @returns {{ok: boolean, stdout: string, stderr: string}}
 */
export const boundedGh = (r, bound) => ({
  ok: r.status === 0, stdout: r.stdout, stderr: r.timedOut ? `no answer within ${bound} ms` : r.stderr,
});

// gh's answer as `{ text, why }`: no text when it failed or printed nothing, `why` then saying which.
const answerOf = (result) => {
  if (result.exitCode === 0 && result.stdout.trim()) return { text: result.stdout, why: '' };
  return { text: null, why: readWhy({ ok: result.exitCode === 0, text: result.stdout, stderr: result.stderr }) };
};
const repoArgs = (repo) => (repo ? ['--repo', repo] : []);

/**
 * The argv of `gh issue view <n> [--repo <repo>] --json <fields>`, `gh` first.
 * @param {string|number} n the issue
 * @param {string} fields the `--json` fields, comma-joined
 * @param {string} [repo] the repo it names, owner/name; '' for the folder's
 * @returns {string[]}
 */
export const issueViewArgv = (n, fields, repo = '') => ['gh', 'issue', 'view', String(n), ...repoArgs(repo), '--json', fields];

/**
 * The one argv of the open issues at a stage: `gh issue list [--repo <repo>] --state open [--label <stage>]`, every one up
 * to gh's 1000, `gh` first; no stage lists every open issue. Its answer's reader is stageIssues in proof.js; stageList
 * runs it, and `workkit ship items` (workflow/ship/items.js) too, with the fields it prints.
 * @param {string|null} stage the status: label (`status:qa`), or null for every open issue
 * @param {{repo?: string, fields?: string}} [options] the repo it names ('' for the folder's), and the `--json` fields
 * @returns {string[]}
 */
export function stageListArgv(stage, { repo = '', fields = 'number,labels' } = {}) {
  const label = stage === null ? [] : ['--label', stage];
  return ['gh', 'issue', 'list', ...repoArgs(repo), '--state', 'open', ...label, '--limit', '1000', '--json', fields];
}

/**
 * The open issues at a stage with their labels (stageListArgv), the list `issuesAt` reads.
 * @param {function} run runs `(argv, init)`, resolving `{ exitCode, stdout, stderr }`
 * @param {string|null} stage the status: label (`status:qa`), or null for every open issue
 * @param {{repo?: string, cwd?: string, timeoutMs?: number}} [init] the repo it names ('' for the folder's), and the run's options
 * @returns {Promise<{text: string|null, why: string}>} gh's JSON text; null when gh could not answer, `why` its cause
 */
export async function stageList(run, stage, { repo = '', ...init } = {}) {
  return answerOf(await run(stageListArgv(stage, { repo }), init));
}

/**
 * The argv of a repo's open issues changed last, the newest change first: one page, ISSUES_PER_READ of them with the pull
 * requests the route counts among them then left out, over REST, which a cloud session serves too.
 * @param {string} [repo] owner/name; '' for the folder's, as gh picks it
 * @returns {string[]} `gh` first; its answer a JSON list, each `{ number, title, body, labels }`, a label `{ name }`
 */
export const changedIssuesArgv = (repo = '') => [
  'gh', 'api', `repos/${repo || '{owner}/{repo}'}/issues?state=open&sort=updated&direction=desc&per_page=${ISSUES_PER_READ}`,
  '--jq', '[.[] | select(.pull_request == null) | {number, title, body, labels: [.labels[] | {name}]}]',
];

/** The stage of an issue being built, the label a build's start adds: the one spelling the building reads take. */
export const BUILDING = 'status:building';

/**
 * The stage list at BUILDING, the one the full-suite hold
 * (workflow/lib/hold.js) and the snapshot (workflow/lib/snapshot.js) read.
 * @param {function} run runs `(argv, init)`, resolving `{ exitCode, stdout, stderr }`
 * @param {{repo?: string, cwd?: string}} [init] the repo it names ('' for the folder's), and the run's options
 * @returns {Promise<{text: string|null, why: string}>} gh's JSON text; null when gh could not answer, `why` its cause
 */
export async function buildingList(run, init) {
  return stageList(run, BUILDING, init);
}

// The node read's field: a Repository's own name, the one place a new issue or pull request lands.
const NODE_REPO = '... on Repository { nameWithOwner }';

/**
 * The argv of the one read that finds the repo each Repository node id is:
 * `gh api graphql`, one aliased `node(id:)` per id (`n0`, `n1`...), each id a variable.
 * @param {string[]} ids the node ids
 * @returns {string[]} `gh` first
 */
export function nodeReadArgv(ids) {
  const vars = ids.map((_, i) => `$n${i}: ID!`).join(', ');
  const nodes = ids.map((_, i) => `n${i}: node(id: $n${i}) { ...repo }`).join(' ');
  const query = `query(${vars}) { ${nodes} } fragment repo on Node { ${NODE_REPO} }`;
  return ['gh', 'api', 'graphql', '-f', `query=${query}`, ...ids.flatMap((id, i) => ['-f', `n${i}=${id}`])];
}

/**
 * The node read (nodeReadArgv), bounded by GH_TIMEOUT_MS, or WORKKIT_GH_TIMEOUT where a program makes
 * it. Its whole run comes back, since gh answers ids it does not find with exit 1 and the JSON beside
 * its error line.
 * @param {function} run runs `(argv, init)`, resolving `{ exitCode, stdout, stderr }`
 * @param {string[]} ids the node ids
 * @param {{cwd?: string}} [init] the run's options
 * @returns {Promise<{exitCode: number|null, stdout: string, stderr: string}>}
 */
export async function nodeRead(run, ids, init = {}) {
  return run(nodeReadArgv(ids), { ...init, timeoutMs: GH_TIMEOUT_MS });
}

/**
 * The gh `--json` fields an issues read serves: each one's `select`, as GraphQL selects it of an issue or
 * a pull request, the first page of a list as `gh issue view` asks it; and its `rest`, GraphQL's answer
 * made from REST's issue and its first page of comments (the cloud's, workflow/identity/rest.js).
 */
export const ISSUE_READ_FIELDS = {
  state: { select: 'state', rest: (issue) => (issue.pull_request?.merged_at ? 'MERGED' : issue.state.toUpperCase()) },
  labels: { select: 'labels(first: 100) { nodes { name } }', rest: (issue) => ({ nodes: issue.labels.map(({ name }) => ({ name })) }) },
  url: { select: 'url', rest: (issue) => issue.html_url },
  title: { select: 'title', rest: (issue) => issue.title },
  body: { select: 'body', rest: (issue) => issue.body || '' },
  comments: {
    select: 'comments(first: 100) { totalCount nodes { body } }',
    rest: (issue, comments) => ({ totalCount: issue.comments, nodes: comments.map(({ body }) => ({ body: body || '' })) }),
  },
};

// The largest number GraphQL's Int holds, so the largest an issue can have.
const MOST_ISSUE = 2147483647;

/**
 * Whether an issues read may ask for the number: a whole number from 1 to GraphQL's largest Int. Any
 * other is never put in a query, where it would fail the whole request.
 * @param {string|number} n
 * @returns {boolean}
 */
export const issueNumberOk = (n) => /^[1-9][0-9]*$/.test(String(n)) && Number(n) <= MOST_ISSUE;

// The unread answer of an issue whose number no issue can have (issueNumberOk).
const noSuchNumber = (n) => `no issue can have the number ${n}`;

// Lists cut into runs of at most ISSUES_PER_READ, one issues read each.
const readRuns = (list) => Array.from({ length: Math.ceil(list.length / ISSUES_PER_READ) }, (_, k) => list.slice(k * ISSUES_PER_READ, (k + 1) * ISSUES_PER_READ));

// The issues read's query: one aliased issueOrPullRequest per number (`i0`, `i1`...), a number
// issueNumberOk refuses left out, every alias selecting the fields on both kinds.
const issuesQuery = (numbers, fields) => {
  const asked = numbers.map((n, i) => (issueNumberOk(n) ? `i${i}: issueOrPullRequest(number: ${Number(n)}) { ...seen }` : '')).filter(Boolean).join(' ');
  const seen = fields.split(',').map((field) => ISSUE_READ_FIELDS[field].select).join(' ');
  return `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${asked} } } fragment seen on IssueOrPullRequest { ... on Issue { ${seen} } ... on PullRequest { ${seen} } }`;
};

/**
 * The argv of one read of a repo's issues: `gh api graphql`, its query (issuesQuery) asking each
 * number but those issueNumberOk refuses, the owner and name each a variable; with no repo, gh's
 * `{owner}` and `{repo}` placeholders, so gh names the folder's repo as `gh issue view` would.
 * @param {Array<string|number>} numbers the issues, at most ISSUES_PER_READ
 * @param {string} fields the ISSUE_READ_FIELDS asked, comma-joined
 * @param {string} [repo] owner/name; '' for the folder's
 * @returns {string[]|null} `gh` first; null when no number may be asked
 */
export function issuesReadArgv(numbers, fields, repo = '') {
  if (!numbers.some(issueNumberOk)) return null;
  const [owner, name] = repo.split('/');
  const named = repo ? ['-f', `owner=${owner}`, '-f', `name=${name}`] : ['-F', 'owner={owner}', '-F', 'name={repo}'];
  return ['gh', 'api', 'graphql', '-f', `query=${issuesQuery(numbers, fields)}`, ...named];
}

/**
 * The numbers and fields of a query issuesReadArgv built, or null for any other text: the reader
 * of the cloud's REST answer (workflow/identity/rest.js). A number left out is 0 in its place.
 * @param {string} query the `query` field's value
 * @returns {{numbers: number[], fields: string}|null}
 */
export function issuesQueryOf(query) {
  const asked = [...String(query).matchAll(/ i([0-9]+): issueOrPullRequest\(number: ([0-9]+)\)/g)];
  const seen = String(query).match(/ \.\.\. on Issue \{ (.*) \} \.\.\. on PullRequest \{ /)?.[1] ?? '';
  const fields = [];
  const selectOf = (field) => ISSUE_READ_FIELDS[field].select;
  for (let rest = seen; rest; rest = rest.slice(selectOf(fields.at(-1)).length + 1)) {
    const field = Object.keys(ISSUE_READ_FIELDS).find((f) => rest === selectOf(f) || rest.startsWith(`${selectOf(f)} `));
    if (!field) return null;
    fields.push(field);
  }
  const numbers = Array(asked.reduce((most, [, at]) => Math.max(most, Number(at) + 1), 0)).fill(0);
  for (const [, at, n] of asked) numbers[Number(at)] = Number(n);
  if (fields.length === 0 || !numbers.some(issueNumberOk)) return null;
  return issuesQuery(numbers, fields.join(',')) === query ? { numbers, fields: fields.join(',') } : null;
}

// A node's asked fields in gh's `--json` shape (lists as their nodes), null when one is not there. A
// comments list cut at its first page adds `more`: gh's own view reads every page.
const nodeAnswer = (node, fields) => {
  if (!isPlain(node)) return null;
  const answer = {};
  for (const field of fields.split(',')) {
    const value = node[field];
    if (field !== 'labels' && field !== 'comments') {
      if (value === undefined) return null;
      answer[field] = value;
      continue;
    }
    if (!Array.isArray(value?.nodes)) return null;
    answer[field] = value.nodes;
    if (field === 'comments' && value.totalCount > value.nodes.length) answer.more = true;
  }
  return answer;
};

/**
 * Each issue's answer from its issues read (issuesReadArgv), read whatever gh's exit, since gh exits 1 when
 * any issue is not found and still prints the rest: `{ ...issue, <field>: value }` for each field asked,
 * `more` beside comments cut at their first page; else `{ ...issue, error }`: noSuchNumber for a number
 * never asked, a null answer's own error message, else the read's cause (readWhy), every issue's when no data came.
 * @param {{ok: boolean, stdout: string, stderr: string}|null} read the run, in boundedGh's shape; null when none was sent
 * @param {Array<{repo: string, number: string|number}>} issues the issues it asked, in its order
 * @param {string} [fields] the fields it asked, comma-joined
 * @returns {object[]} in the issues' order, labels as `[{ name }]`, comments as `[{ body }]`
 */
export function issuesAnswered(read, issues, fields = 'state,labels') {
  const answer = read === null ? null : parseJson(read.stdout);
  const repository = isPlain(answer?.data) && isPlain(answer.data.repository) ? answer.data.repository : {};
  const errors = Array.isArray(answer?.errors) ? answer.errors : [];
  // An error names its alias's path, or the repository's above it when the repo itself is not found.
  const errorOf = (alias) => errors.find((error) => Array.isArray(error?.path) && error.path.length > 0 && error.path.every((step, i) => step === ['repository', alias][i]))?.message;
  return issues.map((issue, i) => {
    if (!issueNumberOk(issue.number)) return { ...issue, error: noSuchNumber(issue.number) };
    const found = nodeAnswer(repository[`i${i}`], fields);
    if (found) return { ...issue, ...found };
    return { ...issue, error: errorOf(`i${i}`) ?? readWhy({ ...read, text: read.stdout }) };
  });
}

// An issue whose comments ran past the first page, read again alone by `gh issue view`, which reads every page:
// `{ ...issue, <field>: value }`, else `{ ...issue, error }`, the view's cause (readWhy).
const viewedWhole = async (read, issue, fields) => {
  const view = await read(issueViewArgv(issue.number, fields, issue.repo));
  const found = view.ok ? parseJson(view.stdout) : null;
  return isPlain(found) ? { ...issue, ...found } : { ...issue, error: readWhy({ ...view, text: view.stdout }) };
};

/**
 * Many issues' asked fields, the one reader every caller of the issues read shares: each repo's issues in
 * runs of ISSUES_PER_READ (readRuns), one issues read (issuesReadArgv) each, every read at once, each
 * answered by issuesAnswered; an issue whose comments run past the first page read again alone (viewedWhole).
 * @param {function} read runs `(argv)`, `gh` first, resolving boundedGh's shape `{ ok, stdout, stderr }`
 * @param {Array<{repo: string, number: string|number}>} issues each with the repo it is in ('' for the folder's)
 * @param {string} [fields] the ISSUE_READ_FIELDS asked, comma-joined
 * @returns {Promise<object[]>} in the issues' order, `{ repo, number, <field>: value }` or `{ repo, number, error }`
 */
export async function readIssues(read, issues, fields = 'state,labels') {
  const answers = [];
  const byRepo = Map.groupBy(issues.map((issue, at) => ({ issue, at })), ({ issue }) => issue.repo);
  await Promise.all([...byRepo.values()].flatMap(readRuns).map(async (held) => {
    const asked = held.map(({ issue }) => issue);
    const argv = issuesReadArgv(asked.map(({ number }) => number), fields, asked[0].repo);
    const answered = issuesAnswered(argv === null ? null : await read(argv), asked, fields);
    await Promise.all(held.map(async ({ issue, at }, k) => {
      answers[at] = answered[k].more ? await viewedWhole(read, issue, fields) : answered[k];
    }));
  }));
  return answers;
}

/**
 * Many issues of one repo as gh's views (readIssues): each issue's `{ text, why }`, the text its asked
 * fields' JSON as `gh issue view --json` prints it, else null and `why` its cause.
 * @param {function} run runs `(argv, init)`, resolving `{ exitCode, stdout, stderr }`
 * @param {Array<string|number>} numbers the issues
 * @param {string} fields the ISSUE_READ_FIELDS asked, comma-joined
 * @param {{repo?: string, cwd?: string, timeoutMs?: number}} [init] the repo they are in ('' for the folder's), and the run's options
 * @returns {Promise<Map<string|number, {text: string|null, why: string}>>} keyed by each number as given
 */
export async function issueViews(run, numbers, fields, { repo = '', ...init } = {}) {
  const read = async (argv) => {
    const ran = await run(argv, init);
    return { ...ran, ok: ran.exitCode === 0 };
  };
  const answers = await readIssues(read, numbers.map((number) => ({ repo, number })), fields);
  const textOf = (answer) => JSON.stringify(Object.fromEntries(fields.split(',').map((field) => [field, answer[field]])));
  return new Map(answers.map((answer) => [
    answer.number, answer.error === undefined ? { text: textOf(answer), why: '' } : { text: null, why: answer.error },
  ]));
}

/**
 * A gh guard's deny, the notes gathered so far leading it.
 * @param {string[]} notes the notes, read when the deny is made
 * @returns {function(string): {deny: string}}
 */
export const denyAfter = (notes) => (text) => ({ deny: [...notes, text].join('\n') });

/**
 * A gh guard's notice for an issue it could not read.
 * @param {string} hook the hook (`proof-guard`)
 * @param {string} gate what did not run (`proof gate`)
 * @returns {function(string, string): string} `(n, why)` to the line
 */
export const ghSkipped = (hook, gate) => (n, why) => `${hook}: could not read issue #${n} (${why}), so the ${gate} did not run on this command.`;
