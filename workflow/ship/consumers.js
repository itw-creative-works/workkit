#!/usr/bin/env node
// workflow/ship/consumers.js (`workkit ship consumers`): the released version, its
// CHANGELOG section and the other opted-in repos on this machine's roster, printed
// on stdout as one block for the manager, who brings each consumer in line. It is
// the kit's ready-made afterRelease hook: it changes nothing and always exits 0.

const path = require('path');
const { sectionBody, noEntries } = require('./cut');
const { VERSION_FILES, treeVersion } = require('./release');
const { repoRoot } = require('../lib/git');
const { isKitCheckout } = require('../lib/repo');
const { repoSlug } = require('../changelog/changelog-links');
const { nativePath } = require('../lib/platform');
const { readOrNull } = require('../lib/read');
const { rosterRoots, ROSTER_UNPARSED } = require('../lib/settings');
const { writeOut } = require('../lib/say');

/**
 * The manager's lines for the release `to` (`v<x.y.z>`), in the one order every consumers block
 * keeps; the kit's own release adds the machines line, since no step brings another machine's kit to it.
 * @param {string} to the release as the lines name it
 * @param {boolean} kit whether the releasing repo is a checkout of the kit
 * @returns {string[]}
 */
const managerLines = (to, kit) => [
  `The manager: bring every repo above to ${to}.`,
  'The manager: for each entry that changes what a repo must do, check each repo and fix by hand what its next heal or setup does not.',
  "The manager: name each repo's state in the ship summary.",
  ...(kit ? [`The manager: bring every other machine that runs the kit to ${to}.`] : []),
];

/**
 * The released version: WORKKIT_VERSION, which the ship hooks set to the version
 * the cut released, else the tree's (treeVersion), else null.
 * @param {string} root the repo root
 * @returns {string|null}
 */
const versionAt = (root) => process.env.WORKKIT_VERSION || treeVersion(root);

/**
 * The block's entries part: the version's CHANGELOG section whole, or the line saying it has none.
 * @param {string} root the repo root
 * @param {string} version the released version
 * @returns {string[]}
 */
const entryLines = (root, version) => {
  const log = readOrNull(path.join(root, 'CHANGELOG.md'));
  const body = log === null ? null : sectionBody(log, version);
  return body === null ? [`${noEntries(version)}.`] : [`Entries of v${version}:`, body];
};

/**
 * The block's roster part: each opted-in repo's path (rosterRoots) but the releasing
 * repo's own, matched by the key the roster writes for it (nativePath of its root),
 * or the line saying there is none.
 * @param {string} own the releasing repo's root
 * @returns {string[]}
 */
const rosterLines = (own) => {
  const all = rosterRoots();
  if (all === null) return [`This machine's roster names no repo: ${ROSTER_UNPARSED}.`];
  const roots = all.filter((root) => root !== nativePath(own));
  if (roots.length === 0) return ["This machine's roster names no other opted-in repo."];
  return ['The other repos:', ...roots.map((root) => `- ${root}`)];
};

/**
 * The whole block for the repo at `root`, in its four parts: the heading by the released repo
 * (WORKKIT_REPO, else the origin's, repoSlug, else its root), the entries, the other repos, the manager's lines.
 * @param {string} root the repo root
 * @returns {string[]}
 */
const blockLines = (root) => {
  const version = versionAt(root);
  const name = process.env.WORKKIT_REPO || repoSlug(root) || root;
  const heading = `ship-consumers: ${name} ${version === null ? `has no x.y.z version in ${VERSION_FILES.join(' or ')}` : `v${version}`}.`
    + ' This list is for the manager: the ship worker passes it on whole and acts on none of it.';
  const entries = version === null ? [] : entryLines(root, version);
  const to = version === null ? 'this release' : `v${version}`;
  return [heading, ...entries, ...rosterLines(root), ...managerLines(to, isKitCheckout(root))];
};

/**
 * The verb: the block printed, whatever it finds.
 * @returns {number} 0, always: an afterRelease hook never fails a released ship
 */
const main = () => {
  const root = repoRoot(process.cwd());
  const lines = root === null
    ? [`ship-consumers: ${process.cwd()} is not inside a git repo, so there is no release to list.`]
    : blockLines(root);
  writeOut(`${lines.join('\n')}\n`);
  return 0;
};

if (require.main === module) {
  process.exitCode = main();
}
