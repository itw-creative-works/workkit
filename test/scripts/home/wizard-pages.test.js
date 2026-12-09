// Tests for workflow/home/services.js: the setup wizard's Pages step (the gh-pages
// root asked for, a refusal warned, no branch made by setup).
// The shared prologue is ./helpers.js.

const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { fmtCalls } = require('../../lib/argv-log');
const { cleanup, mkWorld, runHomeSteps, setup } = require('./helpers');
const { PAGES_REFUSED } = require('./home-answers');

describe('workflow/home: the wizard, Pages', () => {
  const pages = (world) => runHomeSteps(world, [['services', 'pages', ['owner/workkit']]]);

  test('Pages is asked for the gh-pages branch at its root, and a refusal warns with the fix', () => {
    const world = mkWorld({ login: 'owner' });
    const ok = pages(world);
    const posted = world.ghCalls().map((c) => c.join(' ')).find((c) => c.includes('POST'));
    assert.ok(posted && posted.includes('source[branch]=gh-pages'), `the branch that carries only the build: ${fmtCalls(world.ghCalls())}`);
    assert.ok(posted.includes('source[path]=/'), 'served from its root, so no folder is named for a Pages rule');
    assert.ok(!posted.includes('/docs'), 'and nothing on main is published at all');
    assert.match(ok.out, /serves .* from gh-pages \//, `and it says so, got: ${ok.out}`);

    const refused = mkWorld({ login: 'owner', pagesFails: true });
    const { code, out } = pages(refused);
    assert.strictEqual(code, 0, 'a refusal never stops the wizard');
    assert.ok(out.includes(`home: could not enable GitHub Pages on owner/workkit: ${PAGES_REFUSED}; a private repo needs a paid plan`), `gh's reason before the fix, got: ${out}`);
    assert.match(out, /settings\/pages/, `it warns with the fix, got: ${out}`);
    cleanup(world.root); cleanup(refused.root);
  });

  test('setup creates no branch: the publish makes gh-pages when it first pushes', () => {
    // The wizard creates the repo, Discussions and Pages;
    // a branch is generated output and belongs to whatever generates it.
    const world = mkWorld({ login: 'owner' });
    setup(world);
    const branches = spawnSync('git', ['-C', world.tower, 'branch', '-a'], { encoding: 'utf8' }).stdout;
    assert.doesNotMatch(branches, /gh-pages/, `no gh-pages anywhere yet: ${branches}`);
    cleanup(world.root);
  });
});
