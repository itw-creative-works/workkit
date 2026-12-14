#!/usr/bin/env node
// workflow/issue/ask.js: the agent's ask for the owner's permission to make a new issue or pull request on any GitHub repo,
// in reach or not (`anyRepo` in lib.js), recorded as an `ask <owner/name> <what>` line in the session's repos pass,
// where it waits until the owner answers it, his yes opening one creation (docs/hooks.md § safety:owner-pass); no `gh` call.
// Every line of its own is `issue-ask:` on stderr. Run from inside the caller's repo, then ask in chat:
//   workkit issue ask <owner/name> <what you want to do there>

const { issueVerb } = require('./lib');
const { ioIn } = require('../lib/io');
const { shellEnvOf, sessionPassPath, editPass } = require('../../hooks/mods/markers.js');
const { askText } = require('../../hooks/mods/owner-pass.js');

/**
 * The ask written into the session's repos pass through its locked edit (editPass), the
 * pass made when there is none: 0, or 1 with its line when the call carries no session id
 * or the pass cannot be written.
 * @param {string} slug the repo, owner/name
 * @param {string} what what the agent wants to do there
 * @param {function} say the verb's line writer
 * @returns {Promise<number>}
 */
const recordAsk = async (slug, what, say) => {
  const env = shellEnvOf(process.env, process.platform);
  if (!sessionPassPath('repos', env)) {
    say(`no session id (CLAUDE_CODE_SESSION_ID) to record the ask under, so no ask was recorded; a new issue or pull request on ${slug} stays refused`);
    return 1;
  }
  const facts = { env, editMarker: ioIn(process.env).editMarker };
  const { failed } = await editPass('repos', facts, (held) => askText(held, slug, what), { create: true });
  if (failed !== null) {
    say(`${failed}, so no ask was recorded`);
    return 1;
  }
  return 0;
};

const main = issueVerb({
  verb: 'ask',
  usage: 'usage: workkit issue ask <owner/name> <what you want to do there>',
  undone: 'no ask was recorded',
  flags: {},
  plan: ({ slug, words }) => {
    const what = words.join(' ').trim();
    return what === '' ? null : {
      reads: null,
      piped: false,
      anyRepo: true,
      act: (say) => recordAsk(slug, what, say),
      done: `asked to make a new issue or pull request on ${slug}: ${what}. Now ask the owner in chat; one ask opens one new issue or pull request, and this one waits until he answers it`,
    };
  },
});

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
