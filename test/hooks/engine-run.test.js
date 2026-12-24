// Tests for hooks/engine.js's run($, argv, init): a $.process.run result whose stdout the
// engine cut is answered as a failed run, and one whose stdout is whole is handed back as it came,
// a cut stderr and all, so a read fails as runs.js's `failed` says. And envOf($):
// gh's config variables reach the hooks module, so ghRepoSlug reads the hosts gh knows.

const fs = require('fs');
const assert = require('node:assert/strict');
const path = require('path');
const { describe, test, mkTmp } = require('../lib/harness');
const { spawnSync } = require('../lib/platform');
const { runResult, mods } = require('../lib/mods-inputs');
const { mkOriginRepo } = require('../lib/git-repo');
const { ioIn } = require('../../workflow/lib/io');

const KIT = path.join(__dirname, '..', '..');
const { run, envOf } = require(path.join(KIT, 'hooks', 'engine.js'));

/** A stand-in $ whose process.run resolves `result` for any call. */
const dollarOf = (result) => ({ process: { run: async () => result } });

const ARGV = ['git', 'show', 'HEAD:package-lock.json'];

describe('engine: run', () => {
  test('a result marked isStdoutTruncated answers exit code 1 and a stderr line naming the program', async () => {
    const cut = { ...runResult({ exitCode: 0, stdout: '{"name":"half a lockf', stderr: '' }), isStdoutTruncated: true };
    const res = await run(dollarOf(cut), ARGV, { cwd: '/w/repo' });
    assert.strictEqual(res.exitCode, 1, 'a cut output is a failed run');
    assert.match(res.stderr, /git/, `the line names the program, got: ${res.stderr}`);
  });

  test('a result marked isStderrTruncated, its stdout whole, is no failed run: a marks read over it reads whole', async () => {
    const stdout = 'site/demo/app.js\0linguist-generated\0set\0site/demo/app.js\0linguist-vendored\0unspecified\0site/demo/app.js\0linguist-documentation\0unspecified\0';
    const cut = { ...runResult({ exitCode: 0, stdout, stderr: 'warning: half a li' }), isStderrTruncated: true };
    const io = { run: (argv, init) => run(dollarOf(cut), argv, init), stat: async () => null };
    const { marked, unread } = await mods('generated').generatedOf(io, '/w/repo', ['site/demo/app.js']);
    assert.strictEqual(unread, null, 'the read did not fail');
    assert.deepStrictEqual(marked, [{ file: 'site/demo/app.js', why: '.gitattributes marks it linguist-generated.' }], 'the mark, read whole');
  });

  test('an untruncated result is returned unchanged', async () => {
    const whole = runResult({ exitCode: 0, stdout: '{"name":"remy"}\n', stderr: 'a warning\n' });
    const res = await run(dollarOf(whole), ARGV, { cwd: '/w/repo' });
    assert.deepStrictEqual(res, runResult({ exitCode: 0, stdout: '{"name":"remy"}\n', stderr: 'a warning\n' }));
  });
});

describe('engine: envOf', () => {
  test('gh\'s config variables reach the module: GH_CONFIG_DIR naming a hosts file with a GHE host makes ghRepoSlug take the GHE upstream', async () => {
    const base = mkTmp('engine-env-gh-');
    const ghConfig = path.join(base, 'gh');
    fs.mkdirSync(ghConfig);
    fs.writeFileSync(path.join(ghConfig, 'hosts.yml'), 'github.com:\n    user: me\nghe.acme.com:\n    user: me\n');
    const clone = path.join(base, 'clone');
    fs.mkdirSync(clone);
    mkOriginRepo(clone, 'https://github.com/me/fork.git');
    const added = spawnSync('git', ['remote', 'add', 'upstream', 'https://ghe.acme.com/acme/enterprise.git'], { cwd: clone, encoding: 'utf8' });
    assert.strictEqual(added.status, 0, added.stderr);
    const io = ioIn(process.env);
    const slugUnder = async (vars) => {
      const env = await envOf({ env: { get: async (name) => vars[name] }, plugin: { root: KIT } });
      return mods('optin').ghRepoSlug(clone, { run: io.run, read: io.read, env, pluginRoot: KIT });
    };
    const home = path.join(base, 'home');
    assert.strictEqual(await slugUnder({ HOME: home }), 'me/fork', 'gh\'s default folder holds no hosts file: only github.com is known');
    assert.strictEqual(await slugUnder({ HOME: home, GH_CONFIG_DIR: ghConfig }), 'acme/enterprise', 'GH_CONFIG_DIR\'s hosts file knows the GHE host');
    const env = await envOf({ env: { get: async (name) => ({ GH_HOST: 'h', XDG_CONFIG_HOME: '/x', APPDATA: 'C:\\a' })[name] }, plugin: { root: KIT } });
    assert.deepStrictEqual([env.GH_HOST, env.XDG_CONFIG_HOME, env.APPDATA], ['h', '/x', 'C:\\a'], 'GH_HOST, XDG_CONFIG_HOME and APPDATA are read too');
  });
});
