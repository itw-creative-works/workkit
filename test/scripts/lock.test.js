// Tests for workflow/lib/lock.js, the lock folder's rules in Node: the create-only claim,
// the mark a run lock's claim names, the retire by that mark, the adopt
// of a folder with no mark, the judged retire every remover shares, the plain mutex (a stopped holder's lock cleared,
// an older kit's after the wait), the state lock's path, and the
// locked marker edit (editMarker), with a ship pass spent through it on the real io. Each yes or no is a boolean,
// compared exactly. The 7-day sweep is held by its twin in twins.test.js.

const fs = require('fs');
const path = require('path');
const {
  describe, test, expect, mkTmp, until,
} = require('../lib/harness');
const {
  handLock, claimNaming, tagOf, deadPid, holding,
} = require('../lib/supervise');
const { skipWithoutModes } = require('../lib/platform');
const { caught } = require('../lib/caught');
const { mods, chainFacts } = require('../lib/mods-inputs');
const { USED_FIRST } = require('../lib/ship-pass');
const { agedFile } = require('../lib/workflow-home');

const LOCK = path.join(__dirname, '..', '..', 'workflow', 'lib', 'lock.js');
const {
  claimDir, lockMark, retireLock, adoptLock, retireJudged, takeLock, dropLock, stateLockPath, editMarker,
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

/** Whether <call>, a promise of a take or an edit, answered inside <ms> (the shared deadline by default); its answer in `answer`. */
const answered = async (call, ms) => {
  const seen = { answer: undefined };
  call.then((answer) => { seen.answer = answer; });
  seen.inTime = await until(() => seen.answer !== undefined, ms);
  return seen;
};

/**
 * A control: a second take of a lock this process already holds, which answers only once the whole wait is out.
 * Its answer is whether that take is still waiting; the control's lock stays held until the process exits.
 */
const controlTake = async () => {
  const lock = path.join(mkTmp('lock-control-'), 'lock');
  expect(await takeLock(lock), 'the control\'s lock is held').toBe(true);
  const control = { answered: false };
  takeLock(lock).then(() => { control.answered = true; });
  return () => !control.answered;
};

describe('lock.js: claimDir', () => {
  test('a tagged claim of a folder not there: true, the folder holding its claim naming the tag and the one mark id.<tag>; a second tagged claim: false, the folder as it was', () => {
    const lock = path.join(mkTmp('lock-claim-'), 'lock');
    expect(claimDir(lock, 'a.1.1'), 'the first claim takes the folder').toBe(true);
    expect(holding(lock), 'its claim and its one mark').toBe('claim id.a.1.1');
    expect(claimOf(lock), 'the claim names the tag').toBe('a.1.1');
    expect(claimDir(lock, 'b.1.1'), 'a folder that holds anything is another caller\'s').toBe(false);
    expect(holding(lock), 'the first claim\'s folder as it was, no id.b.1.1 left').toBe('claim id.a.1.1');
    expect(claimOf(lock), 'its claim still names the first tag').toBe('a.1.1');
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
      expect(lockMark(lockOf(files)), what).toBe(mark);
    }
    expect(lockMark(lockOf({ claim: '', pid: '4242\n' })), 'an empty claim and no mark: null').toBe(null);
  });
});

describe('lock.js: retireLock', () => {
  test('an old mark on a lock made since: false, the new lock whole, its claim and pid file as they were', () => {
    const lock = lockOf({ claim: claimNaming('new'), 'id.new': '', pid: '4242\n' });
    expect(retireLock(lock, 'id.old'), 'a mark the folder does not hold').toBe(false);
    expect(holding(lock), 'the new lock is whole').toBe('claim id.new pid');
    expect(claimOf(lock), 'its claim still names the new mark').toBe('new');
    expect(fs.readFileSync(path.join(lock, 'pid'), 'utf8'), 'its pid file still names the new run').toBe('4242\n');
  });

  test('the mark the folder\'s claim names: true, the folder gone', () => {
    const lock = lockOf({ claim: claimNaming('a'), 'id.a': '', pid: '4242\n', done: '0\n' });
    expect(retireLock(lock, 'id.a'), 'the mark the folder holds').toBe(true);
    expect(holding(lock), 'the folder was removed').toBe('(none)');
  });

  test('a mark another caller already renamed to gone.x: false, the folder as that caller left it', () => {
    const lock = lockOf({ claim: claimNaming('a'), 'gone.x': '', pid: '4242\n' });
    expect(retireLock(lock, 'id.a'), 'a mark already retired').toBe(false);
    expect(holding(lock), 'the folder is as the other caller left it').toBe('claim gone.x pid');
  });

  test('the gone.<tag> mark of a live remover: false, the folder as it was', () => {
    const gone = `gone.${tagOf(process.pid)}`;
    const dead = deadPid();
    const lock = lockOf({ claim: claimNaming('a'), [gone]: '', pid: `${dead}\n`, done: '0\n' });
    expect(retireLock(lock, gone), 'a live remover keeps its mark').toBe(false);
    expect(holding(lock), 'the folder\'s files as they were').toBe(['claim', 'done', gone, 'pid'].sort().join(' '));
    expect(fs.readFileSync(path.join(lock, 'pid'), 'utf8'), 'its pid file as it was').toBe(`${dead}\n`);
  });
});

describe('lock.js: adoptLock', () => {
  test('a lock a live run holds, its mark there: false, no id.orphan left, its claim and mark unchanged', () => {
    const lock = lockOf({ claim: claimNaming('live'), 'id.live': '', pid: `${process.pid}\n` });
    expect(adoptLock(lock), 'a mark is there').toBe(false);
    expect(holding(lock), 'no id.orphan, the live lock whole').toBe('claim id.live pid');
    expect(claimOf(lock), 'its claim still names its mark').toBe('live');
  });

  test('a folder with no mark, empty or an older kit\'s lock of an empty claim and a gone pid: true, the folder gone', () => {
    for (const [files, what] of [[{}, 'an empty folder'], [{ claim: '', pid: `${deadPid()}\n` }, 'an older kit\'s lock']]) {
      const lock = lockOf(files);
      expect(adoptLock(lock), `${what} is adopted`).toBe(true);
      expect(holding(lock), `${what}: the folder was removed`).toBe('(none)');
    }
  });

  test('names read, then the folder changed (a new taker\'s lock in its place, or one more file): false given the old names, the folder untouched, no id.orphan left', () => {
    const dead = deadPid();
    const taken = lockOf({ pid: `${dead}\n` });
    const seenTaken = fs.readdirSync(taken).sort();
    fs.rmSync(taken, { recursive: true });
    handLock(taken, { claim: claimNaming('new'), 'id.new': '' });
    expect(adoptLock(taken, seenTaken), 'a new taker\'s lock is not adopted').toBe(false);
    expect(holding(taken), 'the new taker\'s files untouched, no id.orphan').toBe('claim id.new');
    expect(claimOf(taken), 'its claim still names its mark').toBe('new');
    const grown = lockOf({ pid: `${dead}\n` });
    const seenGrown = fs.readdirSync(grown).sort();
    fs.writeFileSync(path.join(grown, 'done'), '0\n');
    expect(adoptLock(grown, seenGrown), 'a folder that holds one more file is not adopted').toBe(false);
    expect(holding(grown), 'no id.orphan, the folder otherwise as it was').toBe('done pid');
    expect(fs.readFileSync(path.join(grown, 'pid'), 'utf8'), 'its pid file untouched').toBe(`${dead}\n`);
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
    expect(await retireJudged(over, yesJudge), 'the folder went').toBe(true);
    expect(yesJudge.asked > 0, 'the judge was asked').toBeTruthy();
    expect(holding(over), 'the lock judged over is gone').toBe('(none)');
    const live = lockOf({ claim: claimNaming('b'), 'id.b': '', pid: `${process.pid}\n` });
    expect(await retireJudged(live, judgeOf(false)), 'the judge\'s own answer').toBe(false);
    expect(holding(live), 'the lock judged live is whole').toBe('claim id.b pid');
  });

  test('a gone.<tag> mark whose remover lives: null, the judge never asked, nothing touched', async () => {
    const gone = `gone.${tagOf(process.pid)}`;
    const lock = lockOf({ claim: claimNaming('a'), [gone]: '', pid: `${deadPid()}\n` });
    const judge = judgeOf(true);
    expect(await retireJudged(lock, judge), 'a live remover answers before any judge').toBe(null);
    expect(judge.asked, 'the judge was never asked').toBe(0);
    expect(holding(lock), 'the folder as it was').toBe(['claim', gone, 'pid'].sort().join(' '));
  });

  test('a folder with no mark judged over is adopted: true, the folder gone, no id.orphan left', async () => {
    const lock = lockOf({ pid: `${deadPid()}\n` });
    expect(await retireJudged(lock, judgeOf(true)), 'the folder went').toBe(true);
    expect(holding(lock), 'the folder was removed').toBe('(none)');
  });

  test('a lock made in the old one\'s place while the judge looked: false, the new lock whole', async () => {
    const lock = lockOf({ claim: claimNaming('old'), 'id.old': '', pid: `${deadPid()}\n`, done: '0\n' });
    // The judge reads the old run as over, and meanwhile a new taker replaces the folder.
    const judge = () => {
      fs.rmSync(lock, { recursive: true });
      handLock(lock, { claim: claimNaming('new'), 'id.new': '', pid: `${process.pid}\n` });
      return true;
    };
    expect(await retireJudged(lock, judge), 'the old mark is gone, so another caller retired it first').toBe(false);
    expect(holding(lock), 'the new lock is whole').toBe('claim id.new pid');
    expect(claimOf(lock), 'its claim still names the new mark').toBe('new');
  });
});

describe('lock.js: takeLock and dropLock', () => {
  test('a take makes the folder\'s parent; the drop removes the folder, and the next take holds it again at once', async () => {
    const lock = path.join(mkTmp('lock-mutex-'), 'state', 'lock');
    expect(await takeLock(lock), 'the take of a folder whose parent is not there').toBe(true);
    dropLock(lock);
    expect(holding(lock), 'the drop removed the folder').toBe('(none)');
    const waiting = await controlTake();
    const next = await answered(takeLock(lock));
    expect([next.inTime, next.answer, waiting()], 'the next take answered true before a take that waits out the wait').toEqual([true, true, true]);
  });

  test('a lock whose mark names a process that has ended: the take holds it well inside the wait, and the drop leaves no folder', async () => {
    const lock = endedLock(path.join(mkTmp('lock-ended-'), 'lock'));
    const waiting = await controlTake();
    const take = await answered(takeLock(lock));
    expect([take.inTime, take.answer, waiting()], 'the take answered true before a take that waits out the wait').toEqual([true, true, true]);
    dropLock(lock);
    expect(holding(lock), 'no folder left').toBe('(none)');
  });

  test('a folder holding only a claim, an older kit\'s lock: the take holds it once the wait is over, never before; after the drop a new take holds it at once', async () => {
    const lock = lockOf({ claim: '' });
    const take = await answered(takeLock(lock), WELL_INSIDE);
    expect(take.inTime, 'the take still waits well inside the wait').toBe(false);
    expect(await until(() => take.answer !== undefined), 'the take answered once the wait was over').toBe(true);
    expect(take.answer, 'the take holds the lock').toBe(true);
    dropLock(lock);
    const waiting = await controlTake();
    const next = await answered(takeLock(lock));
    expect([next.inTime, next.answer, waiting()], 'the new take answered true before a take that waits out the wait').toEqual([true, true, true]);
  });

  test('a folder holding only a claim that gains another file while a take waits on it: the take answers false after the wait, the folder holding what it held', async () => {
    const lock = lockOf({ claim: '' });
    // The take's first try runs before its first await, so the file lands after that try saw the folder.
    const take = takeLock(lock);
    fs.writeFileSync(path.join(lock, 'next'), '');
    expect(await take, 'a folder that changed since the first try is never taken').toBe(false);
    expect(holding(lock), 'the claim and the new file, nothing added or removed').toBe('claim next');
  });

  test('a folder holding only an id.<tag> whose tag names this process, a taker still before its claim: the take answers false after the wait, the folder holding what it held', async () => {
    const mark = `id.${tagOf(process.pid)}`;
    const lock = lockOf({ [mark]: '' });
    expect(await takeLock(lock), 'a live taker\'s folder is never adopted').toBe(false);
    expect(holding(lock), 'the live taker\'s mark alone, nothing added or removed').toBe(mark);
  });

  test('a folder whose parent this process cannot write: the take answers false at once, before a take that waits out the wait, and no folder is made', { skip: skipWithoutModes('a read-only folder does not stop the take') }, async () => {
    const parent = mkTmp('lock-read-only-');
    const lock = path.join(parent, 'lock');
    fs.chmodSync(parent, 0o555);
    try {
      const waiting = await controlTake();
      const take = await answered(takeLock(lock));
      expect([take.inTime, take.answer, waiting()], 'the take answered false before a take that waits out the wait').toEqual([true, false, true]);
      expect(holding(lock), 'no folder made').toBe('(none)');
    } finally {
      fs.chmodSync(parent, 0o755);
    }
  });

  test('a drop on a folder this process never took, a claim and another taker\'s file in it: the folder as it was', () => {
    const lock = lockOf({ claim: '', next: '' });
    dropLock(lock);
    expect(holding(lock), 'the other taker\'s lock untouched').toBe('claim next');
  });
});

describe('lock.js: stateLockPath', () => {
  test('names the one state lock of a machine folder, .state.lock in it', () => {
    expect(stateLockPath('/w/user'), 'the state lock every taker of the machine folder shares').toBe('/w/user/.state.lock');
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
    expect(await editMarker(w.file, w.home, dropFirstLine), 'a changed text was written').toBe(true);
    expect(textOf(w.file), 'one line spent').toBe('commit');
    expect(fs.existsSync(w.lock), 'the lock dropped').toBe(false);
  });

  test('case 5: an edit that returns its text: false, the file as it was', async () => {
    const w = passWorld('commit\ncommit');
    expect(await editMarker(w.file, w.home, (text) => text), 'an unchanged text writes nothing').toBe(false);
    expect(textOf(w.file), 'the file as it was').toBe('commit\ncommit');
  });

  test('case 6: no file at the path: false, and no file, folder or lock made', async () => {
    const w = passWorld(null);
    expect(await editMarker(w.file, w.home, () => 'x'), 'no marker to edit').toBe(false);
    expect([w.file, path.dirname(w.file), w.lock].filter((p) => fs.existsSync(p)), 'nothing made').toEqual([]);
  });

  test('case 7: a held lock holds the edit back; once it is dropped the edit lands and resolves true', async () => {
    const w = passWorld('commit\ncommit');
    expect(await takeLock(w.lock), 'the test holds the pass\'s lock').toBe(true);
    const call = editMarker(w.file, w.home, dropFirstLine);
    expect(await until(() => textOf(w.file) !== 'commit\ncommit', 500), 'the file still unchanged while the lock is held').toBe(false);
    dropLock(w.lock);
    expect(await call, 'the edit after the drop').toBe(true);
    expect(textOf(w.file), 'the file changed').toBe('commit');
  });

  test('case 8: an edit that throws: editMarker rejects with that error, no lock left', async () => {
    const w = passWorld('commit');
    const boom = new Error('the edit broke');
    const err = await caught(() => editMarker(w.file, w.home, () => { throw boom; }));
    expect(err === boom, `the edit's own error, got: ${err}`).toBe(true);
    expect(fs.existsSync(w.lock), 'the lock dropped').toBe(false);
  });

  test('case 9: a write sweeps a file older than the keep days from another kind\'s folder', async () => {
    const w = passWorld('commit\ncommit');
    const old = agedFile(path.join(w.home, 'markers', 'claude-review-marker', 'stale'), 8);
    expect(await editMarker(w.file, w.home, dropFirstLine), 'the edit wrote').toBe(true);
    expect(fs.existsSync(old), 'the old marker swept').toBe(false);
  });

  test('case 12: settleShipPass spending a commit over the real chain: null, the ship pass empty; a second spend of the one commit: the deny that another call used the word', async () => {
    const { facts: g, file, root } = chainFacts('ship', 'commit');
    const settle = () => mods('ship-guard').settleShipPass(g, 'commit', root, { spend: true });
    expect(await settle(), 'the spend recorded').toBe(null);
    const second = await settle();
    expect(typeof second?.deny === 'string' && USED_FIRST.test(second.deny), `the second spend is denied, another call named, got: ${JSON.stringify(second)}`).toBe(true);
    expect(textOf(file), 'the one commit spent').toBe('');
  });

  test('a marker and its lock left by a process that has ended: the edit lands well inside the wait, no lock left', async () => {
    const w = passWorld('commit\ncommit');
    endedLock(w.lock);
    const waiting = await controlTake();
    const edit = await answered(editMarker(w.file, w.home, dropFirstLine));
    expect([edit.inTime, waiting()], 'the edit answered before a take that waits out the wait').toEqual([true, true]);
    expect(edit.answer, 'the edit wrote').toBe(true);
    expect(textOf(w.file), 'the edit landed').toBe('commit');
    expect(holding(w.lock), 'no lock left').toBe('(none)');
  });
});
