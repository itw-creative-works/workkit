// Tests for safety:commit-gate's logic, preCommitVerdict(facts) in hooks/mods/commit-gate.js: heal
// bookkeeping skips the review and new-file checks, and a heal arm whose tool fails or never starts
// is held by name; `jobRewrite` runs the real `node job.js rewrite`, whose answer is the kit's
// caller on the root's default branch. The shared prologue (repo, facts, texts) is ./helpers.js.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const {
  WORKFLOW_DIR, TEMPLATE, PREFIX, T, NOTICE, mkRepo, stage, gitRm, commit, proveTree,
  judge, denyOf, blocks, passes, realRewrite, startsJob,
} = require('./helpers');
const {
  withSteps, withCloneStep, OLD_CHECKS, callerOn, retiredCallerOn, CALLER_FILE, RETIRED_FILE,
} = require('../../lib/checks-template');
const { OPT_IN_SHAPES } = require('../../lib/git-repo');

// A repo with a committed settings.json carrying a version key: the bookkeeping
// arm only exempts an edit that touches nothing but that key, here its removal.
const mkStampedRepo = () => {
  const r = mkRepo();
  stage(r, '.workkit/settings.json', OPT_IN_SHAPES.retired);
  commit(r);
  return r;
};

// A repo whose last heal vendored the linter: the copy is committed, and so is
// the old caller an earlier kit wrote, whose changelog job runs that copy under
// the retired header paragraph.
const OLD_HEADER = '# The `changelog` job is the only job the heal adds to an EXISTING checks.yml,\n'
  + '# appended once at the end of `jobs:`. Its linter is the copy of the kit\'s\n'
  + '# changelog.js the heal vendors to .github/changelog-lint.cjs on every run.\n';
const CHECKS_BODY = 'name: checks\n\non:\n  pull_request:\n\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test\n';
const oldChecks = (copy) => `${OLD_HEADER}${retiredCallerOn('main')}  changelog:\n    runs-on: ubuntu-latest\n    steps:\n`
  + `      - uses: actions/checkout@v5\n      - name: CHANGELOG entry format\n        run: node ${copy} CHANGELOG.md --unreleased-only\n`;
const PR_ONLY = `${CHECKS_BODY}  changelog:\n    uses: itw-creative-works/workkit/.github/workflows/changelog.yml@main\n`;

// What the heal writes at workkit-checks.yml: the kit's caller on main, the
// default branch the world's root names unless a case sets another.
const CALLER_JOB = '  checks:\n    uses: itw-creative-works/workkit/.github/workflows/ci.yml@main\n    secrets: inherit\n';
const healedChecks = () => {
  const caller = callerOn('main');
  assert.ok(caller.includes(CALLER_JOB) && caller.includes('    branches: [main]\n'), `the caller calls ci.yml on main, got: ${caller}`);
  return caller;
};
const VENDORED = '#!/usr/bin/env node\n// Vendored from the workflow core\'s changelog.js by standards.sh.\n';
const mkVendoredRepo = (name, { withChecks = true } = {}) => {
  const r = mkStampedRepo();
  stage(r, 'package.json', '{ "scripts": { "test": "exit 0" } }\n');
  stage(r, `.github/${name}`, VENDORED);
  if (withChecks) stage(r, RETIRED_FILE, oldChecks(`.github/${name}`));
  commit(r);
  return r;
};

// The heal's move: the old caller removed, `text` (the caller by default) staged at its new name.
const moved = (r, text = healedChecks()) => {
  gitRm(r, RETIRED_FILE);
  stage(r, CALLER_FILE, text);
};

// A repo with package.json and `old` committed at checks.yml.
const withOld = (old) => {
  const r = mkStampedRepo();
  stage(r, 'package.json', '{ "scripts": { "test": "exit 0" } }\n');
  stage(r, RETIRED_FILE, old);
  commit(r);
  return r;
};

const HELD = '. Its answer is unknown, so the commit is held; fix what failed, then commit.';

describe('commit-gate: heal bookkeeping skips review + new-file checks (issue #15)', () => {
  test('the version key removed alone, no marker: exit 0', async () => {
    const r = mkStampedRepo();
    stage(r, '.workkit/settings.json', OPT_IN_SHAPES.current);
    passes(await judge(r, 'chore(workflow): drop the version key'), '', 'the removal needs no review');
  });

  test('settings edit beyond the version, no marker: exit 2', async () => {
    const r = mkStampedRepo();
    stage(r, '.workkit/settings.json', '{ "enabled": false }\n');
    blocks(await judge(r, 'chore: flip'), T.noReview, 'only the version key is bookkeeping');
  });

  test('NEW settings.json (the opt-in commit), no marker: exit 2', async () => {
    const r = mkRepo({ optIn: false });
    stage(r, '.workkit/settings.json', OPT_IN_SHAPES.current);
    blocks(await judge(r, 'chore: opt in'), T.noReview, 'a first settings.json is not a stamp');
  });

  test('the key removed + a source file, no marker: exit 2', async () => {
    const r = mkStampedRepo();
    stage(r, '.workkit/settings.json', OPT_IN_SHAPES.current);
    stage(r, 'app.js', 'const x = 1;\n');
    blocks(await judge(r, 'chore: mixed'), T.noReview, 'any non-bookkeeping file restores the review requirement');
  });

  test('workkit-checks.yml byte for byte the rewrite, and the removal of a checks.yml whose HEAD blob carries the caller, no marker: exit 0', async () => {
    const r = withOld(retiredCallerOn('main'));
    moved(r);
    proveTree(r);
    passes(await judge(r, 'chore(workflow): the caller\'s new name'), NOTICE.proved, 'the move is all heal bookkeeping');
  });

  test('workkit-checks.yml byte for byte the rewrite, and the removal of a checks.yml whose HEAD blob is the kit\'s suite from before the caller, no marker: exit 0', async () => {
    const r = withOld(OLD_CHECKS);
    moved(r);
    proveTree(r);
    passes(await judge(r, 'chore(workflow): retire the old suite'), NOTICE.proved, 'the kit\'s old suite retired is heal bookkeeping');
  });

  test('a removed checks.yml whose HEAD blob is neither the caller nor the kit\'s old suite, or the old caller removed with no workkit-checks.yml staged, no marker: exit 2', async () => {
    const own = withOld(CHECKS_BODY);
    moved(own);
    blocks(await judge(own, 'chore: drop the suite'), T.noReview, 'a repo\'s own suite removed is not the heal\'s output');
    const alone = withOld(retiredCallerOn('main'));
    gitRm(alone, RETIRED_FILE);
    blocks(await judge(alone, 'chore: drop the caller'), T.noReview, 'the old caller removed with no new one beside it');
  });

  test('the copy deleted, the old caller running it removed and workkit-checks.yml written by the heal, with or without the key removed, no marker: exit 0', async () => {
    for (const name of ['changelog-lint.cjs', 'changelog-lint.js']) {
      const r = mkVendoredRepo(name);
      gitRm(r, `.github/${name}`);
      moved(r);
      proveTree(r);
      passes(await judge(r, 'chore(workflow): drop the linter copy'), NOTICE.proved, `${name}: the heal's changes need no review or test file`);
      stage(r, '.workkit/settings.json', OPT_IN_SHAPES.current);
      proveTree(r);
      passes(await judge(r, 'chore(workflow): heal output'), NOTICE.proved, `${name}: and with the removal beside it`);
    }
  });

  test('the copy deleted alone where no workflow ever ran it, no marker: exit 0', async () => {
    const r = mkVendoredRepo('changelog-lint.cjs', { withChecks: false });
    gitRm(r, '.github/changelog-lint.cjs');
    proveTree(r);
    passes(await judge(r, 'chore(workflow): drop the linter copy'), NOTICE.proved, 'nothing the commit leaves behind runs it');
  });

  test('workkit-checks.yml written but for a trailing newline, no marker: exit 2', async () => {
    const r = mkVendoredRepo('changelog-lint.cjs');
    gitRm(r, '.github/changelog-lint.cjs');
    moved(r, `${healedChecks()}\n\n`);
    blocks(await judge(r, 'chore: heal plus blank lines'), T.noReview, 'byte for byte means the trailing newlines too');
  });

  test('workkit-checks.yml written beside an older checks.yml, whatever it held, no marker: exit 0', async () => {
    const olders = {
      'the last template': OLD_CHECKS,
      'a PR-only copy': PR_ONLY,
      'a copy with the kit clone step': withCloneStep(OLD_CHECKS),
      'a copy with steps of its own': withSteps(OLD_CHECKS, ['      - name: Install ffmpeg', '        run: sudo apt-get install -y ffmpeg']),
    };
    for (const [what, older] of Object.entries(olders)) {
      const r = withOld(older);
      stage(r, CALLER_FILE, healedChecks());
      proveTree(r);
      passes(await judge(r, 'chore(workflow): the kit\'s CI caller'), NOTICE.proved, `${what}: the heal's caller alone needs no review`);
    }
  });

  test('a hand edit to the caller undone by the heal, no marker: exit 0', async () => {
    const r = mkStampedRepo();
    stage(r, 'package.json', '{ "scripts": { "test": "exit 0" } }\n');
    stage(r, CALLER_FILE, `${healedChecks()}  extra:\n    uses: someone/else/.github/workflows/x.yml@main\n`);
    commit(r);
    stage(r, CALLER_FILE, healedChecks());
    proveTree(r);
    passes(await judge(r, 'chore(workflow): restore the caller'), NOTICE.proved, 'restoring the caller is the heal\'s output');
  });

  test('the copy deleted while the old caller still runs it, no marker: exit 2', async () => {
    const r = mkVendoredRepo('changelog-lint.cjs');
    gitRm(r, '.github/changelog-lint.cjs');
    blocks(await judge(r, 'chore: drop the copy'), T.noReview, 'a commit that breaks the CI job is not bookkeeping');
  });

  test('the still-runs question hands the entry its texts on stdin as `names -`, never a /dev/stdin path', async () => {
    const r = mkVendoredRepo('changelog-lint.cjs');
    gitRm(r, '.github/changelog-lint.cjs');
    await judge(r, 'chore: drop the copy');
    const asked = r.calls.run.find((c) => startsJob(c.argv) && c.argv.includes('names'));
    assert.notStrictEqual(asked, undefined, 'the entry was asked');
    assert.deepStrictEqual(asked.argv.slice(asked.argv.indexOf('names')), ['names', '-', '.github/changelog-lint.cjs'], 'the stdin marker, then the copy');
    assert.ok(asked.init.stdin.includes('.github/changelog-lint.cjs'), 'the workflow texts ride on stdin');
  });

  test('the gate asks the changelog job its copies, names and rewrite by starting job.js with node', async () => {
    const r = mkVendoredRepo('changelog-lint.cjs');
    gitRm(r, '.github/changelog-lint.cjs');
    moved(r);
    proveTree(r);
    await judge(r, 'chore(workflow): drop the linter copy');
    const modes = new Set(r.calls.run.filter((c) => startsJob(c.argv)).map((c) => c.argv[2]));
    assert.deepStrictEqual([...modes].sort(), ['copies', 'names', 'rewrite'], 'each mode the heal arms ask, each started as node job.js');
  });

  test('workkit-checks.yml written with one more changed line, no marker: exit 2', async () => {
    const r = mkVendoredRepo('changelog-lint.cjs');
    gitRm(r, '.github/changelog-lint.cjs');
    moved(r, healedChecks().replace('branches: [main]', 'branches: [develop]'));
    blocks(await judge(r, 'chore: heal plus an edit'), T.noReview, 'only the heal\'s exact rewrite is bookkeeping');
  });

  test('the linter copy deleted beside a source file, no marker: exit 2', async () => {
    const r = mkVendoredRepo('changelog-lint.cjs', { withChecks: false });
    gitRm(r, '.github/changelog-lint.cjs');
    stage(r, 'app.js', 'const x = 1;\n');
    blocks(await judge(r, 'chore: mixed'), T.newFiles('app.js'), 'any other file in the commit restores the full gate');
  });

  test('a linter copy MODIFIED in place is not bookkeeping, no marker: exit 2', async () => {
    const r = mkVendoredRepo('changelog-lint.cjs', { withChecks: false });
    stage(r, '.github/changelog-lint.cjs', `${VENDORED}// an edit\n`);
    blocks(await judge(r, 'chore: edit the copy'), T.noReview, 'an edited copy is not the heal\'s output');
  });

  test('a linter copy ADDED is not bookkeeping, no marker: exit 2', async () => {
    const engine = fs.readFileSync(path.join(WORKFLOW_DIR, 'changelog', 'lint.js'), 'utf8');
    const nl = engine.indexOf('\n');
    const r = mkRepo();
    stage(r, '.github/changelog-lint.cjs',
      `${engine.slice(0, nl + 1)}// Vendored from the workflow core's changelog.js by standards.sh. The kit is the SSOT; edit it there. This copy is resynced on every heal.\n${engine.slice(nl + 1)}`);
    blocks(await judge(r, 'chore: a copy'), T.noReview, 'only the deletion is the heal\'s output');
  });
});

describe('commit-gate: a heal-output check whose tool fails is held by name', () => {
  test('a find that fails inside the linter-copy check is named with its stderr, never read as code: a git read fails there', async () => {
    const r = mkVendoredRepo('changelog-lint.cjs');
    gitRm(r, '.github/changelog-lint.cjs');
    moved(r);
    proveTree(r);
    r.failOn = (argv) => (path.basename(argv[0]) === 'git'
      && (argv.includes('ls-files') || argv.includes('checkout-index') || argv.includes('--diff-filter=D'))
      ? { exitCode: 128, stderr: 'fatal: the stub cannot read this folder\n' } : null);
    const deny = denyOf(await judge(r, 'chore(workflow): drop the linter copy'));
    const shape = new RegExp(`^${PREFIX}the linter copy check could not run: \`git [^\`]+\` exited 128 \\(fatal: the stub cannot read this folder\\)`);
    assert.match(deny, shape, `the check, the command and its stderr are named, got: ${deny}`);
    assert.ok(deny.endsWith(HELD), `the check, the command and its stderr are named, got: ${deny}`);
    assert.ok(!deny.includes('no review has run'), `never the review bounce: ${deny}`);
  });

  test('a git that fails inside the version-stamp probe is named with its stderr, never read as a no', async () => {
    const r = mkStampedRepo();
    stage(r, '.workkit/settings.json', OPT_IN_SHAPES.current);
    r.failOn = (argv) => (path.basename(argv[0]) === 'git' && argv.includes('rev-parse') && argv.includes('--verify')
      && argv.includes('HEAD:.workkit/settings.json') ? { exitCode: 128, stderr: 'fatal: the stub index is corrupt\n' } : null);
    const deny = denyOf(await judge(r, 'chore(workflow): drop the version key'));
    const shape = new RegExp(`^${PREFIX}the version stamp check could not run: \`git [^\`]*rev-parse [^\`]*HEAD:\\.workkit/settings\\.json\` exited 128 \\(fatal: the stub index is corrupt\\)`);
    assert.match(deny, shape, `the check, the command, git's status and stderr, got: ${deny}`);
    assert.ok(deny.endsWith(HELD), `the check, the command, git's status and stderr, got: ${deny}`);
  });

  test('a tool that did not start inside the linter-copy check holds the commit naming the check, the command and did not start', async () => {
    const r = mkVendoredRepo('changelog-lint.cjs');
    gitRm(r, '.github/changelog-lint.cjs');
    moved(r);
    proveTree(r);
    r.failOn = (argv) => (startsJob(argv) && argv.includes('names')
      ? { isStarted: false, stderr: 'spawn node ENOENT' } : null);
    const deny = denyOf(await judge(r, 'chore(workflow): drop the linter copy'));
    const shape = new RegExp(`^${PREFIX}the linter copy check could not run: \`[^\`]+\` did not start`);
    assert.match(deny, shape, `the check, the command and did not start, got: ${deny}`);
    assert.ok(deny.endsWith(HELD), `the check, the command and did not start, got: ${deny}`);
  });

  test('a tool that started and ended with no exit code inside the linter-copy check holds the commit naming exited null, never a pass', async () => {
    const r = mkVendoredRepo('changelog-lint.cjs');
    gitRm(r, '.github/changelog-lint.cjs');
    moved(r);
    proveTree(r);
    r.failOn = (argv) => (startsJob(argv) && argv.includes('names')
      ? { exitCode: null, isStarted: true, stdout: '', stderr: '' } : null);
    const deny = denyOf(await judge(r, 'chore(workflow): drop the linter copy'));
    const shape = new RegExp(`^${PREFIX}the linter copy check could not run: \`[^\`]+\` exited null`);
    assert.match(deny, shape, `the check, the command and exited null, got: ${deny}`);
    assert.ok(deny.endsWith(HELD), `the check, the command and exited null, got: ${deny}`);
  });

  test('a first caller, where HEAD has no workkit-checks.yml, is the heal\'s output too, no marker: exit 0', async () => {
    const r = mkStampedRepo();
    stage(r, 'package.json', '{ "scripts": { "test": "exit 0" } }\n');
    commit(r);
    stage(r, CALLER_FILE, healedChecks());
    proveTree(r);
    passes(await judge(r, 'chore(workflow): the kit\'s CI caller'), NOTICE.proved, 'the caller added alone needs no review');
  });

  test('a caller on another branch than the repo\'s default is not the heal\'s output, no marker: exit 2', async () => {
    const r = mkStampedRepo();
    stage(r, 'package.json', '{ "scripts": { "test": "exit 0" } }\n');
    commit(r);
    r.defaultBranch = 'trunk';
    stage(r, CALLER_FILE, healedChecks());
    blocks(await judge(r, 'chore: a caller on main'), T.noReview, 'the rewrite names trunk, the staged file main');
  });

  test('no default branch to read holds the commit naming the rewrite and the fix, never a pass or the review bounce', async () => {
    const r = mkStampedRepo();
    stage(r, 'package.json', '{ "scripts": { "test": "exit 0" } }\n');
    commit(r);
    r.defaultBranch = null;
    stage(r, CALLER_FILE, healedChecks());
    proveTree(r);
    const deny = denyOf(await judge(r, 'chore(workflow): the kit\'s CI caller'));
    const shape = new RegExp(`^${PREFIX}the workkit-checks\\.yml rewrite check could not run: \`[^\`]*rewrite\` exited 2 \\(changelog-job: no default branch: [^)]*git remote set-head origin -a\\)`);
    assert.match(deny, shape, `held, naming the fix, got: ${deny}`);
    assert.ok(deny.endsWith(HELD), `held, naming the fix, got: ${deny}`);
  });
});

describe('changelog-job rewrite: the caller, its branch the repo\'s', () => {
  test('`node job.js rewrite` prints the template on the root\'s default branch, and fails 2 naming the fix with none', () => {
    const on = realRewrite(undefined, 'trunk');
    assert.strictEqual(on.exitCode, 0, `exit 0, stderr: ${on.stderr}`);
    assert.strictEqual(on.stdout, callerOn('trunk'), 'the caller on trunk');
    const none = realRewrite(undefined, null);
    assert.strictEqual(none.exitCode, 2, 'no branch is 2');
    assert.strictEqual(none.stdout, '', 'and prints no caller');
    assert.ok(none.stderr.includes('git remote set-head origin -a'), `it names the fix, got: ${none.stderr}`);
    assert.strictEqual(realRewrite(TEMPLATE, 'main').stdout, healedChecks(), 'a template named by path reads the same');
  });
});
