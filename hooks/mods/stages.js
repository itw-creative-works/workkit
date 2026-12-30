/**
 * hooks/mods/stages.js: the ship's stage words and which `workkit` calls run its
 * stages program, a repo's deploy script, and the pipeline the next-step line walks (the ship's stages, then the
 * work), one home for both sides: the mods import it (the `$.workkit` noun's stagesCall, workflow:next's nextContext,
 * the command list in commands.js, the owner's words in acts.js), the engine `require()`s it (the ship,
 * workflow/ship/next.js, the route and the command log).
 */

import { andList, plural } from './text.js';

/** The command whose stages program `workkit <command> [<stage>]` runs. */
export const STAGES_COMMAND = 'ship';

/** The stages in the order the ship runs them; bare `workkit ship` goes through DEFAULT_STAGE. */
export const STAGES = ['commit', 'push', 'merge', 'release', 'publish', 'deploy'];

/**
 * The stage a `workkit ship` call naming none runs to: the last, so it runs every stage the repo has, and a repo with
 * no deploy script, which has no deploy stage, ends at publish (the ship program, commandActs).
 */
export const DEFAULT_STAGE = STAGES.at(-1);

/** deployName's answer for a root package.json that does not parse as JSON, so no deploy script can be told. */
export const UNPARSED = Symbol('the root package.json does not parse');

/**
 * The fact a root package.json that does not parse (UNPARSED) opens its line with; each caller adds its own consequence.
 * @param {string} root the repo root
 * @returns {string}
 */
export const unparsedRoot = (root) => `the root package.json of ${root} does not parse as JSON`;

/**
 * A repo's deploy script, by its root package.json's text: `deploy` where it has `scripts.deploy`, else `release` where
 * it has `scripts.release`, else null; UNPARSED for a text that is no JSON. The one rule the ship, npm's script shell,
 * the guard and the grant note ask.
 * @param {string|null} text the root package.json's text, null where there is none
 * @returns {'deploy'|'release'|null|symbol}
 */
export function deployName(text) {
  let pkg;
  try {
    pkg = JSON.parse(text);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    return UNPARSED;
  }
  const scripts = pkg?.scripts ?? {};
  if (scripts.deploy !== undefined) return 'deploy';
  if (scripts.release !== undefined) return 'release';
  return null;
}

/**
 * Whether the call <argv> runs the stages program: STAGES_COMMAND bare, with a
 * flag first or with a stage word (`ship`, `ship --version 1.2.0`, `ship push`);
 * `ship items` and `ship nope` do not.
 * @param {string[]} argv the command's arguments
 * @returns {boolean}
 */
export const stagesCall = ([word = '', sub]) => word === STAGES_COMMAND
  && (sub === undefined || sub.startsWith('-') || STAGES.includes(sub));

// The push's words: `new branch` for a branch origin lacks, none for nothing to push.
const pushWords = (ahead) => {
  if (ahead === null) return 'push (new branch)';
  return ahead > 0 ? `push (${ahead} commit${plural(ahead)})` : null;
};

// The plan's words: the high priority count only when there is one.
const planWords = ({ open, high }) => {
  const words = `plan a batch from ${open} open issue${plural(open)}`;
  return high > 0 ? `${words} (${high} high priority)` : words;
};

/**
 * The pipeline in its order: the ship's stages (merge rides push's pull-request
 * path, publish rides release), then the work, a step not in STAGES. Each `has`
 * says whether the repo has the stage at all, `pending` its words with its count, or null.
 * @type {Array<{step: string, has: function(object): boolean, pending: function(object): string|null}>}
 */
export const PIPELINE = [
  { step: 'commit', has: () => true, pending: (s) => (s.changed > 0 ? `commit (${s.changed} file${plural(s.changed)} changed)` : null) },
  { step: 'push', has: (s) => s.origin, pending: (s) => pushWords(s.ahead) },
  { step: 'release', has: (s) => s.version, pending: (s) => (s.unreleased > 0 ? `release (${s.unreleased} unreleased commit${plural(s.unreleased)})` : null) },
  // Nothing records a deploy, so it is never pending.
  { step: 'deploy', has: (s) => s.deploy, pending: () => null },
  // A waiting batch is not built until the owner's go on it.
  { step: 'build', has: () => true, pending: (s) => (s.batch ? `${s.batch.status === 'waiting' ? 'go on' : 'build'} batch ${s.batch.number} (${s.batch.name})` : null) },
  { step: 'plan', has: () => true, pending: (s) => (s.open > 0 ? planWords(s) : null) },
];

// Whether a pipeline step is work, past the ship.
const isWork = ({ step }) => !STAGES.includes(step);

/**
 * The next-step line: the first pending stage the repo has, then the later
 * ship stages it has, then the first pending work stage; a work stage that leads stands alone.
 * @param {{changed: number, origin: boolean, ahead: number|null, unreleased: number, version: boolean,
 *   deploy: boolean, batch: {number: number, name: string, status: string}|null, open: number, high: number}} state the
 *   paths the commit would take, whether an `origin` remote exists, the commits origin lacks (null for a branch it
 *   lacks), the work commits past the newest release commit, whether a version file carries one,
 *   whether a deploy script exists, the batch in hand and its status, the open issues no batch holds,
 *   and how many of those are labelled `priority:high`
 * @returns {string|null} `Next: <stage>, then <stages>, then <work>`, or null when nothing is pending
 */
export function nextLine(state) {
  const had = PIPELINE.filter((stage) => stage.has(state));
  const first = had.findIndex((stage) => stage.pending(state) !== null);
  if (first === -1) return null;
  const parts = [had[first].pending(state)];
  if (!isWork(had[first])) {
    const later = had.slice(first + 1).filter((stage) => !isWork(stage)).map((stage) => stage.step);
    if (later.length > 0) parts.push(later.join(', '));
    const work = had.filter(isWork).map((stage) => stage.pending(state)).find((words) => words !== null);
    if (work) parts.push(work);
  }
  return `Next: ${parts.join(', then ')}`;
}

// The pipeline's steps as a sentence names them, `or` before the last.
const stepsOr = () => andList(PIPELINE.map((stage) => stage.step), 'or');

/**
 * The ship stage a next-step line opens on, whose words start with its name (PIPELINE); null for a work step.
 * @param {string} line the program's line (nextLine)
 * @returns {string|null}
 */
export const stageOf = (line) => STAGES.find((stage) => line.startsWith(`Next: ${stage} `)) ?? null;

// How both of nextContext's entries end the rule never to copy the line.
const STOP_PRINTS = 'The stop prints the line itself, as the repo then stands, under your final reply.';

/**
 * The prompt's context entry for the next-step line, or null for no line: its step put to the owner as a decision, or,
 * where a yes of his covers it, run under that yes for the work he said it for. The yes of a commit or a push names no
 * work and no repo, so whether this is that work is the agent's to tell.
 * @param {string|null} line the program's line (nextLine)
 * @param {string|null} [kept] what a yes of his that covers the line's first step is to (`the commit`, `the ship`), null for none
 * @returns {string|null}
 */
export function nextContext(line, kept = null) {
  if (!line) return null;
  if (kept !== null) {
    return `workkit next: ${line}. His yes to ${kept} is kept. When this is the work he said it for, run it under that yes once that work, and any step he made it wait for, is done and no question of his holds it, unless its run goes already. Until it ran, ask him for none of this line's steps: a final reply before then says in one short line that his yes is kept. Once it ran, a next step that his yes does not cover is put to him as one decision, in the interview skill's question shape (§ How questions are asked). Work he did not say it for is put to him the same way, and starts on his word alone. Never copy this line as text. ${STOP_PRINTS}`;
  }
  return `workkit next: ${line}. It is a nudge: the owner's word decides each step, and a step the owner has not asked for is suggested, never started. Put the next step to the owner as one decision at the end of your final reply, in the interview skill's question shape (§ How questions are asked): each choice an owner word for a step this line names (commit, commit and push, push, ship, its work step), then waiting, never a ${stepsOr()} of your own, and never this line copied as text. A step he said yes to already, which the entry of what you asked him for lists, is no choice there: it runs under that yes once no question of his holds the work. Word the question so that a plain yes means choice a. The kit records the choices as asks, so his yes or his letter opens the step. ${STOP_PRINTS} A plan step proposes a batch from those open issues, inbox and specced alike, grouped by the work they share, and makes it on the owner's word. It starts from the priority:high ones and takes in every issue related to them, whatever its own priority; high ones that share nothing get a batch each, and with none high the normal ones lead, then the priority:low ones (docs/project-state.md § Queue semantics, the Batches bullet). A batch's issues are specced inside it; never a batch only to write Specs.`;
}
