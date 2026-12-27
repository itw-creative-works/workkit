// workflow/ship/progress.js: the ship's progress file, `.workkit/state/ship.json`:
// the run's inputs, each step done (its sha, version or true) and each hook's
// result, so a rerun with the same inputs resumes there and retries only a
// failed hook. The world wins over it: each stage asks the world before it reads a step.
// Usage: const { PROGRESS, loadProgress, record, fire, clearProgress } = require('./progress');

const fs = require('fs');
const path = require('path');
const { runHooks } = require('../lib/hooks');
const { readIfThere } = require('../lib/read');
const { writeWhole } = require('../lib/write');
const { isPlain, parseJson, STATE_DIR } = require('../../hooks/mods/settings.js');

const PROGRESS = `${STATE_DIR}/ship.json`;

/** The inputs two runs must share for the second to resume the first: all but the stage asked for. */
const sameShip = (a, b) => {
  const { stage: x, ...left } = a;
  const { stage: y, ...right } = b;
  return JSON.stringify(left) === JSON.stringify(right);
};

/**
 * The run's progress: the file's, when it records a ship with the same inputs
 * (sameShip), else a fresh one for these inputs, written at once.
 * @param {string} root - the repo root
 * @param {object} inputs - the run's inputs (ship.js's parse)
 * @returns {{file: string, inputs: object, steps: object, hooks: object, resumed: boolean}}
 * @throws {Error} a file that is there but cannot be read, named and left as it is
 */
const loadProgress = (root, inputs) => {
  const file = path.join(root, PROGRESS);
  const held = parseJson(readIfThere(file));
  const resumed = isPlain(held) && isPlain(held.inputs) && isPlain(held.steps) && isPlain(held.hooks) && sameShip(held.inputs, inputs);
  const progress = {
    file, inputs, steps: resumed ? held.steps : {}, hooks: resumed ? held.hooks : {}, resumed,
  };
  save(progress);
  return progress;
};

/** The progress written whole. */
const save = ({ file, inputs, steps, hooks }) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeWhole(file, `${JSON.stringify({ inputs, steps, hooks }, null, 2)}\n`);
};

/**
 * One step recorded done and written.
 * @param {object} progress - loadProgress' answer
 * @param {string} step - the step's name
 * @param {string|true} value - its sha or version, or true
 */
const record = (progress, step, value) => {
  progress.steps[step] = value;
  save(progress);
};

/**
 * One event's hooks run (runHooks) and their result recorded under `<event>@<key>`.
 * @param {object} progress - loadProgress' answer
 * @param {string} root - the repo root
 * @param {string} event - the event
 * @param {string} key - the sha or version the event is for
 * @param {string|null} [version] - the version the hooks see, WORKKIT_VERSION
 * @returns {number} 0 every hook passed, 1 one failed
 */
const fire = (progress, root, event, key, version = null) => {
  const code = runHooks(root, event, version);
  progress.hooks[`${event}@${key}`] = code === 0 ? 'done' : 'failed';
  save(progress);
  return code;
};

/**
 * Whether an event's hooks for <key> failed in an earlier run, so a rerun runs them again.
 * @param {object} progress - loadProgress' answer
 * @param {string} event - the event
 * @param {string} key - the sha or version
 * @returns {boolean}
 */
const failedBefore = (progress, event, key) => progress.hooks[`${event}@${key}`] === 'failed';

/**
 * Whether an event's hooks for <key> passed in this ship.
 * @param {object} progress - loadProgress' answer
 * @param {string} event - the event
 * @param {string} key - the sha or version
 * @returns {boolean}
 */
const doneBefore = (progress, event, key) => progress.hooks[`${event}@${key}`] === 'done';

/** The file removed, once the run ended at its stage. */
const clearProgress = (progress) => fs.rmSync(progress.file, { force: true });

module.exports = {
  PROGRESS, loadProgress, record, fire, failedBefore, doneBefore, clearProgress,
};
