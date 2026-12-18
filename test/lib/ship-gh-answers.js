// The ship world's fake gh answers, run in the stand-in's own process (ship-world.js). It
// answers what a whole ship asks GitHub: the issues read and the close, the CI runs and their
// watch, the pull request a branch ship opens and merges, and the releases CI's release job
// makes. It loads only Node's modules, the kit's workflow/lib and plain test files, so the
// stand-in starts on the narrowed PATH the program runs on (docs/tests.md § The shape).

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('../../workflow/lib/run');
const { ghJq } = require('./gh-jq');
const { servedIssuesRead } = require('./issues-read-answers');

const RUN_URL = (id) => `https://github.com/owner/repo/actions/runs/${id}`;
const PR_URL = (n) => `https://github.com/owner/repo/pull/${n}`;

/** The value after the last of `names` in `argv`, or undefined when none is given. */
const flagOf = (argv, ...names) => argv.reduce((v, arg, i) => (names.includes(argv[i - 1]) ? arg : v), undefined);

/** git in `cwd` (null: the call's folder), its stdout trimmed; a failure throws with git's own line. */
const git = (cwd, ...args) => {
  const res = spawnSync('git', args, { cwd: cwd || process.cwd(), encoding: 'utf8' });
  if (res.status !== 0) throw new Error(`git ${args.join(' ')}: ${res.stderr}`);
  return res.stdout.trim();
};

/** The release commits on the origin's default branch: each version whose commit carries no `Release: none`. */
const releasedOnOrigin = (origin) => {
  const log = spawnSync('git', ['--git-dir', origin, 'log', 'main', '--format=%s%x00%b%x01'], { encoding: 'utf8' });
  if (log.status !== 0) return [];
  return log.stdout.split('\x01').map((entry) => entry.trim()).filter(Boolean).flatMap((entry) => {
    const [subject, body = ''] = entry.split('\x00');
    const m = /^chore\(release\): (\d+\.\d+\.\d+)$/.exec(subject.trim());
    return m && !/^Release: none$/m.test(body) ? [`v${m[1]}`] : [];
  });
};

/** What a `--json` call prints: the value through `--jq` when one is given, else as JSON. */
const printed = (argv, value) => {
  const q = flagOf(argv, '-q', '--jq');
  return q ? ghJq(q, value) : `${JSON.stringify(value)}\n`;
};

/** The pull request `ref` (a number, its URL or its head branch) names among `prs`; none given: the open one on HEAD's branch. */
const prNamed = (prs, ref) => {
  if (ref === undefined || ref.startsWith('-')) {
    const branch = git(null, 'rev-parse', '--abbrev-ref', 'HEAD');
    return prs.find((p) => p.headRefName === branch && p.state === 'OPEN');
  }
  const n = /(\d+)$/.exec(ref);
  return prs.find((p) => (n && p.number === Number(n[1])) || p.headRefName === ref);
};

/**
 * The merge GitHub makes: `head` merged into `base` on the origin as a merge commit
 * whose message is `subject`, then `body`, made in a clone of the origin.
 */
const mergeOnOrigin = (origin, { base, head, subject, body }) => {
  const clone = fs.mkdtempSync(path.join(os.tmpdir(), 'ship-gh-merge-'));
  try {
    git(null, 'clone', '-q', '-b', base, origin, clone);
    const ident = ['-c', 'user.name=GitHub', '-c', 'user.email=noreply@github.com'];
    git(clone, ...ident, 'merge', '-q', '--no-ff', `origin/${head}`, '-m', subject, ...(body ? ['-m', body] : []));
    git(clone, 'push', '-q', 'origin', base);
    return git(clone, 'rev-parse', 'HEAD');
  } finally {
    fs.rmSync(clone, { recursive: true, force: true });
  }
};

/**
 * The ship world's answer to one call, its options as `config`: `state` the file the
 * calls share (issues closed, pull requests, counts, when each release view came), `origin` the bare origin, `order`
 * the world's order file each action notes to (`ci`, `close #N`, `pr-create`, `merge`).
 * `issues` are issues in `gh issue view --json`'s shape; `refuseClose[N]` refuses that
 * close. `tags` are released from the start; `late[tag]` misses that many views first;
 * `never` are never released, any other release commit on the origin's main is; `viewFails`
 * fails each release view as a signed-out gh does. `run` is every commit's one CI run: `conclusion`,
 * `watches` one exit per watch, `none` no run, `listFails` a failing run list. `prs` are open from the start; `prListFails` fails each pull request list.
 * @returns {number}
 */
const answerShipGh = (config, argv) => {
  const say = (text) => process.stdout.write(text);
  const complain = (text) => process.stderr.write(text);
  const state = fs.existsSync(config.state)
    ? JSON.parse(fs.readFileSync(config.state, 'utf8'))
    : { closed: [], prs: config.prs, late: config.late, watched: 0 };
  const save = () => fs.writeFileSync(config.state, JSON.stringify(state));
  const note = (line) => { if (config.order) fs.appendFileSync(config.order, `${line}\n`); };
  const issueOf = (n) => {
    const issue = config.issues[n];
    return issue && (state.closed.includes(Number(n)) ? { ...issue, state: 'CLOSED' } : issue);
  };
  try {
    const read = servedIssuesRead(argv, issueOf);
    if (read !== null) return read;
    const command = `${argv[0]} ${argv[1]}`;
    const arg = argv[2];
    if (command === 'issue view') {
      const issue = issueOf(String(arg).replace(/^#/, ''));
      if (!issue) { complain(`GraphQL: Could not resolve to an issue or pull request with the number of ${arg}.\n`); return 1; }
      say(printed(argv, { number: Number(arg), ...issue }));
      return 0;
    }
    if (command === 'issue close') {
      const n = Number(String(arg).replace(/^#/, ''));
      if (config.refuseClose[n]) { complain(config.refuseClose[n]); return 1; }
      state.closed.push(n);
      save();
      note(`close #${n} ${flagOf(argv, '-c', '--comment') ?? ''}`.trim());
      return 0;
    }
    if (command === 'release view') {
      if (config.viewFails) { complain('gh: To get started with GitHub CLI, please run: gh auth login\n'); return 1; }
      const released = config.tags.includes(arg)
        || (!config.never.includes(arg) && releasedOnOrigin(config.origin).includes(arg) && !(state.late[arg] > 0));
      if (!released && state.late[arg] > 0) state.late[arg] -= 1;
      state.viewedAt = [...(state.viewedAt || []), Date.now()];
      save();
      if (!released) { complain('release not found\n'); return 1; }
      say(argv.includes('--json') ? printed(argv, { tagName: arg, name: arg, isDraft: false, url: `https://github.com/owner/repo/releases/tag/${arg}` }) : `${arg}\n`);
      return 0;
    }
    if (command === 'run list') {
      if (config.run.listFails) { complain('HTTP 401: Bad credentials\n'); return 1; }
      const sha = flagOf(argv, '-c', '--commit') ?? '';
      const runs = config.run.none ? [] : [{
        databaseId: config.run.id, name: 'checks', workflowName: 'checks', event: 'push', status: 'completed',
        conclusion: config.run.conclusion, url: RUN_URL(config.run.id), headSha: sha,
      }];
      say(printed(argv, runs));
      return 0;
    }
    if (command === 'run watch') {
      state.watched += 1;
      save();
      note('ci');
      const seq = config.run.watches;
      const code = seq.length ? seq[Math.min(state.watched, seq.length) - 1] : Number(config.run.conclusion !== 'success');
      say(`watching ${arg}\n`);
      if (code !== 0) complain('run failed\n');
      return code;
    }
    if (command === 'run view') {
      if (argv.includes('--log-failed')) { say('test\tthe failing step\n'); return 0; }
      const red = config.run.conclusion !== 'success';
      say(printed(argv, { conclusion: config.run.conclusion, jobs: [{ name: 'test', conclusion: red ? 'failure' : 'success' }] }));
      return 0;
    }
    if (command === 'pr list') {
      if (config.prListFails) { complain('HTTP 401: Bad credentials\n'); return 1; }
      const head = flagOf(argv, '-H', '--head');
      const wanted = (flagOf(argv, '-s', '--state') || 'open').toUpperCase();
      const prs = state.prs.filter((p) => (head === undefined || p.headRefName === head) && (wanted === 'ALL' || p.state === wanted));
      say(printed(argv, prs));
      return 0;
    }
    if (command === 'pr view') {
      const pr = prNamed(state.prs, arg);
      if (!pr) { complain('no pull requests found\n'); return 1; }
      say(printed(argv, pr));
      return 0;
    }
    if (command === 'pr create') {
      const number = 7 + state.prs.length;
      const head = flagOf(argv, '-H', '--head') ?? git(null, 'rev-parse', '--abbrev-ref', 'HEAD');
      state.prs.push({
        number, url: PR_URL(number), state: 'OPEN', headRefName: head, baseRefName: flagOf(argv, '-B', '--base') ?? 'main',
        title: flagOf(argv, '-t', '--title') ?? '', headRefOid: git(config.origin, 'rev-parse', head),
      });
      save();
      note('pr-create');
      say(`${PR_URL(number)}\n`);
      return 0;
    }
    if (command === 'pr checks') {
      note('ci');
      const green = config.run.conclusion === 'success';
      say(`checks\t${green ? 'pass' : 'fail'}\t1m\t${RUN_URL(config.run.id)}\n`);
      return green ? 0 : 1;
    }
    if (command === 'pr merge') {
      const pr = prNamed(state.prs, arg);
      if (!pr || pr.state !== 'OPEN') { complain('no open pull request to merge\n'); return 1; }
      const sha = mergeOnOrigin(config.origin, {
        base: pr.baseRefName,
        head: pr.headRefName,
        subject: flagOf(argv, '-t', '--subject') ?? `Merge pull request #${pr.number} from owner/${pr.headRefName}`,
        body: flagOf(argv, '-b', '--body') ?? '',
      });
      Object.assign(pr, { state: 'MERGED', mergeCommit: { oid: sha } });
      save();
      note('merge');
      return 0;
    }
    if (command === 'repo view') {
      say(printed(argv, { nameWithOwner: 'owner/repo', url: 'https://github.com/owner/repo', defaultBranchRef: { name: 'main' } }));
      return 0;
    }
    if (argv[0] === 'api') return 1;
    return 0;
  } catch (err) {
    complain(`ship gh stub: ${err.message}\n`);
    return 1;
  }
};

module.exports = { answerShipGh };
