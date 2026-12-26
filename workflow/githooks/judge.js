/**
 * workflow/githooks/judge.js: `node judge.js <pre-commit|commit-msg|pre-push>
 * [<message file>|<remote> <url>]`, the git hooks' ruling on the commit or push
 * git is making in the repo it runs in, and `node judge.js tree-guard [--too-deep <alias>] -- <argv...>`, the
 * `git` shim's ruling on one git call (workflow/gitshim/git). Each rules only
 * where the session rule holds for the repo's root (sessionJudges), else 0 and
 * no line. Its facts come from the real machine (workflow/lib/io.js) in the
 * caller's own environment, so git answers from the commit's index. A deny goes
 * to stderr and exits 1; notices go to stderr and exit 0. Its floor check is
 * written in syntax an older Node still reads, so the floor's line prints there.
 */

// The floor first, ahead of every other require, in syntax an older Node reads.
if (require.main === module) {
  const floor = require('../lib/floor');
  const below = floor.floorLine(process.version, floor.floorOf());
  if (below) {
    require('fs').writeSync(2, `${below}\n`);
    process.exit(1);
  }
}

const fs = require('fs');
const path = require('path');
const { ioIn } = require('../lib/io');
const { repoRoot } = require('../lib/git');
const { spawnSync } = require('../lib/run');
const { runId, procStart, standingRuns } = require('../lib/run-id');
const { readOrNull } = require('../lib/read');
const { stdinText } = require('../lib/stdin');

const MODS = path.join(__dirname, '..', '..', 'hooks', 'mods');
const mod = (name) => require(path.join(MODS, `${name}.js`));

// The line `git commit --verbose` puts above the diff; it and all below it are never committed.
const SCISSORS = '# ------------------------ >8 ------------------------';

/**
 * The message as git commits it under `-m` and `-F`, whose cleanup keeps
 * every `#` line: the scissors line and all below it dropped, and the blank
 * lines at either end trimmed.
 * @param {string} text the message file's text
 * @returns {string}
 */
function messageOf(text) {
  const all = text.replace(/\r\n/g, '\n').split('\n');
  const cut = all.indexOf(SCISSORS);
  const kept = cut === -1 ? all : all.slice(0, cut);
  return kept.join('\n').replace(/^(?:[ \t]*\n)+/, '').replace(/\s+$/, '');
}

/**
 * commit-msg's rulings on the message that write nothing, each a thunk: the
 * commit gate's, commit-language's (none on an originless repo),
 * commit-attribution's and release-taken's; the ship's preflight runs the same ones.
 * @param {object} g the judge's facts (facts.js bashFacts)
 * @param {string} root the repo root
 * @param {string} message the message as git commits it
 * @param {object} facts commitFacts(g, root, message)
 * @returns {{gate: function, language: function, attribution: function, taken: function}}
 */
function messageRulings(g, root, message, facts) {
  return {
    gate: () => mod('commit-gate').commitMsgVerdict(facts),
    language: async () => ((await g.originless()) ? null : mod('commit-language').commitLanguageVerdict(message)),
    attribution: async () => {
      if (!mod('settings').attributionOff(await mod('settings').rootSettings(root, g.env, g))) return null;
      const { author, committer } = await mod('commit-attribution').commitIdentities(g, root);
      return mod('commit-attribution').commitAttributionVerdict({ message, author, committer });
    },
    taken: () => mod('release-taken').releaseCommitVerdict({ subject: message.split('\n')[0], root, facts: g }),
  };
}

// The runs git's hook stands in, git's own last: hook.sh adds git's process, which stands in for a hook started without it.
function runsIn() {
  const runs = standingRuns(process.env, spawnSync);
  return runs.length > 0 ? runs : [runId(process.ppid, procStart(process.ppid, spawnSync))];
}

// What a commit or a push let through takes (takeFor), an `agent:ok` commit's ship opened first, one that cannot be written
// refusing it; null for one not judged.
async function takeShip(g, root, verdict) {
  if (!verdict) return null;
  const {
    editPass, openShip, takeFor, unrecorded,
  } = mod('owner-pass');
  const { failed } = verdict.grant ? await editPass('ship', g, (held) => openShip(held, root)) : { failed: null };
  return failed === null ? takeFor(g, [verdict.take]) : { deny: unrecorded('ship-guard', 'commit', failed) };
}

// commit-msg's five rulings in order, the first deny ending it, the notices
// kept; the ship guard's grant is taken once every ruling passed.
async function commitMsg(g, root, file) {
  const message = messageOf(fs.readFileSync(path.resolve(root, file), 'utf8'));
  const facts = mod('commit-gate').commitFacts(g, root, message);
  const {
    gate, language, attribution, taken,
  } = messageRulings(g, root, message, facts);
  const steps = [
    gate,
    () => mod('ship-guard').shipGuardOf(g, {
      kind: 'commit', root, runsIn, at: () => mod('ship-guard').commitAt(g, root), message, issueViews: facts.issueViews,
    }),
    language,
    attribution,
    taken,
  ];
  const notices = [];
  let guard = null;
  for (const step of steps) {
    const verdict = await step();
    if (verdict?.deny) return verdict;
    if (verdict?.take) guard = verdict;
    if (verdict?.context) notices.push(verdict.context);
  }
  const settled = await takeShip(g, root, guard);
  if (settled?.deny) return settled;
  if (settled?.context) notices.push(settled.context);
  return notices.length > 0 ? { context: notices.join('\n') } : null;
}

/**
 * The remote refs of git's pre-push lines, `<local ref> <local commit> <remote ref> <remote commit>` each.
 * @param {string} lines git's lines, as hook.sh hands them on
 * @returns {Array<{ref: string, sha: string}>} each remote ref with the commit it is at on the remote
 */
const pushRefs = (lines) => lines.split('\n').filter(Boolean).map((line) => {
  const [, , ref, sha] = line.split(' ');
  return { ref, sha };
});

// pre-push's one ruling, the ship guard; what a push let through takes is taken for git's own run.
async function prePush(g, root, [, url]) {
  const refs = pushRefs(stdinText() ?? '');
  const verdict = await mod('ship-guard').shipGuardOf(g, {
    kind: 'push', root, runsIn, at: () => mod('ship-guard').pushAt({ url, refs }),
  });
  return verdict?.deny ? verdict : takeShip(g, root, verdict);
}

/**
 * The folder git acts in: each `-C <dir>` before the subcommand folded onto
 * `cwd` in order, each relative to the one before, an empty one no move.
 * @param {string[]} argv git's arguments
 * @param {string} cwd the folder git was started in
 * @returns {string}
 */
function gitFolder(argv, cwd) {
  const { GIT_VALUE_FLAGS, gitGlobals } = mod('tree-guard');
  const globals = gitGlobals(argv);
  let dir = cwd;
  for (let i = 0; i < globals.length; i += GIT_VALUE_FLAGS.has(globals[i]) ? 2 : 1) {
    if (globals[i] === '-C' && globals[i + 1]) dir = path.resolve(dir, globals[i + 1]);
  }
  return dir;
}

// Whether <rule> of hooks/mods/gate.js holds for the repo at <root> (judgedAt): the session rule, or the deploy check's
// (deployJudges) where it is handed; no root is never judged.
function judged(root, rule = mod('gate').sessionJudges) {
  return mod('gate').judgedAt(rule, process.env, root, readOrNull);
}

// The refusal of an alias chain the shim could not follow to its verb.
const tooDeep = (alias) => ({
  deny: `tree-guard: BLOCKED this command: the git alias ${alias} is a chain deeper than five hops, so the verb it runs cannot be judged.\nRun the git command itself, spelled out, instead of the alias.`,
});

// tree-guard's ruling on git's real argument list, `exists` asked in the folder git acts in.
function treeGuard(argv) {
  const io = ioIn(process.env);
  const dir = gitFolder(argv, process.cwd());
  return mod('tree-guard').treeGuardVerdict({
    argv,
    exists: (rel) => io.exists(path.resolve(dir, rel)),
    allow: process.env.WORKKIT_ALLOW_DISCARD === '1',
  });
}

/**
 * The shim's call read: the alias a too-deep chain names, or null, and git's
 * arguments after `--`; null for any other shape.
 * @param {string[]} rest the arguments after `tree-guard`
 * @returns {{deep: string|null, call: string[]}|null}
 */
function treeArgs(rest) {
  if (rest[0] === '--') return { deep: null, call: rest.slice(1) };
  if (rest[0] === '--too-deep' && rest[1] && rest[2] === '--') return { deep: rest[1], call: rest.slice(3) };
  return null;
}

// The hooks the judge rules on, each with the count of arguments git hands it:
// commit-msg its message file, pre-push the remote's name and url.
const HOOK_ARGS = { 'pre-commit': 0, 'commit-msg': 1, 'pre-push': 2 };

/**
 * A hook's call read: the root, git's top level of the folder the hook runs
 * in, and `file`, the message file for commit-msg only. pre-commit takes no
 * argument; pre-push takes the remote's name and url, and git's lines on stdin.
 * @param {string} hook
 * @param {string[]} rest the arguments after the hook
 * @returns {{root: string|null, file: string|undefined}|null} null for a wrong count
 */
function hookArgs(hook, rest) {
  if (rest.length !== HOOK_ARGS[hook]) return null;
  return { root: repoRoot(process.cwd()), file: hook === 'commit-msg' ? rest[0] : undefined };
}

const USAGE = 'usage: judge.js <pre-commit|commit-msg|pre-push> [<message file>|<remote> <url>] | judge.js tree-guard [--too-deep <alias>] -- <argv...>\n';

/**
 * The ruling, said on stderr.
 * @param {string[]} argv the hook and its arguments (commit-msg's message
 *   file, pre-push's remote and url); or `tree-guard`, an optional
 *   `--too-deep <alias>`, `--` and git's arguments
 * @returns {Promise<number>} the exit code: 1 for a deny, 2 for a usage error
 */
async function main([hook, ...rest]) {
  const tree = hook === 'tree-guard' ? treeArgs(rest) : null;
  const call = Object.hasOwn(HOOK_ARGS, hook ?? '') ? hookArgs(hook, rest) : null;
  if (!tree && !call) {
    process.stderr.write(USAGE);
    return 2;
  }
  const root = tree ? repoRoot(process.cwd(), mod('tree-guard').gitGlobals(tree.call)) : call.root;
  if (!judged(root)) return 0;
  let verdict;
  if (tree) verdict = tree.deep !== null ? tooDeep(tree.deep) : await treeGuard(tree.call);
  else {
    const g = mod('facts').bashFacts(ioIn(process.env), process.env, { cwd: root });
    if (hook === 'pre-commit') verdict = await mod('commit-gate').preCommitVerdict(mod('commit-gate').commitFacts(g, root));
    else if (hook === 'pre-push') verdict = await prePush(g, root, rest);
    else verdict = await commitMsg(g, root, call.file);
  }
  if (verdict?.deny) {
    process.stderr.write(`${verdict.deny}\n`);
    return 1;
  }
  if (verdict?.context) process.stderr.write(`${verdict.context}\n`);
  return 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (err) => {
    const what = { 'tree-guard': 'this git call, so git did not run', 'pre-push': 'this push, so the push did not go' }[process.argv[2]] ?? 'this commit, so the commit did not land';
    process.stderr.write(`${process.argv[2]}: the workkit judge failed before it could judge ${what}: ${err.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = {
  main, messageOf, judged, messageRulings,
};
