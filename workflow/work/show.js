#!/usr/bin/env node
// workflow/work/show.js (`workkit work show`): print the repo's work folders, one line each (folderLine in
// hooks/mods/work.js), `<work> [<holder>]: <its first ## Active line>`, the holder `held by this chat`, `held by
// another chat` or `released`; a repo with none is `work: no work folder`. It reads and writes nothing else.

const { sayAs, writeOut } = require('../lib/say');
const { repoRoot } = require('../lib/git');
const { participatingRoot } = require('../lib/settings');
const { sessionOf } = require('../batch/lib');
const { workFoldersOf, NO_WORK } = require('./lib');
const { sessionKey } = require('../../hooks/mods/markers.js');
const { folderLine } = require('../../hooks/mods/work.js');

const USAGE = 'usage: workkit work show';

const say = sayAs('work');

/**
 * The lines the folders print, pure.
 * @param {Array<{work: string, holder: string|null, active: string|null}>} folders workFoldersOf's
 * @param {string|null} key this chat's session key, null outside a chat
 * @returns {string[]}
 */
const shown = (folders, key) => (folders.length === 0 ? ['work: no work folder'] : folders.map((entry) => folderLine(entry, key)));

/**
 * Print the folders of the repo holding the cwd.
 * @param {string[]} argv
 * @returns {number} the exit code
 */
const main = (argv) => {
  if (argv.length !== 0) {
    say(USAGE);
    return 2;
  }
  const root = participatingRoot(repoRoot(process.cwd()), NO_WORK, say);
  if (root === null) return 1;
  const session = sessionOf();
  for (const line of shown(workFoldersOf(root), session ? sessionKey(session) : null)) writeOut(`${line}\n`);
  return 0;
};

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
