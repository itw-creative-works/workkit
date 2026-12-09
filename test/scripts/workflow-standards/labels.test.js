// Tests for standards.js: the label heal and the open-issue label report.
// The shared prologue is ./helpers.js.

const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, start, SPAWN_DEADLINE,
} = require('../../lib/harness');
const {
  gitPath, joinPath, stubToolJs, handOverJs, SYSTEM_PATH, NODE_DIR,
} = require('../../lib/platform');
const { isCall, eqArgv, fmtCalls } = require('../../lib/argv-log');
const {
  PTY, atTerminal, APP_REFUSAL, SHIM_REFUSAL,
} = require('../../lib/identity');
const { framesIn, CLEAR } = require('../../lib/spin-call');
const {
  SCRIPT, WORKFLOW_DIR, copyKitSiblings, desiredLabels, cleanup, makeRepo, makeGhStub, ghCalls, seededEnv, heal, runScript,
} = require('./helpers');

// The repo a gh call names by flag, '' for the cwd's own.
const target = (c) => {
  const at = c.findIndex((a) => a === '-R' || a === '--repo');
  if (at !== -1) return c[at + 1];
  const inline = c.find((a) => a.startsWith('--repo='));
  return inline ? inline.slice('--repo='.length) : '';
};

describe('standards.js: labels', () => {
  test('creates every manifest label with its description and color', () => {
    const repo = makeRepo();
    const stub = makeGhStub({ labels: [] });
    const { code, output: stdout } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 0, 'exit 0');
    const calls = ghCalls(stub).filter((c) => isCall(c, 'label', 'create'));
    const wanted = desiredLabels();
    assert.strictEqual(calls.length, wanted.length, 'one create per manifest label');
    for (const { name, description, color } of wanted) {
      // Argument-exact: a description is a phrase, so an unquoted expansion in
      // the script would arrive as several arguments and fail here.
      const want = ['label', 'create', name, '--description', description, '--color', color];
      assert.ok(calls.some((c) => eqArgv(c, want)), `created ${name} with its description and color as single arguments; calls: ${fmtCalls(calls)}`);
    }
    assert.ok(stdout.includes(`created ${wanted.length}`), `reports the count, got: ${stdout}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('gh not signed in, under QUIET=1 as the session-start heal runs: the labels line still said, as a warning, and the heal exits 0', () => {
    const repo = makeRepo();
    const stub = makeGhStub({ authed: false });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir, env: { QUIET: '1' } });
    assert.ok(output.includes('⚠ labels: gh not authenticated; skipped'), `the warning, got: ${output}`);
    assert.strictEqual(code, 0, `the run not flagged, so the day's heal is done, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('labels already matching are left untouched', () => {
    const repo = makeRepo();
    const stub = makeGhStub({ labels: desiredLabels() });
    const { output: stdout } = runScript(repo, { pathPrefix: stub.binDir });
    const writes = ghCalls(stub).filter((c) => isCall(c, 'label', 'create') || isCall(c, 'label', 'edit'));
    assert.strictEqual(writes.length, 0, `no writes, got: ${fmtCalls(writes)}`);
    assert.ok(stdout.includes(`${desiredLabels().length} already correct`), `reports them correct, got: ${stdout}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('color case difference alone is not drift', () => {
    const repo = makeRepo();
    const stub = makeGhStub({ labels: desiredLabels().map((l) => ({ ...l, color: l.color.toLowerCase() })) });
    const { output: stdout } = runScript(repo, { pathPrefix: stub.binDir });
    const writes = ghCalls(stub).filter((c) => isCall(c, 'label', 'create') || isCall(c, 'label', 'edit'));
    assert.strictEqual(writes.length, 0, `hex case ignored, got: ${fmtCalls(writes)}`);
    // Zero writes is also what a label step that never ran produces, so say the
    // comparison actually happened.
    assert.ok(stdout.includes(`${desiredLabels().length} already correct`), `every label was compared, got: ${stdout}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a labels.json in the kit that does not parse: the warning naming it and the fix, and the heal exits 1', () => {
    const kit = mkTmp('wf-std-');
    const engine = path.join(kit, 'workflow');
    fs.cpSync(WORKFLOW_DIR, engine, { recursive: true });
    copyKitSiblings(kit);
    fs.writeFileSync(path.join(engine, 'labels.json'), '{ "groups": ');
    const repo = makeRepo();
    const stub = makeGhStub({ labels: desiredLabels() });
    const res = heal([repo], {
      ...process.env,
      PATH: joinPath(stub.binDir, SYSTEM_PATH, NODE_DIR),
      WORKFLOW_HOME: path.join(mkTmp('wf-std-'), 'workflow-home'),
      WORKFLOW_CLAUDE_HOME: path.join(mkTmp('wf-std-'), 'claude-home'),
    }, { engine: path.join(engine, 'standards.js') });
    const file = gitPath(path.join(fs.realpathSync(kit), 'workflow', 'labels.json'));
    const want = `  ⚠ labels: labels.json at ${file} cannot be read as JSON; reinstall the workflow core`;
    assert.strictEqual((res.stderr || '').split('\n').includes(want), true, `the warning on stderr, got: ${res.stderr}`);
    assert.strictEqual(res.status, 1, `the heal exits 1 so the caller retries, got: ${res.stdout}${res.stderr}`);
    cleanup(repo); cleanup(stub.dir); cleanup(kit);
  });

  test('description and color drift is corrected, one edit per label', () => {
    const repo = makeRepo();
    const drifted = desiredLabels().map((l, i) => (
      i === 0 ? { ...l, description: 'stale wording' } : i === 1 ? { ...l, color: 'FFFFFF' } : l
    ));
    const stub = makeGhStub({ labels: drifted });
    runScript(repo, { pathPrefix: stub.binDir });
    const edits = ghCalls(stub).filter((c) => isCall(c, 'label', 'edit'));
    assert.strictEqual(edits.length, 2, `exactly the two drifted labels, got: ${fmtCalls(edits)}`);
    const first = desiredLabels()[0];
    const want = ['label', 'edit', first.name, '--description', first.description, '--color', first.color];
    assert.ok(edits.some((c) => eqArgv(c, want)), `restores the manifest wording as single arguments, got: ${fmtCalls(edits)}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('type:chore is a manifest label: created where missing, and a hand-made one corrected to its wording and color', () => {
    const CHORE = ['type:chore', '--description', 'No behavior change: a migration, a rename or a cleanup. Exactly one type: label per open issue.', '--color', '0F8FA9'];
    const missing = makeRepo();
    const bare = makeGhStub({ labels: desiredLabels().filter((l) => l.name !== 'type:chore') });
    runScript(missing, { pathPrefix: bare.binDir });
    const creates = ghCalls(bare).filter((c) => isCall(c, 'label', 'create'));
    assert.ok(creates.some((c) => eqArgv(c, ['label', 'create', ...CHORE])), `created type:chore, got: ${fmtCalls(creates)}`);
    const handMade = makeRepo();
    const stub = makeGhStub({ labels: [...desiredLabels().filter((l) => l.name !== 'type:chore'), { name: 'type:chore', description: '', color: 'EDEDED' }] });
    runScript(handMade, { pathPrefix: stub.binDir });
    const edits = ghCalls(stub).filter((c) => isCall(c, 'label', 'edit'));
    assert.ok(edits.some((c) => eqArgv(c, ['label', 'edit', ...CHORE])), `corrected the hand-made type:chore, got: ${fmtCalls(edits)}`);
    cleanup(missing); cleanup(bare.dir); cleanup(handMade); cleanup(stub.dir);
  });

  test('labels the manifest does not know are never deleted', () => {
    const repo = makeRepo();
    const stub = makeGhStub({ labels: [...desiredLabels(), { name: 'area:cli', description: 'repo-local', color: 'CCCCCC' }] });
    runScript(repo, { pathPrefix: stub.binDir });
    const calls = ghCalls(stub);
    // "Never deleted" is vacuously true on an empty log, so prove the label step
    // was reached before proving what it did not do.
    assert.ok(calls.some((c) => isCall(c, 'label', 'list')), `the label step ran, got: ${fmtCalls(calls)}`);
    assert.ok(!calls.some((c) => isCall(c, 'label', 'delete')), `no deletions, got: ${fmtCalls(calls)}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a failed label create marks the run unfinished so it retries, its line carrying gh\'s reason', () => {
    // A warning alone would exit 0, the hook would cache the day, and the
    // missing label would stay missing until tomorrow.
    const repo = makeRepo();
    const stub = makeGhStub({ labels: [], createFails: SHIM_REFUSAL });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 1, 'a heal that could not finish exits non-zero');
    const name = desiredLabels()[0].name;
    assert.ok(output.includes(`labels: could not create ${name}: ${APP_REFUSAL}\n`), `names the label and why, got: ${output}`);
    assert.ok(output.includes('not fully standardized'), `and reports the repo as unfinished, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a failed label edit marks the run unfinished, its line carrying gh\'s reason and the fix', () => {
    const repo = makeRepo();
    const drifted = desiredLabels().map((l, i) => (i === 0 ? { ...l, description: 'stale wording' } : l));
    const stub = makeGhStub({ labels: drifted, editFails: SHIM_REFUSAL });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 1, 'exit non-zero');
    const name = desiredLabels()[0].name;
    assert.ok(output.includes(`labels: could not update ${name}: ${APP_REFUSAL}\n`), `names the label and why, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a refused label list is a quiet skip naming gh\'s reason, and the heal exits 0', () => {
    const repo = makeRepo();
    const stub = makeGhStub({ labelListFails: 'HTTP 403: Resource not accessible by personal access token (https://api.github.com/graphql)' });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 0, `offline passes: the next day's heal retries, got: ${output}`);
    assert.ok(output.includes('labels: could not reach GitHub: HTTP 403: Resource not accessible by personal access token (https://api.github.com/graphql); skipped\n'), `names gh's reason before the skip, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a refused public label list is a warning naming gh\'s reason, and never flags the run', () => {
    const repo = makeRepo({ settings: '{ "enabled": true, "public": "acme/public" }\n' });
    const stub = makeGhStub({ labels: desiredLabels(), publicListFails: "GraphQL: Could not resolve to a Repository with the name 'acme/public'. (repository)" });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.ok(output.includes("public labels: could not read the labels of acme/public: GraphQL: Could not resolve to a Repository with the name 'acme/public'. (repository); skipped\n"), `names gh's reason before the skip, got: ${output}`);
    assert.strictEqual(code, 0, `the run is not flagged, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('the label heal makes the status: labels on the public repo and no other group', () => {
    const repo = makeRepo({ settings: '{ "enabled": true, "public": "acme/public" }\n' });
    const stub = makeGhStub({ labels: [] });
    runScript(repo, { pathPrefix: stub.binDir });
    const calls = ghCalls(stub);
    const onPublic = calls.filter((c) => isCall(c, 'label', 'create') && target(c) === 'acme/public').map((c) => c[2]);
    const statuses = desiredLabels().filter((l) => l.name.startsWith('status:')).map((l) => l.name);
    assert.deepStrictEqual([...onPublic].sort(), [...statuses].sort(), `every status: label and nothing else on acme/public; calls: ${fmtCalls(calls)}`);
    for (const { name, description, color } of desiredLabels().filter((l) => statuses.includes(l.name))) {
      const made = calls.find((c) => isCall(c, 'label', 'create', name) && target(c) === 'acme/public');
      assert.ok(made.includes(description) && made.includes(color), `${name} carries its description and color, got: ${fmtCalls([made])}`);
    }
    cleanup(repo); cleanup(stub.dir);
  });

  test('the session-start sweep runs the mirror over the open linked issues, and a failed mirror is a warning, never a failed heal', () => {
    const repo = makeRepo({ settings: '{ "enabled": true, "public": "acme/public" }\n' });
    // The stub answers the public issue's read with no JSON, so the mirror of #12 fails.
    const stub = makeGhStub({
      labels: desiredLabels(),
      issues: [{
        number: 12, title: 'Split the lists', body: 'Public: https://github.com/acme/public/issues/44\n\nThe fix.', labels: [{ name: 'status:qa' }, { name: 'type:bug' }],
      }],
    });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    const reads = ghCalls(stub).filter((c) => isCall(c, 'issue', 'view', '44') && target(c) === 'acme/public');
    assert.strictEqual(reads.length, 1, `the sweep read the public issue of #12, calls: ${fmtCalls(ghCalls(stub))}`);
    assert.ok(output.includes('the status of #12 did not reach its public issue'), `the failed mirror is a warning, got: ${output}`);
    assert.strictEqual(code, 0, `the heal still exits 0, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });

  test('a public key in the machine settings file pairs a repo whose own file names none', () => {
    const repo = makeRepo({ settings: '{ "enabled": true }\n' });
    const home = mkTmp('wf-std-');
    fs.writeFileSync(path.join(home, 'settings.json'), '{ "public": "acme/public" }\n');
    const stub = makeGhStub({ labels: [] });
    runScript(repo, { pathPrefix: stub.binDir, workflowHome: home });
    const calls = ghCalls(stub);
    const onPublic = calls.filter((c) => isCall(c, 'label', 'create') && target(c) === 'acme/public').map((c) => c[2]);
    const statuses = desiredLabels().filter((l) => l.name.startsWith('status:')).map((l) => l.name);
    assert.deepStrictEqual([...onPublic].sort(), [...statuses].sort(), `the status: labels on the machine's acme/public; calls: ${fmtCalls(calls)}`);
    cleanup(repo); cleanup(home); cleanup(stub.dir);
  });

  test('a public key that is not a slug is a heal warning naming the key, with no public calls', () => {
    const repo = makeRepo({ settings: '{ "enabled": true, "public": "acme public" }\n' });
    const stub = makeGhStub({ labels: desiredLabels() });
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.ok(output.includes('public key') && output.includes("'acme public'"), `the warning names the key and its value, got: ${output}`);
    const outside = ghCalls(stub).filter((c) => target(c) !== '' || isCall(c, 'issue', 'view'));
    assert.strictEqual(outside.length, 0, `no call reaches a public repo, got: ${fmtCalls(outside)}`);
    cleanup(repo); cleanup(stub.dir);
  });
});

describe('standards.js: the wait line of a gh call', () => {
  // The branch protection step's read of the default branch: the one gh call whose
  // wait line the heal shows, since every other call's output is captured.
  const WAIT = '⏳ reading the default branch...';
  // The heal's own env as runScript builds it, colors off, no quiet or spin setting carried in.
  const healEnv = (stub, extra = {}) => {
    const env = { ...process.env };
    for (const key of ['QUIET', 'WORKKIT_SPIN', 'WORKKIT_COLOR']) delete env[key];
    return seededEnv({
      ...env,
      PATH: joinPath(stub.binDir, SYSTEM_PATH, NODE_DIR),
      WORKFLOW_HOME: path.join(mkTmp('wf-std-'), 'workflow-home'),
      WORKFLOW_CLAUDE_HOME: path.join(mkTmp('wf-std-'), 'claude-home'),
      NO_COLOR: '1',
      ...extra,
    });
  };

  test('off a terminal: the default branch\'s wait line is the one wait line on stderr, and no cursor code', () => {
    const piped = runScript(makeRepo(), { pathPrefix: makeGhStub({ labels: desiredLabels() }).binDir, env: { NO_COLOR: '1' } });
    const waits = piped.stderr.split('\n').filter((l) => l.trimStart().startsWith('⏳'));
    assert.deepStrictEqual(waits, [`  ${WAIT}`], `one wait line, the default branch's, at the heal's indent, got: ${JSON.stringify(piped.stderr)}`);
    assert.doesNotMatch(piped.stderr, /[\r\x1b]/, `no cursor code, got: ${JSON.stringify(piped.stderr)}`);
  });

  test('at a terminal: the read of the default branch spins, so no wait line, and its line is cleared', { skip: !PTY && 'no `script` here to give the heal a terminal' }, () => {
    const repo = makeRepo();
    const stub = makeGhStub({ labels: desiredLabels() });
    const tty = atTerminal([process.execPath, SCRIPT, repo], { env: healEnv(stub), cwd: repo, dir: mkTmp('wf-std-') });
    const waits = tty.terminal.split(/\r?\n/).filter((l) => l.trimStart().startsWith('⏳'));
    assert.deepStrictEqual(waits, [], `no wait line at a terminal, got: ${JSON.stringify(tty.terminal)}`);
    assert.strictEqual(tty.terminal.includes(CLEAR), true, `the spinner's line cleared, got: ${JSON.stringify(tty.terminal)}`);
  });

  test('with the frames forced: frames while the default branch is read, then the line cleared', async (t) => {
    const stub = makeGhStub({ labels: desiredLabels() });
    // A gh ahead of the stub that holds the protection step's read of the default branch (the one after its
    // `.full_name` read) until the case has seen a frame; the checks step's read before it passes through.
    const dir = mkTmp('wf-std-');
    const [armed, release, bin] = ['armed', 'release', 'bin'].map((name) => path.join(dir, name));
    fs.mkdirSync(bin);
    t.after(() => fs.writeFileSync(release, ''));
    stubToolJs(bin, 'gh', [
      "const fs = require('fs');",
      "const asks = (field) => process.argv.slice(2).some((arg) => arg.includes(field));",
      `if (asks('.full_name')) fs.writeFileSync(${JSON.stringify(armed)}, '');`,
      `const held = !asks('.full_name') && asks('.default_branch') && fs.existsSync(${JSON.stringify(armed)});`,
      'const until = Date.now() + 60000;',
      'const go = () => {',
      `  if (held && !fs.existsSync(${JSON.stringify(release)}) && Date.now() < until) return setTimeout(go, 50);`,
      handOverJs(path.join(stub.binDir, 'gh')),
      '};',
      'go();',
    ].join('\n'));
    const heal = start(process.execPath, [SCRIPT, makeRepo()], {
      env: healEnv({ binDir: joinPath(bin, stub.binDir) }, { WORKKIT_SPIN: '1' }),
    });
    await t.waitFor(() => assert.ok(framesIn(heal.stderr(), 'reading the default branch').length > 0, `a frame while the read was held, got: ${JSON.stringify(heal.stderr())}`), { timeout: SPAWN_DEADLINE });
    fs.writeFileSync(release, '');
    const { status } = await heal.done;
    const err = heal.stderr();
    const cleared = err.indexOf(CLEAR);
    assert.strictEqual(cleared > err.lastIndexOf('reading the default branch ('), true, `the clear after the last frame, got: ${JSON.stringify(err)}`);
    assert.strictEqual(err.includes(WAIT), false, `and no wait line, got: ${JSON.stringify(err)}`);
    assert.strictEqual(status, 0, `the heal ran clean, got: ${heal.output()}`);
  });

  test('under QUIET=1: no wait line, and the labels still read', () => {
    const stub = makeGhStub({ labels: desiredLabels() });
    const res = runScript(makeRepo(), { pathPrefix: stub.binDir, env: { QUIET: '1' } });
    assert.strictEqual(res.code, 0, `the heal runs clean, got: ${res.output}`);
    assert.strictEqual(res.output.includes('⏳'), false, `no wait line, got: ${res.output}`);
    assert.strictEqual(ghCalls(stub).some((c) => c[0] === 'api' && c.some((a) => a.includes('default_branch'))), true, `the default branch was still asked of GitHub, calls: ${fmtCalls(ghCalls(stub))}`);
  });
});

describe('standards.js: open-issue label report', () => {
  test('issues missing a status label or doubling an exclusive group are named', () => {
    const repo = makeRepo();
    const stub = makeGhStub({
      labels: desiredLabels(),
      issues: [
        { number: 3, labels: [{ name: 'type:bug' }] },
        { number: 4, labels: [{ name: 'status:inbox' }, { name: 'status:specced' }, { name: 'type:bug' }] },
        { number: 5, labels: [{ name: 'status:specced' }, { name: 'type:bug' }, { name: 'priority:high' }, { name: 'priority:low' }] },
        { number: 6, labels: [{ name: 'status:specced' }, { name: 'type:enhancement' }] },
        { number: 7, labels: [{ name: 'status:backlog' }, { name: 'type:idea' }, { name: 'priority:low' }] },
        { number: 8, labels: [{ name: 'status:specced' }] },
        { number: 9, labels: [{ name: 'status:specced' }, { name: 'type:bug' }, { name: 'type:idea' }] },
      ],
    });
    const { code, output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.strictEqual(code, 1, 'a label violation flags the run: the day is not cached and the heal re-reports next session');
    assert.ok(output.includes('#3'), `an issue without a status is named, got: ${output}`);
    assert.ok(output.includes('#4'), `a double status is named, got: ${output}`);
    assert.ok(output.includes('#5'), `priority:high plus priority:low is named, got: ${output}`);
    assert.ok(!output.includes('#6') && !output.includes('#7'), `a conforming issue is not named: priority absence is normal, got: ${output}`);
    assert.ok(output.includes('#8'), `an issue without a type is named: type is required, got: ${output}`);
    assert.ok(output.includes('#9'), `a double type is named: type is exclusive, got: ${output}`);
    assert.ok(output.includes('workkit:triage'), `names the fix, got: ${output}`);
    // The report's own query is the unscoped one: the label-scoped queries
    // belong to the stale-claim sweep.
    const reportQueries = ghCalls(stub)
      .filter((c) => isCall(c, 'issue', 'list') && !c.includes('--label'));
    assert.strictEqual(reportQueries.length, 1, 'one gh call for the whole report');
    cleanup(repo); cleanup(stub.dir);
  });

  test('a conforming issue list stays silent', () => {
    const repo = makeRepo();
    const stub = makeGhStub({
      labels: desiredLabels(),
      issues: [
        { number: 1, labels: [{ name: 'status:specced' }, { name: 'type:bug' }] },
        { number: 2, labels: [{ name: 'status:backlog' }, { name: 'type:idea' }, { name: 'priority:high' }] },
      ],
    });
    const { output } = runScript(repo, { pathPrefix: stub.binDir });
    assert.ok(!output.includes('workkit:triage'), `nothing to route, got: ${output}`);
    cleanup(repo); cleanup(stub.dir);
  });
});
