// Tests for workflow/lib/lock.js, the lock folder's rules in Node: the create-only claim,
// the mark a run lock's claim names, the retire by that mark, the adopt
// of a folder with no mark, the judged retire every remover shares, the plain mutex (a stopped holder's lock cleared,
// an older kit's after the wait, WORKKIT_LOCK_TIMEOUT's), the state lock's path, the removal of a folder's old files, and the
// locked marker edit (editMarker); a grant taken through it: identity/gate.test.js. Each yes or no is a boolean,
// compared exactly. The 7-day sweep is held by its twin in twins.test.js, the sweep of left locks by leftovers.test.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, start, SPAWN_TIMEOUT, waitTimedOut,
} = require('../lib/harness');
const {
  handLock, claimNaming, tagOf, deadPid, holding,
} = require('../lib/supervise');
const { skipWithoutModes } = require('../lib/platform');
const { kitUnderAsync } = require('../lib/kit-under');
const { underEnv } = require('../lib/under-env');
const { chainFacts } = require('../lib/mods-inputs');
const { agedFile } = require('../lib/workflow-home');

const LOCK = path.join(__dirname, '..', '..', 'workflow', 'lib', 'lock.js');
const {
  claimDir, lockMark, retireLock, adoptLock, retireJudged, takeLock, dropLock, stateLockPath, editMarker, removeOld,
} = require(LOCK);

/** A run lock folder made by hand in a scratch folder, holding <files>. */
const lockOf = (files) => handLock(path.join(mkTmp('lock-folder-'), 'lock'), files);
/** <lock>'s claim text, trimmed. */
const claimOf = (lock) => fs.readFileSync(path.join(lock, 'claim'), 'utf8').trim();

// Well inside a take's 5-second wait: a take not answered by then is still waiting it out.
const WELL_INSIDE = 1000;

/** A lock at <lock> whose claim and mark name a pid that has ended (deadPid), as a take names its process. */
const endedLock = (lock) => {
  const tag = tagOf(deadPid());
  return handLock(lock, { claim: claimNaming(tag), [`id.${tag}`]: '' });
};

/** <call>, a promise of a take or an edit, followed: its answer in `answer` once it comes. */
const followed = (call) => {
  const seen = { answer: undefined };
  call.then((answer) => { seen.answer = answer; });
  return seen;
};

/** <call> followed until it answers, by the shared timeout, through the case's context <t>; its answer in `answer`. */
const answered = async (t, call) => {
  const seen = followed(call);
  await t.waitFor(() => assert.notStrictEqual(seen.answer, undefined, 'the call answered'), { timeout: SPAWN_TIMEOUT });
  return seen;
};

/**
 * A control: a second take of a lock this process already holds, which answers only once the whole wait is out.
 * Its answer is whether that take is still waiting; the control's lock stays held until the process exits.
 */
const controlTake = async () => {
  const lock = path.join(mkTmp('lock-control-'), 'lock');
  assert.strictEqual(await takeLock(lock), true, 'the control\'s lock is held');
  const control = { answered: false };
  takeLock(lock).then(() => { control.answered = true; });
  return () => !control.answered;
};

describe('lock.js: claimDir', () => {
  test('a tagged claim of a folder not there: true, the folder holding its claim naming the tag and the one mark id.<tag>; a second tagged claim: false, the folder as it was', () => {
    const lock = path.join(mkTmp('lock-claim-'), 'lock');
    assert.strictEqual(claimDir(lock, 'a.1.1'), true, 'the first claim takes the folder');
    assert.deepStrictEqual(holding(lock), ['claim', 'id.a.1.1'], 'its claim and its one mark');
    assert.strictEqual(claimOf(lock), 'a.1.1', 'the claim names the tag');
    assert.strictEqual(claimDir(lock, 'b.1.1'), false, 'a folder that holds anything is another caller\'s');
    assert.deepStrictEqual(holding(lock), ['claim', 'id.a.1.1'], 'the first claim\'s folder as it was, no id.b.1.1 left');
    assert.strictEqual(claimOf(lock), 'a.1.1', 'its claim still names the first tag');
  });
});

describe('lock.js: lockMark', () => {
  test('the id the claim names, a leftover id beside it or not; else gone.x; else id.orphan; null for an empty claim alone', () => {
    for (const [files, mark, what] of [
      [{ claim: claimNaming('a'), 'id.a': '', pid: '4242\n' }, 'id.a', 'a claim naming id.a'],
      [{ claim: claimNaming('a'), 'id.a': '', 'id.b': '', pid: '4242\n' }, 'id.a', 'a claim naming id.a and a leftover id.b'],
      [{ claim: claimNaming('a'), 'gone.x': '', pid: '4242\n' }, 'gone.x', 'gone.x and no named id'],
      [{ claim: '', 'id.orphan': '', pid: '4242\n' }, 'id.orphan', 'id.orphan alone'],
    ]) {
      assert.strictEqual(lockMark(lockOf(files)), mark, what);
    }
    assert.strictEqual(lockMark(lockOf({ claim: '', pid: '4242\n' })), null, 'an empty claim and no mark: null');
  });
});

describe('lock.js: retireLock', () => {
  test('an old mark on a lock made since: false, the new lock whole, its claim and pid file as they were', () => {
    const lock = lockOf({ claim: claimNaming('new'), 'id.new': '', pid: '4242\n' });
    assert.strictEqual(retireLock(lock, 'id.old'), false, 'a mark the folder does not hold');
    assert.deepStrictEqual(holding(lock), ['claim', 'id.new', 'pid'], 'the new lock is whole');
    assert.strictEqual(claimOf(lock), 'new', 'its claim still names the new mark');
    assert.strictEqual(fs.readFileSync(path.join(lock, 'pid'), 'utf8'), '4242\n', 'its pid file still names the new run');
  });

  test('the mark the folder\'s claim names: true, the folder gone', () => {
    const lock = lockOf({ claim: claimNaming('a'), 'id.a': '', pid: '4242\n', done: '0\n' });
    assert.strictEqual(retireLock(lock, 'id.a'), true, 'the mark the folder holds');
    assert.strictEqual(holding(lock), null, 'the folder was removed');
  });

  test('a mark another caller already renamed to gone.x: false, the folder as that caller left it', () => {
    const lock = lockOf({ claim: claimNaming('a'), 'gone.x': '', pid: '4242\n' });
    assert.strictEqual(retireLock(lock, 'id.a'), false, 'a mark already retired');
    assert.deepStrictEqual(holding(lock), ['claim', 'gone.x', 'pid'], 'the folder is as the other caller left it');
  });

  test('the gone.<tag> mark of a live remover: false, the folder as it was', () => {
    const gone = `gone.${tagOf(process.pid)}`;
    const dead = deadPid();
    const lock = lockOf({ claim: claimNaming('a'), [gone]: '', pid: `${dead}\n`, done: '0\n' });
    assert.strictEqual(retireLock(lock, gone), false, 'a live remover keeps its mark');
    assert.deepStrictEqual(holding(lock), ['claim', 'done', gone, 'pid'].sort(), 'the folder\'s files as they were');
    assert.strictEqual(fs.readFileSync(path.join(lock, 'pid'), 'utf8'), `${dead}\n`, 'its pid file as it was');
  });
});

describe('lock.js: adoptLock', () => {
  test('a lock a live run holds, its mark there: false, no id.orphan left, its claim and mark unchanged', () => {
    const lock = lockOf({ claim: claimNaming('live'), 'id.live': '', pid: `${process.pid}\n` });
    assert.strictEqual(adoptLock(lock), false, 'a mark is there');
    assert.deepStrictEqual(holding(lock), ['claim', 'id.live', 'pid'], 'no id.orphan, the live lock whole');
    assert.strictEqual(claimOf(lock), 'live', 'its claim still names its mark');
  });

  test('a folder with no mark, empty or an older kit\'s lock of an empty claim and a gone pid: true, the folder gone', () => {
    for (const [files, what] of [[{}, 'an empty folder'], [{ claim: '', pid: `${deadPid()}\n` }, 'an older kit\'s lock']]) {
      const lock = lockOf(files);
      assert.strictEqual(adoptLock(lock), true, `${what} is adopted`);
      assert.strictEqual(holding(lock), null, `${what}: the folder was removed`);
    }
  });

  test('names read, then the folder changed (a new taker\'s lock in its place, or one more file): false given the old names, the folder untouched, no id.orphan left', () => {
    const dead = deadPid();
    const taken = lockOf({ pid: `${dead}\n` });
    const seenTaken = fs.readdirSync(taken).sort();
    fs.rmSync(taken, { recursive: true });
    handLock(taken, { claim: claimNaming('new'), 'id.new': '' });
    assert.strictEqual(adoptLock(taken, seenTaken), false, 'a new taker\'s lock is not adopted');
    assert.deepStrictEqual(holding(taken), ['claim', 'id.new'], 'the new taker\'s files untouched, no id.orphan');
    assert.strictEqual(claimOf(taken), 'new', 'its claim still names its mark');
    const grown = lockOf({ pid: `${dead}\n` });
    const seenGrown = fs.readdirSync(grown).sort();
    fs.writeFileSync(path.join(grown, 'done'), '0\n');
    assert.strictEqual(adoptLock(grown, seenGrown), false, 'a folder that holds one more file is not adopted');
    assert.deepStrictEqual(holding(grown), ['done', 'pid'], 'no id.orphan, the folder otherwise as it was');
    assert.strictEqual(fs.readFileSync(path.join(grown, 'pid'), 'utf8'), `${dead}\n`, 'its pid file untouched');
  });
});

describe('lock.js: retireJudged', () => {
  /** A judge answering <over>, counting its calls. */
  const judgeOf = (over) => {
    const judge = () => { judge.asked += 1; return over; };
    judge.asked = 0;
    return judge;
  };

  test('a lock judged over is retired by its mark: true; one judged live stays whole: the judge\'s false', async () => {
    const over = lockOf({ claim: claimNaming('a'), 'id.a': '', pid: `${deadPid()}\n`, done: '0\n' });
    const yesJudge = judgeOf(true);
    assert.strictEqual(await retireJudged(over, yesJudge), true, 'the folder went');
    assert.ok(yesJudge.asked > 0, 'the judge was asked');
    assert.strictEqual(holding(over), null, 'the lock judged over is gone');
    const live = lockOf({ claim: claimNaming('b'), 'id.b': '', pid: `${process.pid}\n` });
    assert.strictEqual(await retireJudged(live, judgeOf(false)), false, 'the judge\'s own answer');
    assert.deepStrictEqual(holding(live), ['claim', 'id.b', 'pid'], 'the lock judged live is whole');
  });

  test('a gone.<tag> mark whose remover lives: null, the judge never asked, nothing touched', async () => {
    const gone = `gone.${tagOf(process.pid)}`;
    const lock = lockOf({ claim: claimNaming('a'), [gone]: '', pid: `${deadPid()}\n` });
    const judge = judgeOf(true);
    assert.strictEqual(await retireJudged(lock, judge), null, 'a live remover answers before any judge');
    assert.strictEqual(judge.asked, 0, 'the judge was never asked');
    assert.deepStrictEqual(holding(lock), ['claim', gone, 'pid'].sort(), 'the folder as it was');
  });

  test('a folder with no mark judged over is adopted: true, the folder gone, no id.orphan left', async () => {
    const lock = lockOf({ pid: `${deadPid()}\n` });
    assert.strictEqual(await retireJudged(lock, judgeOf(true)), true, 'the folder went');
    assert.strictEqual(holding(lock), null, 'the folder was removed');
  });

  test('a lock made in the old one\'s place while the judge looked: false, the new lock whole', async () => {
    const lock = lockOf({ claim: claimNaming('old'), 'id.old': '', pid: `${deadPid()}\n`, done: '0\n' });
    // The judge reads the old run as over, and meanwhile a new taker replaces the folder.
    const judge = () => {
      fs.rmSync(lock, { recursive: true });
      handLock(lock, { claim: claimNaming('new'), 'id.new': '', pid: `${process.pid}\n` });
      return true;
    };
    assert.strictEqual(await retireJudged(lock, judge), false, 'the old mark is gone, so another caller retired it first');
    assert.deepStrictEqual(holding(lock), ['claim', 'id.new', 'pid'], 'the new lock is whole');
    assert.strictEqual(claimOf(lock), 'new', 'its claim still names the new mark');
  });
});

describe('lock.js: takeLock and dropLock', () => {
  test('a take makes the folder\'s parent; the drop removes the folder, and the next take holds it again at once', async (t) => {
    const lock = path.join(mkTmp('lock-mutex-'), 'state', 'lock');
    assert.strictEqual(await takeLock(lock), true, 'the take of a folder whose parent is not there');
    dropLock(lock);
    assert.strictEqual(holding(lock), null, 'the drop removed the folder');
    const waiting = await controlTake();
    const next = await answered(t, takeLock(lock));
    assert.deepStrictEqual([next.answer, waiting()], [true, true], 'the next take answered true before a take that waits out the wait');
  });

  test('a lock whose mark names a process that has ended: the take holds it well inside the wait, and the drop leaves no folder', async (t) => {
    const lock = endedLock(path.join(mkTmp('lock-ended-'), 'lock'));
    const waiting = await controlTake();
    const take = await answered(t, takeLock(lock));
    assert.deepStrictEqual([take.answer, waiting()], [true, true], 'the take answered true before a take that waits out the wait');
    dropLock(lock);
    assert.strictEqual(holding(lock), null, 'no folder left');
  });

  test('a folder holding only a claim, an older kit\'s lock: the take holds it once the wait is over, never before; after the drop a new take holds it at once', async (t) => {
    const lock = lockOf({ claim: '' });
    const take = followed(takeLock(lock));
    await assert.rejects(t.waitFor(() => assert.notStrictEqual(take.answer, undefined), { interval: 1, timeout: WELL_INSIDE }), waitTimedOut, 'the take still waits well inside the wait');
    await t.waitFor(() => assert.notStrictEqual(take.answer, undefined, 'the take answered once the wait was over'), { timeout: SPAWN_TIMEOUT });
    assert.strictEqual(take.answer, true, 'the take holds the lock');
    dropLock(lock);
    const waiting = await controlTake();
    const next = await answered(t, takeLock(lock));
    assert.deepStrictEqual([next.answer, waiting()], [true, true], 'the new take answered true before a take that waits out the wait');
  });

  test('a folder holding only a claim that gains another file while a take waits on it: the take answers false after the wait, the folder holding what it held', async () => {
    const lock = lockOf({ claim: '' });
    // The take's first try runs before its first await, so the file lands after that try saw the folder.
    const take = takeLock(lock);
    fs.writeFileSync(path.join(lock, 'next'), '');
    assert.strictEqual(await take, false, 'a folder that changed since the first try is never taken');
    assert.deepStrictEqual(holding(lock), ['claim', 'next'], 'the claim and the new file, nothing added or removed');
  });

  test('a folder holding only an id.<tag> whose tag names this process, a taker still before its claim: the take answers false after the wait, the folder holding what it held', async () => {
    const mark = `id.${tagOf(process.pid)}`;
    const lock = lockOf({ [mark]: '' });
    assert.strictEqual(await takeLock(lock), false, 'a live taker\'s folder is never adopted');
    assert.deepStrictEqual(holding(lock), [mark], 'the live taker\'s mark alone, nothing added or removed');
  });

  test('a folder whose parent this process cannot write: the take answers false at once, before a take that waits out the wait, and no folder is made', { skip: skipWithoutModes('a read-only folder does not stop the take') }, async (t) => {
    const parent = mkTmp('lock-read-only-');
    const lock = path.join(parent, 'lock');
    fs.chmodSync(parent, 0o555);
    try {
      const waiting = await controlTake();
      const take = await answered(t, takeLock(lock));
      assert.deepStrictEqual([take.answer, waiting()], [false, true], 'the take answered false before a take that waits out the wait');
      assert.strictEqual(holding(lock), null, 'no folder made');
    } finally {
      fs.chmodSync(parent, 0o755);
    }
  });

  test('a deadline already passed, the lock held by this process: the take answers false before a take that waits out the wait, the lock as it was', async (t) => {
    const lock = path.join(mkTmp('lock-deadline-'), 'lock');
    assert.strictEqual(await takeLock(lock), true, 'the test holds the lock');
    const held = holding(lock);
    const waiting = await controlTake();
    const take = await answered(t, takeLock(lock, { deadline: Date.now() }));
    assert.deepStrictEqual([take.answer, waiting()], [false, true], 'the take answered false before a take that waits out the wait');
    assert.deepStrictEqual(holding(lock), held, 'the held lock untouched');
    dropLock(lock);
  });

  test('a deadline already passed, a folder holding only a claim: false before a take that waits out the wait, never adopted', async (t) => {
    const lock = lockOf({ claim: '' });
    const waiting = await controlTake();
    const take = await answered(t, takeLock(lock, { deadline: Date.now() }));
    assert.deepStrictEqual([take.answer, waiting()], [false, true], 'the take answered false before a take that waits out the wait');
    assert.deepStrictEqual(holding(lock), ['claim'], 'the claim alone, nothing added or removed');
  });

  test('a drop on a folder this process never took, a claim and another taker\'s file in it: the folder as it was', () => {
    const lock = lockOf({ claim: '', next: '' });
    dropLock(lock);
    assert.deepStrictEqual(holding(lock), ['claim', 'next'], 'the other taker\'s lock untouched');
  });

  test('case 48: a lock this process holds, a take under WORKKIT_LOCK_TIMEOUT=500 beside one under 60000: the first answers false while the second waits, which holds it once it is dropped; abc throws the rule\'s line', async (t) => {
    const lock = path.join(mkTmp('lock-timeout-'), 'lock');
    assert.strictEqual(await takeLock(lock), true, 'the test holds the lock');
    const takeUnder = (ms) => kitUnderAsync({ ...process.env, WORKKIT_LOCK_TIMEOUT: ms }, 'lock.js', 'takeLock', [[lock]]);
    const patient = followed(takeUnder('60000'));
    const short = await answered(t, takeUnder('500'));
    assert.deepStrictEqual([short.answer, patient.answer], [[false], undefined], 'the short take gave up, the patient one still waits');
    dropLock(lock);
    await t.waitFor(() => assert.notStrictEqual(patient.answer, undefined, 'the patient take answered'), { timeout: SPAWN_TIMEOUT });
    assert.deepStrictEqual(patient.answer, [true], 'the patient take holds the lock');
    await assert.rejects(
      underEnv({ WORKKIT_LOCK_TIMEOUT: 'abc' }, () => takeLock(path.join(mkTmp('lock-timeout-'), 'lock'))),
      { message: 'WORKKIT_LOCK_TIMEOUT must be a positive whole number of milliseconds, got abc' },
    );
  });
});

describe('lock.js: stateLockPath', () => {
  test('names the one state lock of a machine folder, .state.lock in it', () => {
    assert.strictEqual(stateLockPath('/w/user'), '/w/user/.state.lock', 'the state lock every taker of the machine folder shares');
  });
});

describe('lock.js: removeOld', () => {
  test('each file last written before the days given goes; a newer file stays, and a folder is never entered', () => {
    const dir = mkTmp('lock-old-');
    agedFile(path.join(dir, 'old'), 8);
    agedFile(path.join(dir, 'newer'), 6);
    agedFile(path.join(dir, 'a-lock', 'claim'), 8);
    removeOld(dir, 7);
    assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['a-lock', 'newer'], 'the old file alone went');
    assert.deepStrictEqual(holding(path.join(dir, 'a-lock')), ['claim'], 'the folder is whole');
  });
});

describe('lock.js: editMarker', () => {
  /** A scratch machine folder and its ship pass marker of session s-1, holding <text> unless it is null. */
  const passWorld = (text) => {
    const { file, root } = chainFacts('ship', text);
    return { home: path.join(root, '.workkit'), file, lock: `${file}.lock` };
  };
  const textOf = (file) => fs.readFileSync(file, 'utf8');
  const dropFirstLine = (text) => text.split('\n').slice(1).join('\n');

  test('case 4: an edit that removes one line of commit\\ncommit: true, the file holding commit, no lock left', async () => {
    const w = passWorld('commit\ncommit');
    assert.strictEqual(await editMarker(w.file, w.home, dropFirstLine), true, 'a changed text was written');
    assert.strictEqual(textOf(w.file), 'commit', 'one line spent');
    assert.strictEqual(fs.existsSync(w.lock), false, 'the lock dropped');
  });

  test('a changed text is a new file put in place whole: the old file, held by a second name, keeps its text, and no temp file is left', async () => {
    const w = passWorld('commit\ncommit');
    const held = path.join(mkTmp('lock-held-'), 'held');
    fs.linkSync(w.file, held);
    assert.strictEqual(await editMarker(w.file, w.home, dropFirstLine), true, 'the edit wrote');
    assert.strictEqual(textOf(held), 'commit\ncommit', 'a write in place would have changed the old file under its reader');
    assert.deepStrictEqual(fs.readdirSync(path.dirname(w.file)), [path.basename(w.file)], 'the marker alone in its folder');
  });

  test('a changed text keeps the marker\'s mode', { skip: skipWithoutModes('a file has no mode to keep') }, async () => {
    const w = passWorld('commit\ncommit');
    fs.chmodSync(w.file, 0o600);
    assert.strictEqual(await editMarker(w.file, w.home, dropFirstLine), true, 'the edit wrote');
    assert.strictEqual((fs.statSync(w.file).mode & 0o777).toString(8), '600', 'still the owner\'s alone');
  });

  test('case 5: an edit that returns its text: false, the file as it was', async () => {
    const w = passWorld('commit\ncommit');
    assert.strictEqual(await editMarker(w.file, w.home, (text) => text), false, 'an unchanged text writes nothing');
    assert.strictEqual(textOf(w.file), 'commit\ncommit', 'the file as it was');
  });

  test('case 6: no file at the path: false, and no file, folder or lock made', async () => {
    const w = passWorld(null);
    assert.strictEqual(await editMarker(w.file, w.home, () => 'x'), false, 'no marker to edit');
    assert.deepStrictEqual([w.file, path.dirname(w.file), w.lock].filter((p) => fs.existsSync(p)), [], 'nothing made');
  });

  test('case 3.5: an edit answering null: true, the file gone, no lock left', async () => {
    const w = passWorld('commit');
    assert.strictEqual(await editMarker(w.file, w.home, () => null), true, 'the removal counts as written');
    assert.deepStrictEqual([w.file, w.lock].filter((p) => fs.existsSync(p)), [], 'no file, no lock');
  });

  test('case 3.5: an edit answering null on no file: false, and no file, folder or lock made', async () => {
    const w = passWorld(null);
    assert.strictEqual(await editMarker(w.file, w.home, () => null), false, 'no marker to remove');
    assert.deepStrictEqual([w.file, path.dirname(w.file), w.lock].filter((p) => fs.existsSync(p)), [], 'nothing made');
  });

  test('case 7: a held lock holds the edit back; once it is dropped the edit lands and resolves true', async (t) => {
    const w = passWorld('commit\ncommit');
    assert.strictEqual(await takeLock(w.lock), true, 'the test holds the pass\'s lock');
    const call = editMarker(w.file, w.home, dropFirstLine);
    await assert.rejects(t.waitFor(() => assert.notStrictEqual(textOf(w.file), 'commit\ncommit'), { interval: 1, timeout: 500 }), waitTimedOut, 'the file still unchanged while the lock is held');
    dropLock(w.lock);
    assert.strictEqual(await call, true, 'the edit after the drop');
    assert.strictEqual(textOf(w.file), 'commit', 'the file changed');
  });

  test('a deadline already passed, the pass\'s lock held: the edit lands anyway before a take that waits out the wait, the lock still held', async (t) => {
    const w = passWorld('commit\ncommit');
    assert.strictEqual(await takeLock(w.lock), true, 'the test holds the pass\'s lock');
    const held = holding(w.lock);
    const waiting = await controlTake();
    const edit = await answered(t, editMarker(w.file, w.home, dropFirstLine, { deadline: Date.now() }));
    assert.deepStrictEqual([edit.answer, waiting()], [true, true], 'the edit wrote before a take that waits out the wait');
    assert.strictEqual(textOf(w.file), 'commit', 'the edit landed');
    assert.deepStrictEqual(holding(w.lock), held, 'the test\'s lock untouched');
    dropLock(w.lock);
  });

  test('case 8: an edit that throws: editMarker rejects with that error, no lock left', async () => {
    const w = passWorld('commit');
    const boom = new Error('the edit broke');
    await assert.rejects(editMarker(w.file, w.home, () => { throw boom; }), (err) => err === boom, 'the edit\'s own error');
    assert.strictEqual(fs.existsSync(w.lock), false, 'the lock dropped');
  });

  test('case 9: a write sweeps a file older than the keep days from another kind\'s folder', async () => {
    const w = passWorld('commit\ncommit');
    const old = agedFile(path.join(w.home, 'markers', 'claude-review-marker', 'stale'), 8);
    assert.strictEqual(await editMarker(w.file, w.home, dropFirstLine), true, 'the edit wrote');
    assert.strictEqual(fs.existsSync(old), false, 'the old marker swept');
  });

  test('create, no file at the path: the edit is handed null, the file is made holding its text, no lock left', async () => {
    const w = passWorld(null);
    const handed = [];
    assert.strictEqual(await editMarker(w.file, w.home, (held) => { handed.push(held); return 'ask me/a x'; }, { create: true }), true, 'the file was made');
    assert.deepStrictEqual(handed, [null], 'the edit was handed null for no file');
    assert.strictEqual(textOf(w.file), 'ask me/a x', 'the edit\'s text');
    assert.strictEqual(fs.existsSync(w.lock), false, 'the lock dropped');
  });

  test('create, a file there it cannot read: rejects naming the file, the file as it was', { skip: skipWithoutModes('an unreadable file still reads') }, async () => {
    const w = passWorld('me/held');
    fs.chmodSync(w.file, 0o200);
    await assert.rejects(editMarker(w.file, w.home, () => 'ask me/a x', { create: true }), { message: /could not be read/ }, 'the unreadable pass is never written over');
    fs.chmodSync(w.file, 0o600);
    assert.strictEqual(textOf(w.file), 'me/held', 'the file as it was');
  });

  test('two asks recorded at once from two processes into a repos pass with no file: the pass holds both', async () => {
    const { file, root } = chainFacts('repos', null);
    const home = path.join(root, '.workkit');
    const ownerPass = path.join(__dirname, '..', '..', 'hooks', 'mods', 'owner-pass.js');
    const asked = (slug) => ({
      at: '5.1', act: 'create', target: slug, count: 1, words: `File it on ${slug}?`,
    });
    const ask = (slug) => start(process.execPath, ['-e', [
      `const { editMarker } = require(${JSON.stringify(LOCK)});`,
      `const { asksText } = require(${JSON.stringify(ownerPass)});`,
      `editMarker(${JSON.stringify(file)}, ${JSON.stringify(home)}, (held) => asksText('repos', held, [${JSON.stringify(asked(slug))}], { asked: false, numbers: [] }), { create: true })`,
      '  .then((wrote) => { process.exitCode = wrote ? 0 : 3; });',
    ].join('\n')]);
    const asks = [ask('me/one'), ask('me/two')];
    const exits = await Promise.all(asks.map((a) => a.done));
    assert.deepStrictEqual(exits.map((e) => e.status), [0, 0], `each ask wrote, got: ${asks.map((a) => a.output()).join('\n')}`);
    assert.deepStrictEqual(textOf(file).split('\n').sort(), ['me/one', 'me/two'].map((slug) => `ask new 5.1 create ${slug} 1 File it on ${slug}?`),'neither ask lost the other');
  });

  test('a marker and its lock left by a process that has ended: the edit lands well inside the wait, no lock left', async (t) => {
    const w = passWorld('commit\ncommit');
    endedLock(w.lock);
    const waiting = await controlTake();
    const edit = await answered(t, editMarker(w.file, w.home, dropFirstLine));
    assert.strictEqual(waiting(), true, 'the edit answered before a take that waits out the wait');
    assert.strictEqual(edit.answer, true, 'the edit wrote');
    assert.strictEqual(textOf(w.file), 'commit', 'the edit landed');
    assert.strictEqual(holding(w.lock), null, 'no lock left');
  });
});
