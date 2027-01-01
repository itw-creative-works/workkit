// Tests for workflow/lib/leftovers.js, the machine's daily cleanup: `run` removes each thing the kit left
// behind, what somebody still uses left alone, and `start` starts that run once a day. Every case
// runs the program for real in a world with a home, a cache, a temp folder and a roster of its own, and a
// fake gh. A drop's own judging is test/hooks/workflow-snapshot.test.js's, the folder a suite names
// lib-scratch.test.js's, the call at the session start test/mods/session-start.test.ts's.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, run, start, alive, SPAWN_TIMEOUT,
} = require('../lib/harness');
const {
  RUN_JS, gitPath, joinPath, jsPath, skipWithoutModes,
} = require('../lib/platform');
const { mkRepo, initRepo, commitGh } = require('../lib/git-repo');
const { heldGh } = require('../lib/held-gh');
const { snapshotBase, treeOf } = require('../lib/red-snapshot');
const { homeOf, cacheBase, proofBase, daysAgo, agedFile, plantRun } = require('../lib/workflow-home');
const { runPathsUnder } = require('../lib/run-paths');
const {
  deadPid, handLock, claimNaming, tagOf, STAYS, SPINS,
} = require('../lib/supervise');
const { followingRemoval } = require('../lib/link-follow');
const { ownedTemp } = require('../../workflow/lib/owned-temp');

const LIB = path.join(__dirname, '..', '..', 'workflow', 'lib');
const LEFTOVERS = path.join(LIB, 'leftovers.js');
const SNAPSHOT = path.join(LIB, 'snapshot.js');
const SCRATCH = path.join(__dirname, '..', '..', 'packages', 'core', 'test', 'lib', 'scratch.js');

const MINUTE = 1 / (24 * 60);
// A temp folder's name as the kit's own maker of it gives it, after its prefix: this process's, and one of a process that ran and ended.
const RUNNING = `${path.basename(ownedTemp(''))}AbCdEf`;
const ended = (tail = 'AbCdEf') => `${run(process.execPath, ['-p', `require('path').basename(require(${jsPath(path.join(LIB, 'owned-temp.js'))}).ownedTemp(''))`]).stdout.trim()}${tail}`;

const sha1 = (text) => crypto.createHash('sha1').update(text).digest('hex');
const linesOf = (text) => text.split('\n').filter(Boolean);
const at = (stage) => ({ state: 'OPEN', labels: [{ name: `status:${stage}` }] });

/** A world whose roster holds its one repo, gh answering `issues` (#5 at complete unless given). */
const mkWorld = (issues = { 5: at('complete') }) => {
  const w = mkRepo('leftovers-', { '.gitignore': '.workkit/*\n!.workkit/settings.json\n' }, undefined, { forNode: true });
  const root = w.git('rev-parse', '--show-toplevel').trim();
  fs.mkdirSync(w.workflowHome, { recursive: true });
  fs.writeFileSync(path.join(w.workflowHome, '.repos.json'), `${JSON.stringify({ repos: { [root]: 'enabled' } })}\n`);
  return {
    ...w, root, home: homeOf(w), log: path.join(w.workflowHome, 'logs', 'leftovers.log'),
    env: { ...w.env, PATH: joinPath(commitGh({ issues }).binDir, w.env.PATH) },
  };
};

/** The cleanup run to its end in world `w`: the lines of its log. */
const cleaned = (w, extra = {}) => {
  const res = run(process.execPath, [LEFTOVERS, 'run'], { env: { ...w.env, ...extra } });
  assert.strictEqual(fs.existsSync(w.log), true, `the run left its log: ${res.output}`);
  return linesOf(fs.readFileSync(w.log, 'utf8'));
};

/** `dir` and everything under it last changed `days` days ago. */
const aged = (dir, days) => {
  const when = daysAgo(days);
  for (const rel of [...fs.readdirSync(dir, { recursive: true }), '']) fs.lutimesSync(path.join(dir, String(rel)), when, when);
  return dir;
};

/** A folder at `dir` holding `files`, changed `days` days ago. */
const folder = (dir, days, files = ['left.js']) => {
  for (const rel of files) agedFile(path.join(dir, rel), days);
  return aged(dir, days);
};

/** The snapshot of the repo at `root` as a claim of #5 leaves it; `repo` its file of that name, none for null. */
const snapshotOf = (w, root, { issues = '5\n', repo = `${root}\n\n` } = {}) => {
  const dir = path.join(snapshotBase(w.home), sha1(root));
  fs.mkdirSync(path.join(dir, 'tree'), { recursive: true });
  for (const [name, text] of Object.entries({ 'tree/x.js': '', head: `${'c'.repeat(40)}\n`, paths: '', issues })) fs.writeFileSync(path.join(dir, name), text);
  if (repo !== null) fs.writeFileSync(path.join(dir, 'repo'), repo);
  return dir;
};

/** `snapshot.keepDays` set in the settings file of `dir`: the machine's folder, or a repo's `.workkit`. */
const keepFor = (dir, keepDays) => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'settings.json'), `${JSON.stringify({ snapshot: { keepDays } })}\n`);
};

/** The snapshot of a repo folder of its own, last claimed `days` days ago; `keepDays` in that repo's settings, when given. */
const claimedAgo = (w, days, { issues, keepDays } = {}) => {
  const root = mkTmp('leftovers-claimed-');
  if (keepDays !== undefined) keepFor(path.join(root, '.workkit'), keepDays);
  return aged(snapshotOf(w, root, { issues }), days);
};

/** A process that lives until the case ends it. */
const living = (t) => {
  const child = start(process.execPath, ['-e', STAYS]);
  t.after(() => child.end('SIGKILL'));
  return child;
};

const left = (...paths) => paths.filter((p) => fs.existsSync(p));

describe('leftovers: snapshots', () => {
  test('a done snapshot a running process uses: a drop and the cleanup leave it; once that process ends, the next cleanup removes it', async (t) => {
    const w = mkWorld();
    const snap = snapshotOf(w, w.root);
    const user = living(t);
    fs.writeFileSync(path.join(snap, `used.${user.pid}`), '');
    const dropped = run(process.execPath, [SNAPSHOT, 'drop', w.root], { env: w.env });
    assert.strictEqual(dropped.status, 0, `the drop: ${dropped.output}`);
    assert.deepStrictEqual(left(snap), [snap], 'the drop leaves it');
    assert.ok(cleaned(w).includes(`leftovers: kept ${gitPath(snap)} (in use)`), 'the cleanup says why it stays');
    assert.deepStrictEqual(left(path.join(snap, 'tree', 'x.js')), [path.join(snap, 'tree', 'x.js')], 'and leaves it whole');
    await user.end('SIGKILL');
    cleaned(w);
    assert.deepStrictEqual(left(snap), [], 'nobody uses it now');
  });

  test('a snapshot with no repo file: one the roster knows by its name is judged by its issue, one it does not stays, however old', () => {
    const w = mkWorld();
    const known = snapshotOf(w, w.root, { repo: null });
    const unknown = aged(snapshotOf(w, '/a/repo/off/the/roster', { repo: null }), 8);
    cleaned(w);
    assert.deepStrictEqual(left(known, unknown), [unknown], 'the known one is done; nobody can ask about the other');
  });

  test('a snapshot whose repo folder is gone while the folder above stands goes a week after its last claim, with no age limit set too, kept and named until then; with the folder above gone too it stays', () => {
    const w = mkWorld({ 5: at('qa') });
    keepFor(w.workflowHome, false);
    const above = mkTmp('leftovers-above-');
    const of = (rel, days) => aged(snapshotOf(w, path.join(above, rel)), days);
    const gone = of('repo', 8);
    const moved = of('moved', 6);
    const unmounted = of(path.join('disk', 'repo'), 8);
    const said = cleaned(w);
    assert.deepStrictEqual(left(gone, moved, unmounted), [moved, unmounted], 'the last may be a disk that is not there now');
    assert.ok(said.includes(`leftovers: kept ${gitPath(moved)} (its repo is gone)`), `the log names the one still waiting: ${said}`);
  });

  test('a removal killed right after it moved the snapshot aside: none stands under its name, and the next cleanup removes the rest', () => {
    const w = mkWorld();
    const snap = snapshotOf(w, w.root);
    const preload = path.join(mkTmp('leftovers-kill-'), 'kill.js');
    fs.writeFileSync(preload, [
      "const fs = require('fs'); const { renameSync } = fs;",
      `fs.renameSync = (from, to) => { renameSync(from, to); if (require('path').basename(String(from)) === ${JSON.stringify(path.basename(snap))}) process.kill(process.pid, 'SIGKILL'); };`,
      '',
    ].join('\n'));
    run(process.execPath, [SNAPSHOT, 'drop', w.root], { env: { ...w.env, NODE_OPTIONS: `--require ${preload}` } });
    assert.deepStrictEqual(left(snap), [], 'never half a snapshot in place');
    const aside = fs.readdirSync(snapshotBase(w.home)).filter((name) => /\.[A-Za-z0-9]{6}$/.test(name)).map((name) => path.join(snapshotBase(w.home), name));
    assert.strictEqual(aside.length, 1, 'the rest stands beside it');
    aged(aside[0], 20 * MINUTE);
    cleaned(w);
    assert.deepStrictEqual(left(...aside), [], 'the rest went');
  });

  for (const [what, stage, days] of [['done', 'complete', 1], ['nobody claimed for 8 days', 'qa', 8]]) {
    test(`a claim made while the cleanup reads GitHub for that snapshot, one ${what}: it stays`, async (t) => {
      const w = mkWorld();
      const snap = snapshotOf(w, w.root);
      aged(snap, days);
      const gh = heldGh({ 5: at(stage) });
      t.after(() => gh.release());
      const call = start(process.execPath, [LEFTOVERS, 'run'], { env: { ...w.env, PATH: joinPath(gh.binDir, w.env.PATH) } });
      t.after(() => call.end('SIGKILL'));
      await t.waitFor(() => assert.ok(gh.asked(), `the cleanup never asked GitHub: ${call.output()}`), { timeout: SPAWN_TIMEOUT });
      const claimed = run(process.execPath, [SNAPSHOT, 'add', w.root, '5'], { env: w.env });
      assert.strictEqual(claimed.status, 0, `the claim: ${claimed.output}`);
      gh.release();
      await call.done;
      assert.deepStrictEqual(left(snap), [snap], 'the answer was about the work before the claim');
    });
  }

  test('a half-made copy 20 minutes old: one a running process is named in stays, one with none goes; one 5 minutes old stays', () => {
    const w = mkWorld();
    const copy = (tail, minutes, ...files) => folder(path.join(snapshotBase(w.home), `${sha1(w.root)}.${tail}`), minutes * MINUTE, ['tree/left.js', ...files]);
    const used = copy('aaaaaa', 20, `used.${process.pid}`);
    const dead = copy('bbbbbb', 20, `used.${deadPid()}`);
    const fresh = copy('cccccc', 5);
    cleaned(w);
    assert.deepStrictEqual(left(used, dead, fresh), [used, fresh], 'the copy nobody is making went');
  });

  test('a link standing where a half-made copy would: the tree of the folder it names stands', () => {
    const w = mkWorld();
    const target = folder(path.join(mkTmp('leftovers-target-'), 'work'), 1, ['tree/left.js']);
    const link = path.join(snapshotBase(w.home), `${sha1(w.root)}.aaaaaa`);
    fs.mkdirSync(path.dirname(link), { recursive: true });
    fs.symlinkSync(target, link, 'junction');
    fs.lutimesSync(link, daysAgo(1), daysAgo(1));
    cleaned(w);
    assert.deepStrictEqual(treeOf(path.join(target, 'tree')), { 'left.js': 'file ' }, 'the cleanup never went through the link');
  });

  test('a repo that stands under a folder that cannot be read: its snapshot stays, however old', { skip: skipWithoutModes('a folder with mode 0 still reads') }, (t) => {
    const w = mkWorld();
    const above = path.join(mkTmp('leftovers-above-'), 'locked');
    const root = path.join(above, 'repo');
    fs.mkdirSync(root, { recursive: true });
    const snap = aged(snapshotOf(w, root), 8);
    fs.chmodSync(above, 0o000);
    t.after(() => fs.chmodSync(above, 0o755));
    cleaned(w);
    assert.deepStrictEqual(left(snap), [snap], 'nobody can say the repo is gone');
  });

  test('a proof that starts reading the snapshot while the cleanup asks GitHub about it: it stays', async (t) => {
    const w = mkWorld();
    const snap = snapshotOf(w, w.root);
    const gh = heldGh({ 5: at('complete') });
    t.after(() => gh.release());
    const call = start(process.execPath, [LEFTOVERS, 'run'], { env: { ...w.env, PATH: joinPath(gh.binDir, w.env.PATH) } });
    t.after(() => call.end('SIGKILL'));
    await t.waitFor(() => assert.ok(gh.asked(), `the cleanup never asked GitHub: ${call.output()}`), { timeout: SPAWN_TIMEOUT });
    fs.writeFileSync(path.join(snap, `used.${process.pid}`), '');
    gh.release();
    await call.done;
    assert.deepStrictEqual(left(path.join(snap, 'tree', 'x.js')), [path.join(snap, 'tree', 'x.js')], 'the proof still has its snapshot');
  });

  test('a removal still under way after ten minutes: the cleanup that meets the moved-aside snapshot leaves it to its remover', async (t) => {
    const w = mkWorld();
    const snap = snapshotOf(w, w.root);
    const dir = mkTmp('leftovers-removal-');
    const [held, go, preload] = ['held', 'go', 'hold.js'].map((name) => path.join(dir, name));
    fs.writeFileSync(preload, [
      "const fs = require('fs'); const { rmSync } = fs;",
      'fs.rmSync = (at, ...rest) => {',
      `  if (require('path').basename(String(at)) === 'tree') { fs.writeFileSync(${jsPath(held)}, '');`,
      `    ${SPINS} { if (fs.existsSync(${jsPath(go)})) break; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5); } }`,
      '  return rmSync(at, ...rest);',
      '};',
      '',
    ].join('\n'));
    t.after(() => fs.writeFileSync(go, ''));
    const drop = start(process.execPath, [SNAPSHOT, 'drop', w.root], { env: { ...w.env, NODE_OPTIONS: `--require ${preload}` } });
    t.after(() => drop.end('SIGKILL'));
    await t.waitFor(() => assert.ok(fs.existsSync(held), `the drop never reached its removal: ${drop.output()}`), { timeout: SPAWN_TIMEOUT });
    const [aside] = fs.readdirSync(snapshotBase(w.home)).filter((name) => name.startsWith(`${path.basename(snap)}.`)).map((name) => path.join(snapshotBase(w.home), name));
    aged(aside, 20 * MINUTE);
    cleaned(w);
    assert.deepStrictEqual(left(path.join(aside, 'tree', 'x.js')), [path.join(aside, 'tree', 'x.js')], 'one remover at a time');
    fs.writeFileSync(go, '');
    const { status } = await drop.done;
    assert.strictEqual(status, 0, `the drop ends well: ${drop.output()}`);
    assert.deepStrictEqual(left(snap, aside), [], 'and its remover took it whole');
  });
});

describe('leftovers: a snapshot nobody claimed for days', () => {
  test('its issue at qa: gone 8 days after the last claim, at 6 days kept, the log saying why for both', () => {
    const w = mkWorld({ 5: at('qa') });
    const [old, newer] = [8, 6].map((days) => claimedAgo(w, days));
    const said = cleaned(w);
    assert.deepStrictEqual(left(old, newer), [newer], 'a week is over for one alone');
    assert.ok(said.includes(`leftovers: removed ${gitPath(old)} (nobody claimed it for 7 days)`), `why the one went: ${said}`);
    assert.ok(said.includes(`leftovers: kept ${gitPath(newer)} (#5 is at status:qa)`), `why the other stays: ${said}`);
  });

  for (const [what, second] of [['a second issue of it at building', 6], ['a second issue of it GitHub gives no answer for', 7]]) {
    test(`at 8 days, ${what}: it stays, the log naming that issue, where the one of the first issue alone goes`, () => {
      const w = mkWorld({ 5: at('qa'), 6: at('building') });
      const [alone, held] = [claimedAgo(w, 8), claimedAgo(w, 8, { issues: `5\n${second}\n` })];
      const said = cleaned(w);
      assert.deepStrictEqual(left(alone, held), [held], 'its work may still prove against it');
      assert.ok(said.some((line) => line.startsWith(`leftovers: kept ${gitPath(held)} (#${second} `)), `the issue that holds it: ${said}`);
    });
  }

  test('snapshot.keepDays 30 on the machine: kept at 8 days; a repo of 3 wins over it, gone at 4 days', () => {
    const w = mkWorld({ 5: at('qa') });
    keepFor(w.workflowHome, 30);
    const [machine, repo] = [claimedAgo(w, 8), claimedAgo(w, 4, { keepDays: 3 })];
    cleaned(w);
    assert.deepStrictEqual(left(machine, repo), [machine], 'each by the days that count for it');
  });

  test('snapshot.keepDays false in a repo: kept at 400 days, where one of a repo that sets nothing goes', () => {
    const w = mkWorld({ 5: at('qa') });
    const [unset, off] = [claimedAgo(w, 400), claimedAgo(w, 400, { keepDays: false })];
    cleaned(w);
    assert.deepStrictEqual(left(unset, off), [off], 'age removes none there');
  });

  test('a word for snapshot.keepDays in a repo: that one is kept, the fault said once, and the next one is still judged', () => {
    const w = mkWorld({ 5: at('qa') });
    // Met first in name order.
    const faulty = path.join(snapshotBase(w.home), '0'.repeat(40));
    fs.renameSync(claimedAgo(w, 8, { keepDays: 'soon' }), faulty);
    const next = claimedAgo(w, 8);
    const said = cleaned(w).filter((line) => line.includes('snapshot.keepDays must be a number of days above 0, or false (got "soon")'));
    assert.deepStrictEqual(left(faulty, next), [faulty], 'the next one went');
    assert.strictEqual(said.length, 1, `one line: ${said}`);
    assert.ok(said[0].includes(gitPath(faulty)), `it names the snapshot: ${said}`);
  });

  test('a list with no number: gone at 8 days, at 6 days kept', () => {
    const w = mkWorld();
    const [old, newer] = [8, 6].map((days) => claimedAgo(w, days, { issues: '' }));
    cleaned(w);
    assert.deepStrictEqual(left(old, newer), [newer], 'no issue can hold the old one');
  });

  test('a list that cannot be read: kept at 8 days', { skip: skipWithoutModes('a file with mode 0 still reads') }, () => {
    const w = mkWorld();
    const snap = claimedAgo(w, 8);
    fs.chmodSync(path.join(snap, 'issues'), 0o000);
    cleaned(w);
    assert.deepStrictEqual(left(snap), [snap], 'it may name an issue being built');
  });
});

describe('leftovers: the rest of the machine', () => {
  test('run folders two days old: one in use stays, one with no user goes, one holding live files stays and is named', () => {
    const w = mkWorld();
    plantRun(w.home, 'used01', 2, `used.${process.pid}`);
    plantRun(w.home, 'ended1', 2, `used.${deadPid()}`);
    plantRun(w.home, 'lives1', 2, 'live/x');
    const said = cleaned(w);
    assert.deepStrictEqual(fs.readdirSync(proofBase(w.home)).sort(), ['lives1', 'used01'], 'the folder nobody uses went');
    assert.ok(said.includes(`leftovers: kept ${gitPath(path.join(proofBase(w.home), 'lives1'))} (it holds live files a proof could not put back)`), `a person has to judge it: ${said}`);
  });

  test('a temp folder naming its process: gone with the process once a day old, left while it runs or within the day', () => {
    const w = mkWorld();
    const dead = folder(path.join(w.tmp, `x-${ended()}`), 2);
    const running = folder(path.join(w.tmp, `x-${RUNNING}`), 2);
    const recent = folder(path.join(w.tmp, `y-${ended()}`), 60 * MINUTE);
    cleaned(w);
    assert.deepStrictEqual(left(dead, running, recent), [running, recent], 'the one a dead process left a day ago went');
  });

  test('a dashboard publish\'s worktree its background removal did not finish, <name>.gone: gone with its process once a day old, left while the process runs', () => {
    const w = mkWorld();
    const dead = folder(path.join(w.tmp, `publish.${ended()}.gone`), 2);
    const running = folder(path.join(w.tmp, `publish.${RUNNING}.gone`), 2);
    cleaned(w);
    assert.deepStrictEqual(left(dead, running), [running], 'the one a dead process left a day ago went');
  });

  test('a person\'s own file whose name only resembles the kit\'s stands; a dead process\'s of each shape the kit makes goes', () => {
    const w = mkWorld();
    const file = (name) => agedFile(path.join(w.tmp, name), 2);
    const dir = (name) => folder(path.join(w.tmp, name), 2);
    const own = [...['workkit-679.sqlite', 'y-workkit-2024.backup', 'workkit-1.abcdef.zip', 'export-workkit-2024.202412'].map(file),
      ...['Q3 workkit-2026.Budget', 'x-workkit-2024.Backup', `x-workkit-${deadPid()}-00000000.AbCdEf`].map(dir)];
    // A scratch folder the command made, its process killed before it could remove it.
    const made = run(process.execPath, ['-e', `require(${jsPath(path.join(LIB, 'scratch.js'))}).withScratch(() => process.kill(process.pid, 'SIGKILL'));`], { env: w.env });
    const scratch = fs.readdirSync(w.tmp).map((name) => path.join(w.tmp, name)).filter((at) => !own.includes(at));
    assert.strictEqual(scratch.length, 1, `the killed command left its folder: ${made.output}`);
    aged(scratch[0], 2);
    const kits = [...scratch, ...[`workkit-ship-${ended()}`, `publish.${ended('abcdef')}`].map(dir),
      // A message body, a sign-in capture and the hand-over page, each a file.
      ...[`workkit-gh-body.${ended('a1b2c3')}`, `workkit-mint.${ended('0f9e8d')}`, `workkit-handover.${ended('123456')}.html`].map(file)];
    cleaned(w);
    assert.deepStrictEqual(left(...own, ...kits), own, 'the kit takes only what it made');
  });

  test('old test folders with no process in their name: an older workkit-core\'s seed, mode 0700, goes; a person\'s folder or file of such a name, and any other, stays', { skip: skipWithoutModes('a folder has no mode of its own') }, () => {
    const w = mkWorld();
    const modeOf = (made, mode) => {
      fs.chmodSync(made, mode);
      return made;
    };
    const seed = modeOf(folder(path.join(w.tmp, 'workkit-seed-AbCdEf'), 2), 0o700);
    const backup = modeOf(folder(path.join(w.tmp, 'workkit-seed-backup'), 2), 0o755);
    const file = modeOf(agedFile(path.join(w.tmp, 'workkit-seed-photos'), 2), 0o700);
    const other = modeOf(folder(path.join(w.tmp, 'other-AbCdEf'), 2), 0o700);
    cleaned(w);
    assert.deepStrictEqual(left(seed, backup, file, other), [backup, file, other], 'mkdtemp made the first alone');
  });

  test('a temp folder linking to a folder outside it, under a removal that follows links: it goes, every file outside kept', () => {
    const w = mkWorld();
    const outside = mkTmp('leftovers-outside-');
    fs.writeFileSync(path.join(outside, 'a.txt'), 'a\n');
    const dir = path.join(w.tmp, `x-${ended()}`);
    fs.mkdirSync(dir);
    fs.symlinkSync(outside, path.join(dir, 'link'), 'junction');
    aged(dir, 2);
    cleaned(w, followingRemoval());
    assert.deepStrictEqual(left(dir), [], 'the temp folder went');
    assert.deepStrictEqual(treeOf(outside), { 'a.txt': 'file a\n' }, 'the folder it linked to is whole');
  });

  test('a test process killed outright leaves its folder; the cleanup finds it by its name, a day on', () => {
    const w = mkWorld();
    const died = run(process.execPath, ['-e', `require('fs').writeFileSync(require('path').join(require(${jsPath(SCRATCH)}).mkTmp('suite-'), 'left'), ''); process.kill(process.pid, 'SIGKILL');`], { env: w.env });
    const names = fs.readdirSync(w.tmp);
    assert.strictEqual(names.length, 1, `its folder is left: ${names} ${died.output}`);
    aged(path.join(w.tmp, names[0]), 2);
    cleaned(w);
    assert.deepStrictEqual(fs.readdirSync(w.tmp), [], 'the folder went');
  });

  test('lock folders two days old: one whose processes are gone goes, one whose supervisor runs stays', () => {
    const w = mkWorld();
    const tag = tagOf(deadPid());
    const lock = (kind, files) => aged(handLock(path.join(w.workflowHome, 'markers', kind, sha1(w.root)), { claim: claimNaming(tag), [`id.${tag}`]: '', ...files }), 2);
    const dead = lock('claude-suite-lock', { pid: `${deadPid(1)}\n` });
    const unstarted = lock('claude-ship-lock', {});
    const running = lock('claude-run-lock', { pid: `${process.pid}\n` });
    cleaned(w);
    assert.deepStrictEqual(left(dead, unstarted, running), [running], 'only a run that is still going holds its lock');
  });

  test('a folder of somebody\'s among the markers, with no lock\'s file in it, stands whole; a dead lock goes whatever step it was cut off at', () => {
    const w = mkWorld();
    const kind = (name) => path.join(w.workflowHome, 'markers', name);
    const data = folder(path.join(kind('claude-data'), 'dataset'), 2, ['a.csv', 'b.csv']);
    const tag = tagOf(deadPid());
    const marked = { claim: claimNaming(tag), [`id.${tag}`]: '' };
    const pid = `${deadPid(1)}\n`;
    const locks = Object.entries({
      empty: {},
      claiming: { [`id.${tag}`]: '' },
      mutex: marked,
      running: { ...marked, pid },
      ending: { ...marked, pid, end: '', ending: pid },
      done: { ...marked, pid, done: '0\n' },
      older: { claim: '', pid },
      removing: { [`gone.${tag}`]: '' },
    }).map(([name, files]) => aged(handLock(path.join(kind('claude-suite-lock'), name), files), 2));
    cleaned(w);
    assert.deepStrictEqual(left(...locks), [], 'no lock is left for good');
    assert.deepStrictEqual(treeOf(data), { 'a.csv': 'file ', 'b.csv': 'file ' }, 'the other folder is whole');
  });

  test('a narrowed test run\'s log two days old with no lock and no process goes, its start record too; a running one\'s stays', () => {
    const w = mkWorld();
    const [dead, running] = runPathsUnder(w.env, [[w.root, 'test', deadPid()], [w.root, 'test', process.pid]]);
    agedFile(dead.log, 2);
    const record = agedFile(`${dead.lock}.start`, 2);
    agedFile(running.log, 2);
    cleaned(w);
    assert.deepStrictEqual(left(dead.log, record, running.log), [running.log], 'the dead run\'s went');
  });

  test('a killed write\'s temp file in a repo\'s log folder goes; a live writer\'s stays', () => {
    const w = mkWorld();
    const file = (pid) => {
      const at = path.join(w.repo, '.workkit', 'logs', `ship.json.tmp.${pid}`);
      fs.mkdirSync(path.dirname(at), { recursive: true });
      fs.writeFileSync(at, 'half\n');
      return at;
    };
    const [dead, live] = [file(deadPid()), file(process.pid)];
    cleaned(w);
    assert.deepStrictEqual(left(dead, live), [live], 'its process is gone, so nobody finishes that write');
  });

  test('in the machine folder, its logs, the two folders that hold a secret, the keep-awake folder and its list, a killed write\'s temp file goes and the file beside it stays', () => {
    const w = mkWorld();
    const [cut, kept] = [`x.json.tmp.${deadPid()}`, 'x.json'].map((name) => ['', 'logs', 'identity', 'cloud', 'awake', path.join('awake', 'holds')].map((dir) => {
      fs.mkdirSync(path.join(w.workflowHome, dir), { recursive: true });
      return agedFile(path.join(w.workflowHome, dir, name), 2);
    }));
    cleaned(w);
    assert.deepStrictEqual([left(...cut), left(...kept)], [[], kept]);
  });

  test('in a work folder, a killed write\'s temp file goes; a folder of such a name stands with what it holds', () => {
    const w = mkWorld();
    const work = path.join(w.repo, '.workkit', 'state', 'harness');
    const kept = agedFile(path.join(work, `x.tmp.${deadPid()}`, 'notes.md'), 2);
    const temp = agedFile(path.join(work, `session.md.tmp.${deadPid()}`), 2);
    cleaned(w);
    assert.deepStrictEqual(left(kept, temp), [kept], 'a write leaves a file, never a folder');
  });

  test('a link among the markers to a folder of somebody\'s: every file in that folder stands', () => {
    const w = mkWorld();
    const target = folder(path.join(mkTmp('leftovers-target-'), 'work'), 3, ['a.txt', 'b.txt']);
    const kind = path.join(w.workflowHome, 'markers', 'claude-review-marker');
    fs.mkdirSync(kind, { recursive: true });
    fs.symlinkSync(target, path.join(kind, sha1(w.root)), 'junction');
    cleaned(w);
    assert.deepStrictEqual(treeOf(target), { 'a.txt': 'file ', 'b.txt': 'file ' }, 'it is no lock folder of the kit\'s');
  });

  test('a marker file and the session start\'s day files go 7 days after their last write, a package\'s test times 30 days after', () => {
    const w = mkWorld();
    const kinds = [[path.join(w.workflowHome, 'markers', 'claude-review-marker'), 7],
      ...['workflow-standards', 'state-check', 'state-check-format'].map((name) => [path.join(w.home, '.claude', 'logs', name), 7]),
      [path.join(w.home, '.cache', 'workkit', 'test-times'), 30]];
    const old = kinds.map(([dir, days]) => agedFile(path.join(dir, 'old'), days + 1));
    const newer = kinds.map(([dir, days]) => agedFile(path.join(dir, 'newer'), days - 1));
    cleaned(w);
    assert.deepStrictEqual(left(...old, ...newer), newer, 'the old ones went');
  });
});

describe('leftovers: the home repo\'s branches of test runs', () => {
  /** A run's id begun <hours> ago, and the two branches it has on the home repo. */
  const branchesOf = (hours) => {
    const id = `${new Date(Date.now() - hours * 60 * 60 * 1000).toISOString().replace(/[-:.]/g, '')}-1a2b3c`;
    return [`workkit-test/${id}`, `claude/workkit-test-${id}-1`];
  };
  const [old, recent] = [branchesOf(3), branchesOf(1)];
  const others = ['main', 'workkit-test/notes'];

  /** A world whose settings name a home repo that holds all of them, with the task's file unless `hasTask` is false. `branches()` is what it holds, `isAsked()` whether git was started on it. */
  const withHomeRepo = ({ hasTask }) => {
    const w = mkWorld();
    const bare = initRepo(path.join(w.dir, 'home.git'), { bare: true });
    w.git('push', '-q', bare, ...[...old, ...recent, ...others].map((name) => `HEAD:refs/heads/${name}`));
    fs.writeFileSync(path.join(w.workflowHome, 'settings.json'), `${JSON.stringify({ site: { repo: 'owner/home' } })}\n`);
    if (hasTask) {
      const cloud = path.join(w.workflowHome, 'cloud');
      fs.mkdirSync(cloud, { mode: 0o700 });
      fs.writeFileSync(path.join(cloud, 'test-task.json'), '{ "url": "https://api.anthropic.com/v1/claude_code/routines/trig_fixture/fire", "token": "a-token-for-nobody" }\n', { mode: 0o600 });
    }
    const trace = path.join(w.dir, 'git-trace');
    return {
      clean: () => cleaned(w, { WORKKIT_HOME_REMOTE: bare, GIT_TRACE: gitPath(trace) }),
      branches: () => linesOf(w.git('--git-dir', bare, 'for-each-ref', '--format=%(refname:short)', 'refs/heads')).sort(),
      isAsked: () => fs.readFileSync(trace, 'utf8').includes(path.basename(bare)),
      vanish: () => fs.renameSync(bare, `${bare}.gone`),
    };
  };

  test('case 33: both of a run 3 hours old go; those of one 1 hour old, a branch of another name and main stay', () => {
    const w = withHomeRepo({ hasTask: true });
    const said = w.clean();
    assert.deepStrictEqual(w.branches(), [...recent, ...others].sort(), said.join(' | '));
    assert.strictEqual(said.at(-1), 'leftovers: exit 0', said.join(' | '));
    assert.strictEqual(w.isAsked(), true);
  });

  test('case 33: a computer with no task file asks the home repo nothing', () => {
    const w = withHomeRepo({ hasTask: false });
    const said = w.clean();
    assert.strictEqual(said.at(-1), 'leftovers: exit 0', said.join(' | '));
    assert.strictEqual(w.isAsked(), false);
    assert.deepStrictEqual(w.branches(), [...old, ...recent, ...others].sort(), 'so they all stand');
  });

  test('a home repo that does not answer, as with no network, is one line of the log, and the cleanup ends well all the same', () => {
    const w = withHomeRepo({ hasTask: true });
    w.vanish();
    const said = w.clean();
    assert.deepStrictEqual([said.length, said.at(-1), w.isAsked()], [2, 'leftovers: exit 0', true], said.join(' | '));
  });
});

describe('leftovers: the removed lines', () => {
  test('case 18: removedLine names a Windows path with forward slashes', () => {
    const { removedLine } = require(LEFTOVERS);
    assert.strictEqual(removedLine('C:\\Users\\x\\Temp\\left', 'its process is gone', 'win32'), 'removed C:/Users/x/Temp/left (its process is gone)');
  });

  test('case 19: the log names a removed temp folder, marker and day file each in the spelling git prints', () => {
    const w = mkWorld();
    const gone = [
      folder(path.join(w.tmp, `x-${ended()}`), 2),
      agedFile(path.join(w.workflowHome, 'markers', 'claude-review-marker', 'old'), 8),
      agedFile(path.join(w.home, '.claude', 'logs', 'state-check', 'old'), 8),
    ];
    const said = cleaned(w);
    for (const at of gone) assert.ok(said.some((line) => line.startsWith(`leftovers: removed ${gitPath(at)} (`)), `a line names ${gitPath(at)}: ${said.join(' | ')}`);
  });
});

/**
 * `node leftovers.js start` in world `w`: `say()` its words, exit 0 asserted, and `runs()` how many
 * cleanups every start so far set going, read off each program a start launched.
 */
const starterOf = (w, extra = {}) => {
  const dir = mkTmp('leftovers-starts-');
  const [launched, preload] = ['launched', 'watch.js'].map((name) => path.join(dir, name));
  fs.writeFileSync(preload, [
    `const starter = require(${jsPath(RUN_JS)}); const { spawn } = starter;`,
    `starter.spawn = (cmd, args, ...rest) => { require('fs').appendFileSync(${JSON.stringify(launched)}, JSON.stringify([cmd, args]) + '\\n'); return spawn(cmd, args, ...rest); };`,
    '',
  ].join('\n'));
  const env = { ...w.env, ...extra, NODE_OPTIONS: `--require ${preload}` };
  const isRun = ([, args]) => Array.isArray(args) && args.some((arg) => String(arg).endsWith('leftovers.js')) && args.includes('run');
  return {
    say: () => {
      const res = run(process.execPath, [LEFTOVERS, 'start'], { env });
      assert.strictEqual(res.status, 0, `start: ${res.output}`);
      return linesOf(res.output);
    },
    runs: () => (fs.existsSync(launched) ? linesOf(fs.readFileSync(launched, 'utf8')).map((line) => JSON.parse(line)).filter(isRun).length : 0),
  };
};

/** The wait, through the case's context `t`, for the cleanup going in `w` to end: its log's last line, its lock gone. */
const over = async (t, w, line = 'leftovers: exit 0') => {
  await t.waitFor(() => {
    assert.strictEqual(linesOf(fs.readFileSync(w.log, 'utf8')).at(-1), line);
    assert.strictEqual(fs.existsSync(path.join(cacheBase(w.home), 'leftovers.lock')), false, 'its lock is gone');
  }, { timeout: SPAWN_TIMEOUT });
};

describe('leftovers: once a day', () => {
  test('start answers while its cleanup still reads GitHub, and a second start meanwhile starts nothing and says nothing', async (t) => {
    const w = mkWorld();
    const snap = snapshotOf(w, w.root);
    const gh = heldGh({ 5: at('complete') });
    t.after(() => gh.release());
    const starter = starterOf(w, { PATH: joinPath(gh.binDir, w.env.PATH) });
    starter.say();
    await t.waitFor(() => assert.ok(gh.asked(), 'the cleanup never asked GitHub'), { timeout: SPAWN_TIMEOUT });
    assert.deepStrictEqual(left(snap), [snap], 'the cleanup is still at work');
    assert.deepStrictEqual(starter.say(), [], 'nothing to say about a run that goes on');
    assert.strictEqual(starter.runs(), 1, 'one cleanup at a time');
    gh.release();
    await over(t, w);
    assert.deepStrictEqual(left(snap), [], 'the first start\'s cleanup did its work');
  });

  test('a cleanup that ended well today: a second start starts nothing; once that run is two days old, a start starts one again', async (t) => {
    const w = mkWorld();
    const starter = starterOf(w);
    starter.say();
    await over(t, w);
    assert.deepStrictEqual(starter.say(), [], 'nothing to say');
    assert.strictEqual(starter.runs(), 1, 'today is done');
    fs.utimesSync(w.log, daysAgo(2), daysAgo(2));
    starter.say();
    assert.strictEqual(starter.runs(), 2, 'another day, another cleanup');
    await t.waitFor(() => assert.ok(fs.statSync(w.log).mtimeMs > daysAgo(1).getTime(), 'the second run wrote no log'), { timeout: SPAWN_TIMEOUT });
    await over(t, w);
  });

  test('a log the last cleanup never finished, and none going: start says so in one line and starts a new one', async (t) => {
    const w = mkWorld();
    fs.mkdirSync(path.dirname(w.log), { recursive: true });
    fs.writeFileSync(w.log, 'leftovers: removed /a/folder (its process is gone)\n');
    const starter = starterOf(w);
    assert.deepStrictEqual(starter.say(), [`leftovers: the last cleanup did not finish; its log is ${gitPath(w.log)}`], 'one line naming the log');
    assert.strictEqual(starter.runs(), 1, 'it is tried again');
    await over(t, w);
  });

  test('a cleanup cut off again and again: the starts of one day say it once', async (t) => {
    const w = mkWorld();
    snapshotOf(w, w.root);
    // Met first in name order and always kept, so each run has written a line by the time it asks GitHub.
    fs.renameSync(snapshotOf(w, '/a/repo/off/the/roster', { repo: null }), path.join(snapshotBase(w.home), '0'.repeat(40)));
    const lock = path.join(cacheBase(w.home), 'leftovers.lock');
    // The run going now ended hard, once it waits on GitHub.
    const cutOff = async (gh) => {
      await t.waitFor(() => assert.ok(gh.asked(), 'the cleanup never asked GitHub'), { timeout: SPAWN_TIMEOUT });
      const pid = Number(/^id\.(\d+)/.exec(fs.readdirSync(lock).find((name) => name.startsWith('id.')))[1]);
      process.kill(pid, 'SIGKILL');
      await t.waitFor(() => assert.strictEqual(alive(pid), false, 'the run is gone'), { timeout: SPAWN_TIMEOUT });
    };
    const startHeld = () => {
      const gh = heldGh({ 5: at('complete') });
      t.after(() => gh.release());
      return { gh, said: starterOf(w, { PATH: joinPath(gh.binDir, w.env.PATH) }).say() };
    };
    const first = startHeld();
    await cutOff(first.gh);
    const second = startHeld();
    assert.deepStrictEqual(second.said, [`leftovers: the last cleanup did not finish; its log is ${gitPath(w.log)}`], 'the first start after it says so');
    await cutOff(second.gh);
    const third = starterOf(w);
    assert.deepStrictEqual(third.say(), [], 'another repo\'s start that day does not say it again');
    if (third.runs() > 0) await over(t, w);
  });

  test('a cleanup that ended on exit 1: no start calls it unfinished, and that day\'s starts speak of it once at most', { skip: skipWithoutModes('a folder with mode 0 still reads') }, async (t) => {
    const w = mkWorld();
    const runs = proofBase(w.home);
    fs.mkdirSync(runs, { recursive: true });
    fs.chmodSync(runs, 0o000);
    t.after(() => fs.chmodSync(runs, 0o755));
    const starter = starterOf(w);
    const said = [];
    // A start, and the cleanup it set going, if it did, seen to its end.
    const begin = async () => {
      const [before, wrote] = [starter.runs(), fs.statSync(w.log, { throwIfNoEntry: false })?.mtimeMs];
      said.push(...starter.say());
      if (starter.runs() === before) return;
      await t.waitFor(() => assert.notStrictEqual(fs.statSync(w.log, { throwIfNoEntry: false })?.mtimeMs, wrote), { timeout: SPAWN_TIMEOUT });
      await over(t, w, 'leftovers: exit 1');
    };
    for (let i = 0; i < 3; i += 1) await begin();
    assert.deepStrictEqual(said.filter((line) => line.includes('did not finish')), [], 'it ran to its end');
    assert.ok(said.length <= 1, `one line a day at most: ${said}`);
  });

  test('a lock cut off before its claim three days ago: the next cleanup works', () => {
    const w = mkWorld();
    aged(handLock(path.join(cacheBase(w.home), 'leftovers.lock'), { [`id.${tagOf(deadPid())}`]: '' }), 3);
    const later = folder(path.join(w.tmp, `x-${ended()}`), 2);
    // Such a lock is taken over at the wait's end alone.
    assert.strictEqual(cleaned(w, { WORKKIT_LOCK_TIMEOUT: '500' }).at(-1), 'leftovers: exit 0', 'it ran');
    assert.deepStrictEqual(left(later), [], 'and cleaned');
  });

  test('a cleanup beside one still going, or beside one still taking the lock, cleans nothing', async (t) => {
    const w = mkWorld();
    const snap = snapshotOf(w, w.root);
    const later = folder(path.join(w.tmp, `x-${ended()}`), 2);
    const beside = () => {
      const res = run(process.execPath, [LEFTOVERS, 'run'], { env: w.env });
      assert.strictEqual(res.status, 0, `the second ends at once: ${res.output}`);
      assert.deepStrictEqual(left(snap, later), [snap, later], 'it left everything to the first');
    };
    const lock = path.join(cacheBase(w.home), 'leftovers.lock');
    aged(handLock(lock, { [`id.${tagOf(process.pid)}`]: '' }), 3);
    beside();
    fs.rmSync(lock, { recursive: true });
    const gh = heldGh({ 5: at('complete') });
    t.after(() => gh.release());
    const going = start(process.execPath, [LEFTOVERS, 'run'], { env: { ...w.env, PATH: joinPath(gh.binDir, w.env.PATH) } });
    t.after(() => going.end('SIGKILL'));
    await t.waitFor(() => assert.ok(gh.asked(), `the first never asked GitHub: ${going.output()}`), { timeout: SPAWN_TIMEOUT });
    beside();
    gh.release();
    await going.done;
    assert.deepStrictEqual(left(snap, later), [], 'the first did it all');
  });

  test('a step that throws: the steps after it still run, and the log ends on exit 1', { skip: skipWithoutModes('a folder with mode 0 still reads') }, (t) => {
    const w = mkWorld();
    const runs = proofBase(w.home);
    fs.mkdirSync(runs, { recursive: true });
    fs.chmodSync(runs, 0o000);
    t.after(() => fs.chmodSync(runs, 0o755));
    const later = folder(path.join(w.tmp, `x-${ended()}`), 2);
    assert.strictEqual(cleaned(w).at(-1), 'leftovers: exit 1', 'the run says it did not do it all');
    assert.deepStrictEqual(left(later), [], 'the temp folders, a later step, were still cleared');
  });

  test('a folder of the kit\'s own that cannot be read: the repos are still swept, and the log ends on exit 1', { skip: skipWithoutModes('a folder with mode 0 still reads') }, (t) => {
    const w = mkWorld();
    const own = path.join(w.workflowHome, 'identity');
    fs.mkdirSync(own);
    fs.chmodSync(own, 0o000);
    t.after(() => fs.chmodSync(own, 0o755));
    const temp = agedFile(path.join(w.repo, '.workkit', 'state', `notes.tmp.${deadPid()}`), 2);
    assert.strictEqual(cleaned(w).at(-1), 'leftovers: exit 1', 'the run says it did not do it all');
    assert.deepStrictEqual(left(temp), [], 'the repo\'s leftover went');
  });

  test('a second cleanup right after the first removes nothing', () => {
    const w = mkWorld({ 5: at('qa') });
    snapshotOf(w, w.root);
    plantRun(w.home, 'ended1', 2);
    plantRun(w.home, 'lives1', 2, 'live/x');
    folder(path.join(w.tmp, `x-${ended()}`), 2);
    folder(path.join(w.tmp, 'other-AbCdEf'), 2);
    cleaned(w);
    fs.rmSync(w.log);
    const before = treeOf(w.dir);
    assert.strictEqual(Object.hasOwn(before, path.join('tmp', 'other-AbCdEf')), true, 'the first left what it should');
    cleaned(w);
    fs.rmSync(w.log);
    assert.deepStrictEqual(treeOf(w.dir), before, 'everything the first left is still there');
  });
});
