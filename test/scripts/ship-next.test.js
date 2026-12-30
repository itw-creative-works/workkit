// Tests for workflow/ship/next.js, the next-step program, run from a real repo on the ship world:
// it takes one request, `{ folder }`, and prints one JSON line, `{ line }`, naming the first stage still pending
// (commit, push, release, then the batch in hand to build or a batch to plan from the open issues no batch
// holds, one gh issue list asked at each run, a fixture gh's here) and the later stages the repo has, null when
// nothing is pending; a gh with no list leaves the plan step out, exit 0; a package.json that does not parse is
// one `next:` line on stderr and exit 1. The line on its own: test/hooks/next.test.js; the hook that runs it:
// test/mods/next.test.ts.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, SPAWN_TIMEOUT,
} = require('../lib/harness');
const { RUN_JS, spawnSync, stubToolJs, joinPath } = require('../lib/platform');
const { makeGhStub, ghCalls } = require('../lib/gh-stub');
const { KIT, mkShipWorld, dirty } = require('../lib/ship-world');
const { workFolder } = require('../../hooks/mods/work.js');

const NEXT = path.join(KIT, 'workflow', 'ship', 'next.js');
const DEPLOY = { deploy: 'node mark.js deploy' };

/** `node <...flags> workflow/ship/next.js <...args>` from `cwd`: its exit code, stdout and stderr. */
const nextRun = (w, args, cwd = w.repo, flags = []) => {
  const res = spawnSync(process.execPath, [...flags, NEXT, ...args], {
    cwd, env: w.env, encoding: 'utf8', timeout: SPAWN_TIMEOUT,
  });
  assert.notStrictEqual(res.status, null, `next.js finished (no timeout, no signal): ${res.error || ''}`);
  return { code: res.status, out: res.stdout || '', err: res.stderr || '' };
};

// What the hooks ask in a chat that holds no work folder.
const NO_FOLDER = { folder: null };

/** nextRun handed `request`, NO_FOLDER unless given. */
const nextOf = (w, request = NO_FOLDER, cwd = w.repo) => nextRun(w, [JSON.stringify(request)], cwd);

/** The line the program answered `request` with (nextOf), asserting one JSON line of `{ line }`, exit 0 and nothing on stderr. */
const answerOf = (w, request, cwd) => {
  const { code, out, err } = nextOf(w, request, cwd);
  assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
  assert.strictEqual(err, '', 'nothing on stderr');
  assert.match(out, /^\{.*\}\n$/, 'one JSON line');
  const { line, ...rest } = JSON.parse(out);
  assert.deepStrictEqual(rest, {}, 'the line alone');
  return line;
};

/** The line in a chat holding the work folder `folder`, none unless given. */
const lineOf = (w, folder = null) => answerOf(w, { folder });

/** A commit of `rel` with `subject`. */
const commit = (w, rel, subject) => {
  w.write(rel, `# ${rel}\n`);
  w.git('add', rel);
  w.git('commit', '-q', '-m', subject);
};

describe('ship next: the line', () => {
  test('4 changed files, a version and a deploy script: Next: commit (4 files changed), then push, release, deploy', () => {
    const w = mkShipWorld({ scripts: DEPLOY });
    w.write('index.js', 'module.exports = 2;\n');
    for (const rel of ['a.md', 'sub/b.md', 'sub/c.md']) dirty(w, rel);
    assert.strictEqual(lineOf(w), 'Next: commit (4 files changed), then push, release, deploy');
  });

  test('a clean tree 2 commits ahead of origin, a version and no deploy script: Next: push (2 commits), then release', () => {
    const w = mkShipWorld();
    commit(w, 'a.md', 'docs: add a');
    commit(w, 'b.md', 'docs: add b');
    assert.strictEqual(lineOf(w), 'Next: push (2 commits), then release');
  });

  test('a clean tree on a branch origin lacks: the push is named as a new branch', () => {
    const w = mkShipWorld();
    w.git('switch', '-q', '-c', 'topic');
    assert.strictEqual(lineOf(w), 'Next: push (new branch), then release');
  });

  test('a clean, pushed tree with 3 work commits past chore(release): 1.2.0 and a deploy script: Next: release (3 unreleased commits), then deploy', () => {
    const w = mkShipWorld({ version: '1.2.0', released: [], scripts: DEPLOY });
    w.git('commit', '-q', '--allow-empty', '-m', 'chore(release): 1.2.0');
    commit(w, 'a.md', 'fix: one');
    commit(w, 'b.md', 'feat: two');
    commit(w, 'c.md', 'docs: three');
    w.git('push', '-q');
    assert.strictEqual(lineOf(w), 'Next: release (3 unreleased commits), then deploy');
  });

  test('no version file: clean and pushed with work commits, no line; 1 changed file, Next: commit (1 file changed), then push', () => {
    const pkg = { name: 'fixture', private: true, scripts: { test: 'node mark.js test' } };
    const w = mkShipWorld({ files: { 'package.json': `${JSON.stringify(pkg, null, 2)}\n` } });
    commit(w, 'a.md', 'docs: add a');
    w.git('push', '-q');
    assert.strictEqual(lineOf(w), null, 'nothing pending that the repo has a step for');
    dirty(w);
    assert.strictEqual(lineOf(w), 'Next: commit (1 file changed), then push');
  });

  test('a pull-request ship: the release commit on the branch, then the merge commit on main: nothing to release, no line', () => {
    const w = mkShipWorld();
    w.git('switch', '-q', '-c', 'topic');
    commit(w, 'a.md', 'feat: add a');
    w.git('commit', '-q', '--allow-empty', '-m', 'chore(release): 1.2.0');
    w.git('switch', '-q', '-');
    w.git('merge', '-q', '--no-ff', '-m', 'feat: add a (#1)', 'topic');
    w.git('push', '-q');
    assert.strictEqual(lineOf(w), null, 'the merge commit is no work a release would carry');
  });

  test('changes only under the ship\'s own state folder, left unignored: no commit step, the release of the 1 work commit past 1.1.0 is first', () => {
    const w = mkShipWorld({ files: { '.gitignore': null } });
    w.write('.workkit/state/ship.json', '{}\n');
    assert.strictEqual(lineOf(w), 'Next: release (1 unreleased commit)');
  });

  test('a tracked file moved and its new path added with -N, a rename in the working-tree column: 1 file changed', () => {
    const w = mkShipWorld();
    fs.renameSync(path.join(w.repo, 'index.js'), path.join(w.repo, 'moved.js'));
    w.git('add', '-N', 'moved.js');
    assert.strictEqual(lineOf(w), 'Next: commit (1 file changed), then push, release');
  });

  test('a repo with no origin remote and 2 work commits past its release: the push is no step, the release is first; 1 changed file, no push in the tail', () => {
    const w = mkShipWorld();
    w.git('remote', 'remove', 'origin');
    commit(w, 'a.md', 'docs: add a');
    assert.strictEqual(lineOf(w), 'Next: release (2 unreleased commits)', 'clean');
    dirty(w);
    assert.strictEqual(lineOf(w), 'Next: commit (1 file changed), then release', 'one change');
  });

  test('a fresh repo with no commit and no remote: no line', () => {
    const w = mkShipWorld();
    const fresh = mkTmp('next-fresh-');
    const init = spawnSync('git', ['init', '-q', fresh], { env: w.env, encoding: 'utf8' });
    assert.strictEqual(init.status, 0, `git init: ${init.stderr}`);
    assert.strictEqual(answerOf(w, NO_FOLDER, fresh), null);
  });

  test('a clean, pushed tree whose newest commit is a release commit: no line', () => {
    const w = mkShipWorld();
    w.git('commit', '-q', '--allow-empty', '-m', 'chore(release): 1.1.1');
    w.git('push', '-q');
    assert.strictEqual(lineOf(w), null);
  });

  test('a package.json that does not parse: exit 1, one next: line on stderr and nothing on stdout', () => {
    const w = mkShipWorld();
    w.write('package.json', '{ not json\n');
    const { code, out, err } = nextOf(w);
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.match(err.trim(), /^next: the root package\.json of \S+ does not parse as JSON$/, 'the one stderr line');
    assert.strictEqual(out, '', 'no line');
  });

  test('run outside a git repo: exit 1 and stderr opening with next:, never a Node.js crash report', () => {
    const w = mkShipWorld();
    const { code, out, err } = nextOf(w, NO_FOLDER, mkTmp('next-outside-'));
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.match(err.trim(), /^next: /, `stderr opens with next:, got: ${err}`);
    assert.doesNotMatch(err, /Node\.js/, 'no crash report');
  });

  /** Holds each of `calls`, one run's arguments each, to exit 2 with nothing on stdout and one line on stderr, `line`. */
  const refused = (w, calls, line) => {
    for (const args of calls) {
      const { code, out, err } = nextRun(w, args);
      assert.deepStrictEqual([code, out], [2, ''], `${JSON.stringify(args)}: ${err}`);
      assert.match(err.trim(), line, JSON.stringify(args));
    }
  };

  test('a request that does not read (null, a path that is no work folder, a second argument): its usage line, exit 2, nothing on stdout', () => {
    const w = mkShipWorld();
    refused(w, [['null'], [w.repo], [JSON.stringify(NO_FOLDER), 'more']], /^next: usage: next\.js .*$/);
  });

  test('called with the bare work folder or with nothing, as a chat holding older hooks calls it: a line naming /reload-plugins, not the usage, exit 2', () => {
    const w = mkShipWorld();
    refused(w, [[], [workFolder(w.repo, 'naming')]], /^next: (?!usage).*older hooks.*\/reload-plugins.*$/);
  });
});

describe('ship next: the work after the ship', () => {
  const SLUG = 'acme/app';
  const held = (...numbers) => numbers.map((number) => ({ repo: SLUG, number }));

  /** Work folder `work`: a session.md, and a plan of one batch named `name` at `status` holding `numbers`. */
  const planIn = (w, work, name, status, ...numbers) => {
    w.write(`.workkit/state/${work}/session.md`, `# Session\n\n## Active\n- #${numbers[0]}: the ${work} work\n`);
    w.write(`.workkit/state/${work}/batch.json`, `${JSON.stringify({
      batches: [{
        id: '00000000-0000-4000-8000-000000000001', name, description: 'the batch the work line names here', status, issues: held(...numbers),
      }],
    }, null, 2)}\n`);
  };

  /** The chat's plan, in work folder `naming`: one batch named `name` at `status` holding `numbers`. */
  const planOne = (w, name, status, ...numbers) => planIn(w, 'naming', name, status, ...numbers);

  /** The work folder planOne fills. */
  const NAMING = (w) => workFolder(w.repo, 'naming');

  /** The world's repo on GitHub as SLUG, its `upstream` remote, so gh acts on it; origin stays the local one. */
  const onGitHub = (w) => w.git('config', 'remote.upstream.url', `https://github.com/${SLUG}.git`);

  /** gh's `issue list` answer of `labelled`, each `[number, ...labels]`. */
  const listOf = (labelled) => labelled.map(([number, ...labels]) => ({ number, labels: labels.map((name) => ({ name })) }));

  /** A fixture gh (makeGhStub of `opts`) first on the world's PATH, ahead of an earlier one. */
  const ghStubbed = (w, opts) => {
    onGitHub(w);
    const stub = makeGhStub(opts);
    w.env = { ...w.env, PATH: joinPath(stub.binDir, w.env.PATH) };
    return stub;
  };

  /** A fixture gh first on the world's PATH, its `issue list` answered with `labelled`. */
  const ghListing = (w, ...labelled) => ghStubbed(w, { list: listOf(labelled) });

  /** A gh first on the world's PATH running `source`, in its own folder. */
  const ghRunning = (w, source) => {
    onGitHub(w);
    const bin = mkTmp('ship-next-gh-');
    stubToolJs(bin, 'gh', source);
    w.env = { ...w.env, PATH: joinPath(bin, w.env.PATH) };
  };

  /** Nothing left to ship: the work commit released and pushed. */
  const shipped = (w) => {
    w.git('commit', '-q', '--allow-empty', '-m', 'chore(release): 1.1.1');
    w.git('push', '-q');
  };

  test('batch 1 building and open issues listed, with 1 changed file: the ship stages, then the build of batch 1', () => {
    const w = mkShipWorld();
    planOne(w, 'naming pass', 'building', 12);
    const stub = ghListing(w, [12, 'status:building'], [20, 'status:inbox'], [21, 'status:specced']);
    dirty(w);
    assert.strictEqual(lineOf(w, NAMING(w)), 'Next: commit (1 file changed), then push, release, then build batch 1 (naming pass)');
    assert.deepStrictEqual(ghCalls(stub), [], 'a batch in hand asks gh nothing, since the plan step cannot show');
  });

  test('batch 1 waiting on the owner\'s go and nothing to ship: the go on batch 1, never its build', () => {
    const w = mkShipWorld();
    planOne(w, 'naming pass', 'waiting', 12);
    shipped(w);
    assert.strictEqual(lineOf(w, NAMING(w)), 'Next: go on batch 1 (naming pass)');
  });

  test('case 18: gh listing 5 open issues at inbox and specced, 1 of them in a complete batch and 1 other priority:high, and nothing to ship: the plan step with the 4 no batch holds, 1 of them high, from one issue list; a sixth filed since: 5', () => {
    const w = mkShipWorld();
    planOne(w, 'naming pass', 'complete', 12);
    const five = [[12, 'status:specced'], [20, 'status:inbox', 'priority:high'], [21, 'status:specced'], [22, 'status:inbox'], [23, 'status:inbox']];
    const stub = ghListing(w, ...five);
    shipped(w);
    assert.strictEqual(lineOf(w), 'Next: plan a batch from 4 open issues (1 high priority)');
    assert.deepStrictEqual(ghCalls(stub), [['issue', 'list', '--repo', SLUG, '--state', 'open', '--limit', '1000', '--json', 'number,labels']], 'one issue list of the repo');
    ghListing(w, ...five, [24, 'status:inbox']);
    assert.strictEqual(lineOf(w), 'Next: plan a batch from 5 open issues (1 high priority)', 'the sixth filed');
  });

  test('case 19: gh offline, an inbox issue open and 1 changed file: the ship\'s steps and no batch to plan; gh back, the next run asks again and names the plan step too', () => {
    const w = mkShipWorld();
    ghStubbed(w, { list: listOf([[20, 'status:inbox']]), fails: true });
    dirty(w);
    assert.strictEqual(lineOf(w), 'Next: commit (1 file changed), then push, release');
    ghListing(w, [20, 'status:inbox']);
    assert.strictEqual(lineOf(w), 'Next: commit (1 file changed), then push, release, then plan a batch from 1 open issue');
  });

  test('a list handed over beside the folder, as a chat holding the hooks of 0.130.0 does: gh is asked all the same, and its 1 open issue counted', () => {
    const w = mkShipWorld();
    ghListing(w, [20, 'status:inbox']);
    shipped(w);
    for (const open of [null, { repo: SLUG, numbers: [12, 13, 21], high: [12] }]) {
      assert.strictEqual(answerOf(w, { folder: null, open }), 'Next: plan a batch from 1 open issue', JSON.stringify(open));
    }
  });

  test('harness\'s plan holding 12, priority:high, and docs\'s 13, each complete, gh listing 12, 13, 20 and 21 open, nothing to ship: either chat\'s folder handed over, its plan step counts the 2 in neither plan, none of them high', () => {
    const w = mkShipWorld();
    planIn(w, 'harness', 'the harness work here', 'complete', 12);
    planIn(w, 'docs', 'the docs work here', 'complete', 13);
    ghListing(w, [12, 'status:specced', 'priority:high'], [13, 'status:specced'], [20, 'status:inbox'], [21, 'status:specced']);
    shipped(w);
    assert.strictEqual(lineOf(w, workFolder(w.repo, 'harness')), 'Next: plan a batch from 2 open issues', 'the chat holding harness');
    assert.strictEqual(lineOf(w, workFolder(w.repo, 'docs')), 'Next: plan a batch from 2 open issues', 'the chat holding docs');
  });

  test('docs\'s plan not JSON, gh listing 20 open, nothing to ship: harness\'s plan complete, exit 1, its next: line naming docs\'s batch.json; harness\'s batch building, its build line', () => {
    const w = mkShipWorld();
    planIn(w, 'harness', 'the harness work here', 'complete', 12);
    w.write('.workkit/state/docs/session.md', '# Session\n\n## Active\n- #13: the docs work\n');
    w.write('.workkit/state/docs/batch.json', '{ not json');
    ghListing(w, [20, 'status:inbox']);
    shipped(w);
    const { code, out, err } = nextOf(w, { folder: workFolder(w.repo, 'harness') });
    assert.strictEqual(code, 1, `exit 1, got: ${out}${err}`);
    assert.match(err.trim(), /^next: .*state[\\/]docs[\\/]batch\.json/, `one next: line naming docs's batch.json, got: ${err}`);
    planIn(w, 'harness', 'the harness work here', 'building', 12);
    assert.strictEqual(lineOf(w, workFolder(w.repo, 'harness')), 'Next: build batch 1 (the harness work here)', 'a batch in hand reads no other plan');
  });

  test('gh listing open issues only at building and qa, and nothing to ship: no plan step, no line', () => {
    const w = mkShipWorld();
    ghListing(w, [30, 'status:building'], [31, 'status:qa']);
    shipped(w);
    assert.strictEqual(lineOf(w), null, 'building and qa issues are no plan\'s');
  });

  test('gh listing priority:high issues at building, qa, backlog and blocked beside 1 inbox issue with no priority, and nothing to ship: the plan step with that 1, no high count', () => {
    const w = mkShipWorld();
    const stages = ['status:building', 'status:qa', 'status:backlog', 'status:blocked'];
    ghListing(w, [20, 'status:inbox'], ...stages.map((status, i) => [30 + i, status, 'priority:high']));
    shipped(w);
    assert.strictEqual(lineOf(w), 'Next: plan a batch from 1 open issue');
  });

  test('gh failing offline, or not signed in, with an inbox issue open and nothing to ship: no plan step, no line, exit 0', () => {
    const offline = mkShipWorld();
    ghStubbed(offline, { list: listOf([[20, 'status:inbox']]), fails: true });
    shipped(offline);
    assert.strictEqual(lineOf(offline), null, 'an offline gh');
    const signedOut = mkShipWorld();
    ghRunning(signedOut, "process.stderr.write('To get started with GitHub CLI, please run:  gh auth login\\n'); process.exitCode = 4;");
    shipped(signedOut);
    assert.strictEqual(lineOf(signedOut), null, 'a signed-out gh');
  });

  test('gh answering past its time bound, with nothing to ship: no plan step, no line, exit 0', () => {
    const w = mkShipWorld();
    ghRunning(w, "setTimeout(() => process.stdout.write('[{\"number\":20,\"labels\":[{\"name\":\"status:inbox\"}]}]'), 30000);");
    w.env = { ...w.env, WORKKIT_GH_TIMEOUT: '500' };
    shipped(w);
    assert.strictEqual(lineOf(w), null, 'a gh that never answers in time');
  });

  // The bound is read where the program starts gh, so no case waits for one to pass.
  test('case 19: with no WORKKIT_GH_TIMEOUT set, gh has 5 seconds of the 8 a message gives the program, so a GitHub that is silent costs the plan step alone', () => {
    const w = mkShipWorld();
    ghListing(w, [20, 'status:inbox']);
    delete w.env.WORKKIT_GH_TIMEOUT;
    const dir = mkTmp('ship-next-bounds-');
    const [preload, bounds] = ['preload.js', 'bounds'].map((name) => path.join(dir, name));
    fs.writeFileSync(preload, `
      const program = require(${JSON.stringify(RUN_JS)});
      const { spawnSync } = program;
      program.spawnSync = (file, args, options) => {
        if (args.includes('issue')) require('fs').appendFileSync(${JSON.stringify(bounds)}, options.timeout + '\\n');
        return spawnSync(file, args, options);
      };
    `);
    const { code, out, err } = nextRun(w, [JSON.stringify(NO_FOLDER)], w.repo, ['--require', preload]);
    assert.strictEqual(code, 0, `exit 0, got: ${out}${err}`);
    assert.strictEqual(fs.readFileSync(bounds, 'utf8'), '5000\n');
  });
});
