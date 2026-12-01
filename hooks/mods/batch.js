/**
 * hooks/mods/batch.js: the batch plan's rules, pure: the plan file's place and
 * text, the current batch (the first not parked), its `[Batch N/M]` line and the next, the
 * journal's events and the plan after them, the plan after a catch-up from GitHub,
 * the issues `workkit batch add` admits, and the prompt's line and the stop's block.
 */

import { onIssue } from './markers.js';

// The labels that take an issue out of the plan.
const LEAVING = ['status:inbox', 'status:backlog', 'status:blocked'];
// The labels that, with a close, park an issue.
const PARKING = ['status:qa', 'status:complete'];
// The labels that take a batch's park mark off.
const WORKING = ['status:specced', 'status:building'];
// The status labels an issue is ready at, so `workkit batch add` takes it.
const READY = [...WORKING, ...PARKING];

/**
 * The plan file of a repo root.
 * @param {string} root the repo root
 * @returns {string}
 */
export const planPath = (root) => `${root}/.workkit/agents/batch.json`;

// A new plan with only the fields it defines: a batch's name, parked and issues, an issue's repo and
// number; so a rule changes nothing it was given.
const shaped = (plan) => ({
  batches: plan.batches.map((batch) => ({
    name: batch.name, parked: batch.parked === true, issues: batch.issues.map((issue) => ({ repo: issue.repo, number: Number(issue.number) })),
  })),
});

/**
 * A plan file's text read as a plan, with only the fields a plan defines; an
 * absent or blank file is the empty plan, and a batch with no `parked` is not parked.
 * @param {string|null|undefined} text the file's text, null or undefined when there is none
 * @returns {{batches: Array<{name: string, parked: boolean, issues: Array<{repo: string, number: number}>}>}}
 * @throws {Error} a text that is not JSON or holds no `batches` list: only the kit's own Node writes the
 *   file, `workkit batch` and the program the workflow:batch hook runs
 */
export function planOf(text) {
  if ((text ?? '').trim() === '') return { batches: [] };
  const plan = JSON.parse(text);
  if (!Array.isArray(plan?.batches)) throw new Error('the batch plan holds no batches list');
  return shaped(plan);
}

/**
 * A plan as the file holds it.
 * @param {{batches: object[]}} plan
 * @returns {string}
 */
export const planText = (plan) => `${JSON.stringify(plan, null, 2)}\n`;

/**
 * An issue as every printed line names it: the repo's name, `#`, the number.
 * @param {{repo: string, number: number}} issue
 * @returns {string} `<name>#<number>`
 */
export const shortForm = ({ repo, number }) => `${repo.split('/').pop()}#${number}`;

// Whether two issues are one: the same repo in any letter case, the same number.
const sameIssue = (a, b) => a.repo.toLowerCase() === b.repo.toLowerCase() && Number(a.number) === Number(b.number);

/**
 * The index of the batch holding an issue, or -1 when the plan does not list it.
 * @param {{batches: object[]}} plan
 * @param {{repo: string, number: number}} issue
 * @returns {number}
 */
export const batchIndexOf = (plan, issue) => plan.batches.findIndex((batch) => batch.issues.some((held) => sameIssue(held, issue)));

// gh's `{ name }` labels by name.
const labelNames = (labels) => (labels ?? []).map((label) => label.name);

// The first status label among them, or null.
const statusOf = (labels) => labelNames(labels).find((name) => name.startsWith('status:')) ?? null;

// Whether gh's state names a closed issue.
const isClosed = (state) => String(state).toUpperCase() === 'CLOSED';

/**
 * The index of the current batch, the first not parked, or -1.
 * @param {{batches: object[]}} plan
 * @returns {number}
 */
export const currentIndex = (plan) => plan.batches.findIndex((batch) => !batch.parked);

/**
 * The index of the next batch, the first behind the current one not parked,
 * or -1, also with no current batch.
 * @param {{batches: object[]}} plan
 * @returns {number}
 */
export function nextIndex(plan) {
  const at = currentIndex(plan);
  if (at === -1) return -1;
  const behind = plan.batches.slice(at + 1).findIndex((batch) => !batch.parked);
  return behind === -1 ? -1 : at + 1 + behind;
}

// The `[Batch N/M]` line of the batch at an index.
const lineAt = (plan, at) => `[Batch ${at + 1}/${plan.batches.length}]`;

/**
 * The plan's line, `[Batch N/M]`, or null with no current batch.
 * @param {{batches: object[]}} plan
 * @returns {string|null}
 */
export function batchLine(plan) {
  const at = currentIndex(plan);
  return at === -1 ? null : lineAt(plan, at);
}

/**
 * A batch's issues by short form, comma-joined.
 * @param {{issues: object[]}} batch
 * @returns {string}
 */
export const issuesText = (batch) => batch.issues.map(shortForm).join(', ');

// The batch at an index as the prompt's line names it: its line, name and issues.
const batchText = (plan, at) => `${lineAt(plan, at)} ${plan.batches[at].name}: ${issuesText(plan.batches[at])}`;

/**
 * The context line a prompt gets, or null with no current batch: the batch in
 * hand and its issues, the plan as the order of the issue work (this batch
 * first, then the next or that this is the last), then where to put the line.
 * @param {{batches: object[]}} plan
 * @returns {string|null}
 */
export function contextLine(plan) {
  const line = batchLine(plan);
  if (line === null) return null;
  const next = nextIndex(plan);
  const after = next === -1 ? 'it is the last of the plan' : `then ${batchText(plan, next)}`;
  return `workkit batch: ${batchText(plan, currentIndex(plan))}. The plan is the order of your issue work: this batch first, its issues built in parallel groups and parked together; ${after}. Put ${line} on its own line at the top of your reply, under the stamp line when your output style opens with one.`;
}

/**
 * The stop check: the block for a final reply that does not hold the plan's
 * line, or null when it holds it, there is no current batch, or the stop was
 * already continued.
 * @param {{batches: object[]}} plan
 * @param {string} message the final reply's text
 * @param {boolean} active the event's `stop_hook_active`
 * @returns {string|null}
 */
export function stopBlock(plan, message, active) {
  const line = batchLine(plan);
  if (active || line === null || String(message ?? '').includes(line)) return null;
  return `workflow:batch: this reply does not hold the batch line. Send it again with ${line} on its own line at the top, under the stamp line when there is one.`;
}

// The plan with an issue taken out, and its batch with it when that leaves it empty.
const without = (plan, issue) => {
  const next = shaped(plan);
  const b = batchIndexOf(next, issue);
  if (b === -1) return next;
  const batch = next.batches[b];
  batch.issues = batch.issues.filter((held) => !sameIssue(held, issue));
  if (batch.issues.length === 0) next.batches.splice(b, 1);
  return next;
};

/**
 * The plan after one event: a claim of an issue no batch lists is a new last
 * batch named by its short form, a leave takes the issue out (an emptied batch
 * with it); every other event changes nothing.
 * @param {{batches: object[]}} plan
 * @param {{repo: string, number: number, kind: 'claim'|'leave'|'park'}} event
 * @returns {{batches: object[]}} a new plan
 */
export function planAfter(plan, event) {
  if (event.kind === 'leave') return without(plan, event);
  const next = shaped(plan);
  if (event.kind === 'claim' && batchIndexOf(next, event) === -1) {
    const issue = { repo: event.repo, number: Number(event.number) };
    next.batches.push({ name: shortForm(issue), parked: false, issues: [issue] });
  }
  return next;
}

// Whether a claim no plan lists is placed: only by the chain of the session that made the gh call.
const placesClaim = (event, session) => event.kind === 'claim' && Boolean(event.session) && event.session === session;

/**
 * Several plans after a call's events, in order: each event moves every plan
 * that lists its issue; a claim no plan lists goes to the first plan only when
 * the event's session is set and is <session>.
 * @param {Array<{batches: object[]}>} plans the session's own plan first, then the roster repos'
 * @param {Array<{repo: string, number: number, kind: string, session: string|null}>} events journalEvents's
 * @param {string|null} session the session whose chain read the events
 * @returns {Array<{batches: object[]}>} the new plans, in the same order
 */
export function plansAfter(plans, events, session) {
  return events.reduce((at, event) => {
    const listing = at.map((_, i) => i).filter((i) => batchIndexOf(at[i], event) !== -1);
    const moved = listing.length > 0 || !placesClaim(event, session) ? listing : [0];
    return at.map((plan, i) => (moved.includes(i) ? planAfter(plan, event) : plan));
  }, plans);
}

// The event a status label added names, or null.
const labelEvent = (label) => {
  if (label === 'status:building') return 'claim';
  if (LEAVING.includes(label)) return 'leave';
  if (PARKING.includes(label)) return 'park';
  return null;
};

// A journal line's event kind: a close parks, an edit names its first status label's; null for any other line.
const lineEvent = (line) => {
  if (line.sub === 'close') return 'park';
  if (line.sub !== 'edit') return null;
  const label = line.add.find((name) => name.startsWith('status:'));
  return label ? labelEvent(label) : null;
};

/**
 * The events of a Bash call's gh journal lines (journalLines in markers.js), in
 * their order, one per issue a line names, each with the session that ran gh
 * (null for none); a line naming no repo is none.
 * @param {object[]} lines
 * @returns {Array<{repo: string, number: number, kind: 'claim'|'leave'|'park', session: string|null}>}
 */
export function journalEvents(lines) {
  return lines.flatMap((line) => {
    const kind = onIssue(line) && line.repo ? lineEvent(line) : null;
    return kind ? line.numbers.map((number) => ({
      repo: line.repo, number: Number(number), kind, session: line.session || null,
    })) : [];
  });
}

// GitHub's answer for an issue among <seen>, or undefined when it could not be read.
const answerOf = (seen, issue) => seen.find((answer) => sameIssue(answer, issue));

// Whether an answer takes its issue out: open, at a leaving label or none.
const leaves = ({ state, labels }) => {
  const label = statusOf(labels);
  return !isClosed(state) && (label === null || LEAVING.includes(label));
};

// Whether an answer parks its issue: closed, or at `status:qa` or `status:complete`.
const parks = ({ state, labels }) => isClosed(state) || PARKING.includes(statusOf(labels));

// Whether an answer takes its batch's park mark off: open, at `status:specced` or `status:building`.
const works = ({ state, labels }) => !isClosed(state) && WORKING.includes(statusOf(labels));

// A batch's park mark from the answers: parked when every issue was seen parked, not parked
// when one was seen working, else the mark it had.
const parkedBy = (batch, seen) => {
  const answers = batch.issues.map((issue) => answerOf(seen, issue));
  if (answers.every((answer) => answer !== undefined && parks(answer))) return true;
  if (answers.some((answer) => answer !== undefined && works(answer))) return false;
  return batch.parked;
};

/**
 * The plan brought up to GitHub's answers: an issue seen open at a leaving
 * label or none leaves (an emptied batch with it); a batch whose every issue
 * was seen parked is parked, one with an issue seen at `status:specced` or
 * `status:building` is not, and any other keeps its mark; a plan whose every
 * issue was seen closed is empty. An issue with no answer stays as it is.
 * @param {{batches: object[]}} plan
 * @param {Array<{repo: string, number: number, state: string, labels: Array<{name: string}>}>} seen
 * @returns {{batches: object[]}} a new plan
 */
export function planCaughtUp(plan, seen) {
  const kept = seen.filter(leaves).reduce(without, shaped(plan));
  const issues = kept.batches.flatMap((batch) => batch.issues);
  if (issues.length > 0 && issues.every((issue) => isClosed(answerOf(seen, issue)?.state))) return { batches: [] };
  for (const batch of kept.batches) batch.parked = parkedBy(batch, seen);
  return kept;
}

/**
 * The stage GitHub answered for an issue, as `workkit batch show` prints it:
 * `closed`, else its status label without `status:`; `?` for an issue not read
 * or with no status label.
 * @param {{repo: string, number: number}} issue
 * @param {Array<{repo: string, number: number, state: string, labels: Array<{name: string}>}>} seen
 * @returns {string}
 */
export function seenStage(issue, seen) {
  const answer = answerOf(seen, issue);
  if (answer === undefined) return '?';
  if (isClosed(answer.state)) return 'closed';
  return statusOf(answer.labels)?.slice('status:'.length) ?? '?';
}

// Why `add` refuses an issue, or null: one the plan or the call already holds, closed, or not ready.
const refusalOf = (plan, issue, before) => {
  const held = batchIndexOf(plan, issue);
  if (held !== -1) return `batch ${held + 1} holds it already`;
  if (before.some((named) => sameIssue(named, issue))) return 'it is named twice';
  if (isClosed(issue.state)) return 'it is closed';
  const label = statusOf(issue.labels);
  if (label === null) return 'it has no status label';
  if (!READY.includes(label)) return `it is at ${label}`;
  return null;
};

/**
 * The refusal of batch n when the plan does not hold it, or null: the one
 * range check of a batch number (`add --batch`).
 * @param {{batches: object[]}} plan
 * @param {number} n the batch, from 1
 * @returns {string|null}
 */
export function batchRefusal(plan, n) {
  return Number.isInteger(n) && n >= 1 && n <= plan.batches.length ? null : `there is no batch ${n}; the plan holds ${plan.batches.length}`;
}

// Why the target itself is refused, or null: a batch the plan does not hold, a name for one it does, or a parked one.
const targetRefusal = (plan, { batch, name }) => {
  if (batch === undefined || batch === null) return null;
  const range = batchRefusal(plan, batch);
  if (range) return range;
  if (name) return `--name names a new batch; batch ${batch} keeps its own`;
  return plan.batches[batch - 1].parked ? `batch ${batch} is parked` : null;
};

/**
 * The plan with the issues added, in a new last batch or in batch `target.batch`,
 * or the list of refusals when any issue or the target is refused, so nothing
 * of the call is added.
 * @param {{batches: object[]}} plan
 * @param {Array<{repo: string, number: number, state: string, labels: Array<{name: string}>}>} issues GitHub's answers
 * @param {{batch?: number, name?: string}} [target] batch n (from 1), or a new batch's name
 * @returns {{batches: object[]}|Array<{repo?: string, number?: number, reason: string}>}
 */
export function admit(plan, issues, target = {}) {
  const refusals = [];
  const aimed = targetRefusal(plan, target);
  if (aimed) refusals.push({ reason: aimed });
  issues.forEach((issue, i) => {
    const reason = refusalOf(plan, issue, issues.slice(0, i));
    if (reason) refusals.push({ repo: issue.repo, number: Number(issue.number), reason });
  });
  if (refusals.length > 0) return refusals;
  const next = shaped(plan);
  const entries = issues.map((issue) => ({ repo: issue.repo, number: Number(issue.number) }));
  if (target.batch) next.batches[target.batch - 1].issues.push(...entries);
  else next.batches.push({ name: target.name || shortForm(entries[0]), parked: false, issues: entries });
  return next;
}
