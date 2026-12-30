#!/usr/bin/env node
// workflow/work/take.js (`workkit work take <work>`): this chat holds the work folder <work> (workRequest's `take`), the
// folder it held released first, and deleted when it holds nothing. A folder another chat holds moves here: that chat's
// marker turns `held: false`, and its next prompt says it holds none. Run on the manager's own match of a released
// folder, or on the owner's naming; a folder another chat holds is taken on the owner's naming alone. Its last line
// names the folder's session.md as the file to read first, where it holds text, since no start hands that file over.

const { sayAs, writeOut } = require('../lib/say');
const { nativePath, unreadPathStop } = require('../lib/platform');
const { readOrNull } = require('../lib/read');
const { lockBusy } = require('../batch/lib');
const { chatCall, releasedLines, workRequest } = require('./lib');
const { contentLineCount } = require('../../hooks/mods/text.js');
const { sessionFileOf, workNameRefusal } = require('../../hooks/mods/work.js');

const USAGE = 'usage: workkit work take <work>';

const say = sayAs('work');

/**
 * Hold the folder, or say why not.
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
    say(refusal);
    return 1;
  }
  const call = chatCall('take', say);
  if (call === null) return 1;
  const taken = await workRequest({
    op: 'take', root: call.root, session: call.session, work,
  });
  if (taken === null) {
    say(lockBusy('no folder changed hands'));
    return 1;
  }
  if (taken.absent) {
    say(`there is no work folder ${work} in ${nativePath(call.root)}; start it with workkit work new ${work}`);
    return 1;
  }
  if (taken.already) {
    writeOut(`this chat holds the work folder ${work} already\n`);
    return 0;
  }
  const moved = taken.from ? [`took ${work} from the chat ${taken.from}, which now holds none`] : [];
  const notes = sessionFileOf(taken.folder);
  const read = contentLineCount(readOrNull(notes) ?? '') > 0 ? [`read ${nativePath(notes)} first: it says where this work stands`] : [];
  for (const line of [...releasedLines(taken.released), ...moved, `this chat holds the work folder ${work}: ${nativePath(taken.folder)}`, ...read]) writeOut(`${line}\n`);
  return 0;
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (err) => { process.exitCode = unreadPathStop(err); });
}
