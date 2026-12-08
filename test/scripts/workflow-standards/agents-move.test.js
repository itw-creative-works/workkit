// Tests for standards.js moving the agents' working files out of .workkit/agents/
// into .workkit/state/ (moveAgentsScratch): what moves, what stays as an add-on,
// a name both folders hold, a rename that fails, and the second heal.
// The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const {
  describe, test, WORKKIT_DIR: W,
} = require('../../lib/harness');
const { skipWithoutModes, spawnSync } = require('../../lib/platform');
const { relSlashed } = require('../../../workflow/lib/platform');
const {
  cleanup, makeRepo, makeGhStub, runScript,
} = require('./helpers');

// The working files an older heal and its agents left in .workkit/agents/, by top entry.
const SCRATCH = {
  'session.md': '# Session\n\n## Active\n#42: mid-flight\n',
  'batch.json': '{ "batches": [] }\n',
  'decisions.md': '- keep the lockfile\n',
  'brief-x.md': '# Brief x\n',
  '.change-tracker': '1700000000000\n',
  'held/276/park.sh': 'echo parked\n',
};
const SIX = ['.change-tracker', 'batch.json', 'brief-x.md', 'decisions.md', 'held', 'session.md'];

const agentsDir = (repo) => path.join(repo, W, 'agents');
const stateDir = (repo) => path.join(repo, W, 'state');

/** Writes each `rel: text` under <dir>, making its folders. */
const plant = (dir, files) => {
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
};

/** Every file under <dir> as `rel: text`, `/`-joined; {} for no folder. */
const treeOf = (dir) => {
  if (!fs.existsSync(dir)) return {};
  const out = {};
  for (const rel of fs.readdirSync(dir, { recursive: true })) {
    const full = path.join(dir, rel);
    if (fs.statSync(full).isFile()) out[relSlashed(dir, full)] = fs.readFileSync(full, 'utf8');
  }
  return out;
};

/** The heal's `state:` lines, from the task word on (a line opens with its glyph). */
const stateLines = (output) => output.split('\n').map((l) => l.match(/(?:^|\s)(state: .*?)\s*$/)?.[1]).filter(Boolean);

/** The entries one `state: moved` line names, sorted; null when the output holds no such line. */
const movedIn = (output) => {
  const lines = stateLines(output).filter((l) => l.startsWith('state: moved '));
  assert.ok(lines.length <= 1, `one move line at most, got: ${JSON.stringify(lines)}`);
  if (!lines.length) return null;
  const prefix = 'state: moved ';
  const suffix = ` from ${W}/agents/ to ${W}/state/`;
  assert.ok(lines[0].endsWith(suffix), `the move line's shape, got: ${lines[0]}`);
  return lines[0].slice(prefix.length, -suffix.length).split(', ').sort();
};

/** Puts <rel> in the index, so git tracks it as a clone's committed file is. */
const tracked = (repo, rel) => {
  assert.strictEqual(spawnSync('git', ['add', '-f', '--', rel], { cwd: repo }).status, 0, `git tracks ${rel}`);
};

describe('standards.js: the agents\' working files move to .workkit/state/', () => {
  test('six old working files and no .workkit/state/: each moves with its bytes, one line names all six, no session file seeded over the moved one', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    plant(agentsDir(repo), SCRATCH);
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.deepStrictEqual(treeOf(stateDir(repo)), SCRATCH, 'every file under .workkit/state/, same name, same bytes');
    assert.deepStrictEqual(treeOf(agentsDir(repo)), {}, 'none left in .workkit/agents/');
    assert.deepStrictEqual(movedIn(output), SIX, `the move line names the six, got: ${output}`);
    assert.ok(output.includes(`session: ${W}/state/session.md already exists`), `the moved session file is kept, got: ${output}`);
    assert.strictEqual(code, 0, `a clean move is no flag, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('the old layout plus an untracked scout.md: scout.md was scratch, and moves with the rest', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    plant(agentsDir(repo), { ...SCRATCH, 'scout.md': 'a scout brief\n' });
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(treeOf(stateDir(repo))['scout.md'], 'a scout brief\n', 'scout.md is under .workkit/state/');
    assert.deepStrictEqual(treeOf(agentsDir(repo)), {}, 'none left in .workkit/agents/');
    assert.deepStrictEqual(movedIn(output), [...SIX, 'scout.md'].sort(), `the move line names scout.md too, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('only an untracked scout.md and no session.md: an add-on, nothing moves, no state: line', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    plant(agentsDir(repo), { 'scout.md': 'the repo scout add-on\n' });
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.deepStrictEqual(treeOf(agentsDir(repo)), { 'scout.md': 'the repo scout add-on\n' }, 'the add-on stays');
    assert.strictEqual(fs.existsSync(path.join(stateDir(repo), 'scout.md')), false, 'and is not copied to .workkit/state/');
    assert.deepStrictEqual(stateLines(output), [], `the step prints nothing, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a tracked worker.md beside an untracked session.md: session.md moves, worker.md stays', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    plant(agentsDir(repo), { 'worker.md': 'the committed worker add-on\n', 'session.md': SCRATCH['session.md'] });
    tracked(repo, `${W}/agents/worker.md`);
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.deepStrictEqual(treeOf(agentsDir(repo)), { 'worker.md': 'the committed worker add-on\n' }, 'the tracked add-on stays');
    assert.strictEqual(treeOf(stateDir(repo))['session.md'], SCRATCH['session.md'], 'session.md moved');
    assert.deepStrictEqual(movedIn(output), ['session.md'], `the move line names session.md alone, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('notes.md and no session.md: notes.md is no kit agent\'s name, and moves', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    plant(agentsDir(repo), { 'notes.md': '- a note\n' });
    runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(treeOf(stateDir(repo))['notes.md'], '- a note\n', 'notes.md is under .workkit/state/');
    assert.deepStrictEqual(treeOf(agentsDir(repo)), {}, 'none left in .workkit/agents/');
    cleanup(repo); cleanup(stub.dir);
  });

  test('batch.json in both folders: neither changes, the run is flagged and exits non-zero, the other entries still move', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    plant(agentsDir(repo), { 'batch.json': '{ "old": true }\n', 'decisions.md': '- moved\n' });
    plant(stateDir(repo), { 'batch.json': '{ "new": true }\n' });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(treeOf(agentsDir(repo))['batch.json'], '{ "old": true }\n', 'the old plan stays where it was');
    assert.strictEqual(treeOf(stateDir(repo))['batch.json'], '{ "new": true }\n', 'the new plan is not overwritten');
    assert.ok(stateLines(output).includes(`state: ${W}/agents/batch.json not moved: ${W}/state/batch.json is there too; keep the one you need in ${W}/state/ and remove the other`), `the run names both, got: ${output}`);
    assert.notStrictEqual(code, 0, `a flagged run exits non-zero, got: ${output}`);
    assert.strictEqual(treeOf(stateDir(repo))['decisions.md'], '- moved\n', 'decisions.md still moved');
    cleanup(repo); cleanup(stub.dir);
  });

  test('held/ in both folders: held is not moved, and the run is flagged the same way', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    plant(agentsDir(repo), { 'held/276/park.sh': 'echo old\n' });
    plant(stateDir(repo), { 'held/12/park.sh': 'echo new\n' });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.deepStrictEqual(treeOf(agentsDir(repo)), { 'held/276/park.sh': 'echo old\n' }, 'the old held folder stays');
    const held = Object.keys(treeOf(stateDir(repo))).filter((rel) => rel.startsWith('held/'));
    assert.deepStrictEqual(held, ['held/12/park.sh'], 'nothing merged into the new one');
    assert.ok(stateLines(output).includes(`state: ${W}/agents/held not moved: ${W}/state/held is there too; keep the one you need in ${W}/state/ and remove the other`), `the run names both, got: ${output}`);
    assert.notStrictEqual(code, 0, `a flagged run exits non-zero, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('an entry whose rename fails: the run is flagged naming it, the other entries still move', { skip: skipWithoutModes('a folder without write permission still moves') }, () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    plant(agentsDir(repo), { 'locked/a.txt': 'stays\n', 'decisions.md': '- moved\n' });
    const locked = path.join(agentsDir(repo), 'locked');
    // Renaming a folder into another parent needs write permission on the folder itself, for its `..` entry.
    fs.chmodSync(locked, 0o555);
    let res;
    try {
      res = runScript(repo, { pathPrefix: stub.binDir });
    } finally {
      fs.chmodSync(locked, 0o755);
    }
    const flag = stateLines(res.output).find((l) => l.startsWith(`state: could not move ${W}/agents/locked to ${W}/state/ (`));
    assert.ok(flag, `the run names the entry, got: ${res.output}`);
    assert.ok(flag.endsWith('); move it by hand'), `and says to move it by hand, got: ${flag}`);
    assert.notStrictEqual(res.code, 0, `a flagged run exits non-zero, got: ${res.output}`);
    assert.strictEqual(treeOf(stateDir(repo))['decisions.md'], '- moved\n', 'decisions.md still moved');
    cleanup(repo); cleanup(stub.dir);
  });

  test('a repo the heal already moved: a second heal moves nothing, prints no state: line, and leaves both folders byte for byte', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    plant(agentsDir(repo), SCRATCH);
    runScript(repo, { pathPrefix: stub.binDir });
    const agents = treeOf(agentsDir(repo));
    const state = treeOf(stateDir(repo));
    assert.deepStrictEqual(agents, {}, 'the first heal emptied .workkit/agents/');
    assert.deepStrictEqual(state, SCRATCH, 'the first heal moved every file to .workkit/state/');
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.deepStrictEqual(stateLines(output), [], `the second heal prints no state: line, got: ${output}`);
    assert.deepStrictEqual(treeOf(agentsDir(repo)), agents, '.workkit/agents/ unchanged');
    assert.deepStrictEqual(treeOf(stateDir(repo)), state, '.workkit/state/ unchanged');
    cleanup(repo); cleanup(stub.dir);
  });

  test('a fresh clone with a committed scout.md and no .workkit/state/: nothing moves, the session file is seeded under .workkit/state/', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    plant(agentsDir(repo), { 'scout.md': 'the committed scout add-on\n' });
    tracked(repo, `${W}/agents/scout.md`);
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.deepStrictEqual(treeOf(agentsDir(repo)), { 'scout.md': 'the committed scout add-on\n' }, 'the committed add-on stays');
    assert.deepStrictEqual(stateLines(output), [], `nothing moved, got: ${output}`);
    assert.ok(treeOf(stateDir(repo))['session.md'].startsWith('# Session'), 'the session file is seeded under .workkit/state/');
    cleanup(repo); cleanup(stub.dir);
  });
});
