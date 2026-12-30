// Tests for the branch a test run goes up on (workflow/cloud/parcel.js): what it holds of a repo in the middle of work, and
// that sending it leaves that repo as it was. Each run's start is refused, so what it sent is read from the home repo at that
// start, and the run itself ends here.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test, mkTmp } = require('../../lib/harness');
const { initRepo, gitIn, TESTER } = require('../../lib/git-repo');
const { skipWithoutWrapper } = require('../../lib/script-shell');
const { treeHash } = require('../../lib/suite-record');
const { relSlashed } = require('../../../workflow/lib/platform');
const {
  cloudWorld, sentAlone, said, gitEnv, refuses, smallKit,
} = require('../../lib/cloud-world');

const A = 'test/a.test.js';

// A file that a repo's own `.git/info/exclude` names, which no commit of it tells of.
const FORGOTTEN = 'forgotten.txt';
/** <repo> told to forget it, and the file there. */
const forgets = (repo) => {
  fs.mkdirSync(path.join(repo, '.git', 'info'), { recursive: true });
  fs.appendFileSync(path.join(repo, '.git', 'info', 'exclude'), `${FORGOTTEN}\n`);
  fs.writeFileSync(path.join(repo, FORGOTTEN), 'for nobody\n');
};

/** Every file under <dir>, by its path from there with `/`, git's own aside. */
const filesIn = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((entry) => !entry.isDirectory())
  .map((entry) => relSlashed(dir, path.join(entry.parentPath, entry.name)))
  .filter((rel) => !rel.startsWith('.git/') && rel !== '.git')
  .sort();

/** The branch of <run>, as <w>'s home repo holds it, checked out at <to>. */
const checkOut = (w, run, to) => gitIn(w.out, gitEnv(), 'clone', '-q', '-c', 'core.autocrlf=false', '-b', `workkit-test/${run}`, w.bare, to);

/** What each of <rels> holds under <dir>, null for one that is not there. */
const textsIn = (dir, rels) => rels.map((rel) => (fs.existsSync(path.join(dir, rel)) ? fs.readFileSync(path.join(dir, rel), 'utf8') : null));

/** What a person would miss in <repo>: the index's bytes, HEAD, the branches with their commits, and the stash. */
const heldBy = (repo) => ({
  index: fs.readFileSync(path.join(repo, '.git', 'index')).toString('base64'),
  head: fs.readFileSync(path.join(repo, '.git', 'HEAD'), 'utf8'),
  refs: gitIn(repo, gitEnv(), 'for-each-ref'),
  stash: gitIn(repo, gitEnv(), 'stash', 'list'),
});

describe('the branch a test run goes up on', { skip: skipWithoutWrapper() }, () => {
  test('case 21: it holds the folder as it stands here in `code` and the kit in `kit`, has the id hashed here, and leaves the index, the stash, the branches and HEAD byte for byte', async (t) => {
    const sent = path.join(mkTmp('cloud-sent-'), 'sent');
    // A checkout of the kit with a new file in it, and what its `.gitignore` files and its own git name beside them: `npm pack`
    // leaves some of those in `packages/core` of the one these cases run in.
    const kitHere = initRepo(mkTmp('cloud-kit-here-'), { config: TESTER });
    const isPacked = (at) => path.basename(path.dirname(at)) === 'core' && /(?:\.cjs|LICENSE\.md)$/.test(at);
    fs.cpSync(smallKit(), kitHere, { recursive: true, filter: (at) => !isPacked(at) });
    gitIn(kitHere, gitEnv(), 'add', '-A');
    gitIn(kitHere, gitEnv(), 'commit', '-q', '-m', 'kit');
    fs.writeFileSync(path.join(kitHere, 'workflow', 'new.js'), '');
    const kitFiles = filesIn(kitHere);
    for (const rel of ['.env', 'node_modules/x/index.js', '_attic/old.js', 'packages/core/run.cjs']) {
      fs.mkdirSync(path.dirname(path.join(kitHere, rel)), { recursive: true });
      fs.writeFileSync(path.join(kitHere, rel), '');
    }
    forgets(kitHere);
    const w = await cloudWorld({
      suites: { [A]: ['a'] },
      times: { fixture: { [A]: 9 } },
      files: { 'gone.js': 'one\n', 'staged.js': 'one\n', '.github/workflows/checks.yml': 'on: push\n' },
      kit: kitHere,
      answers: () => refuses(401),
      onStart: ({ run }) => checkOut(w, run, sent),
    });
    t.after(w.end);
    const git = (...args) => gitIn(w.repo, gitEnv(), ...args);
    git('branch', 'second');
    w.write('app.js', 'put away\n');
    git('stash', 'push', '-q', 'app.js');
    w.write('staged.js', 'staged\n');
    git('add', 'staged.js');
    w.write('app.js', 'changed\n');
    w.write('new.js', 'new\n');
    w.write('.env', 'KEY="a value for nobody"\n');
    forgets(w.repo);
    fs.rmSync(path.join(w.repo, 'gone.js'));
    const before = heldBy(w.repo);
    const res = await w.test();
    assert.deepStrictEqual(heldBy(w.repo), before, 'the repo\'s own state is what it was');
    assert.ok(fs.existsSync(sent), `a branch went up, ${said(res)}`);

    assert.deepStrictEqual(fs.readdirSync(sent).filter((name) => name !== '.git').sort(), ['code', 'kit', 'run.json'], 'no `.github` of the code at its root');
    const code = path.join(sent, 'code');
    assert.deepStrictEqual(textsIn(code, ['app.js', 'new.js', 'staged.js', 'gone.js', '.env', FORGOTTEN]), ['changed\n', 'new\n', 'staged\n', null, null, null]);
    assert.ok(filesIn(code).includes('.workkit/settings.json'), 'the install there reads the repo\'s own settings');

    assert.deepStrictEqual(filesIn(path.join(sent, 'kit')), kitFiles, 'the kit whole, and nothing of it that git ignores by either list');

    // As the session puts it down: `code` the root of a repo of its own, one commit.
    const there = initRepo(mkTmp('cloud-there-'), { config: TESTER });
    fs.cpSync(code, there, { recursive: true, verbatimSymlinks: true });
    gitIn(there, gitEnv(), 'add', '-A');
    gitIn(there, gitEnv(), 'commit', '-q', '-m', 'code');
    assert.strictEqual(treeHash(there), treeHash(w.repo), 'the code there has the id of the code here');
  });

  test('it holds the code as it was taken: neither an edit to a tracked file nor a new file made between that and the sending', async (t) => {
    const sent = path.join(mkTmp('cloud-sent-'), 'sent');
    const w = await cloudWorld({ suites: { [A]: ['a'] }, answers: () => refuses(401), onStart: ({ run }) => checkOut(w, run, sent) });
    t.after(w.end);
    w.write('app.js', 'as taken\n');
    const edits = { 'app.js': 'edited since\n', 'later.js': 'new since\n' };
    const { lines } = await sentAlone(w, {}, edits);
    assert.ok(fs.existsSync(sent), `a branch went up, got: ${lines.join('\n')}`);
    assert.deepStrictEqual(textsIn(w.repo, Object.keys(edits)), Object.values(edits), 'the disk holds both edits');
    assert.deepStrictEqual(textsIn(path.join(sent, 'code'), Object.keys(edits)), ['as taken\n', null]);
  });
});
