/**
 * What Node's own JSON parser says of a text it refuses: the words a line about a broken settings file carries.
 * Consumers: test/hooks/settings.test.js, test/hooks/proof-guard/qa-settings.test.js and test/scripts/identity/token.test.js.
 */

/**
 * The parser's message for <text>.
 * @param {string} text a text that is no JSON
 * @returns {string}
 * @throws {Error} a text that parses, so a case never compares with nothing
 */
const parserSays = (text) => {
  try {
    JSON.parse(text);
  } catch (err) {
    return err.message;
  }
  throw new Error(`parserSays: ${JSON.stringify(text)} parses`);
};

module.exports = { parserSays };
