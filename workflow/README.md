# workflow: the issue-workflow core

- The agent-agnostic core of the issue workflow.
- It calls the `claude` CLI in one place only: the command's machine steps in `workkit/`.
  - Those are the plugin's install and list, and `claude setup-token` for the cloud brief's secret.
  - The test runner and its library, whose `modCase` runs `claude plugin test`, are the `workkit-core` package (`../packages/core/`).
- Past that it knows nothing about Claude Code. That is why it lives at the plugin's top level instead of under `hooks/`.
  - The hooks call it, and `~/.claude/workkit` is its stable address for anything else that does.

| File | What it is |
|---|---|
| `labels.json` | Machine SSOT for the label vocabulary: every label is `group:value`, with its description and color |
| `standards.js` | Brings a repo to the standard, idempotently: the heal's modes and its flow, CJS; the session-start hook, the home heal, the command and a by-hand call start it by path with `node`, and it checks the floor first |
| `standards/` | The heal's steps `standards.js` requires, one CJS file per concern |
| `templates/issue-forms/` | The markdown GitHub issue templates (bug · enhancement · idea · dump) installed into a repo's `.github/ISSUE_TEMPLATE/`. Each pre-fills the issue anatomy (`## Description` then `## Spec`) and auto-applies `status:inbox` + its `type:` label |
| `templates/github-workflows/` | Two workflows, installed into two different places |
| `templates/capture.md` · `templates/session.md` | The two gitignored working files: the capture file the heal seeds at the root of a participating repo's `.workkit/`, never over one with content, and the session file `workkit work new` seeds in each new work folder, `.workkit/state/<work>/` |
| `workkit.js` | The one command: the front door to everything below, a Node program (`#!/usr/bin/env node`) that `~/.local/bin/workkit` links to |
| `workkit.cmd` | The template of the command's Windows file, one line, `@node "{{ENGINE}}\workkit.js" %*`, which `workkit setup` and `update` write to `~/.local/bin/workkit.cmd` |
| `workkit/` | The pieces `workkit.js` requires, one CJS file per concern, and `mint-pty.exp`, the token mint's Expect script |
| `lib/` | The engine's shared libraries: Node files, one concern each |
| `lib/floor.js` | The kit's Node floor, read off the root `package.json`'s `engines.node`, and the line a Node below it gets, which every program the machine starts checks first, in syntax an older Node still reads |
| `lib/run.js` | The one Node home for starting a program |
| `lib/tree-hash.js` | The one home of the tree ids the records hold: the working tree's, a package's own and the real index's, and the index's scratch copy and its tree `prove.js` takes, CJS, requiring `lib/run.js` and, for a package, `lib/workspaces.js` |
| `lib/tree-copy.js` | The Node home of a tree copy: the copy less `.git`, every package's `node_modules` and the kit's own paths, the fill that links each package's `node_modules`, and the worktree a copy is made in, checked out and filled with the live repo's gitignored files, and removed with its run folder, its links unlinked first, CJS |
| `lib/remove-copy.js` | The one recursive removal of a folder that may hold links, every link unlinked first, CJS, a leaf requiring only `lib/read.js` |
| `lib/proof-dir.js` | A proof run's folder under `~/.cache/workkit/proof`, its one-day sweep, and the home of its own a run hands its copy, seeded with git's user-level config, CJS |
| `lib/snapshot.js` | The red-proof snapshot: `take`, `add`, `stale` and `drop`, as exports and as the command `workflow:snapshot` runs, CJS |
| `lib/records.js` | The suite and package records' writes and reads, the rules in `hooks/mods/suite.js` bound to the disk, CJS |
| `lib/workspaces.js` | The workspace packages a package's tree id leaves out |
| `lib/dep-names.js` | The names a `package.json` depends on across its four dependency fields (`depNamesOf`), CJS, requiring nothing: the publish plan, `lib/workspaces.js` and `lib/repo.js` read it |
| `lib/expand-workspaces.js` | The expansion of a root's `workspaces` the publish plan, `lib/workspaces.js` and workkit-core's runner share, and the mark a root run's package carries |
| `lib/hold.js` | The full-suite hold, which the script shell's bare root run and `prove.js` ask in process, CJS |
| `lib/work-gate.js` | `workRefusal(root, verb, facts)`, CJS: safety:work-guard's refusal of the new issue or pull request a kit program makes (`issue/create.js`, `public/intake.js`, `ship/preflight.js` with the facts it built) while the chat holds no work folder, asked before its first write, only where `sessionJudges` holds (`docs/hooks.md` § `safety:work-guard`) |
| `lib/runs.js` | A detached run, one Node process from the lock to the answer: the take, the launch, the attach and the end, its answers handed back in process, CJS |
| `lib/run-lock.js` | The run lock: the take and its judge, the pid file, the record beside the lock, the live and held reads, the end request, the end of a run's processes and the listing and sweep of the narrowed runs' slots, CJS |
| `lib/run-paths.js` | Where a detached run logs and locks, the suite's, the supervised run's, the CI watch's, the ship's and a narrowed run's slot; the slots a repo holds, a slot removed, and the record beside a lock of the test run it holds, CJS |
| `lib/saved-runs.js` | Each test run's whole output saved in a log of its own, named by the start recorded at its launch, the newest 20 kept; the launch-and-save every test run goes through, and a narrowed run's slot cleared, CJS |
| `lib/body.js` | A detached Node body's end: its last line `<prefix>: exit <code>`, its signal codes, and a run's answer read against that line, CJS |
| `lib/lock.js` | The lock folder's rules: the claim, a run lock's mark, its retire and adopt, the plain mutex and the state mutex's path, the marker write, its locked edit and the markers' sweep, CJS, requiring `lib/run.js`, `lib/read.js` and `lib/proc-state.js`, `lib/write.js` only for the marker write, and `hooks/mods/markers.js` only for the sweep |
| `lib/proc-state.js` | A process's state: its `/proc` fields, whether it ended and waits uncollected, and whether it still runs (`pidAlive`, the kit's one rule for that), CJS, requiring nothing beyond Node; a program it starts goes through the starter its caller hands it |
| `lib/attach.js` | A call attached to a run: the tail of its log, painted in process, its look, the run under a supervisor already, and the view, the log reads and the path compare `watch.js` shares, CJS |
| `lib/detach.js` | The detached runner's launcher (`node detach.js`, which `lib/runs.js` runs as a process of its own) and its supervisor: its checks and its ends, requiring `lib/run.js`, `lib/pulse.js`, `lib/tree.js`, `lib/write.js` and `lib/held.js`, and `lib/settings.js` only with `--root` |
| `lib/command-log.js` | The command log: a `workkit` command that does work runs again as a child whose two streams reach the call's own as they come, and its run kept plain in its log file, CJS |
| `lib/child-end.js` | The wait on a child as a shell waits on its foreground command: INT held off, HUP and TERM passed on, the end read as a shell's code, CJS, requiring only `lib/detach.js` |
| `lib/bounded.js` | One program run to its end under a bound, both streams read; past the bound its whole tree is ended and it answers 124; and the one rule every millisecond variable is read by (`msOf`) and the gh bound (`ghTimeout`), CJS, requiring `lib/run.js`, `lib/detach.js`, `lib/tree.js` and `lib/platform.js` |
| `lib/pulse.js` | The supervisor's verdict on a run from one reading per check, CJS, requiring nothing: `judge`, and the counts, the work floor and the two codes |
| `lib/tree.js` | The processes under a pid by parent with their processor time (`treeOf`), and the end of that tree (`endTreeOf`, on Windows from both the Windows and the Git Bash process tables, each member asked through `pidAlive`), CJS, requiring only `lib/run.js` and `lib/proc-state.js` |
| `lib/discussions.js` | The home repo's Discussions API (GraphQL through `gh`): enabling, resolving and caching the repo and category ids, posting a summary or a brief, reading prior posts back, and the category names, CJS |
| `lib/ports.js` | The processes listening on a TCP port and the end of one, `lsof` off Windows and `netstat -ano` on it, CJS, requiring only `lib/run.js` |
| `lib/regex.js` | The engine's regex escape, `escapeRegex(text)`, CJS, requiring nothing |
| `lib/scratch.js` | The scratch folder's one frame, `withScratch(run, prefix, unmade)`: a folder under the temp folder made for one piece of work and removed whatever the work did, CJS, requiring nothing beyond Node |
| `lib/node-merged.js` | A Node program run whole by the running Node, `runMerged(args, cwd)`: its stdout and stderr in the one order they came, answered as `{ rc, out }`; its users the home repo's heal (`home/install.js`) and the kit's own `scripts/after-release.js`, CJS, requiring `lib/run.js`, `lib/scratch.js` and `hooks/mods/text.js` |
| `lib/git.js` | The git reads the kit's Node scripts share, CJS, requiring only `lib/run.js` |
| `lib/pause.js` | The one blocking wait the kit's Node shares, a poll loop's or a retry's, CJS: `pause(ms)` blocks through `Atomics.wait`, with no child process; from async code (`whileHeld` under `attachRun`, `takeRunLock`, `saveLeft`) it holds the event loop; its users: `identity/rest-pr.js`, `ship/releases.js`, `lib/tree-copy.js`, `lib/say.js`, `lib/held.js`, `workkit/token.js` |
| `lib/held.js` | A file step on a run's files tried again while Windows holds the file for another process (`whileHeld`), and a file removed that way (`removeHeld`), CJS, requiring only `lib/pause.js` |
| `lib/day.js` | A day in the local calendar, `today(now)`, the one spelling of a dated line the kit's Node commands share, CJS, requiring `hooks/mods/log.js` for its `pad` |
| `lib/interrupt.js` | An end signal held off for a run that must clean up first, as a shell's EXIT trap lets a script: the run stops, cleans up, then ends by that same signal (on Windows, by its code), CJS, requiring `lib/run.js` and `lib/detach.js` |
| `lib/say.js` | The line helpers the kit's Node commands share, CJS, requiring only `lib/pause.js` at load, and `hooks/mods/text.js` at an `errLine` call |
| `lib/read.js` | The read of a file that may not be there, CJS, requiring nothing beyond Node |
| `lib/stdin.js` | A verb's stdin both ways, CJS, requiring `lib/scratch.js`: `stdinText()`, all of fd 0, never via `process.stdin`; `withStdinFile(text, run)`, a body that may pass a pipe's size handed to a child as a scratch file on its stdin, removed after; a file that fails is a failed start naming the reason (ENOSPC); `lib/verb.js` uses the first, `issue/lib.js`, `ship/commit.js` the second |
| `lib/verb.js` | The one opening the `workkit issue` verbs share (`verbMain`), CJS, requiring `lib/git.js`, `lib/settings.js`, `lib/say.js` and `lib/stdin.js` (the `lib/verb.js` entry) |
| `lib/hooks.js` | The one hook mechanism, CJS: `EVENTS`, `hookEnv`, `runHooks(root, event, version)` and `withHooks(root, name, work, version)`, every event's runner, a command's, a ship stage's and CI's (the `lib/hooks.js` entry) |
| `lib/hook-entries.js` | The one shape of a `hooks.<event>` declaration and its check, CJS, requiring `isPlain` from `hooks/mods/settings.js`: `commandsOf(settings, event)` answers `[{ command, local }]` or throws `HooksError` naming the first misshapen entry; `lib/hooks.js` calls it |
| `lib/reach.js` | The reach of a call from a repo (`inReach`), the one home of the rule, CJS; its users `issue/lib.js` and `safety:reach-guard` (the `lib/reach.js` entry) |
| `lib/checks-leaves.js` | The kit's one reader of a workflow file's keys, `checksLeaves(text)`, one `<path>\t<value>` line per key, and `splitLeaf(line)`, one such line as its trimmed keys and its value, CJS, requiring nothing of the kit: `standards/checks.js`, `ship/caller.js` and `ship/triggers.js` read through it |
| `lib/step-value.js` | The one append a CI step's value takes (`appendTo`), to the file `GITHUB_ENV` or `GITHUB_OUTPUT` names, for the scripts under `.github/scripts/`, CJS, requiring only `lib/say.js` |
| `lib/io.js` | The real machine as the hooks module's io (`ioIn(env)`, the twin of `hooks/engine.js`'s `ioOf`), for the `gh` shim's gate, git's hooks' judge and the `status:building` reads, CJS, requiring `lib/run.js`, `lib/git.js`, `lib/read.js` and `lib/lock.js`, and `hooks/mods/facts.js` and `log.js` only for a marker's edit |
| `lib/write.js` | The write of a file through its temp file (`tempOf`, `lib/temp.js`) and a rename (`writeWhole`), a JSON file changed whole on it (`editJson`), and a JSON file's value as jq reads it (`readJsonText`), CJS, requiring `lib/voice.js`, `lib/platform.js`, `lib/link.js`, `lib/held.js` and `lib/temp.js` (the `lib/write.js` entry) |
| `lib/temp.js` | A write's temp file `<file>.tmp.<pid>`, the one home of that form (`tempOf`), and the ones killed writes left, a write still in flight never among them (`leftTemps`), CJS, requiring `lib/run.js`, `lib/proc-state.js`, `lib/read.js` and `hooks/mods/text.js` (the `lib/temp.js` entry) |
| `lib/voice.js` | The kit's one voice: the color gate, the five levels, the title, the section and the closing line, a relayed line made plain, a tool's lines warned, the wait line, the process's own quiet and indent, CJS, requiring only `lib/say.js` |
| `lib/spin.js` | The moving wait line: a worker thread draws the frames while the caller's call runs, on the terminal device a logged command names or on stderr, CJS, requiring only `lib/voice.js` |
| `lib/flows.js` | The questions asked at a terminal: whether stdin is one, the yes or no question, a line read, the Enter gate, the opener and the poll, CJS, requiring `lib/run.js`, `lib/say.js`, `lib/spin.js` and `lib/voice.js` |
| `lib/platform.js` | The platform reads the kit's Node scripts share: a path's native spelling, a path from a root with `/` (`relSlashed`), a folder's physical path, and whether the kit runs from Claude's plugin cache, where a clone outranks it, CJS |
| `lib/machine-home.js` | The home the command's kit and the jobs read (`machineHome`): `HOME`, else `USERPROFILE`, else `os.homedir()`, in its native spelling, CJS, requiring `lib/platform.js` and `hooks/mods/log.js` |
| `lib/link.js` | A machine address made a link, renamed onto it, the link reads, and the folder a call runs in as its shell spells it, CJS, requiring only `lib/temp.js` |
| `lib/participation.js` | What the kit means by its own git hooks folder, the Node half of the `wk_githooks_*` rules in `githooks/hook.sh`, whether `core.hooksPath` names one, and whether a file is executable, CJS |
| `lib/repo.js` | What a repo is: its origin slug, the repo gh acts on from it, whether it is a git checkout of the kit (its top holds `KIT_FILE`, `workflow/workkit.js`), whether its `package.json` takes the kit's test runner, whether a file is that runner's own, CJS |
| `lib/settings.js` | The settings loader bound to the disk for the kit's Node scripts, CJS, `repoOwnSettings(root)` (CI's read of a repo's own file), and `optedIn(root)`, whether a repo opted in, with `notParticipating` and `participatingRoot`, a verb's refusal where it has not; `rosterRoots` (the roster walk) and `ROSTER_UNPARSED` |
| `lib/cloud.js` | A cloud session or a GitHub Actions run, CJS, requiring nothing: `isCloud(env)`, `CLAUDE_CODE_REMOTE` is `true`, read by `lib/hooks.js`, `ship/ship.js`, `identity/gate.js`, `identity/call.js` and `workkit/`'s `allow`, `doctor`, `doctor-machine`, `identity`, `install`, `update`; `inActions(env)`, `GITHUB_ACTIONS` is `true`, read by `lib/hooks.js` and `jobs/morning.js` |
| `public/` | The public pairing's three verbs, each a Node script run from the private repo |
| `issue/lib.js` | What the `workkit issue` verbs share, CJS: `issueVerb` on `verbMain` (`lib/verb.js`), its plan the fixed flags, the target and the words after it (`callOf`, `SLUG_RE`); its step the reach (`inReach`) of each repo named, none under `anyRepo` (`ask`), then the plan's `gate` (`create`: `lib/work-gate.js`), then the verb's step or the one `gh` run from the caller's root |
| `issue/comment.js` | `workkit issue comment <owner/name> <N>`, from inside an opted-in repo: the body read whole from stdin, posted as `gh issue comment <N> --repo <owner/name> --body-file -` on a repo in reach (`inReach`) |
| `issue/create.js` | `workkit issue create <owner/name> --title <title> [--label <labels>]`, from inside an opted-in repo: the body from stdin, filed with `--body-file -` on a repo in reach, gh's URL of the new issue on stdout; where `sessionJudges` holds, a chat holding no work folder is refused after the reach, exit 1 (`lib/work-gate.js`, `docs/hooks.md` § `safety:work-guard`) |
| `issue/edit.js` | `workkit issue edit <owner/name> <N>... [--add-label <labels>] [--remove-label <labels>] [--body]`, from inside an opted-in repo: one `gh issue edit` on a repo in reach, at least one of the three; `--body` reads the body from stdin |
| `issue/close.js` | `workkit issue close <owner/name> <N> [--reason "not planned"\|duplicate] [--duplicate-of <M>]`, from inside an opted-in repo: the closing comment read from stdin and handed to `gh issue close --comment` as one argument, on a repo in reach; `<M>` is `N`, `#N` (passed as `N`) or a GitHub issue URL, never with `not planned` |
| `issue/transfer.js` | `workkit issue transfer <owner/name> <N> <owner/name>`, from inside an opted-in repo: `gh issue transfer <N> <destination> --repo <owner/name>`, both repos in reach, no stdin read, gh's URL of the moved issue on stdout |
| `issue/ask.js` | `workkit issue ask <owner/name> <what>`, from inside an opted-in repo, on any GitHub repo: the agent's ask for the owner's permission, an `ask <owner/name> <what>` line in the session's repos pass (`askText`, locked `editPass`): it waits until he answers it, and his yes grants one creation; no `gh` call, no session id refused (`docs/hooks.md` § `safety:reach-guard`) |
| `slug.js` | What a repo is CALLED, the kit's one slug rule, required rather than re-spelled |
| `user-dir.js` | The machine's own workkit folder, the workflow layer's reader of it |
| `identity/app.js` | The workkit-agent App's two constants, their one home |
| `identity/login.js` | The user's sign-in |
| `identity/install-page.js` | The repo's canonical owner, the owner's public id, and the App's install page |
| `identity/token.js` | The client of the hosted token service |
| `identity/gh` | The `gh` shim, linked to `~/.local/bin/gh` beside the `workkit` link so it outranks the real `gh`: two lines of Node that start `identity/shim.js` |
| `identity/shim.js` | The shim's body: the floor check, the real `gh` found on PATH, then `identity/call.js`, CJS |
| `identity/call.js` | The shim's call at or above the floor: the gate, the cloud path, the bot token, the real `gh`, and the journal line or a failed call's grants given back, in one Node process, CJS |
| `identity/argv.js` | What the shim and its gate know of gh's argv: the subcommand's place and real name, the reads, the short flags' long names, the repo and help flags as gh reads them, an issue or pull request URL, the one `repos/<owner>/<name>/` endpoint route (`repoRoute`, `THREADS_ROUTE`) and the cloud verbs, CJS, requiring nothing |
| `identity/gate.js` | The shim's gate, `judge(<cwd, gh argv...>, env)` in the shim's process, or `node gate.js <cwd> <gh argv...>`, CJS |
| `identity/pass-write.js` | The `safety:owner-pass` hook's program, never a verb: `pass-write.js '{"session","home","said"}'` writes an owner prompt's stamp, then each pass under its lock (`writePasses`), and for a blocked command's grant note the ship pass alone, CJS, requiring `lib/lock.js`, `lib/say.js`, `hooks/mods/markers.js` and `hooks/mods/owner-reader.js` |
| `gitshim/` | `git`, the `git` shim, put first on a Claude session's PATH by the hooks module and never linked, so `safety:tree-guard` judges git's real arguments |
| `identity/rest.js` | The shim's cloud half |
| `identity/rest-pr.js` | The REST forms of `pr create`, `pr list`, `pr view`, `pr checks` and `pr merge` |
| `identity/rest-release.js` | The REST form of `release view`, built on `rest.js`'s helpers as `rest-pr.js` is |
| `home.js` | The home repo's lifecycle, its one entry: `node home.js <verb> [argument]` |
| `home/` | The steps `home.js` requires, one CJS file per stage, the reads of a folder's committed copy (`committed.js`), and the cloud runner's list (`runner-files.js`) |
| `publish.js` | Heals the home repo and refreshes its roster, then builds the tower project and pushes it to the home repo's `gh-pages` branch |
| `publish/build.js` | The one home of the three commands that turn a tower project into a built site |
| `publish/site-repos.js` | The roster the published site sweeps |
| `script-shell.sh` | npm's script shell, once `npm config set script-shell` names it |
| `script-shell.js` | A `test` event of npm's script shell, `--git-hooks` after an install-time script (the kit's hooks put back), and its detached bodies |
| `script-shell.cs` | npm's script shell on Windows, a C# 5 console program |
| `prove.js` | `workkit prove`, the root suite on exactly the staged tree, the suite record's second writer |
| `supervise.js` | `workkit supervise -- <command>`, any command run detached under the supervisor, as the root suite runs |
| `morning-task.js` | The program both machines' 9am jobs start, the launchd agent and the Task Scheduler task, through the engine's address: it starts `jobs/morning.js` of the real kit hidden and detached, its output appended to `~/Library/Logs/com.workkit.claude-daily.log`, and ends at once; a job that cannot start is one line in that log and exit 1, CJS (`../jobs/README.md` § Install) |
| `watch.js` | `workkit watch [--end] [suite\|run\|<pid>]`, the call attached again to the repo's live run, given the code of one that ended with no call attached, or that run ended on request |
| `githooks/` | Git's own hooks, set as a repo's `core.hooksPath` by the heal |
| `note.js` | The capture command, `workkit note`'s program: `node note.js <text...>` appends one bullet to the right capture file, or files an issue on the home repo outside one |
| `changelog/lint.js` | Machine SSOT for the CHANGELOG entry rules, and the CLI both guarding hooks call (`linterPath` in `hooks/mods/changelog-guard.js`) and npm's script shell runs (`script-shell.js`): `workkit changelog lint <file> [--added-only [--base=<ref>]] [--staged] [--unreleased-only]` |
| `changelog/changelog-links.js` | Release-time backfill of each entry's commit link and contributor handle: `node changelog-links.js [--file X] [--range A..B] [--dry-run]` |
| `changelog/job.js` | A repo's `workkit-checks.yml` as the heal writes it: the heal requires it, the commit gate runs it, `node job.js rewrite [template]` |
| `ship/ship.js` | The ship, `workkit ship [<stage>]`: every stage up to the one named, each stage's write between its own hooks, the body detached with its log `ship.log` (the `ship/ship.js` entry) |
| `ship/stages.js` | `STAGES`, the ship's six stages in order, and `COVERED_BY`, the owner's words that cover each; it requires only `hooks/mods/stages.js`, the stage words' home |
| `ship/preflight.js` | The ship's checks before any write and before the root test: the work-guard's hold on the pull request a merge opens, the message rulings, the proof the commit takes, the release dry run, the caller check, the owner's word (`stageCovered`) |
| `ship/progress.js` | The ship's progress file, `.workkit/state/ship.json`: the run's inputs, each step done and each hook's result, so a rerun resumes |
| `ship/merge.js` | The ship's branch path: the default branch, the pull request opened when none is, its merge as a merge commit, the clone moved onto it |
| `ship/releases.js` | The ship's GitHub releases, which CI makes: the wait for each version CI owes and its afterRelease hooks (`releaseAll`), the caller check, the end of the ship's grant; `.github/scripts/ci-release.js` reads its notes and its catch-up walk |
| `ship/release.js` | The ship's release commit's files, a library: the three edits in their order, after every check and the beforeRelease hooks; `treeVersion(root)`, the one read of a tree's version, the first of `VERSION_FILES` carrying one, when semver |
| `ship/plan.js` | The ship's publish plan, `workkit ship plan [--dir <root>]`: which packages go to npm, in dependency order, and which are skipped and why |
| `ship/publish.js` | The ship's publish, a library, of what HEAD holds: from a copy of HEAD when the folder differs from it, between the caller's before and after (the publish hooks) |
| `ship/release-commits.js` | The release commits a history holds, no CLI: `releaseCommits(root, revs)`, which `ship/releases.js` and `.github/scripts/ci-release.js` read, `unreleasedCount(root)`, the work commits past the newest (`ship/next.js`'s release count), and `previousTag(root, version)`, each hook's `WORKKIT_PREVIOUS_TAG` |
| `ship/caller.js` | A repo's checks caller, no CLI: `CALLER`, `CALLER_CHECK`, `ownCaller` (over `KIT_REPO`), `hasReleaseJob` (a text read), `callerAtHead(root)` and `callerPending(root)` (whether the caller is uncommitted); `releases.js`, `commit.js`, `release.js`, `changelog/job.js`, `standards/checks.js`, `standards/labels.js` and `hooks/mods/commit-gate/heal.js` load it |
| `ship/deploy.js` | The ship's deploy, a library: the root `package.json`'s `deploy` script, else `release`, run at the root |
| `ship/commit.js` | The ship's commit, a library: the paths its scope holds to commit (`pendingPaths`, which `pendingChanges` and `ship/next.js` read), the files it will carry (`scopeFiles`, for preflight), the scope staged, its proof (the root `npm test`, or `workkit prove` on a subset), `git commit -F -` |
| `ship/push.js` | The ship's push, a library: the current branch to `origin` (`-u` with no upstream); a branch origin already holds is no push; `aheadCount(root)`, the commits origin's copy lacks (0 on no branch, with no commit or with no `origin` remote (`hasOrigin` in `lib/git.js`), null for a branch origin lacks), which `pushPending` and `ship/next.js` read |
| `ship/next.js` | The `workflow:next` hook's program, never a verb, run from the repo root: the pipeline's next-step line (`nextLine`, `hooks/mods/stages.js`) over the ship's reads, `readPlan` and one gh list of the open issues, or nothing, exit 0; a package.json that does not parse, or any other failure, is one `next:` line, exit 1 (`docs/hooks.md` § `workflow:next`) |
| `ship/close.js` | The ship's close, a library: each shipped issue once, all read in one issues read (`statesOf`, through `ghIssues`), each still open closed with the shipped comment, then one `gh issue edit` taking off the work labels the closed ones carry, then a version's paired public issues |
| `ship/watch.js` | The ship's CI wait, a library (`watchCi`) and its detached `--watch-body <sha>` form |
| `ship/triggers.js` | Two rules over one workflow file, read in Node through `checksLeaves` (`lib/checks-leaves.js`): `listensTo(file, event)`, whether its top-level `on:` names an event, which `ship/watch.js` and `.github/scripts/ci-release.js` require, and `takesInput(file, input)`, whether its dispatch declares an input, which `ci-release.js` requires |
| `ship/semver.js` | The kit's one version comparison, `compareVersions(a, b)` in semver's order (a missing part reads as 0, a prerelease sorts below its release), and `isSemver(v)`. Required by the ship's verbs, `home/stamp.js`, `public/close.js` and `ci-release.js` for the version shape, and by `cc-news.js` for upstream releases; it requires nothing |
| `ship/items.js` | The ship's Step 0c read, `workkit ship items [--repo owner/name]`, under a node at the kit's floor: every open issue at `status:qa` or `status:complete`, one line each |
| `review/covers.js` | The ship's review tier, `workkit review covers`, under a node at the kit's floor: whether the last full-panel review the review marker's text holds (`reviewFullMs`) covers the working diff; a full-panel time older than 7 days (`MARKER_KEEP_DAYS`) counts as none |
| `review/mark.js` | The review marker's writer, `workkit review mark [full]`, under a node at the kit's floor: the `workkit:review` skill's record that it ran on this repo, one marker keyed on the repo root, its file time the last review's; `full` writes the time in ms as its text, a plain run the text it holds. An unknown argument, or no repo, exits 1 |
| `triage/mark.js` | The triage marker's writer, `workkit triage mark`, under a node at the kit's floor: the `workkit:triage` skill's record that a drain is under way, keyed on the repo root or `$HOME` outside one, which `safety:capture-guard` reads before it lets the capture file open (`docs/hooks.md` § `safety:capture-guard`) |
| `batch/lib.js` | The verbs' and `feed.js`'s shared steps, over `hooks/mods/batch.js`: the plan lock (`withPlanLock`, which `work/lib.js` takes too), a work folder's plan, `changePlan`, its one edit (lock, read, heal, catch up, change, write, list), run by `changeAsked` (`planCall`, `catchUpPlan`); `blankLine`; an issue argument, `namingFlag` and `shownBatch` |
| `batch/show.js` | `workkit batch show`: one line per batch, `<n> <name> [<status>]: <issue> <stage>, ...`, the stage as GitHub answered in that call (`?` for an issue not read), its description indented under it, then the plan's batch line (`batchLine`, the hook's one builder); the plan printed is the session's list (`listOf`), which a number is read from; `batch: no plan` for an empty plan |
| `batch/add.js` | `workkit batch add <issue>... [--batch <n>] [--name <words>] [--description <words>]`: planned-stage issues into a new last waiting batch, named and described, or batch n (the session's list's, not complete), judged by labels and words (`admit`), then the status set. One refusal, or before any read a settings fault (`capsAt`) or a passed cap, refuses the call |
| `batch/edit.js` | `workkit batch edit <n> [--name <words>] [--description <words>]`: rename batch n, the session's list's, any status, one field or both (`planEdited`); a number the list lacks, a batch no longer in the plan, or a field outside its words refuses the call, `nothing was changed`, exit 1 |
| `batch/remove.js` | `workkit batch remove <issue>...`: issues out of the plan, a batch left empty with them; an issue the plan lacks is said and passed over, exit 0 |
| `batch/move.js` | `workkit batch move <n> <place>`: batch n right beside the batch at `<place>`, both the session's list's, or behind the plan's `last` (`planMoved`), which blanks the list; a number the list lacks, a batch no longer in the plan, or a target of another status refuses the call, exit 1; one already there changes nothing, exit 0 |
| `batch/go.js` | `workkit batch go <n>...`: the owner's go, each named waiting batch (the session's list's) set to `building` (`planStarted`), so ahead of the waiting ones; one already building, complete or gone is passed over; a number the list lacks, or an issue it did not show (`unlisted`), refuses the call; a batch with an issue not yet specced (`unspecced`) is refused alone, exit 1 |
| `batch/feed.js` | The `workflow:batch` hook's program, never a verb: `feed.js '{"op","folder","session","events","n","id"}'`, `folder` the chat's work folder, its repo opted in (else exit 1): `events` moves its plan (`planAfterEvents`), then catches it up on a listed park or claim; `start` catches it up alone; `line` blanks a listed number; one JSON line |
| `work/lib.js` | The work folders on disk (`docs/hooks.md` § `workflow:work`): the repo's folders and holders (`workFoldersOf`), their plans (`plansOf`, `otherPlans`), a chat's marker, every take, keep, steal, release and delete under the plan lock (`workRequest`, the reads and writes around `workStep` in `hooks/mods/work.js`), and the folder a batch verb acts on (`verbFolder`) |
| `work/feed.js` | The `workflow:work` hook's program, never a verb: `feed.js '{"op","root","session","previous","clear"}'`, an opted-in root (else exit 1), a `start`'s null where the cwd's has not opted in: `start` the take, `previous` the session a `/clear`'s start follows, `keep` a held marker written again, `end` the release, none deleted for a `/clear`'s; one JSON line |
| `work/show.js` · `work/new.js` · `work/take.js` | `workkit work show`: each work folder, `<work> [<holder>]: <its first ## Active line>`; `new <work>`: its `session.md` seeded from `templates/session.md`, other files kept, held here, refused when a `session.md` is there; `take <work>`: the folder held here, moved from any chat holding it; each refusing a name off the rule |
| `proof/red.js` | The verifier's red run, `workkit proof red [--live] [--head] <path>... -- <command>...` |
| `proof/place.js` | The place a red run's command runs in: the copy (`copyPlace`, or `headPlace` with `--head`), or the live swap with `--live` (`livePlace`, its versions from a worktree of HEAD at `<run>/head` with `--head`), each with its restore; `pathsAtTake` and `changedAtTake` read the snapshot's `paths` and the late-claim paths |
| `proof/reading.js` | How a red run's output is read: the test summary and the modules that failed to load |

- `labels.json`:
  - A color is not free-chosen. It is the LIGHT-mode value of the theme token the tower draws that label in.
    - The token side lives in the dashboard's `libs/tower/format.js`, so the board and the issue page agree.
  - The heal keeps existing labels on it rather than only creating them: every fixed label, with no exception.
  - A color is unique WITHIN its group and shared freely across them, since every chip on the board carries its own word and its own glyph.
    - `type:idea` wears `status:specced`'s purple.
    - `type:chore` wears `status:inbox`'s cyan.
    - `priority:high` wears `status:blocked`'s alarm red.
    - `priority:low` wears `status:backlog`'s faint gray.
- The heal (`standards.js`):
  - It creates the labels from `labels.json`, and corrects description/color drift.
    - A create or edit gh refuses is a warning, `labels: could not create <label>: <why>` or `could not update`, `<why>` gh's first stderr line (`ghSaid`), and it flags the run.
    - A gh that cannot sync them (not installed or not signed in) is a warning that never flags the run, `labels: <why>; skipped`, so the session-start heal under `WORKKIT_QUIET=1` says it too.
      - A repo with no origin remote is a quiet skip, `labels: no origin remote; skipped`: a local-only repo is one by design (`ghReadiness` returns its reason and whether it is that).
      - A GitHub it cannot reach is a quiet skip, `labels: could not reach GitHub: <why>; skipped`, `<why>` gh's first stderr line (`ghSaid`): being offline passes, and the next day's heal retries.
    - In a Claude session the `gh` shim runs these label writes as the workkit App, so on an owner without the App the why is the shim's install page; installing the App there, or `workkit setup --bot`, is the fix.
  - It installs the issue templates.
  - It rewrites `.github/workflows/workkit-checks.yml` to the kit's CI caller whenever it differs, in every repo, the kit's own included.
    - A replaced copy gets one warning per customization it held: a step to move into `hooks.beforeInstall` or `hooks.afterInstall`, a trigger, a job or workflow setting.
  - It asks for branch protection on the caller's check (best effort): `CALLER_CHECK` (`ship/caller.js`), `checks / test`, in every repo, the kit's own included, whether or not the default branch carries the caller yet.
    - A PUT gh refuses is a quiet skip, `protection: not applied to <branch> (needs admin, and GitHub enforces it on private repos only on paid plans): <why>`.
    - A protection already there is left as found: `protection: <branch> already protected`.
  - It keeps `.workkit/` in `.gitignore`, `settings.json` and the add-ons in `.workkit/agents/` excepted, along with the basics every repo needs (`.DS_Store`, `.env`).
    - Those basics are appended only when nothing already covers them.
  - It points git's `core.hooksPath` at the kit's commit hooks (`githooks/`), the repo's own hooks chained after them.
  - It seeds `.workkit/capture.md`; it seeds no `session.md`, which `workkit work new` makes per work folder.
  - It releases agent claims that went quiet. A released `status:building` issue goes back to `status:specced` in the same edit.
    - A list of the claimed issues gh refuses is a warning that flags the run: `claims: could not list the issues carrying agent:claimed: <why>; every claim is left in place`.
  - It flips the other direction too. An open `status:specced` issue carrying `agent:claimed` is work in flight, so it moves to `status:building` with a comment.
    - The same refused list there is `claims: could not list the issues carrying agent:claimed: <why>; nothing was flipped`.
    - The label is the claim. An assignee is a person's mark and moves nothing, and the release leaves it in place.
  - It checks that the hook layer beside it is alive.
  - It reports an open issue whose status labels are missing or doubled, and flags the run so the next session hears it again.
  - The session-start hook, the home heal and the command start `standards.js` by path with `node`, the first `node` on PATH.
    - Its first code is the floor check (`lib/floor.js`), when it is the program started: below the floor it prints the floor line on stderr and exits 1, with nothing else done.
  - Its modes: `--state`, `--announce`, `--enable`, `--decline`, `--engine-link`, `--command-link`, `--in-cache`, `--home` and `--git-hooks`; no mode is the heal.
    - A mode that reads a repo takes its folder last, the current one by default; `--engine-link`, `--command-link` and `--in-cache` read none.
- `standards.js`:
  - The heal itself, CJS: the mode parse and the flow. Each step it runs lives in `standards/`, loaded only when the mode in hand calls it.
    - So `--state`, run at every session start, loads only the state step.
    - A kit that is a `workflow/` folder alone answers `--engine-link`, `--in-cache`, `--git-hooks` and a folder that is no repo; `--command-link` and each mode that reads the participation load `hooks/mods/` beside it.
  - Its modes: `--state`, `--announce`, `--enable`, `--decline`, `--engine-link`, `--command-link`, `--in-cache`, `--home`, `--git-hooks <repo>`, and no mode for the heal (§ Participation: the tri-state).
  - `--command-link` makes `~/.local/bin/workkit` alone, through `linkCommand` of `workkit/links.js`, the link `workkit setup` makes.
  - `--in-cache` prints `yes` or `no` on stdout, whether this kit is the plugin cache's copy (`inPluginCache` of `lib/platform.js`), and exits 0; the session-start hook asks it, so the rule has one home.
    - A `WORKKIT_CLAUDE_HOME` or `HOME` it cannot read on Windows ends in `unreadPathStop`'s line on stderr and 1, nothing on stdout.
  - `--git-hooks <repo>` runs the git hooks step alone, with no participation check, exit 1 when the step flagged the repo, else 0.
    - It prints in its caller's voice: it sets neither `WORKKIT_LOG_STDERR` nor `WORKKIT_LOG_INDENT`, so a bare call prints on stdout, flush left.
    - Every other mode sets both (stderr, two spaces), keeping stdout for the answer of `--state`, `--announce` and `--in-cache`.
  - It builds one run object and hands it to every step, each step a function named for what it heals, awaited in turn:
    - `root` (git's top level, the process's folder), `rosterKey` (`nativePath(root)`), `kit` (the kit root, physical), `userDir`;
    - `claudeHome` (`claudeHome()` of `lib/platform.js`), `hooksDir` (`WORKKIT_HOOKS_DIR`, else the kit's `hooks/`), `state` (the participation answer);
    - and `needsAttention`, which a step sets to flag the run. A step never ends the process.
    - The answers more than one step reads are asked of GitHub once a heal, by the first step that needs them, and kept on it: `ghReady` (`ghReadiness`, one `gh auth status`), `repo` (`repoRead`, one `gh api repos/{owner}/{repo}` for the full name and the default branch) and `claimed` (the open `agent:claimed` issues, one `gh issue list`).
      - Each is kept under its key by the one helper `memo(run, key, fn)` (`standards/labels.js`).
  - It needs no `jq`, `perl`, `awk` or `sed`: what it reads, it reads in Node, and it starts `git` and `gh` by name from PATH.
- `standards/`:
  - Each file CJS, required by `standards.js`, each step taking the run object.
  - `flag.js`: `flag(run, line)`, the heal's one "warn and flag the run": the line through `warn` (`lib/voice.js`), then `run.needsAttention` set.
    - Every step's warning that flags the run calls it; a flag with no line of its own, or one another writer printed, sets the property itself.
    - A file or setting a step leaves in place where it would otherwise change or remove it is named by a plain `warn`, never `info` or `skip`, so the session-start heal under `WORKKIT_QUIET=1` names it as a manual heal does, and the day's heal still finishes clean.
    - So is a step a machine setup keeps from running (the label sync without a signed-in gh); a step kept from running by the weather (GitHub out of reach) stays a `skip`.
  - `temps.js`: `removeLeftTemps(run, task, file, spell)`, the heal's sweep of the temp files killed writes of a file it owns left (`leftTemps`, `lib/temp.js`), a write still in flight never among them.
    - Each removal is one line, `<task>: removed <path>, a temp file an interrupted write left`, the path as `spell` spells it; a folder it cannot read, or a temp it cannot remove, is a warning that flags the run.
    - `repoSpell(run)` is the `spell` for a file in the repo: its path from the repo root, with `/`.
    - Its callers, each step sweeping the file it writes first: the caller's step (`checks.js`), for `workkit-checks.yml`; the engine's address (`engine-link.js`); and the opt-in's sweep and the roster (`state.js`), for `.workkit/settings.json` and the roster.
  - `engine-link.js`: the engine's address (`ensureEngineLink`), after the temp links a killed write of it left (`removeLeftTemps`): `engine: removed <claude home>/workkit.tmp.<pid>, a temp file an interrupted write left`.
  - `state.js`: participation, the seeds, the roster, the opt-in.
    - `seedUserSettings`, `resolveState`, `offerLine`, `recordDecline`, `writeRepoOptin`, `removeSettingsTemps`, `registerInRoster`, `reportUserSettings`.
    - It reads a settings file's flag through `repoFlag` (`hooks/mods/gate.js`), and edits a settings file or the roster through `editJson` (`lib/write.js`), a decline and the roster under the state mutex (`stateLockPath` in `lib/lock.js`).
  - `gitignore.js`: `.gitignore` and the local working files (`ensureWorkflowIgnored`, `ensureGitignoreBasics`, `ensureLocalFile`).
    - `ensureWorkflowIgnored` writes the kit's five lines (`docs/project-state.md` § The model), only the missing ones: right after `!.workkit/settings.json` when it follows `.workkit/*`, else appended as the commented block.
  - `githooks.js`: `ensureGitHooks(run)`, for the run's root.
    - It runs after the `.gitignore` basics, and alone through `--git-hooks <repo>`, which `workkit setup` runs on `standards.js`; the script shell calls it in process after an install-time script (`script-shell.js --git-hooks`).
    - It sets git's `core.hooksPath` to the folder `githooksAddress` names, in git's spelling of the path.
    - That is `~/.claude/workkit/githooks` when the engine link points at this engine, so a plugin update leaves the path good.
    - It is this kit's own `githooks/` folder where the link is missing.
    - `core.hooksPath` is read with `--path`, so a `~/` spelling is read expanded.
    - A folder the repo named before is saved once to `workkit.hooksPath`, an existing saved value kept.
      - That is husky's `.husky/_` or lefthook's, or one of its own that merely ends `/workflow/githooks`.
    - A kit-like folder (`githooksKitlike`, `lib/participation.js`) is repointed with nothing saved:
      - this kit under another spelling, always;
      - a gone folder, always;
      - another kit, unless it is a workkit clone, which outranks the plugin cache as the engine's address does.
    - The ok line is `git hooks: installed (<path>)`. The changed line is `git hooks: set|repointed core.hooksPath → <path>`.
    - Whether the hooks are set is `core.hooksPath` naming a kit's hooks folder: `gitHooksInstalled(root)` of `lib/participation.js`, which the script shell's re-point, `workkit setup` and `doctor` ask.
  - `templates.js`: the issue forms (`ensureIssueForms`).
  - `checks.js`: `workkit-checks.yml`, the kit's caller (`ensureCiWorkflow`).
    - First it removes each temp file a killed write left beside `workkit-checks.yml`: `<name>.tmp.<digits>` in that folder whose process is gone (`removeLeftTemps`, `standards/temps.js`), nothing else; a live writer's is kept.
      - Each removal is one line: `checks: removed .github/workflows/workkit-checks.yml.tmp.<pid>, a temp file an interrupted write left`; one it cannot remove is a warning that flags the run.
    - It writes the rendered template (`checksRewrite`, `changelog/job.js`) through `writeWhole` (`lib/write.js`) whenever the file differs, and nothing when it matches.
      - A template it cannot render, or a caller it cannot write (a `.github` that is a file included), is a warning that flags the run.
      - A copy that cannot be read is kept and flagged (`could not read ...; kept it, so replace it with the kit's caller by hand`).
    - Before replacing a file it reads it into `<path>\t<value>` leaves (`checksLeaves`, `lib/checks-leaves.js`).
    - It names every customization in a `workkit-checks.yml: replaced by the kit's caller; <reason>: <what>` warning that flags the run (`checksKeptOut`).
    - A customization is any of these:
      - a step, its `with:` and `env:` said:
        - a `run:` step: `move this step into hooks.beforeInstall, or into hooks.afterInstall when it needs the installed packages`;
        - a `uses:` step: `a uses: step cannot run in the kit's CI; do its work as a command in hooks.beforeInstall or hooks.afterInstall`;
      - a trigger or a trigger filter past `pull_request` and a push on exactly the default branch;
      - a job setting past `steps` and a job's `name:`;
      - any top-level key but `name`, `on` and `jobs`.
    - A key the template itself holds at the same value is never one, and neither is a changed top-level `name:`.
    - The kit's own checkout gets the same caller, with no special case.
    - A repo with no origin remote gets no caller and keeps any `workkit-checks.yml` it has.
    - A repo whose default branch nothing names keeps its file, with a warning naming `git remote set-head origin -a`.
  - `labels.js`: branch protection, the label sync, and the public pairing (its key, the `status:` labels on the public repo, the mirror sweep).
    - `ensureBranchProtection`, `readPublicRepo`, `syncLabels`, `syncPublicLabels`, `sweepPublicMirror`.
    - A read of the public repo's labels gh refuses is a warning that does not flag the run: `public labels: could not read the labels of <repo>: <why>; skipped`.
    - `ghReadiness` and `repoRead` answer every step that asks, the checks step's default branch included: `repoRead` is `githubRepo`'s (`lib/git.js`), and gh that cannot talk to GitHub makes no read, so its branch is `origin/HEAD`'s alone.
    - Its `gh` reads and writes go through `runGh` (`public/lib.js`); the one whose wait shows is the repo read, through `spin` (`lib/spin.js`): frames at a terminal, `⏳ reading the default branch...` once anywhere else.
  - `claims.js`: the claim sweeps and the issue label check (`sweepStaleClaims`, `flipClaimedSpecced`, `checkIssueLabels`).
    - The two sweeps read one list of the claimed issues (`claimedIssues`); the release drops each issue it unclaimed from it, so the flip never reads one as claimed.
    - A released `status:building` issue returns to `status:specced` in the same edit.
    - Its Spec is still written, and leaving it building would count it as in flight everywhere.
    - The staleness test reads each issue's `updatedAt` in Node, so no platform's `date` is asked.
  - `hooks.js`: the hook layer's self-check (`checkHookLayer`).
  - `tests.js`: whether `npm test` runs `workkit-core`'s runner (`checkTestRunner`).
    - `package.json` is read, never run.
    - A test script passes when any dependency field names `workkit-core` (`hasCorePackage`, `lib/repo.js`), whatever the script, since one may wrap `workkit test`.
    - Any other test script warns once, naming `npm i -D workkit-core` and `"test": "workkit test"`. It never marks the run unfinished.
    - The shape it stands for: `docs/tests.md` § The shape.
- `templates/github-workflows/`:
  - Each template, and the workflow written from it, carries the `workkit-` prefix in its file name and its `name:`, the mark `safety:workkit-guard` refuses an agent's edit by.
  - `workkit-brief.yml` (`name: workkit brief`) is the cloud morning brief, seeded onto the HOME repo by home's runner seed (`home/runner.js`) and nowhere else.
  - `workkit-checks.yml` (`name: workkit checks`) is the CI caller written into a repo's `.github/workflows/`, the kit's and never the repo's.
    - Its header names the three settings a repo customizes its CI with: `hooks.beforeInstall`, `hooks.afterInstall` and `ci.windows`.
    - The triggers: every pull request, and every push to the default branch.
    - The default branch is the `__DEFAULT_BRANCH__` placeholder the heal fills from its repo read (`repoRead`, `standards/labels.js`).
    - Job `checks` calls the kit's `.github/workflows/ci.yml@main` with `secrets: inherit`.
    - In the kit's own checkout (`isKitCheckout`) the heal writes both jobs' `uses:` by path, `./.github/workflows/ci.yml` and `./.github/workflows/release.yml` (`ownCaller`, `ship/caller.js`, applied in `checksRewrite`), so a kit run judges its own commit's workflows; the template stays one.
    - Job `release` runs on a push only (`if: github.event_name == 'push'`), so a pull request's token stays read-only.
    - `release` has `contents: write` and `actions: write`, and calls the kit's `.github/workflows/release.yml@main` with no secrets. The job's own token is its only credential.
  - The reusable `ci.yml` runs as four jobs, `scope`, `suite`, `test` and `changelog`, every caller's, the kit's own included.
    - Its `scope`, `suite` and `changelog` jobs run the kit's `.github/scripts/` from `$RUNNER_TEMP/workkit-kit`, outside the workspace, placed by one step after the checkout, `uses: $/.github/actions/workkit-kit` (`The workkit kit`); `release.yml`'s `release` job places its kit with the same step.
      - `$/` is the repo of the running workflow at its running commit: main's kit for every caller, the commit under test in the kit's own repo, whose caller calls `ci.yml` and `release.yml` by path.
      - The action, `.github/actions/workkit-kit/action.yml`, is a composite of one bash step, `node "$GITHUB_ACTION_PATH/../../scripts/ci-kit.js"`, on the runner's own Node; the kit's Node is set up after it.
      - The action's download is the kit, so `ci-kit.js` copies the action folder's third parent to `$RUNNER_TEMP/workkit-kit` with Node's own copy. Its lines lead `ci-kit:`, each with exit 1 and nothing written: `GITHUB_ACTION_PATH names no folder`, `RUNNER_TEMP names no folder`, `<root> holds no workflow/workkit.js, so it is not the kit` (`KIT_FILE`, `lib/repo.js`).
    - `scope`, on `ubuntu-latest`: the kit's Node (`ci-env.js`), the scope (`release-push.js`, output `run`), the runners (`ci-os.js`, output `os`).
    - `suite`, one leg per runner (`matrix.os` from `os`, `fail-fast: false`, 60 minutes, bash):
      - git's `core.autocrlf false` and identity before the checkout, the kit's Node, the long-form temp folder on Windows (`ci-env.js temp`);
      - the Node version (`ci-node-version.js`), the repo's `beforeInstall` hooks (`ci-hooks.js beforeInstall`, through `runHooks` in `lib/hooks.js`: the merged settings, only an enabled repo, the context variables, `hooks:` lines, each command folded under `::group::`), the install (`ci-install.js`), its `afterInstall` hooks, the suite (`ci-test.js`, under `xvfb-run -a` on Linux).
    - A `run:` block in the kit's workflows, its actions and the templates holds program starts only, one per line: no `if`, loop, `$(...)`, pipe, `>>`, `||` or `&&`. `test/scripts/ci-workflow.test.js` holds the rule.
    - Every kit script runs on the kit's own Node, never the repo's, which may be older: right after the kit's step, `actions/setup-node` sets up `lts/*`, and a `Kit Node` step keeps its path in `WORKKIT_NODE`.
      - That step is `node <kit>/.github/scripts/ci-env.js node`, which appends `WORKKIT_NODE=<the Node that ran it>` to the file `GITHUB_ENV` names.
      - Each later script's step is `"$WORKKIT_NODE" "<kit>/.github/scripts/<name>.js"`. The `scope` and `suite` jobs each have the two steps.
      - The repo's Node is set up after the `Scope` step, at the version `ci-node-version.js` names; the install, the hook commands and the suite run on it, through PATH. A `workkit` command started inside them runs on PATH's `node`, the repo's, and stops on its floor line where that Node is below the kit's floor (§ The one command).
    - A script hands a step's value to GitHub itself, never through the shell: `appendTo` in `lib/step-value.js` appends its lines to the file a variable names, and a variable naming no file is one `<script>: <name> names no file` line and 1.
      - `GITHUB_ENV`: `ci-env.js node`, and `ci-env.js temp`, the `TEMP=` and `TMPDIR=` lines of the runner's long-form temp folder (`RUNNER_TEMP`), which the `suite` job runs on Windows. Any other word is one usage line and 1.
      - `GITHUB_OUTPUT`: `release-push.js` (`run=true` or `run=false`), `ci-os.js` (`os=<JSON array>`) and `ci-node-version.js` (`version=<answer>`).
    - `ci-os.js [repo]` reads `ci.windows` off the repo's own `.workkit/settings.json` (`repoOwnSettings`, `lib/settings.js`): `["ubuntu-latest"]`, or `["ubuntu-latest","windows-latest"]` with `true`.
      - Its lines lead `ci-os:`, each with exit 1 and nothing appended: the settings file's fault as `repoOwnSettings` says it, `ci in .workkit/settings.json is not an object` (a `null` `ci` reads as absent), and `ci.windows in .workkit/settings.json is true or false, got: <the value as JSON>`.
    - `ci-install.js` starts `npm ci --no-audit --no-fund` with a `package-lock.json`, else `npm install --no-audit --no-fund` with a `package.json`, else nothing and 0.
      - It starts `npm` by name, so PATH's npm runs it, the repo's, and passes npm's exit code on.
    - A newer run on the same pull request cancels the older's legs: the `suite` job's concurrency group holds `matrix.os`, so the legs of one run never cancel each other.
  - A release push runs no setup, install or suite.
    - A `Scope` step right after the kit's Node runs `release-push.js`, which takes no argument and reads `GITHUB_EVENT_NAME` and `WORKKIT_BEFORE_SHA` from its environment.
    - Any event but a push answers `run=true`.
    - For a push it reads the push's `before` from `WORKKIT_BEFORE_SHA` (the step's `env:` sets it to `${{ github.event.before }}`), and fetches that commit when the shallow checkout lacks it.
      - It reads each changed file at both commits through git, so it moves no ref, and needs no `jq`.
      - A version stamp is the commit gate's version-only rule (`isManifest` and `versionOnly` in `hooks/mods/commit-gate/checks.js`), so a release that also moves the dependency pins equal to the version, as a workspace releasing in lockstep does, skips too.
    - The `suite` job runs only on `run=true`, its job `if:` holding the rule for every step.
    - On `run=false` one last step of the `scope` job prints one line saying every change is the CHANGELOG or a version stamp.
  - Its `changelog` job is the CHANGELOG entry format check, its comment saying what a push and a pull request judge.
    - Its one script is `.github/scripts/ci-changelog.js`, on `lts/*`, after a checkout at depth 2 that keeps a pull request's merge commit with its first parent: no `CHANGELOG.md` prints `no CHANGELOG.md, nothing to check` and passes.
    - With `WORKKIT_BASE_REF` set (a pull request, the step's `env:` setting it to `${{ github.base_ref }}`) it runs the linter with `--added-only --base=HEAD^1`, else with `--unreleased-only`, and passes the linter's exit code on.
  - `ci.yml`'s `test` job (`needs: [scope, suite]`, `if: always()`) fans the matrix legs in: every caller reports it as `checks / test`, the one check branch protection requires by name.
    - Its one step's `if:` holds the rule, `needs.suite.result != 'success' && (needs.scope.result != 'success' || needs.scope.outputs.run != 'false')`, and its line is `exit 1`.
    - So it passes for a green suite, and for a skipped suite after a scope job that passed and answered `false`.
  - The reusable `release.yml` places the kit the same way, the commit under test in the kit's own repo, and runs `.github/scripts/ci-release.js` on a full checkout, `GH_TOKEN` the job's token.
    - It takes each `chore(release): <x.y.z>` commit the push brought, oldest first.
      - The range is `before..after` from the event, a merged branch's included.
      - A new branch or a force push reads the pushed commit alone.
    - It also takes every release commit the ship's release wait would wait for that an earlier run never released.
      - Those are the branch's newest, and the ones `ship/releases.js`'s `missingBefore` walk finds below it.
      - Each prints `ci-release: v<x.y.z> has a release commit but no release, so it is released too`.
    - Each with no `Release: none` trailer and no release yet gets `gh release create v<x.y.z> --target <sha> --title v<x.y.z> --notes-file <notes>`.
    - The notes are `ship/releases.js`'s `sectionBody` of that commit's CHANGELOG. None is the ship's own line (`noSection`) and a failed job.
    - gh's stderr is read and written to the job's stderr as it was, on success and on failure.
    - A failed create is `ci-release: gh release create v<x.y.z> exited <code>`, and the job exits with gh's code.
      - Another run that made the release meanwhile is `ci-release: gh release create v<x.y.z> exited <code>, but v<x.y.z> is there now, so it is released` instead, exit 0.
    - A failed create whose stderr holds `HTTP 403` adds two lines when the target's `.github/workflows` differs from the pushed head's (which a target that is the pushed head never does), `git diff --quiet <target> <head> -- .github/workflows` exiting 1:
      - `ci-release: GitHub refuses a job's token a release at a commit that is no branch head or tag when its .github/workflows differs from the branch's (it needs the workflow scope, which no job's token holds)`
      - `ci-release: make it by hand, signed in as a person: gh release create v<x.y.z> --target <sha> --title v<x.y.z> --notes-file <a file holding CHANGELOG.md's [x.y.z] section>`
      - The pushed head is the event's `after` (HEAD when it has none). A release a person makes fires the `release` event itself.
  - A release that job's token makes starts no workflow.
    - So after a create, or on a re-run where a release commit the push brought already has its release, it dispatches.
    - It runs `gh workflow run <file> --ref <the event's repository.default_branch>` for every workflow whose top-level `on:` names both `release` and `workflow_dispatch` (`listensTo` in `ship/triggers.js`).
    - It adds `-f tag=v<x.y.z>` for one whose `workflow_dispatch` declares a `tag` input (`takesInput` in `ship/triggers.js`).
      - The tag is the newest version that run released or found released. Its `ci-release: started` line names the tag.
    - Each is tried whatever the one before answered.
      - A failure is `ci-release: dispatch of .github/workflows/<file> failed: <gh's first stderr line>`.
      - The job exits 1 once every one was tried.
    - It names a workflow on `release` alone in a `ci-release: warning:` line.
  - The heal rewrites the caller whenever it differs, so a hand edit lasts until the next heal (`standards/checks.js`).
- `workkit.js`:
  - Its verbs: `setup [--token | --login | --bot | --home | --cloud]` · `update [--auto]` · `doctor` · `publish` · `brief [--local]` · `log [-n N] [--follow]` · `tower` · `enable` · `decline` · `heal` · `state` · `repos` · `note`.
  - Its test and run verbs: `test [paths] [--filter=<text>] [--pool=<n>]` · `tools` · `prove` · `supervise -- <command>` · `watch [--end] [suite|run|<pid>]`.
  - And: `public intake|mirror|close` · `issue comment|create|edit|close|transfer|ask` · `ship commit|push|merge|release|publish|deploy|items|plan` · `review covers|mark` · `triage mark` · `batch show|add|edit|remove|move|go` · `work show|new|take` · `proof red` · `changelog lint`.
  - Its first line is `#!/usr/bin/env node`, so the Node it runs on is the first `node` on PATH. Giving one at the kit's floor is the machine's job; the kit looks for no other.
    - On Windows cmd and PowerShell reach it through `~/.local/bin/workkit.cmd` (the `workkit.cmd` row), Git Bash through the link.
  - The floor check comes first, in syntax an older Node still reads (`lib/floor.js`).
    - The floor is the root `package.json`'s `engines.node`, 22.22. A Node below it prints `workkit: this Node is <version>; the kit needs 22.22 or newer` on stderr and stops, with no other Node searched for.
    - The code is 2 for `review covers` and `proof red`, whose 1 means stale or green, and 1 for any other command.
    - An engine copied without its kit's root has no `package.json` there, and no floor is checked.
  - Then `main` (`workkit/main.js`) answers the help asked, then runs the list guard, the command log and the route, in that order.
    - The help comes first (`helpAsked`), before the kit is read, so it opens no log, starts no program, calls no `gh` or `git` and reads no stdin.
      - `help`, `-h`, `--help` (`HELP_WORDS`) and no word as the first word print the whole map on stdout, exit 0, whatever follows.
      - `-h` or `--help` (`HELP_FLAGS`) anywhere after a listed command prints that command's entries of the map alone (`usage` in `workkit/help.js`) on stdout, exit 0: `ship plan --help` its one entry, `ship push --help` the stages' entry, `ship --help` every `ship` entry, `setup --help` setup's six.
        - A flag first names no verb: `ship --version 1.2.0 --help` gets every `ship` entry.
      - A bare `help` after a command is a value (a branch, a note, a label), never a help word; a path or note that really is `-h` is written `./-h`.
      - Words after a bare `--` belong to the command they start: `supervise -- npm test -- --help` hands the flag on.
      - A verb the command does not hold asks for no entries: `ship nope --help` gets the route's refusal, exit 1.
    - The guard refuses a first word with no entry in `COMMANDS` (`workkit/command-list.js`) before anything runs, its log included: `unknown command <word>`, an empty line and the map on stderr, exit 1.
    - A command the log names runs again under it as a child (the `lib/command-log.js` entry); a call made inside a logged command is in that log already, and routes here.
    - The route loads each verb's file where it runs it, so one missing file stops only the commands that need it.
  - A program the command starts is its child, started by the running Node (`process.execPath`); its output and exit code are the command's.
    - That is every verb file of a verb with subcommands, `ship/ship.js` for bare `ship` and each stage, `standards.js` for `enable`, `decline`, `heal` and `state`, `tower/start.js`, `prove.js`, `supervise.js`, `watch.js` and `note.js`.
    - A Ctrl-C at the terminal reaches the child too; HUP and TERM are passed on to it; an INT sent to the command's pid alone is not.
  - A verb with subcommands follows one rule: `workkit <verb> <sub>` runs `<verb>/<sub>.js`, as `batch show` runs `batch/show.js` (`workkit/verbs.js`).
    - The one exception is a command with `stages`: bare `ship`, `ship` with a flag first, and `ship <stage>` run `ship/ship.js`, every argument passed on as given (`stagesCall`); `ship items` and `ship plan` are subcommands.
    - An unknown or missing subcommand exits 1 with one line naming the ones there are.
  - A write command runs between its own hooks: `dispatch` wraps its route in `withHooks` (`lib/hooks.js`) for the repo holding the folder it acts on (`commandDir`), once, where its work runs.
    - The event is `wrappedEvent(argv)`'s (`workkit/command-list.js`): none for a read, marker, run or plan command, a verb outside `writes`, or a command with `stages`, whose own program fires its events.
    - Outside a repo the command runs alone, and the hooks' pieces never load.
  - A kit missing one of the command's own files ends with `workkit: the kit is incomplete: <path> is missing` and 1. A program it starts that is missing gives the line of the step that guards it, naming the `.js` file (`site: publish.js is missing at <path>; the kit is incomplete`), else Node's own `Cannot find module` error and 1.
    - A path it cannot read on Windows ends with `unreadPathStop`'s one line (the `lib/platform.js` row) and 1.
    - The programs of each `<verb> <sub>` and of `enable`, `decline`, `heal`, `state`, `prove`, `supervise`, `watch` and `note` are guarded in the routing table: `<verb>: <file>.js is missing at <path>; the kit is incomplete` (`<verb> <sub>:` for a subcommand) as an error, and 1.
  - A reader that closes early (`workkit log | head`) ends the command quietly with 141.
  - The command starts loud whatever its caller set (`WORKKIT_QUIET=0`); `update --auto` quiets itself.
- `workkit/`:
  - CJS, each file one concern, each step `fn(kit, ...args)` answering a number: the step's code, or a count of lines that need attention. Only `workkit.js` and `main.js` end the process.
  - `main.js`: `main(argv)`, the help asked first, then the guard, the command log and the route; `helpAsked(argv)`, the help a call asks for (`''` the whole map, `<command>` or `<command> <verb>` its entries, null none).
    - `dispatch(kit, argv)` is the route alone between a write command's hooks (`withHooks`, above), which the command log runs in its own process for a call it writes no log for (a repo command outside a repo, a log that cannot be made).
  - `kit.js`: `kitOf(overrides)`, the one context every step takes: the variables, the system (`platform`), the home, the engine and the kit's root, the kit's own files, the machine addresses, `interactive`, the secrets' names and bounds, `pagesTimeout`, and `run`, the answers one run carries between steps.
    - Its two millisecond values are read at the start of every command, so a value outside `msOf`'s rule stops any command with its line and 1: `secrets.timeout` (`ghTimeout`, `WORKKIT_GH_TIMEOUT`, 10000) and `pagesTimeout` (`WORKKIT_PAGES_TIMEOUT`, 180000).
    - The home is `machineHome(env)` of `lib/machine-home.js`, the jobs' reading too.
    - The machine folder is `userDir`: `WORKKIT_USER_DIR`, else `<home>/.workkit` (`userDir` of `hooks/mods/log.js`), native. Its `shellExe` (`script-shell.exe`) and `hooksLog` (`hooks.log`) keep that module's spellings, and the roster, the site settings, the state lock, the command logs and `workkit note` read the folder there.
    - `nodeRun(kit, file, args, options)` starts a Node program of the kit with the running Node on this terminal and answers its code; `nodeRead` does the same with its two streams read.
    - `homeVerbEnv(kit)` and `homeRun(kit, args, options)` start a verb of `home.js` in the caller's voice: its stream, its indent and its quiet.
    - `missingLine(step, file)` is the line a step prints for a program of the kit that is not there: `<step>: <file name> is missing at <path>; the kit is incomplete`. `homeMissing(kit, step)` is that line for `home.js`.
    - `flagged(code)` is a step's code as one count.
    - A program's output as a shell's `$(...)` takes it, its trailing newlines dropped, is `chomp(text)` of `hooks/mods/text.js`.
  - `command-list.js`: `COMMANDS`, the kit's one list of its commands, each `{ command, permission, verbs?, stages?, event?, writes? }` with a permission of `allow`, `ask` or `none`, and its readers.
    - A command whose verbs share its permission lists them in `verbs` (`batch`); a command whose verbs each need their own permission is one entry per verb, `<command> <verb>` (`ship deploy`).
    - `stages` is the ship's `STAGES` on its `STAGES_COMMAND` entry, both from `hooks/mods/stages.js`; `event` names a write command's `<Name>`, its `before<Name>` and `after<Name>`, joined to each `writes` verb of an entry with `verbs` (`Issue` and `comment` give `IssueComment`).
    - `commandsWith(permission)` answers that permission's commands in the list's order, never reading `verbs`; `commandListed(word)` whether an entry's first word is `<word>`.
    - `commandVerbs(word)` answers the `verbs` of the entry whose command is `<word>`, else its `stages` then the second word of each entry whose first word is `<word>`, in the list's order (`ship` gives its six stages, `items` and `plan`); none for a command with neither.
    - `verbCommands()` answers the first words that have verbs, in the list's order. The route reads verbs through these two and the command log through `commandVerbs`, so no other file reads an entry's shape.
    - `eventName(prefix, word)`, `commandEvents()` (every `<Name>` a command fires, which `EVENTS` in `lib/hooks.js` derives from), `stagesCall(argv)` (whether a call runs the stages program, `hooks/mods/stages.js`'s, which the `$.workkit` noun answers too) and `wrappedEvent(argv)` (the `<Name>` the router wraps a call in, or null).
    - It requires only `hooks/mods/stages.js`, so the guard reads it before any other piece loads.
    - The ship is one `allow` entry with its `stages`, so one rule, `Bash(workkit ship:*)`, covers every stage, `ship items` and `ship plan`; `ship deploy` is an `ask` entry of its own, whose rule beats it.
    - A new command needs its entry here, or the guard refuses it.
    - A new verb of a command with `verbs` is typed in that entry's `verbs`; a new ship stage is a `STAGES` word; a new `ship` or `proof` subcommand is its own entry, `<command> <verb>`.
      - Then its file and its help lines are written; `test/scripts/command-names.test.js` names each doc line still missing it.
  - `help.js`: `HELP`, the map, and `usage(stream, command)`: the whole map for `''`, else that command's entries; it throws for a command the map has no entry for.
  - `verbs.js`: `route(kit, verb, args)`, the routing table of every command that hands its whole run to a program of the kit: the commands with verbs (bare `ship` and each stage `ship/ship.js`), `tower`, `enable`, `decline`, `heal`, `state`, `prove`, `supervise`, `watch` and `note`; `commandDir(verb, args)`, the folder a command acts on (a standards verb's first argument, else this folder).
  - `repos.js`: `workkit repos`, each opted-in repo on this machine's roster (`rosterRoots` in `lib/settings.js`), one absolute path per line in the roster's order on stdout; it reads only and fires no hook. A roster that does not parse is one stderr line and exit 1. No hook runs it: it is the listing a person or agent asks for.
    - Its table of the commands with verbs (`SUBCOMMANDS`) is read from `COMMANDS` (`verbCommands`, `commandVerbs`), so no verb is typed in it.
  - `links.js`: the pointers the command keeps on the machine, and `machineLinks`, the one order `update`, the wizard and `setup --cloud` make them in.
    - That order is the engine's address (`standards.js --engine-link`, its lines re-said), the `workkit` command and its PATH line, on Windows `workkit.cmd`, the `gh` shim, npm's `script-shell`, then the kit's allow and ask rules (`keepAllowRules` in `allow.js`).
    - `linkCommand(kit)` is the command link alone, which `standards.js --command-link` runs; `renderCmd(template, { engine })` is `workkit.cmd`'s text.
  - `npm-shell.js`: npm's `script-shell` pointed at the kit (`scriptShell(kit, mode)`), the Windows executable built from `script-shell.cs` (`scriptShellExe`), and `windowsPath(p)`, a path's Windows form.
  - `allow.js`: the kit's allow rules (`ALLOW_RULES`, at `permissions.allow`) and ask rules (`ASK_RULES`, at `permissions.ask`) in the global `~/.claude/settings.json`, setup's step (`keepAllowRules`) and doctor's lines (`reportAllowRules`).
    - `ALLOW_RULES` is `Bash(workkit <command>:*)` for each `allow` entry of `COMMANDS`, and no other rule: the kit keeps no git, gh or npm rule, and the ship's writes run through its own verbs; `ASK_RULES` the same for each `ask` entry. A `none` entry gets no rule.
  - `schedule.js`: the 9am schedule's drift (`cronDrift`), its update (`updateCron`) and its first install (`installCron`), through `jobs/install.js`.
  - `install.js`: the plugin, the gh login and its account (`ghAccount`, `gh api user`, the command's one reader of it), the tower pointer, this repo's state and its opt-in offer.
  - `git-identity.js`: a cloud session's git identity (`gitIdentity`), set in git's global config to the gh login's account (`accountIdentity`, its name and GitHub noreply address) whenever it is Claude or unset ([`docs/cloud.md`](../docs/cloud.md) § Git identity in a session).
  - `site.js`: the publish question and the domain, and `settingsOf(kit)`, the machine settings file's path, which the token handover names too.
  - `token.js`: the token handover (`handoverToken`).
  - `secrets.js`: the cloud brief's secrets ([The cloud brief's secrets](#the-cloud-briefs-secrets)).
  - `pty.js`: `runUnderPty(kit, command, capture, stdio)`, a command under a pseudo-terminal for the token mint (below).
  - `mint-pty.exp`: the Expect script that pty runs the mint under at a terminal.
  - `identity.js`: the bot identity's sign-in and install steps and doctor lines.
    - It asks through `askYes`, opens the install page through `openUrl` and waits through `poll` (`lib/flows.js`).
  - `setup.js`: the wizard, its flags, its `--cloud` form, the home steps, the git hooks line, and `cloudNa`, the not-applicable line `update` and `doctor` print too.
  - `update.js`: `update` and `update --auto`.
  - `doctor.js`: `doctor`, every report in its order under its four sections, and the closing line; `doctor-machine.js` holds its checks of this machine (the home variables' among them, `reportHomes`), `roster.js` the roster's line.
  - `commands.js`: `publish`, `brief`, `test` and `tools`, each handing its run to a program; `tools` runs the kit's own `packages/core/bin/workkit.js`.
  - `log.js`: `log`, the hooks log's last 40 lines, or `-n N`, and `--follow` printing each line added after.
    - It prints one skip line when there is no log yet.
- `lib/`:
  - Every file is Node; git's hooks, the `git` shim and npm's script shell load none of them, each its own shell alone.
  - `runs.js` is the Node home of a detached run (with `run-lock.js`, `lock.js`, `attach.js` and `detach.js`).
    - `supervise.js`, `prove.js`, `script-shell.js` and the CI watch (`ship/watch.js`) call its `run` in process.
    - `watch.js` calls no `runs.js`: it reads and follows a run through `attach.js`, `run-lock.js` and `run-paths.js`, and saves it through `saved-runs.js`.
  - `command-log.js` is the command's, with an entry of its own.
- `lib/floor.js`:
  - The kit's one Node floor: the root `package.json`'s `engines.node`, 22.22, the `engines` floor of `packages/core/package.json` too. No shell file holds the number.
  - `floorOf()` is `[22, 22]`, and null for an engine copied without its kit's root; a `package.json` that names no floor throws.
  - `floorLine(version, floor)` is the line a Node below it gets, `workkit: this Node is <version>; the kit needs 22.22 or newer`, else `''`. `floorCode(argv)` is the command's code (the `workkit.js` entry).
  - It is written in syntax an older Node still reads, so the line prints there.
  - Each program the machine starts checks it as its first code, ahead of every other `require`, when it is the program started.
    - `workkit.js`, `standards.js`, `publish.js`, `morning-task.js`, `jobs/morning.js`, `tower/start.js` and `githooks/judge.js` print the floor line on stderr and exit 1 with nothing else done (the command with `floorCode`'s code).
    - `identity/shim.js` and `script-shell.js` do more below the floor: their entries.
  - No program looks for another Node: each runs on the first `node` on PATH, or on the Node that starts it. Giving one at the floor is the machine's job.
  - `lib/attach.js` reads it too, for whether its painter can load.
- `lib/run.js`:
  - CJS, requiring nothing beyond Node.
  - workkit-core ships it as `workkit-core/run`; its prepack copies it to `run.cjs`.
  - `spawnSync`, `spawn` and `execFileSync` take `child_process`'s arguments and give its results and errors.
    - Off Windows they are its own calls.
    - `spawnSync` and `execFileSync` default `maxBuffer` to `MAX_BUFFER`, 64 MiB, the kit's one cap on a program's output; a caller's own `maxBuffer` wins, and no kit caller passes one.
    - Output past the cap fails the run (`ENOBUFS`), never cut quietly; `lib/io.js`'s `run` answers that as a failed run, exit code 1, as the engine's `run` answers a cut one (`docs/hooks.md` § The hooks module).
  - `onPath(name, { platform, env })` is the engine's one `command -v`: the program a bare name names on PATH, null when none. On Windows it is the launch's own search below; elsewhere the first executable file.
    - The suites have their own, the test library's `onPath` (`packages/core/test/lib/on-path.js`).
  - `keyOf(env, name)` is the key `env` holds `name` under in any letter case, the first in sorted order, undefined when none: how `enterMachine` (`jobs/lib/machine.js`) writes the PATH Windows spells `Path`.
  - On Windows `launchOf(cmd, args, options, { platform, parentEnv })` answers the real launch `{ file, args, options }`.
    - A bare name is searched on the given env's PATH (else the parent's) dir by dir, each entry trimmed of its quotes.
    - It tries the name, then `.exe`, `.com`, `.cmd`, `.bat`.
    - An extensionless file counts only when its first line starts `#!`.
    - A `#!` naming node (`#!/usr/bin/env node`, or a path ending `/node` or `/node.exe`, in any letter case) runs under `process.execPath`.
    - Any other runs through Git Bash. The script path comes first either way.
  - Git Bash is found as `script-shell.cs`'s `FindBash` finds it.
    - It is the first `bash.exe` on PATH outside `%SystemRoot%` and `%LOCALAPPDATA%\Microsoft\WindowsApps` (by prefix, any letter case), where WSL's live.
    - Else it is `..\bin\bash.exe` beside the first `git.exe`.
  - With Git Bash found nowhere, a bare name's `#!` hit is passed over for the next candidate.
    - But `bash` itself, or a `#!` file named by path, fails loudly naming Git Bash, its code `ENOENT`.
    - `launchOf` throws it.
    - `spawnSync` answers child_process's own result for a start that failed: the error in `error`, `pid` 0, `status`, `signal` and `output` null.
    - `execFileSync` throws it with that result on it, as child_process does.
    - `spawn` hands back a child that emits it.
  - A `.cmd` or `.bat` runs through `ComSpec` as `/d /s /c "<line>"`.
    - The program is unquoted. Every `()][%!^"<>&|;,*?`, backtick and space in it is escaped with `^`.
    - That is because an escaped quote opens no quoted run, and a space would split the command word (`C:\Program Files`).
    - Each argument is quoted, then every `()%!^"<>&|` in it is escaped with `^`.
    - So an argument can neither end early nor chain a command.
  - An npm cmd-shim (a `.cmd` under `node_modules\.bin`, cross-spawn's rule) or a file named `npm.cmd` or `npx.cmd` in any folder and any letter case (together `NPM_CMD_SHIM`) gets each argument's escaping twice.
    - Its `%*` parses the line again. Any other `.cmd` or `.bat` gets it once, since a batch file that reads `%1` itself would see the extra carets.
  - Every argument and the program name (`argv0`, unless the caller passes one) go through `windowsQuoted`, verbatim.
    - So Git Bash never globs or splits one.
  - A given env lacking one of `WINDOWS_KEPT` takes it from the parent.
    - Those are `ComSpec`, `SystemRoot`, `PATHEXT`, `TEMP`, `TMP`, any letter case.
  - A name the env spells in more than one case (`Path` and `PATH`) is read under the key Node hands the child, the first in sorted order.
  - A name found nowhere is left as given, so the start fails with ENOENT.
  - The platform is read once at load, so a test that fakes `process.platform` never hands a real program the win32 launch.
  - Every shipped file that starts a program requires it, or is handed its starter by a caller that does (`ended` in `lib/proc-state.js`).
  - `test/scripts/run-home.test.js` fails any other `child_process` import but two and a list:
    - the published workkit-core runner's `packages/core/test/run.js`, for one reason: the fork of its suite workers, which run.js does not have;
      - its `packages/core/test/lib/spawn.js` starts through run.js, which `kit-module.js` loads: the kit's file in the kit's checkout, else the packed `run.cjs`;
      - its `packages/core/test/lib/workspace-packages.js` starts each workspace package's `npm` through the starter `packages/core/test/run.js` hands it, so it imports none;
    - the runner's `packages/core/test/lib/stdout-guard.js`, for one reason: it wraps the starters of `child_process` and starts no program;
    - the root `test/` files still on the check's list, which only shrinks.
    - A type-only import (`import type ... from`) loads nothing, so the check passes it.
- `lib/tree-hash.js`:
  - The hooks module reads the records through `hooks/mods/suite.js`, and takes a tree id through `node lib/tree-hash.js`, the index's with `-i` as its only flag, with no bash between.
  - The one home of the tree ids the records hold, CJS: `treeId(root, pkg)` and `indexTreeId(root)`, which `script-shell.js` and `prove.js` require, and beside them `copyIndex(root, dir)` and `writeTree(root, index)`, which `prove.js` requires.
  - `node tree-hash.js <root> [<pkg>]` prints the working tree's id, or a package's own.
    - It runs `git add -A` into a scratch index in a new temp folder, removed after.
    - That index is seeded from a copy of `<git dir>/index`, never `$GIT_INDEX_FILE`, its times kept, since git's racy check reads them: a file edited in the index's own second is re-hashed.
    - So untracked files count, and ignored ones never. Only changed files are re-hashed, and the real index is never touched.
    - Then `.workkit` is dropped from the scratch index (`git rm -r -f --cached`), and the `write-tree` taken.
    - So a write under `.workkit/` (a log, a marker, `settings.json`) never re-keys a record.
  - A package's id also drops each folder `excludedFor` in `lib/workspaces.js` answers: the workspace packages it neither holds, sits in nor depends on.
    - `.` or no `<pkg>` is the whole tree, and so is a workspace read that fails, said in its `workspaces:` line.
    - Which packages it leaves out, so which code the id covers, is the id rule in `docs/hooks.md` § `safety:proof-guard`, its package id bullet.
  - `-i` is the real index's id the same way, from a scratch copy of it.
    - `copyIndex(root, dir)` is that copy alone, at `<dir>/index`, its path answered; it honours `$GIT_INDEX_FILE` in a commit hook, absolute or from the root.
    - `writeTree(root, index)` is the tree of that index less `.workkit`, the file rewritten. `prove.js` takes the copy's whole tree and the record's id through the two.
  - The id goes to stdout. A call it cannot answer exits 1 with nothing there: `tree-hash: a repo root is required`, `tree-hash: -i takes no other flag or package`.
- `lib/records.js`:
  - The records' rules in `hooks/mods/suite.js` bound to the disk, CJS, the way `lib/settings.js` binds the settings loader.
  - The suite record's first line is the `git write-tree` id of the tree its writer proved, less `.workkit/`.
    - Its second line is `ms=<n>`, the wall time in milliseconds of the run that wrote it (`suiteRecordText`). The gate holds it against `tests.budget`.
    - Every read matches the first line alone, so a record with no second line still proves its tree.
    - It lives in `~/.workkit/markers/claude-suite-marker/<sha1 of the repo root>` (`suiteRecordPath`, through `markerPath` in `hooks/mods/markers.js`).
    - `writeSuiteRecord(root, tree, ms)` writes it afresh; an empty tree is refused, nothing written.
  - The package record is its sibling: the packages a green `npm test` other than the bare root run proved.
    - It has its own file, `~/.workkit/markers/claude-package-marker/<sha1 of the repo root>` (`pkgRecordPath`), never the suite's.
    - It holds one line per package, `<id> <pkg>`: the package folder relative to the root (`.` for the root), after its own tree id hashed before the run.
    - `writePkgRecord(root, tree, pkg)` works under the record's lock, `<record>.lock`, taken by `takeLock` in `lib/lock.js` (the folder, then its tagged `claim` create-only).
    - It keeps every line whose package is not `<pkg>` and appends `<tree> <pkg>` (`pkgRecordText`), moved onto the record from `<record>.tmp.<pid>`, so overlapping package runs each keep their line.
  - Each write sweeps the markers folder, removing every regular file one folder under it older than 7 days (`sweepMarkers` in `lib/lock.js`); a lock folder there is left alone.
    - The package record sweeps before its write; the suite record after it, through `writeMarker`.
  - `suiteHolds(root, tree)` and `pkgHolds(root, tree, pkg)` are the reads, through `suiteProved` and `pkgProved`; a record that cannot be read reads as no record.
  - The suite record is the engine-agnostic contract between whatever runs a repo's root suite and the gate.
    - It has two writers. `script-shell.js` is npm's adapter, recording the working tree a root run started on.
    - `prove.js` records the index's tree, proved in a copy.
    - Each writes the id it hashed BEFORE the run, and only when the tree hashed after the run is the same, so an edit made while it runs is never proved.
    - Neither writes a record for a run with `CI` set, the rule `docs/project-state.md` § The proof states.
    - Its readers are `safety:commit-gate`, through `suiteProved` in `hooks/mods/suite.js`, and the full-suite hold (`lib/hold.js`), through `suiteHolds`: the hold with the working tree's id, or the real index's for `workkit prove`.
  - `script-shell.js` is the package record's one writer; `safety:proof-guard` is its one reader, at the flip to `status:qa`, through `pkgProved` in `hooks/mods/suite.js`.
- `lib/proof-dir.js`:
  - `proofBase()` is `proof/` in the kit's cache folder (`cacheDirOf` in `hooks/mods/log.js`), `~/.cache/workkit/proof`, where every proof run folder lives.
    - `HOME` moves the cache folder; `WORKKIT_USER_DIR` does not, since on a machine where `~/.workkit` is a link into a repo a copy under it would sit inside that repo.
  - `proofDir()` makes a new run folder, `<proofBase>/<id>` with `<id>` six random characters, and answers it; null when none can be made.
    - `workkit prove`, `workkit proof red` and the ship's publish (when the folder differs from HEAD) each make theirs through it, so `HOME` moves the copy and `TMPDIR` does not.
    - The copy's path stays short (43 bytes under a default macOS home) and has no crowded parent.
    - It first removes each run folder there last changed more than a day ago, through `removeCopy` (`lib/remove-copy.js`), every link in it unlinked first, since no system cleaner reaches the cache folder.
    - So a run folder a run kept for a link that would not unlink is retried a day on; the prune of any later `worktreeRemove` in that repo drops its worktree entry once it is gone.
    - One holding `live` is left: a `--live` run that could not restore keeps the live files there. A run that put every live file back removes its `live/`, so a folder it kept for a stuck link is retried too.
    - One it cannot remove is left, and never fails the run; a removed copy's worktree entry is left for that prune.
  - `proofHome(dir)` makes `<dir>/home`, the home `workkit prove` hands its suite and `workkit proof red` its copy's command, so a tool that finds its machine state through the home reads and changes the run's; null when it cannot be made or seeded.
    - It holds only a copy of git's user-level config, each part when present: `<home>/.gitconfig`, and, with `XDG_CONFIG_HOME` unset or empty, `config`, `ignore` and `attributes` of `<home>/.config/git`, the home being the caller's (`homeOf`).
    - Each is copied with every link followed, so a `git config --global` write in the run lands in the copy, never through a link into the caller's file. A file an `[include]` names is not copied; git skips an include it cannot find.
    - A caller with no `.gitconfig` gets an empty one there, since git sends a global write to `.gitconfig` whenever it exists and else to `$XDG_CONFIG_HOME/git/config`, the caller's own file.
    - Why git's: the copy was filled by git's ignore rules as read under the real home (`fillIgnored`), so git in the copy sees the tree the copy was made from. No gh login, npm config, Claude or other tool state is seeded.
  - `proofEnv(env, home)` is that command's environment, pure: `HOME` and `USERPROFILE` both `home` on every platform, `WORKKIT_USER_DIR` and `WORKKIT_CLAUDE_HOME` removed so each falls to its place under it, every other variable the caller's.
    - So every program that finds its machine state through the home reads the run's (gh, npm, Claude Code, the kit's machine folder, a tool's own list under `~`).
    - A variable the caller set that names a login or a place (`GH_TOKEN`, `GITHUB_TOKEN`, `GH_CONFIG_DIR`, `XDG_CONFIG_HOME`, a tool's own) still reaches the command: the kit names no other tool's variables.
    - A test that reads the owner's machine sees an empty home there, as on a fresh machine, and skips or fails by its own rule; the folder's own `npm test` still runs it against the real home.
- `lib/tree-copy.js`:
  - The Node home of a tree copy, CJS, which `lib/snapshot.js`, `prove.js`, `proof/place.js`, `proof/red.js`, `ship/publish.js` and `publish.js` share; its removal is `lib/remove-copy.js`'s.
  - `copyTree(src, root, dest, only)` copies every entry of `src` but `.git`, or only the paths in `only` whose parent `dest` holds.
    - It leaves out each package's `node_modules` the live repo `root` holds (`heldModules`) and the kit's paths inside it; the list and the walk: `../docs/hooks.md` § Platforms.
    - Every entry it copies whole goes through `copyEntry`, on every platform; what is kept and what is not: `../docs/hooks.md` § Platforms.
  - `copyEntry(from, to)` copies one entry in Node, the one copy the kit has, starting no program. `proof/place.js` copies its paths through it too.
    - A folder is walked, then its mode and times are set.
    - A file is cloned where the file system has clones (`COPYFILE_FICLONE`), else copied, its mode and times kept.
    - A link (a dangling one too) is made again as a link and never followed, its type set, never guessed: a junction for a folder with an absolute target, else a folder link, else a file link.
    - A FIFO, a socket and a device are left out. Owner, extended attributes and hard links are not carried.
  - `fillCopy(src, root, dest, only)` is that copy, then each package's `node_modules` the live repo holds made a real folder wherever the copy holds its parent and lacks it.
    - Each live entry is linked in absolutely; a workspace link points at the same path inside the copy; a scope folder and `.bin` are filled one level down.
    - On Windows a folder's link is a junction, which needs no privilege.
  - `heldModules(root)` is each package's `node_modules` that exists: one beside a `package.json` git lists, tracked or untracked and not ignored, outside every `node_modules`.
  - `worktreeAdd(root, dest)` adds a detached worktree of HEAD with nothing checked out, tried three times a second apart against a racing add or prune.
  - `checkOut(copy, tree)` checks a tree or commit out into a worktree the add left empty (`read-tree`, then `checkout-index -a`); false when either fails, git's words on stderr.
  - `fillIgnored(root, dest)` fills the copy from the live repo with only the paths an ignore pattern matches there, through `fillCopy`, so an untracked or unstaged file stays out; none fills nothing.
    - It lists them with `status --ignored=matching`, never refreshing the index, and throws `could not list the gitignored files of <root>` when git cannot.
    - A failed fill throws `could not fill the copy's gitignored files from <root>`, the fill's own words its `cause`.
    - `prove.js`, `ship/publish.js` and `proof/place.js` (`headPlace`) fill their copies through it.
  - `worktreeRemove(root, dest)` unlinks every link in the copy first (`dropLinks`), never entering one, then removes it through git, else removes the folder (`removeCopy`); false when git's removal and the prune both fail.
    - It prunes the list either way, so the entry of a copy kept earlier that the run folder sweep has removed since goes too.
    - A link that will not unlink throws `could not unlink <path> in the copy` (`StuckLink`), having run no git and removed nothing: the folder and its list entry stay for the caller to keep.
  - `stillListed(copy, root)` is the line for a worktree git still lists after its removal, `git still lists the removed worktree <copy> (run git -C <root> worktree prune)`, both paths as the caller prints them; `removeRun` and `proof/place.js`'s worktree restore say it.
  - `removeRun(root, { tmp, copy }, say, spell)` is a run's end, the one `prove.js`, `proof/red.js`, `ship/publish.js` and `publish.js` share: the worktree removed (`worktreeRemove`), then its run folder (`removeCopy`), either null when there is none.
    - A worktree git still lists says its `stillListed` line through `say`, the command's own voice and stream.
    - A link that will not unlink keeps the run folder, removing nothing past it, and says its kept line (`StuckLink`'s `kept`); `spell` prints both paths the command's way.
- `lib/remove-copy.js`:
  - The one recursive removal of a folder that may hold links, CJS, a leaf requiring only `lib/read.js`, so `lib/snapshot.js`, `lib/proof-dir.js` and the tower sync (`home/seed.js`) remove a folder without `lib/tree-copy.js`.
  - `removeCopy(dir)` removes a folder, every link in it unlinked first; a missing folder is no failure, and a link that will not unlink throws, the folder left in place.
    - Its callers: `worktreeRemove` and `removeRun` (`lib/tree-copy.js`), the second for each run folder and the dashboard publish's worktree; `lib/snapshot.js` for every snapshot and sibling; `lib/proof-dir.js` for every old run folder.
    - And `proof/place.js` for each path it clears and the `live/` a restore emptied, the dashboard publish's fresh temp folder and mirror (`publish.js`), and the tower sync's retired folders (`home/seed.js`).
  - `dropLinks(at)` unlinks every link at or under a path, none entered; a path that is itself a link is unlinked alone, never read.
  - `StuckLink` is the throw of a link that will not unlink: `could not unlink <path> in the copy`, `at` the link, its `cause` the unlink's error.
    - `kept(dir, spell)` is the line a command says for the folder it keeps, in its own voice: `<voice>: could not unlink <path> in the copy (<code>); <run folder> is kept`, `<code>` the cause's (`EACCES`, `EPERM`, `EBUSY`), both paths as `spell` prints them (as given without it).
  - Each throws its step's own words, which its caller puts in its line.
- `lib/snapshot.js`:
  - The red-proof snapshot, CJS, as exports (`take`, `add`, `stale`, `drop`, and `workingPaths`, the working diff's list) and as the command `workflow:snapshot` runs: `node snapshot.js take <root> [issue]... | add <root> <issue>... | stale <root> [repo] | drop <root>`.
    - `workingPaths` has two callers beside the snapshot's own: `proof/red.js` and `review/covers.js`.
  - Its folder is `snapshotPath` in `hooks/mods/snapshot.js`, keyed by the root as git's top level spells it; what each mode does: `../docs/hooks.md` § `workflow:snapshot`.
  - Exit codes: the step's own; `stale` 0 stale, 1 live, 2 when `gh` cannot answer (`buildingList` in `hooks/mods/gh.js`); 64 with a `snapshot:` line for a usage fault; 129, 130 or 143 for a `take` ended by HUP, INT or TERM.
- `lib/workspaces.js`:
  - A library, CJS, with no command form: `lib/tree-hash.js` requires `excludedFor` for a package's id.
  - `packageGraphOf(root)` is `[{ name, dir, deps }]`, one entry per workspace package.
    - `dir` is relative to the root, from the root `package.json` `workspaces` expanded in one call of `lib/expand-workspaces.js`'s `expandWorkspaces`.
    - `deps` is the workspace package names its `depNamesOf` reads across the dependency fields.
    - No `workspaces` field is `[]`.
  - `npm query .workspace` is never used: it answers `[]` until `npm install` has run.
  - `excludedFor(root, pkg)` is the `dir`s of the workspace packages outside `pkg`'s own id, the code it can see, sorted.
    - The rule: `docs/hooks.md` § `safety:proof-guard`, the package id bullet.
    - A `pkg` that is no workspace package (a `functions/` folder) is read by its own `package.json`'s dependency fields.
    - `.` is `[]`.
  - Anything the plan refuses is `[]` and one stderr line, `workspaces: <plan.js's message>; <pkg> keyed to the whole tree`.
    - The plan refuses with `PlanError`: a pattern it does not expand, a `package.json` that does not parse.
- `lib/expand-workspaces.js`:
  - CJS, requiring nothing beyond Node, so workkit-core can ship it: its prepack copies it in as `expand-workspaces.cjs`, as it does `lib/run.js` and `lib/proc-state.js`.
  - `expandWorkspaces(root, workspaces, notes)` is the absolute workspace package folders: a literal folder, or `dir/*`'s folders that hold a `package.json`.
    - A `dir/*` that matches nothing pushes a `publish-plan:` note onto `notes`.
    - Any other pattern, and a literal package with no `package.json`, throw `PlanError` with the plan's own line.
  - `ship/plan.js` and `lib/workspaces.js` load it, and workkit-core's runner reads a root's workspace packages through it (`docs/tests.md` § The kit's runner).
  - `patternShape(pattern)` is what one pattern means, `children` (`dir/*`), `folder` or `other`, and `workspacePatterns(value)` the patterns a `workspaces` value declares; `expandWorkspaces` and `safety:release-taken` (`hooks/mods/release-taken.js`) both read through them.
  - `ROOT_PACKAGE` is `WORKKIT_ROOT_PACKAGE`, the one name of the mark the runner sets on each workspace package's `npm test` and `script-shell.js` reads, so a package a root run started saves no run of its own.
- `lib/hold.js`:
  - The full-suite hold, CJS, required in process by `script-shell.js` and `prove.js`, so neither starts a shell for it.
  - It is the rule of the spec's § The proof run where the root suite runs, never read off a command's text.
  - `suiteHold(root, readTree)` resolves true to run and false to refuse, the reason on stderr as `suite-hold:` lines.
    - `script-shell.js` asks it on the bare root run with `treeId` (the working tree).
    - `prove.js` asks it with `indexTreeId` (the real index).
    - `readTree` is called only once the run is judged, each before its CHANGELOG check and its detach.
    - So a refusal runs no suite and writes no record, and its caller exits 1.
    - On the script shell's path a root `pretest` has already run, since npm runs it first through `exec sh`.
  - A reader that answers no id, or throws, skips the proved-tree check with one stderr line, never a judgment of an empty tree:
    - `suite-hold: the tree could not be hashed, so the proved-tree check did not run; the building hold still judges`.
  - It judges only where `sessionJudges(env, settingsText)` (`hooks/mods/gate.js`, the session rule the shims and git's hooks share) says a Claude session's checks rule:
    - `CLAUDECODE=1` (a Claude session; the owner's terminal is never judged);
    - `WORKKIT_HOOKS_OFF` is not `1`;
    - and `<root>/.workkit/settings.json` opts the repo in (`settingsOptedIn`).
    - Every other run goes on, with no `gh` call.
  - Both gates are read from the run's own environment, which whoever runs npm sets per command.
    - So `WORKKIT_HOOKS_OFF=1` there is a per-run escape the owner uses, never an agent.
  - Then, in order:
    - A tree the suite record already holds (`suiteHolds` in `lib/records.js`) refuses with `suite-hold: this tree is already proved:`.
      - It names the record's path (`suiteRecordPath`) and asks for the narrowest test.
    - A root with no remote gh acts on (`ghRepoSlug` in `lib/repo.js`) runs, with no `gh` call.
    - One `gh issue list --state open --label status:building` from the root (`buildingList` in `hooks/mods/gh.js`, read by `issuesAt` in `hooks/mods/proof.js`) refuses when it lists any issue.
      - The line is `suite-hold: the full suite runs once, at the commit, once no item in the tree is still building;`.
      - It names each issue as `#N (status:building)`.
      - It says that work has to finish (tests green, its `Proof:` comment, its own park), or move to `status:blocked` when it stops to wait on the owner.
      - It rules out a label that is not true, `WORKKIT_HOOKS_OFF` and a cleared `CLAUDECODE`.
      - It asks for the narrowest test.
    - A `gh` that is missing or cannot answer lets the run go, with one `suite-hold:` note on stderr naming why: gh's first stderr line, `gh returned nothing`, or `gh's answer did not parse`.
  - The stage label alone holds a run, never `agent:claimed`, since an `agent:ok` item keeps that claim through the park.
  - Every run is judged by the root it runs in, which npm has already resolved.
    - A `cd`, `--prefix` or `-w` lands it in its own repo.
    - So a repo that never opted in is never judged.
  - Not held:
    - a run of the root script's text that skips npm (it writes no record either);
    - a machine whose npm is not wired to the wrapper (the commit gate refuses its code commits).
- `lib/body.js`:
  - `bodyEnd(prefix, cleanup)` sets a detached Node body's end, CJS.
    - After the call the process always prints `<prefix>: exit <code>` as its last line, `cleanup` run before it.
    - A HUP, INT or TERM ends nothing at once: the body ends as it would once its command has ended, with the first signal's code, 129, 130 or 143 (`signalCode` in `lib/detach.js`).
    - It answers an `AbortSignal` aborted at that signal, so a body starts no command after it.
  - `endTraps()` is those traps alone, `{ stop, code }`: `stop` aborted at the first signal, `code()` its code or null. `bodyEnd` and `script-shell.js`'s run under a supervisor set them through it.
  - `unfinished(done, log, prefix)` is whether a run's answer is no answer: not interrupted, and a non-zero code the command never recorded, or one the log's last line does not carry as `<prefix>: exit <code>`. The CI watch (`ship/watch.js`) and the ship (`ship/ship.js`) exit 4 on it.
- `lib/runs.js`:
  - A detached run, CJS. In process, `run(job, { launch, endRun })` takes `{ log, lock, root, argv, start }` (`start` a test run's alone) and resolves `{ rc, held, code, look, int }`: the exit code, a live holder's pid with 3, the code the command recorded, a look, an interrupt. `supervise.js`, `prove.js`, `script-shell.js` and `ship/watch.js` call it so.
    - Its `rc`: the run's own code; 125 on a look; 130 on an interrupt; 3 with `held` set for a live holder; 1 when the lock or the run cannot be made.
  - `run` takes `<lock>` (`takeRunLock`), with the supervisor's pid written inside as `pid` (`writePid`).
    - The tag's pid is this Node process's own and the pid file's the supervisor's, each as Node reads it, so on Windows a Windows pid with no Git Bash translation.
    - Until the supervisor's pid is written, a HUP, INT or TERM retires the lock by its mark (`retireLock`), no pid in it yet, and ends the process 129, 130 or 143, so the next call takes it at once. An INT ends it only once `run` has handed its caller `int`.
    - It launches through `node detach.js` in a process of its own, passing `--root` on, so the run is checked, with `WORKKIT_RUN_LOCK` set to `<lock>` so the run's own command inherits it.
    - That launcher is gone once it printed the supervisor's pid, so the supervisor has no live parent: no end of a process tree by parent links (a tool cutting off the call, `taskkill /T`) reaches the run through this call.
    - A launch that fails (a bad `tests.check` is 2) retires the lock by its mark, prints `detach: could not start <cmd> (log <log>)` and answers the launcher's code.
    - Then it attaches (`attachRun`) from the log's first byte, whose answer is its own.
    - Once the pid is written, a HUP or TERM ends only this call: the run goes on to its done file, and the lock stands until a later call finds it over.
  - INT, a human's Ctrl-C on the call that started the run, ends the whole run and answers 130 with `int` true.
    - The tail stops; the end request is written and waited on (`askEnd`), so the supervisor ends the run's processes, a child in its own session included, and the log ends with its request line.
    - Once the done file holds a code, it leaves the record, so a second call attached to the run gets 143.
    - A run still going when the wait runs out is ended by process group (`endRun`).
    - Then it drops the lock, unless that end failed: the run still goes, so its lock stays.
  - Under a supervisor already (`WORKKIT_SUPERVISED=1`, which `detach.js` sets), `run` starts no second supervisor: it runs `<cmd>` in the foreground (`runForeground`), its code in `code`.
  - A test run's job also names its id, `start`, the one `launchSaved` (`lib/saved-runs.js`) hands it: the root suite's, a narrowed run's and `workkit prove`'s.
    - Once the lock is taken, before the log is written, the run a cut-off call left on it is saved under the id recorded beside the lock (`saveLeft`).
    - Once the run launches (its pid written, or the foreground run's lock taken), its own id is recorded there (`markStart`), so whichever call reads its end saves it.
  - It also exports `endOnInt(lock, pid, { endRun })`; the launcher and the end of a run's processes are injectable, the real ones by default.
- `lib/run-paths.js`:
  - The repo's log folder is `logs.dir`, a path from the root, default `.workkit/logs` (`logDirOf` in `hooks/mods/settings.js`, which the commit gate reads too, so the gate's bounce names the same `suite.log`).
    - Each `.` and `..` in it is walked, so `./logs/` reads as `logs`, and `.` is the root itself; an empty value reads as `.workkit/logs`.
    - An absolute value (`/`, `\` or a drive letter first), or one whose `..` leaves the repo, is `workkit: logs.dir must be a folder inside the repo, written from its root (got <value>)` on stderr, and 1.
    - Every caller of a log path stops on that line: a root or narrowed `npm test`, `workkit prove`, `supervise`, `watch` and `workkit ship` exit 1, the ship's CI wait 4 (no answer).
  - `logPathOf(root, name, id)` is where a log of that name goes: `<root>/<log folder>/<name>` when git ignores it there, else `~/.workkit/markers/claude-<name>/<sha1 of the repo root>`.
    - Its place comes from `logPlaceOf(settings, name, id)` in `hooks/mods/commit-gate.js`, over `logDirOf`, the rule with no read: the log's place from the root, and its marker folder. The gate's suite log and this file both go through it, each asking git whether the place is ignored.
    - An `<id>` keeps one of several runs apart: `.<id>` ends the name in both places. So a log never changes the tree hash.
    - The command log names its repo logs through it.
  - `runPaths(root, which, slot)` answers `{ log, lock }` for `which` of `suite`, `run`, `ci`, `ship` or `test` (a `test` takes the slot's pid), keyed by the root as `git rev-parse --show-toplevel` prints it, the key `script-shell.js` uses.
    - Each run's pair is one `RUNS` entry: the log `suite.log`, `run.log`, `ci.log`, `ship.log` or `test.log.<pid>`, placed by `logPathOf`; a bad `logs.dir` throws `LogsDirError`, its message the line that names the key.
    - The lock is the `claude-suite-lock`, `claude-run-lock`, `claude-ci-watch-lock`, `claude-ship-lock` marker path, or `claude-test-lock`'s with `.<pid>` after it; `lockPathOf(root, which, slot)` answers it alone.
  - `testSlots(root)` is the pid of each narrowed run whose lock folder stands, live or not, through `slotsAt` in `lib/run-lock.js`, the one listing of a repo's slots.
  - `removeSlot({ log, lock })` removes a narrowed run's log and its lock's records at paths `runPaths` already answered, done at once, so `script-shell.js` finishes it before a Ctrl-C's exit on the loop's next turn.
    - Its start record goes unchecked: a slot is named by its own call's pid, so no other run records into it.
  - `startOf(lock)` is `<lock>.start`, the record beside the lock of the test run it holds, which `lib/saved-runs.js` writes and reads.
- `lib/saved-runs.js`:
  - A test run's id is `<start>-<pid>`: `<start>` the `Date` in UTC as `20261204T101530123Z`, so the names sort by start, and the pid the call's.
    - `savedRunId(started, pid)` writes it and `isSavedRun(name, prefix)` reads it, both in `hooks/mods/workkit-guard.js`, which the heal and the guard read too; no other file spells the name.
  - Its whole output is saved at `logPathOf(root, 'test-run.log', id)` (`savedRunPath`), so `test-run.log.<id>` in the log folder or `<sha1 of the repo root>.<id>` under the markers folder.
  - `launchSaved(root, paths, launch, saveOf, say)` is the one way a test run starts and saves: `rootRun`, `packageRun` and the supervised package run (`script-shell.js`), and `workkit prove`.
    - It takes the id and the saved path first, so the save after the launch is sync, then `launch(id)`, which records the id once the run launched.
    - `saveOf(end)` is the done rule: null saves nothing, else `{ done }` for `saveStarted`.
  - `markStart(lock, id)` records the id in `<lock>.start` once the run launched (`lib/runs.js`, or the supervised package run before its script), so a save never guesses a start from a file's times.
  - `saveStarted(paths, id, saved, say, { done })` saves the run while `<lock>.start` names it, so a stop before launch saves nothing; with `done` (the default) the record goes, while a look keeps it for the save of the whole run.
  - `saveLeft(root, paths, say)` saves the run under the id `<lock>.start` records, and removes the record: one a watch or a sweep found ended, or one a cut-off call left, found when its lock is taken again. No record saves nothing.
    - Both read the record through one reader.
    - Both remove it only while it still holds the id that save read: the save's last step reads it again and removes it with no `await` between, so a new run's `markStart` landing meanwhile keeps its record, and that run is saved at its own end.
  - `clearSlot(root, pid, say)` saves a slot's log (`saveLeft`), then removes it and its lock's records (`removeSlot`), once a call has read its end: `workkit watch`, and a narrowed run's sweep.
  - The one writer copies a run's log to a temp file beside the saved name (`tempOf`, `lib/temp.js`) and renames it there; a log never written saves nothing.
    - Two savers of one run (its own call and `workkit watch` or a sweep) may save at once: a log already gone at the copy while the saved file stands counts as saved, with no line.
    - Then it removes the repo's saved runs past the newest 20 (`KEPT_RUNS`), matched by `isSavedRun` with the name less its id, so under the markers folder another repo's runs stay.
    - A filesystem error is one `say` line, `<command>: the run's log could not be saved to <path> (<error>)`, and the run's own code stands; any other error throws.
- `lib/held.js`:
  - `whileHeld(act)` answers `act()`, a sync file step; on Windows a file another process holds answers one of `HELD_CODES` for an instant, so such an answer there is tried again.
    - The codes: EPERM, from a Node process copying, renaming or removing the file; EBUSY, from a program outside Node (an antivirus scan).
    - The budget is about two seconds: `HELD_TRIES` 100, `HELD_WAIT_MS` 20 apart, so a loaded runner's hold is ridden out.
    - Any other error throws at once, so does every error off Windows, and the last try's error throws.
    - It blocks while it waits (`pause`), so inside async code the event loop waits with it; off Windows no step is tried twice, so it costs nothing there.
  - `removeHeld(file, { when })` is `fs.rmSync(file, { force: true })` through it; with `when`, only on a try that finds it true, so the guard is read again on each try and a hold that outlasts it never removes a file the guard now turns down.
  - Each step two processes may take on one run's files goes through it:
    - `writeWhole` (`lib/write.js`): its rename, so every whole write, among them `markStart`'s start record, the supervisor's done record and look file (`lib/detach.js`), the attached call's done file (`lib/attach.js`) and `leaveRecord`'s record (`lib/run-lock.js`);
    - `lib/saved-runs.js`: the saver's copy and rename (`whileHeld`), and the removes of the start record, guarded by the id it still names, and of the saved runs past the newest 20 (`removeHeld`);
    - the detached runner (`lib/detach.js`): the launcher's remove of the last done record, and the supervisor's of the `end` and `ending` files when an end fails (`removeHeld`);
    - `removeSlot` (`lib/run-paths.js`): a slot's log, `.done` and start record (`removeHeld`);
    - `takeRunLock` (`lib/run-lock.js`): the last run's `.done`, which a call still attached may hold (`removeHeld`);
    - `attachRun` (`lib/attach.js`): the look file, which the run's own call and a watch may both remove (`removeHeld`).
- `lib/attach.js`:
  - `attachRun(log, lock, pid, offset, { signal, view })` tails `<log>` to stdout from byte `<offset>` (0), so a later verb attaches to a run already going.
    - Its view is `viewOf()`, the painted or the plain view, made at the call unless one is given: `watch.js` writes the log's last lines through its own view first, so one painter paints both.
    - The log is plain text. When the kit's color gate says yes, each whole line is painted on its way to stdout by the painter, `packages/core/test/lib/paint.js` beside this engine, required in process with `FORCE_COLOR=1`; otherwise stdout gets the log's bytes.
      - The gate is `colorOn` in `lib/voice.js`, the kit's one color gate, on stdout: `WORKKIT_COLOR=0`, `NO_COLOR` or a dumb `TERM` is no, `WORKKIT_COLOR=1` stands in for a terminal.
      - A kit copy without the painter (the engine alone) is the plain view, and so is a call whose own Node is below the kit's floor (`floorOf` of `lib/floor.js`), since the painter is an ES module. A painter that is there and fails to load throws.
      - A line split across reads waits for its end; what is left is painted when the call ends.
      - A painted view whose stdout is gone (its reader went away) ends the tail: `detach: the painted view of the run ended, so this call stops; the run goes on, and workkit watch follows it`, the lock kept for a watch, and 1.
      - A plain view whose reader went away goes on to the run's end: the code comes back and the lock drops.
    - It drops the lock and returns the code the command recorded.
    - That code is read once, from the done file, in the poll that first finds it.
    - A `look` file beside the done file, with no done file yet, is the supervisor asking for a look.
      - It prints the look's evidence, then `detach: the run goes on; read <log>, then run workkit watch to keep waiting or workkit watch --end to end it (exit 125)`.
      - With `WORKKIT_WATCH_NAME` set by the caller (a narrowed run's pid), both calls in that line carry it: `workkit watch <pid>`, `workkit watch --end <pid>`.
      - It removes the look file, keeps the lock, answers `look=1` and 125, with the run still going.
    - Before it drops the lock it leaves `<supervisor pid> <code>` in `<lock>.done` (`leaveRecord`), a file beside the lock folder, written whole and renamed.
      - Every call attached to one run writes the same line, and its rename rides out another call's hold (`whileHeld`, the `lib/held.js` entry).
      - A write that still fails is done when the record holds that line; otherwise its error is thrown at once. It waits on nothing, so it is sync.
    - A call that finds the lock or the done file gone, its supervisor's pid gone too, returns the code that record holds for its own pid (`recordedCode`).
      - First it reads the log again from where it left off, since the run may have ended after the poll's own read: so it shows the log's last lines.
      - So of two calls attached to one run, the one that finds the lock already dropped still gets the run's code, whatever the command printed.
      - No record, or another run's, is `detach: the run of supervisor <pid> ended without recording an exit code; its output is in <log>`, and 1.
    - A done file that holds no number is `detach: the done file held no exit code (<text>)`, the lock dropped, and 1.
    - The code it answers is empty whenever the runner itself failed (no lock, no start, no done file), so a caller can tell the command's own 1 from the runner's.
  - `runForeground(log, lock, argv, { onTaken, terminal })` is a run under a supervisor already: `<cmd>` runs here, its stdout and stderr each copied to stdout and to `<log>` as they arrive, and its code comes back once every holder of that output is gone.
    - `onTaken` runs once it took `<lock>`, before `<log>` is written: `run`'s save of the run left on the lock and its record of its own.
    - `terminal`, a prefix, keeps `<cmd>` on this process's own streams, untee'd, and the log then holds `<terminal>: ran on the terminal and is not in this log` and `<terminal>: exit <code>`: the ship's run at a terminal (`ship/ship.js`).
    - `<cmd>` starts through `runHere`: a file with no `#!` line is started again by `sh -c`, which finds it as a shell does (on PATH for a bare name) and runs it as a script, as bash does, and a start that fails, thrown or as an `error`, is one `detach: <cmd>:` line in both places and 127 (not found) or 126 (found, cannot run), never a crash.
      - A caller of `runHere` may hand its own line and code for that failure: the script shell's supervised package run says `script-shell: could not start sh: <error>`, as its other runs do.
    - It holds `<lock>` for the command's length, unless `<lock>` is the enclosing run's own (`WORKKIT_RUN_LOCK`, the two paths compared resolved, and on Windows without regard to case). A lock another live run holds is 3, as ever.
    - A HUP, INT or TERM is the command's to answer: this process never ends before its command, and always writes the done file and the record and drops the lock.
    - Its lock holds a `foreground` file, the enclosing run's lock path, before the pid: no supervisor reads its end file. The pid is this Node process's.
    - Under the enclosing run's own lock it runs bare, on this process's own stdio: that run's log is already its stdout, so a doubly supervised run writes its log once.
    - When it took `<lock>` itself, at the end it writes the done file and the record, as a detached run ends, so a watch attached to `<lock>` gets the code.
    - Under the enclosing run's own lock it writes neither: that run's supervisor writes them.
    - So `workkit prove`, a narrowed `npm test` or a second `workkit supervise` inside a supervised run runs in that run, within the outer supervisor's reach.
- `lib/run-lock.js`:
  - The run lock, CJS, over `lib/lock.js`'s folder rules.
  - `takeRunLock(lock)` takes the lock through `claimDir(lock, tag)`, a tag of this process's own.
    - A folder that holds anything, or a lost claim, sends the taker to judge the lock that is there, through `retireJudged` with the run-over judge.
    - It answers `{ code: 0, mark }` holding the lock, `{ code: 3, held }` when a live run holds it, `{ code: 1 }` when it cannot be made.
    - It removes the record beside the lock when it takes the lock for a new run: the last run's record is no answer for the new one.
  - A lock a live run holds answers 3 with nothing run.
    - Since a command may return 3 itself, `held=` is answered, the holder's pid, only then.
  - A lock whose run is over is taken over: its done file written, its pid gone, or no pid once its taker is gone or its wait has run out.
    - A lock with no pid file is judged by its taker, the process that took it: the pid that is the first field of the tag its claim names (`markPid`).
      - A taker that lives is waited for, up to `WORKKIT_RUN_LAUNCH_TIMEOUT` ms (`RUN_LAUNCH_TIMEOUT`, 60000; read by `msOf` in `lib/bounded.js`, so a value outside its rule throws its line), while the lock has no pid file. Once the pid file is there, the lock is judged by it, so a launch slower than five seconds keeps its lock and the second call answers 3.
      - Still no pid file when that wait runs out: the run is over, and the take takes the lock, as for a lock with no taker. A live taker only makes the take wait longer, never fail, so a launcher ended before its pid write whose pid another process now holds blocks nothing.
      - A taker that is gone: the run is over, and the lock is taken at once.
      - No taker to read (no claim, an empty claim, a `gone` or `id.orphan` mark): no pid five seconds after the take is over.
    - The taker reads the mark before it judges, and retires the lock by that mark (`retireLock`). So of two takers on one old judgment, the second finds its mark gone and judges again, and never removes the first one's new lock.
    - A lock holding a `gone.<tag>` mark is taken over so too, by that mark, once its remover is gone: a caller that ended between its rename and its removal leaves nothing stuck.
    - While that remover lives, the taker waits for that `gone` mark to go, up to five seconds, and that wait costs none of its tries. Whatever stands once the mark is gone (no folder, or a new lock another taker made meanwhile) is judged on the next pass, so an ordinary removal never makes a take fail, and a new live run still answers 3.
    - Only the same `gone` mark still there after the wait is `detach: could not take the lock <lock>`, 1.
    - A folder with no mark is adopted (`adoptLock`): an empty one, an older kit's lock, and files a `mkdir` that answered 0 left.
    - So a KILL before the supervisor's pid is written, which no handler sees, leaves a lock with no pid and a taker gone, which the next call takes at once.
    - With a done file, it waits up to two seconds for the directory to go, since its own foreground is collecting it.
  - The lock is dropped only by its owner (`dropRunLock(lock, pid)`, through `retireJudged`).
    - The normal end, the interrupt and the supervisor-gone path each read the mark, then retire the lock by it only while `<lock>/pid` still holds this run's pid.
    - The owner finds its own mark through `claim`; a folder with no mark that still holds its pid is adopted, never left behind.
    - So a run that took it over keeps it.
  - `writePid(lock, pid)` writes the pid whole through a rename, so a second run never reads a half-written one.
  - `runLive(lock)` is the supervisor's pid while `<lock>` holds a pid file, no done file, and that pid is alive; null otherwise. The take asks it whether a lock's run is going.
  - `runHeld(lock)` is the pid while `<lock>` holds a pid file and that pid is alive or its done file is written: a run whose answer no call has collected yet. `watch.js` chooses its run by it.
  - Every read of whether a pid is alive is `pidAlive(pid, spawnSync)` of `lib/proc-state.js`, handed `lib/run.js`'s starter (the `lib/proc-state.js` entry).
  - `endRun(pid)`: a detached run's supervisor ended with what it started.
    - Elsewhere than Windows the supervisor leads its own group: INT so the body logs its own code, then TERM and KILL, each 1.5 seconds after the last while the group lives.
    - On Windows its process tree, through `endTreeOf` in `lib/tree.js`. A table reader (PowerShell or Git Bash's `ps`) that cannot start, runs past 60 seconds, exits nonzero or prints a table it cannot read, an unset `SystemRoot`, a refused signal (`could not signal <pids> (<message>)`), or a process left after the forced end is its one stderr line and a failed end.
  - `askEnd(lock, pid)` writes `<lock>/end`, the supervisor's end request, while `<lock>/pid` holds `<pid>` and `<pid>` is alive, then waits up to `WORKKIT_RUN_END_TIMEOUT` ms (`RUN_END_TIMEOUT`, 30000; `runEndTimeout()`, through `msOf`).
    - `run` reads the same value before it takes the lock, so a value outside the rule stops the call that starts the run, with its line and 1, nothing launched: Ctrl-C always ends a started run.
    - `workkit watch --end` reads it from its own environment, so a bad value there is its line and 1, no request written.
    - While `<lock>/ending` stands, the supervisor's answer that it is ending the run (`lib/detach.js`), the wait has no end of its own: it goes on while `<pid>` lives, and answers as below.
      - An `ending` file that goes again (the end failed) puts the wait back on its `WORKKIT_RUN_END_TIMEOUT` clock, counted from the request.
      - So 1 is a supervisor that never answered, or whose end failed: one that is ending its run is waited for, however long its end takes.
    - With another pid or none there it is 0 at once, nothing written; the lock is read before `<pid>`'s life is looked at.
    - With `<pid>` gone already it writes nothing and answers as for a supervisor gone during the wait (below), so the lock stays as it was.
    - It is 0 once the done file is written or `<lock>/pid` holds another pid or none, 1 when the wait runs out. It prints nothing.
    - A supervisor gone ends the wait at once. The lock is read once more first, the done file before the pid, since the run may have ended and its lock been dropped between the looks.
      - A done file there, or a lock that no longer holds `<pid>` (dropped, or taken by another run), is 0.
      - A lock that still holds `<pid>` with no done file is 2: the supervisor is gone and left no answer.
    - `watch.js`'s `--end` waits through it too.
  - `slotsAt(base)` is each slot whose lock folder `<base><slot>` stands, in name order, live or not.
  - `sweepSlots(base)` removes each of those whose run was cut off, through `retireJudged`: its done file over a day old (a run whose answer no call collected), or a `gone` mark at any age. A live remover's slot stays. It answers the slots it removed.
- `lib/lock.js`:
  - The lock folder's rules, CJS, the one home of the run lock's.
  - `claimDir(dir, tag)`, the claim a run lock and the plain mutex take: true only for the one caller that makes `<dir>` and then creates `<dir>/claim` create-only, since a `mkdir` may answer 0 to two racing callers.
    - A folder that holds anything is another caller's, false. In an empty one it writes `id.<tag>`, creates `claim` create-only holding `<tag>`, and writes `id.<tag>` once more, since a removal still running in that folder may have deleted it. A lost claim takes its own `id.<tag>` back, false.
  - A run lock folder holds two things for the lock's whole life: `claim`, holding the taker's tag, which decides who made the lock; and that taker's mark file, `id.<tag>`.
    - A tag is no other take's on the machine: the pid of the process that made it, a count of the tags it made, and a random part, dot-separated (`lockTag`). `markPid(mark)` reads back the pid of a mark's tag (`id.<tag>`, `gone.<tag>`); a first field that is no number (`orphan`, `x`), or no mark, is null.
  - `lockMark(dir)` is the lock's mark, in this order: the `id.<tag>` that `claim` names, when that file is there; else the `gone.<tag>` file (a removal under way); else `id.orphan` (an adopted folder); else null.
    - Any other `id.*` is the leftover of a taker that lost the claim: ignored, and gone with the folder.
  - `retireLock(dir, mark)` is the one removal of a lock that holds files, the run lock's and the plain mutex's: it renames that exact `id.*` or `gone.*` mark to `gone.<its own tag>`. Only then it deletes the lock's other files, then `claim`, then its `gone` file, then the folder. `claim` is not a mark it takes. An empty folder holds no lock, and goes by `adoptLock`'s removal.
    - So a removal cut off mid-way leaves a folder that still holds its `gone` mark, or an empty one, never files with no mark.
    - A rename is atomic, so of two callers that name one mark, one wins. The other, its mark no longer there, gets false with the folder as it was, and judges the lock again from the start.
    - A `gone.<tag>` mark belongs to the removal that made it: `retireLock` answers false, the folder as it was, while the pid in its tag lives. A tag whose first field is no number (`gone.x`) counts as a remover that is gone. So two removals never run in one folder, and a slow remover never deletes files of a lock made after it.
  - `adoptLock(dir, seen)` takes a folder with no mark once its run is over, never removing it as it is. `<seen>` is the folder's file names as the caller read them with the absent mark, before it judged; with none given they are read at the call.
    - An empty folder (a taker that ended right after its `mkdir`) is removed, which fails once anything is in it.
    - A folder with files and no mark is an older kit's lock (`claim` empty or alone), or what a `mkdir` that answers 0 for a folder already there can leave. The caller creates `id.orphan` create-only and looks again.
    - When a mark other than `id.orphan` has appeared, or the folder holds anything but exactly `<seen>` and `id.orphan`, it removes its own `id.orphan`, false. A folder made in the old one's place always differs: a new taker's first file is its own `id.<tag>`.
    - Else it retires the lock by `id.orphan`, like any mark, also when another adopting caller made that file.
  - `retireJudged(dir, judge)` is the steps every remover shares: it reads the mark first (with none, the file names too), then asks `judge(dir)`, and on its `true` (the lock is over) retires the lock by that mark, or adopts it against those names. It is the one place that reads `<seen>`.
    - It answers `true` when the folder went, `false` when another caller was first. Any other answer of the judge means not over and comes back with nothing removed.
    - A `gone.<tag>` mark whose remover lives is answered `null` at once, the judge never asked and nothing touched.
    - The take's judge answers a live holder's pid; every other yes or no of `lib/lock.js` and `lib/run-lock.js` is a boolean.
    - So a caller acting on an old judgment never removes a lock made after it: that lock holds another mark.
    - The callers: the take's takeover and the owner's drop, a foreground run's too, `sweepSlots`, and the plain mutex's `takeLock`; a signal before the pid and a failed launch retire by the run's own mark.
  - `takeLock(dir, { deadline })` and `dropLock(dir)` are the plain mutex: its parent made, then `claimDir(dir, lockTag())` tried 50 times 100 ms apart, or not taken at once when this process cannot write the parent, the caller going ahead either way. The package record's write and the heal's state step take their locks so.
    - `deadline`, a `Date.now()` time, ends the wait sooner: no try waits past it, so one past already tries once. None by default; only the owner-pass program gives one, through `editMarker`.
    - The tag names its holder as a run lock's does: the folder holds `claim` and `id.<tag>`, and the process keeps the tag for its `dropLock`.
    - A try that finds the lock held asks `retireJudged` whether it is over: true when its mark's pid has ended (`markPid`, `pidAlive`). A lock whose holder ended is retired and claimed on the same try; one whose holder runs is never removed, and the taker answers false after the wait.
    - A folder whose mark names no holder (no mark, an older kit's `claim` alone, or `id.orphan`) is judged over only on the 50th try, after the whole wait, and only when it holds the same names this taker saw on its first failed try and no `id.<tag>` in it names a process that still runs (a taker before its claim); the taker then adopts it (`adoptLock`) and holds it.
      - A wait a deadline cut short adopts nothing.
    - `dropLock(dir)` retires the lock this process took on `dir` by its own mark (`retireLock`): its mark, its claim and the folder. A path it holds no tag for is left as it is.
  - `stateLockPath(userDir)` is the state mutex's path, `<user dir>/.state.lock`: the one spelling the heal's state step, the home slug's write, the command's site writes and the Discussions cache take it by.
  - `planLockPath(userDir)` in `batch/lib.js` is the batch plan's lock beside it, `<user dir>/.batch.lock`, one for every batch plan on the machine, taken through `takeLock` by `withPlanLock` alone. A taker that does not get it in time writes nothing ([`docs/hooks.md`](../docs/hooks.md) § `workflow:batch`, the lock).
  - `sweepMarkers(home)` is the kit's own marker cleaner: every regular file one folder under the markers folder (`markersDir` in `hooks/mods/markers.js`) older than 7 days removed, a folder there never entered. The `gh` shim runs it after its journal append (`identity/call.js`).
  - `writeMarker(file, home, text)` is the one writer of a marker and of the suite record: `<text>` at `<file>` (empty by default), its folder made first, put in place whole (`writeWhole`), then `sweepMarkers(home)`.
    - Its callers: `review/mark.js`, with the full-panel time in milliseconds or the text the marker already holds, `triage/mark.js`, with no text, `lib/records.js`'s `writeSuiteRecord`, with the record's text, `batch/lib.js`'s `saveList`, with a session's batch list, and `editMarker`.
  - `editMarker(file, home, edit, { create, deadline })` is a marker's locked edit: under `<file>.lock` (`takeLock`, given `deadline`), the text read, `edit` applied and its answer awaited, so an edit may read under the lock (a give-back's stamp read), a changed text written through `writeMarker`, so the sweep runs, and an unchanged text written nowhere; the lock dropped on every way out.
    - It resolves whether it wrote.
    - An edit answering null removes the file under the lock, then runs `sweepMarkers(home)`, and resolves true; a removal that throws rejects, as a failed write does.
    - No file there takes no lock, makes no folder and writes nothing; a lock not taken in time edits anyway, as `writePkgRecord` does. The sweep never enters a folder, so the lock is safe from it.
    - With `create` (the ask's and a give-back's, through `editPass`, and the owner-pass hook's pass program's) a missing file is made under the lock from the edit of null; a file there it cannot read rejects, so its text is never written over.
    - Its callers: `lib/io.js`'s `editMarker`, the chain from there to an owner pass's edit being the `lib/io.js` entry, and `identity/pass-write.js`, the owner-pass hook's write.
- `lib/proc-state.js`:
  - A process's state, CJS, requiring nothing beyond Node, so workkit-core can ship it: its prepack copies it in as `proc-state.cjs`, its `alive` is this file's `pidAlive` and its `groupLives` reads through it.
  - `procStat(pid)` is the fields of `/proc/<pid>/stat` after the command name, `[state, ppid, pgrp, ...]`: null once the entry is gone, undefined when it cannot be read.
  - `ended(pid, spawnSync)` is whether `<pid>` has ended and waits for its parent to collect it. Never on Windows.
    - With `/proc`: an entry gone, or a state starting with `Z`. An entry that cannot be read is not ended, since it may be a living process.
    - Elsewhere (macOS) `ps -o stat= -p <pid>`, started through the caller's `spawnSync` from `lib/run.js` and ended after 60 seconds: ended only when `ps` ran and printed a state starting with `Z`.
  - `pidAlive(pid, spawnSync)` is the kit's one rule for whether a process still runs: a positive integer that answers a zero signal and has not ended (`ended`, handed the same starter).
    - Any refusal reads as gone: the kit waits only on its own user's processes, so a pid another user holds (EPERM) is a reused one, and 0 or a pid past the largest `process.kill` takes is never asked.
    - An entry gone since the signal reads as ended; one that cannot be read, or a `ps` that prints no line, leaves the signal's answer.
    - Its callers, each requiring it and handing it `lib/run.js`'s `spawnSync`: the lock folder's judge (`lib/lock.js`), the run lock (`lib/run-lock.js`), the attached call (`lib/attach.js`), `watch.js` and `leftTemps` (`lib/temp.js`); the Windows tree end's poll (`lib/tree.js`) hands it the `run` seam `endTreeOf` was given. workkit-core's `alive` is this function, read through the packed copy.
- `lib/detach.js`:
  - `node detach.js <log> <done> [--root <root>] -- <cmd> [args...]`, which `lib/runs.js` runs as a process of its own.
  - `signalCode(signal)` is the one code a shell gives a command a signal ended (an unknown name throws).
    - `exitOf(code, signal)` is a child's end as that code: its exit code, else `signalCode` of its signal. Every Node file that waits on a child reads it.
    - `startFailed` (127) is the code of a child that never started, beside it: the supervisor's, the jobs', the installer's, the script shell's, `prove`'s, the CI watch's, the red proof's, `runHere`'s, `bounded`'s and the token mint's pty.
    - `notRunnable` (126) is the code of a command found that cannot run, which the red proof and `runHere` give apart from `startFailed`.
    - `codeOf(res)` is a `spawnSync` result read as that code: `startFailed` when it has no code and no signal, else `exitOf`. The jobs, the installer, `workflow/script-shell.js`, `.github/scripts/ci-install.js`, `.github/scripts/ci-changelog.js` and `.github/scripts/ci-test.js` read a sync child's end through it.
  - `END_SIGNALS` are the three signals that end a run's caller (HUP, INT, TERM), and `INT_CODE` the code of an interrupted call.
  - The rule it runs (the checks, the verdicts, the evidence, the ends and every line they write): `../docs/tests.md` § The checks.
  - With `--root` the launcher first reads that root's `tests.check` (`checkMinutes` in `hooks/mods/settings.js`); a bad value exits 2 with nothing run.
  - The launcher truncates `<log>`, drops a stale `<done>`, and starts a supervisor copy of itself (`--supervise`, the minutes passed as `--check`) with `detached: true` and ignored stdio.
    - It prints its pid and exits 0. A bad argument list is 2.
  - The supervisor leads its own session (the Mac has no `setsid`), so the death of whatever started it changes nothing.
  - On macOS it starts `caffeinate -i -w <its own pid>` (`awakeCommand`). Other platforms start nothing.
  - It runs the command with stdout and stderr written to `<log>`, and `WORKKIT_SUPERVISED=1` set on it.
    - That mark is what a `test` event (`script-shell.js`) and `run` (`lib/runs.js`) read, through `isSupervised(env)`, so nothing under a supervisor detaches again.
    - The log is opened for writing, never append-only: a Git Bash child cannot write to the append-only handle Node makes on Windows.
    - The supervisor's own lines go through that same handle, at the command's offset.
  - Then it writes `<code>` to `<done>` through a temp file and a rename.
    - A command killed by a signal records 128 plus its number.
  - With `--root` it checks the run, each verdict from `judge` in `lib/pulse.js` (`FROZEN_CHECKS`, `LOOK_CHECKS`, `WORK_FLOOR`).
    - Each read of the processes is `treeOf` in `lib/tree.js`, `SAMPLE_MS` apart at most and `MIN_SAMPLES` to a check.
    - On Linux `treeOf` reads `/proc/<pid>/stat`, in hundredths; elsewhere `ps`.
  - A frozen run's tree is ended (`endTreeOf` in `lib/tree.js`), and `<done>` gets 124 (`FROZEN_CODE`).
  - A look is the evidence written whole to a `look` file beside `<done>`, for `attachRun` to print.
  - An `end` file beside `<done>` is read every second (`END_POLL_MS`) and ends the run's tree; `<done>` gets 143.
    - Without `--root` too, so every supervised run can be ended so.
  - Every end, on request or for a frozen run, first writes an `ending` file beside `<done>`: the answer `askEnd` waits on for as long as the supervisor lives.
  - An end that rejects with the command alive writes no `<done>`, removes the `end` and `ending` files, and leaves the end poll and the checks running.
  - On Windows `treeOf` is null, so nothing is checked; `endTreeOf` reads two process tables and ends each process of the tree it finds once, forced (`process.kill(<pid>, 'SIGKILL')`).
    - A read of both tables takes seconds there, so between reads it asks each signalled pid through `process.kill(<pid>, 0)` every `POLL_MS`, until all are gone or `GRACE_MS` has passed since the last signal, then reads again. It resolves when a read finds no member: a tree that goes at its signal costs two reads.
    - What bounds the whole end: two reads for a run that goes at its signal, `GRACE_MS` after the last signal for one that does not, each read given 60 seconds. `workkit watch --end` and Ctrl-C wait 30000 ms (`WORKKIT_RUN_END_TIMEOUT`) for the supervisor's `ending` answer, then for as long as it lives, so this bound is theirs too.
    - The Windows table is one PowerShell call, run from `System32\WindowsPowerShell\v1.0` under `SystemRoot`, never through PATH, its script through `-EncodedCommand`.
      - The script is a WMI query (`[wmisearcher]`) on `Win32_Process` for `ProcessId`, `ParentProcessId` and `CreationDate` alone, its JSON array written by hand.
      - It uses no cmdlet: a cmdlet makes PowerShell load a module, which is slow under a home folder PowerShell has not seen.
    - Git Bash's table is `/usr/bin/ps -el` through `bash --noprofile --norc -c`. It keeps the parent link a Windows parent pid loses where one Git Bash program starts another.
    - A process is in the tree when it is the root, a Windows child of a member, or a Git Bash child of a member, the two tables joined on WINPID.
    - Windows hands a gone parent's pid out again, so a member is its pid and its creation time together: a Windows child counts only when created at or after its parent and before any later holder of that pid. A member found gone takes no new child after the read that first finds it gone.
    - A root the Windows table lacks is a tree already gone, and nothing is signalled. A process still alive 10 seconds (`GRACE_MS`) after the last signal rejects the end, naming it.
    - A reader that cannot start, runs past 60 seconds (`READ_MS`), exits nonzero or prints a table it cannot read rejects the end on one line naming the program. Of a nonzero exit's stderr, that line keeps the first line only.
    - A known limit there: a process a Git Bash member starts while a read is under way can be missed. Its Windows parent is already gone, and its Git Bash parent is ended before the next read, so the end resolves with that process alive.
- `lib/git.js`:
  - `repoRoot(cwd)` is the git top level of `cwd`, trimmed. It is null outside a repo, or for a folder that is not there.
  - `headSha(cwd)` is HEAD's full sha, or null outside a repo or before its first commit.
  - Their callers each keep their own reaction to null:
    - `public/lib.js` throws its `PublicError`;
    - `changelog/changelog-links.js` prints `changelog-links: not a git repository.` and exits 1;
    - `ship/ship.js` refuses the run on a null `repoRoot` (`participatingRoot`), and `ship/releases.js`'s `runUrl` reads a null `headSha` as no run, naming the repo's Actions page;
    - `ship/release-commits.js`'s `previousTag` reads a null `headSha` as no previous tag;
    - `ship/publish.js` refuses a folder that differs from HEAD on a null `headSha` (`ship: could not make a copy of HEAD to publish from (the repo has no commit); nothing was published.`, exit 1);
    - `lib/io.js`'s `top` answers it as is;
    - `prove.js` stops with `prove: <root> has no commit to add a worktree of` on a null `headSha`;
    - `lib/snapshot.js` reads a null `headSha` as a repo with no commit: its take stops with `<root> has no HEAD commit`, and its working-diff list reads the staged list instead;
    - `review/covers.js` and `review/mark.js` stop with their `not inside a git repository` line, exit 2 and 1;
    - `triage/mark.js` keys its marker on the home folder instead.
  - `gitIn(root, args, options)` is `git -C <root> <args>` through `lib/run.js`'s `spawnSync`, its answer as `spawnSync` gives it.
    - Its default is `windowsHide: true`, and `lib/run.js`'s `MAX_BUFFER` caps its output; a caller's options win, and each passes its own stdio, encoding and env.
    - Its callers: `prove.js`, `lib/snapshot.js`, `lib/tree-copy.js`, `proof/red.js` and `proof/place.js`, for every git read of theirs but the two above; `ship/caller.js`'s status read; `ship/publish.js`'s status read (`changedCount`); `script-shell.js`'s status read; `.github/scripts/ci-release.js`'s workflows diff.
    - And the fetch and the path list of `.github/scripts/release-push.js`, and the two reads below.
    - And home's git calls (`home/*.js`) and the publish's (`publish.js`), but two that start git themselves: home's clone (`clone` in `home/repo.js`, `lib/run.js`'s `spawnSync` under the spinner) and the publish's waited calls (`gitWait`, through `waitFor` under the signal hold).
  - `hasCommit(root, rev)` is whether `rev` names a commit the repo holds (`git cat-file -e <rev>^{commit}`), false for any other answer.
    - Its callers: `.github/scripts/release-push.js` and `.github/scripts/ci-release.js`, for a push's `before`.
  - `hasOrigin(root)` is whether the repo has an `origin` remote (`git remote get-url origin`).
    - Its callers: `ship/push.js`'s `aheadCount`, `ship/next.js`, the heal's checks step (`standards/checks.js`) and its GitHub readiness (`standards/labels.js`).
  - `ignored(root, file)` is whether git ignores `file` in the repo at `root` (`git check-ignore -q`).
    - Its callers: `standards/gitignore.js`, `lib/run-paths.js`'s log place, and `ship/commit.js`, which keeps the ship's progress file out of the commit.
  - `textAt(root, rev, file)` is the text of `file` at `rev` (`git show <rev>:<file>`), or null when git cannot read it there.
    - Its callers: `ship/caller.js`'s `callerAtHead`, `.github/scripts/release-push.js`'s two sides of a version file, `.github/scripts/ci-release.js`'s CHANGELOG at a commit, `home/committed.js`'s `file` for a tracked folder.
  - `localConfig(root, args)` is a local git config value in `root` (`git config --local <args>`), its trailing newlines dropped, or `''` when git has none.
    - Its callers: the heal's git hooks step (`standards/githooks.js`, `core.hooksPath` and the saved `workkit.hooksPath`) and the command's git hooks line (`workkit/setup.js`).
  - `commitIdentity()` is the `-c` pairs a kit commit runs under, so a machine with no git identity still commits: `user.name` is `GIT_AUTHOR_NAME`, else `workkit`, and `user.email` is `GIT_AUTHOR_EMAIL`, else `workkit@localhost`.
    - It is that fallback's one home; its callers: the publish commit (`publish.js`) and home's commit and push (`home/install.js`).
  - `githubRepo(root, ask)` is the repo as GitHub names it, the default branch's one rule: one `gh api repos/{owner}/{repo} --jq '.full_name, .default_branch'` run in `root` when `ask` holds (the default).
    - `name` is the full name, `''` when GitHub did not answer or was not asked.
    - `branch` is GitHub's default branch, else the branch `origin/HEAD` names less its `origin/`, else null, never a guess.
    - Its callers: `node changelog/job.js rewrite`, the commit gate's rewrite, and the heal's `repoRead` (`standards/labels.js`), which asks GitHub only when gh can talk to it.
  - `gitLine(root, args)` is `gitIn`'s answer as one trimmed text, or null when git fails; `headSha`, `isShallow`, `currentBranch` and `ship/push.js`'s reads use it.
  - `isShallow(root)` is whether the repo is a shallow clone (`git rev-parse --is-shallow-repository`), false outside a repo; `lib/hooks.js`'s `hookEnv` reads it.
  - `currentBranch(root)` is the branch HEAD is on (`git symbolic-ref --quiet --short HEAD`), or null for a detached or no HEAD.
    - Its callers: `ship/ship.js` (the branch path), `ship/merge.js`, `ship/push.js`, `ship/watch.js`'s open-PR read, and `home/options.js`'s `homeBranch`, which reads null as `main`.
  - `statusEntries(fields)` reads `git status --porcelain -z`'s output split on NUL as `{ status, path }` entries, a rename's or copy's source (R or C in either status column) no entry of its own; `ship/commit.js`'s `pendingPaths` and `script-shell.js`'s `changedLogs` read it.
  - `hooks/engine.js` keeps its own `gitTop`, since the hooks module spawns through `$.process.run`.
- `lib/say.js`:
  - `writeErr(text)` writes a text or Buffer to stderr whole, as it is.
    - It writes straight to the fd, so the text lands before the output of a child started after it.
    - It writes the whole text as bytes. On a full pipe that is not blocking, a write that answers `EAGAIN` waits 10 ms (`pause` in `lib/pause.js`) and goes on from the byte it reached, with no bound, as a blocking pipe has none; any other error throws.
    - Its callers: `sayAs`; `.github/scripts/ci-release.js` and `identity/rest.js`, which pass on gh's stderr; `.github/scripts/ci-env.js`'s usage line; `lib/voice.js`'s lines; `standards/labels.js`'s public key error.
    - And the usage lines of `home.js` and `publish/build.js`, a failed step's tail (`publish.js`), the heal's lines (`home/install.js`) and the questions (`lib/flows.js`).
  - `writeOut(text)` is its stdout twin, the same whole write to fd 1; `lib/voice.js` prints a reporting line through it, and `home.js` a verb's value.
  - `drained(stream)` settles once everything written to the stream so far is handed on, so a line written straight to the fd next lands after it; its callers: the command's exit (`workkit.js`, stdout and then stderr), the red proof's last lines (`proof/red.js`) and the command log's secret marks (`lib/command-log.js`).
  - `sayAs(prefix)` is a writer of one `<prefix>: <text>` line on stderr, through `writeErr`.
    - A caller is a kit Node command, or a `lib/` file one requires, that prints its own `<prefix>:` lines on stderr.
  - `endOf(res)` is how a `spawnSync` child ended: `exited <code>`, `did not finish (<signal>)` or `could not be run, <error code>`.
    - It is the one phrasing of the ship's failure lines.
    - Its callers: `lib/hooks.js`, `ship/ship.js`, `ship/merge.js`, `ship/release-commits.js`, `ship/caller.js`, `ship/deploy.js`, `ship/commit.js`, `ship/push.js`, `issue/lib.js`, `lib/platform.js`, `.github/scripts/ci-release.js`, and `plan.js`'s `npmEnd`, which puts `npm` before it.
  - `errLine(res, fallback)` is a failed child's first stderr line, else `fallback` (`endOf(res)` by default).
    - It is the why of a failure line, read through `firstErrLine` of `hooks/mods/text.js`, the one home of the rule `ghSaid` reads too.
    - It requires `firstErrLine` at the call, so the file loads with no `hooks/` beside it.
    - Its callers: `ship/releases.js`'s gh view failure, `.github/scripts/ci-release.js`'s dispatch failure, `ship/publish.js`'s npm check, with `npmEnd` as its fallback, and `tower/api/server/writes.js`'s `detailOf`.
  - `lastErrLine(res)` is its last-line twin: a child's last stderr line that is not empty, trimmed, else the empty string, read through `lastErrLine` of `hooks/mods/text.js` (fallback `''`), the rule the hooks' program runs read too, required at the call the same way.
    - Its caller: `jobs/lib/task-scheduler.js` (the reason a refused `schtasks /create` ends its line on).
- `lib/read.js`:
  - `readOrNull(file)` is its text, or null when it cannot be read.
  - `readIfThere(file)` is its text, or null only when no file is there; one that is there but cannot be read throws, so a caller that writes it back never takes it for an absent one.
    - Its callers: `editMarker` in `lib/lock.js` with `create`, and the batch plan's read and write (`batch/lib.js`).
  - `readJsonOrNull(file)` is its parsed JSON, or null when it cannot be read or does not parse.
  - `present(p)` is whether anything is there, a dangling link included, the shell's `-e || -L`; `lib/tree-copy.js`, `lib/remove-copy.js` and `proof/` read it, beside `isDir` in `lib/lock.js`.
  - The one listing rule, every folder listing's here: a folder that is not there, or is no folder, lists nothing; one that cannot be read throws its read error.
    - Two best-effort sweeps keep their own catch, since a failed sweep must never fail its caller: `sweepMarkers` (`lib/lock.js`) and `removeEmptyDirs` (`home/runner.js`).
    - A lock folder's reads (`lockNames`, `lib/lock.js`) also list nothing on Windows' `EPERM`, which a folder another process is removing answers.
  - `namesIn(dir)` is a folder's names in name order, under that rule.
    - `leftTemps` (`lib/temp.js`), the lock folder's reads (`lib/lock.js`, `lib/run-lock.js`), the io's `list` (`lib/io.js`), the work folders (`work/lib.js`), `home/seed.js`, `workkit/token.js`, the CI watch's workflows (`ship/watch.js`) and `.github/scripts/ci-release.js` read it.
    - So do the tower's session and subagent lists (`tower/api/lib/sessions.js`, `tower/api/lib/telemetry/subagents.js`).
  - `entriesIn(dir)` is a folder's entries with their types (`fs.Dirent`), in name order, under that rule; the nightly composer's transcript index (`../jobs/claude-nightly/nightly-payload.js`) reads it.
    - The hooks module cannot load this file, so `entriesIn` in `hooks/engine.js` is its twin over the engine's list (the io's `list`, `../docs/hooks.md` § The hooks module): change both together.
  - `filesUnder(root, skipName)` is every plain file under `root` in name order, as `find -type f` lists them: a link is no file, a linked folder is never walked, and a name `skipName` answers true for is neither listed nor walked into.
    - Each folder it walks, the root included, is listed under the one listing rule.
    - Its callers: home's seed and sync (`home/seed.js`), the export of a committed copy (`home/committed.js`) and the runner's sweep of `brief/` (`home/runner.js`).
  - Its callers each keep their own reaction to null:
    - `lib/settings.js` (the loader's read and `repoOwnSettings`), `lib/io.js` (the io's `read`);
    - `identity/token.js` and `login.js`, `publish/site-repos.js`, `home/repo.js`, `lib/discussions.js`;
    - `review/covers.js`, and `.github/scripts/ci-node-version.js` and `ci-test.js` (its `readJsonOrNull`);
    - and `tower/api/lib/repos.js`, `sessions.js`, `board.js` and `health.js`.
- `lib/io.js`:
  - `ioIn(env)` is the io chain for a process whose variables are `env`, answered off the real machine in the shape the engine answers the hooks module (`../docs/hooks.md` § The hooks module).
  - Its `run` starts a program with `env` laid over the process's own, a child named `node` under this process's own Node; `runResult` is the engine's run answer.
  - Its `write` makes the file's missing folders first, as the engine's does, so a marker written into a new folder lands and nothing starts to make one.
  - Its `editMarker(file, edit)` is `lib/lock.js`'s `editMarker` over the machine folder `sessionPassPath` resolves from `env` (`guardEnv` in `hooks/mods/facts.js`); `bashFacts` hands it on to `editPass` (`hooks/mods/markers.js`), which a guard's or the ship's pass edit goes through. The engine's io has none.
  - Its `readRange(path, offset, length)` is the twin of `ioOf`'s: at most `length` bytes from `offset`, empty past the end, null for a file it cannot read.
  - Its callers: the `gh` shim's gate (`identity/gate.js`), git's hooks' judge (`githooks/judge.js`), the `status:building` reads of `lib/hold.js` and `lib/snapshot.js` (its `run`), and the test library's real gate.
- `lib/settings.js`:
  - `settingsAt(root, user?)` is `loadSettings` in `hooks/mods/settings.js`, read through `readOrNull` in `lib/read.js`.
    - The files: the kit's `defaults/settings.json`, then `<user dir>/settings.json` or `user`, then `<root>/.workkit/settings.json`, none with a null root.
  - `faultsAt(root, user?)` is the `settingsFaults` of those same files (`identity/token.js`, `lib/hooks.js`, `batch/add.js`).
    - That is one `{ file, key, line }` per layer or value the merge set aside.
  - `homeSlug(workflowHome)` is the `site.repo` a machine folder's merged settings name, null unless it is an `owner/name` string.
    - Its callers: `identity/token.js`, `public/lib.js`, `lib/reach.js`, `publish/site-repos.js`, `home/options.js`, `tower/api/lib/repos.js` and `summaries.js`, `jobs/morning/brief/cc-news.js`, and the jobs' (`jobs/brief-dispatch.js`, `jobs/claude-nightly.js`, and `cloud-machine.js`, `brief-publish.js` and `marker.js` under `jobs/morning/`).
  - `siteOption(key, user)` is one `site.<key>` of the machine's merged settings as text: a string raw, any other value as JSON, `''` for null or none.
    - Its callers: the site options of `home/options.js` and the command's site step (`workkit/site.js`).
  - `optedIn(root)` is whether a repo root opted in, by its own `.workkit/settings.json` (`settingsOptedIn` in `hooks/mods/gate.js`).
    - Its callers: the batch feed (`batch/feed.js`), the hook runner (`lib/hooks.js`), `participatingRoot` and `rosterRoots`.
  - `repoOwnSettings(root)` is a repo's own `.workkit/settings.json` alone, as CI reads it on a runner with no machine file: `{ settings }` (`{}` for no file or a blank one) or `{ fault }`, `.workkit/settings.json is not valid JSON: <message>` or `.workkit/settings.json is not a JSON object`.
    - Its caller: `.github/scripts/ci-os.js` (`ci.windows`). CI's hooks read the merged settings through `runHooks` instead.
  - `notParticipating(root, undone)` is the one line for a repo that has not opted in: `<root> is not a participating repo, so <undone>; \`workkit enable\` joins it`.
  - `participatingRoot(root, undone, say)` is a verb's root when it opted in, else null, said: a null root is `<cwd> is not inside a git repo, so <undone>`, one not opted in `notParticipating`'s line.
    - Its callers: the batch verbs (`verbFolder` in `work/lib.js`), the work verbs, the ship (`ship/ship.js`) and `verbMain` (`lib/verb.js`), the opening of the `workkit issue` verbs (`issue/lib.js`).
  - `rosterRoots()` is the roster walk: each enabled roster repo (`enabledRoots` in `hooks/mods/optin.js`) that opted in, in the roster's order; no roster file is none, and a roster that does not parse is null.
    - `ROSTER_UNPARSED` (`the roster does not parse`) opens the caller's line for that null, the caller adding its own consequence (`issueStep` in `issue/lib.js`).
    - Its callers: the reach (`inReach` in `lib/reach.js`) and `workkit repos` (`workkit/repos.js`).
- `lib/verb.js`:
  - `verbMain({ who, usage, undone, plan })` answers a verb's main, `(argv) => code`, or a promise of one when the step's answer is: the one opening the `workkit issue` verbs share. In order:
    - the voice, `sayAs(who)`;
    - `plan(argv)`, null for a call the verb does not take: the usage line, exit 2;
    - stdin read whole (`stdinText`) when the plan names what it `reads`; none, or only blanks: `<reads> goes on stdin, as a quoted here-doc; <undone>`, exit 2;
    - the caller's repo root and its opt-in (`participatingRoot`): none is exit 1;
    - then the plan's own `step(root, text, say)`, whose answer is the verb's.
  - `issueVerb` (`issue/lib.js`) is built on it: its plan reads the flags (`callOf`) and the verb's own plan, and its step runs the reach, then the verb's step or the one `gh` run.
- `lib/hooks.js`:
  - The one hook mechanism: every event, a command's, a ship stage's or CI's, runs through `runHooks(root, event, version)`, which returns 0 or 1. The rules and the event table: `docs/project-state.md` § The model, the `hooks` bullet.
  - `EVENTS` is derived, each `<Name>` as its `before<Name>` and `after<Name>`: the commands' (`commandEvents` of `workkit/command-list.js`), the ship stages' (`STAGES`) and CI's `Install`. `defaults/settings.json` holds each one's `[]`, and an event outside it throws.
  - `withHooks(root, name, work, version)` is a command's run between its hooks: `before<name>`, then `work()`, then `after<name>` once the work exits 0.
    - It answers the work's code, or 1 after a failed hook's line; a failed `before<name>` means the work never ran.
    - A null root (a command outside a repo) runs the work alone.
    - Its callers: `dispatch` in `workkit/main.js`, for every write command the router wraps (`wrappedEvent`), and `ship/ship.js`'s body for `Ship`, with the ship's version.
  - It reads the repo's merged settings (`settingsAt` in `lib/settings.js`): the kit's defaults, then `~/.workkit/settings.json`, then the repo's tracked `.workkit/settings.json`.
  - It runs nothing unless the repo's own file parses and says `"enabled": true` (`optedIn`), so a repo whose file does not parse runs no hook and its command still runs.
    - A repo without it whose merged settings declare hooks for the event prints `hooks: <event>: hooks run only where .workkit/settings.json says "enabled": true`, 0.
  - The entries pass the one check (`commandsOf` in `lib/hook-entries.js`); each runs through `bash -c` from the repo root, in order, its output passed through, after a `hooks: <event> [i/n] <command>` line.
    - In a cloud session and in CI (`isCloud`, `inActions` in `lib/cloud.js`) a `"local": true` entry is skipped with `hooks: <event> [i/n] <command> skipped: local only, this is a cloud session` (or `this is CI`), and the rest run.
    - In GitHub Actions each command's output folds between `::group::<command>` and `::endgroup::`, printed on stdout so they land in order with the command's own output.
    - A command exiting non-zero prints `hooks: <event> <command> exited <code>` (`did not finish (<signal>)`, `could not be run, <error code>`), 1, the later ones not run.
  - These are one `hooks:` line naming the fault, 1, nothing run: a `hooks` in any layer that is no object (`faultsAt`, `faultsUnder`), or a `hooks.<event>` of the wrong shape (not an array, an entry with no non-empty string `command`, or a `local` that is not `true` or `false`).
  - `hookEnv(root, event, version)` is each hook's environment: this process's, every outer value of the five dropped first, then each with a value set, one with none left unset:
    - `WORKKIT_EVENT`, the event, and `WORKKIT_REPO`, the `owner/name` of a GitHub origin (`repoSlug` in `changelog/changelog-links.js`);
    - with a version, `WORKKIT_VERSION`, `WORKKIT_TAG` (`v<version>`) and `WORKKIT_PREVIOUS_TAG` (`previousTag` in `ship/release-commits.js`); only a ship stage, or the ship's own pair on a versioned ship, passes one.
    - A shallow clone (`isShallow` in `lib/git.js`) with a version and no previous tag found prints `hooks: this clone is shallow, so WORKKIT_PREVIOUS_TAG is unset; git fetch --unshallow gives the hooks the full history`.
  - `.github/scripts/ci-hooks.js <beforeInstall|afterInstall> [repo]` is CI's caller, on the kit's Node, exiting with `runHooks`' code.
- `lib/reach.js`:
  - `inReach(slug, root)` is whether `owner/name` is in reach of a call from `root`, any letter case: `root`'s origin slug, an enabled roster repo still opted in (`rosterRoots`, each origin read from its git config by `configSlugSync` in `hooks/mods/optin.js`, `git` started only for a config that reads in another file or rewrites urls), or the home repo (`homeSlug`).
    - Null when the roster does not parse and the slug is neither `root`'s nor the home repo's.
    - `root`'s slug is its origin, never the remote gh takes (`ghRepoSlug`): from a fork clone, a write to upstream is a write to someone else's repo, so it stays an ask.
  - Its users: the `workkit issue` verbs (`issue/lib.js`) and `safety:reach-guard` (`reachFacts` in `hooks/mods/reach-guard.js`).
- `lib/write.js`:
  - `writeWhole(file, text, { mode })` writes through a temp file beside `file` and a rename, so a reader never sees it half-written.
    - A `mode` creates the temp file new at it, never wider even for a moment: the sign-in and the token cache write theirs at 0600.
    - Before the rename the temp file is set to exactly that `mode`, so the umask cannot narrow it, a failed set leaves the file as it was, and no caller sets it again.
    - The rename goes through `whileHeld` (`lib/held.js`); a write or rename that still fails removes the temp file and throws its error.
    - The temp file is `tempOf(file)` (the `lib/temp.js` entry).
  - `editJson(file, change, { create })` is a JSON file changed whole, the kit's one safe JSON edit.
    - The value is read through every link to its target and handed to `change`.
    - What `change` returns is written as two-space JSON and one newline, through `writeWhole` beside the target, the target's mode kept, so a link stays a link.
    - It answers true when written. A failure warns the shell's `settings:` line, leaves the file as it was and no temp file, and answers false.
    - With `create: true` a missing file starts as `{}`, and a failed edit takes it away again.
    - Its callers: the heal's state step (`standards/state.js`), for the opt-in, the decline and the roster; the home slug's write (`home/options.js`), the `file:` specs' repoint (`home/repo.js`), the Discussions cache (`lib/discussions.js`), and the command's allow rules and site answers (`workkit/allow.js`, `workkit/site.js`).
  - `readJsonText(file)` is a JSON file's value as jq reads it: `{ value }`, null for a blank file, undefined when it cannot be read or does not parse.
    - `editJson` reads the old value through it, and the publish's preflight (`publish.js`) refuses a settings file it answers undefined for.
- `lib/temp.js`:
  - `tempOf(file)` is this process's temp file for a write of `file`, `<file>.tmp.<pid>` beside it: the form's one home.
    - The judge of a temp name, `isTempName(name, base)`, lives here, used by `leftTemps`.
    - Its twin in `hooks/mods/text.js` judges a work folder's emptiness (`folderEmpty` in `hooks/mods/work.js`).
    - Two copies, since an in-process mod cannot load this file and a copy of `workflow/` alone cannot load that one; `test/scripts/one-home.test.js` pins them equal.
    - Its callers: `writeWhole` (`lib/write.js`), the link maker (`link` in `lib/link.js`) and the saver of a test run's log (`saveRun` in `lib/saved-runs.js`).
  - `leftTemps(file)` is the temp files killed writes of `file` left: each `<name>.tmp.<digits>` in its folder whose process is gone, in name order.
    - One whose `<digits>` still runs (`pidAlive`, `lib/proc-state.js`) is a write in flight, kept, so a second heal never removes the first one's temp before its rename; 0, or a pid past the largest `process.kill` takes, is never a live writer.
    - Its folder is listed under the one listing rule (`namesIn`, `lib/read.js`).
    - Its caller: the heal's sweep (`removeLeftTemps`, `standards/temps.js`).
- `lib/voice.js`:
  - The kit's one voice ([Output](#output)), requiring only `lib/say.js`; the command, the heal, the jobs and the tower's logger build their lines from it.
  - `colorOn(stream)` is the one color gate: `WORKKIT_COLOR=0`, `NO_COLOR` or a dumb `TERM` is no, `WORKKIT_COLOR=1` stands in for a terminal, else the stream's `isTTY`.
    - `lib/attach.js` and `tower/api/lib/log.js` require it.
  - `ok`, `skip`, `info`, `warn` and `error(message)` print one line each, in the glyph, colors, `task:` split and indent of its level.
    - A reporting line goes to stdout, or to stderr under `WORKKIT_LOG_STDERR=1`; a warning and an error always to stderr. `skip` and `info` are silent under quiet.
  - `title(message)` and `section(message)` print a command's heading and a section's (an empty line first), in bold and bold cyan, and set the two-space indent for this process alone; `done(message)` is the closing line, `✨ <message>` in bold green. All three are silent under quiet.
    - `indent()` is the indent a line opens with: the one `title` or `section` set in this process, else `WORKKIT_LOG_INDENT`, else none. No program the process starts inherits the set one.
  - `plain(text)` is each line with its colors, its indent and its glyph taken off, so a relay re-says it under its own (the morning's runner step, the command's engine lines).
  - `ESCAPE` is the one pattern of a color escape, which `plain` takes off and `tower/start.js` strips before it judges a line. It is global, so it goes to `.replace`, never `.test`.
  - `warnLines(topic, text)`: each non-blank line warned, prefixed `<topic>: ` unless it opens with that already.
  - `wait(message)` prints `<indent>⏳ <message>...` once on stderr, nothing under quiet; the caller then runs its command. No frame, no cursor code.
  - `setQuiet(on)` is quiet for this process alone, read beside `WORKKIT_QUIET=1` in the environment, and never in the environment of a program the process starts; `quiet()` is whether either holds.
    - Its callers: the publish's `--quiet` (`publish.js`), so the heal it starts prints what it prints for any caller, and `update --auto`.
  - `PALETTE`, `paint` and `said` are the escapes and a level's line before its indent, which the tower's logger prints through `console`.
  - Every variable is read at the call, never at load.
- `lib/spin.js`:
  - `spin(message, run, { line })` is the moving wait line ([Output](#output)): it calls `run()` and answers what it answers, a promise as a promise of the same value, and what it throws goes on.
  - `openDevice(device)` opens the terminal device a logged command names (`WORKKIT_COMMAND_TERMINAL`) for append, null for none or for a device that does not open.
  - `spinFd()` is the descriptor the frames draw on: `openDevice`'s on `WORKKIT_COMMAND_TERMINAL`, else 2. No other descriptor is read.
  - `framesOn(fd)` is the rule for frames: `WORKKIT_SPIN=1` always, `WORKKIT_SPIN=0` never, otherwise on a device `spinFd` opened, and on stderr only when it is a terminal.
  - `startFrames(fd, message, deadline)` is the drawer; `startSpinner(message, deadline)` opens, checks and starts it, and answers a stop that also closes an opened device, or null where no frames draw; a device it opened is closed too when the frames do not draw or cannot start. `poll` in `lib/flows.js` counts down through it.
- `lib/flows.js`:
  - `interactive(io)`, `askYes(prompt, fallback, io)`, `readLine(io)`, `enterToOpen(url, label, what, io)`, `opener({ platform, env })`, `openUrl(url, io)` and `poll(message, ms, check, io)`: the questions a step asks at a terminal.
    - `interactive` is whether stdin is a terminal; `askYes` answers `true` or `false`, each question awaited.
    - `readLine` is one line read after whatever an earlier question left unread on the same stdin, trimmed; a last line with no newline is still the answer, and a closed stdin with nothing left is `''`.
    - `opener` is this machine's browser opener, `open` on macOS and `xdg-open` elsewhere, when it is on PATH, else null; `openUrl` and the token handover open through it.
  - `io` is `{ stdin, stderr }`, the process's own by default, so a case hands in a terminal of its own (`test/lib/io-streams.js`).
  - `poll`'s `check` may be async; its wait between two checks is `ms`, and its countdown draws whole seconds (`ms` rounded up) through `startSpinner` (`lib/spin.js`), under the rule the frames follow.
    - Its callers: the categories poll (`home/services.js`, `WORKKIT_HOME_POLL_INTERVAL`, 5000) and the App's install wait (`workkit/identity.js`, 15000).
  - Its callers: home's setup question (`home/wizard.js`), the categories' walkthrough (`home/services.js`), and the command's steps (`workkit/kit.js`, `install.js`, `site.js`, `secrets.js`, `token.js` and `identity.js`).
- `lib/platform.js`:
  - `nativePath(path, { platform, variable })`, `inPluginCache(kitDir)` and `cloneOutranks(kitDir, linkedDir)`: the native spelling of a path, the one a machine-roster key is written and looked up under, and the plugin cache rule and the rule that a clone outranks it.
    - `inPluginCache` is whether a kit is the workkit plugin's copy in Claude's plugin cache: its manifest names `workkit`, and its physical path lies under the physical `<claude home>/plugins/cache/`.
    - `cloneOutranks` is that, and the folder a machine-wide link names a checkout of the kit (`isKitCheckout`), so a cached kit leaves the link as current. The engine's address, the git hooks step, the command's links, `doctor` and the job installer read them; the setup pester (`hooks/mods/standards.js`) asks `standards.js --in-cache`.
  - `nativePath` is the path unchanged off Windows. `platform` is the system it spells for, read once at load by default; `variable` is the variable the path was read from, which the stop line names.
    - On Windows a path that starts with a drive letter, `:` and a separator, or with two separators, is read with no program started, so a task's PATH without Git Bash still answers.
    - Any other path goes through `cygpath -m`; a failed `cygpath` throws, since an empty roster key is worse than none.
      - The error carries the code `WK_UNREAD_PATH`, exported as `UNREAD_PATH` for a caller that tells it from any other error (the doctor's `reportHomes`).
      - `unreadPathStop(err)` is the stop each program started alone that reads one of these folders makes of it: one line on stderr naming the variable, its value and the fix (start from Git Bash, or set the variable to a drive path), then 1; any other error is thrown on.
        - A path read from no variable prints the path alone and only the Git Bash fix.
        - It takes a time value `msOf` refused too (the code `REFUSED_MS`, exported beside `UNREAD_PATH`): `msOf`'s own line, then 1.
        - Its callers: the command (`workkit/main.js`), `standards.js`, `note.js`, `home.js`, `publish.js`, `publish/build.js`, `morning-task.js`, `script-shell.js` and the three `public/` verbs (through `main` of `public/lib.js`).
        - And the programs that start, follow or end a run, for its time values: `supervise.js`, `prove.js`, `watch.js` and `ship/ship.js`, its body included.
        - And the jobs': `install.js`, `morning.js`, `claude-nightly.js` and its `nightly-payload.js`, `brief-dispatch.js`, and `morning/brief/brief-payload.js`.
        - A program only `workkit <verb>` starts leaves the stop to the command, whose kit reads the same folders first; `lib/detach.js` leaves it to the program that calls `lib/runs.js`.
      - `errorStop(err, lineOf)` is the stop a program makes of any error its top caught: nativePath's and `msOf`'s are `unreadPathStop`'s line, any other is `lineOf(err)` (the message by default) as one line on stderr, and 1 either way.
        - Its callers: `identity/login.js`, `identity/token.js` and `identity/call.js` (the bare message), `publish/site-repos.js` (`site-repos: <message>; nothing was written`) and the `gh` shim's `failed` in `identity/shim.js` (`gh: the workkit shim failed: <message>`).
    - Either Windows answer has each `\` made `/` and a trailing slash trimmed, a drive root (`C:/`) kept whole, so a folder the hooks read by its spelling is the same string here.
      - The trim is a twin of `shellDirOf`'s in `hooks/mods/markers.js`, since `lib/platform.js` reads no `hooks/` module (`standards.js` runs from a copy of `workflow/` alone); `test/hooks/twins.test.js` holds the two together.
  - `claudeHome({ env, home, platform })` is the claude home's one reader the `workflow/` programs share, read at the call from `env` (`process.env` by default): `WORKKIT_CLAUDE_HOME`, else `<home>/.claude`.
    - The `home` given is taken as is; without one it is `HOME`, else `os.homedir()`.
    - Each variable or home folder it reads itself is in its native spelling (`nativePath`), and the home is read only when `WORKKIT_CLAUDE_HOME` is unset.
    - It reads no `hooks/` module, since `standards.js` runs from a copy of `workflow/` alone.
    - `inPluginCache`, the heal's run object (`standards.js`) and the command's kit (`workkit/kit.js`, with its `env` and home) call it.
  - `physicalDir(dir)` is a folder's physical path, or null when it is not one: the read `inPluginCache` makes of both folders, and the installer's of the home and the engine link (`jobs/install.js`).
  - `physicalPath(p)` is a path with its folder resolved through every link and its file name kept as written, null when the folder does not resolve.
    - So the kit's file reached through a linked folder is the kit's, and a link to the file itself, set in another folder, is not.
    - Its callers: the compare of npm's script shell setup and doctor make (`workkit/npm-shell.js`), and doctor's `gh` and `git` shim checks (`workkit/doctor-machine.js`).
  - `relSlashed(root, file, paths = path)` is `file`'s path from `root` with `/` between its parts on every platform, as git and the kit's lists spell it: the one home of that spelling. `paths` is the `node:path` flavor both are read with (`path.win32` for Windows).
    - Its callers: the home repo's seed and runner (`home/seed.js`, `home/runner.js`), the workspace graph (`lib/workspaces.js`), the release's package names (`ship/release.js`), the heal's temp sweep lines (`repoSpell`, `standards/temps.js`) and the kit's suites.
    - And a red proof's root-relative path (`proof/red.js`) and a tree copy's (`relIn`, `lib/tree-copy.js`), each after its own check that the path lies inside the root.
    - workkit-core's `suiteName` is its twin in the published package, which cannot require this file; `test/hooks/twins.test.js` holds the two to one answer over POSIX and Windows paths, and `test/scripts/one-home.test.js` fails on a third spelling anywhere in the kit.
- `lib/link.js`:
  - Requiring only `lib/temp.js`.
  - `link(target, address)` is the atomic link maker: a link made beside the address at its temp name (`tempOf`), then renamed onto it, so no other session sees a gap; true when the address now resolves to the target. It removes nothing, but on Windows, which renames nothing onto a folder link, a link there naming something else: it goes, then the rename is tried again.
  - `mvLink(from, to)` is a rename that replaces the name at `to`, never landing inside a folder a link there names.
  - `isLink(path)` is whether a path is a symlink, a dangling one included; `physical(path)` is its spelling through every link, or null.
  - `cwdOf(env)` is the folder the call runs in as its shell spells it: `PWD` while it names this process's folder, as bash keeps it, else the physical one; a `PWD` that is gone names none.
    - Its callers: the `gh` shim's call (`identity/call.js`), for the gate's cwd and the journal's folder, and `standards.js`, for the repo folder a mode reads by default.
- `lib/participation.js`:
  - `githooksKit(root, folder)` (the kit root, or null), `githooksSpelled(folder)` and `githooksKitlike(root, folder)`: rule for rule the `wk_githooks_*` of `githooks/hook.sh` (the `githooks/` entry), which the heal's git hooks step asks.
  - `gitHooksInstalled(root)` is the folder `core.hooksPath` names when it is a kit's hooks folder by `githooksKit`, read with `--path` so a `~/` spelling is expanded (`localConfig` of `lib/git.js`); null for any other value or none.
    - The script shell's re-point asks it first, so hooks already set start no heal; `workkit setup` and `doctor` ask it for their This repo line (`gitHooksLine` in `workkit/setup.js`).
  - `executable(file)` is whether a file is there and executable; the publish's switch step asks it of the clone's omega binary (`publish.js`).
- `lib/repo.js`:
  - `repoSlug(dir)` (the origin's `owner/name` by `slugFromRemote`, or `''`), `ghRepoSlug(dir, env)`, `ghCountedHosts(text, env)`, `isKitCheckout(dir)`, `namesCorePackage(pkg)`, `hasCorePackage(dir)` and `isCoreFile(file)`.
  - `ghRepoSlug` is the `owner/name` gh acts on from `dir` for a call naming no repo, or `''`: `ghDefaultRepo` over its remotes, each on a host `ghCountedHosts` counts, its hosts file read at `ghHostsPath` of `hooks/mods/optin.js` (never in a cloud session).
  - `ghCountedHosts` is `ghHostsOf` over the hosts text and `GH_HOST`, or null in a cloud session, every host counted; the hooks module's twin is `ghCountedHosts` in `hooks/mods/optin.js` (`docs/hooks.md` § Platforms).
    - The `gh` shim's call repo, `workkit batch`'s bare issue numbers (after `GH_REPO`, as `gh issue view <n>` reads one, read once per call), and the full-suite hold (`lib/hold.js`) read it; the hooks module's twin is `ghRepoSlug` in `hooks/mods/optin.js`.
  - `isKitCheckout` is whether `dir` lies in a git working tree whose top holds `KIT_FILE`, `workflow/workkit.js`, the kit's command: a checkout of the kit itself under any origin or none, never a repo merely named `workkit` such as the home repo's clone. A copy outside git is none.
    - The engine's address, `cloneOutranks` and the caller's by-path form (`checksRewrite`) read it, and the kit's CI copy (`.github/scripts/ci-kit.js`) checks the kit it copies by it.
  - `namesCorePackage` is whether a parsed `package.json` names `workkit-core` in any dependency field (`depNamesOf` of `lib/dep-names.js`); a value that is not an object names none.
    - It requires `isPlain` from `hooks/mods/settings.js` at the call, so the file loads with no `hooks/` beside it.
    - `safety:proof-guard` asks it of a touched test file's package (`docs/hooks.md` § `safety:proof-guard`).
  - `hasCorePackage` is `namesCorePackage` over `<dir>/package.json`, which the heal's test runner check asks.
  - `isCoreFile` is whether a file is workkit-core's own (the runner or its harness): the nearest `package.json` at or above its folder names `workkit-core`; `''` is none.
    - `workkit proof red` (`proof/red.js`) asks it of a load failure's requiring file when the run left no test summary.
  - Each reads the package name from the file's one constant, `CORE_PACKAGE` (not exported).
- `lib/discussions.js`:
  - `ready()`, `meta(slug, { refresh })`, `enable(slug)`, `CATEGORIES` and `BRIEF_CATEGORY` (`Brief`, one of the four).
    - `ready()` is `gh` on PATH. `meta` answers the cached or fetched meta as an object, or null with no `gh` or when the API could not answer; `enable` answers `{ code, why }`, code 0 turned on, 2 already on, 1 could not, `why` then its cause (`ghSaid`, `readWhy`), which the wizard's warning ends on.
  - `resolveCategory(slug, name)` answers `{ found, why }`, `found` the category a post lands in, `{ id, name, fellBack }`: a miss is refreshed once, then falls back to `General`, `Announcements`, then the repo's first category.
    - `found` is null when the API could not answer or the repo has none, `why` then its cause: `GH_MISSING`, gh's reason (`readWhy`), or `the repo has no discussion category`.
  - `list(slug, category, since, limit)` answers `{ posts, why }`, `posts` the posts in a category created at or after `since`, newest first, `{ title, createdAt, body }` each, or null with its cause.
  - `create(slug, categoryId, title, bodyFile)` posts one, answering `{ url, why }`: its URL, or null with its cause, `gh's answer did not parse` for an answer holding no URL.
  - The summaries' and the brief's lines for a post that did not land end on that `why`, before their `; skipped` or `; nothing posted` tail.
  - Each `gh` call goes through `spin` with its message and `{ line: false }`, and the cache is written through `editJson` under the state mutex.
  - Its callers: home's Discussions step (`home/services.js`), the summaries (`jobs/claude-nightly.js`), the brief's post (`jobs/morning/brief-publish.js`), and the `gh` check of the marker and the cloud brief (`jobs/morning/`).
- `lib/day.js`:
  - `today(now)` is the local calendar's date of `now` (this moment by default) as `date '+%Y-%m-%d'` prints it: the release heading (`ship/release.js`), the publish commit (`publish.js`), the jobs' log stamp (`jobs/lib/notes.js`), the tower's usage days (`tower/api/lib/telemetry/read.js`), and the summaries' and the brief's titled dates (`jobs/claude-nightly.js`, `jobs/morning/brief-publish.js`).
  - Its two-digit field is `pad` of `hooks/mods/log.js`, the one home of it; the jobs' log stamp (`jobs/lib/notes.js`) takes its time half from there too.
- `lib/interrupt.js`:
  - `holdSignals()` holds `END_SIGNALS` (`lib/detach.js`: HUP, INT and TERM) for the process and answers `{ run, interrupted, signalled, end }`.
    - `run(cmd, args, options)` starts a program in the background and answers as `spawnSync` answers; a signal caught meanwhile is handed on to it, and the run rejects with `Interrupted`.
    - `interrupted()` is the signal caught so far, or null, read after one turn of the event loop.
    - `signalled()` is a promise of the first signal caught, settled at once when one was caught already, for a caller that waits on it.
    - `end()` gives the signals back and raises the caught one again, so the process ends by it; on Windows, with no signal to end by, its code (`signalCode`) is the exit code, which the caller keeps.
  - `Interrupted` is the error a held run rejects with, its `signal` the one caught.
  - A sync child holds the thread, so a signal sent to the Node process alone lands once that child ends.
  - Its callers: the publish (`publish.js`), the build program (`publish/build.js`), the summaries (`jobs/claude-nightly.js`) and the morning (`jobs/morning.js`), whose scratch folder goes before the signal ends each, and the tower starter (`tower/start.js`), which waits on `signalled()` and never calls `end()`, so a signal ends it with 0.
- `lib/ports.js`:
  - `portPids(port, { platform })` is the ids of the processes listening on a TCP port, each once, as numbers; empty when the port is free or neither tool is there.
    - Off Windows it is `lsof -bti tcp:<port> -sTCP:LISTEN`, whose `-b` skips the stat of every mount a stalled network share blocks.
    - On Windows it is `netstat -ano`'s `LISTENING` TCP rows whose local address ends in `:<port>` on either stack, so `:18693` is not 8693. The platform is a seam, so that rule is held on every machine.
  - `endPid(pid, signal)` ends one of them through `process.kill`; on Windows the id is a Windows id and the end is forceful whatever the signal. A process already gone is passed over.
  - Its caller: the tower starter (`tower/start.js`), which takes its two ports back before it starts the halves.
- `lib/regex.js`:
  - `escapeRegex(text)` is the text with every regex metacharacter escaped: the escape `home/seed.js`, `ship/release.js` and `ship/triggers.js` build their patterns with.
  - A hook mod outside the load set of `hooks/register.js` may import it; one inside that set keeps its own copy, as `hooks/mods/test-reminder.js` does.
- `lib/scratch.js`:
  - `withScratch(run, prefix, unmade)` makes a folder under the temp folder (`prefix`, `workkit.` by default, before mkdtemp's tail), calls `run(scratch)` and hands back what it handed back.
    - The folder goes whatever `run` did, a throw included; an async `run`'s once its promise settles.
    - No folder made: `run` is never called, and the answer is `unmade(err)`, given mkdtemp's error, else null; each caller says its own line for that.
  - Its callers:
    - home's seed, runner, doctor and heal (`home/`, prefix `workkit-home.`), the index copy (`lib/tree-hash.js`), the publish (`publish.js`);
    - the morning (`jobs/morning.js`), the summaries (`jobs/claude-nightly.js`), the installer (`jobs/install.js`, and its Windows half `jobs/lib/task-scheduler.js`);
    - the command log (`lib/command-log.js`) and the command's schedule step (`workkit/schedule.js`);
    - the stdin hand-over (`lib/stdin.js`'s `withStdinFile`), whose `unmade` names the reason in its could-not-run line.
- `lib/command-log.js`, the command's alone (`main.js` hands it a logged call):
  - `logName(argv)` is the name a call logs under, or null: `setup`, `update`, `doctor`, `publish`, `ship items`, `ship plan` and `proof red`.
    - The ship itself (bare, with a flag first or with a stage word, `stagesCall`) writes its own `ship.log` (the `ship/ship.js` entry), as the CI wait keeps its `ci.log`, so it is handed over unlogged and keeps the terminal.
  - `logPath(kit, name, cwd)` is its file.
    - A machine command's is `<user folder>/logs/<name>.log`, `~/.workkit/logs/` (`kit.userDir`, the machine folder `kitOf` reads).
    - A repo command's is `logPathOf` (`lib/run-paths.js`) of the repo holding the folder the call was made in, its space a dash (`ship-plan.log`, `proof-red.log`); outside a repo it is null, and the command runs unlogged.
  - `runLogged(kit, name, argv, dispatch)` runs the command again as a child of the running Node, `workkit.js` with the same arguments, its stdin the call's own, and answers its code. `dispatch` is `main.js`'s own route, the unlogged run in the same process.
    - Its stdout and its stderr are pipes. Each chunk reaches the call's own stdout and stderr as it comes, byte for byte, and is appended to a raw file in a scratch folder (`withScratch`). A reader of the call's own that went away stops the passing on, never the log.
    - The child's variables: `WORKKIT_COMMAND_LOG` is the raw file's path; `WORKKIT_COLOR=1` where the call's stdout is a terminal, unless it is set already, so the color shows as it does without the log.
    - `WORKKIT_COMMAND_TERMINAL` is the terminal device's name where the call's stderr is a terminal: `/dev/tty` on a Mac and on Linux, `CONOUT$` on Windows (`terminalDevice(platform)`).
    - `WORKKIT_COMMAND_MARKS=1` says the logger reads a secret step's marks (below). The logger sets the first and sets or removes the second itself, so neither is ever taken from the caller's own variables.
    - It sets no `FORCE_COLOR`, so a Node or Go tool the command runs (`npm`, `gh`) sees a pipe and prints without its own color.
    - From before the child's start to its end, INT is held off: a Ctrl-C at the terminal ends the child, and the log is written; the code is then 130. HUP and TERM are passed on to the child, the log is written when it ends, and the logger exits 129 or 143 (`childEnd`, `lib/child-end.js`).
    - At the end `plainLog(raw)` is the raw file as a terminal leaves it: each line's text after its last carriage return, its color and title codes removed, a line of blanks empty, every line closed by a newline.
    - The line `workkit <name>: exit <code>` follows, and the file is written beside the log first, then moved onto it (`writeWhole`). So the next run replaces the last, and two runs at once never mix.
    - A log folder that cannot be made, or a raw file that cannot be written, is the one line `workkit: could not write <file>, so <name> runs without its log`, and the command runs unlogged in the same process, with its own code.
    - A log that cannot be moved into place is `workkit: could not write <file>`; the code is still the child's.
    - A bad `logs.dir` exits 1 on its line, the command not run.
  - A call made with `WORKKIT_COMMAND_LOG` set is never logged again (`main.js`), so a step of a logged run writes no file of its own, and a `workkit` call under a logged command is in the outer log.
  - Every logged command runs on pipes, logged whole; the one program that needs the terminal, the ship, is not logged here.
  - `secretStep(kit, what, start)` is a step that shows a secret, kept out of the log wherever a log holds the call's streams, at a terminal or not, so no token or sign-in code reaches a file:
    - the token mint, `claude setup-token` under its pty (`workkit/secrets.js`);
    - the bot identity's sign-in, `identity/login.js` (`workkit/identity.js`).
    - Unlogged it runs as any step. Under a logged command its program runs on the terminal device as its stdout and stderr, and the log gets the one line `workkit: <what> ran on the terminal and is not in this log` in its place.
    - With no device (an agent's call, a cloud session) it runs on the call's own stdout and stderr. The command marks where the step begins and ends in each of its two streams; the logger passes those bytes on, keeps them out of the log, and removes the marks, a mark split across two chunks included. The log gets the same one line.
    - So `workkit setup --login` on a pipe still shows its one-time code, and `setup.log` holds no part of it.
    - Only with `WORKKIT_COMMAND_LOG` set and nothing reading the marks (`WORKKIT_COMMAND_MARKS` unset) is it skipped: `<what>: skipped; this command's output is not on a terminal`, its program not started.
    - The kit starts no `gh auth login`; it only names it.
    - The bot token client, `identity/token.js` in the `gh` shim, keeps the shim's streams: under a logged command its stderr is the log's pipe, so it offers no sign-in, and its line names `workkit setup --login`.
  - A spinner and the poll's countdown under a logged command draw on the terminal device `WORKKIT_COMMAND_TERMINAL` names (`spinFd` in `lib/spin.js`), so a spinner shows at the terminal and no frame enters the log.
    - With the variable unset, or a device that does not open, they draw on stderr, and only when stderr is a terminal, as an unlogged command does.
    - In Git Bash's own window a native Node sees no terminal at all, so no frames draw there; in cmd, PowerShell and Windows Terminal the device is `CONOUT$`.
- `lib/child-end.js`:
  - `childEnd(start, { reraise })` starts a child and waits on it as a shell waits on its foreground command, and answers `{ code, signal }`: its code (a signal's as 128 + its number), and the HUP or TERM this process caught.
    - `start` is a function answering the child (`spawn` of `lib/run.js`), called once the signals are held, so a Ctrl-C at any moment of the child's run, its start included, is the child's to answer and never ends this process by itself.
    - From before the start to the child's end, INT is held off (the terminal gave it to the child too), and HUP and TERM are passed on to the child.
    - A `start` that throws lets the signals go and rejects with its error; a child that fails to start later (`'error'`, a refused launch, `ENOENT`) rejects with that error.
    - A child that died by INT ends this process as by that INT, as bash does: its own INT handlers run, and with none it dies by the signal. `reraise: false`, the command log's own wait, answers that death as 130 instead, so the log is still written.
  - Its callers: `nodeRun` (`workkit/kit.js`), the command log, `workkit test`'s npm, the token mint's pty and the `gh` shim's `handOver` (`identity/shim.js`).
- `lib/bounded.js`:
  - `bounded(command, args, { bound, stdio, ...options })` runs one program to its end, stdin closed and both streams read by default, and answers `{ status, output, stdout, stderr, timedOut }`, `output` in the order the bytes came.
    - Past `bound` milliseconds its whole tree is ended (`endTreeOf`, `lib/tree.js`) and it answers 124, as `timeout` exits; a hang is a failure with no code of its own.
    - A failed start answers 127 (`startFailed`) with `<command>: <message>` in `output` and `stderr`.
    - A `bound` that is not a finite number above 0 throws a `TypeError` before anything starts.
  - `msOf(env, name, fallback)` is the one rule every millisecond variable is read by: `fallback` when `name` is unset, else decimal digits with `_` allowed between two groups (`1_800_000`), no leading zero, a whole number more than 0 and at most 2147483647 (the most a Node timer holds).
    - Any other value, an empty one included, throws `<NAME> must be a positive whole number of milliseconds, got <value>`, an empty value shown as `''`; none reads as the default.
    - The error carries the code `REFUSED_MS` (`lib/platform.js`), so a program's top prints it as one line and 1 (`unreadPathStop`).
    - A caller that says the line in its own voice (the release wait, the CI watch, the tower's API, the morning's `refusedStop`) lets every other error through.
    - workkit-core keeps the same rule and line in its own `test/lib/suite-timeout.js`, for `WORKKIT_SUITE_TIMEOUT`, since that package cannot require this file.
    - Its readers, each where it reads, so the throw ends that command: `WORKKIT_GH_TIMEOUT` (`ghTimeout`), `WORKKIT_PAGES_TIMEOUT` (180000, `kitOf` in `workkit/kit.js`), `WORKKIT_JOB_TIMEOUT` (900000, `jobTimeout` in `jobs/lib/machine.js`), `WORKKIT_HOME_POLL_INTERVAL` (5000, the categories poll in `home/services.js`).
    - And `WORKKIT_RUN_LAUNCH_TIMEOUT` (60000) and `WORKKIT_RUN_END_TIMEOUT` (30000) in `lib/run-lock.js`, `WORKKIT_RELEASE_TIMEOUT` (600000) and `WORKKIT_RELEASE_POLL_INTERVAL` (10000) in `releaseWait` (`ship/releases.js`).
    - And `WORKKIT_CI_WATCH_INTERVAL` (10000, `ship/watch.js`, whose `WORKKIT_CI_WATCH_TRIES` is a count, a whole number of 1 or more, else 6), and `WORKKIT_TOWER_IDLE_TIMEOUT` (2700000, the tower API's start).
  - `ghTimeout(env)` is the bound of a gh read the command's `kitOf` and the morning's marker read (`jobs/morning/marker.js`) share: `msOf(env, 'WORKKIT_GH_TIMEOUT', GH_TIMEOUT)`, `GH_TIMEOUT` 10000.
  - Its callers:
    - the cloud brief's secrets listing (`workkit/secrets.js`);
    - the bot identity's install lookup (`workkit/identity.js`);
    - the token handover's reads (`workkit/token.js`);
    - the tower's per-repo git reads (`tower/api/lib/health.js`);
    - the jobs' children, through `bounded` of `jobs/lib/machine.js`, which adds the jobs' default bound;
    - the issues read's children (`boundedRead` in `public/lib.js`), which `workkit batch`'s catch-up (`askIssues` in `batch/lib.js`) and the ship's release and close reads (`ghIssues`) make;
    - the cloud's REST answer to an issues read, a GET per issue (`getAsync` in `identity/rest.js`).
- `public/`:
  - Each script calls `gh` by name, so the shim (and in the cloud `identity/rest.js`) answers it.
  - `intake.js`: each open public issue with no `status:` label becomes a private `status:inbox`, `type:idea` issue.
    - Its first body line is `Public: <url>`, the report quoted under it.
    - When a private issue, open or closed, already carries that line, it only finishes the public side.
    - The public issue gets the intake comment, if it lacks one, then `status:inbox`.
    - So a refused comment is retried on the next run.
    - Its read of a resumed issue's comments is the bounded view (`ghView`): a read past `GH_TIMEOUT_MS` is a failed read, the issue not taken in.
    - A run with a private issue to file asks the work-guard once first (`workRefusal`, `lib/work-gate.js`), only where `sessionJudges` holds: a chat holding no work folder gets the refusal's lines, `work-guard: BLOCKED this issue create: ...`, exit 1, nothing written on either repo; a run that only finishes public sides is never held.
  - `mirror.js` (`<N>...` or `--all`, every open linked issue): the public issue's `status:` label becomes the private one's.
    - Every other `status:` label is removed, with no comment.
    - Its reads of a private issue and of a public issue's labels are the bounded view (`ghView`): a read past `GH_TIMEOUT_MS` is a failed read, that issue not mirrored.
  - `close.js` (`<version> <N>...`): one `gh issue close --comment`.
    - The comment is `Fixed in v<version>: <the issue's CHANGELOG entry>. Thanks for reporting it.`
    - One already closed is left alone.
    - Its reads of the private body and the public state are the bounded view (`ghView`): a read past `GH_TIMEOUT_MS` is a failed read. A failed body read fails that issue; a failed state read counts as open.
  - `lib.js`: the key, the link line, the `gh` calls; `ship/items.js` makes its own through `runGh` and `ghJson`.
    - `runGh(args, { cwd, input, timeoutMs })` runs `gh` by name, `input` its stdin when given, a run past `timeoutMs`, when given, ended and failed on `boundedGh`'s line.
      - The heal's label and branch protection steps (`standards/labels.js`) and `ship/close.js` call it too.
    - `ghSaid(res)` is a failed gh call's first stderr line, its cause (a hint such as the shim's `or run: workkit setup --bot` may follow it), `gh is not on this machine` (`GH_MISSING`) when the spawn's own error is ENOENT, else `gh failed`; its one home is `hooks/mods/gh.js`, which the guards read too, and `lib.js` hands it on.
      - It is the why of the heal's label and claim warnings, of `ship/close.js`'s failure lines, of `workkit/secrets.js`'s `gh secret set` warnings, of the home wizard's repo create, Discussions and Pages warnings, and of the publish's Pages teardown warning.
      - And of the gh login warning (`workkit/install.js`, `gh auth status`'s reason), of the brief dispatch's refusals (`jobs/brief-dispatch.js`), of the ship's CI watch (`ship/watch.js`), and of the `PublicError` a refused `ghWrite`, `ghJson` or `ghView` throws.
    - `readWhy(read)` (`hooks/mods/gh.js`) is why a read in the `{ ok, text, stderr }` shape gave no answer: `ghSaid` when gh failed, `gh returned nothing` (`GH_EMPTY`) when it succeeded with nothing, `gh's answer did not parse` (`GH_UNPARSED`) when its text was not what the reader takes. A cause gh never gave is never named.
      - It is the why of the token handover's skips, of the secrets listing and `gh auth token` lines, of the home wizard's login line, of the account read (`ghAccount`, `workkit/install.js`) behind the cloud's gh login and git identity warnings, of the morning's brief marker, of the note's `gh issue create` lines (`note.js`) and of the Discussions answers (`lib/discussions.js`).
      - And of each issue of a `workkit batch` issues read that came back with no data and no error of its own (`issuesAnswered` in `hooks/mods/gh.js`).
    - `GH_MISSING` (`hooks/mods/gh.js`, `gh is not on this machine`) is the cause a step names when gh is not on PATH: the home wizard's (`home/repo.js`), the Discussions calls, the brief dispatch, the note, the publish's Pages teardown, the heal's label sync, setup's and doctor's gh check (`checkGh`, `workkit/install.js`) and the tower board's sweep (`tower/api/lib/board.js`).
    - `boundedGh(r, bound)` (`hooks/mods/gh.js`) is a `bounded` gh run in `runGh`'s shape, a run cut off at its bound carrying `no answer within <bound> ms` as its stderr, so `ghSaid` names the bound.
      - The issues reads (`boundedRead`, below), the token handover's (`workkit/token.js`), the secrets listing and the brief marker's board read go through it, and so does a `runGh` run past its `timeoutMs`.
    - `issueNumberOf(arg)` is an `N` or `#N` argument's number, or null; `issueNumbers(args)` throws a `PublicError` on the first null; `numbersOf(args)` is null on it, which `ship/close.js` and the `issue/` verbs read as the usage line.
    - The one bounded issue view is `gh issue view <n> [--repo <repo>] --json <fields>`, its arguments `viewArgs` (`issueViewArgv` of `hooks/mods/gh.js`, `gh` left off), each read bound to `GH_TIMEOUT_MS` there.
      - `ghView(gh, n, fields, repo, cwd)` reads it through the runner; the three verbs call it. A refusal, a timeout or an answer that is no JSON throws a `PublicError`.
    - `boundedRead(cwd)` is the issues read's runner: each gh run a child of its own (`bounded`), bound from its own start by `issuesReadBound` (`hooks/mods/gh.js`: `GH_TIMEOUT_MS`, longer in a cloud session), so the requests run at once.
    - `ghIssues(numbers, fields, cwd)` answers a promise of many issues of the folder's repo, read by the one issues reader (`readIssues` of `hooks/mods/gh.js`) through `boundedRead`, one request per 100.
      - Each issue answers its fields, or `error`, its own error or the request's cause; one whose comments run past the first page is viewed whole.
      - `issueReadFailed(error)` is the line the two callers print for one unread: `gh api graphql failed: <error>`.
      - `ship/close.js` and `ship/release.js` call it, one read for every issue they name.
  - A repo with no `public` key does nothing.
  - A key that is no slug is one line on stderr, and the pairing off.
  - A failed issue is one warning line and exit 1; the rest still run ([`docs/project-state.md`](../docs/project-state.md) § Capture).
- `slug.js`:
  - `slugFromRemote(url)` is `owner/repo` out of a remote in every form git writes one, the SSH shorthand and the HTTPS URL, and out of a local path in EITHER separator.
    - Git stores a remote exactly as it was typed, and a path typed natively on Windows comes back with backslashes.
    - The hooks module's copy (`hooks/mods/slug.js`) keeps the same trims in the same order, and the same regex, so the roster and the home repo's project list never disagree about what a repo is called.
  - `slugFromGhRepo(name)` reads a repo as gh takes one (`--repo`, `GH_REPO`): a bare `owner/repo` and `host/owner/repo` too, which no remote is. The `gh` shim reads a call's named repo through it (`identity/call.js`, `identity/gate.js`).
  - `ghDefaultRepo(remotes, hosts)` is the repo a gh call naming none acts on, from `git config --get-regexp ^remote\.`, in gh's own order: the remote `gh-resolved` marks, else `upstream`, `github`, `origin` (any letter case), then the rest by name.
    - Only a remote whose url's host is in `hosts` counts, as gh passes over a host it does not know; null counts every remote with a host, and so does a folder with no remote on a known host (an ssh alias such as `github-work`, which the kit cannot resolve). A local path, in any spelling, has no host and never counts.
    - `ghHostsOf(text, ghHost)` is the hosts gh resolves remotes on: `GH_HOST` alone when set, since gh then takes only a remote on it; else `github.com` and each top-level key of its `hosts.yml` text.
    - The `gh` shim reads a call's repo by them (`ghRepoSlug` in `lib/repo.js`, from `repoOf` in `identity/call.js`), and the hooks module's twin answers `$.workkit.ghRepo` (`docs/hooks.md` § Platforms).
  - It is its own file because three callers want the answer and none of them owns it:
    - the tower's roster (`tower/api/lib/repos.js`, which requires it from here);
    - the morning brief's composer, through that;
    - and `changelog/changelog-links.js`, which puts a GitHub-only check in front of it because the links it builds are GitHub's.
  - Beside it, `splitRepo(repo)` splits `owner/name` into its two parts and throws on any other shape, for `identity/token.js`.
  - It requires nothing, so this folder stays self-contained.
- `user-dir.js`:
  - `userDir(home)` is the machine folder, `WORKKIT_USER_DIR` first.
    - The morning's summaries and upstream news read it so.
    - So do `identity/login.js` for the sign-in, and `identity/token.js` for the settings and the token cache.
  - `homeUserDir(home)` is `.workkit` under the home, with `WORKKIT_USER_DIR` never read.
    - The tower's roster and the site's slug list read it so.
    - That is why the cloud morning pins `WORKKIT_USER_DIR` to that folder.
  - `towerDir(dir)` is the tower clone, `tower/` in the machine folder (`userDir()` by default), its one spelling; the heal's state step, the tower's repo list and the capture command read it.
  - `WORKKIT_DIR` is the folder's name, `.workkit`, in a home and in every repo alike.
  - `USER_SETTINGS_SEED` and `USER_REPOS_SEED` are the first text of the folder's settings file and roster: the heal's state step seeds them, `home/options.js` seeds the settings file before it records the home repo, and the cloud brief's machine (`jobs/morning/cloud-machine.js`) builds its two files on them.
  - Beyond Node it requires `lib/platform.js` alone, whose `nativePath` reads a set `WORKKIT_USER_DIR` in its native spelling.
- `identity/app.js`:
  - `CLIENT_ID`: the App's Client ID, a public value, the device flow's `client_id`.
  - `INSTALL_URL`: `https://github.com/apps/workkit-agent`, the App's page, the base `identity/install-page.js` builds the install page on.
  - The hosted token service's URL is the `identity.tokenUrl` setting, its default in `defaults/settings.json`.
  - Requires nothing.
- `identity/login.js`:
  - `signIn()` runs GitHub's device flow with the App's Client ID.
    - It asks `/login/device/code`, and prints the page and the code.
    - It polls `/login/oauth/access_token` at the server's interval, five seconds more on `slow_down`.
    - It reads the login from `GET /user`.
    - It writes `{ token, login }` to `loginFile()`, `~/.workkit/identity/login.json` (the folder 0700, the file 0600, through `writeWhole` of `lib/write.js`).
  - `readLogin` and `writeLogin` are the store.
    - `writeOwnerOnly(file, text)` is the owner-only write both the login and the token cache of `identity/token.js` go through: the folder 0700 (an existing one narrowed to it), then `writeWhole` at 0600.
  - `GITHUB_SERVER_URL` and `GITHUB_API_URL` override the two hosts.
    - `apiUrl()` is the second, which the install page reads too.
  - Run as `node login.js` it signs in.
    - `--open <opener>` also hands the verification page to that browser opener once, detached, before polling.
    - An opener that fails to start is one `could not open the browser` line on stderr, and the flow goes on.
  - `workkit setup --login` runs it.
    - So does the client, when a bookkeeping call at a keyboard finds no sign-in ([The bot identity](#the-bot-identity)).
- `identity/install-page.js`:
  - The install page is the page the client's not-installed refusal names.
  - `repoOwner(repo, { fetch, token })` is `{ login, id }` from one `GET /repos/<owner>/<repo>` at `apiUrl()`, or null when that read gives nothing.
    - That read follows an owner rename.
    - It is sent with the user's sign-in as the bearer, bounded at five seconds.
  - `ownerId(owner, { fetch })` is the id from the public `GET /users/<owner>`, sent with no bearer and bounded alike, or null.
    - It is the refusal's fallback, since the sign-in cannot see a private repo whose owner lacks the App.
  - `installPage(id)` is `INSTALL_URL` plus `/installations/new/permissions?suggested_target_id=<id>`.
    - No page without the id exists ([The bot identity](#the-bot-identity)).
- `identity/token.js`:
  - `tokenFor(repo)` returns the repo's App token: the cached one while it has more than five minutes left.
    - Else it asks the service for one, with the user's sign-in as the bearer, at `tokenUrlOf(settings)`.
    - That is `identity.tokenUrl` of the machine's merged settings (`settingsAt` in `lib/settings.js`), the kit's default the hosted service.
  - A failure is an `IdentityError` whose `code` is `not_signed_in`, `not_installed`, `no_write_access`, `service_refused` or `settings`.
    - `settings` is for a machine's settings file that is not a JSON object, or that holds an `identity` value that is no object (`faultsAt` in `lib/settings.js`).
    - Its message is that fault line and `; fix or remove it`, thrown before any request.
    - Injected `settings` are never checked.
  - Before the ask it reads the repo's canonical owner (`repoOwner`).
    - It asks once, under the canonical `<login>/<name>` when GitHub named it, else under the slug as sent.
    - The cache stays keyed by the slug as sent, so a cached token reads nothing.
  - Run as `node token.js <owner/repo>` it prints the token.
    - Or it exits 3 (not signed in), 4 (the App not installed on the repo) or 1 (anything else), with the message on stderr.
  - `--installation <owner/repo>` asks the same way and prints `installed` or `not installed`, the refusal on stderr.
  - `--probe <owner/repo>` prints the verdict alone, no install page, and makes no `ownerId` read.
  - `--status` prints `{ loginFile, signedIn, login, tokenUrl }`, the state setup and doctor report ([The bot identity](#the-bot-identity)).
- `identity/gh`:
  - Two lines, mode 755: `#!/usr/bin/env node`, then the line that runs `main` of `identity/shim.js` and ends with its code.
  - It is a Node file, so with no `node` on PATH `gh` does not start at all.
  - One Node process serves the call: the gate, the cloud calls and the token are functions it calls in process.
  - Two of the gate's reads still start a child Node. In a cloud session each `gh` read it makes of an issue, label, pr or release, and its issues read (`gh api graphql`), runs `identity/rest.js` (`identity/gate.js`). A proof-gated step under `WORKKIT_GATE_JUDGES=1` takes its tree id from `lib/tree-hash.js` (below).
- `identity/shim.js`:
  - `main(argv, env)` answers the exit code. Its floor check and its hand-over to the real `gh` are in syntax an older Node still reads.
  - Below the kit's floor (`lib/floor.js`) a Claude session's call (`CLAUDECODE=1`) gets the floor line on stderr and 1, but `gh auth` and a call under `WORKKIT_IDENTITY_OFF=1`.
    - Those, and any call outside a Claude session, go to the real `gh` untouched, with no line.
  - The real `gh` is the first file named `gh` (on Windows `gh.exe` too) on PATH after the folder PATH found the shim through.
    - Every folder met at or before that one is skipped, so a hop through another shim lands further down PATH and none loops.
    - None: `gh: no gh on PATH after the workkit shim at <path>`, and 127.
  - `handOver(gh, args, env, { onHeld, onExit })` runs the real `gh` as a child on the caller's own stdin, stdout and stderr, waited on as a shell waits on its foreground command (`childEnd` of `lib/child-end.js`).
    - The wait holds the signals before the spawn, which it is handed as a function; `onExit` is attached inside that function and runs once the child has ended.
    - `onHeld` runs right after, in the same synchronous run as the hold and the spawn, so the caller's handlers give way to the wait's with no gap.
    - HUP and TERM are passed on, INT is left to the terminal that sent it to both, and the shim ends with the child's code, a signal's as 128 plus its number.
  - At or above the floor it hands the call to `call` of `identity/call.js`, the real `gh` found.
  - A failure the call did not answer is one line and 1, never a stack (`errorStop`): `unreadPathStop`'s line for a path it could not read, else `gh: the workkit shim failed: <reason>`, the same line when the kit's `lib/platform.js` will not load.
- `identity/call.js`:
  - It resolves the call's repo once (`repoOf`): the `--repo`/`-R` value in any spelling gh takes, else `GH_REPO`, else a github.com issue or pull request URL among the arguments (never a body's or a title's), else the cwd's remote gh takes (`ghRepoSlug` in `lib/repo.js`).
  - Then it hands the call to the gate first (`judge` of `identity/gate.js`), the owner's terminal calls included.
    - That is every call but `gh auth`, and one under `WORKKIT_IDENTITY_OFF=1`.
    - A `-` value of `--body-file`, `-F` or `--input`, or a field's `@-`, a value joined to `-F` (`-F-`, `-Fquery=@-`) too, is pointed at one temp file holding stdin, removed at the call's end (`stdinFile`).
      - An INT, TERM or HUP before the child's wait holds the signals removes it too, and the shim then ends by that signal (on Windows, by its code).
      - The call hands `handOver` `stdin.release` as `onHeld`, which takes those handlers off once the wait holds the signals, and `stdin.remove` as `onExit`, which removes the file once the real `gh` has ended.
    - So the gate reads the body gh will send.
    - The gate's code 1 is a bounce, its text already on stderr, and the call ends with it before the real `gh` runs. A gate that throws is `gateFailed`'s line and 1.
  - The gate's session half rules only where `sessionJudges` (`hooks/mods/gate.js`) holds for the cwd's git toplevel.
    - There the call hands the gate `WORKKIT_GATE_JUDGES=1`.
    - Everywhere else, outside a repo included, the variable is unset: the leak scan runs, and `safety:reach-guard` alone where the session's own project root opted in (the gate's `reachJudges`).
  - In a cloud session (`isCloud`) the kit's issue, label, auth, pr and release verbs and every `gh api graphql` call go to `served` of `identity/rest.js`, in process; any other verb runs the real `gh` with the repo in `GH_REPO`.
    - `rest.js` answers the kit's issues read over REST and hands any other graphql call to the real `gh` as it came.
    - No token is fetched there ([The bot identity](#the-bot-identity)).
  - Inside a Claude session, a bookkeeping call (`botVerb`) runs the real `gh` with the App's token in `GH_TOKEN` for that one child, or not at all.
    - That holds for a call on a rostered repo, and for one on the public repo an enabled rostered one names as its `public` in its merged settings.
    - The roster is read as JSON. The rostered match is `rosterPath` (`hooks/mods/optin.js`), each folder's origin read from its git config file, `git` started only for a config that reads in another file or rewrites urls (`docs/hooks.md` § `safety:proof-guard`); the public match reads each enabled folder's merged settings.
    - The token is `tokenAnswer` of `identity/token.js`: code 0 hands it over; any other ends the call with the client's code, its message already on stderr.
  - It keeps no copy of the credential rules: it relays the client's exit code and message.
  - Everything else runs the real `gh` untouched, through `handOver`.
  - In a Claude session, on code 0, when the gate gave a journal line, the call appends it to the gh journal (`journalPath` in `hooks/mods/markers.js`), under the cwd's git toplevel, else the cwd.
    - It appends the line, then sweeps the markers (`sweepMarkers` in `lib/lock.js`), and then ends with the child's code.
    - A journal that cannot take the line is one stderr line, never a failed call.
  - Past the gate, any other end gives back every grant the gate's pass used up, into the owner message it was spent from alone (its `spent`, through `giveBackSpent` of `identity/gate.js`): the token client's code or throw, the real `gh`'s or the cloud's REST run's non-zero code, a throw counted as 1.
    - The journal and the give-back sit in one place, the call's last step, so no return skips them.
    - Neither throws, so neither masks the call's own code or error, and the stdin file is removed after them whatever happens.
    - A grant it cannot give back is one stderr line naming it lost (`docs/hooks.md` § `safety:owner-pass`); a give-back that throws is one line naming every grant that may be lost.
  - It loads the gate, the session rule, the roster and the journal modules only where a call needs them, so a call the gate never sees (`gh auth`, `WORKKIT_IDENTITY_OFF=1`) loads none; what it reads of gh's argv comes from `identity/argv.js`.
- `identity/argv.js`:
  - `subAt(rest)`: the subcommand's place, the first word after the verb that is neither a flag nor the value of `-R`/`--repo`, -1 for none.
    - The rule's one home: `gate.js`, `rest.js` and `subOf` call it.
  - `subOf(argv)`: the subcommand under its real name, gh's own alias of one read as the name it stands for (`SUB_ALIASES`: `issue new`, `pr new`, `release new` are `create`, `ls` is `list`, `pr co` is `checkout`), `''` for none.
    - The rule's one home: `gate.js`, `rest.js`, `postsNothing` and the shim's bookkeeping test (`botVerb` in `identity/call.js`) call it, so every check sees `create` for `new`.
  - `flagWord(word)`: one flag word read whole, its name (`--title`, `-R`) and the value joined to it (`--title=<value>`, `-R<value>`, `-R=<value>`, the `=` after a short flag dropped as gh drops it), else `null`.
    - The rule's one home: the gate's flag read, `flagRepo` and the cloud parser in `rest.js` call it, each taking a value from the next word itself.
  - `flagRepo(args)`: the last `-R`/`--repo` value in any spelling, as gh reads a repeated one, else `null`; the shim's repo and the gate's hand-over of a read to `rest.js` read it.
  - `flagOn(values)`: whether a boolean flag is on from its values in order, its last read as gh reads it (bare is on, `false`, `0` or `f` in any case off); `asksHelp(rest)` is it over the `-h`/`--help` words, for `rest.js` and `botVerb`.
  - `postsNothing(argv)`: whether a call posts nothing, a read subcommand (`list`, `view`, `status`, `checks`, `diff`) or `issue develop --list` (`-l`) left on (`flagOn`).
    - The rule's one home: the gate's kind and `botVerb` call it.
  - `cloudServed(argv)`: whether a cloud session's shim hands the call to `rest.js`, an `issue`, `label`, `pr` or `release` verb or `gh api graphql` (whose issues read `rest.js` answers); `call.js` and the gate's reads ask it.
  - `ISSUE_URL`, and `ALIASES`, the short flags the gate reads as their long names, by verb.
  - `spellingsOf(verb, longs)` is every spelling of some long flags under a verb, the long names, then each short one `ALIASES` gives; the shim's prose, stdin and field flags are built through it.
  - It requires nothing, so a call the gate never sees loads no gate.
- `identity/gate.js`:
  - `classify(argv, repo)` reads the call from its argv:
    - the verb, and the subcommand by `subOf`, under its real name;
    - the repo, its last `--repo` when it was given none;
    - the issue and pull request numbers among the positionals, an issue URL's included;
    - a `gh issue transfer`'s destination slug, the positional after the issue (`dest`, else `''`);
    - the `--add-label`/`--label` and `--remove-label` values, the title, the body files;
    - an `api` call's method and endpoint, its subcommand the method lowered (`graphql` for a graphql call), and its `queryFiles`, the body files a graphql document can ride in (`--input`, `-F query=@<file>`);
    - the node ids a graphql call's field values name, each string literal read decoded (`ids`, `nodeIds` in `hooks/mods/reach-guard.js`), else `[]`;
    - a graphql call's documents, its `query` field values (`documents`, else `[]`), to which `judge` adds each query file's.
  - `subAt`, `subOf`, `flagOn` and the short flags' long names (`ALIASES`) are `identity/argv.js`'s; it exports `classify`, `journalLine`, `sessionGates`, `judge`, `giveBackSpent`, `main` and `gateFailed`.
  - It gives one step `{ sub, number, add, remove }` per number the call names.
    - An `issue create` is one step carrying `title`.
  - It gives the call's kind.
    - A write is `issue`, `pr` or `label` with a subcommand, no help flag left on (`-h`/`--help`, its last value by `flagOn`, so `--help=false` is off), that is not `checkout` and posts something (`postsNothing`: not `list`, `view`, `status`, `checks`, `diff`, nor `issue develop --list`).
    - Or a write is an `api` call whose method is not GET or HEAD, with no help flag left on.
    - The method is the last `-X`/`--method`, as gh reads a repeated one, else POST when it sends a field or `--input`, else GET.
    - A `graphql` call is a write only when its document holds an operation opening with the `mutation` keyword at its top level (`mutates` in `hooks/mods/graphql.js`): its `query` field, or (in `judge`, which reads them) a query file, an `--input` body by its `query`.
      - A query file `judge` cannot read makes it a write it names (`unread`), which `safety:reach-guard` refuses; `judge` adds the ids every body file names.
  - An `api` write to `repos/<o>/<n>/issues/<N>` or its `labels` reads its `-f`/`-F`/`--field`/`--raw-field` values:
    - `state=closed` is a `close` step. With `state_reason` `not_planned` or `duplicate`, it is one that builds nothing.
    - `labels[]=`/`labels=` is an `edit` step adding them.
    - A DELETE of `labels/<name>` is an `edit` removing it.
  - Any `api` call to `repos/<o>/<n>/issues` or `repos/<o>/<n>/pulls`, or a path below either (an issue, its labels, its comments, a comment by id, a pull request's reviews), names that endpoint's `<o>/<n>` as its repo (`THREADS_PATH`).
  - A close with `--reason` `not planned` or `duplicate` (`-r` the same flag, any letter case), or with `--duplicate-of`, builds nothing (`nothingBuilt`).
  - `judge(args, env)` runs the leak scan on every call; `main` is its program form, `node gate.js <cwd> <gh argv...>`.
    - The scan is `leakVerdict` in `hooks/mods/issue-guard.js`, over the argv joined by newlines and every body file's text, with `leakFacts` for the cwd.
    - The one call it skips is one whose whole job is sending a value to GitHub's encrypted store (`sendsToStore`).
    - That is the `secret` and `variable` verbs, and an `api` write to an Actions secret or variable endpoint.
  - With `WORKKIT_GATE_JUDGES=1` (the shim's `sessionJudges` answer) it runs the gates on an issue's steps too (`gatesOf`):
    - first, a creation (`creates`: `gh issue create`, `gh pr create` (gh's `new` of either), `gh issue transfer`, an `api` POST to a repo's issues or pulls route itself, or a graphql mutation naming a creating field) through `reachVerdict` (`reach-guard.js`), its facts `reachFacts(facts, call)`; a block there ends the call before any other gate reads anything or uses a `file` grant;
    - then a `gh issue create` or `gh pr create` through `workCreateVerdict` (`hooks/mods/work-guard.js`), refused while the session in `CLAUDE_CODE_SESSION_ID` holds no work folder (`docs/hooks.md` § `safety:work-guard`); a block there ends the call before any other gate reads anything;
    - a close that builds something (not `nothingBuilt`), or a flip adding `status:qa` or `status:complete`, through `proofVerdict` (`proof-guard.js`);
    - a flip adding `status:specced` through `specVerdict` (`spec-guard.js`);
    - an `issue create` with a title through `findingsVerdict` (`findings-guard.js`), called once, its route read from the target repo's settings (`findingsRouteOf(facts, repo)`); a `file` line in the session's findings pass (`findingsPassOf`, `passPath` for `CLAUDE_CODE_SESSION_ID`) drops its block;
    - then `spendFindingsPass` uses a `file` grant up as `docs/hooks.md` § `safety:owner-pass` rules, a failed write refusing the create, and so a grant another call used first when the grant dropped the block (`needed`);
    - last, after every other gate passed, a creation on a repo the repos pass holds a slug line of uses that line up, one a step's word covers too (`spendReachPass`, through `reachSpent`); a refused repos spend gives back the `file` grant the findings spend took (`giveBackFindingsPass`), so a refused call uses no grant;
    - each with its facts from `lib/io.js`, whose run starts a child named `node` under the gate's own Node (`process.execPath`), so the tree id needs no node on PATH.
  - Without it, a creation still meets `reachVerdict` alone where the session rule holds for the session's own project root, its crew record's `cwd` (`reachJudges` in `reach-guard.js`), whatever the cwd; the work folder, proof, spec and findings gates do not run there.
  - A graphql creation's repos come from one `gh api graphql` read of its node ids (`nodeRead` in `hooks/mods/gh.js`); a read that fails blocks it (`docs/hooks.md` § `safety:reach-guard`).
  - The repo is `WORKKIT_GATE_REPO`, the one the shim resolved, so no `--repo` is ever unreadable.
  - Every `gh` read runs `WORKKIT_REAL_GH`: the real gh the shim found, in git's spelling of its path.
    - That spelling is `nativePath`'s, the one Node starts on Windows.
    - In a cloud session (`isCloud` in `lib/cloud.js`) an `issue`, `label`, `pr` or `release` read goes through `rest.js` over it, as the shim hands those verbs.
  - A block goes to stderr and answers code 1.
  - On a pass a notice goes to stderr, a line each verdict, as `githooks/judge.js` does, and it answers code 0.
    - The pass names what its gates used up (`spent`): whether the findings spend took a `file`, the repos whose slug line the reach spend took, and the passes' `stamp`; null for nothing, and on a block.
      - The stamp is the owner message's (`heldPassStamp` in `hooks/mods/markers.js`, null for none), read before any spend.
    - `giveBackSpent(spent, cwd, env)` gives each back through its pass's locked edit (`giveBackFindingsPass`, `giveBackReachPass`), answering the line of each it could not write, or one line naming every grant that may be lost when it threw; the shim's call runs it when the call then ends non-zero.
      - It and a refused repos spend's give-back (`reachSpent`) read the stamp again inside each pass's locked edit (`givenBack`, its edit awaited by `editMarker`): another one leaves that pass as it is, and one line names each such grant and says a newer owner message started new passes.
      - The owner-pass hook's pass program bumps the stamp before it takes any pass's lock, so the re-read and the give-back's write sit under the one lock the program's write takes too, and the race is closed (`docs/hooks.md` § `safety:owner-pass`).
        - The one gap left: a lock not taken in time (`takeLock`'s wait, or the pass program's budget) edits anyway, the rule every spend shares (`editMarker`).
  - A write's pass carries the journal line (`journalLine`), which `main` prints on stdout:
    - nine fields, `<epoch ms>\t<verb>\t<sub>\t<owner/name>\t<numbers>\t<labels added>\t<labels removed>\t<cwd>\t<session>`, the session the id in `CLAUDE_CODE_SESSION_ID`, empty outside a session;
    - the lists comma-joined, a tab or line break inside a field a space;
    - an `api` write's subcommand is the `close` or `edit` it makes, else its method lowercased.
  - A failure before a verdict is one stderr line and 1 (`gateFailed`), so the call does not run.
- `identity/pass-write.js`:
  - The `safety:owner-pass` hook's write of an owner prompt's passes, a program since the hooks module's engine offers no lock: `node pass-write.js '{"session","home","said"}'`, `home` the machine folder and `said` the prompt's read, its `repos` the granted slugs.
    - For a blocked command's grant note `said` is `grantRead`'s (`hooks/mods/triggers.js`), its outcome `grant`: the run writes the ship pass alone, no stamp ([`docs/hooks.md`](../docs/hooks.md) § `safety:owner-pass`).
  - `writePasses(request, { deadline })` runs each of `promptEdits` (`hooks/mods/markers.js`: the stamp one on by `nextStamp`, then each pass of `PASSES` its `passText` text through `passEdit`; for a grant note the ship pass's `grantText` alone) in turn through `editMarker` with `create` and `deadline`.
    - Null leaves no file (an emptied findings or repos pass removed), and a text the prompt leaves as it was has the file's time moved on, so the marker sweep spares a pass in use.
    - The program form's `deadline` is its one budget, `budgetDeadline(origin)`: `READER_LIMIT_MS` (`hooks/mods/owner-reader.js`, the hook's limit on the run) from the process's start, less `START_ROOM_MS`, the room for the node start and the writes after the deadline.
  - It exits 0 once all are written; a failed write is one stderr line through `sayAs` (`lib/say.js`), `pass-write: <why>`, and 1, the passes after it not written ([`docs/hooks.md`](../docs/hooks.md) § `safety:owner-pass`).
- `identity/rest.js`:
  - `run(argv, { gh, repo })` serves the kit's issue, label and auth verbs and its issues read (`api graphql`), and answers a promise of the exit code.
    - `served(argv, { gh, repo })` is `run` with any failure it does not relay said as its message on stderr and 1: the shim's call in its own process, and this file's program (`node rest.js <gh argv>`, the gate's reads), which sets its exit code once the promise settles.
    - Through `verbs()` it serves the pr and release ones of the two files below.
    - The issues read is one GET per issue, and one of its first 100 comments when asked, each its own bounded child (`getAsync`), at most `READS_AT_ONCE` (`hooks/mods/gh.js`) at once (`settledAtMost`), in GraphQL's answer shape; any other graphql call runs the real `gh` ([`docs/cloud.md`](../docs/cloud.md) § gh in a session).
    - It serves them as `gh api` calls through the real `gh`, its path and the repo handed by the shim (the program reads them from `WORKKIT_REAL_GH` and `GH_REPO`).
    - It prints gh's own output, and returns the exit code.
    - A failed `gh api` call's output and code are relayed as they came.
  - A call no verb names, or one asking `-h`/`--help`, runs the real `gh` as it came.
  - It exports the helpers the two files share: `api`, `getJson`, `send`, `parse`, `repoOf`, `fieldsOf`, `pick`, `printJson` and the rest, with `GhFailure` and `UsageError`.
    - They are set before its main run, so they are whole when `verbs()` requires the files at the call.
  - The verbs, fields and flags it serves are [`docs/cloud.md`](../docs/cloud.md) § gh in a session.
  - `issue close` takes the three reasons gh takes (`CLOSE_REASONS`: `completed`, `not planned`, `duplicate`) as `state_reason`, and `--duplicate-of <M>` as `duplicate`; REST takes no link, so the link to `<M>` is the closing comment's.
- `identity/rest-pr.js`:
  - A table in `rest.js`'s verb shape, built on its helpers, since the cloud proxy refuses the GraphQL the real `gh pr` speaks.
  - A PR is named by number, `#N`, URL or branch.
    - When none is named it is the current branch's open PR (`git rev-parse --abbrev-ref HEAD`), a detached HEAD refused.
  - `pr checks` reads the head sha's check runs and commit statuses, with gh's buckets and exit codes (1 a failure, 8 a pending one).
    - `--watch` reads again every `--interval` seconds.
  - `pr merge` is one PUT with the one method asked.
    - `--delete-branch` then DELETEs the head ref of a same-repo PR. A fork's is left, as gh leaves it.
    - A refused delete leaves the merge standing, with exit 0 and no local branch touched.
    - It prints `gh: merged #<n>; branch <name> left, this cloud session cannot delete branches` on stderr.
- `identity/rest-release.js`:
  - `release view` reads the tag's release or the latest. A 404 is gh's `release not found`.
  - `release create` is refused before any call, exit 1, since the proxy refuses every release write.
    - The line: `gh: a cloud session cannot create a release (the proxy refuses release writes); CI's release job makes it when the release commit reaches the default branch`.
- `home.js`:
  - `node home.js <verb> [argument]`, each verb with its code:
    - `setup [force]`: 0, or 1 for a forced run that stopped; `doctor` and `runner-doctor`: the count of lines that need attention;
    - `slug`, `host`: the value on stdout, an empty line for none, 0; `set-slug <slug>`: 0, or 1 for a failed write;
    - `state`: one word, `unset`, `absent`, `clone` or `other`; `ready`: 0 only for `clone`;
    - `catch-up <prefix>`: 0 or 1; `seed-runner`: 0 changed, 2 current, 1 nothing written; `commit-push <subject>`: 0 or 1.
  - Any other argument is the usage line and 64.
  - Its stages: the login, the private repo, the clone into `~/.workkit/tower`, seeding the tower project into an empty one, its install, Discussions, Pages, the clone's own heal, the doctor lines.
  - The readers of the site options every caller shares live in `home/options.js`:
    - `slug()` for the repo (`homeSlug` of `lib/settings.js`);
    - `siteHost()` for the custom domain, with its scheme and any trailing slash off;
    - `siteSidebar()` for the sidebar groups `publish/build.js` merges.
  - The publish reads `siteHost()` for the CNAME and the path prefix, and `setup`'s token handover reads it through `node home.js host` (`homeValue` in `workkit/secrets.js`) for the published site's URL.
- `home/`:
  - CJS, each required by `home.js`, by its neighbours or by the publish, and none run by itself.
  - `options.js`: the constants (`PAGES_BRANCH`, the seed's source `towerApp()`, the kit `kitDir()`, the machine's `settingsFile()`, which `publish.js` reads too), the site options and the clone's state.
  - `repo.js`: the repo's one name (`HOME_REPO_NAME`, `workkit`), the login, the repo, the clone, the manifest transform.
  - `stamp.js`: the version stamp (`STAMP`, `.workkit-version`) and the downgrade check.
  - `committed.js`: the reads of a folder's committed copy, with `git` alone: `tracked` (whether a repo tracks it), `exportOf` (the folder to read: HEAD's copy exported into a scratch folder, the folder itself where no repo tracks it, `''` for a failed export), `source` (`exportOf` with a failure warned, `could not export the committed files`) and `file` (one file's text by the same rule).
    - The seed, the runner, the doctor, the heal, the stamp and the build all read through it.
    - `exportOf` catches a failed `git` alone; any other error is thrown.
  - `seed.js`: the project's seed and sync, both reading the app's committed files through `committed.js`.
    - `manifestsOf(home)` lists the root `package.json` and each target's, a dot-named folder skipped: the seed's repoint and the publish's install check.
    - Its lists: `TOWER_APP_EXCLUDE` and `TOWER_APP_KEEP`.
  - `runner.js`: the cloud brief's runner; `runner-files.js`: its list, `[source, destination]` pairs.
  - `install.js`: the install, the catch-up, the commit and push, the clone's heal.
  - `services.js`: Discussions and Pages.
  - `wizard.js`: the home half of `setup`.
  - `doctor.js`: the doctor lines.
  - A function that printed a value hands it back as a string, one with two codes a boolean, one with more the number.
    - The sync hands back `{ code, manifests }` and the category check the missing names, so each second answer comes back with its call.
- `publish.js`:
  - `node publish.js [--quiet]`: 0, or 1 for a failed source push, install, mint or build.
  - The `workkit` command and the morning job start it under their own Node; the command's failure line names it, `node <engine>/publish.js`, for a by-hand run.
  - Its first code is the floor check (`lib/floor.js`): below the floor, the floor line on stderr and 1, with nothing else done.
  - `--quiet` is `setQuiet` of `lib/voice.js`, for this process alone; a `WORKKIT_QUIET=1` already in the environment keeps the run quiet too.
  - It calls home's functions in its own process: the catch-up, the heal, the sync, the commit and push.
  - It heals the home repo (its labels and issue forms), and refreshes the roster on its default branch. Both run above the switch.
  - Then it builds the tower project in `~/.workkit/tower`, and pushes the output to the home repo's `gh-pages` branch.
    - The build and the push run only when `site.publish` says so.
    - A switch turned off takes the published site down.
  - The build is handed the path the site serves under, as `OMEGA_PATH_PREFIX` (the contract with omega#355).
    - It is `/` when `site.url` names a custom domain.
    - It is `/<name>/` from the slug otherwise, since a project site is not served at a root.
  - That covers the URLs the build EMITS. The ones the dashboard assembles at runtime are the app's own.
    - The app reads the same value back off the `data-omega-path-prefix` stamp the build leaves on the page (`tower/app/…/libs/tower/scope.js`).
    - So they land under the prefix too.
  - One file: the steps, and the flow that calls them.
    - The first step is the preflight: the settings file and the home clone, each a named skip.
    - The steps are functions in run order (`STEPS`), each handed the one run object, so every value a step sets is there for the steps after it.
    - A step that hands back a code ends the run with it; the worktree goes however the run ends.
  - An end signal (INT, TERM or HUP) does not cut the cleanup short: it is held (`holdSignals`, `lib/interrupt.js`).
    - The run stops at the step in hand; a wait under way (a git call, `build.js`) is handed the signal and stops there.
    - Then the cleanup runs: the temp worktree is removed and unregistered, every link in it unlinked first, so a later publish never finds it still registered.
    - The cleanup is the proof runs' own removal (`removeRun`, `lib/tree-copy.js`): a link in the worktree that will not unlink keeps it, removing nothing, and warns `publish: could not unlink <path> in the copy (<code>); <worktree> is kept`; the exit code stays the run's.
    - The mirror's removal of the branch's old files goes through `removeCopy` too.
    - Then the process ends by that same signal, on Windows by its code.
    - A signal sent to the Node process alone first waits for a sync child in hand to end: home's catch-up, commit and push, or heal.
- `publish/build.js`:
  - `node build.js <install|mint|build> <project dir> [path prefix]`.
  - `install` runs `npm install` inside the project.
  - `mint` runs the project's `omega manage --service=assets` at its brand root.
    - It fails when no `.omega/assets/logo` is left behind.
  - `build` first merges `site.sidebar` into a clone's sidebar, never on this checkout's own `tower/app`.
    - The merge is Node code (`spliceSidebar`): the rows land before the closing `]` of the app's links list, the file's comments kept.
    - Then it runs `npm --prefix <dir>/targets/web run build` with `OMEGA_PATH_PREFIX` set.
    - It fails when no `dist` is left behind.
  - The merged sidebar exists only for the build.
    - When the build ends, on success or failure alike, the app's copy is put back.
    - So the clone matches the app, and the next sync and mint see no change.
    - An end signal (INT, TERM or HUP) to the program is held (`holdSignals`, `lib/interrupt.js`): the step in hand ends, the app's copy is put back, then the program ends by that same signal (on Windows, by its code).
    - A signal sent to the Node process alone first waits for the npm or omega child in hand to end.
  - Its codes: 0; a failed program's own exit code, handed through; 1 for a program it cannot start, no logo or no `dist`; 2 for a usage error, whose line reads `usage: build.js <install|mint|build> <project dir> [path prefix]; <what was wrong>`.
    - A program it cannot start is named on stderr first, `build: could not start <program>`, so the tail a publish prints after a failure is never empty; a caller that silences the program silences this line too.
  - Every path it prints, in its own lines and in its sidebar warnings, goes through `nativePath` (`lib/platform.js`).
  - It exports `install(dir)`, `mint(dir)` and `build(dir, prefix)`, each handing back the code.
    - `publish.js` runs it as a program for the home clone, its output in the step's log, and setup's install (`home/install.js`) calls its `install` there too.
    - `.github/workflows/pages.yml` runs `node workflow/publish/build.js` for this checkout's `tower/app`.
- `publish/site-repos.js`:
  - One `owner/name` list per machine, under `machines`.
    - This machine's comes from the same roster the tower reads, keyed by the first label of the machine's hostname, lowercased.
  - Their union as `repos`, plus the home repo under `home`.
  - It is written to the home repo's default branch, never beside the public pages.
  - A roster it cannot read raises, rather than writing the empty list a machine with nothing registered would.
- `script-shell.sh`:
  - npm runs every script as `script-shell.sh -c "<script>"`. The setup step that names it is below.
  - It sources no file and holds no kit rule: three cases, each a hand-over.
  - Any script but the `test` event and the install-time ones is a plain `exec sh`, with no node started.
  - A `prepare`, `install` or `postinstall` event runs its script with `sh` and keeps its exit code.
    - Then, in a repo holding `.workkit/settings.json` at its git root, it starts `script-shell.js --git-hooks` to put the kit's hooks back, and exits with the script's code.
    - So a script that set `core.hooksPath` itself (husky's `prepare`), or failed, still leaves ours set.
    - A repo without that file starts no node.
  - A `test` event is `exec` of `script-shell.js` with npm's own arguments, under the Node npm itself runs on (`npm_node_execpath`), else `node` on PATH.
  - On Windows npm starts `script-shell.exe` instead, which hands the same call to this file under Git Bash.
- `script-shell.js`:
  - npm's `test` event, as `script-shell.js -c "<script>"`; its detached bodies are this file again, `--suite-body <root> -c "<script>"` and `--test-body <root> <pkg> -c "<script>"`.
  - Its first code is the floor check (`lib/floor.js`), in syntax an older Node still reads. npm's shell serves every repo on the machine, so below the floor it never stops a script.
    - A `test` event still runs its script with `sh`, its exit code passed on, and is not recorded.
    - In a repo holding `.workkit/settings.json` one line says so: `npm test: this Node is <version>; the kit needs 22.22 or newer, so this run is not recorded`.
    - `--git-hooks` leaves the hooks as they are, the floor line on stderr, and exits 1.
  - `--git-hooks`, after an install-time script: in a repo that opted in (`settingsOptedIn`), the kit's hooks put back through the heal's own step (`ensureGitHooks` of `standards/githooks.js`), in process and synchronously (`hooksBack`).
    - It is dispatched right after the floor check, ahead of the test run's requires, and ends there.
    - It asks `gitHooksInstalled` (`lib/participation.js`) first, so hooks already a kit's are left, with no line, before anything heavy loads.
    - A path it cannot read on Windows ends in `unreadPathStop`'s line.
    - It runs the step with `WORKKIT_LOG_STDERR=1` and no indent, so its one line, on stderr and flush left, is its only output; 1 when the step flagged the repo, else 0.
  - A run outside a git repo, with no `npm_package_json`, or of a package outside the root runs the script plain with `sh`, its code back and no record.
    - A HUP, INT or TERM to the call is passed on to that script.
  - A `test` event runs as the root suite only when two things hold:
    - it is bare;
    - the package npm is running (`npm_package_json`) sits at the git root of the run's folder.
  - npm hands a narrowed run (`npm test -- <file>`) its script text with the arguments appended.
    - So only the bare `npm_lifecycle_script` is the whole suite.
  - Every other `test` event is a package run.
    - That is a narrowed run anywhere, or a nested package's or workspace package's (`-w`) bare run.
    - It runs detached under the supervisor through `run` (`lib/runs.js`) in process, as this file again with `--test-body <root> <pkg>`, passed `--root <root>`.
    - Its slot is its own, named by this call's pid, the Node process's own on every platform (`runPaths(root, 'test', pid)` in `lib/run-paths.js`), so several run at once in one repo.
    - Once its own slot's paths are read (a bad `logs.dir` prints its line and exits 1 before this), every narrowed run clears the repo's slots left behind: each lock `sweepSlots` (`lib/run-lock.js`) retires, then its log saved and its records removed (`clearSlot`).
      - Which slots those are: `sweepSlots`, the `lib/run-lock.js` entry.
    - Its stdout and stderr both reach the call on stdout, tailed from the log, and its stdin is closed. The last line is `script-shell: exit <code>`, and the call exits with the script's own code.
    - The slot's log and lock go once the call reads the end, and when Ctrl-C ends the run (exit 130), unless that end failed: then the lock stays, and the log with it.
      - The log is saved first (`launchSaved`, the `lib/saved-runs.js` entry): its copy is the run's saved log, named by the call's start and pid.
    - A look (exit 125) leaves them, and its line names the call's pid (`WORKKIT_WATCH_NAME`): `workkit watch <pid>` follows it again.
      - The run is saved whole once `workkit watch` reads its end, or a later narrowed run's sweep clears its slot, under the start recorded beside its lock.
    - Under a supervisor already (`WORKKIT_SUPERVISED=1`), the package run runs here in the foreground instead, never detached again.
      - Its script's output also goes to its slot's log (`runHere`, `lib/attach.js`), saved through `launchSaved` once the run ends, then removed.
      - A package a root run started saves nothing of its own: the runner sets `WORKKIT_ROOT_PACKAGE=1` on each workspace package's `npm test` (`ROOT_PACKAGE` in `lib/expand-workspaces.js`), and the root's saved run already holds the package's block. A package run by hand still saves.
        - The script shell reads that variable once and drops it, so no run it starts reads it.
      - An `sh` that cannot start is `script-shell: could not start sh: <error>` and 127, as on its other runs.
      - A HUP, INT or TERM to it ends nothing at once: once the script has ended the call exits 129, 130 or 143, with no record.
    - It hashes the package's own id, the code it can see, as `treeId(root, pkg)` (`lib/tree-hash.js`).
    - The rule: `docs/hooks.md` § `safety:proof-guard`, the package id bullet.
    - `<pkg>` is the package's folder relative to the root, `.` for the root and its whole tree.
    - It runs the script with `sh`, and on exit 0 hashes the same id again.
    - An unchanged id writes the package's line `<id> <pkg>` to the package record (`writePkgRecord` in `lib/records.js`).
    - A changed one writes nothing, said in one `script-shell:` line.
    - With `CI` set, or under the runner's `--filter=<text>`, a green run writes nothing and exits 0 (`docs/project-state.md` § The proof), on its one line:
      - `script-shell: the run passed, but CI is set, so no record was written; run it again without CI`;
      - `script-shell: the run passed, but --filter left cases out, so no record was written`.
    - The `--filter` flag is read only in what npm appended after the package's own script text (`npm_lifecycle_script`), bare or quoted, so a script's own `--filter=` for another tool still records. Its line comes before the `CI` line.
    - So a narrowed root run records `.` on the whole tree, and a `-w` or nested run records the package on its own id.
    - A package run skips the hold and the CHANGELOG lint. Both belong to the bare root run only.
  - That run is first judged by the full-suite hold with the working tree's id: the `lib/hold.js` entry.
  - Then it takes the commit gate's cheap check.
    - Every tracked `CHANGELOG.md` (`isChangelog`) that `git status --porcelain -z` shows modified goes through the linter (`linterPath` in `hooks/mods/changelog-guard.js`) as `--added-only`, run under this file's own Node (`process.execPath`).
    - `-z` makes a path with a space read as it is.
    - A failing entry exits 1 with `script-shell:` and the gate's own message (`lintText` in `hooks/mods/commit-gate.js`), before any suite starts and with no record written.
    - A tree with no modified CHANGELOG runs no lint.
    - With no linter the check stands aside, as the gate's does.
  - The root suite then runs detached through `run` (`lib/runs.js`) in process, in its own session, on the suite's log and lock (`runPaths(root, 'suite')`).
    - It runs as this file again, with `--suite-body <root>`.
    - Under a supervisor already (`WORKKIT_SUPERVISED=1`) it runs in the foreground, the suite's one lock still held for its length.
      - A HUP, INT or TERM to the call ends nothing at once: once the suite has ended the call exits 129, 130 or 143.
    - That body hashes the tree, runs the script with `sh`, and on exit 0 hashes again.
    - An unchanged tree writes the proved-tree record (`writeSuiteRecord` in `lib/records.js`) with the run's wall time; a changed one writes nothing.
    - With `CI` set, a green run writes nothing and exits 0, also when its tree changed during it or could not be hashed, and prints only the `CI` line (`docs/project-state.md` § The proof): `script-shell: the suite passed, but CI is set, so no record was written; run npm test again without CI`.
    - A red run prints no `CI` line.
  - Its stdout and stderr go to the suite log, truncated per run, which the foreground tails to stdout.
    - The log is `suite.log`, placed as `logPathOf` places it (the `lib/run-paths.js` entry).
    - Once the run launched, `launchSaved` (`lib/saved-runs.js`) copies `suite.log` to the run's saved log when the call reads its end, Ctrl-C ends it, or a look ends the call; `suite.log` stays, since the commit gate's bounce and `workkit watch` read it by name.
      - A look saves the run so far and keeps its start record, so `workkit watch suite`, or the next root run or `workkit prove` taking the lock, saves it whole under the same name.
      - A stop before launch saves nothing: `suite.log` still holds the run before it.
    - The body's last line is always `script-shell: exit <code>` (`bodyEnd` in `lib/body.js`); a HUP, INT or TERM ends it at its next step, with 129, 130 or 143 and no record.
    - The suite writes to that file, never to a terminal. So a colour or reporter choice that looks for a terminal sees none, and the file is plain; the tail paints it for a terminal (`lib/attach.js`).
  - npm's exit code is the script's, with one exception.
    - A green run exits 1 when its tree cannot be hashed (on either side of the run), or its record cannot be written.
    - A changed tree, a green run with `CI` set, an unhashable tree and an unwritable record are each one `script-shell:` line in the log.
    - Each such line reaches the terminal on stdout through the tail, like every body line.
  - A kill of the shell that ran `npm test` leaves the suite running to its record.
    - So a cut-off agent reads the log for the result.
  - An INT, a human's Ctrl-C, ends the suite, a child in its own session included, and exits 130 with no record (`lib/runs.js`).
  - The run is passed `--root <root>`, so its supervisor checks it (`lib/detach.js`), a frozen suite ending 124 and a look 125 as `docs/tests.md` § The checks says.
  - A second root `npm test` while one runs starts nothing.
    - It prints `script-shell: a root npm test is already running (pid <pid>); its output is in <log>` on stderr, exit 1.
  - Another engine proves a tree by an adapter of its own that writes the same record.
  - On Windows the detached suite outlives the wait of the `script-shell.exe` that started this file.
- `script-shell.cs`:
  - On Windows npm starts its shell as a plain program, so it can start neither a `.sh` nor a `.cmd`.
  - `workkit setup` builds it into `~/.workkit/script-shell.exe` with the compiler every Windows ships.
    - The compiler is `%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319\csc.exe`.
    - A human `setup` or `update` rebuilds it when it is missing or older than this source.
    - `--auto` builds nothing, and `doctor` only warns.
  - It takes the first `bash.exe` on `PATH` (quotes trimmed) outside the Windows folder and `%LOCALAPPDATA%\Microsoft\WindowsApps`, where WSL's live.
    - Else it takes the one beside `git.exe`'s own folder (`..\bin\bash.exe`).
  - It names the wrapper as `script-shell.sh` under the engine address.
    - The address is `WORKKIT_CLAUDE_HOME`, else `HOME` plus `.claude`, the engine's order, then `workkit`.
    - `USERPROFILE` stands in for a start without `HOME`.
  - It runs bash with the wrapper and npm's own arguments, and returns its exit code.
  - It decides nothing about recording: that is `script-shell.js`'s, which the wrapper starts.
- `prove.js`:
  - The ship runs it instead of the root `npm test` when the folder holds work the commit leaves out.
    - That is when, after staging, `git diff --quiet` fails or `git ls-files --others --exclude-standard` prints a file.
  - The command starts it as its child, with the Node it runs on; a Node below the floor gets the command's floor line, exit 1 (§ The one command).
  - Any argument prints `prove: takes no arguments (usage: workkit prove)`, exit 2.
  - With `CI` set it stops before the copy, since its only product is the record and a run with `CI` set writes none (`docs/project-state.md` § The proof).
    - It prints `prove: CI is set, so no record would be written; run workkit prove again without CI` on stderr, exit 1, and runs no suite.
  - Run at the repo root with no arguments, it adds a detached worktree of HEAD outside the repo, at `copy` in a run folder of its own (`proofDir` in `lib/proof-dir.js`, `~/.cache/workkit/proof/<id>`).
    - The add goes through `worktreeAdd` in `lib/tree-copy.js`, the shared add that tries three times against a racing one.
  - It checks the whole index's tree out into it (`checkOut` in `lib/tree-copy.js`).
    - That is `write-tree` on a scratch copy of the index (`copyIndex` in `lib/tree-hash.js`).
    - So the real index is never written, nor blocked by a held `index.lock`.
    - The record and the before/after compare use the same copy's id less `.workkit/`, through `writeTree`.
  - It fills the copy from the live folder with only the paths an ignore pattern matches (`fillIgnored` in `lib/tree-copy.js`).
    - That is the fill red-proof uses, its relink of each package's `node_modules` included on every platform.
    - So an untracked or unstaged file stays out of the copy.
  - A copy whose tree is not the index's runs nothing.
  - The suite runs there as `npm test --script-shell=<sh>`, the `sh` `onPath` finds.
    - So the copy writes no record of its own.
    - Its home is a folder of its own in the run folder (`proofHome`), beside the copy, its env `proofEnv`'s: `HOME` and `USERPROFILE` that folder, no `WORKKIT_USER_DIR` or `WORKKIT_CLAUDE_HOME`, the rest the caller's. So a start in the copy never points the machine's engine address at it, and a tool that finds its state through the home changes the run's, never the caller's.
    - A home that cannot be made or seeded stops the run before the suite: `prove: could not make a home in <run folder>`, exit 1.
    - The caller's `~/.npmrc` is not read there, and the script shell is the `--script-shell` flag all the same.
  - On green, with the copy's tree unchanged, the index's tree is recorded for the real repo (`writeSuiteRecord` in `lib/records.js`).
  - The working folder and the index are never changed.
  - The copy is removed on every exit, and its run folder with it (`removeRun`, the shared removal beside the add), but one.
    - A link in them that will not unlink keeps the run folder, removing nothing, and prints `prove: could not unlink <path> in the copy (<code>); <run folder> is kept` on stdout before `prove: exit <code>`; the exit code stays the suite's, the record written on green, since the live tree is untouched.
  - It shares the root run's log and lock (`runPaths(root, 'suite')` in `lib/run-paths.js`), its body run through `run` (`lib/runs.js`) in process as this file again with `--body <root>`.
    - So one full run goes at a time. A second prints `prove: a root suite run is already running (pid <n>); its output is in <log>`, exit 1.
    - Its run is saved as the root run's is (the `script-shell.js` entry): `suite.log` copied to its saved log once it launched, named by the call's start and pid (`launchSaved`, `lib/saved-runs.js`).
    - Its closing line is `prove: exit <code>` (`bodyEnd` in `lib/body.js`); a `detach:` line follows it after a frozen or requested end.
    - It is passed the root too, so it is checked as `docs/tests.md` § The checks says; a frozen run (124) leaves no record and its run folder gone.
    - A body a HUP, INT or TERM reaches ends at its next step, cleaned up the same way, with 129, 130 or 143.
  - A red run prints so, and exits with the suite's code.
  - Every other way no record is written exits 1 with one `prove:` line:
    - `CI` set, no test script, no npm, an unwritable index tree;
    - a failed add or fill, a changed copy, an unwritable record.
  - Before the detach, the full-suite hold judges it against the index's tree: the `lib/hold.js` entry.
  - `npm` and the `sh` it hands npm are found by `onPath` in `lib/run.js`, the engine's one `command -v` (the suites have their own, `packages/core/test/lib/on-path.js`): with no `npm`, `prove: npm is not on PATH`, exit 1.
- `supervise.js`:
  - `workkit supervise -- <command> [args...]` runs any command the way the root `npm test` runs: detached, read by the supervisor, its output tailed to the call.
    - A lane or a build started in the background goes through it (`../docs/agents.md` § Watching a run).
  - The command starts it as its child, with the Node it runs on; a Node below the floor gets the command's floor line, exit 1 (§ The one command).
  - A call with no `--` or no command prints `usage: workkit supervise -- <command> [args...]`, exit 2.
  - Outside a git repo it prints `supervise: not inside a git repository`, exit 1.
  - A command that is supervised itself (an `npm test`, `workkit test`, `workkit prove`, another `workkit supervise`) still runs under it.
    - The command sees `WORKKIT_SUPERVISED=1`, so it runs in the foreground inside this run and starts no second supervisor (`runForeground` in `lib/attach.js`).
    - So `workkit supervise -- npm test -- <files>` is one supervised run, and `workkit supervise -- workkit supervise -- <command>` exits with the command's code.
    - A root `npm test` under it still holds the suite's one slot.
    - A test run under it is still saved to a log of its own once it ends (the `script-shell.js` entry); `run.log` is the supervised run's alone.
  - It runs `supervise.js --body -- <command> [args...]` through `run` (`lib/runs.js`) in process, passed the root.
    - The body runs the command in the folder the call was made in, and exits with its code.
    - The body's last line is always `supervise: exit <code>` (`bodyEnd` in `lib/body.js`).
    - The command is a program, started as `runHere` (`lib/attach.js`) starts one: a file with no `#!` line is started again by `sh -c`, found as a shell finds it and run as a script; one that cannot start is one line naming it and a shell's code, `detach: <cmd>: command not found` and 127, or `detach: <cmd>: cannot be run (<reason>)` and 126 for a file that is not executable or a folder.
    - A shell builtin is no program, so `workkit supervise -- exit 3` is `command not found`, 127.
  - It has its own log and lock (`runPaths(root, 'run')` in `lib/run-paths.js`), beside the root run's.
    - The log is `run.log`, placed as `logPathOf` places it (the `lib/run-paths.js` entry).
    - So one supervised run goes at a time per repo, beside the suite's own.
    - A second prints `supervise: a supervised run is already running (pid <N>); its output is in <log>`, exit 1.
  - The call exits with the command's own code, 124 after a frozen end, or 125 on a look with the run going on (`docs/tests.md` § The checks).
  - An INT ends the whole run, a child in its own session included, and exits 130 (`lib/runs.js`); a kill of the calling shell leaves it running to its end.
  - Its entry in `COMMANDS` (`workkit/command-list.js`) is `none`, so the kit keeps no rule for it: it runs any command, so Claude Code checks the call the way it checks any command.
- `watch.js`:
  - `workkit watch [--end] [suite|run|<pid>]` attaches the call again to the repo's live run.
    - The command starts it as its child, with the Node it runs on; a Node below the floor gets the command's floor line, exit 1 (§ The one command).
    - Any other argument prints `usage: workkit watch [--end] [suite|run|<pid>]`, exit 2.
    - Outside a git repo it prints `watch: not inside a git repository`, exit 1.
  - With no name it follows the suite's run when that run is live, else the supervised one, else the one live narrowed run, each run's log and lock `runPaths`' (`lib/run-paths.js`).
    - `suite` names the suite's run, `run` the supervised one, and a pid a narrowed run (`testSlots` lists them), the pid its look line names.
    - Live is `runHeld` (`lib/run-lock.js`): a pid file in the lock, and the pid alive or the done file written.
    - So a run that ended with no call attached, after a look, still counts as live until a call collects its answer.
    - With no live run, or the named one not live, it prints `watch: no run is live in <root>`, exit 1.
  - It never guesses between live runs.
    - A follow with no name, no suite run and no supervised run, but several live narrowed runs, follows none.
    - `--end` with no name counts only the runs still running (`runLive`), the suite's, the supervised one and each narrowed one, but a run held in the foreground (below), which ends with the run that holds it. With more than one it ends none.
    - With none still running, it takes a run that finished with its answer uncollected.
    - Each refusal prints `watch: <count> runs are live; name one:` and the call for each, `workkit watch [--end] <name>` joined by `, or `, exit 2.
  - A run inside another run's supervisor holds its slot in the foreground, with no supervisor of its own: a root `npm test` inside `workkit supervise` holds the suite's, a `workkit supervise` inside a root `npm test` or `workkit prove` the supervised one's.
    - `runForeground` (`lib/attach.js`) marks its lock so: a `foreground` file holding the enclosing run's lock path (`WORKKIT_RUN_LOCK`).
    - `--end <name>` on a lock so marked writes no `end` file and waits on nothing: it prints `watch: workkit watch --end <name> cannot end a run held in the foreground inside another run; <how>`, exit 1.
    - `<how>` is `workkit watch --end run ends it` when the marker names the supervised run's lock, `workkit watch --end suite ends it` when it names the suite's, and otherwise `end the run that started it`.
    - The marker's path is folded from a Git Bash spelling (`shellDirOf` in `hooks/mods/markers.js`), then compared with each lock by `samePath` (`lib/attach.js`): resolved, and on Windows without regard to case.
  - A narrowed run's slot is cleared (`clearSlot`) once the call reads its end or ends it, and only when the call that started it is gone. A look keeps it.
    - The call is the pid naming the slot, the Node process of `script-shell.js`, asked through `pidAlive` on every platform.
    - Clearing it saves its log first, under the start recorded beside its lock (`saveLeft`, `lib/saved-runs.js`).
  - The suite's run, the root `npm test`'s or `workkit prove`'s, is saved the same way once the call reads its end or ends it: `suite.log` copied to the run's saved log. A look saves nothing here.
  - It prints the log's last 20 lines up to a size measured first, then tails it from that size through `attachRun` (`lib/attach.js`), both through one view (`viewOf`): no line shows twice, and each whole line is painted when `colorOn` says yes.
    - It ends at the run's end, a frozen end or the next look, with the same exit codes as the call that started the run.
    - A run that ended already gets its answer at once: the last 20 lines, the run's code as the exit, and the lock dropped, so a second `workkit watch` prints the no-run line.
    - Ctrl-C ends the call only: the run goes on, and its lock stays held.
  - `--end` writes the `end` file in the run's lock folder, the supervisor's end request, and waits through `askEnd` (`lib/run-lock.js`).
    - Once the done file is written, it prints the log's last line (the supervisor's closing line) and exits 0.
    - When it finds the done file it collects the answer through `attachRun` too, so the lock drops, and a call still attached reads the code from its record.
    - A run that ended already prints `watch: the run ended already (exit <code>)`, drops the lock and exits 0.
    - Once `WORKKIT_RUN_END_TIMEOUT` (30000 ms) has passed since the request, a supervisor that never answered (no `ending` file) or whose end failed (its `ending` file gone again) prints `watch: the run did not end; its supervisor is pid <N>`, exit 1. One that is ending its run is waited for while it lives.
    - A supervisor gone that left no answer (`askEnd`'s 2) prints `watch: the run's supervisor (pid <N>) is gone and left no answer`, exit 1.
    - On a narrowed run it clears the slot only when the call that started it, the slot's `script-shell.js` Node process, is gone; a call still attached to the run clears its own slot and exits 143.
  - The kit's allow rule `Bash(workkit watch:*)` (its `allow` entry in `COMMANDS`, made a rule in `ALLOW_RULES`, `workkit/allow.js`) covers the verb, so it runs as its own Bash call: the rule matches the bare call alone.
- `githooks/`:
  - The heal (`standards/githooks.js`) sets them as `~/.claude/workkit/githooks`, through the engine link.
    - Where the link is missing, it sets this folder itself.
  - npm's script shell sets them back after a repo's install-time script (`script-shell.js --git-hooks`).
  - They are the sixteen hooks git runs from the hooks folder on commit, merge, rebase, checkout, rewrite, apply, push, gc, send-email and index write:
    - `applypatch-msg`, `pre-applypatch`, `post-applypatch`, `pre-commit`, `pre-merge-commit`, `prepare-commit-msg`, `commit-msg`, `post-commit`;
    - `pre-rebase`, `post-checkout`, `post-merge`, `pre-push`, `pre-auto-gc`, `post-rewrite`, `sendemail-validate`, `post-index-change`.
  - Git's `reference-transaction` and `p4-*` hooks are not carried.
    - So a repo's own copy of those stops running under this path.
  - Each is the same body, functions only with `main "$@"` last.
    - It hands its own file name (`${BASH_SOURCE[0]##*/}`) to `hook.sh`'s `wk_githook_run`.
    - It finds the kit root in two steps: `cd -P` into its own folder, then `cd -P ../..`.
    - So `..` is taken from the physical folder: Git Bash collapses `..` in a Windows-spelled path before it reads the link.
    - And a hook reached through the link loads this kit.
  - `hook.sh` is functions only and sources no file; the one program it starts is the judge, and no hook file loads anything under `lib/`.
  - Only `pre-commit`, `commit-msg` and `pre-push` judge. They see the real staged tree, the real message and the session's ship pass, never a command's text.
    - `pre-push` is judged by `safety:ship-guard` alone. `hook.sh` reads git's lines from stdin once (`wk_githook_push`): none means the push sends nothing and no ruling runs, and the repo's own `pre-push` gets the same lines back.
    - The shell decides nothing about the session but a cheap first filter: `CLAUDECODE=1`, no `WORKKIT_HOOKS_OFF=1`, and a `.workkit/settings.json` at the repo root (`git rev-parse --show-toplevel`).
    - Past it the hook runs `node <kit>/workflow/githooks/judge.js <hook> [<message file>|<remote> <url>]` under the first `node` on PATH, once; the judge reads the root itself and applies the session rule (`sessionJudges` of `hooks/mods/gate.js`).
    - The judge's non-zero exit ends the commit or the push with that code, its bounce on stderr.
    - With no `node` on PATH the hook says `<hook>: the workkit check cannot run: no node on PATH` on stderr and exits 1. A Node below the floor gets the judge's floor line and 1 (`lib/floor.js`).
    - Outside that filter, a person's commit included, the hook starts no node.
  - Then comes the chain, whatever the session and for every hook.
    - So every other hook (`post-commit`, git-lfs's) passes through to the repo's own, and a judged one runs it after a pass.
    - It runs the hook of the same name in the folder `workkit.hooksPath` names (read with `--path`).
    - That folder is passed over when it is kit-like (`wk_githooks_kitlike`, below), so a hook never chains to itself.
    - Else it runs the one in the git dir's `hooks/`.
    - Either is exec'd with the same arguments, so a bounce from either ends the commit. None is exit 0.
  - The loop guard is the one kit rule `hook.sh` holds, three functions, so a hook loads nothing of the heal's:
    - `wk_githooks_kit <root> <folder>`: 0 and the kit root printed when the folder's physical path ends `/workflow/githooks` and holds executable `pre-commit` and `commit-msg` and a `judge.js`. A relative folder is read against the root, as git reads it.
    - `wk_githooks_spelled <folder>`: 0 for a spelling ending `/workflow/githooks` or `/workkit/githooks`.
    - `wk_githooks_kitlike <root> <folder>`: 0 when `wk_githooks_kit` accepts the folder, or when the folder is spelled like a kit's and does not exist (a plugin update's leftover, a dangling link).
      - So an existing folder of the repo's own that merely ends `/workflow/githooks` is not kit-like.
    - The twins, rule for rule, which the heal asks: `githooksKit`, `githooksSpelled` and `githooksKitlike` in `lib/participation.js`.
  - `judge.js` builds its facts from the real machine (`lib/io.js`), in the hook's own environment.
    - So `git` answers from the commit's index (`GIT_INDEX_FILE`) under `-a`, a pathspec, `git -C`, `sh -c` and `-F` alike.
  - `pre-commit` runs `preCommitVerdict` (`hooks/mods/commit-gate.js`).
  - `commit-msg` reads the message file as git's `-m` and `-F` cleanup leaves it (`messageOf`).
    - Every line is kept, `#` lines included.
    - Only everything from the `--verbose` scissors line down, and the blank lines at either end, are dropped.
    - Then it runs, in this order: `commitMsgVerdict`, `shipGuardOf` (`hooks/mods/ship-guard.js`), `commitLanguageVerdict`, `commitAttributionVerdict` and `releaseCommitVerdict` (`hooks/mods/release-taken.js`).
    - The four that judge the message and write nothing (the gate's, the language's, the attribution's and release-taken's `taken`) are `messageRulings(g, root, message, facts)`, exported with `judged(root)`, whether the session rule holds there, for the ship's preflight (`ship/preflight.js`), which runs all four on the work commit's message and on the release commit's.
    - Once every ruling passed, `settleShipPass` (`hooks/mods/ship-guard.js`) writes what the guard's verdict owes the session's ship pass; a refused commit writes nothing, and a pass it cannot write, or a spent word another call used first, refuses the commit with its own line; a commit `ship` covers is never refused for a word another call used first.
    - `commitLanguageVerdict` is `hooks/mods/commit-language.js`, skipped in a repo with no remote gh acts on (`originless`).
    - `commitAttributionVerdict` is `hooks/mods/commit-attribution.js`, run only when `attributionOff` (`hooks/mods/settings.js`) reads `commit.attribution` false in the repo's merged settings.
      - Then `commitIdentities` reads the commit's author and committer with `git var` at the root, and the verdict judges them before the message; a read that fails throws, and the judge refuses the commit.
  - `pre-push` runs `shipGuardOf` alone, for the push, then `settleShipPass` the same way. What each grant covers is `docs/hooks.md` § `safety:owner-pass`.
  - Both give the guard the root the judge resolved (`repoRoot` in `lib/git.js`), the spelling the ship program writes into the pass's `shipped <root>` line when it ends the grant.
  - A deny exits 1; notices print and exit 0.
  - `git commit --no-verify` and `-c core.hooksPath=` skip both hooks, and `git push --no-verify` skips `pre-push`.
    - That is the accepted bypass, which no code watches for and the agent instructions forbid (`docs/hooks.md` § `safety:commit-gate`).
  - `git lfs install` refuses a hooks folder that already holds hook files.
  - `git lfs update --force` would overwrite the kit's shared folder for every repo.
  - A repo turning lfs on after the heal runs `git lfs update --manual`.
    - That prints the hook lines to put into its own `.git/hooks`, where the chain runs them.
  - `judge.js tree-guard [--too-deep <alias>] -- <argv...>` is the `git` shim's ruling on one git call (`gitshim/` below), from the same file.
    - It reads the root itself, git's leading global options of the call kept (`repoRoot(cwd, gitGlobals(argv))`, `lib/git.js` and `hooks/mods/tree-guard.js`), and rules only where the session rule holds there.
    - `--too-deep <alias>` names an alias chain the shim could not follow to its verb; the judge prints the refusal.
  - A call of any other shape is the usage line on stderr and 2; a session the judge does not judge is 0 and no line.
  - A judge that throws is one line, `<hook>: the workkit judge failed before it could judge this commit, so the commit did not land: <message>` (for the shim `tree-guard:` and `this git call, so git did not run`), and 1.
- `gitshim/`:
  - `git` is the `git` shim, bash, the one file in the folder. It loads no library: its verb tables, PATH walk and alias reading are its own.
  - It is never linked. The hooks module's `classic.SessionStart` puts the folder first on a Claude session's PATH (`../docs/hooks.md` § `safety:tree-guard`).
  - It finds the real `git` as `identity/shim.js` finds the real `gh`: the first on PATH after its own folder, every folder met at or before it skipped.
  - A call naming none of `checkout`, `switch`, `restore`, `stash`, `clean` and `reset`, whose verb is one of git's own, is an `exec` of the real git with nothing started first.
  - Any other verb is followed as an alias chain (`expand_alias`), up to five hops, the global options leading each alias skipped.
    - A chain that reaches a judged verb is judged as that verb. A `!` alias, a git verb or no alias ends it, and git runs.
    - A chain deeper than five hops is handed to the judge as `--too-deep <alias>`, and the judge refuses it where the session is judged: `tree-guard: BLOCKED this command: the git alias <name> is a chain deeper than five hops ...`, exit 1, git not run.
    - The limits: `../docs/hooks.md` § `safety:tree-guard`.
  - For a judged verb the shell decides nothing about the session but a cheap first filter: `CLAUDECODE=1`, no `WORKKIT_HOOKS_OFF=1`, and a `.workkit/settings.json` at the root the real git names, git's global options kept. Anything else runs git.
  - Past it the shim runs `node <kit>/workflow/githooks/judge.js tree-guard [--too-deep <alias>] -- <argv...>` under the first `node` on PATH, once; the judge applies the session rule (`sessionJudges`).
    - Exit 0 runs git, a stand-aside line already on stderr; any other code is the refusal, its text on stderr, and git does not run.
    - With no `node` on PATH it says `git: the workkit check cannot run: no node on PATH` on stderr and exits 1. A Node below the floor gets the judge's floor line and 1.
  - `WORKKIT_ALLOW_DISCARD=1` in its environment is the owner's escape, said on stderr.
- `changelog/job.js`:
  - Required by the heal (`standards/checks.js`), CJS.
  - `safety:commit-gate` runs it as a program, `node job.js rewrite [template]`; any other call prints the usage line and exits 64.
    - Its own lines open `changelog-job:`.
  - The template's address (`TEMPLATE`).
  - The rewrite (`checksRewrite(template, root, branchOf)`, the program's `rewrite [template]`).
    - It is the template with the repo's default branch in place of `__DEFAULT_BRANCH__`, whatever the file held. So no file is read.
    - That branch is `branchOf()`, asked only once the template reads, so an unread template asks GitHub nothing: the heal's `repoRead` (`standards/labels.js`), the one read branch protection shares; the program's `githubRepo` (`lib/git.js`).
    - Either is GitHub's answer, else `origin/HEAD`'s, else a failure, never a guess.
    - On a failure the rewrite exits 2, naming `git remote set-head origin -a` on stderr; an unread template exits 1.
  - The heal writes the rewrite.
  - The gate proves a committed `workkit-checks.yml` blob is exactly it, a first caller included, and holds where the rewrite fails.
- `ship/ship.js`:
  - The command: `workkit ship [commit|push|merge|release|publish|deploy] [--version <x.y.z>] [--keep N,M] [--close N,M] [--add <path>]... [--no-release] [--branch <name>]`, the message read whole from stdin.
    - The stages run in that order, each stage running every one before it; with no stage word it goes through `publish`.
    - `--version` (a leading `v` allowed) is the release; with none there is no bump and no release commit.
    - `--keep` and `--close` take issue numbers, `N,M` (each `#N` allowed), and may repeat: the open items whose `[Unreleased]` entries stay, and the issues the ship completes.
    - `--add` names one path of the commit's scope, and may repeat; with none the scope is the whole tree. A pending `workkit-checks.yml` joins any scope (`ship/caller.js`).
    - `--no-release` gives the release commit the `Release: none` trailer, so CI makes no release and the ship waits for none.
    - `--branch <name>` starts that branch from HEAD (`git switch -c`) before the commit, unless HEAD is on it.
    - Any other word, or a flag missing its value, is the usage line, exit 2.
  - It runs only in an opted-in repo (`participatingRoot` in `lib/settings.js`): elsewhere one line, `nothing was shipped`, exit 1.
  - The body runs detached through `run` (`lib/runs.js`), as the CI watch does, its log `ship.log` and its lock `runPaths(root, 'ship')` (`lib/run-paths.js`; a bad `logs.dir` is its line, exit 1).
    - The program's own lines speak as `ship:`, its release's, its publish plan's and its publish's included, all through its one `say`, so `ship.log` holds one voice (a refused plan reads `ship: publish-plan: <why>`).
      - The hooks' `hooks:` lines, the CI wait's `ci-watch:` lines and the deny a message ruling prints in preflight keep their own; so do git, gh and npm's own output.
    - The inputs, the message included, reach the body through `inputs.json` in a fresh `workkit-ship-*` folder under the system temp folder, never its arguments; the body removes it once read, and the call removes it after the run either way.
    - The call streams the log; a cut-off call leaves the body going to its end, and the log's last line is `ship: exit <code>` (`bodyEnd` in `lib/body.js`).
    - When stdout or stderr is a terminal the body runs in the foreground instead (`runForeground` in `lib/attach.js` with `terminal: 'ship'`), on the terminal's own streams and untee'd, for npm's one-time password and a deploy script; its log then holds `ship: ran on the terminal and is not in this log` and `ship: exit <code>`.
    - One ship runs per repo, under that lock: a second prints `ship: a ship is already running here (pid <n>); its output is in <log>`, exit 5.
    - A run that ends non-zero while the log's last line does not carry its code (`unfinished` in `lib/body.js`) is the body dying or the runner failing, so no answer: `ship: the ship did not finish, so there is no answer; its output is in <log>`, exit 4.
  - The body is `withHooks(root, 'Ship', ..., version)` (`lib/hooks.js`): `beforeShip` is its first act, and `afterShip` its last, once the stage asked for is done.
    - `version` is `--version` when the stage asked for reaches `release`, a resumed run whose release commit is already made included; an earlier stage, or no `--version`, hands its pair none. Its progress file is removed on exit 0 (`ship/progress.js`).
    - On exit 0, a run reaching `release` or later ends the ship's grant after `afterShip` (`endShipGrant`); any stop keeps it, so the rerun goes on under the same word.
  - Inside, in order, each step only after the one before passed:
    - the default branch (`defaultBranch` in `ship/merge.js`), read when the stage reaches `push` or `--branch` is given: none is one line, exit 1, and so is a HEAD on no branch at `push`;
    - what the run still writes (`planOf`): a work commit, a release commit, a release wait, the branch it ships from and the stages whose write needs the owner's word (`merge` only off the default branch, `release` only while the version's release is owed);
    - with no message, `push` and every later stage skip the work commit and ship what is already committed, while a `commit` stage is `ship: the commit message goes on stdin, as a quoted here-doc; nothing was shipped`, exit 2;
    - `ship: resuming at <step>` on a resumed run, then preflight (`ship/preflight.js`), then `--branch`'s branch;
    - the work commit (`ship/commit.js`); a `commit` stage ends there;
    - the push (`ship/push.js`); a HEAD with no commit is `ship: HEAD has no commit, so nothing was pushed`, exit 1;
    - with `--version` at `release` or later, the release commit (`ship/release.js`), `beforeRelease` before its first write, committed as `chore(release): <x.y.z>`, then pushed; a release commit git refuses puts back the files it wrote, so a rerun starts clean;
    - on the default branch, with a version the close (`ship/close.js`) with the version, then CI's answer on the newest commit that is no release commit (`watchCi` in `ship/watch.js`); with none, CI's answer, then the close with the work commit's sha;
    - on any other branch, a stage before `merge` ends there with `ship: a branch push runs no CI the ship waits for; the merge stage waits for its PR`, exit 0, nothing closed; at `merge` and later, the merge (`ship/merge.js`), then the close;
    - at `release` and later, each version CI owes released and its `afterRelease` hooks run (`releaseAll` in `ship/releases.js`);
    - at `publish` and later, the publish (`ship/publish.js`); at `deploy`, the deploy (`ship/deploy.js`).
  - Every stage's write runs between its own hooks, keyed in the progress file by the sha or version it is for:
    - a failing `before<Stage>` is `ship: a before<Stage> hook failed; nothing was <committed|pushed|merged|written|published|deployed>`, exit 1, the write never run;
    - a failing `after<Stage>` is `ship: <what> stands; an after<Stage> hook failed`, exit 1, `<what>` naming it (`the commit <sha7>`, `the push of <sha7> to origin/<branch>`, `the merge of #<n>`, `the publish of <n> packages`, `the deploy`).
    - A stage that writes nothing fires neither: no change to commit, a branch origin already holds, a merge on the default branch, versions npm already has, a repo with no `deploy` or `release` script (`ship: no deploy or release script, so nothing was deployed`).
    - A rerun retries an `after` hook the progress file records failed, even where the stage now writes nothing.
  - CI not green is `ship: CI did not answer green for <sha7> (the watch exited <code>), so no later stage ran`, exit 1.
  - Exits: 0 done, 1 a stop, 2 usage, 4 a ship that did not finish (no answer), 5 a ship already running here.
- `ship/preflight.js`:
  - `preflight(root, inputs, plan, say)` runs every check that needs no root test, before any write; the first failure stops the ship, exit 1.
  - First, for a run whose merge stage will open a pull request (`merge` among the plan's words: a ship off the default branch, not yet merged), the work-guard's hold (`workRefusal(root, 'pr', facts)` over the facts preflight builds), only where `sessionJudges` holds; a `gh pr list` that fails is said, and the hold stays.
    - A branch with a pull request already open (`prOf`, `merge.js`) is never held: the merge takes that one and opens none.
    - A chat holding no work folder gets the refusal's lines, `work-guard: BLOCKED this pr create: ...`, then `ship: the pull request the merge opens is refused, so nothing was written`: no commit, no push, no branch left with no pull request.
    - A ship on the default branch opens none, so it is never held here.
  - Only where git's hooks judge (`judges`, from `judged` in `githooks/judge.js`: a Claude session in an opted-in repo), for a work commit to make, commit-msg's four message rulings on the stdin message: the commit gate's, commit-language's, commit-attribution's and release-taken's `taken` (`messageRulings`).
    - The gate reads the files the commit will carry, not the index as it stands, since the scope is staged later: what the index holds now and the working diff under the scope (`scopeFiles` in `ship/commit.js`).
    - A deny prints its line, then `ship: the commit message is refused, so nothing was written`.
  - The proof the commit takes: whether the scope leaves the index equal to the disk (`scopeWhole` in `ship/commit.js`), so the commit runs the root `npm test`, else `workkit prove` on the staged subset.
  - For a release commit to make, the release step's dry run (`releaseFiles` with `dryRun`, `--keep` and the message's `Fixes` issues as the work commit's pending links).
    - Then, only where git's hooks judge (`judges`), the same four rulings on its message, `chore(release): <x.y.z>`, against the tree as the release bumps it (`releasedFacts`): `taken` is the version check against npm and GitHub (`safety:release-taken`'s ruling). A deny prints its line, then `ship: the release commit chore(release): <x.y.z> is refused, so nothing was written`.
  - For a release wait, the caller check (`callerLine` in `ship/releases.js`).
  - Only where git's hooks judge, the owner's word for each stage still to write: `stageCovered(stage, held, issues)` over the words the session's ship pass holds for the repo (`passWords`; no pass lets it through, as `safety:ship-guard` does), else an `agent:ok` on every issue the message's `Fixes` lines name, read once (`ghIssues`).
    - A stage no word covers is `ship: the owner's word does not cover <stage>: say <word>` (`COVERED_BY` in `ship/stages.js`); an issue gh could not read is its own line, `ship: could not read issue #N (<why>), so its agent:ok label could not be checked`.
    - It spends nothing: git's hooks still spend the words at each commit and push.
- `ship/progress.js`:
  - `.workkit/state/ship.json` (`PROGRESS`): `{ inputs, steps: { <step>: <sha|version|true> }, hooks: { "<event>@<sha|version>": "done"|"failed" } }`, written whole at each change.
  - A run whose inputs match the file's in all but the stage resumes it (`loadProgress`); any other run starts a fresh one.
  - Where the file and the world disagree, the world wins: each stage asks the world first (a commit at HEAD, a branch origin holds, a release GitHub has, a version npm has).
  - `fire` runs an event's hooks (`runHooks`) and records the result; `failedBefore` and `doneBefore` read it. The commit leaves the file out (`ship/commit.js`).
- `ship/merge.js`:
  - `defaultBranch(root)`: GitHub's answer, else `origin/HEAD`'s, else the one `git ls-remote --symref origin HEAD` names; null for none.
  - `landed(root, base)`: whether HEAD already sits in origin's default branch, origin fetched first.
  - `workLines(root, base)`: the merge's title, the subject of the branch's newest commit that is no release commit, and its body, one `Fixes #N` line for each issue the branch's commits close.
  - `prOf`: the branch's open pull request, none, or gh's failure; `openPr`: that pull request (`PR #<n> is open for <branch>: <url>`), else one opened with `gh pr create` (`opened PR #<n>: <url>`); a failure is one line, exit 1.
  - `mergePr`: `gh pr merge <n> --merge --delete-branch --subject <title> --body <body>`, a merge commit, never a squash, so the shas the CHANGELOG's links name land as they are; a branch the merge leaves is said.
  - `followMerge`: a cloud session fast-forwards its own branch to the default branch (`git pull --ff-only origin <base>`); a machine checks the default branch out and pulls it.
  - `gh` is called by name, so in a cloud session the shim serves each `pr` call over REST (`identity/rest-pr.js`).
- `ship/release.js`:
  - It sets `version` in every version file carrying one; a file with no version is left alone.
    - `package.json`, every workspace package's `package.json` at the old version, and their `package-lock.json` spots move through one npm call.
    - The call is `npm version <x.y.z> --no-git-tag-version --package-lock-only`.
    - A workspace package at the old version is a lockstep package. One at another version is left alone.
    - The call gets `--workspace=<folder>` per lockstep package, and `--include-workspace-root` when the root carries the version.
    - It runs the package's version scripts, and makes no commit or tag.
    - In a workspaces repo npm then syncs only the lockfile, never `node_modules`.
    - It fetches nothing when the lockfile already lists every dependency. One that lags `package.json` makes it ask the registry.
    - With no lockfile, `--no-workspaces-update` skips the sync, so none is made.
    - `.claude-plugin/plugin.json` moves by text, every other byte and its line endings kept.
    - An npm failure puts back every file npm may have written, and refuses before the rest is written. So a rerun starts clean.
  - It then runs the `changelog-links.js` backfill, through its own functions.
    - An entry links to the commits whose `Fixes #N` closes its issue.
    - With none, it links to the commit that wrote its `[Unreleased]` line (`commitsByLine`, a `git blame -M` of the working tree): the commit a code-only item's code rode.
      - That link needs the owner's pass: the release reads the issue's stage as the commit gate does, every such issue in one issues read (`ghIssues` asking `url,state,labels`, through `issueStage`), which must be closed or `status:complete` (`unpassedOf` in `hooks/mods/proof.js`, the pass rule's one home, beside `issueStage`).
      - An issue the read did not answer refuses the release: `ship: reading #N's stage: gh api graphql failed: <why>; nothing was written.`
    - A `--keep` entry takes no such link; its link waits for the release that moves it.
  - Then it moves every `[Unreleased]` entry whose issue is not in `--keep` under a new `## [x.y.z] - <today>` section.
    - The section sits directly below the emptied heading.
    - Categories are kept, and an emptied one dropped.
  - It is a library of the ship program: `releaseFiles(root, { version, keep, dryRun, date, pending, before }, say)`, the release made, its refusal or its warnings said through `say`, answering `{ outcome, files, undo }` (`written`, `refused`, or `held` when `before` answered non-zero).
    - `undo` puts back the bytes of each file it snapshotted before the write; `ship.js` calls it when git refuses the release commit. After a dry run, a refusal or a hold it puts back nothing.
  - It prints through the ship's `say`, so each of its lines opens `ship:`: `ship: released x.y.z (<each file bumped>): N entries moved, M kept under [Unreleased]`.
  - The ship's preflight runs it with `dryRun`, writing nothing: `ship: dry run: would release x.y.z (<each file bumped>): N entries to move, M kept under [Unreleased]`; `pending` names the issues the work commit, not made yet, will close.
  - It names on stderr any `--keep` number matching no entry.
  - It refuses with one `ship:` line, writing nothing, on any of these:
    - a non-semver or unchanged version;
    - neither file carrying a version;
    - no `[Unreleased]` heading;
    - a release that would move nothing;
    - a stray line among the entries;
    - a moved entry with no closing commit and no committed line, each one named: `ship: #N has no closing commit in <range> and no committed [Unreleased] line to link: commit the entry with its code, or add a "Fixes #N" trailer; nothing was written.`;
    - an entry linked by its line whose issue is not passed, each named with its stage: `ship: #N is at status:qa: an entry linked by the commit that wrote its line needs its issue passed: pass it or add --keep N; nothing was written.`;
    - a stage gh cannot read: `ship: reading #N's stage: <gh's failure>; nothing was written.`;
    - a CHANGELOG.md git cannot blame;
    - a pending caller (`ship/caller.js`'s `callerPending`: a changed, staged or untracked `workkit-checks.yml`), under `--dry-run` too: `ship: changes to .github/workflows/workkit-checks.yml are not committed; commit the caller before the release commit; nothing was written.`
  - Once every check passes, and before the first write (npm's bump), it runs `before`, the ship's beforeRelease hooks with the version.
    - A dry run, or a check that refused, runs none.
    - One failing writes nothing, and the ship says `ship: a beforeRelease hook failed; nothing was written`.
  - It never commits, tags or pushes: the ship commits the files it answers.
  - It also exports `treeVersion(root)`, the one read of a tree's version: the first of `VERSION_FILES` carrying one, when it is semver (`isSemver` in `ship/semver.js`), else null; the ship's publish and deploy read it, so a tree at `next` ships with no version.
- `ship/plan.js`:
  - The command: `workkit ship plan [--dir <root>]`. It publishes nothing, fires no hook, and prints one line per package:
    - `publish <name> <version> <scoped|unscoped>`, in order: each after the packages it depends on (`dependencies`, `devDependencies`, `peerDependencies`, `optionalDependencies`), so an exact internal pin is already on the registry;
    - `skip <name> <version> <reason>`: `private` (`private: true`), `private absent` (no key, never opted in) or `no publish signal` (no `files` or `publishConfig`).
  - A repo with no `workspaces` is one package. A workspaces monorepo publishes its workspace packages (their own `package.json` files, a literal folder or `dir/*`), never its root, whose `private: true` is expected there.
  - A `dir/*` matching no package prints a `publish-plan:` stderr line, and the plan stands (exit 0).
  - It refuses (non-zero, one `publish-plan:` line, nothing published) an unexpandable workspace pattern, a dependency cycle, or a workspace package it cannot read whole: no `package.json`, name or version, a non-semver version, or two packages with one name.
  - It is the library `release.js`, `publish.js` and `lib/workspaces.js` require.
    - It gives the first two how they name npm's end: `npmEnd`, `lib/say.js`'s `endOf` after `npm`.
    - It passes on `lib/expand-workspaces.js`'s `expandWorkspaces` and `PlanError` for `release.js`.
    - For `lib/workspaces.js` it gives `readJson`; the dependency fields, `optionalDependencies` among them, are `depNamesOf`'s, in `lib/dep-names.js`, which it and `lib/workspaces.js` both require.
    - `safety:release-taken` (`hooks/mods/release-taken.js`) imports `skipReason`, the rule for which packages publish.
  - `report(root, say, print)` makes the plan and prints it: the refusal and the notes through `say`, each `publish` and `skip` line through `print`.
    - The command passes stderr and stdout, so its refusals and notes speak as `publish-plan:` and its plan lines go bare to stdout.
    - The ship's publish passes its `say` for both, so every line opens `ship:`.
- `ship/publish.js`:
  - It publishes what HEAD holds, never work the commit left out.
    - A folder equal to HEAD (no tracked file changed, staged or not, and no untracked file git does not ignore), or a root in no git repository, publishes in place.
    - A folder that differs makes one detached worktree of HEAD in a new run folder (`proofDir` in `lib/proof-dir.js`), checked out and filled with the repo's gitignored files as `prove.js` fills its copy (`checkOut` and `fillIgnored` in `lib/tree-copy.js`).
      - Those files (a build output, `node_modules`) come from the folder, so a build output no publish script rebuilds is the folder's, not HEAD's.
      - The filled copy's tree must still be HEAD's (`treeId` against `indexTreeId` of the copy, `lib/tree-hash.js`); a file HEAD's ignore rules do not ignore, filled by the folder's, refuses it.
    - It prints `ship: the folder differs from HEAD (<N> paths), so this publishes from a copy of <sha7>.` on stderr (`1 path` for one), then runs the plan, the npm check and every publish there.
    - The copy and its run folder are removed on every return, a failed publish included; a worktree git still lists after the removal prints `ship: git still lists the removed worktree <copy> (run git -C <root> worktree prune)` (`removeRun`).
    - A link in them that will not unlink keeps the run folder, removing nothing, and prints `ship: could not unlink <path> in the copy (<code>); <run folder> is kept` on stderr; the exit code stays the publish's.
    - A copy it cannot make or fill exits 1 with `ship: could not make a copy of <sha7> to publish from (<why>); nothing was published.`, never falling back to the folder.
  - It is a library of the ship program, `publishTree(root, { before, after }, say)`, answering `{ code, published }`; it prints through the ship's `say`, the plan's lines included, so each of its lines opens `ship:`.
  - It says the plan through `say` (`report` in `plan.js`), then publishes it in order from the root: `npm publish`, `--workspace=<name>` in a workspaces repo, `--access public` when scoped.
  - It asks npm first whether each version is already out: a `skipped` line, and the run goes on; every package already out is `ship: nothing to publish: every package is already on npm at its version`.
  - It stops at the first failed publish, naming what was and was not published.
  - Right before its first `npm publish` (the first package npm lacks) it runs `before`, the ship's beforePublish hooks, once per run; every package already on npm, no `publish` line, or a refused plan runs none.
  - A run that published at least one package then runs `after`, the afterPublish hooks; a run that publishes nothing, or fails, runs none.
    - The ship runs both from the real repo root, a publish from a copy included, their `WORKKIT_VERSION` the tree's (`treeVersion` in `release.js`).
  - It never runs `prepare`.
- `ship/releases.js`:
  - The repo's `workkit-checks.yml` `release` job (`release.yml`, `.github/scripts/ci-release.js`) makes `v<x.y.z>` when the release commit reaches the default branch.
    - That is the same on a machine and in a cloud session, and in the kit's own repo as in any other.
  - `callerLine(root, carried)`, the caller check the ship's preflight runs before a release wait: whether `.github/workflows/workkit-checks.yml` (`CALLER`) at HEAD, the file CI ran, holds a top-level job named `release` (`ship/caller.js`), or null when it does.
    - A work commit still to come that carries the caller counts as HEAD's; the disk is read only to choose the line.
    - None at HEAD nor on disk (or no file): `ship: .github/workflows/workkit-checks.yml has no release job; run the standards heal (workkit heal) and commit the caller`.
    - None at HEAD but one on disk: `ship: .github/workflows/workkit-checks.yml has a release job on disk but not in the last commit; commit the caller and push it, then run the ship again`.
  - `releaseAll(root, version, afterRelease)`, the ship's release stage: it waits for `gh release view v<x.y.z>` to answer, fetches origin's tags (a failed fetch is one line, never a stop), then runs `afterRelease`, the version's afterRelease hooks.
    - A version whose own release commit carries `Release: none` waits for nothing and fires nothing: `ship: the chore(release): <x.y.z> commit carries Release: none, so there is no v<x.y.z> to wait for and no hook ran`.
    - A version with no `chore(release): <x.y.z>` commit and no release yet stops it, no hook run: `ship: v<x.y.z> has no release commit; nothing for CI to release`. One released before it had a release commit still runs its hooks.
    - A version with no `[x.y.z]` CHANGELOG section with entries stops it with its line.
    - A release already there answers at once. Only gh's "release not found" keeps it waiting (`isReleased`).
      - Any other `gh release view` failure (auth, network, API) throws `ReleaseViewError` and ends it at once, no hook run: `ship: gh release view v<x.y.z> failed: <gh's first stderr line>`. CI's scan says the same as `ci-release:`.
    - It first waits for every earlier version with a release commit but no release (`missingBefore`), oldest first, each followed by its own afterRelease hooks with its own version.
      - It walks down from the newest earlier one to the first released, passing over one whose release commit carries `Release: none`. None released waits for nothing.
      - Each wait comes after `ship: v<x.y.z> has a release commit but no release; waiting for CI to release it at <sha7>`.
    - The wait asks every `WORKKIT_RELEASE_POLL_INTERVAL` ms (`RELEASE_POLL_INTERVAL`, 10000), for `WORKKIT_RELEASE_TIMEOUT` ms in all (`RELEASE_TIMEOUT`, 600000, the `<n>` of its failure line), every version of the ship sharing that one budget (`releaseWait()`, answering `{ timeout, until }`).
      - Both are read by `msOf` in `lib/bounded.js` before gh is asked anything: a value outside its rule stops the stage with its line, `ship: <NAME> must be a positive whole number of milliseconds, got <value>`, and 1.
    - No release within the wait is `ship: no release v<x.y.z> after <n>ms; check the release job: <url>`, no hook run; the url is HEAD's caller run (`gh run list --commit <sha> --workflow workkit-checks.yml`), else the repo's Actions page.
    - A hook failing is `ship: v<x.y.z> was released; an afterRelease hook failed`, the release standing.
    - The ship skips a version whose afterRelease hooks its progress file records done, so a rerun runs only what never passed.
  - `endShipGrant(root)` ends the ship's grant for its repo (`docs/hooks.md` § `safety:owner-pass`): `endShip` through `editPass` on the ship pass of the session in `CLAUDE_CODE_SESSION_ID`. The ship's body calls it once a run reaching `release` or later ends with exit 0.
    - No session id, or no pass file, writes nothing; a pass that cannot be written is `ship: the ship's grant for <root> could not be ended: <why>`, and the ship goes on.
  - It also exports what CI reads, so the two release the same versions with the same notes:
    - `sectionBody`: the CHANGELOG's `[x.y.z]` section, from its heading to its last entry, found through `changelog/lint.js`'s `parseEntries` and `sectionHeadingAt`, the heading walk `ship/release.js` shares;
    - `noSection`, `missingBefore(root, commits, version)`, `isReleased` and its `ReleaseViewError`.
  - The release commits both read come from `ship/release-commits.js`.
- `ship/release-commits.js`:
  - `releaseCommits(root, revs)`: the release commits the revisions reach (HEAD's history by default), newest first, one per version, read by `ship/releases.js`, `ship/ship.js` and `.github/scripts/ci-release.js`.
    - Each such commit has a subject exactly `chore(release): <x.y.z>`, and is marked when it carries `Release: none`.
    - A git log that fails throws, which a repo with a HEAD never should.
  - `previousTag(root, version)`: `v<x.y.z>` of the newest release commit in HEAD's history below `version` with no `Release: none`, else null (a first release, or a repo with no commit); each hook's `WORKKIT_PREVIOUS_TAG`.
  - `unreleasedCount(root)`: HEAD's commits that are no release commit and no merge commit, past the newest release commit (all of them when none), 0 for a repo with no commit; `ship/next.js`'s release count.
  - It sits apart so `lib/hooks.js` reads `previousTag` without loading the ship's release wait.
- `ship/deploy.js`:
  - A library of the ship program: `deployScript(root)`, `deploy` when the root `package.json` has `scripts.deploy`, else `release` when it has only `scripts.release`, else null; `runDeploy(root, name, say)`, `npm run <name>` at the root through `lib/run.js`'s `spawnSync`, output passed through.
  - The ship's deploy stage runs it between the beforeDeploy and afterDeploy hooks, each with the root's version (`treeVersion` in `release.js`).
    - Neither script (or no `package.json`) is `ship: no deploy or release script, so nothing was deployed`, exit 0, no hook run; a `package.json` that does not parse is one line, exit 1.
    - The script failing is `ship: npm run <name> exited <code>`, exit 1, no afterDeploy hook run.
  - It asks nothing itself: the owner's yes is the ship skill's Step 5, and Claude Code's ask rule on `workkit ship deploy` prompts at the call.
- `ship/watch.js`:
  - A library of the ship program: `watchCi(sha)`, CI's answer on one pushed commit by its full sha, since `gh run list --commit` matches only that; the ship waits on it before every stage after `push`.
  - It finds the sha's runs (`gh run list --commit`), each `gh` call started through `lib/run.js` and its JSON read in process.
    - An empty list is asked again six times, 10000 ms apart (`CI_WATCH_INTERVAL`).
    - `WORKKIT_CI_WATCH_TRIES` (a count) and `WORKKIT_CI_WATCH_INTERVAL` (ms) override both, and bound a run's watches the same way (below).
      - `WORKKIT_CI_WATCH_INTERVAL` is read by `msOf` in `lib/bounded.js` before the first ask: a value outside its rule ends the watch with `ci-watch: <its line>` and 1.
  - With none, it may look for a PR, when some workflow's top-level `on:` names `pull_request`.
    - A sha that is the tip of the checked-out branch asks `gh pr list --head <branch> --state open`.
    - CI that never runs on that branch's push may run on its PR.
    - With an open PR it prints `ci-watch: waiting for PR #<n>'s run for <sha>` and asks again the same way.
    - Still none is 3 and `ci-watch: run not queued yet for <sha> (PR #<n>)`.
  - It watches every run with `gh run watch --exit-status`, and answers in one exit code:
    - 0 green, one `ci-watch: green: <workflow> <url>` line per run;
    - 1 red, `ci-watch: RED: <workflow>, job <failing job>: <url>` and the last 40 lines of `gh run view --log-failed`;
    - a watch that exits non-zero is no answer: `gh run view --json conclusion,jobs` reads the run, and a finished run's own conclusion decides, `success` green and any other red;
    - a run not finished, or a view that failed, is watched again, as many watches in all as an empty list has asks and as far apart, each new one after `ci-watch: gh run watch <id> failed: <its first error line>; watching again (<n> of <tries>)`.
  - With no run after the retries:
    - 0 and `ci-watch: no CI configured for push`, when no workflow under the repo's `.github/workflows/` names `push` in its top-level `on:` (`listensTo` in `ship/triggers.js`);
    - 3 and `ci-watch: run not queued yet for <sha>`, when one does.
  - A body started with anything but `--watch-body <full sha>` is its usage line, 2.
  - gh failing is 4 with the line:
    - a `gh run list` that failed or answered no run list (an answer that is not a JSON list is gh failing, never an empty list);
    - a `gh pr list` that failed (`ci-watch: gh pr list --head <branch> failed: <its first error line>`);
    - a `gh pr list` that answered no PR list (`ci-watch: gh pr list --head <branch> answered no PR list: <its first line>`);
    - a run's last watch that exited non-zero on a run gh cannot then show as finished (GitHub unreachable, the login refused), `ci-watch: gh run watch <id> failed: <its first error line>`.
    - That is no answer rather than a red.
  - The watch runs detached through `run` (`lib/runs.js`) in process, as this file again in its `--watch-body <sha>` mode under the same node.
    - So a kill of the invoking shell leaves it going to its answer.
    - Its output, stdout and stderr alike, goes to the CI log, truncated per call.
    - The log is `runPaths(root, 'ci')`'s (`lib/run-paths.js`): `ci.log`, placed as `logPathOf` places it.
    - A bad `logs.dir` is `logDirOf`'s line and exit 4, no answer, nothing watched.
    - The output reaches the terminal on stdout through the tail, every line above included.
    - Its first line is `ci-watch: watching <sha>`.
    - Its last is `ci-watch: exit <code>` (`bodyEnd` in `lib/body.js`), the code the foreground exits with, but after an INT.
    - A signal to the body ends it once its `gh` call has ended, and it starts no `gh` call or wait after it.
  - A run that fails non-zero while that last line does not carry its code is the runner failing, never a red (`unfinished` in `lib/body.js`).
    - That is when the runner could not start, or the supervisor died.
    - It prints `ci-watch: the watch did not finish, so there is no answer; its output is in <log>` on stderr, exit 4.
  - A second watch while one runs starts nothing.
    - It prints `ci-watch: a watch is already running for <sha> (pid <pid>); its output is in <log>` on stderr, exit 5.
  - INT ends the watch through the end request (`lib/runs.js`), exit 130: the log ends with the request line, under `ci-watch: exit 143`.
- `ship/triggers.js`:
  - Both rules read the file in Node through `checksLeaves` (`lib/checks-leaves.js`), the heal's reader of a caller file, and judge its leaves: carriage returns, comments and a key's quotes count for nothing. A file that cannot be read answers false.
  - `listensTo(file, event)` reads `on:` in any of its YAML shapes: a scalar, a flow list, a block of keys or items.
    - An event nested deeper is never one.
    - `ship/watch.js` asks it for `push` and `pull_request`.
    - `.github/scripts/ci-release.js` asks it for `release` and `workflow_dispatch`.
  - `takesInput(file, input)` is true only for a key of `inputs:` under `workflow_dispatch:` under the top-level `on:`, each in block style.
    - The same key anywhere else (a step's `with:`, an input's property) never counts.
    - `.github/scripts/ci-release.js` asks it for `tag`.
- `ship/items.js`:
  - The line is `<stage> #<N> <proved|unproved> <title>`, qa first then complete, each by number.
  - `proved` is a comment line starting `Proof:`.
    - That is the pattern `safety:proof-guard` reads, `PROOF_RE` in `hooks/mods/proof.js`, read from there.
  - It reads gh's answer in Node (`ghJson` in `public/lib.js`), so it needs no `jq`.
  - Nothing at either stage prints `ship-items: nothing at qa or complete`.
  - A failed `gh` prints one `ship-items:` line on stderr and exits 1.
  - A usage error exits 2.
  - The command: `workkit ship items [--repo owner/name]`.
- `review/covers.js`:
  - The full-panel time the review marker's text holds must be newer, in whole seconds, than every modified, staged and untracked path, and than the folder a deleted path left.
    - A marker holding no full-panel time, no marker, and a time older than 7 days (`MARKER_KEEP_DAYS` in `lib/lock.js`) all print `review-covers: stale: no full-panel marker`.
  - It prints `review-covers: covered` and exits 0, or `review-covers: stale: <why>` and exits 1.
  - A folder outside a repo, or a working diff git cannot list, exits 2 with one `review-covers:` line (`docs/hooks.md` § `safety:commit-gate`).
  - It and `review/mark.js` key the marker in Node (`markerPath` in `hooks/mods/markers.js`), so neither needs `shasum` or `sha1sum`.
- `proof/red.js`:
  - The command starts it as its child, with the Node it runs on; a Node below the floor gets the command's floor line, exit 2, since its 1 means green (§ The one command).
  - It runs the command against the named paths as the claim's snapshot holds them, or, with `--head`, as HEAD has them, no snapshot read.
    - That is in a worktree copy (`copyPlace` in `proof/place.js`, `headPlace` with `--head`), or, with `--live`, swapped in the live tree (`livePlace`, which takes HEAD's versions from its own worktree of HEAD at `<run>/head` with `--head`).
    - `--live` and `--head` may both come before the first path, in either order (`parsed`).
    - A green from the snapshot prints the late-claim line right before its verdict when a named path was already changed at the take (`HELD_AT_TAKE`, `changedAtTake` over `pathsAtTake`'s one read of the snapshot's `paths`).
    - Either mode's run folder is `proofDir`'s (`lib/proof-dir.js`), under `~/.cache/workkit/proof`, removed on every exit (`removeRun`) but two: a `--live` run that cannot restore the live tree keeps it, and so does a run with a link in it that will not unlink.
      - That second one removes nothing and prints `red-proof: could not unlink <path> in the copy (<code>); <run folder> is kept` on stderr, once, both paths spelled as its other lines spell them; the exit code stays the verdict's.
      - The place's restore records that error on the job (`job.stuck`) rather than throwing, so a `--live` restore that put every live path back is never cut short by its worktree's removal.
      - A `--live` restore that put every live path back removes the emptied `live/`, so the sweep retries a folder kept for a stuck link (`lib/proof-dir.js`).
    - Each place answers the folder the command runs in and a `restore()` that leaves the live tree and the worktree list as they were.
    - In the copy mode the command's home is a folder of its own in the run folder (`proofHome`), its env `proofEnv`'s, as `prove.js` hands its suite; a `--live` command keeps the caller's environment, home included.
      - A home that cannot be made or seeded stops the proof before its command: `red-proof: could not make a home in <run folder>`, exit 2.
    - In the copy mode its `npm_config_script_shell` is also the `sh` on PATH (`onPath`), so an npm there runs its script with plain sh, since the caller's `~/.npmrc` is not read there, and writes no record, as in `workkit prove`; with no `sh` on PATH, and in `--live`, it is the caller's.
  - The command's stdout and stderr stream live, each on its own stream, and are kept for the reading.
  - Red exits 0, green 1, and any other stop 2 with a `red-proof:` line. A `--live` run a HUP, INT or TERM ends exits 129, 130 or 143 once its command has ended, the live tree restored.
  - The copy, the `--head` copy, the late-claim line, the copy mode's end on a HUP, INT or TERM, the stop on a reader of stdout or stderr that closes, the load check, the summary check and the limits are `docs/agents.md` § Crew sizing; the names they run through are below.
  - The load check reads a missing module in its four spellings before it compares it with the named paths, a workspace link's through `physical` (which a named path is read through too), a bare specifier's through `modulePath`, and a scratch link's under the temp folder, outside the run folder, through `scratchNamed`, which reads it as a named path only when the copy lacks that path.
  - The failures it judges are `loadFailures({ out, err })` in `proof/reading.js`: each `{ spec, from }` of a `Cannot find module` or `Cannot find package` line.
  - It hands the summary file (`docs/tests.md` § The kit's runner) to the command, and `summaryOf({ out, err, file })` in `proof/reading.js` sums its lines.

## The one command

- `workkit.js` is the front door, a Node program; its entry, its floor check and its route are the `workkit.js` entry above.
- From zero on a new machine, the whole recipe is a clone and one line, run with a Node at the kit's floor (22.22) first on PATH:

```sh
git clone https://github.com/ITW-Creative-Works/workkit.git && cd workkit
node workflow/workkit.js setup
```

- `setup` installs the plugin from this kit when the `claude` CLI is present and does not have it.
  - A machine without that CLI gets a named skip, never a failure.
- It checks that `gh` is installed and authenticated.
- It points the engine's address at this folder (from a clone or the plugin cache).
- It points npm's `script-shell` at `script-shell.sh` through that address, so a root `npm test` records the tree it proved.
  - Unset is set. The kit's own shell reached through a linked folder reads as current.
  - A value someone else set is warned about and left, with the `npm config set script-shell` command named.
  - Or the warning names the `npm_config_script_shell` export, when the shell sets one.
  - The setting is made only when the wrapper exists behind the engine address.
  - With that link missing, a named skip leaves `script-shell` unset.
  - On Windows it first builds `script-shell.exe` from `script-shell.cs` into `~/.workkit`, with the compiler every Windows ships.
  - It then points npm at that, in git's spelling.
  - A machine without the compiler gets one skip line, and nothing is set.
- It adds each of the kit's allow rules and ask rules missing from `~/.claude/settings.json`, made from `COMMANDS` alone (the `workkit/command-list.js` entry), in one write (`keepAllowRules`, the `workkit/allow.js` entry).
  - Every other key is untouched, and a file already holding them all is never written.
- It installs the 9am schedule through `jobs/install.js`: a launchd agent on a Mac, a Task Scheduler task on Windows, and one skip line on any other system.
- It creates the home repo, and clones the tower project into `~/.workkit/tower`.
- It wires the cloud brief's secrets onto the home repo, where that brief runs and where it is delivered.
- It says whether this machine is signed in for the bot identity, signing in there at a keyboard.
- It says where the tower is started.
- It hands this machine's `gh` login token to the dashboard it just published.
- It offers to enable the repo the shell is standing in.
- It symlinks itself (`workkit.js`) to `~/.local/bin/workkit`, and the `gh` shim to `~/.local/bin/gh` beside it.
  - A link there that names anything else is repointed; a real file there is left, with a warning to move it aside.
  - On Windows it also writes `~/.local/bin/workkit.cmd` from the `workkit.cmd` template, so cmd and PowerShell find the command; the file ends in CRLF and is rewritten only when its text differs.
  - `{{ENGINE}}` is the engine's address in its Windows form (`<claude home>\workkit`), so a plugin update that repoints the address needs no rewrite.
  - Where that directory is not on the PATH it prints the one `export` line to add; on Windows the line names the folder in its Windows form, to add in Windows' own settings.
  - It never edits a shell rc or a person's PATH.
- Every step checks before acting, so a second `setup` reports nothing to do.
- `setup` and `doctor` say all of that in titled sections, one blank line apart, in the order the steps run:
  - **This machine** (plugin, gh, the three links, the kit's allow and ask rules, the schedule);
  - **Home repo**;
  - **Cloud brief secrets**;
  - **Identity** (setup only; doctor's two identity lines sit under This machine and This repo);
  - **Dashboard site** (setup only);
  - **This repo**.
- Each title is a bold line opening with its emoji.
- `update --auto` prints neither the titles nor the blank lines.
  - A session-start injection stays terse, and the run's own quiet (`setQuiet`, `lib/voice.js`) is what silences them.
- The line shape, the levels, the color rule and the spinner are all [Output](#output) below.

| Command | What it does |
|---|---|
| `workkit help` | the map (also what a bare `workkit` prints); `workkit <command> --help` (or `-h`) prints that command's entries alone and runs nothing |
| `workkit setup` | the wizard above, the only path that installs a schedule for the first time; its This repo section, in an enabled repo, sets git's commit hooks when they are not set (`standards.js --git-hooks`), then says `git hooks: installed (<path>)`, or warns `git hooks: not installed; run workkit setup` when they still are not |
| `workkit setup --token` | the wizard's Claude-token step alone, forced: mint a `CLAUDE_CODE_OAUTH_TOKEN` and push it to the home repo however young the one there is: the flag IS the yes, so there is no age check and no question. Nothing else of setup runs. A token that went bad while young (a lapsed subscription) is what the age check cannot see |
| `workkit setup --login` | the wizard's sign-in step alone, forced: `identity/login.js` signs in to GitHub through the device flow, the browser opened to the device page, so the agent's bookkeeping posts as `workkit-agent[bot]`, replacing any sign-in already here. It runs the sign-in with or without a terminal. Nothing else of setup runs ([The bot identity](#the-bot-identity)) |
| `workkit setup --bot` | the wizard's App install step alone, forced; nothing else of setup runs ([The bot identity](#the-bot-identity)) |
| `workkit setup --home` | the wizard's home repo step alone, forced; nothing else of setup runs ([The home repo's lifecycle](#the-home-repos-lifecycle)) |
| `workkit setup --cloud` | the wizard for a cloud session (claude.ai/code, `CLAUDE_CODE_REMOTE=true`) |
| `workkit update` | re-runs the machine-side installs: the engine address, the two `~/.local/bin` symlinks (`workkit` and the `gh` shim) and on Windows `workkit.cmd`, npm's `script-shell`, the kit's allow and ask rules in `~/.claude/settings.json`, and the schedule |
| `workkit update --auto` | the quiet variant the standards hook runs; prints only what it changed |
| `workkit doctor` | reports drift, with the fix command for anything out of its reach |
| `workkit publish` | builds the tower project and pushes the site to the home repo's `gh-pages` branch; the daily job runs the same script after the brief |
| `workkit brief` | today's brief, asked for now: the same `gh workflow run workkit-brief.yml` dispatch the 9am schedule makes, through the same one function (`jobs/brief-dispatch.js`) and the same secret guards. A human is standing here, so a refusal names its reason and exits 1 rather than being logged and carried past, and a dispatch that lands prints where to watch the run |
| `workkit brief --local` | the rehearsal instead: `jobs/morning.js --now`, the full local morning with the brief composed and sent from this machine and never posted to the home repo. The other steps still run where they can: the summaries can post their Discussion, and the site publish fires when it is switched on |
| `workkit enable [repo]` · `workkit decline [repo]` | `standards.js --enable` / `--decline` under the one name |
| `workkit heal [repo]` | `standards.js` with no flag under the one name: the repo's heal, on the shell's own repo or the one named, run NOW: the session hook makes the same pass once a day, and this is how a repo gets it without waiting |
| `workkit tower` | runs the tower here: the JSON API (8693) and the dashboard (4300) together; replaces any previous instance on those ports, and one interrupt ends both |
| `workkit state [repo]` | `standards.js --state` under the one name: the repo's participation, one word on stdout (`enabled`, `disabled`, `declined`, `undecided`, `home`, `unreadable` or `nogit`) |
| `workkit note <text...>` | `note.js`, the capture command ([The capture CLI](#the-capture-cli)) |
| `workkit log [-n N] [--follow]` | the hooks log (`docs/hooks.md` § The hooks log): the last 40 lines, `-n <N>` that many, `--follow` keeps printing new ones |
| `workkit test [paths] [--filter=<text>] [--pool=<n>]` | hands its arguments to this repo's `npm test`, run at the repo root, so the one recorder, npm's script shell, sees the run |
| `workkit tools` | prints every command this repo's suites name through `needs()`, one per line, sorted and unique, for a setup to install |
| `workkit prove` | `prove.js`, under a node at the kit's floor: the root suite on exactly the staged tree, in a copy outside the repo, recorded on green (refused with `CI` set), so a commit of it passes the gate while other work stays in the folder unstaged |
| `workkit supervise -- <command> [args...]` | `supervise.js`, under a node at the kit's floor: the command run detached under the supervisor, as the root suite runs, its output tailed to the call and kept in the run log; it exits with the command's code, or the code of a check's verdict (`docs/tests.md` § The checks) |
| `workkit watch [--end] [suite\|run\|<pid>]` | `watch.js`, under a node at the kit's floor: the call attached again to the live run, the suite's before the supervised one before the one narrowed run, or the one named (a narrowed run by its pid); `--end` asks the supervisor to end it, and with several runs live and no name it refuses, exit 2 |
| `workkit public intake` · `mirror <N>... \| --all` · `close <version> <N>...` | the public pairing, run from the private repo: `public/intake.js`, `public/mirror.js`, `public/close.js` (the `public/` row above); the triage drain runs the intake, `workflow:public-mirror` and the daily heal the mirror, the ship's close step the close |
| `workkit issue comment <owner/name> <N>` · `create <owner/name> --title <title> [--label <labels>]` · `edit <owner/name> <N>... [--add-label] [--remove-label] [--body]` · `close <owner/name> <N> [--reason] [--duplicate-of <M>]` · `transfer <owner/name> <N> <owner/name>` · `ask <owner/name> <what>` | a write on a repo in reach (`ask`: any), a new one on the owner's word: `issue/<verb>.js` |
| `workkit ship commit` · `push` · `merge` · `release` · `publish` · `deploy` · `items` · `plan` | the ship, run by `workkit:ship`: bare or with a stage word, `ship/ship.js` through that stage (`publish` when none), the message on stdin (the `ship/ship.js` entry); `items` and `plan` read only, `ship/items.js` and `ship/plan.js` |
| `workkit review covers` · `mark [full]` | the review tier and the review marker: `review/covers.js`, `review/mark.js`, under a node at the kit's floor |
| `workkit triage mark` | the triage marker: `triage/mark.js`, under a node at the kit's floor |
| `workkit batch show` · `add <issue>... [--batch <n>] [--name <words>] [--description <words>]` · `edit <n> [--name <words>] [--description <words>]` · `remove <issue>...` · `move <n> <place>` · `go <n>...` | the chat's work folder's plan, `--work <work>` outside a chat (`docs/hooks.md` § `workflow:batch`): `batch/<verb>.js` (rows above) |
| `workkit work show` · `new <work>` · `take <work>` | the work folders (`docs/hooks.md` § `workflow:work`): `work/<verb>.js` (their rows above); `new` and `take` run inside a chat, `take` on the manager's own match of a released folder or the owner's naming, a folder another chat holds on his naming alone |
| `workkit proof red [--live] [--head] <path>... -- <command>...` | the verifier's red run: `proof/red.js`, under a node at the kit's floor |
| `workkit changelog lint <file> [flags]` | the CHANGELOG entry check: `changelog/lint.js` |

- **The commands that file an issue or open a pull request hold a chat with no work folder first**: `issue create` (its plan's `gate` step), `public intake` and the ship's merge (its preflight) each ask before their first write.
  - A chat holding none gets `safety:work-guard`'s refusal, exit 1, nothing written (`docs/hooks.md` § `safety:work-guard`).
- **The commands that do work write a log**, one whole run per file, replaced by the next run (`lib/command-log.js`):
  - `setup` (every form), `update`, `doctor` and `publish` to `~/.workkit/logs/<command>.log`, since they may run outside any repo;
  - `ship items` and `ship plan` to `ship-items.log` and `ship-plan.log`, and `proof red` to `proof-red.log`, each placed as `logPathOf` places a log (`lib/run-paths.js`, `logs.dir`, [The two settings files](#the-two-settings-files)); outside a repo they write none;
  - the ship keeps its own `ship.log` and its CI wait `ci.log`, and `test`, `prove` and `supervise` their own logs; every other command writes none.
  - A file holds stdout and stderr as plain text, no color code and no spinner frame, and ends `workkit <command>: exit <code>`.
  - The call shows what it shows without the log: the same color and spinner, the same questions answered from its stdin, its own exit code. The one exception is a `gh` call with no sign-in, which offers none under a logged command (the `lib/command-log.js` entry).
  - A command run as a step of a logged one in the same call (`setup`'s and `update`'s publish) writes no file of its own; its lines are in the outer log.
  - A step that shows a secret or signs in (the token mint, the GitHub sign-in) runs on the terminal device, or on the call's own streams between marks the logger keeps out of the log, and the log holds one line saying so in its place (`secretStep`).
  - A log is moved into place when its run ends, so a call cut off before then has no log of that run to read.

- `workkit setup --bot`:
  - It works in the repo it runs from, opted in or not.
  - At a keyboard it asks to install `workkit-agent[bot]` on the origin's owner as GitHub names it now (the canonical login, after a rename).
    - It opens the install page pre-selected on that owner, and polls until the install lands.
  - With no keyboard it warns with that page, as setup's This repo step does.
  - With the owner's id unreadable it warns the client's refusal, and opens nothing.
  - Not signed in, it says to run `workkit setup --login` first, and installs nothing.
  - Already installed, it prints the installed line and asks nothing.
  - It exits 1 unless the App ends installed.
- `workkit setup --home`:
  - It creates the private `<login>/workkit`, and makes `~/.workkit/tower` its clone.
  - Then it runs every later home step as setup runs it, asking nothing, with or without a terminal.
  - A stop before anything is written exits 1: no gh login, a repo it could not create, a clone that did not land.
    - The login line and the create line end on why: `home: gh could not say who you are: <why>`, `home: could not create <repo>: <why>`; so do the Discussions and Pages warnings, before their fix.
      - The why is gh's first stderr line, `gh returned nothing` (`GH_EMPTY`), `gh's answer did not parse` (`GH_UNPARSED`, a Discussions read holding no repo id) or `gh is not on this machine` (`GH_MISSING`).
- `workkit setup --cloud`:
  - It runs the gh login check, then git's identity (`gitIdentity`), then the engine's address, the `workkit` command and the `gh` shim (making `~/.local/bin`).
    - git's identity, when it is Claude or unset, is set in git's global config to the gh login's account, one ok line; the person's already is one skip line, and an unreadable account one warning.
  - It sets npm's `script-shell`, and the kit's allow and ask rules in `~/.claude/settings.json`, as a human's `update` makes them.
  - Every other step is one `<step>: not applicable in a cloud session; <why>` skip line.
    - Those steps: the plugin, the schedule, the tower pointer, the home repo, the cloud brief's secrets, the sign-in, publishing, this repo's opt-in, the App's install.
  - It asks nothing, opens nothing and exits 0.
- `workkit update --auto`:
  - In a cloud session, right after the links, it sets git's identity as `setup --cloud` does; its ok line and its warnings print, the skip line is quiet.
    - An identity it leaves Claude or unset makes `update` exit 1, `--auto` or not, so the session-start hook caches no day and tries again next session.
  - Off the cloud, it adds one warning line for a cloud secret that is missing or stale.
    - In a cloud session that step is one not-applicable line.
  - Off the cloud, it adds one when the machine is not signed in.
  - It says nothing about npm's `script-shell`.
    - Only a human's `setup` or `update` points npm at the wrapper.
    - An unset value is named by the commit gate's bounce instead.
- `workkit doctor`:
  - It reports on:
    - plugin, gh, the three links (the engine's address, the `workkit` command, the `gh` shim), npm's `script-shell`;
    - on Windows, each of `WORKKIT_USER_DIR`, `WORKKIT_CLAUDE_HOME` and `HOME` set to a path only Git Bash can read (`shellOnlyHomes` in `hooks/mods/markers.js`, through `reportHomes`): ``env: <NAME> (<value>) is a path only Git Bash can read, so the hooks and the commands read different folders; set it as a drive path (C:/...)``;
      - from Git Bash too, which rewrites a variable that looks like a path for a Windows program it starts, so `/home/x` reaches the doctor inside Git Bash's own root (`C:/Program Files/Git/home/x`);
        - `reportHomes` asks `nativePath('/')` (`cygpath -m /`) for that root once and hands it to `shellOnlyHomes`, which names a home that is the root or a folder inside it;
        - `shellOnlyHomes` answers `{ name, spelled }` per home, `spelled` as Git Bash spells it (`/home/x`), and `reportHomes` prints that list and decides nothing again, so both starts print one line;
        - with no `cygpath` to answer there is no root, and only a value still starting with `/` is named;
    - whether `~/.local/bin` is on PATH, and on Windows `workkit.cmd`: ``command: <file> is missing or differs; run `workkit update` `` when it is not the template's text;
    - the `git` shim: present and executable in the kit, and in a session the `git` the PATH finds first;
    - each of the kit's allow rules and ask rules missing from `~/.claude/settings.json` (`reportAllowRules`);
    - schedule vintage, the roster count;
    - the tower clone's state (unset · absent · clone · other, plus ahead/behind/diverged);
    - whether that clone was written by a NEWER kit than this one;
    - whether the cloud brief's seeded runner still matches this kit, and the cloud brief's secrets;
    - the bot identity's sign-in, and whether `workkit-agent[bot]` is installed on this repo;
    - this repo's state and, in an enabled repo, its git commit hooks.
  - The hooks line is `git hooks: installed (<path>)`, or the warning `git hooks: not installed; run workkit setup`.
  - Every warning counts toward the closing tally, gh's included.
  - In a cloud session (`isCloud`, `lib/cloud.js`) some checks are each one not-applicable line, counted by nothing.
    - Those are the schedule, the home clone, its runner, the cloud brief's secrets and the sign-in.
    - The rest stay real checks.
- `workkit test [paths] [--filter=<text>] [--pool=<n>]`:
  - A package.json with no `test` script is one error line and exit 1.
  - So is the verb started inside an `npm test`, where `workkit` should have been `workkit-core`'s bin.
    - That line is `workkit-core is not installed here: run npm install` (`docs/tests.md` § The kit's runner).
- `workkit tools`:
  - A `needs()` argument that is not a string literal is `✖ tools: <file>:<line>: needs() takes string literals only`, exit 1.
  - An argument to the verb exits 2.
  - It runs the kit's own `packages/core/bin/workkit.js` with the command's Node at the repo root, never the repo's installed package.
    - So it answers before `npm install`.
  - No `workkit-core` beside the engine is one error line and exit 1 (`docs/tests.md` § The kit's runner).
- **Upkeep is automatic.** Claude Code has no plugin-install hook, so the trigger is the one this kit owns.
  - The `workflow:standards` SessionStart hook's once-per-day run calls `workkit update --auto`; in a cloud session an exit 1, git's identity left unset, caches no day.
  - It starts `node <engine>/workkit.js update --auto`, resolved beside the engine, never through the PATH or the symlink, which are exactly what may not exist yet.
  - A moved kit needs nothing on either machine, since both jobs reach the kit through the engine's address; a new Node makes a Mac's job file out of date, since its PATH names that Node's folder, so this run rewrites it (`../jobs/README.md` § Install).
  - A job template that changed is corrected the next morning, instead of waiting for someone to remember the installer.
  - Two boundaries keep that safe:
    - **It only ever UPDATES a schedule a human already installed**: the installer's `--check` saying `not installed` is the one reading of the marker, the installed plist on a Mac and the kept copy of the task file on Windows. A machine with no schedule never gets one at session start.
    - **It creates no convention it did not find.** `~/.local/bin` is linked when the directory already exists; making it is a human's `setup`, or in the cloud `setup --cloud`'s or `standards.js --command-link`'s. The same restraint the engine's address shows toward `~/.claude`.
- **Setup is pestered for, never performed.** The same hook checks one thing above every gate it has: `~/.local/bin/workkit`, the command `setup` installs.
  - While that is missing (absent, dangling, or not executable), EVERY session is told to run `node <engine>/workkit.js setup` itself before other work, or `node <engine>/workkit.js setup --cloud` in a cloud session.
    - That holds in a participating repo or no repo at all.
    - The session hands the user only what it prints.
  - There is no daily cache, because a machine without setup has no schedule, no home repo, and no command.
  - The pester stops the moment the link exists, whoever made it.
  - `standards.js --command-link` makes the command link alone, for a bootstrap that runs no setup at all.
  - A cloud bootstrap that does run setup calls `workkit setup --cloud`, which makes the link itself.
  - It never runs anything itself.
- The drift question is answered by `jobs/install.js --check`, which renders and compares without asking a scheduler anything.
  - Most session starts never get that far: the hook's daily marker returns first.
  - The once-a-day run that does costs a few short shell invocations, and on a Mac a `plutil` lint, with no scheduler call and no network.
- Agents themselves never issue launchd or `schtasks` commands. Their path is `workkit doctor`, which reports and fixes nothing.

## Output

- One voice for everything the engine, the jobs and the tower say to a person:
  - a GLYPH says what kind of line it is;
  - the `task:` the line belongs to is bold;
  - the steps sit indented under the title or the section that opened them.
- `workflow/lib/voice.js` is its one home, which the command, the heal, the jobs and the tower's logger (`tower/api/lib/log.js`) build their lines from.
  - Its `colorOn(stream)` is the one color gate, which `workflow/lib/attach.js` requires for a run's terminal view.
  - The wait line is `lib/spin.js`'s, and the questions are `lib/flows.js`'s.

| Call | Opens with | Color on a terminal | Stream | Quiet |
|---|---|---|---|---|
| `title('<emoji> workkit setup in <dir>')` | the caller's emoji | bold | stdout | silent |
| `section('<emoji> This machine')` | a blank line, then the caller's emoji | bold cyan | stdout | silent |
| `ok('task: message')` | `✓` | glyph bold green, `task:` bold, message plain | stdout | speaks |
| `skip('task: message')` | `·` | the whole line dim | stdout | silent |
| `info('task: message')` | `›` | glyph cyan, `task:` bold, message plain | stdout | silent |
| `warn('task: message')` | `⚠` | glyph and message yellow, `task:` bold yellow | stderr | speaks |
| `warnLines('task', 'task: message')` | `⚠` on each non-blank line, each prefixed `task:` | as `warn` | stderr | speaks |
| `error('task: message')` | `✖` | glyph and message red, `task:` bold red | stderr | speaks |
| `done('message')` | `✨` | bold green | stdout | silent |
| `spin(message, run, { line })` (`lib/spin.js`) | a braille frame, or `⏳` off a terminal; with `{ line: false }` no `⏳` line | frame cyan, message plain, `(Ns)` dim | stderr, or the logged command's terminal device | the static form is silent |
| `enterToOpen(url, label, what)` (`lib/flows.js`) | the prompt, then `URL:` and a green `?` Enter gate | URL cyan, the no-browser line dim | stderr | speaks |
| `openUrl(url)` | nothing when an opener runs; else the no-browser line | dim | stderr | speaks |
| `askYes(prompt, 'y' \| 'n')` | the prompt, then `[Y/n]` or `[y/N]` by the default | plain | stderr | speaks |
| `poll(message, ms, check)` | the dim `(enter)=check now, (s)=skip` hint, then a braille frame counting down, or `⏳` off a terminal | frame cyan, message plain, `(Ns)` dim | stderr, or the logged command's terminal device | speaks |

- The `task:` is the first word of a message that reads `<word>: <rest>` (`engine:`, `command:`, `schedule:`, `gh:`, `site:`).
  - The renderer splits it off and paints it.
  - A message with no such opening prints as it is.
- A level line carries its glyph and nothing else.
- A title, a section and the closing line carry an EMOJI the caller picks for what that part of the command does.
  - One per section name, the same one wherever that section appears.
- A command opens with its title, groups its steps under sections, and closes on the answer to "is there anything for me here?".
  - `done` when there is not, and a `warn` naming the count when there is.
- `title` and `section` set the two-space indent every level line under them carries, for their own process alone.
  - A program that prints neither (`standards.js`, `note.js`, the jobs) sets `WORKKIT_LOG_INDENT` itself, takes its caller's, or stays flush left.
- Color is a terminal's affordance and nothing else's. `colorOn` in `lib/voice.js` is the one gate.
  - It says no to a pipe, to `NO_COLOR`, and to a `dumb` TERM.
  - So a log file, a captured hook payload and a piped run get the same glyphs and the same words with no codes, byte for byte.
  - `WORKKIT_COLOR=1`/`0` overrides the tty question either way, which is how the suites read the styled shape back.
- Two variables bend the rest, and nothing else does.
  - `WORKKIT_QUIET=1` in the caller, or `setQuiet(true)` in the process, silences the lines that only report, which is what `update --auto` and the session-start heal lean on.
  - Under quiet an action, a warning and a stop still speak.
  - So a line naming what a heal left in place where it would otherwise change it is a `warn`, never `info` or `skip` (the `standards/flag.js` entry).
  - `WORKKIT_LOG_STDERR=1` puts every level on stderr, for a caller whose stdout is a MACHINE answer (`standards.js --state`).
- A line relayed from another part of the kit goes through `plain` first, which takes the colors, the indent and the glyph off.
  - So the relay re-says it under its own glyph, rather than letting a line wear two.
- **A spinner on every awaited call.** `spin(message, run, { line })` in `lib/spin.js` wraps each awaited call and hands back what `run` answers:
  - each `gh` call, each `git clone` / `fetch` / `pull` / `push`;
  - the publish build, the Pages poll and the launchctl and `schtasks` waits.
  - On a terminal it animates omega's braille frames, with the elapsed seconds beside them, and erases the line when the call returns.
  - A worker thread draws the frames, so they move while the caller's thread waits in a sync call; the line is cleared before the answer reaches the caller.
  - It draws frames with `WORKKIT_SPIN=1` always, with `WORKKIT_SPIN=0` never, and otherwise only on a terminal: a suite sees the frames with no terminal through `WORKKIT_SPIN=1`.
  - Anywhere else (a pipe, a log file, a scheduler, the suites) it prints `wait(message)`'s one line, `⏳ <message>...`, once on stderr, nothing under quiet.
  - `{ line: false }` prints no `⏳` line when no frames draw, for a call whose stderr is sent away; the frames still draw.
  - Every slow call of home, publish, the build and the command goes through it, and so does the heal's repo read (`repoRead`, `standards/labels.js`). The poll's countdown (`poll` in `lib/flows.js`) draws through the same frames.
  - `wait(message)` alone prints only the static line, once, at a terminal too; its caller then runs the command.
  - The publish's `--quiet` is `setQuiet` of `lib/voice.js`: quiet for the publish's own process, never in the environment of a program it starts.
  - Under a command log the frames go to the terminal device the logger names (`WORKKIT_COMMAND_TERMINAL`), never into the log, and the poll's countdown does the same (the `lib/command-log.js` entry).
- Two things are deliberately not log lines:
  - a PROMPT (it carries no newline, because the answer is typed on it);
  - a program's stdout that is DATA (`standards.js --state`, the slug and the reason `jobs/brief-dispatch.js` hands `workkit brief`, a JSON payload).
- `jobs/install.js --check` is neither: its drift lines ARE glyph lines.
  - The caller reading them (`workkit update`) strips each one with `plain`, and re-says it under its own.
- Three things print plain glyphless lines by design:
  - The kit's own hooks, whose output is context for an agent rather than a terminal.
  - The engine's Node CLIs and the ship's libraries (`changelog/lint.js`, `changelog-links.js`, `release.js`, `plan.js`, `publish.js`, `site-repos.js`), whose lines are read by CI, by a hook bounce or by the ship.
  - And the CHILDREN a command runs (`omega` under the tower, `npm` under the publish), which speak as themselves.

## The capture CLI

- `workkit note`, whose program is `note.js`, gets a thought out of a head and into a capture file with no session, no agent, and no network:

```sh
workkit note fix the tower poller
```

- The words after `note` join with spaces, so the call works unquoted.
- The bullet lands in the capture file of the repo the shell is standing in.
  - A walk UP from the current directory decides it, to the first ancestor that passes both tests:
    - it is a git repo root (a `.git` directory or file);
    - its `.workkit/settings.json` says the repo participates (`settingsOptedIn` in `hooks/mods/gate.js`), and its `.workkit` is not the machine folder.
- Standing outside one, there is no capture file to write to.
  - The note is filed as a `status:inbox` issue on the home repo instead.
  - Where there is no clone yet (or no way to reach GitHub), it hands the note back on stderr and exits 1; a create gh refused names gh's reason before the note.
  - A home repo lacking the `status:inbox` and `type:idea` labels takes the issue without them, in one warning ending on gh's reason.
  - It does so rather than buffering a thought no triage run reads.
- A missing capture file is created from `templates/capture.md`, so a hand-made file reads exactly like a seeded one.
- Existing content is only ever appended to.
- No words, or a note of blanks alone, prints `usage: workkit note <text...>` and one line of what it does on stderr, and exits 1.
- A note with bytes that are not UTF-8 keeps U+FFFD in its capture line and issue body; the issue's title drops them.
- Triage drains the capture files into issues.
  - The captures made outside a project are issues already, and triage's HQ pass drains those from any repo.
- It is reached through the one command, `workkit note`, which `workkit setup` links onto `~/.local/bin`.

## The CHANGELOG entry format

- An entry is one short paragraph pointing at the depth, never a second copy of the commit body.
- It is written during ordinary work as `- [#4](../../issues/4) - What changed.`
- The commit link and `Thanks [@who]!` are filled in at release time by `changelog-links.js`.
  - It matches entries to commits through the closing trailer they already carry (`Fixes #N`, or any keyword the commit gate reads).
- An entry written with its handle already in place keeps that one.
  - The backfill adds an attribution only where there is none.
- Where `commit.attribution` is false, a commit whose git author is a Claude identity gets no thanks; its commit link stays (`thanksResolver`, [`docs/project-state.md`](../docs/project-state.md) → "CHANGELOG entries").
- The rules and the reasoning live in [`docs/project-state.md`](../docs/project-state.md) → "CHANGELOG entries".
  - `changelog/lint.js` is where they are executable.
- The two guarding hooks run only where the plugin is installed.
  - So the format is also checked in CI, which every author passes through.
- The kit's reusable `ci.yml`, which every repo's caller calls, runs the check as its `changelog` job.
  - It places the kit at `$RUNNER_TEMP/workkit-kit` (the `workkit-kit` action), and runs its `changelog/lint.js` over the caller's `CHANGELOG.md`.
  - It runs in the mode its comment gives a push and a pull request, which the kit's `.github/scripts/ci-changelog.js` picks (the `templates/github-workflows/` entry, its `changelog` job).
  - So no repo carries a copy of the linter, and a change to it reaches every repo on its next run.
- The heal writes the whole caller from the template whenever the file differs (`changelog/job.js`).
- A repo with no `CHANGELOG.md` passes cleanly.

## Every heal runs

- Nothing in a repo records which heals it has had.
  - Every heal is idempotent, so `standards.js` runs all of them on each daily heal.
  - A heal with nothing to do writes nothing.
- A CHANGELOG entry's format is judged at the edit, at the commit, in the root `npm test`, in CI and at the ship, never by the heal.

## The hook layer self-check

- Every hook but the three `tool.call` guard chains fails open by design.
  - A chain that crashes refuses the call: `docs/hooks.md` § Failure.
  - So a module that cannot load, or a missing tool, takes a safety layer offline with nothing watching.
- Once a day, the heal asserts the layer beside it (`workflow/standards/hooks.js`).
- The hooks module is loaded the way Claude Code loads it: `node --input-type=module` imports `hooks/register.js` by its file URL.
  - That pulls in every module under `hooks/mods/`.
- A module that fails to load warns `hooks: the hooks module fails to load:`, and marks the run unfinished.
  - The warning carries node's first stderr line that opens with an error name and a colon (`SyntaxError:`, `Error [ERR_MODULE_NOT_FOUND]:`).
  - Else it carries node's first stderr line.
  - No `register.js` beside the engine, or no `node`, checks nothing there.
- The tools the module and the guards in the shims call must be on the PATH: `HOOK_TOOLS` in `standards/hooks.js` (`git`, `node`).
  - A missing one warns just as loudly, but never marks the run: `hooks: the hook layer needs <tools> on PATH; without node a checked commit and a guarded git verb stop on one line, and gh does not start`.
  - No repo can install it, and an unfinished run, retried every session, would nag forever.
- The summary line reads `hooks: the hooks module loads`.
- An engine installed with no hook layer beside it (no `hooks/hooks.json`) checks nothing and says nothing.
  - `WORKKIT_HOOKS_DIR` overrides the location.

## The two settings files

- Same filename, one mental model, two owners, over one set of defaults.
  - The kit's `defaults/settings.json` holds every key with its default value.
  - Every reader sees the defaults, then the global file, then the repo's, merged key by key.
  - Where: `docs/project-state.md` § The model; `loadSettings` in `hooks/mods/settings.js`, which the engine's Node reads through `lib/settings.js`.
- `enabled` is the one key read from the repo's file alone, default `false`.

| File | Owner | Holds |
|---|---|---|
| `<repo>/.workkit/settings.json` | the project (committed) | `{ "enabled": true }`: the repo's yes, the only one |
| `~/.workkit/settings.json` (`$WORKKIT_USER_DIR` overrides) | one developer, BY HAND | Seeded `{}`, holding no setting |
| `~/.workkit/.repos.json` | the engine | `{ "repos": { "<absolute repo root>": "enabled" \| "declined" } }`: the machine's roster and this developer's declines |
| `~/.workkit/.cache.json` | the engine, disposably | `{ "homeCache": { … } }`: the cached GitHub node ids, and nothing else since the upstream-news cursor moved onto the board. Safe to delete: every reader rebuilds what it does not find |

- **`<repo>/.workkit/settings.json`**, the project's file:
  - `"enabled": false` is the project's deliberate no.
  - A file with no `enabled` key is off and offered.
  - An optional `"proof": { "rootOnly": ["<folder>"] }` names the packages the root run alone proves (`docs/project-state.md` § The proof).
  - An optional `"findings": { "file": true }` overrides the global key of that name for this repo, `false` included.
  - An optional `"commit": { "attribution": false }` has `safety:commit-attribution` refuse a commit whose author or committer identity is Claude or whose message carries a Claude attribution line, and the release's thanks leave a Claude author out (`docs/hooks.md` § `safety:commit-attribution`).
    - It is read over the global key of that name, and absent from both it reads as the kit default, `true`.
  - An optional `"docs": { "bullets": true }` has `docs:board-guard` refuse a write that leaves a doc with more paragraph lines, or more lines over 400 bytes, than its copy in the git index (`docs/hooks.md` § `docs:board-guard`).
    - It is read over the global key of that name, and absent from both it reads as false.
  - An optional `"docs": { "paths": ["<path>"] }` names the docs that check judges, paths from the repo root.
    - Its entry forms and the kit default are `docs/hooks.md` § `docs:board-guard`.
    - It is read over the global key of that name, and absent from both it reads as the kit default.
  - An optional `"tests": { "budget": <minutes> }` is how long the root `npm test` may take before the commit gate says so (`docs/tests.md` § The budget).
    - It is read over the global key of that name.
  - An optional `"tests": { "check": <minutes> }` is the time between a supervised run's checks (`docs/tests.md` § The checks).
    - It is read over the global key of that name, and absent from both it reads as the kit default, 5.
  - An optional `"logs": { "dir": "<folder>" }` names the folder this repo's logs go to, a path from the repo root, so a repo can keep them in its own `logs/` (`logDirOf` in `hooks/mods/settings.js`).
    - It is read over the global key of that name, and absent from both, or empty, it reads as the kit default, `.workkit/logs`.
    - A folder under `.workkit/` other than `logs` joins the closed list of that folder's top (`docs/project-state.md` § The model).
    - Where a log is written, and the line a bad value stops the command with, are the `lib/run-paths.js` entry's.
  - An optional `"hooks": { "<event>": [{ "command": "<shell command>", "local": true }] }` declares the repo's own commands for the kit's events: each write command's `before<Name>` and `after<Name>`, the ship stages' and CI's `beforeInstall` and `afterInstall` (`EVENTS`, the event table in `docs/project-state.md` § The model).
    - It is read over the global key of that name, as every setting is; each event runs from the repo root through `runHooks` (the `lib/hooks.js` entry).
    - They run only where this file says `"enabled": true`.
    - An entry's optional `"local": true` marks one that needs a machine, which a cloud session and CI skip with its line.
    - The kit's `ci.yml` runs the `beforeInstall` hooks on the runner before the dependency install and the `afterInstall` hooks after it and before the tests (`.github/scripts/ci-hooks.js <event>`).
    - This repo's own:
      - `afterRelease` runs `node scripts/after-release.js` (`local`), which heals each other opted-in repo on this machine's roster (`rosterRoots`) through this checkout's `workflow/workkit.js`, reading `git status --porcelain` and each listed file's content before and after, so a rewrite of a file already dirty counts as a change.
        - One `after-release: <path>: <state>` line per repo: `current`, `healed, N file(s) changed, uncommitted: they ride its next ship`, `needs attention (heal exit N)` and the heal's last 5 lines (heal exits 1 for an unfinished step as well as a failure), or `could not read its git status: <why>`, the next repo still tried.
        - Then a closing line with the version, the `current`, `healed` and `needs attention` counts and what is left by hand; it exits 0 whatever each repo's state, and 1 with one line only when it runs outside a repo, the roster does not parse, or `WORKKIT_VERSION` is unset (it runs only as the afterRelease hook).
      - `afterShip` runs `node scripts/after-ship.js` (`local`), which reruns `workkit setup` or `workkit publish` when a versioned ship's diff touched their surface.
  - An optional `"ci": { "windows": true }` runs the kit's `ci.yml` suite on `windows-latest` beside `ubuntu-latest` (`.github/scripts/ci-os.js`).
    - It is read off this file alone, on the runner (`repoOwnSettings`, `lib/settings.js`); absent, `null` or `false` is `ubuntu-latest` alone, the kit default.
    - Any other value fails the `scope` job with one line naming it, so the required `checks / test` fails.
  - An optional `"batch": { "maxBatches": <n>, "maxSize": <n> }` caps this repo's batch plan: the most batches not complete it holds and the most issues one batch holds (`batchCaps` in `hooks/mods/settings.js`).
    - It is read over the global key of that name, and absent from both it reads as the kit defaults, 10 and 40.
    - `workkit batch add` refuses, before any GitHub read, an add past either; a value that is not a whole number above 0 refuses every add, naming the key (`docs/hooks.md` § `workflow:batch`).
  - An optional `"public": "<owner>/<repo>"` pairs this private repo with the public one its users file issues on (`docs/project-state.md` § Capture).
    - The heal makes the `status:` labels there and mirrors each linked issue's status.
    - The `gh` shim posts there as the bot, and `workkit public` runs the intake and the close.
    - workkit-agent[bot] must be installed on the public repo's owner too, or every public write is refused.
    - To install it: `workkit setup --bot` in a clone of the public repo, or the install page.
    - A value that is no slug is a heal warning, and the pairing stays off.
- **`~/.workkit/settings.json`**, the developer's file:
  - Every absent key reads the kit's default.
  - Any key set here holds for every repo that sets none.
  - Its `enabled` turns no repo on.
  - `{ "site": { "repo": "<owner>/<repo>", "publish": null, "url": null } }`: the site options.
    - They are the home repo the site publishes from, the all-or-nothing publish switch, and the custom domain.
    - An absent key reads as off and as no URL.
  - An optional `"identity": { "tokenUrl": "<url>" }` points the bot identity's client at another token service ([The bot identity](#the-bot-identity)).
    - Absent reads as the hosted one, `https://workkit.itwcreativeworks.com/token`.
  - An optional `"findings": { "file": true }` has an agent file each finding outside the issue in hand as a `status:inbox` issue rather than say it in chat.
    - Absent reads as false, and the repo file's key wins (`docs/project-state.md` § How big is one issue).
  - An optional `"commit": { "attribution": false }` refuses a Claude author or committer identity and a Claude attribution line in the commits of every repo that sets none, and keeps a Claude author out of their release thanks (`docs/hooks.md` § `safety:commit-attribution`).
    - Absent reads as true, and the repo file's key wins.
  - An optional `"docs": { "bullets": true }` turns the markdown shape check on for every repo that sets none (`docs/hooks.md` § `docs:board-guard`).
    - Absent reads as false, and the repo file's key wins.
  - An optional `"docs": { "paths": ["<path>"] }` is the doc set that check judges for every repo that sets none.
    - Absent reads as the kit default (`docs/hooks.md` § `docs:board-guard`), and the repo file's key wins.
  - An optional `"tests": { "budget": <minutes> }` is the root run's budget for every repo that sets none (`docs/tests.md` § The budget).
    - The repo file's key wins.
  - An optional `"tests": { "check": <minutes> }` is the time between a supervised run's checks for every repo that sets none (`docs/tests.md` § The checks).
    - Absent reads as the kit default, 5, and the repo file's key wins.
  - An optional `"site": { "sidebar": [ { "header": "<label>", "links": [ { "label", "href", "icon" } ] } ] }` adds the user's own link groups to the published dashboard's nav.
    - Each publish's build writes every group, as a header row and then its links, after the built-in groups of the clone's `sidebar.json`.
    - That file is rebuilt from the app's copy, so a group is never held twice.
    - Absent leaves the app's nav as it ships.
    - A value that is not such a list is the warning `sidebar: site.sidebar is not a list of groups; the built-in sidebar is published`, and the built-ins still build.
    - The central copy never reads it.
  - `publish` defaults to NULL, the unanswered state: `true`/`false` are answers.
    - An interactive `workkit setup` asks for one once there is a home repo to publish from.
  - `url` is asked for only in the same breath as a FRESH yes, and is a hand edit ever after.
- **`~/.workkit/.repos.json`**, the engine's roster:
  - The key is the root in GIT's spelling (`git rev-parse --show-toplevel`, so `C:/Users/x` on Windows).
  - It is never the shell's mount form (`/c/Users/x`): one repo, one key, whichever side wrote it.
  - `nativePath` in `lib/platform.js` is that spelling's one home, and every write and every lookup goes through it.

- The three are split by WHO WRITES THEM.
  - Anything a human types is in `settings.json`.
  - Anything the engine records is in a dot-named file beside it.
    - That is how a reader knows at a glance that editing it is pointless.
  - `settings.json` has one machine-written key (`site.repo`, which `workkit setup` records once).
    - Nothing else in it is ever written by a run.
- Never-asked and declined are personal, not project facts.
  - A teammate seeing `enabled: false` in a shared repo would read it as the project declining.
  - In fact it was one developer undecided.
  - Only a real yes belongs in the repo.
- **The roster**: every heal (and every `--enable`) records the repo it is standing in under `repos` in `.repos.json` as `"enabled"`.
  - It drops any listed path that has gone away, lost its committed file, or whose committed file no longer says `"enabled": true`.
    - A file that cannot be read as JSON is excepted.
  - The registration takes the same `~/.workkit/.state.lock` mutex a decline does.
    - So does every other writer of the machine's files, the home slug and the cached GitHub node ids among them.
    - Each takes it through `takeLock` (`lib/lock.js`) at `stateLockPath`.
    - So sessions opening at once in several repos all land on the roster.
  - A `"declined"` entry is a decision and is never pruned.
  - The list is an INDEX, not the answer: the committed per-repo file stays the SSOT of membership.
    - It is what the tower reads instead of walking a filesystem root.
    - So a repo this machine has never opened is simply not on its dashboard.
  - Registration is silent; `workkit doctor` reports the count.
- **The home repo**: `site.repo` names the private GitHub repo for big cross-repo work, a parent with a linked sub-issue holding the work in each repo (`HOME_PURPOSE` in `hooks/mods/reach-guard.js`).
  - An idea with no repo yet is the one other thing filed there. An agent's new issue there is asked first; the owner's own `workkit note` from his terminal is never judged.
  - Unset, triage says so and leaves global entries where they are.
  - Full doctrine: `docs/project-state.md` § The global layer.

## The home repo's lifecycle

- `~/.workkit` is a plain folder, and the ONE git repo in it is `~/.workkit/tower`.
  - It is the home repo's clone, and the tower dashboard as a real project.
- `workkit setup` is the only thing that makes it.
- `home.js`, through the steps it requires from `home/`, is where each step lives; the command starts each verb of it as a program (`homeRun` in `workkit/kit.js`):

1. **The login**: `gh api user`. Without one, setup prints `gh auth login` and moves on; nothing is guessed.
2. **The repo**: one confirm line, then `gh repo create <login>/workkit --private`.
   - Without a terminal setup asks nothing and creates nothing. It prints ``home: no home repo is configured; `workkit setup --home` creates the private <slug> and makes <clone> its clone``.
   - `workkit setup --home` skips the confirm, at a terminal or not.
   - A repo that already exists is the current one, never an error: a second machine finds the same home.
3. **The clone**: a plain `git clone` into `~/.workkit/tower`.
   - Nothing is ever converted or adopted: an absent path is cloned, and the right clone is a no-op.
   - ANYTHING else already there (a repo pointing elsewhere, a folder somebody made) stops the home steps with a warning naming what it found.
   - A repo GitHub just created is empty and clones with a warning git prints and this step swallows. That is the ordinary first-setup case.
4. **The seed**, only into an empty clone: this checkout's `tower/app` copied in whole, minus what a working checkout accretes.
   - What it leaves out: `node_modules` at any depth, the lockfile, `.omega`, `dist`, `.env`.
   - The project's own `README.md`/`AGENTS.md` travel with it, because the repo they land in is a real repo.
   - The clone is engine territory and carries nothing hand-written (no site options, no `.workkit/` of its own).
     - So the seed copies the two `@omega.js` npm pins as they are.
     - The one thing it adds on top of the copy is a `file:` spec, repointed at the ABSOLUTE path it resolved to from this checkout.
     - Only a maintainer tree in local mode carries such a spec.
   - When the kit is a git checkout the copy reads its COMMITTED tree (HEAD's `tower/app`, exported into a scratch folder).
     - So an uncommitted edit never reaches the clone.
     - A copy with no repo reads the folder itself.
     - The export is `git` alone (`ls-tree` and `cat-file --batch`, `exportOf` in `home/committed.js`): each file's bytes and its run bit kept, no line ending changed under `core.autocrlf`.
   - A clone another machine already seeded is left exactly as it is.
5. **The cloud brief's runner**: the workflow and the code it runs, copied in on EVERY setup rather than only into an empty clone.
   - `.github/workflows/workkit-brief.yml` comes from `templates/github-workflows/workkit-brief.yml`.
   - The rest lands under `brief/` with its checkout-relative subpaths intact.
     - Those are `brief/jobs/`, `brief/workflow/`, `brief/tower/api/lib/`, and `brief/tower/app/targets/web/src/assets/js/libs/tower/`.
     - The last is the shared sweep module `board.js` requires by relative path.
     - And `brief/hooks/`: the `hooks/mods/` files the runner requires (`markers.js`, `gate.js`, `settings.js`, `log.js`, `text.js`, `gh.js`, and the roster's origin reader `optin.js` with `owner-pass.js` and `slug.js`, which it loads), with the `hooks/package.json` that loads them as modules.
     - So every relative address inside those scripts resolves in the clone exactly as it does here.
   - The list is `workflow/home/runner-files.js`, a plain list of `[source, destination]` pairs.
     - It is the require closure of `morning.js` (its floor reader `workflow/lib/floor.js` first) and of the `brief-payload.js` it starts, and the files those read (`defaults/settings.json`, `workflow/labels.json`, `hooks/package.json`). It holds no `.sh` file; the workflow runs `node brief/jobs/morning.js`.
     - Among them: the morning's steps under `jobs/morning/`, `jobs/lib/`, `brief-dispatch.js`, the `hooks/mods/` files they require and the `workflow/lib/` pieces, `lib/bounded.js` among them (the jobs' children run under it, through `jobs/lib/machine.js`).
   - It is copied by CONTENT: a file already identical is not rewritten, so a second setup writes nothing.
     - A checkout that moved on is healed and pushed as its own `chore(home): refresh the cloud brief runner` commit.
   - Like the seed, it copies from the checkout's COMMITTED tree (HEAD, exported into a scratch folder) when a git repo tracks the kit.
     - So an uncommitted edit never reaches the clone.
     - A copy no repo tracks reads the folder itself.
   - The list is read from that same tree, the export's own `runner-files.js` (`runnerList` in `home/runner.js`).
     - So a list line edited on disk ahead of its commit can never disagree with the files it names.
   - A clone that already carries the project is first caught up with origin.
     - The catch-up is `pull --rebase --autostash`, the publish's own catch-up, `catchUp` in `home/install.js`.
     - So the runner refresh and the issue templates push onto the current tip.
     - A clone that cannot catch up is left unwritten: no runner refresh, no install, no heal. Discussions and Pages still run.
     - The next setup finishes the job.
   - The seed also SUBTRACTS: `brief/` is engine territory.
     - A file under it the list no longer names (what a rename left behind) is removed, and folders it empties with it.
     - The removal counts as a change, so it rides that same commit.
     - The removal waits while any listed file is missing from the committed kit.
     - So a committed list naming a file its commit lacks never strips a file the committed scripts still need.
   - **The daily morning writes it too**: `jobs/morning.js` runs this same step (`home.js seed-runner`) ahead of its dispatch.
     - So a `git pull` of this checkout reaches the cloud the next morning, rather than waiting for somebody to re-run setup.
     - It is a reconcile like the tower project's sync and the clone's heal.
     - Like them it creates and clones nothing, naming a skip where there is no clone.
   - `workkit doctor` is what still reports drift the last morning could not heal.
     - It compares the same list file by file against the same committed tree, and names `workkit setup` as the fix.
     - It never writes or pushes, and an unreadable clone or checkout is a named skip.
     - A listed file missing from the committed kit is named instead, with the line that the retired files wait until the kit is whole.
     - That is because the prune waits on it, and `workkit setup` cannot clear them.
   - The workflow lives here because the plugin repo is distributed to everyone who installs the kit.
     - A consumer cannot set secrets on a repo they do not own.
6. **The install**: `npm install` in the clone, so the daily publish has something to build with.
   - It runs on BOTH clone paths (unless the clone could not catch up, step 5).
     - A project that travelled from another machine arrives without its `node_modules`.
   - A tree that already carries `node_modules/.bin/omega` is a skip, so re-running costs nothing.
   - Absent tooling is an honest warning naming what did not install, never a failure.
7. **Discussions**: enabled through the GraphQL API (`lib/discussions.js`).
   - No `gh` is the skip `home: Discussions need gh; skipped`.
   - The four categories (Daily, Weekly, Monthly for the summaries, Brief for the digest) are CHECKED, never created.
     - GitHub has no `createDiscussionCategory` mutation.
   - At a terminal, setup names the missing ones and opens the page that makes them on Enter.
     - Then it polls every `WORKKIT_HOME_POLL_INTERVAL` ms (`HOME_POLL_INTERVAL`, 5000) until they are there, Enter checking now and `s` or a closed stdin skipping.
     - This is omega's walkthrough shape, `enterToOpen` and `poll` in `lib/flows.js`.
   - A piped run, or a skip, prints the pointer at the page.
     - The summaries and the brief publish in the repo's default category until it exists.
8. **Pages**: `POST repos/<slug>/pages` for branch `gh-pages`, path `/`.
   - The branch need not exist yet; the first publish makes it.
   - A refusal (a private repo on a plan without Pages) warns with the fix and setup carries on.
9. **The first commit**: `chore(home): seed the tower project`, pushed.
10. **The publish question**: setup built the whole publish path, so it asks the one thing left.
    - The question: publish the dashboard site to GitHub Pages? `[y/N]`, empty is no.
    - The answer is written to `site.publish` under the same state mutex every writer of that file takes.
    - It is asked ONCE: `true` and `false` are both answers and are never asked again.
      - Only the unanswered null (or no key at all) has a question left.
    - No home repo, no terminal, no settings file, a kit with no `home.js`, or a settings file that does not parse: a named skip.
      - It is a warn for the unparseable file, and an info line naming the hand edit without a terminal.
      - Either way it leaves the switch unanswered and the file untouched, so a later interactive setup asks.
11. **The domain, on the fresh yes only**, and only while `site.url` is null: custom domain for the site? Enter for none.
    - Empty leaves `site.url` null, which is the plain github.io address and no CNAME.
    - Anything typed is written to `site.url` under the same mutex, taken at its word.
      - `siteHost` in `home/options.js` is the one reader of the option, which the command reaches as `node home.js host`.
      - It takes a scheme and a trailing slash off, for the CNAME and for the token handover alike.
    - It rides the fresh yes because that is the one moment nothing is serving yet.
    - A machine that answered on an earlier run changes its domain by hand edit.
12. **The publish**: when the switch ends on, freshly answered or already true, setup runs the publish.
    - It is the same call a human's `workkit update` makes.
    - It comes after the domain question, so the first site already carries its CNAME.
    - Off, unanswered, or a question step that skipped adds no call at all.
      - `publish.js`'s own gate stays the single owner of that refusal.
    - A re-run simply republishes, like every other step here.

13. **The token handover**: a published copy is LOCKED until a token reaches its Settings page, and GitHub mints none through an API.
    - So setup hands over the one this machine already holds, instead of leaving a paste to do.
    - It waits for Pages to serve the commit the publish pushed.
      - It polls `pages/builds/latest` every 5000 ms (`PAGES_EVERY`) while the next read still falls within `WORKKIT_PAGES_TIMEOUT` ms (`kit.pagesTimeout`, default `PAGES_TIMEOUT`, 180000).
      - The wait running out is the skip `site: GitHub Pages has not served the publish after <n>ms, so the token was not handed over; open <url> and paste \`gh auth token\` on its Settings page`.
    - It reads `gh auth token`, and opens the site's Settings page with that token in the URL FRAGMENT.
    - The address is composed the way the publish composes its path prefix.
      - That is `site.url` when one is set, the `https://<owner>.github.io/<name>/` default otherwise.
    - The token is never an ARGUMENT, because `open` puts one in `ps`.
      - And `xdg-open` leaves one in a browser's argv for that process's life.
    - It travels in a `mktemp` page, chmod 600 before a byte is written.
      - The page is renamed `.html`, so the opener hands it to a browser.
      - It is removed at exit after three seconds of grace, since the browser reads it asynchronously.
      - Any leftover from an interrupted run is swept first.
    - A fragment is the one part of a URL a browser never sends to a server.
      - That is why it is the carrier and `?` never is.
      - The page stores the token where a typed one goes, and strips it from the address bar.
    - Every ending is a NAMED SKIP and setup carries on.
    - Most of them print the Settings URL WITHOUT the fragment, since that is where the same handover is done by hand:
      - no opener (`open` on macOS, `xdg-open` elsewhere);
      - no readable `gh-pages` head, the line ending on its reason (`readWhy`) before the URL, `no answer within <ms> ms` for a read cut off at `WORKKIT_GH_TIMEOUT` (`boundedGh`);
      - a Pages build that errored;
      - a wait that ran out;
      - a login with no token to give, `` `gh auth token` gave no token``, the line ending on its reason before the fix;
      - and three reads of the latest Pages build that came back with nothing, the line ending on the last read's reason.
      - Each reason is gh's own first stderr line for a call that failed, and `gh returned nothing` for one that succeeded with nothing.
        - This one carries the repo's own Pages settings page as well.
        - That condition is either Pages switched off or GitHub unreachable.
    - Two endings point somewhere else instead:
      - a `site.url` that cannot go in a URL at all names the settings file to fix;
      - a publish that did not finish names no URL.
        - A token handed to a publish that never landed is a token handed to a stale site.
    - Only `setup` does this, on the publish it just made: never `update --auto`, never `workkit publish` on its own.
    - A TERMINAL is not among the conditions: setup is a human's act or the SHIP's.
      - A versioned ship of the kit whose diff touched the setup surface runs `workkit setup` through the kit repo's own `afterShip` hook (`scripts/after-ship.js`), after CI's green answer and the release.
      - So the handover happens on a piped run exactly as it does at a terminal.
      - Every skip it prints is in the ship's log, `ship.log`, and rides the ship summary.
    - The ramification of handing a CLI login to a browser is stated where the token itself is documented: `tower/README.md`.

14. **The clone's own heal**: `heal` in `home/install.js`, the home repo brought to the same standard every participating repo is brought to, by the same code.
    - `standards.js --home` runs `ensureIssueForms` and `syncLabels` (`standards/`) against the clone and nothing else.
      - So the home repo has the labels every queue reads and the forms that apply them.
      - Without them, a capture filed from a phone lands unlabelled and invisible.
    - It is scoped to those two because the clone is engine territory: no `.workkit/`, no opt-in, no local files.
    - The heal starts the committed kit's `standards.js` with the running Node, from its own HEAD export of the same commit the runner reads, and starts no `bash`.
      - For a copy no repo tracks, it runs from the folder itself.
      - So the templates and labels it installs are HEAD's, and an uncommitted template edit never reaches the clone.
    - The mode REFUSES any directory that is not the clone, so it can never write into a repo that never said yes.
    - The forms are files, so they are committed and pushed as `chore(home): install the issue templates`.
      - That happens only when the forms themselves changed.
      - So the second run writes nothing, commits nothing and pushes nothing.
    - The labels are a remote write and leave the tree alone.
    - No clone, an export that failed, a missing heal, or a push that did not land is a named warning and exit 0.

- **The seed never downgrades**: steps 4 and 5 and the daily publish's sync all write content THIS checkout owns over the clone's.
  - So two machines seeding one clone race, and the winner was simply whichever ran last.
    - That is how a machine on an older kit put a month-old runner and a pre-rename app back on the home repo three mornings running.
  - So each of those writers stamps the kit version from `.claude-plugin/plugin.json` into the first line of `.workkit-version` at the clone's ROOT.
    - The lines after it are the app's top-level folders the sync last wrote, the list the next sync retires from.
    - The stamp goes in the same commit as the content it describes.
  - Each one reads that stamp before it writes.
    - A clone stamped NEWER than this checkout is left exactly as it is.
      - Nothing is written, nothing committed, and one line names both versions and `workkit update` as the fix.
    - An equal, older or absent stamp (every clone made before this) is seeded exactly as it always was.
  - The compare is `compareVersions` (`ship/semver.js`), numeric field by field, so 0.9.0 is OLDER than 0.48.1, and a prerelease sorts below its release.
    - A version neither side can read never refuses anything.
  - `workkit doctor` reports the same condition with the same fix.
  - The version is the committed manifest's: HEAD's `.claude-plugin/plugin.json`, read through `file` in `home/committed.js`.
    - For a copy no repo tracks, it is the disk's.
    - So an uncommitted version bump is never stamped, and the downgrade check agrees with the bytes the writers copy.
- Every step is idempotent and the whole sequence is safe to re-run.
  - A second setup finds the clone and reports rather than acting.
- Afterwards the heal owes the global layer nothing but the machine roster.
  - The clone itself is never healed by a SESSION, because nobody ever opens one in it.
  - That is why step 14 is the engine's own call, and why the daily publish makes it again.
- **Two shapes the API forced, both proved against the live schema**:
  - Discussion **categories are checked and fallen back on**, not created, because no mutation exists to create one; setup walks the owner to the page instead.
  - The Pages source path is `/` or `/docs` and nothing else (`"enum":["/","/docs"]`).
    - That is why the site is served from the ROOT of its own branch, rather than from a folder named for the rule.

## The cloud brief's secrets

- The morning brief runs on a GitHub Actions runner, from the workflow step 5 seeded onto the **home repo**.
  - So the two secrets it needs live there too, on the slug in `~/.workkit/settings.json`.
  - That is also the slug the daily job's dispatch gates on.
- Not on this checkout's own repo: the plugin is distributed to everyone who installs the kit.
  - A consumer cannot set secrets on a repo they do not own.
- Setting them by hand was the last manual step of a from-zero install, so `setup` wires them:

| Value | What setup does |
|---|---|
| `CLAUDE_CODE_OAUTH_TOKEN` | absent, or last set more than ~11 months ago (the token lives about a year) → a `[y/N]` offer to run `claude setup-token` |
| `WORKKIT_GITHUB_TOKEN` | absent → set zero-click from `gh auth token`, no prompt (maximum automation, and that login's broad reach is accepted). Present → left alone. It is the CROSS-REPO one, for the board sweep; the Discussion is posted with the workflow's built-in `GITHUB_TOKEN` and needs no secret. A name may contain `GITHUB_`: only a name that starts with it is refused |

- **`CLAUDE_CODE_OAUTH_TOKEN`**, the rest of its row:
  - A yes mints it and pipes it straight into `gh secret set`.
  - Without a terminal, or without a PTY tool (`expect` or `script`) for the mint to run under, Windows included, the two commands are printed instead.
    - The mint is a browser approval and cannot be automated.
  - Under a logged command the mint is a secret step: its screen is on the terminal device, or on the call's own streams between marks the logger keeps out of the log (the `lib/command-log.js` entry).
  - `workkit setup --token` forces that same mint at any age, for the token that went bad while it was young.
- **A token value moves through a pipe, through the mint's own capture file, and through the handover page of step 13, and nowhere else.**
  - The mint runs under a PTY: `claude setup-token` draws its ENTIRE screen on stdout.
    - That screen is the browser message AND the paste-the-authorization-code prompt that follows the approval.
    - So capturing that stdout left the human staring at a blank line, with no way to answer.
    - And in the CLI's raw keyboard mode, there was no way to quit.
  - Under the PTY runner the whole screen reaches the terminal.
  - The copy the token is read out of lands in a capture file in `TMPDIR` (the system temp folder when unset), made new and mode 600 before the mint writes a byte.
    - It is removed the moment it has been read, and on the process's exit, INT and TERM as well, so an interrupted mint leaves nothing behind.
  - From the extraction on, the value is held in one local on the way to `gh secret set`'s stdin.
    - It is never passed as an argument, echoed, or logged.
  - The pty is `runUnderPty` (`workkit/pty.js`): Node has no pty without a native dependency, so the system's `expect`, else `script`, gives one.
  - At a real terminal (the command's own stdin) with `expect` present, `workflow/workkit/mint-pty.exp` is the runner.
    - The CLI's raw mode discards the ^C byte itself, so the binding catches it one layer out.
    - Ctrl-C ends the mint like it ends any command, with 130, and every other keystroke still reaches the paste prompt.
  - Otherwise `script` runs it, with both syntaxes spoken, told apart at runtime by whether `--version` answers:
    - BSD/macOS `script -q -e <file> <cmd>`;
    - GNU/util-linux `script -q -e -c "<cmd>" <file>`.
    - `-e` is what returns the child's own status.
    - There Ctrl-C is forwarded to a CLI that ignores it, which is what the expect path exists to fix.
- Reading comes first and decides everything.
  - These are a NAMED SKIP, never a missing value: no `gh`, a kit with no `home.js` beside the engine, no home repo yet.
  - So is a `gh secret list` that did not come back as a JSON array: `secrets: <slug>'s secrets could not be read: <why>`, `<why>` the listing's reason (`readWhy`).
  - A `gh secret set` gh refuses is a warning, `secrets: <name> could not be written to <slug>: <why>; run ... by hand`, `<why>` gh's first stderr line (`ghSaid`).
  - A repo that could not be read must never send someone to mint a token that is already there.
    - It must never be written to either.
  - A secret's age is read in Node off the listing's `updatedAt` (`secretAgeDays`), and a timestamp that does not read is an age it cannot judge, never a stale one.
- The listing is bounded: `bounded` (`lib/bounded.js`) ends the whole tree of a read past its bound and answers 124.
  - The bound is `WORKKIT_GH_TIMEOUT` ms, default 10000 (`ghTimeout` in `lib/bounded.js`); a value outside `msOf`'s rule stops the command at its start with its line and 1.
  - The reason: the daily `update --auto` runs them at session start.
    - A captive portal answers the handshake and never the request.
  - A bound that fires reads as an unreadable listing.
- Writes are not bounded: every one of them is on a path a human is sitting in front of.
- `workkit doctor` reports one line per value: set and fresh, missing, or stale, each with the command that fixes it.
  - It counts both toward its attention total.
- The daily `workkit update --auto` never prompts and never mints: at most one warning line per value.

## The bot identity

- The agent's issue bookkeeping posts as `workkit-agent[bot]`.
  - It is one GitHub App, registered once under ITW-Creative-Works and installed per account.
  - It is required on every repo the agent keeps books on, so the record tells the owner's acts from the agent's.
- Commits and pushes stay the owner's.

- **The shim decides who a `gh` call is**: `identity/gh` sits at `~/.local/bin/gh`, ahead of the real `gh`.
  - The real `gh` is the next `gh` on PATH after it.
  - Before it decides, every call passes its gate, `identity/gate.js`.
    - The exceptions are `gh auth` and a call under `WORKKIT_IDENTITY_OFF=1`.
    - The owner's own terminal calls and a cloud session's are included.
    - The leak scan runs always.
    - The reach, work folder, label and filing gates run where `sessionJudges` holds for the cwd's git toplevel, and the reach gate also where it holds for the session's own project root, from any folder (the `identity/call.js` and `identity/gate.js` entries).
    - A bounce ends the call before any `gh` runs.
  - In a cloud session (`isCloud`: `CLAUDE_CODE_REMOTE=true`) it hands every `issue`, `label`, `auth`, `pr` and `release` call, and every `api graphql` call, to `identity/rest.js` (`cloudServed` in `identity/argv.js`).
    - The repo is resolved as below, and it fetches no token.
    - `rest.js` serves the kit's issues read over REST and runs any other graphql call through the real `gh`.
    - Every other verb runs the real `gh` with the resolved repo as `GH_REPO`, whatever host the proxy origin names.
    - The session's GitHub proxy serves REST alone and signs every request as the account, so those calls post as the owner.
    - What `rest.js` serves is [`docs/cloud.md`](../docs/cloud.md) § gh in a session.
  - Outside a Claude session (`CLAUDECODE` unset) it runs the real `gh` untouched.
  - Likewise, in a session or out, it runs the real `gh` untouched for `gh auth …` always: `git-credential` for pushes, `token` for the cloud secrets, `status`.
  - Likewise for `WORKKIT_IDENTITY_OFF=1`, and for any call that is not bookkeeping.
  - Bookkeeping is a `BOT_VERBS` verb (`issue`, `label`, `pr`) with a subcommand that writes.
    - A verb with no subcommand, or with a help flag left on after it (`asksHelp`: `-h`/`--help`, its last not `false`, `0` or `f`), runs as the owner.
    - A subcommand is read under its real name (`subOf`), so gh's aliases (`new`, `ls`, `co`) count as the subcommand they stand for.
    - So does a read, a call that posts nothing (`postsNothing` in `identity/argv.js`: `list`, `view`, `status`, `checks`, `diff`, and `issue develop --list`).
      - A read posts nothing, and the hooks and the heal depend on reads.
    - So do the subcommands each verb leaves to the owner, in `OWNER_SUBCOMMANDS`: `pr`'s `create`, `merge`, `checkout`, `revert` and `update-branch`, and `issue`'s `transfer`.
      - A transfer is the owner's because the App's token covers only the repo the call names, never the one the issue moves into.
    - `OWNER_SUBCOMMANDS` is the table of `identity/call.js`, its keys the `BOT_VERBS`; the read rule is `identity/argv.js`'s.
  - A bookkeeping call takes its repo from the first of these:
    - `-R`/`--repo`, its last when given twice, as gh reads it (`flagRepo`);
    - else `GH_REPO`;
    - else the first argument that is a github.com issue or pull request URL (a tail after the number allowed), whatever precedes it;
      - except inside a body or title flag's value (`--body`, `-b`, `--body-file`, `-F`, `--title`, `-t`), which is prose;
    - else the cwd's `origin`.
    - A flag or `GH_REPO` spelled as a URL or `github.com/owner/name` reads as `owner/name`.
  - On the roster (`~/.workkit/.repos.json`, enabled) it runs the real `gh` with `GH_TOKEN` set to that repo's App token, for that one process.
    - Or it exits with the client's code and message.
    - Off the roster it runs as the owner.
  - A bookkeeping call on a rostered repo never runs with the owner's token.
  - The token travels in the environment, never in argv, and is fetched only after the gate has judged the call.
  - The last step (the owner's `gh`, the bot's) runs as a child of the shim, and `rest.js` in the shim's own process, so the shim ends after it.
    - So in a Claude session a write that exits 0 leaves the gate's line in the gh journal of the cwd's repo (the `identity/call.js` entry).
    - `workflow:snapshot`, `workflow:public-mirror`, `docs:change-tracker` and `workflow:batch` read that line in place of the command ([`docs/hooks.md`](../docs/hooks.md)).
- **Two tokens, two places**: the user's sign-in token comes from GitHub's device flow with the App's Client ID (`workkit setup --login`, `identity/login.js`).
  - It stays on the user's machine at `~/.workkit/identity/login.json` (the folder 0700, the file 0600).
  - It says who is asking.
  - The App's installation token is the one a bookkeeping call runs with.
    - It is minted by the token service for one repo, and is good for an hour.
    - It is cached by `identity/token.js` in `~/.workkit/identity/<owner>--<repo>.json` (the same modes).
    - It is reused while it has more than five minutes left.
  - The client reads the sign-in before the cache.
    - So a cached token outliving a removed `login.json` (the only sign-out) is never handed on.
  - The owner's keyring login is every call the shim passes through.
  - The three are never mixed.
- **The token service**: the client asks `POST <tokenUrl>` with `Authorization: Bearer <sign-in token>` and `{ "repo": "owner/name" }`.
  - The URL is the `identity.tokenUrl` setting, set in `~/.workkit/settings.json`.
    - Else it is the kit's default in `defaults/settings.json`, `https://workkit.itwcreativeworks.com/token`.
  - Every other reader takes a machine file that is not a JSON object as adding nothing; the client refuses it (`settings`).
    - It refuses an `identity` value the merge set aside the same way.
    - So a custom URL in a broken file never sends the sign-in to the hosted service instead.
  - The service checks, in order:
    - a bearer (else 401), and a body naming one `owner/name` (else 400);
    - the App's installation on the repo, asked as the App with a JWT its private key signs;
      - this comes first because a user token from a GitHub App sees only the repos the App is on;
    - the sign-in's push access to the repo, asked as the user.
  - Then it mints the installation token, scoped to that one repo with Issues and Pull requests write.
    - It answers 200 `{ token, expires_at }`.
  - Its three refusals:
    - 401 `not signed in` (no bearer, or GitHub refused the sign-in), the fix naming `workkit setup --login`;
    - 412 `not installed`, the fix naming the owner and `https://github.com/apps/workkit-agent`;
    - 403 `no write access`.
  - Every refusal is JSON `{ error, fix }`.
  - Any other GitHub failure is 502 `github refused` with GitHub's message, and any other route is 404.
  - The service caches nothing.
  - It is a Cloudflare Worker hosted by the App's owner.
    - The App's private key lives there alone, as the Worker's secret.
- **The client's exit codes**: `node identity/token.js <owner/repo>` prints the token and exits 0.
  - Exit 3 is not signed in (no login file, or the service's 401), its message naming `workkit setup --login`.
  - Exit 4 is the App not installed on the repo (the service's 412).
    - Its message is the client's own fix in place of the service's: `install workkit-agent[bot] on <owner>: <page>`.
    - The owner is the canonical login, and the page is pre-selected on it (`identity/install-page.js`).
    - The id comes from the repo read, else from the public `GET /users/<owner>`, as for a private repo whose owner lacks the App.
    - On the next line comes `or run: workkit setup --bot`.
    - When neither read gives an id, the line is `install workkit-agent[bot] on <owner as sent>: owner id unreadable from GitHub, retry`.
      - It has no page and no hint line, since a page without the owner is never the answer.
  - Every ask is preceded by the owner read through `GET /repos/<owner>/<repo>`.
    - That read follows a rename, where `GET /users/<old login>` answers 404.
    - The ask is made once, under the canonical slug.
    - So a clone whose remote still spells the old owner gets its token.
    - A failed read sends the slug as sent, so GitHub being down never blocks an installed repo.
  - Exit 1 is anything else, with the service's message.
    - That is no write access, a service error, or a service that cannot be reached or does not answer within 15000 ms.
  - At a keyboard (stdin and stderr both terminals) a not-signed-in refusal is not the end.
    - The client runs the device flow once on stderr, so stdout stays the token's, and asks again.
    - The retry's answer or refusal is the result.
    - Away from a keyboard it exits 3.
  - The shim keeps no copy of these rules.
    - On any exit but 0 it relays the code and the message as they are, and the real `gh` never runs.

- **Setup and doctor**: every verdict comes from one `node identity/token.js --status` read per run, so the sign-in rules stay the client's.
  - `workkit setup`'s Identity section says `identity: signed in as @<login>`.
  - Not signed in at a keyboard, it asks `Sign in to GitHub now, so the agent's issue bookkeeping posts as workkit-agent[bot]? [Y/n]`.
    - On Enter or a yes it runs `identity/login.js --open <opener>`, and reads the status again.
      - The opener is the one `opener` (`lib/flows.js`) finds; with none, the printed page suffices.
    - A no, or no keyboard, warns `identity: not signed in; run workkit setup --login`.
  - `workkit setup --login` runs the same step forced.
    - It asks nothing and signs in even when signed in, with or without a terminal.
    - The device page is opened when an opener exists.
  - A cloud session signs nothing in, since the bot does not act there.
    - `workkit setup --cloud`'s Identity section, doctor's machine line and `update` each print `identity: not applicable in a cloud session; the session's GitHub proxy signs every call as the account`.
    - That line is `cloudNa(kit, 'signin')` (`workkit/setup.js`), a skip line `update --auto` drops, counted by nothing.
    - Doctor's This repo section has no identity line.
  - Both questions are `askYes` (`lib/flows.js`) with yes the default.
    - Enter, `y`, `Y`, `yes` or `YES` is a yes; a closed stdin or Ctrl-D a no.
  - Setup's This repo section, after the opt-in, runs the install step when signed in and the repo's opt-in state is `enabled`.
    - The state is the committed `.workkit/settings.json`, read as the opt-in offer reads it.
    - Else it prints no line.
    - Installed is the ok line.
    - Not installed takes the owner and the install page from that lookup's refusal line (`install workkit-agent[bot] on <owner>: <page>`).
      - It never takes them from the remote's spelling.
      - It takes them before any question, so the offer reads the owner once, and each of the poll's asks reads it again.
  - `identity/install-page.js` reads the canonical login and id from one `GET /repos/<owner>/<repo>` on GitHub's API.
    - The read is sent with the user's sign-in, and follows an owner rename.
    - When it gives nothing, the public `GET /users/<owner>` with no bearer supplies the id, the owner as sent.
    - It builds the page as `INSTALL_URL` from `identity/app.js` plus `/installations/new/permissions?suggested_target_id=<id>`.
    - The owner is suggested and the repo list is not.
      - The App installs once per owner, and one repo pre-selected would send the owner's other repos back to the page.
  - A refusal whose tail is not an `https://` page (the id unreadable) is warned as the client said it, and nothing opens or polls.
  - At a keyboard it asks `Install workkit-agent[bot] on <owner> now? [Y/n]`, and opens that page through `openUrl`.
    - Then it waits on the kit's poll: `poll`, the service asked again every 15 seconds through `token.js --probe`, which prints no page.
    - Enter checks now and `s` skips.
    - Installed is the ok line.
    - A no, no keyboard, a skip, or a closed stdin is `identity: workkit-agent[bot] is not installed on <repo>; install it on <owner> at <page>`.
    - It is the same page on every path.
  - `workkit setup --bot` runs that step alone and forced.
    - In any repo with a GitHub origin, opted in or not, it asks, opens the page and polls the same way.
    - With no keyboard it warns with the page.
    - Not signed in, it warns `identity: not signed in; run workkit setup --login first` and installs nothing.
    - Installed, it prints the ok line and asks nothing.
    - It exits 1 unless the App ends installed.
  - The App is installed once per account or org by an owner's click on GitHub, never by the kit.
    - Another org's repo gets the page from the refusal itself.
  - A kit with no client beside the engine (`identity/token.js`) gets a named skip.
  - `workkit doctor` says, under This machine, `identity: signed in as @<login>` or `identity: not signed in; run workkit setup --login`.
  - Under This repo, doctor asks the service through `token.js --installation`.
    - It asks when signed in and the cwd's origin is enabled on this machine's roster.
      - That roster is the repos the shim acts on, so a clone of someone else's project hears nothing.
    - The answer is `identity: workkit-agent[bot] installed on <repo>`.
    - Or it is `identity: workkit-agent[bot] is not installed on <repo>`, followed by the client's refusal.
      - The refusal is the pre-selected install page, then `or run: workkit setup --bot` as a warning line of its own.
    - The check is bounded at 45000 ms (`LOOKUP_TIMEOUT_MS` in `workkit/identity.js`, through `bounded`).
      - That is room for the client's two GitHub reads and its ask.
  - `workkit update` and `update --auto` print the machine line too, the ok line dropped under `--auto`.
    - So a machine set up before the identity shipped hears at session start that it must sign in.
  - Doctor also checks that the shim is the `gh` the PATH finds first.
    - A real `gh` ahead of it would post every call as the owner.
  - Doctor checks the `git` shim right after: `gitshim/git` present and executable in the kit, and, in a session (`CLAUDECODE=1`), the `git` the PATH finds first.
    - Any kit copy's `workflow/gitshim/git` there is ok. Another `git` first leaves `safety:tree-guard` off in that session, until a restart.
    - A missing or not executable shim is a warning in a session or out of one. Outside a session the PATH line is a skip. Doctor sees only the PATH it inherited, so it speaks for the shell that ran it.
  - A hand-made `~/.local/bin/gh` link (one not naming a workkit kit's `identity/gh`) is reported by setup, update and doctor.
    - It is left as it is, never repointed.
  - Each warning counts toward the attention total.

## Publishing the dashboard

- `publish.js`, started by `node`, pulls the clone, refreshes it from this checkout's `tower/app`, mints its brand assets, and builds it.
  - It pushes the OUTPUT to the home repo's `gh-pages` branch.
  - So nothing generated is ever committed as source, and the default branch stays the project.
- **One program builds every copy**: the install, the mint and the build are `publish/build.js`, and they are written nowhere else.
  - `publish.js` calls it on the home clone, and setup's first install calls it there too.
  - The CENTRAL copy is built by the same program in CI, where `.github/workflows/pages.yml` runs `node workflow/publish/build.js` on this repo's `tower/app`.
    - See `tower/README.md` § Where a published copy comes from.
  - The skips, the markers, the spinner and the messages around each call stay `publish.js`'s own.
- **Its tools are `git`, `gh`, `npm` and `node`**, with the `omega` the build runs: the publish needs no `jq`, `awk` or `tar`, and does its file work in Node.
- **The clone catches up before it is built**: the seed is a ONE-TIME write.
  - A clone that already carries the project is another machine's work, and is never re-seeded.
  - So without a sync, every tower improvement made after the home repo was created would stop at the checkout.
    - Pages would serve the app as it looked on seed day.
  - The sync is the catch-up, by CONTENT, the way the cloud brief's runner is seeded.
    - A file whose bytes already match is not written, so a second run changes nothing and there is nothing to commit.
  - The manifests are compared against what the seed's transform would leave.
    - That is the two npm pins as they are, and a `file:` spec repointed absolute. Only a maintainer tree in local mode carries such a spec.
    - They are not compared against the checkout's relative specs, which differ by construction.
  - It reads what the seed reads: the checkout's committed tree (HEAD) when the kit is a git checkout.
    - So an uncommitted edit on one machine never reaches the clone for a clean machine's publish to write back.
    - For a copy with no repo, it reads the folder itself.
  - One list of exclusions serves the seed and the sync.
    - It holds `node_modules`, a lockfile, `.omega`, `.cache`, `.temp`, `dist`, `.env`, the `.env.*` overlays, `logs`, `.claude`, and what `tower/app/.gitignore` names.
    - Plus `.git` and `.DS_Store`, which the copy owes itself.
  - One keep list beside it is that gitignore's `!` lines (`.env.example`, the template the tower README points at).
    - Both copy it back at the root.
  - A write that fails MID-walk is its own failure: the publish stops there, committing and building nothing.
    - Half a refresh is the broken site the mint's abort exists to prevent.
  - It may REMOVE only inside the top-level folders the app itself defines, where it is the only writer.
    - The clone's root is shared with the runner's `brief/`, the heal's `.github/ISSUE_TEMPLATE/` and the roster's `data/repos.json`.
    - So a root-level file the app retired is left alone, rather than risking another step's work.
  - A whole top-level folder the app dropped or renamed goes the same way.
    - The sync removes a clone folder its stamp's list names and the app no longer ships.
    - `TOWER_APP_EXCLUDE` still wins.
  - It sits above the source push, so the refreshed project rides to the default branch in the same commit.
  - It sits above the site switch too, since the clone is the cloud brief's home as well.
  - A checkout with no `tower/app` beside its engine is a named skip, and the clone is built exactly as it is.
    - So is one OLDER than the clone's `.workkit-version` stamp (§ The home repo's lifecycle: the seed never downgrades).
  - A sync that wrote a MANIFEST says so in its answer: `sync()` (`home/seed.js`) hands back `{ code, manifests }`, the code 0 changed, 2 current, 1 nothing to sync from and 3 part written.
    - The publish then runs `publish/build.js install` on the clone before it builds.
    - So a refreshed `package.json` is never built without its modules.
  - The flag only covers the run that wrote the manifest, so the trigger's memory is npm's own stamp.
    - A manifest newer than the clone's `node_modules/.package-lock.json` asks for the install again.
      - That is a switch-off run's leftover, or a failed install's.
    - A page-only refresh installs nothing.
    - An install that FAILS aborts the run, for the mint's reason.
- **Then the mint, then the build**: `omega manage --service=assets` runs at the BRAND ROOT.
  - That is the mirror image of the build, which resolves only inside the target.
  - It runs after a sync that changed something.
  - It runs on any clone that has never minted at all.
    - That is every freshly seeded one, since `.omega` is among the trees the seed leaves behind.
  - It runs whenever the last mint FAILED.
    - The failure is remembered in a marker under the clone's gitignored `.omega`.
    - The failing sync's changes were already committed, so tomorrow's "already current" run would otherwise publish straight over it.
  - The verb is load-bearing: a bare `omega --service=assets` prints the manager's help and exits 0 having minted nothing.
    - So `build.js` checks for `.omega/assets/logo` after every mint.
    - A call that leaves none is a failed mint, marker and all.
  - A mint that FAILS aborts the run before the build.
    - The sidebar and the og/twitter tags emit the minted paths unconditionally.
    - So building on top of a failed mint publishes a public site with a broken logo, and a stale site beats that.
- The build runs in the TARGET, not at the brand root.
  - `omega build` is a command of `@omega.js/web` and resolves only inside `targets/web`.
  - At the root the `omega` bin dispatches to `@omega.js/manager`, which has no build at all.
  - So the build is `npm --prefix ~/.workkit/tower/targets/web run build`, and it writes `targets/web/dist/`.
  - A build that exits 0 and leaves no `dist` fails in `build.js`, before anything is pushed.

- The push uses a temporary `git worktree`, so main's working tree is never checked out over.
  - It is a force-with-lease onto `gh-pages` alone.
  - The branch carries nothing but generated files, so a rewrite is what a rebuild IS.
  - The lease still refuses to overwrite a push this machine has not seen.
- The pull is `--rebase --autostash`.
  - A pull that cannot finish (a divergence, an offline machine, a refused auth) publishes nothing, and says the clone could not catch up.
  - The engine never forces main.
- The autostash's own failure is caught too.
  - A rebase that lands while the stash it took conflicts on the way back exits 0 over a tree full of conflict markers.
  - So the surviving stash entry is checked for, and the tree is put back exactly as the run found it.
  - Nothing is built, committed or pushed.
- A `~/.workkit/settings.json` that does not parse is refused the same way, rather than read as an absent one.
  - That check comes first, since the same file names the home repo.
- Whether the remote already carries `gh-pages` is probed with `ls-remote --exit-code`.
  - Its three answers are kept apart: a branch, a remote that says there is none, and a remote that could not be reached at all.
  - The last skips the publish with a warning.
    - It does not drop the local branch on the way to a push that could never land.
- **Nothing publishes until the owner says so**: `site.publish` is the whole decision, and it is DEFAULT OFF.
  - An absent key reads as off and only `true` publishes, so a machine that has not said yes builds nothing.
  - It is all or nothing, whoever asked for the run: `workkit publish` skips exactly as the daily job does.
  - When it is on, the engine builds and pushes and assumes Pages will serve it.
    - Whether the account's plan actually serves Pages on a private repo is the owner's problem, never the engine's.
    - There is no plan detection, no visibility check, no warning gate.
- **Off means there is no site, not just no update**: a run that finds the switch off while the home remote still carries `gh-pages` TAKES THE SITE DOWN.
  - The branch is deleted, and the stale local copy with it.
  - Pages is disabled through `gh api -X DELETE repos/<home>/pages`. A 404 there is "already off", not a failure.
  - Both removals are logged.
  - The branch is generated content and the next yes rebuilds it from scratch, so nothing is lost.
  - A machine that never published has nothing to remove and hears nothing at all.
  - An unreachable remote is never torn down on a guess.
- **The roster is not part of the site**: `data/repos.json` on the home repo's default branch feeds the CLOUD BRIEF as well as the published dashboard.
  - So it is composed and pushed ABOVE the publish switch and above every build check.
  - It runs inside the publish and needs git and the clone, and nothing that publishing needs.
  - Each machine writes only its own entry under `machines`, keyed by the first label of the machine's hostname, lowercased.
    - `repos` is the union of every entry, so two machines sharing one home repo never overwrite each other.
  - A machine with the switch off, or without the tooling to build, still leaves the brief a current list.
  - A compose that FAILS is not a machine with no repos on it.
    - An unreadable `.repos.json` raises instead of composing the empty list.
    - So the file already published stays exactly as it is, and the run warns and carries on.
    - A stale-but-good roster is the designed outcome, which is why it is a warn and not the exit code.
  - Whatever else the day changed in the clone rides in the same commit.
    - The commit is `chore(home): refresh the repo list`.
    - Or it is `chore(home): sync the tower project`, when the sync above is why there is a commit at all.
  - A push that does not land is warned about, and carries out as the exit code.
    - It never costs the site a publish it can still make.
- **Nothing is baked in but the home repo**: the published site reads GitHub live from the browser with the viewer's own token.
  - So no issue data is ever written into what Pages serves.
  - That matters, because Pages is PUBLIC even when the repo serving it is private.
  - The one file the publish adds beside the pages is `data/home.json`.
    - It holds the repo the site is served from, and the branch of it the roster is on.
    - The publish pushes whatever branch the clone is on, and a reader assuming `main` 404s on a home repo that is not.
    - A branch name says nothing more once the repo is known.
  - The ROSTER goes to that branch as `data/repos.json`.
    - It holds the `owner/name` slugs to sweep as `repos`.
      - That is the union of the per-machine lists under `machines`, each keyed by the first label of the machine's hostname, lowercased.
    - Plus `home`, the repo whose Discussions carry the published summaries.
    - It lives there because repo names are private when the repos are.
    - The page reads it at the branch the pointer names, and the cloud brief at the one GitHub reports as the repo's default.
    - Each reads it with a token it already holds.
  - It has no timestamp, so an unchanged roster is a byte-identical file and no commit at all.
  - A list that cannot be composed is a warning naming both readers of the list that is now stale, and the publish carries on.
  - `site.url` set writes the CNAME into the published branch.
- The build is LOCAL: the app consumes its two `@omega.js` packages from npm at an exact version.
  - The publish checks only for `~/.workkit/tower/node_modules/.bin/omega`, never an install's exit status.
- Every reason not to publish is a named skip with exit 0:
  - no home clone, no tooling, a clone that could not catch up, a conflicting autostash;
  - an unparseable settings file, an unreachable remote, no `tower/app` to sync from, nothing changed.
- Only a mint, a build or a copy that actually failed exits non-zero.
  - So does the roster push above, which fails the run without stopping it.
- `workkit publish` runs it on demand, and a human's `workkit update` runs it too.
- `jobs/morning.js` runs it after the morning brief, never before.
- It never runs in `update --auto`: a session start has no business spending minutes on an app build.

## Participation: the tri-state

| Repo state | The heal (`standards.js`) does |
|---|---|
| committed `enabled: true` | heal |
| committed `enabled: false` | nothing, silently |
| committed text that does not parse | a warning naming the file (`unreadable`), heal nothing |
| no committed file, or one with no `enabled` answer (empty, `{}`, a value that is not a boolean), no record | print one line offering to enable, and write **nothing** into the repo |
| no committed file, or one with no `enabled` answer, recorded `declined` | nothing, silently |
| the tower clone at `~/.workkit/tower` | nothing, it is engine territory: never offered, never healed, never on the roster, and `--enable` refuses it |

- Both answers are explicit commands, never something a hook decides:

```sh
workkit enable [repo]                                  # write the committed opt-in, then heal
workkit decline [repo]                                 # record it in the USER file; never offered again
workkit state [repo]                                   # enabled | disabled | declined | undecided | home | unreadable | nogit
node ~/.claude/workkit/standards.js --announce [repo]  # the offer line, for a hook to relay
node ~/.claude/workkit/standards.js --engine-link       # maintain the engine's address, nothing else
node ~/.claude/workkit/standards.js --command-link      # make ~/.local/bin/workkit, nothing else; no repo, no prompt
node ~/.claude/workkit/standards.js --in-cache          # yes or no: whether this kit is the plugin cache's copy; no repo
node ~/.claude/workkit/standards.js --git-hooks <repo>  # set git's hooks alone, in the caller's voice; no participation check
```

- `--decline` writes only the `repos` key: every other key in the user file, and its value, survives untouched.
- Both files are created lazily: nothing exists until there is a decision to record.

## How it is reached

- The hooks resolve this folder from their own location, so they work the moment the plugin is installed.
- Git's hooks path is the exception that goes through the address, `~/.claude/workkit/githooks` (`standards/githooks.js`).
  - So a plugin update that moves this folder leaves every repo's `core.hooksPath` good.
  - Each hook takes its kit root physically (`cd -P`) from there.
- Everything else (the spec, the skills, anything scripting the standard by hand) reaches it at `~/.claude/workkit`.
  - That is a symlink this script maintains itself.
- A real heal points the address at the folder it is running from.
  - It does so provided that folder lies in a git checkout whose top holds the kit's command, `workflow/workkit.js` (`isKitCheckout`, `KIT_FILE`), under any origin or none.
- A plugin install takes it too: a folder under `<claude home>/plugins/cache/` whose `.claude-plugin/plugin.json` names `workkit`.
  - The home is read by its physical path, so a symlinked `~/.claude` counts.
  - A clone outranks it: a cache engine leaves an address naming a workkit clone alone.
  - The 9am job reads it too. The launchd agent and the Windows task both run through the address, `~/.claude/workkit/morning-task.js`, so a plugin update that repoints it needs no reinstall of the schedule (`../jobs/README.md` § Install).
- It is one path for the whole machine, so it is written ATOMICALLY.
  - It is made under a temporary name and renamed onto the address, which is also how `~/.local/bin/workkit` is written.
  - Sessions opening at once in several repos all write it.
  - None of them can leave the machine with no address, or end on having lost that race.
- A probe writes nothing, and a copy that is not the machine's engine is left silently alone.
- The heal makes the link in Node (`link`, `lib/link.js`), which makes a link or fails, never a copy.
  - On Windows a refused link warns ``engine: could not link <address>; Windows refused the symlink (turn on Developer Mode or run as administrator), then re-run `workkit update` ``.
  - Elsewhere a failed link stays silent.
- A real file or directory already at the address is left as it is, with a warning to move it aside.
- A symlink there is renamed over, never removed first, since it may be another session's win of the same race.
  - Windows renames nothing onto a folder link, so there a repoint removes the old link and then renames, a moment with no address; a link already naming this engine stays.
- `--engine-link` is that step on its own, which is what `workkit setup|update` calls.
- The hook takes a `WORKKIT_ENGINE_DIR` override, and the address step a `WORKKIT_CLAUDE_HOME` one; the tests use both.
- Run it by hand against any repo:

```sh
node ~/.claude/workkit/standards.js [repo-root]
```

- Only the label step, the claim sweep, and the label report need `gh` and a reachable remote.
- The gitignore, working-file, and forms heals need neither, and always run.
- The gitignore heal checks its result with `git check-ignore`, rather than looking for its own text.
  - It is a skip when `.workkit/capture.md`, `.workkit/state/work/session.md` and `.workkit/agents/batch.json` are ignored and `.workkit/settings.json` and `.workkit/agents/worker.md` are not.
  - Some other pattern may still hide `.workkit/settings.json` or the add-ons (`.workkit/agents/worker.md` probes them).
    - The directory form `.workkit/` does exactly that, and no negation can undo it.
  - Then the run names that line for each, and reports the repo as needing attention instead of claiming success.

## Where this is going

- This folder is the seed of a future installable kit.
  - That is the workflow defined once, installed per agent and per developer, in repos beyond the owner's own.
- Tracking: issue #2.
- Keep it self-contained: nothing here may depend on `~/.claude`, on Claude Code, or on anything else in this repo.
- The spec it implements: [`../docs/project-state.md`](../docs/project-state.md).
