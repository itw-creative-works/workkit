// Tests for workflow/lib/held.js: whileHeld (whole-write.js's), a file step tried again while
// Windows answers EPERM, EACCES or EBUSY, and every other answer at once; and removeHeld's
// guard, read again on each try. The platform comes in through its seam and the
// step is the case's own, so only removeHeld's case touches a file, in its scratch folder.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../lib/harness');
const { whileHeld, removeHeld } = require('../../workflow/lib/held');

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

  test('on Windows, an EBUSY, a hold from a program outside Node, is tried again until the step passes', () => {
    const { step, calls } = stepThrowing(['EBUSY', 'EBUSY', 'EBUSY']);
    assert.strictEqual(whileHeld(step, { platform: 'win32' }), 'done', 'the answer of the try that passed');
    assert.strictEqual(calls(), 4, 'three held tries, then the one that passed');
  });

  test('on Windows, an EACCES, which a rename meets on a file another process has open, is tried again until the step passes', () => {
    const { step, calls } = stepThrowing(['EACCES', 'EACCES', 'EACCES']);
    assert.strictEqual(whileHeld(step, { platform: 'win32' }), 'done', 'the answer of the try that passed');
    assert.strictEqual(calls(), 4, 'three held tries, then the one that passed');
  });

  test('on Windows, an EPERM the caller knows to be no hold is thrown at once: isHold is asked after each', () => {
    const { step, calls } = stepThrowing(['EPERM', 'EPERM', 'EPERM']);
    assert.throws(() => whileHeld(step, { platform: 'win32', isHold: () => calls() < 2 }), { code: 'EPERM' });
    assert.strictEqual(calls(), 2, 'the try after which isHold said no is the last');
  });

  test('on Windows, an EPERM on every try is the last try\'s, thrown after the hundredth', () => {
    const { step, calls } = stepThrowing(Array(150).fill('EPERM'));
    assert.throws(() => whileHeld(step, { platform: 'win32' }), { code: 'EPERM' });
    assert.strictEqual(calls(), 100, 'a hundred tries, no more');
  });

  test('on Windows, any other error is thrown at once, never tried again', () => {
    const { step, calls } = stepThrowing(['ENOENT']);
    assert.throws(() => whileHeld(step, { platform: 'win32' }), { code: 'ENOENT' });
    assert.strictEqual(calls(), 1, 'one try');
  });

  for (const code of ['EPERM', 'EACCES', 'EBUSY']) {
    test(`off Windows, an ${code} is thrown at once, never tried again`, () => {
      const { step, calls } = stepThrowing([code]);
      assert.throws(() => whileHeld(step, { platform: 'linux' }), { code });
      assert.strictEqual(calls(), 1, 'one try');
    });
  }
});

describe('lib/held: removeHeld', () => {
  test('on Windows, a guard whose first read is held is read again on the next try, and a guard then false keeps the file', () => {
    const file = path.join(mkTmp('lib-held-'), 'lock.start');
    fs.writeFileSync(file, 'B\n');
    const { step: when, calls } = stepThrowing(['EPERM']);
    removeHeld(file, { when: () => when() !== 'done', platform: 'win32' });
    assert.strictEqual(calls(), 2, 'the guard read on each try');
    assert.strictEqual(fs.readFileSync(file, 'utf8'), 'B\n', 'the file the guard turned down stays');
  });
});
