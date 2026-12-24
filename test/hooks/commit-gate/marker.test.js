// Tests for safety:commit-gate's logic, preCommitVerdict(facts) in
// hooks/mods/commit-gate.js: the review marker a code commit needs, and the files git marks as docs, which need none.
// The shared prologue (the repo in memory, the facts, the texts) is ./helpers.js.

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const { describe, test, run } = require('../../lib/harness');
const {
  BASH, NO_RC, NODE_DIR, gitPath, joinPath,
} = require('../../lib/platform');
const { mods } = require('../../lib/mods-inputs');
const { mkRepo: mkGitRepo } = require('../../lib/git-repo');
const { gateOn } = require('../../lib/real-gate');
const { workkitBin } = require('../../lib/workkit-bin');
const {
  KIT, PREFIX, T, NOTICE, mkRepo, mkReleaseRepo, stage, write, commit, touchMarker, staleMarker, judge, blocks, passes, recordBlocks,
} = require('./helpers');
const { daysAgo } = require('../../lib/workflow-home');

// Every file under <dir>, at any depth; none when it is not there.
const filesUnder = (dir) => (fs.existsSync(dir)
  ? fs.readdirSync(dir, { recursive: true }).map((rel) => path.join(dir, rel)).filter((p) => fs.statSync(p).isFile())
  : []);

// A skill's own `workkit` line, the one whose command (its text before a `#`)
// is <words>: the skill, the verb, the program and the module's marker path
// cannot drift apart.
const skillLine = (skill, words) => {
  const text = fs.readFileSync(path.join(KIT, 'skills', skill, 'SKILL.md'), 'utf8');
  const line = text.split('\n').find((l) => l.split('#')[0].trim() === words);
  assert.ok(line, `the ${skill} skill carries the line ${words}`);
  return line;
};

// The world's HEAD committed again at <when>.
const redateHead = (world, when) => {
  const amend = spawnSync('git', ['commit', '--amend', '--no-edit', '-q'], {
    cwd: world.repo, env: { ...world.env, GIT_COMMITTER_DATE: when.toISOString() }, encoding: 'utf8',
  });
  assert.strictEqual(amend.status, 0, `HEAD is redated: ${amend.stderr}`);
};

// <line> run for real in <cwd>, the kit's `workkit` first on PATH, then this
// suite's node.
const runLine = (world, line, cwd = world.repo) => run(BASH, [...NO_RC, '-c', line], {
  cwd, env: { ...world.env, PATH: joinPath(workkitBin(), NODE_DIR, world.env.PATH) },
});

describe('commit-gate: scope', () => {
  test('commit with nothing staged: exit 0 (git will fail it anyway)', async () => {
    passes(await judge(mkRepo(), 'chore: x'), '', 'empty commits pass through');
  });
});

describe('commit-gate: review marker', () => {
  test('staged code, no review marker: exit 2 naming workkit:review', async () => {
    const r = mkRepo();
    stage(r, 'app.js', 'const x = 1;\n');
    blocks(await judge(r, 'feat: thing'), T.noReview, 'unreviewed code commit must block');
  });

  test('staged code + fresh marker: exit 0', async () => {
    const r = mkRepo();
    stage(r, 'app.js', 'const x = 1;\n');
    touchMarker(r);
    passes(await judge(r, 'feat: thing'), '', 'reviewed commit passes');
  });

  test('the review skill\'s own line writes the marker this gate checks: at the path markers.js names', async () => {
    const world = mkGitRepo('cg-skill-', { 'app.js': 'const x = 1;\n' });
    // As the live sides build it: the root in git's spelling, under the folder
    // the module reads for the WORKKIT_USER_DIR the script is handed.
    const { TMP, TEMP, LOCALAPPDATA } = process.env;
    const home = mods('markers').shellDirOf(world.env.WORKKIT_USER_DIR, { TMP, TEMP, LOCALAPPDATA }, process.platform);
    const marker = await mods('markers').reviewMarkerPath(gitPath(world.repo), home);
    const r = mkRepo();
    stage(r, 'app.js', 'const x = 2;\n');
    r.headTime = Number(world.git('log', '-1', '--format=%ct').trim());
    blocks(await judge(r, 'feat: thing'), T.noReview, 'blocked before the skill runs');
    const res = runLine(world, skillLine('review', 'workkit review mark'));
    assert.strictEqual(res.status, 0, `the marker verb runs, got: ${res.stderr}`);
    assert.ok(fs.existsSync(marker), `and writes exactly the file the module names: ${marker}`);
    r.marker = { mtimeMs: fs.statSync(marker).mtimeMs };
    passes(await judge(r, 'feat: thing'), '', 'so the commit passes');
  });

  test('docs-only staged, no marker: exit 0 (review not required)', async () => {
    const r = mkRepo();
    stage(r, 'README.md', '# docs\n');
    passes(await judge(r, 'docs: readme'), '', 'docs-only commits skip the review requirement');
  });

  test('marker OLDER than the last commit: exit 2 (stale review)', async () => {
    const r = mkRepo();
    staleMarker(r);
    stage(r, 'app.js', 'const x = 1;\n');
    blocks(await judge(r, 'feat: thing'), T.stale, 'a marker from before the last commit must not count');
  });
});

describe('commit-gate: the files git marks linguist-documentation are docs', () => {
  const POSTS = '_posts/** linguist-documentation\n';

  /** A repo with a root test script, `attributes` as .gitattributes and src/a.js committed, then `files` staged; no review and no record. */
  const staging = (attributes, files) => {
    const r = mkReleaseRepo();
    stage(r, '.gitattributes', attributes);
    stage(r, 'src/a.js', 'const a = 1;\n');
    commit(r);
    for (const [file, text] of Object.entries(files)) stage(r, file, text);
    return r;
  };
  const POST = { '_posts/a.md': '# A post\n', '_posts/a.png': 'a picture\n' };

  test('a post and its marked picture, no review marker and no suite record: passes', async () => {
    passes(await judge(staging(POSTS, POST), 'docs: a post'), NOTICE.noCode, 'content needs no review and no run');
  });

  test('the same commit with an unmarked code file changed too: refused for the review, then with a fresh review for the record', async () => {
    const r = staging(POSTS, { ...POST, 'src/a.js': 'const a = 2;\n' });
    blocks(await judge(r, 'feat: a post'), T.noReview, 'the code file needs its review');
    touchMarker(r);
    recordBlocks(await judge(r, 'feat: a post'));
  });

  test('the mark only in an unstaged edit of .gitattributes: the picture is refused for the review', async () => {
    const r = staging('vendor/** linguist-vendored\n', { '_posts/a.png': POST['_posts/a.png'] });
    write(r, '.gitattributes', POSTS);
    blocks(await judge(r, 'docs: a picture'), T.noReview, 'the commit\'s own attributes mark nothing');
  });

  test('a new mark staged together with the picture, on every file and so on its own .gitattributes: refused for the review', async () => {
    const r = staging('vendor/** linguist-vendored\n', { '.gitattributes': '* linguist-documentation\n', '_posts/a.png': POST['_posts/a.png'] });
    blocks(await judge(r, 'docs: a picture'), T.noReview, 'a mark never lets itself in');
  });

  test('*.md marked -linguist-documentation: a .md alone is refused for the review', async () => {
    blocks(await judge(staging('*.md -linguist-documentation\n', { 'README.md': '# docs\n' }), 'docs: readme'), T.noReview, 'the mark\'s off makes it code');
  });
});

describe('commit-gate: the review marker under the workflow home', () => {
  test('case 2.7: the full marker read 5 days later, past another marker write: review covers and the gate both still see it', async () => {
    const world = mkGitRepo('cg-aged-', { 'app.js': 'const x = 1;\n' }, daysAgo(7));
    // HEAD and the edit predate the review, so only the marker's age is in play.
    redateHead(world, daysAgo(6));
    world.write('app.js', 'const x = 2;\n', daysAgo(6));
    world.git('add', 'app.js');
    const wrote = runLine(world, skillLine('review', 'workkit review mark full'));
    assert.strictEqual(wrote.status, 0, `workkit review mark full runs, got: ${wrote.stderr}`);
    const aged = filesUnder(path.join(world.workflowHome, 'markers'));
    assert.strictEqual(aged.length, 1, `the one review marker is under the workflow home, got: ${aged}`);
    // Aged whole: the full review's time it holds and its file time, both 5 days back.
    const fiveDays = daysAgo(5);
    fs.writeFileSync(aged[0], JSON.stringify({ ...JSON.parse(fs.readFileSync(aged[0], 'utf8')), ms: fiveDays.getTime() }));
    fs.utimesSync(aged[0], fiveDays, fiveDays);
    const later = runLine(world, skillLine('triage', 'workkit triage mark'), world.dir);
    assert.strictEqual(later.status, 0, `a later marker write runs its sweep, got: ${later.stderr}`);
    const covers = run(process.execPath, [path.join(KIT, 'workflow', 'workkit.js'), 'review', 'covers'], {
      cwd: world.repo, env: { ...world.env, PATH: joinPath(workkitBin(), NODE_DIR, world.env.PATH) },
    });
    assert.strictEqual(covers.stdout, 'review-covers: covered\n', `workkit review covers still sees the full marker, got: ${covers.stdout}${covers.stderr}`);
    const gate = await gateOn(world.repo, world.env);
    assert.strictEqual(gate.deny, null, 'and the gate still sees the review marker');
    fs.rmSync(world.dir, { recursive: true, force: true });
  });

  test('case 2.6: a light review after a full one, the marker\'s file time newer than HEAD and its full-panel time older: the code commit passes', async () => {
    const world = mkGitRepo('cg-light-', { 'app.js': 'const x = 1;\n' }, daysAgo(3));
    redateHead(world, daysAgo(2));
    world.write('app.js', 'const x = 2;\n', daysAgo(2));
    world.git('add', 'app.js');
    const { TMP, TEMP, LOCALAPPDATA } = process.env;
    const home = mods('markers').shellDirOf(world.env.WORKKIT_USER_DIR, { TMP, TEMP, LOCALAPPDATA }, process.platform);
    const marker = await mods('markers').reviewMarkerPath(gitPath(world.repo), home);
    fs.mkdirSync(path.dirname(marker), { recursive: true });
    fs.writeFileSync(marker, JSON.stringify({ ms: daysAgo(3).getTime(), held: {} }));
    const gate = await gateOn(world.repo, world.env);
    assert.strictEqual(gate.deny, null, 'the gate reads the file time, never the full-panel time');
    fs.rmSync(world.dir, { recursive: true, force: true });
  });

  test('an old temp-folder marker and an empty workflow home: the gate reads only the home, and blocks', async () => {
    const world = mkGitRepo('cg-old-', { 'app.js': 'const x = 1;\n' });
    world.write('app.js', 'const x = 2;\n');
    world.git('add', 'app.js');
    const root = world.git('rev-parse', '--show-toplevel').trim();
    const old = path.join(world.tmp, 'claude-review-marker', crypto.createHash('sha1').update(root).digest('hex'));
    fs.mkdirSync(path.dirname(old), { recursive: true });
    fs.writeFileSync(old, '');
    const gate = await gateOn(world.repo, world.env);
    assert.strictEqual((gate.deny || '').replace(/\n$/, ''), `${PREFIX}${T.noReview}`, 'the temp-folder marker opens nothing');
    fs.rmSync(world.dir, { recursive: true, force: true });
  });
});
