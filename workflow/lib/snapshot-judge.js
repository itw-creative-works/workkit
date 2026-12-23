/**
 * workflow/lib/snapshot-judge.js: whether a red-proof snapshot is still needed,
 * CJS: while any issue it was taken for is open short of status:complete, and
 * whenever that cannot be answered. The one judge a release, a replacing claim
 * and the daily sweep ask (lib/snapshot.js), which also reads what it records here.
 * Usage: const { recordedIn, placeIn, openAmong, whyKept } = require('./snapshot-judge');
 */

const fs = require('fs');
const path = require('path');
const { readOrNull, gone } = require('./read');
const { DAY_MS, MARKER_KEEP_DAYS } = require('./lock');
const { ghIssues } = require('../public/lib');
const { issueStage, unpassedOf } = require('../../hooks/mods/proof.js');

/**
 * The issue numbers a snapshot's `issues` file records, one a line; none for a file that cannot be read.
 * @param {string} dir the snapshot's folder
 * @returns {string[]}
 */
const recordedIn = (dir) => (readOrNull(path.join(dir, 'issues')) ?? '').split('\n').map((line) => line.trim()).filter(Boolean);

/**
 * The root and the repo a snapshot's `repo` file records, one a line.
 * @param {string} dir the snapshot's folder
 * @returns {{root: string|null, repo: string}} `root` null with no such file; `repo` owner/name, '' for the root's own
 */
const placeIn = (dir) => {
  const [root, repo = ''] = (readOrNull(path.join(dir, 'repo')) ?? '').split('\n');
  return { root: root || null, repo };
};

/**
 * The issues among <numbers> not done, or that GitHub does not answer for, from one issues read (ghIssues).
 * @param {string[]} numbers
 * @param {string} root the repo root the read runs in
 * @param {string} repo the repo they are in, owner/name; '' for the root's own
 * @returns {Promise<{number: string, stage: string|null, why: string}[]>} `stage` issueStage's, null for an issue not read; `why` the line saying so
 */
const openAmong = async (numbers, root, repo) => (await ghIssues(numbers, 'url,state,labels', root, repo)).flatMap(({ number, error, ...issue }) => {
  if (error !== undefined) return [{ number, stage: null, why: `#${number} could not be read: ${error}` }];
  const stage = issueStage(issue);
  const why = unpassedOf(number, stage);
  return why === null ? [] : [{ number, stage, why }];
});

/** Whether <dir> is there: null when that cannot be read, as under a folder this user may not enter. */
const stands = (dir) => {
  try {
    fs.statSync(dir);
    return true;
  } catch (err) {
    return gone(err) ? false : null;
  }
};

/**
 * Why the snapshot at <dir> stays, or null for a leftover: every issue it records is done, or its repo
 * folder is gone while the folder above it stands and no claim came for MARKER_KEEP_DAYS, since a moved folder may come back.
 * @param {string} dir
 * @param {string|null} root its repo's root, null when nothing says which repo it is
 * @returns {Promise<string|null>}
 */
const whyKept = async (dir, root) => {
  const standing = root === null ? null : stands(root);
  // Both gone may be a disk that is not mounted.
  if (standing === false && stands(path.dirname(root))) {
    const claimed = fs.statSync(path.join(dir, 'issues'), { throwIfNoEntry: false })?.mtimeMs;
    return claimed < Date.now() - MARKER_KEEP_DAYS * DAY_MS ? null : 'its repo is gone';
  }
  if (!standing) return 'its repo is not known';
  const numbers = recordedIn(dir);
  if (numbers.length === 0) return 'it names no issue';
  return (await openAmong(numbers, root, placeIn(dir).repo))[0]?.why ?? null;
};

module.exports = {
  recordedIn, placeIn, openAmong, whyKept,
};
