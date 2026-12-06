/**
 * hooks/mods/gh.js: the gh reads the guards make, each spelled once: an
 * issue's JSON view, the open issues at a status: label and the repos some
 * graphql Repository node ids are, and the texts a gh guard answers with around them. Plain
 * functions over the `run` a gatherer hands them; the answers' readers are
 * proof.js's, the node read's reach-guard.js's (nodeReposOf), which runs it for a graphql creation alone.
 */

/** The bound on one gh read, in ms: a hook's, `workkit batch`'s and a `workkit public` verb's issue view. */
export const GH_TIMEOUT_MS = 5000;

// gh's answer, null when it failed or printed nothing.
const answerOf = (result) => (result.exitCode === 0 && result.stdout.trim() ? result.stdout : null);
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
 * `gh issue view <n> [--repo <repo>] --json <fields>` (issueViewArgv).
 * @param {function} run runs `(argv, init)`, resolving `{ exitCode, stdout }`
 * @param {string|number} n the issue
 * @param {string} fields the `--json` fields, comma-joined
 * @param {{repo?: string, cwd?: string, timeoutMs?: number}} [init] the repo it names ('' for the folder's), and the run's options
 * @returns {Promise<string|null>} gh's JSON text, null when gh could not answer
 */
export async function issueView(run, n, fields, { repo = '', ...init } = {}) {
  return answerOf(await run(issueViewArgv(n, fields, repo), init));
}

/**
 * `gh issue list [--repo <repo>] --state open --label <stage>`, every one up
 * to gh's 1000 with its labels, the list `issuesAt` reads.
 * @param {function} run runs `(argv, init)`, resolving `{ exitCode, stdout }`
 * @param {string} stage the status: label (`status:qa`)
 * @param {{repo?: string, cwd?: string}} [init] the repo it names ('' for the folder's), and the run's options
 * @returns {Promise<string|null>} gh's JSON text, null when gh could not answer
 */
export async function stageList(run, stage, { repo = '', ...init } = {}) {
  return answerOf(await run(['gh', 'issue', 'list', ...repoArgs(repo), '--state', 'open', '--label', stage, '--limit', '1000', '--json', 'number,labels'], init));
}

/**
 * The stage list at status:building, the one the full-suite hold
 * (workflow/lib/hold.js) and the snapshot (workflow/lib/snapshot.js) read.
 * @param {function} run runs `(argv, init)`, resolving `{ exitCode, stdout }`
 * @param {{repo?: string, cwd?: string}} [init] the repo it names ('' for the folder's), and the run's options
 * @returns {Promise<string|null>} gh's JSON text, null when gh could not answer
 */
export async function buildingList(run, init) {
  return stageList(run, 'status:building', init);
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
 * The node read (nodeReadArgv), bounded by GH_TIMEOUT_MS. Its whole run comes back, since gh
 * answers ids it does not find with exit 1 and the JSON beside its error line.
 * @param {function} run runs `(argv, init)`, resolving `{ exitCode, stdout, stderr }`
 * @param {string[]} ids the node ids
 * @param {{cwd?: string}} [init] the run's options
 * @returns {Promise<{exitCode: number|null, stdout: string, stderr: string}>}
 */
export async function nodeRead(run, ids, init = {}) {
  return run(nodeReadArgv(ids), { ...init, timeoutMs: GH_TIMEOUT_MS });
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
