// Tests for hooks/mods/gh.js, the one home of the gh reads the guards share:
// buildingList(run, { repo }), over a recording `run`: the argv it builds, with
// and without --repo, and the answer handed back, gh's text on success, else no
// text and why; stageList with no stage, one list of every open issue; stageListArgv, the one argv of the open issues
// at a stage; the issues at a stage read off gh's answer (stageIssues in hooks/mods/proof.js); changedIssuesArgv, the read of the
// open issues changed last, its --jq run by the real jq; the issues read's argv (issuesReadArgv),
// each issue's answer from its run (issuesAnswered) and its one reader (readIssues, issueViews).

const assert = require('node:assert/strict');
const {
  describe, test, needs, run: runProgram,
} = require('../lib/harness');
const { mods, runResult } = require('../lib/mods-inputs');

const { OFFLINE, NO_ISSUE, RETURNED_NOTHING } = require('../lib/gh-stub-answers');

// A run that records each argv and answers `result`.
const recorder = (result = runResult({ stdout: '{"ok":true}\n' })) => {
  const calls = [];
  const answer = async (argv, init) => { calls.push({ argv: [...argv], init }); return result; };
  return { run: answer, calls };
};

// The argv after the program, whatever spelling of gh it was run as.
const argsOf = (call) => {
  assert.strictEqual(call.argv[0].split(/[\\/]/).pop().replace(/\.exe$/, ''), 'gh', `the program is gh, got: ${call.argv[0]}`);
  return call.argv.slice(1);
};

// The value after a flag, undefined when the flag is not there.
const flag = (args, name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);

describe('gh.js: buildingList', () => {
  test('buildingList asks gh issue list --state open --label status:building, with no --repo when none is given', async () => {
    const { run: r, calls } = recorder();
    await mods('gh').buildingList(r, {});
    assert.strictEqual(calls.length, 1, 'one gh call');
    const args = argsOf(calls[0]);
    assert.deepStrictEqual(args.slice(0, 2), ['issue', 'list'], `the issue list, got: ${args.join(' ')}`);
    assert.strictEqual(flag(args, '--state'), 'open', 'open issues');
    assert.strictEqual(flag(args, '--label'), 'status:building', 'at status:building');
    assert.ok(!args.includes('--repo') && !args.includes('-R'), `no repo named, got: ${args.join(' ')}`);
  });

  test('buildingList with a repo adds --repo <owner/name>', async () => {
    const { run: r, calls } = recorder();
    await mods('gh').buildingList(r, { repo: 'acme/widgets' });
    const args = argsOf(calls[0]);
    assert.strictEqual(flag(args, '--label'), 'status:building', 'at status:building');
    assert.strictEqual(flag(args, '--repo'), 'acme/widgets', `the repo, got: ${args.join(' ')}`);
  });

  test("buildingList answers gh's text; a failed list no text and gh's first stderr line; an empty one that it returned nothing", async () => {
    assert.deepStrictEqual(await mods('gh').buildingList(recorder().run, {}), { text: '{"ok":true}\n', why: '' }, 'the list as gh printed it');
    const failed = recorder(runResult({ exitCode: 1, stderr: `${NO_ISSUE}\nTry again later\n` }));
    assert.deepStrictEqual(await mods('gh').buildingList(failed.run, {}), { text: null, why: NO_ISSUE }, "a failed list names gh's reason");
    const empty = recorder(runResult({ stdout: '\n' }));
    assert.deepStrictEqual(await mods('gh').buildingList(empty.run, {}), { text: null, why: RETURNED_NOTHING }, 'an empty list names no cause gh never gave');
  });
});

describe('gh.js: stageList with no stage', () => {
  test('stageList with a null stage and a repo asks one gh issue list of every open issue, no --label, its run options handed on', async () => {
    const { run: r, calls } = recorder();
    const answer = await mods('gh').stageList(r, null, { repo: 'acme/widgets', cwd: '/w', timeoutMs: 5000 });
    assert.strictEqual(calls.length, 1, 'one gh call');
    assert.deepStrictEqual(argsOf(calls[0]), ['issue', 'list', '--repo', 'acme/widgets', '--state', 'open', '--limit', '1000', '--json', 'number,labels']);
    assert.deepStrictEqual(calls[0].init, { cwd: '/w', timeoutMs: 5000 }, 'the run options');
    assert.deepStrictEqual(answer, { text: '{"ok":true}\n', why: '' }, 'the list as gh printed it');
  });
});

describe('gh.js: the open issues at a stage', () => {
  test('case 48: stageListArgv is gh issue list of the open issues at the stage, its fields number,labels unless given, --repo only when given', () => {
    const { stageListArgv } = mods('gh');
    const argv = stageListArgv('status:building', { repo: 'acme/app', fields: 'number,labels,body' });
    const args = argsOf({ argv });
    assert.deepStrictEqual(args.slice(0, 2), ['issue', 'list'], `the issue list, got: ${args.join(' ')}`);
    for (const [name, value] of [['--state', 'open'], ['--label', 'status:building'], ['--repo', 'acme/app'], ['--json', 'number,labels,body']]) {
      assert.strictEqual(flag(args, name), value, `${name}, got: ${args.join(' ')}`);
    }
    const plain = argsOf({ argv: stageListArgv('status:qa', {}) });
    assert.strictEqual(flag(plain, '--json'), 'number,labels', `the default fields, got: ${plain.join(' ')}`);
    assert.strictEqual(flag(plain, '--label'), 'status:qa', `the stage, got: ${plain.join(' ')}`);
    assert.ok(!plain.includes('--repo') && !plain.includes('-R'), `no repo named, got: ${plain.join(' ')}`);
  });

  test('case 48: stageIssues gives each issue of the answer carrying the stage with its body, and null for an answer that does not parse', () => {
    const { stageIssues } = mods('proof');
    const answer = JSON.stringify([
      { number: 3, labels: [{ name: 'status:building' }, { name: 'type:bug' }], body: '## Spec\nthree' },
      { number: 4, labels: [{ name: 'status:qa' }], body: 'four' },
      { number: 5, labels: [{ name: 'status:building' }], body: '' },
    ]);
    assert.deepStrictEqual(stageIssues(answer, 'status:building'), [{ number: 3, body: '## Spec\nthree' }, { number: 5, body: '' }]);
    assert.deepStrictEqual(stageIssues('[]', 'status:building'), [], 'an empty list');
    assert.strictEqual(stageIssues('not json', 'status:building'), null, 'an answer that does not parse');
  });
});

describe('gh.js: the open issues changed last', () => {
  test('changedIssuesArgv asks gh api for one page of the repo\'s open issues, the folder\'s own with none given, newest change first, and hands back each issue\'s number, title, body and label names, no pull request', { skip: needs('jq') }, () => {
    const args = argsOf({ argv: mods('gh').changedIssuesArgv('acme/widgets') });
    assert.strictEqual(args[0], 'api', `gh api, got: ${args.join(' ')}`);
    const routeIn = (argv) => new URL(argv.find((arg) => /^\/?repos\//.test(arg)), 'https://api.github.com');
    const { pathname, searchParams } = routeIn(args);
    assert.strictEqual(pathname, '/repos/acme/widgets/issues');
    assert.strictEqual(decodeURIComponent(routeIn(argsOf({ argv: mods('gh').changedIssuesArgv() })).pathname), '/repos/{owner}/{repo}/issues', 'gh fills in the folder\'s repo');
    assert.deepStrictEqual(['state', 'sort', 'direction', 'per_page'].map((name) => searchParams.get(name)), ['open', 'updated', 'desc', '100']);
    assert.ok(!args.includes('--paginate'), 'one page');

    // Two issues and a pull request, as GitHub's REST answers them, an empty body null.
    const labels = [{ id: 1, name: 'status:inbox', color: 'ffffff' }];
    const rows = [
      { number: 31, title: 'a: b', body: '## Problem', labels, user: { login: 'octocat' }, state: 'open' },
      { number: 30, title: 'a fix', body: 'x', labels: [], pull_request: { url: 'https://api.github.com/repos/o/n/pulls/30' } },
      { number: 12, title: 'c', body: null, labels: [], comments: 2 },
    ];
    const read = runProgram('jq', ['-c', flag(args, '--jq') ?? flag(args, '-q')], { input: JSON.stringify(rows) });
    const issues = JSON.parse(read.stdout);
    assert.deepStrictEqual(issues.map((issue) => ({ ...issue, body: issue.body ?? '' })), [
      { number: 31, title: 'a: b', body: '## Problem', labels: [{ name: 'status:inbox' }] },
      { number: 12, title: 'c', body: '', labels: [] },
    ]);
  });
});

describe('gh.js: the issues read', () => {
  const APP_12 = { repo: 'acme/app', number: 12 };
  const APP_13 = { repo: 'acme/app', number: 13 };

  const SEEN = 'state labels(first: 100) { nodes { name } }';
  const queryOf = (asked, seen = SEEN) => `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${asked} } }`
    + ` fragment seen on IssueOrPullRequest { ... on Issue { ${seen} } ... on PullRequest { ${seen} } }`;

  test('issuesReadArgv asks gh api graphql for each number under the repo, one alias each, the owner and name as variables', () => {
    const query = queryOf('i0: issueOrPullRequest(number: 12) { ...seen } i1: issueOrPullRequest(number: 13) { ...seen }');
    assert.deepStrictEqual(mods('gh').issuesReadArgv([12, 13], 'state,labels', 'acme/app'), ['gh', 'api', 'graphql', '-f', `query=${query}`, '-f', 'owner=acme', '-f', 'name=app']);
  });

  test("issuesReadArgv asks the fields given; with no repo, gh's {owner} and {repo} placeholders name the folder's", () => {
    const seen = 'body comments(first: 100) { totalCount nodes { body } } url';
    const query = queryOf('i0: issueOrPullRequest(number: 4) { ...seen }', seen);
    assert.deepStrictEqual(mods('gh').issuesReadArgv(['4'], 'body,comments,url'), ['gh', 'api', 'graphql', '-f', `query=${query}`, '-F', 'owner={owner}', '-F', 'name={repo}']);
  });

  test('a number that is not a whole number from 1 to 2147483647 is never sent: its alias left out, its own unread answer, the rest read', () => {
    const { issuesReadArgv, issuesAnswered } = mods('gh');
    const numbers = [12, 0, 2147483648, '1x', 2147483647];
    const query = queryOf('i0: issueOrPullRequest(number: 12) { ...seen } i4: issueOrPullRequest(number: 2147483647) { ...seen }');
    assert.strictEqual(issuesReadArgv(numbers, 'state,labels', 'acme/app')[4], `query=${query}`);
    assert.strictEqual(issuesReadArgv([0, -3], 'state,labels', 'acme/app'), null, 'no read at all when no number may be asked');
    const stdout = JSON.stringify({ data: { repository: { i0: { state: 'OPEN', labels: { nodes: [] } }, i4: { state: 'CLOSED', labels: { nodes: [] } } } } });
    const issues = numbers.map((number) => ({ repo: 'acme/app', number }));
    assert.deepStrictEqual(issuesAnswered({ ok: true, stdout, stderr: '' }, issues).map((a) => a.state ?? a.error), [
      'OPEN', 'no issue can have the number 0', 'no issue can have the number 2147483648', 'no issue can have the number 1x', 'CLOSED',
    ]);
    assert.deepStrictEqual(issuesAnswered(null, issues.slice(1, 3)).map((a) => a.error), ['no issue can have the number 0', 'no issue can have the number 2147483648']);
  });

  test('issuesQueryOf reads back the numbers and fields of the query issuesReadArgv built, and null for any other query', () => {
    const { issuesReadArgv, issuesQueryOf } = mods('gh');
    const query = issuesReadArgv([12, 0, 14], 'url,state,labels', 'acme/app')[4].slice('query='.length);
    assert.deepStrictEqual(issuesQueryOf(query), { numbers: [12, 0, 14], fields: 'url,state,labels' });
    assert.strictEqual(issuesQueryOf(query.replace('state', 'state milestone')), null, 'a field it does not serve');
    assert.strictEqual(issuesQueryOf(query.replace('{ ...seen }', '{ ...seen } x: viewer { login }')), null, 'anything beside the issues');
    assert.strictEqual(issuesQueryOf('query { viewer { login } }'), null, 'another query');
  });

  test('the title is a field the issues read serves: asked, answered, and read back out of the query, which is how a cloud session answers it', () => {
    const { issuesReadArgv, issuesAnswered, issuesQueryOf } = mods('gh');
    const query = issuesReadArgv([12], 'title,body', 'acme/app')[4].slice('query='.length);
    assert.strictEqual(query, queryOf('i0: issueOrPullRequest(number: 12) { ...seen }', 'title body'));
    assert.deepStrictEqual(issuesQueryOf(query), { numbers: [12], fields: 'title,body' });
    const stdout = JSON.stringify({ data: { repository: { i0: { title: 'desktop: the window flickers', body: 'x' } } } });
    assert.deepStrictEqual(issuesAnswered({ ok: true, stdout, stderr: '' }, [APP_12], 'title,body'), [{ ...APP_12, title: 'desktop: the window flickers', body: 'x' }]);
  });

  test('issuesAnswered reads the JSON whatever the exit: a found issue its state and labels, a missing one its own error', () => {
    const stdout = JSON.stringify({
      data: { repository: { i0: { state: 'OPEN', labels: { nodes: [{ name: 'status:qa' }] } }, i1: null } },
      errors: [{ type: 'NOT_FOUND', path: ['repository', 'i1'], message: 'Could not resolve to an issue or pull request with the number of 13.' }],
    });
    assert.deepStrictEqual(mods('gh').issuesAnswered({ ok: false, stdout, stderr: 'gh: Could not resolve to an issue or pull request with the number of 13.\n' }, [APP_12, APP_13]), [
      { ...APP_12, state: 'OPEN', labels: [{ name: 'status:qa' }] },
      { ...APP_13, error: 'Could not resolve to an issue or pull request with the number of 13.' },
    ]);
  });

  test('issuesAnswered with comments asked gives their bodies, and marks `more` on comments cut at the first page', () => {
    const node = (count, bodies) => ({ url: 'https://github.com/acme/app/issues/12', comments: { totalCount: count, nodes: bodies.map((body) => ({ body })) } });
    const stdout = JSON.stringify({ data: { repository: { i0: node(1, ['Proof: x']), i1: node(101, ['a']) } } });
    assert.deepStrictEqual(mods('gh').issuesAnswered({ ok: true, stdout, stderr: '' }, [APP_12, APP_13], 'comments,url'), [
      { ...APP_12, comments: [{ body: 'Proof: x' }], url: 'https://github.com/acme/app/issues/12' },
      {
        ...APP_13, comments: [{ body: 'a' }], more: true, url: 'https://github.com/acme/app/issues/12',
      },
    ]);
  });

  test('issueViews reads ten issues in one gh call and answers each as gh issue view prints it; one cut at its first page of comments is viewed alone', async () => {
    const calls = [];
    const node = (n) => ({ state: 'OPEN', comments: { totalCount: n === 7 ? 150 : 1, nodes: [{ body: `c${n}` }] } });
    const run = async (argv) => {
      calls.push(argv);
      if (argv[1] === 'issue') return runResult({ stdout: '{"state":"OPEN","comments":[]}' });
      const repository = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`i${i}`, i === 9 ? null : node(i + 1)]));
      return runResult({ exitCode: 1, stdout: JSON.stringify({ data: { repository }, errors: [{ path: ['repository', 'i9'], message: 'gone' }] }) });
    };
    const numbers = Array.from({ length: 10 }, (_, i) => i + 1);
    const views = await mods('gh').issueViews(run, numbers, 'state,comments', { repo: 'acme/app', cwd: '/x' });
    assert.deepStrictEqual(calls.map((argv) => argv.slice(1, 3).join(' ')), ['api graphql', 'issue view'], 'one issues read, then #7 alone');
    assert.deepStrictEqual(calls[1].slice(3), ['7', '--repo', 'acme/app', '--json', 'state,comments']);
    assert.deepStrictEqual(views.get(1), { text: '{"state":"OPEN","comments":[{"body":"c1"}]}', why: '' });
    assert.deepStrictEqual(views.get(7), { text: '{"state":"OPEN","comments":[]}', why: '' });
    assert.deepStrictEqual(views.get(10), { text: null, why: 'gone' });
  });

  test('readIssues reads each repo in runs of 100, every read at once, answers in the issues\' order; one cut at its first page of comments is viewed alone', async () => {
    const calls = [];
    let running = 0;
    let most = 0;
    const read = async (argv) => {
      calls.push(argv);
      running += 1;
      most = Math.max(most, running);
      // One turn of the queue: a read started before it ends was started at once.
      await Promise.resolve();
      running -= 1;
      if (argv[1] === 'issue') return { ok: true, stdout: '{"comments":[{"body":"Proof: x"}]}', stderr: '' };
      const named = argv.find((arg) => arg.startsWith('name=')) ?? 'name=app';
      const aliases = [...argv[4].matchAll(/ (i[0-9]+): /g)].map(([, alias]) => alias);
      const repository = Object.fromEntries(aliases.map((alias) => [alias, { comments: { totalCount: named === 'name=lib' ? 101 : 1, nodes: [{ body: alias }] } }]));
      return { ok: true, stdout: JSON.stringify({ data: { repository } }), stderr: '' };
    };
    const issues = [
      ...Array.from({ length: 101 }, (_, i) => ({ repo: 'acme/app', number: i + 1 })),
      { repo: 'acme/lib', number: 7 },
      { repo: 'acme/app', number: 0 },
    ];
    const answers = await mods('gh').readIssues(read, issues, 'comments');
    assert.deepStrictEqual(calls.map((argv) => argv.slice(1, 3).join(' ')), ['api graphql', 'api graphql', 'api graphql', 'issue view'], 'acme/app in two reads, acme/lib in one, then lib#7 alone');
    assert.strictEqual(most, 3, 'the three issues reads at once');
    assert.deepStrictEqual(calls[3].slice(3), ['7', '--repo', 'acme/lib', '--json', 'comments']);
    assert.deepStrictEqual(answers[0], { repo: 'acme/app', number: 1, comments: [{ body: 'i0' }] });
    assert.deepStrictEqual(answers[100], { repo: 'acme/app', number: 101, comments: [{ body: 'i0' }] }, 'the second read of acme/app');
    assert.deepStrictEqual(answers[101], { repo: 'acme/lib', number: 7, comments: [{ body: 'Proof: x' }] }, 'every page, from the view');
    assert.deepStrictEqual(answers[102], { repo: 'acme/app', number: 0, error: 'no issue can have the number 0' });
  });

  test('an empty list asks gh nothing: readIssues answers none, issueViews an empty Map', async () => {
    const { run, calls } = recorder();
    const read = async (argv) => { calls.push({ argv }); return { ok: true, stdout: '', stderr: '' }; };
    assert.deepStrictEqual(await mods('gh').readIssues(read, [], 'state'), []);
    assert.deepStrictEqual(await mods('gh').issueViews(run, [], 'state', { repo: 'acme/app' }), new Map());
    assert.strictEqual(calls.length, 0, 'no gh call');
  });

  test('an issues read is bound to 5 s, and in a cloud session to 70 s: seven waves of 16 issues, each an issue GET and a comments GET bound to 5 s', () => {
    const { issuesReadBound } = mods('gh');
    assert.strictEqual(issuesReadBound(false), 5000);
    assert.strictEqual(issuesReadBound(true), 70000);
  });

  test('case 45: an issues read whose one request is bound to 700 ms is bound to 700, and in a cloud session to 9800, 14 times that', () => {
    const { issuesReadBound } = mods('gh');
    assert.deepStrictEqual([issuesReadBound(false, 700), issuesReadBound(true, 700)], [700, 9800]);
  });

  test("readIssues gives a view that fails or does not parse the view's cause", async () => {
    const node = { comments: { totalCount: 101, nodes: [] } };
    const graphql = { ok: true, stdout: JSON.stringify({ data: { repository: { i0: node } } }), stderr: '' };
    const { readIssues, GH_UNPARSED } = mods('gh');
    for (const [view, error] of [[{ ok: false, stdout: '', stderr: `${OFFLINE}\n` }, OFFLINE], [{ ok: true, stdout: 'not json', stderr: '' }, GH_UNPARSED]]) {
      const answers = await readIssues(async (argv) => (argv[1] === 'issue' ? view : graphql), [APP_12], 'comments');
      assert.deepStrictEqual(answers, [{ ...APP_12, error }], `the cause ${error}`);
    }
  });

  test("issuesAnswered with no data gives every issue the read's cause: a missing repository's error, the bound's line, an answer that does not parse", () => {
    const { issuesAnswered, GH_UNPARSED } = mods('gh');
    const noRepo = JSON.stringify({ data: { repository: null }, errors: [{ type: 'NOT_FOUND', path: ['repository'], message: "Could not resolve to a Repository with the name 'acme/app'." }] });
    const cases = [
      [{ ok: false, stdout: noRepo, stderr: 'gh: Could not resolve\n' }, "Could not resolve to a Repository with the name 'acme/app'."],
      [{ ok: false, stdout: '', stderr: 'no answer within 5000 ms' }, 'no answer within 5000 ms'],
      [{ ok: true, stdout: 'not json\n', stderr: '' }, GH_UNPARSED],
    ];
    for (const [read, error] of cases) {
      assert.deepStrictEqual(issuesAnswered(read, [APP_12, APP_13]), [{ ...APP_12, error }, { ...APP_13, error }], `the cause ${error}`);
    }
  });
});

describe('gh.js: ghSaid', () => {
  test('a gh that never started names gh missing; a failed gh with a silent stderr says gh failed', () => {
    const { ghSaid, GH_MISSING } = mods('gh');
    const enoent = Object.assign(new Error('spawnSync gh ENOENT'), { code: 'ENOENT' });
    assert.strictEqual(ghSaid({ error: enoent, stderr: null }), GH_MISSING, 'no gh on PATH is named as such');
    assert.strictEqual(ghSaid({ stderr: '' }), 'gh failed', 'a silent failure keeps the fallback');
  });
});
