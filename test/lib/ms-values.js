// The one table of values a millisecond variable is read by, pinned against both copies of
// the rule: the plugin's msOf (test/scripts/lib-bounded.test.js) and workkit-core's
// WORKKIT_SUITE_TIMEOUT (test/runner.test.js), so the two cannot drift unseen.

// Each value the rule takes, with the ms it reads as.
const ACCEPTED = [['1000', 1000], ['1_800_000', 1800000], ['2147483647', 2147483647]];

// Each value the rule refuses, with how the refusal line shows it.
const REFUSED = [
  ['10s', '10s'], ['1.5', '1.5'], ['0', '0'], ['010', '010'], ['0_10', '0_10'], ['1e6', '1e6'], ['-5', '-5'],
  ['1__0', '1__0'], ['_10', '_10'], ['2147483648', '2147483648'], ['abc', 'abc'], ['', "''"],
];

module.exports = { ACCEPTED, REFUSED };
