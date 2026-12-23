/**
 * hooks/mods/shell.js: a shell text's simple commands, each as its words, split the way a POSIX shell
 * splits them: quotes, backslashes and backslash-newlines taken off, a command ending at `&&`, `||`, `;`,
 * `|`, `&`, a parenthesis, `$(`, a backtick or a line's end, and a comment, a here-document's lines and an
 * arithmetic `((...))` command skipped. A reader of text a hook is handed, never a shell: nothing is
 * expanded, and a `$((...))`, a `${...}`, or a `$(...)` or a backtick inside double quotes, stays in its word,
 * the commands of a substitution inside one coming before the command holding it.
 */

/** The words that open a command without being its program (`then git push`, `! git diff`); programOf in writes.js passes them too. */
export const LEADERS = new Set(['!', '{', 'if', 'then', 'else', 'elif', 'do', 'while', 'until', 'time']);
/** A leading `NAME=value` assignment, never a command's program; programOf in writes.js passes it too, after a wrapper. */
export const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const BREAKS = new Set([';', '|', '(', ')', '\n']);
// The characters a backslash escapes inside double quotes; before any other it stays.
const DOUBLE_ESCAPES = '"\\$`';
// The substitutions read inside one another before the rest of the text is read flat (flatCommands).
const MAX_NESTING = 100;
// What ends a command in a flat read: every operator, quote, parenthesis, brace and `$`.
const FLAT_BREAKS = /[;&|()`"'\n{}$<>]+/;

// The command a run of words is: from its first word that neither only opens it nor assigns, null for none.
function commandOf(words) {
  const start = words.findIndex((w) => !LEADERS.has(w) && !ASSIGNMENT.test(w));
  return start === -1 ? null : words.slice(start);
}

// The text past MAX_NESTING read flat, so the walk stays bounded: every quote, parenthesis and operator ends
// a command, so a program anywhere in it still reads as a command's first word.
function flatCommands(text) {
  return text.split(FLAT_BREAKS).map((part) => commandOf(part.split(/\s+/).filter(Boolean))).filter(Boolean);
}

// The index just past the double-quoted text opened at `at`, that text with its escapes taken off, and the
// commands its substitutions run (substitutionAt), each substitution kept in the text whole.
function doubleQuoted(text, at, level) {
  let i = at + 1;
  let out = '';
  const commands = [];
  while (i < text.length && text[i] !== '"') {
    if (text[i] === '\\' && text[i + 1] === '\n') {
      i += 2;
      continue;
    }
    const found = substitutionAt(text, i, level);
    if (found) {
      commands.push(...found.commands);
      out += text.slice(i, found.end + 1);
      i = found.end + 1;
      continue;
    }
    if (text[i] === '\\' && DOUBLE_ESCAPES.includes(text[i + 1] ?? '')) i += 1;
    out += text[i];
    i += 1;
  }
  return { end: i, out, commands };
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

// The index of the backtick closing the one at `at`, a backslash's next character passed over; the text's
// end where none does.
function backtickEnd(text, at) {
  let i = at + 1;
  while (i < text.length && text[i] !== '`') i += text[i] === '\\' ? 2 : 1;
  return Math.min(i, text.length);
}

// The `${...}` whose `$` is at `at`: the index of its closing brace (the text's last where none closes it), and the
// commands the substitutions inside it run. A `)` or a bare `{` inside it is text (`${x%)}`, `${x#{}`).
function braceAt(text, at, level) {
  const commands = [];
  let depth = 1;
  for (let i = at + 2; i < text.length; i += 1) {
    const c = text[i];
    if (c === '\\') {
      i += 1;
      continue;
    }
    const found = c === '"' ? doubleQuoted(text, i, level) : substitutionAt(text, i, level);
    if (found) {
      commands.push(...found.commands);
      i = found.end;
    } else if (c === "'") {
      const close = text.indexOf("'", i + 1);
      i = close === -1 ? text.length : close;
    } else if (c === '$' && text[i + 1] === '{') {
      depth += 1;
      i += 1;
    } else if (c === '}' && --depth === 0) return { end: i, commands };
  }
  return { end: text.length - 1, commands };
}

// The substitution opening at `i`, a `$(...)`, a `$((...))` or a backtick's, as its last index and the
// commands it runs: its own, or an arithmetic one's those of the substitutions inside it. Null where none
// opens. Past MAX_NESTING one runs to the text's end, read flat.
function substitutionAt(text, i, level) {
  const opens = text[i] === '`' || (text[i] === '$' && text[i + 1] === '(');
  if (!opens) return null;
  if (level >= MAX_NESTING) return { end: text.length - 1, commands: flatCommands(text.slice(i)) };
  if (text[i] === '`') {
    const end = backtickEnd(text, i);
    return { end, commands: scan(text.slice(i + 1, end), 0, false, level + 1).commands };
  }
  const arithmetic = text[i + 2] === '(' ? arithmeticEnd(text, i + 1) : -1;
  if (arithmetic !== -1) return { end: arithmetic, commands: substitutionsIn(text, i + 3, arithmetic - 1, level + 1) };
  return scan(text, i + 2, true, level + 1);
}

// The commands the substitutions between `from` and `to` run, a backslash's next character passed over.
function substitutionsIn(text, from, to, level) {
  const commands = [];
  for (let i = from; i < to; i += 1) {
    if (text[i] === '\\') {
      i += 1;
      continue;
    }
    const found = substitutionAt(text, i, level);
    if (found) {
      commands.push(...found.commands);
      i = found.end;
    }
  }
  return commands;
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

// The commands of the text from `from`, and the index it stopped at: the text's end, or, `nested` (the body
// of a `$(` inside a word), the `)` that closes it. `level` counts the substitutions it sits in. Each open
// `case` is a frame: `pattern` while its patterns are read, whose `)` closes no parenthesis, `body` after.
function scan(text, from, nested, level) {
  const commands = [];
  let words = [];
  let word = null;
  let heredocs = [];
  let delimiter = null;
  let depth = 0;
  const cases = [];
  const endWord = () => {
    if (word === null) return;
    const opening = words.every((w) => LEADERS.has(w));
    if (delimiter) heredocs.push({ ...delimiter, delimiter: word });
    else words.push(word);
    if (!delimiter && opening && word === 'case') cases.push('subject');
    else if (!delimiter && cases.at(-1) === 'subject' && word === 'in') cases[cases.length - 1] = 'pattern';
    else if (!delimiter && opening && word === 'esac' && cases.length > 0) cases.pop();
    delimiter = null;
    word = null;
  };
  const endCommand = () => {
    endWord();
    const command = commandOf(words);
    if (command) commands.push(command);
    words = [];
  };
  let i = from;
  for (; i < text.length; i += 1) {
    const c = text[i];
    if (c === "'") {
      const close = text.indexOf("'", i + 1);
      const end = close === -1 ? text.length : close;
      word = (word ?? '') + text.slice(i + 1, end);
      i = end;
    } else if (c === '"') {
      const quoted = doubleQuoted(text, i, level);
      word = (word ?? '') + quoted.out;
      commands.push(...quoted.commands);
      i = quoted.end;
    } else if (c === '\\') {
      if (text[i + 1] !== '\n') word = (word ?? '') + (text[i + 1] ?? '');
      i += 1;
    } else if (c === '`') {
      endCommand();
      const found = substitutionAt(text, i, level);
      commands.push(...found.commands);
      i = found.end;
    } else if (c === '$' && text[i + 1] === '{') {
      const brace = braceAt(text, i, level);
      word = (word ?? '') + text.slice(i, brace.end + 1);
      commands.push(...brace.commands);
      i = brace.end;
    } else if (c === '$' && text[i + 1] === '(') {
      const end = text[i + 2] === '(' ? arithmeticEnd(text, i + 1) : -1;
      if (end === -1) {
        endCommand();
        depth += 1;
      } else {
        word = (word ?? '') + text.slice(i, end + 1);
        commands.push(...substitutionsIn(text, i + 3, end - 1, level));
      }
      i = end === -1 ? i + 1 : end;
    } else if (c === '(' && text[i + 1] === '(' && word === null && words.every((w) => LEADERS.has(w))) {
      const end = arithmeticEnd(text, i);
      if (end === -1) endCommand();
      else {
        commands.push(...substitutionsIn(text, i + 2, end - 1, level));
        i = end;
      }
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
      endWord();
      const pattern = cases.at(-1) === 'pattern';
      if (c === ')' && pattern) cases[cases.length - 1] = 'body';
      else if (c === ';' && cases.at(-1) === 'body' && /[;&]/.test(text[i + 1] ?? '')) cases[cases.length - 1] = 'pattern';
      else if (c === '(' && !pattern) depth += 1;
      else if (c === ')' && nested && depth === 0) break;
      else if (c === ')') depth -= 1;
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
  return { commands, end: i };
}

/**
 * Each simple command of a shell text, its words in order, with the words that only open it (`then`,
 * `!`, `{`, ...) and its leading `NAME=value` assignments left off, so its first word is the program it runs.
 * @param {string} text the shell text
 * @returns {string[][]} one entry per command that runs a program, in order
 */
export function commandsIn(text) {
  return scan(text, 0, false, 0).commands;
}
