// workflow/ship/preflight.js: the ship's checks before any write and before the long root test: safety:work-guard's
// hold on the pull request a merge opens (workRefusal; none when the branch has one open), commit-msg's message rulings, the proof the commit takes
// (the index equal to the disk, else `workkit prove`), the release commit's dry run and commit-msg's rulings on its
// message (release-taken among them), the caller check, and the owner's word for each stage still to write
// (stageCovered: the session's ship pass, or `agent:ok` on every issue the message's `Fixes` lines name, the read
// safety:ship-guard makes). The rulings and the word run only where git's hooks judge (judged, githooks/judge.js).
// Usage: const { preflight } = require('./preflight');

const path = require('path');
const { releaseFiles, treeVersion, bumpVersion } = require('./release');
const { releaseMessage } = require('./release-commits');
const { callerLine } = require('./releases');
const { scopeWhole, scopeFiles } = require('./commit');
const { prOf } = require('./merge');
const { COVERED_BY } = require('./stages');
const { judged, messageRulings } = require('../githooks/judge');
const { today } = require('../lib/day');
const { currentBranch } = require('../lib/git');
const { workRefusal } = require('../lib/work-gate');
const { ioIn } = require('../lib/io');
const { writeErr } = require('../lib/say');
const { ghIssues, issueReadFailed } = require('../public/lib');
const { bashFacts } = require('../../hooks/mods/facts.js');
const { heldPass } = require('../../hooks/mods/markers.js');
const { linesOf, shipCovers } = require('../../hooks/mods/owner-pass.js');
const { hasLabel } = require('../../hooks/mods/proof.js');
const { commitFacts } = require('../../hooks/mods/commit-gate.js');
const { closedIssues } = require('../../hooks/mods/commit-gate/checks.js');

/**
 * Whether the owner's word covers a stage: the pass's words for the repo (null
 * for no pass, which safety:ship-guard lets through), or an `agent:ok` on every
 * issue the message's `Fixes` lines name, at least one.
 * @param {string} stage - one of STAGES
 * @param {string[]|null} held - the words the session's ship pass holds for this repo (passWords), null for no pass
 * @param {Array<object|null>} issues - each `Fixes` issue as read (its `labels`), null for one gh could not read
 * @returns {boolean}
 */
const stageCovered = (stage, held, issues) => held === null
  || COVERED_BY[stage].some((word) => held.includes(word))
  || (issues.length > 0 && issues.every((issue) => issue !== null && hasLabel(issue, 'agent:ok')));

/**
 * The words a ship pass holds for the repo at <root>: `ship` while it covers
 * that repo (shipCovers), and each `commit` and `push` line.
 * @param {string|null} text - the pass's text, null for no pass or no session id
 * @param {string} root - the repo root
 * @returns {string[]|null}
 */
const passWords = (text, root) => {
  if (text === null) return null;
  const words = linesOf(text).filter((line) => line === 'commit' || line === 'push');
  return shipCovers(text, root) ? ['ship', ...words] : words;
};

/**
 * The first deny of commit-msg's message rulings (messageRulings) on <message>, or null;
 * <files>, when given, stand in for the index, since the commit's scope is staged only later.
 */
const messageDeny = async (root, message, g, files = null) => {
  const facts = commitFacts(g, root, message);
  if (files !== null) Object.defineProperty(facts, 'staged', { value: files });
  for (const ruling of Object.values(messageRulings(g, root, message, facts))) {
    const verdict = await ruling();
    if (verdict?.deny) return verdict.deny;
  }
  return null;
};

/**
 * The judge's facts as the release commit finds the tree: each package.json at the
 * tree's version read at <version>, the bump the release writes (bumpVersion).
 */
const releasedFacts = (g, root, version) => {
  const from = treeVersion(root);
  const read = async (file) => {
    const text = await g.read(file);
    return text === null || from === null || path.basename(file) !== 'package.json' ? text : bumpVersion(text, from, version);
  };
  return { ...g, read };
};

/** <message> judged as commit-msg judges it, the deny and its refusal said: 0 passed, 1 refused. */
const judgeMessage = async (root, message, g, what, say, files = null) => {
  const deny = await messageDeny(root, message, g, files);
  if (!deny) return 0;
  writeErr(`${deny}\n`);
  say(`${what} is refused, so nothing was written`);
  return 1;
};

/** Each `Fixes` issue's view, null for one gh could not read, its line said. */
const fixesIssues = async (root, message, say) => {
  const fixes = closedIssues(message ?? '').map(String);
  if (fixes.length === 0) return [];
  return (await ghIssues(fixes, 'labels', root)).map(({ number, error, labels }) => {
    if (error === undefined) return { labels };
    say(`could not read issue #${number} (${issueReadFailed(error)}), so its agent:ok label could not be checked`);
    return null;
  });
};

/**
 * Every check that needs no root test, before any write.
 * @param {string} root - the repo root
 * @param {object} inputs - the run's inputs (ship.js)
 * @param {{commit: boolean, releaseCommit: boolean, releaseWait: boolean, words: string[], whole: (boolean|null)}} plan - what
 *   the run still writes: a work commit, a release commit, a release wait, and the stages whose write needs the
 *   owner's word; `whole` is set here for a work commit, whether its scope leaves the index equal to the disk (scopeWhole)
 * @param {function(string): void} say - the ship's line
 * @returns {Promise<number>} 0 passed, 1 a check failed, said
 */
const preflight = async (root, inputs, plan, say) => {
  const g = bashFacts(ioIn(process.env), process.env, { cwd: root });
  // Outside a Claude session a person at a terminal ran the ship, and git's hooks judge nothing.
  const judges = judged(root);
  // A pull request already open is the one the merge takes (prOf), so only one it would open is held.
  const refused = plan.words.includes('merge') ? await workRefusal(root, 'pr', g) : null;
  const open = refused ? prOf(root, inputs.branch ?? currentBranch(root)) : {};
  if (open.said) say(open.said);
  if (refused && !open.pr) {
    writeErr(`${refused}\n`);
    say('the pull request the merge opens is refused, so nothing was written');
    return 1;
  }
  if (plan.commit && judges && await judgeMessage(root, inputs.message, g, 'the commit message', say, scopeFiles(root, inputs.add)) !== 0) return 1;
  if (plan.commit) plan.whole = scopeWhole(root, inputs.add);
  if (plan.releaseCommit) {
    const { version, noRelease } = inputs;
    const dry = await releaseFiles(root, {
      version,
      keep: new Set(inputs.keep),
      dryRun: true,
      date: today(),
      pending: plan.commit ? closedIssues(inputs.message).map(String) : null,
    }, say);
    if (dry.outcome !== 'written') return 1;
    const release = releaseMessage(version, noRelease);
    if (judges && await judgeMessage(root, release, releasedFacts(g, root, version), `the release commit ${release.split('\n')[0]}`, say) !== 0) return 1;
  }
  const caller = plan.releaseWait ? callerLine(root, plan.commit) : null;
  if (caller !== null) {
    say(caller);
    return 1;
  }
  if (!judges || plan.words.length === 0) return 0;
  const held = passWords(await heldPass('ship', g), root);
  let issues = null;
  for (const stage of plan.words) {
    if (stageCovered(stage, held, [])) continue;
    issues ??= await fixesIssues(root, inputs.message, say);
    if (stageCovered(stage, held, issues)) continue;
    say(`the owner's word does not cover ${stage}: say ${COVERED_BY[stage][0]}`);
    return 1;
  }
  return 0;
};

module.exports = { preflight };
