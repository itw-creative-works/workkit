/* eslint-disable no-console */
// `workkit tools`: every command the repo's suites name through `needs(...)`,
// one per line, sorted and unique, so a cloud setup can install them. It reads
// the suites the runner would run from the cwd; it never loads one.

import fs from 'node:fs';
import { findSuites, suiteName } from './lib/suites.js';
import { literalCalls } from './lib/door-calls.js';

// One argument, a quoted string with no escape.
const STRING_LITERAL = /'[^'"\\\n]+'|"[^'"\\\n]+"/;

/**
 * The tools every suite under `root` needs, sorted and unique.
 * @param {string} root - the repo folder the runner would read
 * @returns {{ tools: string[] } | { error: string }} the list, or the first
 *   call whose arguments are not string literals, as `<file>:<line>: ...`
 */
export const suiteTools = (root) => {
  const tools = new Set();
  for (const suite of findSuites(root)) {
    for (const { line, args } of literalCalls(fs.readFileSync(suite, 'utf8'), 'needs', STRING_LITERAL)) {
      if (args === null) return { error: `${suiteName(root, suite)}:${line}: needs() takes string literals only` };
      for (const arg of args) tools.add(arg.slice(1, -1));
    }
  }
  return { tools: [...tools].sort() };
};

/**
 * The verb: the list on stdout, exit 0; a non-literal call is one
 * `✖ tools:` line and exit 1; an argument is a usage error, exit 2.
 * @param {string[]} args - the verb's arguments, none expected
 */
export const main = (args) => {
  if (args.length > 0) {
    console.error(`✖ tools: takes no arguments, not ${args[0]}`);
    process.exitCode = 2;
    return;
  }
  const res = suiteTools(process.cwd());
  if ('error' in res) {
    console.error(`✖ tools: ${res.error}`);
    process.exitCode = 1;
    return;
  }
  for (const tool of res.tools) console.log(tool);
};
