// workflow/work/lib.js: the work folders on disk, what the `workkit work` verbs, the workflow:work hook's program, the
// batch verbs and the next program share: the repo's work folders and who holds each (workFoldersOf), their plans
// (plansOf), a chat's work marker, and every take, keep, steal, release and delete (workRequest: workStep's reads and
// writes), each under the batch plan's lock (withPlanLock), so two chats never take one folder and no plan write
// overlaps a delete; and the folder a batch verb acts on (verbFolder).
// Usage: const { workFoldersOf, plansOf, otherPlans, workRequest, verbFolder, chatCall, releasedLines, NO_WORK } = require('./lib');

const fs = require('fs');
const { readOrNull, namesIn } = require('../lib/read');
const { nativePath } = require('../lib/platform');
const { writeMarker, isDir } = require('../lib/lock');
const { home } = require('../lib/records');
const { repoRoot } = require('../lib/git');
const { optedIn, participatingRoot } = require('../lib/settings');
const {
  withPlanLock, sessionOf, readPlan, NO_PLAN,
} = require('../batch/lib');
const { isSessionKey, workMarkerDir, workMarkerPath } = require('../../hooks/mods/markers.js');
const { planPath } = require('../../hooks/mods/batch.js');
const { STATE_DIR } = require('../../hooks/mods/settings.js');
const {
  NO_FOLDER, holdersOf, rootOfFolder, sessionFileOf, workFolder, workFoldersFrom, workMarkerOf, workMarkerText, workOf,
  workReads, workStep,
} = require('../../hooks/mods/work.js');

/**
 * Every work marker on the machine, by its key, with its last write (null for one gone before its stat).
 * @returns {Array<{key: string, text: string|null, mtimeMs: number|null}>}
 */
const markers = () => {
  const dir = workMarkerDir(home());
  return namesIn(dir).filter(isSessionKey).map((key) => ({
    key, text: readOrNull(`${dir}/${key}`), mtimeMs: fs.statSync(`${dir}/${key}`, { throwIfNoEntry: false })?.mtimeMs ?? null,
  }));
};

// Each name in the repo's state folder, with the text of its session.md, null for none.
const stateEntries = (root) => namesIn(`${root}/${STATE_DIR}`).map((name) => ({ name, text: readOrNull(sessionFileOf(workFolder(root, name))) }));

/**
 * The repo's work folders in name order, read from disk (workFoldersFrom): each with its work name, the key
 * of the chat holding it (null: released, a hold over a day old included) and the first `## Active` line of its session.md.
 * @param {string} root the repo root
 * @returns {Array<{work: string, folder: string, holder: string|null, active: string|null}>}
 */
const workFoldersOf = (root) => workFoldersFrom(root, stateEntries(root), holdersOf(markers(), Date.now()));

/**
 * The plan of each of the repo's work folders.
 * @param {string} root the repo root
 * @returns {Array<{work: string, folder: string, plan: {batches: object[]}}>}
 * @throws {Error} a plan that does not read, its path named, so no issue it holds is ever taken for unplanned
 */
const plansOf = (root) => workFoldersOf(root).map(({ work, folder }) => {
  try {
    return { work, folder, plan: readPlan(folder) };
  } catch (cause) {
    throw new Error(`the batch plan at ${nativePath(planPath(folder))} does not read: ${cause.message}`, { cause });
  }
});

/**
 * The plans of the repo's work folders other than <folder> (plansOf).
 * @param {string} folder a work folder
 * @returns {Array<{work: string, folder: string, plan: {batches: object[]}}>}
 */
const otherPlans = (folder) => plansOf(rootOfFolder(folder)).filter((each) => each.folder !== folder);

/**
 * A session's work marker read (workMarkerOf), or null.
 * @param {string} session the session id, or a marker's key
 * @returns {{folder: string|null, held: boolean}|null} as workMarkerOf's
 */
const readMarker = (session) => workMarkerOf(readOrNull(workMarkerPath(session, home())));

// A folder's entries, each with whether it is a folder and its text (null for a folder or a file that cannot be
// read); null when it is no folder.
const entriesOf = (folder) => (isDir(folder) ? namesIn(folder).map((name) => {
  const dir = isDir(`${folder}/${name}`);
  return { name, dir, text: dir ? null : readOrNull(`${folder}/${name}`) };
}) : null);

/**
 * One work request done under the plan lock: what workStep reads (workReads) read from disk, the state folders
 * of the repos that opted in alone, then its writes made: each marker written whole, the folder to delete deleted,
 * the folder to seed made with <seed> as its session.md.
 * @param {{op: string, root: string|null, session: string, previous?: string|null, forkedFrom?: string|null, clear?: boolean, work?: string}} request workStep's
 * @param {string|null} [seed] the session.md template's text, for `new`
 * @returns {Promise<object|null>} workStep's answer: `start` takeOrder's, `keep` `{ kept }`, `end` `{ answer: release }`,
 *   `take` `{ folder, already?, from?, released? }` or `{ absent }`, `new` `{ folder, released }` or `{ exists }` (the folder);
 *   null for a lock not taken
 */
const workRequest = (request, seed = null) => withPlanLock(() => {
  const read = markers();
  const { roots, folder } = workReads(request, read);
  const step = workStep(request, {
    now: Date.now(), markers: read, states: Object.fromEntries(roots.filter(optedIn).map((root) => [root, stateEntries(root)])), entries: folder && entriesOf(folder),
  });
  for (const { key, marker } of step.writes) writeMarker(workMarkerPath(key, home()), home(), workMarkerText(marker));
  if (step.drop) fs.rmSync(step.drop, { recursive: true, force: true });
  if (step.seed) {
    fs.mkdirSync(step.seed, { recursive: true });
    fs.writeFileSync(sessionFileOf(step.seed), seed);
  }
  return step.answer;
});

/** What a work verb, or the work feed program, outside a participating repo left undone, ending its refusal (notParticipating). */
const NO_WORK = 'no work folder was made or listed here';

/**
 * The chat and repo a `new` or `take` acts for: the session the verb runs under and the opted-in repo
 * holding the cwd; null, said, outside a chat or a participating repo.
 * @param {string} verb the verb's name, for its refusal
 * @param {(line: string) => void} say
 * @returns {{root: string, session: string}|null}
 */
const chatCall = (verb, say) => {
  const session = sessionOf();
  if (!session) {
    say(`workkit work ${verb} runs inside a chat, which then holds the folder; no session id was found`);
    return null;
  }
  const root = participatingRoot(repoRoot(process.cwd()), NO_WORK, say);
  return root === null ? null : { root, session };
};

/**
 * The line a verb says for the folder it released first, or none.
 * @param {{folder: string, deleted: boolean}|null} released workRequest's
 * @returns {string[]}
 */
const releasedLines = (released) => {
  if (!released) return [];
  const work = workOf(released.folder);
  return [released.deleted ? `released ${work}, which held nothing, so it was deleted` : `released ${work}`];
};

// The work names of a repo's folders, for a refusal.
const namesOf = (folders) => folders.map(({ work }) => work).join(', ');

/**
 * The work folder a batch verb acts on, `--work <work>` taken out of its arguments: inside a chat the
 * folder the chat holds, `--work` refused; outside one the folder `--work` names, else the repo's only one.
 * Null, said, for none, several, a repo that has not opted in, or a chat holding none (NO_FOLDER).
 * @param {string[]} argv the verb's arguments
 * @param {(line: string) => void} say
 * @returns {{folder: string, argv: string[]}|null}
 */
const verbFolder = (argv, say) => {
  const at = argv.indexOf('--work');
  const rest = at === -1 ? argv : [...argv.slice(0, at), ...argv.slice(at + 2)];
  const session = sessionOf();
  if (session) {
    if (at !== -1) {
      say('--work is for a run outside a chat; inside one, every batch verb acts on the work folder the chat holds');
      return null;
    }
    const own = readMarker(session);
    if (!own?.held) {
      say(NO_FOLDER);
      return null;
    }
    return participatingRoot(rootOfFolder(own.folder), NO_PLAN, say) === null ? null : { folder: own.folder, argv: rest };
  }
  const root = participatingRoot(repoRoot(process.cwd()), NO_PLAN, say);
  if (root === null) return null;
  const folders = workFoldersOf(root);
  const named = at === -1 ? folders : folders.filter(({ work }) => work === argv[at + 1]);
  if (named.length === 1) return { folder: named[0].folder, argv: rest };
  const native = nativePath(root);
  if (at !== -1) say(`there is no work folder ${argv[at + 1] ?? '(none named)'} in ${native}; its work folders: ${namesOf(folders) || 'none'}`);
  else if (folders.length === 0) say(`${native} has no work folder; a chat starts one with workkit work new <work>`);
  else say(`${native} has ${folders.length} work folders (${namesOf(folders)}); name one with --work <work>`);
  return null;
};

module.exports = {
  workFoldersOf, plansOf, otherPlans, workRequest, verbFolder, chatCall, releasedLines, NO_WORK,
};
