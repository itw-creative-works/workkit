// workflow/ship/deploy.js: the ship's deploy, a library of the ship program (ship.js):
// the root package.json's deploy script (deployName), run with npm in the ship's own
// run (ownRun, handed on in WORKKIT_RUN), whose commits and pushes the deploy grant covers.
// Usage: const { deployScript, takeDeploy, returnDeploy, runDeploy } = require('./deploy');

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('../lib/run');
const {
  ownRun, standingRuns, startUnread, withRun,
} = require('../lib/run-id');
const { endOf } = require('../lib/say');
const { sessionFacts } = require('../lib/session-pass');
const { endRun, takeFor } = require('../../hooks/mods/owner-pass.js');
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

/**
 * The deploy's grant taken for the ship's own run (ownRun), which gives it back where the script fails (returnDeploy). The
 * preflight has judged it by now, so a pass that cannot be written is one line, never a stop.
 * @param {string} root - the repo root
 * @param {function(string): void} say - the ship's line
 */
const takeDeploy = async (root, say) => {
  const took = await takeFor(sessionFacts(root), [{
    act: 'deploy', call: 'deploy', root, run: ownRun(spawnSync), runs: standingRuns(process.env, spawnSync), isOpen: true,
  }]);
  if (took?.context) say(took.context);
};

/** What takeDeploy took given back, a pass that cannot be written one line. */
const returnDeploy = async (root, say) => (await endRun(sessionFacts(root), ownRun(spawnSync))).forEach((line) => say(line));

/**
 * `npm run <name>` from the root, on the run's own streams, inside the ship's own run (ownRun) whatever the script's
 * name, so every event of it belongs to the ship's run; a start that could not be read is said first.
 * @param {string} root - the repo root
 * @param {string} name - deployScript's answer
 * @param {function(string): void} say - the ship's line
 * @returns {number} 0, or 1 with why said
 */
const runDeploy = (root, name, say) => {
  const run = ownRun(spawnSync);
  if (run === String(process.pid)) say(startUnread(process.pid));
  const res = spawnSync('npm', ['run', name], { cwd: root, stdio: 'inherit', env: { ...process.env, WORKKIT_RUN: withRun(process.env, run) } });
  if (res.status === 0) return 0;
  say(`npm run ${name} ${endOf(res)}`);
  return 1;
};

module.exports = {
  deployScript, takeDeploy, returnDeploy, runDeploy,
};
