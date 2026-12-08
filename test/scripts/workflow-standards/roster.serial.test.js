// Runs alone: it checks for and removes the kit's live workflow/workflow link.
// Tests for standards.js: the roster of enabled and declined repos.
// The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const {
  describe, test, WORKKIT_DIR: W, mkTmp, start,
} = require('../../lib/harness');
const {
  IS_WINDOWS, SYSTEM_PATH, NODE_DIR, gitPath, joinPath,
} = require('../../lib/platform');
const {
  WORKFLOW_DIR, SCRIPT, cleanup, rosterOf, winRosterKey, makeRepo, makeGhStub, seededEnv, runScript, finishedPid,
} = require('./helpers');

describe('standards.js: the roster', () => {
  // The machine-local index the tower reads instead of walking a disk. It is
  // maintained on contact (a heal registers the repo it is standing in and
  // prunes what has gone away) and it is silent, so every assertion here is
  // against the file rather than the output.
  test('a heal registers the repo it healed', () => {
    const repo = makeRepo();
    const home = mkTmp('wf-std-');
    const stub = makeGhStub({ authed: false });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir, workflowHome: home });
    assert.strictEqual(code, 0, 'exit 0');
    assert.strictEqual(rosterOf(home)[gitPath(fs.realpathSync(repo))], 'enabled', 'keyed by the absolute repo root');
    assert.doesNotMatch(output, /roster/, `registration is silent, got: ${output}`);
    cleanup(repo); cleanup(home); cleanup(stub.dir);
  });

  test('running twice registers once: no duplicate, no rewrite', () => {
    const repo = makeRepo();
    const home = mkTmp('wf-std-');
    const stub = makeGhStub({ authed: false });
    runScript(repo, { pathPrefix: stub.binDir, workflowHome: home });
    const file = path.join(home, '.repos.json');
    const first = fs.readFileSync(file, 'utf8');
    runScript(repo, { pathPrefix: stub.binDir, workflowHome: home });
    assert.strictEqual(fs.readFileSync(file, 'utf8'), first, 'an up-to-date roster is not written again');
    assert.strictEqual(Object.keys(rosterOf(home)).length, 1, 'and the repo appears once');
    cleanup(repo); cleanup(home); cleanup(stub.dir);
  });

  test('--enable registers the repo it just opted in', () => {
    const repo = makeRepo({ settings: null });
    const home = mkTmp('wf-std-');
    const stub = makeGhStub({ authed: false });
    runScript(repo, { args: ['--enable'], pathPrefix: stub.binDir, workflowHome: home });
    assert.strictEqual(rosterOf(home)[gitPath(fs.realpathSync(repo))], 'enabled', 'joining and being indexed are one act');
    cleanup(repo); cleanup(home); cleanup(stub.dir);
  });

  test('sessions opening at once in several repos all end registered', async () => {
    // The roster edit is a whole-file read-modify-write, so without the mutex the
    // last writer wins. Three heals race on one user settings file alongside
    // home.js's `set-slug`, its other writer, and the claude home below exists so
    // the engine's machine-wide address is in the race too.
    const home = mkTmp('wf-std-');
    const stub = makeGhStub({ authed: false });
    const repos = [makeRepo(), makeRepo(), makeRepo()];
    const claudeHome = path.join(mkTmp('wf-std-'), 'claude-home');
    fs.mkdirSync(claudeHome, { recursive: true });
    const basePath = joinPath(stub.binDir, SYSTEM_PATH, NODE_DIR);
    // Seeded here rather than by whichever process gets there first: the race
    // under test is the edit, and two creations racing is a different one.
    fs.writeFileSync(path.join(home, '.repos.json'), `${JSON.stringify({ version: 1, repos: {} }, null, 2)}\n`);
    fs.writeFileSync(
      path.join(home, 'settings.json'),
      `${JSON.stringify({ version: 1, site: { repo: null, publish: false, url: null } }, null, 2)}\n`,
    );
    // Every writer is a node, handed each folder in its native spelling.
    const env = seededEnv({
      ...process.env,
      PATH: basePath,
      WORKFLOW_HOME: home,
      WORKFLOW_CLAUDE_HOME: claudeHome,
    });
    const [codes, slugCode] = await Promise.all([
      Promise.all(repos.map((repo) => start(process.execPath, [SCRIPT, repo], { env }).done
        .then((exit) => exit.status))),
      start(process.execPath, [path.join(WORKFLOW_DIR, 'home.js'), 'set-slug', 'owner/workkit'], { env }).done.then((exit) => exit.status),
    ]);
    assert.deepStrictEqual(codes, [0, 0, 0], `every session finished, none of them ended on a step another one won: ${codes.join(',')}`);
    // Swept before it is asserted on, never after: a regression here writes a
    // link inside the tracked engine folder, and one left lying there is a
    // loop the next run of this suite walks into.
    const stray = path.join(WORKFLOW_DIR, 'workflow');
    const strayed = fs.existsSync(stray);
    if (strayed) fs.rmSync(stray, { recursive: true, force: true });
    assert.ok(!strayed, 'and none of them wrote the address INSIDE the engine folder');
    // The address itself is what they were racing over, so it is asserted on
    // directly: writing it by unlinking and re-creating leaves a gap where a
    // second session finds nothing there, and the roster count cannot see that.
    const address = path.join(claudeHome, 'workkit');
    const made = fs.lstatSync(address, { throwIfNoEntry: false });
    assert.ok(!!made && made.isSymbolicLink(), 'the address they all wrote is a symlink, neither gone nor a copy');
    assert.strictEqual(fs.realpathSync(address), fs.realpathSync(WORKFLOW_DIR), 'and it resolves to this engine');
    const roster = rosterOf(home);
    for (const repo of repos) {
      assert.strictEqual(roster[gitPath(fs.realpathSync(repo))], 'enabled', `${path.basename(repo)} survived the concurrent write`);
    }
    // The writer's own status, read rather than dropped: a slug writer that
    // died says so here, instead of arriving as a null on the next line with
    // nothing to account for it.
    assert.strictEqual(slugCode, 0, 'the slug writer finished');
    const settings = JSON.parse(fs.readFileSync(path.join(home, 'settings.json'), 'utf8'));
    assert.strictEqual(settings.site.repo, 'owner/workkit', 'and so did the home slug written beside them');
    assert.ok(!fs.existsSync(path.join(home, '.state.lock')), 'and the lock is released, not left behind');
    for (const repo of repos) cleanup(repo);
    cleanup(home); cleanup(stub.dir);
  });

  // The dashboard's board data is baked from this machine's roster at publish
  // time and never committed as source, so the heal owes the global layer
  // nothing but the roster above.
  test('the heal writes nothing into the global layer but the roster', () => {
    const repo = makeRepo();
    const home = mkTmp('wf-std-');
    const stub = makeGhStub({ authed: false });
    const { code } = runScript(repo, { pathPrefix: stub.binDir, workflowHome: home });
    assert.strictEqual(code, 0, 'exit 0');

    const left = fs.readdirSync(home).sort();
    assert.deepStrictEqual(left, ['.repos.json', 'settings.json'], `only the machine state: ${left.join(', ')}`);
    assert.strictEqual(rosterOf(home)[gitPath(fs.realpathSync(repo))], 'enabled', 'and the roster is the thing it wrote');
    cleanup(repo); cleanup(home); cleanup(stub.dir);
  });

  test('a ~/.workkit holding a tower clone is not touched by the heal', () => {
    // The tower repo is a repo like any other: it is healed by standing in it,
    // never by a heal of some other repo reaching across into it.
    const repo = makeRepo();
    const home = mkTmp('wf-std-');
    const tower = path.join(home, 'tower');
    fs.mkdirSync(tower, { recursive: true });
    spawnSync('git', ['init', '-q'], { cwd: tower });
    spawnSync('git', ['remote', 'add', 'origin', 'https://github.com/owner/workkit.git'], { cwd: tower });
    fs.writeFileSync(
      path.join(home, 'settings.json'),
      `${JSON.stringify({ version: 1, site: { repo: 'owner/workkit', publish: false, url: null } }, null, 2)}\n`,
    );

    const stub = makeGhStub({ authed: false });
    runScript(repo, { pathPrefix: stub.binDir, workflowHome: home });
    const status = spawnSync('git', ['-C', tower, 'status', '--short'], { encoding: 'utf8' }).stdout;
    assert.strictEqual(status.trim(), '', `nothing was written into the clone: ${status}`);
    const gitLog = spawnSync('git', ['-C', tower, 'log', '--oneline'], { encoding: 'utf8' });
    assert.ok(!gitLog.stdout.trim(), `and nothing was committed there: ${gitLog.stdout}`);
    cleanup(repo); cleanup(home); cleanup(stub.dir);
  });

  test('an entry whose path is gone, and one that turned itself off, are pruned', () => {
    const repo = makeRepo();
    const gone = mkTmp('wf-std-');
    const off = makeRepo({ settings: '{ "version": 1, "enabled": false }\n' });
    const home = mkTmp('wf-std-');
    fs.writeFileSync(path.join(home, '.repos.json'), JSON.stringify({
      version: 1,
      repos: { [gitPath(gone)]: 'enabled', [gitPath(fs.realpathSync(off))]: 'enabled' },
    }, null, 2));
    cleanup(gone);

    const stub = makeGhStub({ authed: false });
    runScript(repo, { pathPrefix: stub.binDir, workflowHome: home });
    const roster = rosterOf(home);
    assert.strictEqual(roster[gone], undefined, 'the path that no longer exists is dropped');
    assert.strictEqual(roster[gitPath(fs.realpathSync(off))], undefined, 'and so is the repo whose committed file now says no');
    assert.strictEqual(roster[gitPath(fs.realpathSync(repo))], 'enabled', 'while the repo being healed is registered');
    cleanup(repo); cleanup(off); cleanup(home); cleanup(stub.dir);
  });

  test('an entry whose committed settings file was deleted is pruned too', () => {
    // Removing the committed file is the tri-state's way back to undecided, so
    // the entry is exactly as stale as a path that is gone.
    const repo = makeRepo();
    const left = makeRepo();
    fs.rmSync(path.join(left, W, 'settings.json'));
    const home = mkTmp('wf-std-');
    fs.writeFileSync(path.join(home, '.repos.json'), JSON.stringify({
      version: 1,
      repos: { [gitPath(fs.realpathSync(left))]: 'enabled' },
    }, null, 2));

    const stub = makeGhStub({ authed: false });
    runScript(repo, { pathPrefix: stub.binDir, workflowHome: home });
    assert.strictEqual(rosterOf(home)[gitPath(fs.realpathSync(left))], undefined, 'no committed answer, no membership');
    cleanup(repo); cleanup(left); cleanup(home); cleanup(stub.dir);
  });

  test('an entry whose committed file has no enabled key is pruned: only true is a yes', () => {
    // The prune reads the file as resolveState does, so a file with no answer
    // is no member, whatever the roster says.
    const repo = makeRepo();
    const unanswered = makeRepo({ settings: '{ "version": 1 }\n' });
    const home = mkTmp('wf-std-');
    fs.writeFileSync(path.join(home, '.repos.json'), JSON.stringify({
      version: 1,
      repos: { [gitPath(fs.realpathSync(unanswered))]: 'enabled' },
    }, null, 2));

    const stub = makeGhStub({ authed: false });
    runScript(repo, { pathPrefix: stub.binDir, workflowHome: home });
    assert.strictEqual(rosterOf(home)[gitPath(fs.realpathSync(unanswered))], undefined, 'no enabled answer, no membership');
    cleanup(repo); cleanup(unanswered); cleanup(home); cleanup(stub.dir);
  });

  test('a decline is a decision, not an observation: it is never pruned', () => {
    const repo = makeRepo();
    const declined = mkTmp('wf-std-');
    const home = mkTmp('wf-std-');
    fs.writeFileSync(path.join(home, '.repos.json'), JSON.stringify({
      version: 1,
      editor: 'code',
      repos: { [gitPath(declined)]: 'declined' },
    }, null, 2));
    cleanup(declined);

    const stub = makeGhStub({ authed: false });
    runScript(repo, { pathPrefix: stub.binDir, workflowHome: home });
    const parsed = JSON.parse(fs.readFileSync(path.join(home, '.repos.json'), 'utf8'));
    assert.strictEqual(parsed.repos[gitPath(declined)], 'declined', 'the decline survives a vanished path');
    assert.strictEqual(parsed.editor, 'code', 'and every other key survives the write');
    cleanup(repo); cleanup(home); cleanup(stub.dir);
  });

  test('an undecided repo is never registered: nothing observes it', () => {
    const repo = makeRepo({ settings: null });
    const home = mkTmp('wf-std-');
    const stub = makeGhStub({ authed: false });
    runScript(repo, { pathPrefix: stub.binDir, workflowHome: home });
    assert.strictEqual(Object.keys(rosterOf(home)).length, 0, 'the offer writes nothing, here included');
    cleanup(repo); cleanup(home); cleanup(stub.dir);
  });

  test('a malformed roster file warns and skips: the heal still finishes', () => {
    const repo = makeRepo();
    const home = mkTmp('wf-std-');
    fs.writeFileSync(path.join(home, '.repos.json'), '{ not json');
    const stub = makeGhStub({ authed: false });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir, workflowHome: home });
    assert.strictEqual(code, 0, 'a broken index never fails a heal');
    assert.ok(output.includes('cannot be read as JSON (unreadable or not valid JSON)'), `it says what is wrong, got: ${output}`);
    assert.strictEqual(fs.readFileSync(path.join(home, '.repos.json'), 'utf8'), '{ not json', 'and the file is left alone');
    assert.deepStrictEqual(fs.readdirSync(home).sort(), ['.repos.json', 'settings.json'], 'with no temp file left behind');
    cleanup(repo); cleanup(home); cleanup(stub.dir);
  });

  test('a temp file a killed write of the roster left, its process gone, is removed with a line', () => {
    const repo = makeRepo();
    const home = mkTmp('wf-std-');
    const temp = path.join(home, `.repos.json.tmp.${finishedPid()}`);
    fs.writeFileSync(temp, '{ "version": 1, "repos": {} }\n');
    const stub = makeGhStub({ authed: false });
    const { output } = runScript(repo, { pathPrefix: stub.binDir, workflowHome: home });
    assert.strictEqual(fs.existsSync(temp), false, `the temp removed, got: ${output}`);
    assert.ok(output.includes(`roster: removed ${gitPath(temp)}, a temp file an interrupted write left`), `and said, got: ${output}`);
    cleanup(repo); cleanup(home); cleanup(stub.dir);
  });

  // On Windows one repo has two spellings (git's `C:/Users/x`, Git Bash's
  // `/c/Users/x`), so the key is git's on every write and lookup. The heal reads
  // the platform it runs on, so only a Windows machine takes that branch.
  const ON_WINDOWS_ONLY = !IS_WINDOWS && 'the second spelling of a path is Windows\' own, and the heal reads the platform it runs on';

  test('the roster key is git\'s spelling of the repo root, on Windows too', { skip: ON_WINDOWS_ONLY }, () => {
    const repo = makeRepo();
    const home = mkTmp('wf-std-');
    const stub = makeGhStub({ authed: false });
    const { code } = runScript(repo, { pathPrefix: stub.binDir, workflowHome: home });
    assert.strictEqual(code, 0, 'exit 0');
    const keys = Object.keys(rosterOf(home));
    assert.strictEqual(keys.length, 1, `one repo, one key, got: ${keys.join(' + ')}`);
    assert.strictEqual(keys[0], winRosterKey(repo), 'spelled the way git spells it, C:/ and never Git Bash\'s /c/');
    cleanup(repo); cleanup(home); cleanup(stub.dir);
  });

  test('a decline writes that same key, and the state read after it finds it', { skip: ON_WINDOWS_ONLY }, () => {
    const repo = makeRepo({ settings: null });
    const home = mkTmp('wf-std-');
    const stub = makeGhStub({ authed: false });
    const opts = { pathPrefix: stub.binDir, workflowHome: home };
    runScript(repo, { ...opts, args: ['--decline'] });
    const keys = Object.keys(rosterOf(home));
    assert.strictEqual(keys.length, 1, `the decline wrote one key, got: ${keys.join(' + ')}`);
    assert.strictEqual(keys[0], winRosterKey(repo), 'git\'s spelling, the one every lookup asks for');
    const { stdout } = runScript(repo, { ...opts, args: ['--state'] });
    assert.strictEqual(stdout.trim(), 'declined', 'and the lookup finds what the write left');
    cleanup(repo); cleanup(home); cleanup(stub.dir);
  });
});
