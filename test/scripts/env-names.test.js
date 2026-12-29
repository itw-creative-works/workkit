// Every environment name the kit reads or sets is WORKKIT_-prefixed or one another
// program owns (FOREIGN): read against every file git tracks through envNamesIn, then
// each reader over the spellings it must catch and the ones it must pass. A retired
// name (RETIRED) passes only in a file under test/, where a case proves it is read nowhere.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { treeFiles } = require('../lib/tree-files');
const { envNamesIn, sourcersOwn } = require('../lib/env-names');

const ROOT = path.join(__dirname, '..', '..');

// The names other programs own, exact (matched without case, as Windows reads them) and by prefix.
const FOREIGN = {
  names: [
    'PATH', 'PATHEXT', 'HOME', 'USERPROFILE', 'TMPDIR', 'TMP', 'TEMP', 'LOCALAPPDATA', 'APPDATA', 'SYSTEMROOT', 'COMSPEC',
    'PWD', 'PPID', 'RANDOM', 'OSTYPE', 'BASH_SOURCE', 'USER', 'TERM', 'TZ', 'LC_ALL', 'DISPLAY', 'WAYLAND_DISPLAY', 'CI', 'NO_COLOR', 'FORCE_COLOR',
    'NODE_OPTIONS', 'NODE_TEST_CONTEXT', 'NODE_DISABLE_COLORS', 'NODE_DISABLE_COMPILE_CACHE', 'NODE_USE_ENV_PROXY',
    'ELECTRON_RUN_AS_NODE', 'ELECTRON_GET_USE_PROXY', 'HUSKY',
    'MSYS2_ARG_CONV_EXCL', 'GH_TOKEN', 'GH_REPO', 'GH_HOST', 'GH_CONFIG_DIR', 'RUNNER_TEMP',
    'CLAUDECODE', 'CLAUDE_PLUGIN_ROOT', 'NODE_VERSION', 'CAROOT', 'TRUST_STORES', 'FOO',
  ],
  prefixes: ['XDG_', 'NPM_CONFIG_', 'npm_', 'GIT_', 'GITHUB_', 'CLAUDE_CODE_', 'OMEGA_'],
};

// The old names a case under test/ sets to prove they are read nowhere.
const RETIRED = ['TEST_DEADLINE', 'HOOK_DISABLE', 'QUIET', 'WORKFLOW_HOME', 'LOG_FILE', 'MANUAL', 'WORK_DIR', 'WORKKIT_DEPLOY'];

// Files the check never reads: written history, and what is not the kit's own.
const SKIPPED = (rel) => rel === 'CHANGELOG.md' || rel.startsWith('_attic/') || rel.split('/').includes('node_modules');

const FOREIGN_NAMES = new Set(FOREIGN.names.map((name) => name.toUpperCase()));

/** Whether <name> passes in <file>: a retired one under test/ alone, any other by the kit's prefix or as a foreign name. */
const passes = (name, file) => (RETIRED.includes(name)
  ? file.startsWith('test/')
  : name.startsWith('WORKKIT_') || FOREIGN_NAMES.has(name.toUpperCase()) || FOREIGN.prefixes.some((prefix) => name.startsWith(prefix)));

/** The rule's line for each name in <text> at <file> that does not pass, but <locals>, its sourcers' own names. */
const offendersIn = (text, file, locals = new Set()) => envNamesIn(text, file)
  .filter(({ name }) => !passes(name, file) && !locals.has(name))
  .map(({ line, name }) => `${file}:${line}: ${name} is ${RETIRED.includes(name) ? 'retired, so nothing outside test/ names it' : 'not WORKKIT_-prefixed and not a foreign name'}`);

// Fixture lines built from a name, so this file's own text reads no variable.
const NAME = 'FOO_BAR';
const read = (name) => `const v = process.env.${name};`;
const spread = (name) => `const env = { ...process.env, ${name}: dir };`;
const csRead = (name) => `string v = Environment.GetEnvironmentVariable("${name}");`;
const yamlStep = (name) => ['jobs:', '  scope:', '    steps:', '      - name: Scope', '        env:', `          ${name}: \${{ github.event.before }}`, '        run: node x.js', ''].join('\n');

describe('env names', () => {
  test('every environment name in a tracked file is WORKKIT_-prefixed or foreign, and each retired name sits under test/', () => {
    const files = treeFiles().filter((rel) => !SKIPPED(rel))
      .map((file) => ({ file, text: fs.readFileSync(path.join(ROOT, file), 'utf8') }));
    const locals = sourcersOwn(files);
    const lines = files.flatMap(({ file, text }) => offendersIn(text, file, locals.get(file)));
    assert.deepStrictEqual(lines, [], `each of these names an environment variable off the rule:\n${lines.join('\n')}`);
  });

  test('a read of FOO_BAR in x.js is line 1 and named by the rule; PATH, GH_TOKEN, WORKKIT_SPIN and CLAUDECODE pass', () => {
    assert.deepStrictEqual(envNamesIn(read('FOO_BAR'), 'x.js'), [{ line: 1, name: 'FOO_BAR' }], 'the read is found');
    assert.deepStrictEqual(offendersIn(read('FOO_BAR'), 'x.js'), ['x.js:1: FOO_BAR is not WORKKIT_-prefixed and not a foreign name'], 'and named');
    const passing = [read('PATH'), 'const t = env.GH_TOKEN;', read('WORKKIT_SPIN'), `const c = $.env.get(${JSON.stringify('CLAUDECODE')});`];
    for (const text of passing) assert.deepStrictEqual(offendersIn(text, 'x.js'), [], `${text}: nothing named`);
  });

  test('a spread env\'s key in .js, a workflow step\'s env: key and a .cs read are each found and named; a shell local is not', () => {
    assert.deepStrictEqual(offendersIn(spread('WK_OUT'), 'x.js'), ['x.js:1: WK_OUT is not WORKKIT_-prefixed and not a foreign name'], 'the spread line\'s key');
    assert.deepStrictEqual(offendersIn(yamlStep('BEFORE'), '.github/workflows/x.yml'), ['.github/workflows/x.yml:6: BEFORE is not WORKKIT_-prefixed and not a foreign name'], 'the step\'s env: key');
    assert.deepStrictEqual(offendersIn(csRead('WORKFLOW_CLAUDE_HOME'), 'x.cs'), ['x.cs:1: WORKFLOW_CLAUDE_HOME is not WORKKIT_-prefixed and not a foreign name'], 'the .cs read');
    const runs = 'exec "$KIT_DIR/x"\n';
    assert.deepStrictEqual(offendersIn(runs, 'x.sh'), ['x.sh:1: KIT_DIR is not WORKKIT_-prefixed and not a foreign name'], 'a name the shell file never assigns');
    assert.deepStrictEqual(offendersIn(`KIT_DIR="$(dirname "$0")"\n${runs}`, 'x.sh'), [], 'a name the shell file assigns is a local');
  });

  test('a name msOf is handed, one tested with `in` and one destructured from an env, on one line or several, are each found on their own line', () => {
    const forms = [
      ['msOf', `const ms = msOf(env, '${NAME}', 5);`, 1],
      ['msOf over lines', `const ms = msOf(\n  process.env,\n  '${NAME}',\n  5,\n);`, 3],
      ['in process.env', `if ('${NAME}' in process.env) go();`, 1],
      ['in a named env', `if ('${NAME}' in childEnv) go();`, 1],
      ['from process.env', `const { ${NAME}: bar = '' } = process.env;`, 1],
      ['from env', `const { ${NAME} } = env;`, 1],
      ['from a world\'s env', `const { ${NAME} } = world.env;`, 1],
      ['from process.env over lines', `const {\n  PATH,\n  ${NAME},\n} = process.env;`, 3],
      ['msOf of an env a call answers', `const ms = msOf(scratchEnv(home), '${NAME}', 5);`, 1],
      ['from an env with a default', `const { ${NAME} } = options.env ?? {};`, 1],
      ['a quoted key', `const { '${NAME}': bar } = process.env;`, 1],
      ['past a comment', `const {\n  PATH, // the folders, Windows' too\n  /* ours */ ${NAME},\n} = process.env;`, 3],
    ];
    for (const [form, text, line] of forms) {
      assert.deepStrictEqual(offendersIn(text, 'x.js'), [`x.js:${line}: FOO_BAR is not WORKKIT_-prefixed and not a foreign name`], form);
    }
    assert.deepStrictEqual(envNamesIn(`const { ${NAME} } = scratchEnv(home);`, 'x.js'), [], 'a call\'s own answer is no env');
    for (const word of ['word', NAME]) {
      assert.deepStrictEqual(envNamesIn(`const ms = msOf(raw);\nf(a, '${word}');`, 'x.js'), [], `${word} after a one-argument msOf is another call's`);
    }
  });

  test('a workflow\'s one-line env: map and a name its run: shell reads are each found; one the shell assigns is not', () => {
    const file = '.github/workflows/x.yml';
    const named = (line) => [`${file}:${line}: FOO_BAR is not WORKKIT_-prefixed and not a foreign name`];
    const step = (...rest) => ['jobs:', '  x:', '    steps:', ...rest, ''].join('\n');
    assert.deepStrictEqual(offendersIn(step(`      - env: { PATH: a, ${NAME}: 1 }`, '        run: node x.js'), file), named(4), 'the one-line map');
    assert.deepStrictEqual(offendersIn(step(`      - run: node "$${NAME}/x.js"`), file), named(4), 'a one-line run');
    assert.deepStrictEqual(offendersIn(step('      - run: |', '          echo "${{ github.ref }}"', `          node "\${${NAME}:-}"`), file), named(6), 'a run block');
    assert.deepStrictEqual(offendersIn(step('      - run: |', `          ${NAME}="$(pwd)"`, `          echo "$${NAME}"`), file), [], 'the shell\'s own name');
  });

  test('a retired name read in hooks/x.js is named; set in test/x.test.js it passes', () => {
    for (const name of ['HOOK_DISABLE', 'WORKKIT_DEPLOY']) {
      assert.deepStrictEqual(offendersIn(read(name), 'hooks/x.js'), [`hooks/x.js:1: ${name} is retired, so nothing outside test/ names it`], 'outside test/');
    }
    assert.deepStrictEqual(offendersIn(spread('HOOK_DISABLE'), 'test/x.test.js'), [], 'under test/');
  });
});
