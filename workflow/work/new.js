#!/usr/bin/env node
// workflow/work/new.js (`workkit work new <work>`): make the work folder `.workkit/state/<work>/` with its session.md
// seeded from the fixed template, held by this chat (workRequest's `new`), the folder the chat held released first, and
// deleted when it holds nothing. A folder there with no session.md is seeded, its other files kept. A name off the rule
// (workNameRefusal) or a folder whose session.md is there is refused, nothing made.

const fs = require('fs');
const path = require('path');
const { sayAs, writeOut } = require('../lib/say');
const { nativePath, unreadPathStop } = require('../lib/platform');
const { lockBusy } = require('../batch/lib');
const { chatCall, releasedLines, workRequest } = require('./lib');
const { workNameRefusal } = require('../../hooks/mods/work.js');

const USAGE = 'usage: workkit work new <work>';
// The session.md every new folder is seeded from.
const TEMPLATE = path.join(__dirname, '..', 'templates', 'session.md');

const say = sayAs('work');

/**
 * Make the folder and hold it, or say why not.
 * @param {string[]} argv
 * @returns {Promise<number>} the exit code
 */
const main = async (argv) => {
  if (argv.length !== 1) {
    say(USAGE);
    return 2;
  }
  const [work] = argv;
  const refusal = workNameRefusal(work);
  if (refusal) {
    say(`${refusal}; nothing was made`);
    return 1;
  }
  const call = chatCall('new', say);
  if (call === null) return 1;
  const made = await workRequest({
    op: 'new', root: call.root, session: call.session, work,
  }, fs.readFileSync(TEMPLATE, 'utf8'));
  if (made === null) {
    say(lockBusy('nothing was made'));
    return 1;
  }
  if (made.exists) {
    say(`${nativePath(made.exists)} is there already; a folder holding a session.md is continued with workkit work take ${work}; nothing was made`);
    return 1;
  }
  for (const line of [...releasedLines(made.released), `this chat holds the new work folder ${work}: ${nativePath(made.folder)}`]) writeOut(`${line}\n`);
  return 0;
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (err) => { process.exitCode = unreadPathStop(err); });
}
