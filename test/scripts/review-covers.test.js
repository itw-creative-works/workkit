// Tests for workflow/review/covers.js (`workkit review covers`): whether the full-panel time the review marker
// holds is newer than every path in the working diff, and workflow/review/mark.js (`workkit review mark [full]`),
// which writes it. Every case is a real throwaway git repo, each program started under this suite's own node with
// the case's own workflow home, so the machine's real marker is never touched.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const { describe, test, run } = require('../lib/harness');
const { samePath } = require('../lib/platform');
const { mkRepo, OPT_IN_SHAPES } = require('../lib/git-repo');
const { agedFile, daysAgo } = require('../lib/workflow-home');

const REVIEW = path.join(__dirname, '..', '..', 'workflow', 'review');
const SCRIPT = path.join(REVIEW, 'covers.js');
const MARKER_SCRIPT = path.join(REVIEW, 'mark.js');

const cleanup = (dir) => fs.rmSync(dir, { recursive: true, force: true });

// An hour back and an hour ahead: far enough from the marker's own second that
// no clock tick decides a case.
const PAST = new Date(Date.now() - 3600 * 1000);
const FUTURE = new Date(Date.now() + 3600 * 1000);

const SETTINGS = '.workkit/settings.json';

// A settings text as jq leaves it.
const settingsJson = (keys) => `${JSON.stringify(keys, null, 2)}\n`;

/**
 * A scratch world: a repo holding `src/x.js`, `src/y.js`, `src/gone.js` and,
 * unless `tracked` is false, its settings carrying a version key, committed, with every
 * file dated an hour back; a home and a TMPDIR beside it.
 * Its `write` dates a file an hour back unless told otherwise.
 */
const mkWorld = ({ tracked = true } = {}) => {
  const files = {};
  for (const name of ['x', 'y', 'gone']) files[`src/${name}.js`] = `module.exports = '${name}';\n`;
  if (tracked) files[SETTINGS] = OPT_IN_SHAPES.retired;
  const w = mkRepo('review-covers-', files, PAST, { optIn: tracked });
  return { ...w, write: (rel, body, when = PAST) => w.write(rel, body, when) };
};

const spawnIn = (w, script, cwd = w.repo, args = []) => {
  const res = run(process.execPath, [script, ...args], { cwd, env: w.env });
  assert.notStrictEqual(res.status, null, `the program finished (no timeout): ${res.signal || ''}`);
  return { code: res.status, out: res.stdout || '', err: res.stderr || '' };
};

const writeMarker = (w, cwd = w.repo) => assert.strictEqual(spawnIn(w, MARKER_SCRIPT, cwd, ['full']).code, 0, 'review mark full wrote the marker');
const lightMark = (w) => assert.strictEqual(spawnIn(w, MARKER_SCRIPT).code, 0, 'review mark wrote the marker');

// The file a marker kind holds for the world's repo: its folder under the
// workflow home's markers, then the sha1 of the root git names.
const markerFile = (w, kind) => {
  const root = w.git('rev-parse', '--show-toplevel').trim();
  return path.join(w.workflowHome, 'markers', kind, crypto.createHash('sha1').update(root).digest('hex'));
};

/** The review marker of the world's repo. */
const fullMarker = (w) => markerFile(w, 'claude-review-marker');

/** The review marker written by hand: <text> in it, its file time <at>. */
const plantMarker = (w, text, at = new Date()) => {
  const file = fullMarker(w);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  fs.utimesSync(file, at, at);
  return file;
};

/** `workkit review covers` in the world's repo answers <line> with <code>. */
const coversSays = (w, line, code) => {
  const res = spawnIn(w, SCRIPT);
  assert.strictEqual(res.out, `review-covers: ${line}\n`, `the line: ${res.out}${res.err}`);
  assert.strictEqual(res.code, code, `exit ${code}: ${res.out}${res.err}`);
};

describe('review covers: the verdict', () => {
  test('a marker newer than every edited, staged, deleted and untracked path: covered', () => {
    const w = mkWorld();
    w.write('src/x.js', "module.exports = 'x2';\n");
    w.write('src/y.js', "module.exports = 'y2';\n");
    w.git('add', 'src/y.js');
    fs.rmSync(path.join(w.repo, 'src', 'gone.js'));
    w.write('src/new.js', "module.exports = 'new';\n");
    // The deletion dated the folder now; a same-second marker would not cover it.
    fs.utimesSync(path.join(w.repo, 'src'), PAST, PAST);
    writeMarker(w);
    const { code, out, err } = spawnIn(w, SCRIPT);
    assert.strictEqual(code, 0, `exit 0: ${err}`);
    assert.strictEqual(out, 'review-covers: covered\n', `the covered line: ${out}`);
    cleanup(w.dir);
  });

  test('a tracked file edited after the marker: stale, naming it', () => {
    const w = mkWorld();
    w.write('src/y.js', "module.exports = 'y2';\n");
    writeMarker(w);
    w.write('src/x.js', "module.exports = 'x2';\n", FUTURE);
    const { code, out, err } = spawnIn(w, SCRIPT);
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    assert.strictEqual(out, 'review-covers: stale: src/x.js\n', `the stale line: ${out}${err}`);
    cleanup(w.dir);
  });

  test('an untracked file newer than the marker: stale, naming it', () => {
    const w = mkWorld();
    writeMarker(w);
    w.write('src/new.js', "module.exports = 'new';\n", FUTURE);
    const { code, out, err } = spawnIn(w, SCRIPT);
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    assert.strictEqual(out, 'review-covers: stale: src/new.js\n', `the stale line: ${out}${err}`);
    cleanup(w.dir);
  });

  test('a tracked file deleted after the marker: stale, naming it', () => {
    const w = mkWorld();
    writeMarker(w);
    fs.rmSync(path.join(w.repo, 'src', 'gone.js'));
    // The deletion's own second can be the marker's, so the folder is dated past it.
    fs.utimesSync(path.join(w.repo, 'src'), FUTURE, FUTURE);
    const { code, out, err } = spawnIn(w, SCRIPT);
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    assert.strictEqual(out, 'review-covers: stale: src/gone.js\n', `the stale line: ${out}${err}`);
    cleanup(w.dir);
  });

  test('an edit stamped the marker\'s own second: stale, naming it', () => {
    const w = mkWorld();
    writeMarker(w);
    const at = new Date(Number(fs.readFileSync(fullMarker(w), 'utf8')));
    w.write('src/x.js', "module.exports = 'x2';\n", at);
    const { code, out, err } = spawnIn(w, SCRIPT);
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    assert.strictEqual(out, 'review-covers: stale: src/x.js\n', `the stale line: ${out}${err}`);
    cleanup(w.dir);
  });

  test('no marker: stale, no full-panel marker', () => {
    const w = mkWorld();
    const { code, out, err } = spawnIn(w, SCRIPT);
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    assert.strictEqual(out, 'review-covers: stale: no full-panel marker\n', `the no-marker line: ${out}${err}`);
    cleanup(w.dir);
  });

  test('case 2.4: a review marker holding no full-panel time: stale, no full-panel marker', () => {
    const w = mkWorld();
    w.write('src/x.js', "module.exports = 'x2';\n");
    lightMark(w);
    const { code, out, err } = spawnIn(w, SCRIPT);
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    assert.strictEqual(out, 'review-covers: stale: no full-panel marker\n', `a lone lens covers nothing: ${out}${err}`);
    cleanup(w.dir);
  });

  test('case 2.3: a marker whose text holds T, its file time now: every path older than T is covered, one changed after T is stale, the file time never read', () => {
    const w = mkWorld();
    const T = Date.now() - 1800 * 1000;
    w.write('src/x.js', "module.exports = 'x2';\n");
    plantMarker(w, String(T));
    coversSays(w, 'covered', 0);
    w.write('src/y.js', "module.exports = 'y2';\n", new Date(T + 600 * 1000));
    coversSays(w, 'stale: src/y.js', 1);
    cleanup(w.dir);
  });

  test('case 2.5: review mark full, nothing edited, then review mark: covered; review mark full, a file edited, then review mark: stale, naming it', () => {
    const quiet = mkWorld();
    quiet.write('src/x.js', "module.exports = 'x2';\n");
    writeMarker(quiet);
    lightMark(quiet);
    coversSays(quiet, 'covered', 0);
    cleanup(quiet.dir);

    const edited = mkWorld();
    edited.write('src/x.js', "module.exports = 'x2';\n");
    writeMarker(edited);
    edited.write('src/y.js', "module.exports = 'y2';\n", FUTURE);
    lightMark(edited);
    coversSays(edited, 'stale: src/y.js', 1);
    cleanup(edited.dir);
  });

  test('case 2.8: a marker of today whose full-panel time is 8 days old: stale, no full-panel marker; 6 days old: covered', () => {
    for (const [days, line, code] of [[8, 'stale: no full-panel marker', 1], [6, 'covered', 0]]) {
      const w = mkWorld();
      w.write('src/x.js', "module.exports = 'x2';\n", daysAgo(days + 1));
      plantMarker(w, String(daysAgo(days).getTime()));
      coversSays(w, line, code);
      cleanup(w.dir);
    }
  });

  test('an empty working diff: stale, no working diff', () => {
    const w = mkWorld();
    writeMarker(w);
    const { code, out, err } = spawnIn(w, SCRIPT);
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    assert.strictEqual(out, 'review-covers: stale: no working diff\n', `the script cannot see commits: ${out}${err}`);
    cleanup(w.dir);
  });
});

describe('review covers: the heal\'s removal of the version key', () => {
  test('a code edit before the marker, then only the settings version key removed: covered', () => {
    const w = mkWorld();
    w.write('src/x.js', "module.exports = 'x2';\n");
    writeMarker(w);
    w.write(SETTINGS, OPT_IN_SHAPES.current, FUTURE);
    const { code, out, err } = spawnIn(w, SCRIPT);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(out, 'review-covers: covered\n', `the removal alone needs no review: ${out}${err}`);
    cleanup(w.dir);
  });

  test('the version key\'s removal the only change: stale, no working diff', () => {
    const w = mkWorld();
    writeMarker(w);
    w.write(SETTINGS, OPT_IN_SHAPES.current, FUTURE);
    const { code, out, err } = spawnIn(w, SCRIPT);
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    assert.strictEqual(out, 'review-covers: stale: no working diff\n', `the removal is no diff to cover: ${out}${err}`);
    cleanup(w.dir);
  });

  test('the version key removed and another settings key changed: stale, naming the settings', () => {
    const w = mkWorld();
    w.write('src/x.js', "module.exports = 'x2';\n");
    writeMarker(w);
    w.write(SETTINGS, settingsJson({ enabled: false }), FUTURE);
    const { code, out, err } = spawnIn(w, SCRIPT);
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    assert.strictEqual(out, `review-covers: stale: ${SETTINGS}\n`, `the stale line: ${out}${err}`);
    cleanup(w.dir);
  });

  test('the version key removed and a code file edited: stale, naming the code file only', () => {
    const w = mkWorld();
    writeMarker(w);
    w.write(SETTINGS, OPT_IN_SHAPES.current, FUTURE);
    w.write('src/x.js', "module.exports = 'x2';\n", FUTURE);
    const { code, out, err } = spawnIn(w, SCRIPT);
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    assert.strictEqual(out, 'review-covers: stale: src/x.js\n', `the settings path sorts first, so it is skipped: ${out}${err}`);
    cleanup(w.dir);
  });

  test('settings not tracked in HEAD: stale, naming the settings', () => {
    const w = mkWorld({ tracked: false });
    w.write('src/x.js', "module.exports = 'x2';\n");
    writeMarker(w);
    w.write(SETTINGS, OPT_IN_SHAPES.current, FUTURE);
    const { code, out, err } = spawnIn(w, SCRIPT);
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    assert.strictEqual(out, `review-covers: stale: ${SETTINGS}\n`, `no HEAD copy to diff against: ${out}${err}`);
    cleanup(w.dir);
  });
});

describe('review mark: the one review marker', () => {
  // Each printed line names its expected file, in order, in either spelling of the platform.
  const printsFiles = (out, files, what) => {
    const printed = out.split('\n').filter(Boolean);
    assert.strictEqual(printed.length, files.length, `${what}: one line per marker, got: ${out}`);
    files.forEach((file, i) => assert.ok(samePath(printed[i], file, process.platform), `${what}: line ${i + 1} is ${file}, got: ${printed[i]}`));
  };

  test('case 2.2: review mark full writes the one review marker, holding the time in milliseconds, and prints its one path', () => {
    const w = mkWorld();
    const before = Date.now();
    const { code, out, err } = spawnIn(w, MARKER_SCRIPT, w.repo, ['full']);
    const after = Date.now();
    assert.strictEqual(code, 0, `exit 0: ${err}`);
    const file = fullMarker(w);
    printsFiles(out, [file], 'review mark full');
    const text = fs.readFileSync(file, 'utf8');
    assert.match(text.trim(), /^\d+$/, `one whole number, got: ${JSON.stringify(text)}`);
    assert.ok(Number(text) >= before && Number(text) <= after, `a time within the run, ${before} to ${after}, got: ${text}`);
    assert.deepStrictEqual(fs.readdirSync(path.join(w.workflowHome, 'markers')), ['claude-review-marker'], 'the review marker\'s folder alone');
    cleanup(w.dir);
  });

  test('case 2.2: review mark with no marker writes the empty review marker keyed on the repo root and prints its path', () => {
    const w = mkWorld();
    const { code, out, err } = spawnIn(w, MARKER_SCRIPT);
    assert.strictEqual(code, 0, `exit 0: ${err}`);
    const file = fullMarker(w);
    printsFiles(out, [file], 'review mark');
    assert.strictEqual(fs.readFileSync(file, 'utf8'), '', 'no full-panel time');
    cleanup(w.dir);
  });

  test('case 2.2: review mark over a marker holding T keeps T and moves the file time forward', () => {
    const w = mkWorld();
    const T = PAST.getTime();
    const file = plantMarker(w, String(T), PAST);
    const { code, out, err } = spawnIn(w, MARKER_SCRIPT);
    assert.strictEqual(code, 0, `exit 0: ${err}`);
    printsFiles(out, [file], 'review mark');
    assert.strictEqual(fs.readFileSync(file, 'utf8').trim(), String(T), 'the full-panel time kept');
    assert.ok(fs.statSync(file).mtimeMs > T, 'the file time moved forward');
    cleanup(w.dir);
  });

  test('review mark sweeps the markers folder: a file 8 days old goes, of any kind, one 6 days old stays', () => {
    const w = mkWorld();
    const aged = (kind, name, days) => agedFile(path.join(w.workflowHome, 'markers', kind, name), days);
    const old = aged('claude-review-marker', 'old', 8);
    const oldOtherKind = aged('claude-suite-marker', 'old', 8);
    const young = aged('claude-review-marker', 'young', 6);
    assert.strictEqual(spawnIn(w, MARKER_SCRIPT).code, 0, 'review mark exits 0');
    assert.ok(!fs.existsSync(old), 'the 8-day-old sibling is swept');
    assert.ok(!fs.existsSync(oldOtherKind), 'and so is an 8-day-old file of another kind');
    assert.ok(fs.existsSync(young), 'the 6-day-old sibling is kept');
    cleanup(w.dir);
  });

  test('an unknown argument: the usage line on stderr, exit 1, no marker written', () => {
    const w = mkWorld();
    const { code, out, err } = spawnIn(w, MARKER_SCRIPT, w.repo, ['--nope']);
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    assert.strictEqual(out, '', 'nothing on stdout');
    assert.strictEqual(err, 'review-marker: unknown argument --nope (usage: workkit review mark [full])\n', 'the usage line');
    assert.ok(!fs.existsSync(path.join(w.workflowHome, 'markers', 'claude-review-marker')), 'no review marker');
    cleanup(w.dir);
  });

  test('outside a git repo: the no-repo line on stderr, exit 1', () => {
    const w = mkWorld();
    const { code, out, err } = spawnIn(w, MARKER_SCRIPT, w.tmp);
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    assert.strictEqual(out, '', 'nothing on stdout');
    assert.strictEqual(err, 'review-marker: not inside a git repository, so there is no repo to key the marker to.\n', 'the no-repo line');
    cleanup(w.dir);
  });
});

describe('review covers: a repo with no commit yet', () => {
  // A repo beside the world's with no commit, `a.js` staged and dated an hour back, the full-panel marker written.
  const unbornMarked = (w) => {
    const fresh = path.join(w.dir, 'fresh');
    fs.mkdirSync(fresh);
    const git = (...args) => assert.strictEqual(spawnSync('git', args, { cwd: fresh, env: w.env }).status, 0, `git ${args[0]}`);
    git('init', '-q', '-b', 'main');
    fs.writeFileSync(path.join(fresh, 'a.js'), 'a\n');
    fs.utimesSync(path.join(fresh, 'a.js'), PAST, PAST);
    git('add', 'a.js');
    writeMarker(w, fresh);
    return fresh;
  };

  test('a staged file older than the marker: covered', () => {
    const w = mkWorld();
    const fresh = unbornMarked(w);
    const { code, out, err } = spawnIn(w, SCRIPT, fresh);
    assert.strictEqual(code, 0, `exit 0, the staged file is the diff: ${out}${err}`);
    assert.strictEqual(out, 'review-covers: covered\n', `the covered line: ${out}${err}`);
    cleanup(w.dir);
  });

  test('a staged file written after the marker: stale, naming it', () => {
    const w = mkWorld();
    const fresh = unbornMarked(w);
    fs.writeFileSync(path.join(fresh, 'a.js'), 'a2\n');
    fs.utimesSync(path.join(fresh, 'a.js'), FUTURE, FUTURE);
    const { code, out, err } = spawnIn(w, SCRIPT, fresh);
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    assert.strictEqual(out, 'review-covers: stale: a.js\n', `the staged file is never dropped: ${out}${err}`);
    cleanup(w.dir);
  });
});

describe('review covers: usage', () => {
  test('outside a git repo: exit 2 with one review-covers: line', () => {
    const w = mkWorld();
    const { code, out, err } = spawnIn(w, SCRIPT, w.tmp);
    assert.strictEqual(code, 2, `exit 2: ${err}`);
    assert.strictEqual(out, '', 'nothing on stdout');
    assert.ok(err.split('\n').filter(Boolean).length === 1 && err.startsWith('review-covers: '), `one line: ${err}`);
    cleanup(w.dir);
  });
});
