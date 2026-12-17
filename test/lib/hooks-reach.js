// The files outside hooks/ that hooks/ itself loads (test-bar.js's two imports and
// proof-guard.js's suite rule), and the package.json that makes them ES modules: what
// a partial copy of the kit holding hooks/ needs beside it. Consumers: the workkit-cli
// helpers' kit copies and the identity suites' scratch kit (test/lib/identity.js).

const fs = require('fs');
const path = require('path');

const KIT = path.join(__dirname, '..', '..');
const HOOKS_REACH = [
  'packages/core/package.json',
  'packages/core/test/lib/lexer.js',
  'packages/core/test/lib/serial-name.js',
  'packages/core/test/lib/suite-rule.js',
];

/**
 * Copy HOOKS_REACH into `kit`, a partial copy of the kit.
 * @param {string} kit - the copy's root
 */
const copyHooksReach = (kit) => {
  for (const rel of HOOKS_REACH) {
    fs.mkdirSync(path.dirname(path.join(kit, rel)), { recursive: true });
    fs.copyFileSync(path.join(KIT, rel), path.join(kit, rel));
  }
};

module.exports = { copyHooksReach };
