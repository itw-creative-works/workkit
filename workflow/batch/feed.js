#!/usr/bin/env node
// workflow/batch/feed.js: the program the workflow:batch hook runs, never a verb. One JSON request, for an opted-in home,
// `{ op, home, session, events?, n?, id? }`: `events` moves the home plan, and no other (planAfterEvents, through changePlan),
// then catches it up when it lists a park's issue, or a claim's issue it listed before the events (catchUpPlan);
// `start` catches the home plan up the same way and the open-issues file beside it (catchUpOpenIssues); `line` blanks
// number n in the session's list when its batch there is not <id>, the one the plan's line printed (blankLine), and
// writes no plan. Its answer is one JSON line, `notes` the owner's.
// Usage: node feed.js '{"op":"events"|"start"|"line","home":"<root>","session":"<id>"|null,"events":[...],"n":<n>,"id":"<id>"|null}'

const { sayAs, writeOut } = require('../lib/say');
const { optedIn } = require('../lib/settings');
const {
  changePlan, unchanged, notOptedIn, blankLine, catchUpPlan, catchUpOpenIssues,
} = require('./lib');
const { batchIndexOf, planAfterEvents } = require('../../hooks/mods/batch.js');

const USAGE = 'usage: feed.js \'{"op":"events"|"start"|"line","home":"<repo root>","session":"<id>"|null,"events":[...],"n":<n>,"id":"<id>"|null}\'';
const KINDS = ['claim', 'leave', 'park'];

const say = sayAs('batch');

// Whether a value is an id, a session's or a batch's, or null for none.
const isId = (value) => value === null || (typeof value === 'string' && value !== '');

// Whether a value is an event as journalEvents gives one.
const isEvent = (event) => typeof event?.repo === 'string' && event.repo !== ''
  && Number.isInteger(event.number) && event.number > 0
  && KINDS.includes(event.kind) && isId(event.session);

// Each op, with whether a request of it holds what the op needs beside its home.
const OPS = {
  events: ({ session, events }) => isId(session) && Array.isArray(events) && events.every(isEvent),
  start: () => true,
  line: ({ session, n, id }) => isId(session) && Number.isInteger(n) && n > 0 && isId(id),
};

/**
 * The request the one argument holds, or null for one that does not read (OPS).
 * @param {string[]} argv
 * @returns {{op: string, home: string, session?: string|null, events?: object[], n?: number, id?: string|null}|null}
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
  if (typeof request.home !== 'string' || request.home === '') return null;
  return OPS[request.op](request) ? request : null;
};

// The one JSON line of the answer: `{ notes }`, or `{}` with none.
const answer = (notes) => writeOut(`${JSON.stringify(notes.length > 0 ? { notes } : {})}\n`);

// Whether an event makes the plan's catch-up: a park of an issue the plan lists after the events,
// or a claim of one it listed before them, so a claim the events placed is read by nothing.
const catchesUp = (before, after, event) => batchIndexOf(after, event) !== -1
  && (event.kind === 'park' || (event.kind === 'claim' && batchIndexOf(before, event) !== -1));

/**
 * The events applied to the home plan (changePlan), then its catch-up
 * when it lists a park's or a listed claim's issue, GitHub asked with no lock
 * held (catchUpPlan); each of its lines one note.
 * @param {string} home
 * @param {string|null} session
 * @param {object[]} events
 * @returns {Promise<number>} the exit code; 1, said, when the events did not land (unchanged)
 */
const applied = async (home, session, events) => {
  const moved = await changePlan(home, (fresh) => ({ code: 0, plan: planAfterEvents(fresh, events, session) }));
  if (unchanged(home, moved, say)) return 1;
  const notes = [];
  if (events.some((event) => catchesUp(moved.before, moved.landed, event))) await catchUpPlan(home, (line) => notes.push(line));
  answer(notes);
  return 0;
};

/**
 * One request done: the events applied, a line's number blanked (blankLine), or a start's catch-up of the home
 * plan (catchUpPlan) and its open-issues file (catchUpOpenIssues) run at once, each of their lines one note,
 * a lock not taken, a plan that does not read and a list gh could not answer among them.
 * @param {{op: string, home: string, session?: string|null, events?: object[], n?: number, id?: string|null}} request
 * @returns {Promise<number>} the exit code
 */
const done = async ({
  op, home, session, events, n, id,
}) => {
  if (op === 'events') return applied(home, session, events);
  if (op === 'line') {
    const code = await blankLine(home, session, { n, id }, say);
    if (code === 0) answer([]);
    return code;
  }
  // Both at once, so their reads fit the prompt's wait on the feed; the plan's lines come first.
  const plan = [];
  const open = [];
  await Promise.all([catchUpPlan(home, (line) => plan.push(line)), catchUpOpenIssues(home, (line) => open.push(line))]);
  answer([...plan, ...open]);
  return 0;
};

/**
 * Do the request, or say why not: a home that has not opted in is refused, nothing made or written.
 * @param {string[]} argv
 * @returns {Promise<number>} 0 done; 1 a home not opted in, or an events or line run whose lock was not taken or
 *   whose plan or list would not read or write; 2 a bad request
 */
const main = async (argv) => {
  const request = requestOf(argv);
  if (request === null) {
    say(USAGE);
    return 2;
  }
  if (!optedIn(request.home)) {
    say(notOptedIn(request.home));
    return 1;
  }
  return done(request);
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
