// workflow/ship/preflight.js: the ship's checks before any write and before the long root test: safety:work-guard's
// hold on the pull request a merge opens (workRefusal; none when the branch has one open), commit-msg's message rulings, the proof the commit takes
// (the index equal to the disk, else `workkit prove`), the release commit's dry run and commit-msg's rulings on its
// message (release-taken among them), the caller check, and the owner's word for each stage still to write
// (stageCovered: the session's ship pass through the guard's own question, opening, or `agent:ok` on every issue the message's
// `Fixes` lines name, allAgentOk). The rulings and the word run only where git's hooks judge (judged, githooks/judge.js),
// but the deploy's word, which holds wherever the deploy check rules (deployJudges, docs/hooks.md § Where every hook stands down).
// Usage: const { preflight } = require('./preflight');

const path = require('path');
const { releaseFiles, treeVersion, bumpVersion } = require('./release');
const { releaseMessage } = require('./release-commits');
const { callerLine } = require('./releases');
const { scopeWhole, scopeFiles } = require('./commit');
const { prOf } = require('./merge');
const { publishOwed } = require('./publish');
const { AGENT_OK, coveredBy } = require('../../hooks/mods/acts.js');
const { deployJudges } = require('../../hooks/mods/gate.js');
const { judged, messageRulings } = require('../githooks/judge');
const { today } = require('../lib/day');
const { workRefusal } = require('../lib/work-gate');
const { ioIn } = require('../lib/io');
const { spawnSync } = require('../lib/run');
const { standingRuns } = require('../lib/run-id');
const { writeErr } = require('../lib/say');
const { ghIssues, issueReadFailed } = require('../public/lib');
const { bashFacts } = require('../../hooks/mods/facts.js');
const { heldPass, sessionPassPath, sha1Hex } = require('../../hooks/mods/markers.js');
const { DEPLOY_AT_TERMINAL, opening, opensLine } = require('../../hooks/mods/owner-pass.js');
const { agentOkUnread, allAgentOk } = require('../../hooks/mods/proof.js');
const { commitFacts } = require('../../hooks/mods/commit-gate.js');
const { closedIssues } = require('../../hooks/mods/commit-gate/checks.js');

/**
 * Whether the owner's word covers a stage: the pass opens it in the repo (opening, the guard's one question), a commit or a
 * push that did not land by its repo alone, so it reruns on the same grant and the guard decides the retry; else `agent:ok`
 * on every `Fixes` issue (allAgentOk) for a stage that grant covers, every one but the deploy. No pass covers every stage
 * but the deploy, as safety:ship-guard lets a commit or push of a session with none through and refuses its deploy.
 * @param {string} stage - one of STAGES
 * @param {string|null} held - the session's ship pass's text, null for no pass or no session id
 * @param {string} root - the repo root
 * @param {Array<object|null>} issues - each `Fixes` issue as read (its `labels`), null for one gh could not read
 * @param {string[]} [runs] - the runs the ship stands in (standingRuns)
 * @returns {Promise<boolean>}
 */
const stageCovered = async (stage, held, root, issues, runs = []) => (held === null && stage !== 'deploy')
  || opening(held, stage, { runs, root, at: await sha1Hex(root) }) !== null
  || (coveredBy(stage).includes(AGENT_OK) && allAgentOk(issues));

/**
 * The refusal of a stage no word covers: the word the agent asks the owner for, the stage's own where it has one, and what
 * opens it. A deploy alone left out, by his no to it or under `agent:ok`, names the call that ends before it, never an ask;
 * so does one in a session with no id, where the rest runs unjudged and his word in chat opens none (DEPLOY_AT_TERMINAL).
 * @param {string} stage - one of STAGES
 * @param {{isRest: boolean, isSession: boolean}} facts - whether his word covers the stages before the deploy, and whether
 *   the session has an id; only a deploy is ever refused without one
 * @returns {string}
 */
const uncovered = (stage, { isRest, isSession }) => {
  const word = coveredBy(stage).includes(stage) ? stage : 'ship';
  const isAlone = stage === 'deploy' && (isRest || !isSession);
  const fix = isAlone ? 'run `workkit ship publish`, which runs every stage before it' : `ask him in chat to ${word}`;
  return `the owner's word does not cover ${stage}: ${fix}. ${isSession ? opensLine(word) : DEPLOY_AT_TERMINAL}`;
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
    say(agentOkUnread(number, issueReadFailed(error)));
    return null;
  });
};

/**
 * Every check that needs no root test, before any write.
 * @param {string} root - the repo root
 * @param {object} inputs - the run's inputs (ship.js)
 * @param {{commit: boolean, releaseCommit: boolean, releaseWait: boolean, branch: (string|null), words: string[], isOut: function(object): boolean, whole: (boolean|null)}} plan - what
 *   the run still writes: a work commit, a release commit, a release wait, the branch it ships from, and the stages whose
 *   write needs the owner's word; `isOut` answers for a version a ship here published (publishOwed); `whole` is set here for a work commit, whether its scope leaves the index equal to the disk (scopeWhole)
 * @param {function(string): void} say - the ship's line
 * @returns {Promise<number>} 0 passed, 1 a check failed, said
 */
const preflight = async (root, inputs, plan, say) => {
  const g = bashFacts(ioIn(process.env), process.env, { cwd: root });
  // Outside a Claude session a person at a terminal ran the ship, and git's hooks judge nothing.
  const judges = judged(root);
  // A pull request already open is the one the merge takes (prOf), so only one it would open is held.
  const refused = plan.words.includes('merge') ? await workRefusal(root, 'pr', g) : null;
  const open = refused ? prOf(root, plan.branch) : {};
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
  // The deploy's word is asked wherever the deploy check rules (docs/hooks.md § Where every hook stands down).
  const words = plan.words.filter((stage) => (stage === 'deploy' ? judged(root, deployJudges) : judges));
  if (words.length === 0) return 0;
  const held = await heldPass('ship', g);
  const runs = held === null ? [] : standingRuns(process.env, spawnSync);
  let issues = null;
  for (const stage of words) {
    if (await stageCovered(stage, held, root, [], runs)) continue;
    // Only a stage `agent:ok` covers reads the issues.
    if (coveredBy(stage).includes(AGENT_OK)) issues ??= await fixesIssues(root, inputs.message, say);
    if (await stageCovered(stage, held, root, issues ?? [], runs)) continue;
    // A finished ship's publish writes nothing again, so a later deploy needs no word for it.
    if (stage === 'publish' && !publishOwed(root, plan.isOut, say)) continue;
    say(uncovered(stage, {
      isRest: held !== null && await stageCovered('publish', held, root, issues ?? []),
      isSession: sessionPassPath('ship', g.env) !== null,
    }));
    return 1;
  }
  return 0;
};

module.exports = { preflight, stageCovered };
