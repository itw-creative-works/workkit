// Tests for workflow/lib/io.js: the `run` of `ioIn(env)`, a real program run the way the engine's
// $.process.run answers, as the git hooks' judge and the gh shim's gate read it. Beside its limit on a
// `gh` the same limit in the three other reads a program of the kit makes: an issues read, an issue
// view (workflow/public/lib.js) and a REST read of the gh shim (workflow/identity/rest.js).

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, run: runProgram,
} = require('../lib/harness');
const {
  SYSTEM_PATH, nodeHomeEnv, joinPath, jsPath, stubToolJs,
} = require('../lib/platform');
const { mods } = require('../lib/mods-inputs');
const { STAYS } = require('../lib/supervise');
const { underEnv } = require('../lib/under-env');
const { ioIn } = require('../../workflow/lib/io');
const { MAX_BUFFER } = require('../../workflow/lib/run');
const { ghIssues, ghView, runGh } = require('../../workflow/public/lib');

const REST = path.join(__dirname, '..', '..', 'workflow', 'identity', 'rest.js');

// Past Node's 1 MiB spawnSync default, as `git show HEAD:package-lock.json` prints in an Expo brand.
const BIG = 3 * 1024 * 1024;

describe('io.js: run', () => {
  test('a child printing more than 1 MiB to stdout exits 0 with its whole output', async () => {
    const { run } = ioIn(nodeHomeEnv(mkTmp('lib-io-home-')));
    const res = await run(['node', '-e', `process.stdout.write('x'.repeat(${BIG}))`]);
    assert.strictEqual(res.exitCode, 0, `the run's error, if any: ${res.stderr.slice(0, 200)}`);
    assert.strictEqual(res.stdout.length, BIG, 'every byte the child wrote');
  });

  test('a child printing past the cap is a failed run, as the engine answers one: exit 1, started, the program named', async () => {
    const { run } = ioIn(nodeHomeEnv(mkTmp('lib-io-home-')));
    const res = await run(['node', '-e', `process.stdout.write('x'.repeat(${MAX_BUFFER + 1}))`]);
    assert.strictEqual(res.exitCode, 1, `a cut output is a failed run, stderr: ${res.stderr.slice(0, 200)}`);
    assert.strictEqual(res.isStarted, true, 'the child started');
    assert.match(res.stderr, /node/, `the line names the program, got: ${res.stderr.slice(0, 200)}`);
  });
});

describe('WORKKIT_GH_TIMEOUT, over a gh nobody lets go', () => {
  test('case 46: at 500 an issues read, an issue view and a REST read of the gh shim each fail with no answer within 500 ms, and a list through ioIn as a run cut off, before that gh has been up for 3 seconds', async () => {
    const dir = fs.realpathSync(mkTmp('lib-io-gh-'));
    const late = path.join(dir, 'late');
    // The list's answer names no time, so there this gh says that it outlived the limit, 3 seconds after its start.
    const gh = stubToolJs(dir, 'gh', `if (process.argv[3] === 'list') setTimeout(() => require('fs').writeFileSync(${jsPath(late)}, ''), 3000);\n${STAYS};`);
    const { GH_TIMEOUT_MS, issuesReadArgv, stageList } = mods('gh');
    const env = nodeHomeEnv(mkTmp('lib-io-home-'), { PATH: joinPath(dir, SYSTEM_PATH), WORKKIT_GH_TIMEOUT: '500' });
    const cut = 'no answer within 500 ms';

    await underEnv({ ...env, CLAUDE_CODE_REMOTE: '' }, async () => {
      assert.deepStrictEqual(await ghIssues([12], 'state', dir, 'acme/app'), [{ number: 12, error: cut }], 'the issues read');
      assert.throws(() => ghView(runGh, 12, 'state', 'acme/app', dir), { message: `gh issue view failed: ${cut}` }, 'the issue view');
    });

    const argv = issuesReadArgv([12], 'state', 'acme/app').slice(1);
    const rest = runProgram(process.execPath, [REST, ...argv], { cwd: dir, env: { ...env, WORKKIT_REAL_GH: gh, GH_REPO: 'acme/app' } });
    assert.deepStrictEqual([rest.stdout, rest.stderr], ['', `${cut}\n`], `the REST read, exit ${rest.status}`);
    assert.notStrictEqual(rest.status, 0, 'the REST read\'s exit');

    const list = await stageList(ioIn(env).run, null, { repo: 'acme/app', cwd: dir, timeoutMs: GH_TIMEOUT_MS });
    assert.strictEqual(list.text, null, 'the list has no answer');
    assert.match(list.why, /ETIMEDOUT/, 'the list says what a run cut off says');
    assert.strictEqual(fs.existsSync(late), false, 'the list was cut off before that gh had been up for 3 seconds');
  });
});
