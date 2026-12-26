/**
 * workflow/issue/rewrite.js: the one judge of an issue's new text before gh writes it, for `workkit issue edit` and
 * for the gh shim's gate (safety:spec-guard): the new text in the issue format, and, where the old text was not, every
 * fact of the old text still in the new one; the verb, which knows when its writer read the issue, also holds it to
 * the issue as GitHub holds it now (docs/project-state.md § Issue anatomy).
 * Usage: const { rewriteRefusal } = require('./rewrite');
 */

const { escapeRegex } = require('../../hooks/mods/text.js');
const { isPull, statusWords } = require('../../hooks/mods/proof.js');
const {
  misses, titleMisses, dueAtRest, bodyLines,
} = require('../../tower/app/targets/web/src/assets/js/libs/tower/github/issue-format.js');

// The number of an ordered list's item, which is no fact of the text.
const LIST_NUMBER = /^[\s>]*\d+[.)]\s+/;

// One fact of a prose line, the first kind that matches where it stands, so a link's digits are no number of their own:
// a code span, double-quoted words, a link, an issue number with its repo, then a word, kept when a login or one
// holding a digit (a count, a date, a version, a commit).
const FACT = new RegExp([
  /(?<!`)(`+)(?!`)(.+?)(?<!`)\1(?!`)/,
  /["“]([^"“”]+)["”]/,
  /(https?:\/\/[^\s<>"'`)\]]+)/,
  /((?<![\w./-])[\w./-]*#\d+(?!\w|[.,:-]\w))/,
  /(@?\w+(?:[.,:-]\w+)*)/,
].map(({ source }) => source).join('|'), 'g');

const factsIn = (line) => [...line.replace(LIST_NUMBER, '').matchAll(FACT)]
  .map(([, , span, quoted, link, issue, word]) => span ?? quoted ?? link?.replace(/[.,;:!?]+$/, '') ?? issue ?? (/^@|\d/.test(word) ? word : ''));

/**
 * A text's facts, each once, in its order: its links, issue numbers, `@logins`, numbers, code spans, code block
 * lines and double-quoted words, each without its marks.
 * @param {string} text
 * @returns {string[]}
 */
const factsOf = (text) => [...new Set(bodyLines(text).flatMap(({ text: line, code }) => (code ? [line] : factsIn(line)))
  .map((fact) => fact.trim()).filter(Boolean))];

// What keeps a fact from standing whole where it is found: before a bare `#12` a repo, before any other a longer word;
// after a link the rest of a longer one, after any other the rest of a word, a number or a version.
const edgesOf = (fact) => {
  const wordy = /^\w/.test(fact) ? '(?<!\\w)' : '';
  const before = /^#\d/.test(fact) ? '(?<![\\w/])' : wordy;
  if (/^https?:\/\//.test(fact)) return { before, after: '(?!\\w|[/#]|[?&=%.,:-]\\w)' };
  return { before, after: /\w$/.test(fact) ? '(?!\\w|[.,:-]\\w)' : '' };
};

// An em dash of an old text, the spaces around it with it, and what meets one in the new: itself, or a mark in its place,
// since a machine's own write rule may let no new text hold one.
const DASH = /\s*(?:\u2014\s*)+/;
const DASH_MET = '\\s*[\\u2014,:;().-]+\\s*';

// Whether a text holds a fact whole: `#12` is not in `#123` nor `owner/repo#12`, `1.2` not in `1.2.3`, a link not in a
// longer one. An em dash in it alone may be another mark there (DASH_MET).
const holds = (text, fact) => {
  const { before, after } = edgesOf(fact);
  return new RegExp(`${before}${fact.split(DASH).map(escapeRegex).join(DASH_MET)}${after}`).test(text);
};

/**
 * Why a new text may not replace an issue's, or null when it may. A title alone is judged by the title's own rule. A pull
 * request's text, which an issue's edit writes too, has no format, so it is held to `readAt` alone.
 * @param {{number: string, title: string, body: string, labels: Array<{name: string}>, url: string, updatedAt?: string}} issue the
 *   issue as GitHub holds it now, its `url` telling a pull request; `number` alone for a title nothing was read for
 * @param {{title?: string, body?: string, readAt?: string}} text the new title (the issue's own when none), the new body,
 *   and the `updatedAt` the issue had when its writer read it, none where nobody can say
 * @returns {string|null}
 */
const rewriteRefusal = (issue, { title = issue.title, body, readAt }) => {
  if (readAt !== undefined && issue.updatedAt !== readAt) {
    return `#${issue.number} changed since it was read (updated ${issue.updatedAt}, read at ${readAt}); read it again and rewrite it from that`;
  }
  if (isPull(issue.url)) return null;
  if (body === undefined) return titleMisses(title).join('; ') || null;
  const stage = dueAtRest(statusWords(issue.labels)[0]);
  const missed = misses({ title, body }, stage);
  if (missed.length > 0) return `the new text of #${issue.number} is not in the issue format: ${missed.join('; ')}`;
  if (misses(issue, stage).length === 0) return null;
  const next = `${title}\n${body}`;
  const lost = factsOf(`${issue.title}\n${issue.body}`).filter((fact) => !holds(next, fact));
  return lost.length > 0 ? `the new text of #${issue.number} lacks what the old one holds: ${lost.join('; ')}` : null;
};

module.exports = { rewriteRefusal };
