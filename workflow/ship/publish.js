// workflow/ship/publish.js: the ship's publish, a library of the ship program (ship.js):
// the plan plan.js prints, then each `publish` line in plan order, asking the ship's record, then npm, first
// and stopping at the first failure (the rules and the lines: workflow/README.md, `ship/publish.js`);
// the caller's `before` (the beforePublish hooks) runs before its first publish, its
// `after` (the afterPublish hooks) after a run that published. It publishes what HEAD
// holds: a folder that differs from HEAD publishes from a copy of HEAD, never from the folder.
// Usage: const { publishTree, publishOwed } = require('./publish');

const { report, npmEnd } = require('./plan');
const { spawnSync } = require('../lib/run');
const { headSha, gitIn, dropRepoVars } = require('../lib/git');
const { errLine } = require('../lib/say');
const { proofBase, proofDir } = require('../lib/proof-dir');
const {
  checkOut, fillIgnored, worktreeAdd, removeRun,
} = require('../lib/tree-copy');
const { treeId, indexTreeId } = require('../lib/tree-hash');

/**
 * Is `name@version` already on the registry? The npm question the
 * `safety:release-taken` hook asks at the release commit, flag for flag; no
 * hook judges a publish, so the ship asks it here. E404 answers free; any other
 * failure stands the check down, said with `then`, what the caller does next, and
 * answers free, so npm itself refuses a taken version.
 */
const onRegistry = (root, { name, version }, say, then = 'publishing anyway, npm refuses a taken version') => {
  const res = spawnSync('npm', ['view', '--no-update-notifier', '--fetch-retries=0', '--fetch-timeout=15000', `${name}@${version}`, 'version'], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (res.status === 0) return res.stdout.trim() === version;
  const stderr = res.stderr || '';
  if (res.status !== null && stderr.includes('E404')) return false;
  const why = errLine(res, npmEnd(res));
  say(`the npm check stood down for ${name}@${version}: ${why}; ${then}.`);
  return false;
};

/**
 * Whether a version the plan of `root` would publish is not out yet, so a publish stage still writes there and needs the
 * owner's word. A plan that cannot be made, its line said, and a registry read that fails both count as owed.
 * @param {string} root - the repo root
 * @param {function({name: string, version: string}): boolean} isOut - whether a ship here published a version already (publishedBefore)
 * @param {function(string): void} say - the ship's line
 * @returns {boolean}
 */
const publishOwed = (root, isOut, say) => {
  const { code, result } = report(root, say, () => {});
  return code !== 0 || result.publish.some((p) => !isOut(p) && !onRegistry(root, p, say, 'the publish counts as owed'));
};

/**
 * Publish the plan's `publish` lines in order from `root`; the first failure
 * stops the run. `hooks.before` runs once, before the first package not out,
 * and a run that published at least one package ends on `hooks.after`. `hooks.isOut` answers for a
 * version a ship here published, which npm can take minutes to show; `hooks.landed` hears each publish.
 * @returns {{code: number, published: number}}
 */
const publishAll = (root, result, hooks, say) => {
  let published = 0;
  for (const [i, p] of result.publish.entries()) {
    if (hooks.isOut(p)) {
      say(`skipped ${p.name} ${p.version} already published by a ship here`);
      continue;
    }
    if (onRegistry(root, p, say)) {
      say(`skipped ${p.name} ${p.version} already on npm`);
      continue;
    }
    if (published === 0 && hooks.before() !== 0) return { code: 1, published };
    const args = ['publish'];
    if (result.workspaces) args.push(`--workspace=${p.name}`);
    if (p.scoped) args.push('--access', 'public');
    const res = spawnSync('npm', args, { cwd: root, stdio: 'inherit' });
    if (res.status !== 0) {
      const left = result.publish.slice(i + 1).map((l) => l.name);
      say(`npm publish failed for ${p.name}@${p.version} (${npmEnd(res)}); ${published} published, ${left.length} not attempted: ${left.join(', ') || 'none'}.`);
      return { code: 1, published };
    }
    published += 1;
    hooks.landed(p);
    say(`published ${p.name} ${p.version}`);
  }
  if (published === 0) {
    if (result.publish.length > 0) say('nothing to publish: every package is already out at its version');
    return { code: 0, published };
  }
  return { code: hooks.after(published), published };
};

/** The plan of `root` said on the ship's line, then published from there. */
const publishFrom = (root, hooks, say) => {
  const { code, result } = report(root, say, say);
  return code === 0 ? publishAll(root, result, hooks, say) : { code, published: 0 };
};

/**
 * The paths the folder of the repo `top` holds unlike HEAD: each tracked file
 * changed, staged or not, and each untracked file git does not ignore.
 * @returns {number|null} the count, null when git could not tell
 */
const changedCount = (top) => {
  const res = gitIn(top, ['--no-optional-locks', 'status', '--porcelain', '-z', '--untracked-files=all', '--no-renames'], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });
  return res.status === 0 ? res.stdout.split('\0').filter(Boolean).length : null;
};

/**
 * A copy of the commit `sha` to publish from: a detached worktree of the repo
 * `top` in a new run folder (proofDir), checked out and filled with the live
 * folder's gitignored files as `workkit prove` fills its own, and refused
 * unless its tree is still HEAD's.
 * @returns {{tmp: string, copy: string}} the run folder and the copy in it
 * @throws {Error} why it could not be made, whatever it made removed (removeRun, its lines said)
 */
const copyOf = (top, sha, say) => {
  const made = { tmp: proofDir(), copy: null };
  if (made.tmp === null) throw new Error(`could not make a run folder under ${proofBase()}`);
  try {
    const copy = `${made.tmp}/copy`;
    worktreeAdd(top, copy);
    made.copy = copy;
    if (!checkOut(copy, sha)) throw new Error(`could not check ${sha.slice(0, 7)} out into ${copy}`);
    fillIgnored(top, copy);
    // The fill reads the folder's ignore rules, the copy holds HEAD's: its
    // working tree must still be its index's, which the checkout made HEAD's.
    const held = treeId(copy);
    if (!held) throw new Error("could not hash the copy's tree");
    if (held !== indexTreeId(copy)) throw new Error("the copy holds a file HEAD's ignore rules do not ignore");
  } catch (err) {
    removeRun(top, made, say);
    throw err;
  }
  return made;
};

/**
 * The repo at `top` published: in place when its folder equals HEAD, else from a
 * copy of HEAD, the copy removed on every exit. Never the live folder of a repo that differs.
 * @param {string} top - the repo root
 * @param {{before: () => number, after: (published: number) => number, isOut: (pack: object) => boolean, landed: (pack: object) => void}} hooks -
 *   the beforePublish and afterPublish hooks, each 0 passed, a failure said by the caller; and the ship's record of
 *   what it published, asked (publishedBefore) and told (recordPublish)
 * @param {function(string): void} say - the ship's line
 * @returns {{code: number, published: number}} the exit code and the packages published
 */
const publishTree = (top, hooks, say) => {
  // An index the caller names would be the one the copy's own git calls write.
  dropRepoVars();
  const changed = changedCount(top);
  if (changed === 0) return publishFrom(top, hooks, say);
  const sha = headSha(top);
  const refuse = (why) => {
    say(`could not make a copy of ${sha === null ? 'HEAD' : sha.slice(0, 7)} to publish from (${why}); nothing was published.`);
    return { code: 1, published: 0 };
  };
  if (changed === null) return refuse(`git could not read the status of ${top}`);
  if (sha === null) return refuse('the repo has no commit');
  let made;
  try {
    made = copyOf(top, sha, say);
  } catch (err) {
    return refuse(err.cause ? `${err.message}: ${err.cause.message}` : err.message);
  }
  say(`the folder differs from HEAD (${changed} ${changed === 1 ? 'path' : 'paths'}), so this publishes from a copy of ${sha.slice(0, 7)}.`);
  try {
    return publishFrom(made.copy, hooks, say);
  } finally {
    removeRun(top, made, say);
  }
};

module.exports = { publishTree, publishOwed };
