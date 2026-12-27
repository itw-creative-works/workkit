// Tests for workflow/lib/proof-dir.js, the Node home of a proof run's folder: proofDir makes a
// new folder under proof/ in the kit's cache folder, first removing each run folder there last
// changed over a day ago, save one that holds `live` (a --live run's only copy of the live files),
// and save one a running process uses, its links unlinked first. proofBase names proof/ itself;
// proofHome seeds a run's own home with git's user config, omega's list of brands, the caller's
// downloaded browsers (which folders: browsers.test.js) and, on a Mac, an empty keychain, and
// proofEnv hands a command that home. In process, under a scratch HOME set before the module loads;
// the sweep and proofHome under a world's env in a node of their own.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, run,
} = require('../lib/harness');
const { homeEnv, nodeHomeEnv, samePath } = require('../lib/platform');
const { proofBase, plantRun, daysAgo } = require('../lib/workflow-home');
const { kitUnder } = require('../lib/kit-under');
const { followingRemoval } = require('../lib/link-follow');
const { treeOf } = require('../lib/red-snapshot');
const { deadPid } = require('../lib/supervise');

// A scratch HOME, and a machine folder outside it, for this process, set before
// proof-dir.js loads, so no run folder lands in the machine's own cache.
const HOME = mkTmp('proof-dir-home-');
const USER_DIR = mkTmp('proof-dir-kit-');
Object.assign(process.env, homeEnv(HOME, { WORKKIT_USER_DIR: USER_DIR }));

const kit = require('../../workflow/lib/proof-dir');

// What proofHome puts in the home of a caller with no .config/git and no .omega; Library holds the keychain.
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

  test('a caller with a .omega/brands.json and a key beside it, XDG_CONFIG_HOME unset or set: the home holds a copy of that file and nothing else of .omega', () => {
    const caller = mkTmp('proof-dir-caller-');
    const brands = path.join('.omega', 'brands.json');
    const listed = `${JSON.stringify({ parent: { root: path.join(caller, 'parent') } })}\n`;
    fs.mkdirSync(path.join(caller, '.omega', 'router'), { recursive: true });
    fs.writeFileSync(path.join(caller, brands), listed);
    fs.writeFileSync(path.join(caller, '.omega', 'router', '.env'), 'SERVICE_KEY="kept-here"\n');
    for (const XDG_CONFIG_HOME of [undefined, mkTmp('proof-dir-xdg-')]) {
      const env = { ...process.env, ...nodeHomeEnv(caller), XDG_CONFIG_HOME };
      const [home] = kitUnder(env, 'proof-dir.js', 'proofHome', [[mkTmp('proof-dir-run-')]]);
      const shown = `XDG_CONFIG_HOME ${XDG_CONFIG_HOME ? 'set' : 'unset'}`;
      assert.deepStrictEqual(treeOf(path.join(home, '.omega')), { 'brands.json': `file ${listed}` }, `${shown}: the file alone`);
      fs.writeFileSync(path.join(home, brands), '{}\n');
      assert.strictEqual(fs.readFileSync(path.join(caller, brands), 'utf8'), listed, `${shown}: a write there leaves the caller's file`);
    }
  });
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
    assert.deepStrictEqual(kit.proofEnv(env, home), { HOME: home, USERPROFILE: home, PATH: process.env.PATH }, 'the command\'s env');
    assert.deepStrictEqual(env, before, 'the env handed in is untouched');
  });

  // With none in the caller's env the kit adds none: the case above compares the whole env.
  test('a PUPPETEER_CACHE_DIR the caller set is handed on unchanged', () => {
    const { PUPPETEER_CACHE_DIR } = kit.proofEnv({ PUPPETEER_CACHE_DIR: '/a/cache' }, path.join(HOME, 'run', 'home'));
    assert.strictEqual(PUPPETEER_CACHE_DIR, '/a/cache', 'the caller\'s own choice');
  });
});
