// Tests for workflow:standards's logic: healing a repo, and relaying only the
// lines the engine itself printed, with the indent and the glyph taken off.
// The heal results are the real engine's. The shared prologue is ./helpers.js;
// "a subdirectory session resolves to the repo root" is test/mods/session-start.test.ts.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const {
  describe, test, after,
} = require('../../lib/harness');
const { runResult } = require('../../lib/mods-inputs');
const { speak } = require('../../lib/speak');
const {
  BASE_PATH, cleanup, makeRepo, heal, say, dropPathWithoutGh,
} = require('./helpers');

describe('workflow:standards: healing a repo', () => {
  after(() => dropPathWithoutGh());

  test('unstandardized repo: heals it and reports what changed', () => {
    const repo = makeRepo();
    const ctx = say({ participation: 'enabled' }, heal(repo));
    assert.ok(fs.existsSync(path.join(repo, '.github', 'ISSUE_TEMPLATE', 'bug.md')), 'the engine healed the repo');
    assert.ok(ctx.includes('issue forms'), `reports the forms, got: ${ctx}`);
    assert.ok(ctx.includes('gitignore'), `reports the gitignore heal, got: ${ctx}`);
    assert.ok(!ctx.includes('\x1b'), 'no ANSI colors');
    cleanup(repo);
  });

  // The heal runs with no gh on PATH, and a missing gh is a warning every run.
  test('already-standardized repo: skips are not news, only the missing gh is', () => {
    const repo = makeRepo();
    assert.ok(say({ participation: 'enabled' }, heal(repo)).length > 0, 'the first heal reported');
    const again = say({ participation: 'enabled' }, heal(repo)).split('\n').slice(1);
    assert.deepStrictEqual(again, ['labels: gh is not on this machine; skipped'], 'an all-skip run says only the gh warning');
    cleanup(repo);
  });

  // The heal's capture is both streams, so a child tool the engine ran writes
  // into it too; only a line in the engine's own voice is a heal action.
  test('a raw line from a child tool is not relayed as a heal action', () => {
    const result = runResult({ stderr: '  ✓ gitignore: added .workkit/*\ncp: /nowhere/thing: No such file or directory\n' });
    const ctx = say({ participation: 'enabled' }, result);
    assert.ok(ctx.includes('gitignore: added'), `the engine's own line is relayed, got: ${ctx}`);
    assert.ok(!ctx.includes('cp:'), `and the child tool's is not, got: ${ctx}`);
  });

  // A real logger line through the relay, so the shape it filters on can never
  // drift from the shape the engine prints.
  test('the relay\'s pattern matches a line the engine really prints', () => {
    const said = speak(["v.ok('engine: linked a to b');"], { PATH: BASE_PATH, WORKKIT_LOG_INDENT: '  ', WORKKIT_LOG_STDERR: '1' });
    const ctx = say({ participation: 'enabled' }, runResult({ stdout: said.stdout, stderr: said.stderr }));
    assert.ok(ctx.split('\n').includes('engine: linked a to b'), `relayed whole, indent and glyph off, got: ${JSON.stringify(ctx)}`);
  });
});
