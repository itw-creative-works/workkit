#!/usr/bin/env node
// workflow/changelog/job.js: a repo's workkit-checks.yml as the heal writes it,
// the kit's caller. Required by the standards heal; run by safety:commit-gate,
// so the gate never accepts a change the heal would not make.
// Usage: node job.js rewrite [template]

const fs = require('fs');
const path = require('path');
const { githubRepo } = require('../lib/git');
const { nativePath } = require('../lib/platform');
const { isKitCheckout } = require('../lib/repo');
const { sayAs } = require('../lib/say');
const { ownCaller } = require('../ship/caller');
const { chomp } = require('../../hooks/mods/text.js');

// The workkit-checks.yml template in the engine folder, the one home of the caller's text.
const TEMPLATE = path.join(__dirname, '..', 'templates', 'github-workflows', 'workkit-checks.yml');

const say = sayAs('changelog-job');

/**
 * workkit-checks.yml as the heal writes it, whatever the file held: the template with
 * the repo's default branch for its __DEFAULT_BRANCH__ placeholder,
 * in the kit's own checkout (isKitCheckout) its form calling the kit's workflows by path (ownCaller).
 * @param {string} template - the template's path
 * @param {string} root - the repo it is written for
 * @param {function(): (string|null)} branchOf - that repo's default branch, asked only once the template reads
 * @returns {{status: number, text?: string}} 0 with the text, 1 an unread template, 2 no branch
 */
const checksRewrite = (template, root, branchOf) => {
  let text;
  try {
    text = fs.readFileSync(template, 'utf8');
  } catch {
    return { status: 1 };
  }
  const branch = branchOf();
  if (!branch) return { status: 2 };
  const caller = `${chomp(text).split('__DEFAULT_BRANCH__').join(branch)}\n`;
  return { status: 0, text: isKitCheckout(root) ? ownCaller(caller) : caller };
};

// The program's one mode; it returns its exit code.
const usage = () => {
  say('usage: rewrite [template]');
  return 64;
};

const rewriteMode = (template) => {
  const res = checksRewrite(template || TEMPLATE, process.cwd(), () => githubRepo(process.cwd()).branch);
  if (res.status === 1) say(`cannot read ${nativePath(template || TEMPLATE)}`);
  if (res.status === 2) say('no default branch: GitHub did not answer and origin/HEAD is unset; run git remote set-head origin -a');
  if (res.status === 0) process.stdout.write(res.text);
  return res.status;
};

/**
 * The program: `rewrite [template]`.
 * @param {string[]} argv - the arguments after the script
 * @returns {number} the exit code
 */
const main = ([mode, ...args]) => {
  if (mode === 'rewrite') return rewriteMode(args[0]);
  return usage();
};

if (require.main === module) {
  // Set the code, never process.exit(): exiting discards output still buffered for a pipe.
  process.exitCode = main(process.argv.slice(2));
}

module.exports = { TEMPLATE, checksRewrite };
