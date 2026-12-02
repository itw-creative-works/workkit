// The test library's one entry: Node's own case functions, `test` and `it`
// behind the case deadline, `before` and `after` in hook order (hook-order.js),
// the skip values `needs` and `noDisplay`, and every concern file's exports.
// It loads stdout-guard.js first, for its effect alone. AGENTS.md § Tests.

import './stdout-guard.js';
import { onPath } from './on-path.js';

export { describe, beforeEach, afterEach, mock } from 'node:test';
export { before, after } from './hook-order.js';
export { test, it } from './cases.js';
export * from './process.js';
export * from './scratch.js';
export * from './seed.js';
export * from './suites.js';
export * from './log.js';
export * from './spawn.js';
export * from './expect.js';
export * from './events.js';
export * from './app-cases.js';
export * from './mods.js';
export { toolCase } from './tool-case.js';

// The workflow state directory's name for the test layer. The engine and the
// hooks hold their own copy, so change all three together.
export const WORKKIT_DIR = '.workkit';

// The commands a suite or case runs, as its `skip` value: false when every
// one is on the PATH. A missing one skips, the reason naming each, only in a
// cloud session, which may lack it; anywhere else it throws, failing the file.
//   describe('render', { skip: needs('hugo', 'ffmpeg') }, () => { ... });
export const needs = (...tools) => {
  if (tools.length === 0 || tools.some((tool) => typeof tool !== 'string' || tool === '')) {
    throw new TypeError('needs() takes one or more command names');
  }
  const missing = [...new Set(tools)].filter((tool) => !onPath(tool));
  if (missing.length === 0) return false;
  const reason = `needs ${missing.join(', ')}`;
  if (process.env.CLAUDE_CODE_REMOTE === 'true') return reason;
  throw new Error(`${reason}, not installed`);
};

// Mirrors the engine's `uname -s` question rather than probing PATH for
// launchctl, so the two never disagree about which branch the code takes.
export const hasLaunchd = () => process.platform === 'darwin';

// A case that opens a window, as its `skip` value: false on any platform but
// Linux, and on Linux while DISPLAY or WAYLAND_DISPLAY holds a value.
//   toolCase('the editor host', process.execPath, [file], { skip: noDisplay() });
export const noDisplay = ({ platform = process.platform, env = process.env } = {}) => {
  if (platform !== 'linux' || env.DISPLAY || env.WAYLAND_DISPLAY) return false;
  return 'no display to open a window in: DISPLAY and WAYLAND_DISPLAY are unset';
};
