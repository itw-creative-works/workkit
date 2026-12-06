#!/usr/bin/env node
// workflow/batch/feed.js: the program the workflow:batch hook runs, never a verb. One JSON request, for an opted-in home,
// `{ op, home, session, events? }`: `events` moves every plan listing an event's issue under the plan lock (plansAfter),
// then catches up each plan listing a park's issue, or a claim's issue the plan listed before the events (catchUpPlans);
// `start` catches the home plan up the same way. Its answer is one JSON line, `notes` the owner's.
// Usage: node feed.js '{"op":"events"|"start","home":"<root>","session":"<id>"|null,"events":[...]}'

const { sayAs, writeOut } = require('../lib/say');
const { optedIn, rosterRoots, ROSTER_UNPARSED } = require('../lib/settings');
const {
  lockedRun, readPlan, writePlan, notOptedIn, unwritten, catchUpPlans,
} = require('./lib');
const { batchIndexOf, planText, plansAfter } = require('../../hooks/mods/batch.js');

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

// Every plan an event moves: the home's, then each roster repo's (rosterRoots),
// each once; a roster that does not parse adds none and is a note.
const planRoots = (home) => {
  const rostered = rosterRoots();
  const notes = rostered === null ? [`${ROSTER_UNPARSED}, so only this repo's plan was moved`] : [];
  return { roots: [home, ...(rostered ?? []).filter((root) => root !== home)], notes };
};

/**
 * Each root's plan read, changed by <change> and written whole when the change
 * moved it, the plan lock held; the first plan that does not read or write is
 * said, and nothing after it is written.
 * @param {string[]} roots
 * @param {function(object[]): object[]} change the plans, in the roots' order, to the new ones
 * @returns {object[]|null} the new plans, in the roots' order; null after a plan that did not read or write
 */
const movePlans = (roots, change) => {
  const plans = [];
  for (const root of roots) {
    try {
      plans.push(readPlan(root));
    } catch (err) {
      say(unwritten(root, err));
      return null;
    }
  }
  const after = change(plans);
  for (const [i, root] of roots.entries()) {
    try {
      if (planText(after[i]) !== planText(plans[i])) writePlan(root, after[i]);
    } catch (err) {
      say(unwritten(root, err));
      return null;
    }
  }
  return after;
};

// Whether an event makes a plan's catch-up: a park of an issue the plan lists after the events,
// or a claim of one it listed before them, so a claim the events placed is read by nothing.
const catchesUp = (before, after, event) => batchIndexOf(after, event) !== -1
  && (event.kind === 'park' || (event.kind === 'claim' && batchIndexOf(before, event) !== -1));

/**
 * The events applied under the plan lock, then the catch-up of each plan that
 * lists a park's or a listed claim's issue, GitHub asked with no lock held
 * (catchUpPlans); each of its lines one note.
 * @param {string} home
 * @param {string|null} session
 * @param {object[]} events
 * @returns {Promise<number>} the exit code
 */
const applied = async (home, session, events) => {
  const { roots, notes } = planRoots(home);
  let before = null;
  let after = null;
  const code = await lockedRun(say, () => {
    after = movePlans(roots, (plans) => {
      before = plans;
      return plansAfter(plans, events, session);
    });
    return after === null ? 1 : 0;
  });
  if (code !== 0) return code;
  const caught = roots.filter((_, i) => events.some((event) => catchesUp(before[i], after[i], event)));
  if (caught.length > 0) await catchUpPlans(caught, (line) => notes.push(line));
  answer(notes);
  return 0;
};

/**
 * One request done: the events applied, or a start's catch-up of the home plan
 * (catchUpPlans), each of its lines one note, a lock not taken and a plan that does not read among them.
 * @param {{op: string, home: string, session?: string|null, events?: object[]}} request
 * @returns {Promise<number>} the exit code
 */
const done = async ({
  op, home, session, events,
}) => {
  if (op === 'events') return applied(home, session, events);
  const notes = [];
  await catchUpPlans([home], (line) => notes.push(line));
  answer(notes);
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
