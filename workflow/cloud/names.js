/**
 * workflow/cloud/names.js: a cloud test run's id and the names of its branches on
 * the home repo (docs/tests.md § A run in the cloud), which the sender and the
 * machine a part is tested on share.
 * Usage: const { RUN_ID, newRun, sentBranch, partBranch, runOfBranch } = require('./names');
 */

const crypto = require('crypto');
const { savedRunId } = require('../../hooks/mods/workkit-guard.js');

// A run's id: the UTC time to the millisecond, then six hex digits.
const ID = String.raw`(\d{8}T\d{9}Z-[0-9a-f]{6})`;
const RUN_ID = new RegExp(`^${ID}$`);

/** The id of a run that starts at a time, now by default, so two compare by their times. */
const newRun = (at = Date.now()) => savedRunId(new Date(at), crypto.randomBytes(3).toString('hex'));

/** The branch a run is sent on. */
const sentBranch = (run) => `workkit-test/${run}`;

/** The branch one part's result comes back on: a Claude session may push to `claude/` alone, and no other cloud minds. */
const partBranch = (run, index) => `claude/workkit-test-${run}-${index}`;

const BRANCH = new RegExp(`^(?:${sentBranch(ID)}|${partBranch(ID, String.raw`(\d+)`)})$`);

/** The run and the part a branch of those two names is for, `{ run, index }`: no index for the sent one, neither for any other name. */
const runOfBranch = (branch) => {
  const [, sent, part, index] = BRANCH.exec(branch) ?? [];
  return { run: sent ?? part, index: index && Number(index) };
};

module.exports = {
  RUN_ID, newRun, sentBranch, partBranch, runOfBranch,
};
