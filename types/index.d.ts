/**
 * The contract of the `workkit` noun the kit adds to `$` at engine.create
 * (hooks/mods/noun.js): the paths of the kit's session markers, the work folder a
 * work marker names, a work folder's batch plan and session file, the kit's temp folder,
 * gh's hosts file and the repo a gh call acts on, a Bash call's commands, the write a command makes and whether
 * an engine fs refusal means a path is not there; whether the owner passes hold an order of his, the read of the open
 * issues at `status:building`, whether a file is generated, a test file or code, and whose words a prompt is,
 * each answered by the kit's own rule; and the ask that keeps the computer awake. A plugin that lists `workkit@workkit` under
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
export type WorkkitPass = 'findings' | 'ship' | 'repos';

/** A prompt's `prompt.submit` origin, null when none was seen. */
export type WorkkitOrigin = { kind: string } | null;

/** One write a command makes: the command as `<program> <words>`, its kind, and the words of the command it runs that makes it. */
export type WorkkitWrite = {
  write: string;
  /**
   * `build` an issue edit adding `status:building` or an issue created at it, `record` any other `gh issue` or `workkit
   * issue` write, `batch-go` a batch go, `join` a batch add with `--batch`, else `write`.
   */
  kind: 'write' | 'build' | 'record' | 'batch-go' | 'join';
  /** The words of the one command that makes it: the command itself, or one command of a shell's `-c` script. */
  words: string[];
};

/** An open issue at a stage, with its body. */
export type WorkkitIssue = {
  number: number;
  body: string;
};

/** The reads the generated check needs, which the caller makes over `$`. */
export type WorkkitGeneratedReads = {
  /** The one `git check-attr` of the three marks, generated, vendored and documentation; null with `dir` null, where the defaults alone answer. */
  argv: string[] | null;
  /** The read's stdin: each path and a NUL. */
  stdin: string;
  /** Each path whose kind the `dist/`/`build/` default asks. */
  stats: string[];
};

/** A generated file, and why it is. */
export type WorkkitGenerated = {
  file: string;
  why: string;
};

/** The reads a written path's place is answered from, which the caller makes over `$`. */
export type WorkkitPlaceReads = {
  /** One git read of the repo root and git's prefix, run in the folder `placeAt` names. */
  argv: string[];
  /** The folders to stat, nearest first: the path's folder, then each above it, whose kinds `placeAt` takes. */
  stats: string[];
};

/** Where a written path sits: the folder its read ran in, the repo root and the path from it, both null in no repo. */
export type WorkkitFilePlace = {
  at: string;
  root: string | null;
  rel: string | null;
};

/** A program's run as the engine's `$.process.run` answers it; one that did not start is `isStarted: false` with its error as `stderr`. */
export type WorkkitRun = {
  isStarted?: boolean;
  exitCode?: number | null;
  stdout?: string;
  stderr?: string;
  isStdoutTruncated?: boolean;
};

/**
 * One hold on the computer's keep-awake list. It ends when it is let go, when the program that asked ends (for a plugin's
 * ask, Claude Code), and at whichever end of its own it names, `until` or `quiet`.
 */
export type WorkkitHold = {
  /** Its name on the list, of letters, digits, `.`, `_` and `-`; the same id asked again is the same hold. */
  id: string;
  /** What holds the computer awake, in words a person reads. */
  what: string;
  /** When it ends, in milliseconds since the epoch. */
  until?: number;
  /** It ends once none of these files changed for that many minutes, a folder counting by its newest file. */
  quiet?: { paths: string[]; minutes: number };
  /** The screen stays on too. */
  screen?: boolean;
  /** On mains power a sleep that is not idle sleep is refused too. Windows has no such call and ignores it. */
  strict?: boolean;
};

/** What an ask to stay awake answers. */
export type WorkkitHeld = {
  /** Whether the holds are on the list, with a manager running or started. */
  held: boolean;
  /** Whether this system can hold at all; false with the ask turned off (`WORKKIT_AWAKE=off`) too. */
  isSupported: boolean;
  /** Why the holds are not held, as a line for a person; null when they are, or when nothing here can hold. */
  why: string | null;
};

/**
 * The noun: every method one plain-data argument and its answer: a string (`ghRepo`, `workFolderOf` and `codeFamily`
 * also null, `runSaid`, `placeAt`), a boolean (`stagesCall`, `gone`, `orderCovers`, `runFailed`, `testName`, `testPath`,
 * `parked`, `ownerOrigin`, `ownerPrompt`), word lists (`commandsIn`, `buildingRead`), a list of writes (`writesOf`), or an
 * object (`buildingIssues` also null, `generatedReads`, `generated`, `runRead`, `runThrown`, `placeReads`, `place`,
 * `holdAwake`), nothing for `letSleep`. The one that runs a caller's program, `runBeside`, answers a stream.
 */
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
  /**
   * Whether an order the ship pass `held` (its text at `passPath`, null for none) holds covers the writes of the command
   * `words`: each write it makes (`writesOf`) is an act of the ship (git's commit or push, the stage a `workkit ship`
   * call runs to) whose covering word is held, `ship` for every stage, `ship:no-deploy` and `agent:ok <root>` for every
   * stage but the deploy, `deploy` for the deploy alone. A write that is no such act is covered by none, a script holding one included, and a
   * record or an ask covers nothing.
   */
  orderCovers: (input: { held: string | null; words: string[] }) => Promise<boolean>;
  /**
   * Every write a command makes, in order, `words` its words as `commandsIn` splits them, its program found past wrappers
   * (`sudo`, `env`, `timeout`) and a shell's `-c` script read as the commands it runs; none for a command that writes nothing.
   */
  writesOf: (input: { words: string[] }) => Promise<WorkkitWrite[]>;
  /** The argv of the read of the open issues at `status:building` with their bodies, the full-suite hold's read; `repo` names another repo. */
  buildingRead: (input: { repo?: string }) => Promise<string[]>;
  /** Each issue at `status:building` in the answer `text` of `buildingRead`'s read; null for an answer that does not parse. */
  buildingIssues: (input: { text: string }) => Promise<WorkkitIssue[] | null>;
  /**
   * The reads of the working tree's generated marks for `files`, relative to `dir`, the repo root (git reads there, and
   * the defaults judge each path from it), or absolute with `dir` null. The caller runs `argv` with `stdin` and stats
   * each `stats` path, then hands both to `generated`.
   */
  generatedReads: (input: { dir: string | null; files: string[] }) => Promise<WorkkitGeneratedReads>;
  /**
   * The generated ones among `files`, each with its reason: `dir` and `files` as `generatedReads` took them, `stdout` the
   * read's output (null for the defaults alone), `kinds` each `stats` path's kind.
   */
  generated: (input: { dir: string | null; files: string[]; stdout: string | null; kinds: Record<string, 'file' | 'dir' | null> }) => Promise<WorkkitGenerated[]>;
  /** The reads a written path's place is answered from: the caller stats each of `stats`, hands their kinds to `placeAt`, runs `argv` there, then hands its run to `place`. */
  placeReads: (input: { file: string }) => Promise<WorkkitPlaceReads>;
  /** The folder the place's read runs in: the nearest of `placeReads`' `stats` that is there by `kinds` (a stat's kind, null where it is not), the last if none is. */
  placeAt: (input: { file: string; kinds: Record<string, string | null> }) => Promise<string>;
  /**
   * Where `file` sits, from its read run in `at`: the repo root git names and the path from it (git's prefix, then the
   * rest of the path, a folder not made yet kept); both null in no repo, or for a read that failed as `runFailed` reads one.
   */
  place: (input: { file: string; at: string; run: WorkkitRun }) => Promise<WorkkitFilePlace>;
  /** Whether a path sits under an `_attic/` folder, the parked files no check judges; asked of the path from its repo root. */
  parked: (input: { path: string }) => Promise<boolean>;
  /**
   * A run the caller made as the kit reads one: as it came, but one whose stdout was cut is a failed run, exit 1, its
   * stdout dropped and its stderr the line naming the cut (`<program>: its output passed the limit a run keeps`).
   */
  runRead: (input: { argv: string[]; run: WorkkitRun }) => Promise<WorkkitRun>;
  /** A run the caller made that threw (could not start, or outlived its timeout), as the kit reads one: exit 1, not started, `message` its stderr. */
  runThrown: (input: { message: string }) => Promise<WorkkitRun>;
  /** Whether a run the caller made failed as the kit reads one: it did not start, exited past 0 or came back with its stdout cut. */
  runFailed: (input: { run: WorkkitRun }) => Promise<boolean>;
  /** A run as the kit's refusals and notes name it: `<argv>: <exit, or did not start>`, then its stderr trimmed when it says anything. */
  runSaid: (input: { argv: string[]; run: WorkkitRun }) => Promise<string>;
  /**
   * Runs a program nothing waits for: `argv` in `cwd` (the session's folder) with `env` set over its variables, ended after
   * `timeoutMs` (30 seconds). The stream has no pieces: read to its end, `result` is the run, one that could not start or
   * was still going at the limit as `runThrown` answers it. Claude Code holds the owner's next message back while a
   * `$.process.run` or a plain noun call still goes, one left running after its hook too, and never for a stream.
   */
  runBeside: (input: { argv: string[]; cwd?: string; env?: Record<string, string>; timeoutMs?: number }) => AsyncGenerator<never, WorkkitRun> & { readonly result: Promise<WorkkitRun> };
  /**
   * Keeps the computer awake for as long as the holds stand, all of them asked at once. Holds that stand already, each with
   * the same `until`, cost a few file reads and start no program, so a caller asks again as often as it likes.
   */
  holdAwake: (input: { holds: WorkkitHold[] }) => Promise<WorkkitHeld>;
  /** Lets go each of these holds that is there, starting no program; it rejects for one it could not let go. */
  letSleep: (input: { ids: string[] }) => Promise<void>;
  /** Whether a path's name is a test file's (`*.test.*`, `*.spec.*`, `*_test.*`). */
  testName: (input: { path: string }) => Promise<boolean>;
  /** Whether a path is a test file: a test name, or a file under a `test/`, `tests/` or `__tests__/` folder. */
  testPath: (input: { path: string }) => Promise<boolean>;
  /** A code file's comment family: `js` for a JavaScript or TypeScript file, `hash` for any other code file, null for no code file. */
  codeFamily: (input: { path: string }) => Promise<'js' | 'hash' | null>;
  /** Whether a prompt's origin can be the owner's, or none was seen. */
  ownerOrigin: (input: { origin: WorkkitOrigin }) => Promise<boolean>;
  /** Whether a submitted prompt is the owner's: its origin can be his, or none was seen, and its text carries no frame. */
  ownerPrompt: (input: { text: string; origin: WorkkitOrigin }) => Promise<boolean>;
  /** The prompt with every block wrapped in a tag pair taken out, the innermost first, until nothing changes. */
  unwrapped: (input: { text: string }) => Promise<string>;
};

declare module 'claude-code' {
  interface EngineInterface {
    workkit: Workkit;
  }
}
