/**
 * workflow/standards/labels.js: the heals that talk to GitHub about the repo
 * itself: branch protection (best effort), the label sync from labels.json, and
 * the public pairing: its key, the status labels on the public repo, the mirror
 * sweep. The sync's answer is kept as `run.labels`, the public repo as
 * `run.publicRepo`, since the claim sweeps (claims.js) and the mirror read them.
 * Usage: const { ensureBranchProtection, readProtection, swapRequiredTestCheck, syncLabels } = require('./labels');
 */

const path = require('path');
const { gitIn, defaultBranch } = require('../lib/git');
const { isFile } = require('../lib/lock');
const { nativePath } = require('../lib/platform');
const { readJsonOrNull } = require('../lib/read');
const { isKitCheckout } = require('../lib/repo');
const { spawnSync, onPath } = require('../lib/run');
const { writeErr } = require('../lib/say');
const { settingsAt } = require('../lib/settings');
const { spin } = require('../lib/spin');
const {
  ok, skip, warn, warnLines,
} = require('../lib/voice');
const { SLUG_RE, runGh, ghSaid } = require('../public/lib');
const { CALLER, CALLER_CHECK, carriesCaller } = require('../ship/caller');
const { flag } = require('./flag');
const { chomp } = require('../../hooks/mods/text.js');

const LABELS_JSON = path.join(__dirname, '..', 'labels.json');
const MIRROR = path.join(__dirname, '..', 'public', 'mirror.js');

/**
 * gh run in the repo, `input` its stdin when given. Its output is captured,
 * so it prints no wait line.
 * @param {{root: string}} run
 * @param {string[]} args
 * @param {string} [input]
 * @returns {{ok: boolean, stdout: string, stderr: string}}
 */
const ghStep = (run, args, input) => runGh(args, { cwd: run.root, input });

/**
 * A gh read: `text` its stdout less trailing newlines, `list` the JSON in it,
 * or null when it holds none.
 * @param {{root: string}} run
 * @param {string[]} args
 * @returns {{ok: boolean, text: string, list: any}}
 */
const ghRead = (run, args) => {
  const res = ghStep(run, args);
  const text = chomp(res.stdout);
  let list = null;
  try {
    list = JSON.parse(text);
  } catch {
    list = null;
  }
  return { ok: res.ok, text, list };
};

/**
 * Whether the repo can talk to GitHub: null when gh is on PATH, signed in, and
 * the repo has an origin; else why not, in syncLabels's words, and whether that
 * is the repo being local-only by design rather than a gh to fix.
 * @param {{root: string}} run
 * @returns {{reason: string, localOnly: boolean}|null}
 */
const ghReadiness = (run) => {
  if (onPath('gh') === null) return { reason: 'gh not installed', localOnly: false };
  if (!ghStep(run, ['auth', 'status']).ok) return { reason: 'gh not authenticated', localOnly: false };
  if (gitIn(run.root, ['remote', 'get-url', 'origin'], { stdio: 'ignore' }).status !== 0) return { reason: 'no origin remote', localOnly: true };
  return null;
};

/**
 * The read both protection writes start from: the repo's full name, its
 * default branch, and gh's answer for that branch's protection.
 * @param {{root: string}} run
 * @returns {{repo: string, branch: string, probe: {ok: boolean, stdout: string, stderr: string}}|null}
 *   null when gh cannot talk to GitHub, or the full name or the default branch does not read
 */
const readProtection = (run) => {
  if (ghReadiness(run) !== null) return null;
  const read = ghStep(run, ['api', 'repos/{owner}/{repo}', '-q', '.full_name']);
  if (!read.ok) return null;
  const repo = chomp(read.stdout);
  // The heal's one gh wait a person sees: every other call's output is captured.
  const branch = spin('reading the default branch', () => defaultBranch(run.root));
  if (!repo || !branch) return null;
  const probe = ghStep(run, ['api', `repos/${repo}/branches/${branch}/protection`]);
  return { repo, branch, probe };
};

/**
 * Whether the repo's workkit-checks.yml at `ref` on GitHub carries the kit's
 * caller (carriesCaller), in the kit's own checkout its local form too; a read that fails is no.
 * @param {{root: string}} run
 * @param {string} repo the repo's full name
 * @param {string} ref the branch the caller is looked for on
 * @returns {boolean}
 */
const carriesCallerAt = (run, repo, ref) => {
  const read = ghStep(run, [
    'api', `repos/${repo}/contents/${CALLER}?ref=${encodeURIComponent(ref)}`, '-H', 'Accept: application/vnd.github.raw+json',
  ]);
  return read.ok && carriesCaller(read.stdout, isKitCheckout(run.root));
};

/**
 * A required `test` on `branch` becomes CALLER_CHECK once `ref` carries the
 * caller, all else kept; the JSON read from the probe's first `{` line.
 * @param {{root: string, needsAttention: boolean}} run
 * @param {string} repo the repo's full name
 * @param {string} branch the protected branch, the default one
 * @param {string} probe gh's answer for the branch's protection
 * @param {string} ref the branch the caller is looked for on
 * @returns {'none'|'waiting'|'swapped'|'refused'} none: nothing requires `test`;
 *   waiting: `ref` does not carry the caller yet; swapped or refused: one line said which
 */
const swapRequiredTestCheck = (run, repo, branch, probe, ref) => {
  const at = probe.search(/^\{/m);
  let protection;
  try {
    protection = JSON.parse(at < 0 ? '' : probe.slice(at));
  } catch {
    return 'none';
  }
  const required = protection && protection.required_status_checks;
  if (required === null || required === undefined || required === false) return 'none';
  const listed = required.checks ?? (required.contexts ?? []).map((context) => ({ context }));
  if (!Array.isArray(listed) || !listed.some((c) => c.context === 'test')) return 'none';
  const checks = [];
  for (const c of listed) {
    const swapped = c.context === 'test' ? { ...c, context: CALLER_CHECK } : { ...c };
    if (swapped.app_id === null || swapped.app_id === undefined) delete swapped.app_id;
    if (!checks.some((kept) => kept.context === swapped.context)) checks.push(swapped);
  }
  // Until the caller is on the branch, its pushes still report `test`.
  if (!carriesCallerAt(run, repo, ref)) return 'waiting';
  const patched = ghStep(run, [
    'api', '-X', 'PATCH', `repos/${repo}/branches/${branch}/protection/required_status_checks`, '--input', '-',
  ], JSON.stringify({ checks }));
  if (patched.ok) {
    ok(`protection: ${branch} now requires ${CALLER_CHECK} in place of test, the check the kit's caller reports`);
    return 'swapped';
  }
  flag(run, `protection: ${branch} still requires test, which the kit's caller reports as ${CALLER_CHECK}, so merges wait on it; swap it in the branch protection settings`);
  return 'refused';
};

/**
 * Branch protection, best effort, never a failure: it needs admin, and free
 * plans protect only public repos, so every miss is a quiet skip. A new
 * protection requires the check the default branch reports; an existing one is
 * left as found, but for the one check the caller renamed, swapped once the
 * default branch carries the caller and said to wait until then, a warning that
 * never flags the run.
 * @param {{root: string, needsAttention: boolean}} run
 */
const ensureBranchProtection = (run) => {
  const read = readProtection(run);
  if (read === null) return;
  const { repo, branch, probe } = read;

  // Only an explicit "not protected" answer may lead to a PUT: any other
  // failure is indistinguishable from "protected but unreadable".
  if (probe.ok) {
    const swap = swapRequiredTestCheck(run, repo, branch, probe.stdout, branch);
    if (swap === 'none') skip(`protection: ${branch} already protected`);
    if (swap === 'waiting') warn(`protection: ${branch} keeps requiring test until the kit's caller is on ${branch}; the heal after that, or the ship of a pull request that brings the caller, swaps it for ${CALLER_CHECK}`);
    return;
  }
  const said = `${probe.stdout}${probe.stderr}`;
  if (!said.includes('Branch not protected') && !said.includes('HTTP 404')) return;
  // Until the caller is on the branch, its pushes still report `test`.
  const asked = carriesCallerAt(run, repo, branch) ? CALLER_CHECK : 'test';
  const payload = JSON.stringify({
    required_status_checks: { strict: false, contexts: [asked] },
    enforce_admins: false,
    required_pull_request_reviews: null,
    restrictions: null,
  });
  if (ghStep(run, ['api', '-X', 'PUT', `repos/${repo}/branches/${branch}/protection`, '--input', '-'], payload).ok) {
    ok(`protection: ${branch} now requires the ${asked} check before merge`);
  } else {
    skip(`protection: not applied to ${branch} (needs admin, and GitHub enforces it on private repos only on paid plans)`);
  }
};

/**
 * The desired labels of labels.json, every group's or one group's:
 * `<group>:<value>`, its description, its color or the group's.
 * @param {string} only a group name, or '' for every group
 * @returns {Array<{name: string, description: string, color: string}>}
 */
const desiredLabels = (only) => {
  const manifest = readJsonOrNull(LABELS_JSON);
  if (!manifest || !manifest.groups) return [];
  return Object.entries(manifest.groups)
    .filter(([group]) => only === '' || group === only)
    .flatMap(([group, set]) => Object.entries(set.values).map(([value, label]) => ({
      name: `${group}:${value}`, description: `${label.description}`, color: `${label.color ?? set.color}`,
    })));
};

/**
 * The labels.json labels (one group's, or every one for '') made and
 * corrected against `existing`, gh's label list, each gh call given `extra`.
 * @param {{root: string, needsAttention: boolean}} run
 * @param {string} task the lines' task word
 * @param {Array<{name: string, description: string, color: string}>} existing
 * @param {string} group
 * @param {string[]} extra trailing gh arguments
 */
const syncLabelSet = (run, task, existing, group, extra) => {
  let created = 0;
  let updated = 0;
  let unchanged = 0;
  for (const { name, description, color } of desiredLabels(group)) {
    const current = existing.find((label) => label.name === name);
    if (!current) {
      const made = ghStep(run, ['label', 'create', name, '--description', description, '--color', color, ...extra]);
      if (made.ok) {
        created += 1;
      } else {
        // A label the manifest asks for is still missing: retry next session.
        flag(run, `${task}: could not create ${name}: ${ghSaid(made)}`);
      }
      continue;
    }
    // Hex case is not meaningful.
    if (`${current.description}` === description && `${current.color}`.toLowerCase() === color.toLowerCase()) {
      unchanged += 1;
      continue;
    }
    const edited = ghStep(run, ['label', 'edit', name, '--description', description, '--color', color, ...extra]);
    if (edited.ok) {
      updated += 1;
    } else {
      flag(run, `${task}: could not update ${name}: ${ghSaid(edited)}`);
    }
  }
  if (created > 0) ok(`${task}: created ${created}`);
  if (updated > 0) ok(`${task}: corrected ${updated}`);
  if (unchanged > 0) skip(`${task}: ${unchanged} already correct`);
};

/**
 * The repo's labels synced from labels.json. A missing or unparsable manifest
 * is a broken install, so the run is flagged for a retry. A gh that cannot sync
 * (ghReadiness) is a warning that never flags, so the quiet session-start heal says it
 * too; a repo with no origin, local-only by design, and a GitHub it cannot reach are
 * quiet skips, the second retried by the next day's heal.
 * Keeps gh's list as `run.labels`, null when the sync never reached GitHub or it answered nothing.
 * @param {{root: string, needsAttention: boolean}} run
 */
const syncLabels = (run) => {
  if (!isFile(LABELS_JSON)) {
    flag(run, `labels: labels.json missing at ${nativePath(LABELS_JSON)}; reinstall the workflow core`);
    return;
  }
  if (readJsonOrNull(LABELS_JSON) === null) {
    flag(run, `labels: labels.json at ${nativePath(LABELS_JSON)} cannot be read as JSON; reinstall the workflow core`);
    return;
  }
  const notReady = ghReadiness(run);
  if (notReady !== null) {
    (notReady.localOnly ? skip : warn)(`labels: ${notReady.reason}; skipped`);
    return;
  }
  const read = ghRead(run, ['label', 'list', '--json', 'name,description,color', '--limit', '300']);
  if (!read.ok) {
    skip('labels: could not reach GitHub; skipped');
    return;
  }
  const existing = Array.isArray(read.list) ? read.list : [];
  run.labels = read.text === '' ? null : existing;
  syncLabelSet(run, 'labels', existing, '', []);
};

/**
 * The `public` setting into `run.publicRepo`, the merged view's, '' when there
 * is none; a value that is no slug is a warning naming the key, and the
 * pairing stays off.
 * @param {{root: string, needsAttention: boolean}} run
 */
const readPublicRepo = (run) => {
  run.publicRepo = '';
  let value;
  try {
    value = settingsAt(run.root).public;
  } catch (err) {
    // A broken kit says so; the heal goes on and ends unfinished.
    writeErr(`${err.message}\n`);
    run.needsAttention = true;
    return;
  }
  if (value === null || value === undefined) return;
  const shown = typeof value === 'string' ? value : JSON.stringify(value);
  if (shown === '') return;
  if (SLUG_RE.test(shown)) {
    run.publicRepo = shown;
    return;
  }
  flag(run, `public: the public key in the settings is '${shown}', not an owner/name slug; the public pairing is off until it is one`);
};

/**
 * The status group of labels.json on the public repo, never the other groups.
 * Runs only after the repo's own sync reached GitHub.
 * @param {{root: string, publicRepo?: string, labels?: object[]|null}} run
 */
const syncPublicLabels = (run) => {
  if (!run.publicRepo || !run.labels) return;
  const read = ghRead(run, [
    'label', 'list', '--repo', run.publicRepo, '--json', 'name,description,color', '--limit', '300',
  ]);
  if (!read.ok) {
    warn(`public labels: could not read the labels of ${run.publicRepo}; skipped`);
    return;
  }
  syncLabelSet(run, 'public labels', Array.isArray(read.list) ? read.list : [], 'status', ['--repo', run.publicRepo]);
};

/**
 * The session-start sweep: every open linked issue's status mirrored onto its
 * public issue (public/mirror.js --all). A failed mirror is a warning, never a
 * failed heal.
 * @param {{root: string, publicRepo?: string, labels?: object[]|null}} run
 */
const sweepPublicMirror = (run) => {
  if (!run.publicRepo || !run.labels) return;
  const res = spawnSync(process.execPath, [MIRROR, '--all'], {
    cwd: run.root, encoding: 'utf8', windowsHide: true,
  });
  for (const line of (res.stdout || '').split('\n')) {
    if (line) ok(line);
  }
  warnLines('public', res.error ? res.error.message : (res.stderr || ''));
};

module.exports = {
  LABELS_JSON,
  ghRead,
  ghStep,
  ghReadiness,
  readProtection,
  swapRequiredTestCheck,
  ensureBranchProtection,
  readPublicRepo,
  syncLabels,
  syncPublicLabels,
  sweepPublicMirror,
};
