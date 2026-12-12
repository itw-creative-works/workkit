// The one check of a door call's options object, for `run`, `start`,
// `toolCase` and `appCases`: a key off the list throws, so a misspelt or renamed
// one never falls back to a default in silence. The door does not re-export it.

/**
 * Throws `<who>() takes <a, b and c>, not <key>` (one key: `takes <a>`) for the first key of <opts> off <takes>.
 * @param {string} who the call's name
 * @param {object} opts the options handed in
 * @param {string[]} takes the keys it takes, in the order the line names them
 * @returns {void}
 */
export const checkOptions = (who, opts, takes) => {
  const other = Object.keys(opts).find((key) => !takes.includes(key));
  if (other === undefined) return;
  const list = takes.length === 1 ? takes[0] : `${takes.slice(0, -1).join(', ')} and ${takes.at(-1)}`;
  throw new Error(`${who}() takes ${list}, not ${other}`);
};
