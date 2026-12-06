// Tests for standards.js: the hook layer self-check, over a layer with no loader:
// the hooks module and the tools the layer needs.
// The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, SPAWN_DEADLINE,
} = require('../../lib/harness');
const {
  WORKFLOW_DIR, cleanup, makeRepo, makeGhStub, runScript,
} = require('./helpers');

describe('standards.js: the hook layer self-check', () => {
  // Every guard fails open by design, so a module that cannot load or a
  // missing tool disables a safety layer with nothing watching. This is the
  // once-a-day assertion that the layer is alive.

  // badModule: the hooks module, register.js, written with a syntax error.
  const makeHooksDir = ({ badModule = false } = {}) => {
    const dir = mkTmp('wf-std-');
    fs.writeFileSync(path.join(dir, 'register.js'), badModule
      ? 'export function register(on {\n'
      : 'export function register(on) {}\n');
    fs.writeFileSync(path.join(dir, 'hooks.json'), `${JSON.stringify({ modules: ['./register.js'] }, null, 2)}\n`);
    return dir;
  };

  test('a healthy hook layer with no loader: the one line hooks: the hooks module loads, exit 0, no flag', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    const hooks = makeHooksDir();
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir, hooksDir: hooks });
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(!output.includes('⚠'), `a live layer is not news, and no loader is no fault, got: ${output}`);
    // Each line naming the module, from its `hooks: ` on, past the mark the voice puts before it.
    const said = output.split('\n').filter((l) => l.includes('hooks module')).map((l) => l.slice(l.indexOf('hooks: ')).trimEnd());
    assert.deepStrictEqual(said, ['hooks: the hooks module loads'], `the one line, got: ${output}`);
    cleanup(repo); cleanup(stub.dir); cleanup(hooks);
  });

  test('the real shipped hook layer passes its own check', () => {
    // The fixtures below prove the check catches things; this proves the kit
    // being shipped is not one of them.
    const repo = makeRepo();
    const stub = makeGhStub();
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(!output.includes('⚠'), `the module loads and every tool is here, got: ${output}`);
    assert.ok(output.includes('the hooks module loads'), `and the module is named as loading, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('the shipped hooks module imports as ESM with no module-type warning', () => {
    // The self-check passes --no-warnings, and an older node fails a typeless
    // import outright, so this import is plain node, warnings and all.
    const registerJs = path.join(WORKFLOW_DIR, '..', 'hooks', 'register.js');
    const res = spawnSync(process.execPath, [
      '--input-type=module',
      '-e', 'const { pathToFileURL } = await import("node:url"); await import(pathToFileURL(process.argv[1]).href);',
      registerJs,
    ], { encoding: 'utf8', timeout: SPAWN_DEADLINE });
    assert.strictEqual(res.status, 0, `the module imports, stderr: ${res.stderr}`);
    assert.ok(!res.stderr.includes('MODULE_TYPELESS'), `and node knows its type up front, got: ${res.stderr}`);
  });

  test('a hooks module that does not load is flagged, with its first stderr line', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    const hooks = makeHooksDir({ badModule: true });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir, hooksDir: hooks });
    assert.strictEqual(code, 1, 'a module that cannot load is a dead safety layer: attention is set');
    const line = output.split('\n').find((l) => l.includes('hooks: the hooks module fails to load:')) || '';
    assert.ok(line, `the flag line names the module, got: ${output}`);
    assert.ok(line.replace(/.*hooks: the hooks module fails to load:/, '').trim().length > 0, `and carries a stderr line, got: ${line}`);
    assert.ok(!output.includes('the hooks module loads'), `and no line calls it loaded, got: ${output}`);
    cleanup(repo); cleanup(stub.dir); cleanup(hooks);
  });

  test('an engine installed without a hook layer beside it checks nothing', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    const empty = mkTmp('wf-std-');
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir, hooksDir: empty });
    assert.strictEqual(code, 0, 'exit 0');
    assert.doesNotMatch(output, /(?<!git )hooks:/, `no hooks.json means no hook layer to judge, got: ${output}`);
    cleanup(repo); cleanup(stub.dir); cleanup(empty);
  });
});
