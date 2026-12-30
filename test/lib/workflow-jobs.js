// A workflow file as its jobs and their steps, read over workflow-yaml.js's indent walk, and the legs a job's matrix makes.
// Consumers: test/lib/ci-run.js, test/scripts/ci-workflow.test.js and test/scripts/ci-workflow-parts.test.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  indentOf, isContent, block, inlineValue, listValue, listItems, unquote,
} = require('./workflow-yaml');
const { valueIn } = require('./workflow-expr');

const linesOf = (file) => fs.readFileSync(file, 'utf8').split(/\r?\n/);

/** The indent of a block's children, its first content line's; -1 for a block with none. */
const childIndent = (keyBlock) => {
  const first = keyBlock.slice(1).find(isContent);
  return first ? indentOf(first) : -1;
};

/** The names of a block's own keys, in order. */
const keysOf = (keyBlock) => {
  const at = childIndent(keyBlock);
  return keyBlock.slice(1).filter((line) => isContent(line) && indentOf(line) === at).map((line) => unquote(line.trim().replace(/:.*$/, '')));
};

/** `needs:` as a list, whether written as one name or as a list. */
const needsOf = (keyBlock) => {
  const one = inlineValue(keyBlock);
  return one && !one.startsWith('[') ? [one] : listValue(keyBlock);
};

/** A reader of the `jobs.<name>` blocks in `file`, each asserted present. */
const jobIn = (file) => {
  const jobs = block(linesOf(file), 'jobs', 0);
  assert.ok(jobs, `${path.basename(file)} has a top-level \`jobs:\``);
  return (name) => {
    const job = block(jobs, name, childIndent(jobs));
    assert.ok(job, `jobs.${name} exists`);
    return job;
  };
};

/** A reader of `jobs.<name>.<key>` blocks in `file`, each asserted present. */
const jobKey = (file) => {
  const read = jobIn(file);
  return (name, k) => {
    const job = read(name);
    const found = block(job, k, childIndent(job));
    assert.ok(found, `jobs.${name} carries \`${k}\``);
    return found;
  };
};

/** The value of `k` at `indent` in `lines`, null when absent; a `|` or `>` body as its trimmed lines. */
const valueOf = (lines, k, indent) => {
  const found = block(lines, k, indent);
  if (!found) return null;
  const inline = inlineValue(found);
  return /^[|>]/.test(inline) ? found.slice(1).filter(isContent).map((l) => l.trim()).join('\n') : unquote(inline);
};

/** The value of `jobs.<name>.<k>` in `file`, as written, null when the job has none. */
const jobValue = (file, name, k) => {
  const job = jobIn(file)(name);
  return valueOf(job, k, childIndent(job));
};

/** The scalars of the map under `key` in a step's lines, as written; empty for none. */
const mapIn = (item, key) => {
  const found = block(item, key, indentOf(item[0]));
  return found ? Object.fromEntries(keysOf(found).map((k) => [k, valueOf(found, k, childIndent(found))])) : {};
};

const STEP_KEYS = ['name', 'id', 'if', 'run', 'uses', 'shell', 'timeout-minutes', 'continue-on-error'];

/** A job's steps parsed from its `steps:` block: each its own keys, null when absent, and its `with` and `env` as maps, every value as written. */
const parseSteps = (stepsBlock) => listItems(stepsBlock).map((item) => ({
  ...Object.fromEntries(STEP_KEYS.map((k) => [k, valueOf(item, k, indentOf(item[0]))])),
  with: mapIn(item, 'with'),
  env: mapIn(item, 'env'),
}));

/** The value of `<key>.<child>` under `jobs.<job>` of `file`, as written. */
const nestedValue = (file, job, key, child) => {
  const parent = jobKey(file)(job, key);
  const found = block(parent, child, childIndent(parent));
  assert.ok(found, `jobs.${job}.${key} carries \`${child}\``);
  return inlineValue(found);
};

/** The top-level jobs of a workflow's lines, by name, in file order. */
const jobNames = (lines) => {
  const jobs = block(lines, 'jobs', 0);
  assert.ok(jobs, 'a top-level `jobs:`');
  return keysOf(jobs);
};

/** Every job of `file` that has steps, as `{ job, steps }`. */
const stepJobs = (file) => {
  const jobs = block(linesOf(file), 'jobs', 0);
  return keysOf(jobs).flatMap((job) => {
    const jobBlock = block(jobs, job, childIndent(jobs));
    const stepsBlock = block(jobBlock, 'steps', childIndent(jobBlock));
    return stepsBlock ? [{ job, steps: parseSteps(stepsBlock) }] : [];
  });
};

/** Each kit script a step's run starts, as `{ script, file, starter, arg }`: its file name under .github/scripts/, its path as written, the word before it and the word after it (null when none). */
const kitCalls = (step) => (step.run || '').split('\n').flatMap((line) => {
  const words = line.trim().split(/\s+/).map(unquote);
  return words.flatMap((word, at) => {
    const m = word.match(/(?:^|\/)\.github\/scripts\/([^/]+)$/);
    return m ? [{ script: m[1], file: word, starter: words[at - 1] || null, arg: words[at + 1] || null }] : [];
  });
});

/** The legs the matrix of `jobs.<job>` makes under `contexts`, each its `matrix` context: a list under one key, or its `include` alone. */
const matrixOf = (file, job, contexts) => {
  const strategy = jobKey(file)(job, 'strategy');
  const matrix = block(strategy, 'matrix', childIndent(strategy));
  assert.ok(matrix, `jobs.${job}.strategy carries matrix:, got: ${strategy.join('\n')}`);
  const whole = inlineValue(matrix);
  const axes = Object.entries(whole ? valueIn(whole, contexts) : Object.fromEntries(keysOf(matrix).map((k) => [k, valueIn(valueOf(matrix, k, childIndent(matrix)), contexts)])));
  assert.strictEqual(axes.length, 1, `jobs.${job}'s matrix is one list, got: ${matrix.join('\n')}`);
  const [[axis, values]] = axes;
  return axis === 'include' ? values : values.map((value) => ({ [axis]: value }));
};

module.exports = {
  childIndent, keysOf, needsOf, jobKey, jobValue, valueOf, parseSteps, nestedValue, jobNames, stepJobs, kitCalls, matrixOf,
};
