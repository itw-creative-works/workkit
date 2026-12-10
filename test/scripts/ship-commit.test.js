// Tests for workflow/ship/commit.js (`workkit ship commit`): a real `git commit -F -`
// of what is staged in the fixture repo, the message read whole from stdin, git's
// output passed through and the new HEAD's sha said, then the repo's afterCommit
// hooks run (each noting to the world's order file). A call refused before git
// (its argument, a blank message, no repo, a repo not opted in) moves nothing.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, start,
} = require('../lib/harness');
const {
  stubToolJs, handOverJs, which, nodeTempEnv, skipWithoutModes, shellPath, NODE_DIR, SYSTEM_PATH, joinPath,
} = require('../lib/platform');
const {
  enabledWith, mkShipRepo, runShip, lines, OPT_OUTS, versionSeen, withOuterVersion,
} = require('../lib/ship-world');
const { feedSlowly } = require('../lib/slow-pipe');

// A message of a subject, a blank line, a body and a closing trailer.
const MESSAGE = 'feat(ship): commit through the kit\n\nThe body says why the change is made.\n\nFixes #3\n';
const GIT_FAILED = 'ship-commit: git commit exited 1, so nothing was committed';

const headOf = (g) => g.git('rev-parse', 'HEAD').trim();

// The message HEAD's commit stores, byte for byte.
const storedMessage = (g) => {
  const raw = g.git('cat-file', 'commit', 'HEAD');
  return raw.slice(raw.indexOf('\n\n') + 2);
};

/** <g> whose temp folder is <temp>, so a case sees the scratch folder the commit makes there. */
const withTemp = (g, temp) => ({ ...g, env: nodeTempEnv(temp, g.env) });

/** A ship world with `sub/note.md` staged. */
const mkStaged = () => {
  const g = mkShipRepo();
  g.write('sub/note.md', '# note\n');
  g.git('add', 'sub/note.md');
  return g;
};

/**
 * A ship world whose committed settings declare the afterCommit hooks `hooksOf(g)`,
 * with `sub/note.md` staged; each version variable a hook sees, `<unset>` when unset.
 */
const mkHooked = (hooksOf) => {
  const g = mkShipRepo();
  g.write('.workkit/settings.json', enabledWith({ afterCommit: hooksOf(g) }));
  g.git('add', '-A');
  g.git('commit', '-q', '-m', 'chore: hooks');
  g.write('sub/note.md', '# note\n');
  g.git('add', 'sub/note.md');
  return g;
};

describe('ship commit: the commit', () => {
  test('a staged change and a message on stdin, run from a subfolder: HEAD holds that message exactly, the committed line names HEAD, exit 0', () => {
    const g = mkStaged();
    const before = headOf(g);
    const { code, out, err } = runShip(g, 'commit', [], { cwd: g.sub, input: MESSAGE });
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    const head = headOf(g);
    assert.notStrictEqual(head, before, 'a commit landed');
    assert.strictEqual(storedMessage(g), MESSAGE, 'HEAD\'s message is the text given on stdin');
    assert.ok(lines(err).includes(`ship-commit: committed ${head}`), `the committed line names the new HEAD, got: ${err}`);
  });

  test('a message that reaches the pipe slowly: the verb waits for all of it, HEAD holds it whole, and no stack shows', async (t) => {
    const g = mkStaged();
    const head = `feat(ship): a long message\n\n${'A line of the body.\n'.repeat(16384)}`;
    const tail = 'The last line.\n';
    const started = start(process.execPath, [path.join(__dirname, '..', '..', 'workflow', 'ship', 'commit.js')], {
      cwd: g.repo, env: { ...g.env, PATH: joinPath(NODE_DIR, SYSTEM_PATH) }, stdin: 'open',
    });
    t.after(() => started.end('SIGKILL'));
    await feedSlowly(t, started, { head, tail, what: 'message' });
    assert.strictEqual(storedMessage(g), `${head}${tail}`, 'HEAD\'s message is the whole text given on stdin');
  });

  test('the message reaches git commit through a scratch file on its stdin, gone once the call ends', () => {
    const g = mkStaged();
    const temp = mkTmp('ship-commit-temp-');
    const bin = mkTmp('ship-commit-bin-');
    const seen = path.join(g.dir, 'seen');
    // A git that hands every call to the real one, first noting what `commit` has on its stdin.
    stubToolJs(bin, 'git', [
      "const fs = require('fs');",
      "if (process.argv.includes('commit')) {",
      '  const file = fs.fstatSync(0).isFile();',
      '  const text = Buffer.alloc(file ? fs.fstatSync(0).size : 0);',
      '  if (file) fs.readSync(0, text, 0, text.length, 0);',
      `  fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ file, text: text.toString('utf8'), left: fs.readdirSync(${JSON.stringify(temp)}) }));`,
      '}',
      handOverJs(which('git', SYSTEM_PATH)),
    ].join('\n'));
    const { code, out, err } = runShip(withTemp(g, temp), 'commit', [], { binDirs: [bin], input: MESSAGE });
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    const got = JSON.parse(fs.readFileSync(seen, 'utf8'));
    assert.deepStrictEqual({ file: got.file, text: got.text }, { file: true, text: MESSAGE }, 'git commit read the message from a file on its stdin');
    assert.strictEqual(got.left.filter((name) => name.startsWith('workkit-stdin.')).length, 1, `the scratch folder is there while git runs, got: ${got.left}`);
    assert.deepStrictEqual(fs.readdirSync(temp).filter((name) => name.startsWith('workkit-stdin.')), [], 'the scratch folder is gone after');
    assert.strictEqual(storedMessage(g), MESSAGE, 'HEAD\'s message is the text given on stdin');
  });

  test('a temp folder that refuses the scratch folder: the could-not-run line naming the reason, exit 1, no stack, HEAD unchanged', { skip: skipWithoutModes('a read-only folder does not refuse mkdtemp') }, () => {
    const g = mkStaged();
    const temp = mkTmp('ship-commit-temp-');
    fs.chmodSync(temp, 0o555);
    const before = headOf(g);
    const { code, out, err } = runShip(withTemp(g, temp), 'commit', [], { input: MESSAGE });
    fs.chmodSync(temp, 0o755);
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(lines(err).pop(), 'ship-commit: git commit could not be run, no scratch file for its stdin (EACCES), so nothing was committed', `the line, got: ${err}`);
    assert.doesNotMatch(err, /^\s+at /m, `no stack, got: ${err}`);
    assert.strictEqual(headOf(g), before, 'HEAD did not move');
  });

  test('nothing staged: git\'s own line, then the git-failed line, exit 1, HEAD unchanged', () => {
    const g = mkShipRepo();
    const before = headOf(g);
    const { code, out, err } = runShip(g, 'commit', [], { input: MESSAGE });
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(`${out}${err}`.includes('nothing to commit'), true, `git's own line passes through, got: ${out}${err}`);
    assert.strictEqual(lines(err).includes(GIT_FAILED), true, `the git-failed line, got: ${err}`);
    assert.strictEqual(headOf(g), before, 'HEAD did not move');
  });

  test('the repo\'s own pre-commit hook exiting 1: the hook ran, exit 1, HEAD unchanged', () => {
    const g = mkStaged();
    const ran = path.join(g.dir, 'pre-commit-ran');
    stubToolJs(path.join(g.repo, '.git', 'hooks'), 'pre-commit',
      `require('fs').appendFileSync(${JSON.stringify(ran)}, 'ran\\n');\nprocess.exitCode = 1;`);
    const before = headOf(g);
    const { code, out, err } = runShip(g, 'commit', [], { input: MESSAGE });
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(fs.readFileSync(ran, 'utf8'), 'ran\n', 'the repo\'s pre-commit ran once');
    assert.strictEqual(headOf(g), before, 'HEAD did not move');
  });
});

describe('ship commit: the afterCommit hooks', () => {
  test('a commit made: the hook runs once, after the committed line, on the new HEAD, exit 0', () => {
    const g = mkHooked((w) => [`git rev-parse HEAD >> "${shellPath(w.orderPath)}"`]);
    const { code, out, err } = runShip(g, 'commit', [], { input: MESSAGE });
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    const head = headOf(g);
    assert.strictEqual(g.order(), `${head}\n`, 'the hook ran once, and saw the commit made');
    const said = lines(err);
    const committed = said.indexOf(`ship-commit: committed ${head}`);
    assert.ok(committed >= 0, `the committed line, got: ${err}`);
    assert.ok(said.findIndex((l) => l.startsWith('ship-hooks: afterCommit [1/1] ')) > committed, `the hook after the committed line, got: ${err}`);
  });

  test('an afterCommit hook exiting 1: the commit stands, the hook-failed line names it, exit 1', () => {
    const g = mkHooked(() => ['exit 1']);
    const before = headOf(g);
    const { code, out, err } = runShip(g, 'commit', [], { input: MESSAGE });
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    const head = headOf(g);
    assert.notStrictEqual(head, before, 'the commit landed');
    assert.strictEqual(storedMessage(g), MESSAGE, 'with the message given');
    assert.strictEqual(lines(err).pop(), `ship-commit: ${head} was committed; an afterCommit hook failed`, `the hook-failed line, got: ${err}`);
  });

  test('a commit the repo\'s own pre-commit bounces: no afterCommit hook runs', () => {
    const g = mkHooked((w) => [w.note('hook')]);
    stubToolJs(path.join(g.repo, '.git', 'hooks'), 'pre-commit', 'process.exitCode = 1;');
    const before = headOf(g);
    const { code, out, err } = runShip(g, 'commit', [], { input: MESSAGE });
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(headOf(g), before, 'HEAD did not move');
    assert.strictEqual(g.order(), null, 'no hook ran');
  });

  test('an afterCommit hook sees no version, tag or previous tag, an outer one dropped', () => {
    const g = mkHooked((w) => [versionSeen(w)]);
    const { code, out, err } = runShip(withOuterVersion(g), 'commit', [], { input: MESSAGE });
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.strictEqual(g.order(), '<unset> <unset> <unset>\n', 'all three unset');
  });
});

describe('ship commit: refused before git', () => {
  test('an argument: the usage line, exit 2, HEAD unchanged', () => {
    const g = mkStaged();
    const before = headOf(g);
    const { code, out, err } = runShip(g, 'commit', ['-m', 'feat: x'], { input: MESSAGE });
    assert.strictEqual(code, 2, `exit 2, got: ${out}${err}`);
    assert.strictEqual(lines(err).some((l) => l.endsWith('usage: workkit ship commit, the message on stdin')), true, `the usage line, got: ${err}`);
    assert.strictEqual(headOf(g), before, 'HEAD did not move');
  });

  test('a blank message on stdin, a change staged: the stdin line, exit 2, HEAD unchanged', () => {
    const g = mkStaged();
    const before = headOf(g);
    const { code, out, err } = runShip(g, 'commit', [], { input: ' \n\n' });
    assert.strictEqual(code, 2, `exit 2, got: ${out}${err}`);
    assert.deepStrictEqual(lines(err), ['ship-commit: the message goes on stdin, as a quoted here-doc; nothing was committed'], `the stdin line alone, got: ${err}`);
    assert.strictEqual(headOf(g), before, 'HEAD did not move');
  });

  test('a folder outside any repo: the not-a-repo line, exit 1', () => {
    const g = mkShipRepo();
    const outside = mkTmp('ship-commit-outside-');
    const { code, out, err } = runShip(g, 'commit', [], { cwd: outside, input: MESSAGE });
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(lines(err).includes(`ship-commit: ${outside} is not inside a git repo, so nothing was committed`), true, `the not-a-repo line, got: ${err}`);
  });

  test('a repo with no settings file, and one saying enabled false, a change staged: the not-participating line naming workkit enable, exit 1, HEAD unchanged', () => {
    for (const [name, optOut] of OPT_OUTS) {
      const g = mkShipRepo();
      optOut(g);
      g.write('sub/note.md', '# note\n');
      g.git('add', 'sub/note.md');
      const root = g.git('rev-parse', '--show-toplevel').trim();
      const before = headOf(g);
      const { code, out, err } = runShip(g, 'commit', [], { input: MESSAGE });
      assert.strictEqual(code, 1, `${name}: exit 1, got: ${out}${err}`);
      assert.deepStrictEqual(lines(err), [`ship-commit: ${root} is not a participating repo, so nothing was committed; \`workkit enable\` joins it`], `${name}: the one not-participating line, got: ${err}`);
      assert.strictEqual(headOf(g), before, `${name}: HEAD did not move`);
    }
  });
});
