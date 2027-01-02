# Project State Spec (v4): issues · workflow · attic · the global layer

> The ONE definition of how project state is captured, tracked, and cleaned across every repo.
> Provider-agnostic: GitHub Issues + plain markdown + JSON + git. Agents of any provider implement it; Claude adapters = the `workkit:triage`, `workkit:status`, `workkit:ship` skills + the `workflow:standards`, `docs:state-check`, `docs:change-tracker`, `docs:board-guard`, `docs:changelog-guard` hooks.
> **v4 is the only format. No backwards compat.** Work-item state lives in GitHub Issues.

## The model

| Job | Home | Committed? |
|---|---|---|
| Work items: capture, queue, findings, per-item decisions | **GitHub Issues** (comments carry the trail) | Cloud (the SSOT) |
| Per-repo workflow opt-in + config | **`.workkit/settings.json`** in the repo | Yes: the project's answer |
| Per-repo agent add-ons | **`.workkit/agents/<name>.md`** in the repo | Yes: the project's add-on for that agent |
| This machine's roster: the repos on it that use workkit | **`~/.workkit/.repos.json`** (`$WORKKIT_USER_DIR` overrides) | Never, in any repo. It is one developer's file on one machine, written by the engine and keyed by the repo root in git's spelling, which differs between machines, so a fresh machine starts empty and each heal adds its repo |
| Per-developer, per-session working state | **`.workkit/`** in the repo, everything but `settings.json` and the add-ons gitignored: `capture.md` is the owner's, `state/` is the agents', `logs/` is the kit's | Never |
| How the system works (doctrine, durable rules) | `AGENTS.md` + `docs/<topic>.md` | Yes |
| Shipped record | `CHANGELOG.md` + git + Releases | Yes |
| "Removed but not gone" | `_attic/`: gitignored FOLDER; evicted files keep their names (`_attic/CLAUDE.proposed.md`), harvested scraps go to topical files (`_attic/inbox.md`) with a `from <path>, <date>, <why>` header line. Attic contents are NEVER source material for doctrine. Harvest facts only from live sources | Never |

- The queue is a QUERY, never a file: `gh issue list`. Nothing about work state is stored in the repo.
  - Every kit query reads up to 1,000 issues (`--limit 1000`).
  - A filter is applied before the cap, and `gh` never says when a cap cut the answer.
- **Promotion rule**: anything durable (a finding, a decision, a blocker) is promoted to its issue as a comment the moment it exists. Beside its two committed kinds (`settings.json` and the add-ons), `.workkit/` holds only in-flight session state; it is private per developer, so nobody else ever reads it. It is a routing stop, never a destination.
- **`.workkit/` splits by owner**. Its top is a closed list of five entries, and nothing else:
  - `settings.json`, the tracked opt-in;
  - `capture.md`, the ONE owner-editable file (§ Capture);
  - `agents/`, the repo's committed add-ons, the owner's: one `<name>.md` per kit agent and nothing else ([`agents.md`](agents.md) § Personal add-ons);
  - `state/`, everything the agents maintain:
    - one work folder per piece of work, `.workkit/state/<work>/`, named in plain English (one to three lowercase words joined by `-`), which exactly one chat holds at a time ([`hooks.md`](hooks.md) § `workflow:work`);
      - it holds that work's `session.md` (§ Capture), its batch plan `batch.json` (written by `workkit batch` and the program the `workflow:batch` hook runs alone, under one lock), and any file a plugin beside the kit keeps per piece of work;
      - it also holds any scratch an agent makes for one job of that work, and each set-aside folder (a backup, a patch, the scripts that park and restore files) that work made, `.workkit/state/<work>/aside/<number>/`, the issue number alone; an agent whose chat holds no work folder takes one before it makes either;
      - a chat finds its folder through its work marker, in whichever repo the folder lives, and releases it when it ends; a hold its chat has not written for a day is released too, that chat gone;
      - a `/clear` takes back the folder the cleared session named, a forked chat takes that of the chat it came from, and a new chat holds none until its first edit or new issue; a released folder holding nothing is deleted;
      - no `session.md` or `batch.json` sits directly in `state/`;
    - the ship's progress `ship.json`.
    - The top of `state/` holds those two kinds alone: the work folders and `ship.json`.
  - `logs/`, the repo's log folder by default. The logs are the kit's own, the owner's and the agents' alike to read and neither's to write:
    - `suite.log`, a root `npm test`'s output;
    - `run.log`, a `workkit supervise` run's;
    - `test.log.<pid>`, a narrowed `npm test`'s while it runs, named by the pid of the Node process of npm's script shell (`workflow/script-shell.js`);
    - `test-run.log.<start>-<pid>`, one per test run, holding its whole output: each `npm test` the script shell ran, the root's or a narrowed one, and each `workkit prove`. `<start>` is its start in UTC (`20261204T101530123Z`), so the names sort by it;
      - A run is saved however it ends: green or red, by Ctrl-C, at a look (exit 125), with its call cut off, or under a supervisor already (`workkit supervise`).
      - A run whose call did not read its end is saved whole once `workkit watch` or a later run reads it, under the start recorded when it launched.
      - A root run's `suite.log` is copied there and stays, since the commit gate's bounce and `workkit watch` read it by name.
      - The one run never saved is a root run stopped before it launched, whose `suite.log` still holds the run before it.
      - A workspace package a root run started saves no run of its own: the root's saved run holds its output. A package run by hand saves its own.
      - Each save keeps the repo's newest 20 and removes the rest.
    - `ci.log`, the ship's CI watch's;
    - `ship.log`, the ship program's, its last line `ship: exit <code>`;
    - `ship-items.log`, `ship-plan.log` and `proof-red.log`, a repo command's plain run (`workflow/README.md` § The one command).
    - Each but the saved runs is replaced per run, and each is written there only where git ignores it, else under `~/.workkit/markers`, so a log never changes the tree.
    - `logs.dir` in the repo's settings names the folder, a path from the repo root, default `.workkit/logs`; an empty value reads as that default.
      - A repo can name its own `logs/`. An absolute value, or one that leaves the repo, stops the command with one line naming the key.
      - When `logs.dir` names a folder under `.workkit/` other than `logs`, its first part there joins the closed list.
    - The machine commands (`setup`, `update`, `doctor`, `publish`) log to `~/.workkit/logs/` instead, since they may run outside any repo.
  - Any other entry at the top is refused at an Edit or a Write by `safety:workkit-guard`, and named after a Bash call by `safety:script-write` (`docs/hooks.md` § `safety:workkit-guard`).
    - Only the repo root's own `.workkit/` is judged: never the machine folder `~/.workkit`, and never a `.workkit` folder deeper in a tree.
  - The same guard refuses a write inside `agents/` of anything but a kit agent's `<name>.md`, so a log goes in `logs/` and the agents' files in `state/`.
  - The boundary is structural rather than a convention: the owner writes `settings.json`, `capture.md` and `agents/`; the agents write inside `state/`.
    - The one file that crosses is `capture.md`, which an agent only ever CLEARS, during a triage run.
- **Participation is a tri-state, read from the repo's own settings file alone**: a yes, a no, or no answer yet.
  - A yes and a no are both committed, so each goes where the repo goes: a renamed folder, a second clone, another machine.

| Repo state | What happens |
|---|---|
| Committed `.workkit/settings.json` with `"enabled": true` | Healed as usual. This is the only yes: `enabled` defaults to `false` and is read from the repo's own file alone, never from `~/.workkit/settings.json` |
| Committed `.workkit/settings.json` with `"enabled": false` | Silent, and never asked again |
| A `.workkit/settings.json` that cannot be read: not valid JSON, not a JSON object, or a file that does not open | Off, whatever it held, and one line per session, to the owner on screen and to the agent, naming the file and the fault. A chat that moves into such a repo later gets it too, once. Nothing is written into the repo until it is fixed or removed |
| No committed file, or one with no `enabled` answer (empty, `{}`, a value that is not a boolean) | Off, and one line per session offering to enable. **Nothing is written into the repo**: no stub settings.json, no `.gitignore` line, no templates. The one exception: with `autoEnable` on, workkit sets itself up instead (below) |
| The tower clone at `~/.workkit/tower` | Silent, always. It is engine territory: never offered, never healed, never registered, and `--enable` refuses it |

- **A repo that is not a yes gets none of the hooks.** No workkit hook runs for it, the safety guards and the manager's included.
  - Five run everywhere, since they speak to the machine or the session:
    - `workflow:standards`, the source of the setup reminder and the offer line above (its own gate keeps the heal to a yes, or to a repo that has not answered while `autoEnable` is on);
    - `workflow:reload-guard`, the restart notice;
    - `workflow:crew`, the session's crew record, which the tower lists the machine's sessions from;
    - `safety:owner-pass`, the session's owner passes under the machine folder: what the agent asked the owner for, and what he granted. The guards that use them read them only for a repo that is a yes;
    - `safety:issue-guard`, which the `gh` shim runs on every `gh` call, the owner's own included, to keep the machine's secrets out of every `gh` write.
  - The guards that judge a commit, a `gh` write, a discarding `git` call or a deploy run run where the real action is visible:
    - the commit's and the push's in git's own `pre-commit`, `commit-msg` and `pre-push` hooks, on the staged tree and the message;
    - the `gh` write's in the `gh` shim, on the expanded argv;
    - the shared-tree guard's in the `git` shim, on git's real arguments;
    - the deploy's in npm's script shell, at each event of a deploy run.
    - Each rules only in a Claude session of a repo that is a yes ([`hooks.md`](hooks.md) § Where every hook stands down): the cwd's repo, and for the `gh` shim's guards the session's own project root too, whatever folder the call runs from.
    - The first three ask `sessionJudges`, which `WORKKIT_HOOKS_OFF=1` stands aside; the deploy's asks `deployJudges`, which no switch does.
  - Every Bash call's changed files are checked on disk after it runs.
  - No guard reads the text of a command the agent types. The hooks read it in two places: whether a Bash command names `.workkit/capture.md`, handed to `safety:capture-guard` as a yes or no, and the commands a grant note quotes, which open the owner's `commit`, `push` or `deploy` pass ([`hooks.md`](hooks.md) § `safety:owner-pass`).
    - npm's script shell compares the command npm itself hands it with the repo's deploy (§ Labels, the nod's deploy bullet), never what the chat typed.
  - How a hook in the hooks module finds the repo it acts on: [`hooks.md`](hooks.md) § Where every hook stands down.

- **Every heal runs.** Nothing in a repo records which heals it has had.
  - Every heal is idempotent, so each daily heal runs them all.

- Each answer is a deliberate command:
  - `workkit enable [repo]` writes the committed `{ "enabled": true }` and then heals;
  - `workkit decline [repo]` writes `"enabled": false` in the same file, every other key kept, and says to commit it, so every clone has the no.
    - In a plain folder it writes the same file there, so that folder is never made a repo. A folder in another tool's working copy, and the home folder, get the "not a git repo" line instead.
    - `workkit state` in that folder then says `disabled`, and `workkit enable` writes `true` over the no and makes no repo; a chat's first file there may make one again (below). In a plain folder nobody declined, `state` says `nogit` and `enable` gets the "not a git repo" line.
- **With `autoEnable` on, workkit sets itself up in every repo, unless its settings say `"enabled": false`.** It is `false` by default, and then nobody but those commands joins a repo.
  - The heal of a repo that has not answered writes the same committed yes `workkit enable` writes, then heals.
    - `workflow:standards` runs that heal at a chat's first message and after a call that worked in the repo ([`hooks.md`](hooks.md) § `workflow:standards`); `workkit heal` and `workkit setup` in the repo do the same, with or without a terminal.
    - It commits nothing: the new files wait for the next commit.
  - It is read from the kit's defaults and `~/.workkit/settings.json` alone (`autoEnableOn` in `hooks/mods/settings.js`), so no repo's own file turns it on.
  - **Another person's repo is an early return from this setup alone** (`setUpAnswer` in `workflow/standards/own.js`): it keeps the offer, and workkit works there as anywhere once somebody runs `workkit enable` in it, or where it already carries the yes.
    - A repo with no remote is never another person's, since a clone has one.
    - With a remote, GitHub is asked once, as the signed-in `gh`, about the repo `gh` picks in that folder. It is another person's when he is no admin of it, or when it is a fork, since a file added there would ride into his pull requests to its parent.
    - A repo GitHub does not show him is left the same way, one on another host or at a path on the disk among them.
    - No answer (offline, signed out, a refused read, no reply within `WORKKIT_GH_TIMEOUT`, 5 seconds by default) sets nothing up, and the next session asks again.
  - These keep the offer, whoever they belong to:
    - a linked worktree or a submodule, whose `.git` is a file;
    - a repo in the temp folder (on a Mac `/tmp` too), or below a hidden folder or `~/Library` (a cache, the trash, a plugin's own clone); a hidden name of its own is fine;
    - a repo inside another repo's folder;
    - a home folder that is itself a repo, since its `.workkit/` is the machine's own;
    - a repo where any branch or tag, a remote's too, holds `.workkit/settings.json` in its history: it was set up before, and the checked-out branch is only older;
    - a clone behind a default branch that holds the file, which his next pull brings;
    - and an archived repo.
  - **A plain folder a chat starts in becomes a repo first**, by `git init` when the first file is written in it, and then the setup runs in the same pass (`initFolder` in `workflow/standards/own.js`).
    - It may hold files already; nothing is staged or committed.
    - It is the folder the chat started in, never one the shell only stepped into.
    - It never happens in:
      - the home folder or one above it, and the root of a disk;
      - the home's own `Desktop`, `Documents`, `Downloads`, `Movies`, `Music`, `Pictures`, `Public` and `Videos` themselves, a OneDrive folder of the home (`OneDrive`, `OneDrive - <company>`), and the same names directly in it; a folder inside any of them is fine;
      - a folder that holds a repo: one of this machine's roster at any depth, or a `.git` in one of its folders down to four levels, hidden folders and `node_modules` passed over;
      - a working copy of another version control tool: a `.hg`, `.svn` or `.jj` in it or above it;
      - the temp folder, `~/Library`, a hidden folder or anything below one;
      - a folder whose `.workkit/settings.json` says `"enabled": false` or cannot be read.
  - To take one repo out, run `workkit decline`. Deleting the committed file alone leaves the repo with the offer, since its history holds the file.
- **A heal no person asked for writes to GitHub only where GitHub says it may** (`writesGitHub` in `workflow/standards/own.js`), whatever `autoEnable` says. It is a hook's heal, or the kit's own after a release.
  - The repo asked about is the one `gh` picks in that folder, since the labels and the issue edits land on it.
  - It gets the labels, the CI caller, the rulesets and the claim sweeps when it is not archived and either:
    - he is an admin of it;
    - or its default branch holds `"enabled": true` in `.workkit/settings.json`: a team's repo that uses workkit.
  - Any other repo, an archived one, and one GitHub does not show him get the heal's local steps alone, and the day is done.
    - So does one another person's origin or `upstream` was added to after the setup, and one whose yes is only on a side branch.
    - So does one on another host (GitLab) or at a path on the disk, with no warning. Its remotes' own addresses say so before `gh` is asked, so signed out and offline end the day too; an ssh address may be an alias for GitHub, so there `gh` says it.
    - So does every other repo of a machine with no `gh`, with a warning that says so.
  - No answer (signed out, no reply within `WORKKIT_GH_TIMEOUT`, 5 seconds by default, an error, an answer that does not read) gets the local steps too, with a warning naming the cause, and the next session tries again.
  - A repo with no origin, and a heal typed by hand, are asked nothing.
- The gitignore pattern in a participating repo is five lines, under the comment `# Workflow state (workflow spec): settings.json and the agents' add-ons are committed`: `.workkit/*`, `!.workkit/settings.json`, `!.workkit/agents/`, `.workkit/agents/*`, `!.workkit/agents/*.md`.
  - So `.workkit/agents/<name>.md` is tracked, while a subfolder or any other file there stays ignored, and `state/`, `capture.md` and `logs/` are ignored by the first line.

- **Every key has its default in the kit.** `defaults/settings.json` holds every setting below with its default value.
  - Every reader sees one merged view: the kit's defaults, then `~/.workkit/settings.json`, then the repo's `.workkit/settings.json`.
    - The merge goes key by key, the more specific layer winning.
  - A `null` in a higher layer leaves the lower layer's value.
    - So does a value that is no object where the lower layer holds an object.
  - An array replaces rather than appends.
  - A layer that is absent or cannot be read adds nothing to the view. The standards heal warns while either file has a fault, naming it: not valid JSON, not a JSON object, or a file that does not open. A blank file, or one that holds `null`, has none.
  - Most readers then skip the broken layer; five do not:
    - a chat's first message brings every fault, one `settings:` line each, so the manager tells the owner;
    - the qa flip names every fault in the repo's own file and under `proof`;
    - the token client refuses a machine file that has a fault, or whose `identity` is set aside, rather than fall back to the hosted service;
    - the hooks run nothing from a repo file that is no JSON object, and a `hooks` set aside in any layer fails the event;
    - `workkit batch add` adds nothing under a settings file that is no JSON object, or a `batch` set aside, in any layer.
  - `enabled` alone is the repo file's (the table above). `autoEnable`, `site.repo`, `identity.tokenUrl` and `proof.homeFiles` are never the repo file's.
  - The kit's defaults missing or not parsing is an error naming the file, never a silent fallback.
  - The reader: `loadSettings` in `hooks/mods/settings.js`, the one loader for the hooks module and the engine's Node alike.

- **Other systems may add their own key.** These keys belong to this spec:
  - the two top-level keys above (`enabled`, and the machine's `autoEnable`);
  - `public`, the paired public issue repo (§ Capture);
  - `proof`, its `rootOnly`: the packages the root run alone proves (§ The proof);
    - And its `homeFiles`, in your own `~/.workkit/settings.json` alone: files of your home, such as `[".tool/list.json"]`, that `workkit prove` and `workkit proof red` copy into the home a run gets, for tests that read them;
  - `tests`, its `budget`: the minutes a root run may take ([`tests.md`](tests.md) § The budget), and its `check`: the minutes between the supervisor's checks of a run ([`tests.md`](tests.md) § The checks);
    - And its `cloud`: when a long test run goes to cloud sessions, and in how many ([`tests.md`](tests.md) § A run in the cloud);
  - `commit`, its `attribution`: `true` by default, and `false` refuses a commit whose author or committer identity is Claude or whose message carries a Claude attribution line ([`hooks.md`](hooks.md) § `safety:commit-attribution`), and leaves a Claude author out of the release's thanks (§ CHANGELOG entries);
  - `decisions`, its `ask`: how often the owner is asked, `all`, `some` (the default) or `few` (§ Who decides);
  - `hooks`, the repo's own commands for the kit's events: `hooks.<event>` is an array of `{ "command": "<shell command>", "local": true|false }` entries, `local` optional.
    - Every event runs by one mechanism, a command's, a ship stage's, CI's and a cloud test run's alike (`runHooks` in `workflow/lib/hooks.js`):
      - it reads the merged settings above, and runs only where the repo's own file parses and says `"enabled": true`, so a command run outside an opted-in repo fires no hook;
      - it runs each entry in order through `bash -c` from the repo root, and the first failure stops the rest;
      - in a cloud session and in CI an entry marked `"local": true` is skipped with its `skipped: local only` line, since neither is the developer's machine;
      - each command's line is `hooks: <event> [i/n] <command>`, and a failure's `hooks: <event> <command> exited <code>`; in GitHub Actions each command's output also folds under `::group::`/`::endgroup::`.
    - Every event is `before<Name>` or `after<Name>`:

      | Source | Events |
      |---|---|
      | `setup`, `update` | `beforeSetup`/`afterSetup`, `beforeUpdate`/`afterUpdate` |
      | `publish` (the dashboard) | `beforeSitePublish`, `afterSitePublish` |
      | `brief` | `beforeBrief`, `afterBrief` |
      | `public intake`, `mirror`, `close` | `beforePublicIntake`/`afterPublicIntake`, and the same for `PublicMirror` and `PublicClose` |
      | `issue comment`, `create`, `edit`, `close`, `transfer` | `beforeIssueComment`/`afterIssueComment`, and the same for `IssueCreate`, `IssueEdit`, `IssueClose`, `IssueTransfer` |
      | `enable`, `heal`, `note` | `beforeEnable`/`afterEnable`, `beforeHeal`/`afterHeal`, `beforeNote`/`afterNote` |
      | `ship`, any stage | `beforeShip`, the program's first act, and `afterShip`, its last, once the stage asked for is done |
      | the ship's stages | `beforeCommit`/`afterCommit`, `beforePush`/`afterPush`, `beforeMerge`/`afterMerge`, `beforeRelease`/`afterRelease`, `beforePublish`/`afterPublish`, `beforeDeploy`/`afterDeploy` |
      | CI's dependency install, a cloud test run's too | `beforeInstall`, `afterInstall` |
      | a test run that started cloud sessions | `afterCloudTest` alone, once the run's branches are gone ([`tests.md`](tests.md) § A run in the cloud) |

    - The list is derived from the kit's command list (`COMMANDS`) and the ship's stages, but for the last two rows, and `defaults/settings.json` holds every event's `[]`. The read, marker, run and plan commands fire none: `ship items`, `ship plan` and `repos` among them.
    - A command's pair wraps its whole run through the one wrapper, `withHooks(root, name, work, version)`, so no command can forget it: `after` fires only on exit 0. A command's hooks belong to the repo it acts on (`enable <repo>`, `heal <repo>`).
      - A ship stage's pair wraps that stage's write, and a stage that writes nothing fires neither: a push of a branch origin already holds, a publish of versions already out. A step inside the ship (its issue close) fires the ship's events, never `IssueClose`.
      - A kit hook that starts a program by path (`workflow:public-mirror`, the daily heal, the setup `autoEnable` turns on) fires no command hooks: only a command run through `workkit` does. A plain `git commit` or `git push` fires none.
    - A failing `before` hook means the work did not run and nothing was written; a failing `after` hook is a stop, the work standing; either way the command exits 1 naming the event. A failing `afterCloudTest` is a line alone, and so is a failing install hook in a cloud session.
    - Each hook runs with six variables, every outer value dropped first, and one with no value unset:
      - `WORKKIT_EVENT`, the event, and `WORKKIT_REPO`, the `owner/name` of a GitHub origin;
      - `WORKKIT_VERSION`, the version a ship ships, set only for a ship stage or the ship's own pair on a versioned ship, so a release wait that catches up earlier versions hands each `afterRelease` its own;
      - `WORKKIT_TAG`, `v<WORKKIT_VERSION>`, and `WORKKIT_PREVIOUS_TAG`, the tag of the newest release commit in HEAD's history below it with no `Release: none`, unset on a first release.
      - `WORKKIT_CLOUD_SESSIONS`, for `afterCloudTest` alone: the ids of the cloud sessions the run started, a space between two.
      - The version a publish or a deploy reads from the tree counts only when it is semver: a tree at `next` runs its hooks with none of the three set.
      - In a shallow clone that holds no release commit below the version, the hooks first print a line saying `WORKKIT_PREVIOUS_TAG` is unset and `git fetch --unshallow` gives them the full history.
    - Every hook stays idempotent, since a rerun can run it again for the same thing:
      - a ship's rerun retries a hook its progress file records failed, and a release already out with no recorded hook runs its `afterRelease` again;
      - every next ship first runs again the `after` hooks an earlier one failed at, `afterShip` among them, of each stage it reaches and for the version they failed for, before any write of its own;
      - a `before` hook runs again at every retry of its step.
    - But for such a retry, `afterCommit` runs once, after the work commit; the release commit fires `beforeRelease` instead. `afterPush` runs once per push, twice in a versioned ship (the work push and the release commit's push), so it never assumes one run per ship.
  - `ci`, its `windows`: `false` by default, and `true` runs the repo's CI suite on `windows-latest` beside `ubuntu-latest`, read off the repo's own file alone (§ The system works without the harness).
  - `batch`, the batch plan's two caps: `maxBatches`, the most batches not complete a plan holds (10 by default), and `maxSize`, the most issues one batch holds (40 by default).
    - `workkit batch add` refuses, each time before it asks GitHub, an add that would pass either ([`hooks.md`](hooks.md) § `workflow:batch`). Each is a whole number above 0; a larger one raises its cap, and there is no off switch.
  - `snapshot`, its `keepDays`: the days the daily cleanup keeps a red-proof snapshot nobody claimed, a number above 0 (7 by default), or `false` for no age limit ([`hooks.md`](hooks.md) § `workflow:snapshot`).
  - A separate system claims a separate key and leaves them alone.
  - The one in use today is `manager`: the manager system's `mode`, model `tiers` and an `enabled` of its own, defaults in the same file.
    - It is a Claude-harness concern documented in [`hooks.md`](hooks.md) § `manager:resolver`, with no effect on the issue workflow.
  - The kit's defaults file also holds the machine's `site` options and `identity.tokenUrl` (§ The global layer).
- **Rulings split by scope**: project doctrine → `AGENTS.md`/`docs/`; per-item calls → a comment on that issue.

## Repo docs (AGENTS.md, no CLAUDE.md)

- Repo instructions live in `AGENTS.md` (provider-agnostic), and a repo carries no `CLAUDE.md`.
  - Claude Code reads `AGENTS.md` natively (v2.1.277 and later), and a project `CLAUDE.md` blocks that read.
- A new repo gets `AGENTS.md` alone.
- A repo `CLAUDE.md` is healed on contact, never by a bulk sweep, by its shape:

1. **Pointer only** (its one meaningful line is `@AGENTS.md`): delete it.
2. **Content, no `AGENTS.md` beside it**: rename it with `git mv CLAUDE.md AGENTS.md`, which keeps its history.
3. **Content beside an `AGENTS.md`**: merge it into `AGENTS.md` by hand, then delete it. Never merged automatically.

- The user-level `~/.claude/CLAUDE.md` is out of scope: it is no repo file, and Claude Code documents no global `AGENTS.md`, so that pointer stays.
  - Claude Code reads that file in every folder, and in a repo below the home folder it reads `~/.claude/AGENTS.md` by itself too, so a pointer between the two loads the rules twice there.
  - The user's `claudeMdExcludes` setting leaves the second load out, with a pattern that fits that `AGENTS.md` by its full path: `**/<homes>/*/.claude/AGENTS.md`, where `<homes>` is `Users` on a Mac and on Windows, and `home` on Linux. `~` in it is not read.
- `docs:state-check` names the fix at a chat's first message; making it stays the agent's.

- A line lives in one of three homes, by how far it reaches: a work folder's `.workkit/state/<work>/session.md` holds that piece of work only; the repo's `AGENTS.md` and its `docs/<topic>.md` hold this repo, in every chat; the user's `~/.claude/AGENTS.md` holds every repo of that user.
  - Each write to one of them gets `docs:session-guard`'s reminder of what that file holds and where the other two kinds of line go; it never blocks.

- `AGENTS.md` stays ≤250 lines AND carries no line over 400 BYTES.
  - It is the architectural overview; deep references live in `docs/<topic>.md` and AGENTS.md points at them.
  - The DENSITY half is the second budget: a markdown paragraph is one source line, so a line count alone passes a file carrying a book.
  - The unit is bytes, pinned there (`LC_ALL=C`) so one measurement holds on every machine.
  - Both halves are enforced at write time by the `docs:board-guard` hook and announced at a chat's first message by `docs:state-check`, which read one set of limits.

## Labels: the universal state machine

- **Every label is `group:value`.** Values are single lowercase words, never hyphenated.
  - The set is identical in every participating repo.
  - The machine SSOT is `~/.claude/workkit/labels.json` (groups, values, descriptions, colors, and each group's `exclusive`/`required` rules).
  - The standards script creates the labels from it AND writes each label's GitHub description from it.
    - So `gh label list` teaches the vocabulary to any human or agent with no harness at all.

| Label | Meaning |
|---|---|
| `status:inbox` | Captured, no Spec written yet. Raw notes, half-thoughts, items the owner wants whose Spec is not written, and an issue whose Spec he rejected all sit here. Triage is the ACTION that drains it, not a state. |
| `status:specced` | The issue is in the format whole (§ Issue anatomy), its Spec written or the small-item line, with no question open, and it waits for the owner's go. The flip authorizes nothing (§ Queue semantics, the Batches bullet). It is the only stage builds start from. |
| `status:building` | Authorized and in flight. The work has started. Carried through build and verify, then the flip to `status:qa`, on an `agent:ok` issue too, where the agent performs the check itself, moves it to `status:complete` and ships in the same run. |
| `status:qa` | Built, tests green, review passed. WAITING on the check: the owner's normally, the agent's own on an `agent:ok` issue. The work sits in the working tree; a passing check moves it to `status:complete`, a failing one leaves it here. |
| `status:complete` | The check PASSED: QA'd, ready to ship. The verdict is the owner's: only their explicit word flips `qa` → `complete`, or the agent's own check on an `agent:ok` issue. The ship reads from this stage, and the ship's close ends it. |
| `status:blocked` | Waiting on a human decision: the question is an `- Open:` line of the issue's `## Decisions` (§ Issue anatomy) or a comment. |
| `status:backlog` | Kept on purpose, not now. |
| `type:bug` · `type:enhancement` · `type:idea` · `type:chore` | What kind of thing it is, exactly one per open issue, like `status:`. Applied by the issue templates at capture (a dump is `type:idea`); a chore is maintenance with no behavior change (a migration, a rename, a cleanup), set by whoever files it; rarely changes. (Native GitHub issue types are org-only, so labels carry this.) |
| `priority:high` · `priority:low` | Order within the queue. **Absence = normal**. There is no `priority:normal` label. |
| `agent:ok` | An agent may work this issue autonomously at every stage, the ship included: the owner's gate, exercised in advance at labeling time. Absence means humans only. |
| `agent:claimed` | The claim: an agent has this issue. |

- **`agent:claimed`**, the claim in full:
  - The agent applies it in the edit that moves the issue to `status:building`, comments `Claimed by workkit-agent[bot] for @<login>'s session.`, and removes it at release.
  - The claim covers `status:building`, and an `agent:ok` pass-through until its ship's close.
  - A block releases it: `agent:claimed` comes off in the flip to `status:blocked`, since the agent now waits on a human.
    - The answered issue is claimed again from `status:specced`.
    - A build that stops part way blocks the same way: a question, or the owner's word on when the next part starts.
    - That flip is the issue's true label, and it ends the full-suite hold (§ The proof).
  - The assignee is a person's mark, never the claim: the bot that posts the agent's bookkeeping cannot be an assignee.
  - The standards heal flips a `status:specced` issue carrying it to `status:building`, and releases a claim idle for 24 hours.
- **Exactly one `status:` label per open issue.** Every relabel removes the old one in the same command: `gh issue edit <N> --remove-label status:inbox --add-label status:specced`.
- **A new issue or pull request on a repo other than the session's own waits for the owner's word; every issue write on a repo in reach runs through `workkit issue`**: a comment, a new issue, a label or body change, a close, a move.
  - A new issue is a create, or a move, which lands the issue on its destination as a new one. Every other write there (a comment, a label or body change, a close, a merge) runs without his word.
  - The word is his yes, in any words, to the agent's ask for that repo; his naming that repo himself for a new one ("file it in workkit"); or a word that runs a cross-repo step, `triage`, a checkpoint, or `ship`, `commit`, `push` or a `deploy` that opens the steps before it, for the repo being shipped.
    - He names a repo by its folder's name, whole or cut short at a word ("acme" for `acme-web`), or by its `owner/name`, on this machine's list or not. A name two repos fit, or none, opens nothing, and the agent asks which he means.
    - A name he gets wrong means the one repo of the agent's reply it sounds like ("Notly" for `notely-app`), where this machine's list has that repo. A product's name the reply holds stands for its repo too (`docs/hooks.md` § Owner words).
    - His order to fix, do or file a numbered item of that reply ("81 fix") is his word for one new issue in the repo the item names, where this machine's list has it and the item names no issue of it (`docs/hooks.md` § Owner words).
  - A yes, a named repo or such an order opens one new issue or pull request and is held until a creation uses it or he takes it back, whatever else he says meanwhile. Two new issues there take two asks, or his order for each: "9 yes file" and a second issue ordered there in the same message open two.
  - A step's word covers every creation its step makes, and lasts until his next message. A creation it covers uses up a yes or a named repo held for that repo too.
  - A creation his push, commit, ship or deploy starts itself is part of that run and needs no word of its own (§ Ship authorization).
  - The home repo (`site.repo`) opens on his yes to an ask alone, one creation for each ask, from its own session too: no `triage`, checkpoint or ship word, no naming it, no run of his, and no order to "file" or to fix an item covers it. It is for big cross-repo work, a parent with a linked sub-issue holding the work in each repo; one repo's work is filed on that repo.
  - An order to comment on, label or close an issue on another repo grants no new one there; those writes need no word. An order to move an issue into it does, since the move lands there as a new one.
  - The ask is the agent's question in chat, naming the act and the repo ("File it on `<owner/name>`?", "Open a pull request on `<owner/name>`?"), one question for each new issue or pull request, or one with its count ("File 3 issues on `<owner/name>`?"). The kit records it from the reply (the **One path for every ask** bullet, below).
    - It takes any GitHub repo, someone else's too, where his yes opens one plain `gh pr create --repo <owner/name>` or `gh issue create --repo <owner/name>`.
    - He never has to type a slug or a line of names.
    - A yes beside a question counts at once.
  - `file` alone grants no repo; `agent:ok` on another repo's issue grants nothing. The agent never hands him the command or writes the content on its own repo instead.
  - The public repo paired with the session's repo counts as its own.
  - `safety:reach-guard` holds it in the `gh` shim, so a bare `gh issue create --repo <other>` meets it as the verb does (`docs/hooks.md` § `safety:reach-guard`).
  - The call is `cd <session repo root> && workkit issue comment|create|edit|close|transfer <owner/name> ...`, the body on stdin as a quoted here-doc; a ship's writes on the repo it ships run from that repo's root (`cd <shipped root> && workkit issue ...`), where the owner's ship word covers them.
  - Every rule a bare `gh issue` call meets binds it, judged on the target repo's own settings: the secrets scan, the proof and issue-format gates, the findings route; and the prose rules, the search first and the litmus run on the target repo.
  - Each verb reaches this repo, an opted-in repo on this machine's roster and the home repo (`site.repo`), and refuses any other before a `gh` call. An unreachable repo's entry stays local, the skip named.
  - Reads (`gh issue list --repo`, `gh issue view --repo`) and every write on the session's own repo stay bare `gh` calls, but for two: the read `workkit issue check`, and an issue's rewrite, `workkit issue edit` on the session's own repo too (§ Issue anatomy, the rewrite).
- The four groups are orthogonal and compose: `status:specced` + `priority:high` + `agent:ok` on one issue is legal and means exactly what it says.
- `area:*` is deliberately NOT bootstrapped. It is project-specific; a repo adds its own if it wants one. Adopt a group deliberately, never speculatively.
- **A label rename is applied once, at rename time.**
  - Moving every issue off a retired label (open and closed) and deleting it is the job of the rename itself.
  - It is done by hand or by a one-off sweep.
  - No standing code in the heal carries old vocabulary forward; `labels.json` describes the vocabulary as it is now.

- **The statuses read as a PIPELINE**, intent to implemented:
  - `status:inbox` → `status:specced` → `status:building` (build → verify) → `status:qa` (waiting on the check: the owner's, or the agent's own under `agent:ok`) → `status:complete` (the check passed) → closed against the CHANGELOG entry.
  - `blocked` and `backlog` are side pockets. An answered `blocked` issue rejoins at `status:specced` once its finished Spec is on it (a spec-pass question's answer goes back to that pass first), a revived `backlog` one re-enters triage.
  - The flip to `building` happens the moment work starts, and it carries the claim: `agent:claimed` goes on in the same edit.
    - The status label is what makes in-flight work visible on a board.
  - No stage label comes off by hand:
    - the flip to `qa` is mechanical;
    - the flip to `complete` is the owner's verdict;
    - the ship's close ends whichever one the issue is carrying.

```mermaid
%%{init: {"flowchart": {"curve": "linear"}}}%%
flowchart TB
    Form["issue form"] --> Inbox([status:inbox])
    Note["chat note"] --> Inbox
    File[".workkit/capture.md"] --> Inbox
    Inbox --> Triage["Triage<br>route it out of the inbox<br>/workkit:triage"]
    Triage -->|needs shaping| Spec["Write the spec"]
    Triage -->|not now| Backlog([status:backlog])
    Backlog -.->|revived| Triage
    Spec -->|written, or a small item| Specced([status:specced])
    Spec -->|a call to make| Blocked([status:blocked])
    Blocked -.->|answered: back to the spec pass| Spec
    Specced -->|the batch go or agent:ok, then the claim: agent:claimed| Building([status:building])
    Building --> Build["Build<br>/workkit:feature"]
    Build --> Verify["Verify"]
    Verify -.->|findings| Build
    Verify -->|clean| QA([status:qa])
    QA -.->|findings| Build
    QA -->|the check passes| Complete([status:complete])
    Complete -->|the owner says ship| Ship["Ship<br>commit, CHANGELOG, Fixes #N<br>/workkit:ship"]
    Ship --> Closed([closed])
```

- The two first stages are the table's `status:inbox` and `status:specced` rows.
  - At `status:inbox`, a triage comment or a `priority:` label carries that the owner wants the item.
  - The `workkit:feature` skill refuses to build an issue that is not `status:specced`.
- The road is drawn above; the crew that works it is drawn in [`agents.md`](agents.md) § Classes.

- **The qa stage is where a built item waits for its check**. EVERY item parks at `status:qa` when it is built.
  - The label means "built, WAITING on the check", and what varies is WHO performs that check.
    - The owner normally, the agent itself on an `agent:ok` issue, which is what that grant means.
  - What checking looks like varies per item too: a visual pass on one, reading the diff and the verification comment on another.
  - A passing check does not ship the item. It moves it one stage on, to `status:complete`, the stage a ship reads from.

- **The park.** Build done, tests green, review passed → the work STAYS IN THE WORKING TREE until the owner's word commits it: a "commit" before the pass carries it as code only.
  - `safety:commit-gate` check 7 bounces a commit naming an open issue that is not at `status:complete`.
  - Then the agent flips `building` → `qa` and comments naming what to check and where.
  - That flip is MECHANICAL: no human moves a status, and the flip asks nothing. The ship's word is asked for only in the next-step decision (`docs/hooks.md` § `workflow:next`).
  - It releases `agent:claimed` in the same edit: the agent is done and the wait is the owner's.
    - A claim left standing is swept as stale after 24 idle hours.
  - The work stays in that tree, and `status:qa` is what says so.
  - On an `agent:ok` pass-through the claim HOLDS through the park.
    - The agent is still working, its own check comes next, and the ship's close is what releases the labels.
- **The proof**. Tests green means green at every layer the change has a surface on:
  - unit: known inputs.
  - integration: the pieces together, real where they can run real.
  - end to end: the user's own path through the real surface. Its unit is a FLOW, not an issue: one path a person takes, happy or sad. A park names the flows that cover the change; a flow that already exists is named, not rewritten.
  - A layer is skipped only when the change has no surface there, and the skip is said.
  - The park comment opens with a `Proof:` line: one entry per layer, the command or the skip reason, and beside the layers the red-proof entry.
    - A pair build names its run, the `workkit proof red` line the group's verifier printed (`agents.md` § Crew sizing).
    - A group with no test surface (docs, skills, agent files, issue forms) records `red-proof: none (no test surface)`, its verifier having skipped the red proof and said so.
    - An edit the manager made alone records `red-proof: none (manager edit)`.
  - No `Proof:` line means not built, and that is a HARD GATE.
    - A missing line blocks three things: the flip to `status:complete`, the close, and the `Fixes #N` trailer that closes it from a commit.
    - The `safety:proof-guard` hook holds the first two and `safety:commit-gate` check 6 holds the third, both off one read of the issue's comments.
    - The tower Board's own move of a card to Complete applies the same gate off the same read, on the machine and in a published copy alike.
    - So the flip is proved whichever door it comes through.
  - The line is written at the PARK, by the agent that built the item, from the layers it actually ran (`workkit:feature` § 6).
    - Never invented at ship time, and never written on the owner's behalf.
    - The SHIP still LISTS every item at `status:qa` or `status:complete` carrying no such line, since a spoken pass reaches `complete` with nothing written down.
    - But the call there is now a hold, never "include as is": nothing without the line completes, closes, or ships.
  - Each repo's `AGENTS.md` names its own lane per layer.
  - The kit never runs a test of its own: every run it starts is the package's `npm test`, whole or narrowed, and that is the only test command.
    - Bare, it is that package's whole suite.
    - With arguments (`npm test -- <what>`) it is narrowed, and the package's runner decides what the arguments mean.
    - A repo's root `test` script is the whole definition of its tests; a nested package's suite is that script's job.
      - On the kit's runner a bare root run starts each workspace package's own `npm test` after the root's suites (`docs/tests.md` § The kit's runner); the records each writes are below.
    - A run under the runner's `--filter=<text>` left cases out, so it writes no record: a green one says so in one `script-shell:` line and exits 0.
      - Only a `--filter=` npm appended to the package's own script counts, so a script's own `--filter=` for another tool still records.
    - A narrowed run proves the files it was given alone, on any runner: its record names each file and folder typed after `--`, and each suite a quoted pattern matches.
      - A folder covers every file below it. Beside a file inside it, the file counts alone, as the kit's runner reads the two.
      - `--` and `--pool=<n>` leave a run whole.
      - In a package whose own script changes its folder first (`cd functions && node --test`), each word is read from the folder that `cd` leads to, and the record spells the path from the package's folder.
        - Where the kit cannot follow the `cd` (a variable, no such folder, a script with a bracket), a run given files writes no record, since it cannot tell which files ran. The line says so, and that package is proved by its whole run.
      - Any other flag (`-t <name>`), or a word that names no file or folder of the package, may leave cases out, so that run writes no record: a green one names the word in one `script-shell:` line and exits 0.
  - A tree is proved by running `npm test` at the repo root, by anyone (the owner in a terminal, the agent, a background run), with `CI` unset or empty.
    - npm's script shell records the tree it proved, and the gate checks the record.
    - A run with `CI` set to any other value (`false` and `0` included) writes no record: a repo's root script may run only part of its suite under `CI`, so such a run cannot stand for the whole.
      - The run itself goes as always, `CI` left in its environment as it came; a green one says so in one `script-shell:` line and exits 0.
      - Neither the kit's runner nor anything else reads it, so a tree only a `CI` run proved is refused at the commit for a missing record.
    - Every tree id a record is keyed to (the working tree's, a package's own, the index's) is the tree with `.workkit/` left out.
    - So a write there (the suite log, a marker, `settings.json`) never re-keys a green record.
  - The recorder is npm's script shell, `workflow/script-shell.js`: `workkit setup` points npm's `script-shell` setting at the kit's wrapper (`workflow/script-shell.sh`, the built `script-shell.exe` on Windows), which starts it.
    - A green root run records the tree it started on; a run that changed the tree, or one with `CI` set, records nothing.
    - Neither does a run, whole or narrowed, during which a file of the code held another text for a while: some tests may have run on that text, though the file was put back before the end.
      - One `script-shell:` line names the file, and the run exits 0, as it does for a changed tree. The fix is to run it again.
      - The text alone counts, looked at every 5 seconds: a build that writes a file again with the text it had is recorded.
        - So is one that empties its folder first, unless a file is missing at two looks in a row.
      - Three things stay unseen, since an honest run looks the same: an edit undone within those 5 seconds, a file gone for one look alone, and a new file that came and went.
      - A green run whose files git cannot list is not watched. It says so in one line, records nothing and exits 1.
      - The mechanics: `workflow/README.md`, the `lib/code-watch.js` entry.
    - It first runs the gate's cheap check, the CHANGELOG format over every modified `CHANGELOG.md`. So a bad entry stops the run before the suite starts.
    - The suite then runs in its own session, its output written to `suite.log` in the repo's log folder (`.workkit/logs/` unless `logs.dir` names another, § The model) as well as the terminal.
    - The run is detached and supervised, so the agent reads the log for its result: the mechanics are `workflow/README.md`, the `script-shell.js` and `lib/runs.js` entries, the checks `docs/tests.md` § The checks, and a background run's end `agents.md` § Watching a run.
  - The record is the engine-agnostic contract and npm's script shell is npm's adapter.
    - Another engine proves a tree through an adapter of its own that writes the same record.
  - The commit gate never runs tests.
    - A commit carrying code passes when the record proves the index's tree.
    - It is blocked otherwise, naming `npm test` at the repo root and its log as the fix.
    - A docs-only or version-stamp-only commit needs no record.
      - A repo names its own docs, a blog's posts and pictures, with git's `linguist-documentation` mark in its `.gitattributes` ([`hooks.md`](hooks.md) § `safety:commit-gate`).
  - In a Claude session npm's script shell holds a bare root run before anything else (the full-suite hold, `workflow/lib/hold.js`).
    - It holds in a repo that opted in and unless `WORKKIT_HOOKS_OFF=1`; the owner's terminal is never held.
    - It refuses a tree already recorded green, so the full suite runs once per tree, before the commit.
    - That one run comes once no item in the tree is still building: each is parked and passed, or waits on the owner at `status:blocked`.
    - The hold refuses a root run while any open issue of the repo is at `status:building`.
      - It is never keyed on `agent:claimed`, since an `agent:ok` item keeps that claim through the park.
      - Work that stops to wait on the owner moves to `status:blocked`, its true label, and the hold ends (§ Labels, the claim).
      - A label that is not true is the one way around the hold that is ruled out.
    - Each run is judged by the root it runs in. So a run in another repo is that repo's to hold, and a repo that never opted in is never held.
  - Where that hold judges, a test run does not do again what already ran green on exactly the same code (`workflow/lib/again.js`). Every test still has to pass, and a commit still needs a full green run.
    - The code is the same when two marks are, its id and its seal, and nothing of it was written on disk since the earlier run began, no file and no folder.
      - The seal is what the id leaves out: the Node version, the environment less the names that change by themselves or that the kit sets, the installed packages, the tracked files under `.workkit`, and the built files packages hand to each other. What each part reads: `workflow/README.md`, the `lib/seal.js` entry.
      - It is taken before a run and after it. Where it changed in between, a build that ended while the suites ran say, a green run answers no later one and names what changed in one line, and a red root run leaves nothing for the next to go on from.
      - A file written and put back leaves the id as it was, and a suite may have run on the text between. So does a file that came and went, or a folder swapped for another and back.
        - So a write counts by the times of each file and of each folder a file of the code sits in, up to the root, whatever they hold now; a folder that is empty or holds ignored files alone counts too. One line names the first.
        - So a repo whose tests write in a folder of its code, its root among them, is never answered, and the line says which folder. `.workkit` does not count.
      - It cannot be known with a package linked from outside the repo, a repo inside the repo, a built folder that is a link, or over 20,000 built files. Every run there is whole.
    - What is in none of these, so `WORKKIT_TEST_AGAIN=1 npm test ...` is there to run everything when one of them changed:
      - time, the network, the home folder, the system's settings, and programs and services elsewhere on the computer;
      - a file git ignores that lies neither directly in a package's folder nor under a path its `package.json` names, such as a test's own ignored data; a `.DS_Store` and a `*.log` anywhere;
      - an edit made by hand inside `node_modules`, what a tracked link leads to outside the repo, and a built file changed and put back while a run goes;
      - the variables the seal leaves out, npm's own among them (a flag typed without `--`, as in `npm test --live`), and for a package's run the workspace packages its id leaves out;
      - what a test script goes by when it picks what it tests by something outside the repo, one runner call per run;
      - a code file that came and went in a folder inside one that holds no code, which git's list does not name.
    - A narrowed run, or a package's own whole run, is answered from the record when each path it names was itself named in a green run on that code, and the whole package by a whole run.
      - It ends with 0 on one line, and no suite starts: `script-shell: already green on exactly this code since <time>: <the paths, or "the whole package">. Nothing ran. To run it anyway: WORKKIT_TEST_AGAIN=1 npm test ...`.
      - A folder that ran green answers for that folder alone, never for a file in it, which the runner may not take as a suite.
      - A run with a skipped case answers no later one, and neither does another runner's: only the kit's tells how many it skipped.
        - A test script that starts another engine beside the kit's runner is judged by the kit's count alone, so a case that engine skipped goes unseen.
      - The same code with another seal runs, after one line that names what differs.
      - Never answered: a package a root run starts, a run under `--filter`, one with `CI` or `WORKKIT_TEST_SUMMARY` set, a package in a folder git ignores, and one given a path git ignores or a word the kit cannot read.
    - A bare root run after a red one, or one that was stopped or killed, goes on with the suites and packages that are not green yet on that code. Once they are green it counts as a full green run.
      - One that was killed while it waited for its cloud sessions leaves nothing to go on with (`tests.md` § A run in the cloud, its known limits).
      - A script that runs the same suites twice alike never goes on, since the kit cannot tell its passes apart: everything runs, both times (`tests.md` § The kit's runner, `WORKKIT_TEST_DONE`).
        - Where a run learns of the second pass only after the first left suites out, a green end counts as failed: exit 1, no record and one line saying so. The next run runs everything.
      - Any change to the code or the seal, any file or folder of the code written since, and `WORKKIT_TEST_AGAIN=1`, runs everything. So does a root run with `CI` or `WORKKIT_TEST_SUMMARY` set, and one where the seal cannot be known.
      - A suite that was red before and is green now with no change is named after the totals.
      - A root run that can leave nothing itself, one outside a session among them, also ends what an earlier one had left to go on from.
    - A run that ends red or is stopped takes the green lines of its paths on that code out of the package record, so neither the next run nor `safety:proof-guard` reads them green.
      - A narrowed one takes its own paths, each folder above and each path below them, and the whole package's line. A whole one takes all of its package's, a bare root run the root's, and so does a run given a word the kit cannot read.
      - After a red narrowed run, or a red run of one package, the next bare root run goes on from nothing: what was red then may be a suite an earlier root run had ended green.
  - A long run can go to cloud sessions first ([`tests.md`](tests.md) § A run in the cloud). It is recorded by the rules above, once all that was not green there is green here, so each check takes it as any green run.
  - The kit's own CI runs the root suite on a push to `main` as well, with two exceptions:
    - a release push, whose every change is the CHANGELOG or a version stamp by the commit gate's version-only rule (its code the work commit's run proved; `.github/scripts/release-push.js` decides it);
    - a tag push.
  - When the folder holds work the commit leaves out, `workkit prove` proves the staged tree instead.
    - It runs the root suite in a throwaway copy of the index outside the repo and, on green, records the index's tree.
    - With `CI` set it refuses before the copy, exit 1, since the record is its only product.
    - So held work stays in the folder, and neither the folder nor the index changes.
    - The suite there runs with a home of its own in the run folder, holding only a copy of git's user-level config, a copy of each file `proof.homeFiles` names, the browsers Puppeteer and Playwright downloaded and, on a Mac, an empty keychain; what it holds and which variables still reach it: `workflow/README.md`, the `lib/proof-dir.js` entry.
      - `workkit proof red`'s copy mode runs its command the same way; `--live` keeps the caller's home.
    - The commit gate's bounce names it for exactly that state.
    - The ship picks it after staging when the index differs from the disk, untracked files included. So the whole-folder run never starts there.
      - The test: `git diff --quiet` fails, or `git ls-files --others --exclude-standard` prints a file.
    - It shares the root run's log and lock: one full run at a time, its output in the same suite log, its closing line `prove: exit <code>`.
    - The full-suite hold (above) judges it first, against the index's tree.
  - Whether a change needs a test, and whether a test earns its place, stay judgment, nudged at edit time and never bounced:
    - `safety:test-reminder` asks once per file when no test names the written code file, a "no" recorded in the `Proof:` line;
    - `safety:test-bar` names each line of a written test file that misses the mechanical half of the test bar (`docs/tests.md` § The bar).
  - Every class, the manager included, still runs only the narrowest test that proves the change while touching a feature.
    - That is `npm test -- <files>` from that package's folder, never the batch's whole touched set: the test files touched by the edit it made or checks.
    - A worker's mid-work proof is those test files, red-green on the new cases.
    - No class runs a package or root suite unless its brief asks or the finding is suite-scoped.
    - The one who made the edit also runs the suite of every module that requires a changed file.
      - Those are its importers, found by one grep of the package's source per changed file for its basename.
    - A verifier runs the narrowest command that checks the claim.
  - `safety:proof-guard` owns the per-feature check at the park, and it runs nothing.
    - At the flip to `status:qa`, each touched test file must have run in a green `npm test` recorded on its package's own id (below): a whole run, or one narrowed to that file or to a folder above it.
      - Several narrowed runs on one tree add up, so each file may come from a run of its own. A file red since on that code counts as not run (above).
      - The package that owns a file is the nearest folder at or above the file with a test script of its own, else the root.
    - A green whole root run on this exact tree covers every package.
    - A touched test file with no green run blocks the park, which lists those files alone, under their package, as a hint.
      - It asks for that package's own tests, run from its folder and narrowed to those files in the path form its runner takes.
      - That run is the test worker's: `agents.md` § File-handoff convention, its handoff table.
    - A touched test file whose package has no test script (the root included) is named as not provable and never required. The other packages are still checked.
    - In a package that runs the kit's runner (its `package.json` names `workkit-core`), a touched test file that runner never takes as a suite is named and never required, so the block lists only paths its `npm test -- <files>` runs.
      - Its proof is the host suite that runs it, or the root run before the commit. The rule: [`hooks.md`](hooks.md) § `safety:proof-guard`.
    - A package whose own `npm test` cannot run outside the root battery (one that boots an emulator, say) is declared in `.workkit/settings.json`.
      - The form is `"proof": { "rootOnly": ["<folder>"] }`, with `.` for the root.
      - The park needs no record for it, and the root run before the commit is its proof.
    - npm's script shell is the one writer of the package record. The suite record keeps its two writers, the script shell and `workkit prove`.
      - A green bare root run writes the suite record, which stands for the root's suites and every workspace package it started.
      - Every other green `test` run (narrowed anywhere, or a nested package's bare run, each workspace package a root run starts included) writes the package record, unless it is one of those that record nothing (below).
      - Its lines name the package folder and that package's own id, the code it can see, with the paths of a narrowed run after them.
      - The rule: [`hooks.md`](hooks.md) § `safety:proof-guard`, the package id bullet.
    - A run that changed its id, one during which a file of the code held another text for a while (above), one with `CI` set, one under the runner's `--filter`, or one given another flag or a word that names nothing there, records nothing.
      - So the packages a batch touched are run on the tree it parks, and an edit reruns only the packages that can see it.
- **The drift questions**. The blind verification that precedes the park asks three questions past the brief it verified:
  - parity: the changed files' siblings on the other surfaces;
  - duplicates: every other site of anything hand-typed the diff adds, found by grep rather than by memory;
  - docs: the ones the change made stale, and whether the diff updated them.
  - The wording is the `workkit:verifier` agent's § Behavior.
  - They are asked per group, each group's verifier over its group's diff.
  - The batch's one `workkit:review` panel carries the check across groups through its Parity lens.
  - The wider pass is the ship's, where `workkit:review` reads the whole ship diff.
    - It is light when the full-panel review marker already covers it, and skipped for a diff of nothing but docs, unless an agent follows them (`workkit:ship` step 3.2b).
- **The pass**. A check that PASSES flips `qa` → `complete` and lands a comment naming who passed it and when ("QA passed by @<login>, <date>").
  - The agent's session notes record it too.
  - Wherever a bot comment credits or quotes the owner, it names them by handle, never in plain text.
    - The handle is the login the sign-in status reports (`identity/token.js --status`, what `workkit doctor` prints as `identity: signed in as @<login>`).
  - The verdict is the OWNER'S, exactly like `agent:ok`. An agent never applies it on their behalf, and only their explicit word moves the label.
    - The owner's "pass" is read on the one path every owner word takes, and the `workflow:pass` hook reminds the agent to record it: [`hooks.md`](hooks.md) § Owner words. The hook moves no label; the agent applies the pass from the owner's words.
    - Each `[qa]` issue line of a final reply is an ask for that issue's pass. It takes the item's number, its issue's number, or a word that says it passed ("24 looks great", "591 pass", "both pass").
    - A plain "yes" never passes a QA item: the item has no question, and a pass says the owner checked the thing.
  - On an `agent:ok` issue the agent's own passing check IS that word: it flips the label itself, comments the same way, and ships in the same run.
  - The stage exists so "checked and good to go" is queryable at a glance, however long the gap between the check and the ship.
- **The nod.** The owner's word ("ship", "release", "deploy", or `/workkit:ship`) runs the normal ship over the `status:complete` items:
  - the CHANGELOG move;
  - the commit;
  - the close of each issue against its entry, which releases the label.
  - The flow is commit, push, release, deploy, and "ship" and "deploy" each run every step the repo has, the deploy included (§ Ship authorization): a step the repo lacks (no npm package, no deploy script) is never run, and one that already stands is skipped.
    - After the ship comes more work: build the batch in hand, else plan a batch from the open issues no batch holds.
    - When work ends, the next step is offered in that order, never guessed: the `workflow:next` hook names it from the repo's real state, and the agent puts it to the owner as one decision, but a step a yes of his covers already ([`hooks.md`](hooks.md) § `workflow:next`). It is a nudge: the owner's word decides each step.
  - **"deploy" is the whole process, as "ship" is**: every step the repo still has left, the commit, the push, the release and the npm publish, then the deploy, with nothing asked on the way.
    - The agent's one call for it is `workkit ship deploy`, the same in every repo. A part of it he names has its own calls: `skills/ship/SKILL.md` § The owner's word is the stage.
    - It opens two grants, every step before the deploy and one deploy, so one "deploy" deploys one repo, where a "ship" covers a ship of each. After a ship that ended it starts a new one, as a "ship" does.
    - A no to a commit, a push or a ship beside it opens the deploy alone: nothing else goes out but what the deploy itself pushes.
    - A no to a publish or a release beside it takes no grant away. The agent runs the ship to the step before that one, then the repo's own deploy script, on the same word.
    - A no after it ("don't deploy") takes back all it opened; after a "ship" it leaves the ship without its deploy.
    - In a repo with no deploy script it runs every step before the deploy, and the ship uses the word up.
  - **The deploy** is the repo's root `package.json`'s `deploy` script, else its `release` script. No setting names it, no list holds its command, and the script may run any command.
    - A deploy run is one of these, and a run inside one belongs to it:
      - that script's run, its `pre` and `post` events included, in any package of the repo;
      - an `npx` or `npm exec` call of the command that script runs, its last where it runs several (`npm run build && devvit upload` deploys with `devvit upload`), what only ends the script passed over: a shell's own word (`|| true`, `&& echo done`, `fi`) or a copy to a log (`| tee d.log`);
      - the run `workkit ship deploy` starts.
    - **Two commands are the same when their program and their words are, whatever their flags and redirections.**
      - Quotes are taken off, and a program's folder: `./node_modules/.bin/omega` is `omega`.
      - A redirection is no word: `npx omega deploy > d.log 2>&1` is `omega deploy`.
      - `npx` or `npm exec` in front is passed over, on either side, with its own flags.
      - The words are those in a row after the program: flags before them are passed over, and the first flag after them ends them, so the value of a flag after them is never read as a word.
      - So where the script runs `omega deploy`, `npx omega deploy --target=web` is the deploy, and `npx omega dev` and `npx omega release` are not. A call with `--help` is no deploy.
    - A script that ends on another npm script has no command to compare, and needs none: npm starts each script by its name.
    - An npm script of any other name is no deploy run: `deploy` in a repo whose root has none, and `release` where the root has a `deploy`.
    - A deploy started in a form this does not match, or with no npm at all, is not judged at its start. Its commits and pushes are judged as any others are.
  - The owner's "commit", "commit and push" and "push" are the same ship stopped at an earlier stage, `workkit ship commit` or `workkit ship push` (`skills/ship/SKILL.md` § The owner's word is the stage).
    - A "commit" commits the whole tree whatever the qa or complete stage of its items, closing nothing: the `status:complete` items get their `Fixes` lines and every other item rides as code only.
      - An item still at `status:building` holds its root run until it parks (the full-suite hold, § The proof).
    - A pass is never asked for to unblock a commit; it stays the owner's to give when the owner chooses.
    - A "push" is `workkit ship push` with no message: it skips the commit, pushes what is already committed, and leaves the rest of the tree as it is.
    - A "commit and push" or a "push" on the default branch lands the `Fixes` lines, so it runs the close as a ship does; on any other branch nothing lands until the merge.
  - Only that close ends a complete stage: a ship's, or the one after a "commit and push" or a "push".
- **A failed check** is fixed in place and re-commented on the same issue. The label does not move; qa is where the item stays until it passes.
- **An item still at qa survives a ship untouched**. Its issue stays open and its `[Unreleased]` entry stays where it is.
  - Its code sits in the same shared tree, though, so it rides the commit as code only. The ship LISTS it, never asks about it.
  - That is allowed because the commit gate reads only the issues a message NAMES.
    - The ship names none of the qa items, so their code can ride while their issues stay open at qa.
  - The owner's ship sentence can name qa items ("ship all items in qa", "ship 210 211").
    - That sentence is their pass, quoted on each issue with the flip to `complete`, and that ship carries them.
  - A bare "ship" or "deploy" with nothing at `complete` commits nothing and says so; its call still runs the rest of the ship the repo has, the release, the publish and the deploy (`skills/ship/SKILL.md` § Step 0c).
  - File-level hold mechanics (shipping around un-passed work) are deliberately out of scope.
- **The tree holds unshipped work while a batch sits in qa**, and the next batch builds on top of it.
  - A parked batch is no reason to wait (`docs/agents.md` § Batches).
  - The one hold is the full-suite hold's, while an issue is building (§ The proof).
  - A batch's items park together in the same tree once its one review panel and fix round are done.
  - The commit word comes once, when the whole batch is parked.
  - That is the accepted cost of the simple version: no branches, no PRs, no worktrees, no previews.
  - Parking the work on a branch instead is a later upgrade under the same label.
    - The label and its meaning never change, only the parking mechanics, and nothing migrates when it lands.
- **Ship authorization**: nothing ships without the owner's word, and THE WORD IS THE PERMISSION.
  - "ship" (or "release"), "deploy" or `/workkit:ship` authorizes that whole run, and "commit", "commit and push" or "push" the run at its earlier stage (the nod, above), with no follow-up permission prompt and no re-asking.
    - Harness-level git prompts were considered and rejected.
  - His yes, in any words, to the agent's question that asks for a ship, a commit, a push or a deploy is that word, for what the question asked and nothing more (the next bullet).
  - A deploy runs only on his own word: "ship" or "deploy" ("ship it", "deploy it", "commit and deploy"), his yes to a question that asks for either, or his Allow on a blocked deploy command, which opens that deploy alone.
    - `agent:ok` never covers a deploy, and nor does his "ship" beside a no to the deploy ("ship it, but don't deploy").
    - The kit checks every deploy run (the nod's deploy bullet, above) before its first step, wherever its deploy check rules ([`hooks.md`](hooks.md) § Where every hook stands down). That check is the one permission: nothing asks him again at the call.
    - A deploy that fails keeps his word, so its rerun needs no new word.
  - **His word covers the whole run of the act he ordered**, whatever that run starts, and is used up when that run lands: the push a push hook makes itself, a push after a commit in the repo's own hook, the commits and pushes of a deploy. The agent never asks him again for them.
    - A commit or a push he ordered lets no deploy out, and no run opens the home repo.
  - A passing mention ("we'll ship this later") is not the word.
  - `agent:ok` is the one exception, granted per issue in advance.
  - No agent starts a ship without the owner's word.
  - `safety:ship-guard` holds a Claude session's `git commit`, `git push` and deploy run to it, per ask: each order the owner's message gives leaves a grant the act it names uses up. The grant rules have one home, `docs/hooks.md` § `safety:owner-pass`.
    - A grant is needed for a commit, a push or a deploy run and is never enough by itself: it starts nothing, and only the owner's word runs a ship.
- **One path for every ask.** Whatever the agent asks the owner for, the kit records the ask from the question in the final reply, his yes in any words grants exactly what it asked, the act uses the grant up, and his no removes it.
  - It covers a commit, a push, a ship, a deploy, a filing, a new issue or pull request, a triage, a go and a QA pass.
  - It covers five asks nothing locks too: a new repo, enabling a repo, a free-form public reply, a raised batch cap, and publishing the dashboard. A yes to one of these ends at his next message.
  - The agent runs no command to record one. How a question is worded, so that a plain yes means one thing, has one home: `skills/interview/SKILL.md` § How questions are asked.
  - A yes that names nothing answers the newest reply that asked something, each question its recommended choice. An ask it does not answer waits until he names it, the agent asks again, or the act is done.
    - Every question that asks for an act is recorded, however it is worded: a plain request at once, any other by a model reading it at the stop. A question that only talks about an act orders none.
    - One question can ask for several acts, and a commit or a push of several repos is one for each.
  - A yes grants the acts its question orders and no other: one to "Commit the 12 files?" never opens a push. One to a ship or a deploy is the whole process, every step before the deploy included (the nod, above).
  - A grant is gone only once its act landed: a commit or a push let through that did not land runs again on the same yes until his next message, and a deploy that failed gives its yes back.
  - His own order with no ask before it ("commit", "ship it") opens the same grant.
  - `agent:ok` is never an ask: the agent never asks for it, and no yes grants it.
  - The mechanics: [`hooks.md`](hooks.md) § `safety:owner-pass`, and how his answer is read, § Owner words.

## Capture

- Three surfaces, all converging on issues.
- There is no store outside a participating repo. The home repo is for big cross-repo work, a parent with a linked sub-issue holding the work in each repo; an idea with no repo yet is the one other thing filed there, as a `status:inbox` issue (§ The global layer).
  - An agent's new issue there is asked first: it opens on the owner's yes to an ask alone (§ Labels).
  - The owner's own `workkit note` from his terminal is never judged: `safety:reach-guard` reads a Claude session's `gh` calls alone.

1. **Issue templates** (`.github/ISSUE_TEMPLATE/`: bug · enhancement · idea · dump): the kit's four forms, which the heal builds from the issue format's one definition (§ Issue anatomy), each heading due at filing over a hidden line saying what goes there.
   - They auto-apply `status:inbox` + the `type:` label.
   - So a first-day teammate files a correctly shaped issue from the web or phone.
   - The kit owns those four names, as it owns `workkit-checks.yml`: the heal writes again any that differs, an old copy and one a repo changed alike, and says so. A form of a repo's own takes another name, which the heal never touches.
2. **A dump issue**: one issue holding a wall of mixed notes. The template stamps it `type:idea` (every issue carries exactly one `type:`); triage reads the body and fans it out.
3. **`.workkit/capture.md`**: the local, gitignored free-form dump for offline moments. Triage drains it into issues the same way.
   - The standards script creates it empty (with its capture header) so dumping is always zero-friction. It never overwrites one that has entries.
   - It is the OWNER'S CAPTURE SURFACE: the owner adds to it freely from any shell, and the AGENT'S ONE SANCTIONED TOUCH IS THE TRIAGE DRAIN.
     - During a triage run its contents are read and the entries that landed somewhere are deleted.
   - The `safety:capture-guard` hook holds both directions:
     - the marker the `workkit:triage` skill records opens a Read, an Edit or Write, and a Bash command naming the file's path;
     - outside a triage run a Bash command naming the path is refused, a count included, since the line at the chat's first message already says whether it has entries;
     - outside a triage run every write a Bash call makes there, `workkit note` included, is reported after the call (`safety:script-write`), since adding to it is never the agent's.
   - A finding an agent cannot file as an issue goes in chat, never here.
   - The engine's capture CLI (`workkit note "the thought"`) appends here from any shell.
     - Standing outside every participating repo, it files a `status:inbox` issue on the home repo instead, since there is no capture file out there.
     - With no clone on this machine, or no way to reach GitHub, it writes nothing, hands the note back and names `workkit setup`.

- **A program that files a person's words makes nothing up**: `workkit note`, `workkit public intake`, and the dashboard's filing window.
  - The words go under `## Problem` whole, and each heading they leave unfilled takes its fixed form (§ Issue anatomy).
  - So the issue passes at filing, and its open question keeps it from `status:specced` until it is answered.

- **A public issue repo** feeds the same inbox for a project split in two.
  - The public repo is where users file issues and read the published output; the private one holds the code and this pipeline.
  - The private repo's committed `.workkit/settings.json` names it, `"public": "<owner>/<repo>"`.
    - A value that is no slug is a heal warning, and the pairing stays off.
  - The private issue carries everything (notes, decisions, spec, trail).
  - The public one is linked, never moved, and stays open the whole time.
  - Every public write posts as `workkit-agent[bot]` (the `gh` shim treats the paired repo as the bot's).
    - So the App must be installed on the public repo's owner too (`workkit setup --bot` in a clone of it, or the install page).
  - The heal makes the `status:` labels (that group alone) on the public repo.

- **Intake** happens at triage only, never on a schedule: the full drain runs `workkit public intake` beside its other sources.
  - Each open public issue with no `status:` label becomes a private `status:inbox`, `type:idea` issue (triage retypes it).
    - Its first body line is `Public: <url>`, the one link every step reads.
    - The reporter's title, login and text are quoted whole under `## Problem`.
  - The public issue gets the one intake comment, then `status:inbox`.
    - The comment: "Thanks for the report. We're tracking this internally. This issue stays open and its label shows where the work is."
    - It never names or links the private repo.
  - A taken issue carries a label, so a second run takes nothing.
  - The label goes on last, so a refused comment is retried.
  - A run cut short after the private issue was made finds it, open or closed, by its `Public:` line. It only finishes the public side.
- **The label** mirrors silently: the public issue's `status:` label becomes the private one's, with no comment.
  - It mirrors right after each status change in the private repo (`workflow:public-mirror`).
  - The daily heal mirrors it for any miss.
- **The close** is the ship's: right after its own close, a versioned ship runs what `workkit public close <version> <N>...` runs, which comments "Fixed in v<version>: <the issue's CHANGELOG entry>. Thanks for reporting it." and closes the public issue.
  - Those two are the only comments posted there.
  - A question is answered on the public issue directly, and any other free-form public reply waits for the owner's word: the agent asks with the issue linked ("Post this reply on [app#12](url)?"), and his yes is good for that reply.

- **`.workkit/state/<work>/session.md`** is the first of the agents' own files: one piece of work's scratchpad, in its work folder (§ The model).
  - `workkit work new <work>` creates it from a fixed template with the folder; the standards heal seeds none.
  - Three sections, always the same:
    - `## Active` (the one issue being worked);
    - `## Queue` (what comes next that is not in the batch plan; the plan, `batch.json` beside it, holds the queue of issue batches);
    - `## Notes` (scratch: durable findings are promoted to their issue as a comment before stopping).
  - One file per piece of work, not per task and not per chat, so it is found and updated instead of rotting, and outlives the chat that wrote it.

- Its one job is keeping the chat that holds the work on task across a compaction, a resume, a restart or a new chat.
  - That is why it is READ BACK at a chat's first message, and at once after a compaction: the `docs:session` hook injects the file of the folder the chat holds on every source, silent when the file holds only its header.
  - A chat holding no folder gets the repo's work folders instead; at its first edit or new issue it runs `workkit work show`, takes a released folder that fits or starts one, asking the owner nothing, and says which in one line (`safety:work-guard`). `workkit work take` then names this file as the one to read first.
  - It is a queue, not a journal, and not long-term storage.
  - Past 40 content lines the injection says so.
  - The `docs:session-guard` hook bounces the write itself: the same 40-line bar, plus a 350-character cap per bullet, each folder's file on its own.
    - The reason: everything durable belonged on an issue the moment it existed.
    - A write inside both caps gets its reminder instead: the file holds this piece of work only; a rule for the repo, in every chat, goes in its AGENTS.md or `docs/<topic>.md`, and a rule for every repo in `~/.claude/AGENTS.md` (§ Repo docs).
  - A session.md growing into a board of work items is the failure the bar exists to catch.

- Before a deliberate compaction, the `workkit:checkpoint` skill APPLIES the conversation to the board:
  - every owner verdict, decision and question is enumerated first, then filed or commented onto its issue by the triage table;
  - every stage the owner's words moved is flipped (a spoken "X is done" on a qa item IS the grant to `status:complete`);
  - the `session.md` of the chat's own work folder is trimmed to what is in flight.
  - So the chat's findings survive on the board instead of in the scrollback.

## Issue anatomy

- **Every issue has ONE format**: a title in one shape, then one flat list of `## ` headings, in one order, each once and no other. Only the Spec holds `### ` headings, its two parts (§ Specs). A heading of the writer's own, inside a section, is `#### ` or lower.
  - The list lives in one file, `tower/app/targets/web/src/assets/js/libs/tower/github/issue-format.js`: each heading, what it holds, and the stage that asks for it. The gate, the forms, the kit's own filings and the dashboard all read it.
  - An agent files as a person does, from the form and never from memory. The form comes to it with the owner's order to file, and under a refused filing; everywhere else it copies a kit form from the repo's `.github/ISSUE_TEMPLATE/`.
  - No doc, skill or brief repeats the list. One that needs a heading names that one.
- **Filled** means any text but an HTML comment, so a form's hidden line fills nothing. A `## ` line inside a code block or a comment is no heading.
- Text above the first heading is not judged, so `Public: <url>` stays the first line (§ Capture). A `Depends on:` line stays a line of its own, anywhere, and the check passes over one in the Spec (§ Queue semantics).
- The body is the current version of the thinking; comments are the trail of how it got there.

- **When it is asked for**:

| What happens | What is asked |
|---|---|
| An issue is filed at `status:inbox`, `status:backlog` or `status:blocked`, or with no status | The title, and the headings due at filing |
| An issue is filed at any later status | The whole format, the Spec included |
| A flip to `status:specced` or `status:building` | The whole format |
| That flip on an issue leaving `status:building`, `status:qa` or `status:complete` | Nothing |
| An agent changes an issue's body | What the issue owes where it stands: the whole format at `status:specced`, the title and the headings due at filing at any other status |
| An agent changes an issue's title alone | The title's own rule |
| A person writes on GitHub's own page | Nothing: it always lands |
| Every other flip, and a close | Nothing |

- So an issue past `status:specced` is never held up, the heal's release of a quiet claim included. One answered at `status:blocked` goes back through `status:specced`, where an old one is rewritten before its work starts again.
- A question that comes up at `status:specced` flips the issue to `status:blocked` first. Its `- Open:` line goes in after that, since a specced issue may hold none.
- An agent's filing, edit or flip that misses is refused, each miss named: `safety:spec-guard` holds it on every `gh` call of a Claude session, from any folder ([`hooks.md`](hooks.md) § `safety:spec-guard`).
  - A GraphQL mutation and a GitHub tool of the agent's own are sent back to `gh`, where the text is read.
  - It is asked on this repo, on every repo this machine's roster knows as opted in and on the home repo. An issue on any other repo keeps that repo's own shape.
  - Every issue on the public repo paired with this one (§ Capture), linked to a private issue or not, takes its status, its close and an edit with no question asked: a stranger wrote its text, and the proof is on the private side.
  - The tower Board holds its own moves of a card to the same table, on the machine and in a published copy alike.
  - An issue filed or changed outside a session, on GitHub's own page above all, always lands. The look at the next chat's first message in that repo finds it (`docs:state-check`), and its next edit or flip asks.

- **The fixed forms**, the same words every time:
  - nothing to reproduce: `Nothing to reproduce.`;
  - a question: a line `- Open: <the question>` at the top of `## Decisions`. Answered, that line is rewritten as the choice made, with the date and who made it: the agent, or a person's login in a code span (`` `@<login>` ``), since a bare one notifies them;
  - no question open and no choice made yet: `None open.`;
  - a heading nobody can fill yet: `Open: see Decisions.`, its question in `## Decisions`;
  - a small item: `## Spec` holds `None needed: small item.` and nothing else but a `Depends on:` line. An agent finding real complexity behind that line writes the Spec before building.
  - By `status:specced` no line outside a code block starts with `Open:`, in any letter case, behind a list, checkbox or bold mark or none. That covers a question and a heading still waiting on it. A quoted line (`>`) asks nothing: its words are somebody else's.

- **The title** reads `area: problem`, in 10 words or fewer, the area counted: `desktop: the window flickers on wake`.
  - Code checks the colon and the count wherever it checks the body. That the title states the problem, never the change wanted, is the writer's part.
  - A program carrying a person's words keeps a title that fits. Else it files `note: <their words>`, cut at 10 words or 72 characters with `…`, the whole text in the body.
  - Two titles have fixed first words, which the kit searches by: `polish: <surface>` (§ How big is one issue) and the ship's `review notes from the <version-or-commit> ship: findings not fixed` (`skills/ship/SKILL.md` step 3.2b).

- **The rewrite**: an issue in another shape, a person's or an old one, is rewritten by a model before work on it starts.
  - The triggers: the refused flip and the refused edit, whose message names what is missing, and the look at a chat's first message, which hands the chat at most five issues to rewrite at once, with no word of the owner's.
  - The model already at work on the issue does it, so no code calls one:
    - an issue that needs a Spec: the spec pass's worker, whose draft is the whole issue (`skills/feature/SKILL.md` § 0a);
    - a small item: the agent making the flip, in triage or in the feature flow;
    - many at once: workers on `briefs/issue-rewriter.md`, one list of issues each.
  - Its rules:
    - every fact, link, number, quote and piece of code is kept;
    - nothing is made up. What the old text does not say is an open question, once its Spec, its choices and its later comments have no answer either. A finding, a limit and an example are no question;
    - an old Spec moves under `### Plan` and `### Contract` word for word, its other headings down to `#### ` or lower. A pointer to a heading the rewrite renamed follows it. A draft with no Contract goes under `### Plan` alone, and a placeholder ("None yet") is no Spec and gets no heading;
    - `## Done` has a line for each fault `## Problem` names, and may name a result the Solution already names. It never adds a check;
    - a part the comments say is built or shipped reads so in the body, never "to build" or "today";
    - a list taken from comments is whole, or says that it is not, and a quote cut short shows `[...]`;
    - what a proof or park comment says about behavior, a limit ("not until") or the ship is in the body too, or a line names that comment by its date;
    - a choice found in a comment goes to `## Decisions` with who made it. The comments stay where they are;
      - a choice is a ruling, the owner's or an agent's, or a known limit. A go, a claim, an order to ship and a proof line are none;
      - a person's name goes only on what that person said on that date. What an agent concluded from it is the agent's;
      - of two on one subject the later one stands, by the hour and not the day alone, its limits ("until X ships") kept. It is one line: the present choice, then `replaces` and the old one;
      - a later comment that overturns a measurement, a conclusion or a piece of advice changes every line that rests on it: the title, the Solution, Done and the last Decisions never disagree;
      - one with no name reads `not recorded who`, and one with no date takes the day the issue was filed;
    - a date stays as it was spelled, and a word like "today" becomes its date, the owner's own day: GitHub's times are UTC;
    - an outside project the old text does not explain keeps its link and gets no description;
    - a question that belongs to one line of a checklist stays in that line, in plain words, since a `- Open:` line holds the whole issue back;
    - a title that fits the check and states no problem is rewritten too;
    - text written by a person other than the owner stays whole, as a quote under `## Problem`.
  - It lands through one verb, on the session's own repo too: `workkit issue edit <owner/name> <N> --title <title> --body --read-at <time>`, the new body on stdin.
    - `<time>` is the `updatedAt` the issue had when it was read (`gh issue view <N> --json title,body,comments,updatedAt`).
    - The verb reads the issue again and writes nothing when the issue changed since, when the new text is not in the format, or when the text on GitHub is not in the format and the new one lacks one of its facts, each one named.
    - A fact is kept to the letter, but for an em dash in it: a comma, a colon, a semicolon, a hyphen, a parenthesis or a full stop may take its place, every word around it kept.
    - It does not watch plain prose, file paths or indented code: the writer checks those against the old text by reading.
    - A plain `gh issue edit` lands a body too, judged the same but for the time. The verb is the way for a rewrite, since it alone sees another chat's edit.
    - Refused because the issue changed: read it again, take in what changed, and run the verb with the new time.
  - `workkit issue check <owner/name> [<N>...]` lists each open issue that is not in the format, and what it misses. It asks one at `status:specced` for the whole format and every other one for the title and the headings due at filing.

- **An outside project is introduced on first mention.**
  - The first time an issue body or comment names a project or repo other than this one, it carries a link and a one-line description of what that thing is:
    - "workkit (ITW-Creative-Works/workkit), an agent orchestration and issue pipeline workflow system, and the plugin this repo's hooks come from", not a bare "workkit".
  - Later mentions in the same issue need nothing.
  - The reader is a future human or agent arriving cold, with no memory of the week the issue was filed.

- **Every repo this system touches is assumed PUBLIC: issues, PRs, and comments included.**
  - Issue content carries no secrets, no credentials, no tokens, and no private business or personal details.
  - A repo's name is never private, a private repo's too: it stays in the text, linked as any other, and nobody asks about it.
  - Sensitive context stays in chat or in local files.
  - The `safety:issue-guard` hook blocks the outbound `gh issue`/`gh pr` write when it can see a secret; the rest is judgment.

## Restating an issue: the cold-reader line

- Wherever an issue is restated outside its own page, it reads for a COLD READER.
  - A cold reader is someone who never opened the issue and does not know what its codename means.
  - Outside its own page means: the status digest, the triage and checkpoint Filed trails, the review report's findings, the build and verify handoff lines, the ship report, the owner's end-of-turn summaries.

- Every item is exactly ONE bullet, numbered, no exceptions, and its BOLD LEAD opens it. An issue line reads `- **N. [repo#N](url) [status]: short summary:** longer summary`, on one line, its lead holding, in this order:
  - the item's number first: 1 restarting every reply; a number the owner called by keeps it, and new items follow the highest of those;
  - then the issue link, its text `<repo>#N`;
  - then the issue's status in square brackets, `[qa]`, read from its `status:` label when the reply is written (the token, below);
  - then a colon and the short summary: five words naming what the issue is for (its problem or its change), eight at the very most, never what was done to it;
  - then a colon closing the bold. The longer summary follows it. The owner replies by number, and the bold words say what the number is about.
  - The token:
    - `[closed]` for a closed issue, `[merged]` for a merged pull request, the same `[closed]` for one closed unmerged;
    - an open pull request carries the status of the issue it closes, never `[open]`, since an open issue carries its label.
    - Every lead with a link carries the token, one whose link sits inside a question included. A lead with no link carries none.
  - A bullet, never a numbered list: an ordered list starting past 1 right under a heading line renders flat.
  - Sub-bullets nest under an item, and sub-bullets under those. A sub-bullet that is an issue line takes the next number of the same running sequence; a question takes its item's number and its own, `12.1`, `12.2` (the question shape, below); a plain part stays a plain sub-bullet.
- An open linked issue with no `status:` label to read carries `[unlabeled]`.
  - That is an issue in a repo that does not use the status labels, one that lost its label, an open pull request that closes no issue.
  - `[closed]` and `[merged]` win whenever they apply.
  - The token is a nudge to give the lead a status to read, by labeling the issue or linking the pull request to one.
    - It goes once the label lands.
- An item about no issue leads `- **N. five words**: the item`, its number from the same sequence.
- Each item's longer summary is one to three sentences, one when one says it, three the cap.
  - In this order: what was wrong (or what the thing is), what the issue changes, how to check it or what is needed.
- Every issue link's text is `<repo>#N`, in every reply, one repo or many (`workkit#385`, `dotfiles#273`).
  - So the reader never has to open a link to learn whose number it is.
  - The repo word is the last path segment of the repo's slug without a leading dot.
  - The prefix rides the link text only: the URL is unchanged.
- Titles, codenames, labels, pipeline words, and what was done to the issue this turn are never the substance, in the short summary or the longer one.
  - The section heading and the lead's status token carry the state; the sentences carry the meaning: what the issue is for.
  - What was done to it this turn (a label flipped, a comment or a pass recorded, a filing, a close, a ship it rode), said at all, is one trailing clause after the meaning, never in the bold. A Filed trail, whose job is what the run did, says it there.
- A check ask (the QA section, a Todos item) follows the same shape and the same order, one issue per bullet, with the check written in the bullet itself.
  - The QA section holds the items parked that turn, and each earlier one he has not answered, until he passes it, asks for a fix or drops it. Each is its own bullet, restated the same way.
  - Never a deferral ("check the comments", "each park comment says what to check") followed by a list of links: the restatement IS the ask.
- A decision put to the owner takes the question shape of `skills/interview/SKILL.md` § How questions are asked; about an issue, its issue line is the subject.
- Right: "- **3. [workkit#158](url) [qa]: tower filter:** `npm run tower` used to dump omega's whole startup wall or hide everything. Now it prints a starting line, hides the boot chatter, and shows the web server's live request logs. Check by running it." Wrong: "#158 (the tower filter work) is parked at status:qa waiting on your check."
- Right: "- **4. [dotfiles#449](url) [closed]: one commands folder:** The repo root held program files beside its docs; now every command lives under `commands/`, and `npm run setup` works unchanged. Shipped in 3.73.0 on your pass." Wrong: "- **4. [dotfiles#449](url) [closed]: rode the 3.73.0 ship:** I recorded your pass, and the same ship closed it."

- This section is the rule's ONE home.
  - The skills and the owner's personal output style point here and carry no wording of their own.
  - The `manager/profile` hook injects the one-sentence form every prompt, so the shape is in context without a second copy.
  - Shared logic and prose live in workkit; the personal layer references them.

## How big is one issue

- **One issue = one thing that ships at one moment.** Size is not the test.
  - A large piece of work that lands as a single release is one issue.
  - The test is whether the parts would ever need DIFFERENT states at the same time.
  - Cut VERTICAL slices where it makes sense.
    - An issue that runs thin through the whole stack (schema, backend, UI, test) and works end to end beats one horizontal layer that proves nothing on its own.
  - An issue carries exactly one `status:` label and closes against one CHANGELOG entry.
    - So parts that disagree about their state cannot share a row.

| The parts... | Shape |
|---|---|
| always ship together | ONE issue; list the parts as a checklist in the Spec's `### Plan` |
| serve one goal but ship separately, each needing its own state | a PARENT issue with GitHub sub-issues (`gh issue edit <child> --parent <N>`): a checkbox cannot hold a status label, a sub-issue can |
| share only a theme | SEPARATE issues, no parent |

- Sub-issues are also the dependency mechanism: work that waits on OTHER WORK stays `status:specced` under its parent.
  - The open siblings say what comes first, and each child is a real issue the queue query can see (a checkbox is not).
  - `status:blocked` stays reserved for waiting on a human decision.
  - A checklist line can be converted to a sub-issue from the GitHub UI the moment it turns out to need its own state.
    - So starting small costs nothing.

- **A later idea is always its own issue**, never appended to an existing one, however related.
  - Two MCP integrations decided days apart are two issues: they ship at different moments, which is the whole test.
  - Add a `relates to #N` line when the connection matters.
  - Merge two issues only on deciding they will ship as one.
  - Reach for a parent only when separate shipments serve one coordinated goal, never for taxonomy.
  - The fix-or-file rule below is this same ruling read from the other end.
    - Its fix-now half judges flaws in the work in the tree, never a new idea however near its file.
    - A later idea fails its litmus question (closing the existing issue would not finish the idea), so ideas stay separate.
    - A nit that would ship in the same sitting passes and attaches.

- **The fix-or-file rule**: what an agent does with a problem it notices while a batch's work is in the tree.
  - It judges every such finding, whoever raised it: a verifier note, a review lens finding, a worker's aside.
  - **Fix it now, without asking**, when any one holds:
    - it is in a file the batch already changes;
    - it is the same defect the batch is fixing, found in another place (a twin);
    - the new code does not match its sibling (a parity mismatch).
  - The dispatcher adds a fix-now finding as a follow-up line on the brief of the role whose paths it names.
    - The verifier re-checks it, so the batch grows and the board does not.
  - The feature flow caps the rounds that take such a fix (`skills/feature/SKILL.md` § 5).
    - The green `npm test` the qa flip requires on the final tree covers the last round's fixes. No other pass runs.
    - Past the cap, the finding is brought to the owner or filed like any other. A bug in a `safety:` hook is still fixed in the batch.
  - **Raise nothing**, never building, saying or filing it, when any one holds:
    - the false-positive list in `agents/reviewer.md` names it (a linter's catch, a taste with no written rule, and the rest);
    - it is a one-time thing (**The one-time test** below).
  - **Bring it to the owner** in every other case, while `findings.file` is false (the default): one bullet under **🧭 Findings** in the reply.
    - The bullet reads in the cold-reader line (§ Restating an issue).
    - A finding in another repo names that repo in its own item, by its folder's name or its `owner/name`, so his "81 fix" opens the issue it needs there (§ Labels, the cross-repo bullet). Where the item names none, the agent has to ask him for the repo first.
    - It asks file or drop in the question shape, the recommended one the question ("File it?", or "Leave it unfiled?"). The agent files nothing on its own.
  - **File an issue** only on the owner's "file", his yes to a question that asks to file or his order to fix a finding of another repo ("81 fix"), or at once when `findings.file` is true; each opens one ship's review-notes create per filing (`docs/hooks.md` § `safety:owner-pass`).
    - `file` alone files on the session's own repo. Filing on another repo needs his word for that repo too (his yes to "File it on `<owner/name>`?", "file it in workkit", or his order to fix the item that names it), and runs on that repo's `findings.file` (§ Labels, the cross-repo bullet).
    - `~/.workkit/settings.json` holds the setting, and a repo's `.workkit/settings.json` overrides it under the same key.
  - The litmus question decides where a filed finding lands. It is asked every time an issue is about to be created.
    - The question: *would closing an OPEN issue automatically mean this is done too?*
    - Yes → it belongs THERE, as a checklist line in that issue's `### Plan` or as a comment.
    - No, and it is a nit (it looks or reads wrong) → it rolls onto the surface's `polish: <surface>` issue below.
    - No, and it is a bug (it behaves wrong) or needs its own design decision → it earns its own issue.
  - A ship's review finding scored under 80 follows this rule too.
    - Only where a filed one lands is the ship's own: its review-notes issue (`skills/ship/SKILL.md` step 3.2b).
  - Why: this stops a review from growing the board sideways, one issue per finding. The batch in the tree absorbs them instead.

- **The one-time test**: is this problem a one-time thing?
  - Ask: on a healthy machine, with nobody changing anything, will this happen again?
  - No → one-time. Name the cause in one line of the report, rerun when it clears, and raise nothing.
  - Yes, or it has already happened twice → a finding, handled by the fix-or-file rule above.
  - Unsure → one bullet under `## Notes` of the chat's own `.workkit/state/<work>/session.md`, and raise nothing.
    - The second time it happens makes it a finding.

| One-time, never raised | Recurring, a real finding |
|---|---|
| The network is down or slow | Emulator processes stay alive after every interrupted run and hold their ports |
| An outside service has an outage | A test picks its port from a busy range and fails two runs in five |
| A tool downloads itself on first use and the download crawls | A step that needs a login fails on every fresh machine |
| The disk filled up during one run | A cache grows on every run until the disk fills |

- The line between the columns is recurrence, never the category.
  - A network problem that comes back on every run is a finding.

- **Bugs and failures that are filed get one issue each**, however small: each needs its own repro, its own test, and its own closing state.
  - The one exception is a shared ROOT CAUSE: one issue, the symptoms listed in it.

- **Polish, docs nits, and cosmetic findings ROLL UP** onto one issue per surface, titled `polish: <surface>`.
  - A surface is what one look verifies (the tower, a theme, the docs).
  - Search the titles first, since an open `polish: tower` wins over inventing a synonym.
  - It carries `status:inbox` + `type:enhancement` as its collecting state.
  - Each nit is one checklist line in the Spec's `### Plan` with its pointer (page or file): the ship-together part list, not work-state.
  - The owner's word to work the pass is its go: the list as it stands gets its `### Contract`, flips to `status:specced`, and its batch starts.
    - One worker works every line in one sitting, one look verifies, one CHANGELOG entry closes it.
  - At that flip the list FREEZES.
    - A nit arriving mid-build that the fix-or-file rule does not keep in the batch starts the NEXT rolling issue for that surface.
    - At most one is COLLECTING per surface at a time.
  - Its `status:inbox` is the collecting state, not an undrained capture.
    - Triage treats an open rolling issue as a destination, and the state-check announcement of it is expected.
  - Bugs never land here, however small: polish is "looks or reads wrong", a bug is "behaves wrong".

- The smell: an issue you cannot answer yes to, because yes would approve a part you have not decided. Split it.
  - Bundling by theme produces an issue that can never carry a true status and can never close.
  - #2 bundled four unrelated designs behind a chapter number from a retired plan file and blocked all four for days.

## Triage: the action that drains the inbox

- Every entry is routed to exactly ONE home:
  - a comment on an existing issue;
  - a new routed issue;
  - an issue on the home repo (cross-repo work or an idea with no repo, asked first);
  - another repo's issues;
  - `docs/`/`AGENTS.md` (a durable fact);
  - `_attic/inbox.md` (kept but rejected).

- **Three modes, one table**: the bare word drains everything (the cwd repo's inbox, the capture file, the HQ pass), issue numbers in the ask scope the run to ONLY those issues, and `merge` sweeps the open board proposing merges. Only the entries read differ; routing is the same table every time.
- **Search first, open AND closed** (`gh issue list --state all --search ...`), on the repo the entry lands in (`--repo <owner/name>` for another). A closed **not planned** issue is the rejection record, the only one. Cite it instead of re-pitching; a closed duplicate is no rejection.
- **The Filed trail is mandatory**: triage ends by printing it, one bullet per entry leading with where it landed, in the shape § Restating an issue sets. On a dump issue, that trail is the closing comment. Capture is only trusted when filing is visible.
- **Route by the Spec, not by enthusiasm**: `status:specced` is only for an issue in the format whole, its Spec written or the small-item line (§ Issue anatomy).
  - Anything still needing design stays `status:inbox` with whatever spec exists drafted into `## Spec` or a comment.
  - The flip authorizes nothing (§ Queue semantics, the Batches bullet).
- **The repo an entry belongs to is RESOLVED, never guessed**: a project name becomes an `owner/name` slug.
  - The slug comes through this machine's roster (`~/.workkit/.repos.json`) and that checkout's `git remote get-url origin`.
  - An entry naming a kit skill, hook, agent or engine file reads the plugin's own checkout the same way.
  - An entry no checkout here owns stays local, with the skip named.
    - The reason: the home repo takes only what no repo on this machine owns.
- Detection is automatic (the `docs:state-check` hook announces open `status:inbox` issues and a non-empty `.workkit/capture.md` at a chat's first message); filing stays deliberate. Full playbook: the `workkit:triage` skill.
  - The same hook hands the chat the open issues out of the issue format. Rewriting one is no triage: it moves no label and waits for no word (§ Issue anatomy, the rewrite).
- **Every FULL drain includes the HQ pass** (a scoped run reads only its named issues).
  - After the local sources, triage lists the home repo's open `status:inbox` issues and routes them with the same table.
  - That includes proposing graduation (below, § The global layer) when a cluster of captures points at one project.
  - No `site.repo`, or HQ unreachable: the pass names the skip; it is never silent.
  - There is no separate HQ command and no HQ session: this pass is how the nursery drains.
    - It needs only the network, never the clone.
  - HQ's backlog has no announcer in a chat either (the `docs:state-check` hook speaks for the cwd repo alone).
    - The tower Board and this pass are its two surfaces.

## Queue semantics

- **Working** = the issue carries one of these:
  - `status:building`;
  - or `status:qa`: the same work one stage on, waiting on the check rather than on the build (the owner's normally, the agent's own under `agent:ok`);
  - or `status:complete`: checked and waiting only on the next ship.
  - Each stage is its own label query:
    - `gh issue list --label status:building --limit 1000` for the work in flight;
    - `--label status:qa` for the work waiting on its check;
    - `--label status:complete` for the work waiting on the ship;
    - and `--label agent:claimed` for the agents' live claims.
  - There is no per-person queue: the assignee is a person's mark, not the claim.
    - So no query by assignee lists anyone's work.
- **Done** = closed `completed`. **Rejected** = closed `not planned`: the institutional no, and the thing triage cites.
  - **Duplicate** = closed `duplicate`: nothing was built on it, and its content lives on in another issue or issues; `--duplicate-of` names the one that holds it. Never a rejection, and never cited as one: triage's dump, graduation and merge closes are duplicates.
- Queue order: `priority:high`, then unlabeled (= normal), then `priority:low`. GitHub has no manual ordering; `priority:` is the substitute.
  - The batch plan holds the build order (the Batches bullet), always complete batches first, then building ones, then waiting ones; inside each of the three, batches keep the order they had until one moves.
  - A new issue is stored where `workkit batch add` puts it: batch n with `--batch <n>`, an open one first, or a new last batch with `--new` or with none open; `workkit batch move` changes the order among the batches of one status.
  - No code orders the plan by priority or dependency: the manager does, by a move (the Batches bullet).
- **Within one priority, order by dependency, risk, and reviewability**:
  - blockers first (work other issues wait on), then bugs;
  - then shared seams (the file or module several queued items all touch);
  - and only then dependent feature work.
  - A seam changed once is reviewed once. Changed under three features in flight, it is reviewed three times and merged badly.
  - This is the order the autonomy loop uses to pick its next item. The batch plan keeps it only where a join or a move puts it (the queue order bullet).
  - A dependency has a MECHANICAL form: it is written with `gh issue edit <N> --add-blocked-by <M>`.
    - Only blocked-by is ever written, since GitHub keeps the inverse and the two directions cannot drift.
    - An inline `Depends on: <owner>/<repo>#<n>` line in the body is the cross-org fallback.
    - Everything that reads them merges that line with the native edges.
  - The semantics are advisory: an open blocker orders its issue later and is named beside it.
    - No label ever moves because of one.
- **Batches**: related issues ride ONE commit, and the ship closes the lot.
  - A batch is a group of work to build, never a group of issues waiting for Specs.
    - An issue at `status:inbox` is put into the batch it will be built in, at inbox, and specced during that batch, before its go.
    - No batch exists only to write Specs.
  - They are built in parallel groups on the shared tree, with one feature-developer and test-developer pair per group.
    - The grouping and the crew: `agents.md` § Batches.
  - Related means one surface or one concern (the same folder, hook or skill, the tower, the jobs), or one issue must land before another.
    - A shared stage is never a relation: needing a Spec groups nothing.
    - It groups the open issues no piece of work holds. A plan is one piece of work, so an issue of it joins an open batch, a building one before a waiting one; what gives it a batch of its own: `agents.md` § Batches, what fits an open batch.
    - A claim of an issue no batch lists joins the first building batch with room for it, else is a batch of its own.
  - A new batch starts from the open `priority:high` issues and takes in every open issue related to them, whatever its own priority.
    - High issues that share nothing get a batch each, never one mixed batch.
    - With no high issue left to plan, the unlabeled ones lead, then the `priority:low` ones.
    - A related issue too large to ride along gets a later batch of its own: `agents.md` § Batches, what fits an open batch.
    - A waiting batch that holds a `priority:high` issue goes ahead of the waiting ones that hold none, by a `workkit batch move`. Between two that each hold one, the "Within one priority" bullet decides.
    - A blocker still goes ahead of its dependent, and the owner's word overrides any of it.
  - The work decides the size, never a number: fewer larger batches over more smaller ones.
    - The `batch` caps (`maxBatches`, `maxSize`, § The model) are a ceiling, never a target: they refuse a plan far past normal work, and no batch is sized to meet them.
  - An issue alone is a batch of one.
  - When a batch starts and grows is the start rule bullet of `agents.md` § Batches.
  - The batch plan holds them: the work folder's `.workkit/state/<work>/batch.json`, each open issue the owner gave (`status:inbox` through `status:complete`) in build order, each issue by its repo and number, and each issue in one work folder's plan alone.
    - Each batch is `waiting` for the owner's go, `building` or `complete`; a batch whose every issue closed leaves the plan.
    - Each batch carries an id, a uuid code sets; a name of 3 to 5 words saying what it is for; and a description of 5 to 10 words saying what it does. `workkit batch add` and `workkit batch edit` refuse a name or description outside those counts.
    - `workkit batch` adds to it and changes it, and the `workflow:batch` hook gives its ``**[<work> • Batch N/M • <name> • `<status>`]**`` line on every prompt whose chat's work folder has a plan (`docs/hooks.md` § `workflow:batch`).
    - The plan holds no batch number: a number is the one this session's last `workkit batch show` printed, or one a refused `workkit batch add` gave after those (`docs/hooks.md` § `workflow:batch`, the session's list).
    - How a batch starts, and when the next one builds: `agents.md` § Batches.
  - What authorizes a build, its one home: the owner's go on the issue's batch, which accepts its Specs (`workkit batch go <n>`).
    - For an issue that joined a batch already building, his go on that issue once its Spec is shown to him.
    - Or the claim of an issue carrying `agent:ok`, which needs no go and moves it into the first batch at `building` with room for it, else into one of its own.
    - The flip to `status:specced` authorizes nothing: it says only that the Spec is written.
    - Work is "authorized" in the manager's standing instruction when it is specced and its Spec is covered by one of those.
    - The flow itself, from the ask to the ship: `agents.md` § Batches.
- **`agent:claimed` is the claim; the assignee is a person.**
  - An agent session claims an issue by adding `agent:claimed` in the edit that moves it to `status:building`.
  - Every other session skips an issue already carrying it.
  - That is the whole anti-double-work mechanism, and it needs nothing shared but the issues.
    - `.workkit/` is per developer, so there are no merge conflicts and no lane collisions.
  - The assignee is whoever answers for the work, set by hand and never read as a claim.
  - The agent's bookkeeping posts as `workkit-agent[bot]`, which cannot be an assignee.
    - So the claim comment names the bot and the session's owner.
  - A person working an issue by hand moves it to `status:building` themselves.
    - A claim starts only from `status:specced`, so no agent picks it up.
- **A claim that goes quiet is released.**
  - An agent that dies mid-work would otherwise lock its issue against everyone forever.
  - So the daily standards heal sweeps: an open issue carrying `agent:claimed` loses the label when its last activity is more than 24 hours old.
    - A `status:building` one goes back to `status:specced` in the same edit.
    - It keeps its assignee, and gets a comment saying the sweep did it.
  - Only the label expires: a person's own work has no timer.
  - A heal that cannot reach GitHub releases nothing at all.
- **Re-validate immediately before starting.** Between finding an eligible issue and starting on it, its labels can change: another session added `agent:claimed`, the status moved, or the owner pulled `agent:ok`. Re-read them at the moment work begins, not at the moment the queue was listed, and stop if any moved.
- **Collapse on ship**: the turn that writes the CHANGELOG entry also closes the issue with a pointer to that entry. A `Fixes #N` trailer in the commit does both on push.
- **An issue is the work item; a PR is the delivery vehicle.**
  - The issue holds what and why, the plan, the state labels, and the decision trail.
  - It can live for months and survive many attempts.
  - A pull request is one reviewable diff with checks, born from a branch and finished at merge.
  - It carries the `Fixes #N` trailers of every issue its ship completes, a batch's included.
  - The issue closes when its work ships, not when a PR merges partway there.
- **Delivery is hybrid, decided by WHERE the work runs**:
  - A local session runs the hooks, so it commits DIRECTLY to the default branch, whether or not the owner is watching.
    - The exception: the owner says `pr` (the ship's `--branch`), or the work sits on another branch: the branch decides the path, the same on a machine and in the cloud.
    - The local hook gates (tests, review, message lint) are its enforcement.
    - A PR would re-review work they already reviewed.
  - A PULL REQUEST is the path everywhere else:
    - a cloud session (`CLAUDE_CODE_REMOTE=true`, an agent started by the `agent:ok` label or an @mention, or the owner's own);
      - there the owner's "ship" is the ask the cloud platform needs before a PR;
    - an outside contributor;
    - the owner's literal `pr`;
    - or a work branch.
  - PR mechanics: ONE pull request carries the work commit and then the `chore(release)` commit, both pushed to its branch.
    - The branch is a cloud session's own `claude/<name>`, a local work branch, or the one a local ship from the default branch starts with `--branch` (`issue/<N>-slug`, no issue → `ship/<slug>`).
    - The ship's `merge` stage opens the pull request when none is open, waits for its checks, and lands it as ONE merge commit, never a squash.
    - That commit's subject is the work commit's, and its body carries the `Fixes #N` trailers.
    - So the CHANGELOG's commit links stay valid, and nothing pushes to the default branch directly.
  - The merge runs under the owner's `ship` word, or an `agent:ok` on every issue the ship's `Fixes` lines name, which covers the ship through its publish ([`hooks.md`](hooks.md) § `safety:owner-pass`).
  - The `workkit-checks.yml` workflow installed by the standards heal runs the test suite on every PR, in the kit's own repo as in every other.
    - So an author without the hooks still meets the bar.
  - It also runs on every push to the default branch but a release push (every change the CHANGELOG or a version stamp).
    - So direct work gets the clean-runner suite too.
  - A red check is fixed on the branch, never merged around.
  - On the direct path the `chore(release)` commit pushes straight to the default branch after the work commit.
    - The changelog backfill needs the work commit's pushed sha.
  - The push that brings a release commit to the default branch, direct or a PR's merge, runs the caller's `release` job.
    - That job makes the GitHub release; the ship's `release` stage only waits for it, then runs its `afterRelease` hooks.
    - So a cloud session releases the way a machine does.
  - The standards heal also makes the kit's two GitHub rulesets on the default branch, as a best effort. It quietly skips them where GitHub refuses (free-plan private repos).
  - `workkit: tests must pass before a merge` refuses a merge or a push until the caller's check, `checks / test`, has passed. An admin of the repo gets past it.
    - That check is the suite the caller runs, the fan-in of its every leg, so a repo with Windows runs still requires one check.
    - The owner's direct push passes as an admin's. So the push run, not the ruleset, is what checks direct work.
  - `workkit: no force push or deletion` refuses a force push to the branch, and its deletion. Nobody gets past it, an admin included.
    - Renaming the default branch, or making another branch the default, needs this ruleset disabled first.
  - To switch either one off, disable it: the heal leaves it as found. A deleted or renamed one is made again at the next heal.

## CHANGELOG entries

- The git history carries the full story: why a change was made, what was tried, what the review caught.
- The CHANGELOG is the INDEX a human scans to answer "what changed in this version, and does it affect me?".
- An entry that repeats the commit body is a second copy of a fact that already has a home.
- So an entry is **one short paragraph that points at the depth**, in the shape of `@changesets/changelog-github`.
- The contributor field stays even in a repo with one maintainer.
  - The reason: that is not a permanent condition.

```
[Unreleased]   - [#4](../../issues/4) - Plugins install from settings.json instead of being tracked as files.
released       - [#4](../../issues/4) [`1de1308`](../../commit/1de1308) Thanks [@who]! - Plugins install from settings.json.
```

- Every link is written SHORT, so the repo URL appears nowhere in the file.
  - `../..` is a relative link GitHub resolves against the blob path (it also follows a fork).
  - `[@who]` is a markdown shortcut reference. Its one definition sits at the bottom of the file, however many entries a person appears in.
  - The depth assumes a CHANGELOG at the repo root.
- **Nobody types the metadata.** During ordinary work you write only the issue link and the sentence.
  - The commit link and the handle are filled in at release time by `~/.claude/workkit/changelog/changelog-links.js`, which the ship's release commit runs through its own functions.
  - It finds each entry's commits through the closing trailer they already carry (`Fixes #N`, or any keyword the commit gate reads).
  - The release links an entry no such commit closes to the commit that wrote its `[Unreleased]` line, the commit a code-only item's code rode.
    - That link needs the owner's pass: the release reads the issue, and one not at `status:complete` and not closed refuses the release, naming the entry and its stage.
    - A `--keep` entry takes no such link; its link waits for the release that moves it.
  - The release refuses, writing nothing, a moved entry with neither a closing commit nor a committed line, and an issue stage gh cannot read.
  - The `changelog-links.js` command line links through closing trailers alone, and names each entry no commit closes ("add a `Fixes #N` trailer").
  - Re-running it is a no-op.
  - The commit link is derivable offline (remote URL plus sha).
  - The handle needs the GitHub API, so it is written when resolvable and never demanded.
    - An offline release still produces a valid CHANGELOG; only an entry linked by its line needs gh, for its stage.
  - Both callers resolve the handle through one resolver, `thanksResolver` in `changelog-links.js`.
    - Where the repo's merged settings say `commit.attribution` false, a commit whose git author is a Claude identity (`claudeIdentity`, [`hooks.md`](hooks.md) § `safety:commit-attribution`) gets no thanks, read from git alone with gh never asked.
    - The commit keeps its link, an entry a person's commit closed too thanks the person alone, and a skipped commit is no unresolved handle.
    - The Contributors section gains no Claude handle; a definition already there is carried over, as every one is.
- It fills **`[Unreleased]` entries only**.
  - That is why the ship's release commit runs it BEFORE moving them into the version section.
  - A released section is history and is never rewritten.
- The rules, with `~/.claude/workkit/changelog/lint.js` (`workkit changelog lint`) as their machine SSOT:

| Rule | What it asks |
|---|---|
| `issue-link` | The entry starts with `[#N](url)`, or the literal `(no issue)` when nothing is filed |
| `separator` | A hyphen surrounded by spaces (` - `) divides the links from the text; never an em dash, so the no-em-dash rule has no exception |
| `word-cap` | At most 50 words of prose (the links are not counted) |
| `one-paragraph` | One paragraph: a second one is detail that belongs in the commit or the issue |
| `commit-link` | An entry in a RELEASED section carries its commit link. `(no issue)` entries are exempt: with no issue there is nothing to look up, and a hand-typed sha is what this format avoids |

- The rules are enforced at write time by the `docs:changelog-guard` hook and at commit time by the `safety:commit-gate` hook.
  - The commit gate is the authority of the two: it sees hand edits made outside the tools.
  - Both judge only the lines a change ADDS, so adopting the format never bounces a repo for its history.
  - The `commit-link` rule makes an un-backfilled release commit impossible.
    - Moving an entry into a version section is what subjects it to the rule.
- Three things are deliberately NOT entries, because a guard that judges them bounces correct work:
  - anything inside a fenced code block (a CHANGELOG documenting its own format);
  - anything under a `##` heading that is not a version section (a prose appendix);
  - and any flush-left line following a bullet, which is what keepachangelog's `[1.0.0]: <url>` reference footer is made of.

## Who decides

- **The setting `decisions.ask` says which choices the owner is asked**, and every choice made without him is written on its issue. This section is the rule's one home: every skill, brief and doc points here.

| Level | He is asked |
|---|---|
| `all` | every choice |
| `some` | when a choice is hard to undo, or has no clear best; the rest are made for him and listed at each go, so he can change them |
| `few` | only what the agent cannot do without him |

- The kit's default is `some`. A value that is none of the three asks him every choice, and the manager's reminder says so on each prompt.
- The agent judges which side a choice falls on: no code reads the words of a choice.
- A fact is never a choice: the agent finds it out (`skills/interview/SKILL.md` § Rule zero).
- **A choice that is not his is the agents'.**
  - The spec worker makes it in its draft, and the manager rules on it. One that comes up after the draft is the manager's.
  - At `some` and `few`, each one is written under the issue's `Decisions` heading, with who made it (§ Issue anatomy).
- **Of the rest, the question for a batch's go lists the ones he would notice**: what he or a user would see, read from the `Decisions` heading of the batch's issues.
  - They stand over the question, one plain sub-bullet each, so the question keeps its plain shape and the kit still records it:

    ```
    - **2. batch 2, sign-in fixes**: Both Specs are written. The choices made for you:
      - [app#12](url): a wrong password shows one line under the field, not a popup.
      - [app#14](url): the button reads "Sign in", not "Log in".
      - **2.1 Go on batch 2?**
        - **a. Yes, go** (Recommended). Both Specs are ready.
        - b. No, change one of them first.
    ```

  - The question for the go of an issue that joins a building batch lists its own the same way.
  - One he changes sends its issue back as a rejected Spec goes (`agents.md` § Batches, step 4).
  - One made after the go is listed at no go: the check at `status:qa` shows him the change.
- **The level never touches his permissions.** A commit, a push, a ship, a deploy and a new issue on another repo need his word at every level, so does the go on a batch, and so does any other act a doc keeps for his word.
- An issue carrying `agent:ok` asks nothing at any level. Its choices are written under `Decisions` all the same.
- His word in chat beats the level for the work it is about ("grill me", "you pick").
- **The level is the one of the repo the chat works in**, and it reaches each agent on a road that is there already:
  - the manager hears it from its reminder on each prompt ([`hooks.md`](hooks.md) § `manager:profile`);
  - the spec worker reads it in its brief, which the manager fills from that reminder;
  - any other agent with an open choice reports it to the manager;
  - a chat that gets no manager reminder (by default one on Sonnet or Haiku, or `manager.enabled` false) reads the key itself: the repo's file, then `~/.workkit/settings.json`, then the kit's defaults.

## Specs

- **A spec is not a file. A spec is the `## Spec` section of its issue body**: one home, always current, always attached to the work it describes.
  - There is no `plans/` directory and no plan frontmatter.

- **Editing beats appending.** The body carries the current version of the proposal; a superseded paragraph is rewritten, not struck through. `## Decisions` holds each choice as it stands and who made it; the comments carry the trail: what changed, and why.
- Specs are PROPOSALS. **No checkboxes, no work-state inside the `## Spec` section**: state is the issue's labels and open/closed; an assignee names a person, never a state. The one carve-out is the ship-together part list (§ How big is one issue): parts, never work-state.
- **Writing the Spec earns `status:specced`; the owner's go is the authorization.**
  - The manager flips the issue to `status:specced` the moment the spec pass has finished its draft and the body is on the issue, so a specced issue never carries an open owner decision. No accept is asked for.
  - The go is the owner's recognition pass over the Specs it covers (§ Queue semantics, the Batches bullet).
  - With `agent:ok`, an agent writes the Spec, flips it, claims it and builds it, with no go.
- **A written Spec has two parts: its `### Plan`, then its `### Contract`**.
  - A `None needed: small item.` spec has neither.
  - The Plan opens with one plain sentence stating the behaviour rule, then says how it gets built.
  - The Contract has three parts: **Files** (the paths that change or appear), **Names** (functions, flags, fields, messages), and **Cases** (one line each: given X, then Y).
  - The build reads it from both sides:
    - the test-developer writes one test per Case from the Contract and the issue's text above its Spec;
    - the feature-developer builds the Names from the Contract and the Plan;
    - and the verifier maps Cases to tests (`agents.md` § Crew sizing).
  - The flips to `status:specced` and `status:building` ask for both parts of a written Spec, filled (§ Issue anatomy, when it is asked for). What stands in them is the writer's part: no code reads the Plan's first sentence or the Contract's three parts.
- **The choices that are the owner's are asked before the flip to specced**, so a Spec with an open question of his never flips.
  - Which ones are his, and where the rest are written: § Who decides.
  - Each is put to him with a recommendation (the `workkit:interview` skill is the mechanism). One he already made in chat is not asked again.
- **The draft is one worker's**: the spec pass, `skills/feature/SKILL.md` § 0a.
- **Promotion**: when a spec's content is validated in practice, its durable parts move to `docs/<topic>.md` (with `AGENTS.md` pointing at them), and the issue closes citing that path. Docs follow validation, never intentions.
- **Rejection** is closing the issue as **not planned**, the one rejection record (a duplicate close is none): the institutional no, at every scale. Nothing turned down leaves a file behind; the closed issue IS the record, and triage cites it instead of re-pitching (`gh issue list --state all --search ...`).
- A design too large for one issue splits into sub-issues, each carrying its own `## Spec`. A design worth keeping but not now is `status:backlog`, body intact.

## Handoffs

- Read-once context docs ("write what you'd need after your memory is erased").
- Never carry GO markers or standing instructions: a gate is a `status:blocked` issue with the question in a comment.
- After consumption → `archive/` beside them.

## The global layer

- **State lives in cloud surfaces; disks hold only scratch that never syncs**.
  - Work is issues, and summaries are Discussions on the home repo.
- **Generated records are never files**, not in a repo, not on a machine.
  - Anything a machine produced and a human reads is published where every machine can see it.
  - So no laptop is the one place a record exists.
- What is left on disk is scratch (the capture inbox, session state, caches, logs), and none of it is a source of truth.
- Two surfaces, both generic.
  - There is no assumed folder layout anywhere, and no path outside them but one.
  - The one is the kit's cache folder, `~/.cache/workkit`: scratch, the run folders of `workkit prove`, `workkit proof red` and the ship's publish (when the folder differs from HEAD) under `proof/`, and the red-proof snapshots under `snapshot/` (`workflow/README.md`, `cacheDirOf` in `hooks/mods/log.js`).
    - And under `test-runs/` one small file per test run going on, by which they share the computer's workers ([`tests.md`](tests.md) § The kit's runner).
    - And under `test-times/` one file per package with how long each of its suites and workspace packages last took, here or in the cloud, by which its next run starts the longest first (the same section).
    - And `run-times.json`, how long each package's last whole green run took, its parts in the cloud included, and `cloud-starts.json`, the times of the last hour's cloud sessions ([`tests.md`](tests.md) § A run in the cloud).
- **The kit clears its own leftovers**, with no command to type.
  - A snapshot goes at the flip to `status:complete` or the close that ends the last issue it was taken for ([`hooks.md`](hooks.md) § `workflow:snapshot`).
  - Once a day, the first message of a chat in any opted-in repo starts a cleanup of the whole machine in the background ([`hooks.md`](hooks.md) § `workflow:standards`).
    - It takes what a killed or finished run left: snapshots and their half-made copies, proof run folders, temp folders, old markers, lock folders, test run logs, old test times, cut-off writes, and a cloud test run's branches on the home repo.
    - A snapshot nobody claimed for `snapshot.keepDays` days goes too (§ The model), unless an issue it was taken for is at `status:building`.
  - It never takes what a running process uses, nor a thing it cannot be sure about: that stays for another day.
  - It leaves what only a person can judge: a work folder that holds something, and a proof run folder still holding live files.
- **1. `~/.workkit`**: workkit's user-level home on any machine (`$WORKKIT_USER_DIR` overrides it).
  - It is a PLAIN FOLDER and never a git repo.
  - Nothing in it is versioned, so nothing in it has to be kept out of a commit.

| Surface | Job |
|---|---|
| `settings.json` | HAND-EDITED: the machine's layer over the kit's defaults (in full under this table) |
| `agents/` | HAND-WRITTEN: the personal add-ons, one `<name>.md` per kit agent, the layer under each repo's committed `.workkit/agents/` ([`agents.md`](agents.md) § Personal add-ons) |
| `.repos.json` | MACHINE-MAINTAINED: the `repos` map, the roster (below) |
| `.machine` | MACHINE-WRITTEN: the name this machine's list of repos is published under, taken once (`workflow/README.md`, the `publish/site-repos.js` entry) |
| `.cache.json` | DISPOSABLE: the cached GitHub node ids and the upstream-news cursor. Safe to delete; every reader rebuilds what it does not find |
| `jobs/` | Scheduled-job state (marks, caches). Machine-local by definition; never a record |
| `cloud/` | MACHINE-WRITTEN: `test-task.json`, the address and the token of the task long test runs go to, readable by the owner alone ([`tests.md`](tests.md) § A run in the cloud) |
| `awake/` | MACHINE-WRITTEN: the list of what keeps this computer awake, a file per hold in `holds/`, and the running manager's record and lock, both gone once nothing holds (`workflow/README.md`, the `awake/` entry) |
| `logs/` | MACHINE-WRITTEN: the machine commands' logs, `setup.log`, `update.log`, `doctor.log` and `publish.log`, each one whole plain run replaced by the next, never holding a token or a sign-in code (`workflow/README.md` § The one command), the daily cleanup's `leftovers.log` (above), and `awake.log`, a line per hold taken or dropped. Scratch, never a record |
| `morning.d/` | HAND-WRITTEN: the owner's own scripts, which the local morning runs last, in name order (`jobs/README.md` § The morning on this machine) |
| `tower/` | The clone of the home repo: the ONE git repo in the global layer, and the subject of everything below |

- **`settings.json`**, the table's first row in full:
  - It is HAND-EDITED, seeded holding no setting (`{}`).
  - It is the machine's layer over the kit's `defaults/settings.json` (§ The model, the merged view), so an absent key reads the kit's default.
  - It holds the site options:
    - `site.repo` (the home repo, below);
    - `site.publish` (the all-or-nothing publish switch);
    - `site.url` (the custom domain);
    - and `site.sidebar` (link groups the dashboard build appends to its sidebar).
  - It holds `autoEnable`, whether workkit sets itself up in every repo (§ The model), which no repo's file overrides.
  - It holds any other setting for every repo on the machine, among them:
    - `findings.file` (whether an agent files a finding on its own, § How big is one issue);
    - `decisions.ask` (which choices the owner is asked, § Who decides);
    - `docs.bullets` (whether a markdown write must keep the doc shape, § Enforcement);
    - `commit.attribution` (whether a commit may credit Claude, by its identity, its message or the release's thanks, § The model);
    - and `docs.paths` (which markdown the shape check judges, § Enforcement).
  - A repo's `.workkit/settings.json` overrides it under the same key.
  - Its `enabled` turns no repo on.
  - `site.publish` is THREE-STATE: `true`/`false` are answers, and null (the default) is a machine nobody has asked yet.
- **2. The home repo**: one private GitHub repo, `<login>/workkit`, created by `workkit setup`.
  - It is named in `~/.workkit/settings.json` as `site.repo`, and cloned at `~/.workkit/tower`.
  - It is for big cross-repo work, a parent with a linked sub-issue holding the work in each repo; one repo's work is filed on that repo. An idea for a project with no repo yet is filed there too.
  - Every new issue on it is asked first: it opens on the owner's yes to an ask alone (§ Labels).
  - Its issues carry the standard's labels and issue anatomy like every other repo's.
- It is also a real PROJECT: the clone is the tower's dashboard, seeded from the kit's own `tower/app`.
  - It is shaped like any other site project: a brand root with `targets/`, `config/`, its own `.gitignore`.
  - Nothing generated is committed as source: there is no project list in it, and no build output on its default branch.
- **The clone is ENGINE TERRITORY and is never hand-edited.**
  - It carries no `.workkit/` of its own (no participation flag, no capture file).
    - The reason: the engine knows it BY PATH rather than by a committed file.
    - Every user-owned option lives in `~/.workkit/settings.json` instead.
  - The heal never registers it on the roster; the tower's board discovers it by that same path.
- **Setup creates it and nothing else ever does.**
  - The wizard detects the login, creates the private repo, clones it into `~/.workkit/tower`, and seeds the project when the clone is empty.
  - It installs its dependencies, enables Discussions and Pages, and asks the one question the publish path leaves: whether to publish the site at all.
  - Each step is idempotent; each failure warns with the exact fix, and the wizard carries on.
  - **Nothing is ever converted or adopted**: an absent path is cloned, and the right clone is a no-op.
    - Anything else already at that path stops the home steps.
  - The daily path and the session hook never create or clone the home repo, nor enable anything on it.
    - The one exception is the `gh-pages` branch, which is generated output and belongs to the publish that generates it.
- The seed copies the two `@omega.js` npm pins as they are.
  - A `file:` spec, which only a maintainer's tree left in local mode carries, is made absolute against the machine that seeded it.
  - The reason: a relative one means nothing in the clone.
- Its **issues** are the cross-repo work and the ideas the bullet above names. The owner's own captures outside every project also land there, for triage to route:
  - a `workkit note` run outside every participating repo files its note there directly, as a `status:inbox` issue;
  - the owner runs that command himself, so it is his yes, and an agent's new issue there still waits on an ask;
  - triage's HQ pass routes each such note to its home, as `skills/triage/SKILL.md` says.
  - There is no inbox file outside a project, so that one path needs the network.
    - Offline, the capture CLI prints the note back and exits non-zero rather than buffering it anywhere.
- It is also the **nursery** for projects that do not exist yet.
  - An idea with no repo becomes a `type:idea` issue there, and related notes accumulate as comments on it.
- **Graduation is the owner's word: the system proposes, never creates**.
  - Triage's HQ pass proposes it when captures cluster around one project.
  - The owner's yes executes it, and creation always settles who OWNS the new repo (the personal account or an org, never assumed).
    - The last question names the repo in full ("Create the private repo `<owner>/<name>`?"), and his yes to it is good for that repo alone.
  - The mechanics (transfer or recreate, the three questions a new repo is asked, the enable question) are the `workkit:triage` skill's § Graduation.
  - No automation ever creates a repo or moves an issue on its own.
- **Unset `site.repo`, or no clone yet**: triage says so and leaves global entries where they are.
  - Nothing is invented, and nothing is filed into a project repo it does not belong to.

- **The roster replaces the walk.** Nothing scans a filesystem root for repos.
  - Whenever the engine touches an enabled repo (`workkit enable`, the daily heal), it records that repo's absolute path.
    - The path goes under `repos` in `~/.workkit/.repos.json`, as `"enabled"`.
  - An entry is pruned on the same contact when one of these holds:
    - it says anything but `"enabled"`, since a no lives in the repo's own file;
    - its path is gone;
    - its committed `.workkit/settings.json` is gone;
    - or its committed file no longer says `"enabled": true` (a file that cannot be read as JSON excepted).
  - The committed per-repo file stays the SSOT of membership.
    - This list is a self-maintaining machine-local INDEX of it, and the tower reads it.
  - A repo never opened on this machine is not on that machine's dashboard, correct by definition.
  - The roster is the ONLY thing the daily heal owes the global layer from a project repo's session.
    - The clone carries no opt-in and is never registered on the roster.
  - The clone IS healed, by the engine itself, at setup and each morning's publish.
    - The heal is scoped to what makes a repo fileable into: labels and issue forms, no session scaffolding.
  - `workkit doctor` reports the count, the clone's state (unset · absent · clone · other), and how it stands against its upstream.
    - A diverged clone is reported and healed by pull-rebase, never by a force push.

- **Capture surfaces, all draining through triage:**
  - `workkit note` → the nearest inbox, or a new `status:inbox` issue on the home repo when no participating repo is nearer;
    - when there is no clone yet or no network, a plain refusal, the note handed back;
  - an editor → the inbox file directly;
  - phone or web → a new issue on the home repo (the GitHub app is the interface: there is no second UI);
  - the tower's intake dialog → any repo on this machine's roster, which is what its repo list offers.
    - A home repo that is not cloned on this machine is reachable from GitHub, not from that dialog.

- **Summaries and briefs** are generated records, so they are never written to disk.
  - The daily summary is published as a Discussion on the home repo in the `Daily` category.
  - The rollups are published in `Weekly` and `Monthly`.
  - Each reads its inputs back from the API rather than from any folder.
  - GitHub offers no way to CREATE a discussion category (there is no such mutation).
    - So setup opens the page that makes them and polls until they are there.
    - Where it cannot ask, it prints the pointer.
    - Until they exist, the delivery publishes in the repo's default category, saying so every time.
  - No home repo, no network, or an API that refuses: the step logs its reason and exits 0.
    - That is the same doctrine the brief runs under.

- The morning brief publishes the same way, as a Discussion titled `brief: <YYYY-MM-DD>`.
  - The title is what identifies it, since the category it lands in is whatever the fallback resolved to.
  - It is also the ONLY record of how far the upstream Claude Code news has been reported.
    - Each brief carries one machine-readable line, `<!-- cc-news: <version> -->`.
    - The newest brief carrying one is the cursor the next morning counts from.
    - Nothing on a machine records it, so a machine that has never published reports no news and seeds the cursor instead.
  - The board is READ BEFORE it is written, twice over:
    - a title already posted for today is not posted again;
    - and a board that could not be read publishes no version line at all.
      - An unreadable board is not an empty one.
      - The last published cursor must outlive a morning that could not see it.
  - WHERE the brief is composed is not this spec's business.
    - A laptop and a cloud runner publish it the same way, which is precisely why the title check comes first.

- **The published dashboard.** The tower project in `~/.workkit/tower` is built locally by the engine.
  - It is pushed to the home repo's `gh-pages` branch, which GitHub Pages serves from the branch ROOT.
    - So no build output ever exists on the default branch, and no folder is named for a Pages rule.
  - The board is readable from a phone, and nothing about it is baked in.
  - The published pages speak GitHub live from the browser (reads, the Board's drag and the intake dialog alike).
    - They use a token the viewer supplies and localStorage alone holds.
    - So at most one file is published beside them: `data/home.json`, naming the home repo and the branch its roster is on, and nothing else.
  - The central copy, built from this kit for every viewer, carries none and finds each viewer's home repo from their token.
  - The roster of repos to sweep (`data/repos.json`) is written to that repo's DEFAULT branch.
    - It is read back through the API with the viewer's token.
    - Pages is public even on a private repo, which is why no issue data is ever written into it, nor the list of a person's repos. One repo's name is never private (§ Issue anatomy), but the whole list is not for a public page.
  - Whether anything publishes AT ALL is `site.publish`: the same owner's call and the same default off, all or nothing.
    - It is checked before the build, and taken at its word: the engine detects no plan and checks no visibility.
  - The owner is ASKED for that call once, by the interactive `workkit setup` that built the publish path.
    - An answer of either kind is never asked for again; unanswered publishes nothing while it waits.
    - A fresh yes is asked one follow-up (the custom domain, enter for none).
    - Then the setup that ends with the switch on publishes the site itself, so the first pages carry their CNAME.
  - The daily job publishes after the brief, and `workkit publish` does it on demand.
    - A machine without the build tooling, or a clone that has diverged, skips cleanly and forces nothing.
  - `settings.json`'s `site.url` becomes the CNAME.
    - A settings file that cannot be read publishes nothing and names the fault rather than defaulting.

## The system works without the harness

- Everything a contributor or a cloud agent touches is PLAIN GITHUB: that is the design, not an accident.
  - The labels are ordinary labels (healed by the standards engine, but usable by anyone).
  - The issue templates auto-apply the right ones and pre-fill the anatomy.
  - `workkit-checks.yml` runs the tests on every PR.
  - The repo's committed `AGENTS.md` carries the knowledge an agent needs.
- That `.github/workflows/workkit-checks.yml` (`name: workkit checks`) is the kit's, not the repo's: a caller the standards heal rewrites whenever it differs.
  - The `workkit-` prefix marks every workflow the kit writes, the home repo's `workkit-brief.yml` too, and `safety:workkit-guard` refuses an agent's edit of one ([`hooks.md`](hooks.md) § `safety:workkit-guard`).
  - The kit's own repo runs the same caller, with no suite of its own, in one form of its own: the heal renders its `uses:` lines by path (`./.github/workflows/ci.yml`, `./.github/workflows/release.yml`), never `@main`.
    - The kit's own repo is the one whose checkout holds the kit's command, `workflow/workkit.js`, never a repo named `workkit`: the heal tests that one file (`workflow/README.md`, the `lib/repo.js` entry).
    - Its workflows then run `.github/scripts/*` from the commit under test, never main: each job places the kit with `uses: $/.github/actions/workkit-kit`, the running workflow's own commit, so a kit pull request that edits `ci.yml`, `release.yml`, the action or `.github/scripts/*` is judged by its own versions.
  - It holds only the triggers (pull requests; pushes to the default branch) and two jobs:
    - `checks`, `uses: itw-creative-works/workkit/.github/workflows/ci.yml@main` (the kit's own repo: by path) with `secrets: inherit`;
    - and `release`, on a push only with `contents: write` and `actions: write`, calling the kit's `release.yml@main` (the kit's own repo: by path).
      - That makes the GitHub release of each `chore(release): <x.y.z>` commit the push brought, then a dispatch of each workflow on `release`.
- That reusable workflow's `scope` job first decides, before the repo's own setup, whether the suite runs, and in which legs.
  - A release push, every change the CHANGELOG or a version stamp, runs no suite, with one line.
    - The kit's `.github/scripts/release-push.js` judges it.
  - The runners are `ubuntu-latest`, and `windows-latest` beside it when the repo's own `.workkit/settings.json` says `"ci": { "windows": true }` (`.github/scripts/ci-legs.js`).
    - A `ci.windows` that is not `true`, `false` or absent fails the scope job with one line naming it, so the required check fails rather than quietly dropping the Windows leg.
  - Otherwise its `suite` job runs one leg per runner, or several at once, each with its part of the tests, after a check that took long there ([`tests.md`](tests.md) § A long run on GitHub).
    - Each runs in bash, with git's line endings left as committed. It sets up Node from the repo's root `.nvmrc`, else its root `.node-version`, else `lts/*`.
    - It reads the file as nvm reads it: blank and comment lines skipped, `v22/*` and `v22` as `22`.
  - Every npm install before the tests goes through Socket Firewall, which blocks known bad packages: the dependency install, and one a `beforeInstall` or `afterInstall` command starts (`workflow/README.md`, the `Socket Firewall` step).
    - A blocked package fails the install, and the step's log names the package and why.
    - An install under `sudo` goes past it, since `sudo` drops the variables it works through.
    - Its proxy and certificate files end with each hook step. So a hook command starts a server that must stay up for the tests with `env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy -u SSL_CERT_FILE -u GIT_SSL_CAINFO -u NODE_EXTRA_CA_CERTS <command>`.
      - Those are the ones Node, `curl` and `git` read. A server that calls pip, yarn or cargo drops Socket's `PIP_CERT`, `YARN_*` and `CARGO_*` too.
    - The repo's tests run without it.
  - It runs the repo's `beforeInstall` hooks before the dependency install.
    - So a tool or a `$GITHUB_ENV` value the install needs is in place.
  - It installs the dependencies, then runs the repo's `afterInstall` hooks.
    - So a command that needs an installed package (a browser an installed package downloads) runs before the tests.
  - Both are events of the one hook mechanism (§ The model, the `hooks` bullet): the merged settings, only where the repo's own file says `"enabled": true`, the context variables, an entry marked `"local": true` skipped with its line, each command folded in the Actions log.
    - The first failure fails the job, exit 1, naming the command.
    - A variable for the later steps is appended to `$GITHUB_ENV`.
    - The kit's CI takes no `uses:` step from a repo: an action's work is a command in one of the two events.
  - Then it runs `npm test` under `xvfb-run` on Linux, one screen for the whole run, and plain `npm test` on Windows, when the repo has a test script.
  - Its `test` job fans the legs in: it fails unless every leg passed or the scope job answered skip, and it is the one check every caller reports, `checks / test`.
  - The changelog check is a job of its own that runs either way.
- A repo customizes its CI only through its own `.workkit/settings.json`: `hooks.beforeInstall`, `hooks.afterInstall` and `ci.windows`.
- The repo's own `npm test` script is the one test command CI runs.
  - A repo that wants a narrower run in CI reads `$CI` (set on every runner) in that script.
- No job setting a copy carried (`env`, `timeout-minutes`, `services`, a matrix) is carried into the caller.
- A newer push to the same pull request cancels each of the older run's legs that has the same runner and part; the legs of one run never cancel each other.
- A heal that replaces a customized copy warns once per customization, so nothing is dropped unnamed. It names:
  - a step of the repo's own, its inputs said: a `run:` step to move into `hooks.beforeInstall`, or `hooks.afterInstall` when it needs the installed packages, and a `uses:` step whose work becomes a command in either;
  - a trigger;
  - a job setting (`env`, `timeout-minutes`, `services`, a matrix);
  - or a workflow setting (`concurrency`).
- A push filter is kept silently only when it is exactly the default branch.
- The default branch is GitHub's answer, else `origin/HEAD`'s.
  - With neither, the heal leaves the file and warns, naming `git remote set-head origin -a`.
  - A repo with no origin remote gets no caller, and keeps any `workkit-checks.yml` it has.
  - The commit gate holds a staged `workkit-checks.yml` it cannot judge.
- The ruleset `workkit: tests must pass before a merge` requires `checks / test`, the check the caller's top-level `checks` job reports, before the default branch carries the caller too.
  - One already there is left as found, in the kit's own repo as in every other.
- Someone without the local layer files issues through the templates, branches, and opens PRs like on any normal repo.
  - Their work meets the bar through CI instead of the hooks.
- Cloud Claude (claude-code-action) is just such a contributor.
  - It checks out the repo, reads the committed `AGENTS.md` and any repo-scope `.claude/settings.json`, and delivers through a PR.
  - It never sees, and never needs, `~/.claude`.
- The local hook layer is ONE developer's acceleration: stricter and faster feedback for whoever installs it, a contract for nobody.

## The automation ladder

- Built day one, each rung opt-in.
- **Dormant by default**: with no `agent:ok` label anywhere, the whole system is human-run.

1. **Manual**: humans file and label; sessions work "issue #42" or pull from the queue.
2. **Scheduled read-only digest**: an Actions cron sweeps the roster's repos and posts the digest as a GitHub Discussion (announcements, not work items). Digest items are numbered and linked, so "file item 3" creates the linked `status:inbox` issue.
3. **Capture bots**: a plain script on an Actions cron (Sentry, etc.): query → dedupe → `gh issue create` with `status:inbox` + `type:bug`. Files only, fixes nothing.
4. **Agent execution**: an agent action fires on the `agent:ok` label (or an @mention) → branch + PR, merged by the ship under the owner's `ship` word or the `agent:ok` itself.

- `agent:ok` = standing, provider-agnostic permission for the WHOLE pipeline.
  - It is the owner's to grant, never applied on their behalf.
- **It means fully autonomous, every step, the ship included**:
  - on an issue carrying it, an agent writes the `## Spec`, flips it to `status:specced`, builds with no go, verifies and parks at `status:qa`;
  - then it performs the check itself, flips it to `status:complete`, ships and closes: no human touch anywhere.
- The two labels COMPOSE: an issue wearing both is an autonomous run at its checking stage.
  - The qa check is one more step the grant covers.
- The label IS the owner's gate, exercised in advance at labeling time; applying it says "ship this without me".
- Without it the owner personally carries the item across every decision point (§ Labels holds that rule):
  - the go, which accepts its Spec;
  - the qa check that grants `status:complete`;
  - the word "ship".
- Self-ratification is the defined meaning of the grant, given per issue with that understanding.
- The ship it covers is the whole ship, commit through publish, the merge included, in the cloud as on a machine.
  - It is the owner's `ship` word given in advance, but the deploy, which only his own word opens: a ship under it stops at publish, and with no one to answer, the deploy does not run.
- Imperative dispatch ("this agent, now") is adapter wiring (an @mention or a bot assignee), not part of this spec.
  - Both coexist, and neither replaces the label.
- GitHub Actions is the runtime for everything above rung 1, machine-independent and teammate-visible.
- Three rules bind any agent working the pipeline, granted or dispatched:
  - **Never merge without an explicit grant.** The grant is the owner's `ship` word, or an `agent:ok` on every issue the ship's `Fixes` lines name, which covers the ship from wherever it is through its publish ([`hooks.md`](hooks.md) § `safety:owner-pass`).
  - **Resume someone else's branch or PR only when it came from a trusted maintainer, or from an earlier run on this same issue.**
    - Anything else is started fresh: a stranger's branch is unverified input, not a starting point.
  - **When several issues are eligible, order by dependency, then risk, then reviewability**: blockers, bugs, and shared seams before dependent feature work.

## Enforcement (why this spec holds when prose alone would not)

- A format rule without a mechanism does not hold.
- Corollary, **a pointer may carry reference detail, never sole enforcement**: every rule that must bind every session gets a hook.
- This spec is where detail lives, not where obedience comes from.

- **The start's steps**, named in the hooks below, run at a chat's first message, and at once after a compaction, so opening a chat starts no program ([`hooks.md`](hooks.md) § The hooks module).
- **`workflow:standards`** (the start's steps, once per repo per day): runs the engine's heal, `node <engine>/standards.js`.
  - The script:
    - creates every label from `labels.json` and corrects description/color drift;
    - builds the kit's four issue templates, rewritten whenever they differ (§ Capture);
    - keeps the required-checks CI workflow (`.github/workflows/workkit-checks.yml`, the kit's caller, rewritten whenever it differs: § The system works without the harness);
    - makes the kit's two rulesets on the default branch (best effort, quietly skipped where GitHub refuses);
    - seeds `.workkit/capture.md` (a work folder's `session.md` is `workkit work new`'s);
    - registers the repo in this machine's roster (`repos` in `~/.workkit/.repos.json`, pruning the entries that went away);
    - keeps `.workkit/` in `.gitignore` (settings.json and the add-ons excepted: the five lines of § The model), along with the basics every repo needs;
      - those are `.DS_Store` and `.env`, appended only when nothing already covers them;
    - and names any open issue missing a required `status:`/`type:` label or carrying two from an exclusive group.
      - Exactly one status, always: a violation flags the run, so the heal re-reports it every session until triage routes them.
  - **Participation gate**: the engine owns the tri-state above and the hook only routes it: heal, stay silent, offer once, or name an unreadable settings file's fault.
    - Joining is a deliberate `--enable`, or the machine's own setup while `autoEnable` is on (§ The model). With the switch off, a chat never joins a repo.
    - A repo that has not answered is never written to, but for that setup.
  - Safe idempotent heals are silent; only real fixes are announced.
  - Remote-less = clean skip. Offline or unauthenticated = the local steps, and the GitHub ones again next session (§ The model).
- **`docs:state-check`** (the start's steps, UserPromptSubmit): announces open `status:inbox` issues and a non-empty `.workkit/capture.md`.
  - What GitHub did not answer, the next message asks again ([`hooks.md`](hooks.md) § The hooks module, what each message brings).
  - It also looks at the 100 open issues changed last, once in 30 minutes for each folder, and tells the chat to rewrite at most five that are out of the issue format (§ Issue anatomy, the rewrite).
  - It also announces a repo `CLAUDE.md`, with the one fix its shape calls for (delete, rename, or merge by hand; § Repo docs).
  - It also announces an `AGENTS.md` past either half of its budget (over 250 lines, or any line over 400 bytes).
  - Heal-on-contact, no manual sweeps.
  - Standing rule: every new doctrine gets its detection added here (or to the guard) the same turn it is adopted.
- **`workflow:work`** (the start's steps, UserPromptSubmit, session end): gives each chat one work folder: takes the chat's own back at its first message before any other read, says at each prompt while it holds none, releases it at its end, deleting it when empty (`docs/hooks.md` § `workflow:work`).
- **`docs:session`** (the start's steps, every source): injects the `session.md` of the work folder the chat holds so a compacted, cleared, resumed or forked chat reads its task state first, and says so when the file has grown past the ~40-line light bar; holding none, it lists the repo's work folders and gives the order for the first edit or new issue.
  - The order: run `workkit work show`, take a released folder that fits or start one, asking the owner nothing, and say which in one line (`safety:work-guard` holds that step until it does).
  - Its owner line, naming the folder the chat holds or saying it holds none, is always logged; a header-only or absent file injects nothing.
  - It also names each settings value the merge set aside, one `settings: <line>` line each, so the manager tells the owner.
- **`docs:session-guard`** (PostToolUse): bounces a `.workkit/state/<work>/session.md` write that leaves that file over 40 content lines or any bullet over 350 characters: the write-time enforcement of the same bar `docs:session` warns about, with the `workkit:ship` close step (delete the entries a ship completed) as the workflow fix.
  - Every write to one of the three homes (§ Repo docs) that no write check bounces gets its reminder line, what that file holds and where the other two kinds of line go; the reminder never blocks.
- **`docs:change-tracker`** (after the Bash call that parks, blocks or closes an issue, with uncommitted work): re-injects the three obligations as that call's context, before the final reply: keep the issue true, promote durable findings out of `.workkit/`, doc parity on finalized work.
  - Once per change: it fingerprints the state it nags about and remembers it in the machine's markers folder, one marker per repo root, so the endpoints over an unchanged tree are silent.
- **`docs:board-guard`** (PostToolUse): validates `AGENTS.md` (≤250 lines, and no line over 400 bytes) and the markdown shape below.
  - A `CLAUDE.md` write passes, since `docs:state-check` names its fix.
  - Violations bounce to the writing agent with a precise fix-list while the context that produced them is still loaded.
  - Board-shape checks retired with the board (label legality is the standards script's job).
  - Spec-file checks retired with `plans/` (a spec lives in its issue body, which no write-time hook sees).
  - **The markdown shape**: in a repo whose settings set `docs.bullets` to `true`, a doc is headings, bullets, tables and code blocks.
    - The docs are the markdown the `docs.paths` setting names, paths from the repo root; the kit default and the entry forms are `docs/hooks.md` § `docs:board-guard`.
    - The check is a ratchet. A write that leaves more paragraph lines, or more lines over 400 bytes, than the file's copy in the git index bounces by count and line. Each count is held on its own.
    - A new file has no index copy, so it must be clean. An old doc can be edited freely while neither count rises.
  - Front matter and fenced blocks are never prose. `CHANGELOG.md`, `LICENSE.md` and the issue forms are exempt. The full rule is `docs/hooks.md` § `docs:board-guard`.
