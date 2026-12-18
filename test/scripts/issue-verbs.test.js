// Tests for the `workkit issue` verbs (workflow/issue/comment.js, create.js,
// edit.js, close.js, transfer.js, ask.js), each run whole through workflow/workkit.js from a scratch
// repo, a recording `gh` stand-in first on PATH: the one gh call each verb makes
// from its fixed arguments, its body or closing comment carried from stdin byte
// for byte, its own lines, every refusal made before any gh call, and the ask's
// line in the session's repos pass, which makes no gh call; and a create refused while its chat holds no work folder.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, seeded, run, start,
} = require('../lib/harness');
const {
  NODE_DIR, SYSTEM_PATH, joinPath, gitPath, nodeHomeEnv, nodeTempEnv, stubToolJs,
} = require('../lib/platform');
const { atTerminal, NO_TERMINAL } = require('../lib/terminal');
const { recordArgvJs, readArgv, fmtCalls } = require('../lib/argv-log');
const { mkOriginRepo } = require('../lib/git-repo');
const { feedSlowly } = require('../lib/slow-pipe');
const { holdWork } = require('../lib/held-work');
const { refusalMiss } = require('../lib/mod-fixtures.mjs');

const CLI = path.join(__dirname, '..', '..', 'workflow', 'workkit.js');

// A body with several lines, quotes, backticks and a `$` a shell would expand.
const BODY = 'First line, with "double" and \'single\' quotes.\nA `backtick` span, $HOME and $(echo hi).\n\nThe last line.\n';
const OUT_OF_REACH = 'not in reach: not this repo, an opted-in repo on this machine\'s workkit roster, or the home repo';

// Each verb's usage line and its undone words.
const USAGE = {
  comment: 'usage: workkit issue comment <owner/name> <N>, the body on stdin',
  create: 'usage: workkit issue create <owner/name> --title <title> [--label <labels>], the body on stdin',
  edit: 'usage: workkit issue edit <owner/name> <N>... [--add-label <labels>] [--remove-label <labels>] [--body], the body on stdin with --body',
  close: 'usage: workkit issue close <owner/name> <N> [--reason "not planned"|duplicate] [--duplicate-of <M>], the closing comment on stdin',
  transfer: 'usage: workkit issue transfer <owner/name> <N> <owner/name>',
  ask: 'usage: workkit issue ask <owner/name> <what you want to do there>',
};
const UNDONE = {
  comment: 'nothing was posted', create: 'no issue was filed', edit: 'no issue was edited', close: 'no issue was closed', transfer: 'no issue was moved',
  ask: 'no ask was recorded',
};
// One well-formed call of each verb on <slug>, past every argument check.
const CALL = {
  comment: (slug) => ['comment', slug, '7'],
  create: (slug) => ['create', slug, '--title', 'A title'],
  edit: (slug) => ['edit', slug, '7', '--add-label', 'status:qa'],
  close: (slug) => ['close', slug, '7'],
  transfer: (slug) => ['transfer', slug, '7', 'acme/web'],
  ask: (slug) => ['ask', slug, 'comment', 'the', 'ruling', 'on', '#7'],
};

// `here` (origin acme/here) the opted-in caller, `app` (origin acme/app) and `web` (acme/web) opted-in roster repos,
// `plain` (acme/plain) with no settings, `off` (acme/off) saying enabled false, `outside` no repo.
const seed = seeded((dir) => {
  for (const [name, slug, settings] of [
    ['here', 'acme/here', { enabled: true }], ['app', 'acme/app', { enabled: true }], ['web', 'acme/web', { enabled: true }],
    ['plain', 'acme/plain', null], ['off', 'acme/off', { enabled: false }],
  ]) {
    const repo = path.join(dir, name);
    fs.mkdirSync(repo, { recursive: true });
    mkOriginRepo(repo, `https://github.com/${slug}.git`);
    if (settings) {
      fs.mkdirSync(path.join(repo, '.workkit'));
      fs.writeFileSync(path.join(repo, '.workkit', 'settings.json'), `${JSON.stringify(settings, null, 2)}\n`);
    }
  }
  fs.mkdirSync(path.join(dir, 'outside'));
  fs.mkdirSync(path.join(dir, 'home', '.workkit'), { recursive: true });
});

/**
 * A copied world whose roster enables `app` and `web` (`roster` a string: the roster
 * file's text), and a `gh` stand-in that records each call's argv and, for
 * `--body-file -`, the stdin it read, then prints `out` and `err` and exits `exit`.
 * `verb(args, { cwd, input })` runs `workkit issue <args>` from a folder of the
 * world (`here` by default), `start(args, { cwd })` with its stdin left open.
 */
const mkWorld = ({
  roster = null, out = '', err = '', exit = 0,
} = {}) => {
  const dir = mkTmp('issue-verbs-');
  seed(dir);
  const roots = Object.fromEntries(['here', 'app', 'web', 'plain', 'off', 'outside'].map((name) => [name, fs.realpathSync(path.join(dir, name))]));
  const machine = path.join(dir, 'home', '.workkit');
  fs.writeFileSync(path.join(machine, '.repos.json'), roster !== null ? roster
    : `${JSON.stringify({ repos: { [gitPath(roots.app)]: 'enabled', [gitPath(roots.web)]: 'enabled' } })}\n`);
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  const argvLog = path.join(dir, 'gh-argv.log');
  const stdinLog = path.join(dir, 'gh-stdin.log');
  stubToolJs(bin, 'gh', [
    "const fs = require('fs');",
    recordArgvJs(JSON.stringify(argvLog)),
    'const args = process.argv.slice(2);',
    "const at = args.indexOf('--body-file');",
    `if (at >= 0 && args[at + 1] === '-') fs.appendFileSync(${JSON.stringify(stdinLog)}, \`\${JSON.stringify(fs.readFileSync(0, 'utf8'))}\\n\`);`,
    `process.stdout.write(${JSON.stringify(out)});`,
    `process.stderr.write(${JSON.stringify(err)});`,
    `process.exitCode = ${exit};`,
  ].join('\n'));
  const env = nodeHomeEnv(path.join(dir, 'home'), {
    PATH: joinPath(bin, NODE_DIR, SYSTEM_PATH),
    WORKKIT_USER_DIR: machine,
    WORKKIT_CLAUDE_HOME: path.join(dir, 'home', '.claude'),
  });
  const verb = (args, { cwd = 'here', input = '', more = {} } = {}) => {
    const res = run(process.execPath, [CLI, 'issue', ...args], { cwd: roots[cwd], env: { ...env, ...more }, input });
    return { code: res.status, out: res.stdout || '', err: res.stderr || '' };
  };
  const startVerb = (args, { cwd = 'here' } = {}) => start(process.execPath, [CLI, 'issue', ...args], { cwd: roots[cwd], env, stdin: 'open' });
  const stdins = () => (fs.existsSync(stdinLog) ? fs.readFileSync(stdinLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  return {
    dir, roots, env, verb, startVerb, calls: () => readArgv(argvLog), stdins,
  };
};

/** A run's own words for an assertion message. */
const said = (res) => `exit ${res.code}, stdout: ${res.out.trim()}, stderr: ${res.err.trim()}`;

/** The last non-empty line of a run's stderr. */
const lastLine = (text) => text.split('\n').filter(Boolean).pop() || '';

/** No gh call was recorded. */
const noCall = (world, what) => assert.strictEqual(world.calls().length, 0, `${what}: gh was never called, got ${fmtCalls(world.calls())}`);

describe('workkit issue: the gh call', () => {
  test('case 7: comment posts the body from stdin byte for byte in one call, gh\'s stdout shows, and #7 is the same call', () => {
    const said7 = 'https://github.com/acme/app/issues/7#issuecomment-1\n';
    for (const number of ['7', '#7']) {
      const world = mkWorld({ out: said7 });
      const res = world.verb(['comment', 'acme/app', number], { input: BODY });
      assert.strictEqual(res.code, 0, `${number}: ${said(res)}`);
      assert.deepStrictEqual(world.calls(), [['issue', 'comment', '7', '--repo', 'acme/app', '--body-file', '-']], `${number}: the one call`);
      assert.deepStrictEqual(world.stdins(), [BODY], `${number}: gh read the body byte for byte`);
      assert.ok(res.out.includes(said7), `${number}: gh's stdout shows, got: ${res.out}`);
      assert.strictEqual(lastLine(res.err), 'issue-comment: commented on acme/app#7', `${number}: the last line`);
    }
  });

  test('case 8: create files one call, the title one argument, then the labels, the body from stdin, and gh\'s URL on stdout', () => {
    const url = 'https://github.com/acme/app/issues/12\n';
    const world = mkWorld({ out: url });
    const res = world.verb(['create', 'acme/app', '--title', 'Fix the thing', '--label', 'status:inbox,type:bug'], { input: BODY });
    assert.strictEqual(res.code, 0, said(res));
    assert.deepStrictEqual(world.calls(), [['issue', 'create', '--repo', 'acme/app', '--title', 'Fix the thing', '--label', 'status:inbox,type:bug', '--body-file', '-']], 'the one call');
    assert.deepStrictEqual(world.stdins(), [BODY], 'gh read the body');
    assert.strictEqual(res.out, url, 'gh\'s URL on stdout');
    assert.strictEqual(lastLine(res.err), 'issue-create: filed on acme/app', 'the last line');
  });

  test('case 9: edit with no --body is one call, its label flags in a fixed order, and ends with its stdin still open', async (t) => {
    const world = mkWorld();
    const started = world.startVerb(['edit', 'acme/app', '7', '8', '--remove-label', 'status:qa', '--add-label', 'status:complete']);
    t.after(() => started.child.stdin.end());
    const ended = await started.done;
    assert.strictEqual(ended.timedOut, false, `the edit ended without its stdin ending, got: ${started.output()}`);
    assert.strictEqual(ended.status, 0, `exit 0, got: ${started.output()}`);
    assert.deepStrictEqual(world.calls(), [['issue', 'edit', '7', '8', '--repo', 'acme/app', '--add-label', 'status:complete', '--remove-label', 'status:qa']], 'the one call');
    assert.strictEqual(lastLine(started.stderr()), 'issue-edit: edited acme/app#7, #8', 'the last line');
  });

  test('case 10: edit --body is one call ending --body-file -, gh reading the body', () => {
    const world = mkWorld();
    const res = world.verb(['edit', 'acme/app', '7', '--body'], { input: BODY });
    assert.strictEqual(res.code, 0, said(res));
    assert.deepStrictEqual(world.calls(), [['issue', 'edit', '7', '--repo', 'acme/app', '--body-file', '-']], 'the one call');
    assert.deepStrictEqual(world.stdins(), [BODY], 'gh read the body');
  });

  test('case 11: close hands the closing comment over as one argument, byte for byte, then --reason not planned when given', () => {
    for (const [reason, tail] of [[['--reason', 'not planned'], ['--reason', 'not planned']], [[], []]]) {
      const world = mkWorld();
      const res = world.verb(['close', 'acme/app', '7', ...reason], { input: BODY });
      assert.strictEqual(res.code, 0, `[${reason}]: ${said(res)}`);
      assert.deepStrictEqual(world.calls(), [['issue', 'close', '7', '--repo', 'acme/app', '--comment', BODY, ...tail]], `[${reason}]: the one call`);
      assert.strictEqual(lastLine(res.err), 'issue-close: closed acme/app#7', `[${reason}]: the last line`);
    }
  });

  test('case 12: close --reason duplicate, --duplicate-of #9 and both with an issue URL end the one call with them as given, #9 passed as 9', () => {
    const url = 'https://github.com/acme/other/issues/3';
    const table = [
      [['--reason', 'duplicate'], ['--reason', 'duplicate']],
      [['--duplicate-of', '#9'], ['--duplicate-of', '9']],
      [['--reason', 'duplicate', '--duplicate-of', url], ['--reason', 'duplicate', '--duplicate-of', url]],
    ];
    for (const [flags, tail] of table) {
      const world = mkWorld();
      const res = world.verb(['close', 'acme/app', '7', ...flags], { input: BODY });
      assert.strictEqual(res.code, 0, `[${flags}]: ${said(res)}`);
      assert.deepStrictEqual(world.calls(), [['issue', 'close', '7', '--repo', 'acme/app', '--comment', BODY, ...tail]], `[${flags}]: the one call`);
    }
  });

  test('case 13: transfer moves the issue in one call without reading stdin, gh\'s URL on stdout, then its moved line', async (t) => {
    const url = 'https://github.com/acme/web/issues/31\n';
    const world = mkWorld({ out: url });
    const started = world.startVerb(['transfer', 'acme/app', '7', 'acme/web']);
    t.after(() => started.child.stdin.end());
    const ended = await started.done;
    assert.strictEqual(ended.timedOut, false, `the transfer ended without its stdin ending, got: ${started.output()}`);
    assert.strictEqual(ended.status, 0, `exit 0, got: ${started.output()}`);
    assert.deepStrictEqual(world.calls(), [['issue', 'transfer', '7', 'acme/web', '--repo', 'acme/app']], 'the one call');
    assert.strictEqual(started.stdout(), url, 'gh\'s URL on stdout');
    assert.strictEqual(lastLine(started.stderr()), 'issue-transfer: moved acme/app#7 to acme/web', 'the last line');
  });

  test('a value after a known value flag is taken whatever it starts with, one argument, after the verb\'s own --repo', () => {
    const world = mkWorld();
    const filed = world.verb(['create', 'acme/app', '--title', '-1 regression', '--label', '-R'], { input: BODY });
    assert.strictEqual(filed.code, 0, `create: ${said(filed)}`);
    const edited = world.verb(['edit', 'acme/app', '7', '--add-label', '--repo'], { input: BODY });
    assert.strictEqual(edited.code, 0, `edit: ${said(edited)}`);
    assert.deepStrictEqual(world.calls(), [
      ['issue', 'create', '--repo', 'acme/app', '--title', '-1 regression', '--label', '-R', '--body-file', '-'],
      ['issue', 'edit', '7', '--repo', 'acme/app', '--add-label', '--repo'],
    ], 'each value its own argument, the target\'s --repo first');
  });

  test('a body that reaches the pipe slowly: the verb waits for all of it, gh reads it whole, and no stack shows', async (t) => {
    const head = 'A line of the body.\n'.repeat(16384);
    const tail = 'The last line.\n';
    const world = mkWorld();
    const started = world.startVerb(['comment', 'acme/app', '7']);
    t.after(() => started.end('SIGKILL'));
    await feedSlowly(t, started, { head, tail, what: 'body' });
    assert.deepStrictEqual(world.stdins(), [`${head}${tail}`], 'gh read the body whole');
  });

  test('the body reaches gh through a scratch file, gone once the call ends', () => {
    const world = mkWorld();
    const temp = mkTmp('issue-verbs-temp-');
    const seen = path.join(temp, 'seen');
    stubToolJs(path.join(world.dir, 'bin'), 'gh', [
      "const fs = require('fs');",
      `fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ file: fs.fstatSync(0).isFile(), body: fs.readFileSync(0, 'utf8'), left: fs.readdirSync(${JSON.stringify(temp)}) }));`,
    ].join('\n'));
    const res = world.verb(['comment', 'acme/app', '7'], { input: BODY, more: nodeTempEnv(temp) });
    assert.strictEqual(res.code, 0, said(res));
    const got = JSON.parse(fs.readFileSync(seen, 'utf8'));
    assert.deepStrictEqual({ file: got.file, body: got.body }, { file: true, body: BODY }, 'gh read the body from a file on its stdin');
    assert.strictEqual(got.left.filter((name) => name.startsWith('workkit-stdin.')).length, 1, `the scratch folder is there while gh runs, got: ${got.left}`);
    assert.deepStrictEqual(fs.readdirSync(temp).filter((name) => name.startsWith('workkit-stdin.')), [], 'the scratch folder is gone after');
  });

  test('with no temp folder to hold the body, the verb\'s could-not-run line naming the reason, exit 1, no stack, and gh never called', () => {
    const world = mkWorld();
    const res = world.verb(['comment', 'acme/app', '7'], { input: BODY, more: nodeTempEnv(path.join(world.dir, 'missing')) });
    assert.strictEqual(res.code, 1, said(res));
    assert.strictEqual(lastLine(res.err), 'issue-comment: gh issue comment could not be run, no scratch file for its stdin (ENOENT)', `the line, got: ${res.err}`);
    assert.doesNotMatch(res.err, /^\s+at /m, `no stack, got: ${res.err}`);
    noCall(world, 'the comment');
  });

  test('case 18: gh failing shows its own line, then the verb\'s, exit 1', () => {
    const graphql = 'GraphQL: Could not resolve to an issue';
    const world = mkWorld({ err: `${graphql}\n`, exit: 1 });
    const res = world.verb(['comment', 'acme/app', '7'], { input: BODY });
    assert.strictEqual(res.code, 1, said(res));
    const ours = 'issue-comment: gh issue comment exited 1';
    assert.ok(res.err.includes(graphql), `gh's line shows, got: ${res.err}`);
    assert.ok(res.err.includes(ours), `then the verb's, got: ${res.err}`);
    assert.ok(res.err.indexOf(graphql) < res.err.indexOf(ours), `gh's line first, got: ${res.err}`);
  });
});

describe('workkit issue: the refusals, each before any gh call', () => {
  test('case 14: each verb but ask on a repo out of reach, and a transfer to one, is its out-of-reach line, exit 1', () => {
    const world = mkWorld();
    const runs = [...Object.entries(CALL).filter(([name]) => name !== 'ask').map(([name, call]) => [name, call('other/repo')]), ['transfer', ['transfer', 'acme/app', '7', 'other/repo']]];
    for (const [name, args] of runs) {
      const res = world.verb(args, { input: BODY });
      assert.strictEqual(res.code, 1, `[${args.join(' ')}]: ${said(res)}`);
      assert.ok(res.err.includes(`issue-${name}: other/repo is ${OUT_OF_REACH}, so ${UNDONE[name]}`), `[${args.join(' ')}]: the out-of-reach line, got: ${res.err}`);
    }
    noCall(world, 'every verb');
  });

  test('case 15: from outside any repo, and from a repo with no settings or saying enabled false, each verb refuses, exit 1', () => {
    const world = mkWorld();
    for (const [name, call] of Object.entries(CALL)) {
      const outside = world.verb(call('acme/app'), { cwd: 'outside', input: BODY });
      assert.strictEqual(outside.code, 1, `${name} outside: ${said(outside)}`);
      const line = outside.err.split('\n').find((l) => l.endsWith(` is not inside a git repo, so ${UNDONE[name]}`));
      assert.ok(line && line.startsWith(`issue-${name}: `), `${name} outside: the not-a-repo line, got: ${outside.err}`);
      for (const cwd of ['plain', 'off']) {
        const res = world.verb(call('acme/app'), { cwd, input: BODY });
        assert.strictEqual(res.code, 1, `${name} from ${cwd}: ${said(res)}`);
        const refusal = res.err.split('\n').find((l) => l.endsWith(` is not a participating repo, so ${UNDONE[name]}; \`workkit enable\` joins it`));
        assert.ok(refusal && refusal.startsWith(`issue-${name}: `), `${name} from ${cwd}: the not-participating line, got: ${res.err}`);
      }
    }
    noCall(world, 'every verb');
  });

  test('case 16: an argument a verb does not take, a missing one or a malformed one is its usage line, exit 2', () => {
    const world = mkWorld();
    const misuses = [
      ...Object.keys(CALL).flatMap((name) => [[name, [...CALL[name]('acme/app'), '--repo', 'x/y']], [name, [...CALL[name]('acme/app'), '-R', 'x/y']]]),
      ['edit', ['edit', 'acme/app', '7', '--add-label', 'a', '--assignee', 'me']],
      ['create', ['create', 'acme/app', '--title', 'a', '--title', 'b']],
      ['create', ['create', 'acme/app', '--title', 'a', '--label']],
      ['comment', ['comment', 'acme', '7']],
      ['comment', ['comment', 'acme/app', 'x']],
      ['comment', ['comment', 'acme/app', 'https://github.com/other/x/issues/1']],
      ['comment', ['comment', 'acme/app']],
      ['create', ['create', 'acme/app']],
      ['edit', ['edit', 'acme/app', '7']],
      ['close', ['close', 'acme/app', '7', '--reason', 'completed']],
      ['close', ['close', 'acme/app', '7', '--reason', 'not planned', '--duplicate-of', '9']],
      ['close', ['close', 'acme/app', '7', '--duplicate-of', 'x']],
      ['close', ['close', 'acme/app', '7', '8']],
      ['transfer', ['transfer', 'acme/app', '7']],
      ['transfer', ['transfer', 'acme/app', '7', 'acme']],
      ['transfer', ['transfer', 'acme/app', '7', '8', 'acme/web']],
      ['ask', ['ask', 'acme/app']],
      ['ask', ['ask', 'acme', 'comment']],
    ];
    for (const [name, args] of misuses) {
      const res = world.verb(args, { input: BODY });
      assert.strictEqual(res.code, 2, `[${args.join(' ')}]: ${said(res)}`);
      assert.ok(res.err.includes(USAGE[name]), `[${args.join(' ')}]: the usage line, got: ${res.err}`);
    }
    noCall(world, 'every misuse');
  });

  test('an empty or blank body or closing comment on stdin that is no terminal is the stdin line, exit 2', () => {
    const world = mkWorld();
    const readers = [
      ['close', ['close', 'acme/app', '7'], 'the closing comment'],
      ['close', ['close', 'acme/app', '7', '--reason', 'not planned'], 'the closing comment'],
      ['comment', ['comment', 'acme/app', '7'], 'the body'],
      ['create', ['create', 'acme/app', '--title', 'A title'], 'the body'],
      ['edit', ['edit', 'acme/app', '7', '--body'], 'the body'],
    ];
    for (const [name, args, what] of readers) {
      for (const input of ['', ' \n\t\n']) {
        const res = world.verb(args, { input });
        assert.strictEqual(res.code, 2, `[${args.join(' ')}] given ${JSON.stringify(input)}: ${said(res)}`);
        assert.ok(res.err.includes(`issue-${name}: ${what} goes on stdin, as a quoted here-doc; ${UNDONE[name]}`), `[${args.join(' ')}]: the stdin line, got: ${res.err}`);
      }
    }
    noCall(world, 'every empty stdin');
  });

  test('case 17: a roster that does not parse refuses a target that is neither the caller\'s nor the home repo, exit 1', () => {
    const world = mkWorld({ roster: '{ "repos": ' });
    const res = world.verb(['comment', 'acme/app', '7'], { input: BODY });
    assert.strictEqual(res.code, 1, said(res));
    assert.ok(res.err.includes('issue-comment: the roster does not parse, so nothing was posted'), `the roster line, got: ${res.err}`);
    noCall(world, 'the comment');
  });

  test('case 19: comment at a terminal with no stdin of its own is the stdin line, exit 2', { skip: NO_TERMINAL }, () => {
    const world = mkWorld();
    const res = atTerminal(CLI, ['issue', 'comment', 'acme/app', '7'], { cwd: world.roots.here, env: world.env });
    assert.strictEqual(res.status, 2, `exit 2, the terminal showed: ${res.stdout}`);
    assert.ok(res.stdout.includes('issue-comment: the body goes on stdin, as a quoted here-doc; nothing was posted'), `the stdin line, got: ${res.stdout}`);
    noCall(world, 'the comment at a terminal');
  });
});

describe('workkit issue ask: the agent\'s ask for the owner\'s permission', () => {
  const SESSION = { CLAUDE_CODE_SESSION_ID: 'sess-a.1' };
  /** The session's repos pass in the world, null when absent. */
  const reposPass = (world) => {
    const file = path.join(world.roots.here, '..', 'home', '.workkit', 'markers', 'claude-repos-pass', 'sess_a_1');
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  };

  test('ask records its line in the session\'s repos pass, says to ask the owner in chat, reads no stdin and calls no gh, exit 0', () => {
    const world = mkWorld();
    const res = world.verb(['ask', 'acme/app', 'file', 'the', 'ruling', 'as', 'an', 'issue'], { more: SESSION });
    assert.strictEqual(res.code, 0, said(res));
    assert.strictEqual(reposPass(world), 'ask acme/app file the ruling as an issue', 'the ask line');
    assert.strictEqual(lastLine(res.err), 'issue-ask: asked to make a new issue or pull request on acme/app: file the ruling as an issue. Now ask the owner in chat; one ask opens one new issue or pull request, and this one waits until he answers it', 'the last line');
    noCall(world, 'the ask');
  });

  test('ask on a repo out of reach is recorded as one on a roster repo is, with a roster that does not parse too, exit 0', () => {
    for (const roster of [null, '{ "repos": ']) {
      const world = mkWorld({ roster });
      const res = world.verb(['ask', 'other/repo', 'open', 'a', 'pull', 'request'], { more: SESSION });
      assert.strictEqual(res.code, 0, `roster ${roster}: ${said(res)}`);
      assert.strictEqual(reposPass(world), 'ask other/repo open a pull request', `roster ${roster}: the ask line`);
      assert.ok(lastLine(res.err).startsWith('issue-ask: asked to make a new issue or pull request on other/repo: open a pull request.'), `roster ${roster}: the last line, got: ${res.err}`);
      noCall(world, 'the ask');
    }
  });

  test('a second ask keeps the first, a second ask on one repo beside its first, so two new issues there take two asks', () => {
    const world = mkWorld();
    world.verb(['ask', 'acme/app', 'file', 'the', 'first'], { more: SESSION });
    world.verb(['ask', 'acme/web', 'move', '#7'], { more: SESSION });
    world.verb(['ask', 'ACME/App', 'file', 'the', 'second'], { more: SESSION });
    assert.strictEqual(reposPass(world), 'ask acme/app file the first\nask acme/web move #7\nask ACME/App file the second', 'the three asks');
    noCall(world, 'the asks');
  });

  test('the same ask again: the pass holds it once', () => {
    const world = mkWorld();
    for (let i = 0; i < 2; i += 1) assert.strictEqual(world.verb(['ask', 'acme/app', 'file', 'the', 'first'], { more: SESSION }).code, 0, `ask ${i + 1}`);
    assert.strictEqual(reposPass(world), 'ask acme/app file the first', 'the one ask');
  });

  test('ask with no session id records nothing and says so, exit 1', () => {
    const world = mkWorld();
    const res = world.verb(['ask', 'acme/app', 'comment'], { more: { CLAUDE_CODE_SESSION_ID: '' } });
    assert.strictEqual(res.code, 1, said(res));
    assert.ok(res.err.includes('issue-ask: no session id (CLAUDE_CODE_SESSION_ID) to record the ask under, so no ask was recorded'), `the line, got: ${res.err}`);
    assert.strictEqual(reposPass(world), null, 'no pass written');
  });
});

describe('workkit issue create: a chat holding no work folder', () => {
  // A call from a Claude chat: its session id, and CLAUDECODE as Claude Code sets it.
  const SESSION = { CLAUDE_CODE_SESSION_ID: 'sess-w', CLAUDECODE: '1' };

  /** Marks chat sess-w as holding the work folder harness of `here`. */
  const holdHarness = (world) => holdWork(gitPath(world.roots.here), SESSION.CLAUDE_CODE_SESSION_ID, path.join(world.dir, 'home', '.workkit'));

  test('create from the opted-in here, no folder held: the work-guard\'s line, show, take or new and the one line, exit 1, gh never called; once it holds harness, the create files', () => {
    const world = mkWorld({ out: 'https://github.com/acme/here/issues/3\n' });
    const res = world.verb(CALL.create('acme/here'), { input: BODY, more: SESSION });
    assert.strictEqual(res.code, 1, said(res));
    assert.strictEqual(refusalMiss(res.err, 'this issue create'), null);
    noCall(world, 'the refused create');
    holdHarness(world);
    const filed = world.verb(CALL.create('acme/here'), { input: BODY, more: SESSION });
    assert.strictEqual(filed.code, 0, `holding harness: ${said(filed)}`);
    assert.strictEqual(world.calls().length, 1, 'the one gh call');
  });
});
