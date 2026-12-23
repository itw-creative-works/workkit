// Tests for safety:reach-guard's reachVerdict({ call, facts }) in hooks/mods/reach-guard.js: a call that makes a new
// issue or pull request on a repo other than the session's own passes only when the session's grants cover it, one on a
// slug line answering the repos it spends, a graphql one judged on its Repository ids alone and one creation to a call;
// every other write there passes untouched, the call read by the gate's classify from its argv and the repo the shim
// resolved. `facts` are the session's own slug, the cwd's slug, the repos pass text, the ship pass text, the cwd's repo
// root, the reach test and the home repo's slug, which only a slug line opens. And spendReachPass, a grant used; one held
// again once the call failed: giveBackPass in ./owner-pass.test.js. The GraphQL document reading: ./graphql.test.js. The
// wiring, a real gh call through the shim with a crew record and the pass files on disk: test/scripts/identity/gh-shim.test.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods, chainFacts, passFacts } = require('../lib/mods-inputs');
const { mkOriginRepo, OPT_IN_SHAPES } = require('../lib/git-repo');
const { underEnv } = require('../lib/under-env');
const { isUnrecorded, OPENS } = require('../lib/ship-pass');

const { classify, sessionGates } = require(path.join(__dirname, '..', '..', 'workflow', 'identity', 'gate.js'));

// The session's own repo, the folder the call runs from, and its root.
const OWN = 'me/here';
const ROOT = '/w/shipped';

/**
 * The verdict for `argv` acting on `repo` (the shim's resolved repo), the session at `own` (OWN), the call from `here`
 * at ROOT, the repos pass holding `repos` and the ship pass `ship` (null: no file), `reach` the slugs in reach,
 * `pair` the public repo paired with the session's root, `herePair` the one paired with the cwd's, `nodes`
 * the node read of a graphql call's ids (null: no id), and `home` the home repo's slug (null: none).
 */
const verdict = (argv, repo, {
  own = OWN, here = OWN, repos = null, ship = null, reach = [], pair = null, herePair = null, nodes = null, home = null,
} = {}) => mods('reach-guard').reachVerdict({
  call: classify(argv, repo),
  facts: {
    own, pair, here, herePair, repos, shipHeld: ship, root: ROOT, inReach: (slug) => reach.includes(slug.toLowerCase()), nodes, home,
  },
});

const denyOf = (r) => (r && typeof r.deny === 'string' ? r.deny : null);

/** The call passes the guard. */
const passes = async (pending, what) => assert.strictEqual(denyOf(await pending), null, `${what} passes`);

/** The call is refused, the refusal naming `slug` as a repo not granted. */
const refused = async (pending, slug, what) => {
  const deny = denyOf(await pending);
  assert.ok(deny && deny.startsWith('reach-guard: BLOCKED'), `${what} is refused, got: ${deny}`);
  assert.ok(deny.includes(slug), `${what}: the refusal names ${slug}, got: ${deny}`);
};

const CREATE = ['issue', 'create', '--title', 'A thing to build', '--body', 'x'];

describe('reach-guard: a creation on another repo waits for the owner\'s word', () => {
  test('gh issue create --repo o/n with no grant is refused; with the repos pass holding o/n it runs', async () => {
    const argv = [...CREATE, '--repo', 'o/n'];
    await refused(verdict(argv, 'o/n', {}), 'o/n', 'the create with no grant');
    await passes(verdict(argv, 'o/n', { repos: 'o/n' }), 'the create with the repo granted');
  });

  test('gh pr create --repo o/n with no grant is refused, the refusal naming the pr verb', async () => {
    const deny = denyOf(await verdict(['pr', 'create', '--repo', 'o/n', '--title', 'A fix', '--body', 'x'], 'o/n', {}));
    assert.ok(deny && deny.startsWith('reach-guard: BLOCKED this gh pr create on o/n:'), `the pr create is refused, got: ${deny}`);
  });

  test('a gh api POST to exactly a repo\'s issues or pulls route with no grant is refused; once the repos pass names the repo it runs', async () => {
    const creates = [
      ['api', '-X', 'POST', 'repos/o/n/issues', '-f', 'title=A thing'],
      ['api', '-X', 'POST', 'repos/o/n/pulls', '-f', 'title=A fix', '-f', 'head=fix', '-f', 'base=main'],
    ];
    for (const argv of creates) {
      await refused(verdict(argv, OWN, {}), 'o/n', `gh ${argv.join(' ')}`);
      await passes(verdict(argv, OWN, { repos: 'o/n' }), `gh ${argv.join(' ')} with the repo granted`);
    }
  });

  test('gh issue transfer 5 o/dest from the session\'s own repo with no grant is refused naming o/dest; a transfer out of o/n into the session\'s own repo runs', async () => {
    const deny = denyOf(await verdict(['issue', 'transfer', '5', 'o/dest'], OWN, {}));
    assert.ok(deny && deny.includes('on o/dest:'), `the refusal names the destination, got: ${deny}`);
    await passes(verdict(['issue', 'transfer', '5', OWN], 'o/n', {}), 'a transfer from o/n into the session\'s own repo');
  });

  test('a transfer out of o/n into o/dest names o/dest, never o/n, and runs once o/dest is granted', async () => {
    const move = ['issue', 'transfer', '7', 'o/dest'];
    const deny = denyOf(await verdict(move, 'o/n', {}));
    assert.ok(deny && !deny.includes('o/n and'), `the source is not named, got: ${deny}`);
    await passes(verdict(move, 'o/n', { repos: 'o/dest' }), 'the transfer with its destination granted');
  });

  test('gh\'s aliases issue new and pr new are creations: each with no grant is refused, named as the create', async () => {
    for (const verb of ['issue', 'pr']) {
      const deny = denyOf(await verdict([verb, 'new', '--repo', 'o/n', '--title', 'x', '--body', 'y'], 'o/n', {}));
      assert.ok(deny && deny.startsWith(`reach-guard: BLOCKED this gh ${verb} create on o/n:`), `gh ${verb} new is refused, got: ${deny}`);
    }
  });

  test('a create with a repeated -R is judged on the last, the repo gh files on', async () => {
    await refused(verdict([...CREATE, '-R', OWN, '-R', 'o/n'], ''), 'o/n', 'the create whose last -R is o/n');
    await passes(verdict([...CREATE, '-R', 'o/n', '-R', OWN], ''), 'the create whose last -R is the session\'s own');
  });

  test('a POST to the issues route whose last -X is POST, its first GET, is refused', async () => {
    await refused(verdict(['api', '-X', 'GET', '-X', 'POST', 'repos/o/n/issues', '-f', 'title=x'], OWN), 'o/n', 'the POST whose first -X is GET');
  });
});

describe('reach-guard: every other write on another repo runs untouched', () => {
  test('gh issue comment, edit, close, reopen, delete, lock, pin and develop, and gh pr comment, edit, close, merge, review and ready on o/n with no grant each run', async () => {
    const writes = [
      ['issue', 'comment', '5', '--body', 'x'],
      ['issue', 'edit', '5', '--add-label', 'status:qa'],
      ['issue', 'close', '5'],
      ['issue', 'reopen', '5'],
      ['issue', 'delete', '5', '--yes'],
      ['issue', 'lock', '5'],
      ['issue', 'pin', '5'],
      ['issue', 'develop', '5'],
      ['pr', 'comment', '5', '--body', 'x'],
      ['pr', 'edit', '5', '--title', 'x'],
      ['pr', 'close', '5'],
      ['pr', 'merge', '5', '--squash'],
      ['pr', 'review', '5', '--approve'],
      ['pr', 'ready', '5'],
    ];
    for (const argv of writes) await passes(verdict([...argv, '--repo', 'o/n'], 'o/n', {}), `gh ${argv.join(' ')} on o/n`);
  });

  test('a gh api write below the issues or pulls route runs with no grant: a comment POST, an issue PATCH, a pull request comment and a merge', async () => {
    const writes = [
      ['api', '-X', 'POST', 'repos/o/n/issues/5/comments', '-f', 'body=x'],
      ['api', '-X', 'PATCH', 'repos/o/n/issues/5', '-f', 'state=closed'],
      ['api', '-X', 'POST', 'repos/o/n/pulls/5/comments', '-f', 'body=x'],
      ['api', '-X', 'PUT', 'repos/o/n/pulls/5/merge'],
    ];
    for (const argv of writes) await passes(verdict(argv, OWN, {}), `gh ${argv.join(' ')}`);
  });

  test('gh issue develop --list and gh pr view on another repo, both reads, run', async () => {
    await passes(verdict(['issue', 'develop', '7', '--list', '--repo', 'o/n'], 'o/n', {}), 'gh issue develop --list on another repo');
    await passes(verdict(['pr', 'view', '5', '--repo', 'o/n'], 'o/n', {}), 'gh pr view on another repo');
  });
});

describe('reach-guard: the grants that cover another repo', () => {
  test('case 24: a repos pass holding triage or checkpoint covers a repo in reach, never one out of it', async () => {
    for (const word of ['triage', 'checkpoint']) {
      await passes(verdict(CREATE, 'me/there', { repos: word, reach: ['me/there'] }), `${word}, a create on a repo in reach`);
      await refused(verdict(CREATE, 'me/far', { repos: word, reach: ['me/there'] }), 'me/far', `${word}, a create on a repo out of reach`);
    }
  });

  test('case 25: the ship pass covers the repo of the call\'s own folder until its shipped line; the repos pass\'s ship covers it after; a third repo is never covered', async () => {
    const from = { here: 'me/shipped', reach: ['me/shipped', 'me/third'] };
    await passes(verdict(CREATE, 'me/shipped', { ...from, ship: 'ship' }), 'a create on the shipped repo under ship');
    await refused(verdict(CREATE, 'me/shipped', { ...from, ship: `ship\nshipped ${ROOT}` }), 'me/shipped', 'the same create after the cut');
    await passes(verdict(CREATE, 'me/shipped', { ...from, ship: `ship\nshipped ${ROOT}`, repos: 'ship' }), 'the same create under the repos pass\'s ship');
    await refused(verdict(CREATE, 'me/third', { ...from, ship: 'ship', repos: 'ship' }), 'me/third', 'a create from that folder on a third repo');
  });

  test('the public repo paired with the session\'s repo counts as its own: its create passes with an empty pass, any letter case, and another repo\'s is still refused', async () => {
    await passes(verdict(CREATE, 'me/public', { pair: 'Me/Public' }), 'a create on the paired public repo');
    await refused(verdict(CREATE, 'me/other', { pair: 'me/public' }), 'me/other', 'a create on a repo that is no pair');
    await refused(verdict(CREATE, 'me/public', {}), 'me/public', 'the same create with no pair');
  });

  test('the public repo paired with the cwd\'s repo counts only while a ship covers that repo: from another opted-in repo\'s folder with no ship its create is held', async () => {
    const from = { here: 'me/app', herePair: 'me/app-public' };
    await refused(verdict(CREATE, 'me/app-public', from), 'me/app-public', 'a create on the cwd\'s pair with no ship');
    await refused(verdict(CREATE, 'me/app-public', { ...from, ship: `ship\nshipped ${ROOT}` }), 'me/app-public', 'the same create after the cut');
    await passes(verdict(CREATE, 'me/app-public', { ...from, ship: 'ship' }), 'the same create while the ship pass covers the cwd\'s repo');
    await passes(verdict(CREATE, 'me/app-public', { ...from, repos: 'ship' }), 'the same create under the repos pass\'s ship');
  });

  test('an ask line in the repos pass grants nothing by itself: the create stays refused until the owner\'s yes turns it into the slug', async () => {
    await refused(verdict(CREATE, 'me/there', { repos: 'ask new 6.1 create me/there 1 File the ruling on me/there?' }), 'me/there', 'a create with the ask pending');
    await passes(verdict(CREATE, 'me/there', { repos: 'me/there' }), 'the same create once the yes granted it');
  });
});

describe('reach-guard: one grant opens one creation', () => {
  test('a create the repos pass\'s slug covers, in any letter case, passes carrying that repo to spend', async () => {
    assert.deepStrictEqual(await verdict(CREATE, 'me/there', { repos: 'Me/There' }), { spends: ['me/there'] }, 'the granted create');
    const post = ['api', '-X', 'POST', 'repos/o/n/issues', '-f', 'title=A thing'];
    assert.deepStrictEqual(await verdict(post, OWN, { repos: 'o/n' }), { spends: ['o/n'] }, 'the granted POST');
  });

  /** The repos a create on `repo` passes spending, none when it spends nothing. */
  const spendsOf = async (repo, given) => {
    const got = await verdict(CREATE, repo, given);
    assert.strictEqual(denyOf(got), null, `the create on ${repo} passes`);
    return got?.spends ?? [];
  };

  test('a create on the session\'s own repo or its public pair spends nothing, a slug line of it held; nor does one a step word covers with no slug line held', async () => {
    const free = [
      [OWN, { repos: OWN }, 'the session\'s own repo'],
      ['me/public', { pair: 'me/public', repos: 'me/public' }, 'the public pair'],
      ['me/there', { repos: 'checkpoint\nme/web', reach: ['me/there'] }, 'checkpoint beside another repo\'s slug'],
      ['me/shipped', { here: 'me/shipped', ship: 'ship' }, 'the ship of the cwd\'s repo'],
    ];
    for (const [repo, given, what] of free) assert.deepStrictEqual(await spendsOf(repo, given), [], what);
  });

  test('a create that triage, checkpoint or a ship covers spends the slug line held for its repo too', async () => {
    const covered = [
      ['me/there', { repos: 'triage\nme/there', reach: ['me/there'] }, 'triage'],
      ['me/there', { repos: 'checkpoint\nme/there', reach: ['me/there'] }, 'checkpoint'],
      ['me/shipped', { here: 'me/shipped', repos: 'ship\nme/shipped' }, 'the repos pass\'s ship'],
      ['me/shipped', { here: 'me/shipped', ship: 'ship', repos: 'me/shipped' }, 'the ship pass'],
    ];
    for (const [repo, given, what] of covered) assert.deepStrictEqual(await spendsOf(repo, given), [repo], what);
  });

  test('a create triage covers passes when another call used the slug line between the read and the locked edit', async () => {
    const { facts, root } = chainFacts('repos', 'triage\nme/there');
    mkOriginRepo(root, `https://github.com/${OWN}.git`);
    const there = path.join(root, 'there');
    fs.mkdirSync(path.join(there, '.workkit'), { recursive: true });
    mkOriginRepo(there, 'https://github.com/me/there.git');
    fs.writeFileSync(path.join(there, '.workkit', 'settings.json'), OPT_IN_SHAPES.current);
    fs.writeFileSync(path.join(root, '.workkit', '.repos.json'), JSON.stringify({ repos: { [there]: 'enabled' } }));
    // The locked edit finds the pass as the other call left it, the slug line gone.
    let edits = 0;
    const used = { ...facts, editMarker: async (p, edit) => { edits += 1; return (await edit('triage')) !== 'triage'; } };
    const call = classify([...CREATE, '--repo', 'me/there'], 'me/there');
    const verdicts = await underEnv({ WORKKIT_USER_DIR: path.join(root, '.workkit'), HOME: root, USERPROFILE: root }, () => sessionGates(call, used, null));
    assert.strictEqual(edits, 1, 'the create went to use the line');
    assert.deepStrictEqual(verdicts.map(denyOf).filter(Boolean), [], 'and the word still covers it');
  });

  test('a creation whose repos pass cannot be written is refused with the one refusal of a grant that could not be recorded, naming the creation and its repo', async () => {
    const { facts } = passFacts({ text: 'o/n', writeFails: true });
    const line = denyOf(await mods('reach-guard').spendReachPass(facts, classify(CREATE, 'o/n'), ['o/n']));
    assert.ok(isUnrecorded(line, 'reach-guard', 'gh issue create on o/n'), `the one unrecorded refusal, got: ${line}`);
  });

  test('a creation on two repos uses the grant of each, and the pass its spend emptied is gone', async () => {
    const { facts, file } = chainFacts('repos', 'o/n\nme/web');
    assert.strictEqual(await mods('reach-guard').spendReachPass(facts, classify(CREATE, 'o/n'), ['o/n', 'me/web']), null, 'both grants used');
    assert.strictEqual(fs.existsSync(file), false, 'the emptied pass removed');
  });
});

describe('reach-guard: the refusal', () => {
  test('the refusal names the creation, the repo and the session\'s own, then ends with what opens it, the repo\'s name in the place of a word', async () => {
    const lines = denyOf(await verdict(CREATE, 'me/there', {})).split('\n');
    assert.deepStrictEqual(lines, [
      'reach-guard: BLOCKED this gh issue create on me/there: it makes a new issue or pull request on a repo other than this session\'s own (me/here), and no unused word of the owner\'s opens one there.',
      OPENS('create', { repo: 'me/there' }),
    ]);
  });

  test('a creation another call took the grant of first is refused, ending with what opens it, the home repo on his yes alone', async () => {
    for (const [slug, home] of [['o/n', null], ['me/home', 'me/home']]) {
      const { facts, root } = chainFacts('repos', '');
      // The machine's settings, which name the home repo (homeRepoOf), in the facts' own WORKKIT_USER_DIR.
      if (home !== null) fs.writeFileSync(path.join(root, '.workkit', 'settings.json'), JSON.stringify({ site: { repo: home } }));
      const line = denyOf(await mods('reach-guard').spendReachPass(facts, classify(CREATE, slug), [slug]));
      assert.ok(line?.trimEnd().endsWith(OPENS('create', { repo: slug, home: home !== null })), `${slug}: the refusal ends with what opens it, got: ${line}`);
    }
  });
});

// The home repo (`site.repo`), its refusal's first line for a gh issue create, and the line saying what it is for.
const HOME_REPO = 'me/home';
const HOME_FIRST = `reach-guard: BLOCKED this gh issue create on ${HOME_REPO}: it makes a new issue or pull request on the home repo, which only the owner's yes to an ask opens, and no unused yes of his opens one.`;
const HOME_PURPOSE = 'The home repo is for big cross-repo work, a parent with a linked sub-issue holding the work in each repo; one repo\'s work is filed on that repo.';

/** The create is refused with the home repo's refusal. */
const homeRefused = async (pending, what) => {
  const deny = denyOf(await pending);
  assert.strictEqual(deny?.split('\n')[0], HOME_FIRST, `${what} gets the home repo's refusal, got: ${deny}`);
};

describe('reach-guard: the home repo opens only on the owner\'s yes to an ask', () => {
  test('under triage or checkpoint with the home repo in reach, a create on it is refused, while one on another repo in reach passes', async () => {
    const reach = [HOME_REPO, 'me/there'];
    for (const word of ['triage', 'checkpoint']) {
      await homeRefused(verdict(CREATE, HOME_REPO, { home: HOME_REPO, repos: word, reach }), `${word}, a create on the home repo`);
      await passes(verdict(CREATE, 'me/there', { home: HOME_REPO, repos: word, reach }), `${word}, a create on another repo in reach`);
    }
  });

  test('from the home repo\'s own folder, the repos pass\'s ship and a ship pass covering it each leave a create there refused', async () => {
    const from = { home: HOME_REPO, here: HOME_REPO, reach: [HOME_REPO] };
    await homeRefused(verdict(CREATE, HOME_REPO, { ...from, repos: 'ship' }), 'the repos pass\'s ship');
    await homeRefused(verdict(CREATE, HOME_REPO, { ...from, ship: 'ship' }), 'the ship pass');
  });

  test('a session whose own repo is the home repo is refused a create there with an empty repos pass', async () => {
    await homeRefused(verdict(CREATE, HOME_REPO, { home: HOME_REPO, own: HOME_REPO, here: HOME_REPO }), 'the create on the session\'s own home repo');
  });

  test('a slug line of the home repo passes one create and spends it, triage beside it included; the next create is refused', async () => {
    const given = { home: HOME_REPO, reach: [HOME_REPO] };
    assert.deepStrictEqual(await verdict(CREATE, HOME_REPO, { ...given, repos: HOME_REPO }), { spends: [HOME_REPO] }, 'the slug line alone');
    assert.deepStrictEqual(await verdict(CREATE, HOME_REPO, { ...given, repos: `triage\n${HOME_REPO}` }), { spends: [HOME_REPO] }, 'triage beside the slug line');
    const { facts, file } = chainFacts('repos', `triage\n${HOME_REPO}`);
    assert.strictEqual(await mods('reach-guard').spendReachPass(facts, classify(CREATE, HOME_REPO), [HOME_REPO]), null, 'the grant used');
    await homeRefused(verdict(CREATE, HOME_REPO, { ...given, repos: fs.readFileSync(file, 'utf8') }), 'the second create');
  });

  test('the home repo\'s refusal is its first line, what the home repo is for, then what opens it, his yes alone; another repo\'s refusal is unchanged', async () => {
    const lines = denyOf(await verdict(CREATE, HOME_REPO, { home: HOME_REPO })).split('\n');
    assert.strictEqual(lines.length, 3, `three lines, got: ${lines.join('\n')}`);
    assert.strictEqual(lines[0], HOME_FIRST, 'the first line');
    assert.strictEqual(lines[1], HOME_PURPOSE, 'what the home repo is for');
    assert.strictEqual(lines[2], OPENS('create', { repo: HOME_REPO, home: true }), 'what opens a creation on the home repo');
    const other = denyOf(await verdict(CREATE, 'me/there', { home: HOME_REPO })).split('\n');
    assert.strictEqual(other[0], 'reach-guard: BLOCKED this gh issue create on me/there: it makes a new issue or pull request on a repo other than this session\'s own (me/here), and no unused word of the owner\'s opens one there.', 'another repo\'s first line');
    assert.ok(!other.includes(HOME_PURPOSE), `another repo's refusal says nothing of the home repo, got: ${other.join('\n')}`);
  });
});

// nodeIds(texts) and nodeReposOf(ran, ids): a graphql call's node ids, and the repos gh's node read answers for them.
// GitHub node ids in each shape: an issue, a pull request, a repository, and a legacy (base64) issue id.
const ISSUE_ID = 'I_kwDOJx3Fs85qL9Zt';
const PR_ID = 'PR_kwDOJx3Fs85xYz12';
const REPO_ID = 'R_kgDOJx3Fsw';
const LEGACY_ID = 'MDU6SXNzdWUxMjM0NTY3ODkw';

// The refusal of a graphql creation naming no repository id the guard reads, before the node read or after it.
const NO_REPO_ID = 'reach-guard: BLOCKED this gh api graphql: it makes a new issue or pull request, and it names no repository node id the guard can read, so the guard cannot tell which repo it lands in.';

describe('reach-guard: the node ids a graphql call names', () => {
  test('a field value that is one id whole names it, a legacy id too', () => {
    assert.deepStrictEqual(mods('reach-guard').nodeIds([ISSUE_ID, LEGACY_ID]), [ISSUE_ID, LEGACY_ID], 'two fields, each one id');
  });

  test('an id written as a string literal in a mutation names it; several name each once, in order', () => {
    const one = `mutation { addComment(input: {subjectId: "${ISSUE_ID}", body: "A ruling."}) { clientMutationId } }`;
    assert.deepStrictEqual(mods('reach-guard').nodeIds([one]), [ISSUE_ID], 'the subjectId literal');
    const two = `mutation { a: closeIssue(input: {issueId: "${ISSUE_ID}"}) { clientMutationId } b: closePullRequest(input: {pullRequestId: "${PR_ID}"}) { clientMutationId } }`;
    assert.deepStrictEqual(mods('reach-guard').nodeIds([two, ISSUE_ID]), [ISSUE_ID, PR_ID], 'each id once, in the order they come');
  });

  test('a string literal with an escape is read decoded: a GraphQL \\u0052, a JSON body\'s escaped query, and its escaped variable', () => {
    const graphql = `mutation { createIssue(input: {repositoryId: "\\u0052_kgDOJx3Fsw", title: "A thing"}) { issue { number } } }`;
    assert.deepStrictEqual(mods('reach-guard').nodeIds([graphql]), [REPO_ID], 'the GraphQL escape');
    const query = `mutation { closeIssue(input: {issueId: "${ISSUE_ID}"}) { clientMutationId } }`;
    assert.deepStrictEqual(mods('reach-guard').nodeIds([JSON.stringify({ query })]), [ISSUE_ID], 'the id inside the body\'s query');
    const variable = '{"query": "mutation($r: ID!) { createIssue(input: {repositoryId: $r}) { clientMutationId } }", "variables": {"r": "R_kgDO\\u004ax3Fsw"}}';
    assert.deepStrictEqual(mods('reach-guard').nodeIds([variable]), [REPO_ID], 'the variable\'s escape');
  });

  test('prose holding an id, a query naming none, and a plain body name no id', () => {
    assert.deepStrictEqual(mods('reach-guard').nodeIds([`see ${ISSUE_ID} for the thread`, 'query { viewer { login } }', 'A ruling.']), [], 'no id');
  });
});

describe('reach-guard: the repos a node read answers', () => {
  const ran = (exitCode, out, stderr = '') => ({ exitCode, stdout: typeof out === 'string' ? out : JSON.stringify(out), stderr });

  test('each repository id\'s own name, once; an issue\'s or pull request\'s id names none, since a new item never lands there', () => {
    const answer = {
      data: {
        n0: { repository: { nameWithOwner: 'other/x' } }, n1: { nameWithOwner: 'me/here' }, n2: { nameWithOwner: 'Me/Here' }, n3: { repository: { nameWithOwner: 'other/y' } },
      },
    };
    assert.deepStrictEqual(mods('reach-guard').nodeReposOf(ran(0, answer), [ISSUE_ID, REPO_ID, REPO_ID, PR_ID]), { slugs: ['me/here'], failed: null }, 'the repos');
  });

  test('an id GitHub does not find, and a node that belongs to no repo, name none, the read still answered', () => {
    const missing = {
      data: { n0: null, n1: { nameWithOwner: 'other/x' } },
      errors: [{ type: 'NOT_FOUND', path: ['n0'], message: `Could not resolve to a node with the global id of '${ISSUE_ID}'` }],
    };
    const gone = ran(1, missing, `gh: Could not resolve to a node with the global id of '${ISSUE_ID}'\n`);
    assert.deepStrictEqual(mods('reach-guard').nodeReposOf(gone, [ISSUE_ID, REPO_ID]), { slugs: ['other/x'], failed: null }, 'an id not found');
    assert.deepStrictEqual(mods('reach-guard').nodeReposOf(ran(0, { data: { n0: {} } }), [ISSUE_ID]), { slugs: [], failed: null }, 'a node of no repo');
  });

  test('a read with no JSON answer, or an error other than an id not found, failed, naming gh\'s first stderr line', () => {
    const offline = ran(1, '', 'error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com\n');
    assert.strictEqual(mods('reach-guard').nodeReposOf(offline, [ISSUE_ID]).failed, 'error connecting to api.github.com', 'no answer');
    const forbidden = ran(1, { data: { n0: null }, errors: [{ type: 'FORBIDDEN', path: ['n0'], message: 'Resource not accessible by integration' }] }, 'gh: Resource not accessible by integration\n');
    assert.strictEqual(mods('reach-guard').nodeReposOf(forbidden, [ISSUE_ID]).failed, 'gh: Resource not accessible by integration', 'an error but not found');
  });
});

describe('reach-guard: a graphql call on another repo', () => {
  const nodes = { slugs: ['other/x'], failed: null };

  test('a mutation naming createIssue with another repo\'s repository id and no grant is refused; on the session\'s own repo it runs', async () => {
    const create = ['api', 'graphql', '-f', `query=mutation { createIssue(input: {repositoryId: "${REPO_ID}", title: "A thing"}) { issue { number } } }`];
    const deny = denyOf(await verdict(create, OWN, { nodes }));
    assert.ok(deny && deny.startsWith('reach-guard: BLOCKED this gh api graphql on other/x:'), `the creating mutation is refused, got: ${deny}`);
    await passes(verdict(create, OWN, { nodes: { slugs: [OWN], failed: null } }), 'the same mutation on the session\'s own repo');
  });

  test('a creating mutation that names no node id the guard can read is refused, fail closed, saying it cannot tell the repo', async () => {
    const byVariable = ['api', 'graphql', '-f', 'query=mutation($r: ID!) { createIssue(input: {repositoryId: $r, title: "A thing"}) { issue { number } } }'];
    const deny = denyOf(await verdict(byVariable, OWN));
    assert.strictEqual(deny?.split('\n')[0], NO_REPO_ID, `the refusal, got: ${deny}`);
  });

  test('a mutation naming addComment on another repo\'s issue id runs', async () => {
    const mutation = ['api', 'graphql', '-f', `query=mutation { addComment(input: {subjectId: "${ISSUE_ID}", body: "A ruling."}) { clientMutationId } }`];
    await passes(verdict(mutation, OWN, { nodes }), 'the comment mutation');
  });

  test('a graphql query whose search string holds createIssue runs on another repo\'s node id', async () => {
    const query = ['api', 'graphql', '-f', `query=query { search(query: "createIssue mutation in:title repo:other/x", type: ISSUE, first: 5) { issueCount } node(id: "${ISSUE_ID}") { id } }`];
    await passes(verdict(query, OWN, { nodes }), 'the query');
  });
});

describe('reach-guard: a graphql creation is judged where it lands', () => {
  const ran = (answer) => ({ exitCode: 0, stdout: JSON.stringify(answer), stderr: '' });

  test('a transferIssue out of another repo\'s issue into the session\'s own repository runs: the issue\'s repo is where it comes from', async () => {
    const transfer = ['api', 'graphql', '-f', `query=mutation { transferIssue(input: {issueId: "${ISSUE_ID}", repositoryId: "${REPO_ID}"}) { issue { number } } }`];
    const ids = [ISSUE_ID, REPO_ID];
    const answer = { data: { n0: { repository: { nameWithOwner: 'other/x' } }, n1: { nameWithOwner: OWN } } };
    const nodes = { ids, ...mods('reach-guard').nodeReposOf(ran(answer), ids) };
    await passes(verdict(transfer, OWN, { nodes }), 'the transfer into the session\'s own repo');
  });

  test('a creating mutation whose ids name no repository is refused, fail closed, an issue\'s repo granted or not', async () => {
    const create = ['api', 'graphql', '-f', `query=mutation { createIssue(input: {repositoryId: "${ISSUE_ID}", title: "A thing"}) { issue { number } } }`];
    const answer = { data: { n0: { repository: { nameWithOwner: 'other/x' } } } };
    const nodes = { ids: [ISSUE_ID], ...mods('reach-guard').nodeReposOf(ran(answer), [ISSUE_ID]) };
    const deny = denyOf(await verdict(create, OWN, { nodes, repos: 'other/x' }));
    assert.strictEqual(deny?.split('\n')[0], NO_REPO_ID, `the refusal, got: ${deny}`);
  });

  test('an own-repo Repository id beside another repo\'s is no cover: the creation is refused naming the other repo', async () => {
    const create = ['api', 'graphql', '-f', `query=mutation { createIssue(input: {repositoryId: "${REPO_ID}", title: "${LEGACY_ID}"}) { issue { number } } }`];
    const ids = [REPO_ID, LEGACY_ID];
    const answer = { data: { n0: { nameWithOwner: 'other/x' }, n1: { nameWithOwner: OWN } } };
    const nodes = { ids, ...mods('reach-guard').nodeReposOf(ran(answer), ids) };
    await refused(verdict(create, OWN, { nodes }), 'other/x', 'the creation whose ids name the session\'s own repo and another');
  });

  test('a creating call holding a body file the gate could not read, its variables\' too, is refused, fail closed, naming the file', async () => {
    const argv = ['api', 'graphql', '-f', 'query=mutation($r: ID!) { createIssue(input: {repositoryId: $r, title: "x"}) { clientMutationId } }', '-F', 'r=@r.txt'];
    const call = { ...classify(argv, OWN), unread: ['r.txt'] };
    const deny = denyOf(await mods('reach-guard').reachVerdict({ call, facts: { own: OWN, repos: OWN, nodes: null } }));
    assert.strictEqual(deny?.split('\n')[0], 'reach-guard: BLOCKED this gh api graphql: a body file it sends (r.txt) could not be read, so the guard cannot tell whether it writes, or on which repo.', `the refusal, got: ${deny}`);
  });

  test('a document naming two creating fields is refused whole, on the session\'s own repo too, saying to make one at a time', async () => {
    const create = (alias) => `${alias}: createIssue(input: {repositoryId: "${REPO_ID}", title: "A thing"}) { issue { number } }`;
    const two = ['api', 'graphql', '-f', `query=mutation { ${create('a')} ${create('b')} }`];
    for (const slug of [OWN, 'other/x']) {
      const nodes = { ids: [REPO_ID], slugs: [slug], failed: null };
      const [first, ...rest] = (denyOf(await verdict(two, OWN, { nodes, repos: 'other/x' })) ?? '').split('\n');
      assert.strictEqual(first, 'reach-guard: BLOCKED this gh api graphql: it makes more than one new issue or pull request in one call, and one grant opens one.', `the refusal on ${slug}`);
      assert.match(rest.join('\n'), /one at a time/, `on ${slug}, it says to make one at a time`);
    }
  });
});
