// Tests for the one generated check, hooks/mods/generated.js: generatedReads (the read and the kinds it needs),
// generatedFrom (the answer from what they returned) and generatedOf (both over an io's run and stat, and the files that
// count as docs), over a real repo and real git, each case its own copy, and the $.workkit noun's two methods. The guards asking it:
// vendor-guard, commit-gate/new-files and script-write's suites, and test/mods/pre-tool-use-files.test.ts.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, seeded,
} = require('../lib/harness');
const { gitPath, homeEnv, spawnSync } = require('../lib/platform');
const { mods } = require('../lib/mods-inputs');
const { ioIn } = require('../../workflow/lib/io');

// The one read of the working tree's marks.
const READ = ['git', '-c', 'core.quotePath=false', 'check-attr', '-z', '--stdin', 'linguist-generated', 'linguist-vendored', 'linguist-documentation'];

// Each reason as the check gives it, the text vendor-guard's refusal names.
const WHY = {
  installed: 'node_modules/ is installed output.',
  vendored: 'generated/vendored directory.',
  output: 'a dist/ or build/ directly under a package root is generated output.',
  lockfile: 'lockfiles are owned by their package managers.',
  minified: 'a minified file is generated output.',
  caller: "a workflow named workkit-* is workkit's, never an agent's edit, and workkit rewrites it; put the repo's own CI commands in hooks.beforeInstall or hooks.afterInstall, and its Windows runs in ci.windows, in .workkit/settings.json.",
  marked: '.gitattributes marks it linguist-generated.',
  markedVendored: '.gitattributes marks it linguist-vendored.',
};

// A repo with a root package.json, a package with its own, and two source trees each holding a build/ folder.
const TREE = {
  'package.json': '{}\n',
  'packages/foo/package.json': '{}\n',
  'packages/foo/src/test/suites/build/x.test.js': 'test();\n',
  'src/app.js': 'module.exports = 1;\n',
  'src/assets/build/tool.js': 'module.exports = 2;\n',
};

/** A new repo at `repo` under the scratch home `home`. */
const gitInit = (repo, home) => {
  fs.mkdirSync(repo, { recursive: true });
  const res = spawnSync('git', ['init', '-q'], { cwd: repo, encoding: 'utf8', env: homeEnv(home, { PATH: process.env.PATH }) });
  if (res.status !== 0) throw new Error(`git init: ${res.stderr}`);
};

const seed = seeded((dir) => {
  const repo = path.join(dir, 'repo');
  for (const [rel, text] of Object.entries(TREE)) {
    fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
    fs.writeFileSync(path.join(repo, rel), text);
  }
  fs.mkdirSync(path.join(dir, 'home'));
  gitInit(repo, path.join(dir, 'home'));
});

// The folders a repo is checked out under, each one a default would name were it inside the repo: the dist/ and
// build/ sit in a folder holding a package.json.
const PARENTS = ['vendor', 'node_modules', '.bundle', 'pkg/dist', 'pkg/build'];

// A repo `proj` under each of PARENTS.
const nestedSeed = seeded((dir) => {
  fs.mkdirSync(path.join(dir, 'home'));
  fs.mkdirSync(path.join(dir, 'pkg'));
  fs.writeFileSync(path.join(dir, 'pkg', 'package.json'), '{}\n');
  for (const parent of PARENTS) gitInit(path.join(dir, parent, 'proj'), path.join(dir, 'home'));
});

/** A copy of the repo: its path, the real io under its scratch home, its .gitattributes written by `attributes`, and `git`. */
const mkWorld = () => {
  const at = mkTmp('wk-generated-');
  seed(at);
  const repo = path.join(at, 'repo');
  const env = homeEnv(path.join(at, 'home'), { PATH: process.env.PATH });
  const git = (...args) => {
    const res = spawnSync('git', args, { cwd: repo, encoding: 'utf8', env });
    assert.strictEqual(res.status, 0, `git ${args.join(' ')}, stderr: ${res.stderr}`);
  };
  return {
    repo, io: ioIn(env), git, attributes: (text) => fs.writeFileSync(path.join(repo, '.gitattributes'), text),
  };
};

/** The world's io with each run it starts recorded in `runs`. */
const recorded = (w) => {
  const runs = [];
  return { runs, io: { ...w.io, run: (argv, init) => { runs.push({ argv, init }); return w.io.run(argv, init); } } };
};

const generated = () => mods('generated');

// `{ file, why }` lists in file order, so two answers compare whatever order each came in.
const byFile = (list) => [...list].sort((a, b) => (a.file < b.file ? -1 : Number(a.file > b.file)));
const named = (table) => byFile(Object.entries(table).map(([file, why]) => ({ file, why })));

/** What generatedOf names among `files` in the world's working tree, its read made. */
const markedIn = async (w, files) => {
  const { marked, unread } = await generated().generatedOf(w.io, w.repo, files);
  assert.strictEqual(unread, null, 'the marks were read');
  return byFile(marked);
};

/** The files that count as docs among `files` in the world's working tree, in generatedOf's own order. */
const docsIn = async (w, files) => {
  const { docs, unread } = await generated().generatedOf(w.io, w.repo, files);
  assert.strictEqual(unread, null, 'the marks were read');
  return docs;
};

// check-attr -z's answer for rows of [path, linguist-generated's value, linguist-vendored's, linguist-documentation's].
const attrOut = (rows) => rows.map(([p, g, v, d = 'unspecified']) => `${p}\0linguist-generated\0${g}\0${p}\0linguist-vendored\0${v}\0${p}\0linguist-documentation\0${d}\0`).join('');

describe('generated: the kit\'s defaults, with no mark', () => {
  test('case 7: installed, vendored, lockfile, minified, the heal\'s caller and a dist/ or build/ under a package root are named with their reasons; a build/ deep in a source tree, src/app.js and a file merely named dist.js are not', async () => {
    const lockfiles = ['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'bun.lockb', 'Gemfile.lock', 'Podfile.lock', 'composer.lock'];
    const want = {
      'node_modules/a/x.js': WHY.installed,
      'vendor/lib.rb': WHY.vendored,
      '.bundle/config': WHY.vendored,
      ...Object.fromEntries(lockfiles.map((f) => [f, WHY.lockfile])),
      'app.min.js': WHY.minified,
      '.github/workflows/workkit-checks.yml': WHY.caller,
      'dist/app.js': WHY.output,
      'build/out.css': WHY.output,
      'packages/foo/dist/index.js': WHY.output,
      // A folder that is not there cannot be disproved, so it counts as a package root.
      'packages/new/dist/x.js': WHY.output,
    };
    const source = ['src/assets/build/tool.js', 'packages/foo/src/test/suites/build/x.test.js', 'src/app.js', 'src/dist.js', 'dist.js'];
    assert.deepStrictEqual(await markedIn(mkWorld(), [...Object.keys(want), ...source]), named(want));
  });

  test('case 29: Cargo.lock, go.sum, poetry.lock, Pipfile.lock and uv.lock are lockfiles, and assets/site.min.css is minified', async () => {
    const want = {
      ...Object.fromEntries(['Cargo.lock', 'go.sum', 'poetry.lock', 'Pipfile.lock', 'uv.lock'].map((f) => [f, WHY.lockfile])),
      'assets/site.min.css': WHY.minified,
    };
    assert.deepStrictEqual(await markedIn(mkWorld(), Object.keys(want)), named(want));
  });
});

describe('generated: the path the defaults judge', () => {
  test('a repo checked out under vendor/, node_modules/ or .bundle/, or under a dist/ or build/ whose parent holds a package.json: its src/app.js is not named, its own vendor/lib.js is', async () => {
    const at = mkTmp('wk-generated-under-');
    nestedSeed(at);
    const io = ioIn(homeEnv(path.join(at, 'home'), { PATH: process.env.PATH }));
    for (const parent of PARENTS) {
      const { marked, unread } = await generated().generatedOf(io, path.join(at, parent, 'proj'), ['src/app.js', 'vendor/lib.js']);
      assert.strictEqual(unread, null, `${parent}: the marks were read`);
      assert.deepStrictEqual(marked, [{ file: 'vendor/lib.js', why: WHY.vendored }], `${parent}: the repo's own vendor/ alone`);
    }
  });

  test('outside a repo the whole path is walked from its drive root: a dist/ under a package root is named; a build/ in a plain source folder and a dist/ at a drive root that is no package root are not', async () => {
    const kinds = {
      'D:/': 'dir', 'D:/a': 'dir', 'D:/a/repo': 'dir', 'D:/a/repo/package.json': 'file', 'D:/a/repo/dist': 'dir', 'D:/a/repo/src': 'dir', 'D:/a/repo/src/build': 'dir',
    };
    // A drive path no test machine has: its kinds answered from the table, and no git started with no repo.
    const io = {
      run: async (argv) => assert.fail(`no program starts outside a repo, got: ${argv.join(' ')}`),
      stat: async (p) => (p in kinds ? { kind: kinds[p] } : null),
    };
    const { marked, unread } = await generated().generatedOf(io, null, ['D:/a/repo/dist/x.js', 'D:/a/repo/src/build/x.js', 'D:/dist/x.js']);
    assert.strictEqual(unread, null, 'no read to fail');
    assert.deepStrictEqual(marked, [{ file: 'D:/a/repo/dist/x.js', why: WHY.output }], 'the package root\'s dist/ alone');
  });
});

describe('generated: git\'s marks', () => {
  test('case 8: a path .gitattributes marks linguist-generated or linguist-vendored, set or true, is named whatever its name; any other value names nothing', async () => {
    const w = mkWorld();
    w.attributes([
      'site/demo/** linguist-generated',
      'third/** linguist-vendored',
      'out/a.js linguist-generated=true',
      'out/b.js linguist-vendored=true',
      'out/c.js linguist-generated=maybe',
      'out/d.js linguist-vendored=1',
      '',
    ].join('\n'));
    const want = {
      'site/demo/app.js': WHY.marked,
      'site/demo/notes.md': WHY.marked,
      'site/demo/café file.js': WHY.marked,
      'third/lib.js': WHY.markedVendored,
      'out/a.js': WHY.marked,
      'out/b.js': WHY.markedVendored,
    };
    assert.deepStrictEqual(await markedIn(w, [...Object.keys(want), 'out/c.js', 'out/d.js', 'src/app.js']), named(want));
  });

  test('a marked path holding a double quote, which git quotes in a line of output whatever core.quotePath says, is named as spelled', async () => {
    const w = mkWorld();
    w.attributes('site/** linguist-generated\n');
    assert.deepStrictEqual(await markedIn(w, ['site/say "hi".js']), named({ 'site/say "hi".js': WHY.marked }));
  });

  test('case 9: a default cleared by its own attribute\'s off names nothing; the other attribute\'s off clears nothing', async () => {
    const w = mkWorld();
    w.attributes('vendor/** -linguist-vendored\nbuild/** linguist-generated=false\n');
    assert.deepStrictEqual(await markedIn(w, ['vendor/lib.js', 'build/x.js']), [], 'vendor/ and the root build/ cleared');
    w.attributes('vendor/** -linguist-generated\n');
    assert.deepStrictEqual(await markedIn(w, ['vendor/lib.js']), named({ 'vendor/lib.js': WHY.vendored }), 'linguist-generated\'s off leaves vendor/ named');
  });
});

describe('generated: the files that count as docs', () => {
  test('a path marked linguist-documentation, set or true, is docs; any other value marks nothing, so the built-in rule answers', async () => {
    const w = mkWorld();
    w.attributes([
      '_posts/** linguist-documentation',
      'on/** linguist-documentation=true',
      'other/** linguist-documentation=maybe',
      '',
    ].join('\n'));
    assert.deepStrictEqual(
      await docsIn(w, ['on/a.png', 'other/a.png', '_posts/a.png', 'other/a.md']),
      ['on/a.png', '_posts/a.png', 'other/a.md'],
      'the two marked pictures and the .md, in the order given',
    );
  });

  test('with no mark a .md, a CHANGELOG and a docs/ file that is no code are docs; code, a docs/ script and a picture elsewhere are not', async () => {
    const docs = ['README.md', 'CHANGELOG.md', 'docs/a.png'];
    assert.deepStrictEqual(await docsIn(mkWorld(), [...docs, 'src/a.js', 'docs/a.js', 'img/a.png']), docs);
  });

  test('the mark\'s off, unset or false, makes a .md code', async () => {
    const w = mkWorld();
    for (const off of ['-linguist-documentation', 'linguist-documentation=false']) {
      w.attributes(`*.md ${off}\n`);
      assert.deepStrictEqual(await docsIn(w, ['README.md', 'docs/a.png']), ['docs/a.png'], `*.md ${off}: the .md alone is code`);
    }
  });

  test('a mark on every file: each is docs but a .gitattributes, at the root or under docs/', async () => {
    const w = mkWorld();
    w.attributes('* linguist-documentation\n');
    assert.deepStrictEqual(
      await docsIn(w, ['.gitattributes', 'src/a.js', 'docs/.gitattributes', 'img/a.png', 'README.md']),
      ['src/a.js', 'img/a.png', 'README.md'],
    );
  });

  test('a file marked linguist-documentation alone is docs and is not named generated', async () => {
    const w = mkWorld();
    w.attributes('site/** linguist-documentation\n');
    const { marked, docs } = await generated().generatedOf(w.io, w.repo, ['site/app.js']);
    assert.deepStrictEqual(docs, ['site/app.js'], 'the mark was read');
    assert.deepStrictEqual(marked, [], 'and names nothing generated');
  });
});

describe('generated: the one read', () => {
  test('case 10: generatedReads is one check-attr naming the three attributes, each path and a NUL on its stdin, --cached only when asked, and no read with no folder', async () => {
    const files = ['a.js', 'site/b c.js'];
    const reads = await generated().generatedReads({ dir: '/r', files });
    assert.deepStrictEqual(reads.argv, READ, 'the working tree\'s read');
    assert.strictEqual(reads.stdin, 'a.js\0site/b c.js\0', 'every path on its stdin');
    const staged = (await generated().generatedReads({ dir: '/r', files, cached: true })).argv;
    assert.deepStrictEqual(staged.filter((a) => a !== '--cached'), READ, 'the same read');
    assert.strictEqual(staged.filter((a) => a === '--cached').length, 1, 'reading the staged marks');
    assert.strictEqual((await generated().generatedReads({ dir: null, files: ['/r/vendor/a.js'] })).argv, null, 'no folder, no read');
  });

  test('case 10: generatedOf starts that one read in the folder, and reads the staged .gitattributes only when asked', async () => {
    const w = mkWorld();
    const { runs, io } = recorded(w);
    w.attributes('site/demo/** linguist-generated\n');
    const files = ['vendor/lib.js', 'site/demo/app.js', 'src/app.js'];
    const both = named({ 'vendor/lib.js': WHY.vendored, 'site/demo/app.js': WHY.marked });
    assert.deepStrictEqual(byFile((await generated().generatedOf(io, w.repo, files)).marked), both, 'the working tree\'s mark counts');
    assert.deepStrictEqual(runs.map((r) => r.argv), [READ], 'one program started: the read');
    assert.strictEqual(runs[0].init.stdin, 'vendor/lib.js\0site/demo/app.js\0src/app.js\0', 'every path on its stdin');
    assert.strictEqual(runs[0].init.cwd, w.repo, 'in the folder given');

    runs.length = 0;
    const unstaged = await generated().generatedOf(io, w.repo, files, { cached: true });
    assert.ok(runs.length === 1 && runs[0].argv.includes('--cached'), `the staged read, got: ${JSON.stringify(runs.map((r) => r.argv))}`);
    assert.deepStrictEqual(byFile(unstaged.marked), named({ 'vendor/lib.js': WHY.vendored }), 'a mark not staged counts for nothing');
    w.git('add', '.gitattributes');
    assert.deepStrictEqual(byFile((await generated().generatedOf(io, w.repo, files, { cached: true })).marked), both, 'staged, it counts');
  });

  test('case 10: with no folder no git runs, the defaults alone answer for absolute paths, and no file counts as docs', async () => {
    const w = mkWorld();
    const { runs, io } = recorded(w);
    w.attributes('site/demo/** linguist-generated\n');
    const [vendored, marked, output, readme] = ['vendor/lib.js', 'site/demo/app.js', 'dist/app.js', 'README.md'].map((rel) => gitPath(path.join(w.repo, rel)));
    const answer = await generated().generatedOf(io, null, [vendored, marked, output, readme]);
    assert.deepStrictEqual(runs, [], 'nothing started');
    assert.strictEqual(answer.unread, null, 'no read failed');
    assert.deepStrictEqual(byFile(answer.marked), named({ [vendored]: WHY.vendored, [output]: WHY.output }), 'the defaults alone');
    assert.deepStrictEqual(answer.docs, [], 'no read, no docs, the .md included');
  });
});

describe('generated: a read that fails', () => {
  test('case 11: a read that exits non-zero, does not start, or comes back cut: unread names it, marked is the defaults alone, and no file is docs, a .md included', async () => {
    const answers = [
      ['exits 128', {
        exitCode: 128, stdout: '', stderr: 'fatal: bad attributes\n', isStdoutTruncated: false, isStderrTruncated: false, isStarted: true,
      }],
      ['does not start', {
        exitCode: null, stdout: '', stderr: 'spawn git ENOENT', isStdoutTruncated: false, isStderrTruncated: false, isStarted: false,
      }],
      ['comes back cut', {
        exitCode: 0, stdout: attrOut([['site/demo/app.js', 'set', 'unspecified', 'set']]), stderr: '', isStdoutTruncated: true, isStderrTruncated: false, isStarted: true,
      }],
    ];
    const w = mkWorld();
    w.attributes('site/demo/** linguist-generated\n');
    for (const [how, answer] of answers) {
      const io = { ...w.io, run: async (argv, init) => (argv.includes('check-attr') ? answer : w.io.run(argv, init)) };
      const { marked, docs, unread } = await generated().generatedOf(io, w.repo, ['vendor/lib.js', 'site/demo/app.js', 'README.md']);
      assert.deepStrictEqual(unread, { argv: READ, run: answer }, `${how}: unread names the read and its run`);
      assert.deepStrictEqual(byFile(marked), named({ 'vendor/lib.js': WHY.vendored }), `${how}: the defaults alone`);
      assert.deepStrictEqual(docs, [], `${how}: no file is docs`);
    }
  });
});

// The noun's other methods: test/hooks/markers.test.js; through the engine: test/mods/noun.test.ts.
describe('generated: the $.workkit noun', () => {
  const noun = () => mods('noun').workkit;

  test('case 12: $.workkit.generatedReads and $.workkit.generated answer as generatedReads and generatedFrom over the same input', async () => {
    for (const arg of [{ dir: '/r', files: ['a.js', 'b c.js'] }, { dir: null, files: ['/r/a.js'] }]) {
      assert.deepStrictEqual(await noun().generatedReads(arg), await generated().generatedReads(arg), `generatedReads(${JSON.stringify(arg)})`);
    }
    assert.deepStrictEqual((await noun().generatedReads({ dir: '/r', files: ['a.js'] })).argv, READ, 'the working tree\'s marks');
    const files = ['vendor/a.js', 'gen/b.js', 'src/c.js'];
    const stdout = attrOut([['vendor/a.js', 'unspecified', 'unspecified'], ['gen/b.js', 'set', 'unspecified'], ['src/c.js', 'unspecified', 'unspecified']]);
    const rows = [
      [{ dir: '/r', files, stdout, kinds: {} }, named({ 'vendor/a.js': WHY.vendored, 'gen/b.js': WHY.marked })],
      [{ dir: '/r', files, stdout: null, kinds: {} }, named({ 'vendor/a.js': WHY.vendored })],
    ];
    for (const [arg, want] of rows) {
      const said = await noun().generated(arg);
      assert.deepStrictEqual(byFile(said), want, `generated(${JSON.stringify(arg)})`);
      assert.deepStrictEqual(said, await generated().generatedFrom(arg), `generated(${JSON.stringify(arg)}) is generatedFrom's`);
    }
  });
});
