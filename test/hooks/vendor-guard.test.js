// Tests for safety:vendor-guard's logic, vendorGuardVerdict({ file, root, ignored, generated }) in
// hooks/mods/vendor-guard.js: _attic/ first with no read, then the generated check's answer (a reason or a failed
// read), then .env* and .workkit/, then a gitignored file; and vendorGuardGuard over a real repo, the path judged from
// its root. The check's own cases are generated.test.js; the hooks module's run, test/mods/pre-tool-use-files.test.ts.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, WORKKIT_DIR: W,
} = require('../lib/harness');
const { gitPath, homeEnv, spawnSync } = require('../lib/platform');
const { mods } = require('../lib/mods-inputs');
const { ioIn } = require('../../workflow/lib/io');

const TAIL = 'Edit the SOURCE, not the output; a bug in a dependency gets fixed upstream, never patched in place.';
const BLOCK = (file, why) => `vendor-guard: BLOCKED edit to ${file}: ${why} ${TAIL}`;
const UNREAD_HEAD = (file) => `vendor-guard: BLOCKED edit to ${file}: git could not read whether it is generated output (`;
const UNREAD_TAIL = '). Fix git, then edit again.';
const NODE_MODULES = 'node_modules/ is installed output.';
const VENDORED = 'generated/vendored directory.';
const MARKED = '.gitattributes marks it linguist-generated.';
const IGNORED = 'the file is gitignored: generated/runtime files are not hand-edited (designed exceptions: _attic/, .workkit/, .env*).';
const READ = ['git', '-c', 'core.quotePath=false', 'check-attr', '-z', '--stdin', 'linguist-generated', 'linguist-vendored', 'linguist-documentation'];

/**
 * The verdict for `file`, judged from `root` (whole when outside it), the check answering `answer` and check-ignore
 * true for the paths in `ignoredPaths`; `asked` counts each call of the two.
 */
const judge = async (file, { root = '/repo', answer = null, ignoredPaths = [] } = {}) => {
  const asked = { generated: 0, ignored: 0 };
  const verdict = await mods('vendor-guard').vendorGuardVerdict({
    file,
    rel: file?.startsWith(`${root}/`) ? file.slice(root.length + 1) : file,
    root,
    ignored: async (path) => { asked.ignored += 1; return ignoredPaths.includes(path); },
    generated: async () => { asked.generated += 1; return answer; },
  });
  return { deny: verdict && typeof verdict.deny === 'string' ? verdict.deny.replace(/\n$/, '') : null, asked };
};

describe('vendor-guard: the generated check\'s answer', () => {
  test('a reason: the edit is denied naming it', async () => {
    const file = '/repo/site/demo/app.js';
    const { deny, asked } = await judge(file, { answer: { why: MARKED } });
    assert.strictEqual(deny, BLOCK(file, MARKED), 'the refusal names the reason and the source-not-output rule');
    assert.strictEqual(asked.generated, 1, 'the check asked once');
  });

  test('no reason and no ignore: an ordinary source file passes in silence', async () => {
    assert.strictEqual((await judge('/repo/src/index.js')).deny, null, 'a source edit says nothing');
  });

  test('case 15: a read of the marks that failed: denied, naming the read and its failure', async () => {
    const runs = [
      ['exited 128', { exitCode: 128, stdout: '', stderr: 'fatal: bad attributes\n', isStarted: true }, ['128', 'fatal: bad attributes']],
      ['did not start', { exitCode: null, stdout: '', stderr: 'spawn git ENOENT', isStarted: false }, ['spawn git ENOENT']],
    ];
    for (const [how, run, said] of runs) {
      const file = '/repo/src/app.js';
      const { deny } = await judge(file, { answer: { unread: { argv: READ, run } } });
      assert.ok(deny !== null && deny.startsWith(UNREAD_HEAD(file)) && deny.endsWith(UNREAD_TAIL), `${how}: the failed-read refusal, got: ${deny}`);
      for (const text of ['check-attr', ...said]) assert.ok(deny.includes(text), `${how}: names ${text}, got: ${deny}`);
    }
  });

  test('a failed read with nothing on stderr: the refusal names the read and its exit alone', async () => {
    const file = '/repo/src/app.js';
    const run = { exitCode: 128, stdout: '', stderr: '', isStarted: true };
    const { deny } = await judge(file, { answer: { unread: { argv: READ, run } } });
    assert.strictEqual(deny, `${UNREAD_HEAD(file)}${READ.join(' ')}: 128${UNREAD_TAIL}`);
  });
});

/**
 * A real repo `proj` with a src/ folder and `attributes` as its .gitattributes, checked out under `parent`, and
 * vendorGuardGuard over the real machine: `guard(rel)` is the deny for an Edit or Write of the repo's `rel`, null
 * for none, and `typed(rel)` that path as typed.
 */
const repoUnder = (parent, attributes = '') => {
  const at = mkTmp('wk-vendor-guard-');
  const repo = path.join(at, parent, 'proj');
  const env = homeEnv(path.join(at, 'home'), { PATH: process.env.PATH });
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.gitattributes'), attributes);
  fs.mkdirSync(path.join(at, 'home'));
  const res = spawnSync('git', ['init', '-q'], { cwd: repo, encoding: 'utf8', env });
  assert.strictEqual(res.status, 0, `git init, stderr: ${res.stderr}`);
  const typed = (rel) => `${gitPath(repo)}/${rel}`;
  return { typed, guard: async (rel) => (await mods('vendor-guard').vendorGuardGuard({ typed: typed(rel), ...ioIn(env) }))?.deny ?? null };
};

describe('vendor-guard: the path judged from the repo root, never the folders above it', () => {
  test('a repo checked out under a vendor/ folder: a Write of its src/app.js passes, of its own vendor/lib.js is denied', async () => {
    const { typed, guard } = repoUnder('vendor');
    assert.strictEqual(await guard('src/app.js'), null, 'the folders above the repo name nothing');
    assert.strictEqual(await guard('vendor/lib.js'), BLOCK(typed('vendor/lib.js'), VENDORED), 'the repo\'s own vendor/');
  });

  test('a repo checked out under an _attic/ folder: a Write of its node_modules/x.js is denied, of its own _attic/x.js passes', async () => {
    const { typed, guard } = repoUnder('_attic');
    assert.strictEqual(await guard('node_modules/x.js'), BLOCK(typed('node_modules/x.js'), NODE_MODULES), 'the _attic/ above the repo exempts nothing');
    assert.strictEqual(await guard('_attic/x.js'), null, 'the repo\'s own _attic/');
  });
});

describe('vendor-guard: the marks of a real repo', () => {
  test('an Edit of a file marked linguist-documentation alone passes; of one marked linguist-generated too is denied', async () => {
    const { typed, guard } = repoUnder('work', '_posts/** linguist-documentation\ngen/** linguist-generated linguist-documentation\n');
    assert.strictEqual(await guard('_posts/a.md'), null, 'docs are edited by hand');
    assert.strictEqual(await guard('gen/a.md'), BLOCK(typed('gen/a.md'), MARKED), 'the generated mark still counts');
  });
});

describe('vendor-guard: the order of its rules', () => {
  test('case 16: _attic/dist/x.js and _attic/node_modules/a.js pass with no read at all', async () => {
    for (const file of ['/repo/_attic/dist/x.js', '_attic/node_modules/a.js']) {
      const { deny, asked } = await judge(file, { answer: { why: NODE_MODULES }, ignoredPaths: [file] });
      assert.strictEqual(deny, null, `${file}: passes`);
      assert.deepStrictEqual(asked, { generated: 0, ignored: 0 }, `${file}: neither the check nor check-ignore asked`);
    }
  });

  test('case 16: a .workkit/ file inside node_modules/ is denied: the check stands ahead of the .workkit/ exemption', async () => {
    const file = `/repo/node_modules/pkg/${W}/notes.md`;
    assert.strictEqual((await judge(file, { answer: { why: NODE_MODULES } })).deny, BLOCK(file, NODE_MODULES));
  });

  test('case 16: a gitignored file the check does not name is denied as gitignored; a gitignored .env or .workkit/ file passes', async () => {
    const ignoredPaths = ['/repo/generated.json', '/repo/.env', `/repo/${W}/capture.md`];
    assert.strictEqual((await judge('/repo/generated.json', { ignoredPaths })).deny, BLOCK('/repo/generated.json', IGNORED), 'gitignored');
    for (const file of ['/repo/.env', `/repo/${W}/capture.md`]) {
      assert.strictEqual((await judge(file, { ignoredPaths })).deny, null, `${file}: exempt ahead of the gitignore rule`);
    }
  });

  test('a missing file_path: no verdict, and nothing asked', async () => {
    const { deny, asked } = await judge(null);
    assert.strictEqual(deny, null, 'no file, no verdict');
    assert.deepStrictEqual(asked, { generated: 0, ignored: 0 }, 'nothing asked');
  });
});
