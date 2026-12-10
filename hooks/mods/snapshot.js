/**
 * hooks/mods/snapshot.js: workflow:snapshot. The claim of an issue to
 * status:building takes the repo snapshot `workkit proof red` runs against,
 * or adds its number to the live one (replacing it once stale); a release (a
 * complete flip, or a close) leaving no issue there at status:building or
 * status:qa drops it, each read off the gh journal lines the Bash call wrote. The
 * copy and sweep are the engine's workflow/lib/snapshot.js, run as a command;
 * a notice at most, never a block (docs/hooks.md § workflow:snapshot).
 */

import { stageList } from './gh.js';
import { cacheDirOf, engineDirOf } from './log.js';
import { onIssue, sha1Hex } from './markers.js';
import { placeLine, rosterOf } from './optin.js';
import { issuesAt } from './proof.js';
import { LONG_RUN_MS } from './suite.js';

// The stages that hold the snapshot: a release leaving an issue at either keeps it.
const HOLDING = ['status:building', 'status:qa'];

/**
 * The folder every snapshot lives in, snapshot/ in the kit's cache folder
 * (cacheDirOf), which a tree copy leaves out (workflow/lib/tree-copy.js).
 * @param {object} env the variables the module read
 * @returns {string}
 */
export const snapshotHome = (env) => `${cacheDirOf(env)}/snapshot`;

/**
 * The snapshot folder of a repo root, the one rule the hook and the engine's
 * workflow/lib/snapshot.js and proof/red.js share: in the snapshot home, keyed
 * by the root's SHA-1.
 * @param {string} root the repo root as git's top level spells it
 * @param {object} env the variables the module read
 * @returns {Promise<string>}
 */
export const snapshotPath = async (root, env) => `${snapshotHome(env)}/${await sha1Hex(root)}`;

// A journal line that claims its issues: an edit adding status:building.
const claims = (line) => onIssue(line) && line.sub === 'edit' && line.add.includes('status:building');

// A journal line that releases: a close, or an edit adding status:complete.
const releases = (line) => onIssue(line)
  && (line.sub === 'close' || (line.sub === 'edit' && line.add.includes('status:complete')));

/**
 * What a Bash call's gh writes ask of the snapshot, one step per journal line
 * that claims or releases, in order: take (the folder, the claimed numbers and
 * the repo), drop (a release GitHub says left nothing building or at qa), or
 * a note for a line naming a repo off the roster. A release that leaves an
 * issue building or at qa is no step.
 * @param {{lines: object[], cwd: string, roster: object|null, run: function, read: function, env: object, pluginRoot: string, building: function}} facts
 *   the journal lines the call wrote (journalLines in markers.js), the session's folder, the parsed .repos.json,
 *   the reads placeLine takes (`run` and `read(path)`, a file's text or null, async), `building(dir, repo)` async gh's
 *   status:building list there, its status:qa list when none is building, null when unread
 * @returns {Promise<Array<{take: string, issues: string[], repo: string}|{drop: string, repo: string}|{note: string}>>}
 */
export async function snapshotPlan(facts) {
  const steps = [];
  for (const line of facts.lines) {
    const claim = claims(line);
    if (!claim && !releases(line)) continue;
    const placed = await placeLine({ dir: line.cwd || facts.cwd, repo: line.repo }, facts);
    if (placed.note) steps.push(placed);
    else if (claim) steps.push({ take: placed.dir, issues: line.numbers, repo: placed.repo });
    else {
      const list = await facts.building(placed.dir, placed.repo);
      if (HOLDING.every((stage) => issuesAt(list, stage)?.length === 0)) steps.push({ drop: placed.dir, repo: placed.repo });
    }
  }
  return steps;
}

// gh's list at the first HOLDING stage holding an issue, else the last stage's; null when unread.
async function holdingList(run, init) {
  let list = null;
  for (const stage of HOLDING) {
    list = (await stageList(run, stage, init)).text;
    if (issuesAt(list, stage)?.length !== 0) return list;
  }
  return list;
}

// The note for a step whose folder lies in no git repository.
const noRepoNote = (dir, repo, cwd) => (dir === cwd
  ? "the session's folder lies in no git repository, so no snapshot was taken or dropped."
  : `${repo}'s roster folder ${dir} lies in no git repository, so no snapshot was taken or dropped for it.`);

// One take or drop step run through the engine's command in its repo: a note, or null.
async function runStep(step, facts, snapOf) {
  const dir = step.take ?? step.drop;
  const root = await facts.top(dir);
  if (!root) return noRepoNote(dir, step.repo, facts.cwd);
  const command = `${engineDirOf(facts.env, facts.pluginRoot)}/lib/snapshot.js`;
  const entry = (mode, ...args) => facts.run(['node', command, mode, root, ...args], { cwd: root, timeoutMs: LONG_RUN_MS });
  if (step.drop) {
    await entry('drop');
    return null;
  }
  const snap = await snapOf(root);
  if ((await facts.list(snap)).includes('tree')) {
    const recorded = ((await facts.read(`${snap}/issues`)) ?? '').split('\n');
    // A re-claim of a recorded number keeps the snapshot, stale or not; a failed read keeps it too.
    const keep = step.issues.some((n) => recorded.includes(n))
      || (await entry('stale', ...(step.repo ? [step.repo] : []))).exitCode !== 0;
    if (keep) {
      const added = await entry('add', ...step.issues);
      return added.exitCode === 0 ? null : `could not add issue ${step.issues.join(' ')} to the snapshot of ${root}.`;
    }
  }
  const taken = await entry('take', ...step.issues);
  const said = `${taken.stdout ?? ''}${taken.stderr ?? ''}`.replace(/\s+$/, '');
  if (taken.exitCode !== 0) return `the snapshot of ${root} could not be taken, so red-proof has none for it: ${said || 'the copy failed'}`;
  return said || null;
}

/**
 * The hook's run over the Bash facts after the command ran: the plan over the
 * journal lines the call wrote, then each step in order through `node
 * <engine>/lib/snapshot.js take|add|stale|drop <root>` in the repo it names, the
 * notes joined into one notice. A claim on a live snapshot adds its numbers
 * unless none of the recorded issues is still building, which takes it afresh.
 * @param {object} facts the chain's facts (guards.js), `lines` among them
 * @returns {Promise<{context: string}|null>}
 */
export async function snapshotGuard(facts) {
  if (!facts.lines.some((line) => claims(line) || releases(line))) return null;
  const snapOf = (root) => snapshotPath(root, facts.env);
  const steps = await snapshotPlan({
    lines: facts.lines,
    cwd: facts.cwd,
    roster: await rosterOf(facts.env, facts.read),
    run: facts.run,
    read: facts.read,
    env: facts.env,
    pluginRoot: facts.pluginRoot,
    // A release with no snapshot there has nothing to drop, so GitHub is not asked.
    building: async (dir, repo) => {
      const root = await facts.top(dir);
      if (!root || (await facts.list(await snapOf(root))).length === 0) return null;
      return holdingList(facts.run, { repo, cwd: root });
    },
  });
  const notes = [];
  for (const step of steps) {
    const said = step.note ?? (await runStep(step, facts, snapOf));
    if (said) notes.push(said);
  }
  return notes.length > 0 ? { context: `workflow:snapshot: ${notes.join(' ')}` } : null;
}
