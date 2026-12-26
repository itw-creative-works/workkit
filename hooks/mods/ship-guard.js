/**
 * hooks/mods/ship-guard.js: safety:ship-guard. Holds a Claude session's `git
 * commit` and `git push` to the owner's word: a grant in the session's ship
 * pass (safety:owner-pass, owner-pass.js), or a commit whose `Fixes` lines
 * name only `agent:ok` issues; a merge commit is not judged. git's commit-msg
 * and pre-push hooks run it through the judge (workflow/githooks/judge.js,
 * docs/hooks.md § safety:ship-guard), and npm's script shell runs its deploy
 * verdict at each event of a deploy run (deployVerdict, workflow/deploy-event.js).
 */

import { closedIssues } from './commit-gate/checks.js';
import { absolutePath, heldPass, sha1Hex } from './markers.js';
import {
  AT_JOIN, DEPLOY_AT_TERMINAL, holds, linesOf, opening, opensLine,
} from './owner-pass.js';
import { agentOkUnread, allAgentOk } from './proof.js';
import { parseJson } from './settings.js';
import { UNPARSED, deployName, unparsedRoot } from './stages.js';

// --- what an act would move ---

// A file of the repo's git folder, a linked worktree's own where it has one.
async function gitFile(g, root, name) {
  const { stdout } = await g.run(['git', 'rev-parse', '--git-path', name], { cwd: root });
  const file = stdout.trim();
  return absolutePath(file) ? file : `${root}/${file}`;
}

// What git hands a hook, and HEAD's log holds, for a branch with no commit.
const NO_COMMIT = '0'.repeat(40);

/**
 * What a commit in the repo at `root` would move: the commit HEAD is at, NO_COMMIT for a branch with none yet, with how
 * many commits HEAD's log says were made on it, so the two differ once a commit landed, even where HEAD came back to it
 * (a reset, a new branch). Null for a HEAD that keeps no log (`core.logAllRefUpdates` false, no `logs/HEAD`): with
 * nothing to tell a landed commit from one that did not land, none is a retry, the safe side (opening in owner-pass.js).
 * @param {{run: function, read: function}} g the judge's facts (facts.js bashFacts)
 * @param {string} root the repo root
 * @returns {Promise<string|null>}
 */
export async function commitAt(g, root) {
  const head = (await g.run(['git', 'rev-parse', '-q', '--verify', 'HEAD'], { cwd: root })).stdout.trim() || NO_COMMIT;
  const log = await g.read(await gitFile(g, root, 'logs/HEAD'));
  if (log === null) return null;
  const made = linesOf(log).filter((line) => line.startsWith(`${head} `) && /\tcommit\b/.test(line)).length;
  return made === 0 ? head : `${head}:${made}`;
}

/**
 * What a push would move: the remote, as its address's digest, since an address may hold a password, then each remote ref
 * with the commit it is at there, as pre-push hands them. The remote's state alone, so every push reads alike, a tag and
 * one to a bare address included: a push that landed and whose remote ref was put back reads as one that did not land.
 * @param {{url: string, refs: Array<{ref: string, sha: string}>}} push pre-push's address and each remote ref of its
 *   lines with the remote's commit
 * @returns {Promise<string|null>} null for a push with no ref
 */
export async function pushAt({ url, refs }) {
  if (refs.length === 0) return null;
  return [await sha1Hex(url), ...refs.map(({ ref, sha }) => `${ref}:${sha}`)].join(AT_JOIN);
}

// --- the verdict ---

/**
 * The guard's verdict on one commit or push, over what opens it in the ship pass (opening in owner-pass.js). Null, using
 * nothing up: no pass, a run the pass holds a record of. `{ take: true }` through, on its own word or the same one again, not
 * landed; `ship` beside it on a wider word, `grant` for a commit on `agent:ok`.
 * @param {{kind: 'commit'|'push', held: string|null, root: string, agentOk: boolean, runs?: string[], at?: string|null, script?: string|symbol|null}} call
 *   `held` the ship pass's text, null for no file or no session id; `agentOk` whether every `Fixes` issue (one at least)
 *   carries `agent:ok`; `runs` the runs the call stands in (WORKKIT_RUN); `at` what the act would move, its repo's digest
 *   first; `script` the repo's deploy script (deployName), which the deny names while `deploy` is held, null for none,
 *   which names no deploy, UNPARSED for a root package.json that does not parse, which the deny says
 * @returns {{deny: string}|{take: true, ship?: true, grant?: true}|null}
 */
export function shipGuardVerdict({
  kind, held, root, agentOk, runs = [], at = null, script = null,
}) {
  const opens = opening(held, kind, { runs, at, root });
  if (held === null || opens?.by === 'run') return null;
  if (opens !== null) return { take: true, ...(opens.by === 'word' && opens.word !== kind && { ship: true }) };
  if (kind === 'commit' && agentOk) return { take: true, grant: true };
  const okLine = kind === 'commit' ? ' A commit whose Fixes lines name only agent:ok issues goes through too.' : '';
  const told = holds(held, 'deploy') && script !== null ? `${deployLine(kind, script, root)}\n` : '';
  return { deny: `ship-guard: BLOCKED this ${kind}: the owner has not asked for it.${okLine}\n${told}${opensLine(kind)}` };
}

// What a commit or a push refused while `deploy` is held says before what opens it, in a repo with a deploy script: its
// own deploy command, or that its root package.json does not parse (UNPARSED), so no deploy can run.
const deployLine = (kind, script, root) => (script === UNPARSED
  ? `He did ask for the deploy, but ${unparsedRoot(root)}, so no deploy can run until it does.`
  : `He did ask for the deploy, whose commits and pushes go through inside a deploy run alone. If this ${kind} is the deploy's, do not ask him again: run the deploy as \`npm run ${script}\`. Any other ${kind} needs its own word.`);

/**
 * The guard's verdict on an event of a deploy run, before its script runs (npm's script shell, workflow/deploy-event.js):
 * null where the ship pass opens the deploy for it in its repo (opening); else the deny. No pass opens nothing.
 * @param {{held: string|null, runs: string[], root: string, isSession?: boolean}} event `held` the ship pass's text, null for
 *   no file or no session id; `runs` the runs the event stands in, its own last; `root` the repo root; `isSession` whether
 *   the session has an id, so his word in chat can open one, else the deny sends him to his terminal (DEPLOY_AT_TERMINAL)
 * @returns {{deny: string}|null}
 */
export function deployVerdict({
  held, runs, root, isSession = true,
}) {
  if (opening(held, 'deploy', { runs, root }) !== null) return null;
  return { deny: `ship-guard: BLOCKED this deploy: the owner has not asked for it.\n${isSession ? opensLine('deploy') : DEPLOY_AT_TERMINAL}` };
}

// Whether the message's Fixes lines name at least one issue, each carrying
// agent:ok (allAgentOk), and a line for each issue gh could not answer for.
async function agentOkOf(message, issueViews) {
  const fixes = closedIssues(message);
  const read = await issueViews(fixes);
  const views = fixes.map((n) => read.get(n));
  return {
    ok: allAgentOk(views.map((view) => (view.text === null ? null : parseJson(view.text)))),
    unread: fixes.flatMap((n, i) => (views[i].text === null ? [`ship-guard: ${agentOkUnread(n, views[i].why)}.`] : [])),
  };
}

// Whether a merge is in progress in the repo at `root`: git itself resolves
// MERGE_HEAD in the worktree's own git folder, a linked worktree's included.
async function merging(run, root) {
  const r = await run(['git', 'rev-parse', '-q', '--verify', 'MERGE_HEAD'], { cwd: root });
  return r.exitCode === 0;
}

/**
 * The guard's verdict for the hook's session: its ship pass (heldPass, none read without a session id), a cloud session
 * (CLAUDE_CODE_REMOTE true) not judged, the repo's deploy script read while `deploy` is held. What the act would move and
 * its runs are read only where a pass is held, and handed on with a verdict that lets the call through, as takeFor's own
 * values (`take`). A commit no wider word covers passes using nothing up while a merge is in progress; one it would deny
 * has its `Fixes` issues asked about `agent:ok`, one gh cannot answer for keeping the deny.
 * @param {{env: object, read: function, run: function}} g the judge's facts (facts.js bashFacts)
 * @param {{kind: 'commit'|'push', root: string, runsIn: function(): string[], at?: function(): Promise<string|null>, message?: string, issueViews?: function}} call
 *   `root` the repo root the judge resolved; `runsIn` the runs git's hook stands in, its own last; `at` the read of what the
 *   act would move (commitAt, pushAt); `message` and `issueViews(numbers)` (commitFacts in commit-gate.js) for a commit
 * @returns {Promise<{deny: string}|{take: object, ship?: true, grant?: true}|null>}
 */
export async function shipGuardOf(g, {
  kind, root, runsIn, at: atOf = async () => null, message = '', issueViews,
}) {
  const held = await heldPass('ship', g);
  if (g.env.CLAUDE_CODE_REMOTE === 'true' || held === null) return null;
  const at = [await sha1Hex(root), await atOf()].filter((part) => part !== null).join(AT_JOIN);
  const runs = runsIn();
  const script = holds(held, 'deploy') ? deployName(await g.read(`${root}/package.json`)) : null;
  const call = {
    kind, held, root, agentOk: false, runs, at, script,
  };
  const through = (verdict) => (verdict === null || verdict.deny ? verdict : {
    ...verdict,
    take: {
      act: kind, call: kind, root, at, run: runs.at(-1), runs: runs.slice(0, -1),
    },
  });
  const verdict = shipGuardVerdict(call);
  if (verdict === null || verdict.ship || kind !== 'commit') return through(verdict);
  if (await merging(g.run, root)) return null;
  if (!verdict.deny) return through(verdict);
  const { ok, unread } = await agentOkOf(message, issueViews);
  // Each issue gh could not answer for first, as the ship's preflight says it, so the refusal still ends with what opens it.
  if (unread.length > 0) return { deny: [...unread, verdict.deny].join('\n') };
  return through(shipGuardVerdict({ ...call, agentOk: ok }));
}
