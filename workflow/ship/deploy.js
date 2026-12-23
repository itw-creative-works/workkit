// workflow/ship/deploy.js: the ship's deploy, a library of the ship program (ship.js):
// the root package.json's deploy script (deployName), run with npm as the ship's own
// deploy run (WORKKIT_DEPLOY its id, shipRun), whose commits and pushes the deploy grant covers.
// Usage: const { deployScript, runDeploy, shipRun } = require('./deploy');

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('../lib/run');
const { runId, procStart, startUnread } = require('../lib/run-id');
const { endOf } = require('../lib/say');
const { deployName } = require('../../hooks/mods/stages.js');

/**
 * The script the deploy runs (deployName): `deploy` when the root package.json
 * has one, else `release`; null for neither, or no package.json; UNPARSED
 * (hooks/mods/stages.js) when it does not parse.
 * @param {string} root - the repo root
 * @returns {string|null|symbol}
 */
const deployScript = (root) => {
  const file = path.join(root, 'package.json');
  if (!fs.existsSync(file)) return null;
  return deployName(fs.readFileSync(file, 'utf8'));
};

// The ship's own process's start, read once: undefined until read, null where it could not be.
let shipStart;
const shipStartOf = () => {
  if (shipStart === undefined) shipStart = procStart(process.pid, spawnSync);
  return shipStart;
};

/**
 * The ship's own deploy run's id: runId of its own process, read once, so every edit of one ship names one run.
 * @returns {string}
 */
const shipRun = () => runId(process.pid, shipStartOf());

/**
 * `npm run <name>` from the root, on the run's own streams, marked the ship's deploy run (shipRun) whatever the script's
 * name, so every event of it belongs to the ship's run; a start that could not be read is said first.
 * @param {string} root - the repo root
 * @param {string} name - deployScript's answer
 * @param {function(string): void} say - the ship's line
 * @returns {number} 0, or 1 with why said
 */
const runDeploy = (root, name, say) => {
  if (shipStartOf() === null) say(startUnread(process.pid));
  const res = spawnSync('npm', ['run', name], { cwd: root, stdio: 'inherit', env: { ...process.env, WORKKIT_DEPLOY: shipRun() } });
  if (res.status === 0) return 0;
  say(`npm run ${name} ${endOf(res)}`);
  return 1;
};

module.exports = {
  deployScript, runDeploy, shipRun,
};
