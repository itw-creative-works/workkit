// A program run at a real terminal through `expect`, for the cases that need one: the command logs' terminal road, the
// stdin line of `workkit issue`, a typed ship and its terminal's end, and a write's error at a terminal. Consumers:
// test/scripts/workkit-cli/command-logs.test.js, cloud-tests.test.js, test/scripts/issue-verbs.test.js, ship.test.js
// and test/hooks/twins.test.js.

const fs = require('fs');
const path = require('path');
const { mkTmp, start, SPAWN_TIMEOUT } = require('./harness');
const { SYSTEM_PATH, which, spawnSync } = require('./platform');

const EXPECT = which('expect', SYSTEM_PATH);

// The skip a terminal case states where no `expect` is installed; false where one is.
const NO_TERMINAL = !EXPECT && 'expect is not installed, so no command can be given a terminal here';

/** An `expect` script's path: it starts <script> with <args>, types each answer at its prompt, and ends with the program's code. */
const driverOf = (script, args, answers) => {
  const driver = path.join(mkTmp('terminal-exp-'), 'drive.exp');
  fs.writeFileSync(driver, [
    `set timeout ${SPAWN_TIMEOUT / 1000}`,
    `spawn {${process.execPath}} {${script}} ${args.join(' ')}`,
    'expect {',
    ...answers.map(([pattern, reply]) => `  -re {${pattern}} { send "${reply}\\r"; exp_continue }`),
    '  eof {}',
    '  timeout { exit 124 }',
    '}',
    'set result [wait]',
    'exit [lindex $result 3]',
  ].join('\n'));
  return driver;
};

/**
 * <script> started by this node with <args> at an `expect` terminal, each prompt
 * matching an answer's pattern answered with its reply and Enter.
 * @param {string} script - the program's path
 * @param {string[]} args - its arguments, each one word
 * @param {{cwd: string, env: object, answers?: Array<[string, string]>}} opts - `answers` as
 *   `[pattern, reply]`, the pattern a Tcl regex `expect -re` reads
 * @returns {object} spawnSync's result: its exit code, and on stdout all the terminal showed
 */
const atTerminal = (script, args, { cwd, env, answers = [] }) => spawnSync(EXPECT, [driverOf(script, args, answers)], {
  cwd, env, encoding: 'utf8', timeout: SPAWN_TIMEOUT,
});

/**
 * atTerminal's program started without waiting and asked nothing, for a case that acts while it runs.
 * @param {string} script - the program's path
 * @param {string[]} args - its arguments, each one word
 * @param {{cwd: string, env: object}} opts
 * @returns {object} the harness start handle of the `expect` around it, its status the program's
 */
const startAtTerminal = (script, args, { cwd, env }) => start(EXPECT, [driverOf(script, args, [])], { cwd, env });

module.exports = { atTerminal, startAtTerminal, NO_TERMINAL };
