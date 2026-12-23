/**
 * hooks/mods/commit-gate/heal.js: the commit gate's heal-bookkeeping arm,
 * proving a file is exactly the heal's output: the workkit-checks.yml rewrite;
 * beside it the version-only compare the manifest classifier asks. The rewrite
 * is workflow/changelog/job.js's, reached through its program, so the gate never
 * accepts a change the heal would not make.
 */

import { CALLER } from '../generated.js';
import { runSaid, started } from '../runs.js';
import { LONG_RUN_MS } from '../suite.js';
import { versionOnly } from './checks.js';

/** A tool the gate needed failed (a heal arm's, a git read): neither yes nor no, so the commit is held by name. */
export class HealHeld extends Error {}

/**
 * A tool's failure as the hold: the check, then the run as runs.js names it.
 * The gatherer throws it too, for a git read of HEAD that fails.
 * @param {string} check the check that could not run
 * @param {{argv: string[], run: object}} ran the command as run and its result
 * @returns {HealHeld}
 */
export function held(check, ran) {
  return new HealHeld(`the ${check} check could not run (${runSaid(ran)}). Its answer is unknown, so the commit is held; fix what failed, then commit.`);
}

// A read whose answer the gate takes as text alone, which came back as none: its exit is known only as not 0.
const NO_ANSWER = { exitCode: 'non-zero' };

/**
 * A run the gate needed, as an answer or the hold: a numeric status up to
 * `max` is an answer; past it, never started, or ended by a signal (no code),
 * the hold naming the check and the command.
 * @param {string} check the check that asked
 * @param {number} max the highest status that answers
 * @param {string[]} argv the command as run
 * @param {Promise<object>|object} result the run's result
 * @returns {Promise<object>} the result
 */
export async function answered(check, max, argv, result) {
  const r = await result;
  if (started(r) && typeof r.exitCode === 'number' && r.exitCode <= max) return r;
  throw held(check, { argv, run: r });
}

/**
 * The heal arms over the commit's facts, the index being what it carries;
 * none writes a file, the rewrite hashed through `hashOf`.
 * @param {object} facts preCommitVerdict's facts (`run`, `show`, `jobRewrite`,
 *   `hashOf`)
 * @param {string} root the repo root
 * @returns {{versionBumpOnly: function, isBookkeeping: function}}
 */
export function healArms(facts, root) {
  const git = (argv, init = {}) => facts.run(['git', '-C', root, ...argv], { cwd: root, timeoutMs: LONG_RUN_MS, ...init });
  const tool = (check, argv, result) => answered(check, 0, argv, result);
  const gitAsk = (check, max, argv, init) => answered(check, max, ['git', '-C', root, ...argv], git(argv, init));

  async function blob(check, rev, file) {
    const text = await facts.show(rev, file);
    if (text === null) throw held(check, { argv: ['git', '-C', root, 'show', `${rev}:${file}`], run: NO_ANSWER });
    return text;
  }

  /**
   * Whether `file` differs from HEAD only in its version (versionOnly): a new
   * file, an empty one or JSON that does not parse is a no.
   * @param {string} file the repo-relative path
   * @returns {Promise<boolean>}
   */
  async function versionBumpOnly(file) {
    const check = 'version stamp';
    if ((await gitAsk(check, 1, ['rev-parse', '-q', '--verify', `HEAD:${file}`])).exitCode === 1) return false;
    const head = await blob(check, 'HEAD', file);
    if ((await gitAsk(check, 1, ['rev-parse', '-q', '--verify', `:${file}`])).exitCode === 1) return false;
    const copy = await blob(check, '', file);
    return copy !== '' && versionOnly(head, copy);
  }

  // workkit-checks.yml's blob is byte for byte the caller the heal writes,
  // whatever HEAD held, a first caller included.
  async function checksIsJobRewrite() {
    const check = `${CALLER.slice(CALLER.lastIndexOf('/') + 1)} rewrite`;
    const answer = await facts.jobRewrite();
    const rewrite = typeof answer === 'string' ? { exitCode: 0, stdout: answer, stderr: '' } : answer ?? { exitCode: 1, stdout: '', stderr: '' };
    await tool(check, ['job.js', 'rewrite'], rewrite);
    const want = await facts.hashOf(CALLER, rewrite.stdout);
    const staged = await gitAsk(check, 1, ['rev-parse', '-q', '--verify', `:${CALLER}`]);
    if (staged.exitCode === 1) return false;
    const have = staged.stdout.trim();
    if (!want) throw held(check, { argv: ['git', '-C', root, 'hash-object', `--path=${CALLER}`, '--stdin'], run: NO_ANSWER });
    return have !== '' && have === want;
  }

  /**
   * Whether every file is the heal's output: workkit-checks.yml, proved by
   * its arm.
   * @param {string[]} files the commit's paths
   * @returns {Promise<boolean>}
   */
  async function isBookkeeping(files) {
    for (const path of files) {
      if (path !== CALLER || !(await checksIsJobRewrite())) return false;
    }
    return true;
  }

  return { versionBumpOnly, isBookkeeping };
}
