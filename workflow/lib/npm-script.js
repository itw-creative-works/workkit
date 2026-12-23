/**
 * workflow/lib/npm-script.js: what npm's script shell does with the script npm hands it, shared by its test run
 * (workflow/script-shell.js) and its deploy run (workflow/deploy-event.js): the script run with this process's streams
 * (sh), or in the stead of the shell's `exec sh` (plain), and what npm appended to the package's own script (addedTo).
 * Usage: const { sh, plain, addedTo, shUnstarted } = require('./lib/npm-script');
 */

const { spawn } = require('./run');
const { exitOf, startFailed, END_SIGNALS } = require('./detach');
const { sayAs } = require('./say');

const say = sayAs('script-shell');

/**
 * The line, less its `script-shell: `, of an sh that could not start.
 * @param {Error} err the start's error
 * @returns {string}
 */
const shUnstarted = (err) => `could not start sh: ${err.message}`;

/**
 * `sh <args>` with this process's streams, its code; `onStart` handed the child.
 * @param {string[]} args npm's `-c <script>`
 * @param {function(object): void} [onStart]
 * @returns {Promise<number>}
 */
const sh = (args, onStart = () => {}) => new Promise((resolve) => {
  const child = spawn('sh', args, { stdio: 'inherit', windowsHide: true });
  onStart(child);
  child.on('error', (err) => {
    say(shUnstarted(err));
    resolve(startFailed);
  });
  child.on('close', (code, signal) => resolve(exitOf(code, signal)));
});

/**
 * The script run plain, in the stead of the shell's `exec sh`: a HUP, INT or TERM to this process is passed on to it.
 * @param {string[]} args npm's `-c <script>`
 * @param {function(object): void} [onStart] handed the child
 * @returns {Promise<number>}
 */
const plain = (args, onStart = () => {}) => sh(args, (child) => {
  for (const signal of END_SIGNALS) process.on(signal, () => child.kill(signal));
  onStart(child);
});

/**
 * What npm appended to the package's own script (`npm_lifecycle_script`), the arguments of the call, each bare or quoted;
 * '' for none. So a script's own flag for another tool is no flag of the run.
 * @param {string} script the script text npm handed the shell
 * @param {string} [own] the package's own script
 * @returns {string}
 */
const addedTo = (script, own = process.env.npm_lifecycle_script || '') => (own !== '' && script.length > own.length && script.startsWith(own) ? script.slice(own.length) : '');

module.exports = {
  sh, plain, addedTo, shUnstarted,
};
