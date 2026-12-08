/**
 * workflow/standards/gitignore.js: the heals that touch .gitignore and the
 * local working files: `.workkit/` untracked except the committed
 * settings.json and the add-ons in `.workkit/agents/`, the basics every repo
 * ignores, and the session files seeded from their templates. Steps of the
 * heal, run in the repo root.
 * Usage: const { ensureWorkflowIgnored, ensureLocalFile } = require('./gitignore');
 */

const fs = require('fs');
const path = require('path');
const { ADDONS_DIR, SESSION_FILE } = require('../../hooks/mods/settings.js');
const { gitIn } = require('../lib/git');
const { isFile } = require('../lib/lock');
const { nativePath } = require('../lib/platform');
const { readOrNull } = require('../lib/read');
const { ok, skip } = require('../lib/voice');
const { WORKKIT_DIR } = require('../user-dir');
const { flag } = require('./flag');
const { REPO_SETTINGS } = require('./state');

const GITIGNORE = '.gitignore';

// The two entries every .gitignore needs; only the missing ones are appended.
const GITIGNORE_BASICS = ['.DS_Store', '.env'];

/** Whether git ignores `file` in the repo at `root`. */
const ignored = (root, file) => gitIn(root, ['check-ignore', '-q', '--', file], { stdio: 'ignore' }).status === 0;

/** The .gitignore's lines, none when there is no file. */
const gitignoreLines = () => (readOrNull(GITIGNORE) ?? '').split('\n');

/**
 * Append a commented block, keeping the file's shape: a trailing newline
 * first, one blank line of separation, and neither in an empty file.
 * @param {string} comment
 * @param {string[]} lines
 */
const appendGitignoreBlock = (comment, lines) => {
  let lead = '';
  const text = readOrNull(GITIGNORE) ?? '';
  if (text !== '') lead = text.endsWith('\n') ? '\n' : '\n\n';
  fs.appendFileSync(GITIGNORE, `${lead}# ${comment}\n${lines.map((line) => `${line}\n`).join('')}`);
};

// The kit's block: `.workkit/` ignored but settings.json and the add-ons, its comment, and the old comment it replaces.
const WORKFLOW_LINES = [`${WORKKIT_DIR}/*`, `!${REPO_SETTINGS}`, `!${ADDONS_DIR}/`, `${ADDONS_DIR}/*`, `!${ADDONS_DIR}/*.md`];
const WORKFLOW_COMMENT = "Workflow state (workflow spec): settings.json and the agents' add-ons are committed";
const OLD_COMMENT = '# Workflow state (workflow spec): only settings.json is committed';

// The probes the outcome is judged by: the first three ignored, the last two not.
const ADDON_PROBE = `${ADDONS_DIR}/worker.md`;
const IGNORED_PROBES = [`${WORKKIT_DIR}/capture.md`, SESSION_FILE, `${ADDONS_DIR}/batch.json`];
const KEPT_PROBES = [REPO_SETTINGS, ADDON_PROBE];

// A kept file a pattern still ignores, named with that pattern, flags the run.
const flagStillIgnored = (run, file, why) => {
  if (!ignored(run.root, file)) return;
  const res = gitIn(run.root, ['check-ignore', '-v', '--', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const offender = (res.stdout ?? '').split('\n')[0];
  flag(run, `gitignore: ${file} is STILL ignored by [${offender}]; remove or repair that pattern so ${why} can be committed`);
};

/**
 * The missing kit lines written: right after `!.workkit/settings.json` when it
 * follows `.workkit/*`, keeping the block one block, else appended as the
 * commented block; the kit's old comment line becomes the new one.
 * @param {string[]} missing the kit lines the file lacks
 */
const writeWorkflowLines = (missing) => {
  const rows = (readOrNull(GITIGNORE) ?? '').split('\n');
  const cr = rows.some((row) => row.endsWith('\r')) ? '\r' : '';
  const bare = rows.map((row) => row.replace(/\r$/, ''));
  const top = bare.indexOf(WORKFLOW_LINES[0]);
  const at = bare.indexOf(WORKFLOW_LINES[1]);
  const inBlock = top !== -1 && at > top;
  const kept = rows.map((row, i) => (bare[i] === OLD_COMMENT ? `# ${WORKFLOW_COMMENT}${cr}` : row));
  if (inBlock) kept.splice(at + 1, 0, ...missing.map((line) => `${line}${cr}`));
  if (kept.join('\n') !== rows.join('\n')) fs.writeFileSync(GITIGNORE, kept.join('\n'));
  if (!inBlock) appendGitignoreBlock(WORKFLOW_COMMENT, missing);
};

/**
 * `.workkit/` stays untracked but for the committed settings.json and the
 * add-ons, judged by outcome through git check-ignore (`workflow/README.md`
 * § How it is reached). A pattern that still ignores the opt-in file or an
 * add-on is named and flags the run.
 * @param {{root: string, needsAttention: boolean}} run
 */
const ensureWorkflowIgnored = (run) => {
  if (IGNORED_PROBES.every((file) => ignored(run.root, file)) && !KEPT_PROBES.some((file) => ignored(run.root, file))) {
    skip(`gitignore: ${WORKKIT_DIR}/ already ignored`);
    return;
  }

  // Only the lines that are missing, so a re-run never duplicates them.
  const present = gitignoreLines().map((line) => line.replace(/\r$/, ''));
  const missing = WORKFLOW_LINES.filter((line) => !present.includes(line));
  if (missing.length > 0) {
    writeWorkflowLines(missing);
    ok(`gitignore: added ${WORKKIT_DIR}/`);
  }

  flagStillIgnored(run, REPO_SETTINGS, 'the opt-in file');
  flagStillIgnored(run, ADDON_PROBE, "the repo's add-ons");
};

/**
 * Whether .gitignore already covers `entry`: exact, or a glob spelling that
 * plainly contains it; a miss costs a redundant line, never a wrong ignore. A
 * negation is not coverage.
 * @param {string} entry
 * @returns {boolean}
 */
const gitignoreCovers = (entry) => {
  if (!isFile(GITIGNORE)) return false;
  const spellings = new Set([
    entry, `${entry}/`, `${entry}*`, `/${entry}`, `/${entry}*`, `*${entry}`, `**/${entry}`, `**/${entry}*`,
  ]);
  return gitignoreLines().some((raw) => {
    const line = raw.replace(/\r$/, '').trim();
    if (line === '' || line.startsWith('#') || line.startsWith('!')) return false;
    return spellings.has(line);
  });
};

/**
 * The basics every repo ignores, appended when nothing covers them.
 * @returns {void}
 */
const ensureGitignoreBasics = () => {
  const missing = GITIGNORE_BASICS.filter((entry) => !gitignoreCovers(entry));
  if (missing.length === 0) {
    skip(`gitignore: ${GITIGNORE_BASICS.join(' ')} already ignored`);
    return;
  }
  appendGitignoreBlock('Editor and environment files, ignored everywhere', missing);
  ok(`gitignore: added ${missing.join(' ')}`);
};

/**
 * A local working file seeded from its template, never over one with content,
 * so an empty or truncated file gets its sections back. `file` places it when
 * it is not `.workkit/<name>`; a missing template flags the run, and the heal goes on.
 * @param {{kit: string, needsAttention: boolean}} run
 * @param {string} name the template's name in workflow/templates
 * @param {string} [file] its path from the repo root
 */
const ensureLocalFile = (run, name, file = `${WORKKIT_DIR}/${name}`) => {
  const label = name.replace(/\.md$/, '');
  if (fs.statSync(file, { throwIfNoEntry: false })?.size > 0) {
    skip(`${label}: ${file} already exists`);
    return;
  }
  const template = `${run.kit}/workflow/templates/${name}`;
  if (!isFile(template)) {
    flag(run, `${label}: template missing at ${nativePath(template)}; reinstall the workflow core`);
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.copyFileSync(template, file);
  ok(`${label}: created ${file}`);
};

module.exports = { ensureWorkflowIgnored, ensureGitignoreBasics, ensureLocalFile };
