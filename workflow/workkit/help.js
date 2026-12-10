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
  update [--auto]      re-run the machine-side installs: the engine address,
                       the workkit and gh symlinks, npm's script-shell, a
                       cloud session's git identity (as setup --cloud sets
                       it), and the schedule (only where one is already
                       installed). --auto is the quiet variant the standards
                       hook runs once a day
  doctor               report what is set up, what has drifted, and the command
                       that fixes anything out of reach
  publish              build the dashboard and publish it from the home repo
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
  enable [repo]        write the repo's committed opt-in, then heal it
  decline [repo]       record this developer's no for the repo, personally
  heal [repo]          re-run the standards heal on the repo now, the same
                       pass a session makes once a day, without the wait
  state [repo]         print the repo's participation: enabled, disabled,
                       declined, undecided, home or nogit
  note <text...>       append one bullet to the nearest capture file, or file it
                       as an issue on the home repo outside every project
  test [paths] [--filter=<text>] [--pool=<n>]
                       hand the paths and the flags to this repo's npm test, run
                       at its root, so the script shell records the run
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
                       only on the owner's word (issue ask)
  issue edit <owner/name> <N>... [--add-label <labels>] [--remove-label <labels>] [--body]
                       change the labels of issues on such a repo, or with
                       --body the body, read from stdin
  issue close <owner/name> <N> [--reason "not planned"|duplicate] [--duplicate-of <M>]
                       close an issue on such a repo with the closing comment
                       read from stdin; a close with no reason needs the issue's
                       Proof: line
  issue transfer <owner/name> <N> <owner/name>
                       move an issue between two such repos; into a repo other
                       than the session's own only on the owner's word (issue
                       ask)
  issue ask <owner/name> <what>
                       record an ask for the owner's permission to make a new
                       issue or pull request on such a repo, then ask him in
                       chat; one ask opens one, so his yes in his next message
                       opens one there for this ask
  ship items           list the open issues at qa then complete, each with
                       whether it carries its Proof: line
  ship commit          commit what is staged, the message read whole from
                       stdin; git's hooks judge it as any commit, then run
                       the repo's afterCommit hooks
  ship push            push the current branch to origin (its upstream set
                       when it has none), print the sha pushed, then run the
                       repo's afterPush hooks
  ship release <x.y.z> [--keep N,M]
                       the release: the bump, the [Unreleased] move and the
                       entry backfill, every check and then the repo's
                       beforeRelease hooks before any write
  ship watch <sha>     watch every CI run for a pushed sha and answer green or
                       red by exit code
  ship close <x.y.z|sha> <N>...
                       close each named issue still open with the shipped
                       comment, then take the work labels off them all
  ship cut <x.y.z>     wait for the GitHub release CI's release job makes (any
                       earlier unreleased ones first), then run the repo's
                       afterRelease hooks; a caller with no release job, or no
                       release within the wait, is one line and exit 1
  ship consumers       print, for the manager, the repo's version, its
                       CHANGELOG entries and the opted-in repos on this
                       machine's roster, each a consumer to bring in line;
                       changes nothing, always exit 0
  ship plan            print which packages publish to npm, in which order,
                       and which are skipped and why; publishes nothing
  ship publish         publish that plan in order, asking npm first, stopping
                       at the first failure; the repo's beforePublish hooks
                       run before it publishes, its afterPublish hooks after
  ship deploy          run the repo's beforeDeploy hooks, the deploy script
                       (else the release script), then its afterDeploy hooks;
                       never asks
  ship end [<x.y.z>]   run the repo's afterShip hooks once every step of the
                       ship ran, with the version it shipped (none on a ship
                       with no bump)
  review covers        whether the full-panel review marker covers the
                       working diff: exit 0 covered, 1 stale
  review mark [full]   record that the review ran on this repo; full records
                       the full panel too
  triage mark          record that a triage drain is under way, so the capture
                       guard lets it read the capture file
  batch show           print the batch plan, each batch's status and
                       description, each issue's stage on GitHub, and its
                       [Batch N/M • <name> • <status>] line, after bringing it
                       up to date
  batch add <issue>... [--batch <n>] [--name <words>] [--description <words>]
                       put open issues in a new last batch, named in 3 to 5
                       words and described in 5 to 10, or in batch n not
                       complete, moving there one the plan holds; an issue is
                       <n> here or owner/name#<n> elsewhere
  batch edit <n> [--name <words>] [--description <words>]
                       rename batch n, its name 3 to 5 words, its description
                       5 to 10
  batch remove <issue>...
                       take issues out of the plan
  batch move <n> <place>
                       move batch n to a place: a number or last
  batch go <n>...      on the owner's go, set each named waiting batch to
                       building; one holding an issue not yet specced is
                       refused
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

/**
 * The map on <stream>: whole, or the entries of one command, those whose
 * first word, or first two words, are <command>.
 * @param {{write: (text: string) => *}} [stream] process.stdout by default
 * @param {string} [command] '' the whole map, else `setup`, `ship`, `ship close`, ...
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
    return words.every((word, i) => lead[i] === word);
  });
  if (entries.length === 0) throw new Error(`workkit: the map has no entry for ${command}`);
  stream.write(`${entries.join('\n')}\n`);
};

module.exports = { HELP, usage };
