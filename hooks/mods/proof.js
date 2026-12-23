/**
 * hooks/mods/proof.js: the issue view's two answers (the proof and the stage),
 * an issue's label test, the `agent:ok` read, the stage lists' read, and the `Proof:` line pattern. Plain functions
 * over gh's JSON text; the gh calls are gh.js's.
 */

import { parseJson } from './settings.js';

/**
 * The line that proves an item was built: any LINE opening with `Proof:`,
 * leading whitespace tolerated and nothing else (workflow/ship/items.js reads
 * it too). Its homes change together: this, PROOF_LINE in tower/api/server/validate.js
 * and libs/tower/github/writes.js (docs/hooks.md § safety:proof-guard).
 */
export const PROOF_RE = /(^|\n)[ \t]*Proof:/;

const listOf = (value) => (Array.isArray(value) ? value : value && typeof value === 'object' ? Object.values(value) : []);

/**
 * Whether gh's `--json comments` view carries a comment line opening `Proof:`.
 * @param {string} view gh's answer
 * @returns {boolean|null} null when the view cannot be read
 */
export function viewHasProof(view) {
  const issue = parseJson(view);
  if (!issue || typeof issue !== 'object') return null;
  const bodies = listOf(issue.comments).map((comment) => comment?.body ?? '');
  if (bodies.some((body) => typeof body !== 'string')) return null;
  return bodies.some((body) => PROOF_RE.test(body));
}

/**
 * The stage of gh's view read with `url`, `state` and `labels` (issueStage).
 * @param {string} view gh's answer
 * @returns {string|null} null when the view cannot be read
 */
export const viewStage = (view) => issueStage(parseJson(view));

/**
 * The stage of an issue read with `url`, `state` and `labels`: `pull` for a
 * pull request, which gh answers by number too but is no work item; `closed`
 * for anything not OPEN; else its status: label, else `none`.
 * @param {*} issue the issue as gh's JSON answers it, parsed
 * @returns {string|null} null when it is no object
 */
export function issueStage(issue) {
  if (!issue || typeof issue !== 'object') return null;
  if (/\/pull\/[0-9]+$/.test(String(issue.url ?? ''))) return 'pull';
  if (issue.state !== 'OPEN') return 'closed';
  const label = listOf(issue.labels).map((l) => l?.name ?? '').find((name) => String(name).startsWith('status:'));
  return label ?? 'none';
}

/**
 * The owner's pass, the one home of the rule the commit gate and the release
 * share: an issue at a viewStage stage is passed when closed, or open at
 * `status:complete`; else the line saying why not. A pull request, no work item, needs no pass.
 * @param {string} n the issue's number
 * @param {string} stage viewStage's answer
 * @returns {string|null} null when the owner passed it, or it is a pull request
 */
export function unpassedOf(n, stage) {
  if (stage === 'pull' || stage === 'closed' || stage === 'status:complete') return null;
  return stage === 'none' ? `#${n} has no status label` : `#${n} is at ${stage}`;
}

/**
 * Whether an issue gh answered carries a label of this name; an issue that is
 * no object, or holds no labels, does not.
 * @param {*} issue one issue of gh's parsed `--json labels` answer
 * @param {string} name the label (`agent:ok`)
 * @returns {boolean}
 */
export const hasLabel = (issue, name) => listOf(issue?.labels).some((l) => l?.name === name);

/**
 * Whether `agent:ok`, the owner's `ship` word given in advance, covers a commit: every issue the `Fixes` lines name,
 * one at least, read and carrying it. The one reader the ship guard and the ship's preflight share.
 * @param {Array<object|null>} issues each issue as gh answered it, parsed; null for one gh could not read
 * @returns {boolean}
 */
export const allAgentOk = (issues) => issues.length > 0 && issues.every((issue) => issue !== null && hasLabel(issue, 'agent:ok'));

/**
 * The one wording of an issue whose `agent:ok` label could not be read.
 * @param {string|number} n the issue's number
 * @param {string} why the read's cause
 * @returns {string}
 */
export const agentOkUnread = (n, why) => `could not read issue #${n} (${why}), so its agent:ok label could not be checked`;

/**
 * The open issues at a status: label, from gh's `issue list --json number,labels[,body]` answer (stageListArgv in
 * gh.js), each `{ number, body }`. Never agent:claimed: an agent:ok item keeps that claim through the park, so it would
 * hold the ship's own run.
 * @param {string|null} list gh's answer
 * @param {string} stage the status: label (`status:building`)
 * @returns {Array<{number: number, body: string}>|null} null when the list cannot be read
 */
export function stageIssues(list, stage) {
  const issues = parseJson(list);
  if (!Array.isArray(issues)) return null;
  return issues
    .filter((issue) => hasLabel(issue, stage))
    .map((issue) => ({ number: issue.number, body: issue.body }));
}

/**
 * The numbers of the open issues at a status: label (stageIssues).
 * @param {string|null} list gh's answer
 * @param {string} stage the status: label (`status:qa`)
 * @returns {number[]|null} null when the list cannot be read
 */
export const issuesAt = (list, stage) => stageIssues(list, stage)?.map(({ number }) => number) ?? null;
