#!/usr/bin/env node
// workflow/work/feed.js: the program the workflow:work hook runs, never a verb. One JSON request, each op under the
// batch plan's lock (workRequest), one JSON line back: `start` takes the session's work folder (docs/hooks.md §
// workflow:work, the take), `at` the moment the chat was opened, null for now; `keep` writes a held marker again; `end`
// releases the folder the session holds, deleting it when empty unless `clear` (a /clear's end, whose next session takes
// it back). `keep` and `end` name the held folder's repo root, which must have opted in; a start's repos are its markers'.
// Usage: node feed.js '{"op":"start","session":"<id>","previous":"<id>"|null,"transcript":"<path>"|null,"at":<ms>|null}'
//        node feed.js '{"op":"keep"|"end","root":"<repo root>","session":"<id>","clear":true|false}'

const { sayAs, writeOut } = require('../lib/say');
const { optedIn, notParticipating } = require('../lib/settings');
const { lockBusy } = require('../batch/lib');
const { forkedFrom } = require('./fork');
const { workRequest, NO_WORK } = require('./lib');

const USAGE = 'usage: feed.js \'{"op":"start","session":"<id>","previous":"<id>"|null,"transcript":"<path>"|null,"at":<ms>|null}\' or \'{"op":"keep"|"end","root":"<repo root>","session":"<id>","clear":true|false}\'';

const say = sayAs('work');

// Whether a value is a non-empty string.
const isText = (value) => typeof value === 'string' && value !== '';

/**
 * The request the one argument holds, or null for one that does not read; `keep` and `end` need a root, a start reads none.
 * @param {string[]} argv
 * @returns {{op: string, root?: string, session: string, previous: string|null, transcript: string|null, at: number|null, clear: boolean}|null}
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
  if (request.op !== 'start' && !isText(request.root)) return null;
  const {
    op, root, session, previous = null, transcript = null, at = null, clear = false,
  } = request;
  // A session start's event may carry an empty transcript path, which is no path to forkedFrom, never a bad request.
  if (transcript !== null && typeof transcript !== 'string') return null;
  if (at !== null && !Number.isFinite(at)) return null;
  return (previous === null || isText(previous)) && typeof clear === 'boolean' ? {
    op, root, session, previous, transcript, at, clear,
  } : null;
};

/**
 * Do the request, or say why not: a `keep`'s or an `end`'s root that has not opted in is refused, nothing made or written.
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
  if (request.op !== 'start' && !optedIn(request.root)) {
    say(notParticipating(request.root, NO_WORK));
    return 1;
  }
  // Read before the lock is taken, so a slow disk holds up no other chat.
  const answer = await workRequest({ ...request, forkedFrom: await forkedFrom(request.transcript, request.at ?? Date.now()) });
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
