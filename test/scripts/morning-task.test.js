// Tests for workflow/morning-task.js, the starter both machines' 9am jobs run: it
// starts a job as a process of its own, its output appended to a log, and
// answers once the job has started. Each job is a scratch Node file of the case's.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, SPAWN_TIMEOUT, waitTimedOut,
} = require('../lib/harness');
const {
  nodeHomeEnv, gitPath, jsPath, samePath, spawnSync, stubToolJs,
} = require('../lib/platform');
const { olderNode } = require('../lib/node-fakes');
const { escapeRegex } = require('../../hooks/mods/text.js');

const KIT = path.join(__dirname, '..', '..');
const STARTER = path.join(KIT, 'workflow', 'morning-task.js');

// Required at the call, so a starter that does not load fails its case alone.
const starter = () => require(STARTER);

/** A log under a home that holds no Library/Logs yet: the starter makes the folder. */
const logIn = (dir) => path.join(dir, 'home', 'Library', 'Logs', 'com.workkit.claude-daily.log');

describe('workflow/morning-task: the starter', () => {
  test('it answers 0 while its job still waits, and the log keeps every line the job wrote, the later ones too', async (t) => {
    const dir = mkTmp('morning-task-');
    const go = path.join(dir, 'go');
    const done = path.join(dir, 'done');
    const job = path.join(dir, 'job.js');
    // One line to each stream, then a wait on the case's go file, then the last line.
    fs.writeFileSync(job, [
      "const fs = require('fs');",
      "process.stdout.write('first: on stdout\\n');",
      "process.stderr.write('second: on stderr\\n');",
      'const giveUp = Date.now() + 60000;',
      'const tick = setInterval(() => {',
      `  const go = fs.existsSync(${JSON.stringify(go)});`,
      '  if (!go && Date.now() < giveUp) return;',
      '  clearInterval(tick);',
      "  process.stdout.write(go ? 'last: after the answer\\n' : 'last: no go came\\n');",
      `  fs.writeFileSync(${JSON.stringify(done)}, '');`,
      '}, 20);',
    ].join('\n'));
    // Released at the case's end as well, so a failed assertion leaves no job waiting.
    const release = () => fs.writeFileSync(go, '');
    t.after(release);
    const log = logIn(dir);

    const code = await starter().morningTask({ job, log });
    assert.strictEqual(code, 0, 'the job started');
    assert.strictEqual(fs.existsSync(done), false, 'and the answer came while the job still waited');

    release();
    await t.waitFor(() => assert.ok(fs.existsSync(done), 'the job ended once the case let it'), { timeout: SPAWN_TIMEOUT });
    const lines = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean);
    const at = ['first: on stdout', 'second: on stderr', 'last: after the answer'].map((line) => lines.indexOf(line));
    assert.ok(at.every((i) => i >= 0), `the log holds both streams' lines, the one after the answer too: ${lines.join(' | ')}`);
    assert.ok(at[0] < at[1] && at[1] < at[2], `in the order the job wrote them: ${lines.join(' | ')}`);
  });

  test('a job that cannot start is one line in the log, and 1', async () => {
    const dir = mkTmp('morning-task-');
    const job = path.join(dir, 'job.js');
    fs.writeFileSync(job, "process.stdout.write('ran\\n');\n");
    const log = logIn(dir);

    const code = await starter().morningTask({ job, log, node: path.join(dir, 'no-such-node') });
    assert.strictEqual(code, 1, 'nothing started');
    assert.match(fs.readFileSync(log, 'utf8'), new RegExp(`^morning-task: could not start ${escapeRegex(gitPath(job))}: \\S[^\\n]*\\n$`), 'one line, naming the job and why');
  });

  test('a job that is not a file is one line in the log, and 1, with no child started', async () => {
    const dir = mkTmp('morning-task-');
    const job = path.join(dir, 'no-such-job.js');
    const mark = path.join(dir, 'started');
    const node = stubToolJs(dir, 'node', `require('fs').writeFileSync(${JSON.stringify(mark)}, '');`);
    const log = logIn(dir);

    const code = await starter().morningTask({ job, log, node });
    assert.strictEqual(code, 1, 'nothing started');
    const last = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).pop();
    assert.match(last, new RegExp(`^morning-task: could not start ${escapeRegex(gitPath(job))}: \\S`), 'the last line names the job and why');
    assert.strictEqual(fs.existsSync(mark), false, 'and no node was started');
  });

  test('the log under a home is its Library/Logs/com.workkit.claude-daily.log', () => {
    const home = path.join(mkTmp('morning-task-'), 'home');
    assert.strictEqual(starter().logFile(home), path.join(home, 'Library', 'Logs', 'com.workkit.claude-daily.log'));
  });

  test('loaded through a link to the kit\'s workflow folder, it names the real kit\'s jobs/morning.js', () => {
    const dir = mkTmp('morning-task-link-');
    // A jobs folder beside the link: a `..` read before the link is followed lands here.
    fs.mkdirSync(path.join(dir, 'jobs'));
    fs.writeFileSync(path.join(dir, 'jobs', 'morning.js'), '');
    const link = path.join(dir, 'workkit');
    fs.symlinkSync(path.join(KIT, 'workflow'), link, 'junction');
    const home = path.join(dir, 'home');
    fs.mkdirSync(home);

    const res = spawnSync(process.execPath, ['-e', `process.stdout.write(require(${jsPath(path.join(link, 'morning-task.js'))}).jobFile())`], {
      encoding: 'utf8',
      timeout: SPAWN_TIMEOUT,
      env: nodeHomeEnv(home, { ...process.env, WORKKIT_USER_DIR: path.join(home, '.workkit') }),
    });
    assert.strictEqual(res.status, 0, `the starter loads through the link: ${res.stderr}`);
    const real = fs.realpathSync(path.join(KIT, 'jobs', 'morning.js'));
    assert.ok(samePath(res.stdout, real, process.platform), `the real kit's job, got: ${res.stdout}`);
  });

  test('run as a program under a Node below the floor: the floor line and 1, with no log written and no morning started', async (t) => {
    const dir = mkTmp('morning-task-floor-');
    const home = path.join(dir, 'home');
    fs.mkdirSync(home);
    // Every node under the run reads as older, and one running a morning.js marks that it started.
    const mark = path.join(dir, 'morning-started');
    const marker = path.join(dir, 'mark.js');
    fs.writeFileSync(marker, [
      "if (require('path').basename(process.argv[1] || '') === 'morning.js') {",
      `  require('fs').writeFileSync(${JSON.stringify(mark)}, '');`,
      '}',
    ].join('\n'));
    const older = olderNode('20.15.1', dir);
    const res = spawnSync(process.execPath, [STARTER], {
      encoding: 'utf8',
      timeout: SPAWN_TIMEOUT,
      env: nodeHomeEnv(home, {
        ...process.env, WORKKIT_USER_DIR: path.join(home, '.workkit'), NODE_OPTIONS: `--require ${older} --require ${marker}`,
      }),
    });
    assert.strictEqual(res.status, 1, `the floor's code, stdout: ${res.stdout} stderr: ${res.stderr}`);
    assert.strictEqual(res.stderr, 'workkit: this Node is v20.15.1; the kit needs 22.22 or newer\n', 'the one line');
    assert.strictEqual(res.stdout, '', 'nothing on stdout');
    assert.strictEqual(fs.existsSync(logIn(dir)), false, 'no log was written under the home');
    await assert.rejects(t.waitFor(() => assert.ok(fs.existsSync(mark)), { interval: 1, timeout: 1000 }), waitTimedOut, 'and no morning started');
  });
});
