// Tests for standards.js: the kit-owned caller at .github/workflows/workkit-checks.yml,
// a job calling the kit's reusable ci.yml and, on a push alone, one calling its
// release.yml (by local path in the kit's own repo), rewritten whenever it differs, the
// repo's default branch filled in, the old checks.yml removed when the kit wrote it (any
// caller, or the suite from before the caller), each customization named, and the
// temp files an interrupted write of either left removed.

const path = require('path');
const fs = require('fs');
const { spawnSync, skipWithoutModes } = require('../../lib/platform');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { block, inlineValue, listValue, isContent } = require('../../lib/workflow-yaml');
const {
  OLD_CHECKS, withSteps, withCloneStep, callerOn, kitCallerOn, retiredCallerOn,
} = require('../../lib/checks-template');
const {
  cleanup, makeRepo, kitRepo, makeGhStub, readFile, runScript, finishedPid,
} = require('./helpers');

const USES = 'itw-creative-works/workkit/.github/workflows/ci.yml@main';
const RELEASE_USES = 'itw-creative-works/workkit/.github/workflows/release.yml@main';
// The heal's advice for a repo's own step it replaced: a run: step, then a uses: step.
const RUN_ADVICE = 'move this step into hooks.ciSetup, or into hooks.ciPostInstall when it needs the installed packages';
const USES_ADVICE = 'a uses: step cannot run in the kit\'s CI; do its work as a command in hooks.ciSetup or hooks.ciPostInstall';
// The heal's lines for the caller written fresh, and for the old name removed.
const CREATED = 'checks: created .github/workflows/workkit-checks.yml, the kit\'s caller; commit it so it runs on every pull request and push';
const MOVED = 'checks: removed .github/workflows/checks.yml, the caller\'s old name; commit the removal with .github/workflows/workkit-checks.yml';
// The heal's lines for the kit's suite from before the caller removed, and for a repo's own checks.yml kept.
const SUITE_RETIRED = 'checks: removed .github/workflows/checks.yml, the kit\'s suite from before the caller; commit the removal with .github/workflows/workkit-checks.yml';
const OWN_KEPT = 'checks: kept .github/workflows/checks.yml, the repo\'s own workflow: it holds neither the kit\'s caller nor the header of the kit\'s old suite';
// A checks.yml the repo wrote itself: no caller, no header of the kit's.
const OWN_CHECKS = 'name: checks\non:\n  pull_request:\njobs:\n  lint:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm run lint\n';

/**
 * A participating repo whose default branch is trunk wherever the heal may ask:
 * GitHub's answer, origin's HEAD and the local HEAD. `file` is the caller, `old`
 * its old name; `kit` makes it the kit's own checkout (kitRepo).
 */
const trunkWorld = ({ kit = false } = {}) => {
  const repo = kit ? kitRepo() : makeRepo();
  const stub = makeGhStub({ repoRead: true, defaultBranch: 'trunk' });
  const gits = [['symbolic-ref', 'HEAD', 'refs/heads/trunk'], ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk']];
  for (const args of gits) {
    const res = spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
    assert.strictEqual(res.status, 0, `git ${args.join(' ')}: ${res.stderr}`);
  }
  const file = path.join(repo, '.github', 'workflows', 'workkit-checks.yml');
  const old = path.join(repo, '.github', 'workflows', 'checks.yml');
  const writeTo = (to) => (body) => {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, body);
  };
  const run = (env) => runScript(repo, { pathPrefix: stub.binDir, env });
  const heal = () => run().output;
  const done = () => { cleanup(repo); cleanup(stub.dir); };
  return {
    repo, file, old, write: writeTo(file), writeOld: writeTo(old), run, heal, read: () => readFile(file), done,
  };
};

/**
 * The body is the caller: the triggers on trunk with no paths-ignore, a job
 * `checks` calling ci.yml@main with the secrets, and a job `release` calling
 * release.yml@main on a push alone with no secrets, its token able to write
 * contents and actions.
 */
const assertCaller = (body, output) => {
  const lines = body.split(/\r?\n/);
  const on = block(lines, 'on', 0);
  assert.ok(on, `a top-level on:, got: ${body}\n${output}`);
  assert.ok(block(on, 'pull_request', 2), `on: lists pull_request:, got: ${on.join('\n')}`);
  const push = block(on, 'push', 2);
  assert.ok(push, `on: lists push:, got: ${on.join('\n')}`);
  const branches = block(push, 'branches', 4);
  assert.ok(branches, `on.push carries branches, got: ${push.join('\n')}`);
  assert.deepStrictEqual(listValue(branches), ['trunk'], 'the push runs on the repo\'s default branch');
  assert.strictEqual(block(push, 'paths-ignore', 4), null, 'and every push runs, the release commit\'s included');
  const jobs = block(lines, 'jobs', 0);
  assert.ok(jobs, `a top-level jobs:, got: ${body}`);
  const names = jobs.slice(1).filter((l) => isContent(l) && /^ {2}\S/.test(l)).map((l) => l.trim().replace(/:.*$/, ''));
  assert.deepStrictEqual(names, ['checks', 'release'], 'two jobs, checks and release');
  const job = block(jobs, 'checks', 2);
  const uses = block(job, 'uses', 4);
  const secrets = block(job, 'secrets', 4);
  assert.ok(uses && secrets, `the job carries uses: and secrets:, got: ${job.join('\n')}`);
  assert.strictEqual(inlineValue(uses), USES, 'it calls the kit\'s ci.yml at main');
  assert.strictEqual(inlineValue(secrets), 'inherit', 'with the caller\'s secrets');
  const release = block(jobs, 'release', 2);
  const gate = block(release, 'if', 4);
  const perms = block(release, 'permissions', 4);
  const releaseUses = block(release, 'uses', 4);
  assert.ok(gate && perms && releaseUses, `the release job carries if:, permissions: and uses:, got: ${release.join('\n')}`);
  assert.strictEqual(inlineValue(gate), "github.event_name == 'push'", 'the release job runs on a push alone');
  const granted = perms.slice(1).filter(isContent).map((l) => l.trim()).toSorted();
  assert.deepStrictEqual(granted, ['actions: write', 'contents: write'], 'its token writes contents and actions, nothing else');
  assert.strictEqual(inlineValue(releaseUses), RELEASE_USES, 'it calls the kit\'s release.yml at main');
  assert.strictEqual(block(release, 'secrets', 4), null, 'and hands it no secrets, since it runs on the job\'s token alone');
};

const warnings = (output) => output.split('\n').filter((l) => l.includes(RUN_ADVICE) || l.includes(USES_ADVICE));
// The output line ending in `line`, trailing space aside, or -1.
const lineAt = (output, line) => output.split('\n').findIndex((l) => l.trimEnd().endsWith(line));
// The lines naming a customization the caller replaced, in either file.
const replaced = (output) => output.split('\n').filter((l) => l.includes('checks.yml: replaced by the kit\'s caller; '));

// The old rendered caller on trunk with a job of the repo's own, running npm run build.
const OLD_WITH_BUILD = `${retiredCallerOn('trunk')}  build:\n    runs-on: ubuntu-latest\n    steps:\n      - name: Build\n        run: npm run build\n`;

describe('standards.js: the workkit-checks.yml caller', () => {
  test('a repo with an origin, a default branch and no workflow gets the rendered caller, and the created line', () => {
    const w = trunkWorld();
    const output = w.heal();
    assert.strictEqual(w.read(), callerOn('trunk'), `the caller rendered for trunk, got: ${output}`);
    assertCaller(w.read(), output);
    assert.notStrictEqual(lineAt(output, CREATED), -1, `the created line, got: ${output}`);
    w.done();
  });

  test('the kit\'s checkout with its hand-written checks.yml and no workkit-checks.yml: the caller is created in the kit\'s form, and checks.yml stays byte for byte', () => {
    const w = trunkWorld({ kit: true });
    w.writeOld(OWN_CHECKS);
    const output = w.heal();
    assert.strictEqual(w.read(), kitCallerOn('trunk'), `the caller rendered for the kit, got: ${output}`);
    assert.strictEqual(readFile(w.old), OWN_CHECKS, 'the kit\'s own suite as it was');
    assert.notStrictEqual(lineAt(output, CREATED), -1, `the created line, as in any repo, got: ${output}`);
    w.done();
  });

  test('a checks.yml that is the old rendered caller and no workkit-checks.yml: the caller written, the old file removed, the moved line, nothing flagged', () => {
    const w = trunkWorld();
    w.writeOld(retiredCallerOn('trunk'));
    const output = w.heal();
    assert.strictEqual(w.read(), callerOn('trunk'), `the caller at its new name, got: ${output}`);
    assert.strictEqual(fs.existsSync(w.old), false, `the old name removed, got: ${output}`);
    assert.notStrictEqual(lineAt(output, MOVED), -1, `the moved line, got: ${output}`);
    assert.deepStrictEqual(replaced(output), [], 'a changed name: is no customization');
    w.done();
  });

  test('an old checks.yml carrying the caller and a repo step running npm run build: the step named for hooks.ciSetup, then the file removed', () => {
    const w = trunkWorld();
    w.writeOld(OLD_WITH_BUILD);
    const output = w.heal();
    const named = replaced(output);
    assert.strictEqual(named.length, 1, `one line, got: ${named.join('\n')}`);
    assert.ok(named[0].includes(`checks.yml: replaced by the kit's caller; ${RUN_ADVICE}: `) && named[0].includes('npm run build'), `the step named, got: ${named[0]}`);
    assert.ok(!named[0].includes('workkit-checks.yml: '), `led by the old file's name, got: ${named[0]}`);
    const lines = output.split('\n');
    assert.ok(lines.indexOf(named[0]) < lineAt(output, MOVED), `named before the removal, got: ${output}`);
    assert.strictEqual(fs.existsSync(w.old), false, 'then removed');
    assert.strictEqual(w.read(), callerOn('trunk'), 'the caller beside it');
    w.done();
  });

  test('a checks.yml holding the repo\'s own CI and no caller: left byte for byte, the caller written beside it, one line naming it kept', () => {
    const w = trunkWorld();
    w.writeOld(OWN_CHECKS);
    const output = w.heal();
    assert.strictEqual(readFile(w.old), OWN_CHECKS, 'the repo\'s own suite as it was');
    assert.strictEqual(w.read(), callerOn('trunk'), `the caller beside it, got: ${output}`);
    const about = output.split('\n').filter((l) => l.includes('.github/workflows/checks.yml') || (l.includes('checks.yml: ') && !l.includes('workkit-checks.yml: ')));
    assert.strictEqual(about.length, 1, `one line about the repo's own file, got: ${output}`);
    assert.ok(about[0].trimEnd().endsWith(OWN_KEPT), `it names the file kept, got: ${about[0]}`);
    w.done();
  });

  test('the repo\'s own checks.yml under QUIET=1, as the session-start heal runs: the kept line still said, the run not flagged', () => {
    const w = trunkWorld();
    w.writeOld(OWN_CHECKS);
    const { code, output } = w.run({ QUIET: '1' });
    assert.notStrictEqual(lineAt(output, OWN_KEPT), -1, `the kept line, got: ${output}`);
    assert.strictEqual(code, 0, `exit 0, so the day's heal is done, got: ${output}`);
    w.done();
  });

  test('a checks.yml that is the kit\'s suite from before the caller: the caller written, the suite removed with its line, nothing named', () => {
    const w = trunkWorld();
    w.writeOld(OLD_CHECKS.replace('    branches: [main]\n', '    branches: [trunk]\n'));
    const output = w.heal();
    assert.strictEqual(w.read(), callerOn('trunk'), `the caller beside it, got: ${output}`);
    assert.strictEqual(fs.existsSync(w.old), false, `the old suite removed, got: ${output}`);
    assert.notStrictEqual(lineAt(output, SUITE_RETIRED), -1, `the removed line, got: ${output}`);
    assert.deepStrictEqual(replaced(output), [], 'the old template unchanged is no customization');
    w.done();
  });

  test('a suite from before the caller with a step of its own: the step named, led by checks.yml, then the suite removed', () => {
    const w = trunkWorld();
    w.writeOld(withSteps(OLD_CHECKS.replace('    branches: [main]\n', '    branches: [trunk]\n'), ['      - name: Build', '        run: npm run build']));
    const output = w.heal();
    const named = replaced(output);
    assert.strictEqual(named.length, 1, `one line, got: ${output}`);
    assert.ok(named[0].trimEnd().endsWith(` checks.yml: replaced by the kit's caller; ${RUN_ADVICE}: Build: npm run build`), `the step named, led by the old file's name, got: ${named[0]}`);
    assert.ok(output.split('\n').indexOf(named[0]) < lineAt(output, SUITE_RETIRED), `named before the removal, got: ${output}`);
    assert.strictEqual(fs.existsSync(w.old), false, 'then removed');
    w.done();
  });

  test('temp files an interrupted write left beside either name: each <name>.tmp.<pid> whose process is gone removed with a line; a live writer\'s and any other name left', () => {
    const w = trunkWorld();
    const dir = path.dirname(w.file);
    const gone = finishedPid();
    const strays = [`checks.yml.tmp.${gone}`, `workkit-checks.yml.tmp.${gone}`];
    const live = [`checks.yml.tmp.${process.pid}`, `workkit-checks.yml.tmp.${process.pid}`];
    const others = [...live, 'checks.yml.tmp.abc', 'checks.yml.tmp.12x', 'checks.yml.tmp.', 'checks.yml.bak', 'ci.yml.tmp.123', 'notes.txt'];
    w.write(callerOn('trunk'));
    for (const name of [...strays, ...others]) fs.writeFileSync(path.join(dir, name), 'half\n');
    const output = w.heal();
    for (const name of strays) {
      assert.strictEqual(fs.existsSync(path.join(dir, name)), false, `${name} removed, got: ${output}`);
      const line = `checks: removed .github/workflows/${name}, a temp file an interrupted write left`;
      assert.notStrictEqual(lineAt(output, line), -1, `its line, got: ${output}`);
    }
    assert.deepStrictEqual(fs.readdirSync(dir).sort(), [...others, 'workkit-checks.yml'].sort(), 'everything else as it was');
    w.done();
  });

  test('both files, workkit-checks.yml already the caller: the old one removed; a second run writes and removes nothing', () => {
    const w = trunkWorld();
    w.write(callerOn('trunk'));
    w.writeOld(retiredCallerOn('trunk'));
    const first = w.heal();
    assert.strictEqual(fs.existsSync(w.old), false, `the old name removed, got: ${first}`);
    const past = new Date('2001-01-01T00:00:00Z');
    fs.utimesSync(w.file, past, past);
    const second = w.heal();
    assert.strictEqual(w.read(), callerOn('trunk'), 'the caller as it was');
    assert.strictEqual(fs.statSync(w.file).mtimeMs, past.getTime(), `the caller never rewritten, got: ${second}`);
    assert.deepStrictEqual([lineAt(second, CREATED), lineAt(second, MOVED)], [-1, -1], `nothing created or removed, got: ${second}`);
    w.done();
  });

  test('a workkit-checks.yml with an added env: job setting: rewritten, and the setting named, led by workkit-checks.yml', () => {
    const w = trunkWorld();
    const edited = callerOn('trunk').replace('    secrets: inherit\n', '    secrets: inherit\n    env:\n      FOO: bar\n');
    assert.notStrictEqual(edited, callerOn('trunk'), 'the caller carries secrets: inherit to add after');
    w.write(edited);
    const output = w.heal();
    assert.strictEqual(w.read(), callerOn('trunk'), `the caller as the kit writes it, got: ${output}`);
    const named = replaced(output);
    assert.strictEqual(named.length, 1, `one line, got: ${named.join('\n')}`);
    assert.ok(named[0].includes('workkit-checks.yml: replaced by the kit\'s caller; this job setting is not kept: ') && named[0].includes('FOO=bar'), `the setting named, got: ${named[0]}`);
    w.done();
  });

  test('a customized copy with extra run: steps is replaced by the caller, one line per step advising ciSetup or ciPostInstall', () => {
    const w = trunkWorld();
    w.write(withSteps(OLD_CHECKS, [
      '      - name: Install Hugo',
      '        run: sudo snap install hugo',
      '      - name: Install ffmpeg',
      '        run: sudo apt-get install -y ffmpeg',
    ]));
    const output = w.heal();
    assertCaller(w.read(), output);
    const got = warnings(output);
    assert.strictEqual(got.length, 2, `one line per extra step, got: ${got.join('\n')}`);
    const line = (step) => `workkit-checks.yml: replaced by the kit's caller; ${RUN_ADVICE}: ${step}`;
    assert.ok(got[0].endsWith(line('Install Hugo: sudo snap install hugo')), `the Hugo step, got: ${got[0]}`);
    assert.ok(got[1].endsWith(line('Install ffmpeg: sudo apt-get install -y ffmpeg')), `the ffmpeg step, got: ${got[1]}`);
    w.done();
  });

  test('a caller that already matches is not written', () => {
    const w = trunkWorld();
    w.heal();
    const once = w.read();
    const past = new Date('2001-01-01T00:00:00Z');
    fs.utimesSync(w.file, past, past);
    const output = w.heal();
    assert.strictEqual(w.read(), once, 'the same bytes');
    assert.strictEqual(fs.statSync(w.file).mtimeMs, past.getTime(), `the file was never rewritten, got: ${output}`);
    assert.strictEqual(warnings(output).length, 0, 'and nothing to move');
    w.done();
  });

  test('a caller that already matches is compared before any temp file: a folder that takes no new file still heals clean', { skip: skipWithoutModes('a read-only folder does not stop a write') }, () => {
    const w = trunkWorld();
    w.heal();
    const once = w.read();
    const folder = path.dirname(w.file);
    fs.chmodSync(folder, 0o555);
    let output;
    try {
      output = w.heal();
    } finally {
      fs.chmodSync(folder, 0o755);
    }
    assert.strictEqual(w.read(), once, 'the same bytes');
    assert.strictEqual(output.includes('checks: could not'), false, `nothing was tried, so nothing failed, got: ${output}`);
    assert.deepStrictEqual(fs.readdirSync(folder), ['workkit-checks.yml'], 'and no temp file appeared');
    w.done();
  });

  test('a .github that is a file: the issue forms step says so, the heal goes on, the checks step says it could not write the caller, flags the run and leaves no temp file', () => {
    const w = trunkWorld();
    fs.writeFileSync(path.join(w.repo, '.github'), 'a file\n');
    const res = w.run();
    const lines = res.output.split('\n').map((l) => l.trimEnd());
    const forms = lines.findIndex((l) => l.endsWith('issue forms: could not write .github/ISSUE_TEMPLATE'));
    const checks = lines.findIndex((l) => l.endsWith('checks: could not write .github/workflows/workkit-checks.yml'));
    assert.notStrictEqual(forms, -1, `the issue forms step says it could not write its folder, got: ${res.output}`);
    assert.strictEqual(checks > forms, true, `then the checks step, later in the same heal, says it could not write the caller, got: ${res.output}`);
    assert.strictEqual(res.code, 1, `the run is flagged, got: ${res.output}`);
    const left = fs.readdirSync(w.repo, { recursive: true }).filter((p) => p.split(path.sep)[0] !== '.git' && p.includes('.tmp'));
    assert.deepStrictEqual(left, [], 'no temp file anywhere in the repo');
    assert.strictEqual(fs.readFileSync(path.join(w.repo, '.github'), 'utf8'), 'a file\n', 'and the file stands as it was');
    w.done();
  });

  test('a hand edit to the caller is overwritten by the next run', () => {
    const w = trunkWorld();
    w.heal();
    const once = w.read();
    const edited = once.replace('ci.yml@main', 'ci.yml@v9');
    assert.notStrictEqual(edited, once, `the caller names ci.yml@main to edit, got: ${once}`);
    w.write(edited);
    w.heal();
    assert.strictEqual(w.read(), once, 'the caller as the kit wrote it');
    w.done();
  });
});

describe('standards.js: the kit\'s own repo calls its workflows by local path', () => {
  const LOCAL = ['    uses: ./.github/workflows/ci.yml', '    uses: ./.github/workflows/release.yml'];

  test('the kit\'s checkout with no caller gets one whose checks and release jobs call ./.github/workflows/, never @main', () => {
    const w = trunkWorld({ kit: true });
    const output = w.heal();
    const lines = w.read().split('\n');
    assert.deepStrictEqual(lines.filter((l) => l.startsWith('    uses: ')), LOCAL, `the two uses: lines, got: ${output}`);
    assert.strictEqual(w.read().includes('@main'), false, 'no kit workflow at main');
    assert.notStrictEqual(lineAt(output, CREATED), -1, `the created line, got: ${output}`);
    w.done();
  });

  test('the kit\'s checkout holding the caller every other repo runs: rewritten to the local form, nothing named', () => {
    const w = trunkWorld({ kit: true });
    w.write(callerOn('trunk'));
    const output = w.heal();
    assert.strictEqual(w.read(), kitCallerOn('trunk'), `the kit's form, got: ${output}`);
    assert.deepStrictEqual(replaced(output), [], 'the @main lines are the kit\'s own, no customization');
    w.done();
  });

  test('the kit\'s local caller with an older header: rewritten, its local uses: lines no customization, so nothing named', () => {
    const w = trunkWorld({ kit: true });
    const older = kitCallerOn('trunk').replace(/^# workkit checks: /m, '# checks: ');
    assert.notStrictEqual(older, kitCallerOn('trunk'), 'the caller\'s header to change');
    w.write(older);
    const output = w.heal();
    assert.strictEqual(w.read(), kitCallerOn('trunk'), `the kit's form, got: ${output}`);
    assert.deepStrictEqual(replaced(output), [], 'nothing named');
    w.done();
  });

  test('a repo that is not the kit holding the local form: rewritten to @main, each local uses: named', () => {
    const w = trunkWorld();
    w.write(kitCallerOn('trunk'));
    const output = w.heal();
    assert.strictEqual(w.read(), callerOn('trunk'), `the caller every other repo runs, got: ${output}`);
    const named = replaced(output).map((l) => l.replace(/^.*?workkit-checks\.yml: /, ''));
    assert.deepStrictEqual(named, [
      'replaced by the kit\'s caller; this job setting is not kept: checks.uses: ./.github/workflows/ci.yml',
      'replaced by the kit\'s caller; this job setting is not kept: release.uses: ./.github/workflows/release.yml',
    ], 'a local workflow is the repo\'s own');
    w.done();
  });
});

describe('standards.js: every other customization a replaced copy held is named', () => {
  // The old template as a trunk repo held it, its push on its own default branch.
  const ON_TRUNK = OLD_CHECKS.replace('    branches: [main]\n', '    branches: [trunk]\n');
  // ON_TRUNK with `lines` put in after the first line equal to `anchor`.
  const after = (anchor, lines) => {
    const all = ON_TRUNK.split('\n');
    const at = all.indexOf(anchor);
    assert.ok(at >= 0, `the old template carries ${JSON.stringify(anchor)}`);
    return [...all.slice(0, at + 1), ...lines, ...all.slice(at + 1)].join('\n');
  };
  // ON_TRUNK with the line equal to `from` swapped for `lines`.
  const swapped = (from, lines) => after(from, lines).replace(`${from}\n`, '');
  const testRun = () => {
    const all = ON_TRUNK.split('\n');
    const from = all.indexOf('      - name: Test');
    const to = all.indexOf('  changelog:');
    return [...all.slice(0, from), '      - name: Test', '        run: npm run test:ci', ...all.slice(to)].join('\n');
  };
  const KINDS = [
    ['a kit step with its own command', testRun(),
      "the kit's own step runs in place of this one: Test: npm run test:ci"],
    ['setup-node reading a version file', swapped('          node-version: lts/*', ['          node-version-file: .nvmrc']),
      "the kit's own step runs in place of this one: actions/setup-node@v5: uses: actions/setup-node@v5 (with: node-version-file=.nvmrc)"],
    ['setup-node on a pinned version', swapped('          node-version: lts/*', ['          node-version: 20']),
      "the kit's own step runs in place of this one: actions/setup-node@v5: uses: actions/setup-node@v5 (with: node-version=20)"],
    ['an extra uses: step, said to be no step the kit\'s CI can run, its inputs said', withSteps(ON_TRUNK, ['      - uses: ruby/setup-ruby@v1', '        with:', "          ruby-version: '3.3'"]),
      `${USES_ADVICE}: ruby/setup-ruby@v1: uses: ruby/setup-ruby@v1 (with: ruby-version=3.3)`],
    ['job env', after('    runs-on: ubuntu-latest', ['    env:', '      CHROME_BIN: /usr/bin/chromium']),
      'this job setting is not kept: test.env: CHROME_BIN=/usr/bin/chromium'],
    ['a job timeout', after('    runs-on: ubuntu-latest', ['    timeout-minutes: 30']),
      'this job setting is not kept: test.timeout-minutes: 30'],
    ['job services', after('    runs-on: ubuntu-latest', ['    services:', '      postgres:', '        image: postgres:16']),
      'this job setting is not kept: test.services: postgres.image=postgres:16'],
    ['a matrix', after('    runs-on: ubuntu-latest', ['    strategy:', '      matrix:', '        node: [20, 22]']),
      'this job setting is not kept: test.strategy: matrix.node=[20, 22]'],
    ['top-level concurrency', after('    paths-ignore: [CHANGELOG.md]', ['', 'concurrency:', '  group: ci', '  cancel-in-progress: true']),
      'this workflow setting is not kept: concurrency: group=ci, cancel-in-progress=true'],
    ['a trigger beyond the template\'s', after('    paths-ignore: [CHANGELOG.md]', ['  workflow_dispatch:']),
      'this trigger is not kept: workflow_dispatch'],
    ['a push filter beyond the template\'s', after('    branches: [trunk]', ['    tags: [v*]']),
      'this trigger filter is not kept: push.tags: [v*]'],
    ['a push on a branch that is not the default', OLD_CHECKS,
      'this trigger filter is not kept: push.branches: [main]'],
    ['a push on the default branch and another, one per line', swapped('    branches: [trunk]', ['    branches:', '      - trunk', '      - release']),
      'this trigger filter is not kept: push.branches: [trunk, release]'],
    ['the retired kit clone step', withCloneStep(ON_TRUNK),
      'the kit no longer clones itself; a repo whose tests need WORKKIT_ENGINE sets it in hooks.ciSetup'],
  ];

  for (const [kind, body, line] of KINDS) {
    test(`${kind}: the caller replaces the copy, and one line names it`, () => {
      const w = trunkWorld();
      w.write(body);
      const output = w.heal();
      assertCaller(w.read(), output);
      const got = replaced(output);
      assert.strictEqual(got.length, 1, `one line, got: ${got.join('\n')}`);
      assert.ok(got[0].endsWith(`workkit-checks.yml: replaced by the kit's caller; ${line}`), `the line, got: ${got[0]}`);
      w.done();
    });
  }

  test('a push on exactly the default branch, as a flow list or one item, is no customization', () => {
    for (const body of [ON_TRUNK, swapped('    branches: [trunk]', ['    branches:', '      - trunk'])]) {
      const w = trunkWorld();
      w.write(body);
      const output = w.heal();
      assertCaller(w.read(), output);
      assert.deepStrictEqual(replaced(output), [], `nothing named, got: ${output}`);
      w.done();
    }
  });
});

describe('standards.js: a default branch nothing names', () => {
  test('no answer from GitHub and no origin/HEAD: the old caller stays, one warning names the fix, the run is flagged', () => {
    const repo = makeRepo();
    spawnSync('git', ['symbolic-ref', '--delete', 'refs/remotes/origin/HEAD'], { cwd: repo });
    const stub = makeGhStub();
    const old = retiredCallerOn('main');
    const file = path.join(repo, '.github', 'workflows', 'checks.yml');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, old);
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(readFile(file), old, 'the old caller as it was');
    const said = output.split('\n').filter((l) => l.includes('cannot tell the default branch'));
    assert.strictEqual(said.length, 1, `one warning, got: ${output}`);
    assert.ok(said[0].includes('git remote set-head origin -a'), `it names the fix, got: ${said[0]}`);
    assert.ok(output.includes('not fully standardized'), 'the run is flagged');
    cleanup(repo); cleanup(stub.dir);
  });

  test('no origin remote and a checks.yml carrying the caller: no caller written, the old one kept, no warning', () => {
    const repo = makeRepo({ remote: false });
    const stub = makeGhStub();
    const old = path.join(repo, '.github', 'workflows', 'checks.yml');
    fs.mkdirSync(path.dirname(old), { recursive: true });
    fs.writeFileSync(old, retiredCallerOn('main'));
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.ok(!fs.existsSync(path.join(repo, '.github', 'workflows', 'workkit-checks.yml')), 'no workkit-checks.yml');
    assert.strictEqual(readFile(old), retiredCallerOn('main'), 'the old caller as it was');
    assert.ok(output.includes('checks: no origin remote'), `a skip, got: ${output}`);
    assert.ok(!output.includes('cannot tell the default branch'), 'no warning');
    cleanup(repo); cleanup(stub.dir);
  });
});
