/**
 * workflow/workkit/help.js: the command's map, printed by `help`, `-h`,
 * `--help` and no word on stdout, and after an unknown word on stderr; one
 * command's entries alone after `-h` or `--help` follows that command.
 * Usage: const { HELP, usage } = require('./help');
 */

const HELP = `workkit: an agent orchestration and issue pipeline workflow system, one command.

usage: workkit <command> [args]

  help                 this map; -h or --help after a command prints its
                       entries alone, and runs nothing
  setup                from zero on this machine: the plugin, gh, the 9am
                       schedule, the home repo and whether it publishes its
                       dashboard, the cloud brief's secrets, the bot identity's
                       sign-in, the tower pointer, this repo's opt-in and the
                       App's install page for it, the workkit and gh
                       symlinks, and npm's script-shell. Safe to re-run
  setup --token        that wizard's Claude-token step alone, forced: mint a
                       new CLAUDE_CODE_OAUTH_TOKEN and push it to the home
                       repo, however young the one there is
  setup --login        that wizard's sign-in step alone, forced: sign in to
                       GitHub (the device flow) so the agent's issue
                       bookkeeping posts as workkit-agent[bot], replacing any
                       sign-in already here, with or without a terminal
  setup --bot          that wizard's App install step alone, forced: offer
                       workkit-agent[bot]'s install page, pre-selected on this
                       repo's owner, and wait until the install lands; sign
                       in first with setup --login
  setup --home         that wizard's home repo step alone, forced: create the
                       private <login>/workkit and make ~/.workkit/tower its
                       clone, asking nothing, with or without a terminal
  setup --cloud        that wizard for a cloud session: the gh login check,
                       git's identity set to the gh login's account when it
                       is Claude or unset, the workkit and gh symlinks and
                       npm's script-shell; every other step is a
                       not-applicable line, asking nothing
  setup --cloud-tests  set up the cloud that long test runs go to, once: it
                       opens the page, says what to do there one step at a
                       time, tries it, and keeps what starts it in
                       ~/.workkit/cloud. At a terminal alone
  update [--auto]      re-run the machine-side installs: the engine address,
                       the workkit and gh symlinks, npm's script-shell, a
                       cloud session's git identity (as setup --cloud sets
                       it), and the schedule (only where one is already
                       installed). --auto is the quiet variant the standards
                       hook runs once a day
  doctor               report what is set up, what has drifted, and the command
                       that fixes anything out of reach
  publish [--quiet]    build the dashboard and publish it from the home repo
                       (the daily job does this after the morning brief)
  brief [--local]      ask for today's brief now: the same cloud run the 9am
                       schedule dispatches. --local runs the local morning
                       instead, composed and sent from this machine, the
                       brief never posted to the home repo
  log [-n N] [--follow]
                       the hooks log: one line per hook fire, its last 40
                       lines, or N; --follow keeps printing new ones
  tower [--verbose]    run the tower here: the JSON API and the dashboard
                       together, until one interrupt ends both
  enable [repo]        write the repo's committed opt-in, then heal it; in a
                       declined plain folder, only take its no back
  decline [repo]       write the repo's committed no, so it is never asked again
  heal [repo]          re-run the standards heal on the repo now, the same
                       pass a session makes once a day, without the wait
  state [repo]         print the repo's participation: enabled, disabled (a
                       declined plain folder too), undecided, home, unreadable
                       or nogit
  repos                print the opted-in repos on this machine's roster, one
                       absolute path per line; changes nothing
  note <text...>       append one bullet to the nearest capture file, or file it
                       as an issue on the home repo outside every project
  test [paths] [--filter=<text>] [--pool=<n>] [--cloud|--local]
                       hand the paths and the flags to this repo's npm test, run
                       at its root, so the script shell records the run. --cloud
                       sends it to cloud sessions and --local keeps it here,
                       whatever tests.cloud says
  tools                print each command this repo's suites name through
                       needs(), one per line, sorted, for a setup to install
  prove                run the root suite on exactly the staged tree, in a copy
                       outside the repo, and record it on green, so a commit
                       of it passes the gate while other work stays unstaged
  supervise -- <command> [args...]
                       run the command detached under the supervisor, as the
                       root suite runs, its output tailed here and in the run
                       log; exit its code, 124 frozen and ended, 125 a look
  watch [--end] [suite|run|<pid>]
                       follow the live run again: the suite's, else the
                       supervised one, else the one live narrowed run, or the
                       one named (a narrowed run by its pid); --end ends the
                       named run, or the one live run
  awake                list what keeps this computer awake: each program that
                       asked workkit, since when and how it ends, and on a Mac
                       what macOS and other apps hold beside them
  awake hold --pid <pid> --what <words> [--screen]
                       keep this computer awake until the process <pid> ends:
                       $$ in a shell script, or $(cat /proc/$$/winpid) in one
                       Git Bash runs on Windows. The list names it by <words>;
                       --screen keeps the screen on too
  awake release --pid <pid>
                       let go what was held for the process <pid>, before it
                       ends
  public intake        take each new issue on the paired public repo into this
                       repo's inbox, linked, with the intake comment on it
  public mirror <N>... | --all
                       copy each linked issue's status label onto its public
                       issue, posting nothing
  public close <version> <N>...
                       close each linked public issue with the version and its
                       CHANGELOG entry
  issue comment <owner/name> <N>
                       comment on an issue of an opted-in repo on this machine's
                       roster, this repo or the home repo, the body read whole
                       from stdin
  issue create <owner/name> --title <title> [--label <labels>]
                       file an issue on such a repo, the body read from stdin,
                       and print its URL; a repo other than the session's own
                       only on the owner's word; its gate refuses a chat
                       holding no work folder before gh runs
  issue edit <owner/name> <N>... [--add-label <labels>] [--remove-label <labels>] [--title <title>] [--body --read-at <time>]
                       change the labels of issues on such a repo, or the
                       title and the body of one, the body read from stdin and
                       --read-at the updatedAt it had when it was read. A title
                       that does not fit is refused; a body is when the issue
                       changed since, when it is not in the issue format, or
                       when it drops a fact of an old one that was not
  issue close <owner/name> <N> [--reason "not planned"|duplicate] [--duplicate-of <M>]
                       close an issue on such a repo with the closing comment
                       read from stdin; a close with no reason needs the issue's
                       Proof: line
  issue transfer <owner/name> <N> <owner/name>
                       move an issue between two such repos; into a repo other
                       than the session's own only on the owner's word
  issue check <owner/name> [<N>...]
                       list the open issues on such a repo, or those named,
                       that are not in the issue format, each with what it
                       misses; changes nothing, exit 1 when it lists any or
                       could not read one
  ship [commit|push|merge|release|publish|deploy] [--version <x.y.z>] [--keep N,M] [--close N,M] [--add <path>]... [--no-release] [--branch <name>]
                       ship the work through the stage named, the repo's
                       last when none (deploy where it has a deploy script,
                       else publish), each stage running every one before
                       it; the commit message read whole from stdin. Each
                       stage fires its own hooks where its work happens
  ship items           list the open issues at qa then complete, each with
                       whether it carries its Proof: line
  ship plan            print which packages publish to npm, in which order,
                       and which are skipped and why; publishes nothing
  review covers        the review the working diff still needs: none for docs
                       only, light when the full-panel review marker covers
                       it, both exit 0; full when stale, exit 1
  review mark [full]   record that the review ran on this repo; full records
                       the full panel too
  triage mark          record that a triage drain is under way, so the capture
                       guard lets it read the capture file
  batch show           print the batch plan, each batch's status and
                       description, each issue's stage on GitHub, and its
                       **[<work> • Batch N/M • <name> • \`<status>\`]** line,
                       after bringing it up to date; every batch number below
                       is one this session's last show printed, or one batch
                       add numbered after those. Every batch verb acts on the
                       plan of the work folder the chat holds; outside a chat,
                       --work <work> names one, else the repo's only one
  batch add <issue>... [--batch <n> | --new] [--name <words>] [--description <words>]
                       put open issues in batch n not complete, moving there
                       one the plan holds, or with --new in a new last batch,
                       named in 3 to 5 words and described in 5 to 10; with
                       neither, it lists the open batches, each with the call
                       that joins it, and adds nothing, or makes the new batch
                       when none is open; an issue is <n> here or
                       owner/name#<n> elsewhere
  batch edit <n> [--name <words>] [--description <words>]
                       rename batch n, its name 3 to 5 words, its description
                       5 to 10
  batch remove <issue>...
                       take issues out of the plan
  batch move <n> <place>
                       put batch n beside the batch at <place>, both numbers
                       of the last show and of one status; last is the plan's
                       end; a changed order needs a new show before the next
                       number
  batch go <n>...      on the owner's go, set each named waiting batch to
                       building, ahead of the waiting ones; one holding an
                       issue not yet specced, or one added since the last show,
                       is refused
  work show            print the repo's work folders, each with who holds it
                       and the first line of its ## Active
  work new <work>      make the work folder .workkit/state/<work>/, its
                       session.md seeded, held by this chat; <work> is one to
                       three lowercase words joined by -
  work take <work>     hold the work folder <work> in this chat: a released
                       one on the manager's own match, one another chat holds
                       (moved here) on the owner's naming alone
  proof red [--live] [--head] <path>... -- <command>...
                       run the command against the paths as the claim found
                       them, or as HEAD has them with --head, so the tests must
                       fail: exit 0 red, 1 green
  changelog lint <file> [--added-only [--base=<ref>]] [--staged] [--unreleased-only]
                       check the CHANGELOG entries against the entry format

The engine it drives lives beside this script; the spec both implement is
docs/project-state.md in the kit.
`;

/**
 * The map's entries, each whole: a line at two spaces' indent and the lines
 * indented under it.
 * @param {string} text
 * @returns {string[]} each entry's lines joined, in the map's order
 */
const entriesOf = (text) => {
  const entries = [];
  let current = null;
  for (const line of text.split('\n')) {
    if (/^ {2}\S/.test(line)) {
      current = [line];
      entries.push(current);
    } else if (current !== null && /^ {3,}\S/.test(line)) {
      current.push(line);
    } else {
      current = null;
    }
  }
  return entries.map((lines) => lines.join('\n'));
};

const ENTRIES = entriesOf(HELP);

/** Whether an entry's lead word is <word>, or a `[a|b|c]` choice holding it (the ship's stages). */
const leadHas = (lead, word) => lead === word || (/^\[[^\]]*\]$/.test(lead) && lead.slice(1, -1).split('|').includes(word));

/**
 * The map on <stream>: whole, or the entries of one command, those whose
 * first word, or first two words, are <command>.
 * @param {{write: (text: string) => *}} [stream] process.stdout by default
 * @param {string} [command] '' the whole map, else `setup`, `ship`, `ship push`, `ship plan`, ...
 * @throws {Error} a command with no entry: the map lacks one the command list holds
 */
const usage = (stream = process.stdout, command = '') => {
  if (command === '') {
    stream.write(HELP);
    return;
  }
  const words = command.split(' ');
  const entries = ENTRIES.filter((entry) => {
    const lead = entry.trim().split(/\s+/);
    return words.every((word, i) => leadHas(lead[i], word));
  });
  if (entries.length === 0) throw new Error(`workkit: the map has no entry for ${command}`);
  stream.write(`${entries.join('\n')}\n`);
};

module.exports = { HELP, usage };
