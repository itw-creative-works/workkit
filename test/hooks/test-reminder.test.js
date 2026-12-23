// Tests for safety:test-reminder's logic, testReminderContext(facts, seen) in hooks/mods/test-reminder.js: whether a
// written code file that no test names gets its one line, the facts' shape test/lib/mods-inputs.js's; and its path rules
// (codeFamily, and the $.workkit noun's rows over them). The per-session and wiring cases are test/mods/post-tool-use.test.ts.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const {
  mods, textOf, reminderFacts, REMINDER_ROOT,
} = require('../lib/mods-inputs');

// `seen` is given repo-relative; the function takes `${root}/${rel}` strings.
const ask = (rel, files, seen = []) => textOf(mods('test-reminder').testReminderContext(
  reminderFacts(rel, files), seen.map((s) => `${REMINDER_ROOT}/${s}`),
));

// The one line, checked as the HEAD suite checked it.
const reminder = (out, file) => {
  assert.ok(out.startsWith(`${file} has no test naming it.`), `names the repo-relative path, got: ${out}`);
  assert.ok(out.includes('If not, say why in the Proof: line.'), `points at the Proof: line, got: ${out}`);
};

describe('test-reminder: a test naming the file keeps it silent', () => {
  test('a test naming the file by its basename: silent', () => {
    assert.strictEqual(ask('lib/thing.js', { 'lib/thing.js': 'module.exports = 1;\n', 'tests/thing.test.js': '// covers thing.js\n' }), '', 'the test names it');
  });

  test('a test naming the file only through a require path: silent', () => {
    assert.strictEqual(ask('lib/thing.js', { 'lib/thing.js': 'module.exports = 1;\n', 'tests/unit.test.js': "const thing = require('../lib/thing');\n" }), '', 'the require path names it');
  });
});

describe('test-reminder: a file no test names gets one line, once per session', () => {
  test('a test naming only index.json does not silence index.js: the line', () => {
    reminder(ask('lib/index.js', { 'lib/index.js': 'module.exports = 1;\n', 'tests/data.test.js': "const data = require('../lib/index.json');\n" }), 'lib/index.js');
  });

  test('a test naming index.js as a whole word: silent', () => {
    assert.strictEqual(ask('lib/index.js', { 'lib/index.js': 'module.exports = 1;\n', 'tests/index.test.js': '// covers index.js\n' }), '', 'the whole word names it');
  });

  test('a basename shared by two tracked files is named by its parent too', () => {
    const files = { 'a/run.sh': 'echo a\n', 'b/run.sh': 'echo b\n', 'tests/run.test.js': '// covers a/run.sh\n' };
    reminder(ask('b/run.sh', files), 'b/run.sh');
    assert.strictEqual(ask('a/run.sh', files), '', 'the two-segment tail names it');
  });

  test('the same file again in the same session: silent (the seen list holds it)', () => {
    assert.strictEqual(ask('lib/thing.js', { 'lib/thing.js': 'module.exports = 1;\n' }, ['lib/thing.js']), '', 'asked once per session');
  });

  for (const file of ['lib/thing.mts', 'lib/thing.cts', 'scripts/run.bash', 'scripts/run.ps1']) {
    test(`${file}, a code file no test names: the line`, () => {
      reminder(ask(file, { [file]: 'x\n' }), file);
    });
  }
});

describe('test-reminder: only code outside a test folder is asked about', () => {
  for (const [why, file] of [
    ['a test file itself', 'tests/thing.test.js'],
    ['a helper under a test folder', 'tests/helpers.js'],
    ['a markdown file', 'README.md'],
    ['a config file', 'eslint.config.js'],
    ['a file under _attic/', '_attic/old.js'],
  ]) {
    test(`${why}: silent`, () => {
      assert.strictEqual(ask(file, { [file]: 'x\n' }), '', why);
    });
  }
});

describe('test-reminder: codeFamily, the comment family of a code file', () => {
  test('case 38: js for the JavaScript and TypeScript extensions, hash for the other code extensions, null for a file that is no code', () => {
    const rows = [
      ...['lib/a.js', 'a.jsx', 'a.cjs', 'a.mjs', 'a.ts', 'a.tsx', 'a.mts', 'a.cts', 'types/x.d.ts'].map((file) => [file, 'js']),
      ...['bin/a.sh', 'a.bash', 'a.zsh', 'a.py', 'a.rb', 'a.ps1'].map((file) => [file, 'hash']),
      ...['notes.md', 'Makefile', '.bashrc'].map((file) => [file, null]),
    ];
    for (const [file, want] of rows) assert.strictEqual(mods('test-reminder').codeFamily(file), want, file);
  });
});

// The noun's other methods: test/hooks/markers.test.js; through the engine: test/mods/noun.test.ts.
describe('test-reminder: the $.workkit noun\'s testName, testPath and codeFamily', () => {
  const ROWS = [
    ['testName', { path: 'src/app.test.js' }, true],
    ['testName', { path: 'e2e/login.spec.ts' }, true],
    ['testName', { path: 'lib/thing_test.py' }, true],
    ['testName', { path: 'test/helpers.js' }, false],
    ['testName', { path: 'src/app.js' }, false],
    ['testPath', { path: '__tests__/a.ts' }, true],
    ['testPath', { path: 'test/helpers.js' }, true],
    ['testPath', { path: 'tests/x.js' }, true],
    ['testPath', { path: 'e2e/login.spec.ts' }, true],
    ['testPath', { path: 'src/app.js' }, false],
    ['codeFamily', { path: 'src/app.ts' }, 'js'],
    ['codeFamily', { path: 'bin/run.sh' }, 'hash'],
    ['codeFamily', { path: 'README.md' }, null],
  ];
  const exportOf = {
    testName: ({ path }) => mods('test-reminder').isTestName(path),
    testPath: ({ path }) => mods('test-reminder').isTestPath(path),
    codeFamily: ({ path }) => mods('test-reminder').codeFamily(path),
  };

  test('case 31: each answers as isTestName, isTestPath and codeFamily over the same path', async () => {
    for (const [method, arg, want] of ROWS) {
      const said = await mods('noun').workkit[method](arg);
      assert.strictEqual(said, want, `${method}(${JSON.stringify(arg)})`);
      assert.strictEqual(said, exportOf[method](arg), `${method}(${JSON.stringify(arg)}) is the export's`);
    }
  });
});
