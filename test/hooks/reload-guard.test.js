// Tests for workflow:reload-guard's logic in hooks/mods/reload-guard.js: reloadGuardContext(stamp, fingerprint),
// the one-line notice when the kit's load-time surfaces differ from what the session stamped, and the plugin
// notice's pluginsInUse, pluginStamp and pluginNotices. What counts as a change, the stamp, and nagging once are
// test/mods/user-prompt-submit.test.ts; the events the module registers on, test/scripts/hooks-index.test.js.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods, textOf } = require('../lib/mods-inputs');

const STAMP = 'hooks.json:3f1c|agents/worker.md:1700000000000|skills/ship/SKILL.md:1700000000000';
const CHANGED = 'hooks.json:3f1c|agents/scout.md:1700000600000|agents/worker.md:1700000000000|skills/ship/SKILL.md:1700000000000';
const say = (stamp, fingerprint) => textOf(mods('reload-guard').reloadGuardContext(stamp, fingerprint));

describe('reload-guard: an unchanged checkout is silent', () => {
  test('prompt after a stamp with nothing touched: no output', () => {
    assert.strictEqual(say(STAMP, STAMP), '', 'nothing changed, nothing to say');
  });
});

describe('reload-guard: a change nags', () => {
  test('the notice is valid UserPromptSubmit context: one line naming /reload-plugins', () => {
    const out = say(STAMP, CHANGED);
    assert.ok(out.includes('/reload-plugins'), `the change is announced, got: ${out}`);
    assert.ok(out.includes('already live'), 'and says what does NOT need a reload');
    assert.strictEqual(out.split('\n').length, 1, 'exactly one line');
  });
});

describe('reload-guard.js: surfacePaths', () => {
  test('surfacePaths lists agents/*.md, each SKILL.md, hooks/register.js, the lexer, serial-name and issue-format files a mod reaches outside hooks/, and every file under hooks/mods at any depth', async () => {
    const tree = {
      agents: [{ name: 'worker.md', kind: 'file' }, { name: 'notes.txt', kind: 'file' }],
      skills: [{ name: 'ship', kind: 'dir' }],
      'hooks/mods': [{ name: 'a.js', kind: 'file' }, { name: 'commit-gate', kind: 'dir' }],
      'hooks/mods/commit-gate': [{ name: 'checks.js', kind: 'file' }, { name: 'deep', kind: 'dir' }],
      'hooks/mods/commit-gate/deep': [{ name: 'prompt.md', kind: 'file' }],
    };
    const paths = await mods('reload-guard').surfacePaths(async (dir) => tree[dir] ?? []);
    const want = ['agents/worker.md', 'skills/ship/SKILL.md', 'hooks/register.js', 'hooks/engine.js', 'packages/core/test/lib/lexer.js',
      'packages/core/test/lib/serial-name.js', 'tower/app/targets/web/src/assets/js/libs/tower/github/issue-format.js', 'hooks/mods/a.js', 'hooks/mods/commit-gate/checks.js', 'hooks/mods/commit-gate/deep/prompt.md'];
    assert.deepStrictEqual([...paths].sort(), [...want].sort(), 'the surfaces, a non-.md agent file left out');
  });
});

describe('reload-guard.js: pluginsInUse', () => {
  test('a marketplace record, a second record of the same name from another marketplace, and a plugin folder: each plugin named with its versions and folders, the two records merged', () => {
    const installed = JSON.stringify({
      version: 2,
      plugins: {
        'omega@omega': [{ scope: 'user', installPath: '/c/omega/1.0.0', version: '1.0.0' }],
        'omega@mirror': [{ scope: 'project', installPath: '/c/mirror/1.1.0', version: '1.1.0' }],
      },
    });
    const marketplaces = JSON.stringify({
      omega: { source: { source: 'github', repo: 'acme/omega' }, installLocation: '/m/omega' },
      mirror: { source: { source: 'directory', path: '/m/mirror' }, installLocation: '/m/mirror' },
    });
    const dirs = [{ folder: '/d/harness', manifest: JSON.stringify({ name: 'harness', version: '2.0.0' }) }];
    const inUse = mods('reload-guard').pluginsInUse({ installed, marketplaces, dirs });
    const sorted = Object.fromEntries(Object.entries(inUse)
      .map(([name, p]) => [name, { versions: [...p.versions].sort(), folders: [...p.folders].sort() }]));
    assert.deepStrictEqual(sorted, {
      omega: { versions: ['1.0.0', '1.1.0'], folders: ['/m/mirror', '/m/omega'] },
      harness: { versions: ['2.0.0'], folders: ['/d/harness'] },
    }, 'one entry per plugin name, its records merged');
  });
});

describe('reload-guard.js: pluginStamp', () => {
  test('two records of one plugin in either order give the same text', () => {
    const stamp = (versions) => mods('reload-guard').pluginStamp({ omega: { versions, folders: ['/m/a', '/m/b'] } }, { '/m/a': 'v2.0.0', '/m/b': 'v1.0.0' });
    assert.deepStrictEqual(stamp(['1.1.0', '1.0.0']), { omega: '1.0.0, 1.1.0, v1.0.0, v2.0.0' }, 'versions, then tags, each sorted');
    assert.deepStrictEqual(stamp(['1.0.0', '1.1.0']), { omega: '1.0.0, 1.1.0, v1.0.0, v2.0.0' }, 'the reordered records: the same text');
  });
});

describe('reload-guard.js: pluginNotices', () => {
  const notices = (saved, told, now) => mods('reload-guard').pluginNotices(saved, told, now);
  const START = { omega: '1.0.0, v1.0.0' };

  test('an unchanged plugin: no line', () => {
    assert.deepStrictEqual(notices(START, {}, { omega: '1.0.0, v1.0.0' }), [], 'nothing moved');
  });

  test('a changed plugin: one line naming it, its text then and now, and the restart', () => {
    assert.deepStrictEqual(notices(START, {}, { omega: '1.0.0, v1.1.0' }),
      ['omega updated from 1.0.0, v1.0.0 to 1.0.0, v1.1.0 since this session started: restart to load it.'], 'the one line');
  });

  test('a change already told: no line; a further change: a line again, from the start', () => {
    assert.deepStrictEqual(notices(START, { omega: '1.0.0, v1.1.0' }, { omega: '1.0.0, v1.1.0' }), [], 'told once');
    assert.deepStrictEqual(notices(START, { omega: '1.0.0, v1.1.0' }, { omega: '1.0.0, v1.2.0' }),
      ['omega updated from 1.0.0, v1.0.0 to 1.0.0, v1.2.0 since this session started: restart to load it.'], 'the further change');
  });

  test('a plugin missing now, or new since the start: no line', () => {
    assert.deepStrictEqual(notices(START, {}, {}), [], 'gone since the start');
    assert.deepStrictEqual(notices({}, {}, { harness: '2.0.0' }), [], 'new since the start');
  });
});
