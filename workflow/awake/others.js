/**
 * workflow/awake/others.js: what keeps a Mac awake beside the kit's own list: the assertions `pmset -g assertions`
 * prints, read into holders, and the line each gets.
 * Usage: const { otherHolders, otherLines } = require('./others');   (workflow/awake/awake.js prints them)
 */

const path = require('path');
const { treeOf } = require('../lib/tree');
const { chatName } = require('./chats');

// The assertions that keep a computer from sleeping, and those that keep its screen on. Any other kind is no reason for
// it to stay awake.
const SLEEP_KINDS = ['PreventUserIdleSystemSleep', 'PreventSystemSleep', 'DenySystemSleep', 'NoIdleSleepAssertion'];
const SCREEN_KINDS = ['PreventUserIdleDisplaySleep', 'NoDisplaySleepAssertion'];

// One assertion: its process id and program, how long it has stood, its kind, and its own words.
const ASSERTION = /^\s*pid (\d+)\((.*)\): \[0x[0-9a-f]+\] ([\d:]+) (\w+) named: "(.*)"\s*$/;

// The process an assertion was created for, on a line of its own below it.
const CREATED_FOR = /^\s+Created for PID: (\d+)/;

// The words of macOS's own holders a person would not know them by.
const KNOWN = {
  InternetSharingPreferencePlugin: 'macOS Internet Sharing',
  'Powerd - Prevent sleep while display is on': 'The screen is on',
};

/**
 * The holders in what `pmset -g assertions` prints, one per process and words, in its order.
 * @param {string} text
 * @returns {Array<{pid: number, program: string, says: string, since: string, screen: boolean, forPid: number|null}>}
 *   `since` how long it has held, `hh:mm:ss` as printed; `screen` whether it keeps the screen on; `forPid` the process
 *   it was created for
 */
const otherHolders = (text) => {
  const holders = new Map();
  // The holder a line below its assertion speaks of, null under a kind that is no reason.
  let current = null;
  for (const line of text.split('\n')) {
    const found = ASSERTION.exec(line);
    if (found !== null) {
      const [, pid, program, since, kind, says] = found;
      const isScreen = SCREEN_KINDS.includes(kind);
      const key = `${pid} ${says}`;
      current = isScreen || SLEEP_KINDS.includes(kind) ? holders.get(key) ?? {
        pid: Number(pid), program, says, since, screen: false, forPid: null,
      } : null;
      if (current === null) continue;
      current.screen ||= isScreen;
      holders.set(key, current);
      continue;
    }
    const created = CREATED_FOR.exec(line);
    if (current !== null && created !== null) current.forPid ??= Number(created[1]);
  }
  return [...holders.values()];
};

/** Every process that runs, by its id, all of them being under the first one; none where the table does not read. */
const programsNow = () => {
  try {
    return new Map(treeOf(1).map((row) => [row.pid, row]));
  } catch {
    // The list still prints, a caffeinate in its own words.
    return new Map();
  }
};

/** A program's name from its command line: its app's, whose path may hold spaces, else its first word's last part. */
const programName = (command) => {
  const [start] = command.split(' /');
  return /([^/]+)\.app\//.exec(start)?.[1] ?? path.basename(start.split(' ')[0]).replace(/^-/, '');
};

/** Who a holder is, in words: for a `caffeinate` the chat or the program it serves, for macOS's own what a person knows it by, else its own words. */
const whoOf = ({ program, says, forPid }, parent, nameOf) => {
  if (program === 'caffeinate') {
    // The process it was created for, else the one that started it; the first process of all starts what has no parent left.
    const served = [forPid, parent].filter((pid) => pid > 1);
    const chat = served.map((pid) => chatName(pid)).find((name) => name !== null);
    if (chat !== undefined) return `Claude Code itself, in the chat "${chat}": ${program}`;
    const pid = served.find((each) => nameOf(each) !== undefined);
    if (pid !== undefined) return `${nameOf(pid)} (process ${pid}), with a ${program} of its own`;
  }
  return `${Object.hasOwn(KNOWN, says) ? KNOWN[says] : says}: ${program}`;
};

/**
 * A line for each holder but the manager's own keep-awake program.
 * @param {string} text what `pmset -g assertions` printed
 * @param {number|null} manager the manager's process id, null for none
 * @returns {string[]} none where nothing else holds
 */
const otherLines = (text, manager) => {
  const programs = programsNow();
  const nameOf = (pid) => (programs.has(pid) ? programName(programs.get(pid).command) : undefined);
  const parentOf = ({ pid }) => programs.get(pid)?.ppid;
  return otherHolders(text)
    .filter((holder) => manager === null || (holder.forPid !== manager && parentOf(holder) !== manager))
    .map((holder) => `  ${whoOf(holder, parentOf(holder), nameOf)}, for ${holder.since}${holder.screen ? ', screen on' : ''}`);
};

module.exports = { otherHolders, otherLines };
