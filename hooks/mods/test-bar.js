/**
 * hooks/mods/test-bar.js: safety:test-bar's nudge, on every write of a test
 * file, naming each line that misses the mechanical half of the test bar
 * (docs/tests.md § The bar). It names the line and the rule, never blocks:
 * the agent decides.
 */

import { escaped, isTestName, isTestPath } from './test-reminder.js';
import { lexLine } from '../../packages/core/test/lib/lexer.js';
import { SERIAL_NAME } from '../../packages/core/test/lib/serial-name.js';

// The scratch writer's homes: a consumer repo's (`test/` or `tests/`) and the kit's own.
const SCRATCH = new Set(['test/lib/scratch.js', 'tests/lib/scratch.js', 'packages/core/test/lib/scratch.js']);
// The shared deadline's homes, where its own bounds are written.
const DEADLINE_HOME = new Set(['test/lib/process.js', 'tests/lib/process.js', 'packages/core/test/lib/process.js', 'packages/core/test/lib/spawn.js']);
const HELPER_DIR = /(^|\/)tests?\/lib\//;

const COMMENT = /^\s*(\/\/|\/\*|\*|#)/;
const CASE_START = /^\s*(await\s+)?(test|it)(\.(skip|todo|only))?\s*\(/;
const GROUP_START = /^\s*describe(\.(skip|todo|only))?\s*\(/;
const HOOK_START = /^\s*(before|after|beforeEach|afterEach)\s*\(/;
const ASSERTION = /\b(assert(\.\w+)?|expect)\s*\(/;
const TMP_DIR = /\bmkdtempSync\s*\(|\btmpdir\s*\(/;
const FIXED_PATH = /['"`]\/tmp\/[\w.-]/;
const FIXED_PORT = /\b(localhost|127\.0\.0\.1|0\.0\.0\.0):[1-9]\d{1,4}\b|\bport\b['"]?\s*[:=]\s*[1-9]\d{1,4}\b|\.listen\(\s*[1-9]\d{1,4}\b/i;
// A wait bound written as a number literal: a sleep helper, a timeout option.
const WAITS = [
  /\bsleep\s*\(\s*([\d_]+)\s*\)/,
  /\btimeout\s*:\s*([\d_]+)/,
];
const NUMBER = /^\s*[\d_]+\s*$/;
// A wait call and the index of its delay among its own arguments: a timer's is the
// first when a number (the promise form), else the second (the callback form).
const WAIT_CALLS = [
  [/\bset(?:Timeout|Interval)\s*\(/g, (args) => (NUMBER.test(args[0]) ? 0 : 1)],
  [/\bAtomics\.wait\s*\(/g, () => 3],
];
// A `t.waitFor(` call: the `timeout:` in its own options is Node's wait bound, never named.
const WAIT_FOR = /\bwaitFor\s*\(/g;
const DEPTH = { '(': 1, '[': 1, '{': 1, ')': -1, ']': -1, '}': -1 };
const SOURCE_READ = /\breadFileSync\s*\((.*)/;
// A read names the source tree by a repo-root anchor or a repo-relative literal.
const SOURCE_ANCHOR = /__dirname|process\.cwd\(\)|\b[A-Z_]*(ROOT|KIT|REPO)[A-Z_]*\b|['"`][\w.-]+\/[\w./-]+['"`]|['"`][\w-]+\.(js|cjs|mjs|ts|md|json|sh|css|scss|html)['"`]/;
const NAMED = /\b(?:const|let|var)\s+(\w+)\s*=/;
const WEAK = [/\bexistsSync\s*\(/, /\bl?stat(Sync)?\s*\(.*\.mode\b|\b0o[0-7]{3,4}\b|\bX_OK\b|\baccessSync\s*\(/, /\b(assert(\.ok)?|expect)\s*\(\s*true\s*[,)]/];
// A regex check whose subject starts with `subject`: `assert.match(` or `expect(...).toMatch(`.
const regexCheck = (subject) => new RegExp(`\\bassert\\.match\\s*\\(\\s*${subject}|\\bexpect\\s*\\(\\s*${subject}.*\\)\\s*\\.toMatch\\s*\\(`);
const REGEX_CHECK = regexCheck('');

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
 * The file's lines with every quoted span removed: a `'...'`, `"..."` or
 * backtick span on one line, and every line inside a template literal left
 * open at a line's end, up to the text after its closing backtick. A template
 * keeps the code of its `${...}` expressions. A regex literal and a `//` or
 * one-line `/* *\/` comment are dropped too and open no span. A comment line
 * outside a template passes through whole and opens no span.
 * @param {string[]} lines the file's lines
 * @returns {string[]}
 */
export function quoteFree(lines) {
  let open = '';
  return lines.map((line) => {
    if (!open && COMMENT.test(line)) return line;
    const lexed = lexLine(line, open);
    const carried = open;
    // Only a template literal runs past its line here.
    open = lexed.open === '`' ? '`' : '';
    let out = '';
    let at = 0;
    for (const span of lexed.spans) {
      out += line.slice(at, span.start);
      const template = line[span.start] === '`' || (span.start === 0 && carried === '`');
      if (template) out += templateCode(line.slice(span.start, span.end));
      at = span.end;
    }
    return out + line.slice(at);
  });
}

/**
 * The `[start, end)` spans of a call's own arguments, from `from` (just past its
 * `(`) to its closing `)` or the line's end, split at each comma at the call's
 * own depth.
 * @param {string} line one line through `quoteFree`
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
 * The quote-free line with each `waitFor(` call's own options blanked: a
 * `{...}` argument after its first. A bound anywhere else on the line, a
 * nested call's options included, stays.
 * @param {string} line one line through `quoteFree`
 * @returns {string}
 */
function waitForOptionsBlanked(line) {
  let out = line;
  for (const m of line.matchAll(WAIT_FOR)) {
    for (const [start, end] of callArgs(line, m.index + m[0].length).slice(1)) {
      if (line.slice(start, end).trim().startsWith('{')) out = out.slice(0, start) + ' '.repeat(end - start) + out.slice(end);
    }
  }
  return out;
}

/**
 * Whether a wait call on the quote-free line passes its delay as a nonzero
 * number literal, read from the call's own arguments, never a nested call's.
 * @param {string} line one line through `quoteFree`
 * @returns {boolean}
 */
function callBound(line) {
  return WAIT_CALLS.some(([call, delayAt]) => [...line.matchAll(call)].some((m) => {
    const args = callArgs(line, m.index + m[0].length).map(([start, end]) => line.slice(start, end));
    const delay = args[delayAt(args)];
    return NUMBER.test(delay ?? '') && Number(delay.replace(/_/g, '')) > 0;
  }));
}

/**
 * The `[line, rule]` findings of the one-line rules: serial, never in a suite
 * the runner runs alone (serial-name.js's `SERIAL_NAME`), and mkTmp and deadline,
 * which read the quote-free lines (quoted text is a fixture's).
 * @param {string[]} lines the file's lines
 * @param {string[]} free the same lines through `quoteFree`
 * @param {string} rel the file, repo-relative
 * @returns {Array<[number, string]>}
 */
function lineFindings(lines, free, rel) {
  const found = [];
  const serial = SERIAL_NAME.test(rel);
  lines.forEach((line, i) => {
    if (COMMENT.test(line)) return;
    if (!SCRATCH.has(rel) && TMP_DIR.test(free[i])) found.push([i + 1, 'mkTmp']);
    if (!serial && (FIXED_PATH.test(line) || FIXED_PORT.test(line))) found.push([i + 1, 'serial']);
    const read = waitForOptionsBlanked(free[i]);
    const bound = (wait) => Number(read.match(wait)?.[1].replace(/_/g, '')) > 0;
    if (!DEADLINE_HOME.has(rel) && (WAITS.some(bound) || callBound(read))) found.push([i + 1, 'deadline']);
  });
  return found;
}

/**
 * The `[line, 'worth']` findings: a case whose every assertion is an
 * existence, mode or exec-bit check, `assert.ok(true)` or `expect(true)`,
 * named at its first.
 * A case ends at the next case, `describe` or hook (`before`, `after`,
 * `beforeEach`, `afterEach`) line; a hook's assertions count to no case.
 * A case inside quoted text is a fixture's, so this reads the quote-free lines.
 * @param {string[]} lines the file's lines through `quoteFree`
 * @returns {Array<[number, string]>}
 */
function worthFindings(lines) {
  const found = [];
  let asserts = null;
  const close = () => {
    if (asserts?.length && asserts.every(([, line]) => WEAK.some((weak) => weak.test(line)))) found.push([asserts[0][0], 'worth']);
    asserts = null;
  };
  lines.forEach((line, i) => {
    if (CASE_START.test(line) || GROUP_START.test(line) || HOOK_START.test(line)) close();
    if (CASE_START.test(line)) asserts = [];
    if (asserts && !COMMENT.test(line) && ASSERTION.test(line)) asserts.push([i + 1, line]);
  });
  close();
  return found;
}

/**
 * The `[line, 'source-regex']` findings: a `readFileSync` of a source path
 * whose text, by the name it is held under or inline, reaches `assert.match`
 * or `expect(...).toMatch`.
 * @param {string[]} lines the file's lines
 * @returns {Array<[number, string]>}
 */
function sourceRegexFindings(lines) {
  const found = [];
  lines.forEach((line, i) => {
    const read = line.match(SOURCE_READ);
    if (!read || COMMENT.test(line) || /(^|[^\w-])tests?\//.test(read[1]) || !SOURCE_ANCHOR.test(read[1])) return;
    if (REGEX_CHECK.test(line)) {
      found.push([i + 1, 'source-regex']);
      return;
    }
    const name = line.match(NAMED)?.[1];
    const matched = name && regexCheck(`${escaped(name)}\\b`);
    if (matched && lines.slice(i + 1).some((later) => matched.test(later))) found.push([i + 1, 'source-regex']);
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
  const lines = facts.text.split(/\r?\n/);
  const free = quoteFree(lines);
  const found = [...lineFindings(lines, free, rel), ...worthFindings(free), ...sourceRegexFindings(lines)];
  if (HELPER_DIR.test(rel) && isTestName(rel)) found.push([1, 'helper-test']);
  return found.sort((a, b) => a[0] - b[0]).map(([line, rule]) => `test-bar: ${rel}:${line} ${rule}`).join('\n');
}
