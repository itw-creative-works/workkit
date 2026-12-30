// Suite discovery for the kit's runner (test/run.js) and `workkit tools`
// (test/tools.js): the suites under the start folder, by the suite rule
// (suite-rule.js), the nested-package rule and git's ignore rule.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run } from './spawn.js';
import {
  GIT_FAILED, SUITE_NAME, packageFolders, skipsName,
} from './suite-rule.js';

// The width a run takes with no `--pool`, the most suites, or packages at a workspace root, it runs
// at once, and the workers all runs on the computer share (share.js): a core left for everything else.
export const POOL = Math.max(1, os.availableParallelism() - 1);

// What git says, under LC_ALL=C, when the folder is in no work tree.
const NO_WORK_TREE = /^fatal: (not a git repository|this operation must be run in a work tree)/m;

// The error of a git call that gave no answer, which stops the run.
const gitError = (reason) => Object.assign(new Error(`findSuites: git ${reason}`), { code: GIT_FAILED, reason });

// One git call in <root> under LC_ALL=C; null with no git on the PATH.
const gitIn = (root, verb, args) => {
  let res;
  try {
    res = run('git', [verb, ...args], { cwd: root, env: { ...process.env, LC_ALL: 'C' } });
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
  if (res.timedOut) throw gitError(`${verb} timed out in ${root}`);
  return res;
};

const gitFailed = (root, verb, res) => gitError(`${verb} failed in ${root}: ${res.stderr.trim() || `exit ${res.status}`}`);

// Git's answer on <rel>, a path from <root>: exit 0 when git ignores it or a
// folder it sits in, 1 when not; null with no git on the PATH.
const checkIgnore = (root, rel) => gitIn(root, 'check-ignore', ['-q', '--', rel]);

// What git ignores under <root>: paths from <root> with `/` between parts, a
// wholly ignored folder ending in `/` (`./` when <root> is in one, asked first,
// since the listing fails below an ignored folder's top). None outside a work
// tree, or with no git on the PATH.
const ignoredUnder = (root) => {
  const asked = checkIgnore(root, '.');
  if (asked === null) return new Set();
  if (asked.status === 0) return new Set(['./']);
  if (asked.status !== 1) {
    if (NO_WORK_TREE.test(asked.stderr)) return new Set();
    throw gitFailed(root, 'check-ignore', asked);
  }
  const listed = gitIn(root, 'ls-files', ['--others', '--ignored', '--exclude-standard', '--directory', '-z']);
  if (listed.status !== 0) throw gitFailed(root, 'ls-files', listed);
  return new Set(listed.stdout.split('\0').filter(Boolean));
};

// Whether git ignores a named <rel>. A git exit but 0 or 1 here (a path through a
// link, into a submodule) answers no, since ignoredUnder asked first; a timeout still stops the run.
const namedIgnored = (root, rel) => checkIgnore(root, rel)?.status === 0;

// Whether <rel> is <keep>, under it, or a folder on the way to it; every path when <keep> is ''.
const onWay = (keep, rel) => keep === '' || rel === keep || rel.startsWith(`${keep}/`) || keep.startsWith(`${rel}/`);

// The suites under <root>, kept to <keep> (a path from <root> with `/` between
// parts, '' for all), skipping what <ignored> holds and what the name rules skip.
const walkSuites = (root, keep, ignored) => {
  const out = [];
  // Whether a folder on the way to <rel> holds a package.json, each folder read once.
  const held = new Map();
  const inPackage = (rel) => packageFolders(rel).some((folder) => {
    if (!held.has(folder)) held.set(folder, fs.existsSync(path.join(root, folder, 'package.json')));
    return held.get(folder);
  });
  const walk = (dir, rel) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const { name } = entry;
      if (skipsName(name)) continue;
      const full = path.join(dir, name);
      const relPath = rel ? `${rel}/${name}` : name;
      if (!onWay(keep, relPath)) continue;
      if (entry.isDirectory()) {
        if (!ignored.has(`${relPath}/`) && !inPackage(`${relPath}/`)) walk(full, relPath);
      } else if (SUITE_NAME.test(name) && !ignored.has(relPath)) {
        out.push(full);
      }
    }
  };
  walk(root, '');
  return out;
};

/**
 * A suite's printed name: its path from <root> with `/` between parts, on
 * every platform.
 * @param {string} root the folder the runner starts in
 * @param {string} file the suite's absolute path
 * @param {object} [paths] the `node:path` flavor to read both with (`path.win32` for Windows)
 * @returns {string}
 */
export const suiteName = (root, file, paths = path) => paths.relative(root, file).split(paths.sep).join('/');

/**
 * Every suite under <root>: a `*.test.js`, `*.test.mjs` or `*.test.cjs` file
 * in any folder, never in `node_modules`, a file or folder whose name starts
 * with `.` or `_`, a folder below <root> holding its own package.json (a nested
 * package, which runs its own suites), or a file git ignores. A <named> path
 * git ignores adds its suites by every rule but that one; <root> itself adds none.
 * @param {string} root the folder the runner starts in
 * @param {string[]} [named] absolute paths inside <root>, as a run names them
 * @returns {string[]} absolute paths, sorted
 */
export const findSuites = (root, named = []) => {
  const ignored = ignoredUnder(root);
  if (ignored.has('./')) return [];
  const kept = named.map((at) => suiteName(root, at)).filter((rel) => rel !== '' && namedIgnored(root, rel));
  const found = [walkSuites(root, '', ignored), ...kept.map((rel) => walkSuites(root, rel, new Set()))];
  return [...new Set(found.flat())].sort();
};
