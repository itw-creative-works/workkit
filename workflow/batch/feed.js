#!/usr/bin/env node
// workflow/batch/feed.js: the program the workflow:batch hook runs, never a verb. One JSON request, `{ op, folder, session,
// events?, n?, id? }`, `folder` the work folder the session holds, of an opted-in repo: `events` moves its plan, and no
// other (planAfterEvents, through changePlan), each event with its journal line's time `ms`, a claim of an issue another
// work folder's plan holds left out (ownEvents; one of those plans that does not read fails the run, its path said), then
// catches it up when it lists a park's issue, or a claim's issue it listed before the events (catchUpPlan); `start`
// catches it up the same way, alone; `line` blanks number n in the session's list when its batch there is not <id>, the
// one the plan's line printed (blankLine), and writes no plan. Its answer is one JSON line.
// Usage: node feed.js '{"op":"events"|"start"|"line","folder":"<work folder>","session":"<id>"|null,"events":[{"repo","number","kind","session","ms"},...],"n":<n>,"id":"<id>"|null}'

const { sayAs, writeOut } = require('../lib/say');
const { optedIn } = require('../lib/settings');
const {
  claimCap, changePlan, unchanged, notOptedIn, blankLine, catchUpPlan,
} = require('./lib');
const { otherPlans } = require('../work/lib');
const {
  batchIndexOf, isStamp, ownEvents, planAfterEvents,
} = require('../../hooks/mods/batch.js');
const { rootOfFolder, sessionFileOf, workFileOf } = require('../../hooks/mods/work.js');

const USAGE = 'usage: feed.js \'{"op":"events"|"start"|"line","folder":"<work folder>","session":"<id>"|null,"events":[{"repo","number","kind","session","ms"},...],"n":<n>,"id":"<id>"|null}\'';
const KINDS = ['claim', 'leave', 'park'];

const say = sayAs('batch');

// Whether a value is an id, a session's or a batch's, or null for none.
const isId = (value) => value === null || (typeof value === 'string' && value !== '');

// The line for an event with no time, which the hooks a chat loaded before events had one still send: an old move
// would read as a new one. The owner reads it in the hook's `workflow:batch: the plan was not updated (...)`.
const OLD_HOOKS = 'this chat runs older hooks, which send no time with a move; type /reload-plugins in it';

// Whether a value is an event as journalEvents gives one, its time judged where it has one (isUntimed).
const isEvent = (event) => isStamp({ ms: 1, ...event }) && KINDS.includes(event.kind) && isId(event.session);

// Whether a request that reads holds an event with no time.
const isUntimed = ({ op, events }) => op === 'events' && events.some(({ ms }) => ms === undefined);

// Each op, with whether a request of it holds what the op needs beside its folder.
const OPS = {
  events: ({ session, events }) => isId(session) && Array.isArray(events) && events.every(isEvent),
  start: () => true,
  line: ({ session, n, id }) => isId(session) && Number.isInteger(n) && n > 0 && isId(id),
};

/**
 * The request the one argument holds, or null for one that does not read (OPS): its folder a work folder's path.
 * @param {string[]} argv
 * @returns {{op: string, folder: string, session?: string|null, events?: object[], n?: number, id?: string|null}|null}
 */
const requestOf = (argv) => {
  if (argv.length !== 1) return null;
  let request;
  try {
    request = JSON.parse(argv[0]);
  } catch {
    return null;
  }
  if (typeof request?.op !== 'string' || !Object.hasOwn(OPS, request.op)) return null;
  if (typeof request.folder !== 'string' || workFileOf(sessionFileOf(request.folder)) === null) return null;
  return OPS[request.op](request) ? request : null;
};

// The one JSON line of the answer: `{ notes }`, or `{}` with none.
const answer = (notes) => writeOut(`${JSON.stringify(notes.length > 0 ? { notes } : {})}\n`);

// Whether an event makes the plan's catch-up: a park of an issue the plan lists after the events,
// or a claim of one it listed before them, so a claim the events placed is read by nothing.
const catchesUp = (before, after, event) => batchIndexOf(after, event) !== -1
  && (event.kind === 'park' || (event.kind === 'claim' && batchIndexOf(before, event) !== -1));

/**
 * The events applied to the folder's plan (changePlan), less each claim another work folder's plan holds
 * (ownEvents), those plans read under the same lock, then its catch-up when it lists a park's or a listed
 * claim's issue, GitHub asked with no lock held (catchUpPlan); each of its lines one note.
 * @param {string} folder
 * @param {string|null} session
 * @param {object[]} sent the request's events
 * @returns {Promise<number>} the exit code; 1, said, when the events did not land (unchanged)
 * @throws {Error} for a claim, a bad `batch.maxSize` (claimCap), before any plan is read
 */
const applied = async (folder, session, sent) => {
  // A time ahead of the clock is taken as now: left as it is, it would clear the other issues' stamps (planStamped).
  const now = Date.now();
  const events = sent.map((event) => ({ ...event, ms: Math.min(event.ms, now) }));
  // Read for a claim alone, so a bad cap never stops a park or a leave.
  const cap = events.some(({ kind }) => kind === 'claim') ? claimCap(folder) : undefined;
  let own = [];
  const moved = await changePlan(folder, (fresh) => {
    own = ownEvents(otherPlans(folder), events);
    return { code: 0, plan: planAfterEvents(fresh, own, session, cap) };
  });
  if (unchanged(folder, moved, say)) return 1;
  const notes = [];
  if (own.some((event) => catchesUp(moved.before, moved.landed, event))) await catchUpPlan(folder, (line) => notes.push(line));
  answer(notes);
  return 0;
};

/**
 * One request done: the events applied, a line's number blanked (blankLine), or a start's catch-up of the
 * folder's plan (catchUpPlan), each of its lines one note, a lock not taken and a plan that does not read among them.
 * @param {{op: string, folder: string, session?: string|null, events?: object[], n?: number, id?: string|null}} request
 * @returns {Promise<number>} the exit code
 */
const done = async ({
  op, folder, session, events, n, id,
}) => {
  if (op === 'events') return applied(folder, session, events);
  if (op === 'line') {
    const code = await blankLine(folder, session, { n, id }, say);
    if (code === 0) answer([]);
    return code;
  }
  const notes = [];
  await catchUpPlan(folder, (line) => notes.push(line));
  answer(notes);
  return 0;
};

/**
 * Do the request, or say why not: a work folder whose repo has not opted in is refused, nothing made or written.
 * @param {string[]} argv
 * @returns {Promise<number>} 0 done; 1 a repo not opted in, or an events or line run whose lock was not taken or
 *   whose plan or list would not read or write; 2 a bad request
 * @throws {Error} an events run with a claim and a `batch.maxSize` that is not a whole number above 0 (claimCap), or with another
 *   work folder's plan that does not read (plansOf), said as one line
 */
const main = async (argv) => {
  const request = requestOf(argv);
  if (request === null) {
    say(USAGE);
    return 2;
  }
  if (isUntimed(request)) {
    say(OLD_HOOKS);
    return 2;
  }
  const root = rootOfFolder(request.folder);
  if (!optedIn(root)) {
    say(notOptedIn(root));
    return 1;
  }
  return done(request);
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (err) => {
    say(err?.message ?? String(err));
    process.exitCode = 1;
  });
}
