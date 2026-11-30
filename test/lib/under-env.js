// The one home for "run this with these keys laid on this process's env": a
// case that calls a job's function in process, under a world's env, gets it here,
// and a case that moves keys itself puts them back through savedEnv.

/**
 * Each of `keys`' value on this process's env now, kept for the answer.
 * @param {string[]} keys
 * @returns {Function} puts every key back as it was, deleting one that was unset
 */
const savedEnv = (keys) => {
  const saved = keys.map((key) => [key, process.env[key]]);
  return () => {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
};

/**
 * `fn` awaited with `over` laid on this process's env, every key put back after.
 * @param {object} over - the keys to lay on, each a string
 * @param {Function} fn - sync or async
 * @returns {Promise<*>} what `fn` returned or resolved with
 */
const underEnv = async (over, fn) => {
  const restore = savedEnv(Object.keys(over));
  Object.assign(process.env, over);
  try {
    return await fn();
  } finally {
    restore();
  }
};

module.exports = { savedEnv, underEnv };
