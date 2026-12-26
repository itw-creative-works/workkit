/**
 * hooks/mods/spec-guard.js: safety:spec-guard, the mechanical half of the issue
 * format (docs/project-state.md § Issue anatomy). Blocks the filing of an issue
 * that is not in it, the edit that would leave one out of it, and the flip that
 * starts work on one that is not; which headings are due, and when, is the
 * definition's alone, and whether a new text may land is rewriteRefusal's. The
 * gh shim's gate runs it, and an edit or a flip of an issue it cannot read goes
 * ahead, out loud (workflow/identity/gate.js, docs/hooks.md § safety:spec-guard).
 */

import { GH_UNPARSED, denyAfter, ghSkipped, issueViews } from './gh.js';
import { writesIssueText } from './graphql.js';
import { labelsMoved, statusWords } from './proof.js';
import { isPlain, parseJson } from './settings.js';
import {
  dueAtFiling, dueAtMove, filingForm, misses, titleMisses,
} from '../../tower/app/targets/web/src/assets/js/libs/tower/github/issue-format.js';
import { rewriteRefusal } from '../../workflow/issue/rewrite.js';

const ANATOMY = 'docs/project-state.md § Issue anatomy';

const skipped = ghSkipped('spec-guard', 'spec gate');

// The stage a step's flip is asked for, null for none: one started status it takes off asks nothing, whatever else it does,
// and a status the issue carries, named again, is no flip. `held` is the labels its issue carries, once read (labelsMoved).
// Asked before the read, a step may seem to flip where it does not, never the other way.
function dueOf(step, held = []) {
  if (step.sub !== 'edit') return null;
  const { add, remove } = labelsMoved(step, held);
  const from = statusWords(remove);
  const stages = statusWords(add.filter((label) => !held.includes(label))).map((to) => {
    const asked = (from.length > 0 ? from : [null]).map((left) => dueAtMove(left, to));
    return asked.includes(null) ? null : asked[0];
  });
  return stages.find((stage) => stage !== null) ?? null;
}

// Why an issue may not be filed, null when it may: its misses, then the form to fill in, but for a title alone.
function filingRefusal(filing) {
  const stage = dueAtFiling(statusWords(filing.labels)[0]);
  const missed = misses(filing, stage);
  if (missed.length === 0) return null;
  const line = `spec-guard: BLOCKED this issue create: ${missed.join('; ')}. Write it in the issue format (${ANATOMY}), then file it.`;
  return missed.length === titleMisses(filing.title).length ? line : `${line}\n\n${filingForm(stage)}`;
}

// Whether a step edits its issue's title or body too, which no flip may: the read would judge the old text.
const editsText = ({ title, body }) => Boolean(title || body);
const mixedRefusal = ({ number, body }) => `spec-guard: BLOCKED this flip: #${number} edits its ${body ? 'body' : 'title'} and flips in one command, so the read would judge the old text. Make that edit in its own command, then flip.`;

// Why an issue may not take a flip asked for a stage, null when it may.
function flipRefusal(issue, stage) {
  const missed = misses(issue, stage);
  return missed.length === 0 ? null : `spec-guard: BLOCKED this flip: #${issue.number} is not in the issue format: ${missed.join('; ')}. Rewrite it first (${ANATOMY}, the rewrite), then flip.`;
}

// Why a call may not change an issue's title or body (rewriteRefusal), null when it may.
function editRefusal(issue, edit, repo) {
  const why = rewriteRefusal(issue, edit);
  if (why === null) return null;
  if (edit.body === undefined) return `spec-guard: BLOCKED this edit of #${issue.number}: ${why}.`;
  return `spec-guard: BLOCKED this edit: ${why}. Rewrite the issue from the text on GitHub (${ANATOMY}, the rewrite) and land it with workkit issue edit ${repo} ${issue.number} --title <title> --body --read-at <time>, the body on stdin, <time> the updatedAt it had when you read it.`;
}

// The first refusal among some steps' issues, each read from GitHub in one read: `refusalOf(issue, step)`'s line or null.
// One gh could not read goes ahead on a notice, and a block carries the notices before it.
async function judged(steps, repo, facts, refusalOf) {
  const notes = [];
  const views = await facts.issueViews(steps.map(({ number }) => number), repo);
  for (const step of steps) {
    const { text: view, why } = views.get(step.number);
    const issue = view === null ? null : parseJson(view);
    if (!isPlain(issue)) {
      notes.push(skipped(step.number, view === null ? why : GH_UNPARSED));
      continue;
    }
    const refusal = refusalOf({ ...issue, number: step.number }, step);
    if (refusal !== null) return denyAfter(notes)(refusal);
  }
  return notes.length > 0 ? { context: notes.join('\n') } : null;
}

/**
 * spec-guard's verdict on one gh call: a block for an issue filed out of the format, for a new title or body its issue
 * may not take (editRefusal), for a flip to a status that asks for the format on an issue out of it, and for such a
 * flip that also edits the title or the body; one notice line per issue it could not read; else null.
 * @param {{steps: Array<{sub: string, number: string|null, add: string[], remove: string[], replaces?: boolean, title?: *, body?: *}>, filing?: {title: string, body: string, labels: string[]}|null, edit?: {title?: string, body?: string}|null, repo: string, facts: {issueViews: function}}} call
 *   one step per issue (`replaces` true when `add` is the whole list the issue is left with, `title`, `body` set when the
 *   same call edits them), the issue the call files, the title and the body it gives each issue it edits (each null or
 *   absent for none), the repo it acts on ('' for the folder's), and `issueViews(numbers, repo)` async, gh's
 *   `--json title,body,labels,url` view of each issue in one issues read, a Map of issueViews' `{ text, why }`
 * @returns {Promise<{deny: string}|{context: string}|null>}
 */
export async function specVerdict({ steps, filing, edit, repo, facts }) {
  const refusal = filing ? filingRefusal(filing) : null;
  if (refusal !== null) return { deny: refusal };
  const edits = steps.filter(({ sub }) => sub === 'edit');
  const flips = edits.filter((step) => dueOf(step) !== null);
  // A whole list waits for the read, which alone says whether it flips.
  const mixed = flips.find((step) => editsText(step) && !step.replaces);
  if (mixed) return { deny: mixedRefusal(mixed) };
  return judged(edit ? edits : flips, repo, facts, (issue, step) => {
    const stage = dueOf(step, issue.labels.map(({ name }) => name));
    if (stage !== null) return editsText(step) ? mixedRefusal(step) : flipRefusal(issue, stage);
    return edit ? editRefusal(issue, edit, repo) : null;
  });
}

/**
 * The verdict on a `gh api graphql` call: a block for one that files an issue or edits one (writesIssueText), whose
 * text may sit in a variable of any name, else null.
 * @param {string[]} documents the call's query documents
 * @returns {{deny: string}|null}
 */
export const graphqlVerdict = (documents) => (documents.some(writesIssueText)
  ? { deny: 'spec-guard: BLOCKED this gh api graphql: it files or edits an issue, and its text is not read there. Use gh issue create or gh issue edit.' }
  : null);

/**
 * The facts specVerdict reads, over the call's: gh asked from the call's folder.
 * @param {{cwd: string, run: function}} facts the call's facts (facts.js bashFacts)
 * @returns {{issueViews: function}}
 */
export const specFacts = ({ cwd, run }) => ({
  issueViews: (numbers, repo) => issueViews(run, numbers, 'title,body,labels,url', { repo, cwd }),
});
