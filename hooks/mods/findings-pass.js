/**
 * hooks/mods/findings-pass.js: safety:findings-pass. Whether an owner prompt
 * orders a filing ("file" as an order, never as a noun), and the text the
 * session's findings pass (findingsPassPath in markers.js) takes for it, which
 * safety:findings-guard reads (docs/hooks.md § safety:findings-pass).
 */

import { isSystemPrompt } from './frame.js';
import { lowered } from './text.js';

// Shape (a): the word right before "file". Shape (b): the word right after a "file" that opens its part.
const LEADS = new Set(['yes', 'ok', 'okay', 'sure', 'please', 'and', 'then', 'just', 'also', 'now', 'so', 'lets', "let's"]);
const FOLLOWERS = new Set(['it', 'them', 'these', 'those', 'this', 'that', 'all', 'both', 'as', 'please', 'now']);
const NOES = new Set(['no', 'not', 'never', 'cannot', 'without']);
// The `n't` words written without the apostrophe, by their stem (`ca` of `cant`, `wo` of `wont`).
const BARE_NT = /^(do|does|did|ca|wo|should|would|could|is|are|was|were|has|have|had|must|need|might|ai|sha)nt$/;
const NUMBER = /^[0-9]+$/;
// A word is letters and digits, an inner apostrophe kept (`don't`), so `8-10` and `8, 9` end on a number.
const WORD = /[a-z0-9]+(?:'[a-z]+)*/g;
// A sentence ends at a sentence mark before a space or the end, or at a line break; a comma ends a part.
const SENTENCE = /[.!?;]+(?=\s|$)|\n/;
// A colon before a space or the end, or hyphens with a space on each side, cut a part into pieces.
const PIECE = /:(?=\s|$)|\s-+\s/;

const isNo = (word) => NOES.has(word) || word.endsWith("n't") || BARE_NT.test(word);
const isNumber = (word) => NUMBER.test(word ?? '');

// Whether the "file" at `i` of a part is an order; both shapes look inside the
// part alone, so a word before a comma never makes it one (`ok, file sizes`).
// A "file" with nothing after it counts only where `ends` says the text ends its part.
function ordered(words, i, ends) {
  const prev = words[i - 1];
  if (isNumber(prev) || LEADS.has(prev)) return true;
  if (i !== 0) return false;
  const next = words[i + 1];
  return next === undefined ? ends : isNumber(next) || FOLLOWERS.has(next);
}

/**
 * Whether the owner's message orders a filing: "file", ASCII case ignored, (a)
 * right after a number or a lead word in its part, or (b) opening its part (a
 * comma or a sentence end closes one) with nothing, a number or a follower
 * after it; any other "file" is a noun. A part is read whole, and again by its
 * pieces (PIECE cuts one), and an order in either counts. A no-word earlier in
 * the part cancels it: `no`, `not`, `never`, `cannot`, `without`, a word ending
 * `n't` (curly read as straight), or an auxiliary's stem then `nt` (BARE_NT:
 * `dont`, `cant`, `shouldnt`; `want` is none). A harness frame orders nothing.
 * @param {string} prompt the prompt
 * @returns {boolean}
 */
export function filingWord(prompt) {
  if (!prompt || isSystemPrompt(prompt)) return false;
  const parts = lowered(String(prompt).replaceAll('’', "'")).split(SENTENCE).flatMap((sentence) => sentence.split(','));
  // Each part whole, then each of its pieces; only the last piece ends the part.
  const reads = parts.flatMap((part) => [[part, true], ...part.split(PIECE).map((piece, at, all) => [piece, at === all.length - 1])]);
  return reads.some(([text, ends]) => {
    const words = text.match(WORD) ?? [];
    for (let i = 0; i < words.length && !isNo(words[i]); i++) {
      if (words[i] === 'file' && ordered(words, i, ends)) return true;
    }
    return false;
  });
}

/**
 * The text the session's findings pass takes for an owner prompt: the time
 * for a filing order, '' (no pass) for any other.
 * @param {string} prompt the owner's prompt
 * @param {number} nowMs the time now
 * @returns {string}
 */
export function findingsPassText(prompt, nowMs) {
  return filingWord(prompt) ? String(nowMs) : '';
}
