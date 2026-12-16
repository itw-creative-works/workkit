// Tests for .github/scripts/ci-release.js, the reusable release.yml's scan: run
// for real at the root of a scratch repo, the push payload (`before`, `after`,
// the default branch) handed over through GITHUB_EVENT_PATH as Actions does, with a fake gh on PATH
// recording every argv and keeping the notes file each create is given.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, SPAWN_TIMEOUT,
} = require('../lib/harness');
const {
  NODE_DIR, SYSTEM_PATH, joinPath, skipWithoutModes, spawnSync,
} = require('../lib/platform');
const { fmtCalls, isCall } = require('../lib/argv-log');
const { mkRepo, commitGh } = require('../lib/git-repo');

const SCRIPT = path.join(__dirname, '..', '..', '.github', 'scripts', 'ci-release.js');

const CHANGELOG = [
  '# Changelog', '',
  '## [Unreleased]', '',
  '## [1.2.2] - 2026-10-01', '',
  '### Fixed', '',
  '- [#6](https://github.com/o/r/issues/6) - An older thing.', '',
].join('\n');

// The [1.2.3] section's body a release commit adds, and so the notes it gets.
const NOTES = [
  '### Added',
  '',
  '- [#7](https://github.com/o/r/issues/7) - A thing that shipped.',
  '',
  '### Fixed',
  '',
  '- [#8](https://github.com/o/r/issues/8) - A thing that broke.',
].join('\n');

const PAGES = 'name: pages\non:\n  release:\n    types: [published]\n  workflow_dispatch:\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo pages\n';
const NOTIFY = 'name: notify\non:\n  release:\n    types: [published]\njobs:\n  send:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo notify\n';
// A release workflow whose dispatch requires the tag to build, as a vsix release does.
const VSIX = 'name: vsix\non:\n  release:\n    types: [published]\n  workflow_dispatch:\n    inputs:\n      tag:\n        required: true\njobs:\n  vsix:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo vsix\n';
// VSIX as a CRLF file with quoted keys, and a blank line and a comment line inside its dispatch.
const VSIX_CRLF = "name: vsix\r\n'on':\r\n  release:\r\n  'workflow_dispatch':\r\n\r\n# the tag to build\r\n    \"inputs\":\r\n      'tag':\r\n        required: true\r\njobs:\r\n  vsix:\r\n    runs-on: ubuntu-latest\r\n";
// A `tag:` key outside workflow_dispatch.inputs: a step's `with:` and a dispatch input's property.
const STRAY_TAG = 'name: docs\non:\n  release:\n  workflow_dispatch:\n    inputs:\n      ref:\n        tag: v0\njobs:\n  docs:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: some/action@v1\n        with:\n          tag: v1\n';
const BUILD = 'name: build\non:\n  push:\n  workflow_dispatch:\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo build\n';

// The checks caller before and after the heal's rewrite, as the two commits hold it.
const CALLER = '.github/workflows/workkit-checks.yml';
const OLD_CALLER = 'name: checks\non:\n  push:\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test\n';
const NEW_CALLER = 'name: checks\non:\n  push:\njobs:\n  checks:\n    uses: o/r/.github/workflows/ci.yml@main\n  release:\n    uses: o/r/.github/workflows/release.yml@main\n';

// What gh prints for a create GitHub refuses, and for one whose tag is taken.
const FORBIDDEN = 'HTTP 403: Resource not accessible by integration (https://api.github.com/repos/o/r/releases)';
const TAKEN = 'HTTP 422: Validation Failed (https://api.github.com/repos/o/r/releases)';
const EXITED = 'ci-release: gh release create v1.2.3 exited 1';
const WORKFLOW_RULE = 'ci-release: GitHub refuses a job\'s token a release at a commit that is no branch head or tag when its .github/workflows differs from the branch\'s (it needs the workflow scope, which no job\'s token holds)';

/** A repo holding CHANGELOG and `files`, committed; `before` is that commit, the push's start. */
const mkWorld = (files = {}) => {
  const g = mkRepo('ci-release-', { 'CHANGELOG.md': CHANGELOG, ...files });
  return { g, before: g.git('rev-parse', 'HEAD').trim() };
};

/** A plain work commit. */
const workCommit = (g, name) => {
  g.write(`${name}.txt`, `${name}\n`);
  g.git('add', '-A');
  g.git('commit', '-q', '-m', `fix: ${name}`);
};

/** The heal's caller committed over the old one. */
const newCaller = (g) => {
  g.write(CALLER, NEW_CALLER);
  g.git('add', '-A');
  g.git('commit', '-q', '-m', 'ci: take the kit\'s checks caller');
};

/** Commit `chore(release): <version>` adding its section of `notes` under [Unreleased]; `body` the message body; returns its sha. */
const releaseCommit = (g, version, { notes = NOTES, body = null } = {}) => {
  const text = fs.readFileSync(path.join(g.repo, 'CHANGELOG.md'), 'utf8');
  g.write('CHANGELOG.md', text.replace('## [Unreleased]\n\n', `## [Unreleased]\n\n## [${version}] - 2026-11-01\n\n${notes}\n\n`));
  g.git('add', '-A');
  g.git('commit', '-q', '-m', `chore(release): ${version}`, ...(body === null ? [] : ['-m', body]));
  return g.git('rev-parse', 'HEAD').trim();
};

/**
 * A gh whose every `release create` copies the notes it was handed (a
 * `--notes-file`'s content, or a `--notes` value) to `<dir>/notes-<tag>`.
 */
const releaseGh = (g, opts = {}) => {
  const dir = path.join(g.dir, 'notes');
  fs.mkdirSync(dir, { recursive: true });
  const onCreate = [
    "const fs = require('fs');",
    `const kept = require('path').join(${JSON.stringify(dir)}, \`notes-\${argv[2]}\`);`,
    'argv.forEach((arg, i) => {',
    "  if (argv[i - 1] === '--notes-file') fs.writeFileSync(kept, fs.readFileSync(arg));",
    "  else if (argv[i - 1] === '--notes') fs.writeFileSync(kept, arg);",
    '});',
  ].join('\n');
  const gh = commitGh({ ...opts, onCreate });
  const notes = (tag) => {
    const file = path.join(dir, `notes-${tag}`);
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  };
  return { ...gh, notes };
};

/**
 * The scan at `g`'s root for the push `before`..HEAD, gh being `gh`. Its stdout
 * and stderr share one file, so `all` holds every line in the order written.
 */
const scan = (g, gh, before) => {
  const event = path.join(g.dir, 'event.json');
  fs.writeFileSync(event, JSON.stringify({
    before, after: g.git('rev-parse', 'HEAD').trim(), ref: 'refs/heads/main', repository: { default_branch: 'main' },
  }));
  const outFile = path.join(g.dir, 'scan.out');
  const fd = fs.openSync(outFile, 'w');
  const res = spawnSync(process.execPath, [SCRIPT], {
    cwd: g.repo,
    env: {
      ...g.env,
      PATH: joinPath(gh.binDir, NODE_DIR, SYSTEM_PATH),
      GITHUB_EVENT_NAME: 'push',
      GITHUB_EVENT_PATH: event,
      GITHUB_REF_NAME: 'main',
    },
    stdio: ['pipe', fd, fd],
    input: '',
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT,
  });
  fs.closeSync(fd);
  assert.notStrictEqual(res.status, null, `ci-release finished (no timeout, no signal): ${res.error || ''}`);
  return { code: res.status, all: fs.readFileSync(outFile, 'utf8') };
};

const creates = (gh) => gh.calls().filter((c) => isCall(c, 'release', 'create'));

/** The value after `flag` in `call`, undefined when the flag is not there. */
const flagValue = (call, flag) => {
  const at = call.indexOf(flag);
  return at < 0 ? undefined : call[at + 1];
};

describe('ci-release.js: a release commit in the push', () => {
  test('one chore(release): 1.2.3 commit: gh creates v1.2.3 at that commit, the section as notes', () => {
    const { g, before } = mkWorld();
    workCommit(g, 'work');
    const sha = releaseCommit(g, '1.2.3');
    const gh = releaseGh(g);
    const { code, all } = scan(g, gh, before);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    const made = creates(gh);
    assert.strictEqual(made.length, 1, `one create, got: ${fmtCalls(gh.calls())}`);
    assert.strictEqual(made[0][2], 'v1.2.3', `the tag, got: ${fmtCalls(made)}`);
    assert.strictEqual(flagValue(made[0], '--target'), sha, `the target is the release commit's full sha, got: ${fmtCalls(made)}`);
    assert.strictEqual((gh.notes('v1.2.3') || '').trim(), NOTES, 'the notes are the [1.2.3] section\'s body');
  });

  test('a PR merge whose second parent holds the release commit: the release at the release commit, not the merge', () => {
    const { g, before } = mkWorld();
    g.git('checkout', '-q', '-b', 'claude/thing');
    workCommit(g, 'work');
    const sha = releaseCommit(g, '1.2.3');
    g.git('checkout', '-q', 'main');
    workCommit(g, 'meanwhile');
    g.git('merge', '-q', '--no-ff', '-m', 'fix: work (#12)', 'claude/thing');
    const merge = g.git('rev-parse', 'HEAD').trim();
    const gh = releaseGh(g);
    const { code, all } = scan(g, gh, before);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    const made = creates(gh);
    assert.deepStrictEqual(made.map((c) => [c[2], flagValue(c, '--target')]), [['v1.2.3', sha]], `one create at the release commit, not the merge ${merge}, got: ${fmtCalls(made)}`);
  });

  test('an earlier push\'s release commit never released: this push releases it at that commit, once', () => {
    const { g } = mkWorld();
    const sha = releaseCommit(g, '1.2.3');
    const before = g.git('rev-parse', 'HEAD').trim();
    workCommit(g, 'later');
    const gh = releaseGh(g);
    const { code, all } = scan(g, gh, before);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    const made = creates(gh);
    assert.deepStrictEqual(made.map((c) => [c[2], flagValue(c, '--target')]), [['v1.2.3', sha]], `one create at the earlier release commit, got: ${fmtCalls(made)}`);
    assert.strictEqual((gh.notes('v1.2.3') || '').trim(), NOTES, 'the notes are the [1.2.3] section\'s body');
  });

  test('every unreleased release commit the cut would wait for: v1.0.0 released, v1.1.0 not, the push brings 1.2.0; both are created, oldest first', () => {
    const { g } = mkWorld();
    releaseCommit(g, '1.0.0');
    const older = releaseCommit(g, '1.1.0');
    const before = g.git('rev-parse', 'HEAD').trim();
    const sha = releaseCommit(g, '1.2.0');
    const gh = releaseGh(g, { tags: ['v1.0.0'] });
    const { code, all } = scan(g, gh, before);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    const made = creates(gh);
    assert.deepStrictEqual(made.map((c) => [c[2], flagValue(c, '--target')]), [['v1.1.0', older], ['v1.2.0', sha]], `v1.1.0 at its own commit, then v1.2.0, got: ${fmtCalls(made)}`);
  });

  test('a create that fails while another run made the release: gh\'s stderr printed, it counts as released, exit 0', () => {
    const { g, before } = mkWorld();
    releaseCommit(g, '1.2.3');
    const gh = releaseGh(g, { late: { 'v1.2.3': 1 }, createExit: 1, createSays: TAKEN });
    const { code, all } = scan(g, gh, before);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(creates(gh).length, 1, `one create tried, got: ${fmtCalls(gh.calls())}`);
    assert.ok(all.split('\n').includes(TAKEN), `gh's stderr text, got: ${all}`);
    assert.ok(all.includes('v1.2.3 is there now, so it is released'), `the line saying so, got: ${all}`);
  });

  test('gh release view failing for a reason other than not found: its line, exit 1, no create', () => {
    const { g, before } = mkWorld();
    releaseCommit(g, '1.2.3');
    const gh = releaseGh(g, { fails: true });
    const { code, all } = scan(g, gh, before);
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    assert.ok(all.split('\n').includes('ci-release: gh release view v1.2.3 failed: gh: To get started with GitHub CLI, please run: gh auth login'), `the gh failure line, got: ${all}`);
    assert.strictEqual(creates(gh).length, 0, `no create, got: ${fmtCalls(gh.calls())}`);
  });
});

describe('ci-release.js: a create GitHub refuses', () => {
  /**
   * A world whose caller is `OLD_CALLER`, then `steps(g)` in order; returns the
   * world, the push's start and the release commit's sha `steps` returned.
   */
  const refusedWorld = (steps) => {
    const { g, before } = mkWorld({ [CALLER]: OLD_CALLER });
    return { g, before, sha: steps(g) };
  };

  /** The run's lines that are one of the two the 403 adds. */
  const added = (all) => all.split('\n').filter((l) => l === WORKFLOW_RULE || l.startsWith('ci-release: make it by hand'));

  test('a 403 at a target one below the head, the two commits\' .github/workflows different: gh\'s text, the exited line, then the two lines; exit gh\'s', () => {
    const { g, before, sha } = refusedWorld((w) => {
      const at = releaseCommit(w, '1.2.3');
      newCaller(w);
      return at;
    });
    const gh = releaseGh(g, { createExit: 1, createSays: FORBIDDEN });
    const { code, all } = scan(g, gh, before);
    assert.strictEqual(code, 1, `gh's exit, got: ${all}`);
    const expected = [
      FORBIDDEN,
      EXITED,
      WORKFLOW_RULE,
      `ci-release: make it by hand, signed in as a person: gh release create v1.2.3 --target ${sha} --title v1.2.3 --notes-file <a file holding CHANGELOG.md's [1.2.3] section>`,
    ];
    const lines = all.split('\n');
    const at = expected.map((l) => lines.indexOf(l));
    assert.ok(at.every((i, n) => i >= 0 && (n === 0 || i > at[n - 1])), `the four lines, in order, got: ${all}`);
  });

  test('a 403 at a target that is the pushed head: gh\'s text and the exited line only', () => {
    const { g, before } = refusedWorld((w) => {
      newCaller(w);
      return releaseCommit(w, '1.2.3');
    });
    const gh = releaseGh(g, { createExit: 1, createSays: FORBIDDEN });
    const { code, all } = scan(g, gh, before);
    assert.strictEqual(code, 1, `gh's exit, got: ${all}`);
    const lines = all.split('\n');
    assert.ok(lines.includes(FORBIDDEN) && lines.includes(EXITED), `gh's text and the exited line, got: ${all}`);
    assert.strictEqual(added(all).length, 0, `neither added line, got: ${all}`);
  });

  test('a 403 at a target below the head whose .github/workflows equals the head\'s: gh\'s text and the exited line only', () => {
    const { g, before } = refusedWorld((w) => {
      const at = releaseCommit(w, '1.2.3');
      workCommit(w, 'later');
      return at;
    });
    const gh = releaseGh(g, { createExit: 1, createSays: FORBIDDEN });
    const { code, all } = scan(g, gh, before);
    assert.strictEqual(code, 1, `gh's exit, got: ${all}`);
    const lines = all.split('\n');
    assert.ok(lines.includes(FORBIDDEN) && lines.includes(EXITED), `gh's text and the exited line, got: ${all}`);
    assert.strictEqual(added(all).length, 0, `neither added line, got: ${all}`);
  });

  test('a create failing with another text, below the head with .github/workflows different: gh\'s text and the exited line only', () => {
    const { g, before } = refusedWorld((w) => {
      const at = releaseCommit(w, '1.2.3');
      newCaller(w);
      return at;
    });
    const gh = releaseGh(g, { createExit: 1, createSays: TAKEN });
    const { code, all } = scan(g, gh, before);
    assert.strictEqual(code, 1, `gh's exit, got: ${all}`);
    const lines = all.split('\n');
    assert.ok(lines.includes(TAKEN) && lines.includes(EXITED), `gh's text and the exited line, got: ${all}`);
    assert.strictEqual(added(all).length, 0, `neither added line, got: ${all}`);
  });
});

describe('ci-release.js: nothing to make', () => {
  test('a release commit with a `Release: none` trailer: no create, exit 0', () => {
    const { g, before } = mkWorld();
    releaseCommit(g, '1.2.3', { body: 'Release: none' });
    const gh = releaseGh(g);
    const { code, all } = scan(g, gh, before);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(creates(gh).length, 0, `no create, got: ${fmtCalls(gh.calls())}`);
  });

  test('a release v1.2.3 already there: no create, exit 0', () => {
    const { g, before } = mkWorld();
    releaseCommit(g, '1.2.3');
    const gh = releaseGh(g, { tags: ['v1.2.3'] });
    const { code, all } = scan(g, gh, before);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(creates(gh).length, 0, `no create, got: ${fmtCalls(gh.calls())}`);
  });

  test('a push with no release commit: no create, exit 0', () => {
    const { g, before } = mkWorld();
    workCommit(g, 'one');
    workCommit(g, 'two');
    const gh = releaseGh(g);
    const { code, all } = scan(g, gh, before);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(creates(gh).length, 0, `no create, got: ${fmtCalls(gh.calls())}`);
  });
});

describe('ci-release.js: the workflows a published release would have started', () => {
  test('after the create, a release: workflow taking workflow_dispatch is run, one without it named in a warning', () => {
    const { g, before } = mkWorld({
      '.github/workflows/pages.yml': PAGES,
      '.github/workflows/notify.yml': NOTIFY,
      '.github/workflows/build.yml': BUILD,
    });
    releaseCommit(g, '1.2.3');
    const gh = releaseGh(g);
    const { code, all } = scan(g, gh, before);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    const calls = gh.calls();
    const runs = calls.filter((c) => isCall(c, 'workflow', 'run'));
    assert.deepStrictEqual(runs.map((c) => c[2]), ['pages.yml'], `pages.yml alone is run, not notify.yml (no dispatch) nor build.yml (not on release), got: ${fmtCalls(calls)}`);
    const created = calls.findIndex((c) => isCall(c, 'release', 'create'));
    const ran = calls.findIndex((c) => isCall(c, 'workflow', 'run'));
    assert.ok(created >= 0 && ran > created, `the run comes after the create, got: ${fmtCalls(calls)}`);
    assert.ok(all.split('\n').some((l) => l.includes('notify.yml')), `a warning names notify.yml, got: ${all}`);
  });

  test('a workflows folder that cannot be read: the release is made, no workflow run, and a non-zero exit naming the read error', {
    skip: skipWithoutModes('a folder without read permission still lists'),
  }, () => {
    const { g, before } = mkWorld({ '.github/workflows/pages.yml': PAGES });
    releaseCommit(g, '1.2.3');
    const gh = releaseGh(g);
    const wf = path.join(g.repo, '.github', 'workflows');
    fs.chmodSync(wf, 0o000);
    let res;
    try {
      res = scan(g, gh, before);
    } finally {
      fs.chmodSync(wf, 0o755);
    }
    assert.notStrictEqual(res.code, 0, `a non-zero exit, got: ${res.all}`);
    assert.ok(res.all.includes('EACCES'), `the read error named, got: ${res.all}`);
    assert.strictEqual(creates(gh).length, 1, `the release is made, got: ${fmtCalls(gh.calls())}`);
    assert.deepStrictEqual(gh.calls().filter((c) => isCall(c, 'workflow', 'run')), [], 'no workflow run');
  });

  test('a re-run after the release was made: v1.2.3 already there, its release commit in the push, the dispatch is tried again', () => {
    const { g, before } = mkWorld({ '.github/workflows/pages.yml': PAGES });
    releaseCommit(g, '1.2.3');
    const gh = releaseGh(g, { tags: ['v1.2.3'] });
    const { code, all } = scan(g, gh, before);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(creates(gh).length, 0, `no create, got: ${fmtCalls(gh.calls())}`);
    const runs = gh.calls().filter((c) => isCall(c, 'workflow', 'run'));
    assert.deepStrictEqual(runs.map((c) => c[2]), ['pages.yml'], `pages.yml is run, got: ${fmtCalls(gh.calls())}`);
  });

  test('a re-run that makes no release: v1.2.3 already there, its release commit in the push, a tag-input workflow is run with -f tag=v1.2.3', () => {
    const { g, before } = mkWorld({ '.github/workflows/vsix.yml': VSIX });
    releaseCommit(g, '1.2.3');
    const gh = releaseGh(g, { tags: ['v1.2.3'] });
    const { code, all } = scan(g, gh, before);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    assert.strictEqual(creates(gh).length, 0, `no create, got: ${fmtCalls(gh.calls())}`);
    const runs = gh.calls().filter((c) => isCall(c, 'workflow', 'run'));
    assert.deepStrictEqual(runs.map((c) => [c[2], flagValue(c, '-f')]), [['vsix.yml', 'tag=v1.2.3']], `vsix.yml with the found release's tag, got: ${fmtCalls(gh.calls())}`);
  });

  test('a workflow whose dispatch declares a tag input: v1.1.0 and v1.2.0 released, it is run once with -f tag=v1.2.0; one without it gets no -f', () => {
    const { g } = mkWorld({ '.github/workflows/pages.yml': PAGES, '.github/workflows/vsix.yml': VSIX });
    releaseCommit(g, '1.0.0');
    releaseCommit(g, '1.1.0');
    const before = g.git('rev-parse', 'HEAD').trim();
    releaseCommit(g, '1.2.0');
    const gh = releaseGh(g, { tags: ['v1.0.0'] });
    const { code, all } = scan(g, gh, before);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    const runs = gh.calls().filter((c) => isCall(c, 'workflow', 'run'));
    assert.deepStrictEqual(runs.map((c) => [c[2], flagValue(c, '-f')]), [['pages.yml', undefined], ['vsix.yml', 'tag=v1.2.0']], `pages.yml with no input, vsix.yml with the newest tag, got: ${fmtCalls(gh.calls())}`);
  });

  test('a CRLF file with quoted keys, a blank and a comment line inside its dispatch: run with -f tag=v1.2.3', () => {
    const { g, before } = mkWorld({ '.github/workflows/vsix.yml': VSIX_CRLF });
    releaseCommit(g, '1.2.3');
    const gh = releaseGh(g);
    const { code, all } = scan(g, gh, before);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    const runs = gh.calls().filter((c) => isCall(c, 'workflow', 'run'));
    assert.deepStrictEqual(runs.map((c) => [c[2], flagValue(c, '-f')]), [['vsix.yml', 'tag=v1.2.3']], `vsix.yml with the tag, got: ${fmtCalls(gh.calls())}`);
  });

  test('a tag: key outside workflow_dispatch.inputs (a step\'s with:, an input\'s property): no -f', () => {
    const { g, before } = mkWorld({ '.github/workflows/docs.yml': STRAY_TAG });
    releaseCommit(g, '1.2.3');
    const gh = releaseGh(g);
    const { code, all } = scan(g, gh, before);
    assert.strictEqual(code, 0, `exit 0, got: ${all}`);
    const runs = gh.calls().filter((c) => isCall(c, 'workflow', 'run'));
    assert.deepStrictEqual(runs.map((c) => [c[2], flagValue(c, '-f')]), [['docs.yml', undefined]], `docs.yml is run with no input, got: ${fmtCalls(gh.calls())}`);
  });

  test('a failed dispatch: the next workflow is still run, a line names the failure, exit 1', () => {
    const { g, before } = mkWorld({ '.github/workflows/docs.yml': PAGES, '.github/workflows/pages.yml': PAGES });
    releaseCommit(g, '1.2.3');
    const gh = releaseGh(g, { dispatchFails: ['docs.yml'] });
    const { code, all } = scan(g, gh, before);
    assert.strictEqual(code, 1, `exit 1, got: ${all}`);
    const runs = gh.calls().filter((c) => isCall(c, 'workflow', 'run'));
    assert.deepStrictEqual(runs.map((c) => c[2]), ['docs.yml', 'pages.yml'], `docs.yml is tried, then pages.yml still runs, got: ${fmtCalls(gh.calls())}`);
    assert.ok(all.split('\n').includes('ci-release: dispatch of .github/workflows/docs.yml failed: '
      + 'could not create workflow dispatch event: HTTP 403: Resource not accessible by integration'), `the failure line, got: ${all}`);
  });
});
