// Tests for workflow/identity/gh: the shim that hands the real `gh` the App's
// token for the bookkeeping verbs on a rostered repo inside a Claude session, or
// refuses with the client's code and message, and whose gate judges the expanded
// call (the leak scan always, the reach, label and filing gates in a Claude session) and
// journals each write. Each case runs a scratch copy of the kit against a stub `gh`
// that records its argv and GH_TOKEN; the token comes from a cache file or a
// local token-service stand-in, so nothing reaches GitHub.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, start, run, needs, SPAWN_TIMEOUT, suiteTimeout,
} = require('../../lib/harness');
const {
  IS_WINDOWS, BASH, NO_RC, NODE_DIR, skipWithoutFileLink, skipWithoutCaughtSignal, skipWithoutModes, shellPath, gitPath, jsPath, which, spawnBash,
  systemPathWith, joinPath, homeEnv, nodeTempEnv, basePathWithout, stubToolJs, linkTool, samePath,
} = require('../../lib/platform');
const { lockFile, NOT_WRITTEN, OPENS } = require('../../lib/ship-pass');
const {
  eqArgv, fmtCalls, recordArgvJs, readArgv,
} = require('../../lib/argv-log');
const { olderNode, recordingNode } = require('../../lib/node-fakes');
const {
  makeGhStub, ghCalls, ghEnvs, ghRequests, pathWithoutGh,
} = require('../../lib/gh-stub');
const { mkGhWorld } = require('../../lib/gh-world');
const { TITLE, AS_FILED, WITHOUT_DONE, WITH_CONTRACT, WITHOUT_CONTRACT } = require('../../tower/spec-bodies');
const { mkOriginRepo } = require('../../lib/git-repo');
const {
  INSTALL_FIX, PRESELECTED, BOT_HINT, deviceFlowRoutes, userRoute, readWrittenLogin, startServer, startService,
  shimArgv, hostsOf, PTY, atTerminal, journalFile, journalLines,
} = require('../../lib/identity');
const { plantPkgRecord } = require('../../lib/suite-record');
const { BLOCK: PROOF_BLOCK, SKIPPED: PROOF_SKIPPED, QA_BLOCK } = require('../../hooks/proof-guard/helpers');
const { NOT_FOUND } = require('../../lib/issues-read-answers');
const { said, shippingLine } = require('../../lib/mods-inputs');
const { STAYS } = require('../../lib/supervise');
const {
  mkWorld, mkGateWorld, mkReachWorld, SECRET, SESSION, sessionFile, plantSessionPass, grantsLeft, writeSettings, plantCrewRecord,
  bodyReader, heldIn,
} = require('./gh-shim-world');

const { writePasses } = require('../../../workflow/identity/pass-write.js');

// Every case starts the real shim over a kit copy: about 6 minutes, past the runner's 10 on a busy Mac.
suiteTimeout(1_200_000);

/**
 * The env a shim run gets: the world's home, PATH the shim's folder, any `extraDirs`, the folder of <stub>
 * (a makeGhStub stub, or any `{ binDir }` holding a `gh` stand-in), then node; `claude: false` leaves
 * CLAUDECODE unset, `env` adds variables, and `noJq` swaps the system part for node's folder and a mirror
 * holding no jq. Neither token name is in it, so null means unset, nor GH_REPO unless `env` names it.
 * `remote` is CLAUDE_CODE_REMOTE (unset by default); `tempDir`, when given, is the temp folder in every
 * name Node reads one by, HOME then native.
 */
const shimEnv = (world, stub, {
  claude = true, env: extra = {}, extraDirs = [], noJq = false, remote, tempDir,
} = {}) => {
  const dirs = [path.dirname(world.shim), ...extraDirs, stub.binDir];
  const env = homeEnv(world.home, {
    PATH: noJq
      ? [...dirs, NODE_DIR, basePathWithout(world.root, 'jq')].join(path.delimiter)
      : systemPathWith(...dirs, NODE_DIR),
    ...(claude ? { CLAUDECODE: '1' } : {}),
    ...(remote === undefined ? {} : { CLAUDE_CODE_REMOTE: remote }),
    ...extra,
  });
  delete env.GH_TOKEN;
  delete env.GITHUB_TOKEN;
  if (!('GH_REPO' in extra)) delete env.GH_REPO;
  if (tempDir) Object.assign(env, nodeTempEnv(tempDir), { HOME: world.home });
  return env;
};

/**
 * Run the shim with `args` from `cwd` (the rostered repo by default), under shimEnv's env, which `claude`,
 * `env`, `extraDirs`, `noJq`, `remote` and `tempDir` shape.
 * `keyboard: true` runs it at script's terminal, `stderr` then all it showed.
 * `api`, when given, is the stub's `gh api` routes.
 * `gh`, when given, is a mkGhWorld answering in the stub's place, its issues whole.
 * `field` and `issues` are the stub's view fixtures, `input` the shim's stdin, and
 * `script`, when given, a bash command line run in place of the shim, `gh` on PATH being it.
 * `ghBin` in the result is the stub's own folder.
 */
const runShim = (world, args, {
  claude = true, cwd = world.rostered, env: extra = {}, extraDirs = [], noJq = false, keyboard = false,
  remote, api = null, gh = null, field = 'body', issues = { 1: 'x' }, input, script, tempDir,
} = {}) => {
  // The stub holds one issue fixture by default, so a view of it answers the way gh does.
  const stub = gh ?? makeGhStub({
    env: ['GH_TOKEN', 'GH_REPO'], field, issues, api,
  });
  const env = shimEnv(world, stub, {
    claude, env: extra, extraDirs, noJq, remote, tempDir,
  });
  if (noJq) assert.strictEqual(which('jq', env.PATH), null, 'the world\'s PATH holds no jq');
  if (keyboard) {
    const res = atTerminal([BASH, ...shimArgv(world.shim, args)], { env, cwd, dir: world.root });
    return {
      code: res.status, stderr: res.terminal, calls: ghCalls(stub), envs: ghEnvs(stub),
    };
  }
  // A moved temp folder moves Git Bash's /tmp, so that run finds the shim by name, never by a /tmp path.
  let argv = shimArgv(world.shim, args);
  if (tempDir) argv = [...NO_RC, '-c', 'gh "$@"', 'gh', ...args];
  if (script !== undefined) argv = [...NO_RC, '-c', script];
  const res = spawnBash(argv, {
    cwd, env, input, encoding: 'utf8', timeout: SPAWN_TIMEOUT,
  });
  const seen = gh ? { calls: gh.calls() } : { calls: ghCalls(stub), envs: ghEnvs(stub), requests: ghRequests(stub) };
  return { code: res.status, stdout: res.stdout || '', stderr: res.stderr || '', ghBin: stub.binDir, ...seen };
};

// A token-shaped string, and the gate's bounces as the guards word them.
const TOKEN = `ghp_${'A1b2C3d4E5f6G7h8I9j0'}`;
const LEAK = (what) => `issue-guard: BLOCKED this gh command: the outbound text carries ${what}.`;
const ENV_LEAK = LEAK('the value of API_SECRET from a local .env file');
const SPEC_BLOCK = (n) => `spec-guard: BLOCKED this flip: #${n} is not in the issue format: ### Contract is missing.`;
const NO_DONE_BLOCK = 'spec-guard: BLOCKED this issue create: ## Done is missing.';
const FINDINGS_BLOCK = 'findings-guard: BLOCKED this gh issue create: a review notes issue files findings, and findings.file is not on for this repo.';
const QA_FLIP = ['issue', 'edit', '7', '--add-label', 'status:qa'];
const NO_PROOF = { field: 'comments', issues: { 7: [{ body: 'looks good to me' }], 9: [{ body: 'looks good to me' }] } };
const PROVED = { field: 'comments', issues: { 7: [{ body: 'Proof: unit: npm test -- test/a.test.js' }] } };

// A create in the issue format, under a title that fits and under a review notes one, which files findings.
const CREATE = ['issue', 'create', '--title', TITLE, '--body', AS_FILED];
const NOTES_TITLE = 'review notes from the 0.3.0 ship: findings not fixed';
const NOTES_CREATE = ['issue', 'create', '--title', NOTES_TITLE, '--body', AS_FILED];

/** A GitHub holding on `slug` one inbox issue per `bodies` entry, by number, each titled TITLE. */
const ghHolding = (bodies, slug = 'acme/rostered') => mkGhWorld({ [slug]: Object.entries(bodies).map(([n, body]) => ({ number: Number(n), title: TITLE, body, labels: ['status:inbox'] })) });

/**
 * `workkit issue <args>` through the world's kit from the rostered repo, under
 * shimEnv's env, so its `gh` is the shim in front of the stub: `input` its
 * stdin, `field` and `issues` the stub's view fixtures, `gh` runShim's, `env` variables added.
 */
const runVerb = (world, args, {
  input = '', field = 'body', issues = { 1: 'x' }, gh = null, env = {},
} = {}) => {
  const stub = gh ?? makeGhStub({ env: ['GH_TOKEN', 'GH_REPO'], field, issues });
  const cli = path.join(path.dirname(world.shim), '..', 'workkit.js');
  const res = run(process.execPath, [cli, 'issue', ...args], { cwd: world.rostered, env: shimEnv(world, stub, { env }), input });
  return { code: res.status, stdout: res.stdout || '', stderr: res.stderr || '', calls: gh ? gh.calls() : ghCalls(stub) };
};

// The reach guard's bounce in a session of the rostered repo, and a comment and a create on another repo.
const REACH_BLOCK = (sub, slug, verb = 'issue') => `reach-guard: BLOCKED this gh ${verb} ${sub} on ${slug}: it makes a new issue or pull request on a repo other than this session's own (acme/rostered), and no unused word of the owner's opens one there.`;
const OTHER_COMMENT = ['issue', 'comment', '5', '--repo', 'other/rostered', '--body', 'x'];
const OTHER_CREATE = ['issue', 'create', '--repo', 'other/rostered', '--title', TITLE, '--body', AS_FILED];

/** The calls the stub saw of `gh issue <sub>`. */
const subCalls = (res, sub) => res.calls.filter((c) => c[0] === 'issue' && c[1] === sub);

/** The last non-empty line of a run's stderr. */
const lastErrLine = (res) => res.stderr.split('\n').filter(Boolean).pop() || '';

/** The journal's lines for the world's rostered repo. */
const journal = (world) => journalLines(path.join(world.home, '.workkit'), world.rostered);

/** The calls the stub saw that were `argv` itself, not the gate's own reads. */
const callsOf = (res, argv) => res.calls.filter((c) => eqArgv(c, argv));

/** The gate refused: exit 1, `text` on stderr, and the real gh never ran `argv`. */
const assertBounced = (res, argv, text, what) => {
  assert.strictEqual(res.code, 1, `${what}: the exit (stderr: ${res.stderr.trim()})`);
  assert.ok(res.stderr.includes(text), `${what}: stderr carries the bounce, got: ${res.stderr}`);
  assert.strictEqual(callsOf(res, argv).length, 0, `${what}: the real gh never ran it, got ${fmtCalls(res.calls)}`);
};

/** The real `gh` ran once, exit 0, with `argv` whole and GH_TOKEN `token` (null: unset). */
const assertRan = (res, argv, token, what) => {
  assert.strictEqual(res.code, 0, `${what}: the exit (stderr: ${res.stderr.trim()})`);
  assert.strictEqual(res.calls.length, 1, `${what}: the real gh runs once, got ${fmtCalls(res.calls)}`);
  assert.ok(eqArgv(res.calls[0], argv), `${what}: every argument passed through, got ${fmtCalls(res.calls)}`);
  assert.strictEqual(res.envs[0].GH_TOKEN, token, `${what}: GH_TOKEN`);
};

/**
 * assertRan for a write the gate may read around in a Claude session: the real
 * gh ran `argv` once, with GH_TOKEN `token`, and every other call it saw was the
 * gate's own issues read.
 */
const assertWrote = (res, argv, token, what) => {
  assert.strictEqual(res.code, 0, `${what}: the exit (stderr: ${res.stderr.trim()})`);
  const at = res.calls.map((c, i) => (eqArgv(c, argv) ? i : -1)).filter((i) => i >= 0);
  assert.strictEqual(at.length, 1, `${what}: the real gh ran it once, got ${fmtCalls(res.calls)}`);
  assert.strictEqual(res.envs[at[0]].GH_TOKEN, token, `${what}: GH_TOKEN`);
  const others = res.calls.filter((c, i) => i !== at[0] && !(c[0] === 'api' && c[1] === 'graphql'));
  assert.strictEqual(others.length, 0, `${what}: no other call but the gate's issues read, got ${fmtCalls(res.calls)}`);
};

/**
 * `gh <args>` through the shim from the rostered repo, a `gh` ahead of the stub
 * on PATH that the shim takes for the real one: it prints `real-gh: <argv>`, and
 * the calling shell prints `code: <exit>` after it: `lines` are that output in
 * write order, `ran` the hook's mark, null when no hook ran.
 */
const runRealGh = (world, args, opts = {}) => {
  const realGh = path.join(world.root, 'real-gh');
  fs.mkdirSync(realGh, { recursive: true });
  stubToolJs(realGh, 'gh', "console.log(`real-gh: ${process.argv.slice(2).join(' ')}`);");
  const out = shellPath(path.join(world.root, 'real-gh.log'));
  const call = args.map((a) => `'${a}'`).join(' ');
  const res = runShim(world, [], { ...opts, extraDirs: [realGh], script: `gh ${call} > '${out}' 2>&1; echo "code: $?" >> '${out}'` });
  const marks = path.join(world.rostered, 'ran.txt');
  const lines = fs.readFileSync(path.join(world.root, 'real-gh.log'), 'utf8').split('\n').filter(Boolean);
  assert.strictEqual(res.code, 0, `the calling shell finished, got: ${res.stderr}`);
  return { lines, ran: fs.existsSync(marks) ? fs.readFileSync(marks, 'utf8') : null };
};

// The line the shim prints under a Node that reads as v20.15.1.
const FLOOR_LINE = 'workkit: this Node is v20.15.1; the kit needs 22.22 or newer';

/** The env pair making every node under it read as v20.15.1 to the code it runs. */
const olderNodeEnv = (dir) => ({ NODE_OPTIONS: `--require ${jsPath(olderNode('20.15.1', dir))}` });

/**
 * A `node` in `<dir>`, put first on PATH, that records each start and runs the
 * suite's own node on the same arguments, a preload making every Node process
 * under it record itself too: `{ dir, starts(), nodes(ghBin) }`, each a list of argv.
 * `nodes` leaves out the fake real gh in `ghBin`, itself a Node stand-in.
 */
const countingNode = (dir) => {
  fs.mkdirSync(dir, { recursive: true });
  const [starts, nodes, preload] = ['starts.log', 'nodes.log', 'count.js'].map((name) => path.join(dir, name));
  fs.writeFileSync(preload, `${recordArgvJs(jsPath(nodes), 'process.argv.slice(1)')}\n`);
  recordingNode(dir, { log: starts, preload, everyNode: true });
  const isGhFake = (argv, ghBin) => samePath(argv[0] || '', path.join(ghBin, 'gh'), process.platform);
  return { dir, starts: () => readArgv(starts), nodes: (ghBin) => readArgv(nodes).filter((argv) => !isGhFake(argv, ghBin)) };
};

describe('identity/gh: the owner\'s own calls', () => {
  test('case 15: outside a Claude session, gh issue list runs the real gh with no GH_TOKEN', async () => {
    const world = mkWorld();
    assertRan(runShim(world, ['issue', 'list'], { claude: false }), ['issue', 'list'], null, 'gh issue list');
  });
});

describe('identity/gh: the bot\'s bookkeeping', () => {
  test('case 15: on a rostered repo the bookkeeping verbs get the client\'s token, the rest run as the owner', async () => {
    const world = mkWorld();
    const comment = ['issue', 'comment', '1', '--body', 'x'];
    assertRan(runShim(world, comment), comment, 'ghs_testtoken', 'gh issue comment, repo from the cwd');

    const byFlag = ['issue', 'comment', '1', '--body', 'x', '--repo', 'other/rostered'];
    assertRan(runShim(world, byFlag), byFlag, 'ghs_othertoken', 'gh issue comment --repo, repo from the flag');
    const byShortFlag = ['issue', 'comment', '1', '--body', 'x', '-R', 'other/rostered'];
    assertRan(runShim(world, byShortFlag), byShortFlag, 'ghs_othertoken', 'gh issue comment -R, repo from the flag');

    const prComment = ['pr', 'comment', '3', '--body', 'x'];
    assertRan(runShim(world, prComment), prComment, 'ghs_testtoken', 'gh pr comment');

    const asOwner = [
      ['pr', 'merge', '3', '--squash'],
      ['release', 'create', 'v1.0.0'],
      ['api', 'repos/acme/rostered/issues/1/comments', '-f', 'body=x'],
      ['auth', 'token'],
    ];
    for (const argv of asOwner) assertRan(runShim(world, argv), argv, null, `gh ${argv.join(' ')}`);
  });

  test('case 15: on a repo not on the roster, a bookkeeping verb runs with no GH_TOKEN', async () => {
    const world = mkWorld();
    const comment = ['issue', 'comment', '1', '--body', 'x'];
    assertRan(runShim(world, comment, { cwd: world.unrostered }), comment, null, 'gh issue comment');
  });

  test('case 15: GH_REPO names the repo when no flag does, and -R beats it', async () => {
    const world = mkWorld();
    const opts = { cwd: world.unrostered, env: { GH_REPO: 'other/rostered' } };
    const comment = ['issue', 'comment', '1', '--body', 'x'];
    assertRan(runShim(world, comment, opts), comment, 'ghs_othertoken', 'GH_REPO from an unrostered cwd');
    const byFlag = ['issue', 'comment', '1', '--body', 'x', '-R', 'acme/rostered'];
    assertRan(runShim(world, byFlag, opts), byFlag, 'ghs_testtoken', '-R over GH_REPO');
  });

  test('case 15: an issue URL argument names the repo gh acts on, over the cwd\'s origin', async () => {
    const world = mkWorld();
    const byUrl = ['issue', 'comment', 'https://github.com/other/rostered/issues/1', '--body', 'x'];
    assertRan(runShim(world, byUrl), byUrl, 'ghs_othertoken', 'gh issue comment <url> from acme/rostered');
  });

  test('a call naming no repo from a fork clone acts on its upstream remote, as gh does: gh issue comment gets upstream\'s token, not origin\'s', async () => {
    const world = mkWorld();
    const fork = mkOriginRepo(mkTmp('wk-gh-fork-'), 'https://github.com/acme/unrostered.git');
    const added = spawnSync('git', ['remote', 'add', 'upstream', 'https://github.com/other/rostered.git'], { cwd: fork, encoding: 'utf8' });
    assert.strictEqual(added.status, 0, added.stderr);
    const comment = ['issue', 'comment', '1', '--body', 'x'];
    assertRan(runShim(world, comment, { cwd: fork }), comment, 'ghs_othertoken', 'gh issue comment from a clone with origin and upstream');
  });

  test('a call naming no repo from a clone whose upstream is on a host gh does not know acts on origin, as gh does: gh issue comment gets origin\'s token', async () => {
    const world = mkWorld();
    const clone = mkOriginRepo(mkTmp('wk-gh-lab-'), 'https://github.com/other/rostered.git');
    const added = spawnSync('git', ['remote', 'add', 'upstream', 'https://gitlab.com/acme/unrostered.git'], { cwd: clone, encoding: 'utf8' });
    assert.strictEqual(added.status, 0, added.stderr);
    const comment = ['issue', 'comment', '1', '--body', 'x'];
    assertRan(runShim(world, comment, { cwd: clone }), comment, 'ghs_othertoken', 'gh issue comment from a clone with a gitlab.com upstream');
  });

  test('a pull request URL after a boolean flag names the repo: gh pr review --approve <url> gets that repo\'s token, from any cwd', async () => {
    const world = mkWorld();
    const review = ['pr', 'review', '--approve', 'https://github.com/other/rostered/pull/3'];
    assertRan(runShim(world, review), review, 'ghs_othertoken', 'gh pr review --approve <url> from acme/rostered');
    assertRan(runShim(world, review, { cwd: world.unrostered }), review, 'ghs_othertoken',
      'gh pr review --approve <url> from acme/unrostered');
  });

  test('an issue URL after a boolean flag names the repo: gh issue comment --edit-last <url> --body x gets that repo\'s token', async () => {
    const world = mkWorld();
    const edit = ['issue', 'comment', '--edit-last', 'https://github.com/other/rostered/issues/7', '--body', 'x'];
    assertRan(runShim(world, edit), edit, 'ghs_othertoken', 'gh issue comment --edit-last <url> from acme/rostered');
  });

  test('a URL with a fragment or a trailing path still names the repo: #issuecomment-<n> and /pull/<n>/files get that repo\'s token', async () => {
    const world = mkWorld();
    const calls = [
      ['issue', 'comment', 'https://github.com/other/rostered/issues/7#issuecomment-123', '--body', 'x'],
      ['pr', 'review', 'https://github.com/other/rostered/pull/3/files', '--approve'],
    ];
    for (const argv of calls) assertRan(runShim(world, argv), argv, 'ghs_othertoken', `gh ${argv.join(' ')} from acme/rostered`);
  });

  test('a URL that is a body or title flag\'s whole value names no repo; a boolean flag\'s neighbour still does', async () => {
    const world = mkWorld();
    const values = [
      ['issue', 'comment', '5', '--body', 'https://github.com/other/rostered/issues/3'],
      ['issue', 'create', '--title', 'https://github.com/other/rostered/issues/3', '--body', 'x'],
    ];
    for (const argv of values) assertRan(runShim(world, argv), argv, 'ghs_testtoken', `gh ${argv.join(' ')} from acme/rostered`);
    const review = ['pr', 'review', '--approve', 'https://github.com/other/rostered/pull/3'];
    assertRan(runShim(world, review), review, 'ghs_othertoken', 'gh pr review --approve <url> from acme/rostered');
  });

  test('a bare verb or a help flag runs the real gh as the owner and never asks the client, signed in or not', async (t) => {
    const helps = [['issue'], ['label', '-h'], ['issue', 'comment', '--help']];
    // The stand-in is the token service, so a call that asked the client would show as a request.
    const service = await startService(t, 200, { token: 'ghs_never', expires_at: '2099-01-01T00:00:00Z' });
    try {
      const signedIn = mkWorld({ cache: false, tokenUrl: `${service.url}/token` });
      for (const argv of helps) assertRan(runShim(signedIn, argv), argv, null, `signed in, gh ${argv.join(' ')}`);
      assert.strictEqual(service.requests().length, 0, `the client never asked the service, got: ${JSON.stringify(service.requests())}`);
    } finally {
      await service.close();
    }
    // Not signed in, a call that reached the client would exit 3; the stub's own 0 means gh answered.
    const signedOut = mkWorld({ signedIn: false, cache: false });
    for (const argv of helps) assertRan(runShim(signedOut, argv), argv, null, `not signed in, gh ${argv.join(' ')}`);
  });

  test('gh issue list and gh pr create still run as the owner on a rostered repo, under gh\'s aliases too (issue ls, pr new, pr co)', async () => {
    const world = mkWorld();
    for (const argv of [['issue', 'list'], ['pr', 'create'], ['issue', 'ls'], ['pr', 'new'], ['pr', 'co', '3']]) {
      assertRan(runShim(world, argv), argv, null, `gh ${argv.join(' ')}`);
    }
  });

  test('on a rostered repo gh issue develop --list or -l, a read, runs as the owner; gh issue develop gets the client\'s token', async () => {
    const world = mkWorld();
    for (const argv of [['issue', 'develop', '7', '--list'], ['issue', 'develop', '7', '-l']]) {
      assertRan(runShim(world, argv), argv, null, `gh ${argv.join(' ')}`);
    }
    const develop = ['issue', 'develop', '7'];
    assertRan(runShim(world, develop), develop, 'ghs_testtoken', 'gh issue develop 7');
  });

  test('case 15: gh pr revert and gh pr update-branch run as the owner on a rostered repo', async () => {
    const world = mkWorld();
    for (const argv of [['pr', 'revert', '3'], ['pr', 'update-branch', '3']]) {
      assertRan(runShim(world, argv), argv, null, `gh ${argv.join(' ')}`);
    }
  });

  test('gh issue transfer runs as the owner on a rostered repo; gh issue close there still gets the client\'s token', async () => {
    const world = mkWorld();
    const transfer = ['issue', 'transfer', '5', 'other/rostered', '--repo', 'acme/rostered'];
    assertRan(runShim(world, transfer), transfer, null, 'gh issue transfer 5 other/rostered --repo acme/rostered');
    const close = ['issue', 'close', '5', '--repo', 'acme/rostered'];
    assertWrote(runShim(world, close), close, 'ghs_testtoken', 'gh issue close 5 --repo acme/rostered');
  });

  test('case 17a: the reads run the real gh once with no GH_TOKEN on a rostered repo, signed in or not', async () => {
    const reads = [['issue', 'list'], ['issue', 'view', '1'], ['label', 'list'], ['pr', 'checks', '3'], ['pr', 'status']];
    for (const [label, world] of [['signed in', mkWorld()], ['not signed in', mkWorld({ signedIn: false, cache: false })]]) {
      for (const argv of reads) assertRan(runShim(world, argv), argv, null, `${label}, gh ${argv.join(' ')}`);
    }
  });

  test('case 17b: a github.com URL inside a body or title value\'s prose names no repo; the cwd\'s token is taken', async () => {
    const world = mkWorld();
    const calls = [
      ['issue', 'comment', '5', '--body', 'https://github.com/other/thing/issues/3 is related'],
      ['issue', 'comment', '5', '-b', 'https://github.com/other/thing/issues/3 is related'],
      ['issue', 'create', '--title', 'https://github.com/other/x/pull/1 follow-up', '--body', 'b'],
    ];
    for (const argv of calls) assertRan(runShim(world, argv), argv, 'ghs_testtoken', `gh ${argv.join(' ')}`);
  });

  test('case 17c: -R and GH_REPO given as a github.com URL or host/owner/name read as owner/name', async () => {
    const world = mkWorld();
    for (const value of ['https://github.com/other/rostered', 'github.com/other/rostered']) {
      const argv = ['issue', 'comment', '1', '--body', 'x', '-R', value];
      assertRan(runShim(world, argv), argv, 'ghs_othertoken', `-R ${value} from acme/rostered`);
    }
    const comment = ['issue', 'comment', '1', '--body', 'x'];
    assertRan(runShim(world, comment, { env: { GH_REPO: 'github.com/other/rostered' } }), comment, 'ghs_othertoken',
      'GH_REPO=github.com/other/rostered from acme/rostered');
    for (const value of ['https://github.com/acme/rostered', 'github.com/acme/rostered']) {
      const argv = ['issue', 'comment', '1', '--body', 'x', '-R', value];
      assertRan(runShim(world, argv, { cwd: world.unrostered }), argv, 'ghs_testtoken', `-R ${value} from acme/unrostered`);
    }
    assertRan(runShim(world, comment, { cwd: world.unrostered, env: { GH_REPO: 'github.com/acme/rostered' } }), comment,
      'ghs_testtoken', 'GH_REPO=github.com/acme/rostered from acme/unrostered');
  });
});

describe('identity/gh: the escape hatch and the PATH', () => {
  test('case 15: WORKKIT_IDENTITY_OFF=1 runs the real gh with no token, even for bookkeeping on a rostered repo', async () => {
    const world = mkWorld();
    const comment = ['issue', 'comment', '1', '--body', 'x'];
    assertRan(runShim(world, comment, { env: { WORKKIT_IDENTITY_OFF: '1' } }), comment, null, 'gh issue comment');
  });

  test('case 15: a PATH holding a second copy of the shim\'s folder still reaches the real gh in time', async () => {
    const world = mkWorld();
    // A second kit, since a shim loads its gate and libraries from its own kit.
    const second = path.join(world.root, 'second');
    fs.cpSync(path.dirname(path.dirname(path.dirname(world.shim))), second, { recursive: true });
    const list = ['issue', 'list'];
    assertRan(runShim(world, list, { claude: false, extraDirs: [path.join(second, 'workflow', 'identity')] }), list, null,
      'gh issue list past two shims');
  });

  test('node shim case 2: a bookkeeping call the gate lets through starts one Node process besides the real gh, by the node a fake first on PATH counts', async () => {
    const world = mkWorld();
    const node = countingNode(path.join(world.root, 'counting-node'));
    const comment = ['issue', 'comment', '1', '--body', 'x'];
    const res = runShim(world, comment, { extraDirs: [node.dir] });
    assertRan(res, comment, 'ghs_testtoken', 'gh issue comment past the counting node');
    assert.strictEqual(node.starts().length, 1, `node started once, got: ${node.starts().join(' | ')}`);
    assert.strictEqual(node.nodes(res.ghBin).length, 1, `one Node process in all, got: ${node.nodes(res.ghBin).join(' | ')}`);
  });

  test('node shim case 5: a link to workflow/identity/gh in a folder of its own, run by its path, runs the kit\'s shim: a bookkeeping call gets its token', { skip: skipWithoutFileLink() }, async () => {
    const world = mkWorld();
    const bin = path.join(world.root, 'local-bin');
    fs.mkdirSync(bin);
    const link = path.join(bin, 'gh');
    fs.symlinkSync(world.shim, link);
    const comment = ['issue', 'comment', '1', '--body', 'x'];
    assertRan(runShim({ ...world, shim: link }, comment), comment, 'ghs_testtoken', 'gh issue comment through the link');
  });
});

describe('identity/gh: the refusals', () => {
  test('case 16: not signed in, no terminal, a bookkeeping verb on a rostered repo exits 3 naming workkit setup --login, starts no sign-in, and gh never runs', async (t) => {
    // The stand-in is GitHub's sign-in host, so a device flow started here would show.
    const github = await startServer(t, deviceFlowRoutes({ userCode: 'SHIM-0016', accessToken: 'ghu_never', login: 'hubot' }),
      mkTmp('wk-gh-shim-github-'));
    try {
      const world = mkWorld({ signedIn: false, cache: false });
      const res = runShim(world, ['issue', 'comment', '1', '--body', 'x'],
        { env: hostsOf(github) });
      assert.strictEqual(res.code, 3, `exit 3, stderr: ${res.stderr}`);
      assert.ok(res.stderr.includes('workkit setup --login'), `stderr names workkit setup --login, got: ${res.stderr}`);
      assert.ok(!res.stderr.includes('workkit login'), `and no longer workkit login, got: ${res.stderr}`);
      assert.strictEqual(github.requests().length, 0, `no device-code request, got: ${JSON.stringify(github.requests())}`);
      assert.strictEqual(res.calls.length, 0, `the real gh never runs, got ${fmtCalls(res.calls)}`);
    } finally {
      await github.close();
    }
  });

  test(
    'case 16a: not signed in at a terminal, the client\'s own sign-in reaches the person, then the real gh runs once with the service\'s token', { skip: !PTY && 'no `script` here to hand the shim a terminal' }, async (t) => {
      const stand = await startServer(t, [
        ...deviceFlowRoutes({ userCode: 'SHIM-016A', accessToken: 'ghu_shimkeyboard', login: 'hubot' }),
        { method: 'POST', url: '/token', status: 200, body: JSON.stringify({ token: 'ghs_aftersignin', expires_at: '2099-01-01T00:00:00Z' }) },
      ], mkTmp('wk-gh-shim-stand-'));
      try {
        const world = mkWorld({ signedIn: false, cache: false, tokenUrl: `${stand.url}/token` });
        const comment = ['issue', 'comment', '1', '--body', 'x'];
        const res = runShim(world, comment, { keyboard: true, env: hostsOf(stand) });
        assert.ok(res.stderr.includes('https://github.com/login/device'), `the terminal shows the device page, got: ${res.stderr}`);
        assert.ok(res.stderr.includes('SHIM-016A'), `and the user code, got: ${res.stderr}`);
        const written = readWrittenLogin(world.home);
        assert.strictEqual(written.login, 'hubot', 'the login file holds the stand-in\'s login');
        assert.strictEqual(written.token, 'ghu_shimkeyboard', 'and its token');
        // The stub exits 0 on a comment, so the shim's 0 is the stub's, handed on by exec.
        assertRan(res, comment, 'ghs_aftersignin', 'gh issue comment after the sign-in');
        const posts = stand.requests().filter((r) => r.method === 'POST' && r.url === '/token');
        assert.strictEqual(posts.length, 1, `one service request, got: ${JSON.stringify(stand.requests())}`);
        assert.strictEqual(posts[0].auth, 'Bearer ghu_shimkeyboard', 'carrying the new sign-in\'s bearer');
      } finally {
        await stand.close();
      }
    },
  );

  test('case 17: the service answers 412, the verb exits 4 naming the install page pre-selected on the owner, then or run: workkit setup --bot, and gh never runs', async (t) => {
    // One stand-in is both the service and GitHub's API. It answers no repo read,
    // so the id comes from the public user read the owner falls back to.
    const service = await startServer(t, [
      { method: 'POST', url: '/token', status: 412, body: JSON.stringify({ error: 'not installed', fix: INSTALL_FIX }) },
      userRoute('acme', 4242),
    ], mkTmp('wk-identity-service-'));
    try {
      const world = mkWorld({ cache: false, tokenUrl: `${service.url}/token` });
      const res = runShim(world, ['issue', 'comment', '1', '--body', 'x'], { env: { GITHUB_API_URL: service.url } });
      assert.strictEqual(res.code, 4, `exit 4, stderr: ${res.stderr}`);
      assert.ok(res.stderr.includes(`install workkit-agent[bot] on acme: ${PRESELECTED}4242\n${BOT_HINT}\n`), `stderr names the pre-selected page, then the --bot command, got: ${res.stderr}`);
      assert.strictEqual(res.calls.length, 0, `the real gh never runs, got ${fmtCalls(res.calls)}`);
      const posts = service.requests().filter((r) => r.method === 'POST' && r.url === '/token');
      assert.ok(posts.length > 0, `the client asked the stand-in, got: ${JSON.stringify(service.requests())}`);
    } finally {
      await service.close();
    }
  });

  test('node shim case 3: with no jq on PATH, a bookkeeping verb on a rostered repo gets its token and the real gh runs it', async () => {
    const world = mkWorld();
    const comment = ['issue', 'comment', '1', '--body', 'x'];
    assertRan(runShim(world, comment, { noJq: true }), comment, 'ghs_testtoken', 'gh issue comment with no jq');
  });

  test('node shim real gh: with no gh on PATH after the shim\'s folder, the call is the one line naming the shim, and 127', async () => {
    const world = mkWorld();
    const shimDir = path.dirname(world.shim);
    const after = joinPath(NODE_DIR, pathWithoutGh());
    assert.strictEqual(which('gh', after), null, 'the world holds no gh after the shim');
    const env = homeEnv(world.home, { PATH: joinPath(shimDir, after), CLAUDECODE: '1' });
    const res = spawnBash(shimArgv(world.shim, ['issue', 'list']), {
      cwd: world.rostered, env, encoding: 'utf8', timeout: SPAWN_TIMEOUT,
    });
    assert.strictEqual(res.status, 127, `exit 127 (stderr: ${res.stderr})`);
    assert.strictEqual(res.stderr, `gh: no gh on PATH after the workkit shim at ${shimDir}/gh\n`, 'the one line');
  });

  test('node shim failure: a failure inside the shim, a kit whose package.json names no readable floor, is one gh: line and 1, never a stack, and gh never runs', async () => {
    const world = mkWorld({ ownKit: true });
    const kit = path.dirname(path.dirname(path.dirname(world.shim)));
    fs.writeFileSync(path.join(kit, 'package.json'), '{ "name": "workkit", "engines": {} }\n');
    const res = runShim(world, ['issue', 'list']);
    assert.strictEqual(res.code, 1, `exit 1 (stderr: ${res.stderr})`);
    const lines = res.stderr.split('\n').filter(Boolean);
    assert.strictEqual(lines.length, 1, `one line, got: ${res.stderr}`);
    assert.ok(lines[0].startsWith('gh:'), `the line is the shim's, got: ${lines[0]}`);
    assert.doesNotMatch(res.stderr, /^\s+at /m, `no stack line, got: ${res.stderr}`);
    assert.strictEqual(res.calls.length, 0, `the real gh never runs, got ${fmtCalls(res.calls)}`);
  });

  test('the shim relays the client\'s exit 1: a 403 and a 500 from the service each exit 1 with its message, and gh never runs', async (t) => {
    const answers = [
      [403, { error: 'no write access', fix: 'you need write access to acme/rostered to post as the bot' }, 'you need write access to acme/rostered to post as the bot'],
      [500, { error: 'github refused: Server Error from the stand-in', fix: 'try again shortly' }, 'Server Error from the stand-in'],
    ];
    for (const [status, body, message] of answers) {
      const service = await startService(t, status, body);
      try {
        const world = mkWorld({ cache: false, tokenUrl: `${service.url}/token` });
        const res = runShim(world, ['issue', 'comment', '1', '--body', 'x']);
        assert.strictEqual(res.code, 1, `${status}: exit 1, stderr: ${res.stderr}`);
        assert.ok(res.stderr.includes(message), `${status}: stderr carries the service's message, got: ${res.stderr}`);
        assert.strictEqual(res.calls.length, 0, `${status}: the real gh never runs, got ${fmtCalls(res.calls)}`);
      } finally {
        await service.close();
      }
    }
  });

  test('node shim case 4: under a Node below the floor a Claude session\'s call prints the floor line and exits 1 in any folder, gh auth and WORKKIT_IDENTITY_OFF=1 reach the real gh, and outside a session the call reaches it with no line', async () => {
    const world = mkWorld();
    const older = olderNodeEnv(world.root);
    const view = ['issue', 'view', '1'];
    for (const [where, cwd] of [['the rostered repo', world.rostered], ['a folder in no repo', mkTmp('wk-gh-shim-norepo-')]]) {
      const res = runShim(world, view, { cwd, env: older });
      assert.strictEqual(res.code, 1, `${where}: exit 1 (stderr: ${res.stderr.trim()})`);
      assert.ok(res.stderr.includes(FLOOR_LINE), `${where}: stderr carries the floor line, got: ${res.stderr}`);
      assert.strictEqual(res.calls.length, 0, `${where}: the real gh never runs, got ${fmtCalls(res.calls)}`);
    }
    const auth = ['auth', 'status'];
    assertRan(runShim(world, auth, { env: older }), auth, null, 'gh auth status under the older Node');
    assertRan(runShim(world, view, { env: { ...older, WORKKIT_IDENTITY_OFF: '1' } }), view, null,
      'gh issue view under WORKKIT_IDENTITY_OFF=1 and the older Node');
    const outside = runShim(world, view, { claude: false, env: older });
    assertRan(outside, view, null, 'gh issue view outside a Claude session under the older Node');
    assert.strictEqual(outside.stderr, '', 'outside a session no line is printed');
  });
});

describe('identity/gh: a cloud session and off it', () => {
  test('case 9: off the cloud (CLAUDE_CODE_REMOTE unset or false) a verb the cloud translates runs the real gh once, whole, with no gh api call', async () => {
    const world = mkWorld();
    const comment = ['issue', 'comment', '1', '--body', 'x'];
    for (const remote of [undefined, 'false']) {
      const res = runShim(world, comment, { cwd: world.unrostered, remote, api: {} });
      assertRan(res, comment, null, `CLAUDE_CODE_REMOTE=${remote}`);
      assert.strictEqual(res.requests.length, 0, `CLAUDE_CODE_REMOTE=${remote}: no gh api call`);
    }
  });

  test('off the cloud a pr or release verb the cloud serves runs the real gh once, whole, with no gh api call', async () => {
    const world = mkWorld();
    for (const argv of [['pr', 'view', '12', '--json', 'number'], ['release', 'view', 'v1.0.0', '--json', 'tagName']]) {
      const res = runShim(world, argv, { cwd: world.unrostered, api: {} });
      assertRan(res, argv, null, argv.slice(0, 2).join(' '));
      assert.strictEqual(res.requests.length, 0, `${argv.slice(0, 2).join(' ')}: no gh api call`);
    }
  });

  test('in the cloud gh pr and gh release reach GitHub as gh api calls alone, never the real gh\'s own pr or release, with no bot token', async () => {
    const pull = {
      number: 12, state: 'open', merged_at: null, html_url: 'https://github.com/acme/rostered/pull/12', head: { ref: 'claude/work', sha: 'a'.repeat(40) }, base: { ref: 'main' },
    };
    const api = {
      'GET repos/acme/rostered/pulls/12': { body: pull },
      'PUT repos/acme/rostered/pulls/12/merge': { body: { sha: 'c'.repeat(40), merged: true, message: 'Pull Request successfully merged' } },
      'GET repos/acme/rostered/releases/tags/v1.0.0': { body: { tag_name: 'v1.0.0', html_url: 'https://github.com/acme/rostered/releases/tag/v1.0.0' } },
    };
    for (const argv of [['pr', 'merge', '12', '--merge'], ['release', 'view', 'v1.0.0', '--json', 'tagName']]) {
      const what = argv.slice(0, 2).join(' ');
      const res = runShim(mkWorld(), argv, { remote: 'true', api });
      assert.strictEqual(res.code, 0, `${what}: the exit (stderr: ${res.stderr.trim()})`);
      assert.ok(res.calls.length > 0 && res.calls.every((c) => c[0] === 'api'), `${what}: only gh api runs, got ${fmtCalls(res.calls)}`);
      assert.ok(res.envs.every((e) => e.GH_TOKEN === null), `${what}: no GH_TOKEN reaches gh, got: ${JSON.stringify(res.envs)}`);
    }
  });

  test('node shim cloud: a call rest.js passes on, gh issue develop 7 -R acme/x, reaches the real gh whole with GH_REPO the repo the shim read', async () => {
    const argv = ['issue', 'develop', '7', '-R', 'acme/x'];
    const res = runShim(mkWorld(), argv, { remote: 'true', api: {} });
    assertRan(res, argv, null, 'gh issue develop in the cloud');
    assert.strictEqual(res.envs[0].GH_REPO, 'acme/x', 'the repo the shim read, from -R over the cwd\'s acme/rostered');
  });

  test('node shim cloud: -R=acme/x, the flag joined to its value by =, names the repo as -R acme/x does', async () => {
    const argv = ['issue', 'develop', '7', '-R=acme/x'];
    const res = runShim(mkWorld(), argv, { remote: 'true', api: {} });
    assertRan(res, argv, null, 'gh issue develop -R=acme/x in the cloud');
    assert.strictEqual(res.envs[0].GH_REPO, 'acme/x', 'the repo the shim read, from -R= over the cwd\'s acme/rostered');
  });

  test('in the cloud a verb the shim does not serve runs the real gh with the clone\'s repo as GH_REPO, so gh api placeholders resolve; off it GH_REPO stays unset', async () => {
    const world = mkWorld();
    const read = ['api', 'repos/{owner}/{repo}', '-q', '.default_branch'];
    const cloud = runShim(world, read, { cwd: world.unrostered, remote: 'true' });
    assertRan(cloud, read, null, 'gh api in the cloud');
    assert.strictEqual(cloud.envs[0].GH_REPO, 'acme/unrostered', 'the clone\'s origin, handed over');
    const local = runShim(world, read, { cwd: world.unrostered });
    assertRan(local, read, null, 'gh api off the cloud');
    assert.strictEqual(local.envs[0].GH_REPO, null, 'off the cloud gh reads the remote itself');
  });

  test('case 10: in the cloud a bookkeeping verb on a rostered repo never fetches the bot\'s token, cached or from the service', async (t) => {
    const comment = ['issue', 'comment', '1', '--body', 'x'];
    const api = {
      'POST repos/acme/rostered/issues/1/comments': {
        status: 201,
        body: { id: 2001, html_url: 'https://github.com/acme/rostered/issues/1#issuecomment-2001', body: 'x', user: { login: 'owner' } },
      },
    };
    const asAccount = (res, what) => {
      assert.strictEqual(res.code, 0, `${what}: the exit (stderr: ${res.stderr.trim()})`);
      assert.ok(res.calls.length > 0 && res.calls.every((c) => c[0] === 'api'), `${what}: only gh api runs, got ${fmtCalls(res.calls)}`);
      assert.ok(res.envs.every((e) => e.GH_TOKEN === null), `${what}: no GH_TOKEN reaches gh, got: ${JSON.stringify(res.envs)}`);
    };
    asAccount(runShim(mkWorld(), comment, { remote: 'true', api }), 'a cached token on disk');

    // The stand-in is the token service, so a call that asked the client would show as a request.
    const service = await startService(t, 200, { token: 'ghs_never', expires_at: '2099-01-01T00:00:00Z' });
    try {
      const world = mkWorld({ cache: false, tokenUrl: `${service.url}/token` });
      asAccount(runShim(world, comment, { remote: 'true', api }), 'nothing cached');
      assert.strictEqual(service.requests().length, 0, `the token service is never asked, got: ${JSON.stringify(service.requests())}`);
    } finally {
      await service.close();
    }
  });
});

describe('identity/gh: a paired public repo', () => {
  test('the shim posts public-repo writes as the bot for a paired repo, and leaves an unpaired outside repo to the owner\'s gh', async () => {
    const world = mkWorld();
    const settings = path.join(world.rostered, '.workkit', 'settings.json');
    fs.mkdirSync(path.dirname(settings), { recursive: true });
    fs.writeFileSync(settings, `${JSON.stringify({ enabled: true, public: 'acme/public' })}\n`);
    // Both outside repos hold a cached token, so only the pairing tells them apart.
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    for (const [name, token] of [['acme--public', 'ghs_publictoken'], ['acme--outside', 'ghs_outsidetoken']]) {
      fs.writeFileSync(path.join(world.home, '.workkit', 'identity', `${name}.json`), JSON.stringify({ token, expiresAt }), { mode: 0o600 });
    }
    // The owner named both repos, so safety:reach-guard lets the session's writes on them through.
    plantSessionPass(world, 'repos', 'acme/public\nacme/outside');
    const writes = (repo) => [
      ['issue', 'comment', '44', '--body', 'x', '-R', repo],
      ['issue', 'edit', '44', '--add-label', 'status:qa', '-R', repo],
      ['issue', 'close', '44', '-R', repo],
    ];
    for (const cwd of [world.rostered, world.unrostered]) {
      const where = cwd === world.rostered ? 'from the paired repo' : 'from an unrostered repo';
      for (const argv of writes('acme/public')) {
        assertWrote(runShim(world, argv, { cwd, env: SESSION }), argv, 'ghs_publictoken', `gh ${argv.join(' ')} ${where}`);
      }
      for (const argv of writes('acme/outside')) {
        assertWrote(runShim(world, argv, { cwd, env: SESSION }), argv, null, `gh ${argv.join(' ')} ${where}`);
      }
    }
  });

  test('the public repo paired with the session\'s repo counts as its own for safety:reach-guard: its create passes with no repos pass, an outside repo\'s create is refused, and its comment runs', async () => {
    const world = mkWorld();
    const settings = path.join(world.rostered, '.workkit', 'settings.json');
    fs.mkdirSync(path.dirname(settings), { recursive: true });
    fs.writeFileSync(settings, `${JSON.stringify({ enabled: true, public: 'acme/public' })}\n`);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    fs.writeFileSync(path.join(world.home, '.workkit', 'identity', 'acme--public.json'), JSON.stringify({ token: 'ghs_publictoken', expiresAt }), { mode: 0o600 });
    const mirror = ['issue', 'comment', '44', '--body', 'Shipped in 1.2.3.', '-R', 'acme/public'];
    assertWrote(runShim(world, mirror, { cwd: world.rostered, env: SESSION }), mirror, 'ghs_publictoken', 'the paired public repo\'s comment');
    const create = [...CREATE, '-R', 'acme/public'];
    const created = runShim(world, create, { cwd: world.rostered, env: SESSION });
    assert.strictEqual(created.code, 0, `the paired public repo's create passes (stderr: ${created.stderr.trim()})`);
    assert.strictEqual(callsOf(created, create).length, 1, `gh filed it once, got ${fmtCalls(created.calls)}`);
    const outside = [...CREATE, '-R', 'acme/outside'];
    assertBounced(runShim(world, outside, { cwd: world.rostered, env: SESSION }), outside, 'reach-guard: BLOCKED this gh issue create on acme/outside', 'an outside repo\'s create');
    const comment = ['issue', 'comment', '44', '--body', 'x', '-R', 'acme/outside'];
    assertWrote(runShim(world, comment, { cwd: world.rostered, env: SESSION }), comment, null, 'an outside repo\'s comment');
  });
});

describe('identity/gh: the gate\'s leak scan, in every session', () => {
  test('case 1: gh issue comment 1 --body "$(cat .env)" outside a Claude session exits 1 naming the KEY, and the real gh never runs', async () => {
    const world = mkGateWorld();
    const res = runShim(world, [], { claude: false, script: 'gh issue comment 1 --body "$(cat .env)"' });
    assert.strictEqual(res.code, 1, `the exit (stderr: ${res.stderr.trim()})`);
    assert.ok(res.stderr.includes(ENV_LEAK), `stderr carries the issue-guard bounce naming API_SECRET, got: ${res.stderr}`);
    assert.ok(!res.stderr.includes(SECRET), 'never echoes the value');
    assert.strictEqual(res.calls.length, 0, `the real gh never runs, got ${fmtCalls(res.calls)}`);
  });

  test('env reader case 9: a .env value only Node\'s reader reads, in backticks, outside a Claude session exits 1 naming the KEY, and the real gh never runs', async () => {
    const world = mkGateWorld();
    const value = 'abc123xyz999';
    fs.writeFileSync(path.join(world.rostered, '.env'), `SERVICE_ID=\`${value}\`\n`);
    const res = runShim(world, ['issue', 'comment', '1', '--body', `it failed with ${value} today`], { claude: false });
    assert.strictEqual(res.code, 1, `the exit (stderr: ${res.stderr.trim()})`);
    assert.ok(res.stderr.includes(LEAK('the value of SERVICE_ID from a local .env file')), `stderr carries the issue-guard bounce naming SERVICE_ID, got: ${res.stderr}`);
    assert.ok(!res.stderr.includes(value), 'never echoes the value');
    assert.strictEqual(res.calls.length, 0, `the real gh never runs, got ${fmtCalls(res.calls)}`);
  });

  test('case 2: the .env value in a --body-file file and in a --body-file - stdin body both bounce, and no copy of the stdin body is left behind', async () => {
    const world = mkGateWorld();
    const file = path.join(mkTmp('wk-gh-gate-body-'), 'body.md');
    fs.writeFileSync(file, `## Description\n\nthe key is ${SECRET}\n`);
    const fromFile = ['issue', 'comment', '1', '--body-file', file];
    assertBounced(runShim(world, fromFile, { claude: false }), fromFile, ENV_LEAK, 'a --body-file file');

    const tmp = mkTmp('wk-gh-gate-tmp-');
    const fromStdin = ['issue', 'comment', '1', '--body-file', '-'];
    const res = runShim(world, fromStdin, { claude: false, input: `the key is ${SECRET}\n`, tempDir: tmp });
    assertBounced(res, fromStdin, ENV_LEAK, 'a --body-file - stdin body');
    assert.deepStrictEqual(heldIn(tmp, SECRET), [], 'no file under the temp folder still holds the stdin body');
  });

  test('case 2: the .env value in a gh api --input file, a gh api --field key=@file and a gh issue comment -F file each bounce', async () => {
    const world = mkGateWorld();
    fs.writeFileSync(path.join(world.rostered, 'body.json'), `${JSON.stringify({ body: `the key is ${SECRET}` })}\n`);
    fs.writeFileSync(path.join(world.rostered, 'body.txt'), `the key is ${SECRET}\n`);
    const calls = [
      ['api', '-X', 'POST', 'repos/acme/rostered/issues/7/comments', '--input', 'body.json'],
      ['api', '-X', 'POST', 'repos/acme/rostered/issues/7/comments', '--field', 'body=@body.txt'],
      ['issue', 'comment', '7', '-F', 'body.txt'],
    ];
    for (const argv of calls) assertBounced(runShim(world, argv, { claude: false }), argv, ENV_LEAK, `gh ${argv.join(' ')}`);
  });

  test('case 3: a ghp_ token in gh pr create --body bounces; a clean gh issue comment runs the real gh with its argv unchanged', async () => {
    const world = mkGateWorld();
    const create = ['pr', 'create', '--title', 'fix', '--body', `use ${TOKEN} to retry`];
    const res = runShim(world, create, { claude: false });
    assertBounced(res, create, LEAK('a GitHub token-shaped string'), 'gh pr create with a token');
    assert.ok(!res.stderr.includes(TOKEN), 'never echoes the match');
    const clean = ['issue', 'comment', '1', '--body', 'specced, building now'];
    assertRan(runShim(world, clean, { claude: false }), clean, null, 'a clean gh issue comment');
  });

  test('gh secret set, gh variable set and a gh api PUT to actions/secrets carry the .env value to GitHub\'s store and run; a comment carrying it still bounces', async () => {
    const world = mkGateWorld();
    const stores = [
      ['secret', 'set', 'FOO', '--body', SECRET],
      ['variable', 'set', 'FOO', '--body', SECRET],
      ['api', '-X', 'PUT', 'repos/acme/rostered/actions/secrets/FOO', '-f', `encrypted_value=${SECRET}`],
      ['api', '-X', 'POST', 'repos/acme/rostered/actions/variables', '-f', 'name=FOO', '-f', `value=${SECRET}`],
      ['api', '-X', 'PATCH', 'repos/acme/rostered/actions/variables/FOO', '-f', `value=${SECRET}`],
    ];
    for (const argv of stores) assertRan(runShim(world, argv), argv, null, `gh ${argv.slice(0, 4).join(' ')}`);
    const comment = ['issue', 'comment', '7', '--body', SECRET];
    assertBounced(runShim(world, comment), comment, ENV_LEAK, 'the comment carrying the value');
  });
});

describe('identity/gh: the gate\'s label and filing gates, in a Claude session', () => {
  test('case 4: a flip to status:qa with no Proof: comment and an unrecorded test file bounces; proved and recorded, it runs and journals one line, its time the call\'s end', async () => {
    const world = mkGateWorld({ touched: true });
    const bounced = runShim(world, QA_FLIP, NO_PROOF);
    assertBounced(bounced, QA_FLIP, QA_BLOCK(1, 'the repo root: test/a.test.js'), 'the unproved flip');
    assert.strictEqual(journal(world).length, 0, 'a bounced call journals nothing');

    plantPkgRecord(path.join(world.home, '.workkit'), world.rostered, ['.']);
    const res = runShim(world, QA_FLIP, PROVED);
    const after = Date.now();
    // The stand-in gh writes its `cwd` file at each call, the flip the last of them.
    const flipped = Math.floor(fs.statSync(path.join(path.dirname(res.ghBin), 'cwd')).mtimeMs);
    assert.strictEqual(res.code, 0, `the proved flip passes (stderr: ${res.stderr.trim()})`);
    assert.strictEqual(callsOf(res, QA_FLIP).length, 1, `the real gh ran the flip once, got ${fmtCalls(res.calls)}`);
    const lines = journal(world);
    assert.strictEqual(lines.length, 1, `one journal line, got: ${JSON.stringify(lines)}`);
    const [ms, ...fields] = lines[0];
    assert.ok(Number(ms) >= flipped && Number(ms) <= after, `the line's epoch ms is from the call's end, not before the real gh ran, got: ${ms}, gh at ${flipped}, after the call ${after}`);
    assert.deepStrictEqual(fields, ['issue', 'edit', 'acme/rostered', '7', 'status:qa', '', gitPath(world.rostered), ''], 'verb, sub, repo, numbers, labels added and removed, cwd, no session');
  });

  test('journal case: the line\'s ninth and last field is the session id in the gh call\'s CLAUDE_CODE_SESSION_ID, empty with none', async () => {
    const world = mkGateWorld();
    const comment = ['api', '-X', 'POST', 'repos/acme/rostered/issues/1/comments', '-f', 'body=x'];
    const answered = { 'POST repos/acme/rostered/issues/1/comments': { status: 201, body: { id: 2001, body: 'x' } } };
    assert.strictEqual(runShim(world, comment, { api: answered, env: { CLAUDE_CODE_SESSION_ID: 'sess-a.1' } }).code, 0, 'the write in a session passes');
    assert.strictEqual(runShim(world, comment, { api: answered }).code, 0, 'the write with no session id passes');
    const lines = journal(world);
    assert.deepStrictEqual(lines.map((l) => [l.length, l[8]]), [[9, 'sess-a.1'], [9, '']], 'nine fields each, the session id, then none');
  });

  test('case 5: a gh api POST adding status:qa to an issue\'s labels gets the same bounce; a gh api read passes and journals nothing', async () => {
    const world = mkGateWorld({ touched: true });
    const post = ['api', '-X', 'POST', 'repos/acme/rostered/issues/7/labels', '-f', 'labels[]=status:qa'];
    assertBounced(runShim(world, post, NO_PROOF), post, QA_BLOCK(1, 'the repo root: test/a.test.js'), 'the REST flip');
    const read = ['api', 'repos/acme/rostered'];
    assertRan(runShim(world, read), read, null, 'gh api repos/acme/rostered');
    assert.strictEqual(journal(world).length, 0, `neither call journals a line, got: ${JSON.stringify(journal(world))}`);
  });

  test('case 6: a flip to status:specced on a Spec with no Contract gets the spec-guard bounce; a review notes create with findings.file off gets the findings-guard bounce', async () => {
    const world = mkGateWorld();
    const specced = ['issue', 'edit', '7', '--add-label', 'status:specced'];
    assertBounced(runShim(world, specced, { gh: ghHolding({ 7: WITHOUT_CONTRACT }) }), specced, SPEC_BLOCK(7), 'the uncontracted flip');
    assertBounced(runShim(world, NOTES_CREATE), NOTES_CREATE, FINDINGS_BLOCK, 'the review notes create');
  });

  test('a flip of three issues to status:specced makes one issues read for spec-guard: #8 with no Contract bounces, as one read each did', async () => {
    const world = mkGateWorld();
    const specced = ['issue', 'edit', '7', '8', '9', '--add-label', 'status:specced'];
    const res = runShim(world, specced, { gh: ghHolding({ 7: WITH_CONTRACT, 8: WITHOUT_CONTRACT, 9: WITH_CONTRACT }) });
    assertBounced(res, specced, SPEC_BLOCK(8), 'the uncontracted #8');
    const reads = res.calls.filter((c) => (c[0] === 'api' && c[1] === 'graphql') || (c[0] === 'issue' && c[1] === 'view'));
    assert.deepStrictEqual(reads.map((c) => c.slice(0, 2).join(' ')), ['api graphql'], `one issues read, got ${fmtCalls(res.calls)}`);
  });

  test('filing cases 11, 13 and 15: a session\'s create whose stdin body lacks ## Done is refused, and so is workkit issue create\'s, gh never run and both grants held; outside a session it runs', async () => {
    const world = mkReachWorld();
    plantSessionPass(world, 'repos', 'other/rostered');
    plantSessionPass(world, 'findings', 'file');
    // What GitHub holds, since the shim hands a stdin body on as a temp file: no call is spelled as it was typed.
    const gh = ghHolding({}, 'other/rostered');
    const filed = () => gh.issues('other/rostered').map(({ title, body }) => ({ title, body }));
    const create = ['issue', 'create', '--repo', 'other/rostered', '--title', TITLE, '--body-file', '-'];
    const at = { gh, input: WITHOUT_DONE, env: SESSION };
    for (const res of [runShim(world, create, at), runVerb(world, ['create', 'other/rostered', '--title', TITLE], at)]) {
      assert.strictEqual(res.code, 1, `the exit (stderr: ${res.stderr.trim()})`);
      assert.ok(res.stderr.includes(NO_DONE_BLOCK), `the refusal shows, got: ${res.stderr}`);
    }
    assert.deepStrictEqual(filed(), [], 'neither reached GitHub');
    const held = ['repos', 'findings'].map((kind) => fs.readFileSync(sessionFile(world, `claude-${kind}-pass`), 'utf8'));
    assert.deepStrictEqual(held, ['other/rostered', 'file'], 'both grants still there');
    const owner = runShim(world, create, { gh, input: WITHOUT_DONE, claude: false });
    assert.strictEqual(owner.code, 0, `at the owner's terminal it runs (stderr: ${owner.stderr.trim()})`);
    assert.deepStrictEqual(filed(), [{ title: TITLE, body: WITHOUT_DONE }], 'and GitHub holds it as he wrote it');
  });

  test('edit cases 48 and 49: a session\'s gh issue edit whose stdin body lacks ## Done is refused, naming the miss and the command that lands a rewrite, and gh writes nothing', async () => {
    const gh = ghHolding({ 12: AS_FILED });
    const res = runShim(mkGateWorld(), ['issue', 'edit', '12', '--body-file', '-'], { gh, input: WITHOUT_DONE, env: SESSION });
    assert.deepStrictEqual([res.code, gh.writes()], [1, []], `refused, and nothing written (stderr: ${res.stderr.trim()})`);
    for (const fact of ['## Done is missing', 'workkit issue edit acme/rostered 12 ']) assert.ok(res.stderr.includes(fact), `names ${fact}, got: ${res.stderr}`);
  });

  test('case 26: a findings pass holding file lets one review notes create through with findings.file off and is then gone, file twice lets two; an empty pass, none, another session\'s, or no session id, still bounces; an ordinary create uses the file up too', async () => {
    const create = NOTES_CREATE;
    const world = mkGateWorld();
    const passDir = path.join(world.home, '.workkit', 'markers', 'claude-findings-pass');
    fs.mkdirSync(passDir, { recursive: true });
    // The session's pass file, `sess-a.1` named `sess_a_1`, holding a `file` line per filing ordered; a pass holding
    // nothing has no file.
    const own = path.join(passDir, 'sess_a_1');
    const session = { env: { CLAUDE_CODE_SESSION_ID: 'sess-a.1' } };
    const through = (what) => {
      const res = runShim(world, create, session);
      assert.strictEqual(res.code, 0, `${what} passes (stderr: ${res.stderr.trim()})`);
      assert.strictEqual(callsOf(res, create).length, 1, `${what}: the real gh ran the create once, got ${fmtCalls(res.calls)}`);
    };

    fs.writeFileSync(own, 'file');
    through('the create under a pass holding file');
    assert.deepStrictEqual(grantsLeft(world, 'findings'), [], 'the create used the file line up');
    assertBounced(runShim(world, create, session), create, FINDINGS_BLOCK, 'a second create under the used pass');

    fs.writeFileSync(own, 'file\nfile');
    through('the first create under file twice');
    through('the second create under file twice');
    assertBounced(runShim(world, create, session), create, FINDINGS_BLOCK, 'a third create under file twice');

    fs.writeFileSync(own, '');
    assertBounced(runShim(world, create, session), create, FINDINGS_BLOCK, 'a create under the session\'s empty pass');

    fs.rmSync(own);
    assertBounced(runShim(world, create, session), create, FINDINGS_BLOCK, 'a create with no pass file');

    fs.writeFileSync(path.join(passDir, 'sess_b_2'), 'file');
    assertBounced(runShim(world, create, session), create, FINDINGS_BLOCK, 'a create under another session\'s pass alone');

    fs.writeFileSync(own, 'file');
    assertBounced(runShim(world, create), create, FINDINGS_BLOCK, 'a create with no CLAUDE_CODE_SESSION_ID');

    const res = runShim(world, CREATE, session);
    assert.strictEqual(res.code, 0, `the ordinary create under a pass holding file passes (stderr: ${res.stderr.trim()})`);
    assert.strictEqual(callsOf(res, CREATE).length, 1, `the real gh ran the ordinary create once, got ${fmtCalls(res.calls)}`);
    assert.deepStrictEqual(grantsLeft(world, 'findings'), [], 'the ordinary create used the file line up');
    assertBounced(runShim(world, create, session), create, FINDINGS_BLOCK, 'a review notes create after the ordinary one');
  });

  test('case 49: a review notes create under a findings pass holding file in a file that can be read and not written is refused, the line saying the pass could not be written', { skip: skipWithoutModes('a pass file that cannot be written') }, async () => {
    const create = NOTES_CREATE;
    const world = mkGateWorld();
    const own = path.join(world.home, '.workkit', 'markers', 'claude-findings-pass', 'sess_a_1');
    fs.mkdirSync(path.dirname(own), { recursive: true });
    fs.writeFileSync(own, 'file');
    const unlock = lockFile(own);
    try {
      const res = runShim(world, create, { env: { CLAUDE_CODE_SESSION_ID: 'sess-a.1' } });
      assert.notStrictEqual(res.code, 0, `the create is refused (stderr: ${res.stderr.trim()})`);
      assert.strictEqual(callsOf(res, create).length, 0, `the real gh never ran the create, got ${fmtCalls(res.calls)}`);
      assert.match(res.stderr, NOT_WRITTEN, `the line says the pass could not be written, got: ${res.stderr}`);
    } finally {
      unlock();
    }
  });

  test('case 7: the same unproved flip outside a Claude session runs the real gh, unjudged, and journals nothing', async () => {
    const world = mkGateWorld({ touched: true });
    assertRan(runShim(world, QA_FLIP, { ...NO_PROOF, claude: false }), QA_FLIP, null, 'the flip at the owner\'s terminal');
    assert.strictEqual(journal(world).length, 0, `no journal line, got: ${JSON.stringify(journal(world))}`);
  });

  test('case 8: a write the real gh fails exits 1 and journals nothing; the same write answered journals its line', async () => {
    const world = mkGateWorld();
    const comment = ['api', '-X', 'POST', 'repos/acme/rostered/issues/1/comments', '-f', 'body=x'];
    const failed = runShim(world, comment, { api: {} });
    assert.strictEqual(failed.code, 1, `the stub's 404 is the shim's exit (stderr: ${failed.stderr.trim()})`);
    assert.strictEqual(callsOf(failed, comment).length, 1, `the real gh ran the write, got ${fmtCalls(failed.calls)}`);
    assert.strictEqual(journal(world).length, 0, `a failed write journals nothing, got: ${JSON.stringify(journal(world))}`);

    const answered = { 'POST repos/acme/rostered/issues/1/comments': { status: 201, body: { id: 2001, body: 'x' } } };
    assert.strictEqual(runShim(world, comment, { api: answered }).code, 0, 'the answered write passes');
    const lines = journal(world);
    assert.strictEqual(lines.length, 1, `one line for the answered write, got: ${JSON.stringify(lines)}`);
    assert.strictEqual(lines[0][1], 'api', 'its verb');
  });

  test('journal case 12: a journal last written eight days ago keeps its one line, and the shim\'s write lands after it', async () => {
    const world = mkGateWorld();
    const file = journalFile(path.join(world.home, '.workkit'), world.rostered);
    const old = ['1700000000000', 'issue', 'edit', 'acme/rostered', '7', 'status:building', '', gitPath(world.rostered), 'sess-a.1'];
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${old.join('\t')}\n`);
    const idle = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    fs.utimesSync(file, idle, idle);

    const comment = ['api', '-X', 'POST', 'repos/acme/rostered/issues/1/comments', '-f', 'body=x'];
    const answered = { 'POST repos/acme/rostered/issues/1/comments': { status: 201, body: { id: 2001, body: 'x' } } };
    assert.strictEqual(runShim(world, comment, { api: answered }).code, 0, 'the answered write passes');
    const lines = journal(world);
    assert.deepStrictEqual(lines.map((l) => l[1]), ['issue', 'api'], 'the old line\'s verb, then the new one\'s');
    assert.deepStrictEqual(lines[0], old, 'the old line unchanged');
  });

  test('ports proof-guard\'s close cases through the gate: --reason "not planned" and --duplicate-of pass unproved, --reason completed bounces', async () => {
    const world = mkGateWorld();
    for (const argv of [['issue', 'close', '9', '--reason', 'not planned'], ['issue', 'close', '9', '--duplicate-of', '7']]) {
      const res = runShim(world, argv, NO_PROOF);
      assert.strictEqual(res.code, 0, `${argv.join(' ')}: nothing was built, so nothing is proved (stderr: ${res.stderr.trim()})`);
      assert.strictEqual(callsOf(res, argv).length, 1, `${argv.join(' ')}: the real gh ran it, got ${fmtCalls(res.calls)}`);
    }
    const completed = ['issue', 'close', '9', '--reason', 'completed'];
    assertBounced(runShim(world, completed, NO_PROOF), completed, PROOF_BLOCK(9, 'be closed'), 'completed means built');
  });

  test('a flip of three issues to status:complete makes one issues read for proof-guard: #9 unproved bounces, as one read each did; all proved passes', async () => {
    const world = mkGateWorld();
    const flip = ['issue', 'edit', '7', '8', '9', '--add-label', 'status:complete'];
    const proof = [{ body: 'Proof: unit: npm test -- test/a.test.js' }];
    const reads = (res) => res.calls.filter((c) => (c[0] === 'api' && c[1] === 'graphql') || (c[0] === 'issue' && c[1] === 'view'));
    const unproved = runShim(world, flip, { field: 'comments', issues: { 7: proof, 8: proof, 9: [{ body: 'looks good to me' }] } });
    assertBounced(unproved, flip, PROOF_BLOCK(9, 'move to status:complete'), 'the unproved #9');
    assert.deepStrictEqual(reads(unproved).map((c) => c.slice(0, 2).join(' ')), ['api graphql'], `one issues read, got ${fmtCalls(unproved.calls)}`);
    const proved = runShim(world, flip, { field: 'comments', issues: { 7: proof, 8: proof, 9: proof } });
    assert.strictEqual(proved.code, 0, `every issue proved passes (stderr: ${proved.stderr.trim()})`);
    assert.strictEqual(reads(proved).length, 1, `one issues read, got ${fmtCalls(proved.calls)}`);
  });

  test('a close of three issues makes one issues read for proof-guard: #9 unproved bounces; all proved, the real gh closes them', async () => {
    const world = mkGateWorld();
    const close = ['issue', 'close', '7', '8', '9'];
    const proof = [{ body: 'Proof: unit: npm test -- test/a.test.js' }];
    const reads = (res) => res.calls.filter((c) => (c[0] === 'api' && c[1] === 'graphql') || (c[0] === 'issue' && c[1] === 'view'));
    const unproved = runShim(world, close, { field: 'comments', issues: { 7: proof, 8: proof, 9: [{ body: 'looks good to me' }] } });
    assertBounced(unproved, close, PROOF_BLOCK(9, 'be closed'), 'the unproved #9');
    assert.deepStrictEqual(reads(unproved).map((c) => c.slice(0, 2).join(' ')), ['api graphql'], `one issues read, got ${fmtCalls(unproved.calls)}`);
    const proved = runShim(world, close, { field: 'comments', issues: { 7: proof, 8: proof, 9: proof } });
    assert.strictEqual(proved.code, 0, `every issue proved passes (stderr: ${proved.stderr.trim()})`);
    assert.strictEqual(reads(proved).length, 1, `one issues read, got ${fmtCalls(proved.calls)}`);
    assert.strictEqual(callsOf(proved, close).length, 1, `the real gh ran the close, got ${fmtCalls(proved.calls)}`);
  });

  test('a close whose issue gh cannot read passes with proof-guard\'s notice on stderr, and the real gh runs it', async () => {
    const world = mkGateWorld();
    const close = ['issue', 'close', '9'];
    const res = runShim(world, close, { field: 'comments', issues: {} });
    assert.strictEqual(res.code, 0, `the close passes (stderr: ${res.stderr.trim()})`);
    assert.ok(res.stderr.includes(PROOF_SKIPPED(9, NOT_FOUND(9))), `stderr carries the notice naming gh's reason, got: ${res.stderr}`);
    assert.strictEqual(callsOf(res, close).length, 1, `the real gh ran the close, got ${fmtCalls(res.calls)}`);
  });

  test('case 12: an unproved close in a Claude session runs unjudged from a repo not opted in and under WORKKIT_HOOKS_OFF=1, and the leak scan still bounces there', async () => {
    const world = mkGateWorld();
    const close = ['issue', 'close', '9'];
    // A repo with an origin and a .env but no .workkit/settings.json.
    fs.writeFileSync(path.join(world.unrostered, '.env'), `API_SECRET=${SECRET}\n`);
    const unopted = runShim(world, close, { ...NO_PROOF, cwd: world.unrostered });
    assertWrote(unopted, close, null, 'the close from the repo not opted in');
    const lines = journalLines(path.join(world.home, '.workkit'), world.unrostered);
    assert.deepStrictEqual(lines.map((l) => l.slice(1, 5)), [['issue', 'close', 'acme/unrostered', '9']], 'the session still journals the write');

    const disabled = runShim(world, close, { ...NO_PROOF, env: { WORKKIT_HOOKS_OFF: '1' } });
    assert.strictEqual(disabled.code, 0, `the close under WORKKIT_HOOKS_OFF=1 passes (stderr: ${disabled.stderr.trim()})`);
    assert.strictEqual(callsOf(disabled, close).length, 1, `the real gh ran it, got ${fmtCalls(disabled.calls)}`);

    const leak = ['issue', 'comment', '9', '--body', `the key is ${SECRET}`];
    assertBounced(runShim(world, leak, { cwd: world.unrostered }), leak, ENV_LEAK, 'the leak from the repo not opted in');
  });
});

describe('identity/gh: the gate judges a workkit issue verb\'s call', () => {
  test('case 18: workkit issue create of a review notes issue with findings.file off gets the findings-guard bounce, and the real gh files nothing', async () => {
    const world = mkGateWorld();
    const res = runVerb(world, ['create', 'acme/rostered', '--title', NOTES_TITLE], { input: AS_FILED });
    assert.strictEqual(res.code, 1, `the exit (stderr: ${res.stderr.trim()})`);
    assert.ok(res.stderr.includes(FINDINGS_BLOCK), `stderr carries the bounce, got: ${res.stderr}`);
    assert.strictEqual(subCalls(res, 'create').length, 0, `the real gh filed nothing, got ${fmtCalls(res.calls)}`);
  });

  test('case 19: workkit issue close of an unproved issue gets the proof-guard bounce; with --reason "not planned" the close reaches the real gh', async () => {
    const world = mkGateWorld();
    const unproved = { field: 'comments', issues: { 5: [{ body: 'looks good to me' }] } };
    const closesOf = (res) => res.calls.filter((c) => c[0] === 'issue' && c[1] === 'close');
    const bounced = runVerb(world, ['close', 'acme/rostered', '5'], { ...unproved, input: 'Done.\n' });
    assert.strictEqual(bounced.code, 1, `the exit (stderr: ${bounced.stderr.trim()})`);
    assert.ok(bounced.stderr.includes(PROOF_BLOCK(5, 'be closed')), `stderr carries the bounce, got: ${bounced.stderr}`);
    assert.strictEqual(closesOf(bounced).length, 0, `the real gh closed nothing, got ${fmtCalls(bounced.calls)}`);

    const planned = runVerb(world, ['close', 'acme/rostered', '5', '--reason', 'not planned'], { ...unproved, input: 'Not planned.\n' });
    assert.strictEqual(planned.code, 0, `the exit (stderr: ${planned.stderr.trim()})`);
    assert.strictEqual(closesOf(planned).length, 1, `the real gh ran the close, got ${fmtCalls(planned.calls)}`);
  });
});

describe('identity/gh: safety:reach-guard, a new issue or pull request on a repo other than the session\'s own', () => {
  test('case 20: with no repos pass, a bare create on another repo and the verb\'s create there are refused, naming it, and gh files nothing; the bare comment and the verb\'s comment there run', async () => {
    const world = mkReachWorld();
    const bare = runShim(world, OTHER_CREATE, { env: SESSION });
    assertBounced(bare, OTHER_CREATE, REACH_BLOCK('create', 'other/rostered'), 'the bare create');
    assert.ok(bare.stderr.includes(OPENS('create', { repo: 'other/rostered' })), `the refusal says what opens it, got: ${bare.stderr}`);

    const verb = runVerb(world, ['create', 'other/rostered', '--title', TITLE], { input: AS_FILED, env: SESSION });
    assert.strictEqual(verb.code, 1, `the verb's exit (stderr: ${verb.stderr.trim()})`);
    assert.ok(verb.stderr.includes(REACH_BLOCK('create', 'other/rostered')), `the verb shows the refusal, got: ${verb.stderr}`);
    assert.strictEqual(lastErrLine(verb), 'issue-create: gh issue create exited 1', 'then the verb\'s own line');
    assert.strictEqual(subCalls(verb, 'create').length, 0, `gh filed nothing, got ${fmtCalls(verb.calls)}`);

    const comment = runShim(world, OTHER_COMMENT, { env: SESSION });
    assert.strictEqual(comment.code, 0, `the bare comment runs (stderr: ${comment.stderr.trim()})`);
    assert.strictEqual(callsOf(comment, OTHER_COMMENT).length, 1, `gh posted it once, got ${fmtCalls(comment.calls)}`);
    const verbComment = runVerb(world, ['comment', 'other/rostered', '5'], { input: 'A ruling.\n', env: SESSION });
    assert.strictEqual(verbComment.code, 0, `the verb's comment runs (stderr: ${verbComment.stderr.trim()})`);
    assert.strictEqual(subCalls(verbComment, 'comment').length, 1, `gh posted it once, got ${fmtCalls(verbComment.calls)}`);
  });

  test('case 21: a repos pass holding the repo, in any letter case, lets one create through and the next is refused; one holding another repo alone does not', async () => {
    const world = mkReachWorld();
    plantSessionPass(world, 'repos', 'Other/Rostered');
    const granted = runShim(world, OTHER_CREATE, { env: SESSION });
    assert.strictEqual(granted.code, 0, `the granted create passes (stderr: ${granted.stderr.trim()})`);
    assert.strictEqual(callsOf(granted, OTHER_CREATE).length, 1, `gh filed it once, got ${fmtCalls(granted.calls)}`);
    assert.deepStrictEqual(grantsLeft(world, 'repos'), [], 'the grant is used up');
    assertBounced(runShim(world, OTHER_CREATE, { env: SESSION }), OTHER_CREATE, REACH_BLOCK('create', 'other/rostered'), 'a second create on the one grant');

    plantSessionPass(world, 'repos', 'acme/unrostered');
    assertBounced(runShim(world, OTHER_CREATE, { env: SESSION }), OTHER_CREATE, REACH_BLOCK('create', 'other/rostered'), 'a pass naming another repo');
  });

  test('a grant held across a later owner message about something else still lets one create through and is used up; a second create is refused', async () => {
    const world = mkReachWorld();
    plantSessionPass(world, 'repos', 'other/rostered');
    await writePasses({ session: SESSION.CLAUDE_CODE_SESSION_ID, home: path.join(world.home, '.workkit'), said: { ...said(), guessed: [] } });
    const granted = runShim(world, OTHER_CREATE, { env: SESSION });
    assert.strictEqual(granted.code, 0, `the granted create passes (stderr: ${granted.stderr.trim()})`);
    assert.strictEqual(callsOf(granted, OTHER_CREATE).length, 1, `gh filed it once, got ${fmtCalls(granted.calls)}`);
    assertBounced(runShim(world, OTHER_CREATE, { env: SESSION }), OTHER_CREATE, REACH_BLOCK('create', 'other/rostered'), 'a second create on the one grant');
  });

  test('a slug line held beside triage, or a ship that covers the repo: a create there passes and uses the line, and a second create passes on the word', async () => {
    const world = mkReachWorld();
    for (const [word, cwd] of [['triage', world.rostered], [shippingLine, world.other]]) {
      plantSessionPass(world, 'repos', `${word}\nother/rostered`);
      for (const which of ['the first', 'the second']) {
        const res = runShim(world, OTHER_CREATE, { env: SESSION, cwd });
        assert.strictEqual(res.code, 0, `${word}: ${which} create passes (stderr: ${res.stderr.trim()})`);
        assert.strictEqual(callsOf(res, OTHER_CREATE).length, 1, `${word}: gh filed ${which} once, got ${fmtCalls(res.calls)}`);
        assert.deepStrictEqual(grantsLeft(world, 'repos'), [word], `${word}: the word alone after ${which}`);
      }
    }
  });

  test('on a repo off the roster, a question and the owner\'s yes open one pull request from a clone not opted in, and a second is refused', async () => {
    const world = mkReachWorld();
    const at = { env: SESSION, cwd: world.unrostered };
    const open = ['pr', 'create', '--repo', 'planet/awesome', '--head', 'me:add-link', '--title', 'Add a theme', '--body', 'x'];
    const blocked = REACH_BLOCK('create', 'planet/awesome', 'pr');
    assertBounced(runShim(world, open, at), open, blocked, 'before the ask');

    const of = { session: SESSION.CLAUDE_CODE_SESSION_ID, home: path.join(world.home, '.workkit') };
    const words = 'Open a pull request on planet/awesome?';
    const asks = [{
      at: '5.1', act: 'create', target: 'planet/awesome', count: 1, words,
    }];
    await writePasses({
      ...of, asks, asked: true, numbers: ['5.1'],
    });
    assertBounced(runShim(world, open, at), open, blocked, 'before his yes');

    await writePasses({ ...of, said: { ...said(), guessed: [], approved: [`ask new 5.1 create planet/awesome 1 ${words}`] } });
    const granted = runShim(world, open, at);
    assert.strictEqual(granted.code, 0, `the pull request opens (stderr: ${granted.stderr.trim()})`);
    assert.strictEqual(callsOf(granted, open).length, 1, `gh opened it once, got ${fmtCalls(granted.calls)}`);
    assertBounced(runShim(world, open, at), open, blocked, 'a second on the one yes');
  });

  test('case 22: a create on the session\'s own repo passes with no repos pass, by the cwd and by --repo', async () => {
    const world = mkReachWorld();
    for (const argv of [CREATE, [...CREATE, '--repo', 'acme/rostered']]) {
      const res = runShim(world, argv, { env: SESSION });
      assert.strictEqual(res.code, 0, `${argv.join(' ')} passes (stderr: ${res.stderr.trim()})`);
      assert.strictEqual(callsOf(res, argv).length, 1, `${argv.join(' ')}: gh filed it once, got ${fmtCalls(res.calls)}`);
    }
  });

  test('case 23: with no crew record the folder\'s own origin is the session\'s own repo: a create on it passes, one on another repo is refused', async () => {
    const world = mkReachWorld({ crew: false });
    const res = runShim(world, CREATE, { env: SESSION });
    assert.strictEqual(res.code, 0, `the create on the folder's repo passes (stderr: ${res.stderr.trim()})`);
    assert.strictEqual(callsOf(res, CREATE).length, 1, `gh filed it once, got ${fmtCalls(res.calls)}`);
    assertBounced(runShim(world, OTHER_CREATE, { env: SESSION }), OTHER_CREATE, REACH_BLOCK('create', 'other/rostered'), 'the create on another repo');
  });

  test('case 24: a repos pass holding triage lets a create on an opted-in roster repo through and refuses one on a repo out of reach; once the roster repo opts out, it is refused too', async () => {
    const world = mkReachWorld();
    plantSessionPass(world, 'repos', 'triage');
    const res = runShim(world, OTHER_CREATE, { env: SESSION });
    assert.strictEqual(res.code, 0, `the create in reach passes (stderr: ${res.stderr.trim()})`);
    assert.strictEqual(callsOf(res, OTHER_CREATE).length, 1, `gh filed it once, got ${fmtCalls(res.calls)}`);
    const outside = [...CREATE, '--repo', 'acme/outside'];
    assertBounced(runShim(world, outside, { env: SESSION }), outside, REACH_BLOCK('create', 'acme/outside'), 'a create out of reach');
    writeSettings(world.other, { enabled: false });
    assertBounced(runShim(world, OTHER_CREATE, { env: SESSION }), OTHER_CREATE, REACH_BLOCK('create', 'other/rostered'), 'the roster repo opted out');
  });

  test('case 28: with neither the session\'s root nor the cwd\'s repo opted in, the session\'s gates are off: a create on another repo runs untouched', async () => {
    const world = mkReachWorld({ crew: false });
    plantCrewRecord(world, world.unrostered);
    const res = runShim(world, OTHER_CREATE, { env: SESSION, cwd: world.unrostered });
    assert.strictEqual(res.code, 0, `the create passes (stderr: ${res.stderr.trim()})`);
    assert.strictEqual(callsOf(res, OTHER_CREATE).length, 1, `gh filed it once, got ${fmtCalls(res.calls)}`);
  });

  test('case 28\'s twin: with the session\'s root opted in, a create on another repo from a repo that has not opted in is refused', async () => {
    const world = mkReachWorld();
    assertBounced(runShim(world, OTHER_CREATE, { env: SESSION, cwd: world.unrostered }), OTHER_CREATE, REACH_BLOCK('create', 'other/rostered'), 'the create from the repo not opted in');
  });

  test('a create whose last -R is another repo, its first the session\'s own, is refused on the last, and gh files nothing', async () => {
    const world = mkReachWorld();
    const argv = [...CREATE, '-R', 'acme/rostered', '-R', 'other/rostered'];
    assertBounced(runShim(world, argv, { env: SESSION }), argv, REACH_BLOCK('create', 'other/rostered'), 'the create with -R twice');
  });

  test('with site.repo set, triage leaves a create on the home repo refused and gh files nothing; a line of its slug lets one run and is used up', async () => {
    const world = mkReachWorld();
    const machine = path.join(world.home, '.workkit', 'settings.json');
    fs.writeFileSync(machine, `${JSON.stringify({ ...JSON.parse(fs.readFileSync(machine, 'utf8')), site: { repo: 'me/home' } }, null, 2)}\n`);
    const create = [...CREATE, '--repo', 'me/home'];
    plantSessionPass(world, 'repos', 'triage');
    const held = runShim(world, create, { env: SESSION });
    const refusal = [
      'reach-guard: BLOCKED this gh issue create on me/home: it makes a new issue or pull request on the home repo, which only the owner\'s yes to an ask opens, and no unused yes of his opens one.',
      'The home repo is for big cross-repo work, a parent with a linked sub-issue holding the work in each repo; one repo\'s work is filed on that repo.',
      OPENS('create', { repo: 'me/home', home: true }),
    ].join('\n');
    assertBounced(held, create, refusal, 'the create under triage');
    plantSessionPass(world, 'repos', 'me/home');
    const granted = runShim(world, create, { env: SESSION });
    assert.strictEqual(granted.code, 0, `the granted create passes (stderr: ${granted.stderr.trim()})`);
    assert.strictEqual(callsOf(granted, create).length, 1, `gh filed it once, got ${fmtCalls(granted.calls)}`);
    assert.deepStrictEqual(grantsLeft(world, 'repos'), [], 'the grant is used up');
  });

  test('case 29: a reach-guard refusal of a create leaves the findings pass holding its file', async () => {
    const world = mkReachWorld();
    plantSessionPass(world, 'findings', 'file');
    const create = [...NOTES_CREATE, '--repo', 'other/rostered'];
    assertBounced(runShim(world, create, { env: SESSION }), create, REACH_BLOCK('create', 'other/rostered'), 'the create on another repo');
    assert.strictEqual(fs.readFileSync(sessionFile(world, 'claude-findings-pass'), 'utf8').trim(), 'file', 'the file grant is still held');
  });
});

describe('identity/gh: a granted creation whose call ends non-zero gets its grants back', () => {
  test('a granted POST to another repo\'s issues that gh exits 1 on leaves the repos pass holding its line again, and the next one runs on it', async () => {
    const world = mkReachWorld();
    plantSessionPass(world, 'repos', 'other/rostered');
    const post = ['api', '-X', 'POST', 'repos/other/rostered/issues', '-f', `title=${TITLE}`, '-f', `body=${AS_FILED}`];
    // No route answers it, so the stand-in exits 1 as gh does on GitHub's 404.
    const failed = runShim(world, post, { env: SESSION, api: {} });
    assert.strictEqual(failed.code, 1, `gh's own exit (stderr: ${failed.stderr.trim()})`);
    assert.strictEqual(callsOf(failed, post).length, 1, `gh ran it, got ${fmtCalls(failed.calls)}`);
    assert.deepStrictEqual(grantsLeft(world, 'repos'), ['other/rostered'], 'the grant held again');
    const made = runShim(world, post, { env: SESSION, api: { 'POST repos/other/rostered/issues': { status: 201, body: { number: 9 } } } });
    assert.strictEqual(made.code, 0, `the next one runs (stderr: ${made.stderr.trim()})`);
    assert.deepStrictEqual(grantsLeft(world, 'repos'), [], 'the grant used up by the one that ran');
  });

  test('a granted create whose bot token the client refuses never runs, and its file and repos grants are both held again', async () => {
    const world = mkReachWorld();
    fs.rmSync(path.join(world.home, '.workkit', 'identity'), { recursive: true, force: true });
    plantSessionPass(world, 'repos', 'other/rostered');
    plantSessionPass(world, 'findings', 'file');
    const res = runShim(world, OTHER_CREATE, { env: SESSION });
    assert.strictEqual(res.code, 3, `the client's not-signed-in exit (stderr: ${res.stderr.trim()})`);
    assert.strictEqual(callsOf(res, OTHER_CREATE).length, 0, `gh never ran it, got ${fmtCalls(res.calls)}`);
    assert.deepStrictEqual([grantsLeft(world, 'repos'), grantsLeft(world, 'findings')], [['other/rostered'], ['file']], 'both grants held again');
  });
});

// A GitHub issue's node id, a mutation commenting on it, and the stand-in's answer to the node read placing it in `slug`.
const NODE_ID = 'I_kwDOJx3Fs85qL9Zt';
const ADD_COMMENT = `mutation { addComment(input: {subjectId: "${NODE_ID}", body: "A ruling."}) { clientMutationId } }`;
const nodeIn = (slug) => ({ 'POST graphql': { body: { data: { n0: { repository: { nameWithOwner: slug } } } } } });

// A repository's node id, a mutation opening a pull request in it (safety:spec-guard refuses one that files an issue), and
// the stand-in's answer placing that repository at `slug`.
const REPO_NODE_ID = 'R_kgDOJx3Fsw';
const CREATE_PR = `mutation { createPullRequest(input: {repositoryId: "${REPO_NODE_ID}", baseRefName: "main", headRefName: "fix", title: "A fix"}) { pullRequest { number } } }`;
const repoIn = (slug) => ({ 'POST graphql': { body: { data: { n0: { nameWithOwner: slug } } } } });

describe('identity/gh: safety:reach-guard from any folder, on pull requests and on graphql mutations', () => {
  test('from a folder in no repo, with the session\'s root opted in, a create on another repo is refused; once the repos pass names it, one runs and uses it up', async () => {
    const world = mkReachWorld();
    const from = { env: SESSION, cwd: mkTmp('wk-gh-norepo-') };
    assertBounced(runShim(world, OTHER_CREATE, from), OTHER_CREATE, REACH_BLOCK('create', 'other/rostered'), 'the create from a folder in no repo');
    plantSessionPass(world, 'repos', 'other/rostered');
    const granted = runShim(world, OTHER_CREATE, from);
    assert.strictEqual(granted.code, 0, `the granted create passes (stderr: ${granted.stderr.trim()})`);
    assert.strictEqual(callsOf(granted, OTHER_CREATE).length, 1, `gh filed it once, got ${fmtCalls(granted.calls)}`);
    assert.deepStrictEqual(grantsLeft(world, 'repos'), [], 'the grant is used up');
    assertBounced(runShim(world, OTHER_CREATE, from), OTHER_CREATE, REACH_BLOCK('create', 'other/rostered'), 'a second create on the one grant');
  });

  test('from a repo not opted in, with the session\'s root opted in, a flip out of the issue format (edit case 58), an unproved close and a review notes create (away cases 1 and 5) are each refused, and the real gh runs none', async () => {
    const world = mkReachWorld();
    const from = { env: SESSION, cwd: world.unrostered };
    const flip = ['issue', 'edit', '5', '--repo', 'acme/rostered', '--add-label', 'status:specced'];
    assertBounced(runShim(world, flip, { ...from, gh: ghHolding({ 5: WITHOUT_CONTRACT }) }), flip, SPEC_BLOCK(5), 'the flip');
    const close = ['issue', 'close', '9', '--repo', 'acme/rostered'];
    assertBounced(runShim(world, close, { ...from, ...NO_PROOF }), close, PROOF_BLOCK(9, 'be closed'), 'the unproved close');
    const notes = [...NOTES_CREATE, '--repo', 'acme/rostered'];
    assertBounced(runShim(world, notes, from), notes, FINDINGS_BLOCK, 'the review notes create');
  });

  test('a pull request URL among a gh pr write\'s arguments names its repo: a comment on another repo\'s pull request runs; gh pr create on that repo is refused', async () => {
    const world = mkReachWorld();
    const argv = ['pr', 'comment', 'https://github.com/other/rostered/pull/5', '--body', 'x'];
    const res = runShim(world, argv, { env: SESSION });
    assert.strictEqual(res.code, 0, `the pull request comment runs (stderr: ${res.stderr.trim()})`);
    assert.strictEqual(callsOf(res, argv).length, 1, `gh posted it once, got ${fmtCalls(res.calls)}`);
    const create = ['pr', 'create', '--repo', 'other/rostered', '--title', 'A fix', '--body', 'x'];
    assertBounced(runShim(world, create, { env: SESSION }), create, REACH_BLOCK('create', 'other/rostered', 'pr'), 'the pull request create');
  });

  test('a gh api POST to another repo\'s issues route is refused; a POST to an issue\'s comments and a PATCH of the issue there run', async () => {
    const world = mkReachWorld();
    const create = ['api', '-X', 'POST', 'repos/other/rostered/issues', '-f', `title=${TITLE}`, '-f', `body=${AS_FILED}`];
    assertBounced(runShim(world, create, { env: SESSION }), create, REACH_BLOCK('post', 'other/rostered', 'api'), 'the POST to the issues route');
    const writes = [
      ['api', '-X', 'POST', 'repos/other/rostered/issues/5/comments', '-f', 'body=x'],
      ['api', '-X', 'PATCH', 'repos/other/rostered/issues/5', '-f', `title=${TITLE}`],
    ];
    for (const argv of writes) {
      const res = runShim(world, argv, { env: SESSION });
      assert.strictEqual(res.code, 0, `gh ${argv.join(' ')} runs (stderr: ${res.stderr.trim()})`);
      assert.strictEqual(callsOf(res, argv).length, 1, `gh ${argv.join(' ')}: the real gh ran it once, got ${fmtCalls(res.calls)}`);
    }
  });

  test('a graphql createPullRequest whose repository is another repo is refused; one whose repository is the session\'s own runs', async () => {
    const world = mkReachWorld();
    const argv = ['api', 'graphql', '-f', `query=${CREATE_PR}`];
    assertBounced(runShim(world, argv, { env: SESSION, api: repoIn('other/rostered') }), argv, REACH_BLOCK('graphql', 'other/rostered', 'api'), 'the creating mutation on another repo');
    const own = runShim(world, argv, { env: SESSION, api: repoIn('acme/rostered') });
    assert.strictEqual(own.code, 0, `the creating mutation on the session's own repo passes (stderr: ${own.stderr.trim()})`);
    assert.strictEqual(callsOf(own, argv).length, 1, `the real gh ran it once, got ${fmtCalls(own.calls)}`);
  });

  test('a graphql transferIssue of another repo\'s issue into the session\'s own repository runs, judged on the repository alone', async () => {
    const world = mkReachWorld();
    const argv = ['api', 'graphql', '-f', `query=mutation { transferIssue(input: {issueId: "${NODE_ID}", repositoryId: "${REPO_NODE_ID}"}) { issue { number } } }`];
    const answer = { 'POST graphql': { body: { data: { n0: { repository: { nameWithOwner: 'other/rostered' } }, n1: { nameWithOwner: 'acme/rostered' } } } } };
    const res = runShim(world, argv, { env: SESSION, api: answer });
    assert.strictEqual(res.code, 0, `the transfer runs (stderr: ${res.stderr.trim()})`);
    assert.strictEqual(callsOf(res, argv).length, 1, `the real gh ran it once, got ${fmtCalls(res.calls)}`);
  });

  test('a graphql addComment whose subject belongs to another repo runs with no node read', async () => {
    const world = mkReachWorld();
    const argv = ['api', 'graphql', '-f', `query=${ADD_COMMENT}`];
    const res = runShim(world, argv, { env: SESSION, api: nodeIn('other/rostered') });
    assert.strictEqual(res.code, 0, `the comment mutation runs (stderr: ${res.stderr.trim()})`);
    assert.deepStrictEqual(res.calls, [argv], 'the real gh ran the mutation alone, no node read beside it');
  });

  test('a creating mutation in a -F query=@file body counts: its repository, another repo, is refused', async () => {
    const world = mkReachWorld();
    const file = path.join(mkTmp('wk-gh-graphql-'), 'mutation.graphql');
    fs.writeFileSync(file, `${CREATE_PR}\n`);
    const argv = ['api', 'graphql', '-F', `query=@${file}`];
    assertBounced(runShim(world, argv, { env: SESSION, api: repoIn('other/rostered') }), argv, REACH_BLOCK('graphql', 'other/rostered', 'api'), 'the creating mutation in a body file');
  });

  test('a creating mutation in a -F=query=@file body, or an --input body whose query is one, counts: its repository, another repo, is refused', async () => {
    const world = mkReachWorld();
    const dir = mkTmp('wk-gh-graphql-');
    const file = path.join(dir, 'mutation.graphql');
    fs.writeFileSync(file, `${CREATE_PR}\n`);
    const input = path.join(dir, 'mutation.json');
    fs.writeFileSync(input, JSON.stringify({ query: CREATE_PR }));
    for (const argv of [['api', 'graphql', `-F=query=@${file}`], ['api', 'graphql', '--input', input]]) {
      assertBounced(runShim(world, argv, { env: SESSION, api: repoIn('other/rostered') }), argv, REACH_BLOCK('graphql', 'other/rostered', 'api'), `gh ${argv.join(' ')}`);
    }
  });

  test('a creating mutation piped in as -Fquery=@- or -F query=@- counts: its repository, another repo, is refused', async () => {
    const world = mkReachWorld();
    for (const argv of [['api', 'graphql', '-Fquery=@-'], ['api', 'graphql', '-F', 'query=@-']]) {
      const res = runShim(world, argv, { env: SESSION, api: repoIn('other/rostered'), input: `${CREATE_PR}\n` });
      assertBounced(res, argv, REACH_BLOCK('graphql', 'other/rostered', 'api'), `gh ${argv.join(' ')}`);
    }
  });

  test('an --input body whose query holds createIssue and mutation in a string, and a variable file holding the word, are reads: each runs with no node read', async () => {
    const world = mkReachWorld();
    const dir = mkTmp('wk-gh-graphql-');
    const search = `query { search(query: "createIssue mutation in:title", type: ISSUE, first: 5) { issueCount } node(id: "${NODE_ID}") { id } }`;
    const input = path.join(dir, 'query.json');
    fs.writeFileSync(input, JSON.stringify({ query: search }));
    const variable = path.join(dir, 'q.txt');
    fs.writeFileSync(variable, 'mutation in:title\n');
    const byVariable = `query($q: String!) { search(query: $q, type: ISSUE, first: 5) { issueCount } node(id: "${NODE_ID}") { id } }`;
    // No api routes: the stub serves neither --input nor -F, so each call it gets exits 0 saying nothing.
    for (const argv of [['api', 'graphql', '--input', input], ['api', 'graphql', '-f', `query=${byVariable}`, '-F', `q=@${variable}`]]) {
      const res = runShim(world, argv, { env: SESSION });
      assert.strictEqual(res.code, 0, `gh ${argv.join(' ')} passes (stderr: ${res.stderr.trim()})`);
      assert.deepStrictEqual(res.calls, [argv], `gh ${argv.join(' ')}: the real gh ran it alone, no node read beside it`);
    }
  });

  test('a query file the guard cannot read is refused, naming the file', async () => {
    const world = mkReachWorld();
    const missing = path.join(mkTmp('wk-gh-graphql-'), 'gone.graphql');
    for (const argv of [['api', 'graphql', '-F', `query=@${missing}`], ['api', 'graphql', '--input', missing]]) {
      assertBounced(runShim(world, argv, { env: SESSION, api: nodeIn('other/rostered') }), argv, missing, `gh ${argv.join(' ')}`);
    }
  });

  test('a creating mutation whose variable file the guard cannot read is refused, naming it, an own-repo id in a comment no cover', async () => {
    const world = mkReachWorld();
    const missing = path.join(mkTmp('wk-gh-graphql-'), 'r.txt');
    const decoy = `mutation($r: ID!) { createPullRequest(input: {repositoryId: $r, baseRefName: "main", headRefName: "fix", title: "x"}) { clientMutationId } } # "${REPO_NODE_ID}"`;
    const argv = ['api', 'graphql', '-f', `query=${decoy}`, '-F', `r=@${missing}`];
    assertBounced(runShim(world, argv, { env: SESSION, api: repoIn('acme/rostered') }), argv, `a body file it sends (${missing}) could not be read`, 'the creation with its variable unread');
  });

  test('a creating graphql mutation whose node read fails is refused, naming the read and gh\'s line', async () => {
    const world = mkReachWorld();
    const argv = ['api', 'graphql', '-f', `query=${CREATE_PR}`];
    const down = { 'POST graphql': { status: 502, body: { message: 'Bad Gateway' } } };
    const read = `reach-guard: BLOCKED this gh api graphql: the read of the repos its node ids belong to (gh api graphql, node(id:) on ${REPO_NODE_ID}) failed: gh: Bad Gateway (HTTP 502)`;
    assertBounced(runShim(world, argv, { env: SESSION, api: down }), argv, read, 'the creating mutation whose read failed');
  });

  test('a graphql query naming another repo\'s node is untouched: it runs with no node read', async () => {
    const world = mkReachWorld();
    const argv = ['api', 'graphql', '-f', `query=query { node(id: "${NODE_ID}") { id } }`];
    const res = runShim(world, argv, { env: SESSION, api: { 'POST graphql': { body: { data: { node: { id: NODE_ID } } } } } });
    assert.strictEqual(res.code, 0, `the query passes (stderr: ${res.stderr.trim()})`);
    assert.deepStrictEqual(res.calls, [argv], 'the real gh ran the query alone, no node read beside it');
  });
});

describe('identity/gh: every guard judges the verb\'s write on the granted target repo', () => {
  test('case 30: a body holding a token gets the issue-guard block, and gh posts nothing', async () => {
    const world = mkReachWorld();
    plantSessionPass(world, 'repos', 'other/rostered');
    const res = runVerb(world, ['comment', 'other/rostered', '5'], { input: `use ${TOKEN} to retry\n`, env: SESSION });
    assert.strictEqual(res.code, 1, `the exit (stderr: ${res.stderr.trim()})`);
    assert.ok(res.stderr.includes(LEAK('a GitHub token-shaped string')), `the issue-guard block, got: ${res.stderr}`);
    assert.strictEqual(subCalls(res, 'comment').length, 0, `gh posted nothing, got ${fmtCalls(res.calls)}`);
  });

  test('case 31: a close of an issue with no Proof: comment gets the proof-guard block; duplicate, not planned and --duplicate-of 9 reach gh', async () => {
    const world = mkReachWorld();
    plantSessionPass(world, 'repos', 'other/rostered');
    const unproved = { field: 'comments', issues: { 5: [{ body: 'looks good to me' }] }, env: SESSION };
    const bounced = runVerb(world, ['close', 'other/rostered', '5'], { ...unproved, input: 'Done.\n' });
    assert.strictEqual(bounced.code, 1, `the exit (stderr: ${bounced.stderr.trim()})`);
    assert.ok(bounced.stderr.includes(PROOF_BLOCK(5, 'be closed')), `the proof-guard block, got: ${bounced.stderr}`);
    assert.strictEqual(subCalls(bounced, 'close').length, 0, `gh closed nothing, got ${fmtCalls(bounced.calls)}`);
    for (const flags of [['--reason', 'duplicate'], ['--reason', 'not planned'], ['--duplicate-of', '9']]) {
      const res = runVerb(world, ['close', 'other/rostered', '5', ...flags], { ...unproved, input: 'Its content lives on in #9.\n' });
      assert.strictEqual(res.code, 0, `[${flags}]: the exit (stderr: ${res.stderr.trim()})`);
      assert.strictEqual(subCalls(res, 'close').length, 1, `[${flags}]: gh ran the close, got ${fmtCalls(res.calls)}`);
    }
  });

  test('case 32: a flip to status:specced of an issue whose Spec has no Contract gets the spec-guard block', async () => {
    const world = mkReachWorld();
    plantSessionPass(world, 'repos', 'other/rostered');
    const gh = ghHolding({ 5: WITHOUT_CONTRACT }, 'other/rostered');
    const res = runVerb(world, ['edit', 'other/rostered', '5', '--add-label', 'status:specced'], { gh, env: SESSION });
    assert.strictEqual(res.code, 1, `the exit (stderr: ${res.stderr.trim()})`);
    assert.ok(res.stderr.includes(SPEC_BLOCK(5)), `the spec-guard block, got: ${res.stderr}`);
    assert.strictEqual(subCalls(res, 'edit').length, 0, `gh edited nothing, got ${fmtCalls(res.calls)}`);
  });

  test('case 33: a review notes create reads findings.file from the target\'s roster folder: off there and on here is held, on there and off here reaches gh', async () => {
    const create = ['create', 'other/rostered', '--title', NOTES_TITLE];
    const held = mkReachWorld({ otherSettings: { enabled: true, findings: { file: false } } });
    writeSettings(held.rostered, { enabled: true, findings: { file: true } });
    plantSessionPass(held, 'repos', 'other/rostered');
    const bounced = runVerb(held, create, { input: AS_FILED, env: SESSION });
    assert.strictEqual(bounced.code, 1, `the exit (stderr: ${bounced.stderr.trim()})`);
    assert.ok(bounced.stderr.includes(FINDINGS_BLOCK), `the findings-guard block, got: ${bounced.stderr}`);
    assert.strictEqual(subCalls(bounced, 'create').length, 0, `gh filed nothing, got ${fmtCalls(bounced.calls)}`);

    const open = mkReachWorld({ otherSettings: { enabled: true, findings: { file: true } } });
    writeSettings(open.rostered, { enabled: true, findings: { file: false } });
    plantSessionPass(open, 'repos', 'other/rostered');
    const filed = runVerb(open, create, { input: AS_FILED, env: SESSION });
    assert.strictEqual(filed.code, 0, `the exit (stderr: ${filed.stderr.trim()})`);
    assert.strictEqual(subCalls(filed, 'create').length, 1, `gh filed it, got ${fmtCalls(filed.calls)}`);
  });

  test('case 34: a review notes create on the home repo, on no roster folder, is held by the machine settings\' findings.file off whatever the caller\'s say', async () => {
    const world = mkReachWorld();
    const machine = path.join(world.home, '.workkit', 'settings.json');
    const current = JSON.parse(fs.readFileSync(machine, 'utf8'));
    fs.writeFileSync(machine, `${JSON.stringify({ ...current, site: { repo: 'me/home' }, findings: { file: false } }, null, 2)}\n`);
    writeSettings(world.rostered, { enabled: true, findings: { file: true } });
    plantSessionPass(world, 'repos', 'me/home');
    const res = runVerb(world, ['create', 'me/home', '--title', NOTES_TITLE], { input: AS_FILED, env: SESSION });
    assert.strictEqual(res.code, 1, `the exit (stderr: ${res.stderr.trim()})`);
    assert.ok(res.stderr.includes(FINDINGS_BLOCK), `the findings-guard block, got: ${res.stderr}`);
    assert.strictEqual(subCalls(res, 'create').length, 0, `gh filed nothing, got ${fmtCalls(res.calls)}`);
  });
});

describe('identity/gh: a release call', () => {
  test('ship hooks case 9: gh release create in an enabled repo declaring afterRelease runs no hook', async () => {
    const world = mkWorld();
    const settings = path.join(world.rostered, '.workkit', 'settings.json');
    fs.mkdirSync(path.dirname(settings), { recursive: true });
    fs.writeFileSync(settings, `${JSON.stringify({ enabled: true, hooks: { afterRelease: [{ command: 'echo ran >> ran.txt' }] } })}\n`);
    const release = ['release', 'create', 'v1.2.3', '--notes', 'x'];
    for (const [what, opts] of Object.entries({ 'in a Claude session': {}, 'outside a Claude session': { claude: false } })) {
      const res = runRealGh(world, release, opts);
      const said = res.lines.join(' | ');
      assert.ok(res.lines.includes(`real-gh: ${release.join(' ')}`), `${what}: the real gh ran the release, got: ${said}`);
      assert.ok(res.lines.includes('code: 0'), `${what}: the call exits the real gh's 0, got: ${said}`);
      assert.strictEqual(res.ran, null, `${what}: no hook ran`);
    }
  });

  test('node shim hand-over: outside a Claude session the caller gets the real gh\'s own non-zero exit and its stdout and stderr unchanged', async () => {
    const world = mkWorld();
    const realGh = path.join(world.root, 'failing-gh');
    fs.mkdirSync(realGh);
    stubToolJs(realGh, 'gh', [
      "process.stdout.write('first line\\nno line end');",
      "process.stderr.write('gh: HTTP 422: Validation Failed\\n');",
      'process.exitCode = 3;',
    ].join('\n'));
    const res = runShim(world, ['issue', 'list'], { claude: false, extraDirs: [realGh] });
    assert.strictEqual(res.code, 3, `the real gh's exit (stderr: ${res.stderr.trim()})`);
    assert.strictEqual(res.stdout, 'first line\nno line end', 'the real gh\'s stdout, byte for byte');
    assert.strictEqual(res.stderr, 'gh: HTTP 422: Validation Failed\n', 'the real gh\'s stderr, byte for byte');
  });
});

describe('identity/gh: the hand-over to the real gh', () => {
  const BODY = 'first line\nsecond: ünïcode, "quotes" & $dollar `tick`\nno line end';
  const COMMENTS = 'repos/acme/rostered/issues/1/comments';
  // gh's own `-`, and the standard input's device files, which it opens as any other file and one read leaves empty.
  const SPELLINGS = ['-', '/dev/stdin'].flatMap((from) => [
    ...[['--body-file', from], ['-F', from], [`--body-file=${from}`], [`-F${from}`], [`-F=${from}`]].map((flag) => ['issue', 'comment', '1', ...flag]),
    ...[['--input', from], ['-F', `body=@${from}`], [`-Fbody=@${from}`]].map((flag) => ['api', '-X', 'POST', COMMENTS, ...flag]),
  ]).concat(['/dev/fd/0', '/proc/self/fd/0'].map((from) => ['issue', 'comment', '1', '--body-file', from]));

  test('node shim stdin: the real gh reads the body piped in, byte for byte, through every spelling of the standard input, in a Claude session and out, a bot call with its token, and no temp copy is left', async () => {
    const world = mkWorld();
    const real = bodyReader(path.join(world.root, 'body-gh'));
    for (const claude of [true, false]) {
      for (const argv of SPELLINGS) {
        const what = `${claude ? 'in a Claude session' : 'outside one'}, gh ${argv.join(' ')}`;
        const tmp = mkTmp('wk-gh-body-tmp-');
        const res = runShim(world, argv, {
          claude, input: BODY, extraDirs: [real.dir], tempDir: tmp,
        });
        assert.strictEqual(res.code, 0, `${what}: the exit (stderr: ${res.stderr.trim()})`);
        const got = real.take();
        assert.strictEqual(got && got.body, BODY, `${what}: the body the real gh read`);
        const bot = claude && argv[0] === 'issue';
        assert.strictEqual(got.token, bot ? 'ghs_testtoken' : null, `${what}: GH_TOKEN`);
        assert.deepStrictEqual(heldIn(tmp, 'nïcode'), [], `${what}: no file under the temp folder still holds the body`);
      }
    }
  });

  describe('a text the calling shell opened for gh: <(command), an open file by its number, a named pipe', () => {
    const skip = IS_WINDOWS && 'on Windows a program is only known to read the standard input by a /dev/fd path of Git Bash\'s';
    // bash gives the command's output to the call as a path such as /dev/fd/63.
    const TEXT = '<(cat ../text.md)';

    /**
     * `line` typed in a bash in the rostered repo, `../text.md` holding `text`, under runShim's options: its answer,
     * `got` what the real gh read of the call (bodyReader), and `tmp` the temp folder the run had to itself.
     */
    const typed = (world, line, { text = BODY, ...opts } = {}) => {
      const real = bodyReader(path.join(world.root, 'body-gh'));
      const tmp = mkTmp('wk-gh-fd-tmp-');
      fs.writeFileSync(path.join(world.root, 'text.md'), text);
      const res = runShim(world, [], { extraDirs: [real.dir], ...opts, script: line, tempDir: tmp });
      return { ...res, got: real.take(), tmp };
    };

    test('fd case 1: the real gh reads a <(command) byte for byte through each flag the gate reads, in a Claude session and out, and no copy is left', { skip }, async () => {
      const world = mkWorld();
      const calls = [
        ...['--body-file ', '--body-file=', '-F ', '-F'].map((flag) => `gh issue comment 1 ${flag}${TEXT}`),
        ...['--input ', '-F body=@', '-Fbody=@'].map((flag) => `gh api -X POST ${COMMENTS} ${flag}${TEXT}`),
      ];
      for (const claude of [true, false]) {
        for (const line of calls) {
          const { code, stderr, got, tmp } = typed(world, line, { claude });
          assert.deepStrictEqual([code, got?.body, heldIn(tmp, 'nïcode')], [0, BODY, []], `${claude ? 'in a Claude session' : 'outside one'}, ${line} (stderr: ${stderr.trim()})`);
        }
      }
    });

    test('fd case 2: a plain file opened on 3 and named /dev/fd/3 is read whole by the real gh', { skip }, async () => {
      const { code, stderr, got } = typed(mkWorld(), 'gh issue comment 1 --body-file /dev/fd/3 3< ../text.md');
      assert.deepStrictEqual([code, got?.body], [0, BODY], stderr);
    });

    test('fd case 3: a title and a body each from a <(command) in one gh api call reach the real gh as their own texts', { skip }, async () => {
      const line = `gh api -X POST repos/acme/rostered/issues -F title=@<(printf 'a title') -F body=@${TEXT}`;
      const { code, stderr, got } = typed(mkWorld(), line, { claude: false });
      assert.deepStrictEqual([code, got?.fields], [0, { title: 'a title', body: BODY }], stderr);
    });

    test('fd case 4: a comment\'s body, a release\'s notes or a gist\'s file from a <(command) or the standard input, holding a local .env value, is refused naming the KEY, the real gh never runs, and no copy is left', { skip }, async () => {
      for (const line of ['gh issue comment 1 --body-file <(cat .env)', 'gh release create v1 --notes-file <(cat .env)', 'gh gist create <(cat .env)', 'gh release create v1 -F - < .env']) {
        const { code, stderr, got, tmp } = typed(mkGateWorld(), line, { claude: false });
        assert.deepStrictEqual([code, got, heldIn(tmp, SECRET)], [1, null, []], `${line} (stderr: ${stderr.trim()})`);
        assert.ok(stderr.includes(ENV_LEAK), `${line}: the bounce, got: ${stderr}`);
      }
    });

    test('fd case 5: a session\'s new issue whose <(command) body lacks ## Done is refused; with the whole format GitHub holds that very text', { skip }, async () => {
      const file = (text) => {
        const gh = ghHolding({});
        const { code, stderr } = typed(mkGateWorld(), `gh issue create --title '${TITLE}' --body-file ${TEXT}`, {
          text, gh, extraDirs: [], env: SESSION,
        });
        return { code, stderr, filed: gh.issues('acme/rostered').map(({ body }) => body) };
      };
      const refused = file(WITHOUT_DONE);
      assert.deepStrictEqual([refused.code, refused.filed], [1, []], refused.stderr);
      assert.ok(refused.stderr.includes(NO_DONE_BLOCK), `the bounce, got: ${refused.stderr}`);
      const whole = file(AS_FILED);
      assert.deepStrictEqual([whole.code, whole.filed], [0, [AS_FILED]], whole.stderr);
    });

    test('fd case 6: a release\'s notes and a gist\'s file from a <(command) reach the real gh byte for byte, and no copy is left', { skip }, async () => {
      for (const call of ['release create v1 --notes-file', 'gist create']) {
        const { code, stderr, got, tmp } = typed(mkWorld(), `gh ${call} ${TEXT}`);
        assert.deepStrictEqual([code, got?.body, heldIn(tmp, 'nïcode')], [0, BODY, []], `gh ${call} (stderr: ${stderr.trim()})`);
      }
    });

    test('fd case 7: under WORKKIT_IDENTITY_OFF=1 the real gh reads a <(command) body', { skip }, async () => {
      const { code, stderr, got } = typed(mkWorld(), `gh issue comment 1 --body-file ${TEXT}`, { env: { WORKKIT_IDENTITY_OFF: '1' } });
      assert.deepStrictEqual([code, got?.body], [0, BODY], stderr);
    });

    test('fd case 8: in a cloud session a comment with a <(command) body is posted with that text', { skip }, async () => {
      const api = { [`POST ${COMMENTS}`]: { status: 201, body: { id: 2001, html_url: 'https://github.com/acme/rostered/issues/1#issuecomment-2001' } } };
      const { code, stderr, requests } = typed(mkWorld(), `gh issue comment 1 --body-file ${TEXT}`, { remote: 'true', api, extraDirs: [] });
      assert.deepStrictEqual([code, requests.map(({ method, body }) => [method, body])], [0, [['POST', { body: BODY }]]], stderr);
    });

    test('fd case 8, a verb the cloud hands on: gh release upload v1 <(command) in a cloud session reaches the real gh as typed and is read there', { skip }, async () => {
      const { code, stderr, got } = typed(mkWorld(), 'gh release upload v1 <(printf asset)', { remote: 'true' });
      assert.deepStrictEqual([code, got?.argv.slice(0, -1), got?.body], [0, ['release', 'upload', 'v1'], 'asset'], stderr);
      assert.match(got.argv.at(-1), /^\/dev\/fd\/\d+$/, 'the path bash typed for it');
    });

    test('fd case 9: a body file named by a number that is not open stops the call on the shim\'s one line, and the real gh never runs', { skip }, async () => {
      const { code, stderr, calls } = runShim(mkWorld(), ['issue', 'comment', '1', '--body-file', '/dev/fd/41']);
      assert.deepStrictEqual([code, calls], [1, []], stderr);
      assert.match(stderr, /^gh: the workkit shim failed: [^\n]+\n$/, 'one line, the shim\'s own');
    });

    test('fd case 10: a gist\'s file named by a number that is not open is the real gh\'s to answer for: it gets the argument as typed', { skip }, async () => {
      const argv = ['gist', 'create', '/dev/fd/41'];
      assertRan(runShim(mkWorld(), argv), argv, null, 'gh gist create /dev/fd/41');
    });

    test('fd case 11: a body in a named pipe, which one read empties, reaches the real gh, and the call ends', { skip: skip || needs('mkfifo') }, async () => {
      // The writer ends with the call, so one that nobody read is not left behind.
      const line = 'mkfifo ../pipe; cat ../text.md > ../pipe & gh issue comment 1 --body-file ../pipe; code=$?; kill $! 2>/dev/null; exit $code';
      const { code, stderr, got } = typed(mkWorld(), line);
      assert.deepStrictEqual([code, got?.body], [0, BODY], stderr);
    });

    test('fd case 12: a text that only mentions such a path, and a -f field, which gh sends as it is typed, reach the real gh unchanged', { skip }, async () => {
      for (const [argv, token] of [
        [['issue', 'comment', '1', '--body', 'see /dev/fd/63'], 'ghs_testtoken'],
        [['api', '-X', 'POST', COMMENTS, '-f', 'body=@/dev/fd/63'], null],
      ]) assertRan(runShim(mkWorld(), argv), argv, token, `gh ${argv.join(' ')}`);
    });

    test('fd case 14: both lines of a <(command) given to gh secret set as its --env-file reach the real gh', { skip }, async () => {
      const world = mkWorld();
      const dir = path.join(world.root, 'env-gh');
      fs.mkdirSync(dir);
      // A Node reads each --env-file on its command line as it starts, up to a `--`, and that empties it. So this stand-in's
      // `#!` line ends in a `--`, which stubToolJs never writes. Its Node is a link beside it, a path with no space in it.
      fs.writeFileSync(path.join(dir, 'gh'), [
        `#!${linkTool(dir, process.execPath)} --`,
        "const file = process.argv.at(-1).replace(/^--env-file=/, '');",
        "process.stdout.write(require('fs').readFileSync(file, 'utf8'));",
        '',
      ].join('\n'), { mode: 0o755 });
      for (const flag of ['--env-file ', '--env-file=']) {
        const { code, stdout, stderr } = runShim(world, [], { extraDirs: [dir], script: `gh secret set ${flag}<(printf 'A=1\\nB=2\\n')` });
        assert.deepStrictEqual([code, stdout], [0, 'A=1\nB=2\n'], `${flag}(stderr: ${stderr.trim()})`);
      }
    });

    test('fd case 15: an INT while a second <(command) still writes ends the shim by it, the real gh never runs, and no copy is left', { skip: skip || skipWithoutCaughtSignal() }, async (t) => {
      const [world, stub, tmp] = [mkWorld(), makeGhStub(), mkTmp('wk-gh-fd-int-')];
      // More than a pipe holds, so its writer leaves its mark only once the shim reads it, then waits on the case's stdin.
      fs.writeFileSync(path.join(world.root, 'text.md'), `${BODY}${'x'.repeat(2 ** 20)}`);
      const line = `exec gh api -X POST ${COMMENTS} -F title=@<(printf 'a tïtle: ünïcode') -F body=@<(cat ../text.md; : > ../reading; read -r _; echo two)`;
      const shim = start(BASH, [...NO_RC, '-c', line], { cwd: world.rostered, env: shimEnv(world, stub, { tempDir: tmp }), stdin: 'open' });
      t.after(() => shim.end('SIGKILL'));
      await t.waitFor(() => assert.ok(fs.existsSync(path.join(world.root, 'reading')) || shim.child.exitCode !== null, `the shim read the second text, stderr: ${shim.stderr()}`), { timeout: SPAWN_TIMEOUT });
      process.kill(shim.pid, 'SIGINT');
      shim.child.stdin.end('go\n');
      const { signal } = await shim.done;
      assert.deepStrictEqual([signal, ghCalls(stub), heldIn(tmp, 'nïcode')], ['SIGINT', [], []], shim.stderr());
    });
  });

  test('node shim signal: a TERM to the shim while the real gh runs reaches the real gh', { skip: skipWithoutCaughtSignal() }, async (t) => {
    const world = mkWorld();
    const dir = path.join(world.root, 'term-gh');
    fs.mkdirSync(dir);
    const ready = path.join(dir, 'ready');
    const termed = path.join(dir, 'termed');
    stubToolJs(dir, 'gh', [
      "const fs = require('fs');",
      `process.on('SIGTERM', () => { fs.writeFileSync(${jsPath(termed)}, 'TERM'); process.exit(143); });`,
      `fs.writeFileSync(${jsPath(ready)}, String(process.pid));`,
      `${STAYS};`,
    ].join('\n'));
    const env = shimEnv(world, { binDir: dir }, { claude: false });
    const shim = start(world.shim, ['issue', 'list'], { cwd: world.rostered, env });
    t.after(async () => {
      // The real gh outlives a shim that never passed the TERM on; ESRCH means it is gone.
      try { process.kill(Number(fs.readFileSync(ready, 'utf8')), 'SIGKILL'); } catch {}
      await shim.end('SIGKILL');
    });
    await t.waitFor(() => assert.ok(fs.existsSync(ready) && fs.readFileSync(ready, 'utf8') !== '', `the real gh started, stderr: ${shim.stderr()}`), { timeout: SPAWN_TIMEOUT });
    process.kill(shim.child.pid, 'SIGTERM');
    await shim.done;
    const said = () => (fs.existsSync(termed) ? fs.readFileSync(termed, 'utf8') : '');
    await t.waitFor(() => assert.strictEqual(said(), 'TERM', `what the real gh's TERM handler wrote, stderr: ${shim.stderr()}`), { timeout: SPAWN_TIMEOUT });
  });

  test('node shim signal: a TERM while the token step waits, before the real gh runs, ends the shim by the signal and leaves no copy of the stdin body', { skip: skipWithoutCaughtSignal() }, async (t) => {
    // One stand-in is GitHub's API and the token service, and it answers no request,
    // so the token step waits on it for as long as the case holds it.
    const asked = path.join(mkTmp('wk-gh-shim-hold-'), 'asked.log');
    const hold = start(process.execPath, ['-e', [
      "const http = require('http');",
      "const fs = require('fs');",
      'const held = [];',
      `const server = http.createServer((req, res) => { held.push(res); fs.appendFileSync(${jsPath(asked)}, req.method + ' ' + req.url + '\\n'); });`,
      "server.listen(0, '127.0.0.1', () => process.stdout.write(server.address().port + '\\n'));",
      `${STAYS};`,
    ].join('\n')]);
    t.after(() => hold.end('SIGKILL'));
    await t.waitFor(() => assert.ok(hold.stdout().endsWith('\n') || hold.child.exitCode !== null, `the stand-in printed its port or ended, stderr: ${hold.stderr()}`), { timeout: SPAWN_TIMEOUT });
    const url = `http://127.0.0.1:${hold.stdout().trim()}`;

    const world = mkWorld({ cache: false, tokenUrl: `${url}/token` });
    const tmp = mkTmp('wk-gh-shim-hold-tmp-');
    const stub = makeGhStub();
    const env = shimEnv(world, stub, { env: { GITHUB_SERVER_URL: url, GITHUB_API_URL: url }, tempDir: tmp });
    const body = 'held body: ünïcode\nno line end';
    const shim = start(world.shim, ['issue', 'comment', '1', '--body-file', '-'], { cwd: world.rostered, env, input: body });
    t.after(() => shim.end('SIGKILL'));
    await t.waitFor(() => assert.ok(fs.existsSync(asked) || shim.child.exitCode !== null, `the token step asked the stand-in, stderr: ${shim.stderr()}`), { timeout: SPAWN_TIMEOUT });
    assert.strictEqual(shim.child.exitCode, null, `the shim still waits on the token step, stderr: ${shim.stderr()}`);
    process.kill(shim.child.pid, 'SIGTERM');
    const done = await shim.done;
    assert.strictEqual(done.signal, 'SIGTERM', `the shim ended by the TERM, got status ${done.status}, stderr: ${shim.stderr()}`);
    assert.deepStrictEqual(heldIn(tmp, 'nïcode'), [], 'no file under the temp folder still holds the stdin body');
    assert.strictEqual(ghCalls(stub).length, 0, `the real gh never ran, got ${fmtCalls(ghCalls(stub))}`);
  });
});
