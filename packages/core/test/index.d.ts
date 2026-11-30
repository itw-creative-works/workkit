// The types of `workkit-core/test`, the door: Node's own case functions keep
// Node's types (`node:test`), and each kit helper is typed from its JSDoc in
// `test/lib/`. Every value the door exports is declared here, and no other;
// the one type exported is `Matchers`, for a suite to augment.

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

// The matchers on every expectation. A suite types the ones it adds with `expect.extend` by
// augmenting it: `declare module 'workkit-core/test' { interface Matchers<R> { toBeFoo(): R } }`.
export interface Matchers<R> {
  toBe(expected: unknown): R;
  toEqual(expected: unknown): R;
  toStrictEqual(expected: unknown): R;
  toMatchObject(expected: object): R;
  toBeTruthy(): R;
  toBeFalsy(): R;
  toBeDefined(): R;
  toBeUndefined(): R;
  toBeNull(): R;
  toBeNaN(): R;
  toContain(expected: unknown): R;
  toHaveLength(expected: number): R;
  toHaveProperty(path: string | Array<string | number>, value?: unknown): R;
  toMatch(expected: string | RegExp): R;
  toBeInstanceOf(expected: Function): R;
  toBeTypeOf(expected: string): R;
  toBeGreaterThan(expected: number | bigint): R;
  toBeGreaterThanOrEqual(expected: number | bigint): R;
  toBeLessThan(expected: number | bigint): R;
  toBeLessThanOrEqual(expected: number | bigint): R;
  toBeCloseTo(expected: number, digits?: number): R;
  toThrow(expected?: string | RegExp | Function | Error): R;
}

interface Settled extends Matchers<Promise<void>> {
  readonly not: Matchers<Promise<void>>;
}

interface Expectation extends Matchers<void> {
  readonly not: Matchers<void>;
  readonly resolves: Settled;
  readonly rejects: Settled;
}

// An added matcher: `this` says how it was called, `message` gives the failure text.
type Matcher = (
  this: { isNot: boolean; promise: '' | 'resolves' | 'rejects' },
  actual: any,
  ...args: any[]
) => { pass: boolean; message: () => string } | Promise<{ pass: boolean; message: () => string }>;

interface Expect {
  (actual: unknown, message?: string): Expectation;
  fail(message: string): never;
  extend(added: Record<string, Matcher>): void;
}

interface AppEvent {
  id: string;
  name: string;
  status: 'passed' | 'failed' | 'skipped';
  durationMs: number;
  reason?: string;
  error?: { message: string; stack?: string };
}

export declare const WORKKIT_DIR: string;
export declare const SPAWN_DEADLINE: number;
export declare const CASE_DEADLINE: number;
export declare const SUITE_DEADLINE: number;
export declare const PIPE_GRACE_MS: number;
export declare const POOL: number;
export declare const CASE_INDENT: string;
export declare const EVENT_PREFIX: string;

export declare function needs(...tools: string[]): string | false;
export declare function hasLaunchd(): boolean;
export declare function noDisplay(seams?: { platform?: string; env?: Env }): string | false;

export declare function alive(pid: number): boolean;
export declare function until(predicate: () => unknown, ms?: number): Promise<boolean>;
export declare function elapsedUntil(predicate: () => unknown, ms?: number): Promise<number>;
export declare function readPid(file: string): number;
export declare function pidIn(file: string): number;

export declare function mkTmp(prefix: string): string;
export declare function seeded<S = null>(build: (dir: string, shape: S) => void): (dir: string, shape?: S) => void;

export declare function findSuites(root: string, named?: string[]): string[];
export declare function suiteName(root: string, file: string, paths?: typeof import('node:path')): string;

export declare function indentRest(text: unknown, indent?: string): string;
export declare function indentWriter<R>(write: (text: string, ...rest: any[]) => R): (chunk: string | Uint8Array, ...rest: any[]) => R;

export declare function run(
  cmd: string,
  args: string[],
  opts?: { cwd?: string; env?: Env; input?: string; deadline?: number },
): RunResult;
export declare function start(
  cmd: string,
  args: string[],
  opts?: { cwd?: string; env?: Env; input?: string; stdin?: 'open'; deadline?: number; detached?: boolean },
): Started;
export declare function endTree(
  pid: number,
  signal?: string,
  seams?: { platform?: string; run?: (...args: any[]) => any; systemRoot?: string },
): void;
export declare function endGroup(pid: number): Promise<void>;
export declare function groupLives(pid: number): boolean;

export declare const expect: Expect;

export declare function eventLine(event: AppEvent): string;
export declare function parseEventLine(line: string): AppEvent | null;
export declare function appCases(
  cases: Array<{ id: string; name: string }>,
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
