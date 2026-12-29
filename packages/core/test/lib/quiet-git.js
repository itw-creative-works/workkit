// A git that a suite starts is told by git's own variables to start no clean-up of
// its own (`git maintenance`) beside a commit, a merge or a fetch: a test's repo is
// gone seconds later. Loaded for its effect by the door (harness.js) and by the
// runner's preload in each suite process (node-test.js), never by the runner itself.

/** The setting in the three variables git reads, for a world a suite builds from nothing. */
export const QUIET_GIT = {
  GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'maintenance.auto', GIT_CONFIG_VALUE_0: 'false',
};

const KEY = QUIET_GIT.GIT_CONFIG_KEY_0;

// It goes behind the settings the caller gave the same way. One of them naming the key
// stands, so a second load, or a suite started from a suite, adds nothing.
const given = Number(process.env.GIT_CONFIG_COUNT ?? 0);
if (!Array.from({ length: given }, (_, i) => process.env[`GIT_CONFIG_KEY_${i}`]).includes(KEY)) {
  process.env[`GIT_CONFIG_KEY_${given}`] = KEY;
  process.env[`GIT_CONFIG_VALUE_${given}`] = QUIET_GIT.GIT_CONFIG_VALUE_0;
  process.env.GIT_CONFIG_COUNT = String(given + 1);
}
