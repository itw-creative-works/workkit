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

// The kit files git ignores that a write check still judges: the capture file and each work folder's
// session queue, every folder of the state folder asked, since stat drops one with no session.md.
const keptIgnored = async (io, root) => [
  CAPTURE_PATH, ...(await io.list(`${root}/${STATE_DIR}`)).map((name) => `${STATE_DIR}/${name}/${SESSION_NAME}`),
];

// The NUL-separated paths one git listing prints in `root`; a listing git refuses is a throw.
async function listed(io, root, argv) {
  const run = await io.run(argv, { cwd: root });
  if (run.exitCode !== 0) {
    throw new Error(`git ${argv[1]} failed in ${root}: ${String(run.stderr ?? '').trim() || `exit ${run.exitCode}`}`);
  }
  return run.stdout.split('\0').filter(Boolean);
}

/**
 * The repo-relative paths under `root` changed at or after `ms`: git's
 * modified and untracked files (`git ls-files -m -o --exclude-standard`), its
 * staged ones (`git diff --cached --name-only`, so a file written and staged
 * in one call is seen) and the ignored kit files a write check judges (the capture file, each work
 * folder's session.md), each once, kept where it is there and its modified time is at or after `ms`,
 * in path order. A listing git refuses is a throw.
 * @param {{run: function, stat: function, list: function}} io `run(argv, { cwd })`, `stat(path)` (`{ kind, mtimeMs }` or null), `list(path)`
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
  const rels = [...new Set([...worked, ...staged, ...kept])].sort();
  const stats = await Promise.all(rels.map((rel) => io.stat(`${root}/${rel}`)));
  return rels.filter((_, i) => stats[i] && stats[i].kind !== 'dir' && stats[i].mtimeMs >= ms);
}

/**
 * The names at the top of a repo's `.workkit/`, files and folders, modified at
 * or after `ms`, in name order: git ignores the folder, so changedSince lists
 * none of them. A folder counts when an entry was made or removed directly in it.
 * @param {{list: function, stat: function}} io `list(path)` (the names in a folder, [] for none) and `stat(path)`
 * @param {string} root the repo root
 * @param {number} ms the moment, epoch ms
 * @returns {Promise<string[]>}
 */
export async function workkitTopSince(io, root, ms) {
  const names = [...(await io.list(`${root}/.workkit`))].sort();
  const stats = await Promise.all(names.map((name) => io.stat(`${root}/.workkit/${name}`)));
  return names.filter((_, i) => stats[i] && stats[i].mtimeMs >= ms);
}
