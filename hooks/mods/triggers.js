/**
 * hooks/mods/triggers.js: how the owner's words are read (docs/hooks.md § Owner words): each word he writes (ACTS in
 * acts.js) and the repo names that grant a new issue or pull request on another repo, on one path, `wordsIn`: its bare
 * line counts with no model asked, and any other mention goes to the reader (owner-reader.js) through the seam the
 * caller hands in.
 */

import {
  ACTS, coveredBy, ordersShip, wordOf,
} from './acts.js';
import {
  MAX_ORDERS, ON_REPO, askOf, isSlug, keepsOffDeploy, letterOf, pushesLive, questionOf,
} from './asks.js';
import { unwrapped } from './frame.js';
import { NAME_GAP } from './optin.js';
import {
  WORD_END, escapeRegex, lowered, wholeWord,
} from './text.js';

// An entry's patterns: `mention`, its hint, else any spelling of it whole; `alone`, a line holding only one of them, maybe
// with a closing `.` or `!`, or opening with one of its slash commands; `unheard`, its count for a mention nobody read.
function triggerOf({
  words, typos, commands, hint, unheard,
}) {
  const spelled = [...words, ...typos].join('|');
  const alone = [String.raw`^\s*(?:${spelled})[.!]?\s*$`, ...(commands.length ? [String.raw`^\s*/(?:${commands.join('|')})(?=\s|$)`] : [])];
  return { mention: hint ?? new RegExp(wholeWord(spelled), 'm'), alone: new RegExp(alone.join('|'), 'm'), unheard };
}

/** Every word of his own, by the name the reader counts it under, in the table's order. */
export const TRIGGERS = Object.fromEntries(Object.values(ACTS).filter(({ ordered }) => ordered).map((entry) => [entry.counts, triggerOf(entry)]));

/**
 * A count of 0 for every word of the table, in its order.
 * @returns {Record<string, number>}
 */
export const zeroCounts = () => Object.fromEntries(Object.keys(TRIGGERS).map((word) => [word, 0]));

// A read's lists with nothing in them, fresh each call: no word refused, no repo granted, no line answered or guessed, and
// the deploy left as it is.
const nothingSaid = () => ({
  noes: [], repos: [], approved: [], refused: [], guessed: [], noDeploy: false,
});

// The owner's text as every pattern reads it: ASCII letters lowered and a
// curly apostrophe as a straight one.
const readable = (own) => lowered(own.replaceAll('’', "'"));

// Words beside an order that leave it as it is ("ok ship it now", "commit and push").
const FILLERS = ['', 'and', 'then', 'ok', 'okay', 'please', "let's", 'lets', 'it', 'this', 'that', 'all', 'everything', 'now'];

// A line of the ship pass's words, with nothing beside them but FILLERS, as one line for each; any other line as it is.
function stepLines(line) {
  const steps = line.trim().replace(/[.!]$/, '').split(/[\s,]+/).filter((word) => !FILLERS.includes(word));
  const isStep = (word) => ON_REPO.some((name) => TRIGGERS[name].alone.test(word));
  return steps.length > 0 && steps.every((word) => !word.startsWith('/') && isStep(word)) ? steps : [line];
}

/**
 * Whether a message may order a new issue or pull request, so the reader is asked for the repos: it mentions `file`, a repo
 * of the roster, or a word that makes one beside "issue" or "pull request" (`hint` of `create` in ACTS).
 * @param {string} own the owner's own text
 * @param {string[]} words the owner words it mentions
 * @param {string[]} repoNames the roster's names it mentions
 * @returns {boolean}
 */
export const asksRepos = (own, words, repoNames) => words.includes('file') || repoNames.length > 0 || ACTS.create.hint.test(readable(own));

// A repo name the reader gave, as the owner's text holds it, letter case and the marks between its words aside: the name where
// it stands alone, the whole `owner/name` he wrote where it stands only after an owner's `/`, null where it is no more than a
// part of a longer name (`omega` in `omega-docs`). An `owner/name` may stand in a url.
function writtenAs(own, name) {
  const words = lowered(name).split(NAME_GAP).filter(Boolean).map(escapeRegex);
  if (words.length === 0) return null;
  const found = (before) => new RegExp(String.raw`${before}${words.join(`(?:${NAME_GAP.source})?`)}(?![a-z0-9]|[._-][a-z0-9])`).exec(readable(own));
  if (found(String.raw`(?<![a-z0-9]|[a-z0-9][._-]${name.includes('/') ? '' : '|/'})`)) return name;
  return found(String.raw`(?<![\w.-])[a-z0-9][\w-]*/`)?.[0] ?? null;
}

/**
 * The repo names a line can order an item in (docs/hooks.md § Owner words): each
 * roster name as a whole word, and any `owner/<name>` of one. A name two entries
 * share opens neither, and the agent is told of both (saidFor in ask-hook.js).
 * @param {Array<{name: string}>} names repoNames' entries (optin.js)
 * @param {string[]} asked the slugs open asks name, lowered, each a name on the roster or not
 * @param {function(string): boolean|Promise<boolean>} isListed whether the roster holds an `owner/name`: a listed `app` makes
 *   no `src/app` a repo
 * @returns {{mention: function(string): string[], only: function(string): Promise<string[]|null>}}
 *   the names a line mentions, as written (lowered), and those of a line holding only names, else null
 */
function repoMatcher(names, asked, isListed) {
  const all = names.map(({ name }) => escapeRegex(name)).join('|');
  const found = names.length > 0 ? new RegExp(String.raw`(?<![a-z0-9._/-])[a-z0-9-]+/(?:${all})${WORD_END}|${wholeWord(all)}`, 'g') : /(?!)/g;
  const mention = (line) => [...line.matchAll(found)].map((m) => m[0]);
  const isRepo = async (t) => asked.includes(t) || (mention(t).join('') === t && (!t.includes('/') || isListed(t)));
  const only = async (line) => {
    const tokens = line.trim().replace(/[.!]$/, '').split(/[\s,]+/).filter((t) => t !== '' && t !== 'and');
    return tokens.length > 0 && (await Promise.all(tokens.map(isRepo))).every(Boolean) ? tokens : null;
  };
  return { mention, only };
}

// Whether two names are one repo's, either maybe without its owner.
const isOneRepo = (a, b) => {
  const [one, other] = [a, b].map((name) => name.toLowerCase());
  return one === other || one.endsWith(`/${other}`) || other.endsWith(`/${one}`);
};

// What the approved asks count for each word: one for each question and target it was approved in, its count for an act a
// grant of is good for one issue or one repo (ACTS' `per`): a filing for each issue, a commit and a push for each repo.
function askedCounts(asks) {
  const counts = {};
  const isSame = (a, b) => a.act === b.act && a.target === b.target && questionOf(a) === questionOf(b);
  for (const { act, count } of asks.filter((ask, i) => asks.findIndex((each) => isSame(each, ask)) === i)) {
    const word = wordOf(act);
    counts[word] = (counts[word] ?? 0) + (ACTS[act].per === null ? 1 : count);
  }
  return counts;
}

// The words whose act runs the deploy too, as his ship does.
const RUNS_DEPLOY = coveredBy('deploy').filter((word) => word !== 'deploy');
const runsDeploy = ({ act }) => RUNS_DEPLOY.includes(wordOf(act));

/**
 * Whether a message shuts the deploy (docs/hooks.md § safety:owner-pass, his no to a deploy): he keeps it off (`stay`), or
 * says no to an ask or a grant of it; nobody can tell what he says of it; or it ships and orders no deploy where it says
 * no to a push, or answers a question that leaves the deploy out, or whose deploy he did not approve.
 * @param {{counts: object, noes: string[], approved: string[], refused: string[]}} said its read
 * @param {{isLost: boolean, hasText: boolean}} told whether the reader was asked about the deploy and gave no answer, and
 *   whether any line holds more than order words
 * @param {object[]} open the open lines (openLines in owner-pass.js)
 * @returns {boolean}
 */
function shutsDeploy({
  counts, noes, approved, refused,
}, { isLost, hasText }, open) {
  if (isLost || noes.includes('deploy')) return true;
  const yeses = open.filter(({ line }) => approved.includes(line));
  if (counts.deploy > 0 || yeses.some(({ act }) => act === 'deploy')) return false;
  // An ask of a question he answered with another choice is neither refused nor standing.
  const isPassed = (ask) => yeses.some((yes) => questionOf(yes) === questionOf(ask) && letterOf(yes) !== letterOf(ask));
  const left = open.filter((ask) => !yeses.includes(ask) && !isPassed(ask));
  const deploys = left.filter(({ act }) => act === 'deploy');
  if (hasText && deploys.some(({ line }) => refused.includes(line))) return true;
  // A ship said in order words alone runs the deploy, whatever ask waits.
  if (!hasText || !RUNS_DEPLOY.some((word) => counts[word] > 0)) return false;
  // The asks to ship it answers: each he approved, and each of the newest reply that stands.
  const standing = left.filter(({ when, line }) => when === 'new' && !refused.includes(line));
  const answered = [...yeses, ...standing].filter(runsDeploy);
  const leavesOut = (ship) => ACTS[ship.act].never.includes('deploy')
    || deploys.some((ask) => !ask.isGrant && (yeses.includes(ship) || questionOf(ask) === questionOf(ship)));
  return keepsOffDeploy(noes) || answered.some(leavesOut);
}

/**
 * What the owner's own text (wrapped blocks out) asks for: each word's count, the order words it says no to, and the repo names it
 * grants (`repos`, as written, lowered, one for each new issue there). A bare line (`alone`, or names only) counts its word or grants
 * its names with no model; any other mention, and any text while a line is `open`, goes to `read` once, whole. An answer joins the
 * bare counts (the higher), a no zeroing its word, its repos, those that stand in his text, the bare names neither they nor an approved
 * ask cover; no answer gives each asked word its `unheard` count at least (`guessed`). A `skip` word is 0. An approved ask counts
 * its word too (askedCounts), whatever word he says no to. `noDeploy`: it shuts the deploy (shutsDeploy).
 * @param {string} prompt the owner's prompt, '' for one that is not his (promptWords in register.js judges whose it is)
 * @param {function} read the reader's seam (ownerReader), `(prompt, words, repoNames, open)`; `skip` the words left out
 * @param {object[]} [names] repoNames' (optin.js); `open` openLines' (owner-pass.js); `isListed` isRostered (ask-hook.js)
 * @returns {Promise<{counts: Record<string, number>, noes: string[], repos: string[], approved: string[], refused: string[], guessed: string[], noDeploy: boolean, outcome: string, why?: string}>}
 */
export async function wordsIn(prompt, read, skip = [], names = [], open = [], isListed) {
  const counts = zeroCounts();
  const nothing = nothingSaid();
  const own = unwrapped(prompt);
  if (own.trim() === '') return { ...nothing, counts, outcome: 'none' };
  const live = Object.keys(TRIGGERS).filter((word) => !skip.includes(word));
  // The repos the agent asked him for by their `owner/name`: each alone on its line opens, on the roster or not.
  const sought = open.filter(({ act, isGrant }) => !isGrant && ACTS[act].per === 'issue').map(({ target }) => lowered(target)).filter(isSlug);
  const repo = repoMatcher(names, sought, isListed);
  // Any other lone `a/b` (`n/a`, `24/7`, `src/app`) holds no word to ask about but one a whole side of it is (`commit/push`).
  const lone = readable(own).trim().replace(/[.!]$/, '');
  const isSaid = (word, line) => (isSlug(lone) ? lone.split('/').some((side) => TRIGGERS[word].alone.test(side)) : TRIGGERS[word].mention.test(line));
  const mentioned = new Set();
  const named = new Set();
  const granted = new Set();
  let hasText = false;
  for (const line of readable(own).split(/\r?\n/).flatMap(stepLines)) {
    const alone = live.find((word) => TRIGGERS[word].alone.test(line));
    const only = alone ? null : await repo.only(line);
    if (alone) counts[alone] = Math.min(counts[alone] + 1, MAX_ORDERS);
    else if (only) for (const name of only) granted.add(name);
    else {
      for (const word of live) if (isSaid(word, line)) mentioned.add(word);
      if (!isSlug(lone)) for (const name of repo.mention(line)) named.add(name);
    }
    // What follows a command on its line is text of his too ("/ship keep it off prod").
    hasText ||= alone ? /^\s*\/\S+\s+\S/.test(line) : !only && line.trim() !== '';
  }
  // A ship runs the deploy, so any text beside one, said, held or asked for, is read for what it says of the deploy.
  const isShipping = counts.deploy > 0 || RUNS_DEPLOY.some((word) => counts[word] > 0 || mentioned.has(word)) || open.some(runsDeploy);
  if (hasText && isShipping) mentioned.add('deploy');
  const judged = (said, isLost = false) => {
    const noDeploy = shutsDeploy(said, { isLost, hasText }, open);
    if (noDeploy) counts.deploy = 0;
    return { ...said, noDeploy };
  };
  const asked = [...new Set([...granted, ...named])];
  const words = live.filter((word) => mentioned.has(word));
  // A `ship` he ordered himself is no line he answers: the word's own no takes it back.
  const answerable = open.filter(({ act, isGrant, words: said }) => !(isGrant && said === '' && ordersShip(act)));
  if (words.length === 0 && !asksRepos(own, [], [...named]) && answerable.length === 0) {
    const isBare = granted.size > 0 || Object.values(counts).some((count) => count > 0);
    return judged({ ...nothing, counts, repos: [...granted], outcome: isBare ? 'bare' : 'none' });
  }
  const answer = await read(own, words, asked, answerable);
  if ('why' in answer) {
    const guessed = words.filter((word) => counts[word] < TRIGGERS[word].unheard);
    for (const word of guessed) counts[word] = TRIGGERS[word].unheard;
    return judged({
      ...nothing, counts, repos: [...granted], guessed, outcome: 'unanswered', why: answer.why,
    }, mentioned.has('deploy'));
  }
  for (const word of words) counts[word] = Math.max(counts[word], answer.counts[word]);
  // A no wins over a bare line and over a count alike.
  for (const word of answer.noes) counts[word] = 0;
  // A no to a push to production is one to the deploy alone.
  const isLive = answer.noes.includes('deploy') && pushesLive(own);
  const noes = answer.noes.filter((word) => word !== 'push' || !isLive);
  const { approved, refused } = answer;
  const askedFor = askedCounts(approved.map(askOf).filter(Boolean));
  for (const word of live) counts[word] = Math.min(Math.max(counts[word], askedFor[word] ?? 0), MAX_ORDERS);
  // A repo's name alone on its line orders one there at least, so it adds none where a yes or the reader's count gives one.
  const filed = approved.map(askOf).filter((ask) => ask?.act === 'create').map(({ target }) => target);
  const repos = asksRepos(own, words, asked) ? answer.repos.map((name) => writtenAs(own, name)).filter((name) => name !== null) : [];
  const alone = [...granted].filter((name) => ![...filed, ...repos].some((each) => isOneRepo(name, each)));
  return judged({
    ...nothing, counts, noes, repos: [...alone, ...repos], approved, refused, outcome: 'read',
  });
}

/**
 * The read a blocked command's grant note gives, in wordsIn's shape: a count of 1 for each pass it opens
 * (grantPasses in grant.js), 0 for every other word, nothing else said, its outcome `grant`, which writes
 * the ship pass alone (promptEdits in owner-pass.js).
 * @param {Array<'commit'|'push'|'deploy'>} grants the passes the note opens
 * @returns {{counts: Record<string, number>, noes: string[], repos: string[], approved: string[], refused: string[], guessed: string[], outcome: string}}
 */
export function grantRead(grants) {
  const counts = { ...zeroCounts(), ...Object.fromEntries(grants.map((word) => [word, 1])) };
  return { ...nothingSaid(), counts, outcome: 'grant' };
}

/**
 * A read's verdict for the prompt's safety:owner-pass line in the hooks log:
 * `none`; `bare: <words>` (each word counted, then each repo granted);
 * `read: <word>=<n> ...` (each word asked about, its final count, then
 * `repos=<names>` when any was granted, `approved` when any ask was, `refused` when any open line was);
 * `unanswered (<why>): <words>` (each word asked about). Every list is in the table's order; `why` is kept on one line.
 * @param {{counts: Record<string, number>, outcome: string, repos: string[], approved: string[], refused: string[], why?: string}} said wordsIn's result
 * @param {string[]} asked the words the reader was asked about
 * @returns {string}
 */
export function wordsVerdict(said, asked) {
  const { repos } = said;
  if (said.outcome === 'none') return 'none';
  if (said.outcome === 'bare') return `bare: ${[...Object.keys(TRIGGERS).filter((word) => said.counts[word] > 0), ...repos].join(', ')}`;
  if (said.outcome === 'read') {
    const answered = ['approved', 'refused'].filter((list) => said[list].length > 0);
    return `read: ${[...asked.map((word) => `${word}=${said.counts[word]}`), ...(repos.length ? [`repos=${repos.join(',')}`] : []), ...answered].join(' ')}`;
  }
  return `unanswered (${String(said.why).replace(/\s+/g, ' ').trim()}): ${asked.join(', ')}`;
}
