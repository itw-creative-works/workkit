/**
 * workflow/standards/templates.js: the four issue forms the kit owns in every
 * repo, each built from the issue format and written again whenever it differs;
 * a form with another name is the repo's own, never touched. A step of the
 * heal, run in the repo root.
 * Usage: const { ensureIssueForms } = require('./templates');
 */

const fs = require('fs');
const { isSameText, readOrNull } = require('../lib/read');
const { ok, skip } = require('../lib/voice');
const { formBody } = require('../../tower/app/targets/web/src/assets/js/libs/tower/github/issue-format.js');
const { flag } = require('./flag');

const FORMS_DEST = '.github/ISSUE_TEMPLATE';

// Each form's file, `<file>.md`, the name and line GitHub's chooser shows, and its type label.
const FORMS = [
  { file: 'bug', name: 'Bug', about: 'Something is broken.', type: 'type:bug' },
  { file: 'enhancement', name: 'Enhancement', about: 'New behavior, or an improvement to existing behavior.', type: 'type:enhancement' },
  { file: 'idea', name: 'Idea', about: 'An unshaped thought worth keeping.', type: 'type:idea' },
  { file: 'dump', name: 'Dump', about: 'A wall of mixed notes. Triage fans it out into real issues.', type: 'type:idea' },
];

/**
 * A form's whole file: its front matter, then the headings due at filing.
 * @param {{name: string, about: string, type: string}} form one of FORMS
 * @returns {string}
 */
const formText = ({ name, about, type }) => `---
name: ${name}
about: ${about}
title: ""
labels: "status:inbox, ${type}"
assignees: ""
---

${formBody()}
`;

/**
 * Each of the kit's forms written where it is missing or differs, an old copy
 * and one a repo changed alike, the rewritten ones named; a form or folder that
 * cannot be written flags the run.
 * @param {{needsAttention: boolean}} run
 */
const ensureIssueForms = (run) => {
  try {
    fs.mkdirSync(FORMS_DEST, { recursive: true });
  } catch {
    flag(run, `issue forms: could not write ${FORMS_DEST}`);
    return;
  }
  const created = [];
  const rewritten = [];
  let existing = 0;
  for (const form of FORMS) {
    const dest = `${FORMS_DEST}/${form.file}.md`;
    const text = formText(form);
    if (isSameText(readOrNull(dest), text)) {
      existing += 1;
      continue;
    }
    const had = fs.existsSync(dest);
    try {
      fs.writeFileSync(dest, text);
      (had ? rewritten : created).push(`${form.file}.md`);
    } catch {
      flag(run, `issue forms: could not write ${dest}`);
    }
  }
  if (created.length > 0) ok(`issue forms: created ${created.length} in ${FORMS_DEST}`);
  if (rewritten.length > 0) ok(`issue forms: rewrote ${rewritten.join(', ')} in ${FORMS_DEST} to the kit's`);
  if (existing > 0) skip(`issue forms: ${existing} already present`);
};

module.exports = { ensureIssueForms };
