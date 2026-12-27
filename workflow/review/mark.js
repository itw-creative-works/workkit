#!/usr/bin/env node
// workflow/review/mark.js (`workkit review mark [full]`): record that the
// workkit:review skill ran on this repo in the one review marker, keyed on the
// repo root, and print its path. `full` (the whole panel ran) writes the time now
// and what the disk holds unlike HEAD as its text, which covers.js reads; a light
// run keeps the text it holds.

const { repoRoot } = require('../lib/git');
const { sayAs } = require('../lib/say');
const { writeMarker } = require('../lib/lock');
const { readIfThere } = require('../lib/read');
const { errorStop } = require('../lib/platform');
const { home } = require('../lib/records');
const { diskChange } = require('../lib/tree-hash');
const { reviewMarkerPath } = require('../../hooks/mods/markers.js');

const say = sayAs('review-marker');

/**
 * The text a full review leaves, the one line fullReviewOf reads back.
 * @param {string} root the repo root
 * @returns {string|null} null when the working diff cannot be listed
 */
const fullText = (root) => {
  const seen = diskChange(root);
  return seen === null ? null : JSON.stringify({ ms: Date.now(), held: seen.entries });
};

/**
 * Write the review marker, its text what the full panel saw with `full`, else
 * the text it already holds, and print its path once written.
 * @param {string[]} argv the verb's arguments
 * @returns {Promise<number>} the exit code
 * @throws {Error} a marker that is there but cannot be read, left as it is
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
  const text = arg === 'full' ? fullText(root) : readIfThere(marker) ?? '';
  if (text === null) {
    say('could not list the working diff, so no full review was recorded; workkit review mark records the review alone');
    return 1;
  }
  writeMarker(marker, home(), text);
  process.stdout.write(`${marker}\n`);
  return 0;
};

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (err) => {
    process.exitCode = errorStop(err, (e) => `review-marker: ${e.message}`);
  });
}
