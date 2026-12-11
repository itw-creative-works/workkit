// workflow/ship/release-commits.js: the release commits a history holds, the one
// walk the ship's release wait (releases.js), CI's release step (.github/scripts/ci-release.js)
// and the hooks' previous tag (workflow/lib/hooks.js) read, never gh or local tags,
// the work past the newest (the next step's count, next.js), and the message the ship writes one with.
// Usage: const { releaseCommits, unreleasedCount, previousTag, releaseMessage } = require('./release-commits');

const { spawnSync } = require('../lib/run');
const { headSha } = require('../lib/git');
const { endOf } = require('../lib/say');
const { compareVersions } = require('./semver');
const { RELEASE_SUBJECT } = require('../../hooks/mods/release-taken.js');

/**
 * The release commits the revisions reach, newest first, one per version (its
 * newest): each a commit whose subject is exactly `chore(release): <x.y.z>`.
 * `noRelease` marks one whose message carries the `Release: none` trailer, the
 * mark a ship run with `no release` leaves.
 * @param {string} root - the repo root
 * @param {string[]} [revs] - git log's revision arguments, HEAD's history by default
 * @returns {{sha: string, version: string, noRelease: boolean}[]}
 * @throws {Error} when git log fails, which a repo with a HEAD never should
 */
const releaseCommits = (root, revs = ['HEAD']) => {
  const format = '--format=%H%x1f%s%x1f%(trailers:key=Release,valueonly,separator=%x2C)%x1e';
  const res = spawnSync('git', ['log', '--fixed-strings', '--grep=chore(release): ', format, ...revs], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (res.status !== 0) throw new Error(`release-commits: git log ${endOf(res)}: ${(res.stderr || '').trim()}`);
  const seen = new Set();
  const commits = [];
  for (const record of res.stdout.split('\x1e')) {
    const [sha, subject = '', release = ''] = record.trim().split('\x1f');
    const version = RELEASE_SUBJECT.exec(subject)?.[1].replace(/^v/, '');
    if (!version || seen.has(version)) continue;
    seen.add(version);
    commits.push({ sha, version, noRelease: release.split(',').some((v) => v.trim().toLowerCase() === 'none') });
  }
  return commits;
};

/**
 * HEAD's commits that are no release commit and no merge commit, past the newest release
 * commit (releaseCommits), all of them when there is none: the work a release would carry.
 * @param {string} root - the repo root
 * @returns {number} 0 for a repo with no commit
 * @throws {Error} when git log fails, which a repo with a HEAD never should
 */
const unreleasedCount = (root) => {
  if (headSha(root) === null) return 0;
  const newest = releaseCommits(root)[0];
  const res = spawnSync('git', ['log', '--no-merges', '--format=%x1e%s', newest ? `${newest.sha}..HEAD` : 'HEAD'], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (res.status !== 0) throw new Error(`release-commits: git log ${endOf(res)}: ${(res.stderr || '').trim()}`);
  return res.stdout.split('\x1e').slice(1).filter((subject) => !RELEASE_SUBJECT.test(subject.trim())).length;
};

/**
 * The tag before `version`: that of the newest release commit in HEAD's history
 * below it that carries no `Release: none`.
 * @param {string} root - the repo root
 * @param {string} version - the version the step ships
 * @returns {string|null} `v<x.y.z>`, or null for a first release or a repo with no commit
 */
const previousTag = (root, version) => {
  if (headSha(root) === null) return null;
  const below = releaseCommits(root).find((c) => !c.noRelease && compareVersions(c.version, version) < 0);
  return below ? `v${below.version}` : null;
};

/**
 * The release commit's message, the one form the ship commits and its preflight judges.
 * @param {string} version - the version it releases
 * @param {boolean} noRelease - whether it carries the `Release: none` trailer
 * @returns {string}
 */
const releaseMessage = (version, noRelease) => `chore(release): ${version}\n${noRelease ? '\nRelease: none\n' : ''}`;

module.exports = {
  releaseCommits, unreleasedCount, previousTag, releaseMessage,
};
