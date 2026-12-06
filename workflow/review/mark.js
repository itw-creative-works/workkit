#!/usr/bin/env node
// workflow/review/mark.js (`workkit review mark [full]`): record that the
// workkit:review skill ran on this repo in the one review marker, keyed on the
// repo root, and print its path. `full` (the whole panel ran) writes the time
// now as its text, which covers.js reads; a light run keeps the text it holds.

const { repoRoot } = require('../lib/git');
const { sayAs } = require('../lib/say');
const { writeMarker } = require('../lib/lock');
const { readOrNull } = require('../lib/read');
const { home } = require('../lib/records');
const { reviewMarkerPath } = require('../../hooks/mods/markers.js');

const say = sayAs('review-marker');

/**
 * Write the review marker, its text the full panel's time with `full`, else
 * the text it already holds, and print its path once written.
 * @param {string[]} argv the verb's arguments
 * @returns {Promise<number>} the exit code
 */
const main = async ([arg = '']) => {
  const root = repoRoot(process.cwd());
  if (root === null) {
    say('not inside a git repository, so there is no repo to key the marker to.');
    return 1;
  }
  if (arg !== '' && arg !== 'full') {
    say(`unknown argument ${arg} (usage: workkit review mark [full])`);
    return 1;
  }
  const marker = await reviewMarkerPath(root, home());
  writeMarker(marker, home(), arg === 'full' ? String(Date.now()) : readOrNull(marker) ?? '');
  process.stdout.write(`${marker}\n`);
  return 0;
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
