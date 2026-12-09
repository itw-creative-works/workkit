/**
 * hooks/mods/gh.js: the gh reads the guards make, each spelled once: an
 * issue's JSON view, the open issues at a status: label and the repos some
 * graphql Repository node ids are, and the texts a gh guard answers with around them, the cause a
 * failed or empty read names among them (ghSaid, readWhy, boundedGh, the engine's too). Plain
 * functions over the `run` a gatherer hands them; the answers' readers are
 * proof.js's, the node read's reach-guard.js's (nodeReposOf), which runs it for a graphql creation alone.
 */

import { firstErrLine } from './text.js';

/** The bound on one gh read, in ms: a hook's, `workkit batch`'s and a `workkit public` verb's issue view. */
export const GH_TIMEOUT_MS = 5000;

/**
 * The most gh reads `workkit batch`'s catch-up runs at once in one process: past about 24
 * a machine's reads slow each other, and a few hundred at once each run past GH_TIMEOUT_MS.
 */
export const GH_READS_AT_ONCE = 16;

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
 * `gh issue view <n> [--repo <repo>] --json <fields>` (issueViewArgv).
 * @param {function} run runs `(argv, init)`, resolving `{ exitCode, stdout, stderr }`
 * @param {string|number} n the issue
 * @param {string} fields the `--json` fields, comma-joined
 * @param {{repo?: string, cwd?: string, timeoutMs?: number}} [init] the repo it names ('' for the folder's), and the run's options
 * @returns {Promise<{text: string|null, why: string}>} gh's JSON text; null when gh could not answer, `why` its cause
 */
export async function issueView(run, n, fields, { repo = '', ...init } = {}) {
  return answerOf(await run(issueViewArgv(n, fields, repo), init));
}

/**
 * `gh issue list [--repo <repo>] --state open --label <stage>`, every one up
 * to gh's 1000 with its labels, the list `issuesAt` reads.
 * @param {function} run runs `(argv, init)`, resolving `{ exitCode, stdout, stderr }`
 * @param {string} stage the status: label (`status:qa`)
 * @param {{repo?: string, cwd?: string}} [init] the repo it names ('' for the folder's), and the run's options
 * @returns {Promise<{text: string|null, why: string}>} gh's JSON text; null when gh could not answer, `why` its cause
 */
export async function stageList(run, stage, { repo = '', ...init } = {}) {
  return answerOf(await run(['gh', 'issue', 'list', ...repoArgs(repo), '--state', 'open', '--label', stage, '--limit', '1000', '--json', 'number,labels'], init));
}

/**
 * The stage list at status:building, the one the full-suite hold
 * (workflow/lib/hold.js) and the snapshot (workflow/lib/snapshot.js) read.
 * @param {function} run runs `(argv, init)`, resolving `{ exitCode, stdout, stderr }`
 * @param {{repo?: string, cwd?: string}} [init] the repo it names ('' for the folder's), and the run's options
 * @returns {Promise<{text: string|null, why: string}>} gh's JSON text; null when gh could not answer, `why` its cause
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
