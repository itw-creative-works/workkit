// GitHub's `${{ }}` expressions, answered as its runner answers them, so a workflow suite asks what a line does and never
// how it is spelled. It knows the forms the kit's workflows use: any other word or function throws, so a case that meets
// one is red, never wrong.
// Consumers: test/lib/workflow-jobs.js, test/lib/ci-run.js, test/scripts/ci-workflow.test.js and test/scripts/ci-workflow-parts.test.js.

const assert = require('node:assert/strict');
const { unquote } = require('./workflow-yaml');

const TOKEN = /'(?:[^']|'')*'|&&|\|\||[=!]=|[!(),.]|\d+(?:\.\d+)?|[A-Za-z_][\w-]*/g;
// One `${{ }}` of a text, a `}}` inside a quoted word no end of it.
const HOLE = /\$\{\{((?:'(?:[^']|'')*'|[^'])*?)\}\}/g;
const LITERALS = { true: true, false: false, null: null };

const textOf = (value) => (value === null || value === undefined ? '' : String(value));
const numberOf = (value) => {
  if (value === null || value === '') return 0;
  return typeof value === 'object' ? NaN : Number(value);
};
// Two words are one whatever their case; two values of different kinds are read as numbers.
const isSame = (a, b) => (typeof a === 'string' && typeof b === 'string'
  ? a.toLowerCase() === b.toLowerCase()
  : a === b || numberOf(a) === numberOf(b));

const FUNCTIONS = {
  format: (text, ...args) => text.replace(/\{\{|\}\}|\{(\d+)\}/g, (whole, n) => (n === undefined ? whole[0] : textOf(args[n]))),
  fromJSON: (text) => JSON.parse(text),
};
// What each status function answers after what came before ended as `state`.
const STATUS = {
  always: () => true,
  success: (state) => state === 'success',
  failure: (state) => state === 'failure',
  cancelled: (state) => state === 'cancelled',
};
// The operators, the loosest first, each over two reads, so the right one waits for the left.
const LEVELS = [
  { '||': (left, right) => left() || right() },
  { '&&': (left, right) => left() && right() },
  { '==': (left, right) => isSame(left(), right()), '!=': (left, right) => !isSame(left(), right()) },
];

/** An expression's text as a function of its world, `{ contexts, state }`. */
const parse = (text) => {
  const tokens = text.match(TOKEN) ?? [];
  assert.strictEqual(text.replace(TOKEN, '').trim(), '', `an expression this reader knows: ${text}`);
  let at = 0;
  const take = (...wanted) => (wanted.includes(tokens[at]) ? tokens[at++] : null);
  const need = (token) => assert.strictEqual(tokens[at++], token, `a ${token} in: ${text}`);
  const called = (name) => {
    const args = [];
    while (!take(')')) {
      args.push(level(0));
      if (tokens[at] !== ')') need(',');
    }
    if (name in STATUS) return ({ state }) => STATUS[name](state);
    assert.ok(name in FUNCTIONS, `a function this reader knows, got ${name} in: ${text}`);
    return (world) => FUNCTIONS[name](...args.map((arg) => arg(world)));
  };
  const word = () => {
    if (take('(')) {
      const inner = level(0);
      need(')');
      return inner;
    }
    const token = tokens[at++];
    assert.match(token ?? '', /^['\w]/, `a value in: ${text}`);
    if (token.startsWith("'")) return () => token.slice(1, -1).replaceAll("''", "'");
    if (/^\d/.test(token)) return () => Number(token);
    if (token in LITERALS) return () => LITERALS[token];
    if (take('(')) return called(token);
    const keys = [token];
    while (take('.')) keys.push(tokens[at++]);
    return ({ contexts }) => keys.reduce((value, key) => value?.[key] ?? null, contexts);
  };
  const plain = () => {
    if (!take('!')) return word();
    const inner = plain();
    return (world) => !inner(world);
  };
  const level = (depth) => {
    if (depth === LEVELS.length) return plain();
    let read = level(depth + 1);
    for (let op = take(...Object.keys(LEVELS[depth])); op; op = take(...Object.keys(LEVELS[depth]))) {
      const [apply, left, right] = [LEVELS[depth][op], read, level(depth + 1)];
      read = (world) => apply(() => left(world), () => right(world));
    }
    return read;
  };
  const read = level(0);
  assert.strictEqual(at, tokens.length, `one whole expression: ${text}`);
  return read;
};

/** A GitHub expression's text: unquoted, its `${{ }}` wrapper taken off when it has one. */
const exprOf = (value) => unquote(value).replace(/^\$\{\{\s*([\s\S]*?)\s*\}\}$/, '$1');

/**
 * A workflow value under `contexts`, GitHub's by their names (`{ needs, matrix, runner }`): one whole `${{ }}` as the value
 * it answers, else the text with each filled in.
 * @param {string} text
 * @param {object} contexts
 * @returns {*}
 */
const valueIn = (text, contexts) => {
  const answer = (expr) => parse(expr)({ contexts, state: 'success' });
  const holes = [...text.matchAll(HOLE)];
  if (holes.length === 1 && holes[0][0] === text.trim()) return answer(holes[0][1]);
  return text.replace(HOLE, (_, expr) => textOf(answer(expr)));
};

/**
 * Whether a job or a step runs: with no status function in its `if:`, only after a success.
 * @param {string|null} condition - its `if:` as written, null for none
 * @param {object} contexts - as valueIn's
 * @param {string} [state] - how what came before it ended: `success`, `failure`, `cancelled` or `skipped`
 * @returns {boolean}
 */
const runsIf = (condition, contexts, state = 'success') => {
  const text = condition === null ? 'success()' : exprOf(condition);
  const isAsking = new RegExp(`\\b(?:${Object.keys(STATUS).join('|')})\\s*\\(`).test(text);
  return Boolean(parse(isAsking ? text : `success() && (${text})`)({ contexts, state }));
};

module.exports = { exprOf, valueIn, runsIf };
