// Per-repo health: the work sitting on the table, four numbers git and the
// CHANGELOG already know. `unpushed` is null with no upstream, a different state
// from level with one. Nothing throws: a broken repo reports nulls and names the
// problem in `error`, so one checkout never takes the pane down.
//
// Usage:
//   await repoHealth('/path/to/repo');

const path = require('path');
const { bounded } = require('../../../workflow/lib/bounded');
const { readOrNull } = require('../../../workflow/lib/read');

const UNRELEASED_RE = /^##\s+\[Unreleased\]/i;
const SECTION_RE = /^##\s+\[/;
const BULLET_RE = /^-\s/;
const AHEAD_RE = /^# branch\.ab \+(\d+) /m;

// What git says when the folder holds no repository, or is not there at all.
const NO_REPO_RE = /not a git repository|cannot change to/;

// A git read past this is ended and reads as failed, so one stuck repo never holds the poll.
const GIT_BOUND_MS = 10000;

// Fails the way execFileSync does, an Error carrying `stderr`, its message the command
// then git's own words (or the bound's line), so a seam may be either.
const defaultExec = async (cmd, args) => {
  const res = await bounded(cmd, args, { bound: GIT_BOUND_MS });
  if (res.status === 0) return res.stdout;
  const said = res.timedOut ? `no answer within ${GIT_BOUND_MS} ms` : res.stderr.trim();
  throw Object.assign(new Error(`Command failed: ${cmd} ${args.join(' ')}${said ? `\n${said}` : ''}`), { stderr: res.stderr });
};

/**
 * Bullets under `## [Unreleased]`, stopping at the next version section. A repo
 * with no CHANGELOG, or one whose [Unreleased] section was just emptied by a
 * release, counts 0.
 * @param {string} file
 * @returns {number}
 */
const unreleasedCount = (file) => {
  const text = readOrNull(file);
  if (text === null) return 0;
  let inSection = false;
  let count = 0;
  for (const line of text.split('\n')) {
    if (UNRELEASED_RE.test(line)) {
      inSection = true;
      continue;
    }
    if (inSection && SECTION_RE.test(line)) break;
    if (inSection && BULLET_RE.test(line)) count++;
  }
  return count;
};

/**
 * One repo's health from two git reads run side by side: `status --porcelain=v2
 * --branch` (the entries, and `branch.ab` ahead of an upstream that is there) and
 * `describe`, since no status field names a tag.
 * @param {string} repoPath
 * @param {object} [opts]
 * @param {Function} [opts.exec] (cmd, args) => stdout or its promise: the git seam
 * @returns {Promise<{unpushed: number|null, uncommitted: number|null, unreleasedEntries: number, lastTag: string|null, error: string|null}>}
 */
const repoHealth = async (repoPath, opts = {}) => {
  const exec = opts.exec || defaultExec;
  const git = async (...args) => exec('git', ['-C', repoPath, ...args]);
  const [status, tag] = await Promise.allSettled([
    git('status', '--porcelain=v2', '--branch'),
    git('describe', '--tags', '--abbrev=0'),
  ]);

  const health = {
    unpushed: null,
    uncommitted: null,
    unreleasedEntries: unreleasedCount(path.join(repoPath, 'CHANGELOG.md')),
    // An unreleased repo has no tags. Expected, not an error.
    lastTag: (tag.status === 'fulfilled' && tag.value.trim()) || null,
    error: null,
  };

  if (status.status === 'rejected') {
    const err = status.reason;
    health.error = NO_REPO_RE.test(String(err.stderr ?? '')) ? `not a git repository: ${repoPath}` : err.message;
    return health;
  }
  const lines = status.value.split('\n').filter((l) => l.trim() !== '');
  health.uncommitted = lines.filter((l) => !l.startsWith('#')).length;
  // No upstream, or one that is gone, has no `branch.ab` line: that is the null.
  const ahead = status.value.match(AHEAD_RE);
  health.unpushed = ahead ? Number(ahead[1]) : null;
  return health;
};

module.exports = { repoHealth, unreleasedCount };
