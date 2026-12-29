// The shared world of the public pairing suites beside this one: a private repo
// (origin acme/private) on a scratch home's roster, paired with acme/public in
// its committed settings or not, a CHANGELOG, and a stateful fake GitHub on PATH,
// so `workkit public intake|mirror|close` runs whole and nothing reaches GitHub.

const fs = require('fs');
const path = require('path');
const {
  WORKKIT_DIR: W, mkTmp, seeded, run: runProgram,
} = require('../../lib/harness');
const {
  NODE_DIR, SYSTEM_PATH, gitPath, homeEnv, joinPath,
} = require('../../lib/platform');
const { mkOriginRepo } = require('../../lib/git-repo');
const { mkGhWorld } = require('../../lib/gh-world');
const { writeLogin } = require('../../lib/identity');

const CLI = path.join(__dirname, '..', '..', '..', 'workflow', 'workkit.js');
const PRIVATE = 'acme/private';
const PUBLIC = 'acme/public';

const CHANGELOG = [
  '# Changelog',
  '',
  '## [Unreleased]',
  '',
  '## [1.4.0] - 2026-10-29',
  '',
  '### Fixed',
  '',
  '- [#12](../../issues/12) [`abc1234`](../../commit/abc1234) Thanks [@acme]! - Lists over 20 MB split into parts, so jsDelivr serves each one.',
  '- [#13](../../issues/13) [`abc1234`](../../commit/abc1234) Thanks [@acme]! - The harvest retries a source that timed out once.',
  '',
].join('\n');

const seed = seeded((dir) => {
  const repo = path.join(dir, 'repo');
  fs.mkdirSync(repo);
  mkOriginRepo(repo, `https://github.com/${PRIVATE}.git`);
  fs.writeFileSync(path.join(repo, 'CHANGELOG.md'), CHANGELOG);
  fs.mkdirSync(path.join(dir, 'home', '.workkit'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'tmp'));
});

/** The private body line that links a public issue. */
const publicLine = (n) => `Public: https://github.com/${PUBLIC}/issues/${n}`;

/**
 * A copied world: the repo paired with the repo `paired` names, none for null,
 * on the roster as enabled, and GitHub holding `issues` (`{ public, private }`,
 * each a list of the fake's issue fixtures), `fail` the writes it refuses once,
 * and with `held` every `issue view` waiting for `gh.release()` before it answers.
 * @returns {{repo: string, home: string, gh: object, workkit: Function, run: Function}} `workkit(args, more, input)` runs
 *   `workkit <args>` in the repo, `more` laid over its env, `input` its stdin, resolving `{ code, out, err }`, and `run` it on `public`
 */
const mkPublicWorld = ({
  paired = PUBLIC, issues = {}, fail = [], held = false,
} = {}) => {
  const dir = mkTmp('wk-public-');
  seed(dir);
  const repo = fs.realpathSync(path.join(dir, 'repo'));
  const home = path.join(dir, 'home');
  const settings = { enabled: true, ...(paired ? { public: paired } : {}) };
  fs.mkdirSync(path.join(repo, W));
  fs.writeFileSync(path.join(repo, W, 'settings.json'), `${JSON.stringify(settings, null, 2)}\n`);
  fs.writeFileSync(path.join(home, '.workkit', '.repos.json'),
    `${JSON.stringify({ repos: { [gitPath(repo)]: 'enabled' } })}\n`);
  const gh = mkGhWorld({ [PUBLIC]: issues.public || [], [PRIVATE]: issues.private || [] }, { fail, held });
  // Native paths: the command is a node, which reads a shell's /d/a/x as D:\d\a\x.
  const env = homeEnv(home, {
    PATH: joinPath(gh.binDir, SYSTEM_PATH, NODE_DIR),
    TMPDIR: path.join(dir, 'tmp'),
    WORKKIT_USER_DIR: path.join(home, '.workkit'),
    WORKKIT_CLAUDE_HOME: path.join(home, '.claude'),
  });
  const workkit = (args, more = {}, input = '') => {
    const res = runProgram(process.execPath, [CLI, ...args], { cwd: repo, env: { ...env, ...more }, input });
    return { code: res.status, out: res.stdout || '', err: res.stderr || '' };
  };
  const run = (args, more) => workkit(['public', ...args], more);
  return {
    repo, home, env, gh, workkit, run,
  };
};

// A run from a Claude chat: its session id, and CLAUDECODE as Claude Code sets it.
const SESSION = { CLAUDE_CODE_SESSION_ID: 'sess-w', CLAUDECODE: '1' };

/**
 * What a run in `world` lays over its env to be a Claude session's, its `gh` the kit's own shim in front of the fake
 * GitHub: SESSION and the PATH, signed in with a token held for each repo, so the shim asks nobody for one.
 */
const shimSession = (world) => {
  const identity = path.dirname(writeLogin(world.home, { token: 'ghu_owneruser', login: 'owner' }));
  const held = JSON.stringify({ token: 'ghs_testtoken', expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString() });
  for (const slug of [PRIVATE, PUBLIC]) fs.writeFileSync(path.join(identity, `${slug.replace('/', '--')}.json`), held, { mode: 0o600 });
  return { ...SESSION, PATH: joinPath(path.join(path.dirname(CLI), 'identity'), world.env.PATH) };
};

/** A run's own words for an assertion message. */
const said = (res) => `exit ${res.code}, stdout: ${res.out.trim()}, stderr: ${res.err.trim()}`;

module.exports = {
  mkPublicWorld, publicLine, said, SESSION, shimSession, PRIVATE, PUBLIC,
};
