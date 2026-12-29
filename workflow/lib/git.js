// workflow/lib/git.js: the git reads the kit's Node scripts share, the default
// branch GitHub names among them, so a lookup has one spelling and every
// caller keeps its own reaction to a miss; and the commit made beside every branch.
// Usage: const { repoRoot, headSha, isShallow, currentBranch, gitIn, gitLine, gitAnswer, dropRepoVars, hasCommit, hasOrigin, ignored, textAt, localConfig, commitIdentity, makeCommit, githubRepo, statusEntries } = require('../lib/git');

const { spawnSync } = require('./run');
const { errLine } = require('./say');

// The line of git's that names the cause of a failure: `fatal: ...`, or a refused push's ` ! [remote rejected] ...`.
const CAUSE = /^(?:fatal:| !).*$/m;

// A commit id as a verb takes one: 7 to 40 hex digits, short or full.

/**
 * git run in `root` (`git -C <root> <args>`), as spawnSync answers, its output
 * kept up to run.js's MAX_BUFFER; each caller passes its own stdio, encoding and env.
 * @param {string} root
 * @param {string[]} args
 * @param {object} [options] spawnSync's options
 * @returns {object} spawnSync's result
 */
const gitIn = (root, args, options = {}) => spawnSync('git', ['-C', root, ...args], {
  windowsHide: true, ...options,
});

/**
 * The git top level of `cwd`, or null outside a repo or for a folder that is
 * not there (git does not start in it). `globals` are git's options that lead a
 * call (`-C <dir>`, `--git-dir <dir>`), read as that call would read them.
 * @param {string} cwd
 * @param {string[]} [globals] git's leading global options
 * @returns {string|null}
 */
const repoRoot = (cwd, globals = []) => {
  const res = spawnSync('git', [...globals, 'rev-parse', '--show-toplevel'], {
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
  });
  return res.status === 0 ? res.stdout.trim() : null;
};

/**
 * git's answer in `root` (gitIn) as one trimmed text, or null when git fails;
 * its stderr is dropped.
 * @param {string} root
 * @param {string[]} args
 * @returns {string|null}
 */
const gitLine = (root, args) => {
  const res = gitIn(root, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  return res.status === 0 ? res.stdout.trim() : null;
};

/**
 * A git run's answer, trimmed, or its cause thrown.
 * @param {object} res gitIn's result or bounded's, read as text
 * @param {(cause: string) => Error} errorOf the caller's own error
 * @returns {string}
 */
const gitAnswer = (res, errorOf) => {
  if (res.status === 0) return res.stdout.trim();
  throw errorOf(res.timedOut ? 'no answer in time' : CAUSE.exec(res.stderr)?.[0].trim() ?? errLine(res));
};

/**
 * The variables git counts as one repo's own (its folder, its index) deleted from
 * `env`, so git answers for the repo of the folder it runs in; with no git to ask,
 * none. The GIT_CONFIG_ names stay: they carry a machine's settings and name no repo.
 * @param {object} [env] the environment changed, this process's own by default
 */
const dropRepoVars = (env = process.env) => {
  const names = gitLine('.', ['rev-parse', '--local-env-vars'])?.split(/\s+/) ?? [];
  for (const name of names) if (!name.startsWith('GIT_CONFIG_')) delete env[name];
};

/**
 * The full sha of HEAD in `cwd`'s repo, or null outside a repo or in one with
 * no commit yet.
 * @param {string} cwd
 * @returns {string|null}
 */
const headSha = (cwd) => gitLine(cwd, ['rev-parse', 'HEAD']);

/**
 * Whether the repo at `root` is a shallow clone, its history cut below some
 * commit; false outside a repo.
 * @param {string} root
 * @returns {boolean}
 */
const isShallow = (root) => gitLine(root, ['rev-parse', '--is-shallow-repository']) === 'true';

/**
 * The branch HEAD is on in the repo at `root`, or null for a detached HEAD or
 * no repo. symbolic-ref, not rev-parse: on an unborn HEAD rev-parse answers `HEAD` and fails.
 * @param {string} root
 * @returns {string|null}
 */
const currentBranch = (root) => gitLine(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']);

/**
 * Whether `rev` names a commit the repo at `root` holds (`git cat-file -e
 * <rev>^{commit}`); false for any other answer, a shallow clone's missing one too.
 * @param {string} root
 * @param {string} rev
 * @returns {boolean}
 */
const hasCommit = (root, rev) => gitIn(root, ['cat-file', '-e', `${rev}^{commit}`], { stdio: 'ignore' }).status === 0;

/**
 * Whether the repo at `root` has an `origin` remote (`git remote get-url origin`).
 * @param {string} root
 * @returns {boolean}
 */
const hasOrigin = (root) => gitIn(root, ['remote', 'get-url', 'origin'], { stdio: 'ignore' }).status === 0;

/**
 * Whether git ignores `file` in the repo at `root` (`git check-ignore -q`).
 * @param {string} root
 * @param {string} file the path from the repo root
 * @returns {boolean}
 */
const ignored = (root, file) => gitIn(root, ['check-ignore', '-q', '--', file], { stdio: 'ignore' }).status === 0;

/**
 * The text of `file` at `rev` in the repo at `root` (`git show <rev>:<file>`),
 * or null when git cannot read it there: no such commit, or no such file in it.
 * @param {string} root
 * @param {string} rev
 * @param {string} file the path from the repo root
 * @returns {string|null}
 */
const textAt = (root, rev, file) => {
  const res = gitIn(root, ['show', `${rev}:${file}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  return res.status === 0 ? res.stdout : null;
};

/**
 * A local git config value in `root`, its trailing newlines dropped, or ''
 * when git has none.
 * @param {string} root
 * @param {string[]} args the config arguments after `--local`
 * @returns {string}
 */
const localConfig = (root, args) => {
  const res = gitIn(root, ['config', '--local', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  // Spelled here, not chomp: --git-hooks runs this in a kit that is workflow/ alone, with no hooks/mods/text.js.
  return res.status === 0 ? res.stdout.replace(/\n+$/, '') : '';
};

/**
 * The `-c` pairs a kit commit runs under, so a machine with no git identity
 * still commits: GIT_AUTHOR_NAME and GIT_AUTHOR_EMAIL when set, else workkit's.
 * @returns {string[]}
 */
const commitIdentity = () => [
  '-c', `user.name=${process.env.GIT_AUTHOR_NAME || 'workkit'}`,
  '-c', `user.email=${process.env.GIT_AUTHOR_EMAIL || 'workkit@localhost'}`,
];

/**
 * A commit made with no index and on no branch.
 * @param {(root: string, args: string[], options?: object) => string} git the caller's own, which answers or throws (gitAnswer)
 * @param {string} root the repo it goes in
 * @param {string|object} held a tree by its name, or what the tree holds by name: a file's text, or `{ tree }` for a folder
 * @param {string} message
 * @param {string} [parent]
 * @returns {string} its id
 */
const makeCommit = (git, root, held, message, parent) => {
  const rowOf = ([name, what]) => (typeof what === 'string'
    ? `100644 blob ${git(root, ['hash-object', '-w', '--stdin'], { input: what })}\t${name}\n`
    : `040000 tree ${what.tree}\t${name}\n`);
  const tree = typeof held === 'string' ? held : git(root, ['mktree'], { input: Object.entries(held).map(rowOf).join('') });
  return git(root, [...commitIdentity(), 'commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', message]);
};

// The branch origin/HEAD names in the repo at `root`, less its `origin/`, or null when it is unset.
const originHead = (root) => {
  const head = gitIn(root, ['symbolic-ref', '-q', '--short', 'refs/remotes/origin/HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const origin = head.status === 0 ? head.stdout.trim().replace(/^origin\//, '') : '';
  return origin || null;
};

// A line jq printed for a boolean: true, false, or null for any other text.
const flagOf = (line) => (['true', 'false'].includes(line) ? line === 'true' : null);

/**
 * The repo gh picks at `root`, the one its label and issue calls there write to, as GitHub tells it: one
 * `gh api repos/{owner}/{repo}` when `ask` holds, the read the checks caller, branch protection and a hook's
 * heal share. `name` is its full name, '' when GitHub did not answer or was not asked; `branch` its default
 * branch, else origin/HEAD's, else null: neither is a failure, never a guess.
 * @param {string} root
 * @param {boolean} [ask] whether to ask GitHub; false reads origin/HEAD alone
 * @param {number} [bound] the most ms the read may take; none by default
 * @returns {{name: string, branch: string|null, isAdmin: boolean|null, isArchived: boolean|null, isFork: boolean|null, said: object|null}}
 *   the signed-in account's admin right, the archive mark and the fork mark, null when not told; `said` gh's run, null when not asked
 */
const githubRepo = (root, ask = true, bound = undefined) => {
  const said = ask ? spawnSync('gh', ['api', 'repos/{owner}/{repo}', '--jq', '.full_name, .default_branch, .permissions.admin, .archived, .fork'], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: bound,
  }) : null;
  const [name = '', branch = '', admin, archived, fork] = said?.status === 0 ? said.stdout.trim().split('\n') : [];
  return {
    name, branch: branch || originHead(root), isAdmin: flagOf(admin), isArchived: flagOf(archived), isFork: flagOf(fork), said,
  };
};

/**
 * The entries of `git status --porcelain -z`'s output split on NUL, each
 * `{ status, path }`: a rename's or copy's source, the field after an entry
 * with R or C in either status column, is no entry of its own.
 * @param {string[]} fields the output split on NUL, empty fields allowed
 * @returns {{status: string, path: string}[]}
 */
const statusEntries = (fields) => {
  const entries = [];
  for (let i = 0; i < fields.length; i += 1) {
    if (fields[i] === '') continue;
    const status = fields[i].slice(0, 2);
    entries.push({ status, path: fields[i].slice(3) });
    if (/[RC]/.test(status)) i += 1;
  }
  return entries;
};

module.exports = {
  repoRoot, headSha, isShallow, currentBranch, gitIn, gitLine, gitAnswer, dropRepoVars, hasCommit, hasOrigin, ignored, textAt, localConfig, commitIdentity, makeCommit, githubRepo, statusEntries,
};
