/**
 * workflow/standards/claims.js: the heals that read the open issues: stale
 * agent claims released, claimed specs flipped to building, and the check that
 * every open issue carries conforming labels. Each reads the label list the
 * sync kept (`run.labels`, labels.js); the two sweeps share one claimed list
 * (`run.claimed`).
 * Usage: const { sweepStaleClaims, flipClaimedSpecced, checkIssueLabels } = require('./claims');
 */

const { isFile } = require('../lib/lock');
const { readJsonOrNull } = require('../lib/read');
const { ok, warn } = require('../lib/voice');
const { flag } = require('./flag');
const { ghSaid } = require('../public/lib');
const { BUILDING } = require('../../hooks/mods/gh.js');
const {
  LABELS_JSON, ghRead, ghStep, memo, ghReadiness,
} = require('./labels');

// An agent's claim and how long it may sit idle before the heal releases it.
// The label is the claim; an assignee is a person's mark and never read as one.
const CLAIM_LABEL = 'agent:claimed';
const CLAIM_STALE_SECONDS = 86400;
// The pipeline state a release moves BUILDING back to: an unclaimed issue whose
// Spec is still written is specced, not building.
const SPECCED_LABEL = 'status:specced';

/** Whether a gh list of labels (or an issue's `labels`) names `name`. */
const hasLabel = (labels, name) => Array.isArray(labels) && labels.some((label) => label && label.name === name);

/** The issues of a gh answer, or none when it is no list. */
const issuesOf = (list) => (Array.isArray(list) ? list : []);

/**
 * The open issues carrying CLAIM_LABEL, with the fields both sweeps read,
 * listed once a heal and kept as `run.claimed`.
 * @param {{root: string, claimed?: object}} run
 * @returns {{ok: boolean, text: string, list: any, stderr: string}} ghRead's answer
 */
const claimedIssues = (run) => memo(run, 'claimed', () => ghRead(run, [
  'issue', 'list', '--state', 'open', '--label', CLAIM_LABEL, '--json', 'number,updatedAt,labels', '--limit', '1000',
]));

/**
 * Agent claims that went quiet are released. Only an answer from GitHub
 * licenses a write. The release takes CLAIM_LABEL off and leaves every
 * assignee; a building issue goes back to specced in the same edit.
 * @param {{root: string, labels?: object[]|null, needsAttention: boolean}} run
 */
const sweepStaleClaims = (run) => {
  if (ghReadiness(run) !== null) return;
  // Without the sync's answer the label may not exist here yet, and a query for
  // a label a repo does not have is not a failure worth reporting.
  if (!run.labels || !hasLabel(run.labels, CLAIM_LABEL)) return;
  // `gh issue edit` fails whole on a label the repo lacks, so a missing
  // SPECCED_LABEL releases without the flip.
  const canFlip = hasLabel(run.labels, SPECCED_LABEL);

  const read = claimedIssues(run);
  if (!read.ok) {
    flag(run, `claims: could not list the issues carrying ${CLAIM_LABEL}: ${ghSaid(read)}; every claim is left in place`);
    return;
  }
  const cutoff = Date.now() - CLAIM_STALE_SECONDS * 1000;
  const stale = issuesOf(read.list).filter((issue) => Date.parse(issue.updatedAt) < cutoff);

  let moved = 0;
  let failed = false;
  const unclaimed = new Set();
  for (const issue of stale) {
    const n = issue.number;
    const args = ['--remove-label', CLAIM_LABEL];
    // The status flip rides along in the same edit: two edits would leave a
    // window where the issue is unclaimed but still reads as in flight.
    const building = canFlip && hasLabel(issue.labels, BUILDING);
    if (building) args.push('--remove-label', BUILDING, '--add-label', SPECCED_LABEL);

    const released = ghStep(run, ['issue', 'edit', `${n}`, ...args]);
    if (!released.ok) {
      warn(`claims: could not release the stale claim on #${n}, left as it was: ${ghSaid(released)}`);
      failed = true;
      continue;
    }
    unclaimed.add(n);
    // The comment follows the release: a comment about a release that then
    // failed would record something that did not happen.
    let body = `Released by the standards stale-claim sweep: this issue carried ${CLAIM_LABEL} with no activity for 24 hours, so the label was cleared. Any assignee stays: an assignee is a person, never the claim. It is free to claim again.`;
    if (building) {
      body = `${body} It also went back from ${BUILDING} to ${SPECCED_LABEL}: the Spec is still written, the work is simply unclaimed; whatever partial progress exists is in this issue's own trail.`;
    }
    const commented = ghStep(run, ['issue', 'comment', `${n}`, '--body', body]);
    if (!commented.ok) {
      warn(`claims: released #${n} but could not comment on it: ${ghSaid(commented)}`);
    }
    moved += 1;
  }
  // A released issue carries no claim now, so the flip after this never reads it as one.
  run.claimed = { ...read, list: issuesOf(read.list).filter((issue) => !unclaimed.has(issue.number)) };

  if (failed) run.needsAttention = true;
  if (moved > 0) ok(`claims: released ${moved} stale ${CLAIM_LABEL} claim(s); idle for over 24 hours`);
};

/**
 * A claimed spec is work in flight: specced plus CLAIM_LABEL flips to
 * building; an assignee alone flips nothing. The release sweep runs first, so
 * the two never fight. A repo missing BUILDING or CLAIM_LABEL is left alone.
 * @param {{root: string, labels?: object[]|null, needsAttention: boolean}} run
 */
const flipClaimedSpecced = (run) => {
  if (ghReadiness(run) !== null) return;
  if (!run.labels || !hasLabel(run.labels, BUILDING) || !hasLabel(run.labels, CLAIM_LABEL)) return;

  const read = claimedIssues(run);
  if (!read.ok) {
    flag(run, `claims: could not list the issues carrying ${CLAIM_LABEL}: ${ghSaid(read)}; nothing was flipped`);
    return;
  }
  const claimed = issuesOf(read.list)
    .filter((issue) => hasLabel(issue.labels, SPECCED_LABEL) && hasLabel(issue.labels, CLAIM_LABEL));

  let moved = 0;
  let failed = false;
  for (const { number: n } of claimed) {
    const flipped = ghStep(run, [
      'issue', 'edit', `${n}`, '--remove-label', SPECCED_LABEL, '--add-label', BUILDING,
    ]);
    if (!flipped.ok) {
      const said = ghSaid(flipped);
      warn(`claims: could not flip #${n} to ${BUILDING}, left as it was: ${said}`);
      // The format gate's refusal waits for a rewrite, which no second heal makes, so it leaves the day done.
      if (!said.startsWith('spec-guard: BLOCKED')) failed = true;
      continue;
    }
    // The comment follows the edit: the trail records what happened.
    const body = `Flipped to ${BUILDING} by the standards sweep: this issue was ${SPECCED_LABEL} and carried ${CLAIM_LABEL}, which is a claim, so the work is in flight. If nobody is working on it, remove ${CLAIM_LABEL} and put ${SPECCED_LABEL} back.`;
    const commented = ghStep(run, ['issue', 'comment', `${n}`, '--body', body]);
    if (!commented.ok) {
      warn(`claims: flipped #${n} but could not comment on it: ${ghSaid(commented)}`);
    }
    moved += 1;
  }

  if (failed) run.needsAttention = true;
  if (moved > 0) ok(`claims: flipped ${moved} claimed ${SPECCED_LABEL} issue(s) to ${BUILDING}`);
};

/**
 * The open issues whose labels break the manifest's `exclusive` and
 * `required` groups: two from one exclusive group, or none from a required one.
 * @param {object[]} issues gh's `number,labels` answer
 * @param {object} manifest labels.json
 * @returns {string} each as `#N`, space-separated
 */
const nonconforming = (issues, manifest) => {
  const rules = Object.entries(manifest.groups)
    .filter(([, group]) => group.exclusive === true)
    .map(([key, group]) => ({ key, required: group.required === true }));
  return issues
    .filter((issue) => rules.some((rule) => {
      const n = (issue.labels || []).filter((label) => `${label.name}`.startsWith(`${rule.key}:`)).length;
      return n > 1 || (rule.required && n === 0);
    }))
    .map((issue) => `#${issue.number}`)
    .join(' ');
};

/**
 * Open issues carry conforming labels. A violation flags the run every
 * session until it is routed, since a captured issue can arrive unlabeled and
 * sit outside every queue. No gh or auth skips silently.
 * @param {{root: string, needsAttention: boolean}} run
 */
const checkIssueLabels = (run) => {
  if (!isFile(LABELS_JSON)) return;
  if (ghReadiness(run) !== null) return;
  const read = ghRead(run, ['issue', 'list', '--json', 'number,labels', '--limit', '1000']);
  if (!read.ok || read.text === '') return;
  const manifest = readJsonOrNull(LABELS_JSON);
  if (!manifest || !manifest.groups || !Array.isArray(read.list)) return;
  const bad = nonconforming(read.list, manifest);
  if (bad === '') return;
  flag(run, `issues: ${bad} missing a required status:/type: label or carrying two from one exclusive group; run the workkit:triage skill to route them`);
};

module.exports = { sweepStaleClaims, flipClaimedSpecced, checkIssueLabels };
