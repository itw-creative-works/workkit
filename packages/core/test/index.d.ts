// The types of `workkit-core/test`, the door: Node's own case functions keep
// Node's types (`node:test`), and each kit helper is typed from its JSDoc in
// `test/lib/`. Every value the door exports is declared here, and no other;
// the door exports no type.

import type { ChildProcess } from 'node:child_process';

export { describe, beforeEach, afterEach, mock, test, it, before, after } from 'node:test';

type Env = Record<string, string | undefined>;

// The ladder's rungs, the signals `end()` takes.
type Rung = 'SIGINT' | 'SIGTERM' | 'SIGKILL';

interface RunResult {
  status: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
  output: string;
  timedOut: boolean;
}

interface Started {
  child: ChildProcess;
  pid: number | undefined;
  output(): string;
  stdout(): string;
  stderr(): string;
  done: Promise<{ status: number | null; signal: string | null; timedOut: boolean }>;
  end(signal?: Rung): Promise<void>;
}

interface AppEvent {
  id: string;
  name: string;
  status: 'passed' | 'failed' | 'skipped';
  durationMs: number;
  reason?: string;
  error?: { message: string; stack?: string };
  value?: unknown;
}

export declare const WORKKIT_DIR: string;
export declare const QUIET_GIT: Record<string, string>;
export declare const SPAWN_TIMEOUT: number;
export declare const CASE_TIMEOUT: number;
export declare const SUITE_TIMEOUT: number;
export declare const PIPE_GRACE_MS: number;
export declare const POOL: number;
export declare const CASE_INDENT: string;
export declare const EVENT_PREFIX: string;

export declare function needs(...tools: string[]): string | false;
export declare function noDisplay(seams?: { platform?: string; env?: Env }): string | false;

export declare function alive(pid: number): boolean;
export declare function readPid(file: string): number;
export declare function pidIn(file: string): number;
export declare function waitTimedOut(err: Error): boolean;

export declare function mkTmp(prefix: string): string;
// With an `async` build the copier is async too, which takes a `share`.
export declare function seeded<S = null>(build: (dir: string, shape: S) => Promise<void>, options: { share: string }): (dir: string, shape?: S) => Promise<void>;
export declare function seeded<S = null>(build: (dir: string, shape: S) => void, options?: { share?: string }): (dir: string, shape?: S) => void;
export declare function sharedProgram<A>(
  name: string,
  options: {
    command: string;
    args?: string[];
    cwd?: string;
    env?: Env;
    timeout?: number;
    // `log` is the path of the file the program's output goes to. `undefined` is asked again; a throw or a rejection fails the caller.
    ready: (program: { pid: number; log: string }) => A | undefined | Promise<A | undefined>;
  },
  seams?: { platform?: string },
): Promise<A>;

export declare function findSuites(root: string, named?: string[]): string[];
export declare function suiteName(root: string, file: string, paths?: typeof import('node:path')): string;

export declare function indentRest(text: unknown, indent?: string): string;
export declare function indentWriter<R>(write: (text: string, ...rest: any[]) => R): (chunk: string | Uint8Array, ...rest: any[]) => R;

export declare function run(
  cmd: string,
  args: string[],
  opts?: { cwd?: string; env?: Env; input?: string; timeout?: number },
): RunResult;
export declare function start(
  cmd: string,
  args: string[],
  opts?: { cwd?: string; env?: Env; input?: string; stdin?: 'open'; timeout?: number; detached?: boolean },
): Started;
export declare function endTree(
  pid: number,
  signal?: string,
  seams?: { platform?: string; run?: (...args: any[]) => any; systemRoot?: string },
): void;
export declare function endGroup(pid: number): Promise<void>;
export declare function groupLives(pid: number): boolean;

export declare function eventLine(event: AppEvent): string;
export declare function parseEventLine(line: string): AppEvent | null;
export declare function appCases(
  cases: Array<{ id: string; name: string; check?: (value: unknown) => unknown }>,
  drive: (onLine: (line: string) => void) => Promise<void>,
  options?: { timeout?: number },
): void;

export declare function modCase(folder: string): void;
export declare function toolCase(
  name: string,
  command: string,
  args?: string[],
  options?: { cwd?: string; env?: Env; skip?: string | false },
): void;
export declare function suiteTimeout(ms: number): void;
