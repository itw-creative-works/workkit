#!/usr/bin/env node
// workflow/review/covers.js (`workkit review covers`): does a full-panel review
// cover the working diff? The full-panel time the review marker holds
// (`workkit review mark full`, keyed on the repo root), none past the marker
// sweep's 7 days, must be newer than every modified, staged and untracked path,
// and than the folder a deleted path left. An empty diff is stale, since commits
// are unseen. Covered exits 0, stale 1, a failed read 2.

const fs = require('fs');
const { repoRoot } = require('../lib/git');
const { sayAs } = require('../lib/say');
const { DAY_MS, MARKER_KEEP_DAYS } = require('../lib/lock');
const { readOrNull } = require('../lib/read');
const { home } = require('../lib/records');
const { workingPaths } = require('../lib/snapshot');
const { outLine } = require('../public/lib');
const { reviewFullMs, reviewMarkerPath } = require('../../hooks/mods/markers.js');

const say = sayAs('review-covers');

/** A stdout line of the verb's own. */
const out = (text) => outLine(`review-covers: ${text}`);

/** A path's mtime in whole seconds, the path itself if a link, 0 when unreadable. */
const mtimeS = (file) => {
  try {
    return Math.floor(fs.lstatSync(file).mtimeMs / 1000);
  } catch {
    return 0;
  }
};

/** The path itself, or its nearest folder still standing when it is gone. */
const standing = (root, rel) => {
  let at = `${root}/${rel}`;
  while (!fs.existsSync(at) && at !== root) at = at.slice(0, at.lastIndexOf('/'));
  return at;
};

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

  const fullMs = reviewFullMs(readOrNull(await reviewMarkerPath(root, home())));
  if (fullMs === null || Date.now() - fullMs > MARKER_KEEP_DAYS * DAY_MS) {
    out('stale: no full-panel marker');
    return 1;
  }
  const marked = Math.floor(fullMs / 1000);

  const list = workingPaths(root);
  if (list === null) {
    say('could not list the working diff.');
    return 2;
  }
  const paths = list.toString('utf8').split('\0').slice(0, -1);

  if (paths.length === 0) {
    out('stale: no working diff');
    return 1;
  }
  for (const rel of paths) {
    // An edit in the full-panel time's own second may postdate it.
    if (mtimeS(standing(root, rel)) >= marked) {
      out(`stale: ${rel}`);
      return 1;
    }
  }
  out('covered');
  return 0;
};

if (require.main === module) {
  main().then((code) => { process.exitCode = code; });
}
