// workflow/ship/deploy.js: the ship's deploy, a library of the ship program (ship.js):
// the root package.json's `deploy` script, else its `release` script, run with
// npm. It never asks: Claude Code's ask rule on `workkit ship deploy` does.
// Usage: const { deployScript, runDeploy } = require('./deploy');

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('../lib/run');
const { endOf } = require('../lib/say');

/**
 * The script the deploy runs: `deploy` when the root package.json has one,
 * else `release`; null for neither, or no package.json.
 * @param {string} root - the repo root
 * @returns {string|null}
 * @throws {SyntaxError} when package.json does not parse
 */
const deployScript = (root) => {
  const file = path.join(root, 'package.json');
  if (!fs.existsSync(file)) return null;
  const scripts = JSON.parse(fs.readFileSync(file, 'utf8'))?.scripts ?? {};
  if (scripts.deploy !== undefined) return 'deploy';
  if (scripts.release !== undefined) return 'release';
  return null;
};

/**
 * `npm run <name>` from the root, on the run's own streams.
 * @param {string} root - the repo root
 * @param {string} name - deployScript's answer
 * @param {function(string): void} say - the ship's line
 * @returns {number} 0, or 1 with why said
 */
const runDeploy = (root, name, say) => {
  const res = spawnSync('npm', ['run', name], { cwd: root, stdio: 'inherit' });
  if (res.status === 0) return 0;
  say(`npm run ${name} ${endOf(res)}`);
  return 1;
};

module.exports = { deployScript, runDeploy };
