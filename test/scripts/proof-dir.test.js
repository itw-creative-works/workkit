// Tests for workflow/lib/proof-dir.js, the Node home of a proof run's folder: proofDir makes a
// new folder under proof/ in the kit's cache folder, first removing each run folder there last
// changed over a day ago, save one that holds `live` (a --live run's only copy of the live files),
// and save one a running process uses, its links unlinked first. proofBase names proof/ itself;
// proofHome seeds a run's own home with git's user config, the files proof.homeFiles names, the caller's
// downloaded browsers (which folders: browsers.test.js) and, on a Mac, an empty keychain, and
// proofEnv hands a command that home. In process, under a scratch HOME set before the module loads;
// the sweep and proofHome under a world's env in a node of their own.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, run,
} = require('../lib/harness');
const { homeEnv, nodeHomeEnv, samePath, stubToolJs } = require('../lib/platform');
const { proofBase, plantRun, daysAgo } = require('../lib/workflow-home');
const { kitUnder } = require('../lib/kit-under');
const { followingRemoval } = require('../lib/link-follow');
const { treeOf } = require('../lib/red-snapshot');
const { deadPid } = require('../lib/supervise');
const { onPath } = require('../../workflow/lib/run');

// A scratch HOME, and a machine folder outside it, for this process, set before
// proof-dir.js loads, so no run folder lands in the machine's own cache.
const HOME = mkTmp('proof-dir-home-');
const USER_DIR = mkTmp('proof-dir-kit-');
Object.assign(process.env, homeEnv(HOME, { WORKKIT_USER_DIR: USER_DIR }));

const kit = require('../../workflow/lib/proof-dir');

// What proofHome puts in the home of a caller with no .config/git; Library holds the keychain.
const SEEDED = process.platform === 'darwin' ? ['.gitconfig', 'Library'] : ['.gitconfig'];

describe('proofDir', () => {
  test('two calls each make their own new folder under <HOME>/.cache/workkit/proof, which proofBase names; none under WORKKIT_USER_DIR', async () => {
    const base = proofBase(HOME);
    assert.strictEqual(samePath(await kit.proofBase(), base, process.platform), true, `proofBase names ${base}`);
    const [a, b] = [await kit.proofDir(), await kit.proofDir()];
    for (const made of [a, b]) {
      assert.strictEqual(samePath(path.dirname(made), base, process.platform), true, `${made} sits directly under ${base}`);
      assert.strictEqual(fs.statSync(made).isDirectory(), true, `${made} was made`);
    }
    assert.strictEqual(samePath(a, b, process.platform), false, `two folders: ${a} and ${b}`);
    assert.deepStrictEqual(fs.readdirSync(USER_DIR), [], 'nothing made in the WORKKIT_USER_DIR folder');
  });

  test('a run folder changed over a day ago is removed first; one changed within the day and an old one holding live/ stay', async () => {
    plantRun(HOME, 'stale1', 2);
    plantRun(HOME, 'fresh1', 1 / 24);
    plantRun(HOME, 'kept1', 2, 'live/x');
    const made = await kit.proofDir();
    const base = proofBase(HOME);
    assert.strictEqual(fs.existsSync(path.join(base, 'stale1')), false, 'the stale run folder is gone');
    assert.strictEqual(fs.readFileSync(path.join(base, 'fresh1', 'copy', 'left.js'), 'utf8'), '', 'the fresh run folder is whole');
    assert.strictEqual(fs.readFileSync(path.join(base, 'kept1', 'live', 'x'), 'utf8'), '', 'the old folder holding live/ is whole');
    assert.strictEqual(samePath(path.dirname(made), base, process.platform), true, `the new folder ${made} sits under ${base}`);
  });

  test('a run folder two days old with a running process named in it stays; one naming a process that ended goes', async () => {
    const base = proofBase(HOME);
    plantRun(HOME, 'used01', 2, `used.${process.pid}`);
    plantRun(HOME, 'ended1', 2, `used.${deadPid()}`);
    await kit.proofDir();
    assert.strictEqual(fs.existsSync(path.join(base, 'used01')), true, 'a long run keeps its folder');
    assert.strictEqual(fs.existsSync(path.join(base, 'ended1')), false, 'nobody uses the other');
  });

  test('a proof that runs past a day keeps the folder proofDir made it', async () => {
    const made = await kit.proofDir();
    fs.utimesSync(made, daysAgo(2), daysAgo(2));
    await kit.proofDir();
    assert.strictEqual(fs.existsSync(made), true, 'its process still runs, so the next proof leaves it');
  });

  test('an old run folder whose copy links to a folder outside it, swept under a removal that follows links: every file of that folder kept, the run folder gone', () => {
    plantRun(HOME, 'linked1', 2);
    const run = path.join(proofBase(HOME), 'linked1');
    const outside = mkTmp('proof-dir-outside-');
    fs.mkdirSync(path.join(outside, 'sub'));
    fs.writeFileSync(path.join(outside, 'a.txt'), 'a\n');
    fs.writeFileSync(path.join(outside, 'sub', 'b.txt'), 'b\n');
    fs.symlinkSync(outside, path.join(run, 'copy', 'node_modules'), 'junction');
    kitUnder({ ...process.env, ...followingRemoval() }, 'proof-dir.js', 'proofDir', [[]]);
    assert.deepStrictEqual(treeOf(outside), { 'a.txt': 'file a\n', sub: 'dir', [path.join('sub', 'b.txt')]: 'file b\n' }, 'every file in the outside folder is still there');
    assert.strictEqual(fs.existsSync(run), false, 'the old run folder is gone');
  });
});

/** A machine folder whose settings hold <proof>. */
const userWith = (proof) => {
  const dir = mkTmp('proof-dir-user-');
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ proof }));
  return dir;
};

describe('proofHome', () => {
  test('a caller with XDG_CONFIG_HOME set: <dir>/home holds the caller\'s .gitconfig and no .config/git', () => {
    const caller = mkTmp('proof-dir-caller-');
    fs.writeFileSync(path.join(caller, '.gitconfig'), '[user]\n\temail = owner@example.com\n');
    fs.mkdirSync(path.join(caller, '.config', 'git'), { recursive: true });
    fs.writeFileSync(path.join(caller, '.config', 'git', 'ignore'), 'held.txt\n');
    const run = mkTmp('proof-dir-run-');
    const env = { ...process.env, ...nodeHomeEnv(caller), XDG_CONFIG_HOME: mkTmp('proof-dir-xdg-') };
    const [home] = kitUnder(env, 'proof-dir.js', 'proofHome', [[run]]);
    assert.strictEqual(samePath(home || '', path.join(run, 'home'), process.platform), true, `the home is <dir>/home, got: ${home}`);
    assert.deepStrictEqual(fs.readdirSync(home).sort(), SEEDED, 'the .gitconfig, no .config');
    assert.strictEqual(fs.readFileSync(path.join(home, '.gitconfig'), 'utf8'), '[user]\n\temail = owner@example.com\n', 'the caller\'s .gitconfig');
  });

  test('a caller home with no .gitconfig and no .config/git: <dir>/home is made holding an empty .gitconfig and no .config, never a refusal', () => {
    const run = mkTmp('proof-dir-run-');
    const [home] = kitUnder({ ...process.env, ...nodeHomeEnv(mkTmp('proof-dir-caller-')) }, 'proof-dir.js', 'proofHome', [[run]]);
    assert.strictEqual(samePath(home || '', path.join(run, 'home'), process.platform), true, `the home is <dir>/home, got: ${home}`);
    assert.deepStrictEqual(fs.readdirSync(home).sort(), SEEDED, 'the .gitconfig, no .config');
    assert.strictEqual(fs.readFileSync(path.join(home, '.gitconfig'), 'utf8'), '', 'an empty .gitconfig');
  });

  test('a caller with a downloaded Chrome: the home reads the same browser and the same note beside it, only the program folder a link to the caller\'s', () => {
    const caller = mkTmp('proof-dir-caller-');
    const chrome = path.join('.cache', 'puppeteer', 'chrome');
    const version = path.join(chrome, 'mac_arm-1');
    const program = path.join(version, 'chrome-mac-arm64');
    fs.mkdirSync(path.join(caller, program), { recursive: true });
    fs.writeFileSync(path.join(caller, program, 'bin'), 'the browser\n');
    fs.writeFileSync(path.join(caller, chrome, '.metadata'), '{"aliases":{}}\n');
    const [home] = kitUnder({ ...process.env, ...nodeHomeEnv(caller) }, 'proof-dir.js', 'proofHome', [[mkTmp('proof-dir-run-')]]);
    assert.strictEqual(fs.readFileSync(path.join(home, program, 'bin'), 'utf8'), 'the browser\n', 'the browser reads the same');
    assert.strictEqual(fs.readFileSync(path.join(home, chrome, '.metadata'), 'utf8'), '{"aliases":{}}\n', 'the note reads the same');
    assert.strictEqual(fs.lstatSync(path.join(home, version)).isDirectory(), true, 'the version folder is the run\'s own');
    assert.strictEqual(fs.realpathSync(path.join(home, program)), fs.realpathSync(path.join(caller, program)), 'the program folder is the caller\'s');
  });

  test('a file the machine\'s `proof.homeFiles` names, a key beside it, XDG_CONFIG_HOME unset or set: the home holds a copy of that file and nothing else of its folder; one that is not there is passed over', () => {
    const caller = mkTmp('proof-dir-caller-');
    const named = path.join('.tool', 'list.json');
    const listed = '{ "root": "/somewhere" }\n';
    fs.mkdirSync(path.join(caller, '.tool', 'more'), { recursive: true });
    fs.writeFileSync(path.join(caller, named), listed);
    fs.writeFileSync(path.join(caller, '.tool', 'more', '.env'), 'SERVICE_KEY="kept-here"\n');
    const user = userWith({ homeFiles: ['.tool/list.json', '.other/none.json'] });
    for (const XDG_CONFIG_HOME of [undefined, mkTmp('proof-dir-xdg-')]) {
      const env = { ...process.env, ...nodeHomeEnv(caller), WORKKIT_USER_DIR: user, XDG_CONFIG_HOME };
      const [home] = kitUnder(env, 'proof-dir.js', 'proofHome', [[mkTmp('proof-dir-run-')]]);
      const shown = `XDG_CONFIG_HOME ${XDG_CONFIG_HOME ? 'set' : 'unset'}`;
      assert.deepStrictEqual(treeOf(path.join(home, '.tool')), { 'list.json': `file ${listed}` }, `${shown}: the file alone`);
      fs.writeFileSync(path.join(home, named), '{}\n');
      assert.strictEqual(fs.readFileSync(path.join(caller, named), 'utf8'), listed, `${shown}: a write there leaves the caller's file`);
    }
  });
});

test('proofHome under a `proof.homeFiles` that is no list: it stops on the line naming the value, and makes no home', () => {
  const dir = mkTmp('proof-dir-run-');
  const env = { ...process.env, ...nodeHomeEnv(mkTmp('proof-dir-caller-')), WORKKIT_USER_DIR: userWith({ homeFiles: '.tool/list.json' }) };
  assert.throws(() => kitUnder(env, 'proof-dir.js', 'proofHome', [[dir]]), /proof\.homeFiles must be a list of files below your home, each written from there \(got "\.tool\/list\.json"\)/);
  assert.deepStrictEqual(fs.readdirSync(dir), []);
});

test('proofHome under a `proof.homeFiles` that names a folder: it stops on the line naming the setting and the folder, and makes no home', () => {
  const [dir, caller] = [mkTmp('proof-dir-run-'), mkTmp('proof-dir-caller-')];
  fs.mkdirSync(path.join(caller, '.tool'));
  const env = { ...process.env, ...nodeHomeEnv(caller), WORKKIT_USER_DIR: userWith({ homeFiles: ['.tool'] }) };
  assert.throws(() => kitUnder(env, 'proof-dir.js', 'proofHome', [[dir]]), /proof\.homeFiles names files, and \.tool is a folder/);
  assert.deepStrictEqual(fs.readdirSync(dir), []);
});

describe('proofHome: the keychain', { skip: process.platform !== 'darwin' && 'a keychain is macOS only' }, () => {
  /** `security <args>` under <env>, its answer trimmed of the quotes it puts around a path. */
  const security = (env, ...args) => {
    const { status, stdout, stderr } = run('/usr/bin/security', args, { env });
    return { status, said: stdout.trim().replace(/^"|"$/g, ''), err: stderr };
  };

  /** A caller with a keychain of its own, set as its default and its list, and the home proofHome makes for its run. */
  const keychainWorld = () => {
    const caller = mkTmp('proof-dir-caller-');
    const env = { ...process.env, ...nodeHomeEnv(caller) };
    const file = path.join(caller, 'Library', 'Keychains', 'caller.keychain-db');
    for (const name of ['Keychains', 'Preferences']) fs.mkdirSync(path.join(caller, 'Library', name), { recursive: true });
    for (const args of [['create-keychain', '-p', '', file], ['list-keychains', '-d', 'user', '-s', file], ['default-keychain', '-s', file]]) {
      const { status, err } = security(env, ...args);
      assert.strictEqual(status, 0, `the caller's ${args[0]}: ${err}`);
    }
    const settings = path.join(caller, 'Library', 'Preferences', 'com.apple.security.plist');
    const seen = () => ({ list: security(env, 'list-keychains').said, settings: fs.readFileSync(settings, 'utf8') });
    const before = seen();
    const [home] = kitUnder(env, 'proof-dir.js', 'proofHome', [[mkTmp('proof-dir-run-')]]);
    return { env, home, runEnv: kit.proofEnv(env, home), before, seen };
  };

  /** That the default keychain under <w>'s run env is the one in its home. */
  const assertOwnDefault = (w) => {
    const { said, err } = security(w.runEnv, 'default-keychain');
    assert.notStrictEqual(said, '', `a default keychain: ${err}`);
    assert.strictEqual(path.relative(fs.realpathSync(w.home), fs.realpathSync(said)), 'Library/Keychains/proof.keychain-db', 'the keychain in the run\'s home');
  };

  test('the default keychain under proofEnv is <home>/Library/Keychains/proof.keychain-db, which never locks itself, and none there is named login', () => {
    const w = keychainWorld();
    assertOwnDefault(w);
    const dir = path.join(w.home, 'Library', 'Keychains');
    // `security` says a keychain's settings on stderr.
    assert.match(security(w.runEnv, 'show-keychain-info', path.join(dir, 'proof.keychain-db')).err, /no-timeout/, 'no time limit');
    assert.deepStrictEqual(fs.readdirSync(dir).filter((name) => name.startsWith('login')), [], 'macOS takes one named login for the person\'s own');
  });

  test('a password stored under proofEnv with no keychain named reads back there, and the caller\'s keychain does not hold it', () => {
    const w = keychainWorld();
    // Before the store: with no default keychain it would open a window on the screen.
    assertOwnDefault(w);
    const item = ['-a', 'proof-dir', '-s', 'proof-dir-case'];
    const stored = security(w.runEnv, 'add-generic-password', ...item, '-w', 'kept');
    assert.strictEqual(stored.status, 0, `the store: ${stored.err}`);
    assert.strictEqual(security(w.runEnv, 'find-generic-password', ...item, '-w').said, 'kept', 'read back');
    const callers = security(w.env, 'find-generic-password', ...item);
    assert.strictEqual(callers.status, 44, `not found in the caller's: ${callers.said}${callers.err}`);
  });

  test('the caller\'s keychain list and its settings file are the same after proofHome made the run\'s keychain', () => {
    const w = keychainWorld();
    assertOwnDefault(w);
    assert.deepStrictEqual(w.seen(), w.before, 'the list and the settings file as they were');
  });
});

describe('proofEnv', () => {
  test('HOME and USERPROFILE are the home, WORKKIT_USER_DIR and WORKKIT_CLAUDE_HOME absent, PATH unchanged, the env handed in untouched', () => {
    const home = path.join(HOME, 'run', 'home');
    const env = {
      HOME: path.join(HOME, 'caller'),
      USERPROFILE: path.join(HOME, 'caller'),
      WORKKIT_USER_DIR: path.join(HOME, 'caller', '.workkit'),
      WORKKIT_CLAUDE_HOME: path.join(HOME, 'caller', '.claude'),
      PATH: process.env.PATH,
    };
    const before = { ...env };
    const own = { HOME: home, USERPROFILE: home, TRUST_STORES: 'none' };
    assert.deepStrictEqual(kit.proofEnv(env, home), { ...own, PATH: process.env.PATH }, 'the command\'s env');
    assert.deepStrictEqual(env, before, 'the env handed in is untouched');
  });

  // With none in the caller's env the kit adds none: the case above compares the whole env.
  test('a PUPPETEER_CACHE_DIR the caller set is handed on unchanged', () => {
    const { PUPPETEER_CACHE_DIR } = kit.proofEnv({ PUPPETEER_CACHE_DIR: '/a/cache' }, path.join(HOME, 'run', 'home'));
    assert.strictEqual(PUPPETEER_CACHE_DIR, '/a/cache', 'the caller\'s own choice');
  });
});

describe('proofEnv: mkcert, the maker of local https certificates', { skip: process.platform === 'win32' && 'on Windows mkcert\'s folder is no part of the home' }, () => {
  const FOLDER = process.platform === 'darwin' ? path.join('Library', 'Application Support', 'mkcert') : path.join('.local', 'share', 'mkcert');
  const RUN_HOME = path.join(HOME, 'run', 'home');
  /** The env of a caller with a home of its own, the folder mkcert keeps its root certificate in, which is there when <hasRoot>. */
  const callerEnv = (hasRoot, more = {}) => {
    const caller = mkTmp('proof-dir-caller-');
    fs.mkdirSync(path.join(caller, FOLDER), { recursive: true });
    if (hasRoot) fs.writeFileSync(path.join(caller, FOLDER, 'rootCA.pem'), 'a certificate\n');
    return { ...process.env, ...nodeHomeEnv(caller), CAROOT: undefined, XDG_DATA_HOME: undefined, TRUST_STORES: undefined, ...more };
  };

  test('the caller\'s own root certificate serves the run: CAROOT is its folder; one the caller set stays, and a caller whose folder holds none gets none, so none is made there', () => {
    const env = callerEnv(true);
    assert.strictEqual(kit.proofEnv(env, RUN_HOME).CAROOT, path.join(env.HOME, FOLDER));
    assert.strictEqual(kit.proofEnv(callerEnv(true, { CAROOT: '/a/root' }), RUN_HOME).CAROOT, '/a/root');
    assert.strictEqual(kit.proofEnv(callerEnv(true, { XDG_DATA_HOME: '/a/data' }), RUN_HOME).CAROOT, undefined, 'mkcert finds it there by itself');
    assert.strictEqual(kit.proofEnv(callerEnv(false), RUN_HOME).CAROOT, undefined);
  });

  test('a real `mkcert -install` in the run, of a caller with no root certificate: it ends well and never asks to be an administrator', { skip: onPath('mkcert') === null && 'mkcert is not installed' }, () => {
    const bin = mkTmp('proof-dir-bin-');
    const asked = path.join(bin, 'asked.log');
    for (const name of ['sudo', 'security', 'keytool', 'certutil']) {
      stubToolJs(bin, name, `require('fs').appendFileSync(${JSON.stringify(asked)}, '${name}\\n'); process.exit(1);`);
    }
    const home = mkTmp('proof-dir-home-');
    const env = kit.proofEnv(callerEnv(false, { PATH: `${bin}${path.delimiter}${process.env.PATH}` }), home);
    const res = run('mkcert', ['-install'], { env });
    assert.strictEqual(fs.existsSync(asked), false, `it asked: ${fs.existsSync(asked) && fs.readFileSync(asked, 'utf8')}`);
    assert.strictEqual(res.status, 0, `${res.stdout}${res.stderr}`);
  });
});
