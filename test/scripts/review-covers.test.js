// Tests for workflow/review/covers.js (`workkit review covers`): whether the changed files are all docs, else
// whether the disk still holds what the last full review saw, as the review marker recorded it, and
// workflow/review/mark.js (`workkit review mark [full]`), which writes it. Every case is a real throwaway git
// repo, each program started under this suite's own node with the case's own workflow home, so the machine's
// real marker is never touched.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const { describe, test, run } = require('../lib/harness');
const { samePath, skipWithoutModes } = require('../lib/platform');
const { mkRepo } = require('../lib/git-repo');
const { agedFile, daysAgo } = require('../lib/workflow-home');

const REVIEW = path.join(__dirname, '..', '..', 'workflow', 'review');
const SCRIPT = path.join(REVIEW, 'covers.js');
const MARKER_SCRIPT = path.join(REVIEW, 'mark.js');

const cleanup = (dir) => fs.rmSync(dir, { recursive: true, force: true });

// An hour before and an hour after the marker, since no time of a file or a folder may decide a case.
const PAST = new Date(Date.now() - 3600 * 1000);
const FUTURE = new Date(Date.now() + 3600 * 1000);

/**
 * A scratch world: a repo holding `src/x.js`, `src/y.js`, `src/gone.js`, `app/config/only.js`
 * alone in its folder, a `.gitignore` for logs and its settings, committed, with every file
 * dated an hour back; a home and a TMPDIR beside it.
 * Its `write` dates a file an hour back unless told otherwise.
 */
const mkWorld = () => {
  const files = { '.gitignore': '*.log\n', 'app/config/only.js': "module.exports = 'only';\n" };
  for (const name of ['x', 'y', 'gone']) files[`src/${name}.js`] = `module.exports = '${name}';\n`;
  const w = mkRepo('review-covers-', files, PAST);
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

/** A marker's text for a full review at <at> that saw <held>: each path to its entry. */
const markerText = (at, held) => `${JSON.stringify({ ms: at.getTime(), held })}\n`;

/** The entry of the file <rel> as it stands on disk, its blob id git's own. */
const entryOf = (w, rel) => `100644 ${w.git('hash-object', rel).trim()}`;

/** The folder <rel> of the world's repo last changed <at>. */
const dateFolder = (w, rel, at) => fs.utimesSync(path.join(w.repo, rel), at, at);

/** `workkit review covers` in the world's repo answers <line> with <code>. */
const coversSays = (w, line, code) => {
  const res = spawnIn(w, SCRIPT);
  assert.strictEqual(res.out, `review-covers: ${line}\n`, `the line: ${res.out}${res.err}`);
  assert.strictEqual(res.code, code, `exit ${code}: ${res.out}${res.err}`);
};

describe('review covers: the verdict', () => {
  test('a full mark over an edited, a staged, a deleted and an untracked path: covered', () => {
    const w = mkWorld();
    w.write('src/x.js', "module.exports = 'x2';\n");
    w.write('src/y.js', "module.exports = 'y2';\n");
    w.git('add', 'src/y.js');
    fs.rmSync(path.join(w.repo, 'src', 'gone.js'));
    w.write('src/new.js', "module.exports = 'new';\n");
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
    const { code, out, err } = spawnIn(w, SCRIPT);
    assert.strictEqual(code, 1, `exit 1: ${out}${err}`);
    assert.strictEqual(out, 'review-covers: stale: src/gone.js\n', `the stale line: ${out}${err}`);
    cleanup(w.dir);
  });

  test('case 1: a deleted file whose folder went with it, then an ignored file written in the folder above, its time later than the mark: covered', () => {
    const w = mkWorld();
    fs.rmSync(path.join(w.repo, 'app', 'config'), { recursive: true });
    writeMarker(w);
    w.write('app/build.log', 'built\n');
    dateFolder(w, 'app', FUTURE);
    coversSays(w, 'covered', 0);
    cleanup(w.dir);
  });

  test('case 2: a deleted file whose folder stands, that folder\'s time later than the mark: covered', () => {
    const w = mkWorld();
    fs.rmSync(path.join(w.repo, 'src', 'gone.js'));
    writeMarker(w);
    dateFolder(w, 'src', FUTURE);
    coversSays(w, 'covered', 0);
    cleanup(w.dir);
  });

  test('case 3: a tracked file deleted after the mark, its folder\'s time set back to before it: stale, naming the file', () => {
    const w = mkWorld();
    writeMarker(w);
    fs.rmSync(path.join(w.repo, 'src', 'gone.js'));
    dateFolder(w, 'src', PAST);
    coversSays(w, 'stale: src/gone.js', 1);
    cleanup(w.dir);
  });

  test('case 4: a new file the review saw, deleted after the mark: stale, naming it', () => {
    const w = mkWorld();
    w.write('src/x.js', "module.exports = 'x2';\n");
    w.write('src/new.js', "module.exports = 'new';\n");
    writeMarker(w);
    fs.rmSync(path.join(w.repo, 'src', 'new.js'));
    coversSays(w, 'stale: src/new.js', 1);
    cleanup(w.dir);
  });

  test('case 5: a file older than the mark moved over a tracked one after it: stale, naming that one', () => {
    const w = mkWorld();
    writeMarker(w);
    const older = path.join(w.dir, 'older.js');
    fs.writeFileSync(older, "module.exports = 'older';\n");
    fs.utimesSync(older, PAST, PAST);
    fs.renameSync(older, path.join(w.repo, 'src', 'x.js'));
    coversSays(w, 'stale: src/x.js', 1);
    cleanup(w.dir);
  });

  test('case 6: a reviewed file written again with the same bytes at a later time: covered', () => {
    const w = mkWorld();
    w.write('src/x.js', "module.exports = 'x2';\n");
    writeMarker(w);
    w.write('src/x.js', "module.exports = 'x2';\n", FUTURE);
    coversSays(w, 'covered', 0);
    cleanup(w.dir);
  });

  test('case 7: a reviewed edit and a reviewed deletion, the edit alone committed, the folder above the deletion changed since: covered', () => {
    const w = mkWorld();
    w.write('src/x.js', "module.exports = 'x2';\n");
    fs.rmSync(path.join(w.repo, 'app', 'config'), { recursive: true });
    writeMarker(w);
    w.git('commit', '-q', '-m', 'part', 'src/x.js');
    dateFolder(w, 'app', FUTURE);
    coversSays(w, 'covered', 0);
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

  test('case 9: a marker holding a bare time, no text or broken JSON: stale, no full-panel marker', () => {
    const w = mkWorld();
    w.write('src/x.js', "module.exports = 'x2';\n");
    for (const text of [String(Date.now()), '', '{"ms":1733150000000,"held":{"src/x.js":']) {
      plantMarker(w, text);
      coversSays(w, 'stale: no full-panel marker', 1);
    }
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

  test('case 10: a marker of today holding the present change, its full review 8 days old: stale, no full-panel marker; 6 days old: covered', () => {
    const w = mkWorld();
    w.write('src/x.js', "module.exports = 'x2';\n");
    const held = { 'src/x.js': entryOf(w, 'src/x.js') };
    for (const [days, line, code] of [[8, 'stale: no full-panel marker', 1], [6, 'covered', 0]]) {
      plantMarker(w, markerText(daysAgo(days), held));
      coversSays(w, line, code);
    }
    cleanup(w.dir);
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

describe('review mark: the one review marker', () => {
  // Each printed line names its expected file, in order, in either spelling of the platform.
  const printsFiles = (out, files, what) => {
    const printed = out.split('\n').filter(Boolean);
    assert.strictEqual(printed.length, files.length, `${what}: one line per marker, got: ${out}`);
    files.forEach((file, i) => assert.ok(samePath(printed[i], file, process.platform), `${what}: line ${i + 1} is ${file}, got: ${printed[i]}`));
  };

  test('case 8: review mark full writes the one review marker and prints its one path: one line holding the time and each changed path alone, with its mode and blob, a deleted one with none; a plain mark after it keeps the text', () => {
    const w = mkWorld();
    w.write('src/x.js', "module.exports = 'x2';\n");
    w.write('src/new.js', "module.exports = 'new';\n");
    fs.rmSync(path.join(w.repo, 'src', 'gone.js'));
    const before = Date.now();
    const { code, out, err } = spawnIn(w, MARKER_SCRIPT, w.repo, ['full']);
    const after = Date.now();
    assert.strictEqual(code, 0, `exit 0: ${err}`);
    const file = fullMarker(w);
    printsFiles(out, [file], 'review mark full');
    assert.deepStrictEqual(fs.readdirSync(path.join(w.workflowHome, 'markers')), ['claude-review-marker'], 'the review marker\'s folder alone');
    const text = fs.readFileSync(file, 'utf8');
    assert.strictEqual(text.trimEnd().split('\n').length, 1, `one line, got: ${text}`);
    const { ms, held } = JSON.parse(text);
    assert.ok(ms >= before && ms <= after, `a time within the run, ${before} to ${after}, got: ${text}`);
    assert.deepStrictEqual(held, {
      'src/x.js': entryOf(w, 'src/x.js'), 'src/new.js': entryOf(w, 'src/new.js'), 'src/gone.js': '',
    }, 'the three changed paths, each as git would commit it');
    lightMark(w);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), text, 'the plain mark kept the text byte for byte');
    cleanup(w.dir);
  });

  test('case 11: a folder in the repo holding a git repo with no commit: mark full writes no marker and exits 1 with its line, a plain mark still writes one; covers over a full marker exits 2 with its line', () => {
    const w = mkWorld();
    w.write('src/x.js', "module.exports = 'x2';\n");
    w.write('inner/a.js', 'a\n');
    w.git('init', '-q', 'inner');
    assert.deepStrictEqual(spawnIn(w, MARKER_SCRIPT, w.repo, ['full']), {
      code: 1, out: '', err: 'review-marker: could not list the working diff, so no full review was recorded; workkit review mark records the review alone\n',
    }, 'mark full');
    assert.strictEqual(fs.existsSync(fullMarker(w)), false, 'and it wrote no marker');
    lightMark(w);
    assert.strictEqual(fs.readFileSync(fullMarker(w), 'utf8'), '', 'the plain mark wrote one');
    plantMarker(w, markerText(new Date(), { 'src/x.js': entryOf(w, 'src/x.js') }));
    assert.deepStrictEqual(spawnIn(w, SCRIPT), { code: 2, out: '', err: 'review-covers: could not list the working diff.\n' }, 'covers');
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

  test('case 19: a review marker that is there and cannot be read: review mark leaves it as it is, the full review it holds kept', {
    skip: skipWithoutModes('a mode-000 file is still readable'),
  }, () => {
    const w = mkWorld();
    const text = markerText(PAST, { 'src/x.js': entryOf(w, 'src/x.js') });
    const file = plantMarker(w, text);
    fs.chmodSync(file, 0o000);
    const { out, err } = spawnIn(w, MARKER_SCRIPT);
    fs.chmodSync(file, 0o600);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), text, `the text byte for byte, got: ${out}${err}`);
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

describe('review covers: a diff of nothing but docs', () => {
  // The world with a `.gitattributes` marking `_posts/` documentation, committed; no review marker.
  const marked = () => {
    const w = mkWorld();
    w.write('.gitattributes', '_posts/** linguist-documentation\n');
    w.git('add', '.gitattributes');
    w.git('commit', '-qm', 'chore: mark the posts');
    return w;
  };
  const post = (w) => {
    w.write('_posts/a.md', '# a\n');
    w.write('_posts/a.png', 'png\n');
  };

  test('case 17: a post and its marked picture, with no review marker and with one that never saw them: docs only', () => {
    const w = marked();
    post(w);
    coversSays(w, 'docs only', 0);
    plantMarker(w, markerText(new Date(), {}));
    coversSays(w, 'docs only', 0);
    cleanup(w.dir);
  });

  test('case 18: a changed code file beside the post: stale, and covered once a full review saw them both', () => {
    const w = marked();
    post(w);
    w.write('src/x.js', "module.exports = 'x2';\n");
    coversSays(w, 'stale: no full-panel marker', 1);
    writeMarker(w);
    coversSays(w, 'covered', 0);
    cleanup(w.dir);
  });

  test('case 19: code moved into the marked folder, or a mark this diff adds: stale', () => {
    const w = marked();
    fs.mkdirSync(path.join(w.repo, '_posts'));
    fs.renameSync(path.join(w.repo, 'src', 'x.js'), path.join(w.repo, '_posts', 'x.js'));
    coversSays(w, 'stale: no full-panel marker', 1);
    cleanup(w.dir);

    const fresh = mkWorld();
    fresh.write('.gitattributes', '_posts/** linguist-documentation\n');
    post(fresh);
    coversSays(fresh, 'stale: no full-panel marker', 1);
    cleanup(fresh.dir);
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
