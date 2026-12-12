// The shared prologue of the workflow/changelog/changelog-links.js suites beside
// this one: real git repos with real `Fixes #N` trailers, and only `gh` stubbed
// on PATH, the one dependency that would reach the network.

const path = require('path');
const fs = require('fs');
const { spawnSync, execFileSync } = require('child_process');
const { mkTmp, SPAWN_TIMEOUT } = require('../../lib/harness');
const { SYSTEM_PATH, pathWith } = require('../../lib/platform');
const { writeGh } = require('../../lib/gh-stub');
const { readArgv } = require('../../lib/argv-log');

const SCRIPT = path.join(__dirname, '..', '..', '..', 'workflow', 'changelog', 'changelog-links.js');
const { repoSlug } = require(SCRIPT);

const cleanup = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} };

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** A fake `gh` that answers the commit-author query, or fails outright; `calls()` is each call's argv. */
const makeGhStub = ({ login = 'who', fails = false } = {}) => {
  const dir = mkTmp('cll-');
  const bin = path.join(dir, 'bin');
  const log = path.join(dir, 'gh.log');
  fs.mkdirSync(bin, { recursive: true });
  writeGh(bin, {
    log,
    answer: { module: require.resolve('./login-answers'), name: 'answerLogin' },
    config: { login, fails },
  });
  return { binDir: bin, dir, calls: () => readArgv(log) };
};

// ` - ` in the fixtures below is the CHANGELOG entry separator (a spaced hyphen).
const CHANGELOG = (...bullets) => [
  '# Changelog',
  '',
  '## [Unreleased]',
  '',
  '### Added',
  '',
  ...bullets.flatMap((b) => [b, '']),
].join('\n');

/**
 * A repo whose CHANGELOG is the given text, plus commits closing the issues: each a
 * message, committed as the repo's Test identity, or `{ message, author }`, its
 * author given as git's `--author` takes it.
 */
const mkRepo = (changelog, commits) => {
  const dir = mkTmp('cll-');
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'remote', 'add', 'origin', 'https://github.com/o/r.git');
  fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), changelog);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'initial');
  const shas = [];
  for (const one of commits) {
    const { message, author } = typeof one === 'string' ? { message: one } : one;
    fs.appendFileSync(path.join(dir, 'work.txt'), `${message}\n`);
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', message, ...(author ? ['--author', author] : []));
    shas.push(git(dir, 'rev-parse', '--short', 'HEAD'));
  }
  return { dir, shas };
};

/** The script run in `cwd`, `stub`'s gh first on PATH, its machine folder `workflowHome` (a scratch one by default). */
const runScript = (cwd, stub, args = [], { workflowHome = mkTmp('cll-home-') } = {}) => {
  const res = spawnSync('node', [SCRIPT, ...args], {
    cwd,
    env: { ...process.env, WORKKIT_USER_DIR: workflowHome, PATH: stub ? pathWith(stub.binDir) : SYSTEM_PATH },
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT,
  });
  return { code: res.status, out: (res.stdout || '') + (res.stderr || '') };
};

const readLog = (dir) => fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8');

module.exports = {
  repoSlug, cleanup, git, makeGhStub, CHANGELOG, mkRepo, runScript, readLog,
};
