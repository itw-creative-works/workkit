// A door call read from a suite's text without loading it, for `workkit tools`
// (`needs(`) and the runner (`suiteTimeout(`): each call of a name that sits in
// no comment, string, template or regex and is no definition or method, with
// its arguments when each is a literal. The door does not re-export it.

import { maskSpans } from './lexer.js';

// `text` with every comment blanked to spaces, and every string, template and
// regex too unless `strings` is false; an index in it is the same index in `text`.
const codeOnly = (text, strings = true) => maskSpans(text, { comment: ' ', literal: strings ? ' ' : null }).code;

// Whether the call at `at` in the code-only text, its `(` ending at `from`,
// defines a function rather than calling one: `function <name>(` or a method,
// `<name>(...) {`.
const isDefinition = (code, at, from) => {
  if (/\bfunction\s*\*?\s*$/.test(code.slice(Math.max(0, at - 16), at))) return true;
  let depth = 1;
  let i = from;
  for (; i < code.length && depth > 0; i++) {
    if (code[i] === '(') depth++;
    else if (code[i] === ')') depth--;
  }
  return depth === 0 && /^\s*\{/.test(code.slice(i));
};

// The arguments of the call whose `(` ends at `from`, each as written, or null
// when one is no match for `arg`, a pattern of one argument, the comma or the close after it.
const literalArgs = (text, from, arg) => {
  const args = [];
  let rest = text.slice(from);
  if (/^\s*\)/.test(rest)) return args;
  for (;;) {
    const m = rest.match(arg);
    if (!m) return null;
    args.push(m[1]);
    rest = rest.slice(m[0].length);
    if (m[2] === ')') return args;
    if (/^\s*\)/.test(rest)) return args;
  }
};

/**
 * Each call of <name> in <text>, in order: its line, and each argument's
 * literal text as written, or null when one argument is no match for <literal>.
 * A call in a comment, a string, a template or a regex is none, and so is a
 * definition or a method of that name.
 * @param {string} text a suite's source
 * @param {string} name the called identifier
 * @param {RegExp} literal one argument's literal, unanchored and with no capture group
 * @returns {Array<{line: number, args: string[]|null}>}
 */
export const literalCalls = (text, name, literal) => {
  const call = new RegExp(String.raw`(?<![\w$.])${name}\s*\(`, 'g');
  const arg = new RegExp(String.raw`^\s*(${literal.source})\s*(,|\))`);
  const code = codeOnly(text);
  const uncommented = codeOnly(text, false);
  const calls = [];
  for (const found of code.matchAll(call)) {
    const from = found.index + found[0].length;
    if (isDefinition(code, found.index, from)) continue;
    calls.push({ line: text.slice(0, found.index).split('\n').length, args: literalArgs(uncommented, from, arg) });
  }
  return calls;
};
