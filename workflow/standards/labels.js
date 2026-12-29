/**
 * workflow/standards/labels.js: the heals that talk to GitHub about the repo
 * itself: branch protection (best effort), the label sync from labels.json, and
 * the public pairing: its key, the status labels on the public repo, the mirror
 * sweep. The sync's answer is kept as `run.labels`, the public repo as
 * `run.publicRepo`, since the claim sweeps (claims.js) and the mirror read them;
 * gh's readiness and the repo read are asked once a heal, kept as
 * `run.ghReady` and `run.repo` for every step that needs them.
 * Usage: const { ensureBranchProtection, syncLabels } = require('./labels');
 */

const path = require('path');
const { ghTimeout } = require('../lib/bounded');
const { githubRepo, hasOrigin } = require('../lib/git');
const { isFile } = require('../lib/lock');
const { nativePath } = require('../lib/platform');
const { readJsonOrNull } = require('../lib/read');
const { spawnSync, onPath } = require('../lib/run');
const { writeErr } = require('../lib/say');
const { settingsAt } = require('../lib/settings');
const { spin } = require('../lib/spin');
const {
  ok, skip, warn, warnLines,
} = require('../lib/voice');
const { SLUG_RE, runGh, ghSaid } = require('../public/lib');
const { CALLER_CHECK } = require('../ship/caller');
const { flag } = require('./flag');
const { chomp } = require('../../hooks/mods/text.js');
const { GH_MISSING, GH_TIMEOUT_MS } = require('../../hooks/mods/gh.js');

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
 * or null when it holds none, `stderr` gh's, so ghSaid names a failure's cause.
 * @param {{root: string}} run
 * @param {string[]} args
 * @returns {{ok: boolean, text: string, list: any, stderr: string}}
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
  return {
    ok: res.ok, text, list, stderr: res.stderr,
  };
};

/**
 * A heal's answer asked once: `run[key]`, set to `fn(run)` the first time it is asked.
 * @param {object} run
 * @param {string} key
 * @param {function(object): *} fn
 * @returns {*}
 */
const memo = (run, key, fn) => {
  if (!(key in run)) run[key] = fn(run);
  return run[key];
};

/**
 * The most ms GitHub may take to say which repo a folder's is (githubRepo) where no person waits on it.
 * @returns {number} WORKKIT_GH_TIMEOUT's ms, else GH_TIMEOUT_MS
 */
const repoBound = () => ghTimeout(process.env, GH_TIMEOUT_MS);

// The most ms each of gh's two first answers may take in a heal no person waits on; none in one typed by hand.
const boundOf = (run) => (run.isAuto ? repoBound() : undefined);

// Whether the repo can talk to GitHub: null, else why not and whether it is local-only by design.
const readiness = (run) => {
  if (onPath('gh') === null) return { reason: GH_MISSING, localOnly: false };
  const auth = runGh(['auth', 'status'], { cwd: run.root, timeoutMs: boundOf(run) });
  if (!auth.ok) return { reason: 'gh not authenticated', said: ghSaid(auth), localOnly: false };
  if (!hasOrigin(run.root)) return { reason: 'no origin remote', localOnly: true };
  return null;
};

/**
 * Whether the repo can talk to GitHub: null when gh is on PATH, signed in, and
 * the repo has an origin; else why not, in syncLabels's words, and whether that
 * is the repo being local-only by design rather than a gh to fix; `said` is
 * gh's own line for a refused login. Asked once a heal, the answer kept as `run.ghReady`.
 * @param {{root: string, isAuto?: boolean, ghReady?: object|null}} run
 * @returns {{reason: string, said?: string, localOnly: boolean}|null}
 */
const ghReadiness = (run) => memo(run, 'ghReady', readiness);

/**
 * The repo gh picks in the folder as GitHub tells it (githubRepo), read once a heal
 * and kept as `run.repo`, GitHub asked only when gh can talk to it (ghReadiness).
 * @param {{root: string, isAuto?: boolean, repo?: object}} run
 * @returns {{name: string, branch: string|null, isAdmin: boolean|null, isArchived: boolean|null, isFork: boolean|null, said: object|null}}
 */
const repoRead = (run) => memo(run, 'repo', () => (ghReadiness(run) === null
  // The heal's one gh wait a person sees: every other call's output is captured.
  ? spin('reading the default branch', () => githubRepo(run.root, true, boundOf(run)))
  : githubRepo(run.root, false)));

/**
 * The read the protection write starts from: the repo's full name, its
 * default branch (repoRead), and gh's answer for that branch's protection.
 * @param {{root: string}} run
 * @returns {{repo: string, branch: string, probe: {ok: boolean, stdout: string, stderr: string}}|null}
 *   null when gh cannot talk to GitHub, or the full name or the default branch does not read
 */
const readProtection = (run) => {
  const { name: repo, branch } = repoRead(run);
  if (!repo || !branch) return null;
  const probe = ghStep(run, ['api', `repos/${repo}/branches/${branch}/protection`]);
  return { repo, branch, probe };
};

/**
 * Branch protection, best effort, never a failure: it needs admin, and free
 * plans protect only public repos, so every miss is a quiet skip. A new
 * protection requires the caller's check (CALLER_CHECK); an existing one is
 * left as found.
 * @param {{root: string, needsAttention: boolean}} run
 */
const ensureBranchProtection = (run) => {
  const read = readProtection(run);
  if (read === null) return;
  const { repo, branch, probe } = read;

  // Only an explicit "not protected" answer may lead to a PUT: any other
  // failure is indistinguishable from "protected but unreadable".
  if (probe.ok) {
    skip(`protection: ${branch} already protected`);
    return;
  }
  const said = `${probe.stdout}${probe.stderr}`;
  if (!said.includes('Branch not protected') && !said.includes('HTTP 404')) return;
  const payload = JSON.stringify({
    required_status_checks: { strict: false, contexts: [CALLER_CHECK] },
    enforce_admins: false,
    required_pull_request_reviews: null,
    restrictions: null,
  });
  const put = ghStep(run, ['api', '-X', 'PUT', `repos/${repo}/branches/${branch}/protection`, '--input', '-'], payload);
  if (put.ok) {
    ok(`protection: ${branch} now requires the ${CALLER_CHECK} check before merge`);
  } else {
    skip(`protection: not applied to ${branch} (needs admin, and GitHub enforces it on private repos only on paid plans): ${ghSaid(put)}`);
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
 * (ghReadiness) is a warning that never flags; a repo with no origin, local-only by
 * design, is a quiet skip, and so is a list GitHub did not answer, but in a heal no
 * person asked for (`run.isAuto`), which it flags: the day would be done with no labels.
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
    const line = `labels: could not reach GitHub: ${ghSaid(read)}; skipped`;
    if (run.isAuto) flag(run, line);
    else skip(line);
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
    warn(`public labels: could not read the labels of ${run.publicRepo}: ${ghSaid(read)}; skipped`);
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
  memo,
  ghReadiness,
  repoBound,
  repoRead,
  ensureBranchProtection,
  readPublicRepo,
  syncLabels,
  syncPublicLabels,
  sweepPublicMirror,
};
