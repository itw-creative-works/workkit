/**
 * hooks/mods/batch.js: the batch plan's rules, pure: the plan file's place and
 * text, the open issues no batch holds, each batch's status, the batch in
 * hand and its ``**[<work> • Batch N/M • <name> • `<status>`]**`` line, the one heal every written plan has been
 * through (its fields, issues, names, ids and order), the open batches an issue may join, which a claim and
 * `workkit batch add` read alike, the time each issue last went in or out (its stamp), the journal's events
 * and the plan after them, the plan after a catch-up from GitHub, a claimed `agent:ok` issue moved out of its
 * waiting batch, the session's list, which a batch number is read from, the issues
 * `workkit batch add` admits and its refusal past a cap, a batch's name and description and their word
 * rule, the move, the go and its refusal of a batch holding an issue not yet specced, and the prompt's
 * line and the stop's note.
 */

import { BUILDING } from './gh.js';
import { onIssue } from './markers.js';
import { ghRepoIsHere } from './optin.js';
import { hasLabel, statusWords } from './proof.js';
import { wordsOf } from './text.js';

// The labels that take an issue out of the plan.
const LEAVING = ['status:backlog', 'status:blocked'];
// The labels that, with a close, complete an issue.
const PARKING = ['status:qa', 'status:complete'];
// The labels that bring a complete batch back to building.
const WORKING = ['status:specced', BUILDING];
// The status labels the plan holds an issue at, so `workkit batch add` takes it; the go refuses a
// waiting batch holding one at the first (unspecced), and a claim moves `agent:ok` work apart.
const READY = ['status:inbox', ...WORKING, ...PARKING];

/** A batch's statuses: waiting for the owner's go, building, complete; the plan's order is the reverse (planHealed). */
export const BATCH_STATUSES = ['waiting', 'building', 'complete'];

/** A work folder's batch plan file, by its name in the folder. */
export const PLAN_NAME = 'batch.json';

/**
 * The plan file of a work folder (workFolder in work.js).
 * @param {string} folder the work folder, absolute
 * @returns {string}
 */
export const planPath = (folder) => `${folder}/${PLAN_NAME}`;

/** The words a batch name holds, fewest and most. */
export const NAME_WORDS = { min: 3, max: 5 };

/** The words a batch description holds, fewest and most. */
export const DESCRIPTION_WORDS = { min: 5, max: 10 };

// Whether a value is a string holding a character: an `id` or a `description` the plan keeps.
const isText = (value) => typeof value === 'string' && value !== '';

// A list's issues, each with only its repo and number.
const plainIssues = (issues) => issues.map((issue) => ({ repo: issue.repo, number: Number(issue.number) }));

// The milliseconds a stamp is kept, one day: longer than any Bash call that could still read an older move.
const STAMP_KEEP_MS = 86400000;

// Whether a value is a whole number above 0.
const isCount = (value) => Number.isInteger(value) && value > 0;

/**
 * Whether a value names an issue and a time: a stamp, the time its issue last went in or out of the plan, or an
 * event (journalEvents), the time of its move.
 * @param {*} value
 * @returns {boolean}
 */
export const isStamp = (value) => isText(value?.repo) && isCount(value.number) && isCount(value.ms);

// A plan's stamps as the plan's own field, no key for none.
const stampsOf = ({ stamps }) => {
  const kept = (Array.isArray(stamps) ? stamps : []).filter(isStamp).map(({ repo, number, ms }) => ({ repo, number, ms }));
  return kept.length > 0 ? { stamps: kept } : {};
};

// A new plan with only the fields it defines: a batch's id, name, description, status and issues, an
// issue's repo and number, the stamps (stampsOf); a status outside BATCH_STATUSES is `waiting`; an id or
// description that is no non-empty string is left out. So a rule changes nothing it was given.
const shaped = (plan) => ({
  batches: plan.batches.map((batch) => ({
    ...(isText(batch.id) ? { id: batch.id } : {}),
    name: batch.name,
    ...(isText(batch.description) ? { description: batch.description } : {}),
    status: BATCH_STATUSES.includes(batch.status) ? batch.status : 'waiting',
    issues: plainIssues(batch.issues),
  })),
  ...stampsOf(plan),
});

/**
 * A plan file's text read as a plan, with only the fields a plan defines; an
 * absent or blank file is the empty plan, a batch with no valid `status` is `waiting`,
 * and a batch keeps an `id` and a `description` only when each is a non-empty string.
 * `stamps` holds the time each issue last went in or out, an entry of any other shape dropped, no key for none.
 * @param {string|null|undefined} text the file's text, null or undefined when there is none
 * @returns {{batches: Array<{id?: string, name: string, description?: string, status: 'waiting'|'building'|'complete', issues: Array<{repo: string, number: number}>}>, stamps?: Array<{repo: string, number: number, ms: number}>}}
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
 * A plan, or a session's list (listOf), as its file holds it.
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

// A status's rank in BATCH_STATUSES.
const rankOf = (batch) => BATCH_STATUSES.indexOf(batch.status);

/**
 * The plan put right, the one step every written plan goes through: only the fields a plan
 * defines (shaped); complete batches first, building, then waiting, each group in the order it had; an
 * issue listed twice only where it is then first; a batch with no issue dropped; one with no name named
 * by its first issue's short form; one with no id, or an earlier batch's, given a new one. The stamps stay.
 * @param {{batches: object[]}} plan
 * @param {function(): string} newId the id maker, `crypto.randomUUID` at a write
 * @returns {{batches: object[]}} a new plan; a healed plan's is equal to it, <newId> not called
 */
export function planHealed(plan, newId) {
  const listed = [];
  const ids = new Set();
  const batches = [];
  // Ordered before a repeated issue is dropped, so a started batch keeps an issue a waiting one lists too.
  const ordered = shaped(plan).batches.sort((a, b) => rankOf(b) - rankOf(a));
  for (const { id, name, ...rest } of ordered) {
    const issues = rest.issues.filter((issue) => {
      const first = !listed.some((held) => sameIssue(held, issue));
      if (first) listed.push(issue);
      return first;
    });
    if (issues.length === 0) continue;
    const own = id && !ids.has(id) ? id : newId();
    ids.add(own);
    // The keys in shaped's order, so healing the plan again gives the same text.
    batches.push({ id: own, name: isText(name) ? name : shortForm(issues[0]), ...rest, issues });
  }
  return { batches, ...stampsOf(plan) };
}

/**
 * The index of the batch holding an issue, or -1 when the plan does not list it.
 * @param {{batches: object[]}} plan
 * @param {{repo: string, number: number}} issue
 * @returns {number}
 */
export const batchIndexOf = (plan, issue) => plan.batches.findIndex((batch) => batch.issues.some((held) => sameIssue(held, issue)));

// The time an issue last went in or out of a plan, undefined for one with no stamp.
const stampOf = (plan, issue) => plan.stamps?.find((stamp) => sameIssue(stamp, issue))?.ms;

/**
 * <after> with a stamp of <ms> on each issue that only one of the two plans lists, and on each of <named> it lists, one
 * whose stamp <after> already changed left as it is, and without the stamps more than STAMP_KEEP_MS older than <ms>.
 * @param {{batches: object[], stamps?: object[]}} before
 * @param {{batches: object[], stamps?: object[]}} after
 * @param {number} ms the time of the change
 * @param {Array<{repo: string, number: number}>} [named] the issues the change puts in by name, listed before or not
 * @returns {{batches: object[], stamps?: object[]}} a new plan
 */
export function planStamped(before, after, ms, named = []) {
  const was = { ...before, batches: without(before.batches, named) };
  const listed = [was, after].flatMap((plan) => plan.batches.flatMap((batch) => batch.issues));
  const moved = listed.filter((issue) => (batchIndexOf(was, issue) === -1) !== (batchIndexOf(after, issue) === -1)
    && stampOf(before, issue) === stampOf(after, issue));
  const kept = (after.stamps ?? []).filter((stamp) => ms - stamp.ms <= STAMP_KEEP_MS && !moved.some((issue) => sameIssue(issue, stamp)));
  return shaped({ ...after, stamps: [...kept, ...moved.map((issue) => ({ ...issue, ms }))] });
}

/**
 * The open issues no batch of the plan holds (batchIndexOf).
 * @param {{batches: object[]}} plan
 * @param {Array<{repo: string, number: number}>} open the open issues gh listed
 * @returns {number}
 */
export const unbatchedCount = (plan, open) => open.filter((issue) => batchIndexOf(plan, issue) === -1).length;

// The work of the first of <others> whose plan holds the issue, or null.
const holdingWork = (others, issue) => others.find(({ plan }) => batchIndexOf(plan, issue) !== -1)?.work ?? null;

/**
 * The refusal line of each named issue another work folder's plan holds, [] for none: an issue belongs
 * to one piece of work.
 * @param {Array<{work: string, plan: {batches: object[]}}>} others the repo's other work folders' plans
 * @param {Array<{repo: string, number: number}>} named the add's issues
 * @returns {string[]}
 */
export const elsewhereRefusal = (others, named) => named.flatMap((issue) => {
  const work = holdingWork(others, issue);
  return work === null ? [] : [`${shortForm(issue)} is in the plan of ${work}`];
});

/**
 * The events with each claim of an issue another work folder's plan holds left out, so the claim places
 * nothing in this plan.
 * @param {Array<{work: string, plan: {batches: object[]}}>} others the repo's other work folders' plans
 * @param {Array<{repo: string, number: number, kind: string}>} events journalEvents'
 * @returns {object[]}
 */
export const ownEvents = (others, events) => events.filter((event) => event.kind !== 'claim' || holdingWork(others, event) === null);

// gh's `{ name }` labels by name.
const labelNames = (labels) => (labels ?? []).map((label) => label.name);

// The first status label among them, or null.
const statusOf = (labels) => labelNames(labels).find((name) => name.startsWith('status:')) ?? null;

// Whether gh's state names a closed issue.
const isClosed = (state) => String(state).toUpperCase() === 'CLOSED';

/**
 * The index of the batch in hand: the first at `building`, else the first not
 * complete, or -1.
 * @param {{batches: object[]}} plan
 * @returns {number}
 */
export const currentIndex = (plan) => {
  const building = plan.batches.findIndex((batch) => batch.status === 'building');
  return building !== -1 ? building : plan.batches.findIndex((batch) => batch.status !== 'complete');
};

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

// The ``**[<work> • Batch N/M • <name> • `<status>`]**`` line of the batch at an index of <work>'s plan.
const lineAt = (plan, at, work) => `**[${work} • Batch ${at + 1}/${plan.batches.length} • ${plan.batches[at].name} • \`${plan.batches[at].status}\`]**`;

/**
 * The plan's line, ``**[<work> • Batch N/M • <name> • `<status>`]**`` of the batch at lineIndex, or null
 * only for an empty plan.
 * @param {{batches: object[]}} plan
 * @param {string} work the name of the work folder holding the plan (workOf)
 * @returns {string|null}
 */
export function batchLine(plan, work) {
  const at = lineIndex(plan);
  return at === -1 ? null : lineAt(plan, at, work);
}

/**
 * The list a session's `workkit batch show` saves (batchListPath in markers.js): each batch it
 * printed, in order, by its id and its issues. A batch number means the batch at its place here, or in the list a
 * refused `workkit batch add` grew from it (listGrown).
 * @param {{batches: object[]}} plan a healed plan (planHealed), so every batch has an id
 * @param {string} folder the plan's work folder
 * @returns {{folder: string, batches: Array<{id: string, issues: Array<{repo: string, number: number}>}>}}
 */
export const listOf = (plan, folder) => ({ folder, batches: plan.batches.map(({ id, issues }) => ({ id, issues: plainIssues(issues) })) });

/**
 * A session's list with each batch of <plan> it does not hold added at its end, no issue of it shown (unlisted): every
 * number keeps its batch, and an added one can be joined while its go waits for the next `show`.
 * @param {Array<{id: string}|null>} list the session's list (listRead)
 * @param {{batches: object[]}} plan a healed plan (planHealed), so every batch has an id
 * @returns {Array<{id: string, issues: object[]}|null>}
 */
export const listGrown = (list, plan) => [
  ...list,
  ...plan.batches.filter(({ id }) => !list.some((held) => held?.id === id)).map(({ id }) => ({ id, issues: [] })),
];

// Whether a value is a list's entry: a batch as listOf saves one, or null, a number blanked (listBlanked).
const isListed = (entry) => entry === null || (isText(entry?.id) && Array.isArray(entry.issues));

/**
 * A session's list file's text read as its batches.
 * @param {string|null|undefined} text the file's text, null or undefined when there is none
 * @param {string} folder the work folder of the plan a number is asked for
 * @returns {Array<{id: string, issues: object[]}|null>} [] for no text, one that does not read, or another folder's
 */
export function listRead(text, folder) {
  let held;
  try {
    held = JSON.parse(text ?? '');
  } catch {
    return [];
  }
  return held?.folder === folder && Array.isArray(held.batches) && held.batches.every(isListed) ? held.batches : [];
}

/**
 * Batch number n as a session's list names it, found by its id in <plan>, wherever it sits there.
 * @param {Array<{id: string}|null>} list the session's list (listRead)
 * @param {{batches: object[]}} plan
 * @param {number} n the number, from 1
 * @returns {{n: number}|{refused: string}|{gone: string}} its place in <plan>; or the line of a number
 *   the list lacks, or of a batch <plan> lacks
 */
export function listedAt(list, plan, n) {
  const listed = list[n - 1];
  if (!listed) return { refused: `this session's last list has no batch ${n}; run workkit batch show and give the number it prints` };
  const at = plan.batches.findIndex((batch) => batch.id === listed.id);
  return at === -1 ? { gone: `batch ${n} is no longer in the plan` } : { n: at + 1 };
}

/**
 * The list with number n blanked when it has another batch than <id> under it, so n is refused
 * until the next `show`.
 * @param {Array<{id: string}|null>} list the session's list (listRead)
 * @param {number} n the number a line printed, from 1
 * @param {string|null} id the id of the batch that line named, null for one with none yet
 * @returns {Array<{id: string}|null>} <list> itself when there is nothing to blank
 */
export const numberBlanked = (list, n, id) => (!list[n - 1] || list[n - 1].id === id ? list : list.with(n - 1, null));

/**
 * The number the plan's line prints and the id of its batch (lineIndex), or null for an empty plan.
 * @param {{batches: object[]}} plan
 * @returns {{n: number, id: string|null}|null}
 */
export function lineNumber(plan) {
  const at = lineIndex(plan);
  return at === -1 ? null : { n: at + 1, id: plan.batches[at].id ?? null };
}

/**
 * The list with the number the plan's line prints (lineNumber) blanked (numberBlanked).
 * @param {Array<{id: string}|null>} list the session's list (listRead)
 * @param {{batches: object[]}} plan the plan the line was made from
 * @returns {Array<{id: string}|null>} <list> itself when there is nothing to blank
 */
export function listBlanked(list, plan) {
  const line = lineNumber(plan);
  return line === null ? list : numberBlanked(list, line.n, line.id);
}

/**
 * The issues of a batch the list did not show in it, [] for none: work a go may not start.
 * @param {{issues: object[]}} batch the batch as the plan holds it
 * @param {object[]} listed the issues the list showed in it
 * @returns {Array<{repo: string, number: number}>}
 */
export const unlisted = (batch, listed) => batch.issues.filter((issue) => !listed.some((held) => sameIssue(held, issue)));

/**
 * A batch's issues by short form, comma-joined.
 * @param {{issues: object[]}} batch
 * @returns {string}
 */
export const issuesText = (batch) => batch.issues.map(shortForm).join(', ');

// The batch at an index as the prompt's line names it: its line, its description when it has one, its issues.
const batchText = (plan, at, work) => {
  const { description } = plan.batches[at];
  return `${lineAt(plan, at, work)} ${description ? `${description}: ` : ''}${issuesText(plan.batches[at])}`;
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

// The sentence asking the manager to name a batch: its `<n>` is literal, the number `show` prints.
const namingAsk = ({ name }) => `Batch ${name} needs a name of ${NAME_WORDS.min} to ${NAME_WORDS.max} words and a description of ${DESCRIPTION_WORDS.min} to ${DESCRIPTION_WORDS.max}: run workkit batch show, then give them with workkit batch edit <n> --name <words> --description <words>.`;

/**
 * The context line a prompt gets, or null only for an empty plan: the batch
 * the line names, its description and its issues, what its status asks (build
 * it, or wait for the owner's go), then one sentence per batch still to name
 * (namingDue), then where to put the line. With every batch complete, that it
 * is in place of the ask, and no batch to name. The line's own number is the only batch number in it.
 * The next step is workflow:next's line alone.
 * @param {{batches: object[]}} plan
 * @param {string} work the name of the work folder holding the plan (workOf)
 * @returns {string|null}
 */
export function contextLine(plan, work) {
  const at = lineIndex(plan);
  if (at === -1) return null;
  const put = `Put ${lineAt(plan, at, work)} on its own line at the top of your reply, under the stamp line when your output style opens with one.`;
  if (currentIndex(plan) === -1) return `workkit batch: ${batchText(plan, at, work)}. Every batch of the plan is complete. ${put}`;
  const hand = plan.batches[at].status === 'building'
    ? 'It is the batch in hand: build its issues in parallel groups and park them together.'
    : 'It waits for the owner\'s go: write the Spec of each of its issues still at status:inbox, then run workkit batch show and ask for the go (workkit batch go <n>); build none of it before then.';
  const naming = namingDue(plan).map((due) => `${namingAsk(plan.batches[due])} `).join('');
  return `workkit batch: ${batchText(plan, at, work)}. ${hand} ${naming}${put}`;
}

/**
 * The stop check: the note for a final reply that does not hold the plan's
 * line as read at the stop, or null when it holds it, the plan is empty, or
 * the stop was already continued.
 * @param {{batches: object[]}} plan
 * @param {string} work the name of the work folder holding the plan (workOf)
 * @param {string} message the final reply's text
 * @param {boolean} active the event's `stop_hook_active`
 * @returns {string|null}
 */
export function stopNote(plan, work, message, active) {
  const line = batchLine(plan, work);
  if (active || line === null || String(message ?? '').includes(line)) return null;
  return `workflow:batch: the reply did not hold ${line}, the plan's line at this stop.`;
}

// The batches with <issues> taken out of each but <aimed>, a batch left empty dropped.
const without = (batches, issues, aimed = null) => batches.flatMap((batch) => {
  if (batch === aimed) return [batch];
  const kept = batch.issues.filter((held) => !issues.some((issue) => sameIssue(held, issue)));
  return kept.length === 0 ? [] : [{ ...batch, issues: kept }];
});

// The size of a batch's issues with <joining> added, one it holds or one named twice counted once.
const sizeWith = (held, joining) => held.length + joining.filter((issue, i) => !held.some((was) => sameIssue(was, issue))
  && !joining.slice(0, i).some((earlier) => sameIssue(earlier, issue))).length;

/**
 * The open batches issues may join, in the order they are tried: each at `building`, then each at `waiting`, in
 * the plan's order. The one rule `workkit batch add`'s list and a claim (claimPlaced) both read.
 * @param {{batches: object[]}} plan
 * @param {Array<{repo: string, number: number}>} joining the issues that would join
 * @param {number} maxSize batch.maxSize
 * @returns {Array<{batch: object, room: boolean}>} each batch, and whether it holds <joining> within <maxSize>
 */
export const openBatches = (plan, joining, maxSize) => ['building', 'waiting']
  .flatMap((status) => plan.batches.filter((batch) => batch.status === status))
  .map((batch) => ({ batch, room: sizeWith(batch.issues, joining) <= maxSize }));

// A new plan with a claimed issue in it: in the first batch at `building` with room for it (openBatches), which keeps
// its name, else in a new last batch at `building` named by its short form, put in its place by the heal (planHealed).
const claimPlaced = (plan, issue, maxSize) => {
  const next = shaped(plan);
  const [entry] = plainIssues([issue]);
  const joined = openBatches(next, [entry], maxSize).find(({ batch, room }) => batch.status === 'building' && room);
  if (joined) joined.batch.issues.push(entry);
  else next.batches.push({ name: shortForm(entry), status: 'building', issues: [entry] });
  return next;
};

/**
 * The plan after one event: a claim of an issue no batch lists joins the first batch at `building` with room for it,
 * else is a new one (claimPlaced); a leave takes the issue out (an emptied batch with it); every other event
 * changes no batch.
 * @param {{batches: object[]}} plan
 * @param {{repo: string, number: number, kind: 'claim'|'leave'|'park'}} event
 * @param {{maxSize?: number}} [cap] batch.maxSize, read for a claim; with none, a batch has no cap
 * @returns {{batches: object[]}} a new plan
 */
export function planAfter(plan, event, { maxSize = Infinity } = {}) {
  if (event.kind === 'claim' && batchIndexOf(plan, event) === -1) return claimPlaced(plan, event, maxSize);
  const next = shaped(plan);
  if (event.kind === 'leave') next.batches = without(next.batches, [event]);
  return next;
}

// Whether a claim the plan does not list is placed: only by the chain of the session that made the gh call.
const placesClaim = (event, session) => event.kind === 'claim' && Boolean(event.session) && event.session === session;

/**
 * The session's own plan after a call's events, in order: an event at or before the time its issue last went in or
 * out (stampOf) changes nothing, since two calls that overlap read one line twice; else it moves the plan when the
 * plan lists its issue, and a claim it does not list is placed only when the event's session is set and is <session>.
 * An issue an event puts in or takes out is stamped with the event's own time (planStamped).
 * @param {{batches: object[], stamps?: object[]}} plan the session's own plan
 * @param {Array<{repo: string, number: number, kind: string, session: string|null, ms: number}>} events journalEvents's
 * @param {string|null} session the session whose chain read the events
 * @param {{maxSize?: number}} [cap] planAfter's
 * @returns {{batches: object[], stamps?: object[]}} the new plan, or <plan> itself when no event moved it
 */
export function planAfterEvents(plan, events, session, cap) {
  return events.reduce((at, event) => {
    if (event.ms <= stampOf(at, event)) return at;
    if (batchIndexOf(at, event) === -1 && !placesClaim(event, session)) return at;
    return planStamped(at, planAfter(at, event, cap), event.ms);
  }, plan);
}

// The event a status label added names, or null: `status:inbox` and `status:specced` name none.
const labelEvent = (label) => {
  if (label === BUILDING) return 'claim';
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
 * (null for none) and the line's own time; a line naming no repo is none.
 * @param {object[]} lines
 * @returns {Array<{repo: string, number: number, kind: 'claim'|'leave'|'park', session: string|null, ms: number}>}
 */
export function journalEvents(lines) {
  return lines.flatMap((line) => {
    const kind = onIssue(line) && line.repo ? lineEvent(line) : null;
    return kind ? line.numbers.map((number) => ({
      repo: line.repo, number: Number(number), kind, session: line.session || null, ms: line.ms,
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
  if (read.some((answer) => openAt(answer, [BUILDING]))) return 'building';
  if (batch.status === 'complete' && read.some((answer) => openAt(answer, WORKING))) return 'building';
  if (batch.status === 'complete' && read.some((answer) => openAt(answer, ['status:inbox']))) return 'waiting';
  return batch.status;
};

// Whether every issue of a batch was read closed.
const shipped = (batch, seen) => batch.issues.every((issue) => isClosed(answerOf(seen, issue)?.state));

// Whether an answer is open at `status:building` carrying `agent:ok`: a claim needing no go.
const claimedOk = (answer) => answer !== undefined && openAt(answer, [BUILDING]) && hasLabel(answer, 'agent:ok');

/**
 * The plan with each issue read open at `status:building` carrying `agent:ok`,
 * in a batch at `waiting` that holds another issue, taken out of it, so the rest
 * of the batch still waits for the owner's go.
 * @param {{batches: object[]}} plan
 * @param {object[]} seen GitHub's answers
 * @returns {{next: {batches: object[]}, apart: object[]}} a new plan, and the issues taken out, to place (claimPlaced)
 */
const agentOkApart = (plan, seen) => {
  const next = shaped(plan);
  const apart = [];
  for (const batch of next.batches) {
    for (const issue of batch.issues.slice()) {
      if (batch.status !== 'waiting' || batch.issues.length < 2 || !claimedOk(answerOf(seen, issue))) continue;
      batch.issues = batch.issues.filter((held) => held !== issue);
      apart.push(issue);
    }
  }
  return { next, apart };
};

/**
 * Whether a catch-up to these answers has a claimed `agent:ok` issue to place (agentOkApart), so needs the cap.
 * @param {{batches: object[]}} plan
 * @param {object[]} seen GitHub's answers
 * @returns {boolean}
 */
export const placesAgentOk = (plan, seen) => agentOkApart(plan, seen).apart.length > 0;

/**
 * The plan brought up to GitHub's answers: an issue read open at
 * `status:backlog`, `status:blocked` or no status label leaves (an emptied
 * batch with it); each batch whose every issue was read closed is dropped, the batches behind it
 * moving up; then a claimed `agent:ok` issue leaves its waiting batch (agentOkApart); then each
 * batch's status is set from the answers (statusBy); then that issue is placed as any claim is
 * (claimPlaced). An issue with no answer stays as it is.
 * @param {{batches: object[]}} plan
 * @param {Array<{repo: string, number: number, state: string, labels: Array<{name: string}>}>} seen
 * @param {{maxSize?: number}} [cap] planAfter's, read for a claimed `agent:ok` issue to place (placesAgentOk)
 * @returns {{batches: object[]}} a new plan
 */
export function planCaughtUp(plan, seen, { maxSize = Infinity } = {}) {
  const kept = without(plan.batches, seen.filter(leaves)).filter((batch) => !shipped(batch, seen));
  const { next, apart } = agentOkApart({ ...plan, batches: kept }, seen);
  // Set before the placing, so no issue joins a batch GitHub shows complete.
  for (const batch of next.batches) batch.status = statusBy(batch, seen);
  return apart.reduce((at, issue) => claimPlaced(at, issue, maxSize), next);
}

/**
 * The issues that hold a go back, pure: for each number in <numbers> whose
 * batch is `waiting`, in that order, each issue of the batch, in its order,
 * whose stage (seenStage) is `inbox` or `?` (not read).
 * @param {{batches: object[]}} plan
 * @param {number[]} numbers the batches' places in <plan>, from 1 (listedAt)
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
  return statusWords(answer.labels)[0] ?? '?';
}

// Why `add` refuses an issue, or null: one the plan holds with no other batch named, one the call
// already names, closed, or at a stage the plan does not hold.
const refusalOf = (plan, issue, before, target) => {
  const held = batchIndexOf(plan, issue);
  if (held !== -1 && (!target.batch || target.batch === held + 1)) return `${plan.batches[held].name} holds it already`;
  if (before.some((named) => sameIssue(named, issue))) return 'it is named twice';
  if (isClosed(issue.state)) return 'it is closed';
  const label = statusOf(issue.labels);
  if (label === null) return 'it has no status label';
  if (!READY.includes(label)) return `it is at ${label}`;
  return null;
};

// Why the target itself is refused, [] for none: a name or a description for a batch the plan holds, or
// a complete one; for a new batch, its name and description (namingRefusal).
const targetRefusal = (plan, { batch, name, description }) => {
  if (batch === undefined || batch === null) return namingRefusal({ name, description }, true);
  const aimed = plan.batches[batch - 1];
  const kept = [
    ...(name !== undefined ? [`--name names a new batch; ${aimed.name} keeps its own`] : []),
    ...(description !== undefined ? [`--description describes a new batch; ${aimed.name} keeps its own`] : []),
  ];
  if (kept.length > 0) return kept;
  return aimed.status === 'complete' ? [`${aimed.name} is complete`] : [];
};

// A name or a description as the plan stores it: its words joined by one space.
const stored = (text) => wordsOf(text).join(' ');

// How to raise a cap, ending each of its refusal lines.
const raise = (key) => `(raise batch.${key} in .workkit/settings.json)`;

/**
 * The refusal lines of an add that would pass a cap, judged before any GitHub read, [] for none:
 * with no `target.batch`, a new last batch growing the plan's count of batches not complete past `maxBatches`, then the new
 * batch holding every named issue past `maxSize`; with `target.batch`, the batch at that place grown
 * by each named issue it does not hold past `maxSize`.
 * @param {{batches: object[]}} plan the plan as read, before the catch-up
 * @param {Array<{repo: string, number: number}>} named the call's issues
 * @param {{batch?: number, name?: string}} target the add's, `batch` a place in <plan> (listedAt)
 * @param {{maxBatches: number, maxSize: number}} caps batchCaps's answer
 * @returns {string[]}
 */
export function capRefusal(plan, named, target, caps) {
  const aimed = target.batch === undefined ? null : plan.batches[target.batch - 1];
  const size = sizeWith(aimed ? aimed.issues : [], named);
  const lines = [];
  const open = plan.batches.filter((batch) => batch.status !== 'complete').length + 1;
  if (!aimed && open > caps.maxBatches) {
    lines.push(`the plan would hold ${open} batches not complete, past the cap of ${caps.maxBatches} ${raise('maxBatches')}`);
  }
  if (size > caps.maxSize) {
    lines.push(`${aimed ? aimed.name : 'the new batch'} would hold ${size} issues, past the cap of ${caps.maxSize} ${raise('maxSize')}`);
  }
  return lines;
}

/**
 * The plan with the issues added, in a new last batch at `waiting` with its
 * name and description and no id yet, or in batch `target.batch`, where a held
 * issue moves from its batch (an emptied batch dropped); or the list of refusals
 * when any issue or the target is refused, so nothing of the call is added.
 * @param {{batches: object[]}} plan
 * @param {Array<{repo: string, number: number, state: string, labels: Array<{name: string}>}>} issues GitHub's answers
 * @param {{batch?: number, name?: string, description?: string}} [target] a batch's place in <plan> (from 1), or a
 *   new batch's name and description, each judged by namingRefusal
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
  const entries = plainIssues(issues);
  const aimed = target.batch
    ? next.batches[target.batch - 1]
    : { name: stored(target.name), description: stored(target.description), status: 'waiting', issues: [] };
  next.batches = without(next.batches, entries, aimed);
  if (!target.batch) next.batches.push(aimed);
  aimed.issues.push(...entries);
  return next;
}

/**
 * The plan with one batch put right ahead of another, or right behind it, the batches between
 * shifting one; a batch put beside itself stays. Or the refusal of a target of another status,
 * which would break the plan's order.
 * @param {{batches: object[]}} plan a plan in order (planHealed)
 * @param {number} n the batch's place in <plan>, from 1
 * @param {number} to the target batch's place in <plan>, from 1
 * @param {boolean} ahead whether it goes ahead of the target, else behind it
 * @returns {{batches: object[]}|string}
 */
export function planMoved(plan, n, to, ahead) {
  const next = shaped(plan);
  const batch = next.batches[n - 1];
  const target = next.batches[to - 1];
  if (batch.status !== target.status) {
    return `${batch.name} is ${batch.status} and ${target.name} is ${target.status}; a batch moves only among those of its own status`;
  }
  if (batch === target) return next;
  next.batches.splice(n - 1, 1);
  next.batches.splice(next.batches.indexOf(target) + (ahead ? 0 : 1), 0, batch);
  return next;
}

/**
 * The plan with each named waiting batch at `building`, every other batch's status
 * as it was; the heal (planHealed) then puts a started batch ahead of the waiting ones.
 * @param {{batches: object[]}} plan
 * @param {number[]} numbers the batches' places in <plan>, from 1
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
 * The plan with the given name and description set on the batch at place n, each stored as its
 * words joined by one space, a field not given kept; or the refusal lines of a field given (namingRefusal).
 * @param {{batches: object[]}} plan
 * @param {number} n the batch's place in <plan>, from 1
 * @param {{name?: string, description?: string}} fields
 * @returns {{batches: object[]}|string[]}
 */
export function planEdited(plan, n, { name, description }) {
  const refused = namingRefusal({ name, description }, false);
  if (refused.length > 0) return refused;
  const given = {
    ...(name !== undefined ? { name: stored(name) } : {}),
    ...(description !== undefined ? { description: stored(description) } : {}),
  };
  return shaped({ ...plan, batches: plan.batches.map((batch, i) => (i === n - 1 ? { ...batch, ...given } : batch)) });
}
