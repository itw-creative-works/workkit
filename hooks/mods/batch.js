/**
 * hooks/mods/batch.js: the batch plan's rules, pure: the plan file's place and
 * text, each batch's status, the batch in hand, its `[Batch N/M • <name> • <status>]` line and
 * the next, the journal's events and the plan after them, the plan after a catch-up
 * from GitHub, a claimed `agent:ok` issue moved apart from its waiting batch, a
 * shown batch's number once caught up, the issues `workkit batch add` admits and its refusal past a cap,
 * a batch's name and description and their word rule, the ids a write mints, the move, the go and its
 * refusal of a batch holding an issue not yet specced, and the prompt's line and the stop's note.
 */

import { onIssue } from './markers.js';
import { ghRepoIsHere } from './optin.js';
import { STATE_DIR } from './settings.js';
import { wordsOf } from './text.js';

// The labels that take an issue out of the plan.
const LEAVING = ['status:backlog', 'status:blocked'];
// The labels that, with a close, complete an issue.
const PARKING = ['status:qa', 'status:complete'];
// The labels that bring a complete batch back to building.
const WORKING = ['status:specced', 'status:building'];
// The status labels the plan holds an issue at, so `workkit batch add` takes it; the go refuses a
// waiting batch holding one at the first (unspecced), and a claim moves `agent:ok` work apart.
const READY = ['status:inbox', ...WORKING, ...PARKING];

/** A batch's statuses: waiting for the owner's go, building, complete. */
export const BATCH_STATUSES = ['waiting', 'building', 'complete'];

/**
 * The plan file of a repo root.
 * @param {string} root the repo root
 * @returns {string}
 */
export const planPath = (root) => `${root}/${STATE_DIR}/batch.json`;

/** The words a batch name holds, fewest and most. */
export const NAME_WORDS = { min: 3, max: 5 };

/** The words a batch description holds, fewest and most. */
export const DESCRIPTION_WORDS = { min: 5, max: 10 };

// Whether a value is a string holding a character: an `id` or a `description` the plan keeps.
const isText = (value) => typeof value === 'string' && value !== '';

// A new plan with only the fields it defines: a batch's id, name, description, status and issues, an
// issue's repo and number; a status outside BATCH_STATUSES is `waiting`, and an id or description that is
// no non-empty string is left out. So a rule changes nothing it was given.
const shaped = (plan) => ({
  batches: plan.batches.map((batch) => ({
    ...(isText(batch.id) ? { id: batch.id } : {}),
    name: batch.name,
    ...(isText(batch.description) ? { description: batch.description } : {}),
    status: BATCH_STATUSES.includes(batch.status) ? batch.status : 'waiting',
    issues: batch.issues.map((issue) => ({ repo: issue.repo, number: Number(issue.number) })),
  })),
});

/**
 * A plan file's text read as a plan, with only the fields a plan defines; an
 * absent or blank file is the empty plan, a batch with no valid `status` is `waiting`,
 * and a batch keeps an `id` and a `description` only when each is a non-empty string.
 * @param {string|null|undefined} text the file's text, null or undefined when there is none
 * @returns {{batches: Array<{id?: string, name: string, description?: string, status: 'waiting'|'building'|'complete', issues: Array<{repo: string, number: number}>}>}}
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
const sameIssue = (a, b) => ghRepoIsHere(a.repo, b.repo) && Number(a.number) === Number(b.number);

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

// The first batch from index <from> at `building`, else the first from there not complete, or -1.
const workFrom = (plan, from) => {
  const behind = plan.batches.slice(from);
  const building = behind.findIndex((batch) => batch.status === 'building');
  const at = building !== -1 ? building : behind.findIndex((batch) => batch.status !== 'complete');
  return at === -1 ? -1 : from + at;
};

/**
 * The index of the batch in hand: the first at `building`, else the first not
 * complete, or -1.
 * @param {{batches: object[]}} plan
 * @returns {number}
 */
export const currentIndex = (plan) => workFrom(plan, 0);

/**
 * The index of the batch the line names: the batch in hand (currentIndex), or
 * the last batch when every batch is complete; -1 for an empty plan.
 * @param {{batches: object[]}} plan
 * @returns {number}
 */
export function lineIndex(plan) {
  const at = currentIndex(plan);
  return at === -1 ? plan.batches.length - 1 : at;
}

/**
 * The index of the next batch: the first behind the batch in hand at
 * `building`, else the first behind it not complete; -1 with none, or with no batch in hand.
 * @param {{batches: object[]}} plan
 * @returns {number}
 */
export function nextIndex(plan) {
  const at = currentIndex(plan);
  return at === -1 ? -1 : workFrom(plan, at + 1);
}

// The `[Batch N/M • <name> • <status>]` line of the batch at an index.
const lineAt = (plan, at) => `[Batch ${at + 1}/${plan.batches.length} • ${plan.batches[at].name} • ${plan.batches[at].status}]`;

/**
 * The plan's line, `[Batch N/M • <name> • <status>]` of the batch at lineIndex, or null
 * only for an empty plan.
 * @param {{batches: object[]}} plan
 * @returns {string|null}
 */
export function batchLine(plan) {
  const at = lineIndex(plan);
  return at === -1 ? null : lineAt(plan, at);
}

/**
 * A batch's issues by short form, comma-joined.
 * @param {{issues: object[]}} batch
 * @returns {string}
 */
export const issuesText = (batch) => batch.issues.map(shortForm).join(', ');

// The batch at an index as the prompt's line names it: its line, its description when it has one, its issues.
const batchText = (plan, at) => {
  const { description } = plan.batches[at];
  return `${lineAt(plan, at)} ${description ? `${description}: ` : ''}${issuesText(plan.batches[at])}`;
};

// Whether a word count is outside a range.
const outside = (count, { min, max }) => count < min || count > max;

/**
 * The refusal lines of a batch's name and description, [] for none: a name
 * outside NAME_WORDS words or holding `]` or `•`, a description outside
 * DESCRIPTION_WORDS words; a field left undefined is judged only when <required>, as missing.
 * @param {{name?: string, description?: string}} fields
 * @param {boolean} required whether both fields must be given, as for a new batch
 * @returns {string[]} the name's lines first, then the description's
 */
export function namingRefusal({ name, description }, required) {
  const lines = [];
  if (name === undefined) {
    if (required) lines.push(`a new batch needs --name, ${NAME_WORDS.min} to ${NAME_WORDS.max} words saying what it is for`);
  } else {
    const count = wordsOf(name).length;
    if (outside(count, NAME_WORDS)) lines.push(`a batch name is ${NAME_WORDS.min} to ${NAME_WORDS.max} words; --name gave ${count}`);
    if (/[\]•]/.test(name)) lines.push('a batch name holds no ] or •; the batch line reads up to them');
  }
  if (description === undefined) {
    if (required) lines.push(`a new batch needs --description, ${DESCRIPTION_WORDS.min} to ${DESCRIPTION_WORDS.max} words saying what it does`);
  } else {
    const count = wordsOf(description).length;
    if (outside(count, DESCRIPTION_WORDS)) lines.push(`a batch description is ${DESCRIPTION_WORDS.min} to ${DESCRIPTION_WORDS.max} words; --description gave ${count}`);
  }
  return lines;
}

/**
 * The indices, in plan order, of the batches the prompt's line asks names for:
 * each at `building`, the batch in hand and the first at `waiting` behind it,
 * each one whose name and description namingRefusal refuses as for a new batch.
 * @param {{batches: object[]}} plan
 * @returns {number[]} [] with every batch complete
 */
export function namingDue(plan) {
  const hand = currentIndex(plan);
  if (hand === -1) return [];
  const waiting = plan.batches.findIndex((batch, i) => i > hand && batch.status === 'waiting');
  return plan.batches.flatMap((batch, i) => {
    const asked = batch.status === 'building' || i === hand || i === waiting;
    return asked && namingRefusal(batch, true).length > 0 ? [i] : [];
  });
}

// The sentence asking the manager to name batch n.
const namingAsk = (plan, at) => `Batch ${at + 1} ${plan.batches[at].name} needs a name of ${NAME_WORDS.min} to ${NAME_WORDS.max} words and a description of ${DESCRIPTION_WORDS.min} to ${DESCRIPTION_WORDS.max}: give them with workkit batch edit ${at + 1} --name <words> --description <words>.`;

// With every batch complete: the next step is the owner's to take, so it is suggested, never started.
const SUGGEST = "Unless the owner's message gives work, suggest the next step and start none of it: a ship of what is parked, then the next batch you propose from the open issues, inbox and specced alike, grouped by the work they share on the owner's word and specced inside it; never a batch only to write Specs.";

/**
 * The context line a prompt gets, or null only for an empty plan: the batch
 * the line names, its description and its issues, what its status asks (build
 * it, or wait for the owner's go), then the next batch or that none is left,
 * then one sentence per batch still to name (namingDue), then where to put
 * the line. With every batch complete, that it is and the suggestion in place
 * of the two, and no batch to name.
 * @param {{batches: object[]}} plan
 * @returns {string|null}
 */
export function contextLine(plan) {
  const at = lineIndex(plan);
  if (at === -1) return null;
  const put = `Put ${lineAt(plan, at)} on its own line at the top of your reply, under the stamp line when your output style opens with one.`;
  if (currentIndex(plan) === -1) return `workkit batch: ${batchText(plan, at)}. Every batch of the plan is complete. ${SUGGEST} ${put}`;
  const hand = plan.batches[at].status === 'building'
    ? 'It is the batch in hand: build its issues in parallel groups and park them together.'
    : `It waits for the owner's go (workkit batch go ${at + 1}): write the Spec of each of its issues still at status:inbox, then ask for the go; build none of it before then.`;
  const next = nextIndex(plan);
  const after = next === -1 ? 'No batch behind it is left.' : `Next: ${batchText(plan, next)}.`;
  const naming = namingDue(plan).map((due) => `${namingAsk(plan, due)} `).join('');
  return `workkit batch: ${batchText(plan, at)}. ${hand} ${after} ${naming}${put}`;
}

/**
 * The stop check: the note for a final reply that does not hold the plan's
 * line as read at the stop, or null when it holds it, the plan is empty, or
 * the stop was already continued.
 * @param {{batches: object[]}} plan
 * @param {string} message the final reply's text
 * @param {boolean} active the event's `stop_hook_active`
 * @returns {string|null}
 */
export function stopNote(plan, message, active) {
  const line = batchLine(plan);
  if (active || line === null || String(message ?? '').includes(line)) return null;
  return `workflow:batch: the reply did not hold ${line}, the plan's line at this stop.`;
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
 * batch at `building` named by its short form, a leave takes the issue out (an
 * emptied batch with it); every other event changes nothing.
 * @param {{batches: object[]}} plan
 * @param {{repo: string, number: number, kind: 'claim'|'leave'|'park'}} event
 * @returns {{batches: object[]}} a new plan
 */
export function planAfter(plan, event) {
  if (event.kind === 'leave') return without(plan, event);
  const next = shaped(plan);
  if (event.kind === 'claim' && batchIndexOf(next, event) === -1) {
    const issue = { repo: event.repo, number: Number(event.number) };
    next.batches.push({ name: shortForm(issue), status: 'building', issues: [issue] });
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

// The event a status label added names, or null: `status:inbox` and `status:specced` name none.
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

// Whether an answer completes its issue: closed, or at `status:qa` or `status:complete`.
const completes = ({ state, labels }) => isClosed(state) || PARKING.includes(statusOf(labels));

// Whether an answer is open at <labels>' status.
const openAt = ({ state, labels: held }, labels) => !isClosed(state) && labels.includes(statusOf(held));

// A batch's status from the answers: complete when every issue was read complete; building when one
// was read at `status:building`, or a complete batch had one read at `status:specced`; waiting when a
// complete batch had one read at `status:inbox`; else the status it had, so the owner's go is kept.
const statusBy = (batch, seen) => {
  const answers = batch.issues.map((issue) => answerOf(seen, issue));
  if (answers.every((answer) => answer !== undefined && completes(answer))) return 'complete';
  const read = answers.filter((answer) => answer !== undefined);
  if (read.some((answer) => openAt(answer, ['status:building']))) return 'building';
  if (batch.status === 'complete' && read.some((answer) => openAt(answer, WORKING))) return 'building';
  if (batch.status === 'complete' && read.some((answer) => openAt(answer, ['status:inbox']))) return 'waiting';
  return batch.status;
};

// Whether every issue of a batch was read closed.
const shipped = (batch, seen) => batch.issues.every((issue) => isClosed(answerOf(seen, issue)?.state));

// Whether an answer is open at `status:building` carrying `agent:ok`: a claim needing no go.
const claimedOk = (answer) => answer !== undefined && openAt(answer, ['status:building']) && labelNames(answer.labels).includes('agent:ok');

/**
 * The plan with each issue read open at `status:building` carrying `agent:ok`,
 * in a batch at `waiting` that holds another issue, moved out to a new last
 * batch of its own at `building` named by its short form, in the plan's order;
 * so the rest of the batch still waits for the owner's go.
 * @param {{batches: object[]}} plan
 * @param {object[]} seen GitHub's answers
 * @returns {{batches: object[]}} a new plan
 */
const agentOkApart = (plan, seen) => {
  const next = shaped(plan);
  for (const batch of next.batches.slice()) {
    for (const issue of batch.issues.slice()) {
      if (batch.status !== 'waiting' || batch.issues.length < 2 || !claimedOk(answerOf(seen, issue))) continue;
      batch.issues = batch.issues.filter((held) => held !== issue);
      next.batches.push({ name: shortForm(issue), status: 'building', issues: [issue] });
    }
  }
  return next;
};

/**
 * The plan brought up to GitHub's answers: an issue read open at
 * `status:backlog`, `status:blocked` or no status label leaves (an emptied
 * batch with it); each batch whose every issue was read closed is dropped, the batches behind it
 * moving up; then a claimed `agent:ok` issue moves apart from its waiting batch (agentOkApart);
 * then each batch's status is set from the answers (statusBy), every batch keeping its place, so a
 * batch's number changes only by a move, a drop or a batch emptied. An issue with no answer stays as it is.
 * @param {{batches: object[]}} plan
 * @param {Array<{repo: string, number: number, state: string, labels: Array<{name: string}>}>} seen
 * @returns {{batches: object[]}} a new plan
 */
export function planCaughtUp(plan, seen) {
  const kept = seen.filter(leaves).reduce(without, shaped(plan));
  kept.batches = kept.batches.filter((batch) => !shipped(batch, seen));
  const apart = agentOkApart(kept, seen);
  for (const batch of apart.batches) batch.status = statusBy(batch, seen);
  return apart;
}

/**
 * The issues that hold a go back, pure: for each number in <numbers> whose
 * batch is `waiting`, in that order, each issue of the batch, in its order,
 * whose stage (seenStage) is `inbox` or `?` (not read). A number the plan
 * lacks is batchRefusal's, checked first by the caller.
 * @param {{batches: object[]}} plan
 * @param {number[]} numbers the batches, from 1
 * @param {Array<{repo: string, number: number, state: string, labels: Array<{name: string}>}>} seen
 * @returns {Array<{repo: string, number: number, batch: number, stage: 'inbox'|'?'}>} [] when there is none
 */
export function unspecced(plan, numbers, seen) {
  return numbers.flatMap((n) => {
    const batch = plan.batches[n - 1];
    if (batch.status !== 'waiting') return [];
    return batch.issues.flatMap((issue) => {
      const stage = seenStage(issue, seen);
      return stage === 'inbox' || stage === '?' ? [{ repo: issue.repo, number: issue.number, batch: n, stage }] : [];
    });
  });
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

// Why `add` refuses an issue, or null: one the plan holds with no other batch named, one the call
// already names, closed, or at a stage the plan does not hold.
const refusalOf = (plan, issue, before, target) => {
  const held = batchIndexOf(plan, issue);
  if (held !== -1 && (!target.batch || target.batch === held + 1)) return `batch ${held + 1} ${plan.batches[held].name} holds it already`;
  if (before.some((named) => sameIssue(named, issue))) return 'it is named twice';
  if (isClosed(issue.state)) return 'it is closed';
  const label = statusOf(issue.labels);
  if (label === null) return 'it has no status label';
  if (!READY.includes(label)) return `it is at ${label}`;
  return null;
};

/**
 * The refusal of batch n when the plan does not hold it, or null: the one
 * range check of a batch number (`add --batch`, `move`, `go`, `edit`).
 * @param {{batches: object[]}} plan
 * @param {number} n the batch, from 1
 * @returns {string|null}
 */
export function batchRefusal(plan, n) {
  return Number.isInteger(n) && n >= 1 && n <= plan.batches.length ? null : `there is no batch ${n}; the plan holds ${plan.batches.length}`;
}

/**
 * The number in <after>, a catch-up's plan (planCaughtUp), of batch n of <before>,
 * the plan it caught up: the first batch of <after> holding an issue batch n held.
 * A catch-up never joins two batches, so the answer is one batch; null when the
 * catch-up dropped or emptied it.
 * @param {{batches: object[]}} before
 * @param {{batches: object[]}} after
 * @param {number} n a batch <before> holds (batchRefusal), from 1
 * @returns {number|null}
 */
export function batchAfter(before, after, n) {
  const held = before.batches[n - 1].issues;
  const at = after.batches.findIndex((batch) => batch.issues.some((issue) => held.some((was) => sameIssue(was, issue))));
  return at === -1 ? null : at + 1;
}

// Why the target itself is refused, [] for none: a batch the plan does not hold, a name or a description
// for one it does, or a complete one; for a new batch, its name and description (namingRefusal).
const targetRefusal = (plan, { batch, name, description }) => {
  if (batch === undefined || batch === null) return namingRefusal({ name, description }, true);
  const range = batchRefusal(plan, batch);
  if (range) return [range];
  const named = `batch ${batch} ${plan.batches[batch - 1].name}`;
  const kept = [
    ...(name !== undefined ? [`--name names a new batch; ${named} keeps its own`] : []),
    ...(description !== undefined ? [`--description describes a new batch; ${named} keeps its own`] : []),
  ];
  if (kept.length > 0) return kept;
  return plan.batches[batch - 1].status === 'complete' ? [`${named} is complete`] : [];
};

// A name or a description as the plan stores it: its words joined by one space.
const stored = (text) => wordsOf(text).join(' ');

// How to raise a cap, ending each of its refusal lines.
const raise = (key) => `(raise batch.${key} in .workkit/settings.json)`;

/**
 * The refusal lines of an add that would pass a cap, judged before any GitHub read, [] for none:
 * with no `target.batch`, a new last batch growing the plan's count of batches not complete past `maxBatches`, then the new
 * batch holding every named issue past `maxSize`; with `target.batch` n, batch n grown by each named
 * issue it does not hold past `maxSize`. A number <plan> lacks is batchRefusal's, judged after the reads.
 * @param {{batches: object[]}} plan the plan before the catch-up, the one the owner was shown
 * @param {Array<{repo: string, number: number}>} named the call's issues
 * @param {{batch?: number, name?: string}} target the add's
 * @param {{maxBatches: number, maxSize: number}} caps batchCaps's answer
 * @returns {string[]}
 */
export function capRefusal(plan, named, target, caps) {
  const n = target.batch;
  if (n !== undefined && batchRefusal(plan, n)) return [];
  const aimed = n === undefined ? null : plan.batches[n - 1];
  const held = aimed ? aimed.issues : [];
  const joining = named.filter((issue, i) => !held.some((was) => sameIssue(was, issue))
    && !named.slice(0, i).some((earlier) => sameIssue(earlier, issue)));
  const size = held.length + joining.length;
  const lines = [];
  const open = plan.batches.filter((batch) => batch.status !== 'complete').length + 1;
  if (!aimed && open > caps.maxBatches) {
    lines.push(`the plan would hold ${open} batches not complete, past the cap of ${caps.maxBatches} ${raise('maxBatches')}`);
  }
  if (size > caps.maxSize) {
    const which = aimed ? `batch ${n} ${aimed.name}` : 'the new batch';
    lines.push(`${which} would hold ${size} issues, past the cap of ${caps.maxSize} ${raise('maxSize')}`);
  }
  return lines;
}

// The batches with <entries> taken out of each but <aimed>, a batch the move empties dropped.
const movedOut = (batches, entries, aimed) => batches.flatMap((batch) => {
  if (batch === aimed) return [batch];
  const issues = batch.issues.filter((held) => !entries.some((entry) => sameIssue(held, entry)));
  return issues.length === 0 && batch.issues.length > 0 ? [] : [{ ...batch, issues }];
});

/**
 * The plan with the issues added, in a new last batch at `waiting` with its
 * name and description and no id yet, or in batch `target.batch`, where a held
 * issue moves from its batch (an emptied batch dropped); or the list of refusals
 * when any issue or the target is refused, so nothing of the call is added.
 * @param {{batches: object[]}} plan
 * @param {Array<{repo: string, number: number, state: string, labels: Array<{name: string}>}>} issues GitHub's answers
 * @param {{batch?: number, name?: string, description?: string}} [target] batch n (from 1), or a new batch's
 *   name and description, each judged by namingRefusal
 * @returns {{batches: object[]}|Array<{repo?: string, number?: number, reason: string}>}
 */
export function admit(plan, issues, target = {}) {
  const refusals = targetRefusal(plan, target).map((reason) => ({ reason }));
  issues.forEach((issue, i) => {
    const reason = refusalOf(plan, issue, issues.slice(0, i), target);
    if (reason) refusals.push({ repo: issue.repo, number: Number(issue.number), reason });
  });
  if (refusals.length > 0) return refusals;
  const next = shaped(plan);
  const entries = issues.map((issue) => ({ repo: issue.repo, number: Number(issue.number) }));
  const aimed = target.batch
    ? next.batches[target.batch - 1]
    : { name: stored(target.name), description: stored(target.description), status: 'waiting', issues: [] };
  next.batches = movedOut(next.batches, entries, aimed);
  if (!target.batch) next.batches.push(aimed);
  aimed.issues.push(...entries);
  return next;
}

/**
 * The plan with batch n placed at number <place>, the batches between shifting one;
 * or the refusal of a number the plan does not hold (batchRefusal).
 * @param {{batches: object[]}} plan
 * @param {number} n the batch, from 1
 * @param {number} place its new number, from 1
 * @returns {{batches: object[]}|string}
 */
export function planMoved(plan, n, place) {
  const refused = batchRefusal(plan, n) ?? batchRefusal(plan, place);
  if (refused) return refused;
  const next = shaped(plan);
  const [batch] = next.batches.splice(n - 1, 1);
  next.batches.splice(place - 1, 0, batch);
  return next;
}

/**
 * The plan with each named waiting batch at `building`; every other batch as it was.
 * @param {{batches: object[]}} plan
 * @param {number[]} numbers the batches, from 1
 * @returns {{batches: object[]}} a new plan
 */
export function planStarted(plan, numbers) {
  const next = shaped(plan);
  next.batches.forEach((batch, i) => {
    if (numbers.includes(i + 1) && batch.status === 'waiting') batch.status = 'building';
  });
  return next;
}

/**
 * The plan with batch n's given name and description set, each stored as its
 * words joined by one space, a field not given kept; or the refusal lines of a
 * number the plan does not hold (batchRefusal) or of a field given (namingRefusal).
 * @param {{batches: object[]}} plan
 * @param {number} n the batch, from 1
 * @param {{name?: string, description?: string}} fields
 * @returns {{batches: object[]}|string[]}
 */
export function planEdited(plan, n, { name, description }) {
  const range = batchRefusal(plan, n);
  if (range) return [range];
  const refused = namingRefusal({ name, description }, false);
  if (refused.length > 0) return refused;
  const given = {
    ...(name !== undefined ? { name: stored(name) } : {}),
    ...(description !== undefined ? { description: stored(description) } : {}),
  };
  return shaped({ batches: plan.batches.map((batch, i) => (i === n - 1 ? { ...batch, ...given } : batch)) });
}

/**
 * The plan with each batch that has no `id` given one from <newId>, in plan
 * order, the id first among its fields; each batch with one keeps it.
 * @param {{batches: object[]}} plan
 * @param {function(): string} newId the maker, `crypto.randomUUID` at a write
 * @returns {{batches: object[]}} <plan> itself when every batch has an id
 */
export function withIds(plan, newId) {
  if (plan.batches.every((batch) => isText(batch.id))) return plan;
  return {
    batches: plan.batches.map(({ id, ...rest }, i) => (isText(id) ? plan.batches[i] : { id: newId(), ...rest })),
  };
}
