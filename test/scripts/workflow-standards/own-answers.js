// The own-repos world's gh answers (own-world.js beside it), run in the fake gh's own process:
// what GitHub says of one repo (its admin, whether it is archived or a fork, its default branch's
// settings file), and the repo each call reached, picked as gh picks one for a call that names none.
// Every call but those reads is answerStandards'.

const fs = require('fs');
const { spawnSync } = require('../../../workflow/lib/run');
const { ghDefaultRepo, slugFromGhRepo } = require('../../../workflow/slug');
const { answerStandards, answered } = require('./standards-answers');

// GitHub's answer for a repo, or a file, it does not show the account.
const NOT_FOUND = 'gh: Not Found (HTTP 404)';

const FILE = '.workkit/settings.json';
const YES = '{ "enabled": true }\n';
const PLACED = '{owner}/{repo}';

// A remote's url line on a host gh does not know: any but github.com and a dotless ssh alias, which gh resolves.
const ELSEWHERE = /^remote\.\S+url (?:\w+:\/\/)?(?:[^@/\s]+@)?(?!github\.com[:/])[^@/:\s]*\.[^@/:\s]*[:/]/;

// The repo a call naming none acts on: GH_REPO's, else the one gh picks from the folder's remotes; null for none.
const pickedRepo = () => {
  if (process.env.GH_REPO) return slugFromGhRepo(process.env.GH_REPO);
  const { stdout } = spawnSync('git', ['config', '--get-regexp', '^remote\\.'], { encoding: 'utf8' });
  return ghDefaultRepo(stdout.split('\n').filter((line) => !ELSEWHERE.test(line)).join('\n'), null);
};

/** The repo `argv` acts on: its `--repo`, its `repos/<owner>/<name>` route, else the one gh picks. */
const repoOf = (argv) => {
  const flag = argv.findIndex((arg) => arg === '--repo' || arg === '-R');
  const named = flag === -1 ? argv.map((arg) => /^\/?repos\/([^/]+\/[^/?]+)/.exec(arg)?.[1]).find(Boolean) : argv[flag + 1];
  return !named || named === PLACED ? pickedRepo() : named;
};

/** What GitHub answers a read of a repo's settings file on its default branch: the text itself when asked raw, null for a 404. */
const fileAnswer = (argv, file) => {
  if (!file) return null;
  const text = file === true ? YES : file;
  if (argv.some((arg) => /application\/vnd\.github\.raw/.test(arg))) return text;
  return answered(argv, { type: 'file', name: 'settings.json', path: FILE, sha: 'b'.repeat(40), encoding: 'base64', content: Buffer.from(text).toString('base64') });
};

/**
 * The stand-in's answer to one call, noted in `config.reached` first as a JSON line `{ repo, argv }`.
 * `config.github` is the JSON file of what GitHub knows and how gh answers (own-world.js's `github`);
 * the rest of `config` is answerStandards'.
 * @returns {number|undefined} the exit code
 */
const answerOwned = (config, argv) => {
  const {
    repos, refuses, says, exits, hangs,
  } = JSON.parse(fs.readFileSync(config.github, 'utf8'));
  const repo = repoOf(argv);
  fs.appendFileSync(config.reached, `${JSON.stringify({ repo, argv })}\n`);
  if (hangs) {
    // It ends once the program that asked is gone, so a run cut short leaves none behind.
    const asker = process.ppid;
    setInterval(() => { if (process.ppid !== asker) process.exit(1); }, 200);
    return undefined;
  }
  const route = argv[0] === 'api' && /^\/?repos\/[^/]+\/[^/?]+(\/contents\/\.workkit\/settings\.json)?(?:\?.*)?$/.exec(argv[1]);
  if (!route) return answerStandards(config, argv);
  const fails = (line) => { process.stderr.write(`${line}\n`); return 1; };
  if (refuses) return fails(refuses);
  if (!repo) return fails('none of the git remotes configured for this repository point to a known GitHub host.');
  const known = repo.toLowerCase() in repos ? repos[repo.toLowerCase()] : repos['*'];
  if (known === null) return fails(NOT_FOUND);
  const text = route[1] ? fileAnswer(argv, known.file) : answered(argv, {
    full_name: repo, name: repo.split('/')[1], default_branch: 'main', archived: known.archived, fork: known.fork, permissions: { admin: known.admin, push: true, pull: true },
  });
  if (text === null) return fails(NOT_FOUND);
  process.stdout.write(says ?? text);
  return exits;
};

module.exports = { answerOwned };
