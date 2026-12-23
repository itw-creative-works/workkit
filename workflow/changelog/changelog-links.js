#!/usr/bin/env node
/* eslint-disable no-console */
// Fill in a CHANGELOG entry's generated metadata, the commit link and the
// contributor handle, matched through each commit's closing trailer (`Fixes`,
// `Closes` or `Resolves #N`, read by the commit gate's parser). The
// link shapes: `docs/project-state.md` § CHANGELOG entries. A `../..` link
// assumes a root CHANGELOG on a branch with no slash in its name.
//
// Run at release time, from the repo root:
//   node ~/.claude/workkit/changelog/changelog-links.js [--file CHANGELOG.md] [--range v3.1.0..HEAD] [--dry-run]

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('../lib/run');

// What an entry is, and what "already linked" means, come from lint.js,
// the same shapes the guards enforce. A second copy here would drift, and the
// two files would disagree about which entries still need filling.
const {
  COMMIT_RE, ISSUE_LINK_RE, META_RE, parseEntries, leadIssue,
} = require('./lint');

// What a repo is called comes from ../slug.js, the kit's one slug rule, for the
// same reason.
const { slugFromRemote } = require('../slug');
const { repoRoot } = require('../lib/git');
const { nativePath } = require('../lib/platform');

// Which issues a commit closes is the commit gate's read, so a trailer the gate
// accepts is one this backfill links.
const { closedIssues } = require('../../hooks/mods/commit-gate/checks.js');

// What a Claude identity is comes from safety:commit-attribution, so the thanks
// leave out the authors the commit check refuses.
const { claudeIdentity } = require('../../hooks/mods/commit-attribution.js');
const { attributionOff } = require('../../hooks/mods/settings.js');
const { settingsAt } = require('../lib/settings');

const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

/**
 * The origin remote's URL, or null when the repo has no origin remote.
 * @param {string} cwd repo directory
 * @returns {string|null}
 */
const originUrl = (cwd) => {
  try {
    return run('git', ['remote', 'get-url', 'origin'], cwd);
  } catch {
    return null;
  }
};

/**
 * owner/name for the origin remote, when that remote is on GitHub. The slug is
 * `slugFromRemote`, the kit's one rule; the GitHub check is this file's own,
 * since the links it builds are GitHub's and any other remote has none.
 * @param {string} cwd repo directory
 * @returns {string|null}
 */
const repoSlug = (cwd) => {
  const url = originUrl(cwd);
  if (url === null) return null;
  if (!/github\.com[:/]/i.test(url)) return null;
  return slugFromRemote(url);
};

/**
 * The default range: everything since the most recent tag, or all history in a
 * repo that has never been tagged.
 * @param {string} cwd repo directory
 * @returns {string}
 */
const defaultRange = (cwd) => {
  try {
    return `${run('git', ['describe', '--tags', '--abbrev=0'], cwd)}..HEAD`;
  } catch {
    return 'HEAD';
  }
};

/**
 * Map every issue closed in the range to the commits that closed it.
 * @param {string} range a git rev-range
 * @param {string} cwd repo directory
 * @returns {Map<string, string[]>} issue number → short shas, oldest first
 */
const commitsByIssue = (range, cwd) => {
  const log = run('git', ['log', range, '--format=%h%x1f%B%x1e'], cwd);
  const byIssue = new Map();
  for (const record of log.split('\x1e')) {
    const [sha, body] = record.split('\x1f');
    if (!sha || !body) continue;
    const seen = new Set();
    for (const n of closedIssues(body).map(String)) {
      if (seen.has(n)) continue;
      seen.add(n);
      if (!byIssue.has(n)) byIssue.set(n, []);
      byIssue.get(n).unshift(sha.trim());
    }
  }
  return byIssue;
};

/**
 * The commit each committed line of a file came from, by blame of the working
 * tree: a line not committed yet is absent, and `-M` follows a line moved
 * within the file back to the commit that wrote it.
 * @param {string} file the file, absolute or from `cwd`
 * @param {string} cwd repo directory
 * @returns {Map<number, string>} 1-based line number → short sha
 */
const commitsByLine = (file, cwd) => {
  // A file git does not track yet has no committed line.
  if (run('git', ['ls-files', '--', file], cwd) === '') return new Map();
  const full = new Map();
  for (const line of run('git', ['blame', '-M', '--porcelain', '--', file], cwd).split('\n')) {
    const head = /^([0-9a-f]{40}) \d+ (\d+)/.exec(line);
    if (head && !/^0+$/.test(head[1])) full.set(Number(head[2]), head[1]);
  }
  if (full.size === 0) return full;
  // The shas go on stdin: hundreds of them as arguments would pass Windows' command-line cap.
  const shas = execFileSync('git', ['log', '--no-walk=unsorted', '--format=%H %h', '--stdin'], {
    cwd, input: [...new Set(full.values())].join('\n'), encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'],
  }).trim();
  const short = new Map(shas.split('\n').map((l) => l.split(' ')));
  return new Map([...full].map(([n, sha]) => [n, short.get(sha)]));
};

/**
 * The GitHub login that authored a commit, or null when it cannot be resolved
 * (no `gh`, no network, an unauthenticated machine, an unmatched email).
 * @param {string} slug owner/name
 * @param {string} sha
 * @param {string} cwd repo directory
 * @param {Map<string, string|null>} cache
 * @returns {string|null}
 */
const authorHandle = (slug, sha, cwd, cache) => {
  if (cache.has(sha)) return cache.get(sha);
  let handle = null;
  try {
    const out = run('gh', ['api', `repos/${slug}/commits/${sha}`, '--jq', '.author.login'], cwd);
    handle = out && out !== 'null' ? out : null;
  } catch {
    handle = null;
  }
  cache.set(sha, handle);
  return handle;
};

/**
 * The `resolve` fill takes, for both of its callers: a commit's GitHub login
 * by authorHandle, none with no slug, and none for a commit whose git author
 * is a Claude identity where the repo's merged settings turn
 * `commit.attribution` off, read from git alone and never put in the cache,
 * so it is no unresolved handle.
 * @param {string} root repo directory
 * @param {string|null} slug owner/name, null for a repo with no GitHub origin
 * @param {Map<string, string|null>} cache authorHandle's cache
 * @returns {(sha: string) => string|null}
 */
const thanksResolver = (root, slug, cache) => {
  if (!slug) return () => null;
  const off = attributionOff(settingsAt(root));
  return (sha) => {
    if (off) {
      const [name, email] = run('git', ['show', '-s', '--format=%an%x1f%ae', sha], root).split('\x1f');
      if (claudeIdentity({ name, email })) return null;
    }
    return authorHandle(slug, sha, root, cache);
  };
};

/**
 * Rewrite the entries that are missing their generated metadata. Only entries
 * the parser reports under `[Unreleased]` are candidates: a raw line-walk would
 * also corrupt a fenced example and a released entry whose issue recurs.
 * An entry links to the commits closing its issue, else to the commit `byLine`
 * gives for its line: the one that carried a code-only item's code.
 * @param {string} text the CHANGELOG
 * @param {object} ctx { byIssue, byLine: commitsByLine's map, none by default, resolve }
 * @returns {{text: string, filled: number, unmatched: string[], fromLine: string[]}}
 *   `fromLine` names each issue linked through `byLine`, no closing commit found
 */
const fill = (text, { byIssue, byLine = new Map(), resolve }) => {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  // The file's dominant line ending, detected once and used for the one join
  // below. A CRLF file must come back CRLF, not silently rewritten line by
  // line to LF.
  const crlf = (text.match(/\r\n/g) || []).length;
  const eol = crlf > lines.length - 1 - crlf ? '\r\n' : '\n';
  const contributors = new Set();
  const unmatched = [];
  const fromLine = [];
  let filled = 0;

  for (const entry of parseEntries(text)) {
    if (entry.kind !== 'unreleased') continue;

    const index = entry.line - 1;
    const line = lines[index];
    // Already linked means a commit link in the generated metadata run, the
    // lint's own anchor: a commit-shaped string in the prose must not suppress
    // the fill.
    const meta = META_RE.exec(entry.prose);
    if (meta && COMMIT_RE.test(meta[0])) continue;

    // Only an entry opening with its issue link is for that issue: a link in
    // the prose of a `(no issue)` entry is not one to fill after.
    const n = leadIssue(entry);
    if (n === null) continue;

    const byLineOnly = !byIssue.has(n) && byLine.has(entry.line);
    const shas = byIssue.get(n) || (byLineOnly ? [byLine.get(entry.line)] : []);
    if (shas.length === 0) {
      // No commit in this range closed it, and no commit wrote its line.
      // Reported, never silently passed.
      unmatched.push(n);
      continue;
    }
    if (byLineOnly) fromLine.push(n);

    // Relative link: GitHub resolves it against the blob path, so the repo URL
    // never appears in the file and a fork's CHANGELOG points at the fork.
    const links = shas.map((sha) => `[\`${sha}\`](../../commit/${sha})`).join(' ');
    const handles = [...new Set(shas.map(resolve).filter(Boolean))];
    handles.forEach((h) => contributors.add(h));
    // A shortcut reference, one definition at the bottom. An entry that already
    // carries its attribution keeps it, and a second is never appended.
    const thanks = handles.length && !(meta && /Thanks\s+\[/.test(meta[0]))
      ? ` Thanks ${handles.map((h) => `[@${h}]`).join(' ')}!`
      : '';

    // The opening link leads the line too, so its end is where the links go.
    const issue = ISSUE_LINK_RE.exec(line);
    const at = issue.index + issue[0].length;
    lines[index] = `${line.slice(0, at)} ${links}${thanks}${line.slice(at)}`;
    filled++;
  }

  return {
    text: defineContributors(lines, contributors).join(eol), filled, unmatched, fromLine,
  };
};

const CONTRIBUTORS_HEADING = '## Contributors';
const DEFINITION_RE = /^\[@([^\]]+)\]:\s*(\S.*)$/;

/**
 * Rebuild the Contributors section at the bottom of the file: a visible roll of
 * everyone credited above, followed by the one `[@who]: url` definition each
 * that makes every `Thanks [@who]!` in the file a link.
 *
 * Idempotent (rebuilding an unchanged file reproduces it byte for byte), and
 * an existing definition's URL is carried over rather than regenerated, so a
 * hand-edited one survives.
 * @param {string[]} lines the file, already rewritten
 * @param {Set<string>} handles every handle referenced
 * @returns {string[]}
 */
const defineContributors = (lines, handles) => {
  let out = lines.slice();

  // Only the tail is rewritten, so a definition inside an earlier fenced
  // example survives.
  let cut = out.length;
  // Search from the end, and accept only a heading whose whole remainder is
  // this section's shape: a `## Contributors` inside a fenced example would
  // otherwise cut every released section below it.
  let headingAt = -1;
  for (let i = out.length - 1; i >= 0; i--) {
    if (out[i].trim().toLowerCase() !== CONTRIBUTORS_HEADING.toLowerCase()) continue;
    const ours = out.slice(i + 1).every(
      (l) => l.trim() === '' || /^-\s+\[@[^\]]+\]\s*$/.test(l) || DEFINITION_RE.test(l),
    );
    if (ours) headingAt = i;
    break;
  }
  if (headingAt !== -1) {
    cut = headingAt;
  } else {
    // The shape before this section existed: bare definitions at the very end.
    while (cut > 0 && (out[cut - 1].trim() === '' || DEFINITION_RE.test(out[cut - 1]))) cut--;
  }

  // Markdown labels are case-insensitive, so `[@Who]:` already defines `who`.
  const people = new Map();
  for (const line of out.slice(cut)) {
    const match = DEFINITION_RE.exec(line);
    if (match) people.set(match[1].toLowerCase(), { handle: match[1], url: match[2].trim() });
  }
  for (const handle of handles) {
    if (!people.has(handle.toLowerCase())) {
      people.set(handle.toLowerCase(), { handle, url: `https://github.com/${handle}` });
    }
  }
  if (people.size === 0) return lines;

  const roll = [...people.values()].sort((a, b) => a.handle.toLowerCase().localeCompare(b.handle.toLowerCase()));

  out = out.slice(0, cut);
  while (out.length && out[out.length - 1].trim() === '') out.pop();
  // The rule above the heading belongs to this section. Drop it too, or every
  // rebuild would stack another one. Only when the section was actually there:
  // a CHANGELOG whose last content line is its own `---` would otherwise lose
  // it, silently and permanently, on the first backfill.
  if (headingAt !== -1 && out[out.length - 1] === '---') {
    out.pop();
    while (out.length && out[out.length - 1].trim() === '') out.pop();
  }

  out.push('', '---', '', CONTRIBUTORS_HEADING, '');
  out.push(...roll.map((p) => `- [@${p.handle}]`));
  // The blank line matters: a definition placed directly under a bullet is
  // absorbed as that paragraph's lazy continuation, and every reference it
  // defines then renders as literal text.
  out.push('');
  out.push(...roll.map((p) => `[@${p.handle}]: ${p.url}`));
  out.push('');
  return out;
};

const main = (argv) => {
  let badFlag = null;
  const flag = (name, fallback) => {
    const at = argv.indexOf(name);
    if (at === -1) return fallback;
    const value = argv[at + 1];
    // A flag with nothing after it would otherwise reach path.resolve or git as
    // undefined and surface as a raw stack trace instead of the typo it is.
    if (value === undefined || value.startsWith('--')) badFlag = name;
    return value;
  };

  const root = repoRoot(process.cwd());
  if (root === null) {
    console.error('changelog-links: not a git repository.');
    return 1;
  }

  const fileArg = flag('--file', 'CHANGELOG.md');
  const rangeArg = flag('--range', null);
  if (badFlag) {
    console.error(`changelog-links: ${badFlag} needs a value.`);
    return 2;
  }

  const file = path.resolve(root, fileArg);
  if (!fs.existsSync(file)) {
    console.error(`changelog-links: no CHANGELOG at ${nativePath(file)}.`);
    return 1;
  }

  // Two distinct failures, two distinct messages: no origin remote at all
  // (add one) versus an origin that is not GitHub-shaped (nothing to link to).
  if (originUrl(root) === null) {
    console.error('changelog-links: this repo has no origin remote; nothing to link to.');
    return 1;
  }
  const slug = repoSlug(root);
  if (!slug) {
    console.error('changelog-links: origin is not a GitHub remote; nothing to link to.');
    return 1;
  }

  const range = rangeArg || defaultRange(root);
  let byIssue;
  try {
    byIssue = commitsByIssue(range, root);
  } catch {
    console.error(`changelog-links: git cannot read the range ${range}.`);
    return 1;
  }
  const cache = new Map();
  const text = fs.readFileSync(file, 'utf8');
  const result = fill(text, { byIssue, resolve: thanksResolver(root, slug, cache) });

  // An unmatched entry is the "you forgot the Fixes #N trailer" signal, the
  // one thing that leaves an entry unlinkable, so it is never passed in silence.
  for (const issue of new Set(result.unmatched)) {
    console.log(`changelog-links: #${issue} has no closing commit in ${range}; add a "Fixes #${issue}" trailer, or link it by hand.`);
  }

  if (result.filled === 0) {
    console.log(`changelog-links: nothing to fill in (range ${range}).`);
    return 0;
  }

  if (argv.includes('--dry-run')) {
    console.log(`changelog-links: would fill ${result.filled} entries (range ${range}).`);
    return 0;
  }

  fs.writeFileSync(file, result.text);
  console.log(`changelog-links: filled ${result.filled} entries from ${range}.`);
  if ([...cache.values()].some((h) => h === null)) {
    console.log('changelog-links: some handles could not be resolved; commit links landed without attribution.');
  }
  return 0;
};

if (require.main === module) {
  // Set the code, never process.exit(): exiting discards console.log output
  // still buffered for a pipe.
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  repoSlug, commitsByIssue, commitsByLine, authorHandle, thanksResolver, fill, defaultRange, defineContributors,
};
