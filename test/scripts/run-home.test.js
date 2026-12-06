// The one Node home for starting a program: no shipped file but workflow/lib/run.js
// and the published runner imports child_process, and the root test/ files that
// still do are named below, a list a file only ever leaves.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, SPAWN_DEADLINE } = require('../lib/harness');
const { execFileSync } = require('../lib/platform');

const ROOT = path.join(__dirname, '..', '..');
const RUN_HOME = 'workflow/lib/run.js';
const SOURCE = /\.(js|mjs|cjs|ts)$/;
const TEST_SIDE = /^test\//;
// The workkit-core files that keep child_process: run.js forks its suite workers, which
// workflow/lib/run.js does not have (each workspace package's `npm` starts through that starter), and
// lib/stdout-guard.js wraps the starters and starts no program.
const PUBLISHED_RUNNER = ['packages/core/test/run.js', 'packages/core/test/lib/stdout-guard.js'];
const IMPORTS = /(?:require\s*\(\s*|from\s+|import\s*\(\s*)['"](?:node:)?child_process['"]/;
// A type-only import or re-export (`import type ... from`) loads nothing, so it starts nothing.
const TYPE_ONLY = /\b(?:import|export)\s+type\s+(?:\{[^}]*\}|\*(?:\s+as\s+\w+)?|\w+)\s+from\s*['"][^'"]+['"]/g;
const startsThrough = (text) => IMPORTS.test(text.replace(TYPE_ONLY, ''));

// The test-side files importing child_process today. The list only shrinks.
const STILL_IMPORTING = [
  'test/hooks/capture-guard/user-level.test.js',
  'test/hooks/changelog-guard.test.js',
  'test/hooks/commit-gate/helpers.js',
  'test/hooks/commit-gate/marker.test.js',
  'test/hooks/proof-guard/qa-reads.test.js',
  'test/hooks/release-taken/helpers.js',
  'test/hooks/test-bar.test.js',
  'test/hooks/twins.test.js',
  'test/hooks/workflow-standards/helpers.js',
  'test/jobs/brief-payload/helpers.js',
  'test/jobs/brief-payload/printed.test.js',
  'test/jobs/brief-payload/upstream-news.test.js',
  'test/jobs/install.test.js',
  'test/jobs/nightly-payload.test.js',
  'test/lib/git-repo.js',
  'test/lib/identity.js',
  'test/lib/platform.js',
  'test/lib/red-snapshot.js',
  'test/lib/script-shell.js',
  'test/lib/suite-record.js',
  'test/runner.test.js',
  'test/scripts/changelog-job.test.js',
  'test/scripts/changelog-links/helpers.js',
  'test/scripts/changelog.test.js',
  'test/scripts/ci-watch.test.js',
  'test/scripts/detach.test.js',
  'test/scripts/githooks.test.js',
  'test/scripts/home/clone-heal.test.js',
  'test/scripts/home/clone.test.js',
  'test/scripts/home/doctor.test.js',
  'test/scripts/home/helpers.js',
  'test/scripts/home/seed.test.js',
  'test/scripts/home/version-stamp.test.js',
  'test/scripts/home/wizard-forced.test.js',
  'test/scripts/home/wizard-pages.test.js',
  'test/scripts/home/wizard-second.test.js',
  'test/scripts/home/wizard-setup.test.js',
  'test/scripts/identity/gh-shim.test.js',
  'test/scripts/identity/login.test.js',
  'test/scripts/identity/token.test.js',
  'test/scripts/publish-plan.test.js',
  'test/scripts/publish-sync/helpers.js',
  'test/scripts/publish-sync/pipeline-partial.test.js',
  'test/scripts/publish-sync/pipeline-sync.test.js',
  'test/scripts/publish/helpers.js',
  'test/scripts/publish/published-branch.test.js',
  'test/scripts/publish/shape-refusals.test.js',
  'test/scripts/publish/switches.test.js',
  'test/scripts/review-covers.test.js',
  'test/scripts/script-shell-detached.test.js',
  'test/scripts/ship-hooks.test.js',
  'test/scripts/site-repos.test.js',
  'test/scripts/workflow-standards/changelog-job.test.js',
  'test/scripts/workflow-standards/engine-address.serial.test.js',
  'test/scripts/workflow-standards/githooks.test.js',
  'test/scripts/workflow-standards/gitignore.test.js',
  'test/scripts/workflow-standards/helpers.js',
  'test/scripts/workflow-standards/hook-check.test.js',
  'test/scripts/workflow-standards/loud-failures.test.js',
  'test/scripts/workflow-standards/participation.test.js',
  'test/scripts/workflow-standards/roster.serial.test.js',
  'test/scripts/workkit-cli/helpers.js',
  'test/spawn.test.js',
  'test/tower/health.test.js',
  'test/tower/log.test.js',
  'test/tower/repos.test.js',
  'test/tower/server/helpers.js',
];

/**
 * One line per file that breaks the rule, each naming its file.
 * @param {string[]} files - repo-relative, slashed
 * @param {(file: string) => string} read - a file's text
 * @param {string[]} listed - the test-side files still allowed the import
 * @returns {string[]}
 */
const faultsOf = (files, read, listed) => {
  const importers = new Set(files.filter((f) => SOURCE.test(f) && startsThrough(read(f))));
  const faults = [];
  for (const f of [...importers].sort()) {
    if (f === RUN_HOME || PUBLISHED_RUNNER.includes(f)) continue;
    if (!TEST_SIDE.test(f)) faults.push(`${f}: starts a program through child_process; use ${RUN_HOME}`);
    else if (!listed.includes(f)) faults.push(`${f}: imports child_process; start its child through test/lib/platform.js`);
  }
  for (const f of listed) {
    if (!importers.has(f)) faults.push(`${f}: no longer imports child_process; take it off the list`);
  }
  return faults;
};

/** A fake tree: `texts` maps each file to its text. */
const treeOf = (texts) => [Object.keys(texts), (f) => texts[f]];

// The module's name apart from the import shape, so the fixtures never read as this file's own import.
const CP = 'child_process';
const USES = `const { spawnSync } = require('${CP}');\n`;

describe('run-home: the check on a fixture tree', () => {
  test('a shipped file importing child_process fails, naming it', () => {
    const [files, read] = treeOf({ 'workflow/ship/cut.js': USES, 'workflow/lib/io.js': "require('./run');\n" });
    const faults = faultsOf(files, read, []);
    assert.strictEqual(faults.length, 1, `one fault, got: ${faults.join(' | ')}`);
    assert.ok(faults[0].startsWith('workflow/ship/cut.js:'), `it names the file, got: ${faults[0]}`);
  });

  test('a shipped file under a package test/ folder is no test file: importing child_process fails, naming it', () => {
    const [files, read] = treeOf({ 'packages/core/test/lib/other.js': USES });
    const faults = faultsOf(files, read, []);
    assert.strictEqual(faults.length, 1, `one fault, got: ${faults.join(' | ')}`);
    assert.ok(faults[0].startsWith('packages/core/test/lib/other.js: starts a program'), `it names the file as shipped, got: ${faults[0]}`);
  });

  test('the published runner imports child_process and passes', () => {
    const [files, read] = treeOf({ 'packages/core/test/run.js': USES });
    assert.deepStrictEqual(faultsOf(files, read, []), [], 'the named exception');
  });

  test('run.js itself imports child_process and passes', () => {
    const [files, read] = treeOf({ [RUN_HOME]: USES });
    assert.deepStrictEqual(faultsOf(files, read, []), [], 'the one home is allowed the import');
  });

  test('a test file importing child_process off the list fails, naming it; a listed one passes', () => {
    const [files, read] = treeOf({ 'test/scripts/new.test.js': `import { spawn } from 'node:${CP}';\n`, 'test/lib/old.js': USES });
    const faults = faultsOf(files, read, ['test/lib/old.js']);
    assert.strictEqual(faults.length, 1, `one fault, got: ${faults.join(' | ')}`);
    assert.ok(faults[0].startsWith('test/scripts/new.test.js:'), `it names the new file, got: ${faults[0]}`);
  });

  test('a shipped .ts file whose only child_process import is import type passes', () => {
    const [files, read] = treeOf({ 'packages/core/test/index.d.ts': `import type { ChildProcess } from 'node:${CP}';\nexport declare const child: ChildProcess;\n` });
    assert.deepStrictEqual(faultsOf(files, read, []), [], 'a type-only import starts nothing');
  });

  test('a shipped .ts file with a type import and a real import of child_process fails, naming it', () => {
    const [files, read] = treeOf({ 'workflow/lib/new.ts': `import type { ChildProcess } from 'node:${CP}';\nimport { spawn } from 'node:${CP}';\n` });
    const faults = faultsOf(files, read, []);
    assert.strictEqual(faults.length, 1, `one fault, got: ${faults.join(' | ')}`);
    assert.ok(faults[0].startsWith('workflow/lib/new.ts: starts a program'), `it names the file, got: ${faults[0]}`);
  });

  test('a type alias above a real import of child_process, in a file with no semicolons, still fails', () => {
    const [files, read] = treeOf({ 'workflow/lib/loose.ts': `export type Opts = { a: number }\nimport { spawn } from "node:${CP}"\n` });
    const faults = faultsOf(files, read, []);
    assert.strictEqual(faults.length, 1, `one fault, got: ${faults.join(' | ')}`);
    assert.ok(faults[0].startsWith('workflow/lib/loose.ts: starts a program'), `it names the file, got: ${faults[0]}`);
  });

  test('a listed test file that no longer imports child_process fails, naming it', () => {
    const [files, read] = treeOf({ 'test/lib/old.js': "const { spawnSync } = require('../lib/platform');\n" });
    const faults = faultsOf(files, read, ['test/lib/old.js']);
    assert.strictEqual(faults.length, 1, `one fault, got: ${faults.join(' | ')}`);
    assert.ok(faults[0].startsWith('test/lib/old.js:'), `it names the listed file, got: ${faults[0]}`);
  });
});

describe('run-home: the check on this tree', () => {
  test('every file git tracks or would add keeps to the rule', () => {
    // Untracked files git does not ignore too, so a new file is caught before its commit.
    const listed = (...args) => execFileSync('git', ['ls-files', '-z', ...args], { cwd: ROOT, encoding: 'utf8', timeout: SPAWN_DEADLINE })
      .split('\0');
    const files = [...listed(), ...listed('--others', '--exclude-standard')].filter((f) => f && fs.existsSync(path.join(ROOT, f)));
    const faults = faultsOf(files, (f) => fs.readFileSync(path.join(ROOT, f), 'utf8'), STILL_IMPORTING);
    assert.deepStrictEqual(faults, [], 'no file starts a program around run.js');
  });
});
