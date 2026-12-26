/**
 * hooks/mods/format-look.js: docs:state-check's look for open issues out of the
 * issue format: which of them a chat may rewrite now, and the line that hands
 * them to it (docs/hooks.md § docs:state-check). hooks/register.js alone loads
 * it, so the daily cleanup, which loads state-check.js, loads no look.
 */

import { BUILDING } from './gh.js';
import { hasLabel, statusWords } from './proof.js';
import { dueAtFiling, dueAtRest, misses } from '../../tower/app/targets/web/src/assets/js/libs/tower/github/issue-format.js';

/** The most issues one look hands a chat; the next look hands out the next ones. */
export const PER_LOOK = 5;

/**
 * Whether an open issue is out of the format in a way a rewrite puts right now. One being built is never touched, since
 * a chat works from its text; nor one whose place asks for more than filing does, which only a design or an answer gives.
 * @param {{title: string, body: string|null, labels: Array<{name: string}>}} issue
 * @returns {boolean}
 */
export function rewriteDue(issue) {
  if (hasLabel(issue, BUILDING)) return false;
  const filing = misses(issue, dueAtFiling());
  const here = misses(issue, dueAtRest(statusWords(issue.labels)[0]));
  return filing.length > 0 && here.every((miss) => filing.includes(miss));
}

/**
 * The line that hands a chat the issues to rewrite (rewriteDue), at most PER_LOOK of them, by their numbers alone: a
 * title or a heading may be a stranger's words, and nobody has read them. Null for none.
 * @param {Array<{number: number, title: string, body: string|null, labels: Array<{name: string}>}>} issues the open ones,
 *   the one changed last first
 * @returns {string|null}
 */
export function lookLine(issues) {
  const due = issues.filter(rewriteDue);
  if (due.length === 0) return null;
  const numbers = due.slice(0, PER_LOOK).map(({ number }) => `#${number}`).join(', ');
  const how = "without asking, beside the owner's own work";
  const who = "one workkit:worker on the kit's briefs/issue-rewriter.md.";
  if (due.length > PER_LOOK) {
    return `FORMAT: ${due.length} of the open issues changed last are not in the issue format. Rewrite these ${PER_LOOK} now, ${how}: ${numbers}, ${who} A later chat is handed the next ones.`;
  }
  const [are, them] = due.length === 1 ? ['issue is', 'it'] : ['issues are', 'them'];
  return `FORMAT: ${due.length} open ${are} not in the issue format: ${numbers}. Rewrite ${them} now, ${how}: ${who}`;
}
