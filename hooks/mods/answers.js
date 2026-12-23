/**
 * hooks/mods/answers.js: the owner's answer to the agent's open asks. A message made only of short answers (shortAnswer, a
 * plain yes among them) needs no model. For any other the model's answer is the answer (answersKept): a message it reads
 * wrong is fixed in its rules (owner-reader.js), never by judging his words here (docs/hooks.md § Owner words).
 */

import {
  ACTS, NO_WORDS, WORDS_MAX, letterOf, numberOf, numbersAt, questionOf, questionsIn,
} from './asks.js';
import { anyOf, lowered } from './text.js';

const CHOICES = ['recs', 'recommended', 'recommendations'];
// The words for each ask of the reply, and for those of it he did not name.
const ALL = ['all', 'both', 'everything'];
const REST = ['the rest', 'rest', 'everything else'];

/** The plain yes words, as plainYes reads a message: lowered, its apostrophes out. */
export const YES = [
  'yes', 'yep', 'yeah', 'yup', 'sure', 'agreed', 'approved', 'go ahead', 'go for it', 'ok go', 'do it', 'do that', 'do them',
  'lets do it', 'lets do that', 'sounds good', ...['', 'the ', 'your '].flatMap((which) => CHOICES.map((choice) => `go with ${which}${choice}`)),
];

/** The words that may stand beside a plain yes word, never alone. */
export const FILLERS = ['ok', 'okay', 'please', 'to', ...ALL, 'of them', 'and'];

// A message as every match here reads it: lowered, its apostrophes out.
const plainOf = (text) => lowered(text.replace(/['’]/g, ''));
// A text's words alone: every mark a space.
const bare = (text) => plainOf(text).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const ONLY_YES = new RegExp(`^(?:(?:${anyOf([...YES, ...FILLERS])})(?: |$))+$`);
const YES_WORD = new RegExp(`(?:^| )(?:${anyOf(YES)})(?: |$)`);
// Whether a text is a yes and nothing else; one that asks ("sure?") is none.
const isOnlyYes = (text) => !text.includes('?') && ONLY_YES.test(bare(text)) && YES_WORD.test(bare(text));

// Whether a text says "both" where the agent's words ask him just two things, the questions the kit did not record and the
// QA items counted too, and where each of the two is a QA item or neither is (`isPass`). With any other number "both" does
// not say which two it means. True for a text without the word.
function isBothClear(text, said, isPass) {
  if (!/\bboth\b/i.test(text)) return true;
  const asked = questionsIn(said);
  return new Set(asked.map(({ at, words }) => `${at} ${words}`)).size === 2 && asked.every(({ issue }) => (issue !== null) === isPass);
}

const isItem = ({ act }) => act === 'pass';
// The asks of the newest reply that asked a question, a QA item's apart: what a yes that names nothing can mean.
const freshOf = (open) => open.filter((ask) => !ask.isGrant && ask.when === 'new' && !isItem(ask));
// Whether an ask is a QA item of the reply he answers, which an "all" that leaves an item out means too.
const isShown = (ask, said) => isItem(ask) && ask.when === 'new' && numbersAt(said).includes(numberOf(ask));

// Whether an ask is one of a question's (questionsIn).
const isOf = (ask, question) => ask.words.startsWith(question.words.slice(0, WORDS_MAX).trim());

/**
 * Whether a yes that names nothing can be about the newest asks: the agent's words ask nothing, or one of these is asked in them.
 * @param {Array<object>} open the open lines (openLines in owner-pass.js)
 * @param {string} said the agent's words before the message (agentWords in turn.js)
 * @returns {boolean}
 */
export function isAsked(open, said) {
  const questions = questionsIn(said).filter(({ issue }) => issue === null);
  return questions.length === 0 || questions.some((question) => freshOf(open).some((ask) => isOf(ask, question)));
}

// The choice a message that is one letter picks ("b", "B."), where the newest asking reply asked one question and it has
// that choice; null for any other message, and with more questions, since a letter alone does not say which.
function loneLetter(text, fresh, said) {
  const letter = /^\s*\(?([a-z])[.)]?\s*$/i.exec(text)?.[1].toLowerCase();
  const questions = questionsIn(said).filter(({ issue }) => issue === null);
  if (!letter || questions.length > 1 || new Set(fresh.map(questionOf)).size !== 1) return null;
  const letters = [...fresh.map(letterOf), ...questions.flatMap(({ choices }) => choices.map((choice) => choice.letter))];
  return letters.includes(letter) && fresh.every((ask) => letterOf(ask) !== null) ? letter : null;
}

/**
 * The answer of a message that is only a yes, with no model asked: choice `a`, and each ask with no letter, of every question
 * the newest asking reply asked, and a no to their other choices; of one that is only a letter, that choice of its one
 * question (loneLetter). A QA item is never among them.
 * @param {string} text the owner's message
 * @param {Array<object>} open the open lines (openLines in owner-pass.js)
 * @param {string} said the agent's words before the message (agentWords in turn.js)
 * @returns {{approved: string[], refused: string[]}|null} lists of whole lines; null for any other message, with no such
 *   ask open, and when the agent's words ask a question none of these asks is
 */
export function plainYes(text, open, said) {
  const fresh = freshOf(open);
  if (fresh.length === 0 || !isAsked(open, said)) return null;
  const letter = isOnlyYes(text) && isBothClear(text, said, false) ? 'a' : loneLetter(text, fresh, said);
  if (letter === null) return null;
  const isChosen = (ask) => (letterOf(ask) ?? 'a') === letter;
  const lines = (chosen) => fresh.filter((ask) => isChosen(ask) === chosen).map(({ line }) => line);
  return { approved: lines(true), refused: lines(false) };
}

// --- the model's answer ---

// The two asks a filing on a named repo makes, each by the other.
const HALVES = { file: 'create', create: 'file' };

/**
 * The reader's answer as the passes take it. It is kept but for three things: a deploy goes where he keeps it back (the
 * reader's `stay`); a yes to one half of a filing on a named repo is one to the other, unless he refused that; and of two
 * choices of one question the lowest stands.
 * @param {{noes: string[], approved: string[], refused: string[]}} answer the reader's (readerAnswer)
 * @param {Array<object>} open the open lines (openLines in owner-pass.js)
 * @returns {object} the answer, its `approved` so
 */
export function answersKept(answer, open) {
  const asks = open.filter(({ isGrant }) => !isGrant);
  const yeses = asks.filter(({ line, act }) => answer.approved.includes(line) && !(act === 'deploy' && answer.noes.includes('deploy')));
  const isOneChoice = (a, b) => questionOf(a) === questionOf(b) && letterOf(a) === letterOf(b);
  const isHalf = (ask) => !answer.refused.includes(ask.line) && yeses.some((yes) => yes.act === HALVES[ask.act] && isOneChoice(yes, ask))
    && !yeses.some((yes) => yes.act === ask.act && isOneChoice(yes, ask));
  const chosen = asks.filter((ask) => yeses.includes(ask) || isHalf(ask));
  const lowest = (ask) => chosen.filter((each) => questionOf(each) === questionOf(ask)).map(letterOf).sort()[0];
  return { ...answer, approved: chosen.filter((ask) => letterOf(ask) === lowest(ask)).map(({ line }) => line) };
}

// --- the short answer ---

// The numbers the open asks have, and the items and questions of the agent's last words, recorded or not.
const takenIn = (open, said) => [...new Set([...open.map(numberOf), ...numbersAt(said)])];

// Whether a number is an ask's: its own, its item's, or the first question of an item with none.
function hasNumber(ask, n, taken) {
  const own = numberOf(ask);
  return own !== null && (n === own || own.startsWith(`${n}.`) || (n === `${own}.1` && !taken.includes(n)));
}
const hasIssue = (ask, n) => ask.target.endsWith(`#${n}`);

// Whether an ask's question has a choice of that letter, by its asks or by the agent's words.
const hasChoice = (ask, letter, asks, said) => asks.some((each) => questionOf(each) === questionOf(ask) && letterOf(each) === letter)
  || questionsIn(said).some((question) => isOf(ask, question) && question.choices.some((choice) => choice.letter === letter));

// Numbers, one or more ("5.1", "5.1 and 6.1", "24, 25"), in a text piecesOf has put on single spaces.
const NUM = String.raw`#?\d+(?:\.\d+)?(?![\d.]*\d)`;
const AND = '(?: ?, ?(?:and )?| ?& ?| and | )';
const NUMS = `${NUM}(?:${AND}${NUM})*(?!${AND}${NUM})`;
const POLITE = 'ok|okay|please';
const YESES = `(?:(?:${POLITE}) )*(?:${anyOf(YES)})(?: (?:${anyOf(YES)}|${POLITE}))*`;
const ANSWER = `(?:(?<yes>${YESES})|(?<no>${NO_WORDS.no.join('|')})|(?<pass>${anyOf(ACTS.pass.words)}|good)|(?:(?:choice|option) )?(?<letter>[a-z]))`;
const BUT = 'but|except(?: for)?|apart from|other than|besides';
// What parts two answers: a mark, a line's end, or a word that joins them.
const PARTS = String.raw`[\s,;.!]*(?:[,;.!\n]\s*|\s(?:and|then|but)\s+)(?:(?:and|then|but)\s+)*`;
const PARTED = new RegExp(`^${PARTS}`);
const IS_DONE = /^[\s,.!]*$/;
// The answers a short message is made of: numbers with one, "all" with one, and a plain yes that leaves numbers out.
const PIECES = [
  `(?<names>${NUMS}) ?[:=)-]? ?${ANSWER}`,
  `(?<scope>${[...REST, ...ALL].join('|')})(?: of them)?(?: (?:${BUT}) (?<out>${NUMS}))?(?: ?[:=-] ?| )${ANSWER}(?:,? (?:${BUT}) (?<but>${NUMS}))?`,
  `(?<plain>[a-z ]+?),? (?:${BUT}) (?<but>${NUMS})`,
].map((piece) => new RegExp(String.raw`^${piece}(?=[\s,.!]*$|${PARTS})`));

const numbersOf = (names) => names?.match(/\d+(?:\.\d+)?/g) ?? [];

// A message read as short answers alone, each its piece's parts and `isBut`, whether a "but" opens it; null for any other.
function piecesOf(text) {
  const pieces = [];
  let left = plainOf(text).replace(/[^\S\n]+/g, ' ').trim();
  let isBut = false;
  while (!IS_DONE.test(left) || pieces.length === 0) {
    const line = left;
    const m = PIECES.map((piece) => piece.exec(line)).find(Boolean);
    if (!m || (m.groups.plain !== undefined && !isOnlyYes(m.groups.plain))) return null;
    pieces.push({ ...m.groups, isBut });
    left = left.slice(m[0].length);
    const parted = PARTED.exec(left)?.[0] ?? '';
    isBut = /\bbut\b/.test(parted);
    left = left.slice(parted.length);
  }
  return pieces;
}

// Whether a number is two things: given twice, or an item's or a question's beside another ask's issue.
function isShared(n, asks, said) {
  const numbers = numbersAt(said);
  const isUnder = (each) => each !== null && (each === n || each.startsWith(`${n}.`));
  const isTwice = (each) => numbers.indexOf(each) !== numbers.lastIndexOf(each);
  const issues = asks.filter((ask) => isItem(ask) && hasIssue(ask, n) && numberOf(ask) !== n);
  return numbers.some((each) => isUnder(each) && isTwice(each)) || issues.length > 1 || (issues.length > 0 && takenIn(asks, said).some(isUnder));
}

/**
 * The answer of a message made only of short answers, with no model asked: a plain yes or a lone letter (plainYes), numbers
 * with an answer ("5.1 b, 7.1 no", "24 pass"), and "all", "both" or "the rest" with one, numbers left out of it or not
 * ("all yes except 7.1"). A number is a question's, each question's of its item, a QA item's, or a QA item's issue's; a
 * yes with no letter takes choice `a`, and a no, or a number left out, refuses every choice.
 * @param {string} text the owner's message
 * @param {Array<object>} open the open lines (openLines in owner-pass.js)
 * @param {string} said the agent's words before the message (agentWords in turn.js)
 * @returns {{approved: string[], refused: string[]}|null} lists of whole lines; null for any other message, and in doubt:
 *   a number nothing open has or two things share, a letter no choice has, an ask answered twice, a no while a yes of his
 *   is not used yet
 */
export function shortAnswer(text, open, said) {
  const plain = plainYes(text, open, said);
  if (plain !== null) return plain;
  const pieces = piecesOf(text);
  // "All yes, but 5.1 yes" says nothing plain.
  if (pieces === null || pieces.some((piece, i) => piece.isBut && piece.yes !== undefined && pieces[i - 1].no === undefined)) return null;
  // A no beside a yes he gave may be to that one too, which only the model is told of.
  if (pieces.some(({ no, out, but }) => (no ?? out ?? but) !== undefined) && open.some(({ isGrant, words }) => isGrant && words !== '')) return null;
  const asks = open.filter(({ isGrant }) => !isGrant);
  const taken = takenIn(asks, said);
  // Each ask he answered, and whether he approved it. Every step below is false where its piece leaves a doubt.
  const answers = new Map();
  const settle = (hits, { no, letter }) => {
    if (hits.length === 0 || hits.some((ask) => answers.has(ask))) return false;
    if (letter !== undefined && !hits.every((ask) => !isItem(ask) && hasChoice(ask, letter, asks, said))) return false;
    for (const ask of hits) answers.set(ask, no === undefined && (letterOf(ask) ?? 'a') === (letter ?? 'a'));
    return true;
  };
  const settleNumbers = (names, piece) => numbersOf(names).every((n) => {
    const hits = asks.filter((ask) => (piece.pass === undefined || isItem(ask)) && (hasNumber(ask, n, taken) || (isItem(ask) && hasIssue(ask, n))));
    return !isShared(n, asks, said) && new Set(hits.map(isItem)).size === 1 && settle(hits, piece);
  });
  const named = pieces.filter(({ names }) => names !== undefined);
  const settleAll = (piece) => {
    const { scope, pass } = piece;
    const out = [piece.out, piece.but].filter((names) => names !== undefined);
    if (out.length > 0 && (piece.no ?? piece.letter) !== undefined) return false;
    if (!out.every((names) => settleNumbers(names, { no: 'no', pass }))) return false;
    const left = asks.filter((ask) => !answers.has(ask));
    // "All" that leaves an item out means each other item of the reply, one to check too.
    const isEach = out.length > 0 || named.some(({ no }) => no !== undefined);
    const hits = pass !== undefined ? left.filter(isItem) : [...freshOf(left), ...(isEach ? left.filter((ask) => isShown(ask, said)) : [])];
    // Else, beside a QA item he named, "all" or "the rest" may mean the items he did not. And "all good" or "everything
    // works" may be about more than the items to check.
    const isPlain = pass === undefined
      ? isAsked(open, said) && (isEach || !([...answers.keys()].some(isItem) && left.some(isItem)))
      : pass !== 'good' && !scope.startsWith('every') && hits.every(({ when }) => when === 'new');
    return isPlain && isBothClear(scope ?? piece.plain, said, pass !== undefined) && (named.length > 0 || !REST.includes(scope)) && settle(hits, piece);
  };
  if (!named.every((piece) => settleNumbers(piece.names, piece)) || !pieces.filter((piece) => !named.includes(piece)).every(settleAll)) return null;
  const lines = (isYes) => asks.filter((ask) => answers.get(ask) === isYes).map(({ line }) => line);
  return { approved: lines(true), refused: lines(false) };
}
