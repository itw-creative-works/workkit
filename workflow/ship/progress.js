// workflow/ship/progress.js: the ship's progress file, `.workkit/state/ship.json`:
// the run's inputs, each step done (its sha, version or true) and each hook's
// result, so a rerun with the same inputs resumes there and retries only a
// failed hook. The world wins over it: each stage asks the world before it reads a step.
// Two parts outlive the run: `published`, read before the world since npm can take many minutes to show a
// version it took, and `left`, the after hooks an earlier ship failed at and that have not passed since.
// Usage: const { PROGRESS, loadProgress, record, fire, clearProgress } = require('./progress');

const fs = require('fs');
const path = require('path');
const { runHooks } = require('../lib/hooks');
const { readIfThere } = require('../lib/read');
const { writeWhole } = require('../lib/write');
const { isSemver } = require('./semver');
const { isPlain, parseJson, STATE_DIR } = require('../../hooks/mods/settings.js');

const PROGRESS = `${STATE_DIR}/ship.json`;

/** The inputs two runs must share for the second to resume the first: all but the stage asked for. */
const sameShip = (a, b) => {
  const { stage: x, ...left } = a;
  const { stage: y, ...right } = b;
  return JSON.stringify(left) === JSON.stringify(right);
};

/** A mark's name in `left`: itself with a version, else its event alone, since hooks that see no version cannot tell one commit from another. */
const leftName = (mark) => (isSemver(mark.split('@')[1]) ? mark : mark.split('@')[0]);

/** The marks of the after hooks that failed; a failed before hook left no write behind. */
const failedAfter = (hooks) => Object.keys(hooks).filter((mark) => mark.startsWith('after') && hooks[mark] === 'failed');

/** What a ship leaves the next one: the after hooks it was left itself, then those of its own that failed. */
const leftOf = ({ left, hooks }) => [...new Set([...left, ...failedAfter(hooks).map(leftName)])];

/**
 * The run's progress: the file's, when it records a ship with the same inputs
 * (sameShip), else a fresh one for these inputs, written at once. `published` and `left` are the file's whatever the
 * inputs, and a fresh one is left what failed in the file's own ship too (leftOf).
 * @param {string} root - the repo root
 * @param {object} inputs - the run's inputs (ship.js's parse)
 * @returns {{file: string, inputs: object, steps: object, hooks: object, published: Object<string, string>, left: string[], resumed: boolean}}
 * @throws {Error} a file that is there but cannot be read, named and left as it is
 */
const loadProgress = (root, inputs) => {
  const file = path.join(root, PROGRESS);
  const parsed = parseJson(readIfThere(file));
  const held = isPlain(parsed) ? parsed : {};
  const resumed = isPlain(held.inputs) && isPlain(held.steps) && isPlain(held.hooks) && sameShip(held.inputs, inputs);
  const left = Array.isArray(held.left) ? held.left : [];
  const progress = {
    file,
    inputs,
    steps: resumed ? held.steps : {},
    hooks: resumed ? held.hooks : {},
    published: isPlain(held.published) ? held.published : {},
    left: resumed || !isPlain(held.hooks) ? left : leftOf({ left, hooks: held.hooks }),
    resumed,
  };
  save(progress);
  return progress;
};

/** The progress written whole, a part it lacks left out. */
const save = ({
  file, inputs, steps, hooks, published, left,
}) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeWhole(file, `${JSON.stringify({
    inputs, steps, hooks, published, left,
  }, null, 2)}\n`);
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
 * One event's hooks recorded under `<event>@<key>`; a pass makes up for every earlier failure of the same name (leftName), and of the event with no version.
 * @param {object} progress - loadProgress' answer
 * @param {string} event - the event
 * @param {string} key - the sha or version the event is for
 * @param {number} code - 0 every hook passed, else one failed
 */
const recordHooks = (progress, event, key, code) => {
  const mark = `${event}@${key}`;
  if (code === 0) {
    const isOther = (other) => ![leftName(mark), event].includes(leftName(other));
    progress.left = progress.left.filter(isOther);
    progress.hooks = Object.fromEntries(Object.entries(progress.hooks).filter(([other, result]) => result === 'done' || isOther(other)));
  }
  progress.hooks[mark] = code === 0 ? 'done' : 'failed';
  save(progress);
};

/**
 * One event's hooks run (runHooks) and their result recorded (recordHooks).
 * @param {object} progress - loadProgress' answer
 * @param {string} root - the repo root
 * @param {string} event - the event
 * @param {string} key - the sha or version the event is for
 * @param {string|null} [version] - the version the hooks see, WORKKIT_VERSION
 * @returns {number} 0 every hook passed, 1 one failed
 */
const fire = (progress, root, event, key, version = null) => {
  const code = runHooks(root, event, version);
  recordHooks(progress, event, key, code);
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

/**
 * Whether an event's hooks for <key> are still among those an earlier ship failed at.
 * @param {object} progress - loadProgress' answer
 * @param {string} event - the event
 * @param {string} key - the sha or version
 * @returns {boolean}
 */
const stillLeft = (progress, event, key) => progress.left.includes(leftName(`${event}@${key}`));

/**
 * One package's publish recorded and written, over its version before.
 * @param {object} progress - loadProgress' answer
 * @param {{name: string, version: string}} pack
 */
const recordPublish = (progress, { name, version }) => {
  progress.published[name] = version;
  save(progress);
};

/**
 * Whether a ship here published this version of the package already.
 * @param {object} progress - loadProgress' answer
 * @param {{name: string, version: string}} pack
 * @returns {boolean}
 */
const publishedBefore = (progress, { name, version }) => progress.published[name] === version;

/** The run's record dropped, once it ended at its stage: `published` and what it leaves (leftOf) stay, and with both empty the file goes. */
const clearProgress = ({ file, published, ...run }) => {
  const left = leftOf(run);
  if (Object.keys(published).length === 0 && left.length === 0) fs.rmSync(file, { force: true });
  else save({ file, published, left });
};

module.exports = {
  PROGRESS, loadProgress, record, recordHooks, fire, failedBefore, doneBefore, stillLeft, recordPublish, publishedBefore, clearProgress,
};
