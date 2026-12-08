/**
 * The contract of the `workkit` noun the kit adds to `$` at engine.create
 * (hooks/mods/noun.js): the paths of the kit's session markers, a repo's batch
 * plan, the kit's temp folder, the ship pass's `shipped ` prefix and the
 * session file's path from the repo root, each answered by the kit's own rule. A plugin that lists `workkit@workkit` under
 * `dependencies` gets this file laid into its `.claude-plugin/types/workkit/`.
 */

/**
 * The variables the kit's path rules read, as the caller read them: each a
 * string, or absent when unset.
 */
export type WorkkitEnv = {
  WORKFLOW_HOME?: string;
  HOME?: string;
  USERPROFILE?: string;
  TMPDIR?: string;
  TMP?: string;
  TEMP?: string;
  LOCALAPPDATA?: string;
};

/**
 * Where a path is asked for: the variables, and the platform, `win32` on
 * Windows and any other string elsewhere.
 */
export type WorkkitPlace = {
  env: WorkkitEnv;
  platform: string;
};

/** A place and the session a session-keyed marker belongs to. */
export type WorkkitSession = WorkkitPlace & {
  sessionId: string;
};

/** An owner pass a reader outside the kit may find. */
export type WorkkitPass = 'findings' | 'ship';

/** The noun: every method one plain-data argument and a string answer. */
export type Workkit = {
  /** The temp folder the kit keeps per-session files under. */
  tempDir: (input: WorkkitPlace) => Promise<string>;
  /** A session id as a marker's file name: every character but a letter or a digit as `_`. */
  sessionKey: (input: { sessionId: string }) => Promise<string>;
  /** The file the session's owner pass is held in. */
  passPath: (input: WorkkitSession & { pass: WorkkitPass }) => Promise<string>;
  /** The batch home: the marker holding the repo root of the session's project root. */
  batchHomePath: (input: WorkkitSession) => Promise<string>;
  /** The batch plan file of a repo root. */
  planPath: (input: { root: string }) => Promise<string>;
  /** What a ship pass's line for a repo whose ship has ended starts with, the root after it. */
  shippedPrefix: () => Promise<string>;
  /** The session file's path from the repo root: the agents' session queue. */
  sessionFile: () => Promise<string>;
};

declare module 'claude-code' {
  interface EngineInterface {
    workkit: Workkit;
  }
}
