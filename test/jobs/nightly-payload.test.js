// Tests for jobs/claude-nightly/nightly-payload.js: the day's record, as the
// summaries step hands it to Claude. Transcript mtimes are set by the suite, so
// "the last 24 hours" is a fact of the fixture; the commit walk uses one real
// opted-in repo plus a canned exec. Nothing here reaches the network or Claude.

const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const { describe, test, mkTmp, SPAWN_TIMEOUT } = require('../lib/harness');
const {
  IS_WINDOWS, NODE_DIR, gitPath, homeEnv, shellPath, skipWithoutModes,
} = require('../lib/platform');
const { savedEnv } = require('../lib/under-env');

const SCRIPT = path.join(__dirname, '..', '..', 'jobs', 'claude-nightly', 'nightly-payload.js');
const {
  composeNightly, composeRollup, transcriptIndex, commitsToday,
  renderRollup, rollupInstruction, INSTRUCTION,
} = require(SCRIPT);

const NOW = Date.parse('2026-07-28T03:00:00.000Z');
const HOUR = 60 * 60 * 1000;

const cleanup = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} };

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/**
 * A projects tree holding the named transcripts. `agoHours` is how long before
 * now the file was last written; `bytes` how big it is.
 */
const mkProjects = (files) => {
  const root = mkTmp('nightly-payload-');
  for (const file of files) {
    const dir = path.join(root, file.project);
    fs.mkdirSync(dir, { recursive: true });
    const full = path.join(dir, file.name);
    fs.writeFileSync(full, 'x'.repeat(file.bytes === undefined ? 10 : file.bytes));
    const when = new Date(NOW - file.agoHours * HOUR);
    fs.utimesSync(full, when, when);
  }
  return root;
};

const indexIn = (projectsRoot) => transcriptIndex({ projectsRoot, now: NOW });

/**
 * A fixture roster with one opted-in repo carrying two commits: the repo, and
 * the scratch ~/.workkit that registers it: the index the tower and the jobs
 * both read, so nothing here walks a disk.
 */
const mkRepos = () => {
  const root = mkTmp('nightly-payload-');
  const repo = path.join(root, 'repos', 'Owner', 'fixture');
  fs.mkdirSync(repo, { recursive: true });
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'config', 'user.email', 'test@example.com');
  git(repo, 'config', 'user.name', 'Test');
  git(repo, 'remote', 'add', 'origin', 'git@github.com:ITW-Creative-Works/fixture.git');
  fs.mkdirSync(path.join(repo, '.workkit'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.workkit', 'settings.json'), JSON.stringify({ enabled: true }));
  fs.writeFileSync(path.join(repo, 'a.txt'), 'one\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'feat: the first thing');
  fs.writeFileSync(path.join(repo, 'b.txt'), 'two\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'fix: the second thing');
  const home = path.join(root, 'home');
  fs.mkdirSync(path.join(home, '.workkit'), { recursive: true });
  fs.writeFileSync(
    path.join(home, '.workkit', '.repos.json'),
    JSON.stringify({ repos: { [gitPath(repo)]: 'enabled' } }, null, 2),
  );
  return { root, repo, home };
};

const passThrough = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

const commitsIn = (world, exec) => commitsToday({
  workflowHome: path.join(world.home, '.workkit'),
  home: world.home,
  exec: exec || passThrough,
});

describe('jobs/nightly-payload: the transcript index', () => {
  test('only the transcripts that moved inside the window are listed', () => {
    const root = mkProjects([
      { project: 'repo-a', name: 'fresh.jsonl', agoHours: 2 },
      { project: 'repo-b', name: 'yesterday.jsonl', agoHours: 30 },
    ]);
    const index = indexIn(root);
    assert.strictEqual(index.length, 1, 'the day-old transcript is out of the window');
    // The index carries the path the way the platform joins one, so the tail
    // this compares against is joined the same way.
    assert.ok(index[0].path.endsWith(path.join('repo-a', 'fresh.jsonl')), `the fresh one is in: ${index[0].path}`);
    cleanup(root);
  });

  test('newest first, with the size and mtime the sampler needs', () => {
    const root = mkProjects([
      { project: 'repo-a', name: 'older.jsonl', agoHours: 20, bytes: 40 },
      { project: 'repo-b', name: 'newest.jsonl', agoHours: 1, bytes: 400 },
      { project: 'repo-b', name: 'middle.jsonl', agoHours: 6, bytes: 4000 },
    ]);
    const index = indexIn(root);
    assert.deepStrictEqual(index.map((t) => path.basename(t.path)), ['newest.jsonl', 'middle.jsonl', 'older.jsonl'], 'ordered by mtime');
    assert.strictEqual(index[0].bytes, 400, 'the size rides along: a 10 MB file is skipped by size alone');
    assert.strictEqual(index[0].modifiedAt, new Date(NOW - HOUR).toISOString(), 'and the mtime as ISO');
    cleanup(root);
  });

  test('only .jsonl files, and only inside a project directory', () => {
    const root = mkProjects([{ project: 'repo-a', name: 'session.jsonl', agoHours: 1 }]);
    fs.writeFileSync(path.join(root, 'repo-a', 'notes.md'), 'not a transcript');
    fs.writeFileSync(path.join(root, 'loose.jsonl'), 'not in a project');
    const index = indexIn(root);
    assert.strictEqual(index.length, 1, `one transcript: ${index.map((t) => t.path).join(', ')}`);
    cleanup(root);
  });

  test('a missing projects root is an empty index, not a crash', () => {
    assert.strictEqual(indexIn('/nonexistent/projects').length, 0, 'a machine with no transcripts still gets a payload');
  });

  test('a project folder that cannot be read throws its EACCES, never an index that leaves it out', { skip: skipWithoutModes('a mode-0 folder still reads') }, () => {
    const root = mkProjects([{ project: 'repo-a', name: 'fresh.jsonl', agoHours: 2 }]);
    const project = path.join(root, 'repo-a');
    fs.chmodSync(project, 0o000);
    try {
      assert.throws(() => indexIn(root), { code: 'EACCES' }, 'the read error reaches the step');
    } finally {
      fs.chmodSync(project, 0o700);
      cleanup(root);
    }
  });

  test('WORKKIT_CLAUDE_PROJECTS overrides the root', () => {
    const root = mkProjects([{ project: 'repo-a', name: 'session.jsonl', agoHours: 1 }]);
    const restore = savedEnv(['WORKKIT_CLAUDE_PROJECTS']);
    process.env.WORKKIT_CLAUDE_PROJECTS = root;
    try {
      assert.strictEqual(transcriptIndex({ home: '/nonexistent', now: NOW }).length, 1, 'the env seam points the walk at the fixture');
    } finally {
      restore();
    }
    cleanup(root);
  });
});

describe('jobs/nightly-payload: the day’s commits', () => {
  test('a real repo’s commits arrive with their shas and subjects', () => {
    const world = mkRepos();
    const out = commitsIn(world);
    assert.strictEqual(out.length, 1, `the one opted-in repo: ${JSON.stringify(out)}`);
    assert.strictEqual(out[0].repo, 'fixture', 'named');
    assert.strictEqual(out[0].slug, 'ITW-Creative-Works/fixture', 'and slugged');
    assert.strictEqual(out[0].commits.length, 2, 'both of today’s commits');
    assert.strictEqual(out[0].commits[0].subject, 'fix: the second thing', 'newest first, as git logs it');
    assert.match(out[0].commits[0].sha, /^[0-9a-f]{7,}$/, `with a sha: ${out[0].commits[0].sha}`);
    cleanup(world.root);
  });

  test('a repo with nothing today is left out entirely', () => {
    const world = mkRepos();
    const out = commitsIn(world, (cmd, args) => {
      if (args.includes('log')) return '';
      return passThrough(cmd, args);
    });
    assert.strictEqual(out.length, 0, 'a quiet repo is not a line in the payload');
    cleanup(world.root);
  });

  test('a git log that fails is reported, not dropped', () => {
    const world = mkRepos();
    const out = commitsIn(world, (cmd, args) => {
      if (args.includes('log')) throw new Error('not a git repository');
      return passThrough(cmd, args);
    });
    assert.strictEqual(out.length, 1, 'the repo still appears');
    assert.match(out[0].error, /git log failed: not a git repository/, `carrying why: ${out[0].error}`);
    cleanup(world.root);
  });

  test('the window asked of git is the same 24 hours', () => {
    const world = mkRepos();
    let since = null;
    commitsIn(world, (cmd, args) => {
      if (args.includes('log')) {
        since = args.find((a) => a.startsWith('--since='));
        return '';
      }
      return passThrough(cmd, args);
    });
    assert.strictEqual(since, '--since=24 hours ago', 'one window for both halves of the payload');
    cleanup(world.root);
  });
});

describe('jobs/nightly-payload: composition', () => {
  test('a day with sessions and commits is not quiet', () => {
    const world = mkRepos();
    const projects = mkProjects([{ project: 'repo-a', name: 'session.jsonl', agoHours: 1 }]);
    const out = composeNightly({
      projectsRoot: projects,
      workflowHome: path.join(world.home, '.workkit'),
      home: world.home,
      exec: passThrough,
      now: NOW,
    });
    assert.strictEqual(out.quiet, false, 'there is a day to reflect on');
    assert.strictEqual(out.transcripts.length, 1, 'the index rode along');
    assert.strictEqual(out.commits.length, 1, 'and the commits');
    assert.strictEqual(out.window.since, new Date(NOW - 24 * HOUR).toISOString(), 'the window is stated in the payload');
    assert.strictEqual(out.generatedAt, new Date(NOW).toISOString(), 'stamped from the injected clock');
    cleanup(world.root);
    cleanup(projects);
  });

  test('no sessions and no commits is a quiet day', () => {
    const out = composeNightly({
      projectsRoot: '/nonexistent/projects',
      workflowHome: '/nonexistent/.workkit',
      exec: () => { throw new Error('never called'); },
      now: NOW,
    });
    assert.strictEqual(out.quiet, true, 'the runner short-circuits on this');
    assert.strictEqual(out.transcripts.length, 0, 'nothing to read');
    assert.strictEqual(out.commits.length, 0, 'and nothing landed');
  });
});

describe('jobs/nightly-payload: the instruction', () => {
  test('it names the four sections, in order', () => {
    const sections = ['## Went well', '## Went poorly', '## Improvements', '## Facts learned'];
    let cursor = -1;
    for (const section of sections) {
      const at = INSTRUCTION.indexOf(section);
      assert.ok(at > cursor, `${section} is named, after the one before it`);
      cursor = at;
    }
    assert.match(INSTRUCTION, /EXACTLY these four\s+sections/, 'and they are the only four');
  });
});

describe('jobs/nightly-payload: what is printed', () => {
  test('run as a script it prints a payload and exits 0', () => {
    // An empty HOME: the live machine's repos and transcripts are none of this
    // suite's business.
    const home = mkTmp('nightly-payload-');
    const res = spawnSync(process.execPath, [SCRIPT], {
      encoding: 'utf8',
      timeout: SPAWN_TIMEOUT,
      env: homeEnv(home, { ...process.env, WORKKIT_CLAUDE_PROJECTS: path.join(home, 'projects') }),
    });
    cleanup(home);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    assert.ok(res.stdout.startsWith(INSTRUCTION), 'stdout leads with the instruction');
    const parsed = JSON.parse(res.stdout.slice(INSTRUCTION.length));
    assert.ok(Array.isArray(parsed.transcripts), 'and carries the index');
    assert.ok(Array.isArray(parsed.commits), 'and the commits');
  });

  // The index reads HOME before any transcript or repo. PATH is node's folder
  // alone: Git's usr/bin, where cygpath lives, is left off.
  test('a HOME in the shell\'s spelling with no cygpath on PATH: the one line naming HOME and the fix, exit 1, no stack', {
    skip: !IS_WINDOWS && 'off Windows a home is never handed to cygpath',
  }, () => {
    const dir = mkTmp('nightly-payload-');
    const home = shellPath(dir);
    const res = spawnSync(process.execPath, [SCRIPT], {
      encoding: 'utf8',
      timeout: SPAWN_TIMEOUT,
      env: homeEnv(dir, { ...process.env, PATH: NODE_DIR, WORKKIT_CLAUDE_PROJECTS: path.join(dir, 'projects') }),
    });
    cleanup(dir);
    assert.strictEqual(res.status, 1, `exit 1, got: ${res.stdout}${res.stderr}`);
    assert.strictEqual(res.stdout, '', 'nothing on stdout');
    assert.strictEqual(res.stderr, `workkit: cannot read HOME (${home}): cygpath could not convert it (ENOENT); start the command from Git Bash, or set HOME to a drive path (C:/Users/name)\n`, 'the one line');
    assert.doesNotMatch(res.stderr, /^ {4}at /m, `no stack line, got: ${res.stderr}`);
  });
});

describe('jobs/nightly-payload: the rollups', () => {
  test('a rollup is composed from the summaries already published', () => {
    // A week's material is the daily summaries, read back from the Discussions
    // API, never the transcripts again, which the days already read.
    const prior = [
      { title: 'daily: 2026-07-27', createdAt: '2026-07-27T09:00:00Z', body: '## Went well\nShipped.' },
      { title: 'daily: 2026-07-26', createdAt: '2026-07-26T09:00:00Z', body: '## Went well\nSpecced.' },
    ];
    const payload = composeRollup(prior, { cadence: 'weekly', generatedAt: '2026-07-28T09:00:00Z' });
    assert.strictEqual(payload.cadence, 'weekly', 'it knows which period it is');
    assert.strictEqual(payload.quiet, false, 'and that there was something to roll up');
    assert.strictEqual(payload.summaries.length, 2, 'carrying every summary it was given');

    const text = renderRollup(payload);
    assert.ok(text.startsWith(rollupInstruction('weekly')), 'the instruction is first');
    assert.match(text, /WEEKLY SUMMARY/, 'and names the cadence it is asking for');
    assert.strictEqual(JSON.parse(text.slice(rollupInstruction('weekly').length)).summaries.length, 2, 'the payload round-trips');
  });

  test('a period with nothing published is quiet, not invented', () => {
    assert.strictEqual(composeRollup([], { cadence: 'monthly' }).quiet, true, 'an empty period says so');
    assert.strictEqual(composeRollup(null, { cadence: 'monthly' }).summaries.length, 0, 'and unreadable input is empty, never a guess');
  });

  test('run as a script, --cadence reads the prior summaries from stdin', () => {
    const home = mkTmp('nightly-payload-');
    const res = spawnSync(process.execPath, [SCRIPT, '--cadence', 'weekly'], {
      encoding: 'utf8',
      timeout: SPAWN_TIMEOUT,
      input: JSON.stringify([{ title: 'daily: 2026-07-27', createdAt: '2026-07-27T09:00:00Z', body: 'a day' }]),
      env: homeEnv(home, { ...process.env }),
    });
    cleanup(home);
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    assert.ok(res.stdout.startsWith(rollupInstruction('weekly')), 'stdout leads with the rollup instruction');
    const parsed = JSON.parse(res.stdout.slice(rollupInstruction('weekly').length));
    assert.strictEqual(parsed.summaries[0].body, 'a day', 'and carries what stdin handed it');
  });

  test('an unknown cadence is refused rather than guessed', () => {
    const res = spawnSync(process.execPath, [SCRIPT, '--cadence', 'hourly'], { encoding: 'utf8', input: '[]', timeout: SPAWN_TIMEOUT });
    assert.strictEqual(res.status, 1, 'exit 1');
    assert.match(res.stderr, /unknown cadence hourly/, `it names what it did not understand, got: ${res.stderr}`);
  });
});
