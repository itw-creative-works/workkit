// Tests for workflow/lib/discussions.js, GitHub's Discussions for the home repo in Node: the ready test, the meta
// read, the enable call, the category with its fallback order, the list and the create, each asked in a node of its
// own under a world's env (test/lib/kit-under.js) against the home suites' stand-in gh (test/scripts/home/helpers.js)
// or one written here.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, run,
} = require('../lib/harness');
const {
  SYSTEM_PATH, homeEnv, joinPath, jsPath, stubToolJs, basePathWithout,
} = require('../lib/platform');
const { kitUnder } = require('../lib/kit-under');
const {
  OFFLINE, FORBIDDEN, UNPARSED, NO_GH,
} = require('../lib/gh-stub-answers');
const { mkWorld } = require('./home/helpers');

const SLUG = 'owner/workkit';

// A gh's source refusing every call with <said> on stderr.
const refusing = (said) => `process.stderr.write(${JSON.stringify(`${said}\n`)}); process.exit(1);`;

const DISCUSSIONS = path.join(__dirname, '..', '..', 'workflow', 'lib', 'discussions.js');

/** `<name>(SLUG)` of discussions.js, once, under <env>; `ready` takes no slug. */
const ask = (env, name) => kitUnder(env, 'discussions.js', name, [name === 'ready' ? [] : [SLUG]])[0];

/** `<name>(SLUG)` in a node of its own under <env>, whose stderr is a pipe: what it handed back and what stderr got. */
const askSaying = (env, name) => {
  const script = `Promise.resolve(require(${jsPath(DISCUSSIONS)})[${JSON.stringify(name)}](process.argv[1])).then((a) => process.stdout.write(JSON.stringify(a)));`;
  const res = run(process.execPath, ['-e', script, SLUG], { env });
  assert.strictEqual(res.status, 0, `${name} answered, stderr: ${res.stderr}`);
  return { answer: JSON.parse(res.stdout), stderr: res.stderr };
};

// A machine with no gh anywhere on its PATH, built once: the real one must never answer.
let bare = null;
const noGh = () => {
  bare = bare || basePathWithout(mkTmp('lib-disc-'), 'gh');
  return homeEnv(mkTmp('lib-disc-home-'), { PATH: bare, WORKKIT_USER_DIR: mkTmp('lib-disc-wf-') });
};

/** A machine whose one gh runs <source> as JavaScript, jq left off its PATH when <noJq>. */
const ghOnly = (source, { noJq = false } = {}) => {
  const bin = mkTmp('lib-disc-bin-');
  stubToolJs(bin, 'gh', source);
  const rest = noJq ? basePathWithout(mkTmp('lib-disc-'), 'jq') : SYSTEM_PATH;
  return homeEnv(mkTmp('lib-disc-home-'), { PATH: joinPath(bin, rest), WORKKIT_USER_DIR: mkTmp('lib-disc-wf-') });
};

// The repo's read as GitHub answers it: Discussions on, one category.
const META_ANSWER = JSON.stringify({
  data: { repository: { id: 'R_kdt', hasDiscussionsEnabled: true, discussionCategories: { nodes: [{ id: 'DIC_0', name: 'Daily' }] } } },
});

/** A machine whose gh answers the repo's read, and runs <onCreate> for any other call. */
const ghPosting = (onCreate) => ghOnly([
  "if (process.argv.slice(2).some((a) => a.includes('discussionCategories'))) {",
  `  process.stdout.write(${JSON.stringify(META_ANSWER)});`,
  '  process.exit(0);',
  '}',
  onCreate,
].join('\n'));

/** The world's GraphQL calls that hold <text> in an argument. */
const graphql = (world, text) => world.ghCalls().filter((c) => c[0] === 'api' && c[1] === 'graphql' && c.some((a) => a.includes(text)));

/** `<name>(...args)` of discussions.js, once, under <env>. */
const askWith = (env, name, ...args) => kitUnder(env, 'discussions.js', name, [args])[0];

describe('discussions.js: ready', () => {
  test('a gh on PATH is ready with no jq beside it; no gh is not', () => {
    assert.strictEqual(ask(ghOnly('process.exit(0);', { noJq: true }), 'ready'), true, 'gh and no jq');
    assert.strictEqual(ask(noGh(), 'ready'), false, 'no gh');
  });
});

describe('discussions.js: meta', () => {
  test('one GraphQL read of the repo named by the slug, handed back as its node id, the Discussions flag and each category\'s id by name, with no wait line off a terminal', () => {
    const world = mkWorld({ discussionsOn: false });
    const { answer, stderr } = askSaying(world.env, 'meta');
    assert.strictEqual(stderr, '', 'the shell sent the read\'s stderr away, so no ⏳ line');
    assert.deepStrictEqual(answer, {
      repositoryId: 'R_kdt',
      discussionsEnabled: false,
      categories: {
        Daily: 'DIC_0', Weekly: 'DIC_1', Monthly: 'DIC_2', Brief: 'DIC_3',
      },
    }, 'the parsed answer');
    const reads = graphql(world, 'discussionCategories');
    assert.strictEqual(reads.length, 1, `one read, calls: ${JSON.stringify(world.ghCalls())}`);
    assert.strictEqual(reads[0].includes('owner=owner') && reads[0].includes('name=workkit'), true, `the slug split into owner and name, got: ${JSON.stringify(reads[0])}`);
  });

  test('a second read is served from <user dir>/.cache.json with no second gh call, a refresh reads again, and the write keeps the file\'s other keys', () => {
    const world = mkWorld({ discussionsOn: false });
    const cache = path.join(world.workflowHome, '.cache.json');
    const OTHERS = { kept: { by: 'another writer' }, homeCache: { 'owner/other': { repositoryId: 'R_other' } } };
    fs.writeFileSync(cache, `${JSON.stringify(OTHERS, null, 2)}\n`);
    const meta = (...rest) => kitUnder(world.env, 'discussions.js', 'meta', [[SLUG, ...rest]])[0];
    const reads = () => graphql(world, 'discussionCategories').length;
    assert.strictEqual(meta().repositoryId, 'R_kdt', 'the first read');
    assert.strictEqual(reads(), 1, 'one gh read');
    const written = JSON.parse(fs.readFileSync(cache, 'utf8'));
    assert.strictEqual(written.homeCache[SLUG].repositoryId, 'R_kdt', 'the answer cached under its slug');
    assert.deepStrictEqual([written.kept, written.homeCache['owner/other']], [OTHERS.kept, OTHERS.homeCache['owner/other']], 'the file\'s other keys kept');
    // A mark on the cached answer, so an answer carrying it came from the file.
    written.homeCache[SLUG].repositoryId = 'R_cached';
    fs.writeFileSync(cache, `${JSON.stringify(written, null, 2)}\n`);
    assert.strictEqual(meta().repositoryId, 'R_cached', 'the second read, from the file');
    assert.strictEqual(reads(), 1, 'and no second gh read');
    assert.strictEqual(meta({ refresh: true }).repositoryId, 'R_kdt', 'a refresh, from GitHub');
    assert.strictEqual(reads(), 2, 'a second gh read');
  });

  test('a gh that fails, or none, is null', () => {
    assert.strictEqual(ask(ghOnly('process.exit(1);'), 'meta'), null, 'a refused read');
    assert.strictEqual(ask(noGh(), 'meta'), null, 'no gh');
  });
});

describe('discussions.js: enable', () => {
  test('Discussions off: the one mutation on the repo\'s node id, and 0, with no wait line off a terminal', () => {
    const world = mkWorld({ discussionsOn: false });
    const { answer, stderr } = askSaying(world.env, 'enable');
    assert.deepStrictEqual(answer, { code: 0, why: '' }, 'turned on');
    assert.strictEqual(stderr, '', 'the shell sent the calls\' output away, so no ⏳ line');
    const writes = graphql(world, 'updateRepository');
    assert.strictEqual(writes.length, 1, `one mutation, calls: ${JSON.stringify(world.ghCalls())}`);
    assert.strictEqual(writes[0].includes('repoId=R_kdt'), true, `on the node id the read handed back, got: ${JSON.stringify(writes[0])}`);
  });

  test('Discussions already on: 2, and nothing written', () => {
    const world = mkWorld({ discussionsOn: true });
    assert.deepStrictEqual(ask(world.env, 'enable'), { code: 2, why: '' }, 'already on');
    assert.strictEqual(graphql(world, 'updateRepository').length, 0, `no mutation, calls: ${JSON.stringify(world.ghCalls())}`);
  });

  test('no gh: 1, naming it', () => {
    assert.deepStrictEqual(ask(noGh(), 'enable'), { code: 1, why: NO_GH }, 'nothing to ask');
  });
});

describe('discussions.js: resolveCategory', () => {
  /** The world's reads of the repo's categories so far. */
  const reads = (world) => graphql(world, 'discussionCategories').length;

  test('the asked name comes from the cached meta with no read, and a name the cache lacks after one refresh', () => {
    const world = mkWorld({ discussionsOn: true });
    const cached = { repositoryId: 'R_kdt', discussionsEnabled: true, categories: { Daily: 'DIC_0', Weekly: 'DIC_cached' } };
    fs.writeFileSync(path.join(world.workflowHome, '.cache.json'), `${JSON.stringify({ homeCache: { [SLUG]: cached } }, null, 2)}\n`);
    assert.deepStrictEqual(askWith(world.env, 'resolveCategory', SLUG, 'Weekly'), { found: { id: 'DIC_cached', name: 'Weekly', fellBack: false }, why: '' }, 'the cache\'s id');
    assert.strictEqual(reads(world), 0, 'no read');
    assert.deepStrictEqual(askWith(world.env, 'resolveCategory', SLUG, 'Monthly'), { found: { id: 'DIC_2', name: 'Monthly', fellBack: false }, why: '' }, 'the refreshed id');
    assert.strictEqual(reads(world), 1, 'one refresh');
  });

  test('a name the repo lacks falls back, after one refresh, to General, then Announcements, then the repo\'s first category', () => {
    const ROWS = [
      [['Announcements', 'General'], { id: 'DIC_1', name: 'General', fellBack: true }],
      [['Ideas', 'Announcements'], { id: 'DIC_1', name: 'Announcements', fellBack: true }],
      [['Polls', 'Ideas'], { id: 'DIC_0', name: 'Polls', fellBack: true }],
    ];
    for (const [categories, wanted] of ROWS) {
      const world = mkWorld({ discussionsOn: true, categories });
      assert.deepStrictEqual(askWith(world.env, 'resolveCategory', SLUG, 'Weekly'), { found: wanted, why: '' }, `the repo holding ${categories.join(' and ')}`);
      assert.strictEqual(reads(world), 2, `the read, then one refresh, for ${categories.join(' and ')}`);
    }
  });

  test("a repo with no category at all, a gh that fails, or none, is no category and why: gh's own reason for a refused read", () => {
    assert.deepStrictEqual(askWith(mkWorld({ discussionsOn: true, categories: [] }).env, 'resolveCategory', SLUG, 'Daily'), { found: null, why: 'the repo has no discussion category' }, 'no category');
    assert.deepStrictEqual(askWith(ghOnly(refusing(OFFLINE)), 'resolveCategory', SLUG, 'Daily'), { found: null, why: OFFLINE }, 'a refused read');
    assert.deepStrictEqual(askWith(noGh(), 'resolveCategory', SLUG, 'Daily'), { found: null, why: NO_GH }, 'no gh');
  });
});

describe('discussions.js: list', () => {
  test('one read of the resolved category, 50 posts unless a limit is given, and a post made at the window\'s opening moment is inside it', () => {
    const world = mkWorld({ discussionsOn: true });
    assert.deepStrictEqual(askWith(world.env, 'list', SLUG, 'Daily', '2026-07-27T09:00:00Z'), { posts: [{ title: 'daily: 2026-07-27', createdAt: '2026-07-27T09:00:00Z', body: 'yesterday' }], why: '' }, 'the post at the window\'s edge');
    askWith(world.env, 'list', SLUG, 'Daily', '2026-07-27T09:00:00Z', 5);
    const lists = graphql(world, 'discussions(first');
    assert.strictEqual(lists.length, 2, `one read a call, calls: ${JSON.stringify(world.ghCalls())}`);
    for (const [call, limit] of [[lists[0], 'limit=50'], [lists[1], 'limit=5']]) {
      assert.strictEqual(call[call.indexOf(limit) - 1], '-F', `${limit}, typed as a number: ${JSON.stringify(call)}`);
      assert.strictEqual(call.includes('catId=DIC_0') && call.includes('owner=owner') && call.includes('name=workkit'), true, `on the repo's category: ${JSON.stringify(call)}`);
    }
  });

  test("a gh that fails is no posts, and gh's own reason", () => {
    assert.deepStrictEqual(askWith(ghPosting(refusing(FORBIDDEN)), 'list', SLUG, 'Daily', '2026-07-21T00:00:00Z'), { posts: null, why: FORBIDDEN }, 'a refused read');
  });

  test('an answer past 1 MB, 50 posts of 30,000 characters each, is read whole', () => {
    const env = ghPosting([
      "const nodes = Array.from({ length: 50 }, (_, i) => ({ title: `daily: post ${i}`, createdAt: '2026-07-28T09:00:00Z', body: 'x'.repeat(30000) }));",
      'process.stdout.write(JSON.stringify({ data: { repository: { discussions: { nodes } } } }));',
    ].join('\n'));
    const { posts } = askWith(env, 'list', SLUG, 'Daily', '2026-07-21T00:00:00Z');
    assert.deepStrictEqual({ count: posts.length, title: posts[0].title, bodyLength: posts[49].body.length }, { count: 50, title: 'daily: post 0', bodyLength: 30000 }, 'every post, each body whole');
  });
});

describe('discussions.js: create', () => {
  test("an answer holding no URL is no URL and an answer that did not parse, and a refused post gh's own reason", () => {
    const body = path.join(mkTmp('lib-disc-body-'), 'summary.md');
    fs.writeFileSync(body, 'A day.\n');
    assert.deepStrictEqual(askWith(ghPosting(`process.stdout.write(${JSON.stringify('{"data":{"createDiscussion":null}}')});`), 'create', SLUG, 'DIC_0', 'daily: 2026-07-28', body), { url: null, why: UNPARSED }, 'no URL');
    assert.deepStrictEqual(askWith(ghPosting(refusing(FORBIDDEN)), 'create', SLUG, 'DIC_0', 'daily: 2026-07-28', body), { url: null, why: FORBIDDEN }, 'refused');
  });

  test('a body file that is not there, or no category id, is no URL, and nothing is posted', () => {
    const world = mkWorld({ discussionsOn: true });
    const body = path.join(world.root, 'summary.md');
    fs.writeFileSync(body, 'A day.\n');
    const unposted = { url: null, why: 'the post has no body file or no category id' };
    assert.deepStrictEqual(askWith(world.env, 'create', SLUG, 'DIC_0', 'daily: 2026-07-28', path.join(world.root, 'missing.md')), unposted, 'no body file');
    assert.deepStrictEqual(askWith(world.env, 'create', SLUG, '', 'daily: 2026-07-28', body), unposted, 'no category id');
    assert.strictEqual(graphql(world, 'createDiscussion').length, 0, `no post, calls: ${JSON.stringify(world.ghCalls())}`);
  });
});
