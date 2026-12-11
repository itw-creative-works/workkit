#!/usr/bin/env node
// workflow/batch/feed.js: the program the workflow:batch hook runs, never a verb. One JSON request, for an opted-in home,
// `{ op, home, session, events? }`: `events` moves the home plan, and no other, under the plan lock (planAfterEvents),
// then catches it up when it lists a park's issue, or a claim's issue it listed before the events (catchUpPlan);
// `start` catches the home plan up the same way and the open-issues file beside it (catchUpOpenIssues). Its answer is
// one JSON line, `notes` the owner's.
// Usage: node feed.js '{"op":"events"|"start","home":"<root>","session":"<id>"|null,"events":[...]}'

const { sayAs, writeOut } = require('../lib/say');
const { optedIn } = require('../lib/settings');
const {
  lockedRun, readPlan, writePlan, notOptedIn, unwritten, catchUpPlan, catchUpOpenIssues,
} = require('./lib');
const { batchIndexOf, planText, planAfterEvents } = require('../../hooks/mods/batch.js');

const USAGE = 'usage: feed.js \'{"op":"events"|"start","home":"<repo root>","session":"<id>"|null,"events":[...]}\'';
const OPS = ['events', 'start'];
const KINDS = ['claim', 'leave', 'park'];

const say = sayAs('batch');

// Whether a value is a session id or null.
const isSession = (value) => value === null || (typeof value === 'string' && value !== '');

// Whether a value is an event as journalEvents gives one.
const isEvent = (event) => typeof event?.repo === 'string' && event.repo !== ''
  && Number.isInteger(event.number) && event.number > 0
  && KINDS.includes(event.kind) && isSession(event.session);

/**
 * The request the one argument holds, or null for one that does not read; only `events` needs its session.
 * @param {string[]} argv
 * @returns {{op: string, home: string, session?: string|null, events?: object[]}|null}
 */
const requestOf = (argv) => {
  if (argv.length !== 1) return null;
  let request;
  try {
    request = JSON.parse(argv[0]);
  } catch {
    return null;
  }
  if (!OPS.includes(request?.op) || typeof request.home !== 'string' || request.home === '') return null;
  if (request.op === 'events' && !(isSession(request.session) && Array.isArray(request.events) && request.events.every(isEvent))) return null;
  return request;
};

// The one JSON line of the answer: `{ notes }`, or `{}` with none.
const answer = (notes) => writeOut(`${JSON.stringify(notes.length > 0 ? { notes } : {})}\n`);

/**
 * The home plan read, moved by the events and written whole when they moved
 * it, the plan lock held; a plan that does not read or write is said.
 * @param {string} home
 * @param {string|null} session
 * @param {object[]} events
 * @returns {{before: object, after: object}|null} the plan before and after; null for one that did not read or write
 */
const movePlan = (home, session, events) => {
  try {
    const before = readPlan(home);
    const after = planAfterEvents(before, events, session);
    if (planText(after) !== planText(before)) writePlan(home, after);
    return { before, after };
  } catch (err) {
    say(unwritten(home, err));
    return null;
  }
};

// Whether an event makes the plan's catch-up: a park of an issue the plan lists after the events,
// or a claim of one it listed before them, so a claim the events placed is read by nothing.
const catchesUp = (before, after, event) => batchIndexOf(after, event) !== -1
  && (event.kind === 'park' || (event.kind === 'claim' && batchIndexOf(before, event) !== -1));

/**
 * The events applied to the home plan under the plan lock, then its catch-up
 * when it lists a park's or a listed claim's issue, GitHub asked with no lock
 * held (catchUpPlan); each of its lines one note.
 * @param {string} home
 * @param {string|null} session
 * @param {object[]} events
 * @returns {Promise<number>} the exit code
 */
const applied = async (home, session, events) => {
  let moved = null;
  const code = await lockedRun(say, () => {
    moved = movePlan(home, session, events);
    return moved === null ? 1 : 0;
  });
  if (code !== 0) return code;
  const notes = [];
  if (events.some((event) => catchesUp(moved.before, moved.after, event))) await catchUpPlan(home, (line) => notes.push(line));
  answer(notes);
  return 0;
};

/**
 * One request done: the events applied, or a start's catch-up of the home plan
 * (catchUpPlan) and its open-issues file (catchUpOpenIssues) run at once, each of their lines one note,
 * a lock not taken, a plan that does not read and a list gh could not answer among them.
 * @param {{op: string, home: string, session?: string|null, events?: object[]}} request
 * @returns {Promise<number>} the exit code
 */
const done = async ({
  op, home, session, events,
}) => {
  if (op === 'events') return applied(home, session, events);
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
 * @returns {Promise<number>} 0 done; 1 a home not opted in, or an events run whose lock was not taken or
 *   whose plan would not read or write; 2 a bad request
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
