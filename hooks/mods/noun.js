/**
 * hooks/mods/noun.js: the `workkit` noun the hooks module adds to `$` at
 * engine.create, so a plugin that lists the kit under `dependencies` calls the
 * kit's own path, name and owner rules instead of copying them (docs/hooks.md § The hooks
 * module, `$.workkit`). Each method is one plain-data argument and the answer of the export it names (a string, a
 * boolean, a list or an object, the types say which), with no rule of its own; it reads no variable and touches no `$`.
 * The two on the keep-awake list are gatherers of their own beneath it, handed the engine calls by register.js.
 * The types are the contract, types/index.d.ts.
 */

import { awakePaths, holdFile, stands } from './awake.js';
import { planPath } from './batch.js';
import { isOwnerOrigin, isOwnerPrompt, unwrapped } from './frame.js';
import { generatedFrom, generatedReads } from './generated.js';
import { BUILDING, stageListArgv } from './gh.js';
import { engineDirOf, userDirOf } from './log.js';
import { passPath, sessionKey, shellEnvOf, tempDirOf, workMarkerPath } from './markers.js';
import {
  filePlaceAt, filePlaceFrom, filePlaceReads, ghCountedHosts, ghHostsPath,
} from './optin.js';
import { orderCovers } from './owner-pass.js';
import { stageIssues } from './proof.js';
import {
  failed, runRead, runSaid, thrownRun,
} from './runs.js';
import { isPlain, parseJson } from './settings.js';
import { commandsIn } from './shell.js';
import { ghDefaultRepo, slugFromGhRepo } from './slug.js';
import { stagesCall } from './stages.js';
import {
  codeFamily, isParked, isTestName, isTestPath,
} from './test-reminder.js';
import { goneError } from './text.js';
import { sessionFileOf, workFolderOf } from './work.js';
import { writesOf } from './writes.js';

// The machine folder every session-keyed marker is written under.
const machineDir = (env, platform) => userDirOf(shellEnvOf(env, platform));

/** @type {import('../../types/index.d.ts').Workkit} */
export const workkit = {
  tempDir: async ({ env, platform }) => tempDirOf(env, platform),
  sessionKey: async ({ sessionId }) => sessionKey(sessionId),
  passPath: async ({ pass, sessionId, env, platform }) => passPath(pass, sessionId, machineDir(env, platform)),
  workMarkerPath: async ({ sessionId, env, platform }) => workMarkerPath(sessionId, machineDir(env, platform)),
  workFolderOf: async ({ text }) => workFolderOf(text),
  planPath: async ({ folder }) => planPath(folder),
  sessionFile: async ({ folder }) => sessionFileOf(folder),
  ghHostsPath: async ({ env, platform }) => ghHostsPath(env, platform),
  // The caller reads the hosts file at ghHostsPath, GH_HOST and CLAUDE_CODE_REMOTE, so gh's own host rule applies.
  ghRepo: async ({ named, remotes, hostsText, env }) => (named
    ? slugFromGhRepo(named)
    : ghDefaultRepo(remotes, ghCountedHosts(hostsText, env))),
  stagesCall: async ({ argv }) => stagesCall(argv),
  commandsIn: async ({ text }) => commandsIn(text),
  gone: async ({ message }) => goneError(message),
  orderCovers: async ({ held, words }) => orderCovers(held, words),
  writesOf: async ({ words }) => writesOf(words),
  buildingRead: async ({ repo }) => stageListArgv(BUILDING, { repo, fields: 'number,labels,body' }),
  buildingIssues: async ({ text }) => stageIssues(text, BUILDING),
  // The working tree's marks: the caller runs the read and the stats over `$`, then hands their answers to `generated`.
  generatedReads: async ({ dir, files }) => generatedReads({ dir, files }),
  generated: async ({ dir, files, stdout, kinds }) => generatedFrom({ dir, files, stdout, kinds }),
  // A written path's place the same way: the caller stats the folders and hands their kinds to `placeAt`, runs the read
  // in the folder it answers, then hands that run to `place`.
  placeReads: async ({ file }) => filePlaceReads({ file }),
  placeAt: async ({ file, kinds }) => filePlaceAt({ file, kinds }),
  place: async ({ file, at, run }) => filePlaceFrom({ file, at, run }),
  parked: async ({ path }) => isParked(path),
  // A run the caller made itself: the run as the kit reads it, whether the kit counts it failed, and the line naming it.
  runRead: async ({ argv, run }) => runRead(argv, run),
  runThrown: async ({ message }) => thrownRun(message),
  runFailed: async ({ run }) => failed(run),
  runSaid: async ({ argv, run }) => runSaid({ argv, run }),
  // Only their places on the noun: a program and a file take a `$`, which none of these has, so register.js answers these three's events.
  async* runBeside() {},
  async holdAwake() {},
  async letSleep() {},
  testName: async ({ path }) => isTestName(path),
  testPath: async ({ path }) => isTestPath(path),
  codeFamily: async ({ path }) => codeFamily(path),
  ownerOrigin: async ({ origin }) => isOwnerOrigin(origin),
  ownerPrompt: async ({ text, origin }) => isOwnerPrompt(text, origin),
  unwrapped: async ({ text }) => unwrapped(text),
};

/**
 * `$.workkit.holdAwake`: holds that all stand (stands in awake.js) are answered from their files and the manager's sign
 * of life, no program started; else the `awake` command's `hold` asks for them all, and makes Claude Code their owner.
 * @param {object} io the engine calls (`ioOf`)
 * @param {object} env the variables the module read
 * @param {import('../../types/index.d.ts').WorkkitHold[]} holds
 * @returns {Promise<import('../../types/index.d.ts').WorkkitHeld>} a command that failed is `held: false`, its line `why`
 */
export async function holdAwakeGather(io, env, holds) {
  const dir = userDirOf(env);
  const [now, beat, ...texts] = await Promise.all([
    io.now(), io.stat(awakePaths(dir).state), ...holds.map(({ id }) => io.read(holdFile(dir, id))),
  ]);
  const beatMs = beat?.mtimeMs ?? 0;
  if (holds.every((hold, at) => stands({ text: texts[at], hold, beatMs, now }))) return { held: true, isSupported: true, why: null };
  const argv = ['node', `${engineDirOf(env, io.pluginRoot)}/awake/awake.js`, 'hold', '--json'];
  const run = await io.run([...argv, JSON.stringify({ holds })]);
  const answer = failed(run) ? null : parseJson(run.stdout);
  return isPlain(answer) ? answer : { held: false, isSupported: true, why: runSaid({ argv, run }) };
}

/**
 * `$.workkit.letSleep`: each hold's file that is there written empty, which reads as let go, since the engine deletes no file.
 * @param {object} io the engine calls, a `write` that rejects among them (`ioLoud`)
 * @param {object} env the variables the module read
 * @param {string[]} ids the holds' ids
 * @returns {Promise<void>} rejects for a file that could not be emptied
 */
export async function letSleepGather(io, env, ids) {
  const files = ids.map((id) => holdFile(userDirOf(env), id));
  await Promise.all(files.map(async (file) => ((await io.stat(file))?.size > 0 ? io.write(file, '') : null)));
}
