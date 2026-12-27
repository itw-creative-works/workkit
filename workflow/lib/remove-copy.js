/**
 * workflow/lib/remove-copy.js: the one recursive removal of a folder that may
 * hold links, CJS: every link in it unlinked first, never entered, so the
 * removal never deletes through one, whatever the Node or git build under it.
 * It requires only lib/run.js and lib/read.js, so lib/snapshot.js, lib/proof-dir.js
 * and the tower sync (home/seed.js) remove a folder without lib/tree-copy.js.
 * Usage: const { StuckLink, dropLinks, pastLocks, removeCopy } = require('./remove-copy');
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('./run');
const { present } = require('./read');

/** The words of a link at `at` that would not unlink. */
const stuckAt = (at) => `could not unlink ${at} in the copy`;

/** A link that would not unlink, nothing past it removed; `at` the link, its `cause` the unlink's error. */
class StuckLink extends Error {
  constructor(at, cause) {
    super(stuckAt(at), { cause });
    this.name = 'StuckLink';
    this.at = at;
  }

  /** The line a command says for the folder `dir` it keeps, less its voice, both paths as `spell` prints them. */
  kept(dir, spell = (p) => p) {
    return `${stuckAt(spell(this.at))} (${this.cause.code}); ${spell(dir)} is kept`;
  }
}

/**
 * Every link at or under `at` unlinked, none entered: a junction, a folder or
 * file link, a dangling one; `at` itself a link is unlinked alone, never read.
 * A removal after it cannot follow one out of the copy.
 * @param {string} at
 * @throws {StuckLink} at the first link that will not go
 */
const dropLinks = (at) => {
  const stat = fs.lstatSync(at);
  if (stat.isSymbolicLink()) {
    try {
      fs.unlinkSync(at);
    } catch (err) {
      throw new StuckLink(at, err);
    }
  } else if (stat.isDirectory()) {
    for (const name of fs.readdirSync(at)) dropLinks(path.join(at, name));
  }
};

/**
 * `step()`, and once more when it fails and all under `dir` lost Finder's lock, which a clone carries
 * along (lib/clone.js) and which refuses a change and a removal; on a Mac alone.
 */
const pastLocks = (dir, step) => {
  try {
    step();
  } catch (err) {
    if (process.platform !== 'darwin' || spawnSync('/usr/bin/chflags', ['-R', 'nouchg', dir], { stdio: 'ignore' }).status !== 0) throw err;
    step();
  }
};

/**
 * The folder `dir` removed whole, its links unlinked first (dropLinks), so the
 * removal never deletes through one (pastLocks); a missing folder is no failure.
 * @param {string} dir
 * @throws {StuckLink} nothing removed past the link; else the removal's own error
 */
const removeCopy = (dir) => {
  if (!present(dir)) return;
  pastLocks(dir, () => {
    dropLinks(dir);
    fs.rmSync(dir, { recursive: true, force: true });
  });
};

module.exports = { StuckLink, dropLinks, pastLocks, removeCopy };
