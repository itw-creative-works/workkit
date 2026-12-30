// Which paths the runner takes as a suite, and which folders make one a nested
// package's, for its walk (lib/suites.js) and safety:proof-guard, so the two never
// disagree. It imports nothing, since a hooks module file may import no Node
// built-in. The door does not re-export it.

// The code of the error the walk ends on where git gives it no answer, the words in its `reason`: it tells the kit's
// workflow/cloud/where.js that error from a bug.
export const GIT_FAILED = 'WORKKIT_GIT_FAILED';

// A suite's file name.
export const SUITE_NAME = /\.test\.[cm]?js$/;

/**
 * Whether the walk skips a file or folder by its name: `node_modules`, or a
 * name starting with `.` or `_`.
 * @param {string} name one part of a path
 * @returns {boolean}
 */
export const skipsName = (name) => name === 'node_modules' || name.startsWith('.') || name.startsWith('_');

/**
 * Whether the rule takes a path from the start folder, `/` between its parts:
 * its file name is a suite's and no part is one the walk skips. The nested
 * package read (packageFolders) and the git-ignore read are the caller's.
 * @param {string} rel the path from the folder the runner starts in
 * @returns {boolean}
 */
export const isSuitePath = (rel) => SUITE_NAME.test(rel) && !rel.split('/').some(skipsName);

/**
 * The folders between the start folder and a path, `/` between its parts, whose
 * package.json would make the path a nested package's, which the walk never
 * enters. A path ending in `/` is a folder, itself among them.
 * @param {string} rel the path from the folder the runner starts in
 * @returns {string[]} each folder's path from the start folder, outermost first
 */
export const packageFolders = (rel) => rel.split('/').slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join('/'));
