// Tests for the Node `workkit doctor`'s identity lines: the sign-in under This
// machine and the App's installation under This repo. Each run is a scratch kit in
// a scratch repo whose origin is acme/rostered, the user's dir the scratch home's
// ~/.workkit, and the token service a real local stand-in. Then the doctor in a
// cloud session and off it, on a scratch machine with no repo.
// The shared prologue is ../workkit-cli/helpers.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  IDENTITY_NA, INSTALL_FIX, BOT_HINT, repoRoute, writeLogin, useTokenService, startServer, startService, attentionCount,
} = require('../../lib/identity');
const { mkOriginRepo } = require('../../lib/git-repo');
const { RETURNED_NOTHING, NO_GH } = require('../../lib/gh-stub-answers');
const {
  NODE_DIR, IS_WINDOWS, joinPath, shellPath, nodeTempEnv, basePathWithout, removeStubTool,
} = require('../../lib/platform');
const {
  cleanup, mkWorld, runCli, signInEnv, mkRepo, rosterRepo, mkKit, seedSettings, inNode, NOT_LOGGED_IN,
} = require('../workkit-cli/helpers');

/**
 * A scratch world, kit and opted-in repo whose origin is acme/rostered, enabled
 * on the roster unless `rostered` is false; WORKKIT_USER_DIR is the home's ~/.workkit,
 * so the roster, the settings and the login file share the one user dir every
 * reading of it agrees on.
 */
const mkScene = ({ rostered = true } = {}) => {
  const world = mkWorld();
  const { kit, script } = mkKit('owner/kit');
  const repo = mkRepo({ optIn: true });
  if (rostered) rosterRepo(world, repo, 'acme/rostered', { script, env: signInEnv(world, { node: false }) });
  else mkOriginRepo(repo, 'https://github.com/acme/rostered.git');
  return { world, kit, script, repo };
};

// The doctor's node is the one running this suite, after the world's stubs;
// `extra` lays over its env, as a GitHub host pointed at a stand-in.
const doctor = ({ world, script, repo }, extra = {}) => runCli(world, ['doctor'], {
  script,
  cwd: repo,
  env: signInEnv(world, { extra }),
});

/** The lines under the doctor's section header naming `title`, up to the next header. */
const section = (said, title) => {
  const lines = said.split('\n');
  const start = lines.findIndex((l) => !/^\s/.test(l) && l.includes(title));
  assert.ok(start >= 0, `the doctor prints a ${title} section, got: ${said}`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.trim() && !/^\s/.test(l));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
};

// The doctor writes a command in backticks; the Contract's code span cannot show them.
const NOT_SIGNED_IN = /not signed in; run `?workkit setup --login`?/;

/** The This repo lines naming acme/rostered's installation. */
const repoLines = (said) => section(said, 'This repo').split('\n')
  .filter((l) => l.includes('acme/rostered') && /installed/.test(l));

/**
 * A scratch machine with no repo and nothing cloned: the plugin installed,
 * ~/.local/bin on PATH, gh signed in unless `ghAuthed` is false, `gh api user`
 * answering `login` (by default octocat when signed in, nothing otherwise), and
 * a home repo named `repo` in the settings when given.
 */
const mkMachine = ({ repo, ghAuthed = true, login = ghAuthed ? 'octocat' : '' } = {}) => {
  const world = mkWorld({
    pluginInstalled: true, binOnPath: true, ghAuthed, login,
  });
  if (repo) seedSettings(world, { repo, publish: false, url: null });
  return world;
};

/** `workkit doctor` on `world`, node on PATH, CLAUDE_CODE_REMOTE `remote` when given. */
const machineDoctor = (world, remote) => runCli(world, ['doctor'], {
  env: { PATH: joinPath(world.env.PATH, NODE_DIR), ...(remote === undefined ? {} : { CLAUDE_CODE_REMOTE: remote }) },
});

/** The doctor's indented lines about the home repo itself. */
const homeLines = (said) => said.split('\n').filter((l) => /^ +\S+ home:/.test(l));

describe('workkit doctor: identity', () => {
  test('case 19: This machine says signed in as @<login>, or not signed in; run workkit setup --login as one attention item', async (t) => {
    const scene = mkScene();
    const service = await startService(t, 200, { token: 'ghs_probe', expires_at: '2099-01-01T00:00:00Z' });
    try {
      useTokenService(scene.world.home, `${service.url}/token`);
      const bare = doctor(scene);
      assert.match(bare.err, NOT_SIGNED_IN, `the warning on stderr says how to sign in, got: ${bare.err}`);
      assert.ok(!bare.said.includes('workkit login'), `and no longer names workkit login, got: ${bare.said}`);
      assert.ok(!bare.said.includes('signed in as @'), `and never names a login, got: ${bare.said}`);

      // The same scene signed in, the App installed: the one difference in the
      // count is the sign-in line.
      writeLogin(scene.world.home, { token: 'ghu_doctoruser', login: 'octocat' });
      const set = doctor(scene);
      assert.ok(section(set.said, 'This machine').includes('signed in as @octocat'), `This machine names the login, got: ${set.said}`);
      assert.ok(!set.said.includes('not signed in'), `and not the opposite, got: ${set.said}`);
      assert.strictEqual(attentionCount(bare.said) - attentionCount(set.said), 1, 'not signed in is one attention item');
    } finally {
      await service.close();
      cleanup(scene.world.root); cleanup(scene.kit); cleanup(scene.repo);
    }
  });

  test('This machine: a client whose --status fails with a two-line message is two indented identity warnings, none at column 0 and none blank', () => {
    const scene = mkScene();
    // The scene's kit holds its own client; this one refuses --status in two lines
    // with a blank line between them.
    fs.writeFileSync(path.join(scene.kit, 'workflow', 'identity', 'token.js'), [
      "process.stderr.write('settings.json does not parse\\n\\nfix it, then run workkit doctor again\\n');",
      'process.exit(1);',
    ].join('\n'));
    try {
      const res = doctor(scene);
      assert.match(res.err, /^ +⚠ identity: the client could not report its state: settings\.json does not parse$/m, `the first line is an indented identity warning, got: ${res.said}`);
      assert.match(res.err, /^ +⚠ identity: fix it, then run workkit doctor again$/m, `the second line is an indented identity warning of its own, got: ${res.said}`);
      assert.doesNotMatch(res.said, /^fix it, then run/m, `no line lands at column 0, got: ${res.said}`);
      assert.doesNotMatch(res.err, /⚠ identity: ?$/m, `the blank line is no empty warning, got: ${res.said}`);
    } finally {
      cleanup(scene.world.root); cleanup(scene.kit); cleanup(scene.repo);
    }
  });

  test('case 19: This repo, signed in with the origin on the roster: a 200 is installed and ok, a 412 a warning carrying the install page, then or run: workkit setup --bot as its own indented warning', async (t) => {
    const scene = mkScene();
    writeLogin(scene.world.home, { token: 'ghu_doctoruser', login: 'octocat' });
    const installed = await startService(t, 200, { token: 'ghs_probe', expires_at: '2099-01-01T00:00:00Z' });
    // The 412's stand-in is GitHub's API too, naming acme/rostered's owner id.
    const missing = await startServer(t, [
      { method: 'POST', url: '/token', status: 412, body: JSON.stringify({ error: 'not installed', fix: INSTALL_FIX }) },
      repoRoute('acme/rostered', 'acme/rostered', 4242),
    ], scene.world.root);
    try {
      useTokenService(scene.world.home, `${installed.url}/token`);
      const ok = doctor(scene);
      const okLines = repoLines(ok.said);
      assert.ok(okLines.length > 0 && okLines.every((l) => !l.includes('not installed')), `it says the App is installed on acme/rostered, got: ${ok.said}`);
      const asked = installed.requests().filter((r) => r.method === 'POST' && r.url === '/token');
      assert.ok(asked.length > 0, `the doctor asked the stand-in, got: ${JSON.stringify(installed.requests())}`);
      assert.ok(asked.every((r) => r.auth === 'Bearer ghu_doctoruser' && JSON.parse(r.body).repo === 'acme/rostered'), `with the login's bearer, for acme/rostered, got: ${JSON.stringify(asked)}`);

      useTokenService(scene.world.home, `${missing.url}/token`);
      const warn = doctor(scene, { GITHUB_API_URL: missing.url });
      assert.ok(repoLines(warn.said).some((l) => l.includes('not installed')), `it says the App is not installed on acme/rostered, got: ${warn.said}`);
      assert.ok(warn.said.includes('https://github.com/apps/workkit-agent'), `and carries the install page, got: ${warn.said}`);
      assert.ok(section(warn.said, 'This repo').split('\n').some((l) => /^ +⚠ identity: /.test(l) && l.endsWith(`identity: ${BOT_HINT}`)), `the refusal's next line is a warning of its own under This repo, got: ${warn.said}`);
      assert.strictEqual(attentionCount(warn.said) - attentionCount(ok.said), 1, 'not installed is one attention item');
    } finally {
      await installed.close();
      await missing.close();
      cleanup(scene.world.root); cleanup(scene.kit); cleanup(scene.repo);
    }
  });

  // The roster was written under the native spelling; only the doctor's run is
  // handed the shell's. Git Bash mounts /tmp on the temp folder, so that run keeps
  // this suite's own (each variable nodeTempEnv moves, unset where the suite's is),
  // the one shellPath computed the spelling against.
  test('This repo, with WORKKIT_USER_DIR in the shell\'s spelling: a rostered repo the App is not installed on still gets its not installed line', {
    skip: !IS_WINDOWS && 'off Windows a shell spelling and a native one are the same string',
  }, async (t) => {
    const scene = mkScene();
    writeLogin(scene.world.home, { token: 'ghu_doctoruser', login: 'octocat' });
    const missing = await startServer(t, [
      { method: 'POST', url: '/token', status: 412, body: JSON.stringify({ error: 'not installed', fix: INSTALL_FIX }) },
      repoRoute('acme/rostered', 'acme/rostered', 4242),
    ], scene.world.root);
    try {
      useTokenService(scene.world.home, `${missing.url}/token`);
      const suiteTemp = Object.fromEntries(Object.keys(nodeTempEnv('')).map((key) => [key, process.env[key]]));
      const warn = doctor(scene, {
        ...suiteTemp, GITHUB_API_URL: missing.url, WORKKIT_USER_DIR: shellPath(path.join(scene.world.home, '.workkit')),
      });
      assert.ok(repoLines(warn.said).some((l) => l.includes('not installed')), `it says the App is not installed on acme/rostered, got: ${warn.said}`);
    } finally {
      await missing.close();
      cleanup(scene.world.root); cleanup(scene.kit); cleanup(scene.repo);
    }
  });

  test('case 19: This repo keeps the shim\'s rule: an opted-in repo off the roster gets no installation line and no ask', async (t) => {
    const scene = mkScene({ rostered: false });
    writeLogin(scene.world.home, { token: 'ghu_doctoruser', login: 'octocat' });
    const service = await startService(t, 200, { token: 'ghs_probe', expires_at: '2099-01-01T00:00:00Z' });
    try {
      useTokenService(scene.world.home, `${service.url}/token`);
      const res = doctor(scene);
      assert.strictEqual(repoLines(res.said).length, 0, `no installation line for acme/rostered, got: ${res.said}`);
      assert.strictEqual(service.requests().length, 0, `the service is never asked, got: ${JSON.stringify(service.requests())}`);
    } finally {
      await service.close();
      cleanup(scene.world.root); cleanup(scene.kit); cleanup(scene.repo);
    }
  });

  test('This repo run first, with no machine line before it in the same run, still asks the service and says installed', async (t) => {
    const scene = mkScene();
    writeLogin(scene.world.home, { token: 'ghu_doctoruser', login: 'octocat' });
    const service = await startService(t, 200, { token: 'ghs_probe', expires_at: '2099-01-01T00:00:00Z' });
    try {
      useTokenService(scene.world.home, `${service.url}/token`);
      const res = inNode(scene.world, {
        file: 'workkit/identity.js',
        fn: 'identityReport',
        args: ['repo'],
        engine: path.dirname(scene.script),
        cwd: scene.repo,
        env: signInEnv(scene.world),
      });
      assert.strictEqual(res.code, 0, `the repo scope needs no attention, got: ${res.said}`);
      assert.match(res.out, /identity: workkit-agent\[bot\] installed on acme\/rostered$/m, `it says the App is installed, got: ${res.said}`);
      assert.ok(service.requests().some((r) => r.method === 'POST' && r.url === '/token'), `the service was asked, got: ${JSON.stringify(service.requests())}`);
    } finally {
      await service.close();
      cleanup(scene.world.root); cleanup(scene.kit); cleanup(scene.repo);
    }
  });
});

describe('workkit doctor: in a cloud session and off it', () => {
  test('case 4: in a cloud session, a home repo named with nothing cloned is a not-applicable home line the tally does not count', () => {
    const named = mkMachine({ repo: 'owner/workkit' });
    const unnamed = mkMachine();
    try {
      const withRepo = machineDoctor(named, 'true');
      const lines = homeLines(withRepo.said);
      assert.ok(lines.length > 0, `a home line prints, got: ${withRepo.said}`);
      assert.ok(lines.every((l) => !l.includes('⚠')), `and it is no warning, got: ${lines.join(' | ')}`);
      assert.ok(lines.every((l) => l.includes('not applicable')), `and it says not applicable, got: ${lines.join(' | ')}`);
      assert.strictEqual(attentionCount(withRepo.said), attentionCount(machineDoctor(unnamed, 'true').said), 'a named home with nothing cloned counts nothing more than no home at all');
    } finally {
      cleanup(named.root); cleanup(unnamed.root);
    }
  });

  test('case 5: gh not authenticated is one more item in the tally, on a machine and in a cloud session', () => {
    const authed = mkMachine();
    const unauthed = mkMachine({ ghAuthed: false });
    try {
      for (const remote of [undefined, 'true']) {
        const label = remote ? 'in a cloud session' : 'on a machine';
        const without = machineDoctor(unauthed, remote);
        assert.match(without.err, /^ +⚠ gh: [^\n]*not authenticated/m, `${label}: the gh warning prints, got: ${without.said}`);
        assert.strictEqual(attentionCount(without.said) - attentionCount(machineDoctor(authed, remote).said), 1, `${label}: it is one attention item`);
      }
    } finally {
      cleanup(authed.root); cleanup(unauthed.root);
    }
  });

  test("on a machine the gh login warning ends on gh auth status's own reason, before its fix", () => {
    const unauthed = mkMachine({ ghAuthed: false });
    try {
      const said = machineDoctor(unauthed).err;
      assert.ok(said.includes(`⚠ gh: installed but not authenticated: ${NOT_LOGGED_IN}; run \`gh auth login\``), `the warning, got: ${said}`);
    } finally {
      cleanup(unauthed.root);
    }
  });

  test('a machine with no gh warns with the one gh-missing cause, then what needs gh and where to get it', () => {
    const world = mkMachine();
    removeStubTool(world.bin, 'gh');
    try {
      const said = runCli(world, ['doctor'], { env: { PATH: joinPath(world.bin, basePathWithout(world.root, 'gh')) } }).err;
      assert.ok(said.includes(`⚠ ${NO_GH}; the label heals and the board need it (https://cli.github.com)`), `the warning, got: ${said}`);
    } finally {
      cleanup(world.root);
    }
  });

  test('case 12: in a cloud session gh api user is the gh check: a login is authenticated though gh auth status fails, no login warns ending on why', () => {
    const viaRest = mkMachine({ ghAuthed: false, login: 'octocat' });
    const noLogin = mkMachine({ ghAuthed: true, login: '' });
    const authed = mkMachine();
    try {
      const cloud = machineDoctor(viaRest, 'true');
      assert.ok(cloud.said.includes('gh: installed and authenticated'), `a login answered: gh is installed and authenticated, got: ${cloud.said}`);
      assert.doesNotMatch(cloud.said, /⚠ gh:/, `and no gh warning, got: ${cloud.said}`);
      assert.strictEqual(attentionCount(cloud.said), attentionCount(machineDoctor(authed, 'true').said), 'and no more attention than a machine gh fully signs in');
      assert.match(machineDoctor(viaRest).err, /⚠ gh: installed but not authenticated: .*; run `gh auth login`/, 'on a machine the check is still gh auth status');
      assert.ok(machineDoctor(noLogin, 'true').err.includes(`⚠ gh: installed but not authenticated: ${RETURNED_NOTHING}; run \`gh auth login\``), 'in a cloud session no login warns ending on why the account read gave none');
    } finally {
      cleanup(viaRest.root); cleanup(noLogin.root); cleanup(authed.root);
    }
  });

  test('in a cloud session the identity line is one not-applicable line on stdout, signed in or not, and the tally counts nothing for it', () => {
    const bare = mkMachine();
    const signed = mkMachine();
    writeLogin(signed.home, { token: 'ghu_doctoruser', login: 'octocat' });
    try {
      const unsigned = machineDoctor(bare, 'true');
      const set = machineDoctor(signed, 'true');
      for (const [label, res] of [['not signed in', unsigned], ['signed in', set]]) {
        assert.ok(res.out.includes(IDENTITY_NA), `${label}: the not-applicable line prints on stdout, got: ${res.said}`);
        assert.doesNotMatch(res.said, /⚠ identity:|signed in as @|not signed in/, `${label}: and no sign-in line beside it, got: ${res.said}`);
      }
      assert.strictEqual(attentionCount(unsigned.said), attentionCount(set.said), 'no login.json counts nothing more than a login');
    } finally {
      cleanup(bare.root); cleanup(signed.root);
    }
  });

  test('case 6: off the cloud the doctor is unchanged: CLAUDE_CODE_REMOTE unset or not true reads the same, and a home named with nothing cloned stays a counted warning', () => {
    const named = mkMachine({ repo: 'owner/workkit' });
    const unnamed = mkMachine();
    try {
      const off = machineDoctor(named);
      assert.strictEqual(machineDoctor(named, 'false').said, off.said, 'CLAUDE_CODE_REMOTE=false is off the cloud');
      assert.match(off.said, /^ +⚠ home:.*nothing is cloned/m, `the home warning prints, got: ${off.said}`);
      assert.strictEqual(attentionCount(off.said) - attentionCount(machineDoctor(unnamed).said), 1, 'and it is one attention item');
    } finally {
      cleanup(named.root); cleanup(unnamed.root);
    }
  });
});
