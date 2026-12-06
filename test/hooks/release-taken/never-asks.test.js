// Tests for safety:release-taken's logic: the commits it never asks about.
// The shared prologue (the verdict call, the texts) is ./helpers.js.

const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { judgeRelease } = require('./helpers');

const TAKEN_WORLD = { npmTaken: ['widget@1.2.3'], tags: ['v1.2.3'] };

// Silence, and neither provider asked, for the release commit's verdict over `subject`.
const neverAsks = async (subject) => {
  const { deny, text, calls } = await judgeRelease(subject, TAKEN_WORLD);
  assert.strictEqual(deny, null, `not this hook's business: ${subject}`);
  assert.strictEqual(text, '', `and nothing said: ${subject}`);
  assert.strictEqual(calls.npm.length, 0, `npm is never asked for ${subject}, got: ${calls.npm.join(' ')}`);
  assert.strictEqual(calls.github.length, 0, `gh is never asked for ${subject}, got: ${calls.github.join(' ')}`);
};

describe('release-taken: what it never asks about', () => {
  test('a commit that is not a release', async () => {
    await neverAsks('feat: x');
  });

  test('the release subject mentioned mid-message is not a subject', async () => {
    await neverAsks('docs(ship): explain how chore(release): 1.2.3 is judged');
  });
});
