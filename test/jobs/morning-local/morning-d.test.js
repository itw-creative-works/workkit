// Tests for jobs/morning.js as this machine runs it: the morning.d folder, the
// user's own scripts run as the job's sixth step, each under its own log header.
// The shared prologue (world factory, job runner) is ./helpers.js; a runner's
// skip of the folder is ../morning-cloud/morning-d.test.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, alive, pidIn } = require('../../lib/harness');
const { escapeRegex } = require('../../../workflow/lib/regex');
const { IS_WINDOWS, NO_EXEC_BIT, skipWithoutModes } = require('../../lib/platform');
const {
  cleanup, mkWorld, runJob, withoutTools, SHORT_BOUND,
} = require('./helpers');

// The skip of a case that reads a script's own output from the log.
const NO_APPEND_OUTPUT = IS_WINDOWS && 'morning.d hands Git Bash the log opened to append, and a Git Bash child cannot write to that handle on Windows';

// A shell line writing the process `pid` names (`$$`, `$!`) to `file`, as the system knows it:
// a Git Bash pid is no Windows pid, and Git Bash keeps the Windows one under /proc.
const pidLine = (pid, file) => `p=${pid}; [ -r /proc/${pid}/winpid ] && read -r p < /proc/${pid}/winpid; echo "$p" > ${JSON.stringify(file)}`;

// A script in <dir>/morning.d that appends its name to `order` and prints a
// line the log can be searched for; `body` replaces that, `mode` its bits.
const plant = (dir, name, { order, body, mode = 0o755 } = {}) => {
  const folder = path.join(dir, 'morning.d');
  fs.mkdirSync(folder, { recursive: true });
  const lines = body || [`printf '%s\\n' ${name} >> ${JSON.stringify(order)}`, `echo "output of ${name}"`];
  fs.writeFileSync(path.join(folder, name), `#!/bin/bash\n${lines.join('\n')}\n`, { mode });
  fs.chmodSync(path.join(folder, name), mode);
};

const ran = (order) => (fs.existsSync(order) ? fs.readFileSync(order, 'utf8').split('\n').filter(Boolean) : []);

const headerAt = (log, name) => {
  const m = new RegExp(`^--- .+ morning\\.d/${escapeRegex(name)} ---$`, 'm').exec(log);
  return m ? m.index : -1;
};

// Every line the run said anywhere: the log, the screen, the error stream.
const allLines = (world, res) => [world.log(), res.stdout, res.stderr].join('\n').split('\n');

// A line naming the script that is not its block header: the warning.
const warnedAbout = (world, res, name) => allLines(world, res)
  .filter((l) => l.includes(name) && !/^--- .+ ---$/.test(l));

describe('jobs/morning (local): the morning.d folder', () => {
  test('two executable scripts run in name order after the brief status, each under its own header', { skip: NO_APPEND_OUTPUT }, () => {
    const world = mkWorld();
    const order = path.join(world.root, 'order.log');
    // Written out of order, so the run order is the names', not the files'.
    plant(world.workflowHome, '20-b.sh', { order });
    plant(world.workflowHome, '10-a.sh', { order });
    const res = runJob(world);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    assert.deepStrictEqual(ran(order), ['10-a.sh', '20-b.sh'], 'both ran, in name order');

    const logText = world.log();
    const a = headerAt(logText, '10-a.sh');
    const b = headerAt(logText, '20-b.sh');
    assert.ok(a >= 0 && b >= 0, `each script has its own header: ${logText}`);
    const outA = logText.indexOf('output of 10-a.sh');
    const outB = logText.indexOf('output of 20-b.sh');
    assert.ok(a < outA && outA < b && b < outB, `each output sits under its own header: ${logText}`);
    const status = logText.indexOf('marker: ');
    assert.ok(status >= 0 && status < a, `the brief status comes first: ${logText}`);
    cleanup(world.root);
  });

  test('a failing script is warned about by name, the next still runs, the exit code unchanged', () => {
    const world = mkWorld();
    const order = path.join(world.root, 'order.log');
    plant(world.workflowHome, '10-a.sh', {
      body: [`printf '%s\\n' 10-a.sh >> ${JSON.stringify(order)}`, 'exit 1'],
    });
    plant(world.workflowHome, '20-b.sh', { order });
    const res = runJob(world);
    assert.strictEqual(res.status, 0, `a script's failure is not the morning's: ${res.stderr}`);
    assert.deepStrictEqual(ran(order), ['10-a.sh', '20-b.sh'], 'the next script still ran');
    assert.ok(warnedAbout(world, res, '10-a.sh').length > 0, `a warn line names it: ${world.log()}\n${res.stderr}`);
    cleanup(world.root);
  });

  test('a script past the bound is ended and warned about, and the next still runs, with no timeout program', () => {
    const world = mkWorld();
    withoutTools(world, ['timeout']);
    world.env.WORKKIT_JOB_TIMEOUT = SHORT_BOUND;
    const order = path.join(world.root, 'order.log');
    // exec, so the recorded pid is the sleep itself and nothing outlives it.
    const pidFile = path.join(world.root, 'slow.pid');
    plant(world.workflowHome, '10-slow.sh', { body: [pidLine('$$', pidFile), 'echo started', 'exec sleep 60'] });
    plant(world.workflowHome, '20-b.sh', { order });

    const res = runJob(world);
    assert.strictEqual(res.status, 0, `a script's overrun is not the morning's failure: ${res.stderr}`);
    const logText = world.log();
    assert.deepStrictEqual(ran(order), ['20-b.sh'], `the next script still ran: ${logText}`);
    const said = 'morning.d: 10-slow.sh ran past the job\'s bound and was ended; the next script still runs';
    assert.ok(logText.includes(said), `the line says the bound ended it: ${logText}`);
    assert.ok(logText.indexOf(said) < headerAt(logText, '20-b.sh'), `before the next script's block: ${logText}`);
    // A loaded machine can end the script before it records its pid: ended either way.
    const pid = pidIn(pidFile);
    if (pid > 0) assert.ok(!alive(pid), `the slow script ${pid} was ended, not waited out`);
    cleanup(world.root);
  });

  test('WORKKIT_JOB_TIMEOUT=900 is 900 ms now, an old seconds value misread: a script that sleeps two seconds is ended and warned about', () => {
    const world = mkWorld();
    world.env.WORKKIT_JOB_TIMEOUT = '900';
    plant(world.workflowHome, '10-slow.sh', { body: ['echo started', 'exec sleep 2'] });
    const res = runJob(world);
    assert.strictEqual(res.status, 0, `a script's overrun is not the morning's failure: ${res.stderr}`);
    const said = 'morning.d: 10-slow.sh ran past the job\'s bound and was ended; the next script still runs';
    assert.ok(world.log().includes(said), `the bound ended it: ${world.log()}`);
    cleanup(world.root);
  });

  test('a script reads WORKKIT_MORNING_LOG, WORKKIT_MORNING_MANUAL and WORKKIT_MORNING_WORK_DIR, and no LOG_FILE', { skip: NO_APPEND_OUTPUT }, () => {
    const world = mkWorld();
    // The retired name taken out of what the run inherits, so `unset` holds on any machine.
    delete world.env.LOG_FILE;
    plant(world.workflowHome, '10-env.sh', {
      body: [
        'echo "log=$WORKKIT_MORNING_LOG"', 'echo "manual=$WORKKIT_MORNING_MANUAL"',
        'echo "work=$WORKKIT_MORNING_WORK_DIR"', 'echo "old=${LOG_FILE:-unset}"',
      ],
    });
    const res = runJob(world, ['--now']);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    const logText = world.log();
    const block = logText.slice(headerAt(logText, '10-env.sh')).split('\n').filter((l) => /^(log|manual|work|old)=/.test(l));
    assert.deepStrictEqual(block, [
      `log=${path.join(world.home, 'Library', 'Logs', 'claude-daily.log')}`, 'manual=1',
      `work=${path.join(world.home, 'Library', 'Caches', 'claude-daily')}`, 'old=unset',
    ], `the script's block: ${logText}`);
    cleanup(world.root);
  });

  test('a script that writes the log itself and prints lands in the order it happened', { skip: NO_APPEND_OUTPUT }, () => {
    const world = mkWorld();
    const logFile = '"$HOME/Library/Logs/claude-daily.log"';
    plant(world.workflowHome, '10-mixed.sh', {
      body: ['echo "one: printed"', `echo "two: written" >> ${logFile}`, 'echo "three: printed"'],
    });
    const res = runJob(world);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    const logText = world.log();
    const at = ['one: printed', 'two: written', 'three: printed'].map((line) => logText.indexOf(line));
    assert.ok(headerAt(logText, '10-mixed.sh') >= 0 && at[0] > headerAt(logText, '10-mixed.sh'), `under its header: ${logText}`);
    assert.ok(at[0] < at[1] && at[1] < at[2], `printed, written, printed, as it ran: ${logText}`);
    cleanup(world.root);
  });

  test('a script that leaves a background child behind does not hold the morning', async (t) => {
    const world = mkWorld();
    world.env.WORKKIT_JOB_TIMEOUT = SHORT_BOUND;
    const order = path.join(world.root, 'order.log');
    const pidFile = path.join(world.root, 'left.pid');
    // The child keeps the script's stdout and stderr open long past the bound.
    plant(world.workflowHome, '10-leaves.sh', { body: ['sleep 120 &', pidLine('$!', pidFile), 'echo "left one running"'] });
    plant(world.workflowHome, '20-b.sh', { order });
    t.after(() => { const pid = pidIn(pidFile); if (pid > 0 && alive(pid)) process.kill(pid, 'SIGKILL'); });

    const res = runJob(world);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    const logText = world.log();
    assert.strictEqual(logText.includes('morning.d: 10-leaves.sh ran past the job\'s bound'), false, `its end is its own exit, not the bound: ${logText}`);
    assert.deepStrictEqual(ran(order), ['20-b.sh'], `the next script ran: ${logText}`);
    cleanup(world.root);
  });

  test('a non-executable file in the folder is skipped without a line', { skip: IS_WINDOWS && NO_EXEC_BIT }, () => {
    const world = mkWorld();
    const order = path.join(world.root, 'order.log');
    plant(world.workflowHome, '10-a.sh', { order, mode: 0o644 });
    plant(world.workflowHome, '20-b.sh', { order });
    const res = runJob(world);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    assert.deepStrictEqual(ran(order), ['20-b.sh'], 'only the executable one ran');
    const named = allLines(world, res).filter((l) => l.includes('10-a.sh'));
    assert.strictEqual(named.length, 0, `no line names the skipped file: ${named.join('\n')}`);
    cleanup(world.root);
  });

  test('a folder the morning may not read crashes it with its stack on stderr: a throw that is no refused time variable is never tidied away', {
    skip: skipWithoutModes('an unreadable folder does not stop the read'),
  }, () => {
    const world = mkWorld();
    const folder = path.join(world.workflowHome, 'morning.d');
    fs.mkdirSync(folder);
    fs.chmodSync(folder, 0o000);
    try {
      const res = runJob(world);
      assert.notStrictEqual(res.status, 0, `a crash is no clean morning: ${world.log()}`);
      assert.match(res.stderr, /EACCES[^]*^ +at /m, `the error with its stack, got: ${res.stderr}`);
    } finally {
      fs.chmodSync(folder, 0o755);
    }
    cleanup(world.root);
  });

  test('no folder: no line and no error', () => {
    const world = mkWorld();
    const res = runJob(world);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    const named = allLines(world, res).filter((l) => l.includes('morning.d'));
    assert.strictEqual(named.length, 0, `nothing mentions the folder: ${named.join('\n')}`);
    cleanup(world.root);
  });

  test('a <message> run does not read the folder', () => {
    const world = mkWorld();
    const order = path.join(world.root, 'order.log');
    plant(world.workflowHome, '10-a.sh', { order });
    const res = runJob(world, ['hello']);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    assert.strictEqual(ran(order).length, 0, 'the script did not run');
    assert.strictEqual(headerAt(world.log(), '10-a.sh'), -1, `and no header was logged: ${world.log()}`);
    // The same world on a scheduled run does run it, so the skip is the
    // message's doing and not the fixture's.
    runJob(world);
    assert.deepStrictEqual(ran(order), ['10-a.sh'], 'a scheduled run of the same world runs it');
    cleanup(world.root);
  });
});
