// Tests for the pure helpers in hooks/mods/markers.js: the gh journal folder's sized listing (journalSizes),
// journalsGrown, the pick of the journals a Bash call's Post hook reads, and journalLines, their lines read; the
// chat's own lines among them (bashFacts in hooks/mods/facts.js); the call's record in the session's store over the real journal files (markCall, callSince and journalSize in
// hooks/mods/guards.js); the marker paths and fullReviewOf, the full review a review marker records; the folders
// Git Bash means by a path, the home variables only Git Bash can read, and sessionPath, the session's PATH with the
// git shim's folder first. editPass, promptEdits and endRun: ./owner-pass.test.js. The record kept through the hooks
// module: test/mods/post-tool-use-bash.test.ts; the session's PATH set through it: test/mods/session-path.test.ts.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods, ghEntry } = require('../lib/mods-inputs');
const { OPT_IN_SHAPES, mkRepo } = require('../lib/git-repo');
const { samePath } = require('../lib/platform');
const { ioIn } = require('../../workflow/lib/io');

const markers = () => mods('markers');

const SHA1_THING = '15da8f6dacb5c1cbf08b4fbd577410882e5c5ae4';

const HOME = '/w/home/.workkit';
const A = '/w/home/.workkit/markers/claude-gh-journal/aaa';
const B = '/w/home/.workkit/markers/claude-gh-journal/bbb';
const C = '/w/home/.workkit/markers/claude-gh-journal/ccc';
const D = '/w/home/.workkit/markers/claude-gh-journal/ddd';
const SIZES = { [A]: 62, [B]: 0 };

describe('markers: journalSizes, the gh journal folder sized', () => {
  test('case 9: journalSizes lists the journal folder and answers each journal\'s full path and length, in name order', async () => {
    const listed = [];
    const list = async (dir) => {
      listed.push(dir);
      return ['bbb', 'aaa'];
    };
    const sized = await markers().journalSizes(list, async (journal) => SIZES[journal], HOME);
    assert.deepStrictEqual(listed, [`${HOME}/markers/claude-gh-journal`], 'the folder listed');
    assert.deepStrictEqual(sized, [{ journal: A, bytes: 62 }, { journal: B, bytes: 0 }], 'aaa before bbb, each with its length');
  });
});

describe('markers: journalsGrown', () => {
  const MARKS = [{ journal: A, bytes: 10 }, { journal: B, bytes: 20 }, { journal: C, bytes: 30 }];

  test('case 11: a grown journal answers its marked length, an unmarked one and one shorter than its mark 0, in the order after the call', () => {
    const now = [{ journal: D, bytes: 7 }, { journal: A, bytes: 15 }, { journal: C, bytes: 12 }];
    assert.deepStrictEqual(markers().journalsGrown(MARKS, now), [{ journal: D, bytes: 0 }, { journal: A, bytes: 10 }, { journal: C, bytes: 0 }], 'D from its start, A past 10, C from its start');
  });

  test('case 11: a journal at its marked length is left out', () => {
    const now = [{ journal: B, bytes: 20 }];
    assert.deepStrictEqual(markers().journalsGrown(MARKS, now), [], 'B at its length');
  });
});

describe('markers: journalLines, the gh journal\'s lines read', () => {
  const line = (n, session) => `${1700000000000 + n}\tissue\tedit\tacme/repo\t${n}\tstatus:building\tstatus:specced\t/w/repo\t${session}`;
  const read = (n, session) => ({
    ms: 1700000000000 + n, verb: 'issue', sub: 'edit', repo: 'acme/repo', numbers: [String(n)], add: ['status:building'], remove: ['status:specced'], cwd: '/w/repo', session,
  });

  test('a line of nine fields carries the session that ran gh, its last field, an empty one as \'\'; a line of eight is left out', () => {
    const eight = `1700000000003\tissue\tedit\tacme/repo\t3\tstatus:building\tstatus:specced\t/w/repo`;
    const text = `${line(1, 'sess-2')}\n${eight}\n${line(2, '')}\n`;
    assert.deepStrictEqual(markers().journalLines(text), [read(1, 'sess-2'), read(2, '')]);
  });
});

describe('facts: bashFacts, whose write each journal line is', () => {
  const claimBy = (n, session) => ghEntry({ numbers: [n], add: ['status:building'], session });
  const LINES = [claimBy(5, 'a'), claimBy(6, 'b'), claimBy(7, '')];
  const factsOf = (session) => mods('facts').bashFacts({ pluginRoot: '/kit' }, {}, { cwd: '/w/repo', lines: LINES, session });

  test('lines of the sessions a, b and none, the chain\'s session a: lines holds a\'s own and the one of none, allLines all three, in order', () => {
    const facts = factsOf('a');
    assert.deepStrictEqual(facts.lines, [LINES[0], LINES[2]], 'the chat\'s own lines: #5 and #7');
    assert.deepStrictEqual(facts.allLines, LINES, 'every line the call left');
  });

  test('the same lines, the chain with no session: every line counts as its own', () => {
    for (const none of [null, '']) assert.deepStrictEqual(factsOf(none).lines, LINES, `all three, the session ${JSON.stringify(none)}`);
  });
});

describe('markers: the call\'s record, markCall and callSince in hooks/mods/guards.js', () => {
  const guards = () => mods('guards');
  const CALL_MS = 1700000000000;
  const KEY = 'call:toolu_1';
  /**
   * A scratch repo and machine folder whose gh journal folder holds <journals> (name to text), and the machine io
   * over it, each program it starts recorded; its store answers from one map, as the engine's session store does.
   */
  const diskWorld = (journals = { aaa: 'x\n' }) => {
    const w = mkRepo('markers-disk-', { 'a.txt': 'a\n' }, undefined, { forNode: true });
    const base = ioIn(w.env);
    const starts = [];
    const store = new Map();
    const io = {
      ...base,
      now: () => CALL_MS,
      run: (argv, init) => { starts.push(argv); return base.run(argv, init); },
      storeGet: async (name) => store.get(name),
      storeSet: async (name, value) => { store.set(name, structuredClone(value)); },
      storeDrop: async (name) => { store.delete(name); },
    };
    const journalOf = (name) => `${w.workflowHome}/markers/claude-gh-journal/${name}`;
    for (const [name, text] of Object.entries(journals)) {
      fs.mkdirSync(path.dirname(journalOf(name)), { recursive: true });
      fs.writeFileSync(journalOf(name), text);
    }
    return {
      ...w, io, starts, store, journalOf, journal: journalOf('aaa'), root: fs.realpathSync.native(w.repo),
    };
  };
  // Every file under the machine folder's markers, relative to it, sorted.
  const markerFiles = (w) => {
    const dir = path.join(w.workflowHome, 'markers');
    return fs.readdirSync(dir, { recursive: true }).filter((rel) => fs.statSync(path.join(dir, rel)).isFile()).sort();
  };

  // A journal line the gate writes, its cwd empty so the opt-in filter keeps it, and the line read back.
  const lineOf = (n, repo) => `${CALL_MS + n}\tissue\tedit\t${repo}\t${n}\tstatus:qa\t\t\tsess-1\n`;
  const parsed = (n, repo) => ({ ms: CALL_MS + n, verb: 'issue', sub: 'edit', repo, numbers: [String(n)], add: ['status:qa'], remove: [], cwd: '', session: 'sess-1' });
  // Journal A, 62 bytes, and B, empty.
  const TWO = { aaa: `${'#'.repeat(61)}\n`, bbb: '' };

  test('case 1.1: markCall stores call:<id> as the start time, the call\'s repo root and each journal with its length in name order, and writes no file under markers/', async () => {
    const w = diskWorld(TWO);
    await guards().markCall(w.io, w.env, 'toolu_1', w.repo);
    assert.deepStrictEqual([...w.store.keys()], [KEY], 'one record, under the call\'s name');
    const { ms, root, journals } = w.store.get(KEY);
    assert.strictEqual(ms, CALL_MS, 'the start time');
    assert.strictEqual(samePath(root, w.root, process.platform), true, `the repo root ${w.root}, got: ${root}`);
    assert.deepStrictEqual(journals, [{ journal: w.journalOf('aaa'), bytes: 62 }, { journal: w.journalOf('bbb'), bytes: 0 }], 'A then B, each with its length');
    assert.deepStrictEqual(markerFiles(w), [path.join('claude-gh-journal', 'aaa'), path.join('claude-gh-journal', 'bbb')], 'the two journals alone');
  });

  test('case 1.2: callSince over that record, A grown by one line: the line, the start time and the root, the record dropped, and no program starts', async () => {
    const w = diskWorld(TWO);
    await guards().markCall(w.io, w.env, 'toolu_1', w.repo);
    fs.appendFileSync(w.journalOf('aaa'), lineOf(12, 'acme/repo'));
    w.starts.length = 0;
    const { lines, since, began } = await guards().callSince(w.io, w.env, 'toolu_1');
    assert.deepStrictEqual({ lines, since }, { lines: [parsed(12, 'acme/repo')], since: CALL_MS }, 'the #12 line and the start time');
    assert.strictEqual(samePath(began, w.root, process.platform), true, `began in ${w.root}, got: ${began}`);
    assert.strictEqual(w.store.has(KEY), false, 'the record dropped');
    assert.deepStrictEqual(w.starts, [], 'no program');
  });

  test('case 1.4: a record already read: callSince after another line is appended answers no lines, no start and no root', async () => {
    const w = diskWorld();
    await guards().markCall(w.io, w.env, 'toolu_1', w.dir);
    await guards().callSince(w.io, w.env, 'toolu_1');
    // A line the gate kept: a read that found a record here would hand it over as the call's.
    fs.appendFileSync(w.journal, lineOf(12, 'acme/repo'));
    w.starts.length = 0;
    assert.deepStrictEqual(await guards().callSince(w.io, w.env, 'toolu_1'), { lines: [], since: null, began: null }, 'no record, so nothing');
    assert.deepStrictEqual(w.starts, [], 'no program');
  });

  test('a journal that grew after the mark: callSince reads the lines it gained, not those before the mark, and no program starts', async () => {
    const w = diskWorld();
    fs.writeFileSync(w.journal, lineOf(11, 'acme/repo'));
    await guards().markCall(w.io, w.env, 'toolu_1', w.dir);
    fs.appendFileSync(w.journal, lineOf(12, 'acme/repo'));
    w.starts.length = 0;
    assert.deepStrictEqual(await guards().callSince(w.io, w.env, 'toolu_1'), { lines: [parsed(12, 'acme/repo')], since: CALL_MS, began: null }, 'the #12 line alone');
    assert.deepStrictEqual(w.starts, [], 'no tail, nor any other program');
  });

  // One read answers at most 4 MiB. The line's two-byte character starts on the last byte of the first range past
  // the mark, so a reader that decodes each range alone, or stops at the edge, breaks or loses the line.
  test('case 14b: a journal grown past 4 MiB: the line across the range edge arrives whole, its two-byte character included', async () => {
    const w = diskWorld();
    await guards().markCall(w.io, w.env, 'toolu_1', w.dir);
    const line = lineOf(12, 'acme/ré');
    const before = Buffer.byteLength(line.slice(0, line.indexOf('é')));
    const pad = 4 * 1024 * 1024 - 1 - before;
    fs.appendFileSync(w.journal, `${'#'.repeat(pad - 1)}\n${line}`);
    w.starts.length = 0;
    assert.deepStrictEqual(await guards().callSince(w.io, w.env, 'toolu_1'), { lines: [parsed(12, 'acme/ré')], since: CALL_MS, began: null }, 'the #12 line, whole');
    assert.deepStrictEqual(w.starts, [], 'and no program');
  });

  test('case 14: journalSize is the journal\'s length in bytes off its stat, 0 for a missing journal, and starts no program', async () => {
    const w = diskWorld();
    fs.writeFileSync(w.journal, 'héllo\n');
    assert.strictEqual(await guards().journalSize(w.io, w.journal), 7, 'six characters, seven bytes');
    assert.strictEqual(await guards().journalSize(w.io, w.journalOf('none')), 0, 'a missing journal');
    assert.deepStrictEqual(w.starts, [], 'no wc, nor any other program');
  });
});

describe('markers: the marker paths', () => {
  // The workflow home is handed over explicitly: the marker lives under its
  // markers folder, keyed by the sha1 of the root (SHA1_THING, of /repos/thing).
  const WH = '/w/home/.workkit';

  test('reviewMarkerPath is the review marker dir plus the sha of the root', async () => {
    assert.strictEqual(await markers().reviewMarkerPath('/repos/thing', WH), `${WH}/markers/claude-review-marker/${SHA1_THING}`, 'the path');
  });

  test('case 9: fullReviewOf is the time and the held paths a full review\'s one line holds; null for a bare time, no text, broken JSON or any other text', () => {
    const { fullReviewOf } = markers();
    const held = { 'src/x.js': '100644 e69de29bb2d1d6434b8b29ae775ad8c2e48c5391', 'src/gone.js': '' };
    const line = JSON.stringify({ ms: 1733150000000, held });
    assert.deepStrictEqual(fullReviewOf(line), { ms: 1733150000000, held }, 'the line');
    assert.deepStrictEqual(fullReviewOf(`${line}\n`), { ms: 1733150000000, held }, 'the line, a line end after it');
    for (const text of ['1733150000000', '', null, line.slice(0, -1), 'x', 'null', '{"ms":1733150000000}', '{"held":{}}']) {
      assert.strictEqual(fullReviewOf(text), null, `no full review in ${JSON.stringify(text)}`);
    }
  });

  test('triageMarkerPath is the triage marker dir plus the sha of the anchor', async () => {
    assert.strictEqual(await markers().triageMarkerPath('/repos/thing', WH), `${WH}/markers/claude-triage-marker/${SHA1_THING}`, 'the path');
  });

  test('suiteMarkerPath is the suite marker dir plus the sha of the root', async () => {
    assert.strictEqual(await markers().suiteMarkerPath('/repos/thing', WH), `${WH}/markers/claude-suite-marker/${SHA1_THING}`, 'the path');
  });

  test('sessionKey spells a session id as a file name, every character but a letter or a digit as _', () => {
    assert.strictEqual(markers().sessionKey('a1-b.c'), 'a1_b_c', 'the key');
  });

  test('crewRecordPath, the session\'s crew record the tower lists, is the crew-record folder plus the session key', async () => {
    assert.strictEqual(await markers().crewRecordPath('s-1', '/h'), '/h/markers/claude-crew-record/s_1', 'the path');
  });

  test('crewRecordDir, the folder the tower lists the crew records from, is the crew-record folder under the markers', () => {
    assert.strictEqual(markers().crewRecordDir('/h'), '/h/markers/claude-crew-record', 'the folder');
  });

  test('case 1: sessionMarkerPath is the kind\'s folder under the machine folder\'s markers plus the session key', async () => {
    assert.strictEqual(await markers().sessionMarkerPath('k', 'ab-12/c.d e', '/h'), '/h/markers/k/ab_12_c_d_e', 'the path');
  });

  test('case 2: a pass is its kind\'s folder plus the session key', async () => {
    assert.strictEqual(await markers().passPath('ship', 's-1', '/h'), '/h/markers/claude-ship-pass/s_1', 'the ship pass');
  });

  test('workMarkerPath, the work folder a session holds, is the claude-work folder plus the session key', async () => {
    assert.strictEqual(await markers().workMarkerPath('s-1', '/h'), '/h/markers/claude-work/s_1', 'the path');
  });

  test('batchListPath, the list a session\'s batch show saved, is the batch-list folder plus the session key, and one file named terminal outside a session', async () => {
    assert.strictEqual(await markers().batchListPath('s-1', '/h'), '/h/markers/claude-batch-list/s_1', 'a session');
    assert.strictEqual(await markers().batchListPath(undefined, '/h'), '/h/markers/claude-batch-list/terminal', 'no session');
  });

  test('batchFreshPath, the refresh marker of a plan\'s work folder, is the batch-fresh folder plus the sha of the folder', async () => {
    assert.strictEqual(await markers().batchFreshPath('/repos/thing', '/h'), `/h/markers/claude-batch-fresh/${SHA1_THING}`, 'the path');
  });

  test('changeTrackerPath, the change tracker\'s fingerprint of a repo root, is the change-tracker folder plus the sha of the root', async () => {
    assert.strictEqual(await markers().changeTrackerPath('/repos/thing', '/h'), `/h/markers/claude-change-tracker/${SHA1_THING}`, 'the path');
  });
});

describe('markers: shellDirOf and tempDirOf, the folder Git Bash means by a path and by ${TMPDIR:-/tmp}; tempDirOf(env, platform) is loaded by path from hooks/mods/markers.js by a program outside the kit', () => {
  // The Windows inputs are handed over, so every branch runs on any platform.
  const WIN = { TEMP: 'D:\\a\\_temp', LOCALAPPDATA: 'C:\\Users\\x\\AppData\\Local' };

  test('off Windows TMPDIR is the answer as given, /tmp when unset', () => {
    assert.strictEqual(markers().tempDirOf({ TMPDIR: '/var/folders/gx/T/', ...WIN }, 'darwin'), '/var/folders/gx/T/', 'as given');
    assert.strictEqual(markers().tempDirOf({ ...WIN }, 'linux'), '/tmp', 'unset reads /tmp, whatever TEMP says');
  });

  test('on Windows /tmp, unset or with a rest, is the Windows temp folder plus the rest', () => {
    assert.strictEqual(markers().tempDirOf({ ...WIN }, 'win32'), 'D:/a/_temp', 'unset is TEMP');
    assert.strictEqual(markers().tempDirOf({ TMPDIR: '/tmp', ...WIN }, 'win32'), 'D:/a/_temp', '/tmp is TEMP');
    assert.strictEqual(markers().tempDirOf({ TMPDIR: '/tmp/cg-x/', ...WIN }, 'win32'), 'D:/a/_temp/cg-x', 'the rest kept, its trailing slash off');
    const local = { LOCALAPPDATA: WIN.LOCALAPPDATA };
    assert.strictEqual(markers().tempDirOf({ TMPDIR: '/tmp/cg-x', ...local }, 'win32'), 'C:/Users/x/AppData/Local/Temp/cg-x', 'no TEMP: %LOCALAPPDATA%\\Temp');
    assert.strictEqual(markers().tempDirOf({ TEMP: '/tmp', ...local }, 'win32'), 'C:/Users/x/AppData/Local/Temp', 'a POSIX TEMP names no Windows folder');
  });

  test('on Windows a native TMP outranks TEMP, as Git Bash mounts /tmp on it', () => {
    assert.strictEqual(markers().tempDirOf({ TMPDIR: '/tmp/cg-x', TMP: 'C:\\Users\\x\\Tmp', ...WIN }, 'win32'), 'C:/Users/x/Tmp/cg-x', 'TMP first');
    assert.strictEqual(markers().tempDirOf({ TMP: '/tmp', ...WIN }, 'win32'), 'D:/a/_temp', 'a POSIX TMP falls through to TEMP');
  });

  test('on Windows the /<drive>/ form is that drive', () => {
    assert.strictEqual(markers().tempDirOf({ TMPDIR: '/d/a/_temp/cg-x', ...WIN }, 'win32'), 'D:/a/_temp/cg-x', 'the drive form');
  });

  test('on Windows a native path is as given, in forward slashes', () => {
    assert.strictEqual(markers().tempDirOf({ TMPDIR: 'D:\\a\\_temp\\cg-x\\', ...WIN }, 'win32'), 'D:/a/_temp/cg-x', 'backslashes');
    assert.strictEqual(markers().tempDirOf({ TMPDIR: 'E:/scratch', ...WIN }, 'win32'), 'E:/scratch', 'forward slashes');
  });

  test('shellEnvOf: TMPDIR, WORKKIT_USER_DIR, WORKKIT_CLAUDE_HOME and HOME are the folders they name; an unset one stays unset', () => {
    const got = markers().shellEnvOf({
      TMPDIR: '/tmp/cg-x', WORKKIT_USER_DIR: '/c/Users/x/wk', WORKKIT_CLAUDE_HOME: '/tmp/ch', HOME: '/c/Users/x', X: '1', ...WIN,
    }, 'win32');
    assert.strictEqual(got.TMPDIR, 'D:/a/_temp/cg-x', 'TMPDIR');
    assert.strictEqual(got.WORKKIT_USER_DIR, 'C:/Users/x/wk', 'WORKKIT_USER_DIR');
    assert.strictEqual(got.WORKKIT_CLAUDE_HOME, 'D:/a/_temp/ch', 'WORKKIT_CLAUDE_HOME');
    assert.strictEqual(got.HOME, 'C:/Users/x', 'HOME');
    assert.strictEqual(got.X, '1', 'the rest rides along');
    const unset = markers().shellEnvOf({ ...WIN }, 'win32');
    assert.strictEqual(unset.TMPDIR, 'D:/a/_temp', 'TMPDIR unset reads /tmp');
    assert.ok(!('WORKKIT_USER_DIR' in unset) && !('HOME' in unset), 'an unset folder is not added');
    assert.strictEqual(markers().shellEnvOf({ TMPDIR: '/var/t', HOME: '/Users/x' }, 'darwin').HOME, '/Users/x', 'off Windows as given');
  });

  test('shellOnlyHomes: on Windows the home variables set to a folder only Git Bash can read, each spelled as given; none off Windows', () => {
    const { shellOnlyHomes } = markers();
    assert.deepStrictEqual(shellOnlyHomes({ WORKKIT_USER_DIR: '/home/x/.workkit', HOME: '/c/Users/x', ...WIN }, 'win32'), [{ name: 'WORKKIT_USER_DIR', spelled: '/home/x/.workkit' }], 'a /home path, beside a drive mount');
    assert.deepStrictEqual(shellOnlyHomes({ HOME: '/cygdrive/c/x', ...WIN }, 'win32'), [{ name: 'HOME', spelled: '/cygdrive/c/x' }], 'a /cygdrive path');
    for (const folder of ['/c/x', '/tmp/wk', 'C:/x', 'C:\\x', '//server/x']) {
      const all = { WORKKIT_USER_DIR: folder, WORKKIT_CLAUDE_HOME: folder, HOME: folder, ...WIN };
      assert.deepStrictEqual(shellOnlyHomes(all, 'win32'), [], `${folder} in each of the three, with a native TEMP`);
    }
    assert.deepStrictEqual(shellOnlyHomes({ ...WIN }, 'win32'), [], 'none set');
    for (const platform of ['darwin', 'linux']) {
      assert.deepStrictEqual(shellOnlyHomes({ HOME: '/home/x' }, platform), [], `${platform}: a /home path is any program's`);
    }
  });

  // The Windows folder Git Bash's / is, as a node started from Git Bash reads a /home value under it.
  const SHELL_ROOT = 'C:/Program Files/Git';

  test('shellOnlyHomes: on Windows a home variable inside the Git Bash root is named, however its spelling, and spelled as Git Bash spells it', () => {
    const { shellOnlyHomes } = markers();
    const named = (value, root, label) => assert.deepStrictEqual(shellOnlyHomes({ WORKKIT_USER_DIR: value, ...WIN }, 'win32', root), [{ name: 'WORKKIT_USER_DIR', spelled: '/home/x' }], label);
    named('C:/Program Files/Git/home/x', SHELL_ROOT, 'a /home path as Git Bash hands it on');
    named('C:\\Program Files\\Git\\home\\x', SHELL_ROOT, 'the same folder in backslashes');
    named('c:/Program Files/Git/home/x', SHELL_ROOT, 'the same folder with a lower-case drive letter');
    named('C:/Program Files/Git/home/x', `${SHELL_ROOT}/`, 'the root given with a closing slash');
    assert.deepStrictEqual(shellOnlyHomes({ HOME: 'C:/Program Files/Git', WORKKIT_USER_DIR: 'C:/Program Files/Git/home/x/.workkit', ...WIN }, 'win32', SHELL_ROOT), [{ name: 'WORKKIT_USER_DIR', spelled: '/home/x/.workkit' }, { name: 'HOME', spelled: '/' }], 'the root itself is /, in HOME_VARS order');
  });

  test('shellOnlyHomes: on Windows a folder outside the Git Bash root is not named, nor one inside it with no root given', () => {
    const { shellOnlyHomes } = markers();
    assert.deepStrictEqual(shellOnlyHomes({ WORKKIT_USER_DIR: 'C:/Users/x', ...WIN }, 'win32', SHELL_ROOT), [], 'a drive path elsewhere');
    assert.deepStrictEqual(shellOnlyHomes({ WORKKIT_USER_DIR: 'C:/Program Files/Gitea/x', ...WIN }, 'win32', SHELL_ROOT), [], 'a folder sharing only the root\'s first letters');
    assert.deepStrictEqual(shellOnlyHomes({ WORKKIT_USER_DIR: 'C:/Program Files/Git/home/x', ...WIN }, 'win32'), [], 'no root given');
  });

  test('shellOnlyHomes: off Windows a root names nothing either', () => {
    const { shellOnlyHomes } = markers();
    const homes = { WORKKIT_USER_DIR: 'C:/Program Files/Git/home/x', HOME: '/home/x' };
    for (const platform of ['darwin', 'linux']) {
      assert.deepStrictEqual(shellOnlyHomes(homes, platform, SHELL_ROOT), [], `${platform}: with the root`);
      assert.deepStrictEqual(shellOnlyHomes(homes, platform), [], `${platform}: with no root`);
    }
  });

  test('guards: the facts carry TMPDIR as the folder it names, by the kit root\'s spelling', async () => {
    // The file chain's folder is an opted-in repo, so the guard below runs.
    const read = async (p) => (p === '/r/.workkit/settings.json' ? OPT_IN_SHAPES.current : null);
    const io = { pluginRoot: 'C:/kit', top: async () => '/r', read, run: async () => null, stat: async () => null, now: () => 0 };
    const call = { cwd: '/r' };
    const { bashFacts } = mods('facts');
    assert.strictEqual(bashFacts(io, { TMPDIR: '/tmp/cg-x', ...WIN }, call).env.TMPDIR, 'D:/a/_temp/cg-x', 'a drive-letter kit translates');
    assert.strictEqual(bashFacts({ ...io, pluginRoot: '/kit' }, { TMPDIR: '/tmp/cg-x', ...WIN }, call).env.TMPDIR, '/tmp/cg-x', 'a POSIX kit reads it as given');
    assert.strictEqual(bashFacts(io, { WORKKIT_USER_DIR: '/c/Users/x/wk', ...WIN }, call).env.WORKKIT_USER_DIR, 'C:/Users/x/wk', 'the machine folder too');
    const chain = await mods('guards').runChain(io, { TMPDIR: '/tmp/cg-x', ...WIN }, [{ hook: 'safety:vendor-guard', run: async (facts) => ({ context: facts.env.TMPDIR }) }], { tool: 'Write', gateDir: '/r' });
    assert.strictEqual(chain.notice, 'D:/a/_temp/cg-x', 'the file chain\'s facts translate the same');
  });
});

describe('markers: sessionPath, the session\'s PATH with the git shim\'s folder first', () => {
  const SHIM = '/kit/workflow/gitshim';

  test('a PATH without the folder gets it first, the rest kept in order', () => {
    assert.strictEqual(markers().sessionPath('/usr/bin:/bin', SHIM, 'darwin'), `${SHIM}:/usr/bin:/bin`, 'the folder first');
    assert.strictEqual(markers().sessionPath(`/usr/bin:${SHIM}:/bin`, SHIM, 'linux'), `${SHIM}:/usr/bin:${SHIM}:/bin`, 'a later copy does not count as first');
  });

  test('a PATH that already starts with the folder is the same string', () => {
    const current = `${SHIM}:/usr/bin:/bin`;
    assert.strictEqual(markers().sessionPath(current, SHIM, 'darwin'), current, 'unchanged');
  });

  test('on Windows the folder is in its native form and the separator is ;, and a second pass changes nothing', () => {
    const current = 'C:\\Windows\\system32;C:\\Program Files\\Git\\bin';
    const once = markers().sessionPath(current, 'C:/kit/workflow/gitshim', 'win32');
    const [first, ...rest] = once.split(';');
    // Either slash spells a native Windows path; the drive form is what Git Bash's /c/ form is not.
    assert.strictEqual(first.replace(/\\/g, '/'), 'C:/kit/workflow/gitshim', `the folder first, in its drive form, got: ${once}`);
    assert.strictEqual(rest.join(';'), current, 'then ; and the PATH as it was');
    assert.strictEqual(markers().sessionPath(once, 'C:/kit/workflow/gitshim', 'win32'), once, 'already first: unchanged');
  });
});

// The $.workkit noun's methods (hooks/mods/noun.js), each the kit's own export over a plain-data argument; the
// rows of ownerOrigin, ownerPrompt and unwrapped: test/hooks/checkpoint.test.js; of generatedReads and generated:
// test/hooks/generated.test.js; of testName, testPath and codeFamily: test/hooks/test-reminder.test.js; the noun
// through the engine: test/mods/noun.test.ts.
describe('markers: the $.workkit noun, each method the export it calls', () => {
  const noun = () => mods('noun').workkit;
  const { runResult } = require('../lib/mods-inputs');
  const WIN_TEMP = { TMP: 'C:\\Users\\x\\AppData\\Local\\Temp', TEMP: 'C:\\Users\\x\\AppData\\Local\\Temp', LOCALAPPDATA: 'C:\\Users\\x\\AppData\\Local' };
  const TESTER = { HOME: '/home/tester' };
  // A fork clone whose upstream is on a GHE host and origin on github.com.
  const CORP_UPSTREAM = 'remote.origin.url https://github.com/me/app.git\nremote.upstream.url https://git.corp.example/A/B.git\n';
  // A cloud session's origin is its proxy's, so there every host counts, an upstream on a host gh does not know too.
  const LAB_UPSTREAM = 'remote.origin.url https://github.com/me/app.git\nremote.upstream.url https://gitlab.com/A/B.git\n';
  const ROWS = {
    tempPosix: [
      ['tempDir', { env: { TMPDIR: '/t/' }, platform: 'posix' }, '/t/'],
      ['tempDir', { env: {}, platform: 'posix' }, '/tmp'],
    ],
    tempWin: [
      ['tempDir', { env: WIN_TEMP, platform: 'win32' }, 'C:/Users/x/AppData/Local/Temp'],
      ['tempDir', { env: { ...WIN_TEMP, TMP: 'D:\\tmp' }, platform: 'win32' }, 'D:/tmp'],
      ['tempDir', { env: { ...WIN_TEMP, TMPDIR: '/tmp/cg' }, platform: 'win32' }, 'C:/Users/x/AppData/Local/Temp/cg'],
      ['tempDir', { env: { ...WIN_TEMP, TMPDIR: '/c/x' }, platform: 'win32' }, 'C:/x'],
    ],
    sessionKey: [
      ['sessionKey', { sessionId: 'abc-123.x' }, 'abc_123_x'],
    ],
    workMarker: [
      ['workMarkerPath', { sessionId: 'sess-wire', env: TESTER, platform: 'linux' }, '/home/tester/.workkit/markers/claude-work/sess_wire'],
      ['workMarkerPath', { sessionId: 'sess-wire', env: { ...TESTER, WORKKIT_USER_DIR: '/kit/state' }, platform: 'linux' }, '/kit/state/markers/claude-work/sess_wire'],
      ['workMarkerPath', { sessionId: 'sess-wire', env: { HOME: '/c/Users/tester' }, platform: 'win32' }, 'C:/Users/tester/.workkit/markers/claude-work/sess_wire'],
      ['workMarkerPath', { sessionId: 'sess-wire', env: { HOME: '/c/Users/tester', WORKKIT_USER_DIR: '/c/kit/state' }, platform: 'win32' }, 'C:/kit/state/markers/claude-work/sess_wire'],
    ],
    workFolder: [
      ['workFolderOf', { text: '{"folder":"/r/.workkit/state/harness","held":true}\n' }, '/r/.workkit/state/harness'],
      ['workFolderOf', { text: '{"folder":"/r/.workkit/state/harness","held":false}\n' }, null],
      ['workFolderOf', { text: 'not json' }, null],
      ['workFolderOf', { text: null }, null],
    ],
    pass: [
      ['passPath', { pass: 'ship', sessionId: 'sess-wire', env: TESTER, platform: 'linux' }, '/home/tester/.workkit/markers/claude-ship-pass/sess_wire'],
    ],
    plan: [
      ['planPath', { folder: '/r/.workkit/state/harness' }, '/r/.workkit/state/harness/batch.json'],
    ],
    // `held`: the session's ship pass text, null for none; `words`: one command's words.
    orderCovers: [
      ['orderCovers', { held: 'commit', words: ['git', 'commit', '-m', 'x'] }, true],
      ['orderCovers', { held: 'commit', words: ['git', 'push'] }, false],
      ['orderCovers', { held: 'push', words: ['git', 'push'] }, true],
      ['orderCovers', { held: 'ship', words: ['workkit', 'ship'] }, true],
      ['orderCovers', { held: 'ship', words: ['workkit', 'ship', 'deploy'] }, true],
      ['orderCovers', { held: 'deploy', words: ['workkit', 'ship', 'deploy'] }, true],
      ['orderCovers', { held: 'agent:ok /w/app', words: ['workkit', 'ship', 'publish'] }, true],
      ['orderCovers', { held: 'agent:ok /w/app', words: ['workkit', 'ship', 'deploy'] }, false],
      ['orderCovers', { held: 'ship\ncommit\npush', words: ['git', 'add', '.'] }, false],
      ['orderCovers', { held: 'used 4141-a d16e57~refs/heads/main:a1b2c3 push\nused 4242-b - deploy\nkept 4343-c - ship', words: ['git', 'push'] }, false],
      ['orderCovers', { held: null, words: ['git', 'push'] }, false],
    ],
    // `run`: a run's result as the engine's run answers it, `isStarted: false` for one that did not start.
    runs: [
      ['runFailed', { run: { exitCode: 0, stdout: 'x', stderr: '' } }, false],
      ['runFailed', { run: { exitCode: 128, stdout: '', stderr: 'fatal: bad\n' } }, true],
      ['runFailed', { run: { exitCode: 0, stdout: '', isStdoutTruncated: true } }, true],
      ['runFailed', { run: { isStarted: false, stderr: 'spawn git ENOENT' } }, true],
      ['runSaid', { argv: ['git', 'check-attr'], run: { exitCode: 128, stdout: '', stderr: 'fatal: bad\n' } }, 'git check-attr: 128, fatal: bad'],
      ['runSaid', { argv: ['git', 'check-attr'], run: { isStarted: false, stderr: 'spawn git ENOENT' } }, 'git check-attr: did not start, spawn git ENOENT'],
      // A cut read as the kit reads one (runRead): a failed run, exit 1, its line naming the cut, never `<argv>: 0`.
      ['runRead', { argv: ['git', 'check-attr'], run: { exitCode: 0, stdout: 'x', stderr: '' } }, { exitCode: 0, stdout: 'x', stderr: '' }],
      ['runRead', { argv: ['git', 'check-attr'], run: { exitCode: 0, stdout: 'x', stderr: 'w', isStderrTruncated: true } }, { exitCode: 0, stdout: 'x', stderr: 'w', isStderrTruncated: true }],
      ['runRead', { argv: ['git', 'check-attr'], run: { exitCode: 0, stdout: 'part', stderr: '', isStdoutTruncated: true } },
        { exitCode: 1, stdout: '', stderr: 'git: its output passed the limit a run keeps', isStarted: true }],
      ['runRead', { argv: ['git', 'check-attr'], run: { isStarted: false, stderr: 'spawn git ENOENT' } }, { isStarted: false, stderr: 'spawn git ENOENT' }],
    ],
    sessionFile: [
      ['sessionFile', { folder: '/r/.workkit/state/harness' }, '/r/.workkit/state/harness/session.md'],
    ],
    // A written path's place in steps: the read and the folders to stat, the folder it runs in by their kinds, then the
    // answer over the run there; and a run that threw, as the kit reads one.
    place: [
      ['placeReads', { file: '/w/app/new/a.js' }, { argv: ['git', 'rev-parse', '--show-toplevel', '--show-prefix'], stats: ['/w/app/new', '/w/app', '/w', '/'] }],
      ['placeAt', { file: '/w/app/new/a.js', kinds: { '/w/app/new': null, '/w/app': 'dir', '/w': 'dir', '/': 'dir' } }, '/w/app'],
      ['runThrown', { message: 'spawn git ENOENT' }, { exitCode: 1, stdout: '', stderr: 'spawn git ENOENT', isStarted: false }],
      ['place', { file: '/w/app/new/a.js', at: '/w/app', run: { exitCode: 0, stdout: '/w\napp/\n', stderr: '' } }, { at: '/w/app', root: '/w', rel: 'app/new/a.js' }],
      ['place', { file: '/x/a.js', at: '/x', run: { exitCode: 128, stdout: '', stderr: 'fatal: not a git repository' } }, { at: '/x', root: null, rel: null }],
    ],
    // `path`: from the repo root, so an `_attic/` folder above the repo does not count.
    parked: [
      ['parked', { path: '_attic/x.js' }, true],
      ['parked', { path: 'src/_attic/old/y.py' }, true],
      ['parked', { path: 'src/my_attic/y.py' }, false],
      ['parked', { path: '_attic' }, false],
      ['parked', { path: 'src/app.js' }, false],
    ],
    ghRepo: [
      ['ghRepo', { named: 'A/B', remotes: null, hostsText: null, env: {} }, 'A/B'],
      ['ghRepo', { named: 'github.com/a/b', remotes: null, hostsText: null, env: {} }, 'a/b'],
      ['ghRepo', { named: 'widgets', remotes: null, hostsText: null, env: {} }, null],
      ['ghRepo', { named: null, remotes: 'remote.origin.url https://github.com/me/fork.git\nremote.upstream.url git@github.com:A/B.git\n', hostsText: null, env: {} }, 'A/B'],
      ['ghRepo', { named: 'A/B', remotes: 'remote.origin.url https://github.com/me/fork.git\n', hostsText: null, env: {} }, 'A/B'],
      ['ghRepo', { named: null, remotes: null, hostsText: null, env: {} }, null],
    ],
    ghHosts: [
      ['ghRepo', { named: null, remotes: CORP_UPSTREAM, hostsText: 'github.com:\n    user: me\n', env: {} }, 'me/app'],
      ['ghRepo', { named: null, remotes: CORP_UPSTREAM, hostsText: 'github.com:\n    user: me\ngit.corp.example:\n    user: me\n', env: {} }, 'A/B'],
      ['ghRepo', { named: null, remotes: 'remote.origin.url https://git.corp.example/me/app.git\nremote.upstream.url https://github.com/A/B.git\n', hostsText: null, env: { GH_HOST: 'git.corp.example' } }, 'me/app'],
      ['ghRepo', { named: 'c/d', remotes: CORP_UPSTREAM, hostsText: null, env: { GH_HOST: 'git.corp.example' } }, 'c/d'],
      ['ghRepo', { named: null, remotes: LAB_UPSTREAM, hostsText: 'github.com:\n    user: me\n', env: {} }, 'me/app'],
      ['ghRepo', { named: null, remotes: LAB_UPSTREAM, hostsText: 'github.com:\n    user: me\n', env: { CLAUDE_CODE_REMOTE: 'true' } }, 'A/B'],
    ],
    ghHostsPath: [
      ['ghHostsPath', { env: TESTER, platform: 'linux' }, '/home/tester/.config/gh/hosts.yml'],
      ['ghHostsPath', { env: { ...TESTER, GH_CONFIG_DIR: '/g', XDG_CONFIG_HOME: '/x' }, platform: 'linux' }, '/g/hosts.yml'],
      ['ghHostsPath', { env: { ...TESTER, XDG_CONFIG_HOME: '/x', APPDATA: 'C:\\Users\\x\\AppData\\Roaming' }, platform: 'win32' }, '/x/gh/hosts.yml'],
      ['ghHostsPath', { env: { USERPROFILE: 'C:\\Users\\x', APPDATA: 'C:\\Users\\x\\AppData\\Roaming' }, platform: 'win32' }, 'C:\\Users\\x\\AppData\\Roaming/GitHub CLI/hosts.yml'],
      ['ghHostsPath', { env: { ...TESTER, APPDATA: '/a' }, platform: 'linux' }, '/home/tester/.config/gh/hosts.yml'],
    ],
    stagesCall: [
      ['stagesCall', { argv: ['ship'] }, true],
      ['stagesCall', { argv: ['ship', 'push'] }, true],
      ['stagesCall', { argv: ['ship', '--version', '1.0.0'] }, true],
      ['stagesCall', { argv: ['ship', 'items'] }, false],
      ['stagesCall', { argv: ['ship', 'plan'] }, false],
      ['stagesCall', { argv: ['ship', 'nope'] }, false],
      ['stagesCall', { argv: ['publish'] }, false],
      ['stagesCall', { argv: [] }, false],
    ],
    commandsIn: [
      ['commandsIn', { text: 'cd /x && FOO=1 git push; echo `gh pr merge`' }, [['cd', '/x'], ['git', 'push'], ['echo'], ['gh', 'pr', 'merge']]],
      ['commandsIn', { text: 'cat <<EOF\ngit push\nEOF' }, [['cat']]],
      ['commandsIn', { text: '' }, []],
    ],
    gone: [
      ['gone', { message: 'workkit: $.fs.list(/w/x) failed: ENOENT' }, true],
      ['gone', { message: 'workkit: $.fs.list(/w/x) failed: ENOTDIR' }, true],
      ['gone', { message: 'workkit: $.fs.list(/w/x) failed: EACCES' }, false],
    ],
  };

  // Rows held to their export alone, its answers proved in its own suite: writesOf's (test/hooks/writes.test.js),
  // and buildingRead's and buildingIssues' over the stage they name (test/hooks/gh.test.js).
  const SAME = [
    ...[['workkit', 'issue', 'create', 'me/app'], ['gh', 'issue', 'edit', '5', '--add-label', 'status:building'], ['workkit', 'batch', 'go', '2'], ['gh', 'issue', 'list'],
      ['bash', '-c', 'git commit -m x; git push']]
      .map((words) => ['writesOf', { words }]),
    ['buildingRead', {}],
    ['buildingRead', { repo: 'acme/widgets' }],
    ['buildingIssues', { text: JSON.stringify([{ number: 5, labels: [{ name: 'status:building' }], body: 'b5' }, { number: 6, labels: [{ name: 'status:qa' }], body: 'b6' }]) }],
    ['buildingIssues', { text: 'gh: not json' }],
  ];

  const answers = async (rows) => {
    for (const [method, arg, want] of rows) {
      assert.deepStrictEqual(await noun()[method](arg), want, `${method}(${JSON.stringify(arg)})`);
    }
  };

  test('tempDir off Windows: TMPDIR as given, /tmp with none', () => answers(ROWS.tempPosix));

  test('tempDir on win32: the native TMP, else TEMP; a /tmp TMPDIR mounted on it, a /<drive>/ TMPDIR that drive', () => answers(ROWS.tempWin));

  test('sessionKey spells the session id as a file name', () => answers(ROWS.sessionKey));

  test('workMarkerPath is under the machine folder: HOME/.workkit, else WORKKIT_USER_DIR, each in its drive form on win32', () => answers(ROWS.workMarker));

  test('workFolderOf is the folder a work marker\'s text holds: null for a released marker, text that does not parse, or none', () => answers(ROWS.workFolder));

  test('passPath for the ship pass is its kind\'s folder under the machine folder plus the session key', () => answers(ROWS.pass));

  test('planPath is the work folder\'s batch plan', () => answers(ROWS.plan));

  test('placeReads is the place\'s git read and the folders to stat, nearest first; placeAt the nearest there by their kinds; place reads its run into the root and the path from it, null in no repo; runThrown is a run that threw', () => answers(ROWS.place));

  test('parked is whether a path sits under an _attic/ folder, judged on the path as given', () => answers(ROWS.parked));

  test('orderCovers is whether an order the ship pass holds covers a command\'s write: its own act alone, a write no act names and a record covered by none', () => answers(ROWS.orderCovers));

  test('runFailed is whether a run failed as the kit reads one (not started, past 0, stdout cut); runSaid names it with its stderr; runRead reads a cut stdout as exit 1 naming the cut', () => answers(ROWS.runs));

  test('a cut read through runRead is named as it is: exit 1 and the cut, never exit 0', async () => {
    const run = await noun().runRead({ argv: ['git', 'check-attr'], run: { exitCode: 0, stdout: 'part', isStdoutTruncated: true } });
    assert.strictEqual(await noun().runSaid({ argv: ['git', 'check-attr'], run }), 'git check-attr: 1, git: its output passed the limit a run keeps');
  });

  test('case 48: buildingRead is the full-suite hold\'s read of the open status:building issues with body added to its fields, a repo named or none', async () => {
    for (const asked of [{}, { repo: 'acme/widgets' }]) {
      let held = null;
      await mods('gh').buildingList(async (argv) => {
        held = [...argv];
        return runResult({ stdout: '[]\n' });
      }, asked);
      const want = held.map((part, at) => (held[at - 1] === '--json' ? 'number,labels,body' : part));
      assert.deepStrictEqual(await noun().buildingRead(asked), want, `buildingRead(${JSON.stringify(asked)})`);
    }
  });

  test('sessionFile is the work folder\'s session.md', () => answers(ROWS.sessionFile));

  test('ghRepo is the owner/repo a gh call acts on: GH_REPO\'s, else the remote gh takes, null for none', () => answers(ROWS.ghRepo));

  test('ghRepo counts only a remote on a host gh knows: github.com and the hosts text\'s hosts, GH_HOST alone when given; a named repo wins over both', () => answers(ROWS.ghHosts));

  test('ghHostsPath is gh\'s hosts file: GH_CONFIG_DIR, else XDG_CONFIG_HOME/gh, else on win32 APPDATA/GitHub CLI, else the home\'s .config/gh', () => answers(ROWS.ghHostsPath));

  test('stagesCall is whether a call runs a command\'s stages program: bare `ship`, a flag first or a stage word; `ship items`, `ship plan`, `ship nope` and a command with no stages do not', () => answers(ROWS.stagesCall));

  test('commandsIn is a shell text\'s simple commands, each as its words: a backtick ends one, a here-document\'s lines are none', () => answers(ROWS.commandsIn));

  test('gone is whether an engine fs refusal means the path is not there or is no folder: ENOENT or ENOTDIR', () => answers(ROWS.gone));

  test('every row above: the noun answers what the export it calls answers over the same input', async () => {
    const machineDir = (env, platform) => mods('log').userDirOf(markers().shellEnvOf(env, platform));
    const exportOf = {
      tempDir: ({ env, platform }) => markers().tempDirOf(env, platform),
      sessionKey: ({ sessionId }) => markers().sessionKey(sessionId),
      passPath: ({ pass, sessionId, env, platform }) => markers().passPath(pass, sessionId, machineDir(env, platform)),
      workMarkerPath: ({ sessionId, env, platform }) => markers().workMarkerPath(sessionId, machineDir(env, platform)),
      workFolderOf: ({ text }) => mods('work').workFolderOf(text),
      planPath: ({ folder }) => mods('batch').planPath(folder),
      sessionFile: ({ folder }) => mods('work').sessionFileOf(folder),
      ghRepo: ({ named, remotes, hostsText, env }) => (named
        ? mods('slug').slugFromGhRepo(named)
        : mods('slug').ghDefaultRepo(remotes, mods('optin').ghCountedHosts(hostsText, env))),
      ghHostsPath: ({ env, platform }) => mods('optin').ghHostsPath(env, platform),
      stagesCall: ({ argv }) => mods('stages').stagesCall(argv),
      commandsIn: ({ text }) => mods('shell').commandsIn(text),
      gone: ({ message }) => mods('text').goneError(message),
      orderCovers: ({ held, words }) => mods('owner-pass').orderCovers(held, words),
      runRead: ({ argv, run }) => mods('runs').runRead(argv, run),
      runFailed: ({ run }) => mods('runs').failed(run),
      runSaid: ({ argv, run }) => mods('runs').runSaid({ argv, run }),
      placeReads: ({ file }) => mods('optin').filePlaceReads({ file }),
      placeAt: ({ file, kinds }) => mods('optin').filePlaceAt({ file, kinds }),
      runThrown: ({ message }) => mods('runs').thrownRun(message),
      place: ({ file, at, run }) => mods('optin').filePlaceFrom({ file, at, run }),
      parked: ({ path }) => mods('test-reminder').isParked(path),
      writesOf: ({ words }) => mods('writes').writesOf(words),
      buildingRead: ({ repo }) => mods('gh').stageListArgv('status:building', { repo, fields: 'number,labels,body' }),
      buildingIssues: ({ text }) => mods('proof').stageIssues(text, 'status:building'),
    };
    for (const [method, arg] of [...Object.values(ROWS).flat(), ...SAME]) {
      assert.deepStrictEqual(await noun()[method](arg), await exportOf[method](arg), `${method}(${JSON.stringify(arg)})`);
    }
  });

  test('the noun holds these thirty-three methods and no other', () => {
    assert.deepStrictEqual(Object.keys(noun()).sort(), [
      'buildingIssues', 'buildingRead', 'codeFamily', 'commandsIn', 'generated', 'generatedReads', 'ghHostsPath', 'ghRepo', 'gone', 'orderCovers', 'ownerOrigin', 'ownerPrompt',
      'parked', 'passPath', 'place', 'placeAt', 'placeReads', 'planPath', 'runBeside', 'runFailed', 'runRead', 'runSaid', 'runThrown', 'sessionFile', 'sessionKey', 'stagesCall', 'tempDir',
      'testName', 'testPath', 'unwrapped', 'workFolderOf', 'workMarkerPath', 'writesOf',
    ]);
  });
});
