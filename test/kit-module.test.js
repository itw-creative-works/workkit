// Tests for packages/core/test/lib/kit-module.js: kitModule(stem) loads the kit's
// workflow/lib/<stem>.js only in the kit's own checkout, and the packed <stem>.cjs
// at the package's root anywhere else, so a consumer repo's own workflow/lib file
// never becomes the package's program starter.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, mkTmp, run } = require('./lib/harness');

const KIT = path.join(__dirname, '..');
const CORE = path.join(KIT, 'packages', 'core');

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
 * A consumer repo of another name holding its own workflow/lib/<stem>.js, with the
 * package installed at node_modules/workkit-core as a pack leaves it: <stem>.cjs a
 * copy of the kit's <stem>.js, alone at the package's root.
 */
const consumerRepo = (stem) => {
  const repo = mkTmp('kit-module-');
  fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ name: 'consumer', private: true }));
  fs.mkdirSync(path.join(repo, 'workflow', 'lib'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'workflow', 'lib', `${stem}.js`), "module.exports = { marker: 'consumer' };\n");
  const installed = path.join(repo, 'node_modules', 'workkit-core');
  fs.cpSync(CORE, installed, { recursive: true, filter: (src) => path.basename(src) !== 'node_modules' });
  fs.copyFileSync(path.join(KIT, 'workflow', 'lib', `${stem}.js`), path.join(installed, `${stem}.cjs`));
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

  test("in the kit's own checkout it loads the kit's workflow/lib/run.js", () => {
    assert.strictEqual(loadedOf(CORE, 'run'), real(path.join(KIT, 'workflow', 'lib', 'run.js')), "the kit's file");
  });
});
