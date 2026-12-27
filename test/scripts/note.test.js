// Tests for workflow/note.js: the capture CLI, run for real against a temp tree with
// HOME pointed into it. The one seam is `gh`: a note outside every project is filed
// as an issue, so PATH is a scratch bin plus the system one, and the machine with
// no gh is built by `basePathWithout` in test/lib/platform.js.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test, WORKKIT_DIR: W, mkTmp, SPAWN_TIMEOUT } = require('../lib/harness');
const {
  IS_WINDOWS, NODE_DIR, shellPath, gitPath, homeEnv, stubToolJs, basePathWithout,
  systemPathWith, joinPath, spawnSync,
} = require('../lib/platform');
const { recordArgvJs, readArgv, isCall, fmtCalls } = require('../lib/argv-log');
const { OPT_IN_SHAPES } = require('../lib/git-repo');
const { mkKit } = require('./workkit-cli/helpers');
const { OFFLINE, NO_LABEL } = require('../lib/gh-stub-answers');
const { sectionsOf, CAPTURED_REST } = require('../tower/spec-bodies');
const { misses } = require('../../tower/app/targets/web/src/assets/js/libs/tower/github/issue-format.js');

const WORKFLOW_DIR = path.join(__dirname, '..', '..', 'workflow');
const SCRIPT = path.join(WORKFLOW_DIR, 'note.js');
const TEMPLATE = fs.readFileSync(path.join(WORKFLOW_DIR, 'templates', 'capture.md'), 'utf8');

// The machine's settings file: the site options, no `enabled` key. It is not a
// repo opt-in anywhere it turns up, and the walk up meets it wherever a
// directory sits under a user profile.
const MACHINE_SETTINGS = `${JSON.stringify({ site: { repo: 'owner/workkit', publish: false, url: null } }, null, 2)}\n`;

const cleanup = (dir) => fs.rmSync(dir, { recursive: true, force: true });

// A temp tree: a participating repo, a nested subdir, an outside dir, and the home
// whose tower clone is a real git repo (the home's ready check asks, not a bare `.git`).
// `tower`: false never ran setup, 'foreign' is someone else's repo at that path.
// `gh`: true files, 'labels' refuses --label (NO_LABEL), 'down' refuses all (OFFLINE), false has no gh.
const makeTree = ({ settings = OPT_IN_SHAPES.current, tower = true, gh = true } = {}) => {
  const dir = mkTmp('wk-');
  const repo = path.join(dir, 'repo');
  const towerDir = path.join(dir, 'home', W, 'tower');
  const bin = path.join(dir, 'bin');
  const ghLog = path.join(dir, 'gh-argv.log');
  fs.mkdirSync(path.join(repo, 'sub', 'deep'), { recursive: true });
  // A real git repo, because the settings file is a repo's opt-in and only
  // counts where a repo is.
  spawnSync('git', ['init', '-q', '-b', 'main', repo], { encoding: 'utf8' });
  fs.mkdirSync(path.join(dir, 'outside'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'home'), { recursive: true });
  fs.mkdirSync(bin, { recursive: true });
  if (settings !== null) {
    fs.mkdirSync(path.join(repo, W), { recursive: true });
    fs.writeFileSync(path.join(repo, W, 'settings.json'), settings);
  }
  fs.mkdirSync(path.join(dir, 'home', W), { recursive: true });
  fs.writeFileSync(path.join(dir, 'home', W, 'settings.json'), MACHINE_SETTINGS);
  if (tower) {
    const origin = tower === 'foreign'
      ? 'https://github.com/someone/else.git'
      : 'https://github.com/owner/workkit.git';
    fs.mkdirSync(towerDir, { recursive: true });
    spawnSync('git', ['init', '-q', '-b', 'main', towerDir], { encoding: 'utf8' });
    spawnSync('git', ['-C', towerDir, 'remote', 'add', 'origin', origin], { encoding: 'utf8' });
  }
  if (gh) {
    // Every call is recorded with its argument boundaries intact (test/lib/argv-log.js).
    const refuse = gh === 'down'
      ? 'true'
      : (gh === 'labels' ? "process.argv.slice(2).join(' ').includes('--label')" : 'false');
    stubToolJs(bin, 'gh', [
      recordArgvJs(JSON.stringify(ghLog)),
      `if (${refuse}) {`,
      `  process.stderr.write(${JSON.stringify(`${gh === 'labels' ? NO_LABEL : OFFLINE}\n`)});`,
      '  process.exitCode = 1;',
      "} else process.stdout.write('https://github.com/owner/workkit/issues/7\\n');",
    ].join('\n'));
  }
  return {
    dir,
    repo,
    deep: path.join(repo, 'sub', 'deep'),
    outside: path.join(dir, 'outside'),
    home: path.join(dir, 'home'),
    tower: towerDir,
    bin,
    repoCapture: path.join(repo, W, 'capture.md'),
    ghCalls: () => readArgv(ghLog),
  };
};

const spawnOpts = (cwd, { home, bin }, extraEnv = {}) => ({
  cwd,
  env: homeEnv(home, {
    WORKKIT_USER_DIR: '',
    PATH: systemPathWith(bin),
    ...extraEnv,
  }),
  encoding: 'utf8',
  timeout: SPAWN_TIMEOUT,
});

// `node workflow/note.js <args>`, started by the node running this suite.
const runScript = (cwd, args, t, extraEnv = {}) => {
  const res = spawnSync(process.execPath, [SCRIPT, ...args], spawnOpts(cwd, t, extraEnv));
  return { code: res.status, out: res.stdout || '', err: res.stderr || '' };
};

const read = (file) => fs.readFileSync(file, 'utf8');

describe('note.js: which capture file a note lands in', () => {
  test('a note from inside a participating repo lands in the repo capture file', async () => {
    const t = makeTree();
    const { code, out } = runScript(t.repo, ['a repo thought'], t);
    assert.strictEqual(code, 0, 'exit 0');
    assert.ok(out.includes(gitPath(t.repoCapture)), `names where it filed, got: ${out}`);
    assert.ok(read(t.repoCapture).endsWith('- a repo thought\n'), 'the bullet is there');
    assert.strictEqual(t.ghCalls().length, 0, 'and nothing was filed on the home repo');
    cleanup(t.dir);
  });

  test('under WORKKIT_GH_TIMEOUT=abc: the refusal line alone on stderr, no stack, exit 1, nothing noted', async () => {
    const t = makeTree();
    const { code, out, err } = runScript(t.repo, ['a lost thought'], t, { WORKKIT_GH_TIMEOUT: 'abc' });
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(out, '', 'nothing on stdout');
    assert.match(err, /^.*WORKKIT_GH_TIMEOUT must be a positive whole number of milliseconds, got abc\n$/, 'the one line');
    assert.strictEqual(fs.existsSync(t.repoCapture) && read(t.repoCapture).includes('a lost thought'), false, 'nothing noted');
    cleanup(t.dir);
  });

  test('the walk up from a subdirectory finds the repo root', async () => {
    const t = makeTree();
    assert.strictEqual(runScript(t.deep, ['from the depths'], t).code, 0, 'exit 0');
    assert.ok(read(t.repoCapture).includes('- from the depths\n'), 'filed at the root, not beside the cwd');
    assert.ok(!fs.existsSync(path.join(t.deep, W)), 'nothing created in the subdirectory');
    cleanup(t.dir);
  });

  test('case 22: a non-participating cwd files the note as an issue on the home repo, under ## Problem, passing at filing and not at specced', async () => {
    // A capture that belongs to no project goes straight to the home repo:
    // the owner ran the command, so it is his yes.
    const t = makeTree();
    const { code, out } = runScript(t.outside, ['a stray thought'], t);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    assert.ok(out.includes('✓ noted → https://github.com/owner/workkit/issues/7'), `it names the issue, got: ${out}`);

    const calls = t.ghCalls();
    assert.strictEqual(calls.length, 1, `one gh call: ${fmtCalls(calls)}`);
    const argv = calls[0];
    assert.ok(isCall(argv, 'issue', 'create'), `it creates an issue: ${fmtCalls(calls)}`);
    assert.strictEqual(argv[argv.indexOf('--repo') + 1], 'owner/workkit', 'on the home repo');
    const issue = { title: argv[argv.indexOf('--title') + 1], body: argv[argv.indexOf('--body') + 1] };
    assert.strictEqual(issue.title, 'note: a stray thought', 'the note is the title');
    assert.strictEqual(argv[argv.indexOf('--label') + 1], 'status:inbox,type:idea', 'labelled for triage');
    assert.deepStrictEqual(sectionsOf(issue.body), { '## Problem': 'a stray thought', ...CAPTURED_REST });
    assert.deepStrictEqual(misses(issue, 'inbox'), [], 'it passes at filing');
    assert.notDeepStrictEqual(misses(issue, 'specced'), [], 'and not at specced');

    assert.ok(!fs.existsSync(path.join(t.tower, W)), 'and nothing at all is written into the clone');
    assert.ok(!fs.existsSync(t.repoCapture), 'the repo capture file stayed out of it');
    cleanup(t.dir);
  });

  test('a cwd under $HOME still files the issue: the machine settings are not a repo opt-in', async () => {
    // The walk up passes through $HOME, where `.workkit/settings.json` is the
    // machine settings file (roster, site options, home slug), never a repo's yes.
    const t = makeTree();
    const scratch = path.join(t.home, 'Documents', 'scratch');
    fs.mkdirSync(scratch, { recursive: true });
    const { code, out } = runScript(scratch, ['a thought from under home'], t);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    assert.ok(out.includes('✓ noted → https://github.com/owner/workkit/issues/7'), `filed as an issue, got: ${out}`);
    assert.strictEqual(t.ghCalls().length, 1, 'one gh call');
    assert.ok(!fs.existsSync(path.join(t.home, W, 'capture.md')), 'and no user-level capture file appeared');
    cleanup(t.dir);
  });

  test('case T5: a note longer than a title is truncated, and the body keeps it whole', async () => {
    const t = makeTree();
    const long = `the tower poller keeps ${'x'.repeat(90)} losing its place`;
    assert.strictEqual(runScript(t.outside, [long], t).code, 0, 'exit 0');
    const argv = t.ghCalls()[0];
    const title = argv[argv.indexOf('--title') + 1];
    assert.ok(title.startsWith('note: the tower poller keeps x'), `the note is still the title: ${title}`);
    assert.strictEqual(title.length, 72, `the title is one line: ${title}`);
    assert.ok(title.endsWith('…'), 'and says it was cut');
    assert.ok(argv[argv.indexOf('--body') + 1].includes(long), 'while the body carries the whole thought');
    cleanup(t.dir);
  });

  test('under a byte locale the truncated title is still valid UTF-8', async () => {
    // A cut that counted bytes under LC_ALL=C could land inside a multibyte
    // character and hand gh a title no API accepts.
    const t = makeTree();
    const long = `${'a'.repeat(64)}→ the rest of the thought`;
    assert.strictEqual(runScript(t.outside, [long], t, { LC_ALL: 'C' }).code, 0, 'exit 0');

    // Read the log as bytes: a string read would have replaced whatever
    // invalid sequence the cut left behind before the assertion could see it.
    const raw = fs.readFileSync(path.join(t.dir, 'gh-argv.log'));
    new TextDecoder('utf-8', { fatal: true }).decode(raw);

    const argv = t.ghCalls()[0];
    const title = argv[argv.indexOf('--title') + 1];
    assert.ok(title.startsWith(`note: ${'a'.repeat(64)}`), `the note is still the title: ${title}`);
    assert.ok(title.endsWith('…'), 'and still says it was cut');
    assert.ok(argv[argv.indexOf('--body') + 1].includes(long), 'while the body carries the whole thought');
    cleanup(t.dir);
  });

  test('a note whose own bytes are invalid UTF-8 is filed with the title repaired', async () => {
    // Nothing is truncated here: the note arrives ending in a severed multibyte
    // sequence, which must be dropped once, never doubled and never left invalid.
    // Node reads `a short note\xe2\x80` in process.argv as the note ending in one U+FFFD, handed here as such.
    const t = makeTree();
    const { code, out } = runScript(t.outside, ['a short note�'], t);
    assert.strictEqual(code, 0, `exit 0: ${out}`);

    const argv = t.ghCalls()[0];
    assert.strictEqual(argv[argv.indexOf('--title') + 1], 'note: a short note', 'the title is the note with the severed bytes dropped, once');
    cleanup(t.dir);
  });

  test('a home repo without the labels yet takes the issue unlabelled', async () => {
    const t = makeTree({ gh: 'labels' });
    const { code, out, err } = runScript(t.outside, ['a fresh home'], t);
    assert.strictEqual(code, 0, `exit 0, the thought is filed either way: ${err}`);
    assert.ok(out.includes('✓ noted → https://github.com/owner/workkit/issues/7'), `it still names the issue, got: ${out}`);
    assert.match(err, /labels could not be applied/, `and says so once, got: ${err}`);

    const calls = t.ghCalls();
    assert.strictEqual(calls.length, 2, 'one labelled attempt, then one without');
    assert.ok(calls[0].includes('--label'), 'the first try asks for them');
    assert.ok(!calls[1].includes('--label'), 'the retry does not');
    cleanup(t.dir);
  });

  test('a gh that cannot file the issue prints the note back and exits 1', async () => {
    // Offline, unauthenticated, a repo that is gone: there is no file buffer
    // anywhere, so the only safe place for the thought is the terminal.
    const t = makeTree({ gh: 'down' });
    const { code, err } = runScript(t.outside, ['not lost, at least'], t);
    assert.strictEqual(code, 1, 'the caller learns the thought was not filed');
    assert.match(err, /not lost, at least/, `and gets it back, got: ${err}`);
    assert.match(err, /owner\/workkit/, 'with the repo it could not reach');
    assert.strictEqual(t.ghCalls().length, 2, 'after the unlabelled retry');
    cleanup(t.dir);
  });

  test("the labels line names gh's own reason for refusing them", async () => {
    const t = makeTree({ gh: 'labels' });
    const { err } = runScript(t.outside, ['a fresh home'], t);
    const line = `the status:inbox and type:idea labels could not be applied on owner/workkit: ${NO_LABEL}; the issue is filed without them`;
    assert.ok(err.includes(line), `the labels line, got: ${err}`);
    cleanup(t.dir);
  });

  test("a note gh could not file names gh's own reason before the note", async () => {
    const t = makeTree({ gh: 'down' });
    const { err } = runScript(t.outside, ['not lost, at least'], t);
    const line = `\`gh issue create\` on owner/workkit did not finish (${OFFLINE}), so the note was not filed: not lost, at least`;
    assert.ok(err.includes(line), `the refusal line, got: ${err}`);
    cleanup(t.dir);
  });

  test('no gh on the machine refuses the note rather than losing it', async () => {
    const t = makeTree({ gh: false });
    const { code, err } = runScript(t.outside, ['no tooling here'], t,
      { PATH: joinPath(t.bin, basePathWithout(t.dir, 'gh')) });
    assert.strictEqual(code, 1, 'exit 1');
    assert.match(err, /gh is not on this machine/, `it names what is missing, got: ${err}`);
    assert.match(err, /no tooling here/, 'and hands the thought back');
    cleanup(t.dir);
  });

  test('a repo whose settings say enabled:false is not a participating repo', async () => {
    // The deliberate no. The note still has somewhere to go: the home repo.
    const t = makeTree({ settings: '{ "enabled": false }\n' });
    assert.strictEqual(runScript(t.deep, ['declined repo'], t).code, 0, 'exit 0');
    assert.ok(t.ghCalls()[0].includes('note: declined repo'), 'filed on the home repo');
    assert.ok(!fs.existsSync(t.repoCapture), 'and never into the repo that said no');
    cleanup(t.dir);
  });

  test('case 33: a repo whose settings file does not parse: exit 1 naming the file and the fault, nothing noted there and nothing filed on the home repo', async () => {
    const t = makeTree({ settings: '{ "enabled": true, }\n' });
    const { code, out, err } = runScript(t.deep, ['a broken repo thought'], t);
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.match(err, /settings\.json is not valid JSON: .+, so .+; fix it or remove it$/m, `the refusal of the other verbs, got: ${err}`);
    assert.strictEqual(out, '', 'nothing said to be noted');
    assert.ok(!fs.existsSync(t.repoCapture), 'no capture file in the repo');
    assert.deepStrictEqual(t.ghCalls(), [], 'and no issue on the home repo');
    cleanup(t.dir);
  });

  test('with no tower repo yet, the note is refused rather than written nowhere', async () => {
    const t = makeTree({ tower: false });
    const { code, err } = runScript(t.outside, ['nowhere to go'], t);
    assert.strictEqual(code, 1, 'the caller learns the thought was not filed');
    assert.match(err, /workkit setup/, `and which command makes a home, got: ${err}`);
    assert.ok(!fs.existsSync(path.join(t.home, W, 'capture.md')), 'nothing is created at the user level');
    cleanup(t.dir);
  });

  test('a foreign repo sitting at the clone’s path is refused, not written into', async () => {
    // The engine never adopts what it finds at ~/.workkit/tower. A `.git`
    // directory is not the test: being the home repo's clone is.
    const t = makeTree({ tower: 'foreign' });
    const { code, err } = runScript(t.outside, ['not yours'], t);
    assert.strictEqual(code, 1, 'the caller learns the thought was not filed');
    assert.match(err, /not the home repo/, `it says whose folder that is not, got: ${err}`);
    assert.strictEqual(t.ghCalls().length, 0, 'and nothing was filed against somebody else’s repo');
    cleanup(t.dir);
  });

  test('a settings file with no enabled key is not a participating repo', async () => {
    // Only "enabled": true is the repo's yes; the note goes to the home repo.
    const t = makeTree({ settings: '{}\n' });
    assert.strictEqual(runScript(t.deep, ['unanswered repo'], t).code, 0, 'exit 0');
    assert.ok(t.ghCalls()[0].includes('note: unanswered repo'), 'filed on the home repo');
    assert.ok(!fs.existsSync(t.repoCapture), 'and never into the repo that gave no answer');
    cleanup(t.dir);
  });
});

describe('note.js: what it writes', () => {
  test('a missing capture file is created from the engine template', async () => {
    const t = makeTree();
    runScript(t.repo, ['first ever'], t);
    const body = read(t.repoCapture);
    assert.ok(body.startsWith(TEMPLATE), 'the header is the template, byte for byte');
    assert.ok(body.endsWith('- first ever\n'), 'with the bullet appended after it');
    cleanup(t.dir);
  });

  test('existing content is preserved and the note appends', async () => {
    const t = makeTree();
    fs.mkdirSync(path.join(t.repo, W), { recursive: true });
    fs.writeFileSync(t.repoCapture, '# capture\n\n- an older note\n');
    runScript(t.repo, ['a newer note'], t);
    assert.strictEqual(read(t.repoCapture), '# capture\n\n- an older note\n- a newer note\n', 'appended, nothing lost');
    cleanup(t.dir);
  });

  test('a file with no trailing newline gets one before the bullet', async () => {
    const t = makeTree();
    fs.mkdirSync(path.join(t.repo, W), { recursive: true });
    fs.writeFileSync(t.repoCapture, '- an unterminated note');
    runScript(t.repo, ['the next one'], t);
    assert.strictEqual(read(t.repoCapture), '- an unterminated note\n- the next one\n', 'the entries stay separate lines');
    cleanup(t.dir);
  });

  test('a kit with no capture template refuses the note with the template line, exit 1, and writes nothing', async () => {
    const t = makeTree();
    const { kit } = mkKit('checkout/workkit');
    fs.rmSync(path.join(kit, 'workflow', 'templates', 'capture.md'));
    const res = spawnSync(process.execPath, [path.join(kit, 'workflow', 'note.js'), 'no template'], spawnOpts(t.repo, t));
    assert.strictEqual(res.status, 1, `exit 1, got: ${res.stderr}`);
    const line = `✖ template missing at ${gitPath(path.join(kit, 'workflow', 'templates'))}/capture.md; reinstall the workflow core`;
    assert.ok((res.stderr || '').split(/\r?\n/).includes(line), `the template line, got: ${res.stderr}`);
    assert.ok(!fs.existsSync(t.repoCapture), 'no capture file created');
    cleanup(t.dir); cleanup(kit);
  });

  test('multiple arguments join with spaces', async () => {
    // The unquoted call: the shell split it, and the program reassembles it.
    const t = makeTree();
    runScript(t.repo, ['fix', 'the', 'tower', 'poller'], t);
    assert.ok(read(t.repoCapture).endsWith('- fix the tower poller\n'), 'one bullet, one sentence');
    cleanup(t.dir);
  });
});

describe('note.js: usage', () => {
  test('an empty note exits 1 with usage on stderr, nothing on stdout, and writes nothing', async () => {
    const t = makeTree();
    const { code, out, err } = runScript(t.repo, [], t);
    assert.strictEqual(code, 1, 'exit 1');
    assert.ok(err.includes('usage: workkit note <text...>'), `usage on stderr, got: ${err}`);
    assert.strictEqual(out, '', 'and nothing on stdout');
    assert.ok(!fs.existsSync(t.repoCapture), 'no capture file created');
    cleanup(t.dir);
  });

  test('a whitespace-only note is an empty note', async () => {
    const t = makeTree();
    const { code, err } = runScript(t.repo, ['   '], t);
    assert.strictEqual(code, 1, 'exit 1');
    assert.ok(err.includes('usage: workkit note <text...>'), `usage on stderr, got: ${err}`);
    assert.ok(!fs.existsSync(t.repoCapture), 'no capture file created');
    cleanup(t.dir);
  });
});

describe('note.js: a HOME no cygpath can read', () => {
  // homeEnv already hands HOME in the shell's spelling. PATH is node's folder
  // alone: Git's usr/bin, where cygpath lives, is left off.
  test('a HOME in the shell\'s spelling with no cygpath on PATH: the one line naming HOME and the fix, exit 1, no stack', {
    skip: !IS_WINDOWS && 'off Windows a home is never handed to cygpath',
  }, () => {
    const t = makeTree();
    const home = shellPath(t.home);
    const { code, out, err } = runScript(t.repo, ['a thought'], t, { PATH: NODE_DIR });
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.strictEqual(out, '', 'nothing on stdout');
    assert.strictEqual(err, `workkit: cannot read HOME (${home}): cygpath could not convert it (ENOENT); start the command from Git Bash, or set HOME to a drive path (C:/Users/name)\n`, 'the one line');
    assert.doesNotMatch(err, /^ {4}at /m, `no stack line, got: ${err}`);
    cleanup(t.dir);
  });
});
