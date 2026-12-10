// workflow/lib/cloud.js: whether this is a claude.ai/code cloud session, and
// whether it is a GitHub Actions run, for the engine.
// Usage: const { isCloud, inActions } = require('../lib/cloud');

/**
 * Whether the environment is a cloud session's (`CLAUDE_CODE_REMOTE` is `true`).
 * @param {object} [env] the environment to read, process.env by default
 * @returns {boolean}
 */
const isCloud = (env = process.env) => env.CLAUDE_CODE_REMOTE === 'true';

/**
 * Whether the environment is a GitHub Actions run's (`GITHUB_ACTIONS` is `true`).
 * @param {object} [env] the environment to read, process.env by default
 * @returns {boolean}
 */
const inActions = (env = process.env) => env.GITHUB_ACTIONS === 'true';

module.exports = { isCloud, inActions };
