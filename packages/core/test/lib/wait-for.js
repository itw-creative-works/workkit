// The door's fix of Node's `t.waitFor`: once a wait has settled, a look still
// in flight starts no other, so a timed-out wait never holds its suite's
// process open. The door does not re-export it.

// Whether this process's contexts are fixed: they all share the one prototype.
let fixed = false;

// Node's `waitFor`, its look answering in place of throwing once the wait has
// settled: Node sets a new poll timer on each throw, and clears none after the settle.
const settling = (nodeWaitFor) => function waitFor(look, ...rest) {
  if (typeof look !== 'function') return Reflect.apply(nodeWaitFor, this, [look, ...rest]);
  let settled = false;
  const guarded = async () => {
    try {
      return await look();
    } catch (error) {
      if (!settled) throw error;
      return undefined;
    }
  };
  // The promise `finally` makes, not Node's own: a wait nobody awaits must still reject unhandled.
  return Reflect.apply(nodeWaitFor, this, [guarded, ...rest]).finally(() => { settled = true; });
};

// Fixes the prototype <ctx> shares with every test context, once. A `before`
// or `after` inside a `describe` gets a suite context, which has no `waitFor`.
const fixWaits = (ctx) => {
  if (fixed) return;
  const shared = Object.getPrototypeOf(ctx);
  const own = Object.getOwnPropertyDescriptor(shared, 'waitFor');
  if (own === undefined) return;
  Object.defineProperty(shared, 'waitFor', { ...own, value: settling(own.value) });
  fixed = true;
};

/**
 * A case's or hook's function whose context's `waitFor` stops at its settle.
 * It keeps the function's name, which names a case given none, and its argument
 * count, since Node reads two arguments as the callback form.
 * @param {*} fn the function, anything else handed back as it is
 * @returns {*}
 */
export const withSettledWaits = (fn) => (typeof fn !== 'function' ? fn : Object.defineProperties(function handed(...args) {
  fixWaits(args[0]);
  return Reflect.apply(fn, this, args);
}, { name: { value: fn.name }, length: { value: fn.length } }));
