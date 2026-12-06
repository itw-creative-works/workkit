// Tests for workflow/lib/held.js: whileHeld, a file step tried again while
// Windows answers EPERM, and every other answer at once. The platform comes in
// through its seam and the step is the case's own, so no file is touched.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { whileHeld } = require('../../workflow/lib/held');

/** An error as Node's fs throws one, with its `code`. */
const fsError = (code) => Object.assign(new Error(`${code}: the step failed`), { code });

/** A step that throws `codes` in turn, then answers 'done'; `calls()` counts its tries. */
const stepThrowing = (codes) => {
  let calls = 0;
  const step = () => {
    calls += 1;
    if (calls <= codes.length) throw fsError(codes[calls - 1]);
    return 'done';
  };
  return { step, calls: () => calls };
};

describe('lib/held: whileHeld', () => {
  test('on Windows, an EPERM is tried again until the step passes, and its answer is the step\'s', () => {
    const { step, calls } = stepThrowing(['EPERM', 'EPERM', 'EPERM']);
    assert.strictEqual(whileHeld(step, { platform: 'win32' }), 'done', 'the answer of the try that passed');
    assert.strictEqual(calls(), 4, 'three held tries, then the one that passed');
  });

  test('on Windows, an EPERM on every try is the last try\'s, thrown after the tenth', () => {
    const { step, calls } = stepThrowing(Array(20).fill('EPERM'));
    assert.throws(() => whileHeld(step, { platform: 'win32' }), { code: 'EPERM' });
    assert.strictEqual(calls(), 10, 'ten tries, no more');
  });

  test('on Windows, any other error is thrown at once, never tried again', () => {
    const { step, calls } = stepThrowing(['ENOENT']);
    assert.throws(() => whileHeld(step, { platform: 'win32' }), { code: 'ENOENT' });
    assert.strictEqual(calls(), 1, 'one try');
  });

  test('off Windows, an EPERM is thrown at once, never tried again', () => {
    const { step, calls } = stepThrowing(['EPERM']);
    assert.throws(() => whileHeld(step, { platform: 'linux' }), { code: 'EPERM' });
    assert.strictEqual(calls(), 1, 'one try');
  });
});
