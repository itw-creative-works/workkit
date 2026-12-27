/* eslint-disable no-console */
// workflow/lib/workspaces.js: a repo's npm workspace packages and their links,
// read by the one expansion the publish plan uses (expand-workspaces.js), and
// the packages a package cannot see, which its record's tree id leaves out
// (treeId in tree-hash.js).
// Usage: const { packageGraphOf, excludedFor } = require('./workspaces');

const fs = require('fs');
const path = require('path');
const { expandWorkspaces, PlanError } = require('./expand-workspaces');
const { depNamesOf } = require('./dep-names');
const { readJson } = require('../ship/plan');
const { relSlashed } = require('./platform');

/**
 * Whether folder `outer` is `inner` or holds it.
 * @param {string} outer a folder relative to the root, `.` the root
 * @param {string} inner a file or folder relative to the root
 * @returns {boolean}
 */
const holds = (outer, inner) => outer === '.' || outer === inner || inner.startsWith(`${outer}/`);

/**
 * The workspace packages the root package.json declares, expanded by
 * expand-workspaces.js, each with the workspace packages it depends on.
 * @param {string} root the repo root
 * @returns {Array<{name: string, dir: string, deps: string[]}>} `dir` relative
 *   to the root, `deps` the workspace package names it depends on; [] with no `workspaces`
 * @throws {PlanError} a package.json or a pattern plan.js refuses, its message plan.js's
 */
const packageGraphOf = (root) => {
  const rootFile = path.join(root, 'package.json');
  if (!fs.existsSync(rootFile)) return [];
  const { workspaces } = readJson(rootFile);
  const found = expandWorkspaces(root, workspaces, []).map((abs) => {
    const pkg = readJson(path.join(abs, 'package.json'));
    return { name: pkg.name, dir: relSlashed(root, abs), deps: depNamesOf(pkg) };
  });
  const names = new Set(found.map((p) => p.name));
  return found.map((p) => ({ ...p, deps: p.deps.filter((n) => names.has(n)) }));
};

/**
 * The workspace packages `pkg` neither is, holds, sits in, nor depends on
 * (directly or through other packages), less any holding a kept package's
 * folder: the folders its tree id leaves out.
 * @param {string} root the repo root
 * @param {string} pkg a package folder relative to the root, `.` for the root
 * @returns {string[]} the package folders, sorted; [] for `.` or a PlanError, its message on stderr
 */
const excludedFor = (root, pkg) => {
  if (pkg === '.') return [];
  let packages;
  let ownDeps = [];
  try {
    packages = packageGraphOf(root);
    const file = path.join(root, pkg, 'package.json');
    if (fs.existsSync(file)) ownDeps = depNamesOf(readJson(file));
  } catch (err) {
    if (!(err instanceof PlanError)) throw err;
    console.error(`workspaces: ${err.message.replace(/\.$/, '')}; ${pkg} keyed to the whole tree`);
    return [];
  }
  const byName = new Map(packages.map((p) => [p.name, p]));
  const near = packages.filter((p) => holds(p.dir, pkg) || holds(pkg, p.dir));
  const kept = new Set(near);
  const queue = [...ownDeps, ...near.flatMap((p) => p.deps)].filter((n) => byName.has(n));
  while (queue.length > 0) {
    const dep = byName.get(queue.pop());
    if (kept.has(dep)) continue;
    kept.add(dep);
    queue.push(...dep.deps);
  }
  // Dropping a folder drops every folder in it, so a package holding a kept one stays.
  const keptDirs = [...kept].map((p) => p.dir);
  return packages
    .filter((p) => !kept.has(p) && !keptDirs.some((dir) => holds(p.dir, dir)))
    .map((p) => p.dir)
    .sort();
};

module.exports = { packageGraphOf, excludedFor, holds };
