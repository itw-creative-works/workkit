// workflow/lib/limit.js: a cap on how many async jobs run at once, shared by
// every caller holding the same limiter, so many fan-outs in one process wait
// on one count; each job starts only when a place frees, in the order asked.
// Usage: const { limiter } = require('../lib/limit');

/**
 * A limiter of <width> places: `limited(start)` calls `start()` once fewer than
 * <width> of its jobs run, and settles as that job settles.
 * @param {number} width the most jobs running at once
 * @returns {function(function(): Promise<*>): Promise<*>}
 * @throws {TypeError} a width that is not a whole number above 0, which would start nothing or never cap
 */
const limiter = (width) => {
  if (!Number.isInteger(width) || width < 1) throw new TypeError(`limiter: width must be a whole number above 0, got ${String(width)}`);
  const waiting = [];
  let running = 0;
  const next = () => {
    if (running >= width || waiting.length === 0) return;
    running += 1;
    const { start, resolve, reject } = waiting.shift();
    Promise.resolve().then(start).then(resolve, reject).finally(() => {
      running -= 1;
      next();
    });
  };
  return (start) => new Promise((resolve, reject) => {
    waiting.push({ start, resolve, reject });
    next();
  });
};

module.exports = { limiter };
