// Tests for workflow/identity/gate.js's classifier, classify(argv, repo): the gh argv the shim hands the gate, read
// into one step per judged issue ({ sub, number, add, remove }), the call's kind (`write` or `read`) and the repo it
// acts on (`repo` when argv names none), whether a close builds nothing (`nothingBuilt`), a transfer's destination
// (`dest`) and a graphql call's node ids (`ids`). A unit case; the wiring is gh-shim.test.js's, the reading of a
// GraphQL document itself test/hooks/graphql.test.js's. And for sessionGates(call, facts, stamp): a create's findings and
// repos spends, a grant another call used first, a refused call using none; judge's `spent`, which giveBackSpent holds
// again once the call failed, only while the owner message it was spent from still stamps the passes (read under each
// pass's lock); the owner's go and pass on an issue, held as marks, which a flip of it uses up; and no-folder creates.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, seeded,
} = require('../../lib/harness');
const { chainFacts, mods } = require('../../lib/mods-inputs');
const {
  passesOf, ask, recorded, answered,
} = require('../../lib/asks-world');
const { USED_FIRST } = require('../../lib/ship-pass');
const { makeGhStub } = require('../../lib/gh-stub');
const { mkOriginRepo, OPT_IN_SHAPES } = require('../../lib/git-repo');
const { nodeHomeEnv, spawnSync } = require('../../lib/platform');
const { ioIn } = require('../../../workflow/lib/io');
const { refusalMiss } = require('../../lib/mod-fixtures.mjs');
const { holdWork } = require('../../lib/held-work');

const GATE = path.join(__dirname, '..', '..', '..', 'workflow', 'identity', 'gate.js');
const { takeLock, dropLock } = require(path.join(__dirname, '..', '..', '..', 'workflow', 'lib', 'lock.js'));

// The repo the shim resolved from the cwd, which an argv naming its own repo overrides.
const CWD_REPO = 'cwd/repo';

/** The classifier's answer, its kind, repo and steps alone, each number as text. */
const read = (argv) => {
  const { kind, repo, steps } = require(GATE).classify(argv, CWD_REPO);
  return {
    kind,
    repo,
    steps: steps.map(({
      sub, number, add, remove,
    }) => ({
      sub, number: String(number), add, remove,
    })),
  };
};

const step = (sub, number, add = [], remove = []) => ({
  sub, number: String(number), add, remove,
});

describe('identity/gate: the classifier', () => {
  test('case 10: every argv maps to its steps, its write or read kind, and its repo', async () => {
    const table = [
      [['issue', 'edit', '7', '8', '--add-label', 'a,b', '--remove-label', 'c'],
        { kind: 'write', repo: CWD_REPO, steps: [step('edit', 7, ['a', 'b'], ['c']), step('edit', 8, ['a', 'b'], ['c'])] }],
      // -R, --repo and a URL are the shim's to resolve; the classifier keeps the repo it was given.
      [['issue', 'edit', '5', '-R', 'o/n', '--add-label', 'status:qa'],
        { kind: 'write', repo: CWD_REPO, steps: [step('edit', 5, ['status:qa'])] }],
      [['issue', 'close', '5', '--repo=o/n'],
        { kind: 'write', repo: CWD_REPO, steps: [step('close', 5)] }],
      [['issue', 'edit', 'https://github.com/o/n/issues/9', '--add-label', 'status:qa'],
        { kind: 'write', repo: CWD_REPO, steps: [step('edit', 9, ['status:qa'])] }],
      [['pr', 'merge', '3'], { kind: 'write', repo: CWD_REPO }],
      [['api', '-X', 'PATCH', 'repos/o/n/issues/7', '-F', 'state=closed'],
        { kind: 'write', repo: 'o/n', steps: [step('close', 7)] }],
      [['issue', 'view', '7'], { kind: 'read', repo: CWD_REPO }],
    ];
    // A call no verdict judges (a pull request, a read) is held to its kind and repo alone.
    const got = table.map(([argv, expected]) => {
      const verdict = read(argv);
      return [argv, expected.steps ? verdict : { kind: verdict.kind, repo: verdict.repo }];
    });
    assert.deepStrictEqual(got, table, 'each gh argv beside its kind, repo and steps');
  });

  test('gh issue develop with --list or -l only lists an issue\'s branches, a read; without it, it makes a branch, a write', () => {
    const table = [
      [['issue', 'develop', '7', '--list'], 'read'],
      [['issue', 'develop', '7', '-l'], 'read'],
      [['issue', 'develop', '7'], 'write'],
      [['issue', 'develop', '7', '--name', 'fix-7', '--checkout'], 'write'],
    ];
    const got = table.map(([argv]) => [argv, require(GATE).classify(argv, CWD_REPO).kind]);
    assert.deepStrictEqual(got, table, 'each gh issue develop argv beside its kind');
  });

  test('gh\'s alias of a subcommand reads as its real name: issue ls, pr ls and label ls a list, pr co a checkout, each a read', () => {
    const table = [
      [['issue', 'ls'], { sub: 'list', kind: 'read' }],
      [['pr', 'ls'], { sub: 'list', kind: 'read' }],
      [['label', 'ls'], { sub: 'list', kind: 'read' }],
      [['pr', 'co', '3'], { sub: 'checkout', kind: 'read' }],
    ];
    const got = table.map(([argv]) => {
      const { sub, kind } = require(GATE).classify(argv, CWD_REPO);
      return [argv, { sub, kind }];
    });
    assert.deepStrictEqual(got, table, 'each argv beside its subcommand and kind');
  });

  test('a help flag turned off (--help=false, -h=false, --help=0, -h=f) leaves the call a write; one on, or on last, makes it a read', () => {
    const create = ['issue', 'create', '--repo', 'o/n', '--title', 'x'];
    const post = ['api', '-X', 'POST', 'repos/o/n/issues', '-f', 'title=x'];
    const table = [
      [[...create, '--help=false'], 'write'],
      [[...create, '-h=false'], 'write'],
      [[...create, '--help=0'], 'write'],
      [[...create, '-h=f'], 'write'],
      [[...post, '--help=false'], 'write'],
      [[...create, '--help'], 'read'],
      [[...create, '--help=true'], 'read'],
      [[...create, '--help=false', '-h'], 'read'],
      [[...create, '--help', '--help=false'], 'write'],
    ];
    const got = table.map(([argv]) => [argv, require(GATE).classify(argv, CWD_REPO).kind]);
    assert.deepStrictEqual(got, table, 'each argv beside its kind');
  });
});

describe('identity/gate: a close that builds nothing, and a transfer\'s destination', () => {
  test('case 41: --reason duplicate, -r Duplicate and --duplicate-of build nothing, --reason completed builds; a transfer gives its destination as dest', () => {
    const { classify } = require(GATE);
    const table = [
      [['issue', 'close', '9', '--reason', 'duplicate'], true],
      [['issue', 'close', '9', '-r', 'Duplicate'], true],
      [['issue', 'close', '9', '--duplicate-of', '7'], true],
      [['issue', 'close', '9', '--reason', 'not planned'], true],
      [['issue', 'close', '9', '--reason', 'completed'], false],
      [['issue', 'close', '9', '--reason', 'not planned', '--reason', 'completed'], false],
      [['issue', 'close', '9', '--reason', 'completed', '-r', 'duplicate'], true],
    ];
    for (const [argv, wanted] of table) assert.strictEqual(Boolean(classify(argv, CWD_REPO).nothingBuilt), wanted, `gh ${argv.join(' ')}`);
    assert.strictEqual(classify(['issue', 'transfer', '7', 'me/web'], CWD_REPO).dest, 'me/web', 'the transfer\'s destination');
    assert.strictEqual(classify(['issue', 'create', '--title', 'fine', '-t', 'review notes'], CWD_REPO).title, 'review notes', 'gh files under the last title');
    assert.strictEqual(classify(['issue', 'comment', '7', '--body', 'x'], CWD_REPO).dest, '', 'a call that moves nothing');
  });
});

describe('identity/gate: a graphql call and a pull request endpoint', () => {
  const ID = 'I_kwDOJx3Fs85qL9Zt';

  test('a graphql call whose field carries a mutation is a write, its sub graphql and its ids the node ids its fields name; a query is a read', () => {
    const { classify } = require(GATE);
    const table = [
      [['api', 'graphql', '-f', `query=mutation { addComment(input: {subjectId: "${ID}", body: "x"}) { clientMutationId } }`],
        { kind: 'write', sub: 'graphql', ids: [ID] }],
      [['api', 'graphql', '-f', 'query=mutation($id: ID!) { closeIssue(input: {issueId: $id}) { clientMutationId } }', '--raw-field', `id=${ID}`],
        { kind: 'write', sub: 'graphql', ids: [ID] }],
      [['api', 'graphql', '-f', `query=query { node(id: "${ID}") { id } }`],
        { kind: 'read', sub: 'graphql', ids: [ID] }],
      [['issue', 'comment', '7', '--body', ID], { kind: 'write', sub: 'comment', ids: [] }],
    ];
    const got = table.map(([argv]) => {
      const { kind, sub, ids } = classify(argv, CWD_REPO);
      return [argv, { kind, sub, ids }];
    });
    assert.deepStrictEqual(got, table, 'each argv beside its kind, sub and ids');
  });

  test('a graphql query whose variable field holds the word mutation is a read, its node ids still named', () => {
    const { classify } = require(GATE);
    const argv = ['api', 'graphql', '-f', `query=query($q: String!) { search(query: $q, type: ISSUE, first: 5) { issueCount } node(id: "${ID}") { id } }`, '-f', 'q=mutation repo:other/x'];
    const { kind, sub, ids } = classify(argv, CWD_REPO);
    assert.deepStrictEqual({ kind, sub, ids }, { kind: 'read', sub: 'graphql', ids: [ID] }, 'the query\'s kind, sub and ids');
  });

  test('a mutation in a field joined to its flag by = is a write, its id named', () => {
    const { classify } = require(GATE);
    const mutation = `mutation { addComment(input: {subjectId: "${ID}", body: "x"}) { clientMutationId } }`;
    const table = [
      [['api', 'graphql', `-f=query=${mutation}`], { kind: 'write', sub: 'graphql', ids: [ID] }],
      [['api', 'graphql', `--raw-field=query=${mutation}`], { kind: 'write', sub: 'graphql', ids: [ID] }],
    ];
    const got = table.map(([argv]) => {
      const { kind, sub, ids } = classify(argv, CWD_REPO);
      return [argv, { kind, sub, ids }];
    });
    assert.deepStrictEqual(got, table, 'each argv beside its kind, sub and ids');
  });

  test('an id in a string literal with an escape is read decoded, in the query field and in a variable', () => {
    const { classify } = require(GATE);
    const escaped = 'I_kwDOJx3Fs\\u00385qL9Zt';
    const table = [
      [['api', 'graphql', '-f', `query=mutation { closeIssue(input: {issueId: "${escaped}"}) { clientMutationId } }`], [ID]],
      [['api', 'graphql', '-f', 'query=mutation($v: String!) { closeIssue(input: $v) { clientMutationId } }', '-f', `v={"issueId": "${escaped}"}`], [ID]],
    ];
    const got = table.map(([argv]) => [argv, classify(argv, CWD_REPO).ids]);
    assert.deepStrictEqual(got, table, 'each argv beside its ids');
  });

  test('a gh api write under a repo\'s pulls names that repo', () => {
    const { kind, repo } = require(GATE).classify(['api', '-X', 'POST', 'repos/o/n/pulls/5/comments', '-f', 'body=x'], CWD_REPO);
    assert.deepStrictEqual({ kind, repo }, { kind: 'write', repo: 'o/n' }, 'the endpoint\'s repo');
  });
});

describe('identity/gate: a file grant another call used first', () => {
  /**
   * The session gates' verdicts for one create: the pass reads as holding `file`, and its locked edit writes nothing.
   * The call's folder is a repo whose origin is CWD_REPO, so the create is on the session's own repo.
   */
  const usedUp = (title) => {
    const { facts, root } = chainFacts('findings', 'file');
    mkOriginRepo(root, `https://github.com/${CWD_REPO}.git`);
    const call = require(GATE).classify(['issue', 'create', '--title', title, '--body', 'notes'], CWD_REPO);
    return require(GATE).sessionGates(call, { ...facts, editMarker: async () => false }, null);
  };

  test('a review notes create is blocked, its line saying another call used the grant', async () => {
    const verdicts = await usedUp('review notes from the 0.3.0 ship');
    const deny = verdicts.find((verdict) => verdict?.deny)?.deny ?? '';
    assert.match(deny, USED_FIRST, `the grant was used first, got: ${JSON.stringify(verdicts)}`);
  });

  test('a create with any other title passes', async () => {
    const verdicts = await usedUp('feat: a thing to build');
    assert.strictEqual(verdicts.some((verdict) => verdict?.deny), false, `no block, got: ${JSON.stringify(verdicts)}`);
  });
});

describe('identity/gate: a repos grant opens one creation', () => {
  /**
   * The session gates' verdicts for a create on `slug`, the repos pass holding `held`, from a folder whose
   * origin is CWD_REPO, and the pass's text after them (null: no file); `editMarker` the facts' own unless given.
   */
  const gated = async (slug, held, editMarker = null) => {
    const { facts, root, file } = chainFacts('repos', held);
    mkOriginRepo(root, `https://github.com/${CWD_REPO}.git`);
    const call = require(GATE).classify(['issue', 'create', '--repo', slug, '--title', 'A thing to build', '--body', 'x'], slug);
    const verdicts = await require(GATE).sessionGates(call, editMarker ? { ...facts, editMarker } : facts, null);
    return { verdicts, after: fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null };
  };
  const denied = (verdicts) => verdicts.find((verdict) => verdict?.deny)?.deny ?? null;

  test('a create the pass\'s slug lets through uses that one line up, any letter case, the others kept', async () => {
    const { verdicts, after } = await gated('o/n', 'O/N\nme/web\no/n');
    assert.strictEqual(denied(verdicts), null, `the create passes, got: ${JSON.stringify(verdicts)}`);
    assert.strictEqual(after, 'me/web\no/n', 'one o/n line used, the rest kept');
    const last = await gated('o/n', 'o/n');
    assert.strictEqual(last.after, null, 'the last line used: the pass is gone');
  });

  test('a create on the session\'s own repo uses no line of the pass', async () => {
    const { verdicts, after } = await gated(CWD_REPO, 'o/n');
    assert.strictEqual(denied(verdicts), null, `the create passes, got: ${JSON.stringify(verdicts)}`);
    assert.strictEqual(after, 'o/n', 'the grant still held');
  });

  test('a create whose grant another call used between the read and the locked edit is blocked', async () => {
    const { verdicts } = await gated('o/n', 'o/n', async () => false);
    assert.match(denied(verdicts) ?? '', USED_FIRST, `the grant was used first, got: ${JSON.stringify(verdicts)}`);
    assert.ok((denied(verdicts) ?? '').startsWith('reach-guard: BLOCKED this gh issue create on o/n:'), `the reach-guard's line, got: ${JSON.stringify(verdicts)}`);
  });
});

/**
 * A folder whose origin is CWD_REPO, the session's findings pass holding `held.findings` and its repos pass
 * `held.repos`: the facts, the folder, and each pass's path.
 */
const bothPasses = (held) => {
  const { facts, root, file } = chainFacts('findings', held.findings);
  const repos = path.join(path.dirname(path.dirname(file)), 'claude-repos-pass', path.basename(file));
  fs.mkdirSync(path.dirname(repos), { recursive: true });
  fs.writeFileSync(repos, held.repos);
  mkOriginRepo(root, `https://github.com/${CWD_REPO}.git`);
  return {
    facts, root, findings: file, repos,
  };
};

/** A pass's text, null where it has no file. */
const textAt = (at) => (fs.existsSync(at) ? fs.readFileSync(at, 'utf8') : null);

// A create on o/n through the gate, by the argv the shim hands it.
const CREATE_ON = (title) => ['issue', 'create', '--repo', 'o/n', '--title', title, '--body', 'x'];

describe('identity/gate: a create holding both a file grant and a repos grant', () => {
  /**
   * The session gates' verdicts for a create on o/n titled `title`, the passes holding `held` (bothPasses); the `lost`
   * pass's locked edit writes nothing, as when another call used its grant first (null: none). Then each pass's text after them.
   */
  const raced = async (title, lost, held = { findings: 'file', repos: 'o/n' }) => {
    const { facts, findings, repos } = bothPasses(held);
    const editMarker = async (marker, ...rest) => (path.basename(path.dirname(marker)) === `claude-${lost}-pass` ? false : facts.editMarker(marker, ...rest));
    const call = require(GATE).classify(CREATE_ON(title), 'o/n');
    const verdicts = await require(GATE).sessionGates(call, { ...facts, editMarker }, null);
    return { deny: verdicts.find((verdict) => verdict?.deny)?.deny ?? null, findings: textAt(findings), repos: textAt(repos) };
  };

  test('a create whose repos grant another call used first is blocked, and its file grant is still held', async () => {
    const { deny, findings, repos } = await raced('A thing to build', 'repos');
    assert.match(deny ?? '', USED_FIRST, `the repos grant was used first, got: ${deny}`);
    assert.strictEqual(findings, 'file', 'the file grant given back');
    assert.strictEqual(repos, 'o/n', 'the repos pass as it was');
  });

  test('a review notes create whose file grant another call used first is blocked, and its repos grant is still held', async () => {
    const { deny, findings, repos } = await raced('review notes from the 0.3.0 ship', 'findings');
    assert.ok((deny ?? '').startsWith('findings-guard: BLOCKED'), `the findings-guard's line, got: ${deny}`);
    assert.strictEqual(repos, 'o/n', 'the repos grant still held');
    assert.strictEqual(findings, 'file', 'the findings pass as it was');
  });

  test('a create that passes every gate uses up exactly one of each: file twice and o/n twice each keep one line', async () => {
    const { deny, findings, repos } = await raced('A thing to build', null, { findings: 'file\nfile', repos: 'o/n\no/n' });
    assert.strictEqual(deny, null, 'the create passes');
    assert.strictEqual(findings, 'file', 'one file line used');
    assert.strictEqual(repos, 'o/n', 'one o/n line used');
  });
});

describe('identity/gate: a passed call says what it used up, and a failed one gets it back', () => {
  /** judge on `argv` under the session's gates, the passes holding `held` (bothPasses), the shim's repo `repo`. */
  const judged = async (argv, repo, held = { findings: 'file', repos: 'o/n' }) => {
    const passes = bothPasses(held);
    const env = { ...passes.facts.env, WORKKIT_GATE_JUDGES: '1', WORKKIT_GATE_REPO: repo };
    return { ...passes, env, verdict: await require(GATE).judge([passes.root, ...argv], env) };
  };

  test('a create that passed on a file grant and a repos grant says it used both; one that used none says null', async () => {
    const { verdict, findings, repos } = await judged(CREATE_ON('A thing to build'), 'o/n');
    assert.strictEqual(verdict.code, 0, 'the create passes');
    assert.deepStrictEqual([verdict.spent.lines.findings, verdict.spent.lines.repos, verdict.spent.stamp], [['file'], ['o/n'], null], 'both grants named, no owner message stamped');
    assert.deepStrictEqual([textAt(findings), textAt(repos)], [null, null], 'both used up');
    const own = await judged(['issue', 'create', '--title', 'A thing to build', '--body', 'x'], CWD_REPO, { findings: null, repos: 'o/n' });
    assert.strictEqual(own.verdict.code, 0, 'the create on the session\'s own repo passes');
    assert.strictEqual(own.verdict.spent, null, 'it used nothing');
  });

  test('giveBackSpent holds each grant again; a pass it cannot write answers the line saying that grant is lost', async () => {
    const { giveBackSpent } = require(GATE);
    const {
      verdict, env, root, findings, repos,
    } = await judged(CREATE_ON('A thing to build'), 'o/n');
    assert.deepStrictEqual(await giveBackSpent(verdict.spent, root, env), [], 'nothing lost');
    assert.deepStrictEqual([textAt(findings), textAt(repos)], ['file', 'o/n'], 'both held again');
    const again = await judged(CREATE_ON('A thing to build'), 'o/n');
    fs.mkdirSync(again.repos);
    const lost = await giveBackSpent(again.verdict.spent, again.root, again.env);
    assert.strictEqual(textAt(again.findings), 'file', 'the file grant held again');
    assert.strictEqual(lost.length, 1, `one grant lost, got: ${JSON.stringify(lost)}`);
    for (const part of [/\blost\b/, /\bo\/n\b/, /the repos pass at .* could not be written/]) assert.match(lost[0], part, 'the lost repos grant named');
  });
});

describe('identity/gate: a yes worth three creations, and the marks an issue\'s flip uses up', () => {
  /** judge on `argv` under the session's gates from a folder whose origin is CWD_REPO, the shim's repo `repo`. */
  const judgeIn = ({ root, facts }, argv, repo) => require(GATE).judge([root, ...argv], { ...facts.env, WORKKIT_GATE_JUDGES: '1', WORKKIT_GATE_REPO: repo });
  /** The session's <kind> pass holding `text`, from a folder whose origin is CWD_REPO. */
  const passAt = (kind, text) => {
    const at = chainFacts(kind, text);
    mkOriginRepo(at.root, `https://github.com/${CWD_REPO}.git`);
    return at;
  };
  const flip = (label) => ['issue', 'edit', '7', '--add-label', `status:${label}`];

  test('case 52: a yes to three issues on one repo opens three creations and refuses a fourth; one that failed gives its own back', async () => {
    const asked = recorded(passesOf(), [ask('6.1', 'create', { target: 'o/n', count: 3, words: 'Open 3 pull requests on o/n?' })]);
    const { passes } = await answered(asked, 'yes');
    const at = passAt('repos', passes.repos);
    const create = async () => judgeIn(at, CREATE_ON('A thing to build'), 'o/n');
    const codes = [];
    for (let i = 0; i < 3; i += 1) codes.push((await create()).code);
    assert.deepStrictEqual([...codes, (await create()).code], [0, 0, 0, 1], 'three pass and the fourth is refused');
    fs.mkdirSync(path.dirname(at.file), { recursive: true });
    fs.writeFileSync(at.file, 'o/n');
    const failed = await create();
    assert.deepStrictEqual(await require(GATE).giveBackSpent(failed.spent, at.root, at.facts.env), [], 'nothing lost');
    assert.strictEqual(textAt(at.file), 'o/n', 'the failed one\'s grant is held again');
  });

  test('case 54: a flip to status:building uses up the go on that issue and clears its ask, another issue\'s kept; a failed one gives it back', async () => {
    const other = 'go cwd/repo#8';
    const asked = 'ask new 3.1 go cwd/repo#7 1 Build repo#7 now?';
    const at = passAt('marks', ['go cwd/repo#7', asked, other].join('\n'));
    const verdict = await judgeIn(at, flip('building'), CWD_REPO);
    assert.strictEqual(verdict.code, 0, 'the flip passes');
    assert.strictEqual(textAt(at.file), other, 'the go used, its ask gone');
    assert.deepStrictEqual(await require(GATE).giveBackSpent(verdict.spent, at.root, at.facts.env), [], 'nothing lost');
    assert.deepStrictEqual(textAt(at.file).split('\n').sort(), ['go cwd/repo#7', other], 'the go held again');
  });

  /** The env a call runs under with a real gh answering each issue's comments: #7 proved or not. */
  const ghAnswering = (at, comment) => {
    const stub = makeGhStub({ field: 'comments', issues: { 7: [{ body: comment }] } });
    return { ...at, facts: { ...at.facts, env: { ...at.facts.env, WORKKIT_REAL_GH: path.join(stub.binDir, 'gh') } } };
  };
  const PROOF = 'Proof: unit: npm test -- test/a.test.js';

  test('case 55: a flip to status:complete, or the close, uses up the pass on its issue, and a failed one gives it back', async () => {
    const [mark, other] = ['pass cwd/repo#7', 'pass cwd/repo#8'];
    for (const argv of [flip('complete'), ['issue', 'close', '7']]) {
      const at = ghAnswering(passAt('marks', [mark, other].join('\n')), PROOF);
      const verdict = await judgeIn(at, argv, CWD_REPO);
      assert.strictEqual(verdict.code, 0, `gh ${argv.join(' ')} passes`);
      assert.strictEqual(textAt(at.file), other, `the pass used by gh ${argv.join(' ')}`);
      assert.deepStrictEqual(await require(GATE).giveBackSpent(verdict.spent, at.root, at.facts.env), [], 'nothing lost');
      assert.deepStrictEqual(textAt(at.file).split('\n').sort(), [mark, other], 'the pass held again');
    }
  });

  test('case 92: a close that builds nothing, as not planned or as a duplicate, leaves the owner\'s pass of the issue held', async () => {
    for (const argv of [
      ['issue', 'close', '7', '--reason', 'not planned'],
      ['issue', 'close', '7', '--reason', 'duplicate'],
      ['issue', 'close', '7', '--duplicate-of', '9'],
      ['api', '-X', 'PATCH', 'repos/cwd/repo/issues/7', '-f', 'state=closed', '-f', 'state_reason=not_planned'],
    ]) {
      const at = ghAnswering(passAt('marks', 'pass cwd/repo#7'), PROOF);
      const { code, spent } = await judgeIn(at, argv, CWD_REPO);
      assert.deepStrictEqual([code, spent, textAt(at.file)], [0, null, 'pass cwd/repo#7'], `gh ${argv.join(' ')}`);
    }
  });

  test('case 55: with no pass held the flip to status:complete runs as it does, and one the proof-guard refuses uses none', async () => {
    const none = await judgeIn(ghAnswering(passAt('marks', null), PROOF), flip('complete'), CWD_REPO);
    assert.deepStrictEqual([none.code, none.spent], [0, null], 'no pass held');
    const at = ghAnswering(passAt('marks', 'pass cwd/repo#7'), 'looks good to me');
    assert.strictEqual((await judgeIn(at, flip('complete'), CWD_REPO)).code, 1, 'the unproved flip');
    assert.strictEqual(textAt(at.file), 'pass cwd/repo#7', 'the pass still held');
  });

  test('cases 54 and 57: with no mark held, a flip to building, gh repo create and a comment on another repo pass, using nothing', async () => {
    const at = passAt('marks', null);
    const calls = [[flip('building'), CWD_REPO], [['repo', 'create', 'me/list', '--private'], ''], [['issue', 'comment', '5', '--repo', 'o/n', '--body', 'x'], 'o/n']];
    for (const [argv, repo] of calls) {
      const { code, spent } = await judgeIn(at, argv, repo);
      assert.deepStrictEqual([code, spent], [0, null], `gh ${argv.join(' ')}`);
    }
  });
});

describe('identity/gate: a grant is given back only into the owner message it was spent from', () => {
  // The line a give-back answers in place of the grants once a newer owner message started new passes.
  const NEWER = /^gh: the grants this call used are not given back, since a newer owner message started new passes: .*\bfile\b.*\bo\/n\b/;

  /** The session's pass stamp file beside the findings pass `findings` (bothPasses), holding `text`. */
  const stampAt = (findings, text) => {
    const at = path.join(path.dirname(path.dirname(findings)), 'claude-pass-stamp', path.basename(findings));
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.writeFileSync(at, text);
  };

  /** judge on a create on o/n under the session's gates, the stamp holding '1' and both passes a grant. */
  const judgedAt = async () => {
    const passes = bothPasses({ findings: 'file', repos: 'o/n' });
    stampAt(passes.findings, '1');
    const env = { ...passes.facts.env, WORKKIT_GATE_JUDGES: '1', WORKKIT_GATE_REPO: 'o/n' };
    return { ...passes, env, verdict: await require(GATE).judge([passes.root, ...CREATE_ON('A thing to build')], env) };
  };

  test('a call that fails once a newer owner message started new passes gets nothing back, one line naming the grants and why', async () => {
    const {
      verdict, env, root, findings, repos,
    } = await judgedAt();
    assert.strictEqual(verdict.code, 0, 'the create passes');
    stampAt(findings, '2');
    fs.writeFileSync(repos, '');
    const lines = await require(GATE).giveBackSpent(verdict.spent, root, env);
    assert.strictEqual(lines.length, 1, `one line, got: ${JSON.stringify(lines)}`);
    assert.match(lines[0], NEWER, 'the grants named, and why');
    assert.deepStrictEqual([textAt(findings), textAt(repos)], [null, ''], 'the new message\'s passes as it left them');
  });

  test('a newer owner message stamped while a give-back waits on the pass\'s lock: neither grant goes into its passes, one line naming both', async () => {
    const {
      verdict, env, root, findings, repos,
    } = await judgedAt();
    const lock = `${findings}.lock`;
    assert.strictEqual(await takeLock(lock), true, 'the test holds the findings pass\'s lock');
    const given = require(GATE).giveBackSpent(verdict.spent, root, env);
    stampAt(findings, '2');
    dropLock(lock);
    const lines = await given;
    assert.strictEqual(lines.length, 1, `one line, got: ${JSON.stringify(lines)}`);
    assert.match(lines[0], NEWER, 'the grants named, and why');
    assert.deepStrictEqual([textAt(findings), textAt(repos)], [null, null], 'the new message\'s passes hold neither grant');
  });

  test('judge reads the stamp before any spend: one that changes during the findings spend leaves spent holding the stamp read first', async () => {
    const passes = bothPasses({ findings: 'file\nfile', repos: 'o/n' });
    // The stamp is a link to the findings pass, so the spend's own write changes the stamp's text.
    const at = path.join(path.dirname(path.dirname(passes.findings)), 'claude-pass-stamp', path.basename(passes.findings));
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.symlinkSync(passes.findings, at, 'file');
    const env = { ...passes.facts.env, WORKKIT_GATE_JUDGES: '1', WORKKIT_GATE_REPO: 'o/n' };
    const verdict = await require(GATE).judge([passes.root, ...CREATE_ON('A thing to build')], env);
    assert.strictEqual(verdict.code, 0, 'the create passes');
    assert.strictEqual(textAt(at), 'file', 'the spend changed the stamp');
    assert.strictEqual(verdict.spent?.stamp, 'file\nfile', 'the stamp as it was before the spend');
  });

  test('a call that fails while the owner message it was spent from still holds gets both grants back', async () => {
    const {
      verdict, env, root, findings, repos,
    } = await judgedAt();
    assert.deepStrictEqual(await require(GATE).giveBackSpent(verdict.spent, root, env), [], 'nothing lost');
    assert.deepStrictEqual([textAt(findings), textAt(repos)], ['file', 'o/n'], 'both held again');
  });

  test('a create whose repos spend is refused once a newer owner message started gets its file grant not given back, the refusal saying why', async () => {
    const { facts, findings, repos } = bothPasses({ findings: 'file', repos: 'o/n' });
    stampAt(findings, '1');
    // The newer message lands between the findings spend and the repos spend, which then finds its grant gone.
    const editMarker = async (marker, ...rest) => {
      if (path.basename(path.dirname(marker)) !== 'claude-repos-pass') return facts.editMarker(marker, ...rest);
      stampAt(findings, '2');
      return false;
    };
    const call = require(GATE).classify(CREATE_ON('A thing to build'), 'o/n');
    const verdicts = await require(GATE).sessionGates(call, { ...facts, editMarker }, '1');
    const deny = verdicts.find((verdict) => verdict?.deny)?.deny ?? '';
    assert.match(deny, USED_FIRST, `the repos grant was used first, got: ${deny}`);
    assert.match(deny.split('\n').at(-1), /^gh: the grants this call used are not given back, since a newer owner message started new passes: .*\bfile\b/, `why, got: ${deny}`);
    assert.deepStrictEqual([textAt(findings), textAt(repos)], [null, 'o/n'], 'the file grant not added to the new message');
  });
});

describe('identity/gate: a create by a chat holding no work folder', () => {
  // An opted-in repo and one with no settings, `plain`, each with origin CWD_REPO, and a machine folder beside them.
  const seed = seeded((dir) => {
    for (const name of ['repo', 'plain']) {
      fs.mkdirSync(path.join(dir, name), { recursive: true });
      mkOriginRepo(path.join(dir, name), `https://github.com/${CWD_REPO}.git`);
    }
    fs.mkdirSync(path.join(dir, 'repo', '.workkit'));
    fs.writeFileSync(path.join(dir, 'repo', '.workkit', 'settings.json'), OPT_IN_SHAPES.current);
    fs.mkdirSync(path.join(dir, 'home', '.workkit'), { recursive: true });
  });

  /**
   * A fresh copy, chat s-1 holding the work folder harness when `held`, the call made from `at` (the opted-in repo
   * by default): the facts, the call's folder, and the env judge runs under.
   */
  const mkChat = (held, at = 'repo') => {
    const dir = mkTmp('gate-work-');
    seed(dir);
    const repo = path.join(dir, at);
    const machine = path.join(dir, 'home', '.workkit');
    const env = nodeHomeEnv(path.join(dir, 'home'), { PATH: process.env.PATH, WORKKIT_USER_DIR: machine, CLAUDE_CODE_SESSION_ID: 's-1' });
    if (held) holdWork(spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: repo, encoding: 'utf8' }).stdout.trim(), 's-1', machine);
    return { facts: mods('facts').bashFacts(ioIn(env), env, { cwd: repo }), repo, env: { ...env, WORKKIT_GATE_JUDGES: '1', WORKKIT_GATE_REPO: CWD_REPO } };
  };
  const CREATE = ['issue', 'create', '--title', 'A thing to build', '--body', 'x'];
  /** The session gates' first refusal of `argv` by `chat`, null for none. */
  const denied = async (chat, argv = CREATE) => (await require(GATE).sessionGates(require(GATE).classify(argv, CWD_REPO), chat.facts, null)).find((verdict) => verdict?.deny)?.deny ?? null;

  test('gh issue create in the opted-in repo, no folder held: refused with the work-guard\'s line, show, take or new, and the one line; judge answers 1, so gh never runs', async () => {
    const chat = mkChat(false);
    assert.strictEqual(refusalMiss(await denied(chat), 'this issue create'), null);
    const verdict = await require(GATE).judge([chat.repo, ...CREATE], chat.env);
    assert.deepStrictEqual([verdict.code, verdict.line], [1, ''], 'refused, nothing journaled');
  });

  test('gh pr create in the opted-in repo, no folder held: refused with the work-guard\'s line for this pr create', async () => {
    const deny = await denied(mkChat(false), ['pr', 'create', '--title', 'A thing to build', '--body', 'x']);
    assert.strictEqual(refusalMiss(deny, 'this pr create'), null);
  });

  test('gh issue create in the opted-in repo, the work folder harness held: no gate refuses it, and judge answers 0', async () => {
    const chat = mkChat(true);
    assert.strictEqual(await denied(chat), null, 'no refusal');
    assert.strictEqual((await require(GATE).judge([chat.repo, ...CREATE], chat.env)).code, 0, 'the create passes');
  });

  test('gh issue create from a repo that has not opted in, no folder held: no gate refuses it', async () => {
    assert.strictEqual(await denied(mkChat(false, 'plain')), null, 'no refusal');
  });
});
