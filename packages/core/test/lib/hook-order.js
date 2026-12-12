// The door's hooks, Node's own with a `t.waitFor` that stops at its settle
// (wait-for.js). An `after` runs only once every `before` Node has started has
// settled, so a file whose cases a filter left out never runs its top-level
// `after` beside a `before` still in flight.

import {
  before as nodeBefore, after as nodeAfter, beforeEach as nodeBeforeEach, afterEach as nodeAfterEach,
} from 'node:test';
import { withSettledWaits } from './wait-for.js';

// Each started `before` not yet settled, passed or failed.
const inFlight = new Set();

// Holds `pending` in flight until it settles or Node ends its hook on its own:
// the `timeout` passed or the `signal` aborted. The timer is cleared at the
// settle, so it holds the process at most as long as Node's own hook would.
const track = (pending, options) => {
  let timer;
  const ended = new Promise((resolve) => {
    if (Number.isFinite(options?.timeout)) timer = setTimeout(resolve, options.timeout);
    if (options?.signal?.aborted) resolve();
    options?.signal?.addEventListener('abort', resolve, { once: true });
  });
  const drop = () => {
    clearTimeout(timer);
    inFlight.delete(settled);
  };
  // Both arms, not `finally`: a failed `before` must not fail the `after` that waits on it.
  const settled = Promise.race([pending, ended]).then(drop, drop);
  inFlight.add(settled);
};

// Runs `run` once no started `before` is in flight: at once when none is, else
// after each one settles, a `before` started meanwhile included.
const whenSettled = (run) => (inFlight.size === 0 ? run() : Promise.all(inFlight).then(() => whenSettled(run)));

/**
 * Node's `before`, its function tracked as in flight from the moment Node
 * calls it until it settles. Node reads a two-argument hook as its callback
 * form, so each wrap keeps that arity.
 * @param {Function} fn the hook, promise or callback form
 * @param {object} [options] Node's hook options
 */
export const before = (fn, options) => nodeBefore(withSettledWaits(typeof fn !== 'function' ? fn : fn.length === 2
  ? function before(ctx, done) {
    const { promise, resolve } = Promise.withResolvers();
    track(promise, options);
    try {
      return Reflect.apply(fn, this, [ctx, (...args) => { resolve(); return done(...args); }]);
    } catch (error) {
      resolve();
      throw error;
    }
  }
  : function before(...args) {
    const result = Reflect.apply(fn, this, args);
    if (typeof result?.then === 'function') track(Promise.resolve(result), options);
    return result;
  }), options);

/**
 * Node's `after`, its function run once no started `before` is in flight.
 * @param {Function} fn the hook, promise or callback form
 * @param {object} [options] Node's hook options
 */
export const after = (fn, options) => nodeAfter(withSettledWaits(typeof fn !== 'function' ? fn : fn.length === 2
  ? function after(ctx, done) {
    const run = () => Reflect.apply(fn, this, [ctx, done]);
    if (inFlight.size === 0) return run();
    whenSettled(run).catch(done);
    return undefined;
  }
  : function after(...args) {
    return whenSettled(() => Reflect.apply(fn, this, args));
  }), options);

/**
 * Node's `beforeEach` and `afterEach`.
 * @param {Function} fn the hook, promise or callback form
 * @param {object} [options] Node's hook options
 */
export const beforeEach = (fn, options) => nodeBeforeEach(withSettledWaits(fn), options);
export const afterEach = (fn, options) => nodeAfterEach(withSettledWaits(fn), options);
