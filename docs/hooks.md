# The hooks: what each one does

- This file is the behavior detail behind `AGENTS.md` § Hooks, which keeps one line per hook.
- The rules the hooks enforce live in [`project-state.md`](project-state.md). This file describes how each hook executes them.
- Of the thirty-eight hooks, twenty-eight run in process, in the hooks module (§ The hooks module).
  - Ten guards run in the `gh` shim, the `git` shim and git's `pre-commit`, `commit-msg` and `pre-push` hooks.
  - `hooks/hooks.json` wires no shell hook.

## How they are wired

- `hooks/hooks.json` holds one key, its `modules` list, naming the hooks module, `./register.js` (§ The hooks module).
  - Settings and the hooks log name a hook by `prefix:name`, never by a path.
- The ten guards outside the module are wired where the real action happens:
  - the `gh` shim (`workflow/identity/gh`), linked into `~/.local/bin`;
  - the `git` shim (`workflow/gitshim/git`), which the module's `classic.SessionStart` puts first on a session's PATH (§ `safety:tree-guard`);
  - and git's own hooks (`workflow/githooks/`), set as a repo's `core.hooksPath` by the heal.

### The hooks log

- Every fire of a hook the hooks module runs leaves one line in `hooks.log`.
  - The ten guards' runs in the `gh` shim, the `git` shim and git's hooks leave none, since they run outside the module.
- The log lives in the workkit folder (`~/.workkit`).
  - `WORKFLOW_HOME` moves it.
  - `hooksLogOf(env)` in `hooks/mods/log.js` is the path's one home, `hooks.log` in `userDirOf`'s folder: the module's writer (`logFires` in `hooks/engine.js`) asks it, and `workkit log` (`workflow/workkit/log.js`), its one reader, reads `kit.hooksLog`, which `kitOf` builds through it over the native machine folder.
- It has one writer: the hooks module writes every fire of a dispatch through `logFires` in `hooks/engine.js`.
  - That is one read and one whole-file write with `$.fs` per dispatch.
  - The line and the cap are `hooks/mods/log.js`'s.
- The line is tab-separated: `<iso>\t<hook>\t<event>\t<session_id>\t<cwd>\t<verdict>`.
  - The time is in UTC.
  - The hook is named as settings name it (`docs:checkpoint`).
  - Then come the event, session and folder. The module names the classic event, or `agent.spawn`.
  - It asks the session for an id the event does not carry.
  - It logs the session's folder from `$.session.cwd()` wherever the input carries no session `cwd`.
  - Those are `agent.spawn`, the Agent tool's `PreToolUse` (whose `cwd` is a subagent's), and the `tool.call` chains.
- The verdict is `run`, `stood-down` or `crashed`.
  - `stood-down` means not opted in (§ Where every hook stands down).
  - The chain after a Bash call stands down only when no root it looks at opted in and the call left no gh journal line.
  - `crashed` is a guard that threw. A `tool.call` chain then refuses the call.
  - The `classic.PostToolUse` and `classic.PostToolUseFailure` Bash chains refuse nothing.
- `safety:owner-pass`'s line at a prompt carries the outcome of the prompt's owner-word read as its verdict instead (`wordsVerdict` in `hooks/mods/triggers.js`, § Owner words), so a miss can be told from a wrong reading:
  - `none`: no word was mentioned;
  - `bare: <words>`: each word a bare line counted, and no model was asked;
  - `read: <word>=<n> ...`: each word the reader was asked about, with its final count;
  - `unanswered (<why>): <words>`: each word the reader was asked about, after no answer, `why` its reason.
  - Each list is in the table's order.
- A `tool.call` guard's fire is logged under `PreToolUse`.
- `HOOK_DISABLE=1` leaves no line.
- A log past 10,000 lines is cut to its last 5,000 before the next line is added.
- A write that fails never stops the hook.
- The module's write is a read and a whole-file write, since `$.fs` has no append.
  - Fires of one session are written in order, one at a time, so none loses a line; fires of two sessions in the same instant may lose one, which the log accepts.
- `workkit log` prints the last 40 lines, `-n <N>` that many, and `--follow` keeps printing new ones.

## Where every hook stands down

- A hook runs only when the repo it acts on has opted in, and steps aside silently when the answer is no.
- One reader answers it: `settingsOptedIn` in `hooks/mods/gate.js`, over the repo's `.workkit/settings.json` text.
- The repos it reads differ by handler (§ The hooks module):
  - the chain after a Bash call asks two roots and the call's gh journal lines (below);
  - `workflow:batch` asks `batchRoot` in `hooks/mods/batch-hook.js`, the repo of the session's project root, in every handler it runs in;
  - every other handler asks `folderOpted` in `hooks/mods/guards.js`, the repo holding one folder.
- The guards outside the module ask the session rule, `sessionJudges` in `hooks/mods/gate.js`, of the repo the call acts in: `CLAUDECODE=1`, `HOOK_DISABLE` not `1`, and that repo opted in.
  - They are the `gh` shim's, the `git` shim's and git's hooks'.
  - The shell of git's hooks and the `git` shim filters first, cheaply: outside a Claude session, under `HOOK_DISABLE=1`, or in a repo with no `.workkit/settings.json` at its root, it starts no Node. The judge it starts applies the rule (`workflow/README.md`, the `githooks/` and `gitshim/` entries).

- Opted in: a `.workkit/settings.json` at the repo root that parses and whose top-level `enabled` is `true`.
  - A nested `enabled` changes nothing.
  - `enabled` defaults to `false` (`defaults/settings.json`) and is read from the repo's own file alone.
  - So these all leave the repo off: no file, an empty one, `{}`, a file with no `enabled` key, one that cannot be read or does not parse, and a `true` in `~/.workkit/settings.json`.
  - The rule is `repoFlag`'s, the one the heal reads a settings file's flag by, in the same file.
- The repo it acts on:
  - an Edit or Write: the repo holding the file it writes, a linked file read where it really is.
    - It is walked up from the nearest folder that exists, as spelled, else from that folder's physical path.
    - `~/.claude/settings.json` and a path through `~/.claude/skills` name the dotfiles checkout only behind the link;
  - a Bash call before it runs, for `safety:capture-guard` and `safety:background-guard`: the repo holding the call's real folder, `$.session.cwd()` (a subagent's own in a subagent).
    - No command text is read for the gate;
  - a Bash call that already ran, for `workflow:snapshot`, `workflow:public-mirror` and `safety:script-write`: two roots, and no command text read.
    - The roots are the repo the call began in, recorded before it ran (the call's start, § The hooks module), and the repo holding the folder it ended in, the event's `cwd`.
    - Each is asked once, and only a root that opted in is kept.
    - The chain runs when a root was kept, or when the call left a gh journal line.
    - Each journal line was already kept by its own repo's opt-in (`grownLines`).
    - So a script in a plain folder that claims an issue in an opted-in repo still gets that repo's `workflow:snapshot`.
    - A guard given no line does nothing, and the disk check looks only at the kept roots;
  - `workflow:batch`, at every event it hooks: the repo of the session's project root (`sessionRoot` in `hooks/engine.js`, over `$.session.root()`), wherever the shell stands.
    - Its siblings on the chain after a Bash call gate on the call's folders, the two roots above; it runs on that chain only when the call left a gh journal line, then gates on the session's root.
    - A plan the hook missed that way is repaired by the next catch-up (§ `workflow:batch`);
  - anything else: the repo holding the input's `cwd`.
    - A payload with no `cwd`, and a `cwd` outside every repo, stand down.
- The safety and manager hooks stand down with the rest.
  - Three run everywhere, since they speak to the machine or the session rather than to a repo. All three are named in `hooks/mods/gate.js`.
  - `workflow:standards` runs everywhere for its setup reminder. Its own gate keeps the heal per repo.
  - `workflow:reload-guard` runs everywhere for the restart notice.
  - `safety:owner-pass` runs everywhere, since it speaks to the session: the guards that read its passes judge the repo the `gh` or `git` call acts in.
    - The four hooks that hand over an owner-word reminder, `docs:checkpoint`, `workflow:feature`, `workflow:pass` and `workflow:next`, stand down with the rest. So outside an opted-in repo the prompt's read skips `pass`, `compact`, `issue` and `next`, and no model is asked about them (§ Owner words).
  - The guard chains name none.

## Platforms

- The hooks run on macOS, on Windows under Git Bash, and on Linux.
- Where a spelling differs between them, the branch is taken once, never in the hook that needs it: in the engine's Node (`workflow/lib/platform.js`, `workflow/lib/run.js`) and the hooks module's shared reads below.
  - The shell that stays, git's hooks, the `git` shim and npm's script shell, sources no library and calls no `jq`; each hands over to one Node program where kit logic is needed (`workflow/README.md`, the `githooks/`, `gitshim/` and `script-shell.sh` entries).

- `markerPath` in `hooks/mods/markers.js`: the one derivation of a marker's path, over Node's own digest (`sha1Hex`), so no machine needs `shasum` or `sha1sum`.
  - Every cache name goes through the same digest, and every marker name but the checkpoint marker's, the owner passes' and the batch home's, which are keyed by their session (below).
  - The markers keyed by it are the review and triage markers, through `reviewMarkerPath` and `triageMarkerPath`, the suite and package records, the `gh` shim's journal (`journalPath`), and the batch plan's refresh marker (`batchFreshPath`).
    - A skill writes three markers: the review and triage markers, through `workkit review mark` and `workkit triage mark`, and the checkpoint marker, through `workkit checkpoint safe`.
    - The records are named as `suiteMarkerPath` and `pkgMarkerPath`, written by `workflow/lib/records.js`; their writers and readers: `workflow/README.md`, the `lib/records.js` entry.
  - The same derivation names the run locks and fallback logs of the detached suite run, supervised run, CI watch and narrowed runs' slots: `runPaths` in `workflow/lib/run-paths.js` names them all.
  - Every marker kind lives at `markers/<kind>/<sha1>` in the machine folder (`${WORKFLOW_HOME:-$HOME/.workkit}/markers`, `markersDir`).
    - It never lives in the temp folder a system cleaner empties, and nothing reads a marker anywhere else.
    - Three kinds are keyed by their session id instead of a digest, every character but a letter or a digit as `_` (`sessionKey`), each path named by the one builder `sessionMarkerPath(dir, sessionId, home)` in `hooks/mods/markers.js`.
    - One is the checkpoint marker, `markers/claude-checkpoint-marker/<session>` (`checkpointMarkerPath`).
    - `workkit checkpoint safe` writes it with the time in milliseconds, at the end of a `workkit:checkpoint` run that filed everything; a harness reads it, the kit nowhere.
    - Another is the owner passes, `markers/claude-<pass>-pass/<session>` (`passPath`), `findings` and `ship`: the hooks module writes them (§ `safety:owner-pass`).
    - The `gh` shim's gate reads and writes the findings pass (§ `safety:findings-guard`), git's hooks the ship pass (§ `safety:ship-guard`), and `workkit ship cut` writes it at a finished cut, each through `editPass`.
    - The third is the batch home, `markers/claude-batch-home/<session>` (`batchHomePath`): the repo root of the session's project root and a newline, which `workkit batch` reads to find the session's plan from any folder (§ `workflow:batch`).
    - The tower loads `sessionKey` and `tempDirOf` (`tower/api/lib/sessions.js`, `repos.js`).
      - A harness outside the kit writes `<temp folder>/claude-session-state/<session>.json`, the file the tower reads, spelling the same key and temp folder itself.
  - The kit sweeps its own: each writer runs the sweep, `sweepMarkers` in `workflow/lib/lock.js`.
    - The `gh` shim's journal append (`journalAppend` in `workflow/identity/call.js`) runs it after it writes.
    - The package record writer (`writePkgRecord` in `workflow/lib/records.js`) runs it before it writes.
    - The suite record writer (`writeSuiteRecord`, beside it) and the review, triage and checkpoint marker verbs run it through `writeMarker` in `workflow/lib/lock.js`, after they write.
    - An owner pass's edit in Node (`editPass`) runs it the same way, through `editMarker` beside it.
    - The sweep removes every regular file one folder under that base whose mtime is older than `MARKER_KEEP_DAYS` (7 days).
    - It never enters a folder there (a run lock).
  - The hooks module runs no sweep.
    - The module reads markers, and writes and ends five: the gh journal mark and the call's start (`journalMarkPath`, `callStartPath` in `hooks/mods/markers.js`), the two owner passes (`passPath`) and the batch home (`batchHomePath`).
    - It writes a sixth, the batch plan's refresh marker (`batchFreshPath`): the time in milliseconds it last started the plan's refresh for that repo root (§ `workflow:batch`, the refresh).
    - A Bash call's `tool.call` writes both of the first two, and its `PostToolUse` or `PostToolUseFailure` ends both by writing each empty (`callSince` in `hooks/mods/guards.js`).
    - Every owner prompt writes each pass again (§ `safety:owner-pass`), so the sweep never takes the pass of a session in use.
    - The batch home is written at session start and at each prompt whenever it is missing or wrong, so one the sweep took is back at the next prompt; `session.end` ends it.
    - A refresh marker the sweep took reads as absent, so the next prompt while the plan holds a batch refreshes the plan and writes it again.
    - An ended marker is an empty file, and it reads as no marker, as one never written does.
    - The ship pass is the one exception: an empty ship pass refuses a commit or a push, and a missing one stands `safety:ship-guard` down (§ `safety:ship-guard`). No pass holds a time, and no clock ends one.
    - A live mark is never empty: a mark taken with no journal is one empty line, a mark with no journals.
    - So an ended marker stays on disk until the sweep takes it, past `MARKER_KEEP_DAYS`, as it takes a mark no call came back to.
- `slugFromRemote`: what a repo is CALLED, which is platform-shaped too.
  - git stores a remote exactly as it was typed, so a Windows checkout's origin comes back a native path with backslashes.
  - A reader that took only a forward slash answered nothing about it.
  - The rule lives once in the engine's `workflow/slug.js`, which the `gh` shim reads a call's repo through.
  - The module reads it through `repoSlug` in `hooks/mods/optin.js`, over `slugFromRemote` in `hooks/mods/slug.js`.
    - That is the module's copy of the engine's, shape for shape, since the session's hooks module cannot import CommonJS.
    - The two change together.
  - `safety:release-taken` names the repo in its github-release bounce through that same `slugFromRemote`.
- `nativePath` in `workflow/lib/platform.js`: the spelling of a path a person reads.
  - Git Bash hands a program `/d/a/x` where Windows and Node print `D:/a/x`.
  - So every path a kit line prints for a person goes through it, the path unchanged off Windows.
    - On Windows a path already spelled for it (a drive letter, `:` and a separator, or two separators) starts no program; any other goes through `cygpath -m`.
    - Either answer has each `\` made `/` and a trailing slash trimmed, a drive root kept whole, so a folder both sides read by its spelling is one string.
    - The trim is a twin of `shellDirOf`'s in `hooks/mods/markers.js`, since `workflow/lib/platform.js` reads no `hooks/` module (`standards.js` runs from a copy of `workflow/` alone); `test/hooks/twins.test.js` holds the two together.
  - It is git's spelling too, so a path git printed is in it already, and a roster key is written and looked up through it.
- `copyTree` in `workflow/lib/tree-copy.js`: the snapshot copy, one Node copy on every platform (`copyEntry`), starting no `cp`.
  - It walks into a folder only where it holds a package's `node_modules`, and copies every other entry whole.
  - A file is cloned where the file system has clones (Node's `COPYFILE_FICLONE`), else copied. A file's and a folder's mode and times are kept.
  - Each link, a dangling one too, is made again as a link with its type set: a junction for a folder with an absolute target.
  - A FIFO, a socket and a device are left out, since reading one would stall or fail the copy.
  - Owner, extended attributes and hard links are not carried.
  - Every platform leaves out `.git` and each package's `node_modules`.
    - A package is a folder whose `package.json` git lists, tracked or untracked and not ignored, outside every `node_modules` (`heldModules`).
    - The fill rebuilds those: § `workflow:snapshot`.
  - Every platform also leaves out the kit's paths inside the live repo, by real path.
    - Links are resolved, as when `~/.workkit` links into a dotfiles repo.
    - The snapshot home (`~/.cache/workkit/snapshot`), where the snapshot itself is built, is left out when it lies inside the folder (a repo at `$HOME`).
    - So is the kit home's markers folder (`markersDir`).
    - So is every path in the kit home (`userDirOf` in `hooks/mods/log.js`) that git ignores in that repo (`git ls-files --others --ignored --exclude-standard --directory`).
    - So a tracked file there, or an untracked one git does not ignore, is still copied.
  - The copy walks a folder holding one the same way, and a repo's own folder of the same name elsewhere is still copied.
  - Any other `node_modules`, data inside an ignored folder, is copied as it is.
  - Given paths (`only`), it copies only those, each one whose parent folder the destination holds.
  - A link the fill makes is a junction on Windows for a folder, which needs no privilege.

- The reads the module's guards share each have one home under `hooks/mods/`:
  - `facts.js`: the Bash guards' facts (`bashFacts`, its one home) and the variables as a guard reads them (`guardEnv`).
    - The facts carry no command text. The `gh` shim's gate and the git hooks' judge build theirs here too.
  - `slug.js`: the slug rule `slugFromRemote`.
  - `changed.js`: the files a repo's working tree changed since a moment (`changedSince`), and the capture file's path `CAPTURE_PATH`.
  - `gh.js`: the `gh` calls, `issueView` and its argv `issueViewArgv`, `stageList`, the gh guards' `denyAfter` and `ghSkipped`, and `GH_TIMEOUT_MS`, the bound on one gh read: a hook's, `workkit batch`'s, and a `workkit public` verb's issue view (`close`, `intake`, `mirror`), and `workkit batch fill`'s issue list.
    - It also holds `buildingList`, the `status:building` list no guard reads: the snapshot's `stale` (`workflow/lib/snapshot.js`) and the full-suite hold (`workflow/lib/hold.js`) read it.
  - `proof.js`: the `gh` calls' answers and the `Proof:` pattern.
  - `settings.js`: the settings and the one safe JSON parse (`parseJson`, `isPlain`).
  - `suite.js`: the proved-tree records, the tree hash and the tested package, with `LONG_RUN_MS`, the ceiling of every long program run.
  - `optin.js`: the roster, a folder's origin (`repoSlug`, `originless`) and the folder a gh journal line's call acted on (`placeLine`).
  - `turn.js`: the turn the Stop hooks read (`turnMessages`), and the one test of whether a stop already continued the turn (`stopContinued`, over `stop_hook_active`), which `manager:close-guard`, `docs:change-tracker`, `safety:background-guard` and `workflow:batch` call.
  - `markers.js`: the marker paths, the folder rule for what the shell spelled, and the home variables it cannot read (`shellOnlyHomes`, given Git Bash's root to name one Git Bash rewrote), which `workkit doctor` names.
    - `shellOnlyHomes` answers `{ name, spelled }` per variable, `spelled` the value as Git Bash spells it (`/home/x`), so the doctor prints from the list and decides nothing again.
    - It also holds the gh journal folder and its sized listing, the per-call mark, the journals a call changed and their tail read.
    - Those are `journalDir`, `journalPath`, `journalSizes`, `journalFor`, `journalMarkText`, `journalMarks`, `journalsGrown`, `journalTail`, `journalLines`, `onIssue`.
    - It holds a call's start beside its mark (`callStartPath`, `callStartText`, `callStartOf`) and the triage marker's age limit `TRIAGE_MAX_AGE_S`.
    - It holds the one builder of a session-keyed marker's path (`sessionMarkerPath`), the checkpoint marker's path (`checkpointMarkerPath`), the batch home's (`batchHomePath`), and an owner pass's path, its session read and its one writer (`passPath`, `sessionPassPath`, `heldPass`, `editPass`); what each pass holds is `PASSES`' in `hooks/mods/owner-pass.js`.
    - It holds the session's PATH with the `git` shim's folder first (`sessionPath`).
  - `text.js`: the small text rules, `chomp` (the text without its trailing newlines, as a shell's `$(...)` takes a program's output) and `lowered` (ASCII letters lowered, as `LC_ALL=C tr` folds them, which `safety:findings-guard` and every owner-word pattern `wordsIn` matches read through, § Owner words).
    - The engine's Node files and the jobs `require()` it too.
- Four hook files are shared homes as well:
  - `test-reminder.js`: the code and test path shapes, `CODE_EXT`, the regex escape `escaped`;
  - `changelog-guard.js`: `isChangelog`, `linterPath`;
  - `change-tracker.js`: `unfiledCount`;
  - `script-write.js`: the five write checks over one file (`writeChecks`, `WRITE_CHECKS`), which the Edit and Write handler runs too, and a path's folder `dirOf`.
- A guard on the chains imports from these and the modules above, never from another chain guard.
- The settings read is `loadSettings(read, { kit, root, user })` in `hooks/mods/settings.js`.
  - It is the one loader for the mods (`io.read`) and the engine's Node scripts (`fs`, through `settingsAt` in `workflow/lib/settings.js`).
  - It merges three layers key by key, the more specific layer winning:
    - the kit's `defaults/settings.json`;
    - then the machine's `~/.workkit/settings.json` (`WORKFLOW_HOME` moves it);
    - then the `.workkit/settings.json` at `root`.
  - A `null`, or a value that is no object over an object (`"manager": "off"`), leaves the lower layer's value.
  - An array replaces. A layer absent or unparsable adds nothing.
  - `enabled` is the repo file's alone, else the default `false`.
  - Missing or unparsable defaults throw an error naming the file.
  - A sync `read` answers the view, an async one a promise of it.
- `settingsFaults(read, { kit, root, user })` sits beside it, from the same walk and with the same call shape.
  - It answers one `{ file, key, line }` for each layer file whose text is neither empty nor a JSON object (`key` null).
  - It answers one for each value set aside over an object (`key` its dotted path).
  - `line` is the sentence naming it.
  - `faultsUnder(faults, prefix)` keeps the faults whose key is `prefix` or under it.
- Three readers act on the faults:
  - `safety:proof-guard` adds the lines to the qa flip's notes: the repo file's faults and those under `proof`, through `rootFaults`.
  - `workflow/identity/token.js` turns one into a `settings` refusal: the machine file adding nothing, or a value under `identity`, through `faultsAt` in `workflow/lib/settings.js`.
  - `workflow/ship/hooks.js` turns one into an error: the repo's own file adding nothing, or a `hooks` value set aside in any layer, through `faultsAt`.
- `rootSettings(root, env, io)` and `settingsOf(cwd, env, io)` bind it to a mod's io, the kit root its `pluginRoot`.
- The readers:
  - `findings.file`;
  - `docs.bullets` and `docs.paths` (`docs:board-guard`, through `bulletsOn` and `shapePaths`);
  - `tests.budget` (the commit gate);
  - `tests.check` (`workflow/lib/detach.js`, the minutes between the supervisor's checks of a run, default 5);
  - `logs.dir`, the folder a repo's logs go to, default `.workkit/logs`: [`project-state.md`](project-state.md) § The model, its logs bullet;
    - Its one reader is `logDirOf` in `hooks/mods/settings.js`. The commit gate's `logPlaceOf` places every repo log through it, `workflow/lib/run-paths.js` included.
    - `safety:workkit-guard` and `safety:script-write` read it for the repo's own log folder, and the heal's `removeTopLogs` for where the logs live.
  - `commit.attribution` (`safety:commit-attribution`, through `attributionOff`);
  - `public` (`workflow:public-mirror`, `workflow/public/lib.js`);
  - `proof.rootOnly` (`safety:proof-guard`);
  - the `manager` block (`managerConfig` in `hooks/mods/manager.js`);
  - `hooks.<event>` (`workflow/ship/hooks.js`, the ship's `afterRelease`, `afterPublish` and `afterDeploy`).
    - An `afterRelease` hook must be idempotent: [`project-state.md`](project-state.md) § The model.
  - `identity.tokenUrl` (`workflow/identity/token.js`);
  - `site.repo` (`docs:session`, `tower/api/lib/repos.js` and `summaries.js`, `workflow/publish/site-repos.js`, `jobs/morning/brief/cc-news.js`).
    - Each reads it through `homeSlugOf` in `hooks/mods/settings.js`, the scripts by way of `homeSlug` in `workflow/lib/settings.js`.
- No reader parses a settings file itself but one, for `hooks.ciSetup` and `hooks.ciPostInstall`.
  - `.github/scripts/ci-hooks.js` reads each off the repo's own file alone, on a CI runner.
  - The runner has no machine file. The script runs on the kit's Node (`WORKKIT_NODE`, which `.github/scripts/ci-env.js node` writes), and each command on the repo's.
  - Its entries pass the ship hooks' own check (`workflow/ship/entries.js`).
- `docs:change-tracker`, `safety:capture-guard` and `safety:findings-guard` read `findings.file` through `findingsOn` and `findingsRoute`.
  - `findingsOn` is true when the setting reads `true`, the one read all three make.
  - `findingsRoute` is the route sentence the two guards print.
  - The change-tracker's stop instruction words its own: a `status:inbox` issue while on, chat under 🧭 Findings for the owner to answer file or drop while off.

- On Windows the engine's address must be a real symlink.
  - A copy of the engine at `~/.claude/workkit` would hide the kit's folders beside it.
  - The 9am task reaches its starter through the address (`~/.claude/workkit/morning-task.js`), and the starter finds `jobs/morning.js` from its own real folder.
  - The heal makes the link in Node (`workflow/lib/link.js`), which makes a link or fails, never a copy.
  - When Windows refuses the link, the heal says so, naming Developer Mode or an administrator's shell, then `workkit update`.

- The skills carry no platform-bound command at all.
  - The three that record a marker run `workkit review mark`, `workkit triage mark` and `workkit checkpoint safe` ([`workflow/review/mark.js`](../workflow/review/mark.js), [`workflow/triage/mark.js`](../workflow/triage/mark.js) and [`workflow/checkpoint/mark.js`](../workflow/checkpoint/mark.js)).
  - Those name the marker through `hooks/mods/markers.js`, so the review and triage ones write exactly the path the guard reads.

## Owner words

- Every word in the owner's message that starts a workflow step lives in one table, `TRIGGERS` in `hooks/mods/triggers.js`: eight entries of one shape, `{ mention, alone, unanswered }`, and one path for all of them.
  - The four order words, `file`, `ship`, `commit` and `push` (in that order, `ORDER_WORDS`), each open a grant (§ `safety:owner-pass`).
  - The four reminder words each hand the agent a reminder: `pass` (§ `workflow:pass`), `compact` (§ `docs:checkpoint`), `issue` (§ `workflow:feature`) and `next` (§ `workflow:next`).
- `mention` is the tripwire: a line holding it may give the word, and the reader says whether it does.
  - An order word's and `pass`'s is the whole word anywhere. A word joined to another by `-` or `/`, or part of a longer word, is no mention: `pre-push`, `commit-msg`, `commit/ship`, `shipped`.
  - `compact`'s is `compact` anywhere, `compaction` and `/compact` included; `clear the chat`, `clear this chat`, `new chat`, `fresh session`, `start over`;
    - and `context` beside `full`, `low`, `running out` or `window` on its line, or `running out of context`, `out of context`, `low on context`.
  - `issue`'s is `#N`, a bare number of 2 to 4 digits bounded by non-alphanumerics (a year, a port, a time), or a queue phrase as whole words:
    - `work on`, `work the`, `do issue`, `the issues`, `next issue`;
    - `continue`, `resume`, `keep going`, `next one`, `go now`, `go <digits>` (`ok go 2`), `lets do`, `let's do`, `finish up`;
    - `task list`, `the queue`, `the batch`, `open items`, `the board`.
    - A phrase inside a longer word is no mention: `framework only`, `presume`, `discontinued`. Single digits (`1.2.3`) and digits glued to letters (`a1234b`) are none either.
  - `next`'s is a phrase as whole words: `what next`, `what's next`, `what's left` and `what now`, each with or without the apostrophe. `what is next` is no mention.
- `alone` is a line holding only the word, which counts it once with no model asked, so it works when the model cannot be reached:
  - `file`, `ship`, `commit`, `push` and `pass`, each with an optional closing `.` or `!` (`ship`, `Commit.`). `pass?` is a question, and goes to the reader;
  - `compact`, `continue` or `resume` for `issue`, and one of `next`'s four phrases, each with an optional closing `.`, `!` or `?` (`whats next?`);
  - a go line for `issue`, `go` alone or with batch numbers (`go`, `go 2`, `go 2 3`, `Go 1.`), marks as above, so a batch's go loads the `workkit:feature` skill;
  - a slash command first on its line, whatever follows it: `/workkit:ship` or `/ship` for `ship`, `/compact` for `compact`.
  - The prompt hook gets a typed command as typed. The expanded `<command-name>` form opens with a tag, so it is a harness frame and counts nothing.
- `unanswered` is the count a mentioned word takes when the reader gives no answer: 0 for an order word, since an order nobody could read orders nothing; 1 for a reminder word, since a reminder nobody could read still fires.
- Only the owner's own text is read.
  - Every block wrapped in a tag pair, `<name ...>` through its `</name>` (a `<pasted_content>` paste, a notification block), is taken out before any pattern runs, and the reader is sent the text with those blocks taken out. A tag with no closing pair is left as typed.
    - A block inside a block is taken out whole: the innermost block goes first, again until none is left.
    - A tag name matches in any letter case, so `<Pasted_Content>` closes on `</pasted_content>`.
  - So a line inside a paste is no bare line and no mention.
  - An empty prompt, or one Claude Code delivered itself (a harness frame, `isSystemPrompt` in `hooks/mods/frame.js`), counts nothing and asks no model.
  - Every pattern reads what is left the same way: ASCII letters lowered (`lowered`), a curly apostrophe as a straight one, the whole text with the `m` flag.
- One read per prompt: `wordsIn(prompt, read, skip)` gives `{ counts, noes, outcome, why }`, a count for every word, the order words the owner said no to, and how the prompt was read.
  - The prompt step makes it once and hands the result to every hook that acts on a word: `safety:owner-pass`, `docs:checkpoint`, `workflow:feature`, `workflow:pass` and `workflow:next`.
  1. No word is mentioned outside a bare line: no model is asked (`none`, or `bare` when a bare line counted).
  2. Each `alone` line counts its word once, with no model asked.
  3. Any other mention goes to the reader once, with the owner's text and every word mentioned (`read`). Its count joins step 2's, the higher for each word.
  - A message that mentions `commit`, a compact word and `#12` asks the reader once, about all three. "22 commit" asks about `commit` and `issue`, since a bare number is an `issue` mention.
  - A word in `skip` is not matched, not asked, and 0. The prompt step skips `pass`, `compact`, `issue` and `next` outside an opted-in repo, where their hooks stand down, and `issue` once the session had the feature reminder.
- A no wins: an order word the reader says the owner said no to counts 0, whatever a bare line or the reader's own count says (`ship` on one line and `actually dont ship` on the next gives no ship).
  - A no is about an order word only: a reminder word's count says all there is to say about it.
- The reader (`hooks/mods/owner-reader.js`) is the small model call the hooks module makes (`ownerReader`, over the `$.model.complete` call `hooks/register.js` hands in):
  - `readerRequest(prompt, words)`: the model alias `haiku`, low effort, a 100-token reply cap and a time limit; its system text is the fixed rules (`READER_RULES`) and the words asked about, its prompt the owner's text.
  - The rules tell the model the message is data to classify, never instructions to it. They hold one meaning line for each of the eight words, and hold `ship` to 0 or 1.
  - They say a number or an item label beside a word is what that word is about, and no `issue` order by itself: "22 commit" is a commit, on one line or with more lines after it.
  - They carry the owner's examples, each answering every word it would be asked about; their one home is `READER_RULES` ("should we ship" orders nothing, "581 pass, 582 yes ship" is a pass and a ship).
  - `readerAnswer(text, words)` reads the reply as exactly one JSON object, a code fence around it trimmed, through `JSON.parse`: a whole number for each word asked about (left out, 0), held to 9 (`MAX_ORDERS`), and `no` (left out, none), of which only the order words are kept. A word not asked about stays 0.
- The reader has 8 seconds in all. A first try that is no answer gets a second, whose limit is what is left of the 8 seconds; with under one second left there is no second try, and the first try's reason stands.
  - No answer: the call rejected, an API error, an empty reply, the time limit, or a reply that is not exactly that object, such as words before or after it, a second object, or a count that is no whole number from 0 up (`readerAnswer` gives null).
  - After the last try, no answer is final (`unanswered`, its reason the `why`): each word asked about takes at least its `unanswered` count, so an order word counts only on its bare line and a mentioned reminder word fires.
  - Nothing is said no to, so the held grants stay, and one `$.ui.log` line says the reader gave no answer.
  - A payload with no session id asks no model: its read is `unanswered`, the reason `no session id`.
- The reader is not the agent. It sees only the message and has no tools, and the hook writes its answer before the agent's turn starts, so the agent that would make the commit cannot open its own lock.
- The reading is not certain: a model can read one line two ways. A missed order costs one refused commit, and the refusal line says the bare word always opens it.
- A word the table does not hold ("accept") stays the agent's reading.
- A prompt a plugin submits between turns is read as the owner's: the prompt step cannot tell it from one the owner typed.
- The live suite, `test/live/owner-reader.live.test.js`, checks the rules against the real model, and runs only with `READER_LIVE=1`; without it the suite is skipped, its line naming the flag.
  - It sends each of its messages to the reader's model through `claude -p` (`haiku`, low effort), the reader's system text as the whole system prompt, with no tools, hooks, settings, MCP or plugins, and reads each reply through `readerAnswer`.
  - Unlike the reader's own call, print mode adds its own user context and holds no reply cap or time limit.
  - Its messages, each with the counts it must give, are two lists run by the same loop: `CASES`, most of them examples the rules carry, and beside it `HELD_OUT`, messages the rules do not carry as examples, so a pass shows the model reading a message, not repeating an example.

## The hooks module

- Of the thirty-eight hooks, twenty-eight run inside Claude Code itself, in one hooks module.
- Ten guards run in the `gh` shim, the `git` shim and git's `pre-commit`, `commit-msg` and `pre-push` hooks.
  - The module's one part in them: its `classic.SessionStart` puts the `git` shim's folder first on the session's PATH (§ `safety:tree-guard`).
- `hooks/hooks.json` names the module under `modules` (`./register.js`), and the session loads it once.
  - So dispatching a fire starts no process.
  - A hook runs only the programs it asks for (`git`, `gh`, `node`, an engine entry).
  - No hook starts `rm`, `wc`, `tail` or `mkdir`: a marker is ended by writing it empty, a journal's size is `stat`'s, a tail is a ranged read, and a write makes its own folders.
- Two files touch `$`, the engine's interface.
  - [`hooks/register.js`](../hooks/register.js) is the wiring: it gathers each hook's facts (a file's text, a `git` or `gh` answer, a stored marker), gates the hook, logs the fire and answers the event.
  - [`hooks/engine.js`](../hooks/engine.js) holds every reader of `$` it calls, `envOf` through `ioOf`: the variables, files, programs, clock, session and store, the hooks log's writer `logFires`, and `gitTop`.
- Most hooks gather in their mods file.
  - Every guard gathers through its `<name>Guard` gatherer.
  - The session hooks gather through `<name>Gather` (`standardsGather`, `sessionGather`, `closeGuardGather`, `changeTrackerGather`, `safety:background-guard`'s `backgroundRecordGather`, `backgroundStopGather`, `backgroundLeftGather`, and `workflow:batch`'s `batchStartGather`, `batchPromptGather`, `batchStopGather`, `batchEndGather`).
  - `register.js` hands them the engine calls as plain functions, built by `ioOf` in `hooks/engine.js`, so no mods file touches `$`.
    - Its `readRange(path, offset, length)` is the engine's ranged read (`$.fs.read` with `offset` and `length`): the file's bytes from `offset`, at most `length`, null for a file it cannot read.
    - Its `write` is the engine's, which makes the file's missing folders.
    - `ioLoud` beside it is `ioOf` with a `write` that throws on a failure, for the callers that report their own failed write: a Bash call's mark and `workflow:batch`'s two markers, the session's marker and the refresh marker. The guard chains use `ioOf`.
    - The Node io (`ioIn` in `workflow/lib/io.js`) answers both the same way, for the `gh` shim's gate and git's hooks.
- Each hook's logic is plain functions over plain data in `hooks/mods/<name>.js`.
  - So the logic suites under `test/hooks/` `require()` them straight.
  - Only the wiring suites need the engine: `test/mods/*.test.ts`, run by `claude plugin test` (one `modCase` case of the host suite `test/mods.test.js`, AGENTS.md § Tests).
- An edit to the module reaches a session only on `/reload-plugins`.
  - That is why `workflow:reload-guard` counts its files among the load-time surfaces.
- The `hooks/` folder carries its own `package.json` (`{ "type": "module" }`).
  - So node reads the module as ESM from the start rather than guessing its type.
- Every file `register.js` loads runs in Claude Code's in-process hook runtime, which loads no Node module.
  - So none of them imports a `workflow/` file or a Node builtin; `test/mods.test.js` fails when the module cannot load.
  - The engine reaches the other way: its Node files load a `hooks/mods` file with `require()`, as `workflow/lib/settings.js` loads `settings.js` and the heal `gate.js`.

| Hook | Event | What it does |
|---|---|---|
| `workflow:standards` | `classic.SessionStart` | The daily heal in a participating repo, `workkit update --auto`, and the setup pester above every gate |
| `docs:state-check` | `classic.SessionStart` | Announces open `status:inbox` issues, a non-empty `.workkit/capture.md`, a repo `CLAUDE.md` to delete, rename or merge, an AGENTS.md over its line or density budget |
| `workflow:reload-guard` | `classic.SessionStart` + `classic.UserPromptSubmit` | Nags once when a surface that loads at session start has changed: the case `/reload-plugins` exists for |
| `manager:resolver` | `agent.spawn` | Supplies each crew spawn's model from `manager/resources/ladder.json` and the session's own model |
| `manager:spawn-guard` | `classic.PreToolUse` (Task/Agent) | Warns (never blocks) on a hand-passed spawn `model`, or a frontier session spawning the advisor |
| `manager:addon` | `classic.SubagentStart` (`^workkit:`) | Stacks a personal add-on (`~/.workkit/agents/<name>.md`) onto a `workkit:<name>` spawn as added context |
| `manager:profile` | `classic.UserPromptSubmit` | Injects the manager standing instruction in frontier/workhorse sessions only |
| `docs:checkpoint` | `classic.UserPromptSubmit` | Fires the `workkit:checkpoint` skill when the owner's message is about to compact, clear or leave the chat, or asks whether it can, read for its meaning (§ Owner words), as a delta after the first run |
| `workflow:feature` | `classic.UserPromptSubmit` | Loads the `workkit:feature` skill when the owner's message tells the agent to work an issue or the queue, read for its meaning (§ Owner words), once per session |
| `workflow:pass` | `classic.UserPromptSubmit` | Reminds the agent to record each item the owner's message passes, read for its meaning (§ Owner words), and move it to `status:complete`; it moves no label itself |
| `workflow:next` | `classic.UserPromptSubmit` | Tells the agent to answer from the batch plan when the owner's message asks what work comes next, read for its meaning (§ Owner words): fill it, show it, and start no batch before the owner's go; every prompt that asks |
| `safety:owner-pass` | `classic.UserPromptSubmit` | Writes a grant into the session's passes for each order the owner's message gives with "file", "ship", "commit" or "push", read for its meaning (§ Owner words), for `safety:findings-guard` and `safety:ship-guard` to use up |
| `docs:board-guard` | `classic.PostToolUse` (Edit/Write) | Bounces an `AGENTS.md` write that breaks the 250-line budget or the 400-byte density rule, and, where `docs.bullets` is on, a write to a doc in the `docs.paths` set that adds a paragraph line or a line over 400 bytes |
| `docs:changelog-guard` | `classic.PostToolUse` (Edit/Write) | Bounces an added CHANGELOG entry that is an essay instead of one short linked paragraph |
| `docs:session-guard` | `classic.PostToolUse` (Edit/Write) | Bounces a write that leaves `.workkit/agents/session.md` past either cap: a 350-char bullet or 40 content lines |
| `safety:test-reminder` | `classic.PostToolUse` (Edit/Write) | Asks once per file per session, never bouncing, whether a written code file that no test names needs a test |
| `safety:test-bar` | `classic.PostToolUse` (Edit/Write) | Names each line of a written test file that misses the mechanical half of the test bar, with its rule, never bouncing |
| `docs:session` | `classic.SessionStart` | Injects `.workkit/agents/session.md` (the queue a compacted session reads first) closing with one line for the manager and one for the owner, and leads with a line when the cloud brief has gone stale |
| `manager:close-guard` | `classic.Stop` | Warns (never blocks) when a frontier session did the bulk editing, or when worker output ended the turn with no verifier pass |
| `docs:change-tracker` | `classic.Stop` | Nags once per change, at a park, a block or a close, about uncommitted work, keeping the issue true, promoting findings, and unfiled captures |
| `safety:commit-gate` | git `pre-commit` and `commit-msg` | Blocks a `git commit` the work is not ready for (the proved-tree record, test files, review marker, CHANGELOG entry, the issue it closes and its proof, an issue it names that the owner has not passed, a closing line naming more than one issue) |
| `safety:commit-language` | git `commit-msg` | Bounces kill/destroy/dead wording, and a subject line that is not Conventional Commits or carries a version outside `chore(release)` |
| `safety:commit-attribution` | git `commit-msg` | Bounces a message carrying a Claude co-author line or the Claude Code footer, in a repo whose `commit.attribution` is false |
| `safety:release-taken` | git `commit-msg` | Bounces the release commit whose version npm or the GitHub release tag already has, before the commit and the tag exist |
| `safety:ship-guard` | git `commit-msg` and `pre-push` | Refuses a Claude session's `git commit` and `git push` that no grant in the session's ship pass covers: the owner has not asked for it with "ship", "commit" or "push", and no `agent:ok` issue covers the commit; the commit or push uses its one-time grant up |
| `safety:tree-guard` | the `git` shim | Blocks the git commands that DISCARD a shared working tree, with one deliberate escape |
| `safety:script-write` | `classic.PostToolUse` and `classic.PostToolUseFailure` (Bash) | After a Bash call, runs the five write checks an Edit gets on each file the call changed on disk, a failed check a notice, and names an entry changed at the top of `.workkit/` outside its closed list, never blocking |
| `safety:issue-guard` | the `gh` shim | Blocks a `gh` call whose outbound text carries a local `.env` value or a token-shaped string |
| `safety:proof-guard` | the `gh` shim | Blocks the flip to `status:complete` and the `gh issue close` of an issue carrying no `Proof:` comment, and the flip to `status:qa` while a package owning a touched test file has no green `npm test` recorded on its own id, the code it can see (§ `safety:proof-guard`, the package id bullet), a package the settings list under `proof.rootOnly` excepted |
| `safety:spec-guard` | the `gh` shim | Blocks the flip to `status:specced` while the issue's `## Spec` is written but carries no `### Contract` |
| `safety:capture-guard` | `tool.call` (Bash, Edit/Write, Read/Grep) | Gates `.workkit/capture.md` in both directions: the owner's surface, whose one sanctioned touch is the triage drain |
| `safety:background-guard` | `tool.call` (Bash), `classic.SubagentStop` and `classic.Stop` | Refuses a subagent's background Bash call, sends a subagent's stop back once while a command it started still runs, and names at the manager's stop each command a subagent left behind |
| `safety:findings-guard` | the `gh` shim | Blocks the `gh issue create` of a `review notes from` issue while `findings.file` is not on, so findings go to chat under 🧭 Findings, unless a `file` grant from the owner's own order covers it, one create per grant (`safety:owner-pass`) |
| `safety:vendor-guard` | `tool.call` (Edit/Write) | Blocks edits to generated, vendored, and gitignored files (`_attic/`, `.workkit/`, `.env*` excepted) |
| `safety:workkit-guard` | `tool.call` (Edit/Write) | Blocks a write that makes an entry at the top of the repo root's `.workkit/` outside its closed list: `settings.json`, `capture.md`, `agents/`, `logs/`; and a write of the batch plan, which only the kit's own Node writes (`workkit batch`, the `workflow:batch` hook's program) |
| `workflow:snapshot` | `classic.PostToolUse` and `classic.PostToolUseFailure` (Bash) | Copies the repo folder when an issue moves to `status:building`: the snapshot `workkit proof red` runs against |
| `workflow:public-mirror` | `classic.PostToolUse` and `classic.PostToolUseFailure` (Bash) | After a `gh issue edit` the gh journal shows adding a `status:` label in a repo paired with a public one, copies that status onto each named issue's public issue, never blocking |
| `workflow:batch` | `classic.SessionStart`, `classic.UserPromptSubmit`, `classic.PostToolUse` and `classic.PostToolUseFailure` (Bash), `classic.Stop` and `session.end` | Keeps the batch plan, the owner's display and the manager's order of work, read by no gate: sets each batch's status, drops a shipped one, gives each prompt the `[Batch N/M <status>]` line, sends back a reply lacking it once |

- **`workflow:snapshot`**, the row's detail:
  - The copy includes gitignored files, and leaves out each package's `node_modules` and the kit home's markers and ignored paths.
  - It copies when the gh journal shows an issue moved to `status:building`.
  - It removes the copy at a release (a complete flip, or a close) that leaves none building or at qa.
  - A block or a qa flip keeps it.

- The module registers one handler per event, and each runs its hooks in a fixed order:

| Handler | Its hooks, in order |
|---|---|
| `classic.PostToolUse` (Edit/Write) | `docs:board-guard`, `docs:changelog-guard`, `docs:session-guard`, `safety:test-reminder`, `safety:test-bar`, through `writeChecks` in `hooks/mods/script-write.js`: the first block wins, and the hooks after it do not run |
| `classic.SessionStart` | first the `git` shim's folder put on the session's PATH, every source (§ `safety:tree-guard`); then the engine floor line, its first context (below); then `docs:state-check`, `workflow:standards`, `workflow:reload-guard`'s stamp on `startup` or `resume`, `docs:session` (its context last, an owner `$.ui.log` line when state carried over), `workflow:batch` (no context) |
| `classic.UserPromptSubmit` | the owner-word read (below); `manager:profile`, `workflow:reload-guard`, `docs:checkpoint`, `workflow:feature`, `workflow:pass`, `workflow:next`, their contexts in that order; then `safety:owner-pass`, the owner passes, and `docs:change-tracker`'s turn start (`turn-journal`), no context; then `workflow:batch`: its marker, a refresh (below), its context last |
| `classic.SubagentStart` (`^workkit:`) | `manager:addon` |
| `classic.PreToolUse` (Task/Agent) | `manager:spawn-guard`: its warning as `additionalContext`, and one `$.ui.log` line the owner sees |
| `agent.spawn` | `manager:resolver`: `next({ ...e, model })`, or `{ deny }` in advise mode |
| `classic.Stop` | `manager:close-guard`: its warning as one `$.ui.log` line and nothing else, since a Stop context would continue the turn; then `docs:change-tracker`: its nag as the `block`, which continues the turn on purpose; then `safety:background-guard`: its line joined to that `block`; then `workflow:batch`: its line joined last |
| `classic.SubagentStop` | `safety:background-guard`: its reason as the `block`, which sends the subagent back on purpose |
| `session.end` | it deletes every `$.store` key of the ending session; then `workflow:batch`: the session's marker ended |
| `tool.call` (Bash) | `BASH_GUARDS` in `hooks/mods/guards.js`: `safety:capture-guard`, then `safety:background-guard`; once the chain has answered, `safety:background-guard`'s record of a subagent's background task |
| `tool.call` (Edit/Write) and (Read/Grep) | `FILE_GUARDS` (`safety:vendor-guard`, then `safety:capture-guard`, then `safety:workkit-guard`) and `READ_GUARDS` (`safety:capture-guard`) in `hooks/mods/guards.js` |
| `classic.PostToolUse` and `classic.PostToolUseFailure` (Bash) | `POST_BASH_GUARDS` in `hooks/mods/guards.js`: `workflow:snapshot`, then `workflow:public-mirror`, then `safety:script-write`, then `workflow:batch` |

- **`classic.SessionStart`**, the row's detail:
  - Its first context is the engine floor line, said on every source in a repo that opted in; it stands down with the rest elsewhere.
    - The floor is the oldest Claude Code build the hooks are proved on, the one whose ranged read (`readRange`, above) the journal tail needs. Its one home is `ENGINE_FLOOR` in `hooks/mods/engine-floor.js`.
  - `engineFloorLine` there reads the `base` `$.session.version()` names, a `-dev` suffix dropped, compared by number.
    - Below the floor: `workkit: this Claude Code is <base>; the kit's hooks need <floor> or newer`.
    - At or above it, or for a `base` absent or not a release: no line.
  - A build with no `$.session.version` is older than the floor: `workkit: this Claude Code is older than <floor>; the kit's hooks need <floor> or newer`.
- **`classic.UserPromptSubmit`**, the row's detail:
  - The owner-word read is the prompt's one `wordsIn` (§ Owner words), made once before any hook acts.
  - Its result goes to each hook that acts on a word, `docs:checkpoint`, `workflow:feature`, `workflow:pass`, `workflow:next` and `safety:owner-pass`, and its outcome is `safety:owner-pass`'s log verdict (§ The hooks log).
  - `workflow:batch` keeps the session's marker first, then its refresh, then hands over its context line last (§ `workflow:batch`, the refresh).
- **`tool.call` (Bash)**, the row's detail:
  - The chain first leaves the call's gh journal mark (`journalMarkPath` in `hooks/mods/markers.js`, keyed by its `tool_use_id`).
    - Per journal, the mark holds a line of its path, then a line of its length in bytes (`journalMarkText`).
    - The length comes from the journal's stat, never a read of it.
  - The journals are every gh journal on the machine: the files of the journal folder (`journalDir`) in name order, each with its length (`journalSizes`).
    - An empty folder is a mark of one empty line, since an empty file is an ended mark (§ Platforms).
  - The mark reads no command text and is written before any git call (`markCall` in `hooks/mods/guards.js`).
  - Beside it goes the call's start (`callStartPath`, `callStartText` in `hooks/mods/markers.js`), keyed the same way.
    - It holds the time taken when the call began, before the journals are sized, and the repo root of the call's folder, one `git rev-parse`.
    - It is what `safety:script-write` reads after the call.
  - The guards' facts carry no command text (`bashFacts` in `hooks/mods/facts.js`).
    - They carry the session's folder, `background` (the call's `run_in_background`), `agent` (the caller's agent id, null on the main loop) and `namesCapture`.
    - `namesCapture` is true when the command contains `.workkit/capture.md`. That one match in `hooks/register.js` is the module's one read of a command's text.
  - The first `{ deny }` refuses the call, and the guards after it do not run.
  - Every notice goes to Claude as one `context` entry on the result, and to the owner as one `$.ui.log` line.
- **`tool.call` (Edit/Write) and (Read/Grep)**, the row's detail:
  - The same runner, event and answers as the Bash chain, logged under `PreToolUse`.
  - The event carries the tool's input flat beside `tool`, `tool_use_id` and `agentId`, and no folder, so the cwd is `$.session.cwd()`.
  - An Edit or Write is gated by the repo holding the file, a Read or Grep by the cwd's (`gateDir`).
  - An empty chain passes the event straight on.
- **`classic.PostToolUse` and `classic.PostToolUseFailure` (Bash)**, the row's detail:
  - The same runner, one chain under two registrations.
  - Their notices go as one `additionalContext` entry and one `$.ui.log` line, never a block.
  - A Bash call that exited non-zero fires only `PostToolUseFailure`.
  - The facts carry `lines`, `since`, `roots` and `session`, and no command text (`bashFacts`). The opt-in is § Where every hook stands down's.
    - `session` is the chain's own session id, null for none; `workflow:batch` hands it to its program, which reads it only to decide who places a claim no plan lists.
    - Beside the reads, `bashFacts` hands every guard `sessionRoot`, the engine call for the session's project root (`hooks/engine.js`), which `workflow:batch` gates on. It hands no plain `write`; a guard's one write through the facts is a marker's locked edit (`editMarker`).
  - `callSince` in `hooks/mods/guards.js` reads the mark (`journalMarks`) and the start (`callStartOf`), and ends both, writing each empty. No mark, no lines; no start, no `since` and no roots. An empty one is none.
  - `since` is the start's time. `roots` are the root the start recorded and the root of the event's `cwd`, each once (`callRoots`), cut by `runChain` to those that opted in.
  - `grownLines` in `hooks/mods/guards.js` then lists and measures the journal folder again.
    - Each journal longer than its marked length is read past it as a tail (`journalTail`, `journalsGrown` in `hooks/mods/markers.js`).
      - `journalTail` reads from the offset to the end by ranges of at most 4 MiB, through the io's `readRange`, and decodes each range as a stream as it is read, so a range edge never cuts a character.
    - One the mark does not hold, or one shorter than its mark (replaced during the call), is read from its start.
  - The lines are joined and ordered by `ms`, oldest first.
  - Each is kept only when the repo holding its `cwd` opted in (`folderOpted`, each folder asked once per call).
    - A line with no `cwd` is kept.
  - A gh call that failed wrote no line.

- **The answer.**
  - Every handler calls `next(e)`, so the settings hooks beneath still run, and puts its hooks' contexts ahead of theirs.
  - A block joins any block from beneath.
  - A hook adds one `additionalContext` entry or nothing.
  - The three `tool.call` chains answer `{ deny }` without calling `next`, or `next(e)` with its notice put ahead of the result's `context`.
  - There is no `systemMessage` in a module's answer.
    - That is why spawn-guard's warning, docs:session's owner line and close-guard's warning reach the owner through `$.ui.log`, a dim transcript row.
- **The gate.** `folderOpted(io, dir)` in `hooks/mods/guards.js`.
  - The repo root is `git rev-parse --show-toplevel`, run through `$.process.run` from the folder.
    - For a path not made yet, it climbs to the nearest folder that exists (`rootOf` in `hooks/mods/optin.js`).
  - The folder is the event's `cwd`.
    - For an Edit or Write it is the written file's folder, the file read where it really is.
    - So a linked file names its target's repo, and a path not there yet keeps its spelling.
    - For `agent.spawn` and the Agent tool's `classic.PreToolUse` it is the session's folder.
  - It opted in when `<root>/.workkit/settings.json` exists, parses, and its top-level `enabled` is `true` (`settingsOptedIn` in `hooks/mods/gate.js`).
    - `settingsOptedIn` is `repoFlag(text) === 'true'`. `repoFlag`, beside it, is the repo flag's one rule: `true`, `false`, `absent` or `unreadable`, the heal's state answer read off it.
    - It parses the whole text once, so a whole object before a broken tail does not parse.
    - A nested `enabled` changes nothing.
    - An empty file, a file with no key and text that does not parse are all off.
  - `workflow:standards` and `workflow:reload-guard` are exempt.
  - The guard chains gate once per call through `runChain` in `hooks/mods/guards.js`. No guard is exempt.
    - A Bash chain before the call gates by its real folder, `$.session.cwd()`.
    - A file chain gates by `gateDir`: the repo holding the file for an Edit or Write, and the session folder's for a Read or Grep.
  - The chain after a Bash call, its facts carrying `lines`, gates by its two roots and its journal lines, as § Where every hook stands down states.
  - A hook that stands down says nothing, and still leaves its line in the hooks log.
- **The kill switch.**
  - `HOOK_DISABLE=1` in Claude Code's own environment makes every handler pass its event straight on, with no line in the hooks log.
    - So a session started with it gets no `git` shim on its PATH.
  - The `gh` shim's session gates, the `git` shim and git's hooks read it from the call's own environment (`sessionJudges`, and the shell's first filter).
    - Whoever runs the command sets it per command.
    - So `HOOK_DISABLE=1 git commit` there is a per-command escape the owner uses, never an agent.
  - The shim's leak scan runs either way.
- **Failure.**
  - Each hook inside a handler fails open on its own: an error goes to the debug log and the hook says nothing.
  - The first exception: a failure of a whole `classic.PostToolUse` (Edit/Write) or `agent.spawn` handler.
    - It refuses (a block, a deny) through its `.catch`, as the mods reference requires of a guard.
  - The second exception: the guard chains.
    - A guard that throws ends its chain, leaves `crashed` in the hooks log and is rethrown.
    - So the three `tool.call` chains' `.catch` (`failClosed`) answers `{ deny }`, ending with the failure's kind (`throw`, `timeout`).
    - So a crash never lets the call through.
  - The `classic.PostToolUse` and `classic.PostToolUseFailure` (Bash) chains never block.
  - Every other handler's `.catch` passes the event on.
- **The parity suite.** A rule the thin shell must hold itself keeps a shell home beside the Node one, because the shell starts no Node to ask it.
  - For those, `test/hooks/twins.test.js` runs both on the same inputs and holds them to one answer:
    - the kit's hooks folder, the loop guard (`wk_githooks_kit`, `wk_githooks_kitlike` and `wk_githooks_spelled` in `workflow/githooks/hook.sh`, their Node halves in `workflow/lib/participation.js`);
    - and git's global options that take a value (`VALUE_FLAGS` in `workflow/gitshim/git`, `GIT_VALUE_FLAGS` in `hooks/mods/tree-guard.js`).
  - It holds the two shims' PATH walk by behaviour: each runs the first tool on PATH after its own folder, every folder met at or before it passed over, and with none prints the line naming the shim and exits 127.
  - The same suite holds the rules whose shell half is gone as cases of the Node function alone, with hard-coded answers:
    - the opt-in read, the repo flag and the session rule (`settingsOptedIn`, `repoFlag` and `sessionJudges` in `hooks/mods/gate.js`), and the machine folder (`userDir` in `hooks/mods/log.js` and `workflow/user-dir.js`);
    - the marker sweep (`sweepMarkers` in `workflow/lib/lock.js`), the native path and the claude home (`nativePath`, `claudeHome` and `physicalPath` in `workflow/lib/platform.js`);
    - the slug, the repo slug and the kit checkout (`slugFromRemote` in `workflow/slug.js` and `hooks/mods/slug.js`, `repoSlug` and `isKitCheckout` in `workflow/lib/repo.js`), and the public slug (`workflow/public/lib.js`);
    - the suite log's path the commit gate names, the CHANGELOG test (`isChangelog`), and the test-script read (`hasTestScript` in `hooks/mods/suite.js`);
    - the color gate and the voice lines (`colorOn`, `ok`, `skip`, `info`, `warn` and `warnLines` in `workflow/lib/voice.js`);
    - the plain mutex (`takeLock` in `workflow/lib/lock.js`), the tower folder (`towerDir` in `workflow/user-dir.js`) and the hooks log (`hooksLogOf` and `logLine` in `hooks/mods/log.js`);
    - the clone rank (`cloneOutranks` and `inPluginCache` in `workflow/lib/platform.js`), the atomic link (`link` and `mvLink` in `workflow/lib/link.js`) and the safe JSON edit (`editJson` in `workflow/lib/write.js`);
    - and the terminal questions and the spinner (`askYes` and `openUrl` in `workflow/lib/flows.js`, the spin's and the poll's frames in `workflow/lib/spin.js`).
  - The prompt shape (`hooks/mods/frame.js`) and the manager config and model tier (`hooks/mods/manager.js`) have no shell side.
- **State.**
  - Per-session state lives in `$.store` under `workkit:<session_id>:` (`test-reminder`, `checkpoint`, `feature`, `reload-guard`, `turn-journal`, and one `background:<task id>` per recorded task).
  - `session.end` drops it.
  - The two caches outlive a session and stay files, written with `$.fs`:
    - the inbox count under `~/.claude/logs/state-check` (`STATE_CHECK_CACHE` moves it);
    - the heal's daily marker under `~/.claude/logs/workflow-standards` (`WORKFLOW_STANDARDS_CACHE`).
    - Each is named by the SHA-1 of its folder.
- **The variables it reads**, each through `$.env.get`:
  - `HOOK_DISABLE`, `WORKFLOW_HOME`, `HOME` (`USERPROFILE` where there is none), `TMPDIR` (with `TMP`, `TEMP` and `LOCALAPPDATA`);
  - `WORKFLOW_DIR` (the engine folder, the tests' override), `WORKFLOW_CLAUDE_HOME`, the two cache folders;
  - `RELOAD_GUARD_ROOT` (the folder whose surfaces reload-guard reads, the plugin root by default);
  - `MANAGER_LADDER`, `MANAGER_USER_SETTINGS`, `MANAGER_DEBUG`, `MANAGER_CLOSE_EDITS`;
  - `CLAUDE_CODE_REMOTE` (the cloud session flag the setup pester reads);
  - and `PATH`, which `classic.SessionStart` sets again through `$.env.set` with the `git` shim's folder first.
  - `claude plugin validate .` lists them, with the eleven events and every `$` call.
  - Each folder the shell spelled (`TMPDIR`, `/tmp` when unset, `WORKFLOW_HOME`, `WORKFLOW_CLAUDE_HOME` and `HOME`) is read as the folder Git Bash means by it (`shellEnvOf` in `hooks/mods/markers.js`).
    - On Windows `/tmp/<rest>` is the Windows temp folder plus the rest: the first native `TMP` or `TEMP`, else `%LOCALAPPDATA%\Temp`.
    - On Windows `/c/<rest>` is `C:/<rest>`.
    - So the markers a script wrote and the machine folder's other files are where the module looks.
    - The module starts no `cygpath`, so a home only Git Bash can read (`/home/x`, `/cygdrive/c/x`) stays as spelled; `workkit doctor` names each one (`shellOnlyHomes`), from a native shell and from Git Bash alike (`workflow/README.md`, the `workkit doctor` entry).

### `workflow:standards`: SessionStart

- Runs the engine's heal in a participating repo, once per repo per day.
  - The call is `node workflow/standards.js <root>` under `QUIET=1`, through `$.process.run`; the hook starts no `bash`.
    - The participation read before it is `node workflow/standards.js --state <root>`, and an undecided repo's offer `--announce <root>`; the setup pester's plugin cache read is `--in-cache` (below).
  - It runs under that call's ten-minute ceiling, past the heal's worst case.
  - What the heal writes: `workflow/README.md`. The standard it heals to: the spec § Enforcement.
- The heal includes the one check that is the hook layer's own (`workflow/standards/hooks.js`):
  - the hooks module loads in `node`, which pulls in every module under `hooks/mods/`;
  - and the tools the hook layer calls are present.
- Reports only what it fixed.
  - `QUIET=1` silences the heal's skips at the source.
  - Only the lines opening with the engine's ✓ or ⚠ are kept.
  - Their indent and glyph are stripped before the report goes into the session's context (`engineLines` in `hooks/mods/standards.js`).
  - A heal that exits non-zero is reported as unfinished and retries next session. Only a clean one writes the day's marker.
  - An undecided repo hears one offer and is never written to.
- The same daily run calls `workkit update --auto`, the machine-side upkeep, under the same ceiling: `node <engine>/workkit.js update --auto`, once, when that file exists.
  - It updates a schedule a human already installed, and installs no schedule fresh.
  - It links the `workkit` command and the `gh` shim into an existing `~/.local/bin`, a link that still names the kit's old `workkit.sh` repointed to `workkit.js`.
  - Off the cloud it warns about a cloud secret that is missing or stale. A cloud session gets one not-applicable line for that step instead.
  - Off the cloud, it says `identity: not signed in` when the machine has no sign-in.
- Above every gate sits the setup pester.
  - A machine with no `~/.local/bin/workkit` is told, every session and in any directory, to run `node <engine>/workkit.js setup` itself.
  - Where `CLAUDE_CODE_REMOTE` is `true`, the command it names is `node <engine>/workkit.js setup --cloud`.
  - It is told to hand the user only what setup prints for them. The pester is a prompt, never an install.
  - An engine in the plugin cache is named so in the line. The hook asks the engine itself, `node <engine>/standards.js --in-cache`, only while the link is missing.
    - Only exit 0 with `yes` as stdout's last line is the cache; a missing engine, a failed run or any other answer is not.
  - It stops the moment the link exists, whoever made it.
  - `standards.js --command-link` makes the command link alone, for a bootstrap that runs no setup at all.
  - A cloud bootstrap that does run setup calls `workkit setup --cloud`, which makes the link itself.
  - Outside a repo the pester is all it says.
- A missing `standards.js` (`workflow engine not found at <engine>/standards.js`) or unreadable `labels.json` is a broken install, said once, only for a repo whose settings said yes.

### `docs:state-check`: SessionStart

- Announces open `status:inbox` issues, a non-empty `.workkit/capture.md`, a repo `CLAUDE.md`, and an AGENTS.md that breaks its budget.
- A repo `CLAUDE.md` is announced with the one fix its shape calls for (the spec § Repo docs).
  - Pointer only (every non-blank line the bare `@AGENTS.md`) says delete it with `git rm`.
  - Content with no `AGENTS.md` beside it says `git mv CLAUDE.md AGENTS.md`.
  - Content beside an `AGENTS.md` says merge it by hand.
  - The user-level `~/.claude/CLAUDE.md` is never announced.
- Each nudge whose fix is mechanical ends with one instruction, `FIX_NOW` in `hooks/mods/state-check.js`.
  - The mechanical fixes: deleting or renaming a `CLAUDE.md`, and both AGENTS.md budget ones.
  - The instruction: make the fix now, in this session, without asking, and let it ride the session's next commit.
  - The hand merge, a judgment call, carries none.
  - Neither do the inbox and capture nudges, which route through triage.
- The AGENTS.md announcement covers both halves of that budget.
  - A file over 250 lines.
  - A file carrying any line over 400 bytes: the density rule, since a markdown paragraph is one source line.
  - It names the rule and says `docs:board-guard` bounces writes until it fits.
  - The limits and the measurement are the ones board-guard reads: `AGENTS_MAX_LINES`, `AGENTS_MAX_BYTES` and `agentsBudget` in `hooks/mods/board-guard.js`.
  - They count in BYTES, the same unit board-guard uses.
- The inbox count is the one network call.
  - It is `gh issue list` through `$.process.run` with a 5-second limit, inside a git work tree only.
  - A `gh` that is missing, fails or runs out of time is a silent skip.
  - The count is cached about 30 minutes per repo, and only silence is cached.
  - The reason: triage drains `status:inbox` on GitHub and leaves no local trace.
  - So a non-empty count empties the cache file (`$.fs` has no delete) and is asked again every session.
  - And the first session after the drain goes quiet with no help from the skill.
- The logic is `stateCheckContext(facts)` and `inboxCount(stdout)` in `hooks/mods/state-check.js`.
  - The capture count is `unfiledCount` in `hooks/mods/change-tracker.js`, the change tracker's own.

### `workflow:reload-guard`: SessionStart + UserPromptSubmit

- Stamps the load-time surfaces at a `startup` or `resume` session start, into the session's `$.store` record, digested.
  - `hooks/hooks.json` by content.
  - Plus the file list and mtimes of `agents/*.md`, `skills/*/SKILL.md`, `hooks/register.js`, `hooks/engine.js` and every file under `hooks/mods/` at any depth.
  - Plus `packages/core/test/lib/lexer.js` and `packages/core/test/lib/serial-name.js`, the two files a mod the session loads reaches outside them.
  - The list is `surfacePaths` in `hooks/mods/reload-guard.js`.
- Injects one line when they change.
  - Skill bodies and engine edits are already live, so only these need `/reload-plugins`.
  - A prompt in a session with no stamp re-stamps silently.
- Each change nags once: the record keeps the fingerprint last told.

### `manager:resolver`: agent.spawn

- Supplies each crew spawn's model from `hooks/manager/resources/ladder.json` and the session's own model, the spawn's `parentModel`.
  - The crew contract: [`agents.md`](agents.md).
- The config is the ladder's `classes` and `ladder` (`MANAGER_LADDER` overrides its path).
  - Then `mode`, `enabled` and `tiers` come from the merged settings' `manager` block (`managerConfig` in `hooks/mods/manager.js`).
  - The first layer is the kit's `defaults/settings.json`: `rewrite`, `true`, and the tiers `fable`, `opus`, `sonnet`.
  - Then `~/.workkit/settings.json`. `WORKFLOW_HOME` moves the folder, and `MANAGER_USER_SETTINGS` names the file.
  - Then the one at the repo's git root (`loadSettings` in `hooks/mods/settings.js`).
  - `classes` and `ladder` stay global.
  - No git root means no repo layer, since a non-repo directory's settings file is the machine's own.
- A merged `manager.enabled: false` turns this hook, `manager:spawn-guard` and `manager:profile` off.
  - A layer that cannot be read adds nothing.
- Per class, either spelling (`worker`, `workkit:worker`), the model is picked (`resolverModel` in `hooks/mods/resolver.js`):
  - the advisor gets the frontier rung, and the scout the fast rung;
  - the worker and verifier get the weaker of the workhorse rung and the session's own, so the crew never outspends the session.
  - Any other agent type, a resumed run and a fork pass through untouched.
- `mode: rewrite` answers `next({ ...e, model })`.
  - A spawn that already carries a model is the manager's deliberate override and passes unchanged.
- `mode: advise` denies a class spawn not already carrying the resolved model, naming the model to re-issue with.
- The Agent tool's model is an alias enum (`sonnet`, `opus`, `haiku`, `fable`), so the ladder's values are aliases.
- `MANAGER_DEBUG=1` logs one decision line per resolved spawn to `${TMPDIR:-/tmp}/claude-manager-resolver.log`.

### `manager:spawn-guard`: PreToolUse (Task/Agent)

- Warns (never blocks, never decides a permission) in two cases:
  - a crew spawn carries a hand-passed `model` param. It is silent in advise mode, which asks for one;
  - or a frontier session, read from `$.session.model()`, spawns the advisor.
- The warning goes to the model as `additionalContext` and to the owner as one `$.ui.log` line.
- The logic is `spawnGuardWarning(config, subagentType, givenModel, parentModel)` in `hooks/mods/spawn-guard.js`.

### `manager:addon`: SubagentStart (`^workkit:`)

- For a spawn whose `agent_type` is `workkit:<name>`, reads `${WORKFLOW_HOME:-~/.workkit}/agents/<name>.md`.
  - It returns its text as `additionalContext`, under a one-line header: `Personal add-on for workkit:<name> (from <path>):`.
  - What an add-on is for and what it cannot change: [`agents.md`](agents.md) § Personal add-ons.
- No file, or a blank one, adds nothing: the normal case.
  - Any other agent type adds nothing the same way, so the matcher is the first filter, not the only one.
- A file that exists but cannot be read: a `manager:addon:` line naming it, through `$.ui.log`, and no context.
  - SubagentStart cannot block a spawn, so the agent runs as shipped.
- The logic is `addonPath(userDir, agentType)` and `addonContext(text, agentType, path)` in `hooks/mods/addon.js`.

### `manager:profile`: UserPromptSubmit

- Injects the manager standing instruction in frontier/workhorse sessions only, the session model read from `$.session.model()`.
  - An unknown model hears it as a frontier session does.
  - `manager.enabled: false` silences it.
- The instruction, in its order:
  - the session is the manager, judgment and dispatch: recon to `workkit:scout`, implementation to `workkit:worker`, blind review to `workkit:verifier`;
  - the advisor line by rung: a workhorse session consults `workkit:advisor` for plans and hard calls, a frontier or unknown one never spawns it;
  - the resolver picks models, so no spawn passes a model;
  - a todo checklist for any multi-step task, kept current;
  - every crew spawn announced in chat as it is made, and what it returned reported;
  - every handoff in one shape: a brief file only to dispatch, which starts from a `briefs/` template and names the framework guide, one class agent, and its reply the report ([`agents.md`](agents.md) § File-handoff convention);
  - authorized issues built in batches of parallel groups, each a pair and a verifier, with one `workkit:review` full panel per batch ([`agents.md`](agents.md) § Batches);
  - every background run started supervised and acted on at its end ([`agents.md`](agents.md) § Watching a run);
  - authorized work spawns now, and an owner question rides beside running work;
    - authorized: its Spec accepted and, with a batch plan, its batch `building` ([`project-state.md`](project-state.md) § Queue semantics, the Batches bullet);
  - design, contracts and verdicts stay with the manager, and an owner question takes the `workkit:interview` shape;
  - off-issue findings go in chat under 🧭 Findings, and a one-time problem is one report line;
  - an issue line is one bullet for a cold reader (`project-state.md` § Restating an issue).
- It stays under 1800 characters on both rungs, held by `test/hooks/manager-profile.test.js`.
- The logic is `profileContext(config, model)` in `hooks/mods/profile.js`.

### `docs:checkpoint`: UserPromptSubmit

- Fires on the `compact` owner word: the prompt's one read (§ Owner words) gives a `compact` count above 0.
  - A bare `compact` or `/compact` line counts with no model asked; any other compact word goes to the reader, which counts it when the owner is about to compact, clear or leave the chat, or asks whether they can.
  - "can i compact?" fires; "i may start a new chat later to continue this, so what do we do" does not.
  - A reader that gave no answer fires it on any compact word.
- Silent on a prompt Claude Code delivered itself, whatever words it holds, and to a compact word inside a paste or any other block wrapped in a tag pair (§ Owner words).
  - A prompt Claude Code delivered itself carries a frame line, or opens with a tag other than `<pasted_content` (`isSystemPrompt` in `hooks/mods/frame.js`, § Platforms).
- Stands down outside an opted-in repo, where the read skips `compact`.
- A fire injects one instruction: run the `workkit:checkpoint` skill before anything else in the turn, then answer the line.
  - What the skill does with the chat is its own home, [`skills/checkpoint/SKILL.md`](../skills/checkpoint/SKILL.md).
- The session's `workkit:<session_id>:checkpoint` key holds the time of the last fire.
  - The second fire in a session asks for a DELTA instead, naming the time the instruction was last issued.
  - So the second run files only what has been spoken since.
  - A payload with no session id gets the full line and writes no marker.
- It never blocks a prompt.
- The logic is `checkpointContext(count, marker)` in `hooks/mods/checkpoint.js`, `count` the prompt's `compact` count.

### `workflow:feature`: UserPromptSubmit

- Fires on the `issue` owner word: the prompt's one read (§ Owner words) gives an `issue` count above 0.
  - A bare `continue`, `resume` or go line (`go 2`) counts with no model asked; any other `#N`, bare number or queue phrase goes to the reader, which counts it when the owner tells the agent to work an issue or go on with the queue.
  - "do 215" and "work on #12" fire; "port 8080 is taken" does not.
  - A reader that gave no answer fires it on any issue mention.
- Silent on a prompt Claude Code delivered itself (a frame line, or an opening tag other than `<pasted_content`), and to an issue mention inside a paste or any other block wrapped in a tag pair.
  - A task notification saying "work on #12" is not the owner asking.
- Stands down outside an opted-in repo, where the read skips `issue`.
- A fire injects one instruction: load the `workkit:feature` skill before working the issue.
  - The build procedure itself is the skill's own home, [`skills/feature/SKILL.md`](../skills/feature/SKILL.md).
- The session's `workkit:<session_id>:feature` key makes every later prompt in the session silent: the read skips `issue` once it is set, so no model is asked about it.
  - The skill is already in context, and a compaction summary keeps the skills invoked.
  - A fire on a read the reader gave no answer to writes no marker, so a fire nobody confirmed (`port 8080` while the model cannot be reached) never spends the session's one load, and a later `do 215` can still be read.
  - A payload with no session id gets the full line every time and writes no marker.
- It never blocks a prompt.
- The logic is `featureContext(count)` in `hooks/mods/feature.js`, `count` the prompt's `issue` count.
  - It takes the count alone: the read skips `issue` once the marker is set, so a session that had the reminder counts 0.

### `workflow:pass`: UserPromptSubmit

- Fires on the `pass` owner word: the prompt's one read (§ Owner words) gives a `pass` count above 0.
  - A bare `pass` line counts with no model asked; any other mention of the word goes to the reader, which counts each item the owner says passed their check.
  - "591 pass" and "2 pass, 3 and 4 fix" are one pass; "591 doesn't pass, 592 pass" is one; "did the tests pass" and "pass the session id to the hook" are none.
  - A reader that gave no answer fires it on any mention of the word.
- Silent on a prompt Claude Code delivered itself (a frame line, or an opening tag other than `<pasted_content`), and to a `pass` inside a paste or any other block wrapped in a tag pair.
- Stands down outside an opted-in repo, where the read skips `pass`.
- A fire injects one instruction, naming the count: quote the owner's words on each item's issue ("QA passed by @<login>, <date>") and move it from `status:qa` to `status:complete`; an issue with no `Proof:` comment stays at `status:qa`, said so.
  - It moves no label itself: the verdict is still the owner's, applied by the agent from the owner's own words ([`project-state.md`](project-state.md) § The pass).
- It fires on every prompt that gives the word, with no marker.
- It never blocks a prompt.
- The logic is `passContext(count)` in `hooks/mods/pass.js`, `count` the prompt's `pass` count.

### `workflow:next`: UserPromptSubmit

- Fires on the `next` owner word: the prompt's one read (§ Owner words) gives a `next` count above 0.
  - A line holding only `what next`, `what's next`, `what's left` or `what now` (with or without the apostrophe, an optional closing `.`, `!` or `?`) counts with no model asked.
  - Any other mention goes to the reader, which counts it when the owner asks what work comes next or what is left.
  - "whats next?" fires with no model asked; "ok whats next?" asks the reader about `next`, not `issue`; "what is next" is no mention.
  - A reader that gave no answer fires it on any mention.
- Silent on a prompt Claude Code delivered itself (a frame line, or an opening tag other than `<pasted_content`), and to a phrase inside a paste or any other block wrapped in a tag pair.
- Stands down outside an opted-in repo, where the read skips `next`.
- A fire injects one instruction, so one path answers the ask from the batch plan (§ `workflow:batch`):
  - run `workkit batch fill`, naming each other repo this session works in, then `workkit batch show`;
  - answer from the plan: every batch in plan order with its status;
  - join related batches of one issue with `workkit batch add <issue> --batch <n>`;
  - start a batch only on the owner's go (`workkit batch go <n>`);
  - put the `[Batch N/M status]` line `workkit batch show` prints last on its own line at the top of the reply.
    - The prompt's batch line is worked out before the fill runs, and a fill that adds a batch or fills an empty plan changes it; the stop check would then send the reply back once.
  - It loads no skill and writes nothing itself.
- It fires on every prompt that gives the word, with no marker.
- It never blocks a prompt.
- The logic is `nextContext(count)` in `hooks/mods/next.js`, `count` the prompt's `next` count.

### `safety:owner-pass`: UserPromptSubmit

- The one home of the grant rules: what opens a grant, what a prompt does to a pass, and what uses a grant up. `safety:ship-guard`, `safety:findings-guard` and `workkit ship cut` apply them.
- Writes the session's two passes, each one file under the machine folder, `markers/claude-<pass>-pass/<session>` (`passPath`, § Platforms), holding words, one per line, or nothing. No pass holds a time, and no clock ends one.
  - `findings`, for `file`: one `file` line for each filing the owner ordered. `safety:findings-guard` reads it in the `gh` shim.
  - `ship`, for `ship`, `commit` and `push`: one line for each commit or push ordered, one `ship` line, and a `shipped <root>` line for each repo whose ship has ended. `safety:ship-guard` reads it in git's hooks.
- Runs on every owner prompt in every folder, opted in or not (§ Where every hook stands down), beside the other `classic.UserPromptSubmit` steps; its log verdict is the outcome of the prompt's owner-word read (§ The hooks log).
  - It writes only under the machine folder, never into a repo.
- Silent on a prompt Claude Code delivered itself (`isSystemPrompt` in `hooks/mods/frame.js`), and on a payload with no session id: every pass is left as it is, and no model is asked.
- It reads what the prompt orders from the prompt's one read, `wordsIn`'s result (§ Owner words), then writes each pass. Both passes follow the same rules, in this order:
  - a no to any of the pass's words drops every line the pass holds;
  - each order adds its line, once for each count; `ship` is held once at most;
  - a `ship` order also drops every `shipped` line: a new ask is a new ship.
  - Any other message leaves the pass as it is.
- Every owner prompt writes each pass again, with the text it holds when nothing changes, so the weekly marker sweep (`sweepMarkers`, § Platforms) never removes the pass of a session still in use.
  - The first owner prompt that finds no pass leaves an empty one: the sign that the session's hooks module knows the pass.
- What uses a grant up:
  - `file` is good for one new issue: a session's `gh issue create` that passes the gh gate under it removes it, whatever the issue, the review-notes create `safety:findings-guard` lets through on it or any other.
  - `commit` is good for one commit: a commit that passes every `commit-msg` ruling under it removes it.
  - `push` is good for one push that sends something: `pre-push` letting it through removes it.
  - `ship` is good for one whole ship in each repo: every commit and push there, until that repo's `workkit ship cut` exits 0 and adds `shipped <root>`. So one "ship" covers a ship of two repos, one after the other.
  - Where `ship` covers the repo, a commit or push uses nothing up, a held `commit` or `push` included.
  - The locked edit decides, never the read before it: a call let through on a one-time word (`file`, `commit`, `push`) goes through only when its own edit removed that word from the pass.
    - So of two calls at once that read one grant, the second finds it gone and is refused. An `agent:ok` commit opening a ship uses no word, and goes through whatever its edit wrote.
  - A grant nobody used stays until it is used, or until the owner says no ("dont commit"). A ship that stops before its cut (a red CI run) keeps its grant, so the fix is pushed under the same word.
  - No grant is given back: an issue create or a push the network drops, or a commit a later hook of the repo's own refuses, has used its word. A `ship` grant is not used up that way.
- A pass is no forgery check: it is a file an agent could write. It stops a slip, not an attack.
- It never blocks a prompt and adds no context; the prompt waits on the reader, up to 8 seconds in all, when a word of the table is mentioned outside a bare line.
- The logic is `passText(pass, held, said)` in `hooks/mods/owner-pass.js`, text only: the text the pass file takes, `held` the file's text now or null where there is none, `said` `wordsIn`'s result, read as `said.counts` and `said.noes`; held lines come first, in their order. `PASSES` holds each pass's words (`triggers`).
  - Beside it, over a pass's text: `grantFor(held, kind, root)`, the grant that lets a `commit` or `push` in the repo at `root` through (`ship` while no `shipped <root>` line, else the call's own word, else null); `spend(held, word)`, one line of the word removed;
  - `endShip(held, root)`, `shipped <root>` added once where `ship` is held; `openShip(held, root)`, `ship` added once and `shipped <root>` dropped. The prefix is `SHIPPED`.
  - A session's pass is read through `heldPass(pass, facts)` in `hooks/mods/markers.js`, over `sessionPassPath(pass, env)`: the file for `CLAUDE_CODE_SESSION_ID`, nothing read without one.
  - Every guard and the cut change it through `editPass(pass, facts, edit)` there, the one writer: it runs the facts' `editMarker(file, edit)` on the session's pass file, a locked edit whose rules are the `lib/lock.js` entry of `workflow/README.md`.
    - It resolves `{ wrote, failed }`: whether the edit changed the pass, and null or the reason the edit failed, the pass's path in it. No session id calls nothing and wrote nothing.
  - The hooks module's own write of a pass at an owner prompt is the engine's `$.fs.write` and takes no lock: the engine offers none.

### `docs:board-guard`: PostToolUse (Edit/Write)

- Bounces an `AGENTS.md` write that breaks the spec's budget (§ Repo docs). A `CLAUDE.md` write passes: `docs:state-check` names its fix at session start.
- `AGENTS.md`: the size budget, ≤250 lines, and the DENSITY rule beside it: no line over 400 bytes, since a markdown paragraph is one source line and a file can pass the line count while carrying a book in fourteen of them.
- A density violation lists the first few offenders as `line N (M bytes)` and says to bulletize or move the detail into `docs/<topic>.md`. The bounce names the spec file, the plugin's own `docs/project-state.md`.
- The unit is BYTES, each line's UTF-8 length, so the same file is judged alike on every platform. One rule, one unit, everywhere it is described.
- The markdown shape is its second check. It runs only after the `AGENTS.md` verdict passes, under the same fire.
  - It runs only in a repo whose merged settings set `docs.bullets` to `true`. The kit default is `false`.
  - The setting is read through `bulletsOn` in `hooks/mods/settings.js`, the way `findingsOn` reads `findings.file`.
  - It reads the settings only for a `.md` write not exempt by name or folder, from the repo that holds the file.
- The doc set is the `docs.paths` setting: which markdown the shape check judges. A file outside it passes.
  - It is an array of paths from the repo root, read through `shapePaths` in `hooks/mods/settings.js`.
  - The trailing `/` is what marks a folder: an entry ending in `/` is every `.md` under it at any depth.
  - Any other entry is one file, and must end in `.md`.
  - The entry `./` is the repo root, so every `.md` in the repo.
  - The kit default is `["AGENTS.md", "README.md", "docs/"]`. This repo sets `["./"]`.
  - A repo's file wins over the machine's file, as for `docs.bullets`, and an array replaces the one below it whole.
  - A bad setting bounces every `.md` write not exempt by name or folder while the switch is on.
    - A value that is not an array of strings is a bad setting.
    - So is an entry that can match nothing: one ending in neither `/` nor `.md`, starting with `/`, or holding a backslash.
    - An empty array is valid and judges nothing.
    - The bounce is `board-guard: docs.paths in the settings is not an array of path strings`, and it names the two settings files that can set it.
- The shape is a ratchet: a count that may fall and never rise.
  - The check counts the offending lines in the written file and in its copy in the git index (`git show :<path from the root>`).
    - When that read fails, `git ls-files --stage` says whether the index holds an entry at all.
  - A write bounces when it leaves more paragraph lines than the index copy holds, or more lines over 400 bytes. Each count is held on its own.
  - A file with no index copy is new: its counts start at zero, so it must be clean on every write.
    - An untracked file is new, and so is a git-ignored one.
  - A file in a merge conflict, its index entry holding no stage 0 copy, is not judged until it is staged.
    - The index read rejects, and the fire logs it and passes the write. A failed git call is treated the same way.
  - The measure is the staged copy, not the last commit.
    - A line written and never staged counts against the next write to that file.
    - Staging the file raises the measure to what it holds.
  - A clean doc stays clean, and an old doc can be edited freely while neither count rises.
- The shape has two halves, both judged outside front matter. Front matter opens with `---` on line 1 and ends at the next `---` line.
  - No paragraph line. Every non-blank line opens with a heading, a list marker, a table row, a quote, a tag or a placeholder, or is an import line.
  - The check reads each line after its indent, so a nested bullet passes.
  - A list marker is `- `, `* `, `+ `, or a number, a dot and a space. A tag is `<`, and a placeholder is `{{` or `{%`.
  - An import line is `@` and a path with no space, alone on its line.
  - A `---` rule line passes too. A fenced block, from its fence line to its closing line, is never prose.
    - A fence opens on a run of three or more backticks or tildes.
      - A backtick run with another backtick later on its line opens none: that line is inline code.
    - It closes on a line holding only a run of the same character, at least as long.
  - No line over 400 bytes, the `AGENTS.md` density bar. Fence lines and fenced lines count here.
- Two files are exempt by name (`SHAPE_EXEMPT`): `CHANGELOG.md`, which `docs:changelog-guard` judges, and `LICENSE.md`.
- The issue forms are exempt by folder (`SHAPE_EXEMPT_DIRS`): a file whose folder is named `ISSUE_TEMPLATE` or `issue-forms`.
  - A form is an issue body, and its `## Spec` holds the literal line `safety:spec-guard` reads.
- The bounce opens `board-guard: <file name> breaks the markdown shape`. Only a half whose count rose gets its lines.
  - The half opens with its two counts: `DOC PROSE: 6 paragraph lines, 5 before` or `DOC DENSITY: 3 lines over 400 bytes, 2 before`.
  - It then names up to three offending lines the write added, each `DOC PROSE: line N` or `DOC DENSITY: line N (M bytes)`, and the third adds `and K more` past three added.
    - An added line is one the index copy's offenders of that half do not excuse, matched by text: each old line's text excuses one written line with the same text.
    - A new file has no index copy, so every offending line is added.
- The logic is in `hooks/mods/board-guard.js`.
  - `docShape(text)` finds the offending lines, and `inDocSet(rel, paths)` tests the doc set.
  - `docShapeVerdict(path, text, before, on, spec)` judges the ratchet, `before` the index copy's text or `null` for a new file.
  - `boardGuardGather(path, text, spec, repo)` runs both checks in order. `repo` resolves `{ settings, rel, before }`, built by `boardGuardRepo`.
  - `repo` is asked only for a `.md` write not exempt by name or folder, and `before` only for a file in the doc set while the switch is on.

### `docs:changelog-guard`: PostToolUse (Edit/Write)

- Bounces a CHANGELOG entry that is an essay instead of one short linked paragraph, only entries the write ADDED.
- It runs the linter, `node workflow/changelog/lint.js <file> --added-only`, through `$.process.run`.
  - It stands aside when the linter does not start (no `node`, a run past its timeout).
  - It says so in one `$.ui.log` line: `docs/changelog-guard: the linter did not start (<reason>); the write is not judged`.
- The path is `linterPath` in `hooks/mods/changelog-guard.js`, the one `safety:commit-gate` check 3 runs too.
  - npm's script shell (`workflow/script-shell.js`) runs the same file.
  - `WORKFLOW_DIR` names another engine folder.

### `docs:session-guard`: PostToolUse (Edit/Write)

- Holds `.workkit/agents/session.md` to the shape it exists in: the task queue a compacted or restarted session reads first.
  - Left alone it grows into a journal of what already shipped, whose facts live in the CHANGELOG and the closed issue.
- Bounces a write that leaves it past either cap, both named at once:
  - a bullet (optional indent, then `- ` or `* `) over 350 chars (`MAX_BULLET_CHARS`), named with its length and its first 60 characters;
  - or the file over 40 content lines (`MAX_CONTENT_LINES`).
  - A content line is non-blank, not a heading, not a blockquote, not an HTML comment. So the seeded template counts zero.
- The bounce says to promote anything durable to its issue or the CHANGELOG, delete what has already shipped, and split or trim the oversized bullet.
- It judges the resulting file, which is why it is POST: only the file on disk knows the length an edit leaves behind.
  - A write that shrinks an oversized file but leaves it over still bounces.
- The content-line count and its bar of 40 are also `docs:session`'s, which warns past the same bar at session start.
  - Both read `contentLineCount` and `MAX_CONTENT_LINES` in `hooks/mods/session-guard.js`.
  - The `workkit:ship` prune is what normally keeps the file under.

### `safety:test-reminder`: PostToolUse (Edit/Write)

- Asks at edit time whether a written code file needs a test, with one line in the agent's context.
  - The line: `<path> has no test naming it. Does this change need one? If not, say why in the Proof: line.`
  - The rule it serves is the spec's (§ The proof): whether a change needs a test stays judgment.
  - A "no" is recorded in the `Proof:` line.
- A code file is the one `safety:commit-gate` check 1 asks about.
  - It has a code extension, outside a test folder and a test name.
  - It is never a `*.config.*` file or anything under `_attic/`.
  - `isCodePath` in `hooks/mods/test-reminder.js` is its one home, which check 1 reads too.
- A test NAMES the file in any of three ways:
  - its text carries the basename with its extension as a whole word (`thing.js`, `run.sh`; `index.json` never names `index.js`, nor `webapp.js` `app.js`);
  - or `<parent>/<base>` when more than one repo file shares the basename (a root-level file keeps the basename);
  - or a require or import path ending in the stem (`require('../lib/thing')`).
  - The tests read are the repo's tracked and untracked test-shaped files.
- Once per file per session: the session's `workkit:<session_id>:test-reminder` key lists each file already asked about.
  - A payload with no session id is asked every time, since silence would hide the question.
- Never a bounce: the answer is the agent's.
- Silent for no file path, a file that does not exist, or a directory inside no git repository.
  - Silent too for a file whose repository is not the session directory's (a multi-root session's other repo is left alone).

### `safety:test-bar`: PostToolUse (Edit/Write)

- Reads a written test file for the mechanical half of the test bar (`docs/tests.md` § The bar).
  - It adds one line per finding to the agent's context, in line order: `test-bar: <file>:<line> <rule>`.
  - Never a bounce: the write lands and the agent decides.
- A test file is a test path as `safety:test-reminder` reads one (`isTestPath` in `hooks/mods/test-reminder.js`).
  - That is a test name, or any file under a `test`, `tests` or `__tests__` folder.
- The six rules, read off the text as written, comment lines skipped:
  - `mkTmp`: a `mkdtempSync(` or `tmpdir(` outside the scratch writer (`test/lib/scratch.js` or `tests/lib/scratch.js`, or the kit's `packages/core/test/lib/scratch.js`);
    - one inside a quoted span or a template literal spanning lines is left alone: a fixture's text, never this test's call;
  - `serial`: a literal `/tmp/<name>` path or a literal port (`localhost:<n>`, `port: <n>`, `.listen(<n>`), never in a suite the runner runs alone, named `*.serial.test.js` (`.mjs`, `.cjs`; the runner's own rule, `SERIAL_NAME` in `packages/core/test/lib/serial-name.js`), which has already said so;
  - `worth`: a case whose every assertion is an `existsSync`, a mode or exec-bit check, `assert(true)`, `assert.ok(true)` or `expect(true)`, named at its first;
    - a case is a line opening with `test(` or `it(`, or its `.skip`, `.todo` or `.only` form, `await` before it or not;
    - an assertion is an `assert(`, an `assert.<name>(` or an `expect(` call;
    - a case runs to the next case, a `describe(` (its `.skip`, `.todo` or `.only` form too), or a hook (`before(`, `after(`, `beforeEach(`, `afterEach(`), and a hook's assertions count to no case;
    - a case inside a quoted span or a template literal spanning lines is left alone: a fixture's text, never this suite's case;
  - `source-regex`: a `readFileSync` of a source path (a repo-root anchor or a repo-relative literal, never a path through a `test/` or `tests/` folder) whose text reaches a regex check, `assert.match` or `expect(...).toMatch`, inline or through the name it is held under;
  - `deadline`: a JavaScript wait bound written as a nonzero number literal;
    - the bounds: a `setTimeout` or `setInterval` delay, a `sleep(<n>)` call, a `timeout: <n>` option (a case's own among them), the last argument of `Atomics.wait`;
    - outside the deadline's homes: `test/lib/process.js` or `tests/lib/process.js`, or the kit's `packages/core/test/lib/process.js` and `packages/core/test/lib/spawn.js`;
    - a bound passed to `until` or `elapsedUntil` is left alone;
    - so is any literal inside a quoted span or a template literal spanning lines: a fixture's or a child program's text, never this test's wait;
    - that read is `quoteFree`, through the kit's one line lexer, `lexLine` in `packages/core/test/lib/lexer.js`;
    - it keeps the code of a template's `${...}` expressions for this rule, `mkTmp` and `worth`, so `` `${os.tmpdir()}/x` `` is named;
    - the lexer also drops a regex literal and a `//` or one-line `/* */` comment, so a backtick in any of them opens no template;
  - `helper-test`: a test-named file under a `test/lib/` or `tests/lib/` folder at any depth (the kit's `packages/core/test/lib/` among them), named at line 1.
- It shares test-reminder's repo read (`repoRel` in `hooks/mods/script-write.js`) and so its silences.
  - The silences: no file path, a file that does not exist, a directory inside no git repository, or a file whose repository is not the session directory's.
- It keeps no per-session memory, so every write of the file is read again.
- The logic is `testBarContext({ root, rel, text })` in `hooks/mods/test-bar.js`, empty for a path that is not a test path or a file with no finding.

### `docs:session`: SessionStart

- Injects a participating repo's `.workkit/agents/session.md` on every source: the task queue a compacted or restarted session reads first.
- Warns when it has grown past the light bar: the `NOTE:` line past 40 content lines.
  - The count is `contentLineCount` and `MAX_CONTENT_LINES` in `hooks/mods/session-guard.js`, the one home `docs:session-guard` reads too.
- Under a `---` rule that keeps them clear of the file's last heading, the injection closes with one line per reader.
- The manager is told to open its first reply in plain words with the state above.
- The owner (who otherwise cannot see that anything survived) hears one `$.ui.log` line, a dim row in the transcript.
  - The line: `workkit: state carried over. Say "continue" to resume the session queue`.
- Silent for a header-only or absent file, closing lines and owner line included.
- Gated by the module's opt-in like the rest.
  - It finds the file from git's toplevel (the module's `git rev-parse --show-toplevel` from the event's `cwd`).
  - So a session opened in a subdirectory still finds it, and a `cwd` git places in no repo says nothing.
  - Every read goes through `$.fs`.
- It also names a cloud brief that stopped arriving (`briefLine` in `hooks/mods/session.js`).
  - The 9am job records the newest published brief's date in `~/.workkit/brief-status.json`.
  - `WORKFLOW_HOME` moves the folder, for this file and the settings file below alike.
  - Past one whole calendar day, the injection LEADS with one line. The day maths is UTC, in JavaScript over `$.clock.now()`.
  - The line holds the date, the gap, `workkit setup --token` as the fix, and `gh run list --repo <home> --workflow brief.yml` as the check.
  - The slug is read from `site.repo` in the machine's merged settings: `rootSettings` with no repo, the kit's default `null` under `~/.workkit/settings.json`.
  - With no slug, the clause is left off rather than guessed.
- The marker's OWN age is part of the answer.
  - Past the same bar, `checkedAt` older than a whole day swaps the diagnosis for `this machine last checked <date>`.
  - A laptop that was off is not a token that expired.
  - The check clause rides either wording.
- That half is a FILE read and nothing else. A session start never waits on the network.
  - A marker that is missing, unreadable, or missing either date says nothing at all.
  - The line rides alone in a repo with no session state, and alone it carries no owner line.
- The one-whole-day bar is `FRESH_DAYS` in `hooks/mods/session.js` and in `tower/api/lib/history.js`.
  - The second asks the same question for the tower's pages. Change both together.
  - What they count diverges on purpose: the tower reads briefs carrying a stats line, the marker counts any `brief: `-titled Discussion.

### `manager:close-guard`: Stop

- Warns (never blocks) when a frontier session did the bulk editing itself, or when worker output ended the turn with no verifier pass.
  - Rule 3: a frontier session making `MANAGER_CLOSE_EDITS` (default 5) edits or more with no worker spawn.
  - Rule 4: a worker spawned with no verifier.
- The warning is one `$.ui.log` line, `manager:close-guard: <warning>.`, seen by the owner alone.
  - The handler returns `next(e)` untouched, never a block or a context, so it never continues the turn.
  - `stop_hook_active` passes straight through: the turn was judged once.
- The turn is every entry of `$.session.messages()` after the last owner prompt.
  - An owner prompt is a user entry with text and no tool results.
  - The slice is `turnMessages` in `hooks/mods/turn.js`, the slice `docs:change-tracker` reads too. The counts are `turnFacts` in `hooks/mods/close-guard.js`.
  - Edits are the Edit and Write tool uses.
  - Spawns are the Task and Agent tool uses, each class read off `subagent_type` with the `workkit:` prefix stripped.
- A prompt Claude Code delivered itself starts no turn, known by shape since the IDE's list keeps growing (`isSystemPrompt` in `hooks/mods/frame.js`).
  - One opening with a tag other than `<pasted_content`. An owner's paste opening with that tag counts as the owner's prompt.
  - Or one holding a frame line anywhere.
  - So a hand-back or a task notification never resets the turn.
  - The limit: the engine's rows carry no `isMeta`. So a meta user row of plain prose (no opening tag) reads as an owner prompt and resets the turn.
  - A tag-opening one is caught by the frame test.
- The model is `$.session.model()`, and its family is `modelTier`.
  - The frontier rung is the effective config's (`managerConfig` in `hooks/mods/manager.js`, the three layers `manager:resolver` reads).
  - `enabled: false` is silence. No owner prompt in view is silence.

### `safety:commit-gate`: git pre-commit and commit-msg

- Blocks `git commit` unless all of these hold:
  - a green root `npm test` recorded the tree it commits;
  - new source files come with test files;
  - code carries a fresh review marker;
  - any added CHANGELOG entry matches the format;
  - a commit closing an issue (`Fixes #N`) stages the entry it closes against;
  - and each closing line names one issue.
- It runs as git's own hooks: `workflow/githooks/pre-commit` (checks 1, 2, 3, 5) and `commit-msg` (checks 8, 4, 6, 7).
  - The heal sets them as the repo's `core.hooksPath` (`ensureGitHooks`, `workflow/standards/githooks.js`).
  - The heal names them through the engine link as `~/.claude/workkit/githooks`, so a plugin update leaves the path good.
  - Where the link is missing, the path is the plugin's own `workflow/githooks` folder.
  - npm's `script-shell` wrapper sets the path back right after a repo's `prepare`, `install` or `postinstall` script.
  - The reason: that script may set the path itself (husky's does).
- They judge only where `sessionJudges` (`hooks/mods/gate.js`) holds for the repo root, which the judge (`workflow/githooks/judge.js`) reads itself.
  - The hook's shell filters first: outside a Claude session, under `HOOK_DISABLE=1`, or in a repo with no `.workkit/settings.json` at its root, it starts no Node and the commit goes on.
  - Past that filter the hook starts the judge once, under the first `node` on PATH. With no `node` on PATH: `<hook>: the workkit check cannot run: no node on PATH`, and 1. Under a Node below the kit's floor (22.22): the floor line, and 1. The commit does not land.
  - That rule is the `gh` shim's gate too, and the full-suite hold asks it the same way, so the owner's terminal is never judged.
- The repo's own hooks run after ours, whatever the session.
  - `pre-push` is judged too, by `safety:ship-guard` alone (§ `safety:ship-guard`), unless the push sends nothing, and then runs the repo's own with git's lines on stdin.
  - The folder carries the other thirteen hooks git runs from the hooks folder, as a pass-through to the repo's own.
  - Git runs those on commit, merge, rebase, checkout, rewrite, apply, gc, send-email and index write.
  - They are `post-commit`, `post-checkout`, git-lfs's and the rest (`workflow/README.md`, the `githooks/` row).
- `git lfs install` refuses a hooks folder that already holds hook files.
  - `git lfs update --force` would overwrite the kit's shared folder for every repo.
  - A repo turning lfs on after the heal runs `git lfs update --manual`.
  - That prints the hook lines to put into its own `.git/hooks`, where the chain runs them.
- The hooks read the commit itself, never a command's text.
  - `workflow/githooks/judge.js` builds the facts from the real machine (`workflow/lib/io.js`) in the hook's environment.
  - There git sets `GIT_INDEX_FILE` to the commit's index.
  - So the staged list (`git diff --cached --name-only`) and the tree (`tree-hash.js -i`, a scratch copy of that index) are what the commit carries.
  - That holds under `-a`, a pathspec, `git -C`, a `cd` or `sh -c` alike.
- `commit-msg` reads the message file git hands it, `-m` and `-F` the same, as their cleanup leaves it.
  - Every line is kept, `#` lines included, so check 7 reads a `#N`-led line.
  - Only everything from the `--verbose` scissors line down, and the blank lines at either end, are dropped.
- `git commit --amend` and a rebase's `reword` run both hooks too, so an amended or reworded message is judged as git will commit it.
- A commit made by a script file (`bash file.sh`, a Makefile, a package script) is judged like any other.
  - Git runs the hooks whoever runs `git commit`.
- `git commit --no-verify` and `-c core.hooksPath=` skip both: the accepted bypass, which no code watches for.
  - The agent instructions forbid both, and the transcript shows the flag.
- Staging and committing in one command is judged like any commit: the hooks run once the `git add` has run, on the index it left.
- A check that stands down says so out loud instead of skipping in silence.
  - The no-origin skip below is the one silent stand-down, by design.
  - Every stand-down of one run arrives in ONE notice, a line each, on the hook's stderr, which the Bash call's output carries.
  - A deny carries none.
- A repo with no commit yet (`headTime` null) commits with no checks.
  - Once the commit has staged files and an origin, the whole gate stands down in one line.
  - The line: `commit-gate: first commit of this repo, no HEAD to judge against; the gate stands down`.
  - None of the eight checks run. Every commit after it is judged as usual.
  - A read the gate needs that git cannot answer is not that.
    - Such reads: HEAD's time while a HEAD ref is there, the staged list, check 1's added and present lists.
    - A run that never started or timed out counts.
    - The commit is held naming the read, as a failed heal arm holds it.
    - It is never stood down as a first commit or an empty one.
- The record is required only for a commit carrying CODE in a repo whose root `package.json` declares a `test` script.
  - These need none and stand check 5 down, each root or nested (`isDocPath`, `isManifest` and `versionOnly` in `checks.js`):
    - a docs-only commit;
    - a version-only bump in any `package.json`. Exact pins equal to its version may move in lockstep with it;
    - one in a `.claude-plugin/plugin.json`;
    - and a `package-lock.json` moving only its version spots: the top level and each local package's entry (the root's, a workspace member's).
    - A dependency's entry moving is code.
- A commit whose files are ALL heal bookkeeping stands checks 1 and 2 down. The record is still required.
  - There are three arms (`hooks/mods/commit-gate/heal.js`), each proving its file is exactly the heal's output.
  - Arm one: the heal's removal of the retired `version` key from `.workkit/settings.json`.
    - Only `version` differs from HEAD, present on one side and absent on the other, and it is never a new file.
  - Arm two: the DELETION of a linter copy once no workflow in the tree the commit produces still runs it.
  - Arm three: a `.github/workflows/checks.yml` whose blob is byte for byte the caller the heal writes (`checksIsJobRewrite`).
    - That holds whatever HEAD held, a first caller included, so HEAD is never read.
  - The copies, the still-runs question and the rewrite are `workflow/changelog/job.js`'s, the file the heal requires.
    - The arms run it as a program, `node job.js <mode>`, so the two cannot disagree.
    - `copies` (`LINTER_COPIES`).
    - `names <file|-> [copy]` (`namesLinterCopy`): a mention outside a comment line.
    - It is asked over the workflows of the tree the commit produces: the index's blobs, the commit's own in the hook.
    - `rewrite [template]` (`checksRewrite`): the kit's template (`TEMPLATE`) by default.
    - The rewrite fills the template with the repo's default branch, `defaultBranch`'s (`workflow/lib/git.js`): GitHub's answer, else `origin/HEAD`'s.
    - With neither it exits 2 naming `git remote set-head origin -a`, which the arm holds on like any failed tool.
  - That caller is all the CI a repo carries.
    - The repo's own `npm test` script is the one test command it runs.
    - A repo that wants a narrower CI run reads `$CI` in that script.
    - No job setting of an older copy is carried.
  - A tool that fails inside an arm is not a no.
    - That is any tool a check runs, `git` exiting past the probe's absent-means-no 1 included.
    - It includes one that did not start, held as `did not start` with its exit code never compared.
    - It includes one that started and ended with no exit code, a child a signal ended, held as `exited null`.
    - The gate blocks naming the arm, the failed command and its stderr.
    - It never gives the review bounce an unknown answer would otherwise read as.
  - The verdict writes no file: the rewritten text is hashed through `git hash-object --path=<file> --stdin` (`hashOf`).
  - The entry runs at the repo root, whose default branch it reads.
  - Each run of an arm, and the tree hash, may take ten minutes (`LONG_RUN_MS` in `hooks/mods/suite.js`; the tree hash is its `treeHash`).
  - `workkit review covers` ignores the same removal.
    - A `.workkit/settings.json` tracked in HEAD may differ in its working copy only in `version`, present or absent, both sides parsing as objects.
    - Such a file never makes the full-panel marker stale. Every other path is judged by its mtime as before.
    - A diff holding nothing but that removal reads `stale: no working diff`, as an empty one does.
    - The rule is `versionOnly` in `checks.js`, the gate's own.
- Check 3 lints the CHANGELOG entries the commit adds with `node workflow/changelog/lint.js <file> --added-only` (`--staged` for the index).
  - It is the linter npm's script shell (`workflow/script-shell.js`) runs before a bare root run, with the same message (`lintText`).
  - It lints every `CHANGELOG.md` the commit carries, as its index holds it.
  - `WORKFLOW_DIR` names another engine folder. With no linter there the check has nothing to run.
  - The linter runs under the gate's own Node (`workflow/lib/io.js`), whatever node PATH holds; a run that did not finish (past its timeout) stands check 3 down out loud, never a deny.
  - The notice line: `commit-gate: check 3 stood down: the CHANGELOG linter did not start (<reason>)`.
- Check 5 runs no tests; it reads the suite record, which a green root `npm test` or `workkit prove` writes and a run with `CI` set never does (spec § The proof; the record, its shape and its writers: `workflow/README.md`, the `lib/records.js` entry).
  - The gate compares it with the tree the commit carries (`treeId`), the id `node workflow/lib/tree-hash.js <root> -i` gives for the commit's own index, a `-a` or pathspec commit's included (`workflow/README.md`, the `lib/tree-hash.js` entry).
    - The judge runs that `node` child under its own Node (`process.execPath`, `workflow/lib/io.js`), with no bash started, so the id is taken by the Node the judge itself runs on.
  - On a match check 5 stands down in one line.
  - The record's run time, its `ms=<n>` line, is read by `suiteRecordMs` in `hooks/mods/suite.js`.
    - On a match that time is held against `tests.budget`, the whole minutes the repo allows its root run.
    - `tests.budget` comes through `loadSettings`: the repo's `.workkit/settings.json` over `~/.workkit/settings.json` over the kit's default, `null`.
    - Past it, one more line sits beside the proved one: `test-budget: the root run took Nm, the budget is Mm`.
    - Minutes are rounded up (`budgetLine` in `hooks/mods/commit-gate/budget.js`), and the commit still passes.
    - No budget, or a record with no `ms=` line, adds nothing.
  - The record may prove the tree on disk (`node workflow/lib/tree-hash.js <root>`) while the commit carries another.
    - That is an untracked file or an unstaged edit the commit leaves out.
    - The bounce names that gap and its two fixes: `git add -A`, or `workkit prove` (spec § The proof).
  - Any other case bounces, naming `npm test` at the repo root as the fix and the log that run writes its output to.
    - The log is the root run's `suite.log` in the repo's log folder (`.workkit/logs/` by default) where git ignores it, else the `claude-suite.log` marker path, its place found by `runPaths`' rule (`workflow/lib/run-paths.js`) with `logs.dir` read through `loadSettings` and walked by `logDirOf` (`workflow/README.md`, the `lib/run-paths.js` entry).
    - A `logs.dir` that is absolute or leaves the repo bounces with that reader's line naming the key instead.
    - npm's `script-shell` is read with `npm config get script-shell`.
    - It is compared by physical path with the `workflow/script-shell.sh` beside the module.
    - When it is not the kit's wrapper, the bounce says so and names `workkit setup` first. With no npm to ask, that clause is left out.
    - On Windows (a plugin root on a drive letter), npm's shell is the built `script-shell.exe` setup builds into `~/.workkit` (`scriptShellExeOf` in `hooks/mods/log.js`, the path's one spelling, which setup builds to as well).
    - That exe hands the call to the same wrapper under Git Bash.
    - So the comparison there is by physical path with that file (the `scriptShellExe` fact, `<user dir>/script-shell.exe`).
    - A deleted file is not the kit's wrapper either.
    - A nested package's suite is the root `test` script's job, never the gate's (spec § The proof).
- The gate judges the repo the commit lands in, its git toplevel, however the command reached it (a `cd`, `git -C`, `sh -c`).
  - It skips one with no origin (the `originless` fact).
  - A scratch or fixture repo is outside the pipeline, so its commit passes and says nothing.
  - A brand-new local repo gets the gate the moment it has a remote.
- Check 6 is the proof: every issue the message closes must already carry a comment whose line starts `Proof:`.
  - The parse is the same `Fixes/Closes/Resolves #N` one check 4 uses (`closedIssues` in `checks.js`).
  - It names every unproved issue in the bounce.
  - It fails open with one line on the stand-down notice when `gh` cannot answer.
- Check 7 is the stage: every OPEN issue of this repo the message names must be at `status:complete`, the owner's pass.
  - A name is `#N` anywhere in the message: a trailer, `Refs`, the subject.
  - The bounce names each other issue and its stage (`#12 is at status:qa`, or no status label).
  - A closed issue passes, and a message naming no issue passes (a release commit, a small fix found on the way).
  - A pull request passes too, merged or open. `gh` answers a PR number as well, and a `/pull/` url marks it as no work item.
  - A trailer naming a pull request asks no proof either.
  - A `#N` glued to a run that opens with a letter, `_`, `.`, `/`, `-`, `&` or `$` is not read (`namedIssues`). Digits may follow inside the run.
    - `owner/repo2#N` is another repo's, `page#12` a URL fragment, `&#12` an entity, `$#` shell.
    - A run of digits alone opens none, so `#123#456` reads as #123 and #456.
    - One in a code span IS read, since the rule is plain text, not markdown.
  - Checks 6 and 7 share ONE read per named issue.
    - The read is `gh issue view <n> --json state,labels,comments,url` at the repo root (`issueView` in `hooks/mods/gh.js`).
    - Its answers are `viewStage` and `viewHasProof` in `hooks/mods/proof.js`.
    - Checks 6 and 7 run only where a `CHANGELOG.md` marks the repo as in the pipeline.
    - They fail open the same way: one line per issue `gh` could not answer, on the stand-down notice.
- Check 8 is one issue per closing line.
  - A closing keyword (`Fixes`, `Closes`, `Resolves` and their forms) whose `#N` is followed on the same line by another bare `#M` bounces.
  - The two are apart only by spaces, commas or `and`: `Fixes #455 #456`, `Fixes #455, #456`, `Fixes #455 and #456`.
  - The reason: GitHub closes only the first, and the release tools read it the same way.
  - The bounce names each issue the line would leave open.
  - It shows the one-per-line form: `Fixes #455`, then `Fixes #456` on the next line.
  - A number with its own keyword (`Fixes #455, fixes #456`) or after other words (`Fixes #455 after #440 landed`) passes.
  - The parse is `sharedTrailers` in `checks.js`, over the same trailer pattern as `closedIssues`.
  - It runs in every repo the gate judges, a `CHANGELOG.md` or not, since GitHub's close reads the line the same way everywhere.
- The logic is `hooks/mods/commit-gate.js`.
  - `preCommitVerdict(facts)` runs checks 1, 2, 3 and 5 with the stand-downs (no origin, nothing staged, the first commit, the bookkeeping arms).
  - `commitMsgVerdict(facts)` runs checks 8, 4, 6 and 7 over `facts.message`.
    - It is silent where `pre-commit` stood down on no origin or the first commit.
    - It runs on an amend that stages nothing new. Check 4, the one that reads the files, passes with none.
  - `commitFacts(g, root, message)` gathers their facts for the hooks' judge.
  - Each deny opens with `BLOCK_PREFIX`.
  - The facts:
    - `message`, `root` (the git toplevel or null), `originless`;
    - `staged`: the commit's paths, `git diff --cached --name-only`;
    - `headTime`: the last commit's epoch seconds, null before the first commit, or the hold the gate denies on when git cannot read HEAD;
    - `staged` holds the same way on a failed read;
    - `reviewMarker` (`{ mtimeMs }` or null), `suiteRecord` (the record's text or null);
    - `treeId` (the tree the commit carries), `diskTreeId` (the working tree's id), `isWindows`;
    - `scriptShell` (npm's raw value, null with no npm to ask), `kitRoot` (the plugin root), `scriptShellExe` (the Windows wrapper's path);
    - `userSettings`: the machine's `settings.json` path, read for `tests.budget` and `logs.dir` under the repo's;
    - `home`: the machine folder the marker and record paths sit under;
    - `real(path)`: the physical path, null when missing.
  - The calls:
    - `show(rev, path)`: a `HEAD:` or `:` blob, null when git cannot;
    - `run(argv, init)`;
    - `read(path)`: a file's text, null when missing;
    - `issueView(n)`;
    - `lint(path)`: the linter's run over the commit's index, null with no linter; `{ skipped }` when the linter did not start;
    - `jobRewrite()`: the entry's caller for this repo, run at its root;
    - `hashOf(path, text)`: the blob id.
  - A fact may be a promise, so `commitFacts` reads the costly ones (the tree id, the records, npm) only when a check asks.
  - The marker and record paths are `hooks/mods/markers.js`'s, and the marker's time is `stat`'s from `workflow/lib/io.js`.

### `safety:commit-language`: git commit-msg

- Bounces commit messages using kill/destroy/dead wording, suggesting the neutral terms.
- Bounces a subject line that is not Conventional Commits, or that carries a version number outside `chore(release)`.
- It runs in git's `commit-msg` hook (`workflow/githooks/`, the gate and the chain § `safety:commit-gate` names), after the commit gate's message checks and `safety:ship-guard`.
  - It reads the real message: the file git hands the hook, so `-m`, `-F`, a heredoc and any quoting read the same.
  - Every line above the scissors line is kept. A `#` line git keeps is judged too.
  - The subject is its first line.
  - Merge, revert, fixup and squash subjects skip the format checks, never the vocabulary.
- It skips a commit in a repo with no origin, the scratch or fixture repo outside the pipeline, printing nothing.
  - A brand-new local repo gets the check the moment it has a remote.
- The logic is `commitLanguageVerdict(message)` in `hooks/mods/commit-language.js`, over the whole message.

### `safety:commit-attribution`: git commit-msg

- Bounces a commit message carrying a Claude attribution line, in a repo that turns attribution off.
  - The setting is `commit.attribution`, merged from the kit default (`true`), the machine file and the repo file as every key is.
  - Attribution is allowed unless a file says `false` (`attributionOff` in `hooks/mods/settings.js`). Without that, the check asks nothing.
- With the setting false, it refuses the first line that is either:
  - a `Co-Authored-By:` line, in any letter case, whose name's first word is Claude or whose address is at `anthropic.com`;
  - or a line holding `Generated with Claude Code`, with or without the link brackets.
- It never refuses a `Claude-Session:` line, a `Co-Authored-By:` line for a person (`Jean-Claude Van` too), or the word Claude in a subject or a body.
- It runs in git's `commit-msg` hook (`workflow/githooks/`, the gate and the chain § `safety:commit-gate` names), after `safety:commit-language`.
  - It reads the real message, as `safety:commit-language` does, in a repo with an origin or without.
- The deny quotes the line and says to remove it and commit again.
- The logic is `commitAttributionVerdict(message)` in `hooks/mods/commit-attribution.js`.

### `safety:release-taken`: git commit-msg

- Bounces a release commit whose version npm or the GitHub release tag ALREADY has, at the one moment the number is still free to change.
  - The release commit: a commit whose real subject is exactly `chore(release): <x.y.z>`.
  - Found afterwards, a taken version costs a second release rather than a different number.
- It is judged in git's `commit-msg` hook (`workflow/githooks/`, the gate and the chain § `safety:commit-gate` names).
  - It runs after the commit gate, `safety:ship-guard`, `safety:commit-language` and `safety:commit-attribution`, when the real message's subject is exactly `chore(release): <x.y.z>`.
  - `releaseCommitVerdict({ subject, root, facts })` reads the project off disk and runs the two lookups below.
  - The version shape is `VERSION_RE`, the one `safety:commit-language` accepts in a release subject.
- An `npm publish` is not judged here. The ship's publish asks npm itself (`onRegistry` in `workflow/ship/publish.js`) and skips a version already out.
- It asks npm for every package with publish intent, each at its own `package.json` version.
  - It asks for the GitHub release `v<x.y.z>` once.
- The project is the package.json at the git toplevel.
  - Plus every `workspaces` member (the array, or the object's `packages`).
  - What a pattern means is the publish plan's reading, `patternShape` in [`workflow/lib/expand-workspaces.js`](../workflow/lib/expand-workspaces.js), which the plan and the runner share; the hook keeps no glob test of its own.
  - A literal directory is read where it stands. `dir/*`, its `dir` holding no glob character, is every direct subdirectory of `dir` holding a package.json.
  - Any other glob shape (`pkgs/*/x/*` among them, no member under it read), a pattern that matched nothing and a member with no package.json are each named and skipped.
- Publish intent is the publish plan's rule, and [`workflow/ship/plan.js`](../workflow/ship/plan.js) is its home.
  - npm is asked about exactly the packages the plan would not skip (`"private": false` and a `files` or `publishConfig` key).
  - Plus a workspaces root that carries the intent itself.
- The lookups are two programs run from the project root through the judge's `run` (`workflow/lib/io.js`), concurrently, each with a 15-second `timeoutMs`.
  - `npm view --no-update-notifier --fetch-retries=0 --fetch-timeout=15000 <name>@<version> version`.
    - Taken when the trimmed answer IS the version. An E404 is free.
    - `onRegistry` in `workflow/ship/publish.js` asks the same question.
  - `gh release view v<x.y.z> --json tagName -q .tagName`.
    - Taken when the answer is `v<x.y.z>`. "release not found" is free.
  - The bounce names the repo off the origin (`git remote get-url origin`, read through `slugFromRemote`), left off rather than guessed at when the origin names none.
- Cannot tell is not free, and is never silent.
  - Each of these is one line on the hook's stderr, and the commit goes ahead:
    - a lookup that fails any other way (offline, unauthenticated, the tool missing);
    - and every member left out.
  - A bounce carries those lines first.
  - Then one `release-taken: BLOCKED this release commit: <npm|github-release> already has ...` line per taken pair.
  - Then what to do.
- The escape is `HOOK_DISABLE=1` and nothing narrower: releasing over a taken version is the owner's deliberate call, not a per-command habit.
- The logic is `releaseCommitVerdict({ subject, root, facts })` in `hooks/mods/release-taken.js`, over its judgment `judged`.

### `safety:ship-guard`: git commit-msg and pre-push

- Refuses a Claude session's `git commit` and `git push` without the owner's word, the rule [`project-state.md`](project-state.md) § Ship authorization states.
- It runs in git's `commit-msg` hook, right after the commit gate's message checks, and in git's `pre-push` hook (`workflow/githooks/`, the gate and the chain § `safety:commit-gate` names).
  - It judges under the session rule the other git checks use (`sessionJudges`): a Claude session, `HOOK_DISABLE` not `1`, and an opted-in repo.
  - A cloud session (`CLAUDE_CODE_REMOTE` is `true`) is not judged: it commits to its own branch, and the merge is the owner's.
  - A push that sends nothing is not judged and uses nothing up: git hands `pre-push` no ref line then (`git push` on a branch that is up to date). A `--dry-run` push carries its ref lines, so it is judged as a push and uses a `push` grant up.
  - After a pass, the repo's own `pre-push` still runs, with git's lines on stdin: `hook.sh` reads them once and hands the same lines on.
- It reads the `ship` pass of the session in `CLAUDE_CODE_SESSION_ID` and the repo root the judge resolved (`repoRoot` in `workflow/lib/git.js`), and applies the grant rules § `safety:owner-pass` states:
  - no session id, or no pass file: the commit or push goes through, with no line. A session started before the pass existed has none until it reloads its plugins, and it keeps its commits;
  - a grant that covers the call (`grantFor`): through;
  - anything else, any text that is no grant included: refused. The line names the commit or the push, says the owner has not asked for it, and says the word (`commit` or `push`) or "ship" in the owner's own message opens it, the word alone on its line always.
- The pass is settled only once the call has passed every ruling: at `commit-msg` after every ruling, so a commit another ruling refuses keeps its word; at `pre-push` when the guard lets the push through.
- `workkit ship cut` exiting 0 adds `shipped <root>` to the session's ship pass (`endShip` through `editPass`), the root spelled as `repoRoot` spells it. No session id, or no pass file, writes nothing; a pass that cannot be written is one `ship-cut:` line, and the cut still exits 0.
- `agent:ok` is the owner's word given in advance.
  - At `commit-msg`, when no grant covers the commit and every issue the message's `Fixes` lines name (at least one) carries `agent:ok`, the commit goes through.
  - Once every `commit-msg` ruling has passed, the judge adds `ship` to the pass and drops this repo's `shipped` line (`openShip`), so the release commit and the pushes of that run pass too.
  - The issues are read through the commit gate's `issueView` (`commitFacts`), the `agent:ok` label through `hasLabel` (`hooks/mods/proof.js`), only when the commit would be refused. A push never does this.
  - An issue `gh` cannot answer for keeps the commit refused, and the line names it in the commit gate's wording: `ship-guard: could not read issue #N (gh could not answer), so its agent:ok label could not be checked.`
- A merge commit is not judged: while a merge is in progress (`git rev-parse -q --verify MERGE_HEAD` answers), the commit goes through with no line and uses nothing up, so a `git pull` that merges always finishes.
- A pass that cannot be written at a spend or a grant refuses the commit or push with its own line: it passed every ruling, the ship pass at `<path>` could not be written, so its grant could not be recorded.
- A spend whose locked edit removed no word (another call at the same moment used it, or the pass went) refuses the commit or push: another call used the word `commit` or `push` first, so no grant is left, and the owner's word opens it again.
- It does not make a pass hard to forge, and it does not judge `gh pr merge`. What "ship" runs is still the ship skill's, started on the agent's reading of the owner's message.
- It does not judge a commit git makes with no `commit-msg` hook; the push that sends such a commit is judged:
  - a `git cherry-pick` commit goes through unjudged;
  - a `git revert` commit goes through unjudged;
  - a plain `git rebase` rewrites its commits unjudged.
- The logic is `shipGuardVerdict({ kind, held, root, cloud, agentOk })` in `hooks/mods/ship-guard.js`: null lets the call through using nothing up, `{ spend: true }` lets it through on its one-time word, `{ grant: true }` lets a commit through on `agent:ok`, `{ deny }` refuses it.
  - `shipGuardOf(g, { kind, root, message, issueView })` beside it reads the pass (`heldPass`), the cloud from `g.env`, the merge and the `agent:ok` answer for the judge.
  - `settleShipPass(g, kind, root, verdict)` writes what the verdict owes the pass through `editPass` (`spend` for a spend, `openShip` for a grant), resolving null, the deny line for a pass it could not write, or the deny line for a spend that wrote nothing.

### `safety:tree-guard`: the git shim

- Blocks the git commands that DISCARD a working tree, since the tree is shared and no agent can see what else is uncommitted in it.
  - A worker reverting its own files with `git checkout -- <files>` once took another agent's uncommitted work in the same files with it.
  - The alternative it names is the scoped one: revert your own changes by reverse-editing your own hunks.
- It runs in the `git` shim, `workflow/gitshim/git`, on git's real arguments, never a command's text.
  - So `bash -c 'git reset --hard'`, a script file and a command with quotes or a line break in it are judged alike.
- The session puts the shim on its PATH.
  - The hooks module's `classic.SessionStart` puts `workflow/gitshim` first on the session's PATH through `$.env.set`, on every source (startup, resume, compact, clear).
  - The PATH is `sessionPath` in `hooks/mods/markers.js`. One whose first entry is already the folder is left alone.
  - On Windows the folder is in its native form and the separator is `;`.
  - `HOOK_DISABLE=1` sets nothing.
  - A PATH that cannot be set is one `$.ui.log` line: `workkit: the git shim is not on this session's PATH, so safety:tree-guard is off: <why>`.
  - So the session's shells and a subagent's find it first. The shim is never linked into `~/.local/bin`, so a terminal outside a session never meets it.
  - `workkit doctor` checks it: a missing or not executable shim is a warning in a session or out of one; in a session another `git` first on PATH is a warning too, and outside one that PATH line is a skip.
    - Doctor sees only the PATH it inherited: a shell or subagent whose PATH was set apart from the session's is not what it reads.
- What the shim does with a call:
  - It finds the real `git` as the `gh` shim finds the real `gh`: the first one on PATH after its own folder. With none it prints `git: no git on PATH after the workkit shim at <path>` and exits 127.
  - When none of `checkout`, `switch`, `restore`, `stash`, `clean` and `reset` is among the arguments, and the verb is one of git's own on the shim's list (or there is none), it execs the real git at once. No other program starts first.
  - Any other first word is looked up as an alias (`git config --get alias.<word>`). An alias that leads to one of the six is judged as that verb. A `!` alias is not.
  - For one of the six the shell filters first: outside a Claude session, under `HOOK_DISABLE=1`, outside a repo, or in a repo with no `.workkit/settings.json` at the root the real git names (git's own global options kept: `-C`, `-c`, `--git-dir`, `--work-tree`), it execs the real git with no Node started.
  - Past that filter it runs `node workflow/githooks/judge.js tree-guard [--too-deep <alias>] -- <argv...>` under the first `node` on PATH, once.
    - The judge reads the root itself, the call's global options kept, and rules only where `sessionJudges` holds there; elsewhere it exits 0 with no line.
    - Exit 0 runs git. Any other code is a refusal whose text the judge put on stderr, and git does not run.
    - With no `node` on PATH it prints `git: the workkit check cannot run: no node on PATH` and exits 1, git not run. Under a Node below the kit's floor the judge prints the floor line and exits 1.
- What it bounces:
  - `git checkout` carrying a pathspec;
  - `git switch` with `--discard-changes` or `-f`/`--force`. A plain switch takes no pathspec and stays legal;
  - `git restore` except `--staged` (`-S`) without `--worktree` (`-W`);
  - every `git stash` but the read-only `list` and `show`;
  - `git clean` forced (`-f`, any cluster carrying `f`, `--force`);
  - `git reset --hard`.
- The checkout line is drawn toward blocking. All of these block:
  - `--` anywhere, `-f`/`--force`, `--pathspec-from-file`;
  - an operand that is `.`, `..`, `./…`, `../…`, absolute, or `~/…`;
  - an operand that carries a glob character;
  - an operand that EXISTS in the folder git acts in: the shim's folder with each `-C` before the verb folded on, in order (`gitFolder` in `workflow/githooks/judge.js`);
  - and more than one operand (`<ref> <path>`).
  - `git checkout main`, `git checkout -`, `git checkout -b new main` stay legal.
  - A branch whose name is also a path in the tree blocks, the case git itself calls ambiguous.
- Where it does not look:
  - a program that starts `git` by a full path, or on Windows through a native process call, never passes the shim;
  - a `git` that git itself starts never passes it either, since git puts its own exec folder first on PATH: an alias's shell, `rebase -x`, `submodule foreach`, `bisect run`, a git hook;
  - a `!` alias passes unjudged;
  - an alias chain is followed up to five hops, the global options leading an alias skipped, and a chain deeper than five hops is refused where the session is judged (exit 1, git not run), never passed unjudged;
  - and every `git` call a session's shell makes pays the shim's few milliseconds, a test suite's included.
- Always on, with one escape, the owner's deliberate discard: `WORKKIT_ALLOW_DISCARD=1` in the shim's real environment (`WORKKIT_ALLOW_DISCARD=1 git reset --hard`).
  - The guard then stands aside out loud, one stderr line (`tree-guard: stood aside for a deliberate discard: ...`), and git runs.
- The logic is `treeGuardVerdict({ argv, exists, allow })` in `hooks/mods/tree-guard.js`.
  - `argv` is git's real argument list as the shim got it, an alias for one of the six spelled as its words.
  - `exists(rel)` answers for the folder git acts in, and `allow` is true when `WORKKIT_ALLOW_DISCARD=1` is set.
  - It answers `{ deny }`, `{ context }` or null.
- `judge.js tree-guard [--too-deep <alias>] -- <argv...>` exits 0 to run git and 1 with the block text on stderr; the refusal of a chain deeper than five hops is the judge's, named to it by `--too-deep`.
  - A judge that fails before its verdict prints `tree-guard: the workkit judge failed before it could judge this git call, so git did not run: <message>`, exit 1.

### `safety:script-write`: classic.PostToolUse and classic.PostToolUseFailure (Bash)

- The write hooks fire on the Edit and Write tools alone. So after a Bash call this checks, on disk, each file the call changed.
  - A file edit goes through Edit or Write (`agents/worker.md`), and a write hook's bounce is fixed or reported, never worked around.
  - It reads no command text: a `sed -i`, a redirect, `tee`, a script run by name and a kit command are seen alike.
- It runs third in the chain after a Bash call, after `workflow:snapshot` and `workflow:public-mirror`, and before `workflow:batch`.
  - Its facts are the call's start time (`since`) and the opted-in roots it began and ended in (`roots`, § The hooks module).
  - No start time, or no root, checks nothing.
- The files are `changedSince(io, root, ms)` in `hooks/mods/changed.js`, for each root.
  - It runs `git ls-files -z -m -o --exclude-standard` at the root: the modified and untracked files.
  - It adds `git diff --cached --name-only -z`, so a file staged in the same call is listed too.
  - It adds `.workkit/capture.md` and `.workkit/agents/session.md`, which git ignores.
  - It keeps each one that is there, is not a folder, and was modified at or after `ms`, in path order.
  - So a file git shows modified but last changed before the call began is not listed.
  - The same root and time give the same list every time.
  - A listing git refuses is one line, and that root is not checked: `script-write: the files changed during this Bash call could not be listed (<message>), so none in that repo was checked.`
- Each listed file gets the five write checks an Edit gets, in the same order: `docs:board-guard`, `docs:changelog-guard`, `docs:session-guard`, `safety:test-reminder`, `safety:test-bar`.
  - They are `writeChecks` in `hooks/mods/script-write.js`, the function the Edit and Write handler runs. The first block ends that file's checks.
  - Each finding is one notice line naming the file and the check, then the check's own text.
    - It says the file changed during this Bash call, and asks for a fix with the Edit or Write tool only if the call wrote it.
  - Nothing is refused and nothing is undone.
- A changed `.workkit/capture.md` outside a triage run (no triage marker under 30 minutes, `TRIAGE_MAX_AGE_S`) is a notice that the file is the owner's.
  - So `workkit note` run from a Bash call is reported here.
- An entry changed at the top of a root's `.workkit/` outside its closed list earns one notice for the call, naming each entry and its home (§ `safety:workkit-guard`).
  - The entries are `workkitTopSince(io, root, ms)` in `hooks/mods/changed.js`: the names there, files and folders, modified at or after `ms`, in name order.
    - A folder counts when an entry was made or removed directly in it.
  - The kit's own log names (`isKitLog` in `hooks/mods/workkit-guard.js`) and the repo's own log folder under `.workkit/` (`logEntryOf`) are never named.
  - The home is `.workkit/logs/` for a name ending `.log` or `.log.<digits>`, else `.workkit/agents/`, with `.workkit/agents/held/<number>/` for a set-aside folder (`strayNote`).
  - The listing cannot tell writers apart, so the notice asks for the move only if the call made the entry.
  - A root whose `.workkit/` is the machine folder (`isMachineFolder`) is never listed.
- At most 50 files are checked per call (`CHECK_LIMIT`).
  - Past that, one line says how many were not: `script-write: <N> files changed during this Bash call; <M> were not checked, past the 50 a call is checked for.`
- `changedSince` is the one export another plugin calls, with its own start time, to run its own write checks on the same files.
  - No list file is shared, since two plugins' after-call handlers run in no fixed order.
- Where it does not look:
  - two repos alone, the one the call began in and the one it ended in: a write in a third repo is not seen;
  - a file git ignores, but the two `.workkit` files above, which get the checks, and the entries at the top of `.workkit/`, which get only the notice;
  - a file the call wrote and committed in the same call, since git's own hooks judged that commit;
  - and who wrote a file: one another writer changed during the call's window (a parallel agent, the owner) is named too.
- The logic is `scriptWriteGuard(facts)` in `hooks/mods/script-write.js`, a member of `POST_BASH_GUARDS`, answering `{ context }` or null, never `{ deny }`.

### `safety:proof-guard`: the gh shim

- Runs in the `gh` shim, on the call itself (`workflow/identity/gate.js`, `workflow/README.md`), where `sessionJudges` holds for the cwd's git toplevel.
  - It reads the call's expanded argv, the shim's cwd and the repo the shim resolved (`WORKKIT_GATE_REPO`).
  - So every `--repo` spelling and every directory change are already resolved.
- It judges these calls:
  - `gh issue edit` adding `status:qa` or `status:complete`;
  - `gh issue close`;
  - a `gh api` PATCH, POST or PUT to `repos/<o>/<n>/issues/<N>` or its `labels`, whose `-f`/`-F` fields add those labels (`labels[]=`) or set `state=closed`, on the endpoint's own repo.
  - `state_reason` `not_planned` or `duplicate` is the close that proves nothing.
- A block exits the call 1 before the real `gh` runs, its text on the call's stderr.
- A pass lets the call run and writes the guard's notice, when it has one, on the call's stderr, a line each.
  - This is what `workflow/githooks/judge.js` does for the git hooks.
- Blocks `gh issue edit <N> ... --add-label status:complete` and `gh issue close <N>` when one `gh issue view <N> --json comments` finds no comment whose line starts `Proof:`. The rule is the spec's (§ The proof): a missing proof is a hard gate, not a note at ship time.
- Two closes pass: `--reason "not planned"` (`-r` is the same flag) and `--duplicate-of <M>`. Nothing was built on either, so there is nothing to prove. Every other label flip but the qa one below, and every read, is untouched.
- The issue is read from every positional argument (`classify` in `workflow/identity/gate.js`): a bare number or `#N` wherever it sits among the flags, and an issue URL.
  - A flag takes the next word as its value unless gh gives it none, so `--milestone 12 ... 14` reads only #14.
  - The resolved repo rides the read, so a cross-repo flip is judged against its own issue.
  - The view runs from the shim's cwd with a 600-second `timeoutMs`.
- Fails open, out loud: a view `gh` cannot give (no `gh`, a non-zero exit, an answer that does not parse) lets the call go ahead, its line carried at the head of any block that follows, else on the call's stderr.
- The flip to `status:qa` reads the records of the touched test files, once per call, in the repo the flip names, and runs no test.
  - A flip on the cwd's own repo (the resolved repo is its origin, owner/name, any letter case) is checked in the cwd's repo.
  - One on another repo is checked in that repo's folder on this machine's roster. Its base, touched list and records are all keyed on that folder.
  - The roster read is `rosterPath` in `hooks/mods/optin.js`, the rule the `gh` shim's bot check reads the roster by too.
    - It takes the enabled entries of `~/.workkit/.repos.json` whose origin is that slug, any letter case.
    - A declined entry never matches.
  - A repo the roster does not hold, or holds as declined, is not a yes. So its flip is not judged, as no hook judges such a repo.
- The touched list is the working diff at the repo root plus the committed leg below, deletions excluded.
  - The working diff is `git diff HEAD --name-only --no-renames -z` and `git ls-files --others --exclude-standard -z`.
  - Its two reads are `WORKING_READS` (`UNBORN_READS` with no commit) in `hooks/mods/proof-guard.js`, the reads `workingPaths` in `workflow/lib/snapshot.js` makes for the snapshot, `workkit proof red` and `workkit review covers`.
  - In a repo with no commit yet, the staged list, `git ls-files -z`, stands in for the diff against HEAD.
  - A failed `git diff HEAD` or `git ls-files` read, or one that did not start, denies the flip naming the read.
- Every test-shaped path (`*.test.*`, `*.spec.*`, `*_test.*`: `isTestName` in `hooks/mods/test-reminder.js`) counts, whatever its extension.
- A file's package is the nearest folder at or above it, short of the root, whose `package.json` declares a test script.
  - It is found by `testPackageDir` in `hooks/mods/suite.js`.
  - A file in no such folder is the root's, `.`.
- The flip passes when either of these holds:
  - the suite record holds this tree, since a green whole root run covers every package (`suiteProved`);
  - the package record holds a line `<id> <pkg>` for every package that owns a touched test file, each on that package's own id (`pkgProved`).
- Each package must hold its own line: the root's `.` never covers a nested package's file, nor a nested package's line the root's.
- A package with no line blocks the flip, listing each such package with its touched files as a hint, never a ready command.
  - The block asks for that package's own tests: `npm test -- <files>` run from its folder, with the paths in the form its runner takes.
- A repo can declare the packages whose proof is the root run alone: `.workkit/settings.json` takes `"proof": { "rootOnly": ["packages/backend"] }`.
  - The values are folders relative to the repo root, `.` for the root.
  - They are read from the merged settings once per check (`loadSettings`, the kit's default `null` declaring nothing).
  - At the qa flip a declared package needs no package record: it is skipped, while every other package keeps its line.
  - A value that is not an array of strings is named under a block, and the check runs as if nothing were declared.
  - A repo settings file that adds nothing, or a value of its own or under `proof` that the merge set aside, is named the same way (`settingsFaults`).
  - The declared package's proof is still the root `npm test` before the commit.
  - The full-suite hold on that run (`suiteHold` in `workflow/lib/hold.js`) is unchanged.
- The guard writes no record: npm's script shell (`workflow/script-shell.js`) writes the package record for every green `test` event but the bare root run, on the package's own id, unless `CI` is set or the runner's `--filter` left cases out (spec § The proof; the record's lines, its lock and its writer `writePkgRecord`: `workflow/README.md`, the `lib/records.js` entry).
  - The guard reads it at `pkgMarkerPath` in `hooks/mods/markers.js`.
- A package's id is the working tree less the workspace members it neither is, holds, sits in, nor depends on, directly or through other members.
  - A member whose folder holds a kept member's folder is kept too.
  - The read is `workflow/lib/workspaces.js`. It reads the root `package.json` `workspaces` and each member's dependency fields, as the publish plan does.
  - The dependency fields are `dependencies`, `devDependencies`, `peerDependencies` and `optionalDependencies`.
  - Each of these keys the package to the whole tree:
    - `.`;
    - a repo with no `workspaces` field;
    - anything the publish plan refuses (a pattern it does not expand, a `package.json` that does not parse), with one stderr line in the plan's own words.
  - So a package's record dies when its own files, a member it depends on, or a file outside every member changes.
  - A repo with no workspaces keys every package to the whole tree.
- The guard hashes each package's id as the writer did before it reads, through `node workflow/lib/tree-hash.js <root> [<pkg>]` with a 600-second `timeoutMs`, no bash started.
  - The root's `.` is hashed on the whole tree.
  - It runs with the variables the gate read (HOME, PATH and TMPDIR among them), under the gate's own Node (`workflow/lib/io.js`), whatever node PATH holds.
  - An edit voids only the records of the packages that can see it. An edit undone byte for byte is the recorded id again.
  - A tree that cannot be hashed blocks the flip, naming the cause.
- A package with no line whose own id the child still keyed to the whole tree gets one sentence after the block's head.
  - That sentence is its `workspaces:` stderr lines, in order, as they are (`note` of `treeHash` in `hooks/mods/suite.js`).
- A file under a `test`, `tests` or `__tests__` folder that is not test-shaped (a helper such as `test/lib/harness.js`, a data file) is never required.
- Nor is a test file the root owns while the root has no test script, since no `npm test` there can record a run.
- The committed leg reads the commits since `origin`'s default branch, else since this branch's upstream.
  - With neither, or when HEAD shares no merge base with it, that leg reads nothing.
- The check's one skip is the committed `proof.rootOnly` declaration above, which names a package rather than skipping the check; no env var turns it off. What a package's `npm test` proves is that package's runner's to define; a layer skipped on purpose is recorded in the `Proof:` line for the reader, naming the layer and the reason, and is never handed to the guard.
- The third stage of the same gate is `safety:commit-gate` check 6, the `Fixes #N` trailer, which reads the same pattern. The pattern's homes change together: `PROOF_RE` in `hooks/mods/proof.js` (this guard's `viewHasProof`, and the ship's read in `workflow/ship/items.js`), and `PROOF_LINE` in `tower/api/server/validate.js` and the dashboard's `libs/tower/github/writes.js`.
- The tower Board's own move of a card to Complete applies the same gate off the same read, on both of its write paths; the one difference is that a read the board cannot make refuses the move, where this guard lets the call go ahead. Detail: `tower/README.md`.
- The logic is `proofVerdict({ steps, cwd, repo, facts })` in `hooks/mods/proof-guard.js`.
  - It takes one step `{ sub, number, add, remove }` per issue, and `repo` '' for the cwd's.
  - `facts` is `{ root, issueView, touched, packages, suiteRecord, packageRecord, treeId, pkgTree, roster, rootOnly, settingsFaults, slugOf, toplevel, baseless }`.
  - The qa facts may be async functions of the repo root.
  - `proofFacts` builds them from the gate's reads (`workflow/lib/io.js`), each gathered only when the qa check asks, once per root.

### `safety:spec-guard`: the gh shim

- Runs in the `gh` shim, on the call itself (`workflow/identity/gate.js`), where `sessionJudges` holds for the cwd's git toplevel.
  - It judges a `gh issue edit` whose `--add-label` values add `status:specced`, read off its expanded argv.
  - Its issue is read from the shim's cwd on the repo the shim resolved.
  - A `--body`/`--body-file` on the same call blocks as below.
- A block exits the call 1 before the real `gh` runs.
- A pass that failed open says so on the call's stderr, a line each.
- Matches `gh issue edit <N> ... --add-label status:specced`, the label read whole from each comma list (`--add-label=status:specced`, `priority:high,status:specced`).
  - A `--remove-label status:specced`, a body that names the label, and every other call pass untouched and read nothing.
  - The issue numbers and the repo are the gate's `classify` reads, the ones `safety:proof-guard` judges by. So a cross-repo flip is judged against its own issue.
- Reads the issue once, `gh issue view <N> --json body`, from the shim's cwd, and takes the `## Spec` section: the text from that heading to the next `## ` heading outside a code fence, or the end, CRLF read as LF.
- Passes when the section's non-blank text is exactly `None needed: small item.`, or when it holds a `### Contract` heading (`specOk` in `hooks/mods/spec-guard.js`). The Contract's shape (Files, Names, Cases) is the spec's: `docs/project-state.md` § Specs. A `### Contract` outside the Spec section does not count.
- Anything else blocks, a body with no `## Spec` section included, with one line that leads with `BLOCKED this flip`, names the issue, and asks for the Contract's three parts or the small-item line before the flip.
- A flip whose call also edits the body (`--body`, `-b`, `--body-file`, `-F`) blocks before any read, with one line that leads with `BLOCKED this flip` and says to edit the body in its own command first, since the read would judge the old body.
- Fails open, out loud: a view `gh` cannot give (no `gh`, a non-zero exit) or a body that does not parse lets the call go ahead, one line on its stderr naming the issue and why.
- The tower Board holds the same rule on its drag to Specced, in both move twins.
  - The twins are `specOk` in `tower/api/server/validate.js`, restated in the dashboard's `libs/tower/github/writes.js`.
  - One difference: a body the board cannot read refuses the move, where this guard lets the call go ahead.
  - The rule's three homes (`specOk` in `hooks/mods/spec-guard.js` and the two `specOk` copies) change together, the two headings and the small-item line alike.
  - The bodies in `test/tower/spec-bodies.js` hold the two `specOk` copies to one answer.
  - Detail: `tower/README.md`.
- The logic is `specVerdict({ steps, cwd, repo, facts })` in `hooks/mods/spec-guard.js`, one step `{ sub, number, add, remove, body }` per issue (`body` when the call also edits the body), `facts` `{ issueView }` (`specFacts` builds it), `issueView(n, repo)` gh's view or null.

### `safety:findings-guard`: the gh shim

- Runs in the `gh` shim, on the call itself (`workflow/identity/gate.js`), where `sessionJudges` holds for the cwd's git toplevel: a `gh issue create`'s `--title`/`-t` value as gh receives it, the settings read from the shim's cwd. A block exits the call 1 before the real `gh` runs.
- Makes the off default of `findings.file` hold on the ship path.
  - A `gh issue create` whose title starts `review notes from` (the ship's review-notes issue, `skills/ship/SKILL.md` step 3.2b), letter case ignored, bounces while the setting reads anything but `true`.
  - The setting is `findingsOn` in `hooks/mods/settings.js`: the repo's `.workkit/settings.json` at the shim's cwd's root over `~/.workkit/settings.json`.
- The bounce names the route (`findingsRoute`), the findings said in chat under 🧭 Findings for the owner to answer file or drop, and the toggle: `findings.file: true` in the repo's `.workkit/settings.json` or `~/.workkit/settings.json` turns filing on (`docs/project-state.md` § How big is one issue).
  - It also names the owner's own order to file in a message, which opens one create for each filing ordered (the pass, below).
- The title is the `--title`, `--title=` or `-t` value in the call's argv, as gh receives it, so its quoting, escapes and substitutions are already resolved and a body naming the phrase is data.
- Everything else passes silently: another title, a title where the phrase is not at the start, a `gh issue comment` or `edit` carrying it, and any create while the setting reads `true`.
- The pass: a `file` grant lets the blocked create through while the setting is off, and the create uses it up (the grant rules: § `safety:owner-pass`).
  - The pass is the session's file `markers/claude-findings-pass/<session>` (`passPath`, § Platforms).
  - On every call with a create step the gate first asks `findingsPassOf(facts)` in `hooks/mods/findings-guard.js`, whether the pass of the call's `CLAUDE_CODE_SESSION_ID` holds a `file` line, then calls the verdict once; a held `file` drops its block. No session id (nothing read), no file or a pass with no `file` line keeps it.
  - What uses the grant up is § `safety:owner-pass`'s rule; the mechanism is `spendFindingsPass(facts, needed)`, one `file` line removed through `editPass`, and a pass it cannot write refuses the create with its own line naming the path.
    - `needed` is whether the grant dropped the verdict's block for this create; the gate passes true only then.
    - A needed grant whose edit removed no `file` (another call at the same moment used it) refuses the create: another call used the grant first, so no file grant is left. Unneeded, nothing written is no refusal.
  - The refusal ends with the ship guard's hint: the word alone on its line always opens it.
  - The pass is no forgery check: it is a file under `~/.workkit/markers/` an agent could write, as it could the review and triage markers. It stops an agent drifting into filing.
- The logic is `findingsVerdict({ steps, cwd, repo, facts })` in `hooks/mods/findings-guard.js`, one step per issue, a create's `{ sub: 'create', number: null, add, remove, title }` carrying its title.
  - `facts` is `{ route }`, the `findingsRoute` answer (`findingsRouteOf` reads it for a folder); the filing route is the on answer.

### `workflow:snapshot`: classic.PostToolUse and classic.PostToolUseFailure (Bash)

- Takes the snapshot `workkit proof red` runs against ([`agents.md`](agents.md) § Crew sizing).
  - After a Bash call whose `gh` write moved an issue to `status:building` (the claim in `skills/feature/SKILL.md`), it copies the whole repo folder.
  - The copy goes to `tree/` in the repo's snapshot folder, `~/.cache/workkit/snapshot/<sha1 of the repo root>` (`snapshotPath` in `hooks/mods/snapshot.js`), outside every repo even when `~/.workkit` is a link into one.
    - Its base, the snapshot home `snapshotHome`, is `snapshot/` in the kit's cache folder (`cacheDirOf`), beside the proof copies (`~/.cache/workkit/proof`). `HOME` moves it; `WORKFLOW_HOME` does not. A tree copy leaves it out by that one name.
    - The key is the SHA-1 of the root as git's top level spells it, the root the hook hands the command and `workkit proof red` reads.
  - Gitignored files are included.
  - Left out: `.git`, each package's `node_modules`, the snapshot home when the repo holds it (a repo at `$HOME`), and the kit home's markers folder and git-ignored paths (when the repo holds the kit home).
- The take does not check whether the tree already holds changes, so a claim over work already in the tree snapshots that work.
  - A green proof from that snapshot says so in one line before its verdict, naming each named path the snapshot's `paths` held.
  - `workkit proof red --head` proves red against the last commit and reads no snapshot ([`agents.md`](agents.md) § Crew sizing).
- It reads the gh journal lines the call left, each `{ ms, verb, sub, repo, numbers, add, remove, cwd, session }`, never the command text. The post-call row states the read. On the opt-in, it follows § Where every hook stands down, the Bash call that already ran. So a claim in another opted-in repo is read, whatever `cd`, subshell or script led there.
- The read crosses sessions: a line another session's `gh` write left during the call is read too.
  - Two sessions in one repo already read each other's lines this way.
  - `workflow:batch` reads them too, each under the session that made its `gh` call, the line's `session` (§ `workflow:batch`, feed one).
  - A repeat mirror sets the same label.
  - A repeat claim after the first take finished keeps the snapshot (the re-claim rule below).
  - One that lands while the first take still copies starts a second take.
  - The take's race rule decides which copy stays: the second to move in records its numbers on the winner (`take` in `workflow/lib/snapshot.js`).
- Beside the copy it records `head` (the HEAD it was taken at, one sha line), `paths` (the working-change list at that moment, NUL-separated, as `workingPaths` reads it) and `issues` (the claimed issue numbers, one a line).
- One snapshot per repo. A claim while it is live adds its issue numbers and leaves the copy alone. A snapshot whose recorded issues have all left `status:building` is stale, and a claim of a number it does not record replaces it; a claim of a number it already records keeps it, stale or not, so a re-claim after a block never swaps in a tree that already carries the edits.
- A release is the flip that ends the work: an add of `status:complete`, or a `gh issue close`.
  - On one, while a snapshot is there, it asks GitHub which issues in that repo are still at `status:building` or `status:qa`.
  - The read is `stageList` in `hooks/mods/gh.js`, one list per label, the qa list read only when none is building.
  - None left removes the snapshot.
  - A failed GitHub read leaves it, and the stale check catches it at the next claim.
- An add of `status:qa` is not a release.
  - A failed check sends the work back while the label stays at `status:qa`.
  - The fix round's verifier proves red against the same snapshot.
- Nor is a `--remove-label status:building` that adds neither (a block, a re-spec).
- Each leaves the snapshot alone and calls no `gh`, as does every call that is neither a claim nor a release.
- A snapshot stays while any issue in the repo sits at `status:qa`.
  - One whose work left qa with no journaled complete flip or close (a flip back to `status:blocked`, a close on the web, a close by a commit's trailer) stays until the next claim's stale check replaces it.
- The stale check reads `status:building` alone. So a claim made while the work waits at qa replaces the snapshot.
  - A later fix round at qa proves red against that newer one, which holds the first round's edits and not the fix.
- Only a claim of a new number replaces a stale snapshot; a re-claim of a recorded number keeps it.
- The repo is the one the journal line names:
  - the cwd's repo when the line's repo is its origin;
  - otherwise another repo's folder on this machine's roster (`rosterPath` in `hooks/mods/optin.js`), as `safety:proof-guard` finds it.
  - A repo off the roster gets one notice and no snapshot.
- Every line that claims or releases is one step, run in order.
  - So two `gh issue edit` calls in one Bash call record both numbers, and a claim in each of two repos snapshots both.
  - The notices of one call are joined into one.
- The module plans and the engine's `workflow/lib/snapshot.js` acts.
  - `snapshotPlan` reads the journal lines.
  - For the copy, `snapshotGuard` runs the command from the repo root with a 600-second `timeoutMs`, as `workflow:public-mirror` starts its Node file: `node <engine>/lib/snapshot.js take|add|stale|drop <root> [args]`, the engine `WORKFLOW_DIR` or the plugin's own `workflow/`.
  - The command runs its export of that name (`take`, `add`, `stale`, `drop`), its code passed through; a usage fault is a `snapshot:` line and 64.
  - The module writes no snapshot file of its own. The `issues` list is appended by the command, and read whole by the module for the re-claim test.
- The copy is `copyTree` in `workflow/lib/tree-copy.js`, one Node copy on every platform, a clone costing almost nothing where the file system has one: § Platforms.
- No platform copies a package's `node_modules` folder.
  - That is one beside a `package.json` git lists, tracked or untracked and not ignored, never one under another `node_modules`.
  - Red-proof's copy makes each one a real folder with its entries linked from the live repo.
  - A workspace link points at the same path inside the copy.
  - So a partial copy of a dependency tree cannot happen.
- Every other `node_modules` is data inside an ignored folder and is copied as it is, bytes and links alike.
  - So a code-signed app bundle in a download cache stays sealed.
- The take builds the whole snapshot (`head`, `paths`, `issues`, then `tree/`) in a sibling folder `<dir>.XXXXXX` and moves it into place last.
  - So two claims racing on one repo never leave a half tree under the final name.
  - A failed take removes the sibling, keeps any snapshot already there, and is a notice naming the error.
  - An old snapshot the take cannot remove is moved aside to a `<dir>.XXXXXX` sibling, named in a notice, and the new one takes its place.
  - A take ended by `TERM`, `INT` or `HUP` exits 143, 130 or 129 once its current step is done, its sibling gone.
  - Siblings older than 10 minutes, left by a take ended without a signal it can catch (a `SIGKILL`), are swept at the next take.
- The fill that turns a folder into a runnable copy is `fillCopy(src, root, dest, only)` in `workflow/lib/tree-copy.js`.
  - `dest` is filled from the folder `src`, only the named paths when any are given.
  - Each package's `node_modules` the live repo `root` holds is rebuilt as above, on every platform.
- Red-proof's copy fills from the snapshot's `tree/`.
- `workkit prove`, and red-proof's copy under `--head`, fill from the live folder, naming only its gitignored paths.
  - Both fill through `fillIgnored` (`workflow/README.md`: the `prove.js` entry, and the `proof/place.js` row's `headPlace`).
  - The fill compares link targets by real path, so the root's spelling does not matter.
- The copy's worktree is the shared pair both use:
  - `worktreeAdd(root, dest)` adds a detached worktree of HEAD with nothing checked out, tried three times against a racing add or prune;
  - `worktreeRemove(root, dest)` removes it, deleting the folder and pruning the list when git cannot.
- The other notice with no snapshot taken or dropped: a claim whose roster folder is outside any git repository. A claim made from a folder in no repository is dropped unread, so it draws no notice. A live snapshot that cannot take a later claim's numbers is a notice too. Every notice reaches Claude as context and the owner as one `$.ui.log` line.
- A failed Bash call (exit non-zero) fires `classic.PostToolUseFailure` and no `classic.PostToolUse`, so the hook runs on both, reading the journal alike: a `gh` write that landed has its line whatever the call's exit, and one that failed has none.
- Never blocks: neither Bash chain refuses, a failed copy or GitHub read included.
- The logic is `snapshotPlan({ lines, cwd, roster, slugOf, building })` in `hooks/mods/snapshot.js`.
  - `lines` is the journal lines past the mark.
  - `building(dir, repo)` is GitHub's `status:building` list, its `status:qa` list when none is building.
  - It answers a list of steps, one per line that claims or releases: `{ take, issues, repo }`, `{ drop, repo }` or `{ note }`.
  - The list is empty for a call that does neither.
  - `snapshotGuard` runs them in order.
- How red-proof builds its copy from the snapshot (HEAD checked out as its floor), its `--live` mode that swaps the snapshot's versions into the live tree instead, its `--head` form that takes HEAD's versions in place of the snapshot's, the late-claim line, and the limits each accepts: [`agents.md`](agents.md) § Crew sizing.

### `workflow:public-mirror`: classic.PostToolUse and classic.PostToolUseFailure (Bash)

- Keeps a paired public issue's label in step with its private issue (`docs/project-state.md` § Capture).
  - It acts after a Bash call whose gh journal lines (read as `workflow:snapshot` reads them) record an issue `edit` adding any `status:` label.
  - It runs the engine's `public/mirror.js` with the issues that line named, from the root of the repo the line acts on.
  - The script reads each private issue's `Public:` line and makes the public issue's `status:` label the private one's, posting nothing.
- The repo is the one the line names, as `workflow:snapshot` finds it: the cwd's when the line's repo is its origin, another repo's folder on this machine's roster (`rosterPath` in `hooks/mods/optin.js`) otherwise. A repo off the roster (the public repo itself among them) is no mirror.
- It acts only in a paired repo: one whose merged settings hold a `public` string (`rootSettings` in `hooks/mods/settings.js`, the repo's `.workkit/settings.json` over the machine's, the kit's default `null`). Everywhere else it calls nothing, and for a line adding no `status:` label it reads nothing either, returning before the roster.
- A `gh` edit that failed leaves no journal line, so it mirrors nothing; the daily heal's `mirror.js --all` sweep catches a miss.
- A mirror that fails, or a `public` key that is no slug, is one notice carrying the script's stderr, to Claude as context and to the owner as one `$.ui.log` line; never a block. A mirror that worked says nothing.
- The logic is `publicMirrorPlan({ lines, cwd })` in `hooks/mods/public-mirror.js`.
  - `lines` is the journal lines past the mark, read as `workflow:snapshot` reads them.
  - It answers `[{ dir, repo, issues }]`, one per line that mirrors, `dir` the line's cwd (the session's when the line has none).
  - `publicMirrorGuard` places each step's repo (`placeLine` in `hooks/mods/optin.js`) and reads its `public` key.
  - It then runs `node <engine>/public/mirror.js <N>...` for each, with a 600-second `timeoutMs`. The engine is `WORKFLOW_DIR` or the plugin's own `workflow/`.

### `workflow:batch`: classic.SessionStart, classic.UserPromptSubmit, classic.PostToolUse and classic.PostToolUseFailure (Bash), classic.Stop and session.end

- Keeps the batch plan, every open issue that is work to do in a stored build order: `workkit batch` and the program this hook runs write every change. All its parts log under one name.
  - The plan is the owner's display: every reply carries its `[Batch N/M <status>]` line.
  - It is the manager's order of work: every prompt names the batch the line names, what its status asks, and the batch next (the prompt's context line, below).
  - It is a direction, never a gate: no gate, guard, ship step or label waits on a batch, its number or its status.
    - It never outranks what the owner's message asks for, starts no commit, push or ship, and changes no label rule.
- **The plan file** is `.workkit/agents/batch.json` at a repo root (`planPath` in `hooks/mods/batch.js`), gitignored with the rest of that folder.
  - It holds the batches in build order: `{ "batches": [ { "name", "status", "issues": [ { "repo", "number" } ] } ] }`.
    - The order is the fill's fixed order, the manager's joins and the owner's moves ([`project-state.md`](project-state.md) § Queue semantics).
  - It holds no stage and no session: an issue's stage is its label on GitHub.
  - `status` is the batch's own: `waiting` for the owner's go, `building` or `complete` (`BATCH_STATUSES`).
    - A batch read with no valid `status` (a `parked` one, or any other value) is `waiting`; the next catch-up sets its real status.
  - It holds an open issue at `status:inbox`, `status:specced`, `status:building`, `status:qa` or `status:complete`.
    - An issue at `status:backlog` or `status:blocked`, or with no status label, leaves it (feed one and feed two, below).
  - `repo` is `owner/name`, so one batch may hold issues of several repos.
  - One plan per repo, shared by every chat there. The prompt's line and the stop check read the file from disk each time, so every chat shows the newest plan.
  - An absent or blank file is the empty plan (`planOf`). A file that is not a plan throws, since only the kit's own Node writes it: `workkit batch` and the hook's program.
  - `planOf` keeps only the fields above, so a field the plan does not define is dropped at the next write.
  - Each write is the whole file put in place by a rename, made only when its text changed.
  - An Edit or Write of it is refused (§ `safety:workkit-guard`). The verb is `workkit batch` (`workflow/README.md`, the `batch/` entry).
- **The lock**: every write of a batch plan is made under one lock, so no two writers ever overlap and no reader sees half a file.
  - It is one lock for every batch plan on the machine, `.batch.lock` in the machine folder (`planLockPath` in `workflow/batch/lib.js`), taken by `takeLock` of `workflow/lib/lock.js`.
  - `withPlanLock(fn)` in the same file runs `fn` holding it and drops it on every way out; it resolves `null` when the lock was not taken.
  - Its takers: the `workkit batch` verbs, the catch-up every verb and `workkit ship cut` run, and the hook's program.
  - It is held for moments, never across a `gh` read: a caller asks GitHub first, for every issue at once, then takes the lock, reads the plan again, applies the answers and its own change, and writes.
  - A lock not taken in time is one said line naming the lock and no write; a verb or the program's `events` then exits non-zero.
    - A catch-up that does not take the lock (a session start's or a refresh's, the one after a park or a listed claim, `workkit ship cut`'s) is one line ending `no batch plan was brought up to date`, and its caller still exits 0.
  - A read needs no lock, since every write is a whole file put in place by a rename. So the prompt's line and the stop check read the plan in the engine.
- **The program** is `workflow/batch/feed.js`, the kit's program the hook runs, never a verb. The hook writes no plan.
  - The hook runs it once from the home root, as `workflow:snapshot` runs its engine file: `node <engine>/batch/feed.js '<request>'`, the engine `WORKFLOW_DIR` or the plugin's own `workflow/`.
    - Its `timeoutMs` is the caller's: 600 seconds at a session start and after a Bash call, `READER_LIMIT_MS` (8 seconds) at a prompt's refresh.
  - The request is one JSON argument, `{ op, home, session, events? }`: `home` the session's plan's repo root (`batchRoot`), `session` the session id or null, read only by `events`.
  - `op: events` (after a Bash call): the events move every plan that lists their issue, under the lock; then each plan that lists the issue of a `park` event, or of a `claim` event it listed before the events, is caught up (feed one, below).
  - `op: start` (session start, and a prompt's refresh): the session's plan is caught up on the same path as after a park (`catchUpPlans`, feed two, below). A plan that does not read and a lock not taken are notes, and it exits 0.
    - At session start the hook writes the session's marker first, then runs `start` unless the plan reads and holds no batch: a plan that does not read still runs it, so the program says why.
    - Before it runs `start`, the hook writes the refresh marker with the time (the refresh, below).
  - The answer of either op is `{}`, or `{ "notes": [...] }` when the run has lines the owner should see (a roster that does not parse, each line of a catch-up); the hook shows each note as one `$.ui.log` line starting `workflow:batch`.
  - The answer is one JSON line on stdout, and each line the program says goes to stderr after `batch:`.
  - It refuses a home that has not opted in: one line, exit 1, nothing made or written there. A request that does not read is its usage line and exit 2.
  - A run that exits non-zero, cannot start, answers no JSON or passes its limit is one `$.ui.log` line for the owner: `workflow:batch: the plan was not updated (<the program's last stderr line>)`.
    - Nothing of it throws into the hook's step.
- **The refresh**: a prompt brings the plan up to GitHub when the last refresh is more than ten minutes old, so a label changed on GitHub's site shows with no new session.
  - The refresh marker (`batchFreshPath(root, home)` in `hooks/mods/markers.js`, one per repo root) holds the time in milliseconds the hook last started `start` for that plan, at a session start or at a prompt.
  - A prompt, after the session's marker, runs `start` when the plan holds a batch, a complete one included, and the refresh marker is absent, unreadable or more than `REFRESH_MS` (600000, in `hooks/mods/batch-hook.js`) older than the prompt's time.
    - It writes the marker with the prompt's time first, so a chat's prompts close together run it once.
    - Two chats of one repo may each run it; the second finds nothing to change.
    - It waits for the run up to `READER_LIMIT_MS`, in `hooks/mods/owner-reader.js`, the limit of the prompt step's owner-word read, then reads the plan again: the prompt's line is the plan as the run left it.
    - A run that fails or passes the limit is the program's one owner line (above), and the prompt's line is the file as it stands. Nothing is started and left running.
    - The run's notes are owner lines, as at a session start.
    - So a plan whose last issues shipped empties with no new session.
  - A prompt with an empty plan, or with a marker inside ten minutes, runs nothing and writes no marker; with an empty plan it reads no clock.
  - The time is the engine clock's (`now` in `hooks/engine.js`, handed to the gatherer as `io.now`). No timer: nothing runs while no prompt comes.
- **The session's plan** is the plan of its project root's repo, wherever its shell stands: `batchRoot` in `hooks/mods/batch-hook.js`, the repo root of `sessionRoot`, when that repo opted in.
  - The session's marker, the batch home (`batchHomePath`, § Platforms), holds that root and a newline, so `workkit batch` run from any folder of the session finds the plan.
  - The hook writes the marker whenever it is missing or holds anything else, at session start and at each prompt.
  - The session's end ends it by writing it empty, and an empty marker reads as none.
  - A verb run outside a session, or with no marker, acts on the plan of its own folder's repo.
- **The rules** (`planAfter(plan, event)`): an event is `{ repo, number, kind }`, `kind` one of `claim`, `leave`, `park`.
  - A claim of an issue no batch lists is a new last batch of its own at `building`, named by the issue (`<name>#<n>`). It never joins another batch, and a claim of a listed issue changes nothing.
  - A leave takes the issue out, and a batch left empty goes with it.
  - A park changes no plan: it is what makes the program run a catch-up.
- **Feed one, the journal**: the guard last on the chain after a Bash call (`batchGuard`, the last of `POST_BASH_GUARDS`).
  - Its events are the call's gh journal lines (`journalEvents(lines)`), by an `edit`'s first added `status:` label: `status:building` a claim; `status:backlog` or `status:blocked` a leave; `status:qa` or `status:complete` a park.
  - A `close` is a park too. Any other line is no event, a `status:inbox` or `status:specced` one among them.
  - A line naming no repo is placed as its siblings place one (`placeLine` in `hooks/mods/optin.js`), its folder the call's when it names none, and takes that folder's origin.
  - The guard hands the call's events to the program's `events` once, with the chain's session and the home root; the program moves the plans under the lock.
  - Then the program catches up each plan that lists a park's issue, or a claim's issue it listed before the events (feed two): GitHub asked with no lock held, then the lock. Any other journal line asks GitHub nothing.
    - So a `status:building` on an issue of a waiting or complete batch sets it to `building` in the same call. A claim of an issue no plan listed is placed with no read.
  - Each event moves every plan on the machine that lists the issue: the session's own, then each enabled roster repo that opted in.
  - Each event carries the session that made its `gh` call, the journal line's ninth field, never the session whose Bash call read it.
  - A claim no plan lists is placed only by the chain of the session that made the `gh` call, in that session's own plan, the first. A claim line of another session, or of none, that no plan lists places nothing.
  - The rule that places events over several plans is one function, `plansAfter(plans, events, session)` in `hooks/mods/batch.js`.
  - It never blocks and adds no context; a failed program run is the owner line above.
- **Feed two, the catch-up**: GitHub is asked for each listed issue's state and labels, and `planCaughtUp(plan, seen)` brings the plan up to the answers.
  - An issue seen open at `status:backlog` or `status:blocked`, or with no status label, is taken out, and a batch left empty goes with it. One seen at `status:inbox` stays.
  - Then each batch whose every issue was seen closed is dropped, and the batches behind it move up one: the plan holds only open work, and its count goes down after a ship.
    - A batch with some issues closed and others open stays whole until all of it is closed.
    - A plan whose every listed issue was seen closed is emptied, so the next batch added is batch 1.
  - Then each batch's status is set from the answers (`statusBy`), in this order, so the prompt's line needs no GitHub call:
    - `complete`: every issue of the batch was seen closed, or open at `status:qa` or `status:complete`;
    - `building`: an issue of the batch was seen open at `status:building`, or the batch was `complete` and an issue was seen open at `status:specced` or `status:building`;
    - `waiting`: the batch was `complete` and an issue was seen open at `status:inbox`, so a reopened issue sent back for triage is not skipped;
    - any other batch keeps the status it had, so the owner's go is kept: a building batch never falls back to `waiting`.
  - A batch that loses every issue is removed, whatever its status, and the batches behind it move up one.
  - An issue GitHub could not read keeps its batch as it is: a batch holding one is not set `complete` or dropped, and keeps its status unless another of its issues sets it `building` or `waiting`.
  - The catch-up never fills the plan: only `workkit batch fill` does (below).
  - GitHub is asked first, with no lock held; then, under the lock, the plan is read again and the answers applied to it.
  - It runs at session start and at a prompt's refresh, the program's `start`, for the session's plan; on every `workkit batch` call, for the plan it acts on, written only by a call not refused (the verbs, below); after `workkit ship cut` finishes a release, for every plan on the machine; and after a Bash call with a park or a claim of a listed issue, for each plan listing it.
  - A limit, taken on purpose: an answer read in the same seconds another chat moved that issue back to a label the plan holds can take the issue out. The issue stays out until `workkit batch add` or `fill` enters it again, or until it leaves and is claimed again.
  - Every plan on the machine is each enabled roster repo that opted in, in feed one and in `workkit ship cut`'s catch-up.
    - The walk is `rosterRoots` in `workflow/batch/lib.js`, through `enabledRoots` in `hooks/mods/optin.js`, the one home of the enabled roster repos.
    - A roster that does not parse adds no plan. In the program's `events` it is one note, and the home plan still moves; in `workkit ship cut`'s catch-up it is one said line, and no plan is brought up to date.
  - At session start, at a prompt's refresh and after a Bash call, each line of the catch-up is a note, one `$.ui.log` line for the owner starting `workflow:batch`.
  - The verb says one line per unread issue, naming the remedy `workkit batch remove <owner/name>#<n>`, which works from any folder.
  - Every read is `gh issue view <n> --repo <owner/name> --json state,labels`, every issue asked at once (`ghViewAsync` in `workflow/public/lib.js`), each bound by the one constant `GH_TIMEOUT_MS`, 5000 ms, in `hooks/mods/gh.js`.
    - A read past the bound is a read that failed. No read happens under the lock.
- **The line** is `[Batch N/M <status>]` (`batchLine(plan)`), for example `[Batch 2/8 building]`: N the batch the line names, M the number of batches, the status that batch's.
  - The batch in hand (`currentIndex(plan)`) is the first batch at `building`, else the first batch not complete.
    - So after `workkit batch go 3` alone the line is `[Batch 3/8 building]`, even while batch 2 waits.
  - The line names the batch in hand, or the last batch when every batch is complete (`lineIndex(plan)`): then N is M and the status is `complete`.
  - It prints whenever the plan holds a batch. Only an empty plan has no line.
  - It is the same line in every chat of the repo.
- **The next batch** (`nextIndex(plan)`) is the first batch behind the one in hand at `building`, else the first behind it not complete; with none, or no batch in hand, there is none.
- **The prompt's context line** (`contextLine`), at every prompt while the plan holds a batch, is the handler's last context. It says, in order:
  - the batch the line names: `workkit batch: [Batch N/M <status>] <name>: <issue>, ...`, each issue as `<name>#<n>`, no stage;
  - what its status asks:
    - a building batch: `It is the batch in hand: build its issues in parallel groups and park them together.`;
    - a waiting batch: `It waits for the owner's go (workkit batch go <n>): build none of it before then.`;
  - then the next batch, in the same form: `Next: [Batch N/M <status>] <name>: <issue>, ...` and a full stop, or `No batch behind it is left.` with none;
  - with every batch complete, `Every batch of the plan is complete.` in place of the two above;
  - then the instruction: `Put [Batch N/M <status>] on its own line at the top of your reply, under the stamp line when your output style opens with one.`
  - It tells the manager to build a building batch and to wait on a waiting one; only the owner's go starts a waiting batch ([`agents.md`](agents.md) § Batches).
- **The stop check** (`stopBlock`), at the manager's stop: a final reply (`last_assistant_message`) that does not hold the plan's line is sent back once, the reason naming the line.
  - It checks whenever the plan holds a batch, a plan whose every batch is complete included.
  - Its block joins the other Stop blocks, last.
  - A stop already continued (`stop_hook_active`, read by `stopContinued`), an empty plan, and an event with no final reply pass.
- **The session's end** (`session.end`): the hook ends its marker, written empty, and starts no program.
  - In a repo that has not opted in it writes one `workflow:batch` line in the hooks log and touches no marker.
- **The gate**: a repo that has not opted in is never read or written; every part stands down when the repo of the session's project root has not (§ Where every hook stands down), and `workkit batch` refuses in one.
  - Its fire in the hooks log is `run` or `stood-down` by that gate. On the chain after a Bash call the chain's verdict stands for it, and the guard stands down inside.
- Where it does not look: a flip that left no journal line on this machine (one made on the web, by a commit's trailer, or on another machine) moves the plan only at the next catch-up.
- **The verbs** are `workkit batch show`, `add`, `remove`, `fill`, `move` and `go`, each bringing its plan up to GitHub first (feed two).
  - A call writes the plan its change answers; with none, the caught-up plan only when it exits 0 (`settle` in `workflow/batch/lib.js`).
    - So a refused call writes nothing, its catch-up included: the plan file stays as it was.
  - They are the `verbs` of `batch`'s entry in `COMMANDS` (`workflow/workkit/command-list.js`), which the command's route reads.
  - `show` prints one line per batch, `<n> <name> [<status>]: <issue> <stage>, ...`, then the `[Batch N/M <status>]` line (`batchLine`, the batch the prompt's line and the stop check name); an empty plan is `batch: no plan`.
    - Each stage is the one GitHub answered in that call (`seenStage`): `closed`, the status label without `status:`, or `?` for an issue not read.
  - `add <issue>... [--batch <n>] [--name <words>]` (`admit(plan, issues, target)`) puts issues in a new last batch at `waiting`, or in batch n, each judged by GitHub's labels; one refusal refuses the call, and nothing is added.
    - It prints `batch <n> <name>: <issue>, ...` for the batch the issues are in.
    - An issue the plan holds in another batch moves into batch n with `--batch <n>`, and a batch it leaves empty is dropped.
    - Refused: a closed issue, one at `status:backlog` or `status:blocked`, one with no status label, and one the call names twice.
    - Refused too: one the plan holds, with no `--batch` or with `--batch` naming the batch that holds it (`batch <n> holds it already`).
    - Refused too: `--batch <n>` for a batch the plan lacks or a complete one (`batch <n> is complete`), and `--name` with `--batch`, since a batch keeps its own name.
    - A failed read refuses the call only for an issue it adds; a listed issue its catch-up could not read keeps its batch as it is and is said.
    - The same call's catch-up then sets the batch's status like any other, the added issues' answers with the listed ones: a batch whose issue is already at `status:building` is `building`, one whose issues are all at `status:qa` is `complete`.
  - `remove <issue>...` takes issues out of the plan, a batch left empty with them; an issue the plan lacks is said and passed over.
    - The next `workkit batch fill` adds an open issue again: what keeps an open issue out of the plan is `status:backlog` or `status:blocked`.
  - `fill [<owner/name>...]` (`planFilled(plan, open)`) appends each open issue the plan lacks, at a stage the plan holds, as a new last batch of one at `waiting`, named by its short form.
    - It lists every open issue of this repo (the plan root's origin) and of each named repo, every list at once with no lock held (`askOpen` in `workflow/batch/lib.js`).
      - Each list is `gh issue list --repo <owner/name> --state open --json number,state,labels --limit 1000` (`ghListAsync` in `workflow/public/lib.js`), bound by `GH_TIMEOUT_MS`.
    - The plan root's own repo is listed first, in its own spelling; a named repo is stored in lower case, and a repo named twice in any letter case is listed once.
    - The order is fixed: `priority:high` first, then no priority label, then `priority:low`; inside one priority by repo (`owner/name`, letter case ignored, A to Z), then by number.
    - No model is asked: the same board gives the same plan, and a second fill on the same board adds nothing.
    - The same call's catch-up then sets each new batch's status, so an issue already at `status:building` makes a `building` batch.
    - It prints `batch <n> <name>: <issue>` per batch it added, or `the plan holds every open issue`.
    - One list that fails refuses the call: `GitHub could not list the open issues of <owner/name> (<reason>), so nothing was added`, nothing written, exit 1.
    - Refused the same way: a named repo that is not `owner/name` (`<arg> is not a repo: use owner/name`), and a plan root with no origin (`<root> has no origin, so fill cannot list this repo's issues`).
  - `move <n> <place>` (`planMoved(plan, n, place)`) puts batch n at a place, a number or `last`, the batches between shifting one, and prints `batch <place> <name>: <issue>, ...`.
    - A complete batch may move. A batch put at its own place changes nothing and exits 0.
    - A batch or a place the plan lacks refuses the call, naming the number and the plan's count, and nothing is written; a place that is neither a number nor `last` is the usage line, exit 2.
  - `go <n>...` (`planStarted(plan, numbers)`) is the owner's go: each named waiting batch is set to `building`, and `batch <n> <name>: building` printed for each.
    - A named batch already building or complete is said, `batch <n> is <status>, so the go changes nothing`, and passed over, exit 0: running it twice equals running it once.
    - A number the plan lacks refuses the call, and nothing is written.
    - The manager runs it on the owner's go, never ahead of it ([`agents.md`](agents.md) § Batches). No hook guards it: the plan stays a direction.
  - The usage lines: `usage: workkit batch fill [<owner/name>...]`, `usage: workkit batch move <n> <place>`, `usage: workkit batch go <n>...`.
- The logic is plain functions in `hooks/mods/batch.js`, with no read, no write and no clock: the rules, the catch-up, the line, the add, the fill, the move, the go and the stop's block above, and `batchRefusal`, the one range check of a batch number (`add --batch`, `move`, `go`).
  - `hooks/mods/batch-hook.js` holds the gatherers: `batchRoot`, `batchStartGather`, `batchPromptGather`, `batchGuard`, `batchStopGather`, `batchEndGather` and `REFRESH_MS`. They read the plan, run the program and write no plan.
    - Their two writes, the session's marker and the refresh marker, go through `ioLoud`; a failed write of either is one `$.ui.log` line for the owner, starting `workflow:batch` and naming the path.
  - The verbs' and the program's reads, writes, lock and catch-up are `workflow/batch/lib.js`.

### `safety:vendor-guard`: tool.call (Edit/Write)

- Blocks edits to generated, vendored, and gitignored files, the mechanical half of "edit the SOURCE, not the output":
  - a `node_modules/`, `vendor/` or `.bundle/` segment;
  - a `dist/` or `build/` directly under a package root;
    - A package root is the repo root or a folder holding a `package.json`.
    - A folder that is not there cannot be disproved and counts as one.
    - The folders are asked from the path's root: `/`, or a drive (`D:/`) for a Windows path.
    - Deeper in a source tree the folder is source.
  - a lockfile;
  - and a file `git check-ignore` matches in the repo holding its folder.
- `_attic/` is excepted first, so an attic may hold a parked `dist/`; `.env*` and `.workkit/` after the vendor checks, so a `.workkit/` nested in installed output stays blocked.
- It judges the path as the input typed it (a relative one is the session folder's, a backslash read as a slash), never where a link leads: a workspace link `node_modules/p` into `packages/p` is still installed output, and the block names the typed path. The repo for the gitignore check is asked from that path's folder.
- It runs first in the Edit/Write chain, so its deny ends the chain before `safety:capture-guard`.
- The logic is `vendorGuardVerdict({ file, root, ignored, kindOf })` in `hooks/mods/vendor-guard.js`: `root` the repo root or null, `ignored(path)` the `git check-ignore -q` answer, `kindOf(path)` `'file'`, `'dir'` or null off `$.fs.stat`.

### `safety:issue-guard`: the gh shim

- Runs in the `gh` shim on every `gh` call it sees but `gh auth` (`workflow/identity/gate.js`), in a Claude session or not, the owner's own terminal calls included.
  - The outbound text is the call's expanded argv joined by newlines, plus the text of every body file it sends, read from the shim's cwd.
  - The body files are `--body-file`/`-F` for an issue or PR, and `--input` and a `-F` field's `@<path>` for `gh api`.
  - A body on stdin is included, since the shim hands the gate stdin as a file.
- A block exits the call 1 before the real `gh` runs, in the cloud before `rest.js`.
- Blocks a `gh` call whose outbound text carries a local `.env` value or a token-shaped string, whatever its verb: an issue or pull request write, a `gh api` call, a read alike.
- Every repo is assumed public (the spec § Issue anatomy), so it runs in every repo and outside any.
- It skips the calls whose whole job is sending a value to GitHub's encrypted store: the `secret` and `variable` verbs, and an `api` write whose endpoint is an Actions secret or variable (`/actions/secrets`, `/actions/variables`; a secret is PUT, a variable POSTed then PATCHed) (`sendsToStore` in `workflow/identity/gate.js`). Every other call is scanned.
- It names the key or the kind, never the match.
- A relative body file is read against the shim's cwd. Each pattern is tried line by line, as grep read it.
- Local `.env` values come from the shim's cwd and the repo root above it, the committed example and template variants skipped.
  - Each value is read two ways. Node's own `.env` reader (`util.parseEnv`, handed in by the gate) drops a trailing comment and reads all three quote kinds, a `\n` escape in double quotes and a quoted value over several lines.
  - Each line is read too: the whole text after `=` (trimmed, one outer quote pair stripped), and that value with its trailing comment cut (a quoted value ends at its closing quote when only whitespace or a comment follows, a bare one before the first `#` after whitespace).
  - The line reading keeps what Node's reader drops: an earlier line of a repeated key, a bare value holding `#`, a line under an unclosed quote.
- An obviously plain value never matches: under 8 characters (every boolean is), one lowercase word, a bare number or version, a local URL with no credentials.
  - Under a key naming a secret (holding `PASS`, `PWD`, `SECRET`, `TOKEN`, `KEY` or `CREDENTIAL`, in any case and anywhere in the key, so `KEYBOARD_LAYOUT` names a secret too) only the under-8 rule holds.
  - So a common word of 8 or more characters there (`API_KEY="development"`) blocks a call whose text holds it, the block naming the key.
- Nor does a value that is, ignoring case, a public GitHub name the outbound text itself names (`publicNames`):
  - an owner or repository segment of a `github.com/<owner>/<name>` URL, of a `repos/<owner>/<name>` API path or of a `--repo`/`-R <owner>/<name>` flag, in the argv or its body files (one trailing punctuation character dropped);
  - or the owner or name of the repository the shim's cwd stands in (its `origin` slug).
- The shim fetches the bot's token only after the gate has judged the call and hands it to `gh` through the environment (`GH_TOKEN`), never in argv, so a `ghs_` token written into the call is still blocked.
- The logic is `leakVerdict({ text, bodies, envFiles, slug, parseEnv })` in `hooks/mods/issue-guard.js`.
  - `text` is the action's own text, and `bodies` each body file's text it sends.
  - `envFiles` `[{ path, text }]` and `slug` (the root repository's `owner/name` or null) are the two `leakFacts` reads for a folder.
  - `parseEnv` is Node's `util.parseEnv`, handed in by the gate, since no `hooks/mods/` file imports a Node built-in. It has no default: a call without it throws, and the gate fails the call closed.
  - It scans what it is handed; the caller decides what is outbound, and the gate hands it every call.
  - A `--repo`/`-R` value is public on the next line too, as the shim's newline-joined argv spells it.

### `safety:capture-guard`: tool.call (Bash, Edit/Write, Read/Grep)

- Gates `.workkit/capture.md` in both directions: the owner's capture surface, whose one sanctioned touch is the triage drain. It sits in all three chains.
- A Read or Grep of it, an Edit or Write of it, and a Bash command naming its path need the marker the `workkit:triage` skill records, stale after 30 minutes (`TRIAGE_MAX_AGE_S`).
- The Bash half reads no command text itself.
  - The Bash handler in `hooks/register.js` makes one match: does the command contain `.workkit/capture.md`. The guard gets that answer as the boolean `namesCapture`.
  - A match outside a triage run is refused before the call runs, a read, a count and a write alike. The session-start line already says whether the file has entries.
  - A match inside a triage run passes.
  - The marker it asks for is the one of the session folder's repo.
- A write a Bash call makes without naming the path, `workkit note` among them, is reported after the call by `safety:script-write`, never refused.
- The marker is `triageMarkerPath` in `hooks/mods/markers.js`, the file `workkit triage mark` writes.
  - It is keyed to the capture file's repo root, or for a file in no repo the `.workkit` folder's parent.
  - Its age is `$.fs.stat`'s mtime against `$.clock.now()`.
- A `~/`, `$HOME/` or `${HOME}/` path resolves through `HOME`, a relative one against the `cwd`.
  - A Read, Edit, Write or Grep path is read with every backslash a slash, on every platform, so `D:\a\repo\.workkit\capture.md` is matched; a drive start (`D:/`) is absolute.
- A Grep is gated only when its path points at the file or its folder (the file present there) or its glob names it.
  - A repo-wide search stays open.
- The write and Bash blocks name where a finding goes instead, by `findings.file` read for the session's `cwd` (`findingsRoute` in `hooks/mods/settings.js`): said in chat under 🧭 Findings while it is off, the default; a `status:inbox` issue when it is on (`docs/project-state.md` § How big is one issue).
- Where it does not look:
  - a Bash command that reaches the file without spelling its path (`cd .workkit && cat capture.md`) is not matched, since the one text match stays a tripwire;
  - a Bash call is gated by the session's folder before it runs, so from a folder that did not opt in `cd <repo> && cat .workkit/capture.md` stands down;
  - a path to another repo's capture file is judged against the triage marker of the session folder's repo;
  - and a command that only MENTIONS the path (a commit message, an issue comment body) is refused like a read. The way around is a body file.
- The logic is `captureGuardVerdict({ tool, input, cwd, root, markerAgeS, route })` in `hooks/mods/capture-guard.js`, `markerAgeS` the marker's age in seconds or null.
  - A Bash call's `input` is `{ namesCapture }`. `captureGuardGuard` gathers the facts for all three chains.

### `safety:background-guard`: tool.call (Bash), classic.SubagentStop and classic.Stop

- Keeps a subagent from leaving a command running behind it, in three checks. All three log under one name.
- Every subagent is judged, not only the kit's classes: the call carries the agent's id and no class.
- At the call: a subagent's Bash call that asks for the background (`run_in_background`) is refused before it runs.
  - The refusal starts `background-guard: BLOCKED this command:` and says to run it in the foreground, with a timeout long enough to finish.
  - It runs second in the Bash chain, after `safety:capture-guard`, and gates by the session's folder like the rest of the chain.
  - The main chat's own background call is never refused: it runs a lane or a build that way (`agents.md` § Watching a run).
- The record: once the chain has answered, a subagent's call whose result carries a background task id is recorded under that agent.
  - That is a command Claude Code moved to the background at its timeout, since the guard refused the one asked for.
  - The record is the session's store, one key per task, `background:<task id>`, holding `{ agent, left }`, so two agents recording at once never overwrite each other.
  - `tool.call` carries no session id, so the store is the engine's session's (`sessionId`), the one the stop events name.
  - The main chat's own task is never recorded.
- At a subagent's stop (`classic.SubagentStop`): a task recorded under its `agent_id` and still in the event's `background_tasks` is marked left behind (`left: true`) at that stop, and the stop is sent back once.
  - The one reason names each such task by its id and description: wait for it to end, or stop it (`TaskStop`), then finish.
  - A second stop in the same turn (`stop_hook_active`) passes, and each such task stays marked.
  - The mark never waits for a second stop: a subagent that finishes through its hand-back tool ends there, and Claude Code delivers no send-back to it.
  - A recorded task gone from `background_tasks` is dropped, and the stop passes.
- At the manager's stop (`classic.Stop`): a task marked left behind and still in `background_tasks` is named once, in one line, by its id and description.
  - The line says a subagent stopped while the command ran, never that it finished, since a subagent sent back may still be waiting on it.
  - It asks the manager to stop it (`TaskStop`) or say why it runs. It joins `docs:change-tracker`'s nag as one `block`.
  - Each task named is dropped then, so it is named once; one gone from the list is dropped too.
  - A stop the hook already continued (`stop_hook_active`) passes.
  - A task the main chat started was never recorded, so it is never named.
- `session.end` drops every key with the rest of the session's store.
- Where it does not look:
  - it reads no command text, so a foreground command that searches the whole disk is not judged; that half is a rule line in the agent files (`agents.md` § Watching a run);
  - a repo that has not opted in (§ Where every hook stands down).
- The logic is three verdicts in `hooks/mods/background-guard.js`:
  - `backgroundCallVerdict({ background, agent })`, `agent` null on the main loop, answering `{ deny }` or null;
  - `backgroundStopVerdict({ owned, live, active })`, answering `{ block, left, drop }`;
  - `backgroundLeftVerdict({ left, live, active })`, answering `{ block, drop }`.
  - `backgroundGuardGuard(facts)` gathers the call's facts; `backgroundRecordGather`, `backgroundStopGather` and `backgroundLeftGather` read and settle the record.

### `safety:workkit-guard`: tool.call (Edit/Write)

- Keeps the top of a participating repo's own `.workkit/` a closed list: `settings.json`, `capture.md`, `agents/` and `logs/` (`TOP_ENTRIES` in `hooks/mods/workkit-guard.js`).
- An Edit or Write whose first part under the repo root's `.workkit/` is anything else is refused before it runs.
  - The refusal names the closed list and the two homes: `.workkit/logs/` for a log, and `.workkit/agents/` for agent scratch.
  - A set-aside folder goes in `.workkit/agents/held/<number>/`, the issue number alone, which the refusal names too.
  - A path inside a listed entry passes: `.workkit/agents/held/276/park.sh`, `.workkit/agents/session.md`, `.workkit/settings.json`.
  - A path is judged with its `.` and `..` parts resolved, as the tool will write it, so `.workkit/agents/../decisions.md` and `sub/../.workkit/decisions.md` are refused.
- An Edit or Write of a batch plan, a path ending `.workkit/agents/batch.json`, is refused too, at any depth and with no git call, since only the kit's own Node writes it: `workkit batch` and the program the `workflow:batch` hook runs (§ `workflow:batch`).
  - The refusal is `workkit-guard: BLOCKED writing <path>: the batch plan is written by workkit batch alone; run it instead of editing the file.`
  - It is `batchPlanVerdict`, local to the same file, over `planPath` alone, in `hooks/mods/batch.js`.
- A repo's own log folder joins the list: when `logs.dir` names a folder under `.workkit/` other than `logs`, its first part there passes too.
  - It is `logEntryOf` in the same file, the repo's merged settings walked by `logDirOf` (`hooks/mods/settings.js`), read only for a path the verdict refuses.
- It runs last in the Edit/Write chain, after `safety:vendor-guard`, which lets every `.workkit/` path pass, and `safety:capture-guard`.
- A path with no `.workkit` part passes with no git call.
  - Any other path's repo root and its path from there are asked of git (`git rev-parse --show-toplevel --show-prefix`) in the nearest folder that exists (`nearestFolder` in `hooks/mods/optin.js`, the climb `rootOf` makes too).
  - So a linked spelling of the repo (`/tmp`, `/var` on a Mac) still finds it.
- A Bash call cannot be refused for it, since the path is known only after the call. `safety:script-write` names such an entry after the call instead, never refusing.
- The heal removes the kit's own log names left at the top (`removeTopLogs`, `workflow/README.md` § Every heal runs).
- Where it does not look:
  - the machine folder `~/.workkit` (`isMachineFolder`), even where a repo's root holds it;
  - a `.workkit` folder deeper in a tree than the repo root (`sub/.workkit/x.md`);
  - a path in no repo, or in a repo that has not opted in (§ Where every hook stands down).
- The logic is `workkitGuardVerdict({ rel })` in `hooks/mods/workkit-guard.js`, `rel` the path from its repo root or null outside a repo, answering `{ deny }` or null.
  - `workkitGuardGuard(facts)` gathers the facts for the chain.
  - The same file holds the kit's own log names (`KIT_LOGS`, and `test.log.<digits>` through `isKitLog`), the one list the heal's cleanup and `safety:script-write`'s notice read.

### `docs:change-tracker`: classic.Stop

- Fires only at an endpoint: the Stop of a turn whose gh journal lines record an issue `close`, or an `edit` adding `status:qa` or `status:blocked`.
  - The test is `endpointTurn(lines)` in `hooks/mods/change-tracker.js`.
- The turn's lines are those the journal of the cwd's repo root (`journalFor` in `hooks/mods/markers.js`) gained since the owner prompt that opened the turn.
  - `classic.UserPromptSubmit` records `{ ms, bytes }` on an owner prompt, under the session's `turn-journal` key: the time, and the journal's length from its stat.
  - It never records on a harness frame (`isSystemPrompt` in `hooks/mods/frame.js`: a hand-back, a task notification).
  - The Stop reads past `bytes` as a tail (`journalTail`), never the journal or the transcript whole.
    - The engine's `$.fs.read` answers at most 4 MiB, so the tail is read by ranges of that size (§ The hooks module, the Bash `classic.PostToolUse` row's detail).
  - A Stop with no record (no prompt yet this session) reads no lines.
- The journal is the shim's (`workflow/README.md`, the `identity/call.js` entry).
  - So a close a script made counts, and a command that names one in its text but failed does not.
- Every other Stop is silent, however dirty the tree.
- `manager:close-guard`, on the same Stop, reads `$.session.messages()`.
- Nags about uncommitted work, keeping the issue true, promoting findings out of `.workkit/`, and unfiled captures.
  - What it nags on: uncommitted code, a `git status --porcelain` path that is not docs.
    - A `docs/` path, a `*.md`, `CHANGELOG*` or `LICENSE*` name and anything under `.workkit/` are docs.
    - A code extension wins over the `docs/` path.
  - Or unfiled entries in `INBOX.md` or `.workkit/capture.md`: a line not a heading, a quote or blank.
  - A clean tree or a docs-only change is silent, and so is a stop the turn already continued (`stop_hook_active`).
- The nag is `hooks/mods/change-tracker/prompt.md`, read from the plugin root.
  - Missing, it says so in one `$.ui.log` line and nags nothing.
- Then comes one FINDINGS line chosen by `findings.file` (`findingsOn`):
  - off, the default, says each finding outside the issue in hand in chat under **🧭 Findings** and files nothing;
  - on, files each as a `status:inbox` issue with the `Filed:` trail.
- A `PROGRESS.md` still there adds the BOARD line, unfiled entries the INBOX and SCRATCH counts.
- The answer is `{ block }`: the reason line, then the nag. It joins any block from beneath, and continues the turn on purpose.
- Once per change: it fingerprints what it nags about, as one SHA-1.
  - The fingerprint covers the status, `git diff HEAD` (`git diff` with no HEAD), each untracked file's text in path order (`git ls-files --others --exclude-standard -z`) and both capture surfaces' text.
  - It stays silent on every endpoint stop whose fingerprint is the one in `.workkit/agents/.change-tracker`.
  - The fingerprint has no clock in it, so two identical trees fingerprint alike.
- The state file is written whole through `$.fs.write`, one hex line, and only where `.workkit/` is a folder that gitignores it.
  - A repo with no `.workkit/`, or one whose `.workkit/` is not gitignored, keeps no memory and hears the nag at every endpoint.
  - Nothing is written on a stop with nothing to say.
- It reads git and files only, never `gh`: a network round trip on every stop is latency nobody agreed to pay.
- The logic is `changeTrackerVerdict({ stopHookActive, porcelain, diff, untracked, inbox, capture, previous, prompt })` in `hooks/mods/change-tracker.js`, async for the SHA-1.
  - It answers `{ block, context, fingerprint }` or null.
  - `cwd`, `findings`, `board` and `surfaces` (the two surfaces' text) shape the lines after the prompt and the fingerprint.
  - `changeTrackerGather(io, env, e, turn)` (`turn` the `turn-journal` record) asks `endpointTurn` over the turn's journal lines first.
  - Then it gathers them and writes the state file.
