/**
 * workflow/workkit/allow.js: the allow and ask rules the kit keeps in the
 * global Claude settings, built from the command list alone (no git, gh or npm
 * rule), the rules it keeps no more taken out, and the setup and doctor steps
 * that keep them so.
 * Usage: const { keepAllowRules, reportAllowRules } = require('./allow');
 */

const fs = require('fs');
const {
  ok, skip, warn, quiet,
} = require('../lib/voice');
const { nativePath } = require('../lib/platform');
const { editJson } = require('../lib/write');
const { isDir } = require('../lib/lock');
const { isCloud } = require('../lib/cloud');
const { commandsWith } = require('../../hooks/mods/commands.js');
const { isPlain } = require('../../hooks/mods/settings.js');
const { andList } = require('../../hooks/mods/text.js');

const ruleOf = (command) => `Bash(workkit ${command}:*)`;

// Kept at permissions.allow: one rule per `allow` entry another one's rule does
// not already cover (`ship` covers `ship items` and `ship plan`), and no other.
const ALLOWED = commandsWith('allow');
const ALLOW_RULES = ALLOWED.filter((command) => !ALLOWED.some((other) => command.startsWith(`${other} `))).map(ruleOf);

// Kept at permissions.ask, one rule per `ask` entry: an ask rule beats an
// allow rule, in auto mode too, so Claude Code asks at every such call.
const ASK_RULES = commandsWith('ask').map(ruleOf);

// The ask rules the kit keeps no more, taken out of permissions.ask wherever a
// run finds them: the deploy's, since the owner's recorded deploy grant is the
// one gate (safety:ship-guard) and `Bash(workkit ship:*)` covers the deploy.
const RETIRED_ASKS = [ruleOf('ship deploy')];

const settingsOf = (kit) => `${kit.claudeHome}/settings.json`;

/** jq's `x // []`: null, false and nothing read as an empty list. */
const orEmpty = (value) => (value === null || value === false || value === undefined ? [] : value);

/**
 * The list at permissions.<key> of the settings file, as jq's slurped read
 * takes it: exactly one JSON value, an object or null, whose permissions is an
 * object or null, holding a list or nothing at <key>; null for any other file.
 */
const listAt = (kit, key) => {
  let value;
  try {
    value = JSON.parse(fs.readFileSync(settingsOf(kit), 'utf8'));
  } catch {
    return null;
  }
  if (value === null) return [];
  if (!isPlain(value)) return null;
  const permissions = value.permissions ?? null;
  if (permissions === null) return [];
  if (!isPlain(permissions)) return null;
  const have = orEmpty(permissions[key]);
  return Array.isArray(have) ? have : null;
};

/** The rules permissions.<key> lacks, in the list's order; all of them with no settings file; null when unreadable. */
const allowMissing = (kit, key, rules) => {
  if (rules.length === 0) return [];
  if (!fs.existsSync(settingsOf(kit))) return [...rules];
  const have = listAt(kit, key);
  return have === null ? null : rules.filter((rule) => !have.includes(rule));
};

/** The retired ask rules permissions.ask holds, in its order; none with no settings file; null when unreadable. */
const retiredHeld = (kit) => {
  if (!fs.existsSync(settingsOf(kit))) return [];
  const have = listAt(kit, 'ask');
  return have === null ? null : have.filter((rule) => RETIRED_ASKS.includes(rule));
};

/**
 * The allow rules missing, the ask rules missing and the retired ask rules
 * held, or `{ bad }`, the key that holds no list.
 * @returns {{missing: string[], asks: string[], retired: string[]}|{bad: string}}
 */
const allowLists = (kit) => {
  const missing = allowMissing(kit, 'allow', ALLOW_RULES);
  if (missing === null) return { bad: 'allow' };
  const asks = allowMissing(kit, 'ask', ASK_RULES);
  const retired = retiredHeld(kit);
  if (asks === null || retired === null) return { bad: 'ask' };
  return { missing, asks, retired };
};

/** The command that puts the rules back: the cloud's setup is `--cloud`. */
const allowFix = (kit) => (isCloud(kit.env) ? 'workkit setup --cloud' : 'workkit setup');

/**
 * The settings value with the rules added and the retired ones taken out: an
 * allow list with nothing to add is assigned to itself, so its key stays in
 * place; an ask list only when it gains or loses a rule.
 * @throws {Error} a value the edit cannot index
 */
const withRules = (value, { missing, asks, retired }) => {
  if (value !== null && !isPlain(value)) throw new Error('allow: the settings are not an object');
  const top = value ?? {};
  const old = top.permissions ?? null;
  if (old !== null && !isPlain(old)) throw new Error('allow: permissions is not an object');
  const allow = orEmpty(old?.allow);
  if (!Array.isArray(allow)) throw new Error('allow: permissions.allow is not a list');
  const permissions = { ...old, allow: [...allow, ...missing] };
  if (asks.length > 0 || retired.length > 0) {
    const ask = orEmpty(permissions.ask);
    if (!Array.isArray(ask)) throw new Error('allow: permissions.ask is not a list');
    permissions.ask = [...ask.filter((rule) => !retired.includes(rule)), ...asks];
  }
  return { ...top, permissions };
};

/**
 * setup's step, inside machineLinks: the missing rules appended to
 * permissions.allow and permissions.ask, and the retired ask rules taken out,
 * in one write, every other key kept in its order, a file already right never
 * written. The quiet path makes no ~/.claude; a human's run may.
 * @param {object} kit
 * @returns {number} 0
 */
const keepAllowRules = (kit) => {
  const settings = settingsOf(kit);
  if (quiet() && !isDir(kit.claudeHome)) return 0;
  const lists = allowLists(kit);
  // Quiet under --auto: the daily run would repeat it every morning; a human's run and doctor still say it.
  if ('bad' in lists) {
    if (!quiet()) warn(`allow: ${nativePath(settings)} is not JSON with a list at permissions.${lists.bad}, so it was left as it is; fix it, then re-run \`${allowFix(kit)}\``);
    return 0;
  }
  const { missing, asks, retired } = lists;
  if (missing.length === 0 && asks.length === 0 && retired.length === 0) {
    skip(`allow: ${nativePath(settings)} holds the kit's allow rules`);
    return 0;
  }
  try {
    fs.mkdirSync(kit.claudeHome, { recursive: true });
  } catch { /* the write that follows warns */ }
  if (!editJson(settings, (value) => withRules(value, lists), { create: true })) return 0;
  if (missing.length > 0) ok(`allow: added ${andList(missing)} to ${nativePath(settings)}`);
  if (asks.length > 0) ok(`allow: added ${andList(asks)} to permissions.ask in ${nativePath(settings)}`);
  if (retired.length > 0) ok(`allow: took ${andList(retired)}, which the kit keeps no more, out of permissions.ask in ${nativePath(settings)}`);
  return 0;
};

/**
 * doctor's lines: one warning per missing allow or ask rule, each an item
 * needing attention; nothing when the lists are right.
 * @param {object} kit
 * @returns {number} the count of rules warned, 1 for a file that holds no lists
 */
const reportAllowRules = (kit) => {
  const settings = settingsOf(kit);
  const fix = allowFix(kit);
  const lists = allowLists(kit);
  if ('bad' in lists) {
    warn(`allow: ${nativePath(settings)} is not JSON with a list at permissions.${lists.bad}, so the kit's allow rules cannot be read; fix it, then run \`${fix}\``);
    return 1;
  }
  for (const rule of lists.missing) warn(`allow: ${rule} is missing from ${nativePath(settings)}; run \`${fix}\``);
  for (const rule of lists.asks) warn(`allow: ${rule} is missing from permissions.ask in ${nativePath(settings)}; run \`${fix}\``);
  return lists.missing.length + lists.asks.length;
};

module.exports = {
  keepAllowRules, reportAllowRules,
};
