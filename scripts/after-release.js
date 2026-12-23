#!/usr/bin/env node
// scripts/after-release.js: the kit repo's own afterRelease hook (its .workkit/settings.json),
// no verb. It heals each opted-in repo on this machine's roster (rosterRoots, what `workkit
// repos` prints) but the one that shipped, through this checkout's own workflow/workkit.js,
// and prints one line per repo from its git status and file contents before and after the
// heal, then a closing line naming what is left by hand. Exit 0 whatever each repo's state;
// exit 1 only with no repo root, an unset WORKKIT_VERSION or a roster that does not parse.
// Usage: node scripts/after-release.js   (from the repo root, as the hook runner starts it)

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { gitIn, repoRoot } = require('../workflow/lib/git');
const { runMerged } = require('../workflow/lib/node-merged');
const { nativePath } = require('../workflow/lib/platform');
const { sayAs } = require('../workflow/lib/say');
const { samePath } = require('../workflow/lib/attach');
const { rosterRoots, ROSTER_UNPARSED } = require('../workflow/lib/settings');

// This checkout's own front door, so the heal is the version that just shipped.
const WORKKIT = path.join(__dirname, '..', 'workflow', 'workkit.js');

// How many of a heal's last output lines follow its needs attention line.
const ATTENTION_LINES = 5;

const say = sayAs('after-release');

/**
 * What `file` holds now: null when it is gone, a link's target, a folder (a
 * submodule, whose change its status line shows) as one word, a file as its hash.
 * @param {string} file
 * @returns {string|null}
 */
const contentOf = (file) => {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat === undefined) return null;
  if (stat.isSymbolicLink()) return `link ${fs.readlinkSync(file)}`;
  if (!stat.isFile()) return 'folder';
  return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex');
};

/**
 * Each path `git status` lists, each untracked file its own, to its status and
 * its content, so a rewrite of a file already listed still reads as a change.
 * @param {string} repo
 * @returns {Map<string, string>}
 * @throws {Error} when git cannot read the repo's status or a listed file cannot be read
 */
const listed = (repo) => {
  const res = gitIn(repo, ['--no-optional-locks', 'status', '--porcelain', '-z', '--untracked-files=all', '--no-renames'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (res.status !== 0) throw new Error(res.error ? res.error.message : (res.stderr || '').trim() || `git exited ${res.status ?? res.signal}`);
  return new Map(res.stdout.split('\0').filter(Boolean)
    .map((entry) => [entry.slice(3), `${entry.slice(0, 2)} ${contentOf(path.join(repo, entry.slice(3)))}`]));
};

/** listed(repo), or null once its line is said. */
const listedOrSaid = (repo) => {
  try {
    return listed(repo);
  } catch (err) {
    say(`${repo}: could not read its git status: ${err.message}`);
    return null;
  }
};

/**
 * Heal one repo and say its line: `current`, `healed, N file(s) changed, ...`,
 * `needs attention (heal exit N)` followed by the heal's last output lines, or
 * `could not read its git status: <why>`.
 * @param {string} repo - the repo's root
 * @returns {'current'|'healed'|'attention'}
 */
const healRepo = (repo) => {
  const before = listedOrSaid(repo);
  if (before === null) return 'attention';
  const { rc, out } = runMerged([WORKKIT, 'heal', repo], repo);
  if (rc !== 0) {
    say(`${repo}: needs attention (heal exit ${rc})`);
    for (const line of out.split('\n').filter((text) => text.trim()).slice(-ATTENTION_LINES)) say(`  ${line}`);
    return 'attention';
  }
  const after = listedOrSaid(repo);
  if (after === null) return 'attention';
  const changed = [...new Set([...before.keys(), ...after.keys()])]
    .filter((file) => before.get(file) !== after.get(file)).length;
  if (changed === 0) {
    say(`${repo}: current`);
    return 'current';
  }
  say(`${repo}: healed, ${changed} file(s) changed, uncommitted: they ride its next ship`);
  return 'healed';
};

/** The hook's run from the repo root, the kit checkout that shipped: its exit code. */
const main = () => {
  const self = repoRoot(process.cwd());
  if (self === null) {
    say(`${nativePath(process.cwd())} is in no git repo; the hook runs from the root of the repo that shipped, so nothing ran`);
    return 1;
  }
  if (!process.env.WORKKIT_VERSION) {
    say('WORKKIT_VERSION is unset; this runs only as the kit repo\'s afterRelease hook, so no repo was healed');
    return 1;
  }
  const roots = rosterRoots();
  if (roots === null) {
    say(`${ROSTER_UNPARSED}, so no repo was healed`);
    return 1;
  }
  // No person asked for these heals, so each writes to GitHub only where the heal's own rule lets it.
  process.env.WORKKIT_AUTO_HEAL = '1';
  const counts = { current: 0, healed: 0, attention: 0 };
  for (const repo of roots) {
    if (!samePath(fs.realpathSync(repo), fs.realpathSync(self))) counts[healRepo(repo)] += 1;
  }
  const version = `v${process.env.WORKKIT_VERSION}`;
  say(`${version}: ${counts.current} current, ${counts.healed} healed, ${counts.attention} needs attention; left by hand: move every other machine that runs the kit to ${version}, and each CHANGELOG entry of ${version} that asks a repo for more than a heal`);
  return 0;
};

if (require.main === module) process.exitCode = main();
