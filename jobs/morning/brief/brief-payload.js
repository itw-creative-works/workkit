#!/usr/bin/env node
// jobs/morning/brief/brief-payload.js: what the 9am job hands to Claude. The
// tower's `/api/brief` composed without the tower, through the same `buildBrief`,
// so it runs whether or not the tower is up (jobs/README.md § The payload). Pure
// gather: the payload on stdout, and the cursor and stats lines written into the
// scratch file `WORKKIT_BRIEF_MARK_FILE` names.
//
// Usage: node jobs/morning/brief/brief-payload.js   // the payload on stdout
//   await composeBrief({ workflowHome, exec })        // offline, against fixtures

const fs = require('fs');

const { unreadPathStop } = require('../../../workflow/lib/platform');
const { discoverRepos } = require('../../../tower/api/lib/repos');
const { fetchBoard } = require('../../../tower/api/lib/board');
const { repoHealth } = require('../../../tower/api/lib/health');
const { settledAtMost } = require('../../../hooks/mods/gh.js');
const { buildBrief } = require('../../../tower/api/lib/brief');
const { briefSummaries, homeSlugFor } = require('../../../tower/api/lib/summaries');
const { collectCcNews, renderCcNews, renderVersionMark } = require('./cc-news');
const { renderStatsMark } = require('./stats');

// The digest instruction. It names the payload's sections rather than the shape
// of a board file, and it fixes the first line of the response: the morning puts
// that line in the desktop notification a local rehearsal fires and in the one
// line of proof of life a runner writes to the Actions log.
const INSTRUCTION = `You are producing the owner's MORNING KICKOFF from the brief payload below.

The payload is the tower's daily brief as JSON. \`waiting\` is blocked on a
decision from the owner, \`qa\` is built and verified and waiting on the
owner's check before it ships, \`complete\` is that check PASSED: ready to
ship and waiting on nothing else, \`ready\` is specced, \`inFlight\` is
building, \`inbox\` is captured but not yet specced, and \`warnings\` is work
sitting on the table per repo (uncommitted, unpushed, unreleased). \`ok: false\`
means the sweep itself failed. Report that and its \`reason\`, never a quiet
morning.

\`nextUp\` is the same board asked one question further: per repo, the few open
items this morning could actually move: decisions first, then what is ready to
ship, then the checks waiting on the owner, then specs waiting on the owner's go.
\`findings\` is the newest daily summary published on the home repo (what
yesterday produced), and \`week\` is the weekly rollup, which rides on Mondays
only. Either may be null or absent, which means there was none to read.

A \`--- CC NEWS ---\` block may follow the payload: every upstream Claude Code
CHANGELOG entry that shipped since the last brief, grouped by topic. You judge
which matter: a new feature the kit could use, a change that could break
something the kit built, an improvement worth adopting.

Respond in EXACTLY this shape, plain language, no markdown headers:
Line 1: the literal prefix "HEADLINE: " then one sentence, the single most
important thing today (<=120 chars total).
Then these labeled sections, one line per item, tightest useful phrasing:
WAITING ON YOU: every issue in \`waiting\`. These move only if the owner acts.
READY TO SHIP: every issue in \`complete\`. QA passed, waiting on the ship and
on nothing else. Omit the section entirely when \`complete\` is empty.
WAITING ON YOUR CHECK: every issue in \`qa\`, built and verified, and each one
ships the moment the owner says so. Omit the section entirely when \`qa\` is empty.
IN FLIGHT: every issue in \`inFlight\`, saying which repo.
WORK ON THIS NEXT: \`nextUp\`, one line per repo, "repo: #N title, #N title" in
the order given; an item carrying \`waitsOn\` appends "(waits on #M)" so the
morning knows why it sits last. Omit the section entirely when \`nextUp\` is empty.
TODAY'S TOP 3: your pick of the highest-leverage next actions, judged across
\`ready\`, inbox pressure, and \`warnings\`. Number them.
ON THE TABLE: only repos in \`warnings\`, as "repo: N uncommitted, N unpushed, N unreleased".
INBOX: one line, \`counts.inbox\` captured items not yet specced; omit if zero.
YESTERDAY: one line, \`findings.title\` and its \`findings.url\`. Omit the
section entirely when \`findings\` is null.
THE WEEK: one line, \`week.title\` and its \`week.url\`. Omit the section
entirely when \`week\` is absent or null.
CC NEWS: only when a CC NEWS block is present, NOT a restating of the block:
name only the entries that matter to this kit (could break something we built,
a feature or improvement we should adopt), each as "<version>: what it means
for us"; end the line with how many entries were routine. Omit the section
entirely when there is no block.
Nothing else: no preamble, no advice, no restating the payload.

--- BRIEF ---`;

/**
 * The repos the sweep could not read, said once on stderr. A partial sweep still
 * answers `ok: true` with per-repo errors the payload does not carry, which is
 * how a token with short scope looks; this line makes it visible.
 *
 * @param {{repos?: Array<{slug: string, error: string|null}>}} board the sweep
 */
const warnUnreadable = (board) => {
  const unreadable = ((board && board.repos) || []).filter((r) => r && r.error);
  if (!unreadable.length) return;
  process.stderr.write(`brief: ${unreadable.length} repos unreadable: ${unreadable.map((r) => r.slug).join(', ')}\n`);
};

/**
 * The published summaries, onto the payload: the one shape both readers of
 * `buildBrief` attach (tower/api/lib/summaries.js owns the Monday rule). A
 * summary that could not be read is a null key and a named stderr line carrying
 * the read's own reason; a machine with no home repo says nothing.
 *
 * @param {object} payload what buildBrief returned
 * @param {object} opts composeBrief's own options
 * @returns {object} the same payload
 */
const attachSummaries = (payload, opts) => {
  const summaries = briefSummaries({
    generatedAt: payload.generatedAt,
    workflowHome: opts.workflowHome,
    home: opts.home,
    exec: opts.exec,
  });
  const home = homeSlugFor(opts);
  const why = summaries.summariesReason ? `: ${summaries.summariesReason}` : '';
  if (home && !summaries.findings) process.stderr.write(`brief: no daily summary could be read from ${home}${why}\n`);
  if (home && 'week' in summaries && !summaries.week) process.stderr.write(`brief: it is Monday and no weekly rollup could be read from ${home}${why}\n`);
  return Object.assign(payload, summaries);
};

/**
 * The brief payload, assembled from the three reads the tower's endpoints make;
 * every option passes through to the libs untouched.
 *
 * @param {object} [opts]
 * @param {string} [opts.workflowHome] the user's ~/.workkit
 * @param {string} [opts.home] overrides ~ for the libs that resolve it
 * @param {string} [opts.generatedAt] ISO stamp, injectable so the suite is not a clock test
 * @param {Function} [opts.exec] (cmd, args) => stdout: the git/gh seam
 * @returns {Promise<object>} the brief payload
 */
const composeBrief = async (opts = {}) => {
  const { exec } = opts;
  const seam = exec ? { exec } : {};

  let repos;
  try {
    repos = discoverRepos({
      workflowHome: opts.workflowHome,
      home: opts.home,
      exec,
    });
  } catch (err) {
    // A roster read that threw is a broken morning, never an empty board, and no
    // summaries are attached: the home repo is named in the folder that just
    // failed to read.
    return buildBrief(
      { ok: false, reason: `the roster read failed: ${err.message}`, issues: [] },
      {},
      [],
      opts.generatedAt,
    );
  }

  const board = fetchBoard(repos, seam);
  warnUnreadable(board);
  // The repos read side by side, at most READS_AT_ONCE at once, as the tower reads them.
  const settled = await settledAtMost(repos.map((repo) => () => repoHealth(repo.path, seam)));
  const failed = settled.find((s) => s.status === 'rejected');
  if (failed) throw failed.reason;
  const health = Object.fromEntries(repos.map((repo, i) => [repo.path, settled[i].value]));

  return attachSummaries(buildBrief(board, health, repos, opts.generatedAt), opts);
};

/**
 * The instruction, then the payload as JSON a human could read over a shoulder,
 * then the upstream news when there is any.
 * @param {object} payload what composeBrief returned
 * @param {object|null} [news] what collectCcNews returned
 */
const render = (payload, news) => `${INSTRUCTION}\n\n${JSON.stringify(payload, null, 2)}\n${renderCcNews(news)}`;

/**
 * Hand the runner the lines to append to the brief it publishes, through the
 * scratch file it named: the news cursor when the news could be read, and the
 * day's stats whenever a payload was composed.
 *
 * @param {object|null} news what collectCcNews returned
 * @param {object|null} payload what composeBrief returned
 */
const writeBriefMarks = (news, payload) => {
  const file = process.env.WORKKIT_BRIEF_MARK_FILE;
  if (!file) return;
  const lines = [];
  if (news && news.version) lines.push(renderVersionMark(news.version));
  const stats = renderStatsMark(payload);
  if (stats) lines.push(stats);
  if (!lines.length) return;
  try {
    fs.writeFileSync(file, `${lines.join('\n')}\n`);
  } catch {
    // Silent, like every other step of this path: the brief already printed.
  }
};

module.exports = { composeBrief, render, writeBriefMarks, INSTRUCTION };

if (require.main === module) {
  (async () => {
    try {
      const news = await collectCcNews();
      const payload = await composeBrief();
      process.stdout.write(render(payload, news));
      writeBriefMarks(news, payload);
    } catch (err) {
      process.exitCode = unreadPathStop(err);
    }
  })();
}
