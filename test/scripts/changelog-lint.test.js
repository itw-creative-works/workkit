// Tests for the CHANGELOG check npm's script shell runs before a bare root `npm test`:
// the linter WORKKIT_ENGINE_DIR names is handed the changed CHANGELOG and judges only the
// lines it adds. Run through npm, since the check is no export. Its refusal and its
// stand-aside are test/scripts/script-shell-detached.test.js's.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp,
} = require('../lib/harness');
const { shellPath } = require('../lib/platform');
const { recordArgvJs, readArgv, fmtCalls } = require('../lib/argv-log');
const {
  cleanup, skipWithoutWrapper, mkRepo, mkWorld, npm,
} = require('../lib/script-shell');

const HEAD = '# Changelog\n\n## [Unreleased]\n\n### Added\n\n';

describe('script-shell: the CHANGELOG check before a bare root run', { skip: skipWithoutWrapper() }, () => {
  test('WORKKIT_ENGINE_DIR names the engine whose linter it runs', () => {
    const world = mkWorld();
    const engine = mkTmp('changelog-lint-engine-');
    const argvFile = path.join(engine, 'argv.log');
    fs.mkdirSync(path.join(engine, 'changelog'));
    fs.writeFileSync(path.join(engine, 'changelog', 'lint.js'), [
      recordArgvJs(JSON.stringify(argvFile)),
      "console.error('the stand-in linter said no');",
      'process.exit(1);',
    ].join('\n'));
    const repo = mkRepo({ scripts: { test: 'exit 0' } }, { 'CHANGELOG.md': HEAD });
    fs.writeFileSync(path.join(repo, 'CHANGELOG.md'), `${HEAD}- [#4](https://github.com/o/r/issues/4) - A new entry.\n`);
    const out = npm(world, repo, ['test'], world.wrapper, { WORKKIT_ENGINE_DIR: shellPath(engine) });
    assert.strictEqual(out.code, 1, `the stand-in's failure is the answer, got: ${out.out}|${out.err}`);
    assert.ok(out.err.includes('the stand-in linter said no'), `its words reach the message, got: ${out.err}`);
    const calls = readArgv(argvFile);
    assert.strictEqual(calls.length, 1, `the linter ran once, got: ${fmtCalls(calls)}`);
    const [[changelog, ...rest]] = calls;
    assert.ok(changelog.replace(/\\/g, '/').endsWith('/CHANGELOG.md'), `it was handed the repo's CHANGELOG, got: ${fmtCalls(calls)}`);
    assert.deepStrictEqual(rest, ['--added-only'], 'judging only the added lines');
    cleanup(world.root); cleanup(repo);
  });
});
