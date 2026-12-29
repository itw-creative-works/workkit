// Tests for workflow/lib/code-watch.js: a file of the code that held another text while the watch went is answered by
// its path, though it is put back before the end; whatever leaves every text of the code as it was is not. What npm's
// script shell makes of the answer is script-shell.test.js's.

const fs = require('fs');
const path = require('path');
const { setTimeout: sleep } = require('node:timers/promises');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { skipWithoutFileLink } = require('../lib/platform');
const { mkRepo } = require('../lib/git-repo');
const { treeId } = require('../../workflow/lib/tree-hash');
const { watchCode } = require('../../workflow/lib/code-watch');

// The ms between two looks: a text seen once is read again 0.2 s later, so three looks hold both reads.
const EVERY = 200;
// For how many looks a change is held. On a slow computer a look takes longer than the time to the next one, so a
// change nobody saw is held twice as long the next time.
const HOLDS = [3, 6, 12, 24, 48, 96];

/**
 * What a watch over <w>'s repo answers where `change` is done after its start and `undo` some looks later, `first` a
 * look ahead of the change when given. Where `isAhead`, the change is done before the start. Undone, the code has the
 * id it had.
 */
const answerTo = async (w, {
  first = null, isAhead = false, change, undo,
}) => {
  const tree = treeId(w.repo, '.');
  let answer = null;
  for (const looks of HOLDS) {
    if (isAhead) change();
    const watch = watchCode(w.repo, '.', tree, { every: EVERY });
    if (first !== null) {
      first();
      await sleep(EVERY * 2);
    }
    if (!isAhead) change();
    await sleep(EVERY * looks);
    undo();
    answer = await watch.end();
    assert.strictEqual(treeId(w.repo, '.'), tree, 'the id is the one the watch was given');
    if (answer !== null) break;
  }
  return answer;
};

/**
 * What a watch over <w>'s repo answers once it has looked at what `change` left. The look is due before this wait ends
 * and both are timers of this process, so it comes first on a slow computer too, and `end()` waits for its second read.
 */
const answerAfterLook = async (w, change) => {
  const watch = watchCode(w.repo, '.', treeId(w.repo, '.'), { every: EVERY });
  change();
  await sleep(EVERY * 2);
  return watch.end();
};

describe('code-watch', () => {
  test('case 51: a file written again with its own text, then edited and put back three looks later: its path from the root', async () => {
    const own = 'const x = 1;\n';
    const w = mkRepo('code-watch-', { 'app.js': 'one\n', 'src/deep/part.js': own });
    const answer = await answerTo(w, {
      first: () => w.write('src/deep/part.js', own),
      change: () => w.write('src/deep/part.js', 'const x = 2;\n'),
      undo: () => w.write('src/deep/part.js', own),
    });
    assert.strictEqual(answer, 'src/deep/part.js', 'the file that held another text');
  });

  test('case 51: a file moved away and moved back three looks later, its times the old ones: its path', async () => {
    const w = mkRepo('code-watch-', { 'app.js': 'one\n', 'other.js': 'two\n' });
    const [here, away] = [path.join(w.repo, 'app.js'), path.join(w.dir, 'away.js')];
    const { mtimeMs } = fs.statSync(here);
    const answer = await answerTo(w, { change: () => fs.renameSync(here, away), undo: () => fs.renameSync(away, here) });
    assert.strictEqual(fs.statSync(here).mtimeMs, mtimeMs, 'the file is back with the time of its last write');
    assert.strictEqual(answer, 'app.js', 'the file that was gone');
  });

  test('case 51: a tracked link led to another file of the same text and back three looks later: the link\'s path', { skip: skipWithoutFileLink() }, async () => {
    const w = mkRepo('code-watch-', { 'one.js': 'same\n', 'two.js': 'same\n' });
    const link = path.join(w.repo, 'link.js');
    const leadTo = (target) => {
      fs.rmSync(link, { force: true });
      fs.symlinkSync(target, link, 'file');
    };
    leadTo('one.js');
    w.git('add', 'link.js');
    const answer = await answerTo(w, { change: () => leadTo('two.js'), undo: () => leadTo('one.js') });
    assert.strictEqual(answer, 'link.js', 'read by where it leads, not by the text it leads to');
  });

  test('case 52: a file written again and again with its own text, a mode set again, an ignored file and a new folder that come and go, and a file changed under .workkit: null', async () => {
    const own = `${JSON.stringify({ name: 'fixture' }, null, 2)}\n`;
    const w = mkRepo('code-watch-', { 'package.json': own, 'bin/tool.js': 'tool\n', '.gitignore': '*.log\n' });
    const [tool, log, made] = ['bin/tool.js', 'run.log', 'made'].map((rel) => path.join(w.repo, rel));
    const { mode } = fs.statSync(tool);
    const [every, turns, pause] = [50, 40, 20];
    const watch = watchCode(w.repo, '.', treeId(w.repo, '.'), { every });
    w.write('.workkit/settings.json', '{ "enabled": true, "tests": { "budget": 9 } }\n');
    for (let turn = 0; turn < turns; turn += 1) {
      w.write('package.json', own);
      fs.chmodSync(tool, mode);
      w.write('run.log', `${turn}\n`);
      w.write('made/note.txt', `${turn}\n`);
      await sleep(pause);
      fs.rmSync(log);
      fs.rmSync(made, { recursive: true });
    }
    assert.strictEqual(await watch.end(), null, 'no file of the code held another text');
  });

  test('a tracked link made again to the file it led to: null', { skip: skipWithoutFileLink() }, async () => {
    const w = mkRepo('code-watch-', { 'one.js': 'the text it leads to\n' });
    const link = path.join(w.repo, 'link.js');
    fs.symlinkSync('one.js', link, 'file');
    w.git('add', 'link.js');
    const answer = await answerAfterLook(w, () => {
      fs.rmSync(link);
      fs.symlinkSync('one.js', link, 'file');
    });
    assert.strictEqual(answer, null, 'it leads where it led');
  });

  test('a file committed with CRLF in a repo that turns core.autocrlf on after it, written again with its own bytes: null', async () => {
    const own = 'one\r\ntwo\r\n';
    const w = mkRepo('code-watch-', { 'notes.txt': own });
    w.git('config', 'core.autocrlf', 'true');
    assert.strictEqual(await answerAfterLook(w, () => w.write('notes.txt', own)), null, 'git keeps the CRLF its commit has');
  });

  test('a skip-worktree file and an assume-unchanged one, each with a text of its own on disk, written again with it: null', async () => {
    const w = mkRepo('code-watch-', { 'skipped.js': 'committed\n', 'assumed.js': 'committed\n' });
    w.git('update-index', '--skip-worktree', 'skipped.js');
    w.git('update-index', '--assume-unchanged', 'assumed.js');
    const writeOwn = () => ['skipped.js', 'assumed.js'].forEach((rel) => w.write(rel, 'this computer\'s own\n'));
    writeOwn();
    assert.strictEqual(await answerAfterLook(w, writeOwn), null, 'the id knows neither text, so neither is held against it');
  });

  test('a file edited after the id was taken and before the watch began, put back three looks later: its path', async () => {
    const w = mkRepo('code-watch-', { 'app.js': 'one\n' });
    const answer = await answerTo(w, {
      isAhead: true, change: () => w.write('app.js', 'two\n'), undo: () => w.write('app.js', 'one\n'),
    });
    assert.strictEqual(answer, 'app.js', 'the edit stood when the watch began');
  });

  test('a file gone at one look and back with its own text at the next: null', async () => {
    const w = mkRepo('code-watch-', { 'dist/app.js': 'built\n' });
    const every = EVERY * 4;
    const watch = watchCode(w.repo, '.', treeId(w.repo, '.'), { every });
    fs.rmSync(path.join(w.repo, 'dist'), { recursive: true });
    // Due between the first look and the next, and later than a second read 0.2 s after the first.
    await sleep(every * 1.5);
    w.write('dist/app.js', 'built\n');
    await sleep(every);
    assert.strictEqual(await watch.end(), null, 'a build empties its folder and fills it again');
  });
});
