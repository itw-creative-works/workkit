// tower/api/server/writes.js: the two write paths, filing an issue and moving
// one along the pipeline, each judged before `gh` and gated where the spec
// gates it. server.js requires it; no piece requires server.js.

const { errLine } = require('../../../workflow/lib/say');
const { sendJson, readPayload, urlFrom } = require('./http');
const {
  validateIntake, validateMove, PROOF_LINE, PROOF_GATED,
} = require('./validate');
const { misses, dueAtMove } = require('../../app/targets/web/src/assets/js/libs/tower/github/issue-format.js');

/** A thrown `exec` error's detail: the first line of its stderr, else of its message, so a hint after the cause never replaces it. */
const detailOf = (err) => errLine({ stderr: String(err.stderr || err.message || '') });

/**
 * The two writes one server answers.
 * @param {object} deps
 * @param {Function} deps.exec the git/gh/ps seam
 * @param {Function} deps.slugsNow the roster's slugs, from the feeds
 * @returns {{intake: Function, moveStatus: Function}}
 */
const createWrites = ({ exec, slugsNow }) => {
  const intake = async (req, res) => {
    const read = await readPayload(req, res);
    if (!read.ok) return;

    const slugs = slugsNow();
    const checked = validateIntake(read.payload, slugs);
    if (!checked.ok) {
      sendJson(res, 400, checked);
      return;
    }

    let stdout;
    try {
      stdout = exec('gh', [
        'issue', 'create',
        '--repo', checked.repo,
        '--title', checked.title,
        '--body', checked.body,
        '--label', 'status:inbox',
        '--label', 'type:idea',
      ]);
    } catch (err) {
      // gh being absent, unauthenticated, or offline is an expected condition
      // for a tower on a phone: the page renders the reason, not an error page.
      sendJson(res, 200, { ok: false, reason: `gh issue create failed: ${detailOf(err)}` });
      return;
    }

    const url = urlFrom(stdout);
    if (!url) {
      sendJson(res, 200, { ok: false, reason: 'gh issue create printed no issue URL' });
      return;
    }
    sendJson(res, 200, { ok: true, url });
  };

  // The one read a gated move pays for: the issue's fields, or the refusal
  // already sent. Unreadable is a refusal, never a pass: a gate that cannot ask
  // the question must not answer it yes. Soft, so the page reverts the card.
  const readGated = (res, checked, fields, noun) => {
    try {
      const view = exec('gh', [
        'issue', 'view', String(checked.number),
        '--repo', checked.repo,
        '--json', fields,
      ]);
      return { ok: true, issue: { ...JSON.parse(view) } };
    } catch (err) {
      sendJson(res, 200, {
        ok: false,
        reason: `the ${noun} on issue #${checked.number} could not be read (${detailOf(err)}), so the move to status:${checked.to} was refused. Nothing was changed.`,
      });
      return { ok: false };
    }
  };

  // The board's drag, arriving as a write. One `gh issue edit` carries both
  // halves of the move, so the issue is never momentarily unlabelled or
  // momentarily carrying two statuses.
  const moveStatus = async (req, res) => {
    const read = await readPayload(req, res);
    if (!read.ok) return;

    const checked = validateMove(read.payload, slugsNow());
    if (!checked.ok) {
      sendJson(res, 400, checked);
      return;
    }

    // The proof gate (docs/project-state.md § The proof) on the drag, as
    // safety:proof-guard holds it on the shell. Here, not in the pure
    // validateMove, because it is a read only a move to complete pays for.
    if (checked.to === PROOF_GATED) {
      const seen = readGated(res, checked, 'comments', 'proof');
      if (!seen.ok) return;
      const { comments } = seen.issue;
      const proved = Array.isArray(comments)
        && comments.some((comment) => PROOF_LINE.test(String((comment && comment.body) || '')));
      if (!proved) {
        sendJson(res, 200, {
          ok: false,
          reason: `issue #${checked.number} carries no comment whose line starts with "Proof:", so it cannot move to status:complete. Park it with a Proof: comment first, one entry per layer, then move the card.`,
        });
        return;
      }
    }

    // The issue format (docs/project-state.md § Issue anatomy) on the drag, as
    // safety:spec-guard holds it on the shell, read only by a move it asks of.
    const stage = dueAtMove(checked.from, checked.to);
    if (stage !== null) {
      const seen = readGated(res, checked, 'title,body', 'text');
      if (!seen.ok) return;
      const missed = misses(seen.issue, stage);
      if (missed.length > 0) {
        sendJson(res, 200, {
          ok: false,
          reason: `issue #${checked.number} is not in the issue format: ${missed.join('; ')}, so it cannot move to status:${checked.to}.`,
        });
        return;
      }
    }

    try {
      exec('gh', [
        'issue', 'edit', String(checked.number),
        '--repo', checked.repo,
        '--remove-label', `status:${checked.from}`,
        '--add-label', `status:${checked.to}`,
      ]);
    } catch (err) {
      // Soft, like intake's: the page reverts the card and shows this sentence.
      sendJson(res, 200, { ok: false, reason: `gh issue edit failed: ${detailOf(err)}` });
      return;
    }

    sendJson(res, 200, {
      ok: true, repo: checked.repo, number: checked.number, status: checked.to,
    });
  };

  return { intake, moveStatus };
};

module.exports = { createWrites };
