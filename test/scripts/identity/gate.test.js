// Tests for workflow/identity/gate.js's classifier, classify(argv, repo): the gh argv the shim hands the gate, read
// into one step per judged issue ({ sub, number, add, remove }), the call's kind (`write` or `read`) and the repo it
// acts on (`repo` when argv names none), whether a close builds nothing (`nothingBuilt`), a transfer's destination
// (`dest`) and a graphql call's node ids (`ids`). A unit case; the wiring is gh-shim.test.js's, the reading of a
// GraphQL document itself test/hooks/graphql.test.js's. And for judge, in this process and as the gate's own: the grants a
// call takes for its run, every one or none, two calls at once among them (the refusals' words: takeFor in
// test/hooks/owner-pass.test.js); the owner's go and pass on an issue, held as marks, which a flip of it uses up;
// no-folder creates; the steps an --input JSON makes; the leak scan; and the session's gates on a call from any folder.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, seeded, start,
} = require('../../lib/harness');
const { chainFacts, mods, said } = require('../../lib/mods-inputs');
const {
  passesOf, ask, recorded, answered,
} = require('../../lib/asks-world');
const { grantLines } = require('../../lib/ship-pass');
const { mkGhWorld } = require('../../lib/gh-world');
const { mkOriginRepo, OPT_IN_SHAPES } = require('../../lib/git-repo');
const { gitPath, nodeHomeEnv, spawnSync } = require('../../lib/platform');
const { ioIn } = require('../../../workflow/lib/io');
const { writePasses } = require('../../../workflow/identity/pass-write.js');
const { refusalMiss } = require('../../lib/mod-fixtures.mjs');
const { holdWork } = require('../../lib/held-work');
const { underEnv } = require('../../lib/under-env');
const { plantPkgRecord } = require('../../lib/suite-record');
const { BLOCK: PROOF_BLOCK, QA_BLOCK } = require('../../hooks/proof-guard/helpers');
const {
  TITLE, AS_FILED, WITHOUT_DONE, SMALL_ITEM, OLD_SHAPE,
} = require('../../tower/spec-bodies');

const GATE = path.join(__dirname, '..', '..', '..', 'workflow', 'identity', 'gate.js');

// The repo the shim resolved from the cwd, which an argv naming its own repo overrides.
const CWD_REPO = 'cwd/repo';

// The title of a review notes issue, whose create files findings.
const NOTES_TITLE = 'review notes from the 0.3.0 ship: findings not fixed';

// The comment line that proves an issue.
const PROOF = 'Proof: unit: npm test -- test/a.test.js';

/** Leaves a touched test file in the repo at `root`, which no green run is recorded for. */
const touchTest = (root) => {
  fs.mkdirSync(path.join(root, 'test'));
  fs.writeFileSync(path.join(root, 'package.json'), '{ "scripts": { "test": "node test" } }\n');
  fs.writeFileSync(path.join(root, 'test', 'a.test.js'), '// a case\n');
};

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

/**
 * The gate as its own process, the form the hook files start: its exit, and what it said on stderr. Each is a run of its
 * own, as each `gh` the shim starts is.
 */
const gateRun = async (args, env) => {
  const gate = start(process.execPath, [GATE, ...args], { env });
  const { status } = await gate.done;
  return { status, stderr: gate.stderr() };
};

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

/** A pass's text, null where it has no file, and the grants and asks it holds, its records left out. */
const textAt = (at) => (fs.existsSync(at) ? fs.readFileSync(at, 'utf8') : null);
const grantsAt = (at) => grantLines(textAt(at));

// A create on o/n through the gate, by the argv the shim hands it.
const CREATE_ON = (title) => ['issue', 'create', '--repo', 'o/n', '--title', title, '--body', AS_FILED];

describe('identity/gate: a create that needs a file grant and a repos grant takes both or none', () => {
  const envOf = (w) => ({ ...w.facts.env, WORKKIT_GATE_JUDGES: '1', WORKKIT_GATE_REPO: 'o/n' });

  test('case 67: two creations at once on one grant: one goes and the other is refused, its own file grant still held', async () => {
    const w = bothPasses({ findings: 'file\nfile', repos: 'o/n' });
    const ran = await Promise.all([1, 2].map(() => gateRun([w.root, ...CREATE_ON(NOTES_TITLE)], envOf(w))));
    assert.deepStrictEqual(ran.map(({ status }) => status).sort(), [0, 1], `one went, got: ${JSON.stringify(ran)}`);
    const { stderr } = ran.find(({ status }) => status === 1);
    assert.ok(stderr.includes('reach-guard: BLOCKED this gh issue create on o/n:'), `the other's refusal, got: ${stderr}`);
    assert.deepStrictEqual([grantsAt(w.findings), grantsAt(w.repos)], [['file'], []], 'one of each used');
  });

  test('a create that passes every gate uses up exactly one of each: file twice and o/n twice each keep one line', async () => {
    const w = bothPasses({ findings: 'file\nfile', repos: 'o/n\no/n' });
    assert.strictEqual((await require(GATE).judge([w.root, ...CREATE_ON(TITLE)], envOf(w))).code, 0, 'the create passes');
    assert.deepStrictEqual([grantsAt(w.findings), grantsAt(w.repos)], [['file'], ['o/n']]);
  });

  test('case 66: a create that fails after an owner message came while it ran: a message about something else leaves both grants held again, "dont file it" neither', async () => {
    for (const [message, held] of [[said(), [['file'], ['o/n']]], [said({}, ['file']), [[], []]]]) {
      const w = bothPasses({ findings: 'file', repos: 'o/n' });
      const { undo } = await require(GATE).judge([w.root, ...CREATE_ON(TITLE)], envOf(w));
      await writePasses({ session: 's-1', home: path.join(w.root, '.workkit'), said: { ...message, guessed: [] } });
      assert.deepStrictEqual(await undo(), [], 'no grant lost');
      assert.deepStrictEqual([grantsAt(w.findings), grantsAt(w.repos)], held);
    }
  });

  test('a question of the agent\'s that still waits is no grant: a review notes create is refused, taking nothing, and the ask stays', async () => {
    const asked = 'ask new 6.1 file - 1 File the guard bug?';
    const w = bothPasses({ findings: asked, repos: 'o/n' });
    assert.strictEqual((await require(GATE).judge([w.root, ...CREATE_ON(NOTES_TITLE)], envOf(w))).code, 1, 'the create is refused');
    assert.deepStrictEqual([textAt(w.findings), textAt(w.repos)], [asked, 'o/n'], 'each pass as it was');
  });
});

describe('identity/gate: a yes worth three creations, and the marks an issue\'s flip uses up', () => {
  // How many calls judgeIn made: each is a run of its own, as each `gh` the shim starts is.
  let calls = 0;
  /** judge on `argv` under the session's gates from a folder whose origin is CWD_REPO, the shim's repo `repo`. */
  const judgeIn = ({ root, facts }, argv, repo) => {
    calls += 1;
    return require(GATE).judge([root, ...argv], {
      ...facts.env, WORKKIT_GATE_JUDGES: '1', WORKKIT_GATE_REPO: repo, WORKKIT_RUN: `${calls}-a`,
    });
  };
  /** The session's <kind> pass holding `text`, from a folder whose origin is CWD_REPO. */
  const passAt = (kind, text) => {
    const at = chainFacts(kind, text);
    mkOriginRepo(at.root, `https://github.com/${CWD_REPO}.git`);
    return at;
  };
  const flip = (label) => ['issue', 'edit', '7', '--add-label', `status:${label}`];
  /** passAt's answer with a real gh, `gh`, that holds #7, in the issue format, its one comment `comment` and its labels `labels`, so no call asks this machine's. */
  const ghAnswering = (at, comment = 'looks good to me', labels = []) => {
    const gh = mkGhWorld({ [CWD_REPO]: [{ number: 7, title: TITLE, body: SMALL_ITEM, comments: [{ author: 'octocat', body: comment }], labels }] });
    return { ...at, gh, facts: { ...at.facts, env: { ...at.facts.env, WORKKIT_REAL_GH: path.join(gh.binDir, 'gh') } } };
  };

  test('case 52: a yes to three issues on one repo opens three creations and refuses a fourth', async () => {
    const asked = recorded(passesOf(), [ask('6.1', 'create', { target: 'o/n', count: 3, words: 'Open 3 pull requests on o/n?' })]);
    const { passes } = await answered(asked, 'yes');
    const at = passAt('repos', passes.repos);
    const codes = [];
    for (let i = 0; i < 4; i += 1) codes.push((await judgeIn(at, CREATE_ON(TITLE), 'o/n')).code);
    assert.deepStrictEqual(codes, [0, 0, 0, 1], 'three pass and the fourth is refused');
  });

  test('cases 54 and 68: a flip to status:building uses up the go on that issue, in any letter case, and clears its ask, another issue\'s kept', async () => {
    const other = 'go cwd/repo#8';
    const asked = 'ask new 3.1 go cwd/repo#7 1 Build repo#7 now?';
    const at = ghAnswering(passAt('marks', ['go Cwd/Repo#7', asked, other].join('\n')));
    assert.strictEqual((await judgeIn(at, flip('building'), CWD_REPO)).code, 0, 'the flip passes');
    assert.deepStrictEqual(grantsAt(at.file), [other], 'the go used, its ask gone');
  });

  test('cases 55 and 68: a flip to status:complete, or the close, uses up the pass on its issue', async () => {
    const [mark, other] = ['pass cwd/repo#7', 'pass cwd/repo#8'];
    for (const argv of [flip('complete'), ['issue', 'close', '7']]) {
      const at = ghAnswering(passAt('marks', [mark, other].join('\n')), PROOF);
      assert.strictEqual((await judgeIn(at, argv, CWD_REPO)).code, 0, `gh ${argv.join(' ')} passes`);
      assert.deepStrictEqual(grantsAt(at.file), [other], `the pass used by gh ${argv.join(' ')}`);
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
      const { code } = await judgeIn(at, argv, CWD_REPO);
      assert.deepStrictEqual([code, textAt(at.file)], [0, 'pass cwd/repo#7'], `gh ${argv.join(' ')}`);
    }
  });

  test('case 55: a flip to status:complete the proof-guard refuses uses no pass', async () => {
    const at = ghAnswering(passAt('marks', 'pass cwd/repo#7'), 'looks good to me');
    assert.strictEqual((await judgeIn(at, flip('complete'), CWD_REPO)).code, 1, 'the unproved flip');
    assert.strictEqual(textAt(at.file), 'pass cwd/repo#7', 'the pass still held');
  });

  test('cases 57 and 68: with no go and no pass held, the flips to building and to complete, gh repo create and a comment on another repo all go through', async () => {
    const at = ghAnswering(passAt('marks', null), PROOF);
    const free = [[flip('building'), CWD_REPO], [flip('complete'), CWD_REPO], [['repo', 'create', 'me/list', '--private'], ''], [['issue', 'comment', '5', '--repo', 'o/n', '--body', 'x'], 'o/n']];
    for (const [argv, repo] of free) assert.strictEqual((await judgeIn(at, argv, repo)).code, 0, `gh ${argv.join(' ')}`);
  });

  describe('a gh api write of #7\'s whole label list, whose own labels are no new ones', () => {
    const [BUG, HIGH] = ['type:bug', 'priority:high'];
    /** A PATCH of #7 to `status`, its other label and one new one, with `fields` beside them. */
    const listing = (status, ...fields) => ['api', '-X', 'PATCH', 'repos/cwd/repo/issues/7', ...[`status:${status}`, BUG, HIGH].flatMap((label) => ['-f', `labels[]=${label}`]), ...fields];
    /** passAt's world whose #7 stands at `status`, its one comment `comment`, the marks pass holding `marks`. */
    const at = (status, { comment = PROOF, marks = null } = {}) => ghAnswering(passAt('marks', marks), comment, [`status:${status}`, BUG]);
    /** The labels a call's journal line says it added and took off. */
    const journaled = ({ line }) => line.split('\t').slice(5, 7);

    test('one that keeps status:complete asks for no proof; one that adds it does', async () => {
      const codes = [];
      for (const status of ['complete', 'qa']) codes.push((await judgeIn(at(status, { comment: 'looks good to me' }), listing('complete'), CWD_REPO)).code);
      assert.deepStrictEqual(codes, [0, 1]);
    });

    test('one that keeps status:qa beside a new body asks for no test record, on the one read the body makes; one that adds it does', async () => {
      const codes = [];
      for (const status of ['qa', 'building']) {
        const world = at(status);
        touchTest(world.root);
        codes.push((await judgeIn(world, listing('qa', '-f', `body=${SMALL_ITEM}`), CWD_REPO)).code);
        if (status === 'qa') assert.deepStrictEqual(world.gh.queried(), [`${CWD_REPO}#7`], 'read once');
      }
      assert.deepStrictEqual(codes, [0, 1]);
    });

    test('one that keeps status:building uses up no go, and one that keeps status:complete no pass; one that adds either does', async () => {
      for (const [act, status, before] of [['go', 'building', 'specced'], ['pass', 'complete', 'qa']]) {
        const mark = `${act} cwd/repo#7`;
        for (const [from, held] of [[status, [mark]], [before, []]]) {
          const world = at(from, { marks: mark });
          assert.strictEqual((await judgeIn(world, listing(status), CWD_REPO)).code, 0, `${from} to ${status} passes`);
          assert.deepStrictEqual(grantsAt(world.file), held, `the ${act}, ${from} to ${status}`);
        }
      }
    });

    test('its journal line names the labels it adds and takes off, on an issue some gate read; on one nobody read, each it sends as added', async () => {
      for (const [from, to, moved] of [
        ['building', 'building', [HIGH, '']],
        ['specced', 'building', [`status:building,${HIGH}`, 'status:specced']],
        ['inbox', 'inbox', [`status:inbox,${BUG},${HIGH}`, '']],
      ]) assert.deepStrictEqual(journaled(await judgeIn(at(from), listing(to), CWD_REPO)), moved, `${from} to ${to}`);
    });

    test('a new title or body alone, with no label sent, takes none off in its journal line', async () => {
      const text = ['api', '-X', 'PATCH', 'repos/cwd/repo/issues/7', '-f', `body=${SMALL_ITEM}`];
      assert.deepStrictEqual(journaled(await judgeIn(at('building'), text, CWD_REPO)), ['', '']);
    });

    test('an edit that only adds names in its line each label it was given, one the issue carries too: a chat\'s claim of an issue moved elsewhere is a claim', async () => {
      for (const adding of [['issue', 'edit', '7', '--add-label', 'status:building'], ['api', 'repos/cwd/repo/issues/7/labels', '-f', 'labels[]=status:building']]) {
        assert.deepStrictEqual(journaled(await judgeIn(at('building'), adding, CWD_REPO)), ['status:building', ''], `gh ${adding.join(' ')}`);
      }
    });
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
  const CREATE = ['issue', 'create', '--title', TITLE, '--body', AS_FILED];

  test('gh issue create or gh pr create in the opted-in repo, no folder held: refused with the work-guard\'s line for it, show, take or new, and the one line, exit 1, so gh never runs', async () => {
    for (const [argv, what] of [[CREATE, 'this issue create'], [['pr', ...CREATE.slice(1)], 'this pr create']]) {
      const chat = mkChat(false);
      const { status, stderr } = await gateRun([chat.repo, ...argv], chat.env);
      assert.deepStrictEqual([status, refusalMiss(stderr, what)], [1, null], what);
    }
  });

  test('gh issue create in the opted-in repo with the work folder harness held, and from a repo that has not opted in with none: each passes', async () => {
    for (const chat of [mkChat(true), mkChat(false, 'plain')]) assert.strictEqual((await require(GATE).judge([chat.repo, ...CREATE], chat.env)).code, 0, chat.repo);
  });
});

describe('identity/gate: the gates from any folder, and an issue out of the format in an --input JSON', () => {
  // `mine` opted in with origin CWD_REPO, `plain` (cwd/plain) not, `none` in no repo, and a machine folder beside them.
  const seed = seeded((dir) => {
    for (const [name, slug] of [['mine', CWD_REPO], ['plain', 'cwd/plain']]) {
      fs.mkdirSync(path.join(dir, name));
      mkOriginRepo(path.join(dir, name), `https://github.com/${slug}.git`);
    }
    fs.mkdirSync(path.join(dir, 'mine', '.workkit'));
    fs.writeFileSync(path.join(dir, 'mine', '.workkit', 'settings.json'), OPT_IN_SHAPES.current);
    fs.mkdirSync(path.join(dir, 'none'));
    fs.mkdirSync(path.join(dir, 'home', '.workkit'), { recursive: true });
  });

  /**
   * The gate on `argv`, a call on `repo` (CWD_REPO by default) from the folder `from`, by chat s-1 started in `session`:
   * its code, what it said, the stand-in gh and the machine folder. The session's gates rule by the call's folder only in
   * `mine`, as the shim says; GitHub holds one old issue on `repo`, 7, with no proof, `issue` its parts that differ.
   * `holds: false` leaves the chat no work folder, `plant` adds files to the world, and `env` changes variables.
   */
  const judgedFrom = async (t, from, session, argv, {
    repo = CWD_REPO, issue = {}, holds = true, plant = () => {}, env: changed = {},
  } = {}) => {
    const dir = mkTmp('gate-from-');
    seed(dir);
    const at = (name) => fs.realpathSync(path.join(dir, name));
    const machine = path.join(at('home'), '.workkit');
    fs.writeFileSync(path.join(machine, '.repos.json'), `${JSON.stringify({ repos: { [gitPath(at('mine'))]: 'enabled' } })}\n`);
    if (holds) holdWork(gitPath(at('mine')), 's-1', machine);
    plant({ mine: at('mine'), from: at(from), machine });
    const record = path.join(machine, 'markers', 'claude-crew-record', 's_1');
    fs.mkdirSync(path.dirname(record), { recursive: true });
    fs.writeFileSync(record, `${JSON.stringify({
      session: 's-1', cwd: at(session), transcript: path.join(at('home'), 's-1.jsonl'), model: null, effort: null,
    })}\n`);
    const gh = mkGhWorld({ [repo]: [{ number: 7, title: TITLE, body: OLD_SHAPE, labels: ['status:inbox'], ...issue }] });
    const env = nodeHomeEnv(at('home'), {
      PATH: process.env.PATH, WORKKIT_USER_DIR: machine, CLAUDE_CODE_SESSION_ID: 's-1', CLAUDECODE: '1',
      WORKKIT_GATE_REPO: repo, WORKKIT_REAL_GH: path.join(gh.binDir, 'gh'), ...(from === 'mine' ? { WORKKIT_GATE_JUDGES: '1' } : {}), ...changed,
    });
    const told = [];
    const stderr = t.mock.method(process.stderr, 'write', (text) => { told.push(String(text)); return true; });
    // The roster is read by the process's own machine folder (workflow/lib/reach.js), as in the shim.
    const { code } = await underEnv({ WORKKIT_USER_DIR: machine }, () => require(GATE).judge([at(from), ...argv], env));
    stderr.mock.restore();
    return {
      code, told: told.join(''), gh, machine,
    };
  };

  test('case 57: an --input JSON that adds status:specced to an old issue is refused as that flip, and one that closes an issue with no Proof: line by safety:proof-guard, as the field does', async (t) => {
    const patch = (json) => {
      const file = path.join(mkTmp('gate-input-'), 'issue.json');
      fs.writeFileSync(file, JSON.stringify(json));
      return ['api', '-X', 'PATCH', `repos/${CWD_REPO}/issues/7`, '--input', file];
    };
    for (const [json, refusal] of [
      [{ labels: ['type:bug', 'status:specced'] }, 'spec-guard: BLOCKED this flip: #7 is not in the issue format: '],
      [{ state: 'closed' }, 'proof-guard: BLOCKED'],
    ]) {
      const { code, told } = await judgedFrom(t, 'mine', 'mine', patch(json));
      assert.strictEqual(code, 1, `${JSON.stringify(json)}: refused, got: ${told}`);
      assert.ok(told.includes(refusal), `${JSON.stringify(json)}, got: ${told}`);
    }
  });

  test('an edit, a filing, a flip and a close whose gh api path names this repo by gh\'s placeholders, {owner}/{repo} or :owner/:repo, are each refused as by its name', async (t) => {
    for (const named of ['{owner}/{repo}', ':owner/:repo']) {
      const issues = `repos/${named}/issues`;
      for (const [argv, refusal] of [
        [['api', '-X', 'PATCH', `${issues}/7`, '-f', `body=${WITHOUT_DONE}`], 'spec-guard: BLOCKED this edit: '],
        [['api', issues, '-f', `title=${TITLE}`, '-f', `body=${WITHOUT_DONE}`], 'spec-guard: BLOCKED this issue create: '],
        [['api', `${issues}/7/labels`, '-f', 'labels[]=status:specced'], 'spec-guard: BLOCKED this flip: #7 '],
        [['api', '-X', 'PATCH', `${issues}/7`, '-f', 'state=closed'], 'proof-guard: BLOCKED'],
      ]) {
        const { code, told } = await judgedFrom(t, 'mine', 'mine', argv);
        assert.strictEqual(code, 1, `gh ${argv.join(' ')}: refused, got: ${told}`);
        assert.ok(told.includes(refusal), `gh ${argv.join(' ')}, got: ${told}`);
      }
    }
  });

  const WRITES = [
    ['a filing', ['issue', 'create', '--repo', CWD_REPO, '--title', TITLE, '--body', WITHOUT_DONE]],
    ['a flip', ['issue', 'edit', '7', '--repo', CWD_REPO, '--add-label', 'status:specced']],
    ['an edit', ['issue', 'edit', '7', '--repo', CWD_REPO, '--body', WITHOUT_DONE]],
  ];

  test('case 58: from a folder in no repo and from a repo that has not opted in, a chat started in an opted-in repo is refused a filing, a flip and an edit out of the format', async (t) => {
    for (const from of ['none', 'plain']) {
      for (const [what, argv] of WRITES) {
        const { code, told } = await judgedFrom(t, from, 'mine', argv);
        assert.strictEqual(code, 1, `${what} from ${from}: refused, got: ${told}`);
        assert.ok(told.includes('spec-guard: BLOCKED'), `${what} from ${from}, got: ${told}`);
      }
    }
  });

  test('case 58: the same three by a chat started in a repo that has not opted in run', async (t) => {
    for (const [what, argv] of WRITES) {
      const { code, told } = await judgedFrom(t, 'none', 'plain', argv);
      assert.strictEqual(code, 0, `${what}, got: ${told}`);
    }
  });

  // The owner's own terminal: no Claude session, and no session id.
  const OWNER = { CLAUDECODE: undefined, CLAUDE_CODE_SESSION_ID: undefined };

  describe('the leak scan', () => {
    const LEAK_OF = (what) => `issue-guard: BLOCKED this gh command: the outbound text carries ${what}.`;
    const LEAK = LEAK_OF('the value of API_SECRET from a local .env file');
    const LEAKING = 'the key is sup3rSecretValue_9f2a\n';
    /** The chat's repo with a .env, whose value LEAKING holds, and two files beside it, one holding that value. */
    const plant = ({ mine }) => {
      fs.writeFileSync(path.join(mine, '.env'), 'API_SECRET=sup3rSecretValue_9f2a\n');
      fs.writeFileSync(path.join(mine, 'leaking.md'), LEAKING);
      fs.writeFileSync(path.join(mine, 'clean.md'), 'The window is drawn once.\n');
    };

    test('leak case 1: a release\'s notes file, at its create and its edit, and a gist\'s file are refused holding a local .env value, and go through clean', async (t) => {
      const calls = [
        (file) => ['release', 'create', 'v1', '-F', file],
        (file) => ['release', 'create', 'v1', `--notes-file=${file}`],
        (file) => ['release', 'edit', 'v1', '--notes-file', file],
        (file) => ['release', 'edit', 'v1', `-F${file}`],
        (file) => ['gist', 'create', file],
        (file) => ['gist', 'create', '--desc', 'the log', 'clean.md', file],
      ];
      for (const call of calls) {
        for (const [file, code] of [['leaking.md', 1], ['clean.md', 0]]) {
          const run = await judgedFrom(t, 'mine', 'mine', call(file), { plant });
          assert.deepStrictEqual([run.code, run.told.includes(LEAK)], [code, code === 1], `gh ${call(file).join(' ')}, got: ${run.told}`);
        }
      }
    });

    test('leak case 2: from a folder in no repo, a chat\'s comment holding a value of its own repo\'s .env is refused; the same text from the owner\'s own terminal runs', async (t) => {
      const comment = ['issue', 'comment', '7', '--repo', CWD_REPO, '--body', LEAKING];
      for (const [env, code] of [[{}, 1], [OWNER, 0]]) {
        const run = await judgedFrom(t, 'none', 'mine', comment, { plant, env });
        assert.deepStrictEqual([run.code, run.told.includes(LEAK)], [code, code === 1], run.told);
      }
    });

    test('leak case 5: a .env value that is a repo\'s name is no secret for a repo on the roster or the one the call is for; with the roster missing or broken it is refused', async (t) => {
      const LEDGER = 'quiet-harbor/tide-ledger';
      const comment = ['issue', 'comment', '7', '--body', `it broke in ${LEDGER} last night`];
      const REFUSED = LEAK_OF('the value of REPO from a local .env file');
      /** The chat's repo with REPO=LEDGER in its .env, and the roster file as `rosterFor(<the ledger's folder>)` answers it, null for none. */
      const withRoster = (rosterFor) => ({ mine, machine }) => {
        fs.writeFileSync(path.join(mine, '.env'), `REPO=${LEDGER}\n`);
        const ledger = path.join(path.dirname(mine), 'ledger');
        fs.mkdirSync(ledger);
        mkOriginRepo(ledger, `https://github.com/${LEDGER}.git`);
        const roster = rosterFor(gitPath(ledger));
        if (roster === null) fs.rmSync(path.join(machine, '.repos.json'));
        else fs.writeFileSync(path.join(machine, '.repos.json'), roster);
      };
      const missing = withRoster(() => null);
      for (const [what, world, code] of [
        ['on the roster', { plant: withRoster((dir) => JSON.stringify({ repos: { [dir]: 'enabled' } })) }, 0],
        ['no roster', { plant: missing }, 1],
        ['a broken roster', { plant: withRoster((dir) => `{ "repos": { "${dir}": "enabled"`) }, 1],
        ['no roster, the call\'s own repo', { plant: missing, repo: LEDGER }, 0],
      ]) {
        const run = await judgedFrom(t, 'mine', 'mine', comment, world);
        assert.deepStrictEqual([run.code, run.told.includes(REFUSED)], [code, code === 1], `${what}, got: ${run.told}`);
      }
    });

    /** The gate on `argv` from the chat's own repo, where the file sent.txt holds `text`. */
    const sending = (t, text, argv) => judgedFrom(t, 'mine', 'mine', argv, { plant: ({ mine }) => fs.writeFileSync(path.join(mine, 'sent.txt'), text) });

    test('leak case 3: an --input body over the 1 MB the scan reads is still judged whole: a graphql query runs, and a close of an issue with no Proof: comment is refused', async (t) => {
      // The filler comes first, so what decides the call sits past the first 1 MB.
      const filler = 'a plain line. '.repeat(80_000);
      const query = await sending(t, JSON.stringify({ variables: { filler }, query: 'query { viewer { login } }' }), ['api', 'graphql', '--input', 'sent.txt']);
      assert.strictEqual(query.code, 0, `the query runs, got: ${query.told}`);
      const close = await sending(t, JSON.stringify({ filler, state: 'closed' }), ['api', '-X', 'PATCH', `repos/${CWD_REPO}/issues/7`, '--input', 'sent.txt']);
      assert.strictEqual(close.code, 1, `the close is refused, got: ${close.told}`);
      assert.ok(close.told.includes(PROOF_BLOCK(7, 'be closed')), `the proof guard's words, got: ${close.told}`);
    });

    test('leak case 4: a gist\'s file and a release\'s notes may hold a long random run, an embedded image or a sha512, but no token; an issue\'s body may hold neither', async (t) => {
      const gist = ['gist', 'create', 'sent.txt'];
      const notes = ['release', 'create', 'v1', '--notes-file', 'sent.txt'];
      const issue = ['issue', 'create', '--title', TITLE, '--body-file', 'sent.txt'];
      const digest = crypto.createHash('sha512').update('a file').digest('base64');
      const RUN = LEAK_OF('a long high-entropy run');
      const TOKEN = LEAK_OF('a GitHub token-shaped string');
      for (const [text, wanted] of [
        [`<img src="data:image/png;base64,iVBORw0KGgo${digest}">\n`, [null, null, RUN]],
        [`"integrity": "sha512-${digest}"\n`, [null, null, RUN]],
        [`the token is ghp_${'A1b2C3d4E5f6G7h8I9j0'}\n`, [TOKEN, TOKEN, TOKEN]],
      ]) {
        for (const [i, argv] of [gist, notes, issue].entries()) {
          const { code, told } = await sending(t, text, argv);
          assert.deepStrictEqual([code, told.includes(wanted[i] ?? 'BLOCKED')], wanted[i] === null ? [0, false] : [1, true], `gh ${argv.join(' ')} of ${text.trim()}, got: ${told}`);
        }
      }
    });
  });

  describe('the proof, work and findings gates on the chat\'s repo, from a folder in no repo and from a repo that has not opted in', () => {
    const CLOSE = ['issue', 'close', '7', '--repo', CWD_REPO];
    const flip = (status) => ['issue', 'edit', '7', '--repo', CWD_REPO, '--add-label', `status:${status}`];
    const create = (verb, title = TITLE) => [verb, 'create', '--repo', CWD_REPO, '--title', title, '--body', AS_FILED];
    const NOTES = create('issue', NOTES_TITLE);
    const PROVED = { issue: { comments: [{ author: 'octocat', body: PROOF }] } };

    /** `argv` from both folders by a chat started in `session`: refused in `refusal`'s words, or run for null; each run's answer. */
    const away = async (t, argv, refusal, { session = 'mine', ...world } = {}) => {
      const runs = [];
      for (const from of ['none', 'plain']) {
        const run = await judgedFrom(t, from, session, argv, world);
        const what = `gh ${argv.join(' ')} from ${from}, got: ${run.told}`;
        assert.strictEqual(run.code, refusal === null ? 0 : 1, what);
        if (refusal !== null) assert.ok(run.told.includes(refusal), what);
        runs.push(run);
      }
      return runs;
    };

    test('away case 1: a close of an issue with no Proof: comment is refused, with the words it gets in the repo\'s own folder', async (t) => {
      await away(t, CLOSE, PROOF_BLOCK(7, 'be closed'));
    });

    test('away case 2: a flip to status:complete is refused with no Proof: comment, and runs with one', async (t) => {
      await away(t, flip('complete'), PROOF_BLOCK(7, 'move to status:complete'));
      await away(t, flip('complete'), null, PROVED);
    });

    test('away case 3: a flip to status:qa is refused while a changed test file of the chat\'s repo has no green run recorded there, and runs once it has', async (t) => {
      await away(t, flip('qa'), QA_BLOCK(1, 'the repo root: test/a.test.js'), { plant: ({ mine }) => touchTest(mine) });
      await away(t, flip('qa'), null, {
        plant: ({ mine, machine }) => {
          touchTest(mine);
          plantPkgRecord(machine, mine, ['.']);
        },
      });
    });

    test('away case 4: a new issue and a new pull request are refused by a chat holding no work folder, and run by one holding a folder', async (t) => {
      for (const verb of ['issue', 'pr']) {
        await away(t, create(verb), `work-guard: BLOCKED this ${verb} create: this chat holds no work folder.`, { holds: false });
        await away(t, create(verb), null);
      }
    });

    test('away case 5: a review notes issue is refused with findings.file off; the owner\'s word to file lets it run and is used up', async (t) => {
      await away(t, NOTES, 'findings-guard: BLOCKED');
      const passOf = (machine) => path.join(machine, 'markers', 'claude-findings-pass', 's_1');
      const runs = await away(t, NOTES, null, {
        plant: ({ machine }) => {
          fs.mkdirSync(path.dirname(passOf(machine)), { recursive: true });
          fs.writeFileSync(passOf(machine), 'file');
        },
      });
      assert.deepStrictEqual(runs.map(({ machine }) => grantsAt(passOf(machine))), [[], []], 'the word used up');
    });

    test('away case 6: every one of them runs for a chat started in a repo that has not opted in', async (t) => {
      for (const argv of [CLOSE, flip('complete'), flip('qa'), create('issue'), create('pr'), NOTES]) {
        await away(t, argv, null, { session: 'plain', holds: false, plant: ({ mine }) => touchTest(mine) });
      }
    });

    test('away case 7: the unproved close runs at the owner\'s own terminal, and under WORKKIT_HOOKS_OFF=1', async (t) => {
      for (const env of [OWNER, { WORKKIT_HOOKS_OFF: '1' }]) await away(t, CLOSE, null, { env });
    });

    test('away case 8: an unproved issue of the repo the shell stands in, which has not opted in, closes with nothing read first', async (t) => {
      const { code, told, gh } = await judgedFrom(t, 'plain', 'mine', ['issue', 'close', '7'], { repo: 'cwd/plain' });
      assert.deepStrictEqual([code, gh.calls()], [0, []], told);
    });

    test('away case 9: a close as not planned runs with no Proof: comment', async (t) => {
      await away(t, [...CLOSE, '--reason', 'not planned'], null);
    });

    test('away case 10: a body file named by a relative path is the one in the folder the shell stands in, never the one in the chat\'s repo', async (t) => {
      const argv = [...create('issue').slice(0, -2), '--body-file', 'body.md'];
      for (const [here, inRepo, refusal] of [[WITHOUT_DONE, AS_FILED, 'spec-guard: BLOCKED this issue create: ## Done is missing'], [AS_FILED, WITHOUT_DONE, null]]) {
        await away(t, argv, refusal, {
          plant: ({ mine, from }) => {
            fs.writeFileSync(path.join(from, 'body.md'), here);
            fs.writeFileSync(path.join(mine, 'body.md'), inRepo);
          },
        });
      }
    });
  });
});
