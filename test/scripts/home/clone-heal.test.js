// Tests for workflow/home/install.js: the clone's own heal, the labels and issue
// forms every other repo gets at a chat's first prompt. The shared prologue is ./helpers.js.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, run,
} = require('../../lib/harness');
const {
  SYSTEM_PATH, which, stubToolJs, joinPath,
} = require('../../lib/platform');
const { recordArgvJs, readArgv, fmtCalls } = require('../../lib/argv-log');
const { ISSUE_FORMAT } = require('../../lib/hooks-reach');
const {
  WORKFLOW_DIR, cleanup, git, mkRemote, mkWorld, runHomeSteps, mkKitCopy,
} = require('./helpers');

describe('workflow/home: the clone’s own heal', () => {
  // No session ever opens in the clone, so its heal is invoked here instead,
  // scoped to what makes a repo fileable into: labels and issue forms.
  // `seed` is committed on the remote beside its package.json.
  const cloned = (seed = {}) => {
    const world = mkWorld({
      login: 'owner',
      settings: { site: { repo: 'owner/workkit', publish: false, url: null } },
    });
    world.env.WORKKIT_HOME_REMOTE = mkRemote(world.root, { seed: { 'package.json': '{}\n', ...seed } });
    runHomeSteps(world, [['repo', 'clone', ['owner/workkit']]]);
    return world;
  };
  const heal = (world) => runHomeSteps(world, [['install', 'heal']]);
  const forms = ['bug', 'enhancement', 'idea', 'dump'];

  test('the home repo gets the labels and the forms, and they are pushed', () => {
    const world = cloned();
    const { code, out, err } = heal(world);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);

    const names = world.labels().map((l) => l.name);
    for (const label of ['status:inbox', 'type:idea']) {
      assert.ok(names.includes(label), `${label} was created on the home repo, got: ${names.join(', ')}`);
    }
    const manifest = JSON.parse(fs.readFileSync(path.join(WORKFLOW_DIR, 'labels.json'), 'utf8'));
    const wanted = Object.entries(manifest.groups)
      .flatMap(([group_, spec]) => Object.keys(spec.values).map((v) => `${group_}:${v}`));
    assert.strictEqual(names.length, wanted.length, 'the whole manifest, not a subset');
    const inbox = world.labels().find((l) => l.name === 'status:inbox');
    assert.strictEqual(inbox.description, manifest.groups.status.values.inbox.description, 'with the manifest’s own description');

    for (const form of forms) {
      assert.ok(fs.existsSync(path.join(world.tower, '.github', 'ISSUE_TEMPLATE', `${form}.md`)), `${form}.md landed in the clone`);
    }

    // The forms are files, so they are committed and pushed: a template only
    // this machine can see applies to nothing filed from a phone.
    const check = path.join(world.root, 'check');
    spawnSync('git', ['clone', '-q', world.env.WORKKIT_HOME_REMOTE, check], { encoding: 'utf8' });
    assert.ok(fs.existsSync(path.join(check, '.github', 'ISSUE_TEMPLATE', 'idea.md')), 'the push landed the forms');
    const subject = spawnSync('git', ['-C', world.tower, 'log', '-1', '--pretty=%s'], { encoding: 'utf8' }).stdout.trim();
    assert.strictEqual(subject, 'chore(home): install the issue templates', 'in a commit that says what it is');
    cleanup(world.root);
  });

  test('case 34: a home repo with an old form gets the new one, committed and pushed', () => {
    const rel = '.github/ISSUE_TEMPLATE/bug.md';
    const old = '---\nname: Bug\nlabels: status:inbox, type:bug\n---\n\n## Description\n\n## Spec\n\nNone needed: small item.\n';
    const world = cloned({ [rel]: old });
    const { code, out, err } = heal(world);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    const pushed = git(world.env.WORKKIT_HOME_REMOTE, 'show', `main:${rel}`).stdout;
    assert.deepStrictEqual(pushed.split('\n').filter((line) => line.startsWith('## ')), ['## Problem', '## Reproduce', '## Solution', '## Done', '## Decisions'], 'the remote holds the new form');
    assert.strictEqual(fs.readFileSync(path.join(world.tower, ...rel.split('/')), 'utf8'), pushed, 'as the clone does');
    cleanup(world.root);
  });

  test('the heal starts standards.js --home with the running node: no bash of the kit and no node by name', () => {
    const world = cloned();
    // A bash and a node first on PATH, each recording its start, then handing it to the real one.
    const starts = mkTmp('heal-starts-');
    const logOf = (name) => path.join(starts, `${name}.log`);
    for (const [name, real] of [['bash', which('bash', SYSTEM_PATH)], ['node', process.execPath]]) {
      stubToolJs(starts, name, [
        recordArgvJs(JSON.stringify(logOf(name))),
        `const res = require('child_process').spawnSync(${JSON.stringify(real)}, process.argv.slice(2), { stdio: 'inherit' });`,
        'process.exit(res.status === null ? 1 : res.status);',
      ].join('\n'));
    }
    const { code, out, err } = heal({ ...world, env: { ...world.env, PATH: joinPath(starts, world.env.PATH) } });
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    assert.strictEqual(world.labels().some((l) => l.name === 'status:inbox'), true, `the heal ran: the labels were made, got: ${out}${err}`);
    // The world's own stand-ins are Node, so any bash start at all is the kit's.
    assert.strictEqual(fmtCalls(readArgv(logOf('bash'))), fmtCalls([]), 'no bash was started');
    const byName = readArgv(logOf('node')).filter((argv) => argv.some((a) => /standards\.(js|sh)$/.test(a)));
    assert.strictEqual(fmtCalls(byName), fmtCalls([]), 'and the engine was never started by a node found on PATH');
    cleanup(world.root);
  });

  test('a second heal writes nothing, commits nothing and pushes nothing', () => {
    const world = cloned();
    heal(world);
    const head = spawnSync('git', ['-C', world.tower, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout;
    const before = world.ghCalls().length;
    const body = fs.readFileSync(path.join(world.tower, '.github', 'ISSUE_TEMPLATE', 'bug.md'), 'utf8');

    // Every git the second heal spawns is traced, rather than the result
    // inferred: an empty commit and a push with nothing to send both leave the
    // same repo behind.
    const trace = path.join(world.root, 'git-trace.log');
    world.env.GIT_TRACE = trace;
    const { code, out } = heal(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    const traced = fs.existsSync(trace) ? fs.readFileSync(trace, 'utf8') : '';
    assert.match(traced, /built-in: git /, 'the trace recorded the run');
    assert.doesNotMatch(traced, /built-in: git (commit|push)\b/, `nothing was committed or pushed: ${traced.split('\n').filter((l) => /git (commit|push)/.test(l)).join(' | ')}`);
    assert.strictEqual(spawnSync('git', ['-C', world.tower, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout, head, 'the clone is exactly where the first run left it');
    assert.strictEqual(fs.readFileSync(path.join(world.tower, '.github', 'ISSUE_TEMPLATE', 'bug.md'), 'utf8'), body, 'and the kit’s own form stands as it was');

    const second = world.ghCalls().slice(before).map((c) => c.join(' '));
    assert.ok(second.some((c) => c.startsWith('label list')), `it still diffs the labels: ${fmtCalls(world.ghCalls())}`);
    assert.ok(!second.some((c) => c.startsWith('label create') || c.startsWith('label edit')), `and finds nothing to create or correct: ${second.join(' | ')}`);
    cleanup(world.root);
  });

  test('a commit stranded by a failed push is pushed by the next heal', () => {
    // One morning the push fails: the commit stays local and the warning names
    // it. The next heal treats ahead-of-origin as a change, so the forms the
    // home repo needs are never stranded behind one bad morning.
    const world = cloned();
    const remote = world.env.WORKKIT_HOME_REMOTE;
    fs.renameSync(remote, `${remote}.away`);
    const first = heal(world);
    assert.strictEqual(first.code, 0, `the morning carries on: ${first.out}${first.err}`);
    assert.match(`${first.out}${first.err}`, /could not push/, `the failed push is named, got: ${first.out}${first.err}`);
    fs.renameSync(`${remote}.away`, remote);

    const { code, out, err } = heal(world);
    assert.strictEqual(code, 0, `exit 0: ${out}${err}`);
    const check = path.join(world.root, 'check-stranded');
    spawnSync('git', ['clone', '-q', remote, check], { encoding: 'utf8' });
    assert.ok(fs.existsSync(path.join(check, '.github', 'ISSUE_TEMPLATE', 'idea.md')), 'the stranded templates commit landed on the remote');
    cleanup(world.root);
  });

  test('no clone is a named warning, and the morning carries on', () => {
    const world = mkWorld({
      login: 'owner',
      settings: { site: { repo: 'owner/workkit', publish: false, url: null } },
    });
    // A step after the heal, so the caller running on is a step that ran.
    const { answers, out } = runHomeSteps(world, [['install', 'heal'], ['options', 'homeState']]);
    assert.match(out, /nothing is cloned at .*tower/, `it names the missing clone, got: ${out}`);
    assert.match(out, /not healed/, 'and what went unhealed is named');
    assert.strictEqual(answers.length, 2, `a heal that cannot run never stops its caller: ${JSON.stringify(answers)}`);
    assert.ok(!world.ghCalls().some((c) => c[0] === 'label'), 'nothing was asked of GitHub');
    cleanup(world.root);
  });

  test('an ordinary repo is refused: the mode heals the clone and nothing else', () => {
    // The participation gate is not bypassed but inverted: --home writes into
    // the tower clone only, so it can never touch a repo that never said yes.
    const world = cloned();
    const other = path.join(world.root, 'other');
    fs.mkdirSync(other, { recursive: true });
    spawnSync('git', ['init', '-q', other], { encoding: 'utf8' });
    const res = run(process.execPath, [path.join(WORKFLOW_DIR, 'standards.js'), '--home', other], { env: world.env });
    assert.strictEqual(res.status, 1, 'it refuses');
    assert.match(res.stderr, /not the tower clone/, `and says why, got: ${res.stderr}`);
    assert.ok(!fs.existsSync(path.join(other, '.github')), 'nothing was written into it');
    cleanup(world.root);
  });

  // The forms are built from the definition of the world's kit, read the way the
  // runner is: HEAD's copy when a repo tracks the kit, the folder itself when none does.
  const headingsOf = (world) => fs.readFileSync(path.join(world.tower, '.github', 'ISSUE_TEMPLATE', 'bug.md'), 'utf8')
    .split('\n').filter((line) => line.startsWith('## '));
  /** Renames ## Done in the definition of the world's kit folder, committing nothing. */
  const renameDone = (world) => {
    const file = path.join(world.env.WORKKIT_KIT_DIR, ISSUE_FORMAT);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replaceAll('## Done', '## Finished'));
  };

  test('a git-backed kit: a heading renamed in the definition and not committed is not healed in, the committed one is', () => {
    const world = cloned();
    renameDone(world);
    const { code, out } = heal(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    assert.deepStrictEqual(headingsOf(world), ['## Problem', '## Reproduce', '## Solution', '## Done', '## Decisions']);
    cleanup(world.root);
  });

  test('a kit copy no repo tracks: the folder is the source, and one heading renamed in its definition changes the forms', () => {
    const world = cloned();
    world.env.WORKKIT_KIT_DIR = mkKitCopy(world.root);
    renameDone(world);
    const { code, out } = heal(world);
    assert.strictEqual(code, 0, `exit 0: ${out}`);
    assert.deepStrictEqual(headingsOf(world), ['## Problem', '## Reproduce', '## Solution', '## Finished', '## Decisions']);
    cleanup(world.root);
  });

  test('a kit a repo tracks but HEAD lacks heals nothing, says so, and carries on', () => {
    // The kit folder is staged in a repo whose only commit holds none of it, so
    // the committed tree cannot be exported.
    const world = cloned();
    const holder = path.join(world.root, 'holder');
    const kit = mkKitCopy(holder, 'kit');
    fs.writeFileSync(path.join(holder, 'README.md'), '# not the kit\n');
    git(holder, 'init', '-q', '-b', 'main');
    git(holder, 'add', 'README.md');
    const res = git(holder, '-c', 'user.name=kit', '-c', 'user.email=kit@localhost', 'commit', '-q', '-m', 'chore: a readme');
    assert.strictEqual(res.status, 0, `the holder committed: ${res.stderr}`);
    git(holder, 'add', 'kit');
    world.env.WORKKIT_KIT_DIR = kit;
    const head = git(world.tower, 'rev-parse', 'HEAD').stdout;
    const before = world.ghCalls().length;

    const { code, out } = heal(world);
    assert.strictEqual(code, 0, `a heal that cannot run never stops its caller: ${out}`);
    assert.ok(out.includes('labels and issue templates were not healed'), `it names what went unhealed, got: ${out}`);
    assert.ok(!fs.existsSync(path.join(world.tower, '.github', 'ISSUE_TEMPLATE')), 'no form was written');
    assert.strictEqual(git(world.tower, 'rev-parse', 'HEAD').stdout, head, 'and nothing was committed');
    const calls = world.ghCalls().slice(before).map((c) => c.join(' '));
    assert.ok(!calls.some((c) => c.startsWith('label create') || c.startsWith('label edit')), `and no label was written, got: ${calls.join(' | ')}`);
    cleanup(world.root);
  });
});
