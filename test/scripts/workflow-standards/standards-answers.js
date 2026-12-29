// makeGhStub's answers, run in the fake gh's own process (helpers.js beside it).
// It loads only Node's modules and gh-jq.js, so the stand-in starts on any PATH a
// case narrows, the no-tools mirror among them (docs/tests.md § The shape).

const fs = require('fs');
const { ghJq } = require('../../lib/gh-jq');

// gh's stderr for a ruleset call on a free plan's private repo.
const PLAN_DENIED = 'gh: Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 403)';

// A repo's rulesets route, its query string apart.
const RULESETS_ROUTE = /^\/?repos\/[^/]+\/[^/?]+\/rulesets(?:\?(.*))?$/;

/** What gh prints of `value` for `argv`: through its `--jq`, each part of a list of them in turn, or as JSON. */
const answered = (argv, value) => {
  const at = argv.findIndex((arg) => arg === '--jq' || arg === '-q');
  return at === -1 ? `${JSON.stringify(value)}\n` : argv[at + 1].split(',').map((expr) => ghJq(expr.trim(), value)).join('');
};

/** The bodies POSTed so far, one JSON line each in the file `posted`. */
const postedIn = (posted) => (fs.existsSync(posted) ? fs.readFileSync(posted, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);

/**
 * GitHub's list of the rulesets `held`, as `query` asks for it: an organization's among them
 * unless `includes_parents=false`, no more than `per_page` (30 when it names none), and never their rules.
 */
const rulesetsListed = (held, query) => {
  const asked = new URLSearchParams(query);
  const listed = held.map((ruleset, i) => ({
    id: i + 1, name: ruleset.name, target: 'branch', source_type: ruleset.source_type ?? 'Repository', enforcement: ruleset.enforcement ?? 'active',
  }));
  return listed
    .filter((ruleset) => ruleset.source_type !== 'Organization' || asked.get('includes_parents') !== 'false')
    .slice(0, Number(asked.get('per_page') ?? 30));
};

/**
 * makeGhStub's answer to one call, its options as `config`: what it prints, and
 * its exit code. A ruleset POSTed, its body read off stdin, is one GitHub holds from then on.
 * @returns {number} the exit code
 */
const answerStandards = (config, argv) => {
  const command = `${argv[0]} ${argv[1]}`;
  const says = (text) => process.stdout.write(text);
  const fails = (line) => { process.stderr.write(`${line}\n`); return 1; };
  if (command === 'auth status') return config.authed ? 0 : 1;
  // labelListFails, publicListFails and labelQueryFails are gh's stderr for a refused read.
  if (command === 'label list') {
    const refused = argv.includes('--repo') ? config.publicListFails : config.labelListFails;
    if (refused) return fails(refused);
    says(JSON.stringify(config.labels));
    return 0;
  }
  if (command === 'issue list') {
    // A --label query asks who carries one label; without it this is the
    // whole-repo report, which gets the full fixture.
    const at = argv.lastIndexOf('--label');
    if (at === -1 || at === argv.length - 1) { says(JSON.stringify(config.issues)); return 0; }
    if (config.labelQueryFails) return fails(config.labelQueryFails);
    const want = argv[at + 1];
    says(Object.hasOwn(config.labeled, want) ? JSON.stringify(config.labeled[want]) : '[]\n');
    return 0;
  }
  // createFails, editFails, issueEditFails and commentFails are gh's stderr for a refused write,
  // issueEditFails for every issue, or by issue number for those it names.
  if (command === 'issue edit') {
    const refused = typeof config.issueEditFails === 'object' ? config.issueEditFails[argv[2]] : config.issueEditFails;
    return refused ? fails(refused) : 0;
  }
  if (command === 'issue comment') return config.commentFails ? fails(config.commentFails) : 0;
  if (command === 'label create') return config.createFails ? fails(config.createFails) : 0;
  if (command === 'label edit') return config.editFails ? fails(config.editFails) : 0;
  if (argv[0] !== 'api') return 0;
  if (argv[1] === 'repos/{owner}/{repo}' || argv[1] === 'repos/stub/repo') {
    if (config.repoRead) {
      says(answered(argv, {
        full_name: 'stub/repo', default_branch: config.defaultBranch, permissions: { admin: config.isAdmin }, archived: false, fork: false,
      }));
    }
    return 0;
  }
  const route = argv.map((arg) => RULESETS_ROUTE.exec(arg)).find(Boolean);
  if (!route) return fails('gh: Not Found (HTTP 404)');
  if (argv.some((arg, i) => arg === '-X' && argv[i + 1] === 'POST')) {
    const body = JSON.parse(fs.readFileSync(0, 'utf8'));
    fs.appendFileSync(config.posted, `${JSON.stringify(body)}\n`);
    if (config.rulesetCreateFails) return fails(config.rulesetCreateFails);
    says(answered(argv, body));
    return 0;
  }
  if (config.rulesetsFail) return fails(config.rulesetsFail);
  says(config.rulesetsSay ?? answered(argv, rulesetsListed([...config.rulesets, ...postedIn(config.posted)], route[1])));
  return 0;
};

module.exports = {
  answerStandards, answered, postedIn, PLAN_DENIED,
};
