// Tests for the gh shim's cloud path: in a Claude Code cloud session the kit's
// issue, label and auth verbs reach GitHub as REST calls through the real gh,
// printed in gh's own shape. Each case runs a scratch kit's shim with
// CLAUDE_CODE_REMOTE=true against a stub gh answering `gh api` routes from
// fixtures shaped like GitHub's REST answers, then reads the requests and output.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, SPAWN_DEADLINE,
} = require('../../lib/harness');
const { spawnSync, stubToolJs } = require('../../lib/platform');
const { eqArgv, fmtCalls } = require('../../lib/argv-log');
const { mods } = require('../../lib/mods-inputs');
const {
  cloudWorld, assertOk, printedJson, writes, routes,
} = require('../../lib/identity');

const REST = path.join(__dirname, '..', '..', '..', 'workflow', 'identity', 'rest.js');
const CREATED = '2026-10-20T08:00:00Z';
const UPDATED = '2026-10-28T21:38:46Z';

// The proxy's answer for a repo the session has not attached.
const NOT_ATTACHED = 'GitHub access to this repository is not enabled for this session. Use add_repo to request access';

const { runCloud } = cloudWorld();

/** A label as GitHub's REST API answers one. */
const restLabel = (name) => ({
  id: 9000 + name.length,
  node_id: `LA_${name.replace(/\W/g, '')}`,
  url: `https://api.github.com/repos/acme/rostered/labels/${encodeURIComponent(name)}`,
  name,
  color: 'C47206',
  default: false,
  description: `The ${name} label.`,
});

/** An issue as GitHub's REST issues routes answer one; `pr` makes it a pull request. */
const restIssue = (repo, number, {
  labels = [], updatedAt = UPDATED, pr = false, ...rest
} = {}) => ({
  url: `https://api.github.com/repos/${repo}/issues/${number}`,
  html_url: `https://github.com/${repo}/${pr ? 'pull' : 'issues'}/${number}`,
  id: 3000000 + number,
  node_id: `I_kwDO${number}`,
  number,
  title: `Item ${number}`,
  user: { login: 'octocat' },
  labels: labels.map(restLabel),
  state: 'open',
  state_reason: null,
  assignee: null,
  assignees: [],
  milestone: null,
  type: null,
  comments: 0,
  author_association: 'OWNER',
  created_at: CREATED,
  updated_at: updatedAt,
  closed_at: null,
  sub_issues_summary: { total: 0, completed: 0, percent_completed: 0 },
  issue_dependencies_summary: {
    blocked_by: 0, blocking: 0, total_blocked_by: 0, total_blocking: 0,
  },
  body: '',
  ...(pr ? { pull_request: { url: `https://api.github.com/repos/${repo}/pulls/${number}`, html_url: `https://github.com/${repo}/pull/${number}` } } : {}),
  ...rest,
});

/** A comment as GitHub's REST comments routes answer one, never edited. */
const restComment = (number, id, {
  body, login, createdAt, association = 'OWNER',
}) => ({
  id,
  node_id: `IC_kwDO${id}`,
  url: `https://api.github.com/repos/acme/rostered/issues/comments/${id}`,
  html_url: `https://github.com/acme/rostered/issues/${number}#issuecomment-${id}`,
  issue_url: `https://api.github.com/repos/acme/rostered/issues/${number}`,
  user: { login },
  author_association: association,
  minimized: null,
  created_at: createdAt,
  updated_at: createdAt,
  body,
});

// acme/rostered's open status:building issues, two pages of REST: a full page of
// 100 (numbers 300 down to 201, number 250 a pull request), then 200, 199, 198.
const LIST_PAGES = [
  Array.from({ length: 100 }, (_, i) => 300 - i).map((n) => restIssue('acme/rostered', n, {
    labels: n === 300 ? ['status:building', 'agent:claimed'] : ['status:building'],
    updatedAt: n === 300 ? '2026-10-27T09:15:00Z' : UPDATED,
    pr: n === 250,
  })),
  [200, 199, 198].map((n) => restIssue('acme/rostered', n, { labels: ['status:building'] })),
];
const LISTED = [...Array.from({ length: 100 }, (_, i) => 300 - i).filter((n) => n !== 250), 200, 199, 198];

// acme/rostered's labels, the route a label-adding write reads first.
const REPO_LABELS = { 'GET repos/acme/rostered/labels': { pages: [['status:qa', 'status:building', 'agent:claimed', 'status:inbox', 'type:feature'].map(restLabel)] } };
const NO_LABEL = "could not add label: 'status:qq' not found";

describe('identity/gh in a cloud session: auth', () => {
  test('case 1: auth status names the login gh api user answers, exit 0; an empty login exits 1 with gh\'s not-logged-in line', async () => {
    const res = runCloud(['auth', 'status'], { api: { 'GET user': { body: { login: 'octocat', id: 583231, type: 'User' } } } });
    assertOk(res, 'auth status with a login');
    const lines = `${res.stdout}${res.stderr}`.split('\n').filter((l) => l.trim());
    assert.strictEqual(lines.length, 1, `one line, got: ${JSON.stringify(lines)}`);
    assert.ok(lines[0].includes('octocat'), `the line names the login, got: ${lines[0]}`);
    assert.ok(res.requests.some((r) => r.method === 'GET' && r.path === 'user'), `it asked gh api user, got: ${JSON.stringify(res.requests)}`);

    const none = runCloud(['auth', 'status'], { api: { 'GET user': { body: { login: '' } } } });
    assert.strictEqual(none.code, 1, `an empty login exits 1, stdout: ${none.stdout}, stderr: ${none.stderr}`);
    assert.ok(none.stderr.includes('You are not logged into any GitHub hosts. To log in, run: gh auth login'), `with gh's not-logged-in line, got: ${none.stderr}`);
  });
});

describe('identity/gh in a cloud session: issue reads', () => {
  test('case 2: issue list reads every page of open issues with the label, drops the pull request, and prints gh\'s array', async () => {
    const api = {
      'GET repos/acme/rostered/issues': { pages: LIST_PAGES },
      'GET repos/other/rostered/issues': { pages: [[restIssue('other/rostered', 12, { labels: ['status:building'] })]] },
    };
    const list = (limit) => ['issue', 'list', '--state', 'open', '--label', 'status:building', '--json', 'number,labels,updatedAt', '--limit', limit];

    const res = runCloud(list('1000'), { api });
    assertOk(res, 'issue list');
    assert.ok(res.requests.length > 0, 'it asked gh api');
    const first = res.requests[0];
    assert.deepStrictEqual([first.method, first.path], ['GET', 'repos/acme/rostered/issues'], 'the issues route of the cwd\'s repo');
    assert.deepStrictEqual([first.query.state, first.query.labels, first.query.per_page], ['open', 'status:building', '100'],
      `with state, labels and per_page, got: ${JSON.stringify(first.query)}`);
    const printed = printedJson(res, 'issue list');
    assert.deepStrictEqual(printed.map((i) => i.number), LISTED, 'every issue on both pages, in order, #250 the pull request dropped');
    assert.deepStrictEqual(printed[0].labels.map((l) => l.name), ['status:building', 'agent:claimed'], 'labels[].name');
    assert.strictEqual(printed[0].updatedAt, '2026-10-27T09:15:00Z', 'updatedAt is the issue\'s updated_at');
    assert.strictEqual(printed[101].updatedAt, UPDATED, 'and on the second page too');

    const capped = runCloud(list('5'), { api });
    assertOk(capped, 'issue list --limit 5');
    assert.deepStrictEqual(printedJson(capped, '--limit 5').map((i) => i.number), [300, 299, 298, 297, 296], '--limit caps the array');

    for (const [label, args, env] of [
      ['--repo', [...list('1000'), '--repo', 'other/rostered'], {}],
      ['GH_REPO', list('1000'), { GH_REPO: 'other/rostered' }],
    ]) {
      const other = runCloud(args, { api, env });
      assertOk(other, `issue list, repo from ${label}`);
      assert.deepStrictEqual(other.requests.map((r) => r.path), ['repos/other/rostered/issues'], `${label} picks the repo`);
      assert.deepStrictEqual(printedJson(other, label).map((i) => i.number), [12], `${label}: that repo's issues`);
    }
  });

  test('case 2: issue list --search sends the search to search/issues scoped to the repo\'s open issues, and prints every page\'s items', async () => {
    const page = (numbers) => ({
      total_count: 3, incomplete_results: false, items: numbers.map((n) => restIssue('acme/rostered', n, { labels: ['status:qa'] })),
    });
    const api = { 'GET search/issues': { pages: [page([12, 11]), page([10])] } };
    const res = runCloud(['issue', 'list', '--search', 'no:assignee sort:created-asc', '--json', 'number,labels'], { api });
    assertOk(res, 'issue list --search');
    assert.deepStrictEqual(res.requests.map((r) => [r.method, r.path]), [['GET', 'search/issues']], 'one search request');
    const terms = res.requests[0].query.q.split(/\s+/);
    for (const term of ['repo:acme/rostered', 'is:issue', 'state:open', 'no:assignee', 'sort:created-asc']) {
      assert.ok(terms.includes(term), `the query carries ${term}, got: ${res.requests[0].query.q}`);
    }
    const printed = printedJson(res, 'issue list --search');
    assert.deepStrictEqual(printed.map((i) => i.number), [12, 11, 10], 'every page\'s items, in order');
    assert.deepStrictEqual(printed[0].labels.map((l) => l.name), ['status:qa'], 'labels[].name');
  });

  test('case 2: issue list with no --json prints gh\'s plain rows: number, state, title, labels in their order, updatedAt', async () => {
    const api = {
      'GET repos/acme/rostered/issues': {
        pages: [[
          restIssue('acme/rostered', 9, { labels: ['type:bug', 'status:qa'] }),
          restIssue('acme/rostered', 8, { labels: ['status:building'], updatedAt: '2026-10-27T09:15:00Z' }),
          restIssue('acme/rostered', 5, { pr: true }),
        ]],
      },
    };
    const res = runCloud(['issue', 'list'], { api });
    assertOk(res, 'issue list');
    assert.strictEqual(res.stdout, [
      '9\tOPEN\tItem 9\ttype:bug, status:qa\t2026-10-28T21:38:46Z',
      '8\tOPEN\tItem 8\tstatus:building\t2026-10-27T09:15:00Z',
      '',
    ].join('\n'), 'gh\'s rows, the pull request dropped');
  });

  test('case 3: issue view reads the issue and its comments and prints them with gh\'s field names, state upper-cased', async () => {
    const api = {
      'GET repos/acme/rostered/issues/7': {
        body: restIssue('acme/rostered', 7, { labels: ['status:qa', 'type:bug'], body: 'The body of #7.\n\n## Spec\nIt works.' }),
      },
      'GET repos/acme/rostered/issues/7/comments': {
        pages: [[
          restComment(7, 1001, { body: 'Claimed.', login: 'octocat', createdAt: '2026-10-28T20:00:00Z' }),
          restComment(7, 1002, { body: 'Parked.\nProof: green.', login: 'hubot', createdAt: '2026-10-28T21:00:00Z' }),
        ]],
      },
    };
    const res = runCloud(['issue', 'view', '7', '--json', 'state,labels,comments,url,body'], { api });
    assertOk(res, 'issue view');
    const view = printedJson(res, 'issue view');
    assert.strictEqual(view.state, 'OPEN', 'state as gh prints it');
    assert.strictEqual(view.url, 'https://github.com/acme/rostered/issues/7', 'url is the issue\'s page');
    assert.strictEqual(view.body, 'The body of #7.\n\n## Spec\nIt works.', 'body');
    assert.deepStrictEqual(view.labels.map((l) => l.name), ['status:qa', 'type:bug'], 'labels[].name');
    assert.deepStrictEqual(view.comments.map((c) => [c.body, c.author.login, c.createdAt]), [
      ['Claimed.', 'octocat', '2026-10-28T20:00:00Z'],
      ['Parked.\nProof: green.', 'hubot', '2026-10-28T21:00:00Z'],
    ], 'comments[].body, author.login and createdAt');

    const bare = runCloud(['issue', 'view', '7', '--json', 'state,labels'], { api });
    assertOk(bare, 'issue view without comments');
    assert.deepStrictEqual(bare.requests.map((r) => r.path), ['repos/acme/rostered/issues/7'], 'no comments asked, no /comments request');
  });

  test('case 3: issue view and issue view --comments with no --json print gh\'s plain text', async () => {
    const api = {
      'GET repos/acme/rostered/issues/7': {
        body: restIssue('acme/rostered', 7, { labels: ['type:bug', 'status:qa'], comments: 2, body: 'The body of #7.\n' }),
      },
      'GET repos/acme/rostered/issues/7/comments': {
        pages: [[
          restComment(7, 1001, { body: 'Claimed.', login: 'octocat', createdAt: '2026-10-28T20:00:00Z' }),
          restComment(7, 1002, {
            body: 'Parked.\nProof: green.', login: 'hubot', createdAt: '2026-10-28T21:00:00Z', association: 'NONE',
          }),
        ]],
      },
    };
    const view = runCloud(['issue', 'view', '7'], { api });
    assertOk(view, 'issue view');
    assert.strictEqual(view.stdout, [
      'title:\tItem 7', 'state:\tOPEN', 'author:\toctocat', 'labels:\tstatus:qa, type:bug', 'comments:\t2',
      'assignees:\t', 'projects:\t', 'milestone:\t', 'issue-type:\t', 'parent:\t', 'sub-issues:\t',
      'sub-issues-completed:\t', 'blocked-by:\t', 'blocking:\t', 'number:\t7', '--', 'The body of #7.', '', '',
    ].join('\n'), 'gh\'s header, labels sorted, then the body');

    const comments = runCloud(['issue', 'view', '7', '--comments'], { api });
    assertOk(comments, 'issue view --comments');
    assert.strictEqual(comments.stdout, [
      'author:\toctocat', 'association:\towner', 'edited:\tfalse', 'status:\tnone', '--', 'Claimed.', '--',
      'author:\thubot', 'association:\tnone', 'edited:\tfalse', 'status:\tnone', '--', 'Parked.', 'Proof: green.', '--', '',
    ].join('\n'), 'each comment\'s header, its body, and the rule');
  });
});

describe('identity/gh in a cloud session: issue writes', () => {
  test('case 4: issue edit adds labels with one POST then one DELETE per removed label; a title and body become one PATCH', async () => {
    const base = 'repos/acme/rostered/issues/7';
    const api = {
      ...REPO_LABELS,
      [`POST ${base}/labels`]: { body: [restLabel('status:qa')] },
      [`DELETE ${base}/labels/status:building`]: { body: [restLabel('agent:claimed'), restLabel('status:qa')] },
      [`DELETE ${base}/labels/agent:claimed`]: { body: [restLabel('status:qa')] },
      [`PATCH ${base}`]: { body: restIssue('acme/rostered', 7) },
    };
    const flip = runCloud(['issue', 'edit', '7', '--add-label', 'status:qa', '--remove-label', 'status:building,agent:claimed'], { api });
    assertOk(flip, 'issue edit --add-label --remove-label');
    assert.deepStrictEqual(routes(flip.requests), [
      ['GET', 'repos/acme/rostered/labels'],
      ['POST', `${base}/labels`], ['DELETE', `${base}/labels/status:building`], ['DELETE', `${base}/labels/agent:claimed`],
    ], 'the repo\'s labels read, then the add, then each removal');
    const added = writes(flip)[0].body;
    assert.deepStrictEqual(Array.isArray(added) ? added : added.labels, ['status:qa'], 'the POST carries the added label');

    const text = runCloud(['issue', 'edit', '7', '--title', 'A new title', '--body', 'A new body.'], { api });
    assertOk(text, 'issue edit --title --body');
    assert.deepStrictEqual(routes(writes(text)), [['PATCH', base]], 'one PATCH');
    assert.deepStrictEqual([writes(text)[0].body.title, writes(text)[0].body.body], ['A new title', 'A new body.'], 'carrying the title and body');

    const dir = mkTmp('wk-gh-rest-body-');
    const file = path.join(dir, 'body.md');
    fs.writeFileSync(file, '## Spec\n\nFrom a file.\n');
    const fromFile = runCloud(['issue', 'edit', '7', '--body-file', file], { api });
    assertOk(fromFile, 'issue edit --body-file');
    assert.deepStrictEqual(routes(writes(fromFile)), [['PATCH', base]], 'one PATCH');
    assert.strictEqual(writes(fromFile)[0].body.body, '## Spec\n\nFrom a file.\n', 'carrying the file\'s text as the body');
  });

  test('case 4: issue edit --add-label naming a label the repo lacks exits 1 with gh\'s not-found line and writes nothing; case differs, still found', async () => {
    const base = 'repos/acme/rostered/issues/7';
    const api = { ...REPO_LABELS, [`POST ${base}/labels`]: { body: [restLabel('status:qa')] } };
    const res = runCloud(['issue', 'edit', '7', '--add-label', 'status:qa,status:qq'], { api });
    assert.strictEqual(res.code, 1, `exit 1, stdout: ${res.stdout}, stderr: ${res.stderr}`);
    assert.ok(res.stderr.split('\n').includes(NO_LABEL), `stderr carries gh's not-found line, got: ${res.stderr}`);
    assert.deepStrictEqual(writes(res), [], 'no label is added');

    const cased = runCloud(['issue', 'edit', '7', '--add-label', 'Status:QA'], { api });
    assertOk(cased, 'issue edit --add-label in another case');
    assert.deepStrictEqual(routes(writes(cased)), [['POST', `${base}/labels`]], 'the add goes through, as gh matches a label by name in any case');
  });

  test('case 5: issue comment posts the body, from --body or --body-file, and prints the comment\'s URL', async () => {
    const url = 'https://github.com/acme/rostered/issues/7#issuecomment-2002';
    const api = {
      'POST repos/acme/rostered/issues/7/comments': { status: 201, body: restComment(7, 2002, { body: 'x', login: 'octocat', createdAt: UPDATED }) },
    };
    const res = runCloud(['issue', 'comment', '7', '--body', 'Parked at status:qa.'], { api });
    assertOk(res, 'issue comment --body');
    assert.deepStrictEqual(routes(writes(res)), [['POST', 'repos/acme/rostered/issues/7/comments']], 'one POST to the comments');
    assert.strictEqual(writes(res)[0].body.body, 'Parked at status:qa.', 'carrying the body');
    assert.strictEqual(res.stdout, `${url}\n`, 'the comment URL, as gh prints it');

    const dir = mkTmp('wk-gh-rest-comment-');
    const file = path.join(dir, 'comment.md');
    fs.writeFileSync(file, 'Line one.\nProof: green.\n');
    const fromFile = runCloud(['issue', 'comment', '7', '--body-file', file], { api });
    assertOk(fromFile, 'issue comment --body-file');
    assert.strictEqual(writes(fromFile)[0].body.body, 'Line one.\nProof: green.\n', 'the file\'s text is the body');
    assert.strictEqual(fromFile.stdout, `${url}\n`, 'and the comment URL prints');
  });

  test('issue comment with -R<value> or -R=<value> before the number reads the repo from the flag alone: the number stays the issue\'s', async () => {
    const api = {
      'POST repos/acme/rostered/issues/7/comments': { status: 201, body: restComment(7, 2004, { body: 'x', login: 'octocat', createdAt: UPDATED }) },
    };
    for (const flag of ['-Racme/rostered', '-R=acme/rostered']) {
      const res = runCloud(['issue', 'comment', flag, '7', '--body', 'x'], { api });
      assertOk(res, `issue comment ${flag} 7`);
      assert.deepStrictEqual(routes(writes(res)), [['POST', 'repos/acme/rostered/issues/7/comments']], `${flag}: one POST to issue 7's comments`);
    }
  });

  test('issue comment with -R given twice posts on the last repo, as gh does', async () => {
    const api = {
      'POST repos/acme/rostered/issues/7/comments': { status: 201, body: restComment(7, 2005, { body: 'x', login: 'octocat', createdAt: UPDATED }) },
    };
    const res = runCloud(['issue', 'comment', '7', '-R', 'other/x', '-R', 'acme/rostered', '--body', 'x'], { api });
    assertOk(res, 'issue comment -R other/x -R acme/rostered');
    assert.deepStrictEqual(routes(writes(res)), [['POST', 'repos/acme/rostered/issues/7/comments']], 'one POST on the last -R\'s repo');
  });

  test('case 6: issue close --comment posts the comment, then PATCHes the issue closed', async () => {
    const api = {
      'POST repos/acme/rostered/issues/7/comments': { status: 201, body: restComment(7, 2003, { body: 'x', login: 'octocat', createdAt: UPDATED }) },
      'PATCH repos/acme/rostered/issues/7': { body: restIssue('acme/rostered', 7, { state: 'closed' }) },
    };
    const res = runCloud(['issue', 'close', '7', '--comment', 'Shipped in 1.2.0.'], { api });
    assertOk(res, 'issue close --comment');
    assert.deepStrictEqual(routes(writes(res)), [['POST', 'repos/acme/rostered/issues/7/comments'], ['PATCH', 'repos/acme/rostered/issues/7']],
      'the comment, then the close');
    assert.strictEqual(writes(res)[0].body.body, 'Shipped in 1.2.0.', 'the comment\'s body');
    assert.strictEqual(writes(res)[1].body.state, 'closed', 'the PATCH closes it');
  });

  test('case 6: issue close --reason "not planned" PATCHes the issue closed with REST\'s not_planned reason', async () => {
    const api = { 'PATCH repos/acme/rostered/issues/7': { body: restIssue('acme/rostered', 7, { state: 'closed', state_reason: 'not_planned' }) } };
    const res = runCloud(['issue', 'close', '7', '--reason', 'not planned'], { api });
    assertOk(res, 'issue close --reason');
    assert.deepStrictEqual(routes(writes(res)), [['PATCH', 'repos/acme/rostered/issues/7']], 'one PATCH');
    assert.deepStrictEqual([writes(res)[0].body.state, writes(res)[0].body.state_reason], ['closed', 'not_planned'], 'closed, with the reason');
  });

  test('case 42: issue close --reason duplicate and --duplicate-of 7 each PATCH the issue closed with REST\'s duplicate reason; --reason wontfix is the invalid-reason line and writes nothing', async () => {
    const api = { 'PATCH repos/acme/rostered/issues/9': { body: restIssue('acme/rostered', 9, { state: 'closed', state_reason: 'duplicate' }) } };
    for (const flags of [['--reason', 'duplicate'], ['--duplicate-of', '7']]) {
      const res = runCloud(['issue', 'close', '9', ...flags], { api });
      assertOk(res, `issue close ${flags.join(' ')}`);
      const patches = writes(res).filter((w) => w.method === 'PATCH');
      assert.deepStrictEqual(routes(patches), [['PATCH', 'repos/acme/rostered/issues/9']], `${flags.join(' ')}: one PATCH of the issue`);
      assert.deepStrictEqual([patches[0].body.state, patches[0].body.state_reason], ['closed', 'duplicate'], `${flags.join(' ')}: closed as a duplicate`);
    }
    const wontfix = runCloud(['issue', 'close', '9', '--reason', 'wontfix'], { api });
    assert.strictEqual(wontfix.code, 1, `exit 1, stdout: ${wontfix.stdout}, stderr: ${wontfix.stderr}`);
    assert.match(wontfix.stderr, /invalid/, `the invalid-reason line, got: ${wontfix.stderr}`);
    assert.ok(wontfix.stderr.includes('wontfix'), `naming wontfix, got: ${wontfix.stderr}`);
    assert.deepStrictEqual(writes(wontfix), [], 'nothing is written');
  });

  test('case 7: issue create posts the title, body and labels and prints the new issue\'s URL', async () => {
    const api = {
      ...REPO_LABELS,
      'POST repos/acme/rostered/issues': { status: 201, body: restIssue('acme/rostered', 475, { labels: ['status:inbox', 'type:feature'] }) },
    };
    const res = runCloud(['issue', 'create', '--title', 'A note', '--body', 'Noted.', '--label', 'status:inbox,type:feature'], { api });
    assertOk(res, 'issue create');
    assert.deepStrictEqual(routes(res.requests), [['GET', 'repos/acme/rostered/labels'], ['POST', 'repos/acme/rostered/issues']],
      'the repo\'s labels read, then one POST to the issues');
    const sent = writes(res)[0].body;
    assert.deepStrictEqual([sent.title, sent.body, sent.labels], ['A note', 'Noted.', ['status:inbox', 'type:feature']], 'title, body and labels');
    assert.strictEqual(res.stdout, 'https://github.com/acme/rostered/issues/475\n', 'the issue URL, as gh prints it');
    const alias = runCloud(['issue', 'new', '--title', 'A note', '--body', 'Noted.'], { api });
    assertOk(alias, 'issue new');
    assert.deepStrictEqual(routes(writes(alias)), [['POST', 'repos/acme/rostered/issues']], 'gh\'s alias issue new is the same one POST');
  });

  test('case 7: issue create --label naming a label the repo lacks exits 1 with gh\'s not-found line and creates no issue', async () => {
    const api = { ...REPO_LABELS, 'POST repos/acme/rostered/issues': { status: 201, body: restIssue('acme/rostered', 476) } };
    const res = runCloud(['issue', 'create', '--title', 'A note', '--body', 'Noted.', '--label', 'status:qq,type:feature'], { api });
    assert.strictEqual(res.code, 1, `exit 1, stdout: ${res.stdout}, stderr: ${res.stderr}`);
    assert.strictEqual(res.stderr, `${NO_LABEL}\n`, 'gh\'s not-found line');
    assert.deepStrictEqual(writes(res), [], 'no issue is created');
  });
});

describe('identity/gh in a cloud session: labels', () => {
  test('case 8: label list reads every page; label create POSTs and label edit PATCHes the named label', async () => {
    const names = [...Array.from({ length: 100 }, (_, i) => `area:${String(i).padStart(3, '0')}`), 'status:qa', 'type:bug'];
    const api = {
      'GET repos/acme/rostered/labels': { pages: [names.slice(0, 100).map(restLabel), names.slice(100).map(restLabel)] },
      'POST repos/acme/rostered/labels': { status: 201, body: restLabel('status:new') },
      'PATCH repos/acme/rostered/labels/status:qa': { body: restLabel('status:qa') },
    };
    const res = runCloud(['label', 'list', '--json', 'name,description,color', '--limit', '300'], { api });
    assertOk(res, 'label list');
    const printed = printedJson(res, 'label list');
    assert.deepStrictEqual(printed.map((l) => l.name), names, 'every label on both pages');
    assert.deepStrictEqual([printed[100].description, printed[100].color], ['The status:qa label.', 'C47206'], 'with its description and color');

    const created = runCloud(['label', 'create', 'status:new', '--description', 'A new stage.', '--color', '0E8A16'], { api });
    assertOk(created, 'label create');
    assert.deepStrictEqual(routes(writes(created)), [['POST', 'repos/acme/rostered/labels']], 'one POST to the labels');
    const sent = writes(created)[0].body;
    assert.deepStrictEqual([sent.name, sent.description, sent.color], ['status:new', 'A new stage.', '0E8A16'], 'name, description and color');

    const edited = runCloud(['label', 'edit', 'status:qa', '--description', 'Built, checking.', '--color', 'FBCA04'], { api });
    assertOk(edited, 'label edit');
    assert.deepStrictEqual(routes(writes(edited)), [['PATCH', 'repos/acme/rostered/labels/status:qa']], 'one PATCH to the label');
    const patch = writes(edited)[0].body;
    assert.deepStrictEqual([patch.description, patch.color], ['Built, checking.', 'FBCA04'], 'description and color');
  });

  test('case 8: label edit --name PATCHes the old label with the new name', async () => {
    const api = { 'PATCH repos/acme/rostered/labels/status:qa': { body: restLabel('status:check') } };
    const res = runCloud(['label', 'edit', 'status:qa', '--name', 'status:check'], { api });
    assertOk(res, 'label edit --name');
    assert.deepStrictEqual(routes(writes(res)), [['PATCH', 'repos/acme/rostered/labels/status:qa']], 'one PATCH to the old label');
    assert.strictEqual(writes(res)[0].body.new_name, 'status:check', 'carrying the new name');
  });
});

describe('identity/gh in a cloud session: the issues read', () => {
  const { issuesReadArgv, issuesAnswered } = mods('gh');
  const FIELDS = 'state,labels,url,body,comments';
  const PULL = 'https://github.com/acme/rostered/pull/14';
  const READ_API = {
    'GET repos/acme/rostered/issues/12': { body: restIssue('acme/rostered', 12, { labels: ['status:qa'], body: 'Body 12', comments: 2 }) },
    'GET repos/acme/rostered/issues/12/comments': {
      pages: [[
        restComment(12, 1001, { body: 'Claimed.', login: 'octocat', createdAt: CREATED }),
        restComment(12, 1002, { body: 'Proof: green.', login: 'hubot', createdAt: UPDATED }),
      ]],
    },
    'GET repos/acme/rostered/issues/14': {
      body: restIssue('acme/rostered', 14, {
        state: 'closed', html_url: PULL, pull_request: { url: 'https://api.github.com/repos/acme/rostered/pulls/14', html_url: PULL, merged_at: UPDATED },
      }),
    },
  };
  const NOT_FOUND = 'Could not resolve to an issue or pull request with the number of 13.';

  test('a plan read in a cloud session answers through REST in GraphQL\'s shape: one GET per issue, a missing one null with its NOT_FOUND line, a bad number never sent, exit 1', async () => {
    const res = runCloud(issuesReadArgv([12, 13, 0, 14], FIELDS, 'acme/rostered').slice(1), { api: READ_API });
    assert.strictEqual(res.code, 1, `exit 1 as gh's for a missing issue, stderr: ${res.stderr}`);
    assert.strictEqual(res.stderr, `gh: ${NOT_FOUND}\n`, 'gh\'s line for the missing issue');
    assert.deepStrictEqual(printedJson(res, 'the issues read'), {
      data: {
        repository: {
          i0: {
            state: 'OPEN', labels: { nodes: [{ name: 'status:qa' }] }, url: 'https://github.com/acme/rostered/issues/12', body: 'Body 12',
            comments: { totalCount: 2, nodes: [{ body: 'Claimed.' }, { body: 'Proof: green.' }] },
          },
          i1: null,
          i3: {
            state: 'MERGED', labels: { nodes: [] }, url: PULL, body: '', comments: { totalCount: 0, nodes: [] },
          },
        },
      },
      errors: [{ type: 'NOT_FOUND', path: ['repository', 'i1'], message: NOT_FOUND }],
    });
    assert.deepStrictEqual(routes(res.requests).map((r) => r.join(' ')).sort(), [
      'GET repos/acme/rostered/issues/12', 'GET repos/acme/rostered/issues/12/comments', 'GET repos/acme/rostered/issues/13', 'GET repos/acme/rostered/issues/14',
    ], 'one GET per number asked, comments only where there are some');
    const issues = [12, 13, 0, 14].map((number) => ({ repo: 'acme/rostered', number }));
    assert.deepStrictEqual(issuesAnswered({ ok: false, stdout: res.stdout, stderr: res.stderr }, issues, 'state').map((a) => a.state ?? a.error),
      ['OPEN', NOT_FOUND, 'no issue can have the number 0', 'MERGED'], 'the answers the kit reads, as from GraphQL');
  });

  test('the read with gh\'s {owner} and {repo} placeholders reads the shim\'s repo; any other graphql query runs the real gh whole', async () => {
    const res = runCloud(issuesReadArgv([14], 'state,url').slice(1), { api: READ_API });
    assertOk(res, 'the placeholder read');
    assert.deepStrictEqual(printedJson(res, 'the placeholder read'), { data: { repository: { i0: { state: 'MERGED', url: PULL } } } });

    const other = ['api', 'graphql', '-f', 'query=query { viewer { login } }'];
    const passed = runCloud(other, { api: {} });
    assert.strictEqual(passed.calls.length, 1, `the real gh runs once, got ${fmtCalls(passed.calls)}`);
    assert.ok(eqArgv(passed.calls[0], other), `every argument passed through, got ${fmtCalls(passed.calls)}`);
    assert.deepStrictEqual(routes(passed.requests), [['POST', 'graphql']], 'the real gh\'s own graphql request alone, no REST one');
  });

  test('comments past 100 are read as GraphQL reads them: one GET of the first 100, the full count beside them', async () => {
    const page = (from, n) => Array.from({ length: n }, (_, k) => restComment(15, from + k, { body: `c${from + k}`, login: 'octocat', createdAt: CREATED }));
    const api = {
      'GET repos/acme/rostered/issues/15': { body: restIssue('acme/rostered', 15, { comments: 102 }) },
      'GET repos/acme/rostered/issues/15/comments': { pages: [page(1, 100), page(101, 2)] },
    };
    const res = runCloud(issuesReadArgv([15], 'comments', 'acme/rostered').slice(1), { api });
    assertOk(res, 'the read of an issue with 102 comments');
    const { comments } = printedJson(res, 'the read').data.repository.i0;
    assert.deepStrictEqual([comments.totalCount, comments.nodes.length, comments.nodes.at(-1).body], [102, 100, 'c100'], 'the first 100 and the full count');
    const asked = res.requests.filter((r) => r.path.endsWith('/comments'));
    assert.deepStrictEqual(asked.map((r) => r.query.per_page), ['100'], 'one comments GET, 100 a page');
    assert.strictEqual(issuesAnswered({ ok: true, stdout: res.stdout, stderr: '' }, [{ repo: 'acme/rostered', number: 15 }], 'comments')[0].more, true,
      'the kit reads the rest by gh issue view, as on a machine');
  });

  test('a deleted issue, REST\'s 410 Gone, is unread as a missing one is: its alias null beside its NOT_FOUND line, the rest read', async () => {
    const api = { ...READ_API, 'GET repos/acme/rostered/issues/13': { status: 410, body: { message: 'This issue was deleted' } } };
    const res = runCloud(issuesReadArgv([12, 13], 'state', 'acme/rostered').slice(1), { api });
    assert.strictEqual(res.code, 1, `exit 1 as gh's for a missing issue, stderr: ${res.stderr}`);
    assert.strictEqual(res.stderr, `gh: ${NOT_FOUND}\n`, 'gh\'s line for the missing issue');
    assert.deepStrictEqual(printedJson(res, 'the issues read'), {
      data: { repository: { i0: { state: 'OPEN' }, i1: null } },
      errors: [{ type: 'NOT_FOUND', path: ['repository', 'i1'], message: NOT_FOUND }],
    });
  });

  test('a read of 40 issues runs at most 16 REST reads at once, and more than one', async () => {
    const dir = mkTmp('rest-width-');
    const running = path.join(dir, 'running');
    const seen = path.join(dir, 'seen');
    fs.mkdirSync(running);
    // Each GET marks itself running, waits, notes how many run beside it, then answers its issue.
    const gh = stubToolJs(dir, 'gh', [
      "const fs = require('fs');",
      "const path = require('path');",
      `const { pause } = require(${JSON.stringify(require.resolve('../../../workflow/lib/pause'))});`,
      `const mine = path.join(${JSON.stringify(running)}, String(process.pid));`,
      "fs.writeFileSync(mine, '');",
      'pause(0.2);',
      `fs.appendFileSync(${JSON.stringify(seen)}, \`\${fs.readdirSync(${JSON.stringify(running)}).length}\\n\`);`,
      'fs.rmSync(mine);',
      "const n = Number(process.argv[3].split('/').pop());",
      "process.stdout.write(JSON.stringify({ number: n, state: 'open', labels: [], comments: 0 }));",
    ].join('\n'));
    const numbers = Array.from({ length: 40 }, (_, i) => i + 1);
    const res = spawnSync(process.execPath, [REST, ...issuesReadArgv(numbers, 'state', 'acme/rostered').slice(1)], {
      encoding: 'utf8', env: { ...process.env, WORKKIT_REAL_GH: gh, GH_REPO: 'acme/rostered' }, timeout: SPAWN_DEADLINE,
    });
    assert.strictEqual(res.status, 0, `exit 0, stderr: ${res.stderr}`);
    const counts = fs.readFileSync(seen, 'utf8').trim().split('\n').map(Number);
    assert.strictEqual(counts.length, 40, 'every issue read');
    assert.ok(Math.max(...counts) <= 16, `at most 16 at once, got ${Math.max(...counts)}`);
    assert.ok(Math.max(...counts) > 1, 'and side by side');
  });

  test('a REST read refused for any cause but a missing issue is relayed whole, its stderr and exit, no JSON answer', async () => {
    const api = { ...READ_API, 'GET repos/acme/rostered/issues/13': { status: 403, body: { message: NOT_ATTACHED } } };
    const res = runCloud(issuesReadArgv([12, 13], 'state', 'acme/rostered').slice(1), { api });
    assert.strictEqual(res.code, 1, `exit 1, stderr: ${res.stderr}`);
    assert.ok(res.stderr.includes(NOT_ATTACHED), `the proxy's message, got: ${res.stderr}`);
    const issues = [12, 13].map((number) => ({ repo: 'acme/rostered', number }));
    assert.ok(issuesAnswered({ ok: false, stdout: res.stdout, stderr: res.stderr }, issues).every((a) => a.error?.includes(NOT_ATTACHED)), 'every issue unread, naming the refusal');
  });
});

describe('identity/gh in a cloud session: the gate runs first', () => {
  test('case 9: a planted .env value in a comment bounces before rest.js runs; a flip to status:qa the gate passes reaches rest.js as off the gate', async () => {
    const secret = 'sup3rSecretValue_9f2a';
    const files = { '.env': `API_SECRET=${secret}\n` };
    const leak = runCloud(['issue', 'comment', '1', '--body', `the key is ${secret}`], { files });
    assert.strictEqual(leak.code, 1, `exit 1, stdout: ${leak.stdout}, stderr: ${leak.stderr}`);
    assert.ok(leak.stderr.includes('issue-guard: BLOCKED this gh command: the outbound text carries the value of API_SECRET from a local .env file.'), `stderr carries the issue-guard bounce, got: ${leak.stderr}`);
    assert.deepStrictEqual([leak.calls, leak.requests], [[], []], 'rest.js never ran: no gh call, no request');

    const base = 'repos/acme/rostered/issues/7';
    const api = { ...REPO_LABELS, [`POST ${base}/labels`]: { body: [restLabel('status:qa')] } };
    const flip = runCloud(['issue', 'edit', '7', '--add-label', 'status:qa'], { api, files });
    assertOk(flip, 'issue edit --add-label status:qa');
    assert.deepStrictEqual(routes(flip.requests), [['GET', 'repos/acme/rostered/labels'], ['POST', `${base}/labels`]],
      'the repo\'s labels read, then the add');
  });
});

describe('identity/gh in a cloud session: the proxy\'s refusal', () => {
  test('case 11: a repo the session has not attached answers the proxy\'s 403, relayed with its message, exit 1', async () => {
    const api = { 'GET repos/other/unattached/issues': { status: 403, body: { message: NOT_ATTACHED } } };
    const res = runCloud(['issue', 'list', '--state', 'open', '--json', 'number', '--repo', 'other/unattached'], { api });
    assert.strictEqual(res.code, 1, `gh's exit 1, stderr: ${res.stderr}`);
    assert.ok(res.stderr.includes(NOT_ATTACHED), `stderr carries the proxy's message, got: ${res.stderr}`);
    assert.ok(res.stderr.includes('HTTP 403'), `and its code, got: ${res.stderr}`);
  });
});

describe('identity/gh in a cloud session: what REST does not serve', () => {
  test('a --json field the shim does not serve (blockedBy) exits 1 with one line naming it', async () => {
    const res = runCloud(['issue', 'view', '7', '--json', 'state,blockedBy'], { api: {} });
    assert.strictEqual(res.code, 1, `exit 1, stdout: ${res.stdout}, stderr: ${res.stderr}`);
    const lines = `${res.stdout}${res.stderr}`.split('\n').filter((l) => l.trim());
    assert.strictEqual(lines.length, 1, `one line, got: ${JSON.stringify(lines)}`);
    assert.ok(lines[0].includes('blockedBy'), `the line names the field, got: ${lines[0]}`);
  });

  test('issue create --assignee is an unserved flag: exit 1 with one line naming it, and no issue is created', async () => {
    const api = { 'POST repos/acme/rostered/issues': { status: 201, body: restIssue('acme/rostered', 476) } };
    const res = runCloud(['issue', 'create', '--title', 'A note', '--body', 'Noted.', '--assignee', 'x'], { api });
    assert.strictEqual(res.code, 1, `exit 1, stdout: ${res.stdout}, stderr: ${res.stderr}`);
    const lines = `${res.stdout}${res.stderr}`.split('\n').filter((l) => l.trim());
    assert.strictEqual(lines.length, 1, `one line, got: ${JSON.stringify(lines)}`);
    assert.ok(lines[0].includes('--assignee'), `the line names the flag, got: ${lines[0]}`);
    assert.deepStrictEqual(writes(res), [], 'no issue is created');
  });

  test('a subcommand REST does not serve (issue develop) runs the real gh once, whole, with no gh api call', async () => {
    const argv = ['issue', 'develop', '7', '--name', 'fix-7'];
    const res = runCloud(argv, { api: {} });
    assertOk(res, 'issue develop');
    assert.strictEqual(res.calls.length, 1, `the real gh runs once, got ${fmtCalls(res.calls)}`);
    assert.ok(eqArgv(res.calls[0], argv), `every argument passed through, got ${fmtCalls(res.calls)}`);
    assert.strictEqual(res.requests.length, 0, `no gh api call, got: ${JSON.stringify(res.requests)}`);
  });
});
