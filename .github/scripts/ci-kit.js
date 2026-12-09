#!/usr/bin/env node
// .github/scripts/ci-kit.js: the one step of the kit's workkit-kit action. The kit the action was
// downloaded from, the action folder's (GITHUB_ACTION_PATH) third parent, copied to
// RUNNER_TEMP/workkit-kit, where every job's later steps start the kit's scripts.

const fs = require('fs');
const path = require('path');
const { sayAs } = require('../../workflow/lib/say');
const { isDir, isFile } = require('../../workflow/lib/lock');
const { KIT_FILE } = require('../../workflow/lib/repo');

const say = sayAs('ci-kit');

/**
 * The kit's root and the folder it is copied to, or a line saying why there is none.
 * @param {object} env - the step's environment
 * @returns {{root: string, dest: string}|{fault: string}}
 */
const placesOf = (env) => {
  const action = env.GITHUB_ACTION_PATH;
  if (!action || !isDir(action)) return { fault: 'GITHUB_ACTION_PATH names no folder' };
  const temp = env.RUNNER_TEMP;
  if (!temp || !isDir(temp)) return { fault: 'RUNNER_TEMP names no folder' };
  const root = path.resolve(action, '..', '..', '..');
  if (!isFile(path.join(root, KIT_FILE))) return { fault: `${root} holds no ${KIT_FILE}, so it is not the kit` };
  return { root, dest: path.join(temp, 'workkit-kit') };
};

const main = () => {
  const found = placesOf(process.env);
  if (found.fault) {
    say(found.fault);
    return 1;
  }
  fs.cpSync(found.root, found.dest, { recursive: true });
  return 0;
};

if (require.main === module) {
  process.exitCode = main();
}
