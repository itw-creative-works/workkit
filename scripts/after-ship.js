#!/usr/bin/env node
// scripts/after-ship.js: the kit repo's own afterShip hook (its .workkit/settings.json),
// no verb. On a versioned ship it reads the diff WORKKIT_PREVIOUS_TAG..HEAD: `workkit
// setup` when it touched the setup surface (the files below, a workflow/ folder one of
// them requires, jobs/ or hooks/), else `workkit publish` when it touched the
// dashboard's; a ship with no version runs nothing. Run anywhere but in a repo, it fails.
// Usage: node scripts/after-ship.js   (from the repo root, as the hook runner starts it)

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('../workflow/lib/run');
const { gitIn, repoRoot } = require('../workflow/lib/git');
const { nativePath } = require('../workflow/lib/platform');
const { sayAs } = require('../workflow/lib/say');

const SETUP_FILES = ['workflow/workkit.js', 'workflow/workkit.cmd', 'workflow/home.js', 'workflow/publish.js', 'workflow/standards.js'];
const PUBLISH_FILES = ['workflow/publish.js', 'workflow/home.js'];

const say = sayAs('after-ship');

/**
 * The surface a set of files makes: each file, and each workflow/ folder one of
 * them requires (`require('./<folder>/...')`), as path prefixes.
 * @param {string} root - the kit's root
 * @param {string[]} files - paths from the root
 * @returns {string[]}
 */
const surfaceOf = (root, files) => {
  const folders = files.flatMap((file) => {
    const text = fs.existsSync(path.join(root, file)) ? fs.readFileSync(path.join(root, file), 'utf8') : '';
    return [...text.matchAll(/require\(['"]\.\/([^/'"]+)\//g)].map((m) => `workflow/${m[1]}/`);
  });
  return [...new Set([...files, ...folders])];
};

/** Whether a changed path is one of the surface's files or lies under one of its folders. */
const touches = (changed, surface) => changed.some((file) => surface.some((place) => (place.endsWith('/') ? file.startsWith(place) : file === place)));

/**
 * The `workkit` verb this ship calls for, or null for none.
 * @param {string} root - the kit's root
 * @param {object} env - the hook's environment: WORKKIT_VERSION and WORKKIT_PREVIOUS_TAG
 * @returns {'setup'|'publish'|null}
 * @throws {Error} when git cannot read the diff
 */
const afterCommand = (root, env) => {
  if (!env.WORKKIT_VERSION) return null;
  // A first release has no tag before it: every file it holds is new. A NUL
  // list (-z), since git quotes a name holding `"` on a line whatever core.quotePath says.
  const args = env.WORKKIT_PREVIOUS_TAG ? ['diff', '--name-only', '-z', `${env.WORKKIT_PREVIOUS_TAG}..HEAD`] : ['ls-tree', '-r', '--name-only', '-z', 'HEAD'];
  const diff = gitIn(root, ['-c', 'core.quotePath=false', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (diff.status !== 0) throw new Error(`git could not read the diff since ${env.WORKKIT_PREVIOUS_TAG ?? 'the first commit'}: ${(diff.stderr || '').trim()}`);
  const changed = diff.stdout.split('\0').filter(Boolean);
  if (touches(changed, [...surfaceOf(root, SETUP_FILES), 'jobs/', 'hooks/'])) return 'setup';
  if (touches(changed, ['tower/app/', ...surfaceOf(root, PUBLISH_FILES)])) return 'publish';
  return null;
};

/** The hook's run from the repo root, the kit checkout that shipped: its exit code. */
const main = () => {
  const root = repoRoot(process.cwd());
  if (root === null) {
    say(`${nativePath(process.cwd())} is in no git repo; the hook runs from the root of the repo that shipped, so nothing ran`);
    return 1;
  }
  const verb = afterCommand(root, process.env);
  if (verb === null) {
    say(process.env.WORKKIT_VERSION ? 'the ship touched neither the setup surface nor the dashboard, so nothing ran' : 'a ship with no version runs nothing');
    return 0;
  }
  say(`running workkit ${verb}`);
  // The machine's own `workkit`, the command the install puts on PATH.
  return spawnSync('workkit', [verb], { cwd: root, stdio: 'inherit' }).status ?? 1;
};

if (require.main === module) process.exitCode = main();
