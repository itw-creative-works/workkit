// workflow/ship/release.js: the ship's release commit's files, a library of the ship
// program (ship.js): the bump (through npm, so the lockfile moves too), the backfill,
// and the move of every `[Unreleased]` entry not kept under a new version section
// (`workflow/README.md`, the ship/release.js row). Every check, then the caller's
// `before` (the beforeRelease hooks), passes before a write; CRLF stays CRLF.
// Usage: const { releaseFiles, treeVersion, bumpVersion, VERSION_FILES } = require('./release');

const fs = require('fs');
const path = require('path');
const {
  SECTION_RE, sectionKind, parseEntries, sectionHeadingAt, leadIssue,
} = require('../changelog/lint');
const {
  repoSlug, commitsByIssue, commitsByLine, thanksResolver, fill, defaultRange,
} = require('../changelog/changelog-links');
const { isSemver } = require('./semver');
const { CALLER, callerPending } = require('./caller');
const {
  expandWorkspaces, PlanError, npmEnd,
} = require('./plan');
const { ghIssues, issueReadFailed } = require('../public/lib');
const { unpassedOf, issueStage } = require('../../hooks/mods/proof.js');
const { spawnSync } = require('../lib/run');
const { readJsonOrNull } = require('../lib/read');
const { relSlashed } = require('../lib/platform');
const { andList, escapeRegex } = require('../../hooks/mods/text.js');

// The mark a dry run gives a link the ship's work commit, not made yet, will give.
const PENDING = 'pending';
// The files a repo keeps its version in, by path from the root: every one is in
// the commit gate's version-stamp list (isManifest in hooks/mods/commit-gate/checks.js), which
// passes these bumps, and a nested package.json's or plugin manifest's, as bookkeeping.
const VERSION_FILES = ['package.json', '.claude-plugin/plugin.json'];
const CATEGORY_RE = /^###\s+\S/;

/** A refusal: the release cannot be made, and the message says why. */
class ReleaseError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ReleaseError';
  }
}

/**
 * A tree's version: that of the first of VERSION_FILES at `root` carrying one,
 * when it is semver (isSemver), the one read of it the publish and the deploy share.
 * @param {string} root - the tree's root
 * @returns {string|null} null when no version file carries a version, or the
 *   first that does carries one that is not semver (`next`)
 */
const treeVersion = (root) => {
  for (const name of VERSION_FILES) {
    const version = readJsonOrNull(path.join(root, name))?.version;
    if (typeof version === 'string' && version !== '') return isSemver(version) ? version : null;
  }
  return null;
};

/** A version file's top-level version, refusing a file that does not parse. */
const versionOf = (text, name) => {
  try {
    return JSON.parse(text).version;
  } catch {
    throw new ReleaseError(`${name} does not parse as JSON; nothing was written.`);
  }
};

/**
 * A version file's top-level version, refusing one already at `version`.
 * @param {string} text - the file as read
 * @param {string} version - the new version, already known to be semver
 * @param {string} name - the file's path from the root, for the messages
 * @returns {string|null} null when the file carries no top-level version
 */
const currentVersion = (text, version, name) => {
  const current = versionOf(text, name);
  if (typeof current !== 'string') return null;
  if (current === version) {
    throw new ReleaseError(`${name} is already at ${version}; nothing was written.`);
  }
  return current;
};

/**
 * A version file npm does not know with its version set to `version`, by
 * text: only the value inside the first `"version": "<current>"` changes.
 * @param {string} text - the file as read
 * @param {string} current - its version, from currentVersion
 * @param {string} version - the new version
 * @returns {string}
 */
const bumpVersion = (text, current, version) => {
  const line = new RegExp(`("version"\\s*:\\s*")${escapeRegex(current)}(")`);
  return text.replace(line, (_, open, close) => `${open}${version}${close}`);
};

/**
 * The lockstep packages: every workspace package of the root package.json whose
 * version is `old`; a package at any other version moves on its own.
 * @param {string} root - the repo root
 * @param {string} old - the version the root's version files carried
 * @returns {Array<{name: string, dir: string}>} each package's package.json and
 *   folder, by path from the root
 */
const lockstepPackages = (root, old) => {
  const rootFile = path.join(root, 'package.json');
  if (!fs.existsSync(rootFile)) return [];
  const { workspaces } = JSON.parse(fs.readFileSync(rootFile, 'utf8'));
  if (workspaces === undefined) return [];
  let dirs;
  try {
    dirs = expandWorkspaces(root, workspaces, []);
  } catch (err) {
    if (!(err instanceof PlanError)) throw err;
    throw new ReleaseError(`the workspace packages cannot be read (${err.message}); nothing was written.`);
  }
  const packages = [];
  for (const dir of dirs.sort()) {
    const file = path.join(dir, 'package.json');
    const name = relSlashed(root, file);
    const text = fs.readFileSync(file, 'utf8');
    if (versionOf(text, name) !== old) continue;
    packages.push({ name, dir: path.posix.dirname(name) });
  }
  return packages;
};

/**
 * Each file's bytes now, by path from the root, null for one not there.
 * @param {string} root - the repo root
 * @param {string[]} names - the files, by path from the root
 * @returns {Array<{file: string, bytes: (Buffer|null)}>}
 */
const snapshot = (root, names) => names.map((name) => {
  const file = path.join(root, name);
  return { file, bytes: fs.existsSync(file) ? fs.readFileSync(file) : null };
});

/** Each snapshot file put back as it was: its bytes written, or removed where it was not there. */
const putBack = (saved) => {
  for (const { file, bytes } of saved) {
    if (bytes === null) fs.rmSync(file, { force: true });
    else fs.writeFileSync(file, bytes);
  }
};

/**
 * Set the version through npm: package.json, each lockstep package's, and the
 * lockfile's spots for each, with no commit and no tag. A workspaces bump ends
 * in an install that syncs the lockfile; `--package-lock-only` keeps that
 * install to the lockfile and node_modules untouched, and with no lockfile
 * `--no-workspaces-update` skips it, so none is made. npm writes before its
 * `version` script runs, so on any failure every file it may write is put back.
 * @param {string} root - the repo root
 * @param {string} version - the new version
 * @param {object} bump - { withRoot: whether package.json carries a version, packages: lockstepPackages' }
 */
const npmVersion = (root, version, { withRoot, packages }) => {
  const lockfile = path.join(root, 'package-lock.json');
  const args = ['version', version, '--no-git-tag-version', '--package-lock-only', '--no-update-notifier'];
  for (const p of packages) args.push(`--workspace=${p.dir}`);
  if (withRoot && packages.length > 0) args.push('--include-workspace-root');
  if (packages.length > 0 && !fs.existsSync(lockfile)) args.push('--no-workspaces-update');
  const saved = snapshot(root, ['package.json', ...packages.map((p) => p.name), 'package-lock.json']);
  const res = spawnSync('npm', args, {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (res.status === 0) return;
  putBack(saved);
  const said = (res.stderr || '').split('\n').map((l) => l.trim()).find(Boolean);
  throw new ReleaseError(`npm ${args.join(' ')} failed (${npmEnd(res)}${said ? `: ${said}` : ''}); every file npm wrote was put back, and nothing else was written.`);
};

/** Does this line head the `[Unreleased]` section? */
const isUnreleasedHeading = (line) => {
  const heading = SECTION_RE.exec(line);
  return Boolean(heading) && sectionKind(heading[1]) === 'unreleased';
};

/**
 * The CHANGELOG's lines with `[Unreleased]` split into what stays and a new
 * `## [<version>] - <date>` section holding what moves.
 * @param {string[]} lines - the file, one element per line, no line endings
 * @param {object} release - { version, date, keep: Set<string> of issue numbers }
 * @returns {{lines: string[], moved: number, kept: number, strays: string[]}}
 *   `strays` are the `keep` numbers no entry's leading link names
 */
const moveUnreleased = (lines, { version, date, keep }) => {
  const entries = parseEntries(lines.join('\n')).filter((e) => e.kind === 'unreleased');
  if (entries.length === 0) {
    if (!lines.some(isUnreleasedHeading)) {
      throw new ReleaseError('CHANGELOG.md has no [Unreleased] heading; nothing was written.');
    }
    throw new ReleaseError(`nothing under [Unreleased] would move to ${version}; nothing was written.`);
  }

  const headingAt = sectionHeadingAt(lines, entries[0]);
  const lastEnd = entries[entries.length - 1].endLine - 1;

  // Walk the body, heading to last entry, into category blocks. A block keeps
  // the blank lines under its heading (`lead`), and each entry the blank lines
  // after it (`gap`), so a kept block reads the way it was written.
  const byLine = new Map(entries.map((e) => [e.line - 1, e]));
  const blocks = [];
  let block = null;
  for (let i = headingAt + 1; i <= lastEnd; i++) {
    const entry = byLine.get(i);
    if (entry) {
      if (!block) {
        block = { heading: null, lead: [], items: [] };
        blocks.push(block);
      }
      block.items.push({ lines: lines.slice(i, entry.endLine), gap: [], kept: keep.has(leadIssue(entry)) });
      i = entry.endLine - 1;
      continue;
    }
    if (lines[i].trim() === '') {
      if (block) (block.items.length ? block.items[block.items.length - 1].gap : block.lead).push(lines[i]);
      continue;
    }
    if (CATEGORY_RE.test(lines[i])) {
      block = { heading: lines[i], lead: [], items: [] };
      blocks.push(block);
      continue;
    }
    throw new ReleaseError(`CHANGELOG.md line ${i + 1} under [Unreleased] is neither an entry nor a category heading; nothing was written.`);
  }

  /** One side of a block, or null when that side holds no entry. */
  const side = (b, wanted) => {
    const items = b.items.filter((item) => item.kept === wanted);
    if (items.length === 0) return null;
    const out = b.heading === null ? [] : [b.heading, ...b.lead];
    items.forEach((item, n) => out.push(...item.lines, ...(n < items.length - 1 ? item.gap : [])));
    return out;
  };
  const stays = blocks.map((b) => side(b, true)).filter(Boolean);
  const moves = blocks.map((b) => side(b, false)).filter(Boolean);
  if (moves.length === 0) {
    throw new ReleaseError(`nothing under [Unreleased] would move to ${version}; nothing was written.`);
  }

  const out = [...lines.slice(0, headingAt + 1), ''];
  for (const b of stays) out.push(...b, '');
  out.push(`## [${version}] - ${date}`, '');
  moves.forEach((b, n) => out.push(...b, ...(n < moves.length - 1 ? [''] : [])));
  out.push(...lines.slice(lastEnd + 1));

  const count = (wanted) => blocks.reduce((sum, b) => sum + b.items.filter((i) => i.kept === wanted).length, 0);
  const issues = new Set(entries.map(leadIssue).filter(Boolean));
  const strays = [...keep].filter((n) => !issues.has(n));
  return {
    lines: out, moved: count(false), kept: count(true), strays,
  };
};

/**
 * Refuse a release moving an entry linked by its line whose issue is not
 * passed: with no `Fixes` commit, the owner's pass (`status:complete`, or the
 * issue closed) is what says its code is done.
 * @param {string[]} numbers the issues fill linked through their line
 * @param {string} root the repo root, where gh finds the repo
 */
const refuseUnpassed = async (numbers, root) => {
  const unpassed = [];
  for (const { number: n, error, ...issue } of await ghIssues(numbers, 'url,state,labels', root)) {
    if (error !== undefined) throw new ReleaseError(`reading #${n}'s stage: ${issueReadFailed(error)}; nothing was written.`);
    // The commit gate's pass (unpassedOf).
    const said = unpassedOf(n, issueStage(issue));
    if (said) unpassed.push({ n, said });
  }
  if (unpassed.length === 0) return;
  throw new ReleaseError(`${andList(unpassed.map(({ said }) => said))}: an entry linked by the commit that wrote its line needs its issue passed: pass it or add --keep ${unpassed.map(({ n }) => n).join(',')}; nothing was written.`);
};

/**
 * Make the release in `root`: every check, then `before`, then every write. A
 * dry run writes nothing; with `pending`, the issues a work commit not made yet
 * closes, it reads that commit as made: it closes them, writes every uncommitted
 * CHANGELOG line, and carries a pending caller.
 * @param {string} root - the repo root holding the version files and CHANGELOG.md
 * @param {object} options - { version, keep: Set<string>, dryRun, date, pending?: string[], before?: () => number }
 * @returns {Promise<{bumped: string[], moved: number, kept: number, warnings: string[]}|null>}
 *   `bumped` names each version file written, by path from the root; null when `before` answered non-zero, nothing written
 */
const release = async (root, {
  version, keep, dryRun, date, pending = null, before = () => 0,
}) => {
  if (!isSemver(version)) {
    throw new ReleaseError(`${version} is not a semver version; nothing was written.`);
  }
  const logFile = path.join(root, 'CHANGELOG.md');
  if (!fs.existsSync(logFile)) {
    throw new ReleaseError(`no CHANGELOG.md in ${root}; nothing was written.`);
  }
  const found = [];
  for (const name of VERSION_FILES) {
    const file = path.join(root, name);
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    const current = currentVersion(text, version, name);
    if (current !== null) found.push({ name, file, text, current });
  }
  if (found.length === 0) {
    throw new ReleaseError(`neither ${VERSION_FILES.join(' nor ')} carries a version; nothing was written.`);
  }
  // npm owns package.json and the lockfile; a version file it does not know is set by text.
  const npm = { withRoot: found[0].name === 'package.json', packages: lockstepPackages(root, found[0].current) };
  const byNpm = npm.withRoot || npm.packages.length > 0;
  const byText = found.filter((f) => f.name !== 'package.json');
  const bumped = [...found.map((f) => f.name), ...npm.packages.map((p) => p.name)];
  if (byNpm && fs.existsSync(path.join(root, 'package-lock.json'))) bumped.push('package-lock.json');

  const range = defaultRange(root);
  let byIssue;
  try {
    byIssue = commitsByIssue(range, root);
  } catch {
    throw new ReleaseError(`git cannot read the range ${range} in ${root}; nothing was written.`);
  }
  for (const n of pending ?? []) if (!byIssue.has(n)) byIssue.set(n, [PENDING]);
  // A release commit below a later caller commit is one GitHub refuses the job's token.
  if (pending === null && callerPending(root)) {
    throw new ReleaseError(`changes to ${CALLER} are not committed; commit the caller before the release commit; nothing was written.`);
  }
  // The commit links are relative and need no remote; the handle needs a
  // GitHub one, and without it the entry simply carries no attribution.
  const slug = repoSlug(root);
  const cache = new Map();
  const text = fs.readFileSync(logFile, 'utf8');
  let byLine;
  try {
    byLine = commitsByLine(logFile, root);
  } catch {
    throw new ReleaseError(`git cannot blame CHANGELOG.md in ${root}; nothing was written.`);
  }
  // A kept entry takes no line's commit: its link waits for the release that moves it.
  for (const e of parseEntries(text)) {
    if (e.kind !== 'unreleased') continue;
    if (keep.has(leadIssue(e))) byLine.delete(e.line);
    else if (pending !== null && !byLine.has(e.line)) byLine.set(e.line, PENDING);
  }
  // A pending link stands for the work commit not made yet, so it has no author to thank.
  const thanks = thanksResolver(root, slug, cache);
  const filled = fill(text, {
    byIssue,
    byLine,
    resolve: (sha) => (sha === PENDING ? null : thanks(sha)),
  });

  // fill() hands the file back joined with its one dominant line ending, so
  // that answer is read off its output rather than decided a second time.
  const eol = filled.text.includes('\r\n') ? '\r\n' : '\n';
  const result = moveUnreleased(filled.text.split(eol), { version, date, keep });

  // A moved entry with no link is one the commit-link lint refuses the release commit.
  const unlinked = [...new Set(filled.unmatched)].filter((n) => !keep.has(n)).map((n) => `#${n}`);
  if (unlinked.length > 0) {
    throw new ReleaseError(`${andList(unlinked)} ${unlinked.length === 1 ? 'has' : 'have'} no closing commit in ${range} and no committed [Unreleased] line to link: commit the entry with its code, or add a "Fixes #N" trailer; nothing was written.`);
  }
  await refuseUnpassed([...new Set(filled.fromLine)], root);
  const warnings = result.strays.map((n) => `--keep #${n} matches no [Unreleased] entry.`);

  // `before` (the beforeRelease hooks) gates every write; npm goes first: it is
  // the write that can still fail, and then nothing else is written.
  const files = [...bumped, 'CHANGELOG.md'];
  let saved = [];
  if (!dryRun) {
    if (before() !== 0) return null;
    saved = snapshot(root, files);
    if (byNpm) npmVersion(root, version, npm);
    for (const f of byText) fs.writeFileSync(f.file, bumpVersion(f.text, f.current, version));
    fs.writeFileSync(logFile, result.lines.join(eol));
  }
  return {
    bumped, files, saved, moved: result.moved, kept: result.kept, warnings,
  };
};

/**
 * The release's files made (release), its refusal or its warnings and outcome said.
 * @param {string} root - the repo root
 * @param {object} options - release's
 * @param {function(string): void} say - the ship's line
 * @returns {Promise<{outcome: 'written'|'refused'|'held', files: string[], undo: function(): void}>} `held` when `before`
 *   answered non-zero, nothing written; `files` each file the release writes, by path from the root; `undo`
 *   puts each back as it was before the write (none for a dry run)
 */
const releaseFiles = async (root, options, say) => {
  const none = { files: [], undo: () => {} };
  let result;
  try {
    result = await release(root, options);
  } catch (err) {
    if (!(err instanceof ReleaseError)) throw err;
    say(err.message);
    return { outcome: 'refused', ...none };
  }
  if (result === null) return { outcome: 'held', ...none };
  for (const warning of result.warnings) say(warning);
  const what = `${options.version} (${result.bumped.join(', ')}): ${result.moved} entries`;
  const kept = `${result.kept} kept under [Unreleased]`;
  say(options.dryRun ? `dry run: would release ${what} to move, ${kept}` : `released ${what} moved, ${kept}`);
  return { outcome: 'written', files: result.files, undo: () => putBack(result.saved) };
};

module.exports = {
  VERSION_FILES, treeVersion, releaseFiles, bumpVersion,
};
