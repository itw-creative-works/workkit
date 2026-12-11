/**
 * hooks/mods/session-guard.js: docs:session-guard's verdict on a write that
 * leaves `.workkit/state/session.md` past either cap, judged on the file as
 * written, and its reminder on a write to one of the three homes a line can
 * live in (docs/hooks.md § docs:session-guard).
 */

import { inDocSet } from './board-guard.js';
import { homeOf } from './log.js';
import { KIT_REPO, repoSlug, rosterOf, rosterPath } from './optin.js';
import { SESSION_FILE } from './settings.js';
import { rowsOf } from './text.js';

// The content-line count and its bar are docs:session's too (mods/session.js).
const MAX_BULLET_CHARS = 350;
export const MAX_CONTENT_LINES = 40;

const BULLET = /^[ \t]*[-*][ \t]/;
const NOT_CONTENT = /^\s*$|^\s*#|^\s*>|^\s*<!--/;

const KIT_SENTENCE = `A change to workkit itself goes on a workkit issue (${KIT_REPO}).`;

// One spelling: a Windows path's backslashes read as slashes, in the lines too.
const slashed = (path) => String(path ?? '').replace(/\\/g, '/');
const isSessionFile = (file) => `/${file}`.endsWith(`/${SESSION_FILE}`);

const countContent = (rows) => rows.filter((row) => !NOT_CONTENT.test(row)).length;

/**
 * The content lines of a session.md: non-blank, not a heading, a blockquote
 * or an HTML comment, so the seeded template counts zero.
 * @param {string} text the file's text
 * @returns {number}
 */
export function contentLineCount(text) {
  return countContent(rowsOf(text));
}

/**
 * The bounce for an over-cap session.md, or null for any other file and for
 * one inside both caps.
 * @param {string} path the written file's path
 * @param {string|null|undefined} text the file's text, null when it is gone
 * @returns {string|null}
 */
export function sessionGuardVerdict(path, text) {
  const file = slashed(path);
  if (!isSessionFile(file)) return null;
  if (typeof text !== 'string') return null;
  const rows = rowsOf(text);
  let problems = '';
  // The first bullet over the cap is enough; the rest surface on the next write.
  const offender = rows.find((row) => BULLET.test(row) && [...row].length > MAX_BULLET_CHARS);
  if (offender) {
    problems += `\n  - a bullet is ${[...offender].length} chars (cap ${MAX_BULLET_CHARS}): ${[...offender].slice(0, 60).join('')}…`;
  }
  const lines = countContent(rows);
  if (lines > MAX_CONTENT_LINES) problems += `\n  - ${lines} content lines (cap ${MAX_CONTENT_LINES}).`;
  if (!problems) return null;
  return `session-guard: ${file} is a queue, not a journal. Prune it before any other work.${problems}\nPromote anything durable to its issue or the CHANGELOG, delete what has already shipped, and split or trim an oversized bullet.`;
}

/**
 * Whether the written file is the user's global `<home>/.claude/AGENTS.md`,
 * or the file its link really points at.
 * @param {string|null} file the written file's path
 * @param {object} env the variables the module read
 * @param {{real: function}} io async `real`, a path's real path or null
 * @returns {Promise<boolean>}
 */
export async function isGlobalAgents(file, env, io) {
  const home = slashed(homeOf(env));
  if (!file || !home) return false;
  const global = `${home}/.claude/AGENTS.md`;
  if (slashed(file) === global) return true;
  const real = await io.real(global);
  return real !== null && slashed(real) === slashed(file);
}

// The line for the home the file is, checked global, session, then repo docs; null for any other file.
async function homeLine(file, rel, env, io) {
  if (await isGlobalAgents(file, env, io)) {
    return `session-guard: ~/.claude/AGENTS.md holds every repo of this user. A line for this session only goes in ${SESSION_FILE}; a line for this repo alone goes in its AGENTS.md or docs/<topic>.md.`;
  }
  if (isSessionFile(slashed(file))) {
    return `session-guard: ${SESSION_FILE} holds this session only. A line for this repo in every session goes in its AGENTS.md or docs/<topic>.md; a line for every repo of this user goes in ~/.claude/AGENTS.md.`;
  }
  if (typeof rel === 'string' && inDocSet(rel, ['AGENTS.md', 'docs/'])) {
    return `session-guard: ${rel} holds this repo, in every session. A line for this session only goes in ${SESSION_FILE}; a line for every repo of this user goes in ~/.claude/AGENTS.md.`;
  }
  return null;
}

/**
 * The reminder line for a write to one of the three homes a line can live in,
 * ending with the workkit-issue sentence when the roster holds the kit's repo;
 * null for any other file. It never blocks.
 * @param {string|null} file the written file's path
 * @param {string|null} rel the file's path from the call's own repo root, null outside it
 * @param {object} env the variables the module read
 * @param {{real: function, read: function, run: function}} io the hooks' io
 * @returns {Promise<string|null>}
 */
export async function homeReminder(file, rel, env, io) {
  const line = await homeLine(file, rel, env, io);
  if (!line) return null;
  const kit = await rosterPath(KIT_REPO, await rosterOf(env, io.read), io.read, (dir) => repoSlug(dir, io.run));
  return kit === null ? line : `${line} ${KIT_SENTENCE}`;
}
