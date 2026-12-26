// Tests for standards.js: the kit-owned caller at .github/workflows/workkit-checks.yml,
// a job calling the kit's reusable ci.yml and, on a push alone, one calling its
// release.yml (by local path in the kit's own repo), rewritten whenever it differs, the
// repo's default branch filled in, each customization named, and the temp files an
// interrupted write of it left removed.

const path = require('path');
const fs = require('fs');
const { spawnSync, skipWithoutModes } = require('../../lib/platform');
const assert = require('node:assert/strict');
const { describe, test } = require('../../lib/harness');
const { block, inlineValue, listValue, isContent } = require('../../lib/workflow-yaml');
const {
  withJob, callerOn, kitCallerOn, OLDER_CALLER,
} = require('../../lib/checks-template');
const {
  cleanup, makeRepo, kitRepo, makeGhStub, readFile, runScript, finishedPid,
} = require('./helpers');

const USES = 'itw-creative-works/workkit/.github/workflows/ci.yml@main';
const RELEASE_USES = 'itw-creative-works/workkit/.github/workflows/release.yml@main';
// The heal's advice for a repo's own step it replaced: a run: step, then a uses: step.
const RUN_ADVICE = 'move this step into hooks.beforeInstall, or into hooks.afterInstall when it needs the installed packages';
const USES_ADVICE = 'a uses: step cannot run in the kit\'s CI; do its work as a command in hooks.beforeInstall or hooks.afterInstall';
// The heal's line for the caller written fresh.
const CREATED = 'checks: created .github/workflows/workkit-checks.yml, the kit\'s caller; commit it so it runs on every pull request and push';
// The heal's line for the build job withJob puts in, a job the caller does not keep.
const BUILD_JOB = 'this job setting is not kept: build.runs-on: ubuntu-latest';

/**
 * A participating repo whose default branch is trunk wherever the heal may ask:
 * GitHub's answer, origin's HEAD and the local HEAD. `file` is the caller; `kit`
 * makes it the kit's own checkout (kitRepo).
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
  const write = (body) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  };
  const run = (env) => runScript(repo, { pathPrefix: stub.binDir, env });
  const heal = () => run().output;
  const done = () => { cleanup(repo); cleanup(stub.dir); };
  return {
    repo, file, write, run, heal, read: () => readFile(file), done,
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
// The lines naming a customization the caller replaced.
const replaced = (output) => output.split('\n').filter((l) => l.includes('workkit-checks.yml: replaced by the kit\'s caller; '));
// Each of those lines from its reason on.
const reasons = (output) => replaced(output).map((l) => l.replace(/^.*?workkit-checks\.yml: replaced by the kit's caller; /, '').trimEnd());

describe('standards.js: the workkit-checks.yml caller', () => {
  test('a repo with an origin, a default branch and no workflow gets the rendered caller, and the created line', () => {
    const w = trunkWorld();
    const output = w.heal();
    assert.strictEqual(w.read(), callerOn('trunk'), `the caller rendered for trunk, got: ${output}`);
    assertCaller(w.read(), output);
    assert.notStrictEqual(lineAt(output, CREATED), -1, `the created line, got: ${output}`);
    w.done();
  });

  test('temp files an interrupted write left beside the caller: each <name>.tmp.<pid> whose process is gone removed with a line; a live writer\'s and any other name left', () => {
    const w = trunkWorld();
    const dir = path.dirname(w.file);
    const gone = finishedPid();
    const stray = `workkit-checks.yml.tmp.${gone}`;
    const others = [`workkit-checks.yml.tmp.${process.pid}`, 'workkit-checks.yml.tmp.abc', 'workkit-checks.yml.tmp.12x', 'workkit-checks.yml.tmp.', 'workkit-checks.yml.bak', 'ci.yml.tmp.123', 'notes.txt'];
    w.write(callerOn('trunk'));
    for (const name of [stray, ...others]) fs.writeFileSync(path.join(dir, name), 'half\n');
    const output = w.heal();
    assert.strictEqual(fs.existsSync(path.join(dir, stray)), false, `${stray} removed, got: ${output}`);
    const line = `checks: removed .github/workflows/${stray}, a temp file an interrupted write left`;
    assert.notStrictEqual(lineAt(output, line), -1, `its line, got: ${output}`);
    assert.deepStrictEqual(fs.readdirSync(dir).sort(), [...others, 'workkit-checks.yml'].sort(), 'everything else as it was');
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

  test('a customized copy with a job of extra run: steps is replaced by the caller, one line per step advising beforeInstall or afterInstall', () => {
    const w = trunkWorld();
    w.write(withJob(callerOn('trunk'), [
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

  test('a caller a Windows checkout gave \\r\\n line ends is the kit\'s: not written, and no line of it named as the repo\'s own', () => {
    const w = trunkWorld();
    w.heal();
    const checkedOut = w.read().replaceAll('\n', '\r\n');
    w.write(checkedOut);
    const output = w.heal();
    assert.strictEqual(w.read(), checkedOut, `the file was never rewritten, got: ${output}`);
    assert.strictEqual(warnings(output).length, 0, 'and nothing to move');
    w.done();
  });

  test('a caller that already matches is compared before any temp file:a folder that takes no new file still heals clean', { skip: skipWithoutModes('a read-only folder does not stop a write') }, () => {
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
    assert.deepStrictEqual(reasons(output), [
      'this job setting is not kept: checks.uses: ./.github/workflows/ci.yml',
      'this job setting is not kept: release.uses: ./.github/workflows/release.yml',
    ], 'a local workflow is the repo\'s own');
    w.done();
  });
});

describe('standards.js: every other customization a replaced copy held is named', () => {
  // The caller as a trunk repo holds it, its push on its own default branch.
  const ON_TRUNK = callerOn('trunk');
  // ON_TRUNK with `lines` put in after the first line equal to `anchor`.
  const after = (anchor, lines) => {
    const all = ON_TRUNK.split('\n');
    const at = all.indexOf(anchor);
    assert.ok(at >= 0, `the caller carries ${JSON.stringify(anchor)}`);
    return [...all.slice(0, at + 1), ...lines, ...all.slice(at + 1)].join('\n');
  };
  // ON_TRUNK with the line equal to `from` swapped for `lines`.
  const swapped = (from, lines) => after(from, lines).replace(`${from}\n`, '');
  const KINDS = [
    ['a job of the repo\'s own running a command', withJob(ON_TRUNK, ['      - name: Build', '        run: npm run build']),
      [BUILD_JOB, `${RUN_ADVICE}: Build: npm run build`]],
    ['a uses: step, said to be no step the kit\'s CI can run, its inputs said', withJob(ON_TRUNK, ['      - uses: ruby/setup-ruby@v1', '        with:', "          ruby-version: '3.3'"]),
      [BUILD_JOB, `${USES_ADVICE}: ruby/setup-ruby@v1: uses: ruby/setup-ruby@v1 (with: ruby-version=3.3)`]],
    ['a job timeout', after('    secrets: inherit', ['    timeout-minutes: 30']),
      ['this job setting is not kept: checks.timeout-minutes: 30']],
    ['job services', after('    secrets: inherit', ['    services:', '      postgres:', '        image: postgres:16']),
      ['this job setting is not kept: checks.services: postgres.image=postgres:16']],
    ['a matrix', after('    secrets: inherit', ['    strategy:', '      matrix:', '        node: [20, 22]']),
      ['this job setting is not kept: checks.strategy: matrix.node=[20, 22]']],
    ['top-level concurrency', after('    branches: [trunk]', ['', 'concurrency:', '  group: ci', '  cancel-in-progress: true']),
      ['this workflow setting is not kept: concurrency: group=ci, cancel-in-progress=true']],
    ['a trigger beyond the caller\'s', after('    branches: [trunk]', ['  workflow_dispatch:']),
      ['this trigger is not kept: workflow_dispatch']],
    ['a push filter beyond the caller\'s', after('    branches: [trunk]', ['    tags: [v*]']),
      ['this trigger filter is not kept: push.tags: [v*]']],
    ['a push on a branch that is not the default', callerOn('main'),
      ['this trigger filter is not kept: push.branches: [main]']],
    ['a push on the default branch and another, one per line', swapped('    branches: [trunk]', ['    branches:', '      - trunk', '      - release']),
      ['this trigger filter is not kept: push.branches: [trunk, release]']],
  ];

  for (const [kind, body, lines] of KINDS) {
    test(`${kind}: the caller replaces the copy, and each line names it`, () => {
      const w = trunkWorld();
      w.write(body);
      const output = w.heal();
      assertCaller(w.read(), output);
      assert.deepStrictEqual(reasons(output), lines, `the lines, got: ${output}`);
      w.done();
    });
  }

  test('a push on exactly the default branch, one item per line, is no customization', () => {
    const w = trunkWorld();
    w.write(swapped('    branches: [trunk]', ['    branches:', '      - trunk']));
    const output = w.heal();
    assertCaller(w.read(), output);
    assert.deepStrictEqual(replaced(output), [], `nothing named, got: ${output}`);
    w.done();
  });
});

describe('standards.js: a default branch nothing names', () => {
  test('no answer from GitHub and no origin/HEAD: an older caller stays, one warning names the fix, the run is flagged', () => {
    const repo = makeRepo();
    spawnSync('git', ['symbolic-ref', '--delete', 'refs/remotes/origin/HEAD'], { cwd: repo });
    const stub = makeGhStub();
    const file = path.join(repo, '.github', 'workflows', 'workkit-checks.yml');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, OLDER_CALLER);
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(readFile(file), OLDER_CALLER, 'the older caller as it was');
    const said = output.split('\n').filter((l) => l.includes('cannot tell the default branch'));
    assert.strictEqual(said.length, 1, `one warning, got: ${output}`);
    assert.ok(said[0].includes('git remote set-head origin -a'), `it names the fix, got: ${said[0]}`);
    assert.ok(output.includes('not fully standardized'), 'the run is flagged');
    cleanup(repo); cleanup(stub.dir);
  });

  test('no origin remote and an older caller: left as it was, a skip, no warning', () => {
    const repo = makeRepo({ remote: false });
    const stub = makeGhStub();
    const file = path.join(repo, '.github', 'workflows', 'workkit-checks.yml');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, OLDER_CALLER);
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(readFile(file), OLDER_CALLER, 'the older caller as it was');
    assert.ok(output.includes('checks: no origin remote'), `a skip, got: ${output}`);
    assert.ok(!output.includes('cannot tell the default branch'), 'no warning');
    cleanup(repo); cleanup(stub.dir);
  });
});
