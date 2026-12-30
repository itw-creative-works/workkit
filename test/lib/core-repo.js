// A repo on the workkit-core package, the way a repo installs it: a test script
// of `workkit test`, the package linked in by a real `npm install` from the
// kit's packages/core, a test/lib/harness.js re-exporting `workkit-core/test`,
// and two suites, a and b. Consumers: test/scripts/workkit-core.test.js, test/scripts/workkit-cli/test-verb.test.js,
// test/scripts/release.test.js, test/scripts/red-proof.test.js (CORE, its packed copy and the npm precondition), test/workspace-packages.test.js
// (those and the totals line), test/runner-folders.test.js (the totals line alone), test/door-types.test.js
// (CORE, the npm precondition and the npm call), test/kit-module.test.js (the packed copy), test/runner-pool.test.js
// (the precondition and the call), test/lib/cloud-world.js (the packed copy), and test/quiet-git.test.js, test/runner-done.test.js, test/runner-part.test.js, test/scripts/cloud/{send,session}.test.js, test/scripts/{ci-parts,ci-times}.test.js, test/runner-share.test.js, test/runner-shared.test.js and test/scripts/after-ship-core.test.js (the precondition).

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { mkTmp, seeded, SPAWN_TIMEOUT } = require('./harness');
const {
  NO_RC, NODE_DIR, SYSTEM_PATH, which, joinPath, homeEnv, spawnSync, spawnBash,
} = require('./platform');

const CORE = path.join(__dirname, '..', '..', 'packages', 'core');

// A suite in the door's shape, its one case named `name`.
const SUITE = (name) => `
const { test } = require('./lib/harness');
test('${name}', () => {});
`;

/** The precondition every consumer shares, as a skip value: false with an npm beside this node, else the reason. */
const skipWithoutNpm = () => !which('npm', NODE_DIR) && 'no npm beside this node, so no package is ever installed';

/**
 * The env npm runs under on a machine with no kit: the scratch home `home` and
 * an empty user npmrc in it, node and the system tools alone on PATH.
 * @param {string} home - the scratch home, which must exist
 * @param {object} [extra] - more of the child's env
 * @returns {object}
 */
const npmEnv = (home, extra = {}) => {
  const npmrc = path.join(home, 'npmrc');
  fs.writeFileSync(npmrc, '');
  return homeEnv(home, {
    PATH: joinPath(NODE_DIR, SYSTEM_PATH),
    NPM_CONFIG_USERCONFIG: npmrc,
    ...extra,
  });
};

/**
 * npm in `cwd` with `args`, on a machine with no kit (npmEnv), npm's own script shell.
 * @param {string} cwd the folder npm runs in
 * @param {string[]} args npm's arguments
 * @param {object} [opts]
 * @param {string[]} [opts.bins] folders put first on PATH, before node and the system tools
 * @returns {{code: ?number, output: string}}
 */
const npmIn = (cwd, args, { bins = [] } = {}) => {
  const res = spawnBash([...NO_RC, '-c', 'exec npm "$@"', 'npm', ...args], {
    cwd,
    env: npmEnv(mkTmp('core-npm-home-'), { PATH: joinPath(...bins, NODE_DIR, SYSTEM_PATH) }),
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT,
  });
  assert.notStrictEqual(res.status, null, `npm ${args.join(' ')} finished: ${res.error || ''}`);
  return { code: res.status, output: `${res.stdout || ''}${res.stderr || ''}` };
};

const copyCoreRepo = seeded((seed) => {
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(seed, rel)), { recursive: true });
    fs.writeFileSync(path.join(seed, rel), text);
  };
  const writeManifest = (core) => write('package.json', `${JSON.stringify({
    name: 'fixture', private: true, scripts: { test: 'workkit test' }, devDependencies: { 'workkit-core': `file:${core}` },
  }, null, 2)}\n`);
  // npm links a copy: it sets the mode of a linked package's programs, and the runner reads that as a write of the kit's own code.
  const copy = path.join(mkTmp('core-linked-'), 'core');
  copyPackedCore(copy);
  writeManifest(copy);
  write('.gitignore', 'node_modules/\n');
  write('test/lib/harness.js', "module.exports = require('workkit-core/test');\n");
  write('test/a.test.js', SUITE('a case'));
  write('test/b.test.js', SUITE('b case'));
  const installed = npmIn(seed, ['install', '--offline', '--no-audit', '--no-fund', '--no-package-lock']);
  assert.strictEqual(installed.code, 0, `npm install links workkit-core, got: ${installed.output}`);
  writeManifest(CORE);
  // Each copy links the package itself: npm links relative here, which a copy at
  // another depth breaks, and on Windows a copy of npm's junction is a copy of the
  // package's files, away from the kit checkout its runner reads.
  fs.unlinkSync(path.join(seed, 'node_modules', 'workkit-core'));
});

/** A git repo holding a copy of the seeded repo, its workkit-core a link to the kit's package. */
const mkCoreRepo = () => {
  const repo = mkTmp('core-repo-');
  spawnSync('git', ['init', '-q'], { cwd: repo });
  copyCoreRepo(repo);
  // A junction on Windows, which needs no privilege; elsewhere the type is ignored.
  fs.symlinkSync(path.resolve(CORE), path.join(repo, 'node_modules', 'workkit-core'), 'junction');
  return repo;
};

// The kit files `npm pack` copies beside the package, each workflow/lib/<stem>.js as <stem>.cjs.
const PACKED = ['run', 'expand-workspaces', 'proc-state', 'owned-temp', 'whole-write'];

/**
 * The package as `npm pack` ships it, at `dest`. Its packed files come from the
 * kit's own: the ones a checkout holds are what its last pack left, or none.
 * @param {string} dest the folder it lands in
 * @param {string[]} [stems] the packed files it holds, all of them unless given
 */
const copyPackedCore = (dest, stems = PACKED) => {
  fs.cpSync(CORE, dest, { recursive: true, filter: (src) => path.basename(src) !== 'node_modules' && !src.endsWith('.cjs') });
  for (const stem of stems) fs.copyFileSync(path.join(CORE, '..', '..', 'workflow', 'lib', `${stem}.js`), path.join(dest, `${stem}.cjs`));
};

// The totals line: `passed` passing cases, `failed` failed (none unless given),
// across `suites` suites, and `packages` workspace packages when given.
const TOTALS = (passed, suites, { failed = 0, packages } = {}) => {
  const tail = packages === undefined ? '' : `, ${packages} packages?`;
  return new RegExp(`^${passed} passed, ${failed} failed \\(\\d+(?:\\.\\d+)?s, ${suites} suites?${tail}\\)$`);
};

module.exports = {
  CORE, SUITE, TOTALS, copyPackedCore, skipWithoutNpm, npmEnv, npmIn, mkCoreRepo,
};
