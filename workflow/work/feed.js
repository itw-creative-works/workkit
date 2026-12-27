#!/usr/bin/env node
// workflow/work/feed.js: the program the workflow:work hook runs, never a verb. One JSON request, for an opted-in repo
// root, `{ op, root, session, previous?, transcript?, clear? }`, each op under the batch plan's lock (workRequest):
// `start` takes the session's work folder (the one the previous session's marker names after a /clear, or that of the
// chat its transcript was forked from while it has no marker; its own marker's; else the only released one of the
// root's repo; a null root, a project whose repo has not opted in, takes no released one) and answers it; `keep` writes
// a held marker again; `end` releases the folder the session holds, deleting it when empty unless `clear` (a /clear's
// end, whose next start takes the folder back). Its answer is one JSON line.
// Usage: node feed.js '{"op":"start"|"keep"|"end","root":"<repo root>"|null,"session":"<id>","previous":"<id>"|null,"transcript":"<path>"|null,"clear":true|false}'

const { sayAs, writeOut } = require('../lib/say');
const { optedIn, notParticipating } = require('../lib/settings');
const { lockBusy } = require('../batch/lib');
const { forkedFrom } = require('./fork');
const { workRequest, NO_WORK } = require('./lib');

const USAGE = 'usage: feed.js \'{"op":"start"|"keep"|"end","root":"<repo root>"|null,"session":"<id>","previous":"<id>"|null,"transcript":"<path>"|null,"clear":true|false}\'';

const say = sayAs('work');

// Whether a value is a non-empty string.
const isText = (value) => typeof value === 'string' && value !== '';

/**
 * The request the one argument holds, or null for one that does not read; a null root is a start's alone.
 * @param {string[]} argv
 * @returns {{op: string, root: string|null, session: string, previous: string|null, transcript: string|null, clear: boolean}|null}
 */
const requestOf = (argv) => {
  if (argv.length !== 1) return null;
  let request;
  try {
    request = JSON.parse(argv[0]);
  } catch {
    return null;
  }
  if (!['start', 'keep', 'end'].includes(request?.op) || !isText(request.session)) return null;
  if (!isText(request.root) && !(request.op === 'start' && request.root === null)) return null;
  const {
    op, root, session, previous = null, transcript = null, clear = false,
  } = request;
  // A session start's event may carry an empty transcript path, which is no path to forkedFrom, never a bad request.
  if (transcript !== null && typeof transcript !== 'string') return null;
  return (previous === null || isText(previous)) && typeof clear === 'boolean' ? {
    op, root, session, previous, transcript, clear,
  } : null;
};

/**
 * Do the request, or say why not: a root that has not opted in is refused, nothing made or written.
 * @param {string[]} argv
 * @returns {Promise<number>} 0 done; 1 a root not opted in or a lock not taken; 2 a bad request
 * @throws {Error} a read or write of a marker or folder (workRequest), or a read of the transcript (forkedFrom), that
 *   fails, said as one line
 */
const main = async (argv) => {
  const request = requestOf(argv);
  if (request === null) {
    say(USAGE);
    return 2;
  }
  if (request.root !== null && !optedIn(request.root)) {
    say(notParticipating(request.root, NO_WORK));
    return 1;
  }
  // Read before the lock is taken, so a slow disk holds up no other chat.
  const answer = await workRequest({ ...request, forkedFrom: await forkedFrom(request.transcript, Date.now()) });
  if (answer === null) {
    say(lockBusy('no work folder was taken, kept or released'));
    return 1;
  }
  writeOut(`${JSON.stringify(answer)}\n`);
  return 0;
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (err) => {
    say(err?.message ?? String(err));
    process.exitCode = 1;
  });
}
