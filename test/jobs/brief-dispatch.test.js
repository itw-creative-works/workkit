// Tests for jobs/brief-dispatch.js, the dispatch both callers make: dispatchBrief()
// in this process and the program form once; `workkit brief` is
// test/scripts/workkit-cli/brief.test.js's. Every world is a scratch HOME with a recording `gh`
// first on PATH, so a refusal is proved by a recorder that stayed silent.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, run,
} = require('../lib/harness');
const { recordArgvJs, readArgv, fmtCalls } = require('../lib/argv-log');
const {
  IS_WINDOWS, NODE_DIR, homeEnv, shellPath, stubToolJs, basePathWithout, systemPathWith, joinPath,
} = require('../lib/platform');
const { underEnv } = require('../lib/under-env');
const { OFFLINE, FORBIDDEN } = require('../lib/gh-stub-answers');

const JOBS = path.join(__dirname, '..', '..', 'jobs');
const PROGRAM = path.join(JOBS, 'brief-dispatch.js');
const { dispatchBrief } = require(PROGRAM);

const cleanup = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} };

/**
 * A machine the dispatch can be asked of.
 *
 * `home` is the home repo slug the settings name: null is a machine with none.
 * `secrets` is what `gh secret list` reports, `secretsUnlistable` makes that
 * read refuse with OFFLINE, `dispatch` is whether `gh workflow run` lands (a
 * refusal says FORBIDDEN), and `gh: false` is a machine without the tool at all.
 */
const mkWorld = ({
  home = 'owner/private-home', secrets = ['CLAUDE_CODE_OAUTH_TOKEN', 'WORKKIT_GITHUB_TOKEN'],
  secretsUnlistable = false, dispatch = true, gh = true,
} = {}) => {
  const root = mkTmp('brief-dispatch-');
  const bin = path.join(root, 'bin');
  const workflowHome = path.join(root, 'workflow-home');
  fs.mkdirSync(bin, { recursive: true });
  fs.mkdirSync(workflowHome, { recursive: true });
  fs.writeFileSync(
    path.join(workflowHome, 'settings.json'),
    JSON.stringify({ site: { repo: home, publish: false, url: null } }, null, 2),
  );

  const ghLog = path.join(root, 'gh-argv.log');
  if (gh) {
    // An empty list still prints its one newline, as printf with no arguments does.
    const listing = secrets.map((n) => `${n}\tUpdated 2026-07-01\n`).join('') || '\n';
    stubToolJs(bin, 'gh', [
      recordArgvJs(JSON.stringify(ghLog)),
      "const all = process.argv.slice(2).join(' ');",
      "const refuse = (said) => { process.stderr.write(`${said}\\n`); process.exitCode = 1; };",
      `if (all.startsWith('workflow run')) ${dispatch ? ';' : `refuse(${JSON.stringify(FORBIDDEN)});`}`,
      `else if (all.startsWith('secret list')) ${secretsUnlistable ? `refuse(${JSON.stringify(OFFLINE)});` : `process.stdout.write(${JSON.stringify(listing)});`}`,
    ].join('\n'));
  }

  // What the world lays over this process's env: the scratch home, its settings,
  // and only the shim and the system tools, except in the world that has no `gh`
  // at all, which gets a mirror of the system PATH with gh left out, since a
  // runner ships the real one in /usr/bin.
  const over = homeEnv(path.join(root, 'home'), {
    WORKKIT_USER_DIR: workflowHome,
    PATH: gh ? systemPathWith(bin) : joinPath(bin, basePathWithout(root, 'gh')),
  });
  return {
    root,
    over,
    ghCalls: () => readArgv(ghLog),
    dispatched: () => readArgv(ghLog).filter((c) => c[0] === 'workflow' && c[1] === 'run'),
    env: { ...process.env, ...over },
  };
};

/** dispatchBrief() in this process, under the world's env. */
const dispatch = (world) => underEnv(world.over, () => dispatchBrief());

describe('jobs/brief-dispatch: the day going over', () => {
  test('a dispatch that lands names the workflow, the repo, and what happens next', async () => {
    const world = mkWorld();
    const answer = await dispatch(world);
    assert.strictEqual(answer.dispatched, true, `the dispatch was made: ${JSON.stringify(answer)}`);
    const sent = world.dispatched();
    assert.strictEqual(sent.length, 1, `one workflow run: ${fmtCalls(world.ghCalls())}`);
    assert.strictEqual(sent[0][2], 'workkit-brief.yml', 'the brief workflow');
    assert.strictEqual(sent[0][3], '--repo', 'on a repo');
    assert.strictEqual(sent[0][4], 'owner/private-home', 'the home repo, where the secrets live');
    assert.strictEqual(answer.slug, 'owner/private-home', 'the repo a caller points a person at');
    assert.match(answer.line, /dispatched workkit-brief\.yml on owner\/private-home/, `and the line says so: ${answer.line}`);
    cleanup(world.root);
  });

  test('the secrets are checked on the same repo the dispatch names', async () => {
    const world = mkWorld({ home: 'owner/other-home' });
    await dispatch(world);
    const listed = world.ghCalls().filter((c) => c[0] === 'secret' && c[1] === 'list');
    assert.strictEqual(listed.length, 1, 'one listing');
    assert.ok(listed[0].join(' ').includes('owner/other-home'), `on the home repo: ${listed[0].join(' ')}`);
    cleanup(world.root);
  });
});

describe('jobs/brief-dispatch: every refusal is named', () => {
  const refusals = [
    ['gh is not on this machine', { gh: false }, /gh is not on this machine/],
    ['no home repo is configured', { home: null }, /no home repo is configured/],
    ['the secrets could not be listed', { secretsUnlistable: true }, /the secrets on owner\/private-home could not be listed/],
    ['the repo carries no secrets at all', { secrets: [] }, /carries no secrets/],
    ['the OAuth token is missing', { secrets: ['WORKKIT_GITHUB_TOKEN'] }, /does not carry CLAUDE_CODE_OAUTH_TOKEN/],
    ['the board token is missing', { secrets: ['CLAUDE_CODE_OAUTH_TOKEN'] }, /does not carry WORKKIT_GITHUB_TOKEN/],
    ['the trigger did not land', { dispatch: false }, /did not land/],
  ];

  for (const [why, over, pattern] of refusals) {
    test(`${why}: the reason is set and no day goes over`, async () => {
      const world = mkWorld(over);
      const answer = await dispatch(world);
      assert.strictEqual(answer.dispatched, false, `the dispatch was refused: ${JSON.stringify(answer)}`);
      assert.match(answer.reason, pattern, `and says why: ${answer.reason}`);
      if (over.dispatch !== false) {
        assert.strictEqual(world.dispatched().length, 0, `nothing was triggered: ${fmtCalls(world.ghCalls())}`);
      }
      cleanup(world.root);
    });
  }

  test("a secrets listing gh refused ends on gh's own reason", async () => {
    const world = mkWorld({ secretsUnlistable: true });
    const answer = await dispatch(world);
    assert.strictEqual(answer.reason, `the secrets on owner/private-home could not be listed: ${OFFLINE}`, 'the reason');
    cleanup(world.root);
  });

  test("a trigger gh refused ends on gh's own reason", async () => {
    const world = mkWorld({ dispatch: false });
    const answer = await dispatch(world);
    assert.strictEqual(answer.reason, `gh workflow run workkit-brief.yml on owner/private-home did not land: ${FORBIDDEN}`, 'the reason');
    cleanup(world.root);
  });
});

describe('jobs/brief-dispatch: the program', () => {
  test('the slug on line 1 and the line or the reason on line 2, 0 dispatched and 1 refused', () => {
    const landed = mkWorld();
    const ok = run(process.execPath, [PROGRAM], { env: landed.env });
    const [slug, line] = ok.stdout.split('\n');
    assert.strictEqual(ok.status, 0, `dispatched, stderr: ${ok.stderr}`);
    assert.strictEqual(slug, 'owner/private-home', 'the home repo first');
    assert.match(line, /dispatched workkit-brief\.yml on owner\/private-home/, `then the line: ${ok.stdout}`);
    cleanup(landed.root);

    const none = mkWorld({ home: null });
    const refused = run(process.execPath, [PROGRAM], { env: none.env });
    const [noSlug, reason] = refused.stdout.split('\n');
    assert.strictEqual(refused.status, 1, `refused, stderr: ${refused.stderr}`);
    assert.strictEqual(noSlug, '', 'no home repo, so an empty first line');
    assert.match(reason, /no home repo is configured/, `then the reason: ${refused.stdout}`);
    cleanup(none.root);
  });

  // Once gh is found the program reads the machine folder before gh runs. PATH is a node
  // gh's folder and node's alone: Git's usr/bin, where cygpath lives, is left off.
  test('a WORKKIT_USER_DIR in the shell\'s spelling with no cygpath on PATH: the one line naming WORKKIT_USER_DIR and the fix, exit 1, no stack, no gh', {
    skip: !IS_WINDOWS && 'off Windows a machine folder is never handed to cygpath',
  }, () => {
    const world = mkWorld();
    const folder = shellPath(world.over.WORKKIT_USER_DIR);
    const bin = path.join(world.root, 'node-bin');
    const ran = path.join(world.root, 'gh-ran');
    fs.mkdirSync(bin);
    // `env node`, so run.js names node its runner whatever node's own path holds, with no bash on PATH.
    fs.writeFileSync(path.join(bin, 'gh'), `#!/usr/bin/env node\nrequire('fs').writeFileSync(${JSON.stringify(ran)}, '');\n`, { mode: 0o755 });
    const res = run(process.execPath, [PROGRAM], {
      env: { ...world.env, WORKKIT_USER_DIR: folder, PATH: joinPath(bin, NODE_DIR) },
    });
    assert.strictEqual(res.status, 1, `exit 1, got: ${res.stdout}${res.stderr}`);
    assert.strictEqual(res.stdout, '', 'nothing on stdout');
    assert.strictEqual(res.stderr, `workkit: cannot read WORKKIT_USER_DIR (${folder}): cygpath could not convert it (ENOENT); start the command from Git Bash, or set WORKKIT_USER_DIR to a drive path (C:/Users/name)\n`, 'the one line');
    assert.doesNotMatch(res.stderr, /^ {4}at /m, `no stack line, got: ${res.stderr}`);
    assert.strictEqual(fs.existsSync(ran), false, 'and gh never ran');
    cleanup(world.root);
  });
});
