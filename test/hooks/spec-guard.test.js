// Tests for safety:spec-guard, the issue format at the shell: its verdict on a flip, specVerdict({ steps, repo,
// facts: { issueViews } }) in hooks/mods/spec-guard.js, one step per issue ({ sub, number, add, remove }), a flip to
// status:specced or status:building judged on the title and body gh reads, an unreadable one let through; and its
// verdict on a filing, with the form under a refusal, on an edit of an issue's title or body and on a graphql call,
// and which repos it asks, through the gh shim's gate, judge([cwd, ...argv], env) in workflow/identity/gate.js.
// The format itself: test/tower/app/issue-format.test.js. A real gh call: test/scripts/identity/gh-shim.test.js. A
// GitHub tool that is not gh: ./issue-tools.test.js.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const {
  describe, test, mkTmp, seeded,
} = require('../lib/harness');
const { gitPath, nodeHomeEnv } = require('../lib/platform');
const { mods, textOf } = require('../lib/mods-inputs');
const { mkOriginRepo, OPT_IN_SHAPES } = require('../lib/git-repo');
const { mkGhWorld } = require('../lib/gh-world');
const { holdWork } = require('../lib/held-work');
const { grantLines } = require('../lib/ship-pass');
const { underEnv } = require('../lib/under-env');
const { OFFLINE, NO_ISSUE } = require('../lib/gh-stub-answers');
const {
  TITLE, bodyOf, FILED, filedWith, AS_FILED, WITHOUT_DONE, SMALL_ITEM, WITH_CONTRACT, WITHOUT_CONTRACT, OLD_SHAPE, OLD_MISSES, missesNamed,
} = require('../tower/spec-bodies');

const { classify, judge } = require(path.join(__dirname, '..', '..', 'workflow', 'identity', 'gate.js'));

const BLOCK = (n, misses) => `spec-guard: BLOCKED this flip: #${n} is not in the issue format: ${misses}. Rewrite it first (docs/project-state.md § Issue anatomy, the rewrite), then flip.`;
const SKIPPED = (n, why) => `spec-guard: could not read issue #${n} (${why}), so the spec gate did not run on this command.`;
const NO_CONTRACT = '### Contract is missing';

// 12 the small item, 13 a written Spec, 14 one with no Contract, 15 the shape before this one, 16 a title with no area.
const ISSUES = {
  12: { title: TITLE, body: SMALL_ITEM },
  13: { title: TITLE, body: WITH_CONTRACT },
  14: { title: TITLE, body: WITHOUT_CONTRACT },
  15: { title: TITLE, body: OLD_SHAPE },
  16: { title: 'The window flickers', body: SMALL_ITEM },
};

const step = (number, add = ['status:specced'], remove = ['status:inbox']) => ({
  sub: 'edit', number, add, remove,
});
const FLIP = (n) => [step(n)];

// One verdict through a fresh view stub (gh's `--json` answer by number as `{ text, why }`, no text and
// gh's stderr line `fails` when given); hands back the verdict and each read as [number, repo].
const judged = async (steps, { fails = false, repo = null } = {}) => {
  const calls = [];
  const viewOf = (n) => {
    if (fails) return { text: null, why: fails };
    return ISSUES[n] === undefined ? { text: null, why: NO_ISSUE } : { text: JSON.stringify({ ...ISSUES[n], labels: [] }), why: '' };
  };
  const issueViews = async (numbers, r) => {
    calls.push(...numbers.map((n) => [String(n), r || null]));
    return new Map(numbers.map((n) => [n, viewOf(n)]));
  };
  const r = await mods('spec-guard').specVerdict({ steps, repo, facts: { issueViews } });
  return { r, calls, deny: r && typeof r.deny === 'string' ? r.deny.replace(/\n$/, '') : null };
};

const passes = async (steps, what = JSON.stringify(steps)) => {
  const out = await judged(steps);
  assert.strictEqual(out.deny, null, `must pass: ${what}`);
  return out;
};

describe('spec-guard: the flip to status:specced or status:building', () => {
  test('the small item and a written Spec pass, silently, one read each', async () => {
    for (const n of [12, 13]) {
      const { r, calls } = await passes(FLIP(n));
      assert.strictEqual(textOf(r), '', `#${n}: nothing said on a pass`);
      assert.deepStrictEqual(calls, [[String(n), null]], `#${n}: exactly one read`);
    }
  });

  test('case 16: one in the old shape at status:inbox is refused at specced, naming every miss', async () => {
    const { deny } = await judged(FLIP(15));
    assert.deepStrictEqual(missesNamed(deny), [...OLD_MISSES].sort(), `got: ${deny}`);
    assert.strictEqual((await judged(FLIP(14))).deny, BLOCK(14, NO_CONTRACT), 'the whole line, over a Spec with no Contract');
  });

  test('case 17: one in the old shape at status:specced is refused at building', async () => {
    const { deny } = await judged([step(15, ['status:building'], ['status:specced'])]);
    assert.deepStrictEqual(missesNamed(deny), [...OLD_MISSES].sort(), `got: ${deny}`);
  });

  test('case 18: a call that takes building off for specced, a flip to qa and an edit of another label run, reading nothing', async () => {
    for (const s of [
      step(15, ['status:specced'], ['status:building']),
      step(15, ['status:qa'], ['status:building']),
      step(15, ['priority:high'], []),
    ]) {
      const { r, calls } = await passes([s]);
      assert.strictEqual(textOf(r), '', `nothing said: ${JSON.stringify(s)}`);
      assert.strictEqual(calls.length, 0, `no issue is read: ${JSON.stringify(s)}`);
    }
  });

  test('case 19: a flip that also edits the title or the body is refused, reading no issue, though the issue is in the format', async () => {
    for (const edit of [['--title', TITLE], ['--body', SMALL_ITEM]]) {
      for (const status of ['status:specced', 'status:building']) {
        const { steps } = classify(['issue', 'edit', '12', '--add-label', status, ...edit], 'o/n');
        const { deny, calls } = await judged(steps);
        assert.ok(deny?.startsWith('spec-guard: BLOCKED this flip: #12 '), `${edit[0]} beside ${status}, got: ${deny}`);
        assert.strictEqual(calls.length, 0, `${edit[0]} beside ${status}: reads no issue`);
      }
    }
  });

  test('case T4: a title that does not fit is refused at the flip', async () => {
    assert.strictEqual((await judged(FLIP(16))).deny, BLOCK(16, 'the title is not "area: problem"'));
  });

  test('the listed label spellings are judged the same: status:specced among other added labels', async () => {
    assert.strictEqual((await judged([step(14, ['priority:high', 'status:specced'], [])])).deny, BLOCK(14, NO_CONTRACT), 'the uncontracted flip blocks');
    await passes([step(13, ['priority:high', 'status:specced'], [])], 'the contracted flip still passes');
  });

  test("an issue URL's repo rides the read, never the session's", async () => {
    const { deny, calls } = await judged(FLIP(14), { repo: 'owner/name' });
    assert.strictEqual(deny, BLOCK(14, NO_CONTRACT), 'the issue still has no Contract');
    assert.deepStrictEqual(calls, [['14', 'owner/name']], 'the repo is forwarded');
  });

  test('every issue in a compound is judged', async () => {
    assert.strictEqual((await judged([step(12), step(14)])).deny, BLOCK(14, NO_CONTRACT), 'names the uncontracted one');
  });

  test("case 20: an issue gh cannot read: the flip runs, one line saying the gate did not, naming gh's reason", async () => {
    const { r, deny } = await judged(FLIP(14), { fails: OFFLINE });
    assert.strictEqual(deny, null, 'a failing view fails open');
    assert.strictEqual(textOf(r), SKIPPED(14, OFFLINE), 'the one stand-down line');
  });
});

// The repos a session's call names: its own, one that opted in, the home repo, one that said no, and one the machine
// has never met.
const [OWN, OTHER, HOME, DECLINED, OUTSIDE] = ['cwd/repo', 'o/n', 'me/home', 'o/declined', 'o/outside'];
// The public repo its own is paired with, which opted in too.
const PAIR = 'cwd/public';

// The repos with a folder here, each saying whether it opted in, and the machine folder naming the home repo.
const FOLDERS = [
  ['repo', OWN, `${JSON.stringify({ enabled: true, public: PAIR })}\n`], ['public', PAIR, OPT_IN_SHAPES.current],
  ['other', OTHER, OPT_IN_SHAPES.current], ['declined', DECLINED, '{ "enabled": false }\n'],
];
const seed = seeded((dir) => {
  for (const [name, slug, settings] of FOLDERS) {
    fs.mkdirSync(path.join(dir, name, '.workkit'), { recursive: true });
    mkOriginRepo(path.join(dir, name), `https://github.com/${slug}.git`);
    fs.writeFileSync(path.join(dir, name, '.workkit', 'settings.json'), settings);
  }
  fs.mkdirSync(path.join(dir, 'home', '.workkit'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'home', '.workkit', 'settings.json'), `${JSON.stringify({ site: { repo: HOME } })}\n`);
});

/**
 * The gate on `argv`, a call of session s-1 on `slug` from the opted-in cwd/repo, a work folder and his `file` and
 * `slug` grants held, `gh` a fake GitHub (mkGhWorld) where the call reads one: its exit code, what it said on stderr,
 * and whether both grants are still there.
 */
const gated = async (t, argv, slug = OTHER, gh = null) => {
  const dir = mkTmp('spec-guard-');
  seed(dir);
  const at = (name) => fs.realpathSync(path.join(dir, name));
  const machine = path.join(at('home'), '.workkit');
  const roster = Object.fromEntries(FOLDERS.map(([name]) => [gitPath(at(name)), name === 'declined' ? 'declined' : 'enabled']));
  fs.writeFileSync(path.join(machine, '.repos.json'), `${JSON.stringify({ repos: roster })}\n`);
  holdWork(gitPath(at('repo')), 's-1', machine);
  const grants = [['findings', 'file'], ['repos', slug]].map(([kind, text]) => {
    const file = path.join(machine, 'markers', `claude-${kind}-pass`, 's_1');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return file;
  });
  const env = nodeHomeEnv(at('home'), {
    PATH: process.env.PATH, WORKKIT_USER_DIR: machine, CLAUDE_CODE_SESSION_ID: 's-1', WORKKIT_GATE_JUDGES: '1', WORKKIT_GATE_REPO: slug,
    ...(gh ? { WORKKIT_REAL_GH: path.join(gh.binDir, 'gh') } : {}),
  });
  const said = [];
  const stderr = t.mock.method(process.stderr, 'write', (text) => { said.push(String(text)); return true; });
  // The roster and the home repo are read by the process's own machine folder (workflow/lib/reach.js), as in the shim.
  const { code } = await underEnv({ WORKKIT_USER_DIR: machine }, () => judge([at('repo'), ...argv], env));
  stderr.mock.restore();
  return { code, said: said.join(''), held: grants.every((file) => grantLines(fs.readFileSync(file, 'utf8')).length === 1) };
};

describe('spec-guard: the repos it asks, through the gate', () => {
  // A filing in the headings a repo of its own keeps, under a title of its own.
  const THEIRS = '### Version\n\n1.2.3\n\n### Steps\n\nOpen the page.\n';
  const REPOS = [[OWN, true], [OTHER, true], [HOME, true], [DECLINED, false], [OUTSIDE, false]];

  test('case 37: an issue in another repo\'s own headings is refused on this repo, one that opted in and the home repo, and filed on one that takes no part', async (t) => {
    for (const [slug, asked] of REPOS) {
      const { code, said } = await gated(t, ['issue', 'create', '--repo', slug, '--title', 'Crash on start', '--body', THEIRS], slug);
      assert.strictEqual(code, asked ? 1 : 0, `on ${slug}, got: ${said}`);
      assert.strictEqual(said.includes('spec-guard: BLOCKED this issue create: '), asked, `on ${slug}, got: ${said}`);
    }
  });

  test('case 37: a flip of such an issue likewise', async (t) => {
    const gh = mkGhWorld(Object.fromEntries(REPOS.map(([slug]) => [slug, [{ number: 7, title: 'Crash on start', body: THEIRS }]])));
    for (const [slug, asked] of REPOS) {
      const { code, said } = await gated(t, ['issue', 'edit', '7', '--repo', slug, '--add-label', 'status:specced'], slug, gh);
      assert.strictEqual(code, asked ? 1 : 0, `on ${slug}, got: ${said}`);
      assert.strictEqual(said.includes('spec-guard: BLOCKED this flip: #7 '), asked, `on ${slug}, got: ${said}`);
    }
  });
});

describe('spec-guard: an issue as it is filed, through the gate', () => {
  const REFUSED = (misses) => `spec-guard: BLOCKED this issue create: ${misses}. Write it in the issue format (docs/project-state.md § Issue anatomy), then file it.`;
  const NO_DONE = '## Done is missing';
  const filed = (t, argv) => gated(t, argv);
  const create = (...rest) => ['issue', 'create', '--repo', OTHER, '--title', TITLE, ...rest];

  test('case 11: a create with no ## Done is refused with the line naming it, his file and repo grants still there; one in the format uses them', async (t) => {
    const refused = await filed(t, create('--body', WITHOUT_DONE));
    assert.strictEqual(refused.code, 1, `refused, got: ${refused.said}`);
    assert.ok(refused.said.includes(REFUSED(NO_DONE)), `the line, got: ${refused.said}`);
    assert.strictEqual(refused.held, true, 'both grants held');
    const passed = await filed(t, create('--body', AS_FILED));
    assert.deepStrictEqual([passed.code, passed.held], [0, false], `the one in the format passes, got: ${passed.said}`);
  });

  test('case 12: with no body at all, or a body file that cannot be read, all five are named', async (t) => {
    const missing = path.join(mkTmp('spec-guard-'), 'gone.md');
    for (const argv of [create(), create('--body-file', missing)]) {
      const { code, said } = await filed(t, argv);
      assert.strictEqual(code, 1, `gh ${argv.join(' ')}: refused, got: ${said}`);
      for (const [heading] of FILED) assert.ok(said.includes(`${heading} is missing`), `gh ${argv.join(' ')}: names ${heading}, got: ${said}`);
    }
  });

  test('case 13: a body in a file, in a gh api POST\'s body field or in its --input JSON is judged the same', async (t) => {
    const dir = mkTmp('spec-guard-');
    const [text, json] = [path.join(dir, 'body.md'), path.join(dir, 'issue.json')];
    fs.writeFileSync(text, WITHOUT_DONE);
    fs.writeFileSync(json, JSON.stringify({ title: TITLE, body: WITHOUT_DONE }));
    const post = ['api', '-X', 'POST', `repos/${OTHER}/issues`];
    for (const argv of [
      create('--body-file', text),
      [...post, '-f', `title=${TITLE}`, '-f', `body=${WITHOUT_DONE}`],
      [...post, '-f', `title=${TITLE}`, '-F', `body=@${text}`],
      [...post, '--input', json],
    ]) {
      const { code, said } = await filed(t, argv);
      assert.strictEqual(code, 1, `gh ${argv.join(' ')}: refused`);
      assert.ok(said.includes(REFUSED(NO_DONE)), `gh ${argv.join(' ')}: the same line, got: ${said}`);
    }
  });

  test('case 14: filed at status:specced with the five headings alone, it lacks its Spec; at status:blocked it owes none', async (t) => {
    const specced = await filed(t, create('--body', AS_FILED, '--label', 'type:bug,status:specced'));
    assert.strictEqual(specced.code, 1, `refused, got: ${specced.said}`);
    assert.match(specced.said, /this issue create: .*## Spec is missing/);
    assert.strictEqual((await filed(t, create('--body', AS_FILED, '--label', 'status:blocked'))).code, 0, 'at status:blocked');
  });

  test('case 15: a pull request and a comment are no filing: each runs whatever its body holds', async (t) => {
    for (const argv of [
      ['pr', 'create', '--repo', OTHER, '--title', 'A fix', '--body', 'x'],
      ['issue', 'comment', '5', '--repo', OTHER, '--body', 'x'],
      ['api', '-X', 'POST', `repos/${OTHER}/issues/5/comments`, '-f', 'body=x'],
    ]) {
      const { code, said } = await filed(t, argv);
      assert.strictEqual(code, 0, `gh ${argv.join(' ')} passes, got: ${said}`);
    }
  });

  // The form a refusal prints: its lines under the refusal's own, and the headings standing on a line of their own there.
  const formUnder = (said) => said.slice(said.indexOf('then file it.')).split('\n').slice(1);
  const headingsIn = (lines) => lines.filter((line) => /^#{2,3} /.test(line));

  test('case 45: under a create that lacks a heading stands the form for the stage it was filed at: the title and labels lines, then the five headings, or the whole list', async (t) => {
    const five = FILED.map(([heading]) => heading);
    for (const [status, headings] of [['inbox', five], ['specced', [...five, '## Spec', '### Plan', '### Contract']]]) {
      const { code, said } = await filed(t, create('--body', WITHOUT_DONE, '--label', `status:${status}`));
      assert.strictEqual(code, 1, `at ${status}: refused, got: ${said}`);
      const form = formUnder(said);
      assert.deepStrictEqual(headingsIn(form), headings, `at ${status}, got: ${said}`);
      for (const [name, holds] of [['title', '10 words'], ['labels', 'status:inbox']]) {
        const line = form.find((l) => l.startsWith(`${name}: `));
        assert.ok(line?.includes(holds), `at ${status}: its ${name} line holds ${holds}, got: ${said}`);
      }
    }
  });

  test('cases 46 and T4: a title that does not fit is refused as it is filed, and no form stands under it', async (t) => {
    const { code, said } = await filed(t, ['issue', 'create', '--repo', OTHER, '--title', 'The window flickers', '--body', AS_FILED]);
    assert.strictEqual(code, 1, 'refused');
    assert.ok(said.includes(REFUSED('the title is not "area: problem"')), `the line, got: ${said}`);
    assert.deepStrictEqual(formUnder(said).filter(Boolean), [], 'nothing under it');
  });
});

describe('spec-guard: an edit of an issue\'s title or body, through the gate', () => {
  const NO_FIT = 'The window flickers';
  const LINK = 'https://example.com/flicker/log';
  // An issue in the old shape whose one fact is LINK, and a new body in the format that keeps it.
  const OLD = bodyOf([['## Description', `The log is at ${LINK}.`]]);
  const KEPT = bodyOf(filedWith('## Problem', `The window flickers: see ${LINK}.`));

  /** A GitHub with one issue on `slug`: `issue` laid over a small one in the format at status:inbox. */
  const holding = (issue = {}, { slug = OTHER, ...opts } = {}) => mkGhWorld({
    [slug]: [{ number: 12, title: TITLE, body: SMALL_ITEM, labels: ['status:inbox'], ...issue }],
  }, opts);
  const edit = (...rest) => ['issue', 'edit', '12', '--repo', OTHER, ...rest];
  const patch = (...rest) => ['api', '-X', 'PATCH', `repos/${OTHER}/issues/12`, ...rest];

  /** The call is refused as an edit, its refusal holding each of `facts`. */
  const refused = async (t, argv, gh, facts, what = argv.join(' ')) => {
    const { code, said } = await gated(t, argv, OTHER, gh);
    assert.strictEqual(code, 1, `${what}: refused, got: ${said}`);
    assert.ok(said.includes('spec-guard: BLOCKED this edit'), `${what}: as an edit, got: ${said}`);
    for (const fact of facts) assert.ok(said.includes(fact), `${what}: names ${fact}, got: ${said}`);
  };
  /** The call runs; answers what it said. */
  const runs = async (t, argv, gh, { slug = OTHER, what = argv.join(' ') } = {}) => {
    const { code, said } = await gated(t, argv, slug, gh);
    assert.strictEqual(code, 0, `${what}: runs, got: ${said}`);
    return said;
  };

  test('cases 48 and 49: a body that lacks ## Done, inline, in a file, in a gh api write\'s body field or in its --input JSON, is refused naming the miss and the command that lands a rewrite', async (t) => {
    const dir = mkTmp('spec-guard-');
    const [text, json] = [path.join(dir, 'body.md'), path.join(dir, 'issue.json')];
    fs.writeFileSync(text, WITHOUT_DONE);
    fs.writeFileSync(json, JSON.stringify({ body: WITHOUT_DONE }));
    for (const argv of [
      edit('--body', WITHOUT_DONE), edit('--body-file', text), patch('-f', `body=${WITHOUT_DONE}`), patch('-F', `body=@${text}`), patch('--input', json),
    ]) {
      await refused(t, argv, holding(), ['## Done is missing', `workkit issue edit ${OTHER} 12 `, '--read-at']);
    }
  });

  test('case 50: an old issue: a body in the format without the old text\'s link is refused naming the link; with it, the edit runs', async (t) => {
    await refused(t, edit('--body', AS_FILED), holding({ body: OLD }), [LINK], 'the link lost');
    await runs(t, edit('--body', KEPT), holding({ body: OLD }), { what: 'the link kept' });
  });

  test('case 51: an issue in the format: a body in the format without one of its links runs', async (t) => {
    await runs(t, edit('--body', AS_FILED), holding({ body: KEPT }));
  });

  test('case 52: a title that does not fit is refused for the title; one that fits runs, though the body is in the old shape', async (t) => {
    for (const titled of [(title) => edit('--title', title), (title) => patch('-f', `title=${title}`)]) {
      await refused(t, titled(NO_FIT), holding({ body: OLD }), ['#12', 'the title is not "area: problem"']);
      await runs(t, titled('desktop: the window flickers on wake'), holding({ body: OLD }));
    }
  });

  test('case 53: a body of the five headings alone is refused at status:specced for its Spec, and runs at any other status', async (t) => {
    const at = (status) => holding({ labels: [`status:${status}`] });
    await refused(t, edit('--body', AS_FILED), at('specced'), ['## Spec is missing'], 'at specced');
    for (const status of ['inbox', 'blocked', 'building', 'qa']) await runs(t, edit('--body', AS_FILED), at(status), { what: `at ${status}` });
  });

  test('case 54: an edit of labels, people or a milestone alone runs on an old issue, and asks GitHub nothing', async (t) => {
    for (const argv of [edit('--add-label', 'priority:high'), edit('--add-assignee', 'octocat'), edit('--milestone', 'v2'), patch('-F', 'milestone=3')]) {
      const gh = holding({ body: OLD });
      await runs(t, argv, gh);
      assert.deepStrictEqual(gh.calls(), [], `${argv.join(' ')}: no read`);
    }
  });

  test('case 55: an edit of a pull request through the issues route, of an issue on a repo that takes no part, or of one on the paired public repo runs, whatever its text', async (t) => {
    await runs(t, patch('-f', 'body=x'), holding({ url: `https://github.com/${OTHER}/pull/12` }), { what: 'a pull request' });
    for (const slug of [DECLINED, OUTSIDE, PAIR]) {
      await runs(t, ['issue', 'edit', '12', '--repo', slug, '--title', NO_FIT, '--body', 'x'], holding({}, { slug }), { slug, what: `on ${slug}` });
    }
  });

  test('case 56: an issue gh cannot read: the edit runs, one line naming it and gh\'s reason', async (t) => {
    const said = await runs(t, edit('--body', 'x'), holding({}, { unreadable: [OTHER] }));
    assert.match(said, /^spec-guard: [^\n]*#12\b[^\n]*HTTP 502[^\n]*\n$/, `one line, got: ${said}`);
  });

  test('a check that fails itself, here with no gh to read the issue through, lets the edit run, one line saying why', async (t) => {
    const said = await runs(t, edit('--body', 'x'), null);
    assert.match(said, /^spec-guard: the spec gate failed \([^\n]*WORKKIT_REAL_GH[^\n]*\), so it did not run on this command\.\n$/, `one line, got: ${said}`);
  });
});

describe('spec-guard: a write that names labels the issue carries, through the gate', () => {
  const ISSUE = `repos/${OTHER}/issues/12`;
  /** A GitHub with one issue on OTHER, at `status`, holding `body`. */
  const holding = (status, body) => mkGhWorld({ [OTHER]: [{ number: 12, title: TITLE, body, labels: [`status:${status}`, 'type:bug'] }] });
  /** `--input` and a file holding `json`. */
  const input = (json) => {
    const file = path.join(mkTmp('spec-guard-'), 'issue.json');
    fs.writeFileSync(file, JSON.stringify(json));
    return ['--input', file];
  };
  // The three gh api writes that send an issue's whole label list, whose every label GitHub then puts on it.
  const listing = (labels) => [
    ['api', '-X', 'PATCH', ISSUE, ...labels.flatMap((label) => ['-f', `labels[]=${label}`])],
    ['api', '-X', 'PATCH', ISSUE, ...input({ labels })],
    ['api', '-X', 'PUT', `${ISSUE}/labels`, ...input({ labels })],
  ];
  const adding = (label) => ['issue', 'edit', '12', '--repo', OTHER, '--add-label', label];

  test('on an old issue at building a list that keeps building, the same label added again and a list that takes it back to specced run; from inbox a list with either is refused as that flip, and so is specced added beside building', async (t) => {
    const keeping = ['status:building', 'priority:high'];
    const back = ['status:specced', 'type:bug'];
    for (const [status, argvs, wanted] of [
      ['building', [...listing(keeping), adding(keeping.join(',')), ...listing(back)], 0],
      ['inbox', [...listing(keeping), ...listing(back)], 1],
      ['building', [['api', `${ISSUE}/labels`, '-f', 'labels[]=status:specced'], adding('status:specced')], 1],
    ]) {
      for (const argv of argvs) {
        const { code, said } = await gated(t, argv, OTHER, holding(status, OLD_SHAPE));
        assert.strictEqual(code, wanted, `at ${status}, gh ${argv.join(' ')}, got: ${said}`);
        assert.strictEqual(said.includes('spec-guard: BLOCKED this flip: #12 is not in the issue format: '), wanted === 1, `at ${status}, gh ${argv.join(' ')}, got: ${said}`);
      }
    }
  });

  test('a list sent with a new body is judged as an edit of the body while the issue keeps its status, and refused as a flip that edits the body where it takes a new one', async (t) => {
    const sending = (body) => ['api', '-X', 'PATCH', ISSUE, ...input({ labels: ['status:building', 'priority:high'], body })];
    for (const [status, body, refusal] of [
      ['building', AS_FILED, null],
      ['building', WITHOUT_DONE, 'spec-guard: BLOCKED this edit: '],
      ['specced', AS_FILED, 'spec-guard: BLOCKED this flip: #12 edits its body '],
    ]) {
      const { code, said } = await gated(t, sending(body), OTHER, holding(status, SMALL_ITEM));
      assert.strictEqual(code, refusal === null ? 0 : 1, `at ${status}, got: ${said}`);
      assert.ok(said.includes(refusal ?? ''), `at ${status}, got: ${said}`);
    }
  });
});

describe('spec-guard: a graphql call, through the gate', () => {
  /** The gate on `gh api graphql` with `args`, and the calls the real gh got. */
  const asked = async (t, args) => {
    const gh = mkGhWorld({});
    return { ...(await gated(t, ['api', 'graphql', ...args], OUTSIDE, gh)), calls: gh.calls() };
  };

  test('case 59: a mutation that names createIssue or updateIssue, inline, in a file or in an --input body, is refused naming the two gh commands, and nothing is read', async (t) => {
    const create = 'mutation($text: String!) { createIssue(input: {repositoryId: "R_kgDOJx3Fsw", title: "x: y", body: $text}) { issue { number } } }';
    const update = 'mutation { updateIssue(input: {id: "I_kwDOJx3Fs85qL9Zt", title: "x"}) { issue { number } } }';
    const dir = mkTmp('spec-guard-');
    const [file, json] = [path.join(dir, 'm.graphql'), path.join(dir, 'm.json')];
    fs.writeFileSync(file, update);
    fs.writeFileSync(json, JSON.stringify({ query: create, variables: { text: 'x' } }));
    for (const args of [['-f', `query=${create}`, '-f', 'text=x'], ['-f', `query=${update}`], ['-F', `query=@${file}`], ['--input', json]]) {
      const { code, said, calls } = await asked(t, args);
      assert.deepStrictEqual([code, calls], [1, []], `${args.join(' ')}, got: ${said}`);
      for (const fact of ['spec-guard: BLOCKED', 'gh issue create', 'gh issue edit']) assert.ok(said.includes(fact), `${args.join(' ')}: names ${fact}, got: ${said}`);
    }
  });

  test('case 59: a query that holds the word, and a mutation that names neither, run', async (t) => {
    for (const query of [
      'query { search(query: "createIssue updateIssue", type: ISSUE, first: 5) { issueCount } }',
      'mutation { addComment(input: {subjectId: "I_kwDOJx3Fs85qL9Zt", body: "Run updateIssue next."}) { clientMutationId } }',
    ]) {
      const { code, said } = await asked(t, ['-f', `query=${query}`]);
      assert.strictEqual(code, 0, `${query}, got: ${said}`);
    }
  });
});
