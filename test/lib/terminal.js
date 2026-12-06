// A program run at a real terminal through `expect`, for the cases that need one:
// the command logs' terminal road, the ship cut's terminal step, and the stdin
// line of `workkit issue`. Consumers: test/scripts/workkit-cli/command-logs.test.js,
// command-log.test.js and test/scripts/issue-verbs.test.js.

const fs = require('fs');
const path = require('path');
const { mkTmp, SPAWN_DEADLINE } = require('./harness');
const { SYSTEM_PATH, which, spawnSync } = require('./platform');

const EXPECT = which('expect', SYSTEM_PATH);

// The skip a terminal case states where no `expect` is installed; false where one is.
const NO_TERMINAL = !EXPECT && 'expect is not installed, so no command can be given a terminal here';

/**
 * <script> started by this node with <args> at an `expect` terminal, each prompt
 * matching an answer's pattern answered with its reply and Enter.
 * @param {string} script - the program's path
 * @param {string[]} args - its arguments, each one word
 * @param {{cwd: string, env: object, answers?: Array<[string, string]>}} opts - `answers` as
 *   `[pattern, reply]`, the pattern a Tcl regex `expect -re` reads
 * @returns {object} spawnSync's result: its exit code, and on stdout all the terminal showed
 */
const atTerminal = (script, args, { cwd, env, answers = [] }) => {
  const driver = path.join(mkTmp('terminal-exp-'), 'drive.exp');
  fs.writeFileSync(driver, [
    `set timeout ${SPAWN_DEADLINE / 1000}`,
    `spawn {${process.execPath}} {${script}} ${args.join(' ')}`,
    'expect {',
    ...answers.map(([pattern, reply]) => `  -re {${pattern}} { send "${reply}\\r"; exp_continue }`),
    '  eof {}',
    '  timeout { exit 124 }',
    '}',
    'set result [wait]',
    'exit [lindex $result 3]',
  ].join('\n'));
  return spawnSync(EXPECT, [driver], {
    cwd, env, encoding: 'utf8', timeout: SPAWN_DEADLINE,
  });
};

module.exports = { atTerminal, NO_TERMINAL };
