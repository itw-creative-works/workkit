#!/usr/bin/env node
/* eslint-disable no-console */
// The ship's publish plan: which packages of a repo go to npm, in which order,
// and which are skipped and why (the rules and the lines: workflow/README.md,
// `ship/plan.js`). Workspace packages are read from their own package.json files, never through
// `npm query .workspace`, which answers nothing before `npm install`. The
// library release.js, publish.js and lib/workspaces.js require, with how the
// first two name npm's end; publish.js does the publishing. The release-taken
// hook imports skipReason.
// Run from the repo root: workkit ship plan [--dir <root>]

const fs = require('fs');
const path = require('path');
const { isSemver } = require('./semver');
const { endOf } = require('../lib/say');
const { expandWorkspaces, PlanError } = require('../lib/expand-workspaces');

const DEP_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
/** How an npm call ended, for a line that names it (`endOf` in lib/say.js). */
const npmEnd = (res) => `npm ${endOf(res)}`;

/**
 * Read a JSON object from a file, refusing one that does not parse, or parses
 * to something that is not an object, rather than reading it as absent.
 */
const readJson = (file) => {
  let value;
  try {
    value = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    throw new PlanError(`publish-plan: ${file} does not parse as JSON, so no plan was made.`);
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new PlanError(`publish-plan: ${file} does not hold a JSON object, so no plan was made.`);
  }
  return value;
};

/**
 * The names a parsed package.json depends on, across every DEP_FIELDS field.
 * @param {object} pkg the parsed package.json
 * @returns {string[]} the dependency names, a name in two fields listed twice
 */
const depNamesOf = (pkg) => DEP_FIELDS.flatMap((field) => Object.keys(pkg[field] || {}));

/** Why a package is not a candidate, or null when it is one. */
const skipReason = (pkg) => {
  if (!('private' in pkg)) return 'private absent';
  if (pkg.private !== false) return 'private';
  if (pkg.files == null && pkg.publishConfig == null) return 'no publish signal';
  return null;
};

/** The candidates in publish order: dependencies first, ties by name. */
const order = (candidates) => {
  const byName = new Map(candidates.map((c) => [c.name, c]));
  const needs = new Map(candidates.map((c) => [
    c.name,
    new Set(depNamesOf(c.pkg).filter((n) => byName.has(n))),
  ]));

  const done = [];
  const left = new Set([...byName.keys()].sort());
  while (left.size > 0) {
    const ready = [...left].find((name) => [...needs.get(name)].every((dep) => !left.has(dep)));
    if (ready === undefined) throw new PlanError(`publish-plan: the workspaces depend on each other in a cycle, ${findCycle(left, needs)}, so they have no publish order.`);
    left.delete(ready);
    done.push(byName.get(ready));
  }
  return done;
};

/** One cycle among the packages left unordered, spelled `a -> b -> a`. */
const findCycle = (left, needs) => {
  const stack = [];
  const seen = new Set();
  const walk = (name) => {
    const at = stack.indexOf(name);
    if (at !== -1) return [...stack.slice(at), name].join(' -> ');
    if (seen.has(name)) return null;
    seen.add(name);
    stack.push(name);
    for (const dep of [...needs.get(name)].filter((n) => left.has(n)).sort()) {
      const found = walk(dep);
      if (found) return found;
    }
    stack.pop();
    return null;
  };
  for (const name of left) {
    const found = walk(name);
    if (found) return found;
  }
  // Unreachable: every package left has an unfinished dependency that is
  // itself left, so a walk along them must revisit one.
  throw new Error('publish-plan: no cycle found among packages with no order');
};

/**
 * The publish plan for a repo.
 * @param {string} root - the repo root holding the package.json
 * @returns {{publish: Array<{name: string, version: string, scoped: boolean}>, skip: Array<{name: string, version: string, reason: string}>, notes: string[], workspaces: boolean}}
 *   `notes` are the stderr lines a plan that stands still owes (a pattern that matched nothing);
 *   `workspaces` is whether the root declares them, which is how its packages publish
 * @throws {PlanError} when the plan cannot be made, its message the line to print
 */
const plan = (root) => {
  const rootFile = path.join(root, 'package.json');
  if (!fs.existsSync(rootFile)) throw new PlanError(`publish-plan: no package.json at ${root}, so there is nothing to plan.`);
  const rootPkg = readJson(rootFile);
  const notes = [];

  // The packages: the root alone, or every workspace package and never the root.
  const files = rootPkg.workspaces === undefined
    ? [rootFile]
    : expandWorkspaces(root, rootPkg.workspaces, notes).map((dir) => path.join(dir, 'package.json'));

  const candidates = [];
  const skip = [];
  for (const file of files) {
    const pkg = file === rootFile ? rootPkg : readJson(file);
    const where = path.relative(root, path.dirname(file)) || '.';
    const reason = skipReason(pkg);
    if (reason) {
      skip.push({ name: pkg.name || where, version: pkg.version || '-', reason });
      continue;
    }
    if (!pkg.name || !pkg.version) {
      throw new PlanError(`publish-plan: the package at ${where} has no name or no version, so it cannot be published.`);
    }
    if (!isSemver(pkg.version)) {
      throw new PlanError(`publish-plan: ${pkg.name} has the version ${pkg.version}, which is not a semver version.`);
    }
    const twin = candidates.find((c) => c.name === pkg.name);
    if (twin) throw new PlanError(`publish-plan: two packages are named ${pkg.name} (${twin.where} and ${where}), so no plan was made.`);
    candidates.push({ name: pkg.name, version: pkg.version, where, pkg });
  }

  return {
    publish: order(candidates).map((c) => ({ name: c.name, version: c.version, scoped: c.name.startsWith('@') })),
    skip: skip.sort((a, b) => (a.name < b.name ? -1 : 1)),
    notes,
    workspaces: rootPkg.workspaces !== undefined,
  };
};

/**
 * The CLI's arguments, shared with publish.js: the root `--dir` names, else
 * the current folder. Any other argument is refused, so a flag meant for
 * another command never runs this one silently.
 * @param {string[]} argv - the arguments after the script
 * @returns {{code: number}|{root: string}} the usage exit code, or the root
 */
const rootArg = (argv) => {
  let dir;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] !== '--dir') {
      console.error(`publish-plan: ${argv[i]} is not an argument this command takes; it takes only --dir <root>.`);
      return { code: 2 };
    }
    dir = argv[i + 1];
    if (dir === undefined || dir.startsWith('--')) {
      console.error('publish-plan: --dir needs a value.');
      return { code: 2 };
    }
    i += 1;
  }
  return { root: path.resolve(dir || process.cwd()) };
};

/**
 * The CLI's other shared half: make the plan of `root` and print its lines.
 * @param {string} root
 * @param {function(string): void} say - the caller's line, for the refusal and the notes
 * @param {function(string): void} print - the caller's line, for each `publish` and `skip` line
 * @returns {{code: number, result?: object}} the exit code, and on 0 the plan,
 *   for publish.js to publish
 */
const report = (root, say, print) => {
  let result;
  try {
    result = plan(root);
  } catch (err) {
    if (!(err instanceof PlanError)) throw err;
    say(err.message);
    return { code: 1 };
  }
  for (const note of result.notes) say(note);
  for (const p of result.publish) print(`publish ${p.name} ${p.version} ${p.scoped ? 'scoped' : 'unscoped'}`);
  for (const s of result.skip) print(`skip ${s.name} ${s.version} ${s.reason}`);
  return { code: 0, result };
};

if (require.main === module) {
  const arg = rootArg(process.argv.slice(2));
  // Set the code, never process.exit(): exiting discards console.log output
  // still buffered for a pipe.
  process.exitCode = arg.root === undefined
    ? arg.code
    : report(arg.root, (text) => console.error(text), (text) => console.log(text)).code;
}

module.exports = {
  plan, expandWorkspaces, depNamesOf, readJson, PlanError, rootArg, report, npmEnd, skipReason,
};
