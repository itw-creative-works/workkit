/**
 * workflow/workkit/git-identity.js: a cloud session's git identity, set to the
 * GitHub account its gh login belongs to whenever git's is Claude or unset, so
 * a commit lands under the person in a repo with commit.attribution false.
 * Usage: const { accountIdentity, gitIdentity } = require('./git-identity');
 */

const path = require('path');
const { ok, skip, warn } = require('../lib/voice');
const { isCloud } = require('../lib/cloud');
const { gitIn } = require('../lib/git');
const { nativePath } = require('../lib/platform');
const { claudeIdentity, identOf, spellIdentity } = require('../../hooks/mods/commit-attribution.js');
const { ghAccount } = require('./install');

// The variables that outrank every git config file for each identity a commit carries.
const IDENT_VARIABLES = {
  author: ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL'],
  committer: ['GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL'],
};

/**
 * The identity a GitHub account commits as: its name, else its login, and the
 * noreply address GitHub links to the account.
 * @param {{login: string, id: number, name: string|null}} account
 * @returns {{name: string, email: string}}
 */
const accountIdentity = ({ login, id, name }) => ({
  name: name || login,
  email: `${id}+${login}@users.noreply.github.com`,
});

/** git run in the command's folder, under the command's environment. */
const git = (kit, args) => gitIn(process.cwd(), args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: kit.env });

/** A config value of every scope git reads, '' when git has none. */
const configValue = (kit, key) => {
  const res = git(kit, ['config', '--get', key]);
  return res.status === 0 ? res.stdout.trim() : '';
};

/** The identity `git var <key>` answers, null when git cannot make one. */
const identVar = (kit, key) => {
  const res = git(kit, ['var', key]);
  return res.status === 0 ? identOf(res.stdout) : null;
};

/**
 * git's identity as a commit in the command's folder would see it: the two
 * config values, the author and committer it would carry, and whether that
 * is the person's (both values set, neither identity Claude).
 * @param {object} kit
 * @returns {{name: string, email: string, author: object|null, committer: object|null, claude: object|null, person: boolean}}
 */
const readIdentity = (kit) => {
  const name = configValue(kit, 'user.name');
  const email = configValue(kit, 'user.email');
  const author = identVar(kit, 'GIT_AUTHOR_IDENT');
  const committer = identVar(kit, 'GIT_COMMITTER_IDENT');
  const claude = [author, committer].find((who) => who !== null && claudeIdentity(who)) ?? null;
  const person = Boolean(name && email && author && committer) && claude === null;
  return {
    name, email, author, committer, claude, person,
  };
};

/** The identity found, for a line: the Claude one, else `unset`. */
const foundOf = (read) => (read.claude === null ? 'unset' : spellIdentity(read.claude));

/** The first line of a failed git call's stderr. */
const failureOf = (res) => (res.stderr || '').trim().split('\n')[0] || `exit ${res.status}`;

/**
 * What outranks the global config after the write: each identity variable
 * set for an identity still Claude or unset, else the file each key still not
 * the account's comes from.
 * @param {object} kit
 * @param {{name: string, email: string}} wanted the identity written
 * @param {ReturnType<typeof readIdentity>} read the read after the write
 * @returns {string}
 */
const outrankedBy = (kit, wanted, read) => {
  const variables = Object.entries(IDENT_VARIABLES)
    .filter(([role]) => read[role] === null || claudeIdentity(read[role]))
    .flatMap(([, keys]) => keys.filter((key) => kit.env[key] !== undefined));
  if (variables.length > 0) return variables.join(' and ');
  const keys = [['user.name', read.name !== wanted.name], ['user.email', read.email !== wanted.email]];
  const wrong = keys.filter(([, off]) => off).map(([key]) => key);
  const files = (wrong.length > 0 ? wrong : ['user.name']).map((key) => {
    const res = git(kit, ['config', '--show-origin', '--get', key]);
    const origin = res.status === 0 ? res.stdout.split('\t')[0].replace(/^file:/, '') : '';
    return origin ? nativePath(path.resolve(process.cwd(), origin)) : `no file git names for ${key}`;
  });
  return [...new Set(files)].join(' and ');
};

/**
 * A cloud session's step: git's identity read where the command runs, and
 * set in git's global config to the gh login's account whenever it is Claude
 * or unset. Off the cloud it reads, writes and prints nothing.
 * @param {object} kit
 * @returns {number} 1 when it leaves git's identity Claude or unset, else 0
 */
const gitIdentity = (kit) => {
  if (!isCloud(kit.env)) return 0;
  const before = readIdentity(kit);
  if (before.person) {
    skip(`git identity: ${spellIdentity(before.author)}`);
    return 0;
  }
  const old = foundOf(before);
  const account = ghAccount(kit);
  if (account === null) {
    warn(`git identity: ${old}, and the gh login could not be read; commits in a repo with commit.attribution false bounce until git's user.name and user.email are set (run \`workkit setup --cloud\` once gh answers)`);
    return 1;
  }
  const wanted = accountIdentity(account);
  for (const [key, value] of [['user.name', wanted.name], ['user.email', wanted.email]]) {
    const res = git(kit, ['config', '--global', key, value]);
    if (res.status !== 0) {
      warn(`git identity: the global write failed: ${failureOf(res)}`);
      return 1;
    }
  }
  const after = readIdentity(kit);
  if (after.person) {
    ok(`git identity: set to ${spellIdentity(wanted)}, the GitHub account @${account.login} (it was ${old})`);
    return 0;
  }
  warn(`git identity: still ${foundOf(after)} after the global write; ${outrankedBy(kit, wanted, after)} sets it`);
  return 1;
};

module.exports = { accountIdentity, gitIdentity };
