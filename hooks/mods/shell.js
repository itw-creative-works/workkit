/**
 * hooks/mods/shell.js: a shell text's simple commands, each as its words, split the way a POSIX shell
 * splits them: quotes, backslashes and backslash-newlines taken off, a command ending at `&&`, `||`, `;`,
 * `|`, `&`, a parenthesis, `$(`, a backtick or a line's end, and a comment, a here-document's lines and an
 * arithmetic `((...))` command skipped. A reader of text a hook is handed, never a shell: nothing is
 * expanded, and a `$((...))`, or a `$(...)` inside double quotes, stays in its word.
 */

// The words that open a command without being its program (`then git push`, `! git diff`).
const LEADERS = new Set(['!', '{', 'if', 'then', 'else', 'elif', 'do', 'while', 'until', 'time']);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const BREAKS = new Set([';', '|', '(', ')', '\n']);
// The characters a backslash escapes inside double quotes; before any other it stays.
const DOUBLE_ESCAPES = '"\\$`';

// The index just past the double-quoted text opened at `at`, and that text with its escapes taken off.
function doubleQuoted(text, at) {
  let i = at + 1;
  let out = '';
  while (i < text.length && text[i] !== '"') {
    if (text[i] === '\\' && text[i + 1] === '\n') {
      i += 2;
      continue;
    }
    if (text[i] === '\\' && DOUBLE_ESCAPES.includes(text[i + 1] ?? '')) i += 1;
    out += text[i];
    i += 1;
  }
  return { end: i, out };
}

// The index of the `))` closing the arithmetic `((` at `at`, or -1 where its two parentheses close apart
// (`((cd x); ls)` is two subshells) or never.
function arithmeticEnd(text, at) {
  let depth = 0;
  let inner = -1;
  for (let i = at; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')') depth -= 1;
    if (depth === 1 && text[i] === ')' && inner === -1) inner = i;
    if (depth === 0) return inner === i - 1 ? i : -1;
  }
  return -1;
}

// The index of the first line after the here-documents `docs` that open at the line ending at `at`.
function pastHeredocs(text, at, docs) {
  let i = at + 1;
  for (const { delimiter, tabs } of docs) {
    while (i < text.length) {
      const stop = text.indexOf('\n', i);
      const line = text.slice(i, stop === -1 ? text.length : stop);
      i = stop === -1 ? text.length : stop + 1;
      if ((tabs ? line.replace(/^\t+/, '') : line) === delimiter) break;
    }
  }
  return i;
}

/**
 * Each simple command of a shell text, its words in order, with the words that only open it (`then`,
 * `!`, `{`, ...) and its leading `NAME=value` assignments left off, so its first word is the program it runs.
 * @param {string} text the shell text
 * @returns {string[][]} one entry per command that runs a program, in order
 */
export function commandsIn(text) {
  const commands = [];
  let words = [];
  let word = null;
  let heredocs = [];
  let delimiter = null;
  const endWord = () => {
    if (word === null) return;
    if (delimiter) heredocs.push({ ...delimiter, delimiter: word });
    else words.push(word);
    delimiter = null;
    word = null;
  };
  const endCommand = () => {
    endWord();
    const start = words.findIndex((w) => !LEADERS.has(w) && !ASSIGNMENT.test(w));
    if (start !== -1) commands.push(words.slice(start));
    words = [];
  };
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === "'") {
      const close = text.indexOf("'", i + 1);
      const end = close === -1 ? text.length : close;
      word = (word ?? '') + text.slice(i + 1, end);
      i = end;
    } else if (c === '"') {
      const { end, out } = doubleQuoted(text, i);
      word = (word ?? '') + out;
      i = end;
    } else if (c === '\\') {
      if (text[i + 1] !== '\n') word = (word ?? '') + (text[i + 1] ?? '');
      i += 1;
    } else if (c === '`') {
      endCommand();
    } else if (c === '$' && text[i + 1] === '(') {
      const end = text[i + 2] === '(' ? arithmeticEnd(text, i + 1) : -1;
      if (end === -1) endCommand();
      else word = (word ?? '') + text.slice(i, end + 1);
      i = end === -1 ? i + 1 : end;
    } else if (c === '(' && text[i + 1] === '(' && word === null && words.every((w) => LEADERS.has(w))) {
      const end = arithmeticEnd(text, i);
      if (end === -1) endCommand();
      else i = end;
    } else if (c === '#' && word === null) {
      const stop = text.indexOf('\n', i);
      i = (stop === -1 ? text.length : stop) - 1;
    } else if (text.startsWith('<<<', i)) {
      word = `${word ?? ''}<<<`;
      i += 2;
    } else if (text.startsWith('<<', i)) {
      endWord();
      const tabs = text[i + 2] === '-';
      delimiter = { tabs };
      i += tabs ? 2 : 1;
    } else if (c === '&' && !/[<>]$/.test(word ?? '') && text[i + 1] !== '>') {
      endCommand();
    } else if (BREAKS.has(c)) {
      endCommand();
      if (c === '\n' && heredocs.length > 0) {
        i = pastHeredocs(text, i, heredocs) - 1;
        heredocs = [];
      }
    } else if (c === ' ' || c === '\t' || c === '\r') {
      endWord();
    } else {
      word = (word ?? '') + c;
    }
  }
  endCommand();
  return commands;
}
