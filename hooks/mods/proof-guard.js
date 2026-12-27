/**
 * hooks/mods/proof-guard.js: safety:proof-guard, the mechanical half of the
 * spec's proof rule (docs/project-state.md § The proof). Blocks the flip to
 * status:complete and `gh issue close <N>` while the issue carries no `Proof:`
 * line (the never-built closes pass), and the flip to status:qa while a
 * touched test file has no green npm test recorded on the tree, in the roster
 * folder of the repo the flip names. The gh shim's gate runs it; a failed
 * read fails open, out loud (workflow/identity/gate.js, docs/hooks.md
 * § safety:proof-guard).
 */

import { GH_UNPARSED, denyAfter, ghSkipped, issueViews } from './gh.js';
import { userDirOf } from './log.js';
import { pkgMarkerPath, suiteMarkerPath } from './markers.js';
import { callIsHere, repoSlug, rosterOf, rosterPath } from './optin.js';
import { labelsMoved, viewHasProof, viewLabels } from './proof.js';
import { runText, started } from './runs.js';
import { faultsUnder, parseJson, repoSettingsFile, rootFaults, rootSettings } from './settings.js';
import { LONG_RUN_MS, factOf, hasTestScript, pkgProved, suiteProved, testPackageDir, treeHash } from './suite.js';
import { isTestName, isTestPath } from './test-reminder.js';
import { namesCorePackage } from '../../workflow/lib/repo.js';
import { isSuitePath, packageFolders } from '../../packages/core/test/lib/suite-rule.js';

const SHAPE = 'The key proof.rootOnly in the settings is not an array of folder strings, so no package was taken as proved by the root run alone.';
// The working diff's two git reads, the one spelling workflow/lib/snapshot.js's
// workingPaths reads too.
export const WORKING_READS = [['diff', 'HEAD', '--name-only', '--no-renames', '-z'], ['ls-files', '--others', '--exclude-standard', '-z']];
// With no commit yet the staged list stands in for the diff against HEAD.
export const UNBORN_READS = [['ls-files', '-z'], WORKING_READS[1]];
const BASELESS = ' Commits since the default branch were not read: origin names no default branch and this branch has no upstream, or HEAD shares no merge base with it.';

const skipped = ghSkipped('proof-guard', 'proof gate');
const unproved = (n, what) => `proof-guard: BLOCKED this command. Issue #${n} carries no comment whose line starts with "Proof:", so it cannot ${what} (docs/project-state.md, "The proof": the proof is a hard gate).\nThe proof is written at the PARK by the agent that built the item, from the layers it actually ran (skills/feature/SKILL.md section 6): comment the Proof: line on the issue first, one entry per layer with the command or the reason that layer was skipped, then run this again. It is never invented at ship time and never written on the owner's behalf.`;
const label = (pkg) => (pkg === '.' ? 'the repo root' : pkg);
const unreadDiff = (root, read) => `proof-guard: BLOCKED this flip to status:qa: the working diff of ${root} could not be read (${read}), so the touched test files are unknown. Fix git, then flip again.`;

// The folders proof.rootOnly declares, a trailing / dropped; null when the
// value is not an array of strings (undefined declares nothing).
function rootOnlyOf(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) return null;
  return value.map((v) => v.replace(/\/+$/, ''));
}

// The settings faults the qa flip says, each a sentence: every one in the
// repo's own file, and every one under the proof key, whichever file it is in.
function proofFaults(found, root) {
  const faults = found ?? [];
  const own = repoSettingsFile(root);
  const underProof = new Set(faultsUnder(faults, 'proof'));
  return faults.filter((fault) => fault.file === own || underProof.has(fault)).map(({ line }) => `${line}.`);
}

// The record check at the flip to status:qa, in the repo whose root is
// `root`: it runs no test and reads two records. Answers a deny or a notice.
async function checkQa(root, facts) {
  let notes = '';
  const tests = [];
  const helpers = [];
  const touched = await factOf(facts.touched, root);
  if (touched === null) return { deny: unreadDiff(root, await factOf(facts.unread, root)) };
  for (const path of touched ?? []) {
    if (!isTestPath(path)) continue;
    if (isTestName(path)) tests.push(path);
    else helpers.push(path);
  }
  if (helpers.length > 0) notes = ` Touched under a test folder but not a test file, so not required: ${helpers.join(' ')}.`;
  if (await factOf(facts.baseless, root)) notes += BASELESS;
  if (tests.length === 0) return { context: `proof-guard: no touched test files in the working diff, so the qa flip needs no test record.${notes}` };
  const tree = await factOf(facts.treeId, root);
  if (!tree) {
    return { deny: `proof-guard: BLOCKED this flip to status:qa: the working tree of ${root} could not be hashed, so the park's test record cannot be read. Fix what stops git hashing the tree (git add -A into a throwaway index, then git write-tree), then flip again.` };
  }
  const pkgs = new Map();
  const unprovable = [];
  const unsuited = [];
  for (const path of tests) {
    const pkg = await facts.packages(path, root);
    if (pkg === null) {
      unprovable.push(path);
      continue;
    }
    if (await facts.notSuite(path, root, pkg)) {
      unsuited.push(path);
      continue;
    }
    if (!pkgs.has(pkg)) pkgs.set(pkg, []);
    pkgs.get(pkg).push(pkg === '.' ? path : path.slice(pkg.length + 1));
  }
  const unsuitedLine = unsuited.length > 0 ? `Not a suite its package's runner takes (the kit's suite rule), so not required: ${unsuited.join(' ')}.` : '';
  if (unsuitedLine) notes = ` ${unsuitedLine}${notes}`;
  const covered = tests.length - unsuited.length;
  if (covered > 0 && suiteProved(await factOf(facts.suiteRecord, root), tree)) {
    return { context: `proof-guard: the whole root suite is green on this tree, which covers the ${covered} touched test file(s).${notes}` };
  }
  if (unprovable.length > 0) notes = ` Cannot be proved by npm test, since the repo root has no test script, so not required: ${unprovable.join(' ')}.${notes}`;
  const rootOnly = rootOnlyOf(await factOf(facts.rootOnly, root));
  if (rootOnly === null) notes += ` ${SHAPE}`;
  const faults = proofFaults(await factOf(facts.settingsFaults, root), root);
  for (const line of faults) notes += ` ${line}`;
  const record = await factOf(facts.packageRecord, root);
  let rooted = '';
  const proved = [];
  const missing = [];
  const keyed = [];
  let missingCount = 0;
  for (const [pkg, files] of pkgs) {
    if (rootOnly?.includes(pkg)) {
      rooted += ` proved by the root run alone (settings proof.rootOnly): ${pkg}.`;
      continue;
    }
    // A package's line is keyed to its own id: the tree less the workspace packages it cannot see.
    const { id: own, note } = pkg === '.' ? { id: tree, note: null } : await factOf(facts.pkgTree, root, pkg);
    if (!own) {
      return { deny: `proof-guard: BLOCKED this flip to status:qa: the tree of ${label(pkg)} in ${root} could not be hashed, so its test record cannot be read. Fix what stops git hashing the tree (git add -A into a throwaway index, then git write-tree), then flip again.` };
    }
    const lacking = files.filter((file) => !pkgProved(record, own, pkg, file));
    if (lacking.length === 0) proved.push(`${label(pkg)} (${files.length} file(s))`);
    else {
      missing.push(`${label(pkg)}: ${lacking.join(' ')}`);
      missingCount += lacking.length;
      if (note) keyed.push(note);
    }
  }
  if (missing.length > 0) {
    const head = `proof-guard: BLOCKED this flip to status:qa: the ${missingCount} touched test file(s) below have no green test run recorded on this tree. In each package named, run its own tests narrowed to those files (\`npm test -- <files>\` from that folder, with the paths in the form its runner takes), then flip again.`;
    return { deny: [[head, ...keyed].join(' '), ...missing, ...(unsuitedLine ? [unsuitedLine] : []), ...(rootOnly === null ? [SHAPE] : []), ...faults].join('\n') };
  }
  if (rooted) notes = ` The root npm test before the commit is the proof of the package(s) the settings declare:${rooted}${notes}`;
  if (proved.length === 0 && !rooted) return { context: `proof-guard: no touched test file is required here, so the qa flip needs no test record.${notes}` };
  if (proved.length === 0) return { context: `proof-guard: no touched test file needs a package record on this tree.${notes}` };
  return { context: `proof-guard: every touched test file has a green npm test recorded on this tree: ${proved.join(', ')}.${notes}` };
}

// Whether a step needs the proof: a close, or a flip adding status:complete.
const needsProof = ({ sub, add }) => sub === 'close' || (sub === 'edit' && add.includes('status:complete'));

// The proof check of one repo's steps, every issue read in one issues read: one that needs the proof, whose issue carries
// no Proof: line, answers its deny text; an issue gh could not read adds a notice to `notes`. A whole label list that
// keeps status:complete adds none (labelsMoved), which the same read tells.
async function proofSteps(steps, repo, facts, notes) {
  const proving = steps.filter(needsProof);
  const views = await facts.issueViews(proving.map(({ number }) => number), repo);
  for (const step of proving) {
    const { sub, number: n } = step;
    const { text: view, why } = views.get(n);
    if (!needsProof({ sub, ...labelsMoved(step, viewLabels(view)) })) continue;
    const proved = view === null ? null : viewHasProof(view);
    if (proved === true) continue;
    if (proved === null) notes.push(skipped(n, view === null ? why : GH_UNPARSED));
    else return unproved(n, sub === 'close' ? 'be closed' : 'move to status:complete');
  }
  return null;
}

// The qa check for flips to status:qa on `repo`: the session's repo (the
// cwd's own, callIsHere) is checked at facts.root, another in its roster folder.
async function qaOn(repo, cwd, facts) {
  if (await callIsHere(repo, cwd, facts)) {
    return facts.root
      ? checkQa(facts.root, facts)
      : { context: `proof-guard: ${cwd} is inside no git repository, so the park's test-record check did not run at the qa flip.` };
  }
  const folder = await rosterPath(repo.toLowerCase(), facts.roster, facts.read, (dir) => repoSlug(dir, facts.run));
  const root = folder ? await facts.toplevel(folder) : null;
  if (!folder) return { context: `proof-guard: ${repo.toLowerCase()} is not opted in on this machine's workkit roster, so the park's test-record check did not run.` };
  if (!root) return { context: `proof-guard: ${folder} is inside no git repository, so the park's test-record check did not run at the qa flip.` };
  return checkQa(root, facts);
}

/**
 * proof-guard's verdict on one gh call's steps: a block (the failed-read lines before it), one notice, or null.
 * A close the gate ignores is never handed in; lazy facts are async functions of the repo root (factOf).
 * @param {{steps: Array<{sub: string, number: string, add: string[], remove: string[], replaces?: boolean}>, cwd: string, repo: string, facts: object}} call
 *   the repo is '' for the cwd's; the facts: `root` (cwd's repo root or null); `issueViews(numbers, repo)`
 *   async gh's `--json comments,labels` view of each, a Map of issueViews' `{ text, why }`; `touched` (lazy) the working paths, null when unread; `packages(path,
 *   root)` async the owning package, `.` the root, null with no root test script; `notSuite(path, root, pkg)` async true when that package
 *   names workkit-core and the kit's suite rule refuses the path from its folder; `suiteRecord`, `packageRecord`, `treeId` (lazy) text or null; `pkgTree(root, pkg)` async a package's own `{ id, note }` (treeHash); `roster` the parsed .repos.json; `rootOnly`
 *   (lazy) proof.rootOnly from the merged settings, undefined none; `settingsFaults` (lazy) the settingsFaults faults, `[]` none;
 *   `run`, `toplevel`, `read` (a file's text or null) async, `env` and `pluginRoot` (callIsHere's); `baseless`; `unread` (lazy) the working-diff read that failed when `touched` is null
 * @returns {Promise<{deny: string}|{context: string}|null>}
 */
export async function proofVerdict({ steps, cwd, repo, facts }) {
  const notes = [];
  const deny = denyAfter(notes);
  const unprovedText = await proofSteps(steps, repo, facts, notes);
  if (unprovedText) return deny(unprovedText);
  if (steps.some(({ sub, add }) => sub === 'edit' && add.includes('status:qa'))) {
    const qa = await qaOn(repo, cwd, facts);
    if (qa.deny) return deny(qa.deny);
    if (qa.context) notes.push(qa.context);
  }
  return notes.length > 0 ? { context: notes.join('\n') } : null;
}

// proof.rootOnly as the merged settings hold it, undefined for the default null.
function rootOnlyDeclared(settings) {
  return settings.proof.rootOnly ?? undefined;
}

// The working paths under the root that still exist, as the qa check reads
// them: the working diff, then the commits since the merge base with
// origin's default branch, else with the upstream; and whether a base was found.
// A failed working-diff read answers null paths and the read that failed.
async function touchedOf(root, { run, read }) {
  const git = (...args) => run(['git', ...args], { cwd: root, timeoutMs: LONG_RUN_MS });
  const out = (r) => (r.exitCode === 0 ? r.stdout.trim() : '');
  const ref = out(await git('symbolic-ref', '-q', '--short', 'refs/remotes/origin/HEAD'))
    || out(await git('rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'));
  const base = ref ? out(await git('merge-base', ref, 'HEAD')) : '';
  const lists = [];
  const born = (await git('rev-parse', '--verify', '-q', 'HEAD')).exitCode === 0;
  for (const args of born ? WORKING_READS : UNBORN_READS) {
    const r = await git(...args);
    if (!started(r) || r.exitCode !== 0) return { paths: null, base, unread: runText({ argv: ['git', ...args], run: r }) };
    lists.push((r.stdout ?? '').split('\0'));
  }
  if (base) lists.push(((await git('-c', 'core.quotePath=false', 'diff', '--name-only', '-z', '--diff-filter=d', base, 'HEAD')).stdout ?? '').split('\0'));
  const paths = [];
  for (const path of [...new Set(lists.flat())].filter(Boolean).sort()) {
    // Only a test path is ever read, so only it pays for the deletion check.
    if (!isTestPath(path) || (await read(`${root}/${path}`)) !== null) paths.push(path);
  }
  return { paths, base };
}

/**
 * proofVerdict's facts over the call's: the root and the roster read now, the
 * qa check's reads only when a qa flip asks for them, each once per root.
 * @param {object} facts the call's facts (facts.js bashFacts)
 * @returns {Promise<object>}
 */
export async function proofFacts(facts) {
  const { run, read, env } = facts;
  const touched = new Map();
  const touchedAt = (root) => {
    if (!touched.has(root)) touched.set(root, touchedOf(root, facts));
    return touched.get(root);
  };
  const tested = (root) => async (dir) => hasTestScript(parseJson(await read(`${root}/${dir}/package.json`)));
  // Whether a folder below `dir` on the way to `rel` holds a package.json: a nested package the walk never enters.
  const nested = async (dir, rel) => {
    for (const folder of packageFolders(rel)) {
      if ((await read(`${dir}/${folder}/package.json`)) !== null) return true;
    }
    return false;
  };
  return {
    root: await facts.top(facts.cwd),
    roster: await rosterOf(env, read),
    run,
    read,
    env,
    pluginRoot: facts.pluginRoot,
    toplevel: facts.top,
    issueViews: (numbers, repo) => issueViews(run, numbers, 'comments,labels', { repo, cwd: facts.cwd, timeoutMs: LONG_RUN_MS }),
    touched: async (root) => (await touchedAt(root)).paths,
    unread: async (root) => (await touchedAt(root)).unread,
    baseless: async (root) => !(await touchedAt(root)).base,
    packages: async (path, root) => {
      const pkg = await testPackageDir(path, tested(root));
      if (pkg) return pkg;
      return hasTestScript(parseJson(await read(`${root}/package.json`))) ? '.' : null;
    },
    notSuite: async (path, root, pkg) => {
      const dir = pkg === '.' ? root : `${root}/${pkg}`;
      if (!namesCorePackage(parseJson(await read(`${dir}/package.json`)))) return false;
      const rel = pkg === '.' ? path : path.slice(pkg.length + 1);
      return !isSuitePath(rel) || nested(dir, rel);
    },
    treeId: async (root) => (await treeHash(run, facts.pluginRoot, root, env)).id,
    pkgTree: (root, pkg) => treeHash(run, facts.pluginRoot, root, env, pkg),
    suiteRecord: async (root) => read(await suiteMarkerPath(root, userDirOf(env))),
    packageRecord: async (root) => read(await pkgMarkerPath(root, userDirOf(env))),
    rootOnly: async (root) => rootOnlyDeclared(await rootSettings(root, env, facts)),
    settingsFaults: (root) => rootFaults(root, env, facts),
  };
}
