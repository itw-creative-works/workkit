/**
 * hooks/mods/stages.js: the ship's stage words and which `workkit` calls run its
 * stages program, the owner's words that cover each act, a repo's deploy script, and the pipeline the next-step line
 * walks (the ship's stages, then the work), one home for both sides: the mods import it (the `$.workkit`
 * noun's stagesCall, workflow:next's nextContext, the command list in commands.js), the engine `require()`s it
 * (the ship, workflow/ship/next.js, the route and the command log).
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

/** The grant an `agent:ok` commit opens in the repo (openShip in owner-pass.js): the owner's `ship` given in advance, but the deploy. */
export const AGENT_OK = 'agent:ok';

/** The line the owner's `ship` takes once he shuts the deploy (passText in owner-pass.js), and the act that asks for it: his ship, but the deploy. */
export const SHIP_NO_DEPLOY = 'ship:no-deploy';

/**
 * The words that cover each act, the one home the guard and the ship's preflight read (coveringWord in owner-pass.js):
 * a commit by `commit`, a push by `push`, a deploy by `deploy`, and every stage by the owner's `ship`; SHIP_NO_DEPLOY and
 * AGENT_OK cover every stage but the deploy, which only the owner's own word opens.
 */
export const COVERED_BY = {
  commit: ['commit', 'ship', SHIP_NO_DEPLOY, AGENT_OK],
  push: ['push', 'ship', SHIP_NO_DEPLOY, AGENT_OK],
  merge: ['ship', SHIP_NO_DEPLOY, AGENT_OK],
  release: ['ship', SHIP_NO_DEPLOY, AGENT_OK],
  publish: ['ship', SHIP_NO_DEPLOY, AGENT_OK],
  deploy: ['deploy', 'ship'],
};

/**
 * The acts git's own hooks judge, commit-msg a commit and pre-push a push. A grant note opens them by the git subcommand
 * of their name, and their `used` record lets one that did not land run again.
 */
export const GIT_ACTS = ['commit', 'push'];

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

// The script an npm event runs: its name less a `pre` or `post` (`predeploy` runs around `deploy`).
const lifecycleScript = (event) => String(event ?? '').replace(/^(?:pre|post)/, '');

/**
 * Whether the deploy judge rules on an npm event, by deployName's answer for the repo's root: an event of the root's
 * deploy script, its `pre` and `post` too, in any package; or any event where the root package.json does not parse
 * (UNPARSED), since then it cannot be told. Every other event runs plain.
 * @param {'deploy'|'release'|null|symbol} name deployName's answer
 * @param {string|undefined} event npm_lifecycle_event
 * @returns {boolean}
 */
export const isDeployEvent = (name, event) => name === UNPARSED || (name !== null && lifecycleScript(event) === name);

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
  { step: 'plan', has: () => true, pending: (s) => (s.open > 0 ? `plan a batch from ${s.open} open issue${plural(s.open)}` : null) },
];

// Whether a pipeline step is work, past the ship.
const isWork = ({ step }) => !STAGES.includes(step);

/**
 * The next-step line: the first pending stage the repo has, then the later
 * ship stages it has, then the first pending work stage; a work stage that leads stands alone.
 * @param {{changed: number, origin: boolean, ahead: number|null, unreleased: number, version: boolean,
 *   deploy: boolean, batch: {number: number, name: string, status: string}|null, open: number}} state the paths the
 *   commit would take, whether an `origin` remote exists, the commits origin lacks (null for a branch it
 *   lacks), the work commits past the newest release commit, whether a version file carries one,
 *   whether a deploy script exists, the batch in hand and its status, the open issues no batch holds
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
 * The prompt's context entry for the next-step line, or null for no line.
 * @param {string|null} line the program's line (nextLine)
 * @returns {string|null}
 */
export function nextContext(line) {
  if (!line) return null;
  return `workkit next: ${line}. It is a nudge: the owner's word decides each step, and a step the owner has not asked for is suggested, never started. Put the next step to the owner as one decision at the end of your final reply, in the interview skill's question shape (§ How questions are asked): each choice an owner word for a step this line names (commit, commit and push, push, ship, its work step), then waiting, never a ${stepsOr()} of your own, and never this line copied as text. Word the question so that a plain yes means choice a. The kit records the choices as asks, so his yes or his letter opens the step. The stop prints the line itself, as the repo then stands, under your final reply. A plan step proposes one batch from those open issues, inbox and specced alike, grouped by the work they share on the owner's word and specced inside it; never a batch only to write Specs.`;
}
