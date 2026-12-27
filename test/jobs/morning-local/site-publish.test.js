// Tests for jobs/morning.js as this machine runs it: the site publish, after
// the brief.
// The shared prologue (world factory, job runner, notification waits) is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { recordArgvJs, readArgv, fmtCalls } = require('../../lib/argv-log');
const { cleanup, mkWorld, runJob, settle } = require('./helpers');

describe('jobs/morning (local): the site publish', () => {
  test('the publish runs after the brief, quietly, and never before it', async (t) => {
    // The order is proved by the log rather than by the file: a rehearsal that
    // warns from the publish writes both blocks, and the brief's is the earlier.
    const world = mkWorld({ badSettings: true });
    const res = runJob(world, ['--now']);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    const logText = world.log();
    assert.ok(logText.includes('HEADLINE: one thing today.'), `the brief reached the log: ${logText}`);
    assert.ok(logText.indexOf('publish:') > logText.indexOf('HEADLINE: one thing today.'), `and nothing is built before the brief has gone: ${logText}`);
    await settle(t, world);
    cleanup(world.root);
  });

  // The site publish's own block, told apart from the brief's lines, which say
  // `brief: …` right beside it. Every line publish.js prints is prefixed
  // `publish: `, including the warnings no `--quiet` suppresses.
  const SITE_BLOCK = /publish:/;

  test('the publish is started with --quiet', () => {
    // Every node the morning starts loads this first: the publish records its arguments and ends there.
    const world = mkWorld();
    const argvLog = path.join(world.root, 'publish-argv.log');
    const preload = path.join(world.root, 'publish-stand-in.js');
    fs.writeFileSync(preload, [
      "if (require('path').basename(process.argv[1] || '') === 'publish.js') {",
      `  ${recordArgvJs(JSON.stringify(argvLog))}`,
      '  process.exit(0);',
      '}',
    ].join('\n'));
    world.env.NODE_OPTIONS = `--require ${preload}`;
    const res = runJob(world);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    const calls = readArgv(argvLog);
    assert.strictEqual(calls.length, 1, `the publish ran once: ${fmtCalls(calls)}\n${world.log()}`);
    assert.deepStrictEqual(calls[0], ['--quiet'], `and was told to be quiet: ${fmtCalls(calls)}`);
    cleanup(world.root);
  });

  test('a machine with no home repo hears nothing about publishing', async (t) => {
    const world = mkWorld();
    const res = runJob(world, ['--now']);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    assert.doesNotMatch(world.log(), SITE_BLOCK, `the log stays about the morning, got: ${world.log()}`);
    assert.ok(res.stdout.includes('HEADLINE: one thing today.'), 'and the brief is untouched');
    await settle(t, world);
    cleanup(world.root);
  });

  test('a message argument publishes no site', () => {
    const world = mkWorld();
    runJob(world, ['hello']);
    assert.doesNotMatch(world.log(), SITE_BLOCK, 'the generic headless runner stays generic');
    cleanup(world.root);
  });

  test('a publish that warns is heard: the block is not scoped to its failures', () => {
    // A settings file that does not parse is publish.js's loudest guarded skip:
    // it warns and exits 0, so an assertion looking only for a non-zero exit or
    // a branch name would call the morning quiet.
    const world = mkWorld({ badSettings: true });
    const res = runJob(world);
    assert.strictEqual(res.status, 0, `the morning is untouched: ${res.stderr}`);
    const logText = world.log();
    assert.match(logText, SITE_BLOCK, `the warning reached the log: ${logText}`);
    assert.match(logText, /settings\.json is not valid JSON: \S/, `and says what is wrong: ${logText}`);
    cleanup(world.root);
  });
});
