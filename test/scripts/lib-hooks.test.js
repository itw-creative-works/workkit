// Tests for workflow/lib/hooks.js, the one hook mechanism every command, ship
// stage and CI step fires through: `runHooks(root, event, version)` runs the
// commands the merged settings declare under `hooks.<event>`, in order, from the
// root, only where the repo's own file says `"enabled": true`, each with the six
// WORKKIT_* context variables; a fourth argument hands afterCloudTest its session ids and
// each command a time; `withHooks(root, name, work, version)` wraps a unit
// of work in its before and after pair. Each case calls it in a child node, since the hooks
// share the caller's stdio, and each fixture command leaves a mark on disk.

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, WORKKIT_DIR, SPAWN_TIMEOUT,
} = require('../lib/harness');
const {
  IS_WINDOWS, SYSTEM_PATH, homeEnv, shellPath, spawnSync,
} = require('../lib/platform');
const { enabledWith, lines } = require('../lib/ship-world');
const { mkRepo } = require('../lib/git-repo');
const { STAYS } = require('../lib/supervise');

const LIB = path.join(__dirname, '..', '..', 'workflow', 'lib', 'hooks.js');

// Every event, typed from the issue's event table: each command's, the ship's,
// each ship stage's and CI's install pair, then the one a cloud test run fires, which has no before.
const HOOK_EVENTS = [
  'Setup', 'Update', 'SitePublish', 'Brief', 'PublicIntake', 'PublicMirror', 'PublicClose',
  'IssueComment', 'IssueCreate', 'IssueEdit', 'IssueClose', 'IssueTransfer', 'Enable', 'Heal', 'Note', 'Ship',
  'Commit', 'Push', 'Merge', 'Release', 'Publish', 'Deploy', 'Install',
].flatMap((name) => [`before${name}`, `after${name}`]).concat('afterCloudTest');

// The context a hook runs with; SEES is a hook writing each as NAME=value, `<unset>` for one unset.
const CONTEXT = ['WORKKIT_EVENT', 'WORKKIT_REPO', 'WORKKIT_VERSION', 'WORKKIT_TAG', 'WORKKIT_PREVIOUS_TAG'];
const SEES = `printf '%s\\n' ${CONTEXT.map((v) => `"${v}=$\{${v}-<unset>}"`).join(' ')} >> context.txt`;
const GITHUB_ORIGIN = 'https://github.com/acme/app.git';
// The time given to a hook that never ends by itself.
const SHORT_MS = 300;
const SHALLOW = 'hooks: this clone is shallow, so WORKKIT_PREVIOUS_TAG is unset; git fetch --unshallow gives the hooks the full history';

// Calls runHooks(root, event, version, options), an empty version none and the options JSON, and exits with what it returned;
// any return but 0 or 1 is exit 9.
const DRIVER = [
  'const [lib, root, event, version, options] = process.argv.slice(1);',
  'Promise.resolve(require(lib).runHooks(root, event, version || undefined, options && JSON.parse(options)))',
  '  .then((code) => process.exit(code === 0 || code === 1 ? code : 9));',
].join('\n');

// Calls withHooks(root, name, work, version), the work appending `work` to <order> and answering <code>; exits with what withHooks answered.
const WITH_DRIVER = [
  "const fs = require('fs');",
  'const [lib, root, name, code, order, version] = process.argv.slice(1);',
  "const work = () => { fs.appendFileSync(order, 'work\\n'); return Number(code); };",
  'Promise.resolve(require(lib).withHooks(root, name, work, version))',
  "  .then((answer) => process.exit(Number.isInteger(answer) && answer >= 0 && answer < 9 ? answer : 9));",
].join('\n');

/**
 * A case's world: a home, and a repo with an empty `sub/` the driver starts
 * from. `settings` given as a string is written as it is, an object as JSON,
 * and `undefined` writes no settings file at all. `mark(name)` reads a file at
 * the repo root, null when it is not there.
 */
const mkWorld = (settings) => {
  const dir = mkTmp('lib-hooks-');
  const home = path.join(dir, 'home');
  const repo = path.join(dir, 'repo');
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(path.join(repo, 'sub'), { recursive: true });
  if (settings !== undefined) {
    fs.mkdirSync(path.join(repo, WORKKIT_DIR), { recursive: true });
    fs.writeFileSync(path.join(repo, WORKKIT_DIR, 'settings.json'), typeof settings === 'string' ? settings : JSON.stringify(settings));
  }
  return { dir, home, repo, sub: path.join(repo, 'sub'), mark: markIn(repo) };
};

/** Reads a file at the repo root, null when it is not there. */
const markIn = (repo) => (name) => {
  const file = path.join(repo, name);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
};

/** Writes the world's machine settings file. */
const machineFile = (w, settings) => {
  const file = path.join(w.home, WORKKIT_DIR, 'settings.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof settings === 'string' ? settings : JSON.stringify(settings));
  return file;
};

/**
 * mkWorld's shape as a git repo: `origin` its origin URL (the fixture's, on no
 * GitHub, unless given), then one empty `chore(release): <version>` commit per
 * `[version, body]`, `body` its message body or null: the walk reads messages only.
 */
const mkGitWorld = (settings, { origin = null, releases = [] } = {}) => {
  const g = mkRepo('lib-hooks-git-', { 'sub/.keep': '' });
  if (origin) g.git('remote', 'set-url', 'origin', origin);
  g.write(`${WORKKIT_DIR}/settings.json`, typeof settings === 'string' ? settings : JSON.stringify(settings));
  for (const [version, body] of releases) {
    g.git('commit', '-q', '--allow-empty', '-m', `chore(release): ${version}`, ...(body === null ? [] : ['-m', body]));
  }
  return {
    dir: g.dir, home: path.join(g.dir, 'home'), repo: g.repo, sub: path.join(g.repo, 'sub'), mark: markIn(g.repo),
  };
};

/** The context each SEES hook wrote, as one object per run, each unset variable left out. */
const contextsOf = (w) => {
  const text = w.mark('context.txt');
  if (text === null) return [];
  const runs = [];
  lines(text).forEach((line, i) => {
    if (i % CONTEXT.length === 0) runs.push({});
    const [name, ...rest] = line.split('=');
    const value = rest.join('=');
    if (value !== '<unset>') runs[runs.length - 1][name] = value;
  });
  return runs;
};

const spawnDriver = (w, source, args, stdio, PATH, env) => spawnSync(process.execPath, ['-e', source, LIB, w.repo, ...args], {
  cwd: w.sub,
  env: homeEnv(w.home, { ...env, PATH }),
  stdio,
  encoding: 'utf8',
  timeout: SPAWN_TIMEOUT,
});

/** A driver run with stdout and stderr in one file: `all` is that file, in write order. */
const runAll = (w, source, args, PATH, env) => {
  const outFile = path.join(w.dir, 'output.log');
  const fd = fs.openSync(outFile, 'w');
  let res;
  try {
    res = spawnDriver(w, source, args, ['ignore', fd, fd], PATH, env);
  } finally {
    fs.closeSync(fd);
  }
  assert.notStrictEqual(res.status, null, `the driver finished (no timeout): ${res.error || ''}`);
  return { code: res.status, all: fs.readFileSync(outFile, 'utf8') };
};

/** runHooks with both streams in one: `version` is its third argument. */
const run = (w, event = 'afterPublish', PATH = SYSTEM_PATH, env = {}, version = null) => runAll(w, DRIVER, [event, ...(version ? [version] : [])], PATH, env);

/** runHooks for afterCloudTest, `options` its fourth argument, both streams in one. */
const afterCloudTest = (w, options, env = {}) => runAll(w, DRIVER, ['afterCloudTest', '', JSON.stringify(options)], SYSTEM_PATH, env);

/** runHooks with its two streams apart. */
const runPiped = (w, event = 'afterPublish') => {
  const res = spawnDriver(w, DRIVER, [event], ['ignore', 'pipe', 'pipe'], SYSTEM_PATH, {});
  assert.notStrictEqual(res.status, null, `the driver finished (no timeout): ${res.error || ''}`);
  return { code: res.status, out: res.stdout || '', err: res.stderr || '' };
};

/** withHooks(root, `name`, work, `version`), the work answering `code`; `order` is the order file's lines. */
const wrap = (w, name, code, version = null) => {
  const res = runAll(w, WITH_DRIVER, [name, String(code), path.join(w.repo, 'order.txt'), ...(version ? [version] : [])], SYSTEM_PATH, {});
  return { ...res, order: lines(w.mark('order.txt') || '') };
};

// A cloud session and a CI runner as each tells itself; homeEnv starts from an empty env, so a machine run carries neither.
const CLOUD = { CLAUDE_CODE_REMOTE: 'true' };
const CI = { CI: 'true', GITHUB_ACTIONS: 'true' };

/** Settings turning workkit on with `entries` (whole entry objects) under `event`. */
const enabledEntries = (event, entries) => ({ enabled: true, hooks: { [event]: entries } });

describe('hooks: a repo not enabled', () => {
  test('no settings, an empty file, one that does not parse, "enabled": false or no enabled key, with or without hooks for the event: nothing run, 0', () => {
    const hooks = { afterPublish: [{ command: 'echo ran >> ran.txt' }] };
    const shapes = {
      'no settings file': undefined,
      'an empty settings file': '',
      'a file that does not parse, saying enabled and declaring the hook': '{"enabled": true, "hooks": {"afterPublish": [{"command": "echo ran >> ran.txt"}]}',
      'a file whose JSON is no object': '[{"enabled": true}]',
      '"enabled": false and no hooks': { enabled: false },
      '"enabled": false with hooks for the event': { enabled: false, hooks },
      'no enabled key with hooks for the event': { hooks },
    };
    for (const [name, settings] of Object.entries(shapes)) {
      const w = mkWorld(settings);
      const { code, all } = run(w);
      assert.strictEqual(code, 0, `${name}: 0, got: ${all}`);
      assert.strictEqual(w.mark('ran.txt'), null, `${name}: nothing ran`);
    }
  });

  test('a machine settings file saying "enabled": true, with hooks for the event, turns no repo on: nothing run, 0', () => {
    const w = mkWorld({ hooks: { afterPublish: [{ command: 'echo ran >> ran.txt' }] } });
    machineFile(w, { enabled: true, hooks: { afterPublish: [{ command: 'echo machine >> ran.txt' }] } });
    const { code, all } = run(w);
    assert.strictEqual(code, 0, `0, got: ${all}`);
    assert.strictEqual(w.mark('ran.txt'), null, 'nothing ran');
  });
});

describe('hooks: an enabled repo', () => {
  test('no hooks for the event: nothing run, nothing on stdout, 0', () => {
    const shapes = {
      'no hooks key': { enabled: true },
      'an empty hooks object': { enabled: true, hooks: {} },
      'hooks for another event only': enabledWith({ afterDeploy: ['echo ran >> ran.txt'] }),
      'an empty list': { enabled: true, hooks: { afterPublish: [] } },
      'hooks null, which leaves the default lists': { enabled: true, hooks: null },
    };
    for (const [name, settings] of Object.entries(shapes)) {
      const w = mkWorld(settings);
      const { code, out, err } = runPiped(w);
      assert.strictEqual(code, 0, `${name}: 0, got: ${err}`);
      assert.strictEqual(out, '', `${name}: nothing on stdout`);
      assert.strictEqual(w.mark('ran.txt'), null, `${name}: nothing ran`);
    }
  });

  test('EVENTS is the event table, and each event runs its own hooks and no other event\'s', () => {
    assert.deepStrictEqual([...require(LIB).EVENTS].sort(), [...HOOK_EVENTS].sort(), 'every event of the table, and no other');
    const w = mkWorld(enabledWith(Object.fromEntries(HOOK_EVENTS.map((e) => [e, [`echo ${e} >> ran.txt`]]))));
    for (const event of HOOK_EVENTS) {
      const { code, all } = run(w, event);
      assert.strictEqual(code, 0, `${event}: 0, got: ${all}`);
    }
    assert.deepStrictEqual(lines(w.mark('ran.txt') || ''), HOOK_EVENTS, 'each run ran its own event\'s hook alone');
  });

  test('each command runs through bash at the root, announced before it, its streams passed through; all passing is 0', () => {
    const first = 'echo one >> order.txt && echo out-one && echo err-one >&2';
    const second = 'printf "%s\\n" two | cat >> order.txt; echo out-two';
    const w = mkWorld(enabledWith({ afterPublish: [first, second] }));
    const { code, all } = run(w);
    assert.strictEqual(code, 0, `0, got: ${all}`);
    assert.deepStrictEqual(lines(all), [
      `hooks: afterPublish [1/2] ${first}`,
      'out-one',
      'err-one',
      `hooks: afterPublish [2/2] ${second}`,
      'out-two',
    ], 'each [i/n] line before its command\'s output');
    assert.strictEqual(w.mark('order.txt'), 'one\ntwo\n', 'both ran, in order, at the root');
    assert.strictEqual(fs.existsSync(path.join(w.sub, 'order.txt')), false, 'nothing ran in the folder the caller stood in');

    const apart = mkWorld(enabledWith({ afterPublish: ['echo out-mark; echo err-mark >&2'] }));
    const piped = runPiped(apart);
    assert.strictEqual(piped.code, 0, `0, got: ${piped.err}`);
    assert.strictEqual(piped.out, 'out-mark\n', 'stdout is the command\'s alone');
    assert.deepStrictEqual(lines(piped.err), ['hooks: afterPublish [1/1] echo out-mark; echo err-mark >&2', 'err-mark'], 'the hooks line and the command\'s stderr on stderr');
  });

  test('the merged settings: a machine file\'s list runs where the repo declares none for the event, and a repo list replaces it', () => {
    const machine = { hooks: { afterPublish: [{ command: 'echo machine >> ran.txt' }] } };
    const alone = mkWorld({ enabled: true });
    machineFile(alone, machine);
    const fromMachine = run(alone);
    assert.strictEqual(fromMachine.code, 0, `0, got: ${fromMachine.all}`);
    assert.strictEqual(alone.mark('ran.txt'), 'machine\n', 'the machine file\'s hook ran');

    const both = mkWorld(enabledWith({ afterPublish: ['echo repo >> ran.txt'] }));
    machineFile(both, machine);
    const fromRepo = run(both);
    assert.strictEqual(fromRepo.code, 0, `0, got: ${fromRepo.all}`);
    assert.strictEqual(both.mark('ran.txt'), 'repo\n', 'the repo\'s list alone ran');
  });
});

describe('hooks: withHooks wraps a unit of work in its pair', () => {
  const pair = (before, after) => enabledWith({ beforeNote: [before], afterNote: [after] });

  test('the work exits 0: before<Name>, the work, then after<Name>, and 0', () => {
    const w = mkWorld(pair('echo before >> order.txt', 'echo after >> order.txt'));
    const { code, all, order } = wrap(w, 'Note', 0);
    assert.strictEqual(code, 0, `0, got: ${all}`);
    assert.deepStrictEqual(order, ['before', 'work', 'after'], 'the before hook, the work, the after hook');
  });

  test('a failed before hook: the work never runs, the after hook never runs, its exited line, and 1', () => {
    const failing = 'echo before >> order.txt; exit 2';
    const w = mkWorld(pair(failing, 'echo after >> order.txt'));
    const { code, all, order } = wrap(w, 'Note', 0);
    assert.strictEqual(code, 1, `1, got: ${all}`);
    assert.deepStrictEqual(order, ['before'], 'the before hook alone ran');
    assert.ok(lines(all).includes(`hooks: beforeNote ${failing} exited 2`), `the exited line, got: ${all}`);
  });

  test('a failed after hook: the work ran, and 1 after its exited line', () => {
    const failing = 'echo after >> order.txt; exit 4';
    const w = mkWorld(pair('echo before >> order.txt', failing));
    const { code, all, order } = wrap(w, 'Note', 0);
    assert.strictEqual(code, 1, `1, got: ${all}`);
    assert.deepStrictEqual(order, ['before', 'work', 'after'], 'the work ran before the after hook');
    assert.ok(lines(all).includes(`hooks: afterNote ${failing} exited 4`), `the exited line, got: ${all}`);
  });

  test('the work exits non-zero: the after hook never runs, and the work\'s code is the answer', () => {
    const w = mkWorld(pair('echo before >> order.txt', 'echo after >> order.txt'));
    const { code, all, order } = wrap(w, 'Note', 3);
    assert.strictEqual(code, 3, `the work's 3, got: ${all}`);
    assert.deepStrictEqual(order, ['before', 'work'], 'no after hook');
  });

  test('a version given: before<Name> and after<Name> each see it, its tag and the previous tag', () => {
    const w = mkGitWorld(enabledWith({ beforeShip: [SEES], afterShip: [SEES] }), { origin: GITHUB_ORIGIN, releases: [['1.1.0', null], ['1.2.0', null]] });
    const { code, all } = wrap(w, 'Ship', 0, '1.2.0');
    assert.strictEqual(code, 0, `0, got: ${all}`);
    const versioned = {
      WORKKIT_REPO: 'acme/app', WORKKIT_VERSION: '1.2.0', WORKKIT_TAG: 'v1.2.0', WORKKIT_PREVIOUS_TAG: 'v1.1.0',
    };
    assert.deepStrictEqual(contextsOf(w), [
      { WORKKIT_EVENT: 'beforeShip', ...versioned },
      { WORKKIT_EVENT: 'afterShip', ...versioned },
    ], 'both hooks of the pair saw the version');
  });
});

describe('hooks: the context a hook runs with', () => {
  test('a calling run\'s five values never reach a hook: it sees its own, and one with no value is unset, never empty', () => {
    const OUTER = Object.fromEntries(CONTEXT.map((v) => [v, 'outer']));
    const full = mkGitWorld(enabledWith({ afterRelease: [SEES] }), { origin: GITHUB_ORIGIN, releases: [['1.0.0', null], ['1.1.0', null]] });
    const released = run(full, 'afterRelease', SYSTEM_PATH, OUTER, '1.1.0');
    assert.strictEqual(released.code, 0, `afterRelease: 0, got: ${released.all}`);
    assert.deepStrictEqual(contextsOf(full), [{
      WORKKIT_EVENT: 'afterRelease', WORKKIT_REPO: 'acme/app', WORKKIT_VERSION: '1.1.0', WORKKIT_TAG: 'v1.1.0', WORKKIT_PREVIOUS_TAG: 'v1.0.0',
    }], 'all five the run\'s own');
    const bare = mkGitWorld(enabledWith({ afterCommit: [SEES] }));
    const committed = run(bare, 'afterCommit', SYSTEM_PATH, OUTER);
    assert.strictEqual(committed.code, 0, `afterCommit: 0, got: ${committed.all}`);
    assert.deepStrictEqual(contextsOf(bare), [{ WORKKIT_EVENT: 'afterCommit' }], 'no version and no GitHub origin: the event alone, the other four unset');
  });

  test('every event: WORKKIT_EVENT is the event and WORKKIT_REPO the GitHub origin\'s owner/name', () => {
    const w = mkGitWorld(enabledWith(Object.fromEntries(HOOK_EVENTS.map((e) => [e, [SEES]]))), { origin: GITHUB_ORIGIN });
    for (const event of HOOK_EVENTS) {
      const { code, all } = run(w, event);
      assert.strictEqual(code, 0, `${event}: 0, got: ${all}`);
    }
    assert.deepStrictEqual(contextsOf(w), HOOK_EVENTS.map((event) => ({ WORKKIT_EVENT: event, WORKKIT_REPO: 'acme/app' })), 'each run its name and the repo');
  });

  test('an origin on no GitHub, or a root in no git repo: WORKKIT_REPO unset', () => {
    const worlds = {
      'an origin on another host': mkGitWorld(enabledWith({ afterShip: [SEES] })),
      'no git repo': mkWorld(enabledWith({ afterShip: [SEES] })),
    };
    for (const [name, w] of Object.entries(worlds)) {
      const { code, all } = run(w, 'afterShip');
      assert.strictEqual(code, 0, `${name}: 0, got: ${all}`);
      assert.deepStrictEqual(contextsOf(w), [{ WORKKIT_EVENT: 'afterShip' }], `${name}: no WORKKIT_REPO`);
    }
  });

  test('release commits 1.0.0, 1.1.0 carrying Release: none, and 1.2.0: the hooks for 1.2.0 see v1.0.0 as the previous tag', () => {
    const w = mkGitWorld(enabledWith({ afterRelease: [SEES] }), { releases: [['1.0.0', null], ['1.1.0', 'Release: none'], ['1.2.0', null]] });
    const { code, all } = run(w, 'afterRelease', SYSTEM_PATH, {}, '1.2.0');
    assert.strictEqual(code, 0, `0, got: ${all}`);
    assert.deepStrictEqual(contextsOf(w), [{
      WORKKIT_EVENT: 'afterRelease', WORKKIT_VERSION: '1.2.0', WORKKIT_TAG: 'v1.2.0', WORKKIT_PREVIOUS_TAG: 'v1.0.0',
    }], 'the Release: none commit passed over');
    assert.ok(!lines(all).includes(SHALLOW), `a full history prints no shallow line, got: ${all}`);
  });

  test('a shallow clone holding no release commit: the shallow line once, WORKKIT_PREVIOUS_TAG unset', () => {
    const g = mkRepo('lib-hooks-shallow-', { 'sub/.keep': '' });
    g.git('commit', '-q', '--allow-empty', '-m', 'chore(release): 1.0.0');
    g.git('commit', '-q', '--allow-empty', '-m', 'feat: work');
    const clone = path.join(g.dir, 'clone');
    g.git('clone', '-q', '--depth', '1', pathToFileURL(g.repo).href, clone);
    fs.writeFileSync(path.join(clone, WORKKIT_DIR, 'settings.json'), enabledWith({ beforeRelease: [SEES] }));
    const w = {
      dir: g.dir, home: path.join(g.dir, 'home'), repo: clone, sub: path.join(clone, 'sub'), mark: markIn(clone),
    };
    const { code, all } = run(w, 'beforeRelease', SYSTEM_PATH, {}, '1.1.0');
    assert.strictEqual(code, 0, `0, got: ${all}`);
    assert.strictEqual(lines(all).filter((line) => line === SHALLOW).length, 1, `the shallow line once, got: ${all}`);
    assert.deepStrictEqual(contextsOf(w), [{ WORKKIT_EVENT: 'beforeRelease', WORKKIT_VERSION: '1.1.0', WORKKIT_TAG: 'v1.1.0' }], 'no previous tag');
  });

  test('no release commit below the version: WORKKIT_PREVIOUS_TAG unset, the version and its tag set', () => {
    const w = mkGitWorld(enabledWith({ beforeRelease: [SEES] }), { releases: [['1.2.0', null]] });
    const { code, all } = run(w, 'beforeRelease', SYSTEM_PATH, {}, '1.2.0');
    assert.strictEqual(code, 0, `0, got: ${all}`);
    assert.deepStrictEqual(contextsOf(w), [{ WORKKIT_EVENT: 'beforeRelease', WORKKIT_VERSION: '1.2.0', WORKKIT_TAG: 'v1.2.0' }], 'a first release');
    assert.ok(!lines(all).includes(SHALLOW), `a first release in a full clone prints no shallow line, got: ${all}`);
  });
});

describe('hooks: a command failing', () => {
  test('a command exiting non-zero: its exited line, 1, the later commands never run', () => {
    const w = mkWorld(enabledWith({ afterPublish: ['echo one >> order.txt', 'exit 3', 'echo three >> order.txt'] }));
    const { code, all } = run(w);
    assert.strictEqual(code, 1, `1, got: ${all}`);
    assert.ok(lines(all).includes('hooks: afterPublish exit 3 exited 3'), `the exited line, got: ${all}`);
    assert.strictEqual(w.mark('order.txt'), 'one\n', 'the first ran, the third did not');
  });

  test('a command ended by a signal: its did-not-finish line names the signal, 1, the later commands never run', { skip: IS_WINDOWS && 'Node sees no signal from a Git Bash process that ends itself on Windows' }, () => {
    const killed = 'kill -TERM $$';
    const w = mkWorld(enabledWith({ afterPublish: [killed, 'echo two >> order.txt'] }));
    const { code, all } = run(w);
    assert.strictEqual(code, 1, `1, got: ${all}`);
    assert.ok(lines(all).includes(`hooks: afterPublish ${killed} did not finish (SIGTERM)`), `the failure line, got: ${all}`);
    assert.strictEqual(w.mark('order.txt'), null, 'the second never ran');
  });

  test('a command that cannot start (no bash on PATH): its could-not-be-run line, 1, the later commands never run', () => {
    const w = mkWorld(enabledWith({ afterPublish: ['echo one >> order.txt', 'echo two >> order.txt'] }));
    const empty = path.join(w.dir, 'bin');
    fs.mkdirSync(empty);
    const { code, all } = run(w, 'afterPublish', empty);
    assert.strictEqual(code, 1, `1, got: ${all}`);
    assert.ok(lines(all).includes('hooks: afterPublish echo one >> order.txt could not be run, ENOENT'), `the failure line, got: ${all}`);
    assert.strictEqual(w.mark('order.txt'), null, 'neither command ran');
  });
});

describe('hooks: afterCloudTest, which hands on session ids and is given a time', () => {
  const IDS = `printf '%s\\n' "\${WORKKIT_CLOUD_SESSIONS-<unset>}" >> sessions.txt`;

  test('its hooks get the ids in WORKKIT_CLOUD_SESSIONS, separated by spaces; another event\'s hook sees none, a caller\'s own value included', () => {
    const w = mkWorld(enabledWith({ afterCloudTest: [IDS], afterShip: [IDS] }));
    const outer = { WORKKIT_CLOUD_SESSIONS: 'outer' };
    const cloud = afterCloudTest(w, { sessions: ['session_01A', 'session_01B'] }, outer);
    assert.strictEqual(cloud.code, 0, `afterCloudTest: 0, got: ${cloud.all}`);
    const ship = run(w, 'afterShip', SYSTEM_PATH, outer);
    assert.strictEqual(ship.code, 0, `afterShip: 0, got: ${ship.all}`);
    assert.strictEqual(w.mark('sessions.txt'), 'session_01A session_01B\n<unset>\n', 'the ids, then none');
  });

  test('a command that runs past the time it is given is ended: one line naming it, 1, the later commands never run', () => {
    const program = path.join(mkTmp('lib-hooks-stays-'), 'stays.js');
    fs.writeFileSync(program, `${STAYS};\n`);
    const stays = `exec "${shellPath(process.execPath)}" "${shellPath(program)}"`;
    const w = mkWorld(enabledWith({ afterCloudTest: [stays, 'echo two >> order.txt'] }));
    const { code, all } = afterCloudTest(w, { sessions: ['session_01A'], timeout: SHORT_MS });
    assert.strictEqual(code, 1, `1, got: ${all}`);
    const [announced, ...rest] = lines(all);
    assert.strictEqual(announced, `hooks: afterCloudTest [1/2] ${stays}`, 'the command announced');
    assert.strictEqual(rest.length, 1, `one line after it, got: ${all}`);
    assert.ok(rest[0].startsWith(`hooks: afterCloudTest ${stays} `), `the line names the command, got: ${rest[0]}`);
    assert.strictEqual(w.mark('order.txt'), null, 'the second never ran');
  });
});

describe('hooks: a bad declaration', () => {
  test('in an enabled repo, a hooks shape that is wrong: one line, nothing run, 1', () => {
    const marker = 'echo ran >> ran.txt';
    const shapes = {
      'the hooks block a list': { enabled: true, hooks: [{ command: marker }] },
      'the hooks block a string': { enabled: true, hooks: marker },
      'the event an object': { enabled: true, hooks: { afterPublish: { command: marker } } },
      'an entry a bare string': { enabled: true, hooks: { afterPublish: [marker] } },
      'an entry with no command': { enabled: true, hooks: { afterPublish: [{ command: marker }, {}] } },
      'an entry with an empty command': { enabled: true, hooks: { afterPublish: [{ command: marker }, { command: '' }] } },
      'an entry with a number command': { enabled: true, hooks: { afterPublish: [{ command: marker }, { command: 5 }] } },
    };
    for (const [name, settings] of Object.entries(shapes)) {
      const w = mkWorld(settings);
      const { code, all } = run(w);
      assert.strictEqual(code, 1, `${name}: 1, got: ${all}`);
      const got = lines(all);
      assert.strictEqual(got.length, 1, `${name}: one line, got: ${all}`);
      assert.ok(got[0].startsWith('hooks: '), `${name}: the line is the library's, got: ${got[0]}`);
      if (name.startsWith('the hooks block')) assert.ok(got[0].includes('hooks in .workkit/settings.json is not an object'), `${name}: the line names the file, got: ${got[0]}`);
      assert.strictEqual(w.mark('ran.txt'), null, `${name}: nothing ran`);
    }
  });

  test('a machine settings file whose hooks block is no object: one line naming it, nothing run, 1', () => {
    const w = mkWorld({ enabled: true, hooks: { afterPublish: [{ command: 'echo ran >> ran.txt' }] } });
    const machine = machineFile(w, { hooks: ['echo other'] });
    const { code, all } = run(w);
    assert.strictEqual(code, 1, `1, got: ${all}`);
    assert.deepStrictEqual(lines(all), [`hooks: hooks in ${machine} is not an object, so no afterPublish hook ran`]);
    assert.strictEqual(w.mark('ran.txt'), null, 'nothing ran');
  });

  test('a machine hooks block that is no object leaves a repo without "enabled": true alone: nothing run, 0', () => {
    const w = mkWorld({});
    machineFile(w, { hooks: ['echo other'] });
    const { code, all } = run(w);
    assert.strictEqual(code, 0, `0, got: ${all}`);
    assert.strictEqual(w.mark('ran.txt'), null, 'nothing ran');
  });
});

describe('hooks: a local-only entry', () => {
  const ENTRIES = [
    { command: 'echo one >> order.txt' },
    { command: 'echo local >> order.txt', local: true },
    { command: 'echo three >> order.txt', local: false },
  ];

  test('on a machine a local entry runs like any other, local false or absent alike', () => {
    for (const [name, env] of Object.entries({ 'no CLAUDE_CODE_REMOTE': {}, 'CLAUDE_CODE_REMOTE=false': { CLAUDE_CODE_REMOTE: 'false' } })) {
      const w = mkWorld(enabledEntries('afterRelease', ENTRIES));
      const { code, all } = run(w, 'afterRelease', SYSTEM_PATH, env);
      assert.strictEqual(code, 0, `${name}: 0, got: ${all}`);
      assert.deepStrictEqual(lines(all), [
        'hooks: afterRelease [1/3] echo one >> order.txt',
        'hooks: afterRelease [2/3] echo local >> order.txt',
        'hooks: afterRelease [3/3] echo three >> order.txt',
      ], `${name}: every entry announced and run`);
      assert.strictEqual(w.mark('order.txt'), 'one\nlocal\nthree\n', `${name}: all three ran, in order`);
    }
  });

  test('in a cloud session and in CI a local entry is skipped with its line in its place, and the entries after it still run', () => {
    for (const [where, env] of Object.entries({ 'a cloud session': CLOUD, CI })) {
      const w = mkWorld(enabledEntries('afterRelease', ENTRIES));
      const { code, all } = run(w, 'afterRelease', SYSTEM_PATH, env);
      assert.strictEqual(code, 0, `${where}: 0, got: ${all}`);
      const skip = lines(all).filter((line) => line.includes('hooks: afterRelease [2/3] echo local >> order.txt'));
      assert.strictEqual(skip.length, 1, `${where}: the local entry's line, its index and the total, got: ${all}`);
      assert.ok(skip[0].includes('skipped: local only'), `${where}: it says skipped, got: ${skip[0]}`);
      assert.strictEqual(w.mark('order.txt'), 'one\nthree\n', `${where}: the local entry alone did not run`);
    }
  });

  test('a failing entry stays loud beside a local one: 1, its line, the later entries never run', () => {
    const cloud = mkWorld(enabledEntries('afterRelease', [
      { command: 'echo local >> order.txt', local: true },
      { command: 'exit 3' },
      { command: 'echo three >> order.txt' },
    ]));
    const inCloud = run(cloud, 'afterRelease', SYSTEM_PATH, CLOUD);
    assert.strictEqual(inCloud.code, 1, `cloud: 1, got: ${inCloud.all}`);
    assert.ok(lines(inCloud.all).includes('hooks: afterRelease exit 3 exited 3'), `cloud: the exited line, got: ${inCloud.all}`);
    assert.strictEqual(cloud.mark('order.txt'), null, 'cloud: neither the skipped entry nor the one after the failure ran');

    const machine = mkWorld(enabledEntries('afterRelease', [
      { command: 'exit 4', local: true },
      { command: 'echo two >> order.txt' },
    ]));
    const onMachine = run(machine, 'afterRelease');
    assert.strictEqual(onMachine.code, 1, `machine: 1, got: ${onMachine.all}`);
    assert.ok(lines(onMachine.all).includes('hooks: afterRelease exit 4 exited 4'), `machine: the local entry's exited line, got: ${onMachine.all}`);
    assert.strictEqual(machine.mark('order.txt'), null, 'machine: the entry after the failing local one never ran');
  });

  test('a local that is neither true nor false is a shape error on a machine and in the cloud: one line, nothing run, 1', () => {
    const marker = 'echo ran >> ran.txt';
    const values = { 'the string "true"': 'true', 'the number 1': 1, 'a word': 'yes', 'an object': {} };
    for (const [name, local] of Object.entries(values)) {
      for (const [where, env] of Object.entries({ machine: {}, cloud: CLOUD })) {
        const w = mkWorld(enabledEntries('afterPublish', [{ command: marker }, { command: marker, local }]));
        const { code, all } = run(w, 'afterPublish', SYSTEM_PATH, env);
        assert.strictEqual(code, 1, `${name}, ${where}: 1, got: ${all}`);
        const got = lines(all);
        assert.strictEqual(got.length, 1, `${name}, ${where}: one line, got: ${all}`);
        assert.ok(got[0].startsWith('hooks: hooks.afterPublish['), `${name}, ${where}: the line names the entry, got: ${got[0]}`);
        assert.ok(got[0].endsWith('in the settings has a local that is not true or false, so no afterPublish hook ran'), `${name}, ${where}: the line says what is wrong, got: ${got[0]}`);
        assert.strictEqual(w.mark('ran.txt'), null, `${name}, ${where}: the valid entry before it did not run either`);
      }
    }
  });
});
