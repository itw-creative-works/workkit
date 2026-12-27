// Tests for safety:script-write, the disk check after a Bash call: its entry on POST_BASH_GUARDS
// (hooks/mods/guards.js) run with a real io over a real repo, after a real shell ran the call. Each file the call
// changed in an opted-in root gets the write checks an Edit gets; a failed check is a notice naming the file and the
// check, never a deny, and the file stays as written. Since the check reads the disk, every spelling of a write is
// the same fact. A new entry at the top of .workkit/ outside its closed list earns a note naming its home.
// The wiring through the hooks module is test/mods/guards-script-write.test.ts.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, seeded, SPAWN_TIMEOUT,
} = require('../lib/harness');
const { NO_RC, homeEnv, spawnBash, spawnSync } = require('../lib/platform');
const { mods, textOf } = require('../lib/mods-inputs');
const { ioIn } = require('../../workflow/lib/io');
const { OPT_IN_SHAPES } = require('../lib/git-repo');

const HOOK = 'safety:script-write';
const LINK = '[#4](https://github.com/o/r/issues/4)';
const DOC = `# Changelog\n\n## [Unreleased]\n\n### Added\n\n- ${LINK} - A good entry.\n\n- PLACEHOLDER\n`;
const BAD = 'An entry with no issue link.';
const SEEDED = ['CHANGELOG.md', 'bin/entry.sh', '.gitignore', '.workkit/settings.json'];
// The line marking gen/ generated output.
const GEN_MARK = 'gen/** linguist-generated\n';

// One opted-in repo: a CHANGELOG and a script that appends a bad entry to it, committed.
const seed = seeded((dir) => {
  const repo = path.join(dir, 'repo');
  fs.mkdirSync(path.join(repo, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'CHANGELOG.md'), DOC);
  fs.writeFileSync(path.join(repo, 'bin', 'entry.sh'), `#!/usr/bin/env bash\nprintf '%s\\n' '- ${BAD}' >> CHANGELOG.md\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(repo, '.gitignore'), '.workkit/*\n!.workkit/settings.json\n');
  fs.mkdirSync(path.join(repo, '.workkit'));
  fs.writeFileSync(path.join(repo, '.workkit', 'settings.json'), OPT_IN_SHAPES.current);
  for (const args of [['init', '-q', '-b', 'main'], ['config', 'user.email', 'test@example.com'], ['config', 'user.name', 'Test'],
    ['add', '-A'], ['commit', '-q', '-m', 'init']]) {
    const res = spawnSync('git', args, { cwd: repo, encoding: 'utf8', env: homeEnv(dir, { PATH: process.env.PATH }) });
    if (res.status !== 0) throw new Error(`git ${args.join(' ')}: ${res.stderr}`);
  }
});

/** A fresh copy of the opted-in repo under `dir` as `name`, every seeded file dated a minute back. */
const repoIn = (dir, name) => {
  const at = path.join(dir, name);
  seed(at);
  const repo = path.join(at, 'repo');
  const before = new Date(Date.now() - 60000);
  for (const rel of SEEDED) fs.utimesSync(path.join(repo, rel), before, before);
  return repo;
};

/**
 * A world of two opted-in repos and a home, its machine folder `machine`; `hold(session, work)` writes that
 * session's work marker holding the first repo's work folder `work` and answers the folder.
 */
const mkWorld = () => {
  const dir = mkTmp('wk-script-write-');
  fs.mkdirSync(path.join(dir, 'home'));
  const machine = path.join(dir, 'home', '.workkit');
  const repo = repoIn(dir, 'a');
  const hold = (session, work) => {
    const folder = `${repo.replace(/\\/g, '/')}/.workkit/state/${work}`;
    const marker = mods('markers').workMarkerPath(session, machine);
    fs.mkdirSync(path.dirname(marker), { recursive: true });
    fs.writeFileSync(marker, `${JSON.stringify({ folder, held: true })}\n`);
    return folder;
  };
  return {
    repo, other: repoIn(dir, 'b'), env: homeEnv(path.join(dir, 'home'), { PATH: process.env.PATH, WORKKIT_USER_DIR: machine }), hold,
  };
};

/** `files` (path to text) written into the world's first repo and committed there. */
const commitFiles = (world, files) => {
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(world.repo, rel)), { recursive: true });
    fs.writeFileSync(path.join(world.repo, rel), text);
  }
  for (const args of [['add', '-A'], ['commit', '-q', '-m', 'seed']]) {
    const res = spawnSync('git', args, { cwd: world.repo, encoding: 'utf8', env: world.env });
    assert.strictEqual(res.status, 0, `git ${args.join(' ')}, stderr: ${res.stderr}`);
  }
};

/**
 * Runs `line` in a real bash from `from`, then the disk check for a call that began just before it there and
 * ended in `cwd`, `roots` the two repo roots, over `io`. A second of slack before the start covers a filesystem whose
 * clock trails the process's. Returns the chain's answer: `notice` as text, `deny` and `error` as the chain gave them.
 */
const callThen = async (world, line, {
  from = world.repo, cwd = from, roots = [from], session = null, io = ioIn(world.env),
} = {}) => {
  const since = Date.now() - 1000;
  const res = spawnBash([...NO_RC, '-c', line], { cwd: from, env: world.env, encoding: 'utf8', timeout: SPAWN_TIMEOUT });
  assert.strictEqual(res.status, 0, `the call ran: ${line}, stderr: ${res.stderr}`);
  const entry = mods('guards').POST_BASH_GUARDS.filter((g) => g.hook === HOOK);
  assert.strictEqual(entry.length, 1, `${HOOK} is on the after-call chain once`);
  const chain = await mods('guards').runChain(io, world.env, entry, {
    cwd, background: false, since, roots, session,
  });
  return { notice: textOf(chain.notice), deny: chain.deny, error: chain.error };
};

const changelog = (repo) => fs.readFileSync(path.join(repo, 'CHANGELOG.md'), 'utf8');

describe('script-write: a bad CHANGELOG entry, however the call wrote it', () => {
  test('sed -i, a redirect, tee and a script run by name each get the notice naming the file and docs:changelog-guard, the file left as written', async () => {
    for (const [line, label] of [
      [`sed -i.bak 's/PLACEHOLDER/${BAD}/' CHANGELOG.md`, 'sed -i'],
      [`printf '%s\\n' '- ${BAD}' >> CHANGELOG.md`, 'a redirect'],
      [`printf '%s\\n' '- ${BAD}' | tee -a CHANGELOG.md > /dev/null`, 'tee'],
      ['./bin/entry.sh', 'a script run by name'],
    ]) {
      const world = mkWorld();
      const r = await callThen(world, line);
      assert.ok(!r.deny && !r.error, `${label}: neither a deny nor a crash, got: ${r.deny || r.error}`);
      assert.ok(r.notice.includes('CHANGELOG.md'), `${label}: the notice names the file, got: ${r.notice}`);
      assert.ok(r.notice.includes('docs:changelog-guard'), `${label}: and the check, got: ${r.notice}`);
      assert.ok(r.notice.includes('changed during this Bash call'), `${label}: says the file changed during the call, got: ${r.notice}`);
      assert.ok(!r.notice.includes('a Bash call changed'), `${label}: never that this call wrote it, got: ${r.notice}`);
      assert.ok(changelog(world.repo).includes(BAD), `${label}: the file stays as written`);
    }
  });
});

describe('script-write: where it looks', () => {
  test('a call that changes no file: no notice', async () => {
    const r = await callThen(mkWorld(), 'ls > /dev/null');
    assert.strictEqual(r.notice, '', 'nothing said');
  });

  test('a call that starts in one opted-in repo and writes in a second: the second repo\'s file is checked', async () => {
    const world = mkWorld();
    const r = await callThen(world, `cd ../../b/repo && printf '%s\\n' '- ${BAD}' >> CHANGELOG.md`,
      { cwd: world.other, roots: [world.repo, world.other] });
    assert.ok(r.notice.includes('docs:changelog-guard'), `the second repo's CHANGELOG is checked, got: ${r.notice}`);
  });
});

describe('script-write: a generated file the call changed is left out before the checks', () => {
  test('a new and an edited file under a linguist-generated folder get no test-reminder note, and an unmarked new code file still does', async () => {
    const world = mkWorld();
    commitFiles(world, { '.gitattributes': GEN_MARK, 'gen/old.js': 'module.exports = 1;\n' });
    const r = await callThen(world, "mkdir lib && printf 'x\\n' > gen/new.js && printf 'y\\n' >> gen/old.js && printf 'z\\n' > lib/feature.js");
    assert.ok(!r.deny && !r.error, `neither a deny nor a crash, got: ${r.deny || r.error}`);
    assert.ok(r.notice.includes('safety:test-reminder') && r.notice.includes('lib/feature.js has no test naming it.'), `the unmarked file is still asked about, got: ${r.notice}`);
    assert.ok(!r.notice.includes('gen/new.js'), `a new generated file is not asked about, got: ${r.notice}`);
    assert.ok(!r.notice.includes('gen/old.js'), `an edited generated file is not asked about, got: ${r.notice}`);
  });

  test('case 20: 60 files under a marked folder and one unmarked code file: the unmarked file gets its note, no check names a marked file, and no file is past the limit', async () => {
    const world = mkWorld();
    commitFiles(world, { '.gitattributes': GEN_MARK });
    const r = await callThen(world, "mkdir gen lib && for i in {1..60}; do printf 'x\\n' > gen/f$i.js; done && printf 'z\\n' > lib/feature.js");
    assert.ok(!r.deny && !r.error, `neither a deny nor a crash, got: ${r.deny || r.error}`);
    assert.ok(r.notice.includes('lib/feature.js has no test naming it.'), `the unmarked file gets the test-reminder note, got: ${r.notice}`);
    assert.ok(!r.notice.includes('gen/'), `no check names a marked file, got: ${r.notice}`);
    assert.ok(!r.notice.includes('were not checked'), `no file left past the limit, got: ${r.notice}`);
  });

  test('case 21: the read of the marks failing: each file is checked as the defaults alone say, so a marked-only file gets its note, and one debug line names the read', async () => {
    const world = mkWorld();
    commitFiles(world, { '.gitattributes': GEN_MARK });
    const real = ioIn(world.env);
    const debug = [];
    const failed = {
      exitCode: 128, stdout: '', stderr: 'fatal: bad attributes\n', isStdoutTruncated: false, isStderrTruncated: false, isStarted: true,
    };
    const io = {
      ...real, run: async (argv, init) => (argv.includes('check-attr') ? failed : real.run(argv, init)), debug: (text) => debug.push(text),
    };
    const r = await callThen(world, "mkdir gen vendor && printf 'x\\n' > gen/new.js && printf 'y\\n' > vendor/lib.js", { io });
    assert.ok(!r.deny && !r.error, `neither a deny nor a crash, got: ${r.deny || r.error}`);
    assert.ok(r.notice.includes('gen/new.js has no test naming it.'), `the marked-only file gets its note, got: ${r.notice}`);
    assert.ok(!r.notice.includes('vendor/lib.js'), `a default still leaves its file out, got: ${r.notice}`);
    const lines = debug.filter((text) => text.startsWith('safety:script-write: the generated marks in '));
    assert.strictEqual(lines.length, 1, `one debug line, got: ${JSON.stringify(debug)}`);
    assert.ok(lines[0].endsWith("), so each file is checked as the kit's defaults alone say"), `its text, got: ${lines[0]}`);
    for (const text of ['were not read (', 'check-attr', '128']) assert.ok(lines[0].includes(text), `names ${text}, got: ${lines[0]}`);
  });
});

describe('script-write: a new entry at the top of .workkit/', () => {
  test('the chat holding harness makes .workkit/scratch/: the note moves it into harness by its path, and names the set-aside home', async () => {
    const world = mkWorld();
    const folder = world.hold('sessA', 'harness');
    const r = await callThen(world, 'mkdir .workkit/scratch', { session: 'sessA' });
    assert.ok(!r.deny && !r.error, `neither a deny nor a crash, got: ${r.deny || r.error}`);
    assert.ok(r.notice.includes(`.workkit/scratch to ${folder}/scratch`), `its home, the held folder's scratch, got: ${r.notice}`);
    assert.ok(!r.notice.includes('<work>/scratch'), `never a <work> placeholder as the move's home, got: ${r.notice}`);
    assert.ok(!r.notice.includes('(workkit work take <work>)'), `no take asked of a chat holding one, got: ${r.notice}`);
    assert.ok(r.notice.includes('.workkit/state/<work>/aside/<number>/'), `and the set-aside home, got: ${r.notice}`);
  });

  test('a chat holding no work folder makes .workkit/scratch/: the note moves it into the folder the chat takes first, and names the two verbs', async () => {
    const r = await callThen(mkWorld(), 'mkdir .workkit/scratch', { session: 'sessB' });
    assert.ok(!r.deny && !r.error, `neither a deny nor a crash, got: ${r.deny || r.error}`);
    assert.ok(r.notice.includes('.workkit/scratch to the work folder this chat takes first'), `its home is the folder taken first, got: ${r.notice}`);
    assert.ok(r.notice.includes('this chat holds no work folder; run workkit work show, take a released folder whose Active line fits the work (workkit work take <work>), else start one (workkit work new <work>), asking the owner nothing, then tell the owner in one line which folder this chat holds'), `and how to take one, got: ${r.notice}`);
  });

  test('a repo whose logs.dir is .workkit/runs: a call that makes .workkit/runs/ earns no note', async () => {
    const world = mkWorld();
    const settings = path.join(world.repo, '.workkit', 'settings.json');
    fs.writeFileSync(settings, '{ "enabled": true, "logs": { "dir": ".workkit/runs" } }\n');
    const before = new Date(Date.now() - 60000);
    fs.utimesSync(settings, before, before);
    const r = await callThen(world, 'mkdir -p .workkit/runs && printf x > .workkit/runs/x.log');
    assert.strictEqual(r.notice, '', 'nothing said');
  });

  test('a call that writes .workkit/logs/x.log, .workkit/state/y or .workkit/suite.log: no note', async () => {
    for (const line of [
      'mkdir -p .workkit/logs && printf x > .workkit/logs/x.log',
      'mkdir -p .workkit/state && printf y > .workkit/state/y',
      'printf x > .workkit/suite.log',
    ]) {
      const r = await callThen(mkWorld(), line);
      assert.strictEqual(r.notice, '', `${line}: nothing said`);
    }
  });

  test('the read of the change times failing under a new entry: one line says that repo was not checked, and the chain goes on', async () => {
    const world = mkWorld();
    const real = ioIn(world.env);
    const failed = { exitCode: null, stdout: '', stderr: 'spawn node ENOENT', isStarted: false };
    const io = { ...real, run: async (argv, init) => (argv[0] === 'node' ? failed : real.run(argv, init)) };
    const r = await callThen(world, 'mkdir .workkit/scratch', { io });
    assert.ok(!r.deny && !r.error, `neither a deny nor a crash, got: ${r.deny || r.error}`);
    assert.ok(r.notice.startsWith('script-write: the files changed during this Bash call could not be listed (') && r.notice.includes('spawn node ENOENT'), `the line and its cause, got: ${r.notice}`);
  });

  test('a work folder\'s session.md renamed over by a later call: no new-entry note, and the session-guard reminder', async () => {
    const world = mkWorld();
    const sessionFile = '.workkit/state/harness/session.md';
    const session = path.join(world.repo, sessionFile);
    const folder = path.dirname(session);
    const state = path.dirname(folder);
    const seededText = fs.readFileSync(path.join(__dirname, '..', '..', 'workflow', 'templates', 'session.md'), 'utf8');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(session, seededText);
    const before = new Date(Date.now() - 60000);
    for (const at of [session, folder, state]) fs.utimesSync(at, before, before);
    const next = seededText.replace('## Active\n', '## Active\n- #4: the session file stays in its work folder\n');
    assert.notStrictEqual(next, seededText, 'the bullet lands under ## Active');
    // A rename inside the work folder moves the folder's modified time, which an in-place write never does.
    const r = await callThen({ ...world, env: { ...world.env, WORKKIT_CASE_NEXT: next } },
      `printf '%s' "$WORKKIT_CASE_NEXT" > ${sessionFile}.next && mv ${sessionFile}.next ${sessionFile}`);
    assert.strictEqual(fs.readFileSync(session, 'utf8'), next, 'the call rewrote the session file');
    assert.ok(fs.statSync(folder).mtimeMs > before.getTime(), 'and the rename moved the work folder\'s modified time');
    assert.ok(!r.notice.includes('aside/<number>/'), `state/ is no new entry, got: ${r.notice}`);
    assert.ok(r.notice.includes('session-guard: .workkit/state/<work>/session.md holds this piece of work only.'), `the reminder rides the notice, got: ${r.notice}`);
  });
});
