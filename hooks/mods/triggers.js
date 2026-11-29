/**
 * hooks/mods/triggers.js: the one home of every owner word that starts a
 * workflow step (docs/hooks.md § Owner words). A reminder's `order` pattern
 * matches through `triggered`; an order word's meaning is read by `ordersIn`:
 * its bare line counts with no model asked, and any other mention goes to the
 * reader (owner-reader.js) through the seam the caller hands in.
 */

import { isSystemPrompt } from './frame.js';
import { lowered } from './text.js';

/** The most one message orders of one word. */
export const MAX_ORDERS = 9;

// The word whole: no letter, digit, `-` or `/` on either side (`pre-push`, `commit/ship`, `shipped`).
const whole = (word) => String.raw`(?<![a-z0-9/-])${word}(?![a-z0-9/-])`;

/**
 * An order word's two patterns: `mention`, the whole word anywhere; `alone`,
 * a line holding only the word, maybe with a closing `.` or `!`, and for a
 * `command` also the slash command `/workkit:<word>` or `/<word>` first on its
 * line, whatever follows.
 * @param {string} word the word, lowered
 * @param {{command?: boolean}} [shape]
 * @returns {{mention: RegExp, alone: RegExp}}
 */
function orderWord(word, { command = false } = {}) {
  const alone = [String.raw`^\s*${word}[.!]?\s*$`];
  if (command) alone.push(String.raw`^\s*/(?:workkit:)?${word}(?=\s|$)`);
  return { mention: new RegExp(whole(word), 'm'), alone: new RegExp(alone.join('|'), 'm') };
}

/**
 * Every owner word, by name. The order words `file`, `ship`, `commit` and
 * `push` (owner-pass.js); the reminders `checkpoint` (docs:checkpoint),
 * `feature` and `featureWeak` (workflow:feature's strong and weak match).
 */
export const TRIGGERS = {
  file: orderWord('file'),
  ship: orderWord('ship', { command: true }),
  commit: orderWord('commit'),
  push: orderWord('push'),
  // `compact` is a substring on purpose (`compaction`, `/compact`); `context`
  // fires only beside a follower on its own line, each bounded by a non-letter.
  checkpoint: { order: /compact|clear the chat|clear this chat|new chat|fresh session|start over|context.*(^|[^a-z\n])(full|low|running out|window)([^a-z]|$)|(running out of|out of|low on) context/m },
  // `#N` or a whole-word queue phrase (`presume` is not `resume`).
  feature: { order: /#[0-9]+|(^|[^a-z])(work on|work the|do issue|the issues|next issue|what next|what'?s next|what'?s left|continue|resume|keep going|what now|next one|go now|lets do|let's do|finish up|task list|the queue|the batch|open items|the board)([^a-z]|$)/m },
  // A bare 2 to 4 digits bounded by non-alphanumerics, maybe a port or a year.
  featureWeak: { order: /(^|[^a-z0-9])[0-9]{2,4}([^a-z0-9]|$)/m },
};

/** The order words, the entries with a `mention`, in the table's order: each opens a grant (owner-pass.js). */
export const ORDER_WORDS = Object.keys(TRIGGERS).filter((name) => TRIGGERS[name].mention);

// The prompt as every pattern reads it: ASCII letters lowered and a curly
// apostrophe as a straight one; null for an empty prompt or a harness frame.
function readable(prompt) {
  if (!prompt || isSystemPrompt(prompt)) return null;
  return lowered(String(prompt).replaceAll('’', "'"));
}

/**
 * Whether the owner's message gives a reminder: its `order` matches anywhere
 * in the whole text. An empty prompt or a harness frame (isSystemPrompt) gives none.
 * @param {'checkpoint'|'feature'|'featureWeak'} name the reminder
 * @param {string} prompt the prompt
 * @returns {boolean}
 */
export function triggered(name, prompt) {
  // An order word or an unknown name here is a caller's bug: only a reminder has `order`.
  const order = Object.hasOwn(TRIGGERS, name) ? TRIGGERS[name].order : undefined;
  if (!order) throw new Error(`triggers: no reminder named ${name}`);
  const text = readable(prompt);
  return text !== null && order.test(text);
}

const noOrders = () => Object.fromEntries(ORDER_WORDS.map((word) => [word, 0]));

/**
 * What the owner's message orders: a count for each order word and the words
 * it says no to. No mention asks no model; a bare line (`alone`) orders its
 * word once; any other mention goes to `read`, once, with the whole message
 * and the words mentioned there. Its answer joins the bare lines' (the higher
 * count), a no ordering its word zero times; a `null` is no answer.
 * @param {string} prompt the owner's prompt
 * @param {(prompt: string, words: string[]) => Promise<{orders: object, noes: string[]}|null>} read the reader's
 *   seam (ownerReader): every order word counted and held to MAX_ORDERS, `noes` only words asked about
 * @returns {Promise<{orders: Record<string, number>, noes: string[]}>}
 */
export async function ordersIn(prompt, read) {
  const orders = noOrders();
  const text = readable(prompt);
  if (text === null) return { orders, noes: [] };
  const mentioned = new Set();
  for (const line of text.split(/\r?\n/)) {
    const bare = ORDER_WORDS.find((word) => TRIGGERS[word].alone.test(line));
    if (bare) orders[bare] = Math.min(orders[bare] + 1, MAX_ORDERS);
    else for (const word of ORDER_WORDS) if (TRIGGERS[word].mention.test(line)) mentioned.add(word);
  }
  if (mentioned.size === 0) return { orders, noes: [] };
  const words = ORDER_WORDS.filter((word) => mentioned.has(word));
  const answer = await read(prompt, words);
  if (answer === null) return { orders, noes: [] };
  for (const word of words) orders[word] = Math.max(orders[word], answer.orders[word]);
  // A no wins over a bare line and over a count alike.
  for (const word of answer.noes) orders[word] = 0;
  return { orders, noes: answer.noes };
}
