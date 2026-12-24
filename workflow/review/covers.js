#!/usr/bin/env node
// workflow/review/covers.js (`workkit review covers`): the review the working diff
// still needs. `docs only`: every path changed counts as docs at a commit, so none.
// `covered`: every path the review marker holds (`workkit review mark full`, keyed on
// the repo root) and every path changed now is on disk as that full-panel review saw
// it, no time of any path read; a review past the marker sweep's 7 days counts as
// none. Else stale, an empty diff too, since commits are unseen. Docs only and
// covered exit 0, stale 1, a failed read 2.

const { repoRoot } = require('../lib/git');
const { sayAs } = require('../lib/say');
const { DAY_MS, MARKER_KEEP_DAYS } = require('../lib/lock');
const { readOrNull } = require('../lib/read');
const { home } = require('../lib/records');
const { diskChange } = require('../lib/tree-hash');
const { ioIn } = require('../lib/io');
const { outLine } = require('../public/lib');
const { generatedOf } = require('../../hooks/mods/generated.js');
const { fullReviewOf, reviewMarkerPath } = require('../../hooks/mods/markers.js');

const say = sayAs('review-covers');

/** A stdout line of the verb's own. */
const out = (text) => outLine(`review-covers: ${text}`);

/**
 * The verb: one stdout line for docs only, covered or stale, a stderr line for a failed read.
 * @returns {Promise<number>} the exit code
 */
const main = async () => {
  const root = repoRoot(process.cwd());
  if (root === null) {
    say('not inside a git repository, so there is no marker to read.');
    return 2;
  }

  const full = fullReviewOf(readOrNull(await reviewMarkerPath(root, home())));
  const now = diskChange(root, Object.keys(full?.held ?? {}));
  if (now === null) {
    say('could not list the working diff.');
    return 2;
  }
  // The marks are the disk's: a changed .gitattributes is code itself, so no diff marks its own files.
  const { docs } = await generatedOf(ioIn(process.env), root, now.changed);
  if (now.changed.length > 0 && docs.length === now.changed.length) {
    out('docs only');
    return 0;
  }

  if (full === null || Date.now() - full.ms > MARKER_KEEP_DAYS * DAY_MS) {
    out('stale: no full-panel marker');
    return 1;
  }
  if (now.changed.length === 0) {
    out('stale: no working diff');
    return 1;
  }
  const moved = Object.keys(now.entries).find((rel) => now.entries[rel] !== full.held[rel]);
  if (moved !== undefined) {
    out(`stale: ${moved}`);
    return 1;
  }
  out('covered');
  return 0;
};

if (require.main === module) {
  main().then((code) => { process.exitCode = code; });
}
