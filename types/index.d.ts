/**
 * The contract of the `workkit` noun the kit adds to `$` at engine.create
 * (hooks/mods/noun.js): the paths of the kit's session markers, the work folder a
 * work marker names, a work folder's batch plan and session file, the kit's temp folder,
 * the ship pass's `shipped ` prefix, gh's hosts file and the repo a gh call acts on, a Bash call's commands and whether
 * an engine fs refusal means a path is not there, each answered by the kit's own rule. A plugin that lists `workkit@workkit` under
 * `dependencies` gets this file laid into its `.claude-plugin/types/workkit/`.
 */

/**
 * The variables the kit's path rules read, as the caller read them: each a
 * string, or absent when unset.
 */
export type WorkkitEnv = {
  WORKKIT_USER_DIR?: string;
  HOME?: string;
  USERPROFILE?: string;
  TMPDIR?: string;
  TMP?: string;
  TEMP?: string;
  LOCALAPPDATA?: string;
  GH_CONFIG_DIR?: string;
  XDG_CONFIG_HOME?: string;
  APPDATA?: string;
  GH_HOST?: string;
  CLAUDE_CODE_REMOTE?: string;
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

/** The noun: every method one plain-data argument and a string answer (`ghRepo` and `workFolderOf` also null; `stagesCall` and `gone` a boolean, `commandsIn` word lists). */
export type Workkit = {
  /** The temp folder the kit keeps per-session files under. */
  tempDir: (input: WorkkitPlace) => Promise<string>;
  /** A session id as a marker's file name: every character but a letter or a digit as `_`. */
  sessionKey: (input: { sessionId: string }) => Promise<string>;
  /** The file the session's owner pass is held in. */
  passPath: (input: WorkkitSession & { pass: WorkkitPass }) => Promise<string>;
  /** The work marker: the session's one JSON line naming the work folder it holds or held, whose text `workFolderOf` reads. */
  workMarkerPath: (input: WorkkitSession) => Promise<string>;
  /** The work folder, absolute, a work marker's text names while the chat holds it; null for no text, `held: false` or a text that does not read. */
  workFolderOf: (input: { text: string | null }) => Promise<string | null>;
  /** The batch plan file of a work folder, absolute. */
  planPath: (input: { folder: string }) => Promise<string>;
  /** What a ship pass's line for a repo whose ship has ended starts with, the root after it. */
  shippedPrefix: () => Promise<string>;
  /** The session queue file of a work folder, absolute. A plugin keeps its own per-work file in the same folder, at zero bytes while it holds nothing. */
  sessionFile: (input: { folder: string }) => Promise<string>;
  /** gh's hosts file, whose text `ghRepo` takes: in GH_CONFIG_DIR, else XDG_CONFIG_HOME/gh, else on Windows APPDATA/GitHub CLI, else the home's .config/gh. */
  ghHostsPath: (input: WorkkitPlace) => Promise<string>;
  /**
   * The `owner/repo` a gh call acts on, in gh's own order: `named` (GH_REPO, `--repo`) when given, else from
   * `remotes` (the stdout of `git config --get-regexp ^remote\.`) the remote gh takes, counting only a remote on a host
   * gh knows, as the gh shim does: `env.GH_HOST` alone when set, else github.com and each host `hostsText`
   * (the text of the file at `ghHostsPath`, null when there is none) names; every host when `env.CLAUDE_CODE_REMOTE`
   * is `true`, a cloud session, whose origin is its proxy's. Null when none names a repo.
   */
  ghRepo: (input: { named: string | null; remotes: string | null; hostsText: string | null; env: WorkkitEnv }) => Promise<string | null>;
  /**
   * Whether the call `argv` (a `workkit` call's arguments, the command first) runs the ship's stages program:
   * `ship` bare, with a flag first or with a stage word (`ship`, `ship --version 1.2.0`, `ship push`);
   * `ship items` and `ship nope` do not.
   */
  stagesCall: (input: { argv: string[] }) => Promise<boolean>;
  /**
   * Each simple command of the shell text `text`, its words in order, split as a POSIX shell splits it and nothing
   * expanded: a here-document's lines, a comment and an arithmetic `((...))` command skipped, and the words that only
   * open a command (`then`, `!`) and its leading `NAME=value` assignments left off, so each first word is its program.
   * A substitution inside double quotes or arithmetic is read too, its commands before the command holding it.
   */
  commandsIn: (input: { text: string }) => Promise<string[][]>;
  /**
   * Whether a `$.fs` call's rejection, its `message`, says the path is not there or is no folder (ENOENT or ENOTDIR),
   * the engine carrying the cause's code in the message alone, so a reader takes such a path as holding nothing.
   */
  gone: (input: { message: string }) => Promise<boolean>;
};

declare module 'claude-code' {
  interface EngineInterface {
    workkit: Workkit;
  }
}
