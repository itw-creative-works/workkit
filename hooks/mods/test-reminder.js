/**
 * hooks/mods/test-reminder.js: safety:test-reminder's question, asked once per
 * file per session, whether a written code file that no test names needs a
 * test (docs/hooks.md § safety:test-reminder). Its path shapes are the one
 * home the commit gate, the change tracker and the `$.workkit` noun read too.
 */

import { escapeRegex } from './text.js';

const JS_EXTS = 'js|cjs|mjs|ts|cts|mts|jsx|tsx';
/** A JavaScript or TypeScript file: the extensions the lexer reads as JavaScript. */
export const JS_FILE = new RegExp(String.raw`\.(${JS_EXTS})$`);
/** A code extension: the one list every code-versus-docs judgment reads (the commit gate, the change tracker). */
export const CODE_EXT = new RegExp(String.raw`\.(${JS_EXTS}|sh|bash|zsh|ps1|py|rb)$`);
const WORD = 'A-Za-z0-9_';

/**
 * Whether the basename is test-shaped (`*.test.*`, `*.spec.*`, `*_test.*`).
 * @param {string} path a repo path
 * @returns {boolean}
 */
export function isTestName(path) {
  return /(\.test\.|\.spec\.|_test\.)/.test(String(path).split('/').pop());
}

/**
 * Whether a path is a test file by name or sits under a `test`, `tests` or
 * `__tests__` folder at any depth.
 * @param {string} path a repo path
 * @returns {boolean}
 */
export function isTestPath(path) {
  return isTestName(path) || /(^|\/)(test|tests|__tests__)\//.test(path);
}

/**
 * Whether a path sits under an `_attic/` folder, the parked files no check judges: no test is owed for one
 * (isCodePath), safety:vendor-guard lets its edit through, and a plugin beside the kit leaves it alone (the
 * `$.workkit` noun's `parked`).
 * @param {string} path a path, from the repo root so a folder above the repo does not count
 * @returns {boolean}
 */
export const isParked = (path) => /(^|\/)_attic\//.test(String(path));

/**
 * Whether a path is source the test obligation covers: a code extension,
 * never a test path, a `*.config.*` file, or a parked one (isParked).
 * @param {string} path a repo path
 * @returns {boolean}
 */
export function isCodePath(path) {
  const base = String(path).split('/').pop();
  if (isTestPath(path) || isParked(path) || base.includes('.config.')) return false;
  return CODE_EXT.test(base);
}

/**
 * A code file's comment family: `'js'` for a JavaScript or TypeScript file
 * (`JS_FILE`), `'hash'` for every other code extension (`CODE_EXT`), null for
 * no code file.
 * @param {string} path a path
 * @returns {'js'|'hash'|null}
 */
export function codeFamily(path) {
  const base = String(path).split('/').pop();
  if (JS_FILE.test(base)) return 'js';
  return CODE_EXT.test(base) ? 'hash' : null;
}

/**
 * The question for a written file, or null: no code file, a test names it,
 * or it was asked about already this session.
 * @param {{root: string, rel: string, files: string[], tests: object}} facts
 *   the repo root, the file relative to it, every tracked and untracked repo
 *   file, and the test files' texts (a path to text map, or a list of texts)
 * @param {Iterable<string>} [seen] the `<root>/<rel>` files asked about this session
 * @returns {string|null}
 */
export function testReminderContext(facts, seen = []) {
  const { root, files = [], tests = {} } = facts;
  const rel = String(facts.rel ?? '').replace(/\\/g, '/');
  if (!isCodePath(rel) || [...seen].includes(`${root}/${rel}`)) return null;
  const base = rel.split('/').pop();
  const sameBase = files.filter((file) => file === base || file.endsWith(`/${base}`)).length;
  // A basename two files share is named by <parent>/<base>; a root file keeps it.
  const parent = rel.split('/').slice(-2, -1)[0];
  const key = sameBase !== 1 && rel !== base ? `${parent}/${base}` : base;
  const word = new RegExp(`(?<![${WORD}])${escapeRegex(key)}(?![${WORD}])`);
  const stem = base.includes('.') ? base.slice(0, base.lastIndexOf('.')) : base;
  const required = new RegExp(`/${escapeRegex(stem)}["']`);
  const texts = Object.values(tests).map(String);
  if (texts.some((text) => word.test(text)) || texts.some((text) => required.test(text))) return null;
  return `${rel} has no test naming it. Does this change need one? If not, say why in the Proof: line.`;
}
