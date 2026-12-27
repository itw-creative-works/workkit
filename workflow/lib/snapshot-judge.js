/**
 * workflow/lib/snapshot-judge.js: whether a red-proof snapshot is still needed,
 * CJS: while any issue it was taken for is open short of status:complete, and
 * whenever that cannot be answered. The daily sweep also hands it an age: past that, only an
 * issue being built, or one with no answer, still needs the snapshot. The one judge a release, a
 * replacing claim and that sweep ask (lib/snapshot.js), which also reads what it records here.
 * Usage: const { issuesFile, claimedAt, recordedIn, placeIn, openAmong, snapshotVerdict } = require('./snapshot-judge');
 */

const fs = require('fs');
const path = require('path');
const { readOrNull, gone } = require('./read');
const { DAY_MS, MARKER_KEEP_DAYS } = require('./lock');
const { ghIssues } = require('../public/lib');
const { BUILDING } = require('../../hooks/mods/gh.js');
const { issueStage, unpassedOf } = require('../../hooks/mods/proof.js');

/** A snapshot's list of the issues it was taken for, one number a line. */
const issuesFile = (dir) => path.join(dir, 'issues');

/** The time of the snapshot's last claim, its list's, in ms; undefined with no list. */
const claimedAt = (dir) => fs.statSync(issuesFile(dir), { throwIfNoEntry: false })?.mtimeMs;

/**
 * The issue numbers a snapshot's `issues` file records, one a line; none for a file that cannot be read.
 * @param {string} dir the snapshot's folder
 * @returns {string[]}
 */
const recordedIn = (dir) => (readOrNull(issuesFile(dir)) ?? '').split('\n').map((line) => line.trim()).filter(Boolean);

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

/** Whether the snapshot's last claim is over `days` days old; one with no list has no last claim. */
const isUnclaimed = (dir, days) => claimedAt(dir) < Date.now() - days * DAY_MS;

/**
 * Whether the snapshot at <dir> stays, and why it stays or goes. It goes once every issue it records is done, or once
 * its repo folder is gone while the folder above it stands and no claim came for MARKER_KEEP_DAYS, since a moved folder may come back.
 * With `days` it also goes once nobody claimed it for that long, unless an issue of it is at status:building or was not read.
 * @param {string} dir
 * @param {string|null} root its repo's root, null when nothing says which repo it is
 * @param {number|null} [days] the age limit, which the daily cleanup alone gives (snapshotDays); null for none
 * @returns {Promise<{stays: boolean, why: string}>}
 */
const snapshotVerdict = async (dir, root, days = null) => {
  const standing = root === null ? null : stands(root);
  // Both gone may be a disk that is not mounted.
  if (standing === false && stands(path.dirname(root))) return { stays: !isUnclaimed(dir, MARKER_KEEP_DAYS), why: 'its repo is gone' };
  if (!standing) return { stays: true, why: 'its repo is not known' };
  const isOld = days !== null && isUnclaimed(dir, days);
  const tooOld = { stays: false, why: `nobody claimed it for ${days} days` };
  const numbers = recordedIn(dir);
  // A list that cannot be read may name an issue being built.
  if (numbers.length === 0) return isOld && readOrNull(issuesFile(dir)) !== null ? tooOld : { stays: true, why: 'it names no issue' };
  const open = await openAmong(numbers, root, placeIn(dir).repo);
  if (open.length === 0) return { stays: false, why: 'its issues are done' };
  const holding = isOld ? open.filter(({ stage }) => stage === null || stage === BUILDING) : open;
  return holding.length === 0 ? tooOld : { stays: true, why: holding[0].why };
};

module.exports = {
  issuesFile, claimedAt, recordedIn, placeIn, openAmong, snapshotVerdict,
};
