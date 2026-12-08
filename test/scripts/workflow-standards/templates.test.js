// Tests for standards.js: the issue templates and the CHANGELOG separator; the
// workkit-checks.yml caller is ./checks-caller.test.js.
// The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  cleanup, makeRepo, makeGhStub, readFile, runScript, finishedPid,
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

describe('standards.js: the CHANGELOG separator', () => {
  test('an em dash CHANGELOG is converted to spaced hyphens once (#248)', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    const file = path.join(repo, 'CHANGELOG.md');
    fs.writeFileSync(file,
      '# Changelog\n\n## [Unreleased]\n\n- [#4](../../issues/4) \u2014 One thing \u2014 with a dash inside,\n  wrapped \u2014\n  \u2014 and twice at a boundary.\n');
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(readFile(file), '# Changelog\n\n## [Unreleased]\n\n- [#4](../../issues/4) - One thing - with a dash inside,\n  wrapped -\n  - and twice at a boundary.\n', 'every em dash became a hyphen, and no newline was swallowed');
    assert.ok(output.includes('changelog separator: converted 4 em dashes'), `reported the conversion, got: ${output}`);
    const again = runScript(repo, { pathPrefix: stub.binDir }).output;
    assert.ok(!again.includes('changelog separator'), `a clean file is silent, got: ${again}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a CHANGELOG with an em dash and bytes that are not UTF-8 is left byte for byte, one warning says why, and the run is flagged', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    const file = path.join(repo, 'CHANGELOG.md');
    // A Latin-1 e acute, a byte UTF-8 never starts a character with, beside the dash.
    const text = `# Changelog\n\n- [#4](../../issues/4) ${String.fromCharCode(0x2014)} Caf`;
    const bytes = Buffer.concat([Buffer.from(text, 'utf8'), Buffer.from([0xe9]), Buffer.from('\n', 'utf8')]);
    fs.writeFileSync(file, bytes);
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(fs.readFileSync(file).equals(bytes), true, `the file is left as it was, got: ${output}`);
    assert.ok(output.includes('changelog separator: CHANGELOG.md is not valid UTF-8, so it is left as it is'), `the warning names why, got: ${output}`);
    assert.strictEqual(code, 1, `the run is flagged, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a temp file a killed write of CHANGELOG.md left, its process gone, is removed with a line', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    const name = `CHANGELOG.md.tmp.${finishedPid()}`;
    fs.writeFileSync(path.join(repo, name), '# Changelog\n');
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(fs.existsSync(path.join(repo, name)), false, `the temp removed, got: ${output}`);
    assert.ok(output.includes(`changelog separator: removed ${name}, a temp file an interrupted write left`), `and said, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });
});
