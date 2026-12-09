// Tests for workflow/home/services.js: the setup wizard's Discussions step
// (enabled, the categories page opened and polled until they are there).
// The shared prologue is ./helpers.js.

const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, SPAWN_DEADLINE, waitTimedOut,
} = require('../../lib/harness');
const { fmtCalls } = require('../../lib/argv-log');
const {
  basePathWithout, joinPath, NODE_DIR, removeStubTool,
} = require('../../lib/platform');
const {
  cleanup, mkWorld, runHomeSteps, runHomeStepsHeld, startHomeStepsHeld,
} = require('./helpers');
const { ENABLE_REFUSED } = require('./home-answers');

describe('workflow/home: the wizard, Discussions and the categories poll', () => {
  const DISCUSSIONS = [['services', 'discussions', ['owner/workkit']]];

  test('Discussions are enabled, and missing categories get a one-time pointer', () => {
    // GitHub has no mutation that creates a discussion category, probed
    // against the live schema, so the only honest step is to name the page.
    const world = mkWorld({ login: 'owner', categories: ['General'] });
    const { code, out } = runHomeSteps(world, DISCUSSIONS);
    assert.strictEqual(code, 0, 'exit 0');
    assert.match(out, /Discussions enabled/, `it turns them on, got: ${out}`);
    assert.match(out, /Daily, Weekly, Monthly, Brief/, 'names every category that is missing, the brief\'s included (#244)');
    assert.match(out, /discussions\/categories/, 'and the page that makes them');
    assert.match(out, /no API that creates one/, 'saying why it cannot do it itself');
    assert.strictEqual(world.openerCalls().length, 0, 'and nothing opened: this run has no terminal');
    cleanup(world.root);
  });

  test("a Discussions switch gh refuses warns on gh's reason before the fix, and the categories are never asked about", () => {
    const world = mkWorld({ login: 'owner', enableFails: true });
    const { code, out } = runHomeSteps(world, DISCUSSIONS);
    assert.strictEqual(code, 0, 'a refusal never stops the wizard');
    assert.ok(out.includes(`home: could not enable Discussions on owner/workkit: ${ENABLE_REFUSED}; turn them on at https://github.com/owner/workkit/settings`), `gh's reason before the fix, got: ${out}`);
    assert.doesNotMatch(out, /categories/, `and nothing is said of the categories, got: ${out}`);
    cleanup(world.root);
  });

  // The keys are typed at the step's terminal, and its stdin closes once they
  // are read: a close mid-poll reads as a skip.
  const atTerminal = (world, keys) => runHomeSteps(world, DISCUSSIONS, { input: keys, terminal: true });
  const categoriesCalls = (world) => world.ghCalls().filter((c) => c.join(' ').includes('discussionCategories')).length;

  test('at a terminal, setup opens the page that makes the categories and polls until they are there (#244)', () => {
    const world = mkWorld({ login: 'owner', discussionsOn: true, categories: ['General'] });
    world.installOpener({ makes: ['General', 'Daily', 'Weekly', 'Monthly', 'Brief'] });
    const { code, out } = atTerminal(world, '\n');
    assert.strictEqual(code, 0, 'exit 0');
    assert.match(out, /Make the Daily, Weekly, Monthly, Brief categories on this page/, `it says what to do there, got: ${out}`);
    assert.match(out, /URL: https:\/\/github.com\/owner\/workkit\/discussions\/categories/, 'and prints the URL before asking');
    assert.match(out, /\? Press Enter to open the categories page in your browser\.\.\./, 'the one Enter gate, in omega\'s words');
    const opened = world.openerCalls();
    assert.strictEqual(opened.length, 1, `the page opened once: ${fmtCalls(opened)}`);
    assert.strictEqual(opened[0][0], 'https://github.com/owner/workkit/discussions/categories', 'the page that makes them');
    assert.match(out, /\(enter\)=check now, \(s\)=skip/, 'then the poll names its keys');
    assert.match(out, /✓.*Daily, Weekly, Monthly and Brief categories are there/, `the first check found what the owner made, got: ${out}`);
    assert.doesNotMatch(out, /no API that creates one/, 'so no pointer is printed');
    cleanup(world.root);
  });

  test('Enter checks now, ahead of the interval (#244)', () => {
    const world = mkWorld({ login: 'owner', discussionsOn: true, categories: ['General'] });
    world.installOpener({ makes: ['General', 'Daily', 'Weekly', 'Monthly', 'Brief'], afterReads: 1 });
    // An interval no run outlasts, and the pipe closes right after the Enter:
    // the only second check this run can make is the one the Enter asked for.
    world.env.WORKKIT_HOME_POLL_INTERVAL = '600';
    const { code, out } = atTerminal(world, '\n\n');
    assert.strictEqual(code, 0, 'exit 0');
    assert.strictEqual(categoriesCalls(world), 4, `enable, the step's own read, the poll's first check, then the one Enter asked for: ${categoriesCalls(world)} reads`);
    assert.match(out, /✓.*categories are there/, `the Enter's check passed, got: ${out}`);
    assert.strictEqual((out.match(/⏳ Waiting for the categories/g) || []).length, 1, `inside the one wait that began, got: ${out}`);
    cleanup(world.root);
  });

  test('with no key pressed, the poll checks again on its own once the interval is out (#244)', async () => {
    const world = mkWorld({ login: 'owner', discussionsOn: true, categories: ['General'] });
    world.installOpener({ makes: ['General', 'Daily', 'Weekly', 'Monthly', 'Brief'], afterReads: 1 });
    // The stdin stays open past the poll, so the check that passes is the
    // interval's: no key and no close ever comes.
    world.env.WORKKIT_HOME_POLL_INTERVAL = '1';
    const { code, out } = await runHomeStepsHeld(world, DISCUSSIONS, { input: '\n' });
    assert.strictEqual(code, 0, 'exit 0');
    assert.match(out, /✓.*categories are there/, `the interval's own check passed, got: ${out}`);
    assert.strictEqual(categoriesCalls(world), 4, `enable, the step's own read, the poll's first check, the interval's: ${categoriesCalls(world)} reads`);
    cleanup(world.root);
  });

  test('an interval that is no number above 0 is the default five seconds: no second check comes at once', async (t) => {
    const world = mkWorld({ login: 'owner', discussionsOn: true, categories: ['General'] });
    world.installOpener({ makes: ['General', 'Daily', 'Weekly', 'Monthly', 'Brief'], afterReads: 1 });
    world.env.WORKKIT_HOME_POLL_INTERVAL = 'abc';
    const { call } = startHomeStepsHeld(world, DISCUSSIONS, { input: '\n' });
    t.after(async () => {
      await call.end('SIGKILL');
      cleanup(world.root);
    });
    await t.waitFor(() => assert.ok(categoriesCalls(world) >= 3, `the poll's first check came: ${call.output()}`), { timeout: SPAWN_DEADLINE });
    await assert.rejects(t.waitFor(() => assert.ok(categoriesCalls(world) >= 4), { interval: 1, timeout: 500 }), waitTimedOut, `the next check waits out the default: ${categoriesCalls(world)} reads`);
  });

  test('s skips the poll and keeps the pointer; the pipe closing counts as a skip too (#244)', () => {
    const skipped = mkWorld({ login: 'owner', discussionsOn: true, categories: ['General'] });
    skipped.installOpener();
    const s = atTerminal(skipped, '\ns');
    assert.strictEqual(s.code, 0, 'exit 0');
    assert.strictEqual(skipped.openerCalls().length, 1, 'the open is never declined; skipping happens at the poll');
    assert.match(s.out, /no API that creates one/, `the pointer stands, got: ${s.out}`);
    cleanup(skipped.root);

    // A read that fails during the poll must not blank the pointer's names.
    const broken = mkWorld({ login: 'owner', discussionsOn: true, categories: ['General'] });
    broken.installOpener({ breaks: true });
    const b = atTerminal(broken, '\ns');
    assert.strictEqual(b.code, 0, 'exit 0');
    assert.match(b.out, /the Daily, Weekly, Monthly, Brief categories do not exist yet/, `the pointer keeps the names the step read itself, got: ${b.out}`);
    cleanup(broken.root);

    const partial = mkWorld({ login: 'owner', discussionsOn: true, categories: ['General'] });
    partial.installOpener({ makes: ['General', 'Daily', 'Weekly', 'Monthly'] });
    const p = atTerminal(partial, '\n');
    assert.strictEqual(p.code, 0, 'exit 0');
    assert.match(p.out, /the Brief categories do not exist yet/, `the pointer names only what is still missing, got: ${p.out}`);
    cleanup(partial.root);
  });

  test('a terminal with no browser opener still asks and polls, and says the URL is by hand (#244)', () => {
    const world = mkWorld({ login: 'owner', discussionsOn: true, categories: ['General'] });
    // The world's own openers go, and its PATH is the system's with this
    // platform's opener left out, so no opener is found anywhere.
    const bin = path.join(world.root, 'bin');
    for (const name of ['open', 'xdg-open']) removeStubTool(bin, name);
    const opener = process.platform === 'darwin' ? 'open' : 'xdg-open';
    world.env.PATH = joinPath(bin, basePathWithout(world.root, opener), NODE_DIR);
    const { code, out } = atTerminal(world, '\n');
    assert.strictEqual(code, 0, 'exit 0');
    assert.match(out, /Press Enter to open/, `the gate still asks, got: ${out}`);
    assert.match(out, /no browser could be launched: open the URL above by hand/, 'and says the open did not happen');
    assert.match(out, /no API that creates one/, 'the pointer stands once the pipe closes');
    cleanup(world.root);
  });

  test('Discussions already on are left alone', () => {
    const world = mkWorld({ login: 'owner', discussionsOn: true });
    const { out } = runHomeSteps(world, DISCUSSIONS);
    assert.match(out, /Discussions are on/, `it reports the state, got: ${out}`);
    const calls = world.ghCalls().map((c) => c.join(' '));
    assert.ok(!calls.some((c) => c.includes('updateRepository')), `and never writes: ${fmtCalls(world.ghCalls())}`);
    cleanup(world.root);
  });
});
