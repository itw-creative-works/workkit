// Tests for standards.js: the kit's own log names at the top of .workkit/ are removed by the heal
// when .workkit is not the log folder, every other entry left; a repo whose logs.dir is .workkit
// keeps them. The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const {
  describe, test, WORKKIT_DIR: W, mkTmp,
} = require('../../lib/harness');
const { makeRepo, makeGhStub, runScript } = require('./helpers');

const LOGS = ['suite.log', 'ship-cut.log', 'test.log.123'];
const HAND_MADE = 'notes.md';

const topOf = (dir) => fs.readdirSync(path.join(dir, W)).sort();
const plant = (dir, names) => {
  for (const name of names) fs.writeFileSync(path.join(dir, W, name), 'x\n');
};
const linesOf = (text) => text.split('\n').filter(Boolean);

/**
 * A repo with <settings>, healed twice with one gh stub and one pair of homes, so every other step
 * has settled; `heal()` runs it again under the same machine and answers its output lines, and
 * `settled` holds the second run's, what a heal with nothing new to do prints.
 */
const settledRepo = (settings) => {
  const dir = makeRepo({ settings });
  const stub = makeGhStub();
  const scratch = mkTmp('wf-std-');
  const opts = { pathPrefix: stub.binDir, workflowHome: path.join(scratch, 'wh'), claudeHome: path.join(scratch, 'ch') };
  const heal = () => linesOf(runScript(dir, opts).output);
  heal();
  return { dir, heal, settled: heal() };
};

describe('standards.js: the kit\'s logs leave the top of .workkit/', () => {
  test('three old logs and a hand-made file: the logs are gone, the file stays, one line says so; a second heal removes and prints nothing more', () => {
    const repo = settledRepo('{ "enabled": true }\n');
    plant(repo.dir, [...LOGS, HAND_MADE]);
    const first = repo.heal();
    const left = topOf(repo.dir);
    assert.deepStrictEqual(LOGS.filter((name) => left.includes(name)), [], `the three logs are removed, left: ${left.join(', ')}`);
    assert.strictEqual(left.includes(HAND_MADE), true, `${HAND_MADE} stays, left: ${left.join(', ')}`);
    const added = first.filter((line) => !repo.settled.includes(line));
    assert.strictEqual(added.length, 1, `one line reports the removal, the heal added: ${JSON.stringify(added)}`);
    assert.strictEqual(first.length, repo.settled.length + 1, `and only that line, got: ${JSON.stringify(first)}`);
    const second = repo.heal();
    assert.deepStrictEqual(topOf(repo.dir), left, 'the second heal removes nothing');
    assert.deepStrictEqual(second, repo.settled, 'and prints what a heal with nothing to do prints');
  });

  test('a repo whose logs.dir is .workkit: the heal removes no log', () => {
    const repo = settledRepo('{ "enabled": true, "logs": { "dir": ".workkit" } }\n');
    plant(repo.dir, LOGS);
    repo.heal();
    const left = topOf(repo.dir);
    assert.deepStrictEqual(LOGS.filter((name) => !left.includes(name)), [], `every log stays, left: ${left.join(', ')}`);
  });
});
