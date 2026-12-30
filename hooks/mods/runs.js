/**
 * hooks/mods/runs.js: a program's run as the hooks judge one, the one home of
 * whether it started, a run read as the kit reads one (a cut stdout a failed
 * run), whether a read failed, how long a run nothing waits for has, and the
 * line naming a run: the engine's run, the commit gate's holds, the generated
 * check's failed read and the refusals and notes that name it.
 */

import { outputCut } from './text.js';

/** How long a run nothing waits for has where its caller names no limit, in ms: what `$.process.run` gives one. */
export const BESIDE_RUN_MS = 30000;

/**
 * A run the program never started for is a failure whatever status it carries.
 * @param {object} r a run's result
 * @returns {boolean}
 */
export const started = (r) => r.isStarted !== false;

/**
 * A run that threw, as the kit reads one: a program that could not start, or outlived its timeout, a failed run that
 * did not start, exit 1, its stderr the error's message. The engine's run (hooks/engine.js) answers it for a throw, and
 * the `$.workkit` noun hands it on (`runThrown`), so a caller's own run that threw takes the same shape.
 * @param {*} err the error, or its message
 * @returns {{exitCode: 1, stdout: '', stderr: string, isStarted: false}}
 */
export const thrownRun = (err) => ({
  exitCode: 1, stdout: '', stderr: String(err?.message ?? err), isStarted: false,
});

/**
 * A run as the kit reads one: as it came, but one whose stdout was cut, never read as the whole of it, which is a
 * failed run, exit 1, its stdout dropped and its stderr the line naming the cut (outputCut). A cut stderr leaves the
 * answer whole. The engine's run (hooks/engine.js) reads each run through it, and the `$.workkit` noun hands it on.
 * @param {string[]} argv the run's argv, its program first
 * @param {object} run the run's result
 * @returns {object}
 */
export const runRead = (argv, run) => (run.isStdoutTruncated
  ? { exitCode: 1, stdout: '', stderr: outputCut(argv[0]), isStarted: true }
  : run);

/**
 * Whether a read failed: it did not start, exited non-zero, or its output came back cut.
 * @param {object} r a run's result
 * @returns {boolean}
 */
export const failed = (r) => !started(r) || r.exitCode !== 0 || r.isStdoutTruncated === true;

/**
 * A run as a line names it: its argv, then its exit in words, its code or `did not start`.
 * @param {{argv: string[], run: object}} ran the argv and its run's result
 * @returns {string}
 */
export const runText = ({ argv, run }) => `${argv.join(' ')}: ${started(run) ? run.exitCode : 'did not start'}`;

/**
 * A run as a refusal or a hold names it: runText, then its stderr trimmed when it says anything.
 * @param {{argv: string[], run: object}} ran the argv and its run's result
 * @returns {string}
 */
export const runSaid = (ran) => {
  const err = String(ran.run.stderr ?? '').trim();
  return err ? `${runText(ran)}, ${err}` : runText(ran);
};
