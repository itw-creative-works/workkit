/**
 * hooks/mods/commit-attribution.js: safety:commit-attribution, the Claude
 * credit a repo turns off with `commit.attribution` false: a Claude author or
 * committer identity, judged first, then a Claude attribution line, judged in
 * git's commit-msg hook (workflow/githooks/judge.js, docs/hooks.md
 * § safety:commit-attribution). `claudeIdentity` is the kit's one rule of what
 * a Claude identity is.
 */

import { andList } from './text.js';

// A name whose first word is Claude, in any letter case; an address at anthropic.com.
const CLAUDE_NAME = /^\s*claude\b/i;
const CLAUDE_EMAIL = /@(?:[^@\s]+\.)?anthropic\.com\s*$/i;
// A co-author trailer, its name and its address in angle brackets; with no brackets the value is both.
const CO_AUTHOR = /^[ \t]*co-authored-by:[ \t]*(.*?)[ \t]*(?:<([^>]*)>)?[ \t]*$/i;
const FOOTER = /generated with \[?claude code\]?/i;
// `git var`'s ident: `Name <email> <epoch> <zone>`.
const IDENT = /^(.*?) <([^>]*)> \d+ [+-]\d{4}$/;

/**
 * Whether an identity is Claude's: a name whose first word is Claude
 * (`Claude`, `claude[bot]`, `Claude Code`, never `Jean-Claude Van`), or an
 * address at anthropic.com.
 * @param {{name: string, email: string}} identity
 * @returns {boolean}
 */
export function claudeIdentity({ name, email }) {
  return CLAUDE_NAME.test(name) || CLAUDE_EMAIL.test(email);
}

// Whether a message line credits Claude: a Claude co-author trailer or the Claude Code footer.
const attributionLine = (text) => {
  const co = CO_AUTHOR.exec(text);
  return (co !== null && claudeIdentity({ name: co[1], email: co[2] ?? co[1] })) || FOOTER.test(text);
};

/**
 * The identity in a `git var GIT_AUTHOR_IDENT` or `GIT_COMMITTER_IDENT`
 * answer, or null for text of any other shape.
 * @param {string} text git's stdout
 * @returns {{name: string, email: string}|null}
 */
export function identOf(text) {
  const ident = IDENT.exec(text.trim());
  return ident === null ? null : { name: ident[1], email: ident[2] };
}

/**
 * An identity as git spells it in a line: `Name <email>`.
 * @param {{name: string, email: string}} identity
 * @returns {string}
 */
export function spellIdentity({ name, email }) {
  return `${name} <${email}>`;
}

/**
 * The identities the commit git is making will carry, read at the repo root
 * through `git var`, so the author git exports to its hooks (`--author`, an
 * amend's kept author) and the `GIT_*` variables read as committed. A read
 * that fails throws: the check never passes a commit it could not read.
 * @param {{run: Function}} g the facts (bashFacts), `run` the program runner
 * @param {string} root the repo root
 * @returns {Promise<{author: {name: string, email: string}, committer: {name: string, email: string}}>}
 */
export async function commitIdentities(g, root) {
  const read = async (key) => {
    const res = await g.run(['git', 'var', key], { cwd: root });
    const ident = res.exitCode === 0 ? identOf(res.stdout) : null;
    if (ident === null) throw new Error(`git var ${key} could not be read: ${(res.stderr || res.stdout).trim() || `exit ${res.exitCode}`}`);
    return ident;
  };
  return { author: await read('GIT_AUTHOR_IDENT'), committer: await read('GIT_COMMITTER_IDENT') };
}

const PREFIX = 'commit-attribution: BLOCKED this commit:';
const OFF = 'and this repo turns attribution off (commit.attribution is false)';

// The deny for the Claude identities found, author first, each named once.
const identityDeny = (found) => {
  const roles = andList(found.map(([role]) => role));
  const named = [...new Set(found.map(([, who]) => spellIdentity(who)))].join(', ');
  return `${PREFIX} its ${roles} identity is Claude (${named}), ${OFF}.\nSet git's user.name and user.email to the person the commit belongs to and commit again; an amend keeps its author, so amend with git commit --amend --reset-author.`;
};

/**
 * commit-attribution's verdict on a commit: a Claude author or committer
 * identity first, then the first message line carrying a Claude co-author
 * trailer or the Claude Code footer, as a deny, or null. The caller asks only
 * while the setting is off (attributionOff).
 * @param {{message: string, author: {name: string, email: string}, committer: {name: string, email: string}}} commit
 *   the text git commits, and the identities commitIdentities read
 * @returns {{deny: string}|null}
 */
export function commitAttributionVerdict({ message, author, committer }) {
  const found = [['author', author], ['committer', committer]].filter(([, who]) => claudeIdentity(who));
  if (found.length > 0) return { deny: identityDeny(found) };
  const line = message.split('\n').find(attributionLine);
  if (line === undefined) return null;
  return { deny: `${PREFIX} the message carries a Claude attribution line, ${OFF}: ${line.trim()}\nRemove the line from the message and commit again.` };
}
