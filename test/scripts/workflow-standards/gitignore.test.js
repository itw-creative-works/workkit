// Tests for standards.js writing .gitignore: the .workkit/ pattern and the
// basics.
// The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const {
  describe, test, WORKKIT_DIR: W,
} = require('../../lib/harness');
const {
  IGNORE_GLOB, IGNORE_GLOB_ALL, cleanup, makeRepo, makeGhStub,
  readFile, runScript,
} = require('./helpers');

// The kit's block: its comment, then the five lines, settings.json and the agents' add-ons committed.
const COMMENT = `# Workflow state (workflow spec): settings.json and the agents' add-ons are committed`;
const OLD_COMMENT = '# Workflow state (workflow spec): only settings.json is committed';
const FIVE = [`${W}/*`, `!${W}/settings.json`, `!${W}/agents/`, `${W}/agents/*`, `!${W}/agents/*.md`];
const linesOf = (text) => text.split('\n');
const ignoredIn = (repo) => (rel) => spawnSync('git', ['check-ignore', '-q', '--', rel], { cwd: repo }).status === 0;

describe('standards.js: .workkit/ in .gitignore', () => {
  test('the old kit block before build/: the three add-on lines land right after !settings.json, the comment rewritten; git ignores the agents\' files and keeps the add-ons', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    fs.writeFileSync(path.join(repo, '.gitignore'), `${OLD_COMMENT}\n${W}/*\n!${W}/settings.json\nbuild/\n`);
    runScript(repo, { pathPrefix: stub.binDir });
    const lines = linesOf(readFile(path.join(repo, '.gitignore')));
    const at = lines.indexOf(COMMENT);
    assert.deepStrictEqual(lines.slice(at, at + 7), [COMMENT, ...FIVE, 'build/'], `the kit's block stays one block, before build/, got: ${lines.join('\n')}`);
    assert.strictEqual(lines.includes(OLD_COMMENT), false, `the kit's old comment is rewritten, got: ${lines.join('\n')}`);
    const ignored = ignoredIn(repo);
    for (const rel of ['capture.md', 'state/session.md', 'state/held/276/park.sh', 'agents/batch.json', 'agents/held/276/park.sh', 'agents/sync-peers.1.lines.tmp']) {
      assert.strictEqual(ignored(`${W}/${rel}`), true, `${W}/${rel} stays out of git`);
    }
    for (const rel of ['settings.json', 'agents/scout.md']) {
      assert.strictEqual(ignored(`${W}/${rel}`), false, `${W}/${rel} is committable`);
    }
    cleanup(repo); cleanup(stub.dir);
  });

  test('no .gitignore: the heal writes the new comment and the five lines, in that order', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    runScript(repo, { pathPrefix: stub.binDir });
    const lines = linesOf(readFile(path.join(repo, '.gitignore')));
    const at = lines.indexOf(COMMENT);
    assert.deepStrictEqual(lines.slice(at, at + 6), [COMMENT, ...FIVE], `the comment, then the five lines, got: ${lines.join('\n')}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a .gitignore already holding the five lines: a second heal leaves it byte for byte and says so', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    runScript(repo, { pathPrefix: stub.binDir });
    const first = readFile(path.join(repo, '.gitignore'));
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(readFile(path.join(repo, '.gitignore')), first, 'file untouched on re-run');
    assert.ok(output.includes(`gitignore: ${W}/ already ignored`), `reports the existing state, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a block under a comment of the repo\'s own: the missing lines added, that comment left as it is', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    const own = '# Workflow state - only settings.json is committed';
    fs.writeFileSync(path.join(repo, '.gitignore'), `${own}\n${W}/*\n!${W}/settings.json\n`);
    runScript(repo, { pathPrefix: stub.binDir });
    const lines = linesOf(readFile(path.join(repo, '.gitignore')));
    const at = lines.indexOf(own);
    assert.deepStrictEqual(lines.slice(at, at + 6), [own, ...FIVE], `the comment kept over the healed block, got: ${lines.join('\n')}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('appending to a file with no trailing newline keeps the last line', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    fs.writeFileSync(path.join(repo, '.gitignore'), 'node_modules/');
    runScript(repo, { pathPrefix: stub.binDir });
    const ignore = readFile(path.join(repo, '.gitignore'));
    assert.match(ignore, /^node_modules\/$/m, `existing entry intact, got: ${ignore}`);
    assert.match(ignore, IGNORE_GLOB, `${W}/* appended on its own line`);
    cleanup(repo); cleanup(stub.dir);
  });

  // The heal is verified by outcome (git check-ignore), not by grepping for its
  // own block: both cases below can pass a string check while leaving
  // settings.json untrackable.
  test('a .gitignore holding only .workkit/*: the four missing lines appended under the new comment, no second .workkit/*', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    fs.writeFileSync(path.join(repo, '.gitignore'), `${W}/*\n`);
    const { output: stdout } = runScript(repo, { pathPrefix: stub.binDir });
    const ignore = readFile(path.join(repo, '.gitignore'));
    const lines = linesOf(ignore);
    const at = lines.indexOf(COMMENT);
    assert.deepStrictEqual(lines.slice(at, at + 5), [COMMENT, ...FIVE.slice(1)], `the four under the new comment, got: ${ignore}`);
    assert.strictEqual((ignore.match(IGNORE_GLOB_ALL) || []).length, 1, `no duplicate ${W}/* line`);
    const ignored = ignoredIn(repo);
    assert.ok(!ignored(`${W}/settings.json`), 'the opt-in file is committable');
    assert.ok(!ignored(`${W}/agents/scout.md`), 'an add-on is committable');
    assert.ok(ignored(`${W}/capture.md`), 'session state still ignored');
    assert.ok(!stdout.includes('already ignored'), `the broken state is not reported as correct, got: ${stdout}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('the DIRECTORY form .workkit/ is named as needing a human', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    fs.writeFileSync(path.join(repo, '.gitignore'), `${W}/\n`);
    const { code, output: stdout } = runScript(repo, { pathPrefix: stub.binDir });
    // Non-zero means "not fully standardized", which is what lets the hook retry
    // next session instead of caching a half-heal. The hook handles it and still
    // exits 0, so a session start is never wedged.
    assert.strictEqual(code, 1, 'a heal needing a human reports itself as unfinished');
    const ignored = spawnSync('git', ['check-ignore', '-q', '--', `${W}/settings.json`], { cwd: repo }).status === 0;
    assert.ok(ignored, 'git cannot descend into an excluded directory, still ignored');
    assert.ok(stdout.includes('STILL ignored'), `the run says so plainly, got: ${stdout}`);
    assert.ok(stdout.includes(`.gitignore:1:${W}/`), `and names the offending line, got: ${stdout}`);
    const addonFlag = stdout.split('\n').find((line) => line.includes(`gitignore: ${W}/agents/worker.md is STILL ignored by [`));
    assert.ok(addonFlag, `the add-ons are flagged beside settings.json, got: ${stdout}`);
    assert.ok(addonFlag.includes(`.gitignore:1:${W}/`), `the add-on flag names the offending line, got: ${addonFlag}`);
    assert.ok(stdout.includes('not fully standardized'), `the run reports the repo as needing attention, got: ${stdout}`);
    cleanup(repo); cleanup(stub.dir);
  });
});

describe('standards.js: the .gitignore basics', () => {
  // The two entries every repo needs, in the order the heal names them.
  const BASICS = ['.DS_Store', '.env'];
  const countLine = (text, entry) =>
    (text.match(new RegExp(`^${entry.replace(/\./g, '\\.')}$`, 'gm')) || []).length;

  test('a repo with no .gitignore gets both entries', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    const ignore = readFile(path.join(repo, '.gitignore'));
    for (const entry of BASICS) {
      assert.strictEqual(countLine(ignore, entry), 1, `${entry} written once, got: ${ignore}`);
    }
    assert.ok(output.includes(`gitignore: added ${BASICS.join(' ')}`), `the run reports what it added, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a partial .gitignore gains only the missing entry', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    fs.writeFileSync(path.join(repo, '.gitignore'), `node_modules\n${BASICS[0]}\n`);
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    const ignore = readFile(path.join(repo, '.gitignore'));
    assert.strictEqual(countLine(ignore, BASICS[0]), 1, `${BASICS[0]} not duplicated, got: ${ignore}`);
    assert.strictEqual(countLine(ignore, BASICS[1]), 1, `${BASICS[1]} appended, got: ${ignore}`);
    assert.ok(output.includes(`gitignore: added ${BASICS[1]}`), `only the missing one is reported, got: ${output}`);
    assert.ok(!output.includes(`added ${BASICS[0]}`), 'the present one is not claimed');
    cleanup(repo); cleanup(stub.dir);
  });

  test('glob forms already covering them are left untouched, and a re-run changes nothing', () => {
    const repo = makeRepo();
    const stub = makeGhStub();
    const covered = `node_modules\n**/.DS_Store\n*.env\n`;
    fs.writeFileSync(path.join(repo, '.gitignore'), covered);
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    const ignore = readFile(path.join(repo, '.gitignore'));
    for (const entry of BASICS) {
      assert.strictEqual(countLine(ignore, entry), 0, `${entry} not appended over a covering glob, got: ${ignore}`);
    }
    assert.ok(output.includes(`${BASICS.join(' ')} already ignored`), `the run reports the existing state, got: ${output}`);
    const { output: second } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(readFile(path.join(repo, '.gitignore')), ignore, 'second run leaves the file alone');
    assert.ok(second.includes('already ignored'), `and says so, got: ${second}`);
    cleanup(repo); cleanup(stub.dir);
  });
});
