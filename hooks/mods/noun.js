/**
 * hooks/mods/noun.js: the `workkit` noun the hooks module adds to `$` at
 * engine.create, so a plugin that lists the kit under `dependencies` calls the
 * kit's own path and name rules instead of copying them (docs/hooks.md § The hooks
 * module, `$.workkit`). Each method is one plain-data argument and a string
 * answer (or null, stagesCall's and gone's booleans, commandsIn's word lists) over the export it names, with no rule
 * of its own; it reads no variable and touches no `$`. The types are the contract,
 * types/index.d.ts.
 */

import { planPath } from './batch.js';
import { userDirOf } from './log.js';
import { passPath, sessionKey, shellEnvOf, tempDirOf, workMarkerPath } from './markers.js';
import { ghCountedHosts, ghHostsPath } from './optin.js';
import { SHIPPED } from './owner-pass.js';
import { commandsIn } from './shell.js';
import { ghDefaultRepo, slugFromGhRepo } from './slug.js';
import { stagesCall } from './stages.js';
import { goneError } from './text.js';
import { sessionFileOf, workFolderOf } from './work.js';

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
  shippedPrefix: async () => SHIPPED,
  sessionFile: async ({ folder }) => sessionFileOf(folder),
  ghHostsPath: async ({ env, platform }) => ghHostsPath(env, platform),
  // The caller reads the hosts file at ghHostsPath, GH_HOST and CLAUDE_CODE_REMOTE, so gh's own host rule applies.
  ghRepo: async ({ named, remotes, hostsText, env }) => (named
    ? slugFromGhRepo(named)
    : ghDefaultRepo(remotes, ghCountedHosts(hostsText, env))),
  stagesCall: async ({ argv }) => stagesCall(argv),
  commandsIn: async ({ text }) => commandsIn(text),
  gone: async ({ message }) => goneError(message),
};
