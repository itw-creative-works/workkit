// This repo's markdown held to the shape docs:board-guard enforces on a write:
// every *.md of the tree but the hook's exempt names and folders reads through docShape with
// no prose line and no dense line.
const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');
const { treeFiles } = require('../lib/tree-files');

const REPO = path.join(__dirname, '..', '..');

const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');

const judgedDocs = ({ SHAPE_EXEMPT, SHAPE_EXEMPT_DIRS }) => treeFiles().filter((rel) => rel.endsWith('.md'))
  .filter((rel) => !SHAPE_EXEMPT.includes(path.posix.basename(rel)))
  .filter((rel) => !SHAPE_EXEMPT_DIRS.includes(path.posix.basename(path.posix.dirname(rel))));

// One worklist line: a half's count, then its first three line numbers.
const half = (name, nums) => (nums.length ? `${name} ${nums.length} (lines ${nums.slice(0, 3).join(', ')})` : `${name} 0`);

describe('docs: the markdown shape', () => {
  test('case 11: every markdown file but CHANGELOG.md, LICENSE.md and the ISSUE_TEMPLATE folder has no prose and no dense line', () => {
    const guard = mods('board-guard');
    const { docShape } = guard;
    const files = judgedDocs(guard);
    assert.ok(files.length > 0, 'the tree listed no markdown');
    const failing = files
      .map((rel) => ({ rel, ...docShape(read(rel)) }))
      .filter((s) => s.prose.length || s.dense.length)
      .map((s) => `${s.rel}: ${half('prose', s.prose)}, ${half('dense', s.dense)}`);
    assert.strictEqual(failing.length, 0, `${failing.length} of ${files.length} files break the markdown shape:\n${failing.join('\n')}`);
  });
});
