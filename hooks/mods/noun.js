/**
 * hooks/mods/noun.js: the `workkit` noun the hooks module adds to `$` at
 * engine.create, so a plugin that lists the kit under `dependencies` calls the
 * kit's own path rules instead of copying them (docs/hooks.md § The hooks
 * module, `$.workkit`). Each method is one plain-data argument and a string
 * answer over the export it names, with no rule of its own; it reads no
 * variable and touches no `$`. The types are the contract, types/index.d.ts.
 */

import { planPath } from './batch.js';
import { userDirOf } from './log.js';
import { batchHomePath, passPath, sessionKey, shellEnvOf, tempDirOf } from './markers.js';
import { SHIPPED } from './owner-pass.js';
import { SESSION_FILE } from './settings.js';

// The machine folder every session-keyed marker is written under.
const machineDir = (env, platform) => userDirOf(shellEnvOf(env, platform));

/** @type {import('../../types/index.d.ts').Workkit} */
export const workkit = {
  tempDir: async ({ env, platform }) => tempDirOf(env, platform),
  sessionKey: async ({ sessionId }) => sessionKey(sessionId),
  passPath: async ({ pass, sessionId, env, platform }) => passPath(pass, sessionId, machineDir(env, platform)),
  batchHomePath: async ({ sessionId, env, platform }) => batchHomePath(sessionId, machineDir(env, platform)),
  planPath: async ({ root }) => planPath(root),
  shippedPrefix: async () => SHIPPED,
  sessionFile: async () => SESSION_FILE,
};
