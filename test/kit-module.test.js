// Tests for packages/core/test/lib/kit-module.js: kitModule(stem) loads the kit's
// workflow/lib/<stem>.js only in the kit's own checkout, told by the kit's file,
// and the packed <stem>.cjs at the package's root anywhere else, so a consumer
// repo's own workflow/lib file never becomes the package's program starter.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, mkTmp, run } = require('./lib/harness');
const { CORE, copyPackedCore } = require('./lib/core-repo');

const KIT = path.join(__dirname, '..');

// Prints the file kitModule(<stem>) loaded, found in the require cache by its exports.
const WHICH_FILE = (kitModulePath, stem) => `
  const { kitModule } = require(${JSON.stringify(kitModulePath)});
  const loaded = kitModule(${JSON.stringify(stem)});
  process.stdout.write(Object.keys(require.cache).find((file) => require.cache[file].exports === loaded) || 'none');
`;

// One spelling per file, so a Windows short name or drive case never splits the two sides.
const real = (file) => fs.realpathSync.native(file);

/** The file kitModule(<stem>) gives in the package copy at `packageRoot`, asked in a child node. */
const loadedOf = (packageRoot, stem) => {
  const res = run(process.execPath, ['-e', WHICH_FILE(path.join(packageRoot, 'test', 'lib', 'kit-module.js'), stem)]);
  assert.strictEqual(res.status, 0, `the child answered, stderr: ${res.stderr}`);
  assert.notStrictEqual(res.stdout, 'none', 'the child found the loaded file');
  return real(res.stdout);
};

/**
 * A consumer repo whose package is `name`, holding its own workflow/lib/<stem>.js, with the
 * package installed at node_modules/workkit-core as a pack leaves it: <stem>.cjs a
 * copy of the kit's <stem>.js, alone at the package's root.
 */
const consumerRepo = (stem, name = 'consumer') => {
  const repo = mkTmp('kit-module-');
  fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ name, private: true }));
  fs.mkdirSync(path.join(repo, 'workflow', 'lib'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'workflow', 'lib', `${stem}.js`), "module.exports = { marker: 'consumer' };\n");
  const installed = path.join(repo, 'node_modules', 'workkit-core');
  copyPackedCore(installed, [stem]);
  return { repo, installed };
};

describe('kitModule', () => {
  test("an installed package loads its packed run.cjs, never the consumer repo's own workflow/lib/run.js", () => {
    const { installed } = consumerRepo('run');
    assert.strictEqual(loadedOf(installed, 'run'), real(path.join(installed, 'run.cjs')), 'the packed copy');
  });

  test("an installed package loads its packed proc-state.cjs on its own, never the consumer repo's own workflow/lib/proc-state.js", () => {
    const { installed } = consumerRepo('proc-state');
    assert.strictEqual(loadedOf(installed, 'proc-state'), real(path.join(installed, 'proc-state.cjs')), 'the packed copy');
  });

  test("an installed package loads its packed owned-temp.cjs on its own, never the consumer repo's own workflow/lib/owned-temp.js", () => {
    const { installed } = consumerRepo('owned-temp');
    assert.strictEqual(loadedOf(installed, 'owned-temp'), real(path.join(installed, 'owned-temp.cjs')), 'the packed copy');
  });

  test("an installed package loads its packed whole-write.cjs on its own, never the consumer repo's own workflow/lib/whole-write.js", () => {
    const { installed } = consumerRepo('whole-write');
    assert.strictEqual(loadedOf(installed, 'whole-write'), real(path.join(installed, 'whole-write.cjs')), 'the packed copy');
  });

  test("a consumer repo whose package is named workkit but holds no workflow/workkit.js: the packed run.cjs, never its own workflow/lib/run.js", () => {
    const { installed } = consumerRepo('run', 'workkit');
    assert.strictEqual(loadedOf(installed, 'run'), real(path.join(installed, 'run.cjs')), 'the packed copy');
  });

  test("the file it tells the kit's checkout by is the kit's KIT_FILE, the one isKitCheckout reads", () => {
    const pinned = require(path.join(CORE, 'test', 'lib', 'kit-module.js')).KIT_FILE;
    assert.strictEqual(pinned, require(path.join(KIT, 'workflow', 'lib', 'repo.js')).KIT_FILE);
  });

  test("in the kit's own checkout it loads the kit's workflow/lib/run.js", () => {
    assert.strictEqual(loadedOf(CORE, 'run'), real(path.join(KIT, 'workflow', 'lib', 'run.js')), "the kit's file");
  });
});
