/**
 * workflow/awake/chats.js: a Claude Code chat by its process id, from the file Claude Code keeps for each running one:
 * its name, read when the keep-awake list is printed, so a chat renamed since it asked shows its new name, and the
 * process a chat's ask belongs to.
 * Usage: const { chatName, chatOwner } = require('./chats');   (workflow/awake/awake.js and others.js)
 */

const { readJsonOrNull, present } = require('../lib/read');
const { claudeHome } = require('../lib/platform');
const { parentsOf } = require('../lib/tree');

/** The file Claude Code keeps for the chat that runs as <pid>. */
const sessionFile = (pid) => `${claudeHome()}/sessions/${pid}.json`;

/**
 * The name of the chat a process is, from the file Claude Code keeps for each running one.
 * @param {number} pid
 * @returns {string|null} null for a process that is no chat, a chat with no name, or a file that does not read
 */
const chatName = (pid) => {
  try {
    const name = readJsonOrNull(sessionFile(pid))?.name;
    return typeof name === 'string' && name !== '' ? name : null;
  } catch {
    // A claude home Windows cannot read (nativePath): the list still prints, without the names.
    return null;
  }
};

/**
 * The process a chat's ask belongs to: the one that started the asking program, or, where that is no chat, the nearest
 * one above it that is. The `node` on PATH may be a program that starts the real one and waits, as Volta's is.
 * @param {number} pid the process that started the asking program
 * @returns {number} <pid> where nothing above it is a chat either, or where that could not be read
 */
const chatOwner = (pid) => {
  try {
    const isChat = (each) => present(sessionFile(each));
    return isChat(pid) ? pid : parentsOf(pid).find(isChat) ?? pid;
  } catch {
    // No claude home or process table that reads: the hold still stands for as long as <pid> runs.
    return pid;
  }
};

module.exports = { chatName, chatOwner };
