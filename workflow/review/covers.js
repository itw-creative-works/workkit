#!/usr/bin/env node
// workflow/review/covers.js (`workkit review covers`): does a full-panel review
// cover the working diff? Every path the review marker holds (`workkit review mark
// full`, keyed on the repo root) and every path changed now must be on disk as that
// review saw it, no time of any path read; a review past the marker sweep's 7 days
// counts as none. An empty diff is stale, since commits are unseen. Covered exits
// 0, stale 1, a failed read 2.

const { repoRoot } = require('../lib/git');
const { sayAs } = require('../lib/say');
const { DAY_MS, MARKER_KEEP_DAYS } = require('../lib/lock');
const { readOrNull } = require('../lib/read');
const { home } = require('../lib/records');
const { diskChange } = require('../lib/tree-hash');
const { outLine } = require('../public/lib');
const { fullReviewOf, reviewMarkerPath } = require('../../hooks/mods/markers.js');

const say = sayAs('review-covers');

/** A stdout line of the verb's own. */
const out = (text) => outLine(`review-covers: ${text}`);

/**
 * The verb: one stdout line for covered or stale, a stderr line for a failed read.
 * @returns {Promise<number>} the exit code
 */
const main = async () => {
  const root = repoRoot(process.cwd());
  if (root === null) {
    say('not inside a git repository, so there is no marker to read.');
    return 2;
  }

  const full = fullReviewOf(readOrNull(await reviewMarkerPath(root, home())));
  if (full === null || Date.now() - full.ms > MARKER_KEEP_DAYS * DAY_MS) {
    out('stale: no full-panel marker');
    return 1;
  }

  const now = diskChange(root, Object.keys(full.held));
  if (now === null) {
    say('could not list the working diff.');
    return 2;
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
