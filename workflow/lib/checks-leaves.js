/**
 * workflow/lib/checks-leaves.js: the kit's one reader of a workflow file's keys,
 * `checksLeaves`, one `<path>\t<value>` line per key, read in Node, and `splitLeaf`,
 * one such line as its keys and value. CJS, requiring nothing of the kit, so the
 * heal's caller rewrite (standards/checks.js), the ship's caller reads
 * (ship/caller.js) and its trigger rules (ship/triggers.js) share it.
 * Usage: const { checksLeaves, splitLeaf, SEP, trim } = require('../lib/checks-leaves');
 */

// A leaf path's keys are joined by the unit separator, a sequence item `[<i>]`.
const SEP = '\x1f';
const KEY = /^(("[^"]*"|'[^']*')[ \t]*|[^ "'#][^:]*):([ \t]|$)/;
const BLOCK = /^[|>][-+0-9]*([ \t]+#.*)?$/s;
const QUOTED = /^".*"$|^'.*'$/s;
const SPACE_ONLY = /^[ \t\v\f\r]*$/;
const BLANK_OR_COMMENT = /^[ \t\v\f\r]*(#.*)?$/s;

const indentOf = (s) => s.match(/^ */)[0].length;
const trim = (s) => s.replace(/^[ \t]+/, '').replace(/[ \t]+$/, '');
const unquote = (s) => {
  const t = trim(s);
  if (t.startsWith('#')) return '';
  return QUOTED.test(t) ? t.slice(1, -1) : t;
};

// A shell block's next line: "; " between commands, a space after a line that
// continues (then, do, else, an operator, a backslash).
const joinShell = (v, s) => {
  if (s === '' || s.startsWith('#')) return v;
  if (v === '') return s;
  if (v.endsWith('\\')) return `${v.slice(0, -1)} ${s}`;
  if (/(^|[ ;])(then|do|else)$/.test(v) || /(\{|&&|\|\||\|)$/.test(v)) return `${v} ${s}`;
  return `${v}; ${s}`;
};

/**
 * One `<path>\t<value>` line per key of any workflow file, a checks.yml or another,
 * the path's keys joined by \x1f, a sequence item `[<i>]`; a block scalar is one
 * value, a shell block joined into one line. Read without carriage returns.
 * @param {string} text - the workflow file
 * @returns {string[]}
 */
const checksLeaves = (text) => {
  const out = [];
  const keys = [];
  const indents = [];
  const count = new Map();
  let block = null;
  const pathOf = () => keys.join(SEP);
  const pop = (at) => {
    while (keys.length > 0 && indents[indents.length - 1] >= at) {
      keys.pop();
      indents.pop();
    }
  };
  const push = (key, at) => {
    keys.push(key);
    indents.push(at);
  };
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  lines: for (const raw of lines) {
    const line = raw.replace(/\r$/, '');
    if (block) {
      if (SPACE_ONLY.test(line)) continue;
      if (indentOf(line) > block.at) {
        block.value = joinShell(block.value, trim(line));
        continue;
      }
      out.push(`${block.path}\t${block.value}`);
      block = null;
    }
    if (BLANK_OR_COMMENT.test(line)) continue;
    let at = indentOf(line);
    let rest = line.slice(at);
    while (/^-([ \t]|$)/.test(rest)) {
      pop(at);
      const item = count.get(pathOf()) ?? 0;
      count.set(pathOf(), item + 1);
      push(`[${item}]`, at);
      rest = rest.slice(1);
      const gap = rest.match(/^[ \t]*/)[0].length;
      at += 1 + gap;
      rest = rest.slice(gap);
      if (rest === '') continue lines;
      if (!KEY.test(rest)) {
        out.push(`${pathOf()}\t${unquote(rest)}`);
        continue lines;
      }
    }
    if (!KEY.test(rest)) continue;
    const head = rest.replace(/:([ \t].*)?$/s, '');
    const value = trim(rest.slice(head.length + 1));
    const key = QUOTED.test(trim(head)) ? trim(head).slice(1, -1) : head;
    pop(at);
    push(key, at);
    if (BLOCK.test(value)) {
      block = { at, path: pathOf(), value: '' };
      continue;
    }
    out.push(`${pathOf()}\t${unquote(value)}`);
  }
  if (block) out.push(`${block.path}\t${block.value}`);
  return out;
};

/**
 * One checksLeaves line as its path's keys, each trimmed (`release :` reads
 * `release`), and its value.
 * @param {string} line - a `<path>\t<value>` line of checksLeaves
 * @returns {{keys: string[], value: string}}
 */
const splitLeaf = (line) => {
  const tab = line.indexOf('\t');
  return { keys: line.slice(0, tab).split(SEP).map(trim), value: line.slice(tab + 1) };
};

module.exports = { checksLeaves, splitLeaf, SEP, trim };
