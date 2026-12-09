// Tests for standards.js: the issue templates; the workkit-checks.yml caller is
// ./checks-caller.test.js.
// The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  cleanup, makeRepo, makeGhStub, readFile, runScript,
} = require('./helpers');

describe('standards.js: issue templates', () => {
  test('creates all four templates with the right auto-labels', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    runScript(repo, { pathPrefix: stub.binDir });
    const dir = path.join(repo, '.github', 'ISSUE_TEMPLATE');
    for (const form of ['bug', 'enhancement', 'idea', 'dump']) {
      const body = readFile(path.join(dir, `${form}.md`));
      assert.ok(body, `${form}.md created`);
      // Markdown templates carry their labels in the YAML frontmatter.
      const frontmatter = body.split('---')[1] || '';
      const labelsLine = frontmatter.split('\n').find((line) => line.startsWith('labels:')) || '';
      assert.ok(labelsLine.includes('status:inbox'), `${form}.md applies status:inbox`);
      if (form === 'dump') {
        // type: is required on every issue; a dump of unshaped notes is type:idea by convention.
        assert.ok(labelsLine.includes('type:idea'), 'dump.md applies type:idea');
      } else {
        assert.ok(labelsLine.includes(`type:${form}`), `${form}.md applies type:${form}`);
      }
    }
    cleanup(repo); cleanup(stub.dir);
  });

  // The whole point of markdown templates over YAML forms: the pre-filled body
  // is the spec's anatomy, so a filed issue conforms without triage rewriting it.
  test('every template pre-fills the issue anatomy', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    runScript(repo, { pathPrefix: stub.binDir });
    const dir = path.join(repo, '.github', 'ISSUE_TEMPLATE');
    for (const form of ['bug', 'enhancement', 'idea', 'dump']) {
      const body = readFile(path.join(dir, `${form}.md`));
      const afterFrontmatter = body.split('---').slice(2).join('---');
      assert.ok(afterFrontmatter.includes('## Description'), `${form}.md pre-fills ## Description`);
      assert.ok(afterFrontmatter.includes('## Spec'), `${form}.md pre-fills ## Spec`);
      assert.ok(afterFrontmatter.indexOf('## Description') < afterFrontmatter.indexOf('## Spec'), `${form}.md orders Description before Spec`);
      assert.ok(afterFrontmatter.includes('None needed: small item.'), `${form}.md defaults the Spec so an untouched body still conforms`);
    }
    cleanup(repo); cleanup(stub.dir);
  });

  test('never overwrites a template the repo already customized', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    const bug = path.join(repo, '.github', 'ISSUE_TEMPLATE', 'bug.md');
    fs.mkdirSync(path.dirname(bug), { recursive: true });
    fs.writeFileSync(bug, 'name: Custom Bug\n');
    const { output: stdout } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(readFile(bug), 'name: Custom Bug\n', 'customization preserved');
    assert.ok(stdout.includes('created 3'), `only the missing three created, got: ${stdout}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a fully standardized repo reports no creations on re-run', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    runScript(repo, { pathPrefix: stub.binDir });
    const { output: stdout } = runScript(repo, { pathPrefix: stub.binDir });
    assert.ok(stdout.includes('4 already present'), `all four seen as present, got: ${stdout}`);
    assert.ok(!stdout.includes('issue forms: created'), 'nothing recreated');
    cleanup(repo); cleanup(stub.dir);
  });
});
