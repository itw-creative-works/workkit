// Tests for workflow/workkit/git-identity.js: a cloud session's git identity set
// from the GitHub account its gh login belongs to, the account's name and noreply
// address, whenever git's identity is Claude or unset. `accountIdentity` is called
// here; `gitIdentity` in a node of its own (inNode), and through `workkit setup
// --cloud` and `workkit update` where the wiring is the case. Every world has a
// scratch home and GIT_CONFIG_NOSYSTEM=1, and its `git` records each call before
// handing it to the real one. The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, SPAWN_TIMEOUT, WORKKIT_DIR,
} = require('../../lib/harness');
const {
  SYSTEM_PATH, which, stubToolJs, handOverJs, joinPath, spawnSync: runSync,
} = require('../../lib/platform');
const { readArgv } = require('../../lib/argv-log');
const { mkRepo: mkGitRepo, commitGh } = require('../../lib/git-repo');
const {
  WORKFLOW_DIR, recordCall, mkWorld, runCli, inNode, signInEnv, mkSetupKit, mkRepo, NOT_LOGGED_IN,
} = require('./helpers');
const { RETURNED_NOTHING } = require('../../lib/gh-stub-answers');

const REAL_GIT = which('git', SYSTEM_PATH);
const HOOKS = path.join(WORKFLOW_DIR, 'githooks');

const CLAUDE = { name: 'Claude', email: 'noreply@anthropic.com' };
const ANA = { name: 'Ana Diaz', email: 'ana@example.com' };
const ACCOUNT = { login: 'octocat', accountId: 583231, accountName: 'The Octocat' };
const OCTOCAT = 'The Octocat <583231+octocat@users.noreply.github.com>';
const SET_LINE = (old) => `git identity: set to ${OCTOCAT}, the GitHub account @octocat (it was ${old})`;

const CLOUD = { CLAUDE_CODE_REMOTE: 'true', GIT_CONFIG_NOSYSTEM: '1' };
const ATTRIBUTION_OFF = '{\n  "enabled": true,\n  "commit": { "attribution": false }\n}\n';

const identText = ({ name, email }) => `${name} <${email}>`;

/** `home`'s global git config holding `ident` as git's user, or no user when it is null. */
const setGlobal = (home, ident) => {
  const body = ident ? `[user]\n\tname = ${ident.name}\n\temail = ${ident.email}\n` : '';
  fs.writeFileSync(path.join(home, '.gitconfig'), body);
};

/** The user `home`'s global git config holds, `<name> <email>`, or `unset` when it holds neither. */
const globalIdent = (home) => {
  const get = (key) => runSync(REAL_GIT, ['config', '--file', path.join(home, '.gitconfig'), '--get', key], { encoding: 'utf8' }).stdout.trim();
  const [name, email] = [get('user.name'), get('user.email')];
  return name || email ? `${name} <${email}>` : 'unset';
};

/**
 * A scratch machine whose gh answers `account` (none when null; `ghAuthed` false, refused), whose global
 * identity is `ident`, and whose `git` records each call first. `globalWrites()`
 * is each `git config --global` call that sets a value.
 */
const mkScene = ({
  account = ACCOUNT, ident = CLAUDE, pluginInstalled = false, ghAuthed = true,
} = {}) => {
  const world = mkWorld({ pluginInstalled, ghAuthed, ...(account || {}) });
  const gitLog = path.join(world.root, 'git-argv.log');
  stubToolJs(world.bin, 'git', [recordCall(gitLog), handOverJs(REAL_GIT)].join('\n'));
  setGlobal(world.home, ident);
  const globalWrites = () => readArgv(gitLog).filter((argv) => argv.includes('config') && argv.includes('--global')
    && !argv.some((arg) => arg.startsWith('--get') || arg === '--show-origin' || arg === '--list'));
  return { world, globalWrites };
};

/** gitIdentity run in its own node in `world`, a cloud session's env plus `env`, from `cwd`. */
const identityStep = (world, { env = {}, cwd } = {}) => inNode(world, {
  file: 'workkit/git-identity.js', fn: 'gitIdentity', env: { ...CLOUD, ...env }, cwd,
});

/** `workkit setup --cloud` the way a cloud session runs it, from a scratch kit, npm a recorder answering null. */
const cloudSetup = (world, { cwd } = {}) => {
  stubToolJs(world.bin, 'npm', [
    recordCall(path.join(world.root, 'npm-argv.log')),
    "if (process.argv[2] === 'config' && process.argv[3] === 'get') process.stdout.write('null\\n');",
  ].join('\n'));
  fs.mkdirSync(world.localBin, { recursive: true });
  const { script } = mkSetupKit();
  return runCli(world, ['setup', '--cloud'], { script, cwd, env: signInEnv(world, { extra: CLOUD }) });
};

describe('git identity: the account\'s identity', () => {
  test('the account\'s name and its GitHub noreply address; a null or empty name gives the login', () => {
    const { accountIdentity } = require(path.join(WORKFLOW_DIR, 'workkit', 'git-identity.js'));
    assert.deepStrictEqual(
      accountIdentity({ login: 'octocat', id: 583231, name: 'The Octocat' }),
      { name: 'The Octocat', email: '583231+octocat@users.noreply.github.com' },
      'the named account',
    );
    for (const name of [null, '']) {
      assert.deepStrictEqual(
        accountIdentity({ login: 'octocat', id: 583231, name }),
        { name: 'octocat', email: '583231+octocat@users.noreply.github.com' },
        `a name of ${JSON.stringify(name)} gives the login`,
      );
    }
  });
});

describe('git identity: workkit setup --cloud', () => {
  test('a Claude global identity is set to the account\'s, the ok line naming the old one, exit 0', () => {
    const { world } = mkScene({ pluginInstalled: true });
    const { code, said } = cloudSetup(world);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.strictEqual(globalIdent(world.home), OCTOCAT, 'the global user is the account\'s');
    assert.ok(said.includes(SET_LINE(identText(CLAUDE))), `the ok line names the account and the old identity, got: ${said}`);
  });

  test('a gh answering nothing: the no-account warning, and setup goes on to the links, exit 0', () => {
    const { world } = mkScene({ account: null, pluginInstalled: true });
    const { code, said } = cloudSetup(world);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(said.includes(`git identity: ${identText(CLAUDE)}, and the gh login could not be read`), `the no-account warning, got: ${said}`);
    assert.ok(fs.lstatSync(path.join(world.localBin, 'workkit'), { throwIfNoEntry: false })?.isSymbolicLink(), `the workkit command is linked after it, got: ${said}`);
  });
});

describe('git identity: the step in a cloud session', () => {
  test('no user.name and no user.email anywhere: both are set, the ok line reading (it was unset)', () => {
    const { world } = mkScene({ ident: null });
    const { code, said } = identityStep(world);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.strictEqual(globalIdent(world.home), OCTOCAT, 'the global user is the account\'s');
    assert.ok(said.includes(SET_LINE('unset')), `the ok line says it was unset, got: ${said}`);
  });

  test('a person\'s identity is left: the skip line names it, no global write, the account never read', () => {
    const { world, globalWrites } = mkScene({ ident: ANA });
    const { code, said } = identityStep(world);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.strictEqual(globalIdent(world.home), identText(ANA), 'the person\'s identity stays');
    assert.ok(said.includes(`git identity: ${identText(ANA)}`), `the skip line names it, got: ${said}`);
    assert.deepStrictEqual(globalWrites(), [], 'no git config --global write');
    assert.ok(!world.ghCalls().some((argv) => argv[0] === 'api' && argv[1] === 'user'), `gh api user is never asked, got: ${JSON.stringify(world.ghCalls())}`);
  });

  test('a gh answering nothing: the no-account warning, the identity left Claude, the step answering 1', () => {
    const { world, globalWrites } = mkScene({ account: null });
    const { code, said } = identityStep(world);
    assert.strictEqual(code, 1, `the step answers 1, got: ${said}`);
    assert.ok(said.includes(`git identity: ${identText(CLAUDE)}, and the gh login could not be read: ${RETURNED_NOTHING};`), `the no-account warning, got: ${said}`);
    assert.strictEqual(globalIdent(world.home), identText(CLAUDE), 'the identity is still Claude');
    assert.deepStrictEqual(globalWrites(), [], 'nothing is written');
  });

  test("a gh refusing the account read: the no-account warning carries gh's own reason, the step answering 1", () => {
    const { world, globalWrites } = mkScene({ account: null, ghAuthed: false });
    const { code, said } = identityStep(world);
    assert.strictEqual(code, 1, `the step answers 1, got: ${said}`);
    assert.ok(said.includes(`git identity: ${identText(CLAUDE)}, and the gh login could not be read: ${NOT_LOGGED_IN};`), `the reason, got: ${said}`);
    assert.deepStrictEqual(globalWrites(), [], 'nothing is written');
  });

  test('a repo whose local config is Claude: the global identity is written, the warning names that repo\'s config file, the step answering 1', () => {
    const { world } = mkScene();
    const repo = mkRepo();
    for (const [key, value] of [['user.name', CLAUDE.name], ['user.email', CLAUDE.email]]) {
      runSync(REAL_GIT, ['-C', repo, 'config', key, value], { encoding: 'utf8' });
    }
    const { code, said } = identityStep(world, { cwd: repo });
    assert.strictEqual(code, 1, `the step answers 1, got: ${said}`);
    assert.strictEqual(globalIdent(world.home), OCTOCAT, 'the global user is the account\'s');
    const line = said.split('\n').find((l) => l.includes(`git identity: still ${identText(CLAUDE)} after the global write;`));
    assert.ok(line, `the outranked warning, got: ${said}`);
    assert.ok(line.includes('.git/config'), `it names the repo's config file, got: ${line}`);
  });

  test('GIT_COMMITTER_NAME and GIT_COMMITTER_EMAIL set to Claude: the outranked warning names both variables, the step answering 1', () => {
    const { world } = mkScene();
    const { code, said } = identityStep(world, { env: { GIT_COMMITTER_NAME: CLAUDE.name, GIT_COMMITTER_EMAIL: CLAUDE.email } });
    assert.strictEqual(code, 1, `the step answers 1, got: ${said}`);
    const line = said.split('\n').find((l) => l.includes(`git identity: still ${identText(CLAUDE)} after the global write;`));
    assert.ok(line, `the outranked warning, got: ${said}`);
    for (const name of ['GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL']) assert.ok(line.includes(name), `it names ${name}, got: ${line}`);
  });

  test('the identity one run set: a second run writes nothing and prints the skip line', () => {
    const { world, globalWrites } = mkScene();
    identityStep(world);
    const writes = globalWrites().length;
    const { code, said } = identityStep(world);
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.ok(said.includes(`git identity: ${OCTOCAT}`), `the skip line, got: ${said}`);
    assert.ok(!said.includes('git identity: set to'), `no ok line, got: ${said}`);
    assert.strictEqual(globalWrites().length, writes, 'no git config --global write on the second run');
  });
});

describe('git identity: workkit update', () => {
  test('update --auto in a cloud session sets a Claude identity, and the quiet mode keeps the ok line', () => {
    const { world } = mkScene();
    const { code, said } = runCli(world, ['update', '--auto'], { env: CLOUD });
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.strictEqual(globalIdent(world.home), OCTOCAT, 'the global user is the account\'s');
    assert.ok(said.includes(SET_LINE(identText(CLAUDE))), `the ok line, got: ${said}`);
  });

  test('update --auto in a cloud session whose gh answers nothing: the no-account warning, exit 1, so the session start retries', () => {
    const { world } = mkScene({ account: null });
    const { code, said } = runCli(world, ['update', '--auto'], { env: CLOUD });
    assert.strictEqual(code, 1, `exit 1, got: ${said}`);
    assert.ok(said.includes(`git identity: ${identText(CLAUDE)}, and the gh login could not be read`), `the no-account warning, got: ${said}`);
    assert.strictEqual(globalIdent(world.home), identText(CLAUDE), 'the identity is still Claude');
  });

  test('off the cloud, update leaves a Claude identity and prints no git identity line', () => {
    const { world, globalWrites } = mkScene();
    const { code, said } = runCli(world, ['update'], { env: { GIT_CONFIG_NOSYSTEM: '1' } });
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.doesNotMatch(said, /git identity:/, 'no git identity line');
    assert.strictEqual(globalIdent(world.home), identText(CLAUDE), 'the identity is left');
    assert.deepStrictEqual(globalWrites(), [], 'nothing is written');
  });
});

describe('git identity: a commit in a repo with commit.attribution false', () => {
  test('a cloud session\'s commit bounces on the identity deny before the step, and lands as the account after it', () => {
    const w = mkGitRepo('git-identity-', { [`${WORKKIT_DIR}/settings.json`]: ATTRIBUTION_OFF, 'README.md': '# fixture\n' });
    w.git('config', '--unset', 'user.name');
    w.git('config', '--unset', 'user.email');
    w.git('config', 'core.hooksPath', HOOKS);
    const home = w.env.USERPROFILE;
    setGlobal(home, CLAUDE);
    const gh = commitGh();
    // git is started by node, not a shell, so it reads HOME as given: native, or Git for Windows finds no global identity.
    const env = {
      ...w.env, ...CLOUD, CLAUDECODE: '1', HOME: home, PATH: joinPath(gh.binDir, w.env.PATH),
    };
    const commit = () => runSync('git', ['commit', '-m', 'docs: note the fixture'], {
      cwd: w.repo, env, encoding: 'utf8', timeout: SPAWN_TIMEOUT,
    });
    w.write('README.md', '# fixture, noted\n');
    w.git('add', 'README.md');

    const before = commit();
    assert.strictEqual(before.status, 1, `the commit bounces, stderr: ${before.stderr}`);
    assert.ok(before.stderr.includes('commit-attribution: BLOCKED this commit: its author and committer identity is Claude'), `on the identity deny, got: ${before.stderr}`);

    const { world } = mkScene();
    const step = identityStep(world, { cwd: w.repo, env: { HOME: home, USERPROFILE: home, WORKKIT_USER_DIR: w.workflowHome } });
    assert.strictEqual(step.code, 0, `the step exits 0, got: ${step.said}`);

    const after = commit();
    assert.strictEqual(after.status, 0, `the commit lands, stderr: ${after.stderr}`);
    assert.strictEqual(w.git('log', '-1', '--format=%an <%ae>').trim(), OCTOCAT, 'its author is the account\'s name and noreply address');
  });
});
