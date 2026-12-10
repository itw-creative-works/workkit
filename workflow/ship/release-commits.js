// workflow/ship/release-commits.js: the release commits a history holds, the one
// walk the cut (cut.js), CI's release step (.github/scripts/ci-release.js) and the
// ship hooks' previous tag (hooks.js) read, never gh or local tags.
// Usage: const { releaseCommits, previousTag } = require('./release-commits');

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

module.exports = { releaseCommits, previousTag };
