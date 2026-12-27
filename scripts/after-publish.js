#!/usr/bin/env node
// scripts/after-publish.js: the kit repo's own afterPublish hook (its .workkit/settings.json),
// no verb. It puts the `workkit-core` just published in each other opted-in repo on this machine's
// roster that names it, by one npm call per repo, and prints one line per such repo, then the counts.
// It commits nothing. Exit 0 whatever each repo's state; exit 1 only when it cannot start
// (otherRepos' refusals) or npm does not have the version in time, so the ship's rerun tries again.
// Usage: node scripts/after-publish.js   (from the repo root, as the hook runner starts it)

const fs = require('fs');
const path = require('path');
const { otherRepos, attentionBy, ATTENTION_LINES } = require('./consumers');
const { spawnSync } = require('../workflow/lib/run');
const { sayAs, errLine } = require('../workflow/lib/say');
const { pause } = require('../workflow/lib/pause');
const { msOf } = require('../workflow/lib/bounded');
const { readJsonOrNull } = require('../workflow/lib/read');
const { relSlashed } = require('../workflow/lib/platform');
const { expandWorkspaces, npmEnd } = require('../workflow/ship/plan');

const PACKAGE = 'workkit-core';
// The fields npm installs from. A peer range is what a package promises its users, so it stays.
const KINDS = ['dependencies', 'devDependencies', 'optionalDependencies'];

// How long npm may take to show a version just published, and the gap between two asks, in ms.
const NPM_TIMEOUT = 300000;
const NPM_POLL_INTERVAL = 5000;

// How many other packages npm moved a repo's line names, the rest counted.
const NAMED = 5;

const say = sayAs('after-publish');
const attention = attentionBy(say);

/** The range a package.json takes PACKAGE by from npm, or null: a folder's or an address's spec holds a `:` or a `/`. */
const rangeIn = (manifest) => KINDS.map((kind) => manifest[kind]?.[PACKAGE]).find((range) => typeof range === 'string' && !/[:/]/.test(range)) ?? null;

/**
 * The folders of a repo that hold a package.json, the root's own as '', each with the range it names PACKAGE by, null for none.
 * @param {string} repo - the repo's root
 * @returns {{folder: string, range: string|null}[]}
 * @throws {Error} a package.json that does not parse, or a workspace pattern the kit does not expand
 */
const packagesOf = (repo) => {
  const manifestOf = (dir) => {
    const manifest = readJsonOrNull(path.join(dir, 'package.json'));
    if (manifest === null) throw new Error(`its ${relSlashed(repo, path.join(dir, 'package.json'))} could not be read as JSON`);
    return manifest;
  };
  if (!fs.existsSync(path.join(repo, 'package.json'))) return [];
  return [repo, ...expandWorkspaces(repo, manifestOf(repo).workspaces, [])]
    .map((dir) => ({ folder: relSlashed(repo, dir), range: rangeIn(manifestOf(dir)) }));
};

/** The copy of PACKAGE a folder of the repo loads, its own or the root's: where it is and its version, null for none. */
const copyFor = (repo, folder) => [folder, '']
  .map((at) => path.posix.join(at, 'node_modules', PACKAGE))
  .map((at) => ({ at, version: readJsonOrNull(path.join(repo, at, 'package.json'))?.version ?? null }))
  .find(({ version }, index) => version !== null || index === 1);

/** Every package under one node_modules, by its path: its version, or the folder it links to. Read from the disk, since npm's own record can be wrong. */
const installedIn = (repo, at) => {
  if (!fs.existsSync(path.join(repo, at))) return [];
  return fs.readdirSync(path.join(repo, at), { withFileTypes: true }).flatMap((entry) => {
    const inside = `${at}/${entry.name}`;
    if (entry.isSymbolicLink()) return [[inside, `link ${fs.readlinkSync(path.join(repo, inside))}`]];
    if (!entry.isDirectory() || entry.name.startsWith('.')) return [];
    if (entry.name.startsWith('@')) return installedIn(repo, inside);
    return [[inside, readJsonOrNull(path.join(repo, inside, 'package.json'))?.version], ...installedIn(repo, `${inside}/node_modules`)];
  });
};

/** installedIn for the root and each workspace package of the repo. */
const installedAt = (repo, packages) => new Map(packages.flatMap(({ folder }) => installedIn(repo, path.posix.join(folder, 'node_modules'))));

/** The packages npm put in, moved or removed between two installedAt answers, by name, PACKAGE left out; `unbuilt` are those whose install script did not run. */
const movedBetween = (repo, before, after) => {
  const record = readJsonOrNull(path.join(repo, 'node_modules', '.package-lock.json'))?.packages ?? {};
  const paths = [...new Set([...before.keys(), ...after.keys()])].filter((at) => before.get(at) !== after.get(at));
  const namesOf = (list) => [...new Set(list.map((at) => at.split('node_modules/').at(-1)))].filter((name) => name !== PACKAGE).sort();
  return { all: namesOf(paths), unbuilt: namesOf(paths.filter((at) => after.has(at) && record[at]?.hasInstallScript)) };
};

/** npm's lines on a failure: the first of its own error lines, which name the cause, else its last lines. */
const failureLines = (res) => {
  const lines = `${res.stdout ?? ''}\n${res.stderr ?? ''}`.split('\n').filter((line) => line.trim());
  const errors = lines.filter((line) => line.startsWith('npm error'));
  return errors.length > 0 ? errors.slice(0, ATTENTION_LINES) : lines.slice(-ATTENTION_LINES);
};

/** Whether one of packagesOf's answers names PACKAGE. */
const isNamer = ({ range }) => range !== null;

/**
 * Put `version` in one repo and say its line.
 * @param {string} repo - the repo's root
 * @param {{folder: string, range: string|null}[]} packages - packagesOf's answer, one that names PACKAGE at least
 * @param {string} version - the version published
 * @returns {'current'|'updated'|'attention'}
 */
const updateRepo = (repo, packages, version) => {
  const namers = packages.filter(isNamer);
  const wanted = `^${version}`;
  const isInstalled = fs.existsSync(path.join(repo, 'node_modules'));
  const behind = namers.filter(({ range }) => range !== wanted);
  const otherCopy = () => (isInstalled ? namers.map(({ folder }) => copyFor(repo, folder)).find((copy) => copy.version !== version) : undefined);
  if (behind.length === 0 && !otherCopy()) {
    say(`${repo}: current`);
    return 'current';
  }
  const folders = namers.map(({ folder }) => folder).filter(Boolean);
  const before = installedAt(repo, packages);
  // No package's own scripts: npm would also run the build of each one linked from another repo's folder.
  const res = spawnSync('npm', [
    'install', `${PACKAGE}@${wanted}`, ...folders.map((folder) => `--workspace=${folder}`),
    ...(folders.length > 0 && folders.length < namers.length ? ['--include-workspace-root'] : []),
    ...(isInstalled ? [] : ['--package-lock-only']),
    '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-online',
  ], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (res.status !== 0) return attention(repo, npmEnd(res), failureLines(res));
  // npm trusts its own record of node_modules, so it can leave a copy the record is wrong about.
  const left = otherCopy();
  if (left) return attention(repo, `npm ended well, but ${left.at} holds ${left.version ?? 'nothing'}; remove that folder and run npm install there`);
  const { all, unbuilt } = movedBetween(repo, before, installedAt(repo, packages));
  if (unbuilt.length > 0) return attention(repo, `npm also installed ${unbuilt.join(', ')}, whose install scripts did not run; run npm rebuild ${unbuilt.join(' ')} there`);
  const others = all.length > 0
    ? `; npm also moved ${all.slice(0, NAMED).join(', ')}${all.length > NAMED ? ` and ${all.length - NAMED} more` : ''}` : '';
  const what = behind.length > 0 ? `updated in ${behind.length} package.json file(s), uncommitted: they ride its next ship` : `installed ${version}, which its package.json already asked for`;
  say(`${repo}: ${what}${others}`);
  return 'updated';
};

/** Whether npm shows the version before its time is up; it can take a moment after the publish. */
const isOnNpm = (version) => {
  const interval = msOf(process.env, 'WORKKIT_NPM_POLL_INTERVAL', NPM_POLL_INTERVAL);
  const timeout = msOf(process.env, 'WORKKIT_NPM_TIMEOUT', NPM_TIMEOUT);
  const start = Date.now();
  for (;;) {
    const res = spawnSync('npm', ['view', '--no-update-notifier', '--prefer-online', '--fetch-retries=0', '--fetch-timeout=15000', `${PACKAGE}@${version}`, 'version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    if (res.status === 0 && res.stdout.trim() === version) return true;
    if (Date.now() - start + interval > timeout) {
      say(`npm did not show ${PACKAGE}@${version} within ${timeout} ms, so no repo was updated: ${errLine(res, npmEnd(res))}`);
      return false;
    }
    pause(interval);
  }
};

/** One repo's visit, its line said unless it does not name PACKAGE: what it counts as. */
const visit = (repo, packages, unread, version) => {
  if (unread) return attention(repo, unread);
  return packages.some(isNamer) ? updateRepo(repo, packages, version) : 'unused';
};

/** The hook's run from the repo root, the kit checkout that shipped: its exit code. */
const main = () => {
  const repos = otherRepos(say, 'afterPublish', 'no repo was updated');
  if (repos === null) return 1;
  const version = process.env.WORKKIT_VERSION;
  const read = repos.map((repo) => {
    try {
      return { repo, packages: packagesOf(repo) };
    } catch (err) {
      return { repo, packages: [], unread: err.message };
    }
  });
  if (read.some(({ packages }) => packages.some(isNamer)) && !isOnNpm(version)) return 1;
  const counts = {
    updated: 0, current: 0, attention: 0, unused: 0,
  };
  for (const { repo, packages, unread } of read) counts[visit(repo, packages, unread, version)] += 1;
  say(`v${version}: ${counts.updated} updated, ${counts.current} current, ${counts.attention} needs attention; ${counts.unused} of the other repos do not use ${PACKAGE}`);
  return 0;
};

if (require.main === module) process.exitCode = main();
