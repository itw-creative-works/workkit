/**
 * hooks/mods/text.js: the small text rules the hooks module and the engine's
 * Node files share, one home for both: the mods import it, the engine
 * `require()`s it.
 */

/**
 * The text without its trailing newlines, as a shell's `$(...)` takes a
 * program's output; null or undefined reads as ''.
 * @param {*} text the text
 * @returns {string}
 */
export const chomp = (text) => String(text ?? '').replace(/\n+$/, '');

/**
 * A text with ASCII letters lowered and every other character kept, as
 * `LC_ALL=C tr` folds it.
 * @param {string} text the text
 * @returns {string}
 */
export const lowered = (text) => text.replace(/[A-Z]/g, (c) => c.toLowerCase());

/**
 * A failed program's cause: the first line of its stderr, trimmed, or
 * `fallback` when stderr says nothing.
 * @param {string|Buffer|null|undefined} stderr what the program wrote to stderr
 * @param {string} fallback the cause when stderr says nothing
 * @returns {string}
 */
export const firstErrLine = (stderr, fallback) => String(stderr ?? '').trim().split('\n')[0].trim() || fallback;

/**
 * A failed program's own last word: the last line of its stderr, trimmed, or
 * `fallback` when stderr says nothing.
 * @param {string|Buffer|null|undefined} stderr what the program wrote to stderr
 * @param {string} fallback the cause when stderr says nothing
 * @returns {string}
 */
export const lastErrLine = (stderr, fallback) => String(stderr ?? '').trim().split('\n').pop().trim() || fallback;

/**
 * Whether the engine refused a `$.fs` call because the path is not there or is no folder: its rejection
 * carries the cause's code in its message alone (`<plugin>: $.fs.list(<path>) failed: ENOENT`).
 * @param {string} message the rejection's message
 * @returns {boolean}
 */
export const goneError = (message) => /: (?:ENOENT|ENOTDIR)\b/.test(String(message ?? ''));

/**
 * A text's words, each a run of characters with no whitespace, as a batch's name
 * and description, the CHANGELOG word cap, the version stamp's folders and the
 * tower's port list read them.
 * @param {string} text the text
 * @returns {string[]} [] for blank text
 */
export const wordsOf = (text) => text.split(/\s+/).filter(Boolean);

/**
 * The plural ending a count takes: '' for one, 's' for any other.
 * @param {number} n the count
 * @returns {string}
 */
export const plural = (n) => (n === 1 ? '' : 's');

/**
 * A text's rows, a final newline ending the last row rather than opening one.
 * @param {string} text the text
 * @returns {string[]}
 */
export function rowsOf(text) {
  const rows = text === '' ? [] : text.split('\n');
  if (rows.at(-1) === '') rows.pop();
  return rows;
}

// A row that is no content: blank, a heading, a blockquote or an HTML comment.
const NOT_CONTENT = /^\s*$|^\s*#|^\s*>|^\s*<!--/;

/**
 * The content lines of a session.md: non-blank, not a heading, a blockquote
 * or an HTML comment, so the seeded template counts zero.
 * @param {string} text the file's text
 * @returns {number}
 */
export const contentLineCount = (text) => rowsOf(text).filter((row) => !NOT_CONTENT.test(row)).length;

/**
 * The stderr line of a run failed because its output passed the limit a run
 * keeps: the engine's `run` and the real machine's (workflow/lib/io.js) both say it.
 * @param {string} program the program run, as its argv names it
 * @returns {string}
 */
export const outputCut = (program) => `${program}: its output passed the limit a run keeps`;

/**
 * What a whole write's temp file puts between the file's name and the writing process's pid, `<file>.tmp.<pid>`.
 * Twin of workflow/lib/temp.js's, which a copy of workflow/ alone must load and no in-process mod can:
 * change both together (test/scripts/one-home.test.js pins them equal).
 */
export const TEMP_INFIX = '.tmp.';

/**
 * Whether a name is a write's temp file of the file named <base>, `<base>` TEMP_INFIX `<digits>`: a work folder's
 * emptiness (folderEmpty in work.js) judges a leftover by it, the twin of leftTemps' judge in workflow/lib/temp.js.
 * @param {string} name a name in the folder
 * @param {string} base the file's own name
 * @returns {boolean}
 */
export const isTempName = (name, base) => name.startsWith(`${base}${TEMP_INFIX}`) && /^\d+$/.test(name.slice(base.length + TEMP_INFIX.length));
