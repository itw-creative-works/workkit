// Tests for workflow/home/wizard.js: the setup wizard's question (no terminal
// hands over the command, an answer short of yes leaves everything alone, the
// prompt on stderr, something in the way stops it). The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { fmtCalls } = require('../../lib/argv-log');
const { cleanup, mkRemote, mkWorld, inHome, setup } = require('./helpers');

describe('workflow/home: the wizard, the question', () => {
  test('without a terminal it names workkit setup --home, and asks nothing', () => {
    // Through home.js, as `workkit setup` asks it: the hand-off's stdin is a
    // pipe, so the node it starts has no terminal to ask at.
    const world = mkWorld({ login: 'owner' });
    world.env.WORKKIT_HOME_REMOTE = mkRemote(world.root);

    const { code, out } = inHome(world, ['setup'], { input: 'y\n' });
    assert.strictEqual(code, 0, 'it finishes rather than waiting for an answer');
    assert.ok(out.includes('`workkit setup --home`'), `and hands over the command that does it, got: ${out}`);
    assert.doesNotMatch(out, /\[y\/N\]/, `no question is put, got: ${out}`);
    const calls = world.ghCalls().map((c) => c.join(' '));
    assert.ok(!calls.some((c) => c.includes('repo create')), `nothing is created: ${fmtCalls(world.ghCalls())}`);
    assert.strictEqual(world.settings().site.repo, null, 'a machine that never answered gets no home');
    assert.ok(!fs.existsSync(world.tower), 'and nothing is cloned');
    cleanup(world.root);
  });

  test('an answer that is not yes leaves everything alone, and the function returns 0', () => {
    // Enter alone is the question's default, so the default is no.
    for (const [label, input] of [['n', 'n\n'], ['maybe', 'maybe\n'], ['Enter alone', '\n'], ['a closed stdin', '']]) {
      const world = mkWorld({ login: 'owner' });
      const { code, out } = setup(world, { input });
      assert.strictEqual(code, 0, `${label}: returns 0, got: ${out}`);
      assert.match(out, /home: left as it is/, `${label}: the skip line says so, got: ${out}`);
      assert.strictEqual(world.settings().site.repo, null, `${label}: and no home is recorded`);
      assert.ok(!fs.existsSync(world.tower), `${label}: nothing is cloned`);
      cleanup(world.root);
    }
  });

  test('the wizard question and its [y/N] hint are on stderr, none of it on stdout', () => {
    const world = mkWorld({ login: 'owner' });
    const { out, err } = setup(world, { input: 'n\n' });
    // `out` is stdout then stderr, so stdout is what comes before stderr's text.
    const stdout = out.slice(0, out.length - err.length);
    assert.match(err, /Create the private home repo owner\/workkit and make \S+ its clone\? \[y\/N\]/, `the prompt and hint are on stderr, got: ${err}`);
    assert.ok(!stdout.includes('Create the private home repo'), `the prompt is not on stdout, got: ${stdout}`);
    assert.ok(!stdout.includes('[y/N]'), `nor the hint, got: ${stdout}`);
    cleanup(world.root);
  });

  test('something in the way stops setup before it writes anything', () => {
    const world = mkWorld({ login: 'owner' });
    fs.mkdirSync(world.tower, { recursive: true });
    fs.writeFileSync(path.join(world.tower, 'mine.txt'), 'mine\n');
    const { code, out } = setup(world);
    assert.strictEqual(code, 0, 'setup never dies mid-way');
    assert.match(out, /move it aside/, `it names what is in the way, got: ${out}`);
    assert.doesNotMatch(out, /Discussions/, 'and no later step ran');
    assert.ok(!fs.existsSync(path.join(world.tower, 'package.json')), 'nothing was seeded over it');
    cleanup(world.root);
  });
});
