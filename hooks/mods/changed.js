/**
 * hooks/mods/changed.js: the files a repo's working tree changed since a
 * moment, read off disk: what safety:script-write checks after a Bash call,
 * and the one export another plugin calls with its own start time to run its
 * own write checks on the same files; and the top of `.workkit/` changed since
 * then, which git ignores (docs/hooks.md § safety:script-write).
 */

import { SESSION_NAME, STATE_DIR } from './settings.js';

/** The capture file's path from its repo root. */
export const CAPTURE_PATH = '.workkit/capture.md';

// Prints the change time (ctime, epoch ms), or null, of each NUL-separated path on its stdin: `stat` answers none.
const CHANGE_TIMES = "const fs = require('fs');"
  + ' const at = (p) => { try { return fs.lstatSync(p).ctimeMs; } catch { return null; } };'
  + " process.stdout.write(JSON.stringify(fs.readFileSync(0, 'utf8').split('\\0').map(at)));";

// The kit files git ignores that a write check still judges: the capture file and each work folder's
// session queue, every folder of the state folder asked, since stat drops one with no session.md.
const keptIgnored = async (io, root) => [
  CAPTURE_PATH, ...(await io.list(`${root}/${STATE_DIR}`)).map((name) => `${STATE_DIR}/${name}/${SESSION_NAME}`),
];

// One program's stdout, run in `cwd`; a run that failed is a throw.
async function outputOf(io, cwd, argv, init = {}) {
  const run = await io.run(argv, { cwd, ...init });
  if (run.exitCode !== 0) {
    throw new Error(`${argv[0]} ${argv[1]} failed in ${cwd}: ${String(run.stderr ?? '').trim() || `exit ${run.exitCode}`}`);
  }
  return run.stdout;
}

// The NUL-separated paths one git listing prints in `root`.
const listed = async (io, root, argv) => (await outputOf(io, root, argv)).split('\0').filter(Boolean);

// Each folder a relative path sits in, from the top ('') to its own.
const foldersOf = (rel) => rel.split('/').map((_, i, parts) => parts.slice(0, i).join('/'));

// The paths among `rels`, each last modified before `ms`, put under `top` at or after it. A move keeps the modified
// time, but sets the change time of the file, or of the folder it came in. It also changes the folder it lands in,
// so only the older entries of a folder changed since are asked, and with none no program starts.
async function movedIn(io, top, rels, ms) {
  const folders = [...new Set(rels.flatMap(foldersOf))];
  const stats = await Promise.all(folders.map((folder) => io.stat(folder ? `${top}/${folder}` : top)));
  const changed = new Set(folders.filter((_, i) => stats[i]?.mtimeMs >= ms));
  const asked = [...rels, ...folders.filter((folder) => folder && !changed.has(folder))]
    .filter((rel) => changed.has(foldersOf(rel).at(-1)));
  if (asked.length === 0) return [];
  const times = JSON.parse(await outputOf(io, top, ['node', '-e', CHANGE_TIMES], { stdin: asked.join('\0') }));
  const moved = new Set(asked.filter((_, i) => times[i] >= ms));
  return rels.filter((rel) => [rel, ...foldersOf(rel)].some((at) => moved.has(at)));
}

// The paths among `rels` under `top` whose stat `counts`, modified at or after `ms` or moved in then, in their order.
async function changedIn(io, top, rels, ms, counts) {
  const stats = await Promise.all(rels.map((rel) => io.stat(`${top}/${rel}`)));
  const since = (isAfter) => rels.filter((_, i) => stats[i] && counts(stats[i]) && (stats[i].mtimeMs >= ms) === isAfter);
  const changed = new Set([...since(true), ...await movedIn(io, top, since(false), ms)]);
  return rels.filter((rel) => changed.has(rel));
}

/**
 * The repo-relative paths under `root` changed at or after `ms`: git's
 * modified and untracked files (`git ls-files -m -o --exclude-standard`), its
 * staged ones (`git diff --cached --name-only`, so a file written and staged
 * in one call is seen) and the ignored kit files a write check judges (the capture file, each work
 * folder's session.md), each once, kept where it is there and was modified at or after `ms`, or moved in
 * then with an older modified time, in path order. A listing git refuses, or a failed read of the change times, is a throw.
 * @param {{run: function, stat: function, list: function}} io `run(argv, { cwd, stdin })`, `stat(path)` (`{ kind, mtimeMs }` or null), `list(path)`
 * @param {string} root the repo root
 * @param {number} ms the moment, epoch ms
 * @returns {Promise<string[]>}
 */
export async function changedSince(io, root, ms) {
  // -z keeps each name as it is, never quoted.
  const [worked, staged, kept] = await Promise.all([
    listed(io, root, ['git', 'ls-files', '-z', '-m', '-o', '--exclude-standard']),
    listed(io, root, ['git', 'diff', '--cached', '--name-only', '-z']),
    keptIgnored(io, root),
  ]);
  return changedIn(io, root, [...new Set([...worked, ...staged, ...kept])].sort(), ms, (stat) => stat.kind !== 'dir');
}

/**
 * The names at the top of a repo's `.workkit/`, files and folders, modified at
 * or after `ms` or moved in then, in name order: git ignores the folder, so changedSince lists
 * none of them. A folder counts when an entry was made or removed directly in it.
 * @param {{run: function, list: function, stat: function}} io `list(path)` (the names in a folder, [] for none), `run` and `stat` as changedSince takes them
 * @param {string} root the repo root
 * @param {number} ms the moment, epoch ms
 * @returns {Promise<string[]>}
 */
export async function workkitTopSince(io, root, ms) {
  return changedIn(io, `${root}/.workkit`, await io.list(`${root}/.workkit`), ms, () => true);
}
