/**
 * hooks/mods/test-bar.js: safety:test-bar's nudge, on every write of a test
 * file, naming each line that misses the mechanical half of the test bar
 * (docs/tests.md § The bar). It names the line and the rule, never blocks:
 * the agent decides.
 */

import { JS_FILE, isTestName, isTestPath } from './test-reminder.js';
import { escapeRegex } from './text.js';
import { lexLine } from '../../packages/core/test/lib/lexer.js';
import { SERIAL_NAME } from '../../packages/core/test/lib/serial-name.js';

// The scratch writer's homes: a consumer repo's (`test/` or `tests/`) and the kit's own.
const SCRATCH = new Set(['test/lib/scratch.js', 'tests/lib/scratch.js', 'packages/core/test/lib/scratch.js']);
// The shared timeout's homes, where its own bounds are written.
const TIMEOUT_HOME = new Set(['test/lib/process.js', 'tests/lib/process.js', 'packages/core/test/lib/process.js', 'packages/core/test/lib/spawn.js']);
const HELPER_DIR = /(^|\/)tests?\/lib\//;

// A comment line, for the reads of the raw lines (serial, source-regex);
// the rest read `quoteFree`, which drops comments as the lexer finds them.
const COMMENT = /^\s*(\/\/|\/\*|\*|#)/;
// Outside a `JS_FILE`, a `#`-led line is a comment, blanked before every rule.
const HASH_COMMENT = /^\s*#/;
const CASE_START = /^\s*(await\s+)?(test|it)(\.(skip|todo|only))?\s*\(/;
const GROUP_START = /^\s*describe(\.(skip|todo|only))?\s*\(/;
const HOOK_START = /^\s*(before|after|beforeEach|afterEach)\s*\(/;
const ASSERTION = /\b(assert(\.\w+)?|expect)\s*\(/;
const ASSERTIONS = new RegExp(ASSERTION.source, 'g');
const TMP_DIR = /\bmkdtempSync\s*\(|\btmpdir\s*\(/;
const FIXED_PATH = /['"`]\/tmp\/[\w.-]/;
const PORT = /[1-9]\d{1,4}\b/.source;
const FIXED_PORT = new RegExp(String.raw`\b(localhost|127\.0\.0\.1|0\.0\.0\.0):${PORT}|\bport\b['"]?\s*[:=]\s*${PORT}|\.listen\(\s*${PORT}`, 'i');
const LISTEN = /\.listen\s*\(/g;
const LISTEN_PORT = new RegExp(String.raw`^\s*${PORT}`);
// A timeout option; its value is a wait bound when it holds a number literal above 0, no name and no leading minus.
const TIMEOUT = /\btimeout\s*:/g;
const NEGATIVE = /^\s*-/;
const NUMBER_LITERAL = /\b\d[\w.]*/g;
const NAME = /[A-Za-z_$]/;
const NUMBER = /^\s*[\d_]+\s*$/;
// A wait call and the index of its delay among its own arguments: a timer's is the
// first when a number (the promise form), else the second (the callback form).
const WAIT_CALLS = [
  [/\bsleep\s*\(/g, () => 0],
  [/\bset(?:Timeout|Interval)\s*\(/g, (args) => (NUMBER.test(args[0]) ? 0 : 1)],
  [/\bAtomics\.wait\s*\(/g, () => 3],
];
// A `t.waitFor(` call: the `timeout:` in its own options is Node's wait bound, never named.
const WAIT_FOR = /\bwaitFor\s*\(/g;
// A compare matcher chained on `expect(...)`: a `timeout:` in its arguments is a value compared.
const EXPECT = /\bexpect\s*\(/g;
const COMPARE = /\.(?:toEqual|toStrictEqual|toMatchObject|toBe|toContainEqual|toHaveProperty|toHaveBeen(?:Last|Nth)?CalledWith)$/;
// An asymmetric matcher's callee, `expect.objectContaining`: its arguments are compared too.
const ASYMMETRIC = /\bexpect\s*\.\s*\w+\s*$/;
// The spans where a `timeout:` is no wait bound: a call, and the picker of the argument spans it blanks.
const EXEMPT = [
  [WAIT_FOR, (args, text) => args.slice(1).filter(([start, end]) => text.slice(start, end).trim().startsWith('{'))],
  [ASSERTIONS, compared],
  [EXPECT, (_, text, matcher) => (matcher && COMPARE.test(matcher.chain) ? compared(callArgs(text, matcher.from), text) : [])],
];
// A callee's last character: a `(` after one opens a call, any other `(` groups.
const CALLEE_END = /[\w$)\]]/;
// A function expression's head, `async` or not: `function`, an arrow's lone parameter, or an arrow's `(`.
const FUNCTION_HEAD = /^\s*(?:async\s+)?(?:function\b|[\w$]+\s*=>)/;
const ARROW_OPEN = /^\s*(?:async\s*)?\(/;
const ARROW = /^\s*=>/;
// A negative wait: a `waitFor(` call passed straight as a `rejects(` call's first argument.
const REJECTS = /\brejects\s*\(/g;
const WAIT_FOR_HEAD = /^\s*(?:[\w$]+\s*\.\s*)*waitFor\s*\(/;
const INTERVAL_KEY = /^\s*interval\s*(:|$)/;
const QUOTED_INTERVAL = /(['"`])interval\1(?=\s*:)/g;
const SPREAD = /^\s*\.\.\./;
const DEPTH = { '(': 1, '[': 1, '{': 1, ')': -1, ']': -1, '}': -1 };
const SOURCE_READ = /\breadFileSync\s*\((.*)/;
// A read names the source tree by a repo-root anchor or a repo-relative literal.
const SOURCE_ANCHOR = /__dirname|process\.cwd\(\)|\b[A-Z_]*(ROOT|KIT|REPO)[A-Z_]*\b|['"`][\w.-]+\/[\w./-]+['"`]|['"`][\w-]+\.(js|cjs|mjs|ts|md|json|sh|css|scss|html)['"`]/;
const NAMED = /\b(?:const|let|var)\s+(\w+)\s*=/;
const WEAK = [/\bexistsSync\s*\(/, /\b(assert(\.ok)?|expect)\s*\(\s*true\s*[,)]/];
// A mode or exec-bit check: weak only when its case has not acted on a line before it.
const MODE_CHECK = /\bl?stat(Sync)?\s*\(.*\.mode\b|\b0o[0-7]{3,4}\b|\bX_OK\b|\baccessSync\s*\(/;
// An act: a call whose callee name starts with one of these, on any object.
const ACT = /\b(chmod|write|save|mkdir|copy)[\w$]*\s*\(/i;
// An `accessSync(` given no mode, or the existence mode, checks existence alone.
const ACCESS = /\baccessSync\s*\(/g;
const EXISTS_MODE = /^\s*(?:[\w$]+\s*\.\s*)*F_OK\s*$/;
// A regex check's opening call: `assert.match(`, or `expect(` when its matcher chain is `.toMatch`.
const REGEX_OPEN = /\b(assert\.match|expect)\s*\(/g;
// What follows an `expect(` call's close to chain its matcher call: `.toBe(`, `.not.toThrow(`.
const MATCHER = /^\)((?:\s*\.\s*\w+)+)\s*\(/;

/**
 * The code of a template span's `${...}` expressions, space-joined, the literal
 * text between them dropped; an expression still open at the span's end runs
 * to it. A template nested in an expression is not followed.
 * @param {string} text the span's text
 * @returns {string}
 */
function templateCode(text) {
  const code = [];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\\') {
      i += 1;
    } else if (text.startsWith('${', i)) {
      let depth = 1;
      let j = i + 2;
      for (; j < text.length && depth > 0; j += 1) depth += { '{': 1, '}': -1 }[text[j]] ?? 0;
      code.push(text.slice(i + 2, depth === 0 ? j - 1 : j));
      i = j - 1;
    }
  }
  return code.join(' ');
}

/**
 * The file's code: each line with every quoted span and comment removed, as
 * the kit's one lexer (`lexLine`) finds them. A template literal or a block
 * comment left open at a line's end runs on to the text after its close; a
 * template keeps the code of its `${...}` expressions. A regex literal and a
 * `//` comment are dropped too, so a comment line reads as an empty one.
 * @param {string[]} lines the file's lines
 * @returns {string[]}
 */
export function quoteFree(lines) {
  let open = '';
  return lines.map((line) => {
    const lexed = lexLine(line, open);
    const carried = open;
    open = lexed.open;
    let out = '';
    let at = 0;
    for (const span of lexed.spans) {
      out += line.slice(at, span.start);
      const template = !span.comment && (line[span.start] === '`' || (span.start === 0 && carried === '`'));
      if (template) out += templateCode(line.slice(span.start, span.end));
      at = span.end;
    }
    return out + line.slice(at);
  });
}

/**
 * The `[start, end)` spans of a call's own arguments, from `from` (just past its
 * `(`) to its closing `)` or the text's end, split at each comma at the call's
 * own depth.
 * @param {string} line one line, or a call's joined lines, through `quoteFree`
 * @param {number} from the index just past the call's `(`
 * @returns {Array<[number, number]>}
 */
function callArgs(line, from) {
  const spans = [];
  let depth = 0;
  let start = from;
  let j = from;
  for (; j < line.length; j += 1) {
    depth += DEPTH[line[j]] ?? 0;
    if (depth < 0) break;
    if (depth === 0 && line[j] === ',') {
      spans.push([start, j]);
      start = j + 1;
    }
  }
  spans.push([start, j]);
  return spans;
}

/**
 * The index of a call's closing `)`, or its text's length when it never closes.
 * @param {Array<[number, number]>} spans the call's argument spans, from `callArgs`
 * @returns {number}
 */
function closeOf(spans) {
  return spans.at(-1)[1];
}

/**
 * The `[start, end)` spans of `text` from `from` to `to` outside each call
 * nested there, its brackets kept: a `timeout:` in a nested call's arguments
 * is that call's wait bound. An asymmetric matcher (`expect.<name>(`) is read
 * through, its arguments compared like the rest.
 * @param {string} text a call's joined lines, through `quoteFree`
 * @param {number} from the index the spans start at
 * @param {number} to the index the spans end at
 * @returns {Array<[number, number]>}
 */
function outsideCalls(text, from, to) {
  const spans = [];
  let start = from;
  for (let j = from; j < to; j += 1) {
    const before = text.slice(from, j);
    if (text[j] !== '(' || !CALLEE_END.test(before.trimEnd().at(-1) ?? '') || ASYMMETRIC.test(before)) continue;
    spans.push([start, j]);
    j = closeOf(callArgs(text, j + 1));
    start = j + 1;
  }
  spans.push([Math.min(start, to), to]);
  return spans;
}

/**
 * Whether an argument's text is a function expression, an arrow or a
 * `function`, `async` or not: its body is code the assertion runs.
 * @param {string} arg one argument's text, through `quoteFree`
 * @returns {boolean}
 */
function isFunction(arg) {
  if (FUNCTION_HEAD.test(arg)) return true;
  const open = arg.match(ARROW_OPEN);
  return Boolean(open) && ARROW.test(arg.slice(closeOf(callArgs(arg, open[0].length)) + 1));
}

/**
 * The spans of a compared call's arguments, outside the calls and the
 * functions nested in them: those keep their own bounds.
 * @param {Array<[number, number]>} args the call's argument spans, from `callArgs`
 * @param {string} text the call's joined lines, through `quoteFree`
 * @returns {Array<[number, number]>}
 */
function compared(args, text) {
  return args.filter(([start, end]) => !isFunction(text.slice(start, end))).flatMap(([start, end]) => outsideCalls(text, start, end));
}

/**
 * The quote-free lines with each exempt span blanked, the line count kept: a
 * `waitFor(` call's own options (a `{...}` argument after its first), an
 * assertion call's arguments (`assert(`, `assert.<method>(`, `expect(`) and a
 * compare matcher's chained on `expect(...)`, outside the calls and the
 * functions nested in them, each read across lines through `chainAt`. A bound
 * anywhere else stays.
 * @param {string[]} code the file's lines through `quoteFree`
 * @returns {string[]}
 */
function exemptBlanked(code) {
  const out = [...code];
  code.forEach((line, i) => {
    for (const [call, exempt] of EXEMPT) {
      for (const m of line.matchAll(call)) {
        const opened = chainAt(out, i, m.index + m[0].length);
        let { text } = opened;
        for (const [start, end] of exempt(opened.args, opened.text, opened.matcher)) text = text.slice(0, start) + text.slice(start, end).replace(/[^\n]/g, ' ') + text.slice(end);
        text.split('\n').forEach((part, k) => { out[i + k] = part; });
      }
    }
  });
  return out;
}

/**
 * `callArgs` for a call that closes in the text, else null: one running past
 * it cannot be read from it.
 * @param {string} line one line, or a call's joined lines, through `quoteFree`
 * @param {number} from the index just past the opening bracket
 * @returns {Array<[number, number]> | null}
 */
function closedArgs(line, from) {
  const spans = callArgs(line, from);
  return closeOf(spans) < line.length ? spans : null;
}

/**
 * The quote-free text of a call opened on line `i`: that line, joined by a
 * newline with each next one up to the line where the call closes, or the
 * file's end.
 * @param {string[]} code the file's lines through `quoteFree`
 * @param {number} i the line the call opens on
 * @param {number} from the index just past the call's `(` on that line
 * @returns {string}
 */
function callText(code, i, from) {
  let text = code[i];
  let depth = 0;
  let at = from;
  for (let j = i + 1; ; j += 1) {
    // The depth carries over each joined line, so every character is read once.
    for (; at < text.length && depth >= 0; at += 1) depth += DEPTH[text[at]] ?? 0;
    if (depth < 0 || j >= code.length) return text;
    text += `\n${code[j]}`;
  }
}

/**
 * A call opened on line `i`: its joined lines through `callText`, and its own
 * argument spans in them through `callArgs`.
 * @param {string[]} code the file's lines through `quoteFree`
 * @param {number} i the line the call opens on
 * @param {number} from the index just past the call's `(` on that line
 * @returns {{text: string, args: Array<[number, number]>}}
 */
function callAt(code, i, from) {
  const text = callText(code, i, from);
  return { text, args: callArgs(text, from) };
}

/**
 * The one chain reader: a call opened on line `i` as `callAt` reads it, and
 * the matcher call chained on its close (`expect(x).toEqual(`), on its last
 * line or the next, through `matcherAt`, or null. The text runs on to that
 * matcher's close, so its arguments, across lines too, are in it.
 * @param {string[]} code the file's lines through `quoteFree`
 * @param {number} i the line the call opens on
 * @param {number} from the index just past the call's `(` on that line
 * @returns {{text: string, args: Array<[number, number]>, matcher: {chain: string, from: number, close: number} | null}}
 */
function chainAt(code, i, from) {
  const opened = callAt(code, i, from);
  const close = closeOf(opened.args);
  const next = callEnd(i, opened.text) + 1;
  const ended = !opened.text.slice(close + 1).trim() && next < code.length;
  const head = matcherAt(ended ? `${opened.text}\n${code[next]}` : opened.text, close);
  if (!head) return { ...opened, matcher: null };
  const text = callText(code, i, head.from);
  return { text, args: opened.args, matcher: matcherAt(text, close) };
}

/**
 * The index of the last line of a call opened on line `i`, from its text.
 * @param {number} i the line the call opens on
 * @param {string} text the call's joined lines, from `callText`
 * @returns {number}
 */
function callEnd(i, text) {
  return i + text.split('\n').length - 1;
}

/**
 * Whether a number literal's text, `_` separators allowed, is above 0.
 * @param {string} literal the literal's text
 * @returns {boolean}
 */
function aboveZero(literal) {
  return Number(literal.replace(/_/g, '')) > 0;
}

/**
 * The text of the first argument of each call `call` matches on line `i`,
 * read across lines through `callText`.
 * @param {string[]} code the file's lines through `quoteFree`
 * @param {number} i the line read
 * @param {RegExp} call a global pattern ending at the call's opening bracket
 * @returns {string[]}
 */
function firstArgs(code, i, call) {
  return [...code[i].matchAll(call)].map((m) => {
    const { text, args: [[start, end]] } = callAt(code, i, m.index + m[0].length);
    return text.slice(start, end);
  });
}

/**
 * Whether line `i` holds a `timeout:` whose value, read to its own end (its
 * top-level `,`, `}` or the call's close, across lines), holds a number
 * literal above 0, no name and no leading minus: a name scales a shared limit.
 * @param {string[]} read the file's lines through `quoteFree`, exempt spans blanked
 * @param {number} i the line read
 * @returns {boolean}
 */
function timeoutBound(read, i) {
  return firstArgs(read, i, TIMEOUT).some((value) => !NEGATIVE.test(value)
    && !NAME.test(value.replace(NUMBER_LITERAL, ' '))
    && (value.match(NUMBER_LITERAL) ?? []).some(aboveZero));
}

/**
 * Whether line `i` opens a negative wait with no `interval`, read across lines
 * to the close of its `rejects(`: its `waitFor(` has no options, or an object
 * literal of options holding no top-level `interval` key. Options passed by
 * name or spread from one (`{ ...QUIET }`) are not read.
 * @param {string[]} keyed the file's lines with each quoted `interval` key
 *   unquoted, through `quoteFree`
 * @param {number} i the line read
 * @returns {boolean}
 */
function intervalMissing(keyed, i) {
  return [...keyed[i].matchAll(REJECTS)].some((m) => {
    const { text, args: [[start, end]] } = callAt(keyed, i, m.index + m[0].length);
    const head = text.slice(start, end).match(WAIT_FOR_HEAD);
    const args = head && closedArgs(text, start + head[0].length);
    if (!args) return false;
    const options = args[1] ? text.slice(...args[1]) : '';
    if (!options.trim()) return true;
    if (!options.trim().startsWith('{')) return false;
    const keys = callArgs(text, args[1][0] + options.indexOf('{') + 1).map(([from, to]) => text.slice(from, to));
    if (keys.some((key) => SPREAD.test(key))) return false;
    return !keys.some((key) => INTERVAL_KEY.test(key));
  });
}

/**
 * Whether a wait call starting on line `i` passes its delay as a nonzero
 * number literal, read from the call's own arguments across lines through
 * `callText`, never a nested call's.
 * @param {string[]} read the file's lines through `quoteFree`
 * @param {number} i the line read
 * @returns {boolean}
 */
function callBound(read, i) {
  return WAIT_CALLS.some(([call, delayAt]) => [...read[i].matchAll(call)].some((m) => {
    const { text, args: spans } = callAt(read, i, m.index + m[0].length);
    const args = spans.map(([start, end]) => text.slice(start, end));
    const delay = args[delayAt(args)];
    return NUMBER.test(delay ?? '') && aboveZero(delay);
  }));
}

/**
 * The `[line, rule]` findings named at one line: serial, never in a suite the
 * runner runs alone (serial-name.js's `SERIAL_NAME`), reads the raw line for a
 * quoted path or port and a `.listen(` call's port across the quote-free lines;
 * mkTmp, timeout and interval read the quote-free lines (quoted text is a
 * fixture's), a call or a `timeout:` value read on to its close and named at
 * the line it starts.
 * @param {string[]} lines the file's lines
 * @param {string[]} free the same lines through `quoteFree`
 * @param {string} rel the file, repo-relative
 * @returns {Array<[number, string]>}
 */
function lineFindings(lines, free, rel) {
  const found = [];
  const serial = SERIAL_NAME.test(rel);
  const blanked = exemptBlanked(free);
  // quoteFree drops a quoted key's name, so a quoted `interval` key is unquoted first.
  const keyed = quoteFree(lines.map((line) => line.replace(QUOTED_INTERVAL, 'interval')));
  lines.forEach((line, i) => {
    if (!SCRATCH.has(rel) && TMP_DIR.test(free[i])) found.push([i + 1, 'mkTmp']);
    const fixed = !COMMENT.test(line) && (FIXED_PATH.test(line) || FIXED_PORT.test(line));
    if (!serial && (fixed || firstArgs(free, i, LISTEN).some((port) => LISTEN_PORT.test(port)))) found.push([i + 1, 'serial']);
    if (!TIMEOUT_HOME.has(rel) && (timeoutBound(blanked, i) || callBound(free, i))) found.push([i + 1, 'timeout']);
    if (intervalMissing(keyed, i)) found.push([i + 1, 'interval']);
  });
  return found;
}

/**
 * The matcher call chained after an `expect(` call's close: its chain, spaces
 * dropped (`.toBe`, `.not.toThrow`), the index just past its `(`, and the
 * index of its own close, or null.
 * @param {string} text the call's joined lines, through `quoteFree`
 * @param {number} close the index of the `expect(` call's closing `)`
 * @returns {{chain: string, from: number, close: number} | null}
 */
function matcherAt(text, close) {
  const m = text.slice(close).match(MATCHER);
  const from = m && close + m[0].length;
  return m && { chain: m[1].replace(/\s/g, ''), from, close: closeOf(callArgs(text, from)) };
}

/**
 * Whether an assertion's call is weak: an existence check (an `accessSync(`
 * given no mode or `F_OK` among them), `assert.ok(true)` or `expect(true)`, or
 * a mode or exec-bit check its case has not acted before.
 * @param {string} call the assertion's whole call, its lines joined
 * @param {boolean} acted whether its case acted on a line before the assertion's own
 * @returns {boolean}
 */
function weakCheck(call, acted) {
  const exists = [...call.matchAll(ACCESS)].some((m) => {
    const args = callArgs(call, m.index + m[0].length);
    return args.length < 2 || EXISTS_MODE.test(call.slice(...args[1]));
  });
  return exists || WEAK.some((weak) => weak.test(call)) || (!acted && MODE_CHECK.test(call));
}

/**
 * The `[line, 'worth']` findings: a case whose every assertion is weak
 * (`weakCheck`), named at its first.
 * A case ends at the next case, `describe` or hook (`before`, `after`,
 * `beforeEach`, `afterEach`) line; a hook's assertions and acts count to no case.
 * An assertion is judged by its whole call, read across lines through `chainAt`,
 * an `expect(` call's through its chained matcher call's close.
 * A case inside quoted text is a fixture's, so this reads the quote-free lines.
 * @param {string[]} lines the file's lines through `quoteFree`
 * @returns {Array<[number, string]>}
 */
function worthFindings(lines) {
  const found = [];
  let asserts = null;
  let acted = false;
  const close = () => {
    if (asserts?.length && asserts.every(([, weak]) => weak)) found.push([asserts[0][0], 'worth']);
    asserts = null;
  };
  lines.forEach((line, i) => {
    if (CASE_START.test(line) || GROUP_START.test(line) || HOOK_START.test(line)) close();
    if (CASE_START.test(line)) {
      asserts = [];
      acted = false;
    }
    if (!asserts) return;
    const m = line.match(ASSERTION);
    if (m) {
      const { text, args, matcher } = chainAt(lines, i, m.index + m[0].length);
      const end = m[1] === 'expect' && matcher ? matcher.close : closeOf(args);
      asserts.push([i + 1, weakCheck(text.slice(m.index, end + 1).replace(/\n/g, ' '), acted)]);
    }
    // Read after the line's assertion, so an act counts only to a later line's.
    if (ACT.test(line)) acted = true;
  });
  close();
  return found;
}

/**
 * The file's regex checks, the one detector of where one opens: an
 * `assert.match(` call, or an `expect(` call whose matcher, on its closing
 * line or the next, is `.toMatch(`, read through `chainAt` over the quote-free
 * lines. Each is its own text's span, from its opening to its close (an
 * `expect(`'s matcher's), as `[line, column]` positions, and its subject.
 * @param {string[]} free the file's lines through `quoteFree`
 * @returns {Array<{from: [number, number], to: [number, number], subject: string}>}
 */
function regexChecks(free) {
  const checks = [];
  free.forEach((line, i) => {
    for (const m of line.matchAll(REGEX_OPEN)) {
      const { text, args, matcher } = chainAt(free, i, m.index + m[0].length);
      if (m[1] === 'expect' && matcher?.chain !== '.toMatch') continue;
      const close = m[1] === 'expect' ? matcher.close : closeOf(args);
      checks.push({ from: [i, m.index], to: positionAt(i, text, close), subject: text.slice(...args[0]) });
    }
  });
  return checks;
}

/**
 * The `[line, column]` of index `at` in a call's joined text opened on line `i`.
 * @param {number} i the line the call opens on
 * @param {string} text the call's joined lines, from `callText`
 * @param {number} at an index in the text
 * @returns {[number, number]}
 */
function positionAt(i, text, at) {
  const head = text.slice(0, at).split('\n');
  return [i + head.length - 1, head.at(-1).length];
}

/**
 * Whether `[line, column]` position `a` is at or before position `b`.
 * @param {[number, number]} a a position
 * @param {[number, number]} b a position
 * @returns {boolean}
 */
function atOrBefore([lineA, colA], [lineB, colB]) {
  return lineA < lineB || (lineA === lineB && colA <= colB);
}

/**
 * The `[line, 'source-regex']` findings: a `readFileSync` of a source path
 * whose text, by the name it is held under or inline, reaches `assert.match`
 * or `expect(...).toMatch`. The path is the raw text (a literal is quoted)
 * from `readFileSync(` to the last line of its call, found by the call's
 * depth over the quote-free lines; a call inside quoted text reads its line.
 * A check (`regexChecks`) reaches it when the read sits inside the check's
 * own text, or the check opens after the read with the held name as subject.
 * @param {string[]} lines the file's lines
 * @param {string[]} free the same lines through `quoteFree`
 * @returns {Array<[number, string]>}
 */
function sourceRegexFindings(lines, free) {
  const found = [];
  const checks = regexChecks(free);
  lines.forEach((line, i) => {
    const read = line.match(SOURCE_READ);
    if (!read || COMMENT.test(line)) return;
    const code = free[i].match(SOURCE_READ);
    const last = code ? callEnd(i, callText(free, i, code.index + code[0].length - code[1].length)) : i;
    const path = [read[1], ...lines.slice(i + 1, last + 1)].join('\n');
    if (/(^|[^\w-])tests?\//.test(path) || !SOURCE_ANCHOR.test(path)) return;
    const name = line.match(NAMED)?.[1];
    const held = name && new RegExp(`^\\s*${escapeRegex(name)}\\b`);
    // A read inside quoted text has no place in the code, so only its held name reaches a check.
    const at = [i, code ? code.index : 0];
    const inside = ({ from, to }) => code && atOrBefore(from, at) && atOrBefore(at, to);
    const later = ({ from, subject }) => held && atOrBefore(at, from) && held.test(subject);
    if (checks.some((check) => inside(check) || later(check))) found.push([i + 1, 'source-regex']);
  });
  return found;
}

/**
 * The nudge for a written test file, one `test-bar: <file>:<line> <rule>`
 * line per finding in line order, or '' when it is not a test path or nothing
 * matches.
 * @param {{root: string, rel: string, text: string}} facts the repo root, the
 *   file relative to it, and the file's text as written
 * @returns {string}
 */
export function testBarContext(facts) {
  const rel = String(facts.rel ?? '').replace(/\\/g, '/');
  if (!isTestPath(rel) || typeof facts.text !== 'string') return '';
  const js = JS_FILE.test(rel);
  const lines = facts.text.split(/\r?\n/).map((line) => (!js && HASH_COMMENT.test(line) ? '' : line));
  const free = quoteFree(lines);
  const found = [...lineFindings(lines, free, rel), ...worthFindings(free), ...sourceRegexFindings(lines, free)];
  if (HELPER_DIR.test(rel) && isTestName(rel)) found.push([1, 'helper-test']);
  return found.sort((a, b) => a[0] - b[0]).map(([line, rule]) => `test-bar: ${rel}:${line} ${rule}`).join('\n');
}
