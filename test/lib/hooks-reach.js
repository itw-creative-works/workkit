// The files hooks/ and workflow/ load outside themselves (test-bar.js's two imports,
// proof-guard.js's suite rule and the issue format's definition, each with the package.json
// that makes it an ES module): what a partial copy of the kit needs beside them. Consumers:
// the workkit-cli and workflow-standards helpers' kit copies, the home helpers' (the
// definition alone), the identity suites' scratch kit (test/lib/identity.js), the plugin-cache
// copy (plugin-copy.js), settings-kit.js's (the definition alone), and those of the suites
// script-shell, attach-floor and githooks.

const fs = require('fs');
const path = require('path');

const KIT = path.join(__dirname, '..', '..');
// The issue format's one definition, from the kit root with `/`.
const ISSUE_FORMAT = 'tower/app/targets/web/src/assets/js/libs/tower/github/issue-format.js';
// It and its package.json, which hooks/mods/text.js loads, so nearly every file of the kit does.
const FORMAT_FILES = [ISSUE_FORMAT, path.posix.join(path.posix.dirname(ISSUE_FORMAT), 'package.json')];
const HOOKS_REACH = [
  'packages/core/package.json',
  'packages/core/test/lib/lexer.js',
  'packages/core/test/lib/serial-name.js',
  'packages/core/test/lib/suite-rule.js',
  ...FORMAT_FILES,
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

module.exports = { copyHooksReach, ISSUE_FORMAT, FORMAT_FILES };
