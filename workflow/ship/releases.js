// workflow/ship/releases.js: the ship's GitHub releases, which CI makes: the repo's
// workkit-checks.yml `release` job creates `v<x.y.z>` once its release commit reaches
// the default branch (.github/scripts/ci-release.js, which reads its notes and its
// catch-up walk from here). The ship's release stage waits for each version CI owes,
// oldest first, each followed by its afterRelease hooks; the ship's body ends its grant.
// Usage: const { releaseAll, missingBefore, endShipGrant, callerLine } = require('./releases');

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('../lib/run');
const { parseEntries, sectionHeadingAt } = require('../changelog/lint');
const { repoSlug } = require('../changelog/changelog-links');
const { headSha, gitIn } = require('../lib/git');
const { compareVersions } = require('./semver');
const { releaseCommits } = require('./release-commits');
const { bashFacts } = require('../../hooks/mods/facts.js');
const { editPass } = require('../../hooks/mods/markers.js');
const { endShip } = require('../../hooks/mods/owner-pass.js');
const { ioIn } = require('../lib/io');
const { sayAs, errLine } = require('../lib/say');
const { pause } = require('../lib/pause');
const { msOf } = require('../lib/bounded');
const { REFUSED_MS } = require('../lib/platform');
const { readOrNull } = require('../lib/read');
const { CALLER, hasReleaseJob, callerAtHead } = require('./caller');

const say = sayAs('ship');

// The release wait's defaults: its whole budget (WORKKIT_RELEASE_TIMEOUT) and
// the gap between two asks (WORKKIT_RELEASE_POLL_INTERVAL), in ms.
const RELEASE_TIMEOUT = 600000;
const RELEASE_POLL_INTERVAL = 10000;

/**
 * The body of the CHANGELOG's `[version]` section: every line from its heading
 * to its last entry, category headings included.
 * @param {string} text - the whole CHANGELOG
 * @param {string} version - the section's label
 * @returns {string|null} the body, or null when no entry sits under that heading
 */
const sectionBody = (text, version) => {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const entries = parseEntries(text).filter((e) => e.section === version);
  if (entries.length === 0) return null;
  return lines.slice(sectionHeadingAt(lines, entries[0]) + 1, entries[entries.length - 1].endLine).join('\n').trim();
};

/** The line for a version the CHANGELOG has no entries for. */
const noSection = (version) => `CHANGELOG.md has no [${version}] section with entries, so v${version} was not released`;

/** `gh release view` failing for a reason other than "release not found". */
class ReleaseViewError extends Error {}

/**
 * Whether `gh release view` finds the tag's release. Only gh's not-found answer
 * is a no: an auth, network or API failure says nothing about the release.
 * @returns {boolean}
 * @throws {ReleaseViewError} `gh release view <tag> failed: <gh's first stderr line>`
 */
const isReleased = (root, tag) => {
  const res = spawnSync('gh', ['release', 'view', tag], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'] });
  if (res.status === 0) return true;
  if (/release not found/.test(res.stderr || '')) return false;
  throw new ReleaseViewError(`gh release view ${tag} failed: ${errLine(res)}`);
};

/**
 * The earlier versions with a release commit but no release, oldest first: the
 * walk down from the newest stops at the first version released, and passes
 * over one shipped with no release.
 * @param {string} root - the repo root
 * @param {{sha: string, version: string, noRelease: boolean}[]} commits - releaseCommits' answer
 * @param {string} version - the version asked for
 * @returns {{sha: string, version: string, noRelease: boolean}[]}
 */
const missingBefore = (root, commits, version) => {
  const missing = [];
  for (const commit of commits.filter((c) => compareVersions(c.version, version) < 0)) {
    if (commit.noRelease) continue;
    if (isReleased(root, `v${commit.version}`)) return missing.reverse();
    missing.push(commit);
  }
  return [];
};

/**
 * One wait every version of a ship shares: `gh release view` asked every
 * WORKKIT_RELEASE_POLL_INTERVAL ms until WORKKIT_RELEASE_TIMEOUT ms in all have
 * passed, about ten minutes by default.
 * @returns {{timeout: number, until: (root: string, tag: string) => boolean}}
 * @throws {Error} msOf's line for either variable outside the rule
 */
const releaseWait = () => {
  const timeout = msOf(process.env, 'WORKKIT_RELEASE_TIMEOUT', RELEASE_TIMEOUT);
  const interval = msOf(process.env, 'WORKKIT_RELEASE_POLL_INTERVAL', RELEASE_POLL_INTERVAL);
  const deadline = Date.now() + timeout;
  const until = (root, tag) => {
    while (!isReleased(root, tag)) {
      const left = deadline - Date.now();
      if (left <= 0) return false;
      pause(Math.min(interval, left));
    }
    return true;
  };
  return { timeout, until };
};

/** The checks run for HEAD when gh finds one, else the repo's Actions page. */
const runUrl = (root) => {
  const head = headSha(root);
  if (head !== null) {
    const res = spawnSync('gh', ['run', 'list', '--commit', head, '--workflow', path.basename(CALLER), '--json', 'url', '--limit', '1', '--jq', '.[0].url // empty'], {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    });
    const url = res.status === 0 ? res.stdout.trim() : '';
    if (url !== '') return url;
  }
  const slug = repoSlug(root);
  return slug ? `https://github.com/${slug}/actions` : "the repo's Actions page";
};

/** The CHANGELOG's notes for a version at the root, null for none. */
const notesAt = (root, version) => {
  const log = readOrNull(path.join(root, 'CHANGELOG.md'));
  return log === null ? null : sectionBody(log, version);
};

/**
 * Wait for one version's release, then its afterRelease hooks.
 * @returns {number} 0 released and every hook passed; else 1, said
 */
const releaseOne = (root, wait, version, afterRelease) => {
  const tag = `v${version}`;
  if (!wait.until(root, tag)) {
    say(`no release ${tag} after ${wait.timeout}ms; check the release job: ${runUrl(root)}`);
    return 1;
  }
  // CI made the tag on origin, so the hooks' WORKKIT_TAG and WORKKIT_PREVIOUS_TAG name no revision here until fetched.
  const fetched = gitIn(root, ['fetch', '--quiet', '--tags', 'origin'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (fetched.status !== 0) say(`git fetch --tags failed (${errLine(fetched)}), so the release tags may name no revision here`);
  if (afterRelease(version) === 0) return 0;
  say(`${tag} was released; an afterRelease hook failed`);
  return 1;
};

/**
 * Wait for every earlier version with a release commit but no release, then the
 * version itself, oldest first, each followed by its afterRelease hooks. A
 * version whose release commit carries `Release: none` waits for nothing and fires nothing.
 * @param {string} root - the repo root, HEAD on the default branch
 * @param {string} version - the ship's own version
 * @param {(version: string) => number} afterRelease - one version's afterRelease hooks, 0 passed
 * @returns {number} 0, or 1 with its line said
 */
const releaseAll = (root, version, afterRelease) => {
  const tag = `v${version}`;
  try {
    const commits = releaseCommits(root);
    const own = commits.find((c) => c.version === version);
    if (own?.noRelease) {
      say(`the chore(release): ${version} commit carries Release: none, so there is no ${tag} to wait for and no hook ran`);
      return 0;
    }
    // A wait variable outside the rule stops the stage before gh is asked anything.
    const wait = releaseWait();
    // A version released before it had a release commit still runs its hooks.
    if (!own && !isReleased(root, tag)) {
      say(`${tag} has no release commit; nothing for CI to release`);
      return 1;
    }
    if (notesAt(root, version) === null) {
      say(noSection(version));
      return 1;
    }
    for (const { sha, version: earlier } of missingBefore(root, commits, version)) {
      if (notesAt(root, earlier) === null) {
        say(noSection(earlier));
        return 1;
      }
      say(`v${earlier} has a release commit but no release; waiting for CI to release it at ${sha.slice(0, 7)}`);
      const code = releaseOne(root, wait, earlier, afterRelease);
      if (code !== 0) return code;
    }
    return releaseOne(root, wait, version, afterRelease);
  } catch (err) {
    if (!(err instanceof ReleaseViewError) && err.code !== REFUSED_MS) throw err;
    say(err.message);
    return 1;
  }
};

/**
 * The caller check: the line refusing a release wait CI cannot answer, since the
 * caller HEAD holds (the file CI runs) has no `release` job, or null when it has one.
 * A work commit still to come that carries the caller counts as HEAD's.
 * @param {string} root - the repo root
 * @param {boolean} carried - whether the run's work commit will carry the caller on disk
 * @returns {string|null}
 */
const callerLine = (root, carried) => {
  const committed = callerAtHead(root);
  if (committed !== null && hasReleaseJob(committed)) return null;
  const onDisk = hasReleaseJob(readOrNull(path.join(root, CALLER)) ?? '');
  if (onDisk && carried) return null;
  return onDisk
    ? `${CALLER} has a release job on disk but not in the last commit; commit the caller and push it, then run the ship again`
    : `${CALLER} has no release job; run the standards heal (workkit heal) and commit the caller`;
};

/**
 * Ends the ship's grant for the repo at `root` in the ship pass of the session
 * in CLAUDE_CODE_SESSION_ID (endShip, through editPass), with the facts the
 * judge's guard reads; no session id or no pass file writes nothing. A pass
 * that cannot be written is one line, and the ship goes on.
 * @param {string} root - the repo root (repoRoot)
 * @returns {Promise<void>}
 */
const endShipGrant = async (root) => {
  const g = bashFacts(ioIn(process.env), process.env, { cwd: root });
  const { failed } = await editPass('ship', g, (held) => endShip(held, root));
  if (failed !== null) say(`the ship's grant for ${root} could not be ended: ${failed}`);
};

module.exports = {
  sectionBody, noSection, isReleased, missingBefore, ReleaseViewError, releaseAll, callerLine, endShipGrant,
};
