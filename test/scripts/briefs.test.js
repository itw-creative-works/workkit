// The handoff templates: every `briefs/` file keeps the one brief shape, each
// template named in the kit's prose exists, and the handoff table in
// docs/agents.md lists exactly the templates there are.
const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mdSection } = require('../lib/md-section');

const REPO = path.join(__dirname, '..', '..');
const BRIEFS_DIR = path.join(REPO, 'briefs');

const REACHES = ['commit', 'commit and push', 'push', 'ship'];
const SLOTS = {
  'spec-worker.md': ['guides', 'issue', 'kit', 'out', 'repo', 'task', 'title'],
  'status-scout.md': ['kit', 'mode', 'plan', 'repo', 'scope'],
  'test-worker.md': ['kit', 'repo', 'task', 'tests', 'title'],
  'plan-advisor.md': ['kit', 'question', 'repo', 'task', 'title'],
};
const TEMPLATE_PATH = /briefs\/([a-z-]+\.md)/g;

const read = (...parts) => fs.readFileSync(path.join(REPO, ...parts), 'utf8');
const briefFiles = () => fs.readdirSync(BRIEFS_DIR).filter((name) => name.endsWith('.md')).sort();

const filesIn = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile())
    .map((e) => path.join(e.parentPath || e.path, e.name));

// The body rows of the table whose header row passes `isHeader`, as cell lists.
const tableRows = (lines, isHeader, what) => {
  const at = lines.findIndex((line) => line.startsWith('|') && isHeader(cellsOf(line)));
  assert.ok(at >= 0, `no ${what} table`);
  const rows = [];
  for (const line of lines.slice(at + 2)) {
    if (!line.startsWith('|')) break;
    rows.push(cellsOf(line));
  }
  return rows;
};
const cellsOf = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
const codeSpan = (cell) => cell.match(/^`([^`]+)`$/)?.[1];

describe('briefs: every template keeps the brief shape', () => {
  for (const name of briefFiles()) {
    test(`${name} opens with the four lines and holds a Report section`, () => {
      const lines = read('briefs', name).split('\n');
      const head = lines.slice(0, lines.findIndex((line, i) => i > 0 && line.startsWith('## ')));
      assert.ok(head[0].startsWith('# Brief: '), `${name} line 1: ${head[0]}`);
      const role = head.filter((line) => line.startsWith('- Role:'));
      assert.strictEqual(role.length, 1, `${name} Role lines before its first section`);
      const classes = [...role[0].matchAll(/`workkit:([a-z]+)`/g)].map((m) => m[1]);
      assert.strictEqual(classes.length, 1, `${name} Role line names one class: ${role[0]}`);
      assert.ok(fs.existsSync(path.join(REPO, 'agents', `${classes[0]}.md`)), `no agents/${classes[0]}.md`);
      assert.match(head.join('\n'), /^- Repo: \{\{repo\}\}/m, `${name} has no Repo line`);
      assert.match(head.join('\n'), /^- Kit: \{\{kit\}\}/m, `${name} has no Kit line`);
      assert.ok(lines.includes('## Report'), `${name} has no ## Report section`);
    });
  }
});

describe('briefs: each named template carries its slots', () => {
  for (const [name, slots] of Object.entries(SLOTS)) {
    test(`${name} holds exactly its Contract slots`, () => {
      const found = [...new Set([...read('briefs', name).matchAll(/\{\{([a-z]+)\}\}/g)].map((m) => m[1]))].sort();
      assert.deepStrictEqual(found, slots, `${name} slots`);
    });
  }
});

describe('briefs: the kit names only templates that exist', () => {
  test('every briefs/<name>.md in skills, docs, agents, AGENTS.md and hooks/mods is a file in briefs/', () => {
    const sources = [
      ...['skills', 'docs', 'agents'].flatMap((dir) => filesIn(path.join(REPO, dir)).filter((f) => f.endsWith('.md'))),
      path.join(REPO, 'AGENTS.md'),
      ...filesIn(path.join(REPO, 'hooks', 'mods')),
    ];
    const present = new Set(briefFiles());
    const named = [];
    const missing = [];
    for (const file of sources) {
      for (const [, name] of fs.readFileSync(file, 'utf8').matchAll(TEMPLATE_PATH)) {
        named.push(name);
        if (!present.has(name)) missing.push(`${path.relative(REPO, file)}: briefs/${name}`);
      }
    }
    assert.ok(named.length > 0, 'the scan found no template named anywhere');
    assert.deepStrictEqual(missing, [], 'templates named but absent from briefs/');
  });
});

describe('briefs: the handoff table lists every template', () => {
  test('the template column of docs/agents.md § File-handoff convention is the briefs/ folder', () => {
    const { lines } = mdSection(read('docs', 'agents.md'), '## File-handoff convention');
    const rows = tableRows(lines, (cells) => cells.join('|') === 'Job|Class|Template', 'Job | Class | Template');
    assert.ok(rows.length > 0, 'the handoff table has no rows');
    const listed = rows.map((cells) => {
      const span = codeSpan(cells[2]);
      assert.match(span, /^briefs\/[a-z-]+\.md$/, `template cell "${cells[2]}" is no briefs/<name>.md code span`);
      return span.slice('briefs/'.length);
    });
    assert.deepStrictEqual([...new Set(listed)].sort(), briefFiles(), 'the table\'s templates');
  });
});

describe('briefs: a commit and a push take the ship\'s handoff', () => {
  test('ship-worker.md carries the reach slot, and the ship skill\'s reach table holds the four reaches', () => {
    assert.match(read('briefs', 'ship-worker.md'), /^- Reach: \{\{reach\}\}/m, 'ship-worker.md has no "- Reach: {{reach}}" line');
    const { lines } = mdSection(read('skills', 'ship', 'SKILL.md'), '## The handoff');
    const rows = tableRows(lines, (cells) => cells[0] === 'Reach', 'Reach');
    const reaches = rows.map((cells) => codeSpan(cells[0]) ?? `not a code span: ${cells[0]}`);
    assert.deepStrictEqual(reaches.sort(), REACHES, 'the reach column');
  });
});
