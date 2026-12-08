// workflow/lib/verb.js: the one opening the ship's `commit`, `push`, `protect` and `close` and the
// `workkit issue` verbs share, CJS: the voice, the call read by the verb's plan (else its usage
// line), stdin read whole when the plan reads it, the caller's repo root and its opt-in, then the
// plan's own step.
// Usage: const { verbMain } = require('../lib/verb');

const { repoRoot } = require('./git');
const { participatingRoot } = require('./settings');
const { sayAs } = require('./say');
const { stdinText } = require('./stdin');

/**
 * A verb's main, in the order every verb keeps: the arguments, stdin, the
 * caller's repo and its opt-in, then the step.
 * @param {{who: string, usage: string, undone: string, plan: function(string[]): ({reads?: string, step: function}|null)}} spec
 *   `who` the voice (`ship-commit`); `undone` what a refused call left undone; `plan(argv)` null for a call
 *   the verb does not take, else `{ reads, step(root, text, say) }`: `reads` what stdin holds (absent, none
 *   read), `step` the verb's own work, its answer the exit code or a promise of one
 * @returns {function(string[]): (number|Promise<number>)} 2 for the usage or a blank stdin, 1 outside an
 *   opted-in repo, else the step's answer
 */
const verbMain = ({
  who, usage, undone, plan,
}) => (argv) => {
  const say = sayAs(who);
  const call = plan(argv);
  if (call === null) {
    say(usage);
    return 2;
  }
  // A terminal, or a stdin holding nothing but blanks, carries nothing to act on.
  const text = call.reads ? stdinText() : undefined;
  if (call.reads && (text === undefined || text.trim() === '')) {
    say(`${call.reads} goes on stdin, as a quoted here-doc; ${undone}`);
    return 2;
  }
  const root = participatingRoot(repoRoot(process.cwd()), undone, say);
  if (root === null) return 1;
  return call.step(root, text, say);
};

module.exports = { verbMain };
