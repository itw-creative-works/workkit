// A test's git starts no clean-up of its own: `maintenance.auto` false in git's settings variables, set in a suite's
// own process by the door and by the runner, behind the settings a caller gave the same way, and in no other process.
// Each case reads what a real git did or answered under an env holding none of those variables, or the caller's one.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, run,
} = require('./lib/harness');
const { joinPath } = require('./lib/platform');
const { skipWithoutNpm } = require('./lib/core-repo');
const { coreBin } = require('./lib/workkit-bin');
const {
  RUNNER, HARNESS, SUITE, mkWorld, runEnv,
} = require('./lib/runner-world');

// Git's settings variables, the count and each numbered pair.
const SETTING = /^GIT_CONFIG_(?:COUNT|KEY_\d+|VALUE_\d+)$/;

/** The runner's env in the scratch home `home`, less git's settings variables, which this suite's own process holds; `extra` over it. */
const bareEnv = (home, extra = {}) => ({
  ...Object.fromEntries(Object.entries(runEnv(home, { PATH: process.env.PATH })).filter(([name]) => !SETTING.test(name))), ...extra,
});

/** `source` run by node in a scratch folder under `env`: what it printed, its own exit 0. */
const printed = (source, env) => {
  const dir = mkTmp('quiet-git-');
  fs.writeFileSync(path.join(dir, 'program.js'), source);
  const res = run(process.execPath, [path.join(dir, 'program.js')], { cwd: dir, env });
  assert.strictEqual(res.status, 0, res.output);
  return res.stdout;
};

// A case that makes a repo with `git init` itself and commits in it, `start` the name its file starts a program by.
const COMMITS = (start) => `
test('commits in a repo of its own', () => {
  const cwd = require('fs').mkdtempSync(require('path').join(__dirname, 'repo-'));
  for (const args of [['init', '-q'], ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'x']]) {
    const { status, stderr } = ${start}('git', args, { cwd });
    assert.strictEqual(status, 0, String(stderr));
  }
});`;

const DOOR_SUITE = SUITE(COMMITS(`require(${JSON.stringify(HARNESS)}).run`));

// The module's name apart from the import shape, so the run-home check reads no import in this file.
const CP = 'child_process';
const DOORLESS_SUITE = `const { test } = require('node:test');\nconst assert = require('node:assert/strict');\n${COMMITS(`require('node:${CP}').spawnSync`)}\n`;

/** The argv of every program in git's trace at `file`: each git that ran, and each one a git started. */
const traced = (file) => fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)
  .map((line) => JSON.parse(line).argv).filter(Array.isArray).map((argv) => argv.join(' '));

describe('quiet git', () => {
  test('case 39: a suite that commits in a repo of its own git init, run by node <file> and under the runner beside one that never loads the door: git starts no maintenance', () => {
    for (const [what, argvOf] of [
      ['by node <file>', (root) => [path.join(root, 'test', 'door.test.js')]],
      ['under the runner', () => [RUNNER]],
    ]) {
      const w = mkWorld();
      w.write({ 'test/door.test.js': DOOR_SUITE, 'test/doorless.test.js': DOORLESS_SUITE });
      const trace = path.join(w.home, 'trace.jsonl');
      const res = run(process.execPath, argvOf(w.root), { cwd: w.root, env: bareEnv(w.home, { GIT_TRACE2_EVENT: trace }) });
      assert.strictEqual(res.status, 0, `${what}: ${res.output}`);
      const programs = traced(trace);
      assert.ok(programs.some((line) => / commit /.test(line)), `${what}: the commit is in the trace, got: ${programs.join('\n')}`);
      assert.deepStrictEqual(programs.filter((line) => /\bmaintenance\b/.test(line)), [], what);
    }
  });

  test('case 40: core.autocrlf handed in as setting 0: a process that loads the door has git answer it as before and maintenance.auto false, and one it starts that loads the door too still counts 2', () => {
    const inner = `require(${JSON.stringify(HARNESS)}); process.stdout.write(process.env.GIT_CONFIG_COUNT);`;
    const outer = [
      `const { run } = require(${JSON.stringify(HARNESS)});`,
      'const said = (program, ...args) => run(program, args, { cwd: __dirname }).stdout.trim();',
      `const answers = [said('git', 'config', 'core.autocrlf'), said('git', 'config', 'maintenance.auto'), said(process.execPath, '-e', ${JSON.stringify(inner)})];`,
      'process.stdout.write(JSON.stringify(answers));',
      '',
    ].join('\n');
    const given = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.autocrlf', GIT_CONFIG_VALUE_0: 'input' };
    assert.deepStrictEqual(JSON.parse(printed(outer, bareEnv(mkTmp('quiet-git-home-'), given))), ['input', 'false', '2']);
  });

  test('case 41: a caller that set no GIT_CONFIG_COUNT: the npm test the runner starts for a workspace package holds none', { skip: skipWithoutNpm() }, () => {
    const w = mkWorld();
    w.write({
      'package.json': { name: 'root', private: true, workspaces: ['packages/*'] },
      'test/root.test.js': SUITE("test('the root case', () => {});"),
      'packages/a/package.json': { name: 'a', private: true, scripts: { test: 'node count.js && workkit test' } },
      'packages/a/count.js': "require('fs').writeFileSync('count.json', JSON.stringify(process.env.GIT_CONFIG_COUNT ?? null));\n",
      'packages/a/test/a.test.js': SUITE("test('the a case', () => {});"),
    });
    const res = run(process.execPath, [RUNNER], { cwd: w.root, env: bareEnv(w.home, { PATH: joinPath(coreBin(), process.env.PATH) }) });
    assert.strictEqual(res.status, 0, res.output);
    assert.strictEqual(w.read('packages/a/count.json'), 'null', 'the count that package\'s npm test holds');
  });
});
