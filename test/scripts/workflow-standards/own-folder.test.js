// Tests for a plain folder, one in no repo: `standards.js --start <folder>` making it a git repo and
// setting it up, the folders it never makes one of (initFolder in workflow/standards/own.js), and a
// no given there and taken back. When the hook asks it is test/mods/. The machine is ./own-world.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, WORKKIT_DIR: W } = require('../../lib/harness');
const { gitPath } = require('../../lib/platform');
const { OPT_IN_SHAPES } = require('../../lib/git-repo');
const {
  mkWorld, engine, stateOf, filesOf, each,
} = require('./own-world');

// The home's own folders, which OneDrive may keep a copy of.
const HOME_FOLDERS = ['Desktop', 'Documents', 'Downloads', 'Movies', 'Music', 'Pictures', 'Public', 'Videos'];

/** The home's folder `work`, a repo in it at <deep>, on the machine's roster when <listed>. */
const holding = (w, deep, listed = false) => {
  const repo = w.repo('inner', { at: path.join(w.home, 'work', ...deep), settings: listed ? OPT_IN_SHAPES.current : null });
  if (listed) w.roster({ [gitPath(repo)]: 'enabled' });
  return w.folder('work');
};

const hasRepo = (folder) => fs.existsSync(path.join(folder, '.git'));

describe('standards.js --start: a plain folder', () => {
  test('case 38: a folder below the Desktop holding its first file, and one that held files already: a git repo, enabled, nothing staged or committed', async () => {
    await each([
      ['its first file', { 'index.html': '<!doctype html>\n' }],
      ['files already', { 'notes.txt': 'x\n', 'src/app.js': 'x\n', 'src/deep/more.js': 'x\n' }],
    ], async (what, files) => {
      const w = mkWorld();
      const folder = w.folder(path.join('Desktop', 'site'), files);
      const { code, said } = await engine(w, folder, '--start');
      assert.strictEqual(code, 0, `${what}: exit 0, got: ${said}`);
      assert.strictEqual(await stateOf(w, folder), 'enabled', `${what}: --state answers enabled, got: ${said}`);
      assert.strictEqual(w.git(folder, 'rev-parse', '--show-toplevel'), gitPath(folder), `${what}: the folder is the repo's root`);
      assert.strictEqual(w.git(folder, 'ls-files'), '', `${what}: nothing is staged`);
      assert.strictEqual(w.git(folder, 'rev-list', '--all'), '', `${what}: nothing is committed`);
    });
  });

  test('case 39: each folder left out for its own reason: no repo made, nothing written, nothing said', async () => {
    await each([
      ['the home folder', (w) => w.folder('.')],
      ...HOME_FOLDERS.map((name) => [`the home's ${name}`, (w) => w.folder(name)]),
      ['the OneDrive folder', (w) => w.folder('OneDrive')],
      ['OneDrive\'s Desktop', (w) => w.folder(path.join('OneDrive', 'Desktop'))],
      ['a company OneDrive\'s Documents', (w) => w.folder(path.join('OneDrive - Acme', 'Documents'))],
      ['a folder holding a roster repo five levels down', (w) => holding(w, ['a', 'b', 'c', 'd', 'inner'], true)],
      ['a folder holding a repo four levels down', (w) => holding(w, ['a', 'b', 'c', 'inner'])],
      ['a Mercurial copy', (w) => w.folder('copy', { 'notes.txt': 'x\n', '.hg/requires': 'x\n' })],
      ['a folder of a Subversion copy', (w) => { w.folder('copy', { '.svn/format': '12\n' }); return w.folder(path.join('copy', 'src')); }],
      ['a folder of a Jujutsu copy', (w) => { w.folder('copy', { '.jj/repo/store/type': 'git\n' }); return w.folder(path.join('copy', 'src')); }],
      ['the temp folder', (w) => { const at = path.join(w.tmp, 'site'); fs.mkdirSync(at); fs.writeFileSync(path.join(at, 'notes.txt'), 'x\n'); return at; }],
      ['below a hidden folder', (w) => w.folder(path.join('.shell', 'site'))],
      ['below ~/Library', (w) => w.folder(path.join('Library', 'site'))],
      ['a folder that says no', (w) => w.folder('site', { 'notes.txt': 'x\n', '.workkit/settings.json': '{ "enabled": false }\n' })],
      ['a folder declined there', async (w) => { const at = w.folder('site'); await engine(w, at, '--decline'); return at; }],
    ], async (what, make) => {
      const w = mkWorld();
      const folder = await make(w);
      const before = filesOf(folder);
      const { code, said } = await engine(w, folder, '--start');
      assert.deepStrictEqual({ code, said, repo: hasRepo(folder) }, { code: 0, said: '', repo: false }, `${what}: exit 0, silent, no repo`);
      assert.deepStrictEqual(filesOf(folder), before, `${what}: nothing is written`);
    });
  });

  test('case 39: the twins of those folders that no reason leaves out: a repo is made in each', async () => {
    await each([
      ['a folder in OneDrive\'s Desktop', (w) => w.folder(path.join('OneDrive', 'Desktop', 'site'))],
      ['a Desktop that is not the home\'s own', (w) => w.folder(path.join('work', 'Desktop'))],
      ['a folder holding a repo five levels down, on no roster', (w) => holding(w, ['a', 'b', 'c', 'd', 'inner'])],
      ['a folder whose one repo sits below a hidden folder', (w) => holding(w, ['.cache', 'inner'])],
      ['a folder whose one repo sits in node_modules', (w) => holding(w, ['node_modules', 'inner'])],
    ], async (what, make) => {
      const w = mkWorld();
      const folder = make(w);
      const { said } = await engine(w, folder, '--start');
      assert.strictEqual(await stateOf(w, folder), 'enabled', `${what}: --state answers enabled, got: ${said}`);
    });
  });
});

describe('standards.js --decline: a plain folder', () => {
  test('case 7: the no is written in the folder\'s own settings file, its other keys kept, and said; no repo is made', async () => {
    await each([
      ['no file', {}, { enabled: false }],
      ['a file with another key', { '.workkit/settings.json': '{ "docs": { "bullets": true } }\n' }, { enabled: false, docs: { bullets: true } }],
    ], async (what, files, written) => {
      const w = mkWorld();
      const folder = w.folder('site', { 'notes.txt': 'x\n', ...files });
      const { code, said } = await engine(w, folder, '--decline');
      assert.strictEqual(code, 0, `${what}: exit 0, got: ${said}`);
      const file = path.join(folder, W, 'settings.json');
      assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), written, `${what}: the file's keys`);
      assert.match(said, /settings\.json/, `${what}: it names the file it wrote, got: ${said}`);
      assert.strictEqual(hasRepo(folder), false, `${what}: no repo is made`);
    });
  });
});

describe('standards.js --state and --enable: a plain folder', () => {
  const NO = '{ "enabled": false, "docs": { "bullets": true } }\n';

  test('one that holds a no: --state answers disabled, and --enable writes the yes over it, its other keys kept, says so in one line and makes no repo, which --start then may', async () => {
    const w = mkWorld();
    const folder = w.folder('site', { 'notes.txt': 'x\n', '.workkit/settings.json': NO });
    assert.strictEqual(await stateOf(w, folder), 'disabled', '--state answers disabled');
    const { code, said } = await engine(w, folder, '--enable');
    assert.strictEqual(code, 0, `exit 0, got: ${said}`);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(folder, W, 'settings.json'), 'utf8')), { enabled: true, docs: { bullets: true } }, 'the file\'s keys');
    assert.match(said.trim(), /^✓ .*settings\.json.*$/, `one line naming the file, got: ${said}`);
    assert.strictEqual(hasRepo(folder), false, 'no repo is made');
    const started = await engine(w, folder, '--start');
    assert.strictEqual(await stateOf(w, folder), 'enabled', `the no is gone, so --start sets it up, got: ${started.said}`);
  });

  test('one with no answer, a Subversion copy, and the home folder, whose settings file is the machine\'s own: nogit, and --enable writes nothing', async () => {
    await each([
      ['no answer', (w) => w.folder('site')],
      ['a Subversion copy', (w) => w.folder('copy', { '.svn/format': '12\n', '.workkit/settings.json': NO })],
      ['the home folder', (w) => { fs.writeFileSync(path.join(w.user, 'settings.json'), NO); return w.home; }],
    ], async (what, make) => {
      const w = mkWorld();
      const folder = make(w);
      const before = filesOf(folder);
      assert.strictEqual(await stateOf(w, folder), 'nogit', `${what}: --state answers nogit`);
      const { code, said } = await engine(w, folder, '--enable');
      assert.strictEqual(code, 0, `${what}: exit 0, got: ${said}`);
      assert.match(said, /not a git repo/, `${what}: it says why, got: ${said}`);
      assert.deepStrictEqual(filesOf(folder), before, `${what}: nothing is written`);
    });
  });
});
