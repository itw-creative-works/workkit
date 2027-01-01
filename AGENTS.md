# workkit: Architecture Overview

> **This file is the ENTRY, not the book.** Every detail has one home (`docs/<topic>.md` or the folder's own README) and this file points at it. Budget: ≤250 lines and no line over 400 bytes, enforced by `docs:board-guard`.

## Identity

- Workkit is an agent orchestration and issue pipeline workflow system.
  - It ships as a Claude Code plugin.
  - It installs into any repo's sessions and brings that repo to one standard.
  - The standard: GitHub Issues as the work-item SSOT, labels as the pipeline, a CHANGELOG entry per shipped item.
- `docs/project-state.md` is the spec it implements: the ONE normative text.
  - It is the only home of the rules the parts below enforce.
- This file is the entry to the architecture that executes them.
- `README.md` tells the same story in human voice.

## Repo structure

```
<repo>/
├── .claude-plugin/       # plugin.json (its `types` entry names types/index.d.ts, the `$.workkit` contract) + marketplace.json (this repo is its own marketplace)
├── .github/workflows/    # workkit-checks.yml (the rendered caller every repo gets, which the heal keeps) · ci.yml, release.yml (the reusable CI and release job every caller calls; ci.yml's changelog job is the entry check) · pages.yml (the central dashboard, on a release)
├── .github/actions/      # workkit-kit/action.yml (the one step that places the kit, `uses: $/.github/actions/workkit-kit` in each ci.yml and release.yml job that starts a kit script: the kit at the running commit, copied to $RUNNER_TEMP/workkit-kit by ci-kit.js)
├── .github/scripts/      # each CI step's one program: ci-env.js (WORKKIT_NODE and the long temp dir, into GITHUB_ENV) · release-push.js, no argument (the scope: whether the event needs the suite, into GITHUB_OUTPUT) · ci-install.js (npm ci or npm install, by the lockfile) · ci-changelog.js (ci.yml's changelog lint, its flags)
│                         # ci-legs.js (the suite's legs, by ci.windows and the last times) · ci-node-version.js, ci-hooks.js, ci-test.js, ci-times.js (ci.yml's steps: the Node version, a repo's own hooks, the tests, how long they took) · ci-release.js (release.yml's step: the releases, then the dispatch) · ci-kit.js (the workkit-kit action's one step)
├── hooks/                # hooks.json (its `modules` list) + the hooks module, resolved via ${CLAUDE_PLUGIN_ROOT}
│   ├── register.js       # the hooks module: the thirty-two in-process hooks (ten guards run in the `gh` and `git` shims, git's hooks and npm's script shell), the wiring, one of the two files that touch `$`
│   ├── engine.js         # the other: every reader of `$` the module calls, `envOf` through `ioOf`
│   ├── mods/             # each hook's logic and the reads they share, plain functions over plain data (facts.js: the Bash guards' facts; changed.js: a call's changed files; slug.js)
│   └── manager/          # resources/ladder.json (the rungs and the classes; the tiers' defaults are defaults/settings.json's)
├── types/                # index.d.ts: the `$.workkit` noun's types, the contract a plugin beside the kit reads
├── agents/               # the crew: surface as workkit:<name> (roster + contract: docs/agents.md)
├── briefs/               # the role brief templates, each serving one crew job or several, the manager fills the slots: docs/agents.md § File-handoff convention
├── skills/               # the eight workflow skills: surface as workkit:<name>
├── workflow/             # the agent-agnostic engine (labels.json, standards.js + standards/, workkit.js + workkit.cmd + workkit/, note.js, home.js + home/, publish.js + publish/, lib/, awake/ (keep-awake), cloud/ (cloud test runs), morning-task.js (starts the 9am jobs), changelog/, ship/, review/, triage/, batch/, work/, proof/, public/, issue/, gitshim/ (the `git` shim), templates)
├── defaults/             # settings.json: every setting with its default, the layer under ~/.workkit/settings.json and each repo's .workkit/settings.json (docs/project-state.md § The model)
├── packages/core/        # workkit-core, the npm package of the test runner and its library (`workkit test`, `workkit-core/test`) plus the kit's `workflow/lib/run.js` packed as `workkit-core/run` and its `workflow/lib/expand-workspaces.js`, `proc-state.js`, `owned-temp.js` and `whole-write.js` packed for the runner and its library, a workspace package at the kit's version
├── tower/                # mission control: api/ (the JSON API + its libs) + app/ (the OMEGA dashboard)
├── scripts/              # the kit repo's own hook scripts, no verb, each named for its event (.workkit/settings.json): after-release.js, after-ship.js, after-ship-core.js; consumers.js, what they share
├── jobs/                 # scheduled work: the 9am daily brief (morning.js), its launchd plist and Task Scheduler task template, install.js, lib/schedule.js and lib/task-scheduler.js
├── docs/                 # project-state.md (the spec) · agents.md (the crew contract) · hooks.md (the hook detail) · tests.md (the test bar and runner) · setup.md (the install walkthrough) · cloud.md (remote provisioning) · history-purge.md (the rewrite runbook)
│   └── assets/           # the README's hero and its mark in two inks, rendered by the showcase repo (ITW-Creative-Works/showcase, private)
├── test/                 # the hook/script/tower suites (npm test, which is `workkit test`, workkit-core's runner)
└── .workkit/             # settings.json is COMMITTED (this repo's own opt-in)
```

## Install

- From zero: clone, then `node workflow/workkit.js setup`, with a Node at the kit's floor (22.22) first on PATH.
  - One pass, each step checked before it acts.
  - The steps in order, the plugin-only install, the home repo, opting a repo in and the layout: `docs/setup.md`.
  - Every mechanic: `workflow/README.md`.
- A SHIP re-runs it: the kit repo's own `afterShip` hook, `scripts/after-ship.js`, runs `workkit setup` when a versioned ship's diff touched the setup surface, else `workkit publish` when it touched the dashboard's, so the install follows the kit.
- After a kit release the kit repo's own `afterRelease` hook, `scripts/after-release.js`, heals each other opted-in repo on the roster `workkit repos` prints. Its first `afterShip` hook, `scripts/after-ship-core.js`, puts the new `workkit-core` in each that names it, in the background, its lines in a log. Both commit nothing. Then the manager:
  - moves every other machine that runs the kit to the release;
  - checks each CHANGELOG entry that changes what a repo must do, and fixes by hand what the hooks did not;
  - names each repo's state in the ship summary, an update still going by its log.
- The engine's stable filesystem address is `~/.claude/workkit` → this repo's `workflow/`.
  - The hooks resolve the engine from their own location instead, so they never wait on it.
  - Mechanics: `workflow/README.md` § How it is reached.

## Hooks

- Thirty-two of the forty-two run in process, in the hooks module the `modules` list of `hooks/hooks.json` names.
  - The module is `hooks/register.js`, each hook's logic in `hooks/mods/`, loaded once per session.
  - It adds the `$.workkit` noun (`hooks/mods/noun.js`, its contract `types/index.d.ts`), so a plugin that depends on the kit calls its rules (`docs/hooks.md` § The hooks module).
- Ten guards run in the `gh` shim, the `git` shim, git's hooks and npm's script shell, below; `safety:work-guard` and `safety:spec-guard` run in both the module and the `gh` shim.
- Settings and the hooks log name a hook by `prefix:name`.
- A repo that has not opted in gets none of the hooks.
  - Opting in is its own `.workkit/settings.json` saying `"enabled": true`; nothing else counts.
  - The module's gate stands every one down there but the setup reminder, the restart notice, the session's owner passes and its crew record (`docs/hooks.md` § Where every hook stands down).
  - The chain after a Bash call runs when the repo it began or ended in opted in, or when it left a gh journal line from one that did.
- The commit guards judge in git's own `pre-commit`, `commit-msg` and `pre-push` hooks, the `gh` guards in the `gh` shim, and `safety:tree-guard` in the `git` shim. `safety:ship-guard` also judges a deploy run, in npm's script shell, under `deployJudges`, which no switch stands aside.
  - The first three judge the real tree, message and argv.
  - They sit under one gate, `sessionJudges` in `hooks/mods/gate.js`, asked of the cwd's repo; the `gh` shim's guards also ask it of the session's own project root, so they judge from any folder (`docs/hooks.md` § Where every hook stands down).
  - The `git` shim (`workflow/gitshim/git`) is on a session's PATH alone, put first there at session start.
  - The `gh` shim's secrets scan runs on every `gh` call.
- No guard reads a command's text, but npm's script shell compares an `npx` call with the repo's deploy. `safety:capture-guard` gets one yes or no: whether the command names `.workkit/capture.md`.
  - `safety:script-write` runs after a Bash call: the five write checks on each file the call changed on disk, as notices.
- The index of all forty-two and what each one does: `docs/hooks.md` § The hooks module.

## Agents

- Five, namespaced `workkit:<name>`: `scout` (recon), `worker` (implementation), `verifier` (blind review), `advisor` (frontier consult), `reviewer` (compliance lens).
- The first four are CAPABILITY CLASSES, their model supplied per spawn by the `manager/resolver` hook.
- Roster, classes, crew sizing, the one shape every handoff takes and its table of `briefs/` templates, the definition rules: `docs/agents.md` (§ File-handoff convention for the shape).

## Skills

- Eight, namespaced `workkit:<name>`: `feature` · `interview` · `diagnose` · `review` · `triage` · `status` · `checkpoint` · `ship`.
- One `SKILL.md` each, which is that skill's own home: what it does, when it fires, and how it runs.

## The engine (`workflow/`)

- Agent-agnostic: Node, with the thin shell git's hooks, the `git` shim, npm's script shell and the `gh` shim's first line need, which is why the hooks call it rather than contain it.
- It calls the `claude` CLI in one place only: the command's machine steps in `workflow/workkit/`.
  - Those are the plugin's install and list, and `claude setup-token`.
  - The test library's `modCase` (`claude plugin test`) lives in `workkit-core`.
- `workkit.js` is the one command and the from-zero entry point, a Node program `~/.local/bin/workkit` links to (on Windows also `~/.local/bin/workkit.cmd`, for cmd and PowerShell):
  - `setup [--token|--login|--bot|--home|--cloud|--cloud-tests]` · `update [--auto]` · `doctor` · `publish [--quiet]` · `brief [--local]` · `log [-n N] [--follow]` · `tower` · `enable` · `decline` · `heal` · `note` · `state` · `repos` · `test [paths] [flags]` · `tools` · `prove` · `supervise -- <command>` · `watch [--end] [suite|run|<pid>]` · `awake [hold|release]`
  - the verbs with subcommands, each running `workflow/<verb>/<sub>.js` as the command's child: `public intake|mirror|close` · `issue comment|create|edit|close|transfer|check` · `ship commit|push|merge|release|publish|deploy|items|plan` · `review covers|mark` · `triage mark` · `batch show|add|edit|remove|move|go` · `work show|new|take` · `proof red` · `changelog lint`.
    - The ship's six stages, and bare `ship` (through the repo's last: `deploy` where it has a deploy script, else `publish`), run `workflow/ship/ship.js` instead.
    - A new verb of a command with `verbs` is typed in that entry's `verbs` in `COMMANDS` (`hooks/mods/commands.js`); a new ship stage is a `STAGES` word (`hooks/mods/stages.js`), and a new `ship` or `proof` subcommand its own entry, `<command> <verb>`.
      - Then its file and its help lines are written; `test/scripts/command-names.test.js` names each doc line still missing it.
  - Every write command fires its own `before<Name>` and `after<Name>` hooks through one wrapper, `withHooks` in `workflow/lib/hooks.js`, the runner every event shares (`docs/project-state.md` § The model, the `hooks` bullet).
- Beside it live:
  - the label SSOT, the heal, the CHANGELOG linter in `changelog/`, the capture CLI, the once-a-day cleanup of the kit's own leftovers on the machine (`lib/leftovers.js`, which `workflow:standards` starts), the one manager that keeps the computer awake for every program that asks in `awake/`, a test run in cloud sessions in `cloud/` (`docs/tests.md` § A run in the cloud);
  - the ship in `ship/`: the program `ship.js` with its `preflight.js`, `progress.js` (`.workkit/state/ship.json`), `merge.js` and `releases.js` (CI's release wait), its libraries `commit.js`, `push.js`, `release.js`, `watch.js`, `close.js`, `publish.js`, `deploy.js`, the read-only `items.js` and `plan.js`, and `next.js`, the program the `workflow:next` hook runs;
  - the review and triage markers and the review tier in `review/` and `triage/`, the batch plan's verbs and the program the `workflow:batch` hook runs (`feed.js`) in `batch/`, the work folders' verbs and the program the `workflow:work` hook runs in `work/`, the verifier's red run in `proof/`;
  - the templates a repo receives on enable, the bot identity (`workflow/README.md` § The bot identity) and the program the `safety:owner-pass` hook runs (`pass-write.js`) in `identity/`, and the home repo's whole lifecycle.
- Every file and every step: `workflow/README.md`.

## The tower (`tower/`)

- Mission control in two processes behind one command (`npm run tower`):
  - the plain-Node JSON API on port 8693 (`tower/api/`, zero dependencies);
  - the OMEGA dashboard on 4300 that reads it cross-origin (`tower/app/`).
- Seven pages (Overview, Board, Crew, Usage, Brief, Health, Settings).
  - They cover the board, the crew and its spend, the mornings, what is broken, and a published copy's token.
- A view, never a second store, one focus per page.
  - Overview surveys and points, Brief shows the mornings themselves.
  - Health shows only what is broken and sits last in the nav.
- The pages, the dependency graph, the telemetry, the two write paths, and the published copy that speaks GitHub from the browser: `tower/README.md`.

## The jobs (`jobs/`)

- ONE job, at 9am, in six steps:
  - the summaries, the runner reconcile, the brief, the publish, the stale-brief marker, the owner's `morning.d` scripts.
- ONE program runs them: `morning.js`, started by `node` from the runner's workflow, and by the 9am job's starter, `workflow/morning-task.js`, on a Mac and on Windows.
  - The schedulers: this machine's launchd agent or Task Scheduler task, and the seeded `workkit-brief.yml` on a runner.
- Each step is gated by what the environment it woke up in can do.
- The brief itself runs in the CLOUD, on the home repo, since that is where the sweep token and the roster live.
- Every step, both environments, the payloads, the two tokens and the handover: `jobs/README.md`.

## Tests

- What a test must be worth and may cost (the bar), and the shape every repo's runner keeps: `docs/tests.md`.
- `npm test` is `workkit test`, the bin of the runner the kit ships as the npm package `workkit-core`.
  - The package is `packages/core/`, its library in `test/lib/` there.
  - The global `workkit test` hands its arguments to this `npm test`.
  - A path after `--` is a suite file, a folder, every suite under it, or a quoted pattern (`"test/**/*.test.js"`), every suite it matches; `--filter=<text>` runs only the cases whose full name holds the text, and records no proof (`docs/project-state.md` § The proof).
  - `--pool=<n>` runs at most `n` suite files at once, and at a workspace root as many workspace packages; a package sets it in its own `test` script, and a root never hands it to a package. Runs going at the same time share the computer's cores less one (`docs/tests.md` § The kit's runner).
  - The kit's root lists `packages/*` as workspaces, and `packages/core` has no `test` script, so the root run starts no package.
- `test/lib/harness.js` is a one-line re-export of `workkit-core/test`, which carries the whole library.
- The runner reads no list file: a suite that runs alone says so in its name, `*.serial.test.js`, and runs in the serial tail after the parallel wave; a package whose suites all run one at a time says so in its `test` script, `workkit test --pool=1` (`docs/tests.md` § The kit's runner).
- Every suite is Node's own shape, `describe` and `test` from `test/lib/harness.js`, checks through `node:assert/strict` and waits through `t.waitFor` (`docs/tests.md` § Node's own tools first).
- A suite or case this machine cannot answer states a `skip` value of its own, `false` or the reason; the runner names the skip.
  - Each helper returns one: `needs()` for a command (outside a cloud session a missing one throws, failing the file), `noDisplay()` for a window, and `skipWithoutNpm`, `skipWithoutWrapper`, `skipOnWindows`, `skipOnUsrLocalBin`, `skipWithoutModes`, `skipWithoutFileLink`, `skipWithoutCaughtSignal`, `skipWithoutHomebrewPath` in `test/lib/`.
- The runner finds a suite by its name (`*.test.js`, `*.test.mjs`, `*.test.cjs`) anywhere under the repo root, never in `node_modules`, a `.` or `_` name, a nested package or a file git ignores; a suite path git itself ignores lifts only that last rule, for every suite under it (`docs/tests.md` § The kit's runner).
- This repo's suites live under `test/hooks/`, `test/scripts/`, `test/tower/`, `test/jobs/`, `test/docs/`, `test/mods/` and `test/live/`.
  - `test/live/` is the opt-in live suite, skipped unless its flag is set; the flag is named in `docs/hooks.md` § Owner words.
  - The library's own suites sit at the `test/` root (`runner`, every `runner-*`, `workspace-packages`, `stdout-guard`, `quiet-git`, `kit-module`, `paint`, `harness`, `wait-for`, `log`, `spawn`, `lexer`, `events`, `app-cases`, `mod-case`, `tool-case`, `door-types`).
- A suite keeps to its own temp folder through `mkTmp` and touches no fixed shared path.
  - One that must is named `*.serial.test.js`, with the path named in a one-line comment at its top.
- The hooks module's wiring suites, `test/mods/*.test.ts`, run inside the engine through `claude plugin test` on the kit root: one case, `modCase`, of the host suite `test/mods.test.js`.
  - With no `claude` on PATH that case is a named skip, and every other suite still runs.
  - `npm test -- test/mods.test.js` runs them alone; a `test/mods/<name>.test.ts` after `--` is no suite, since `claude plugin test` takes a folder.
- One suite runs alone as `npm test -- test/<path>.test.js`, or as `node test/<path>.test.js` with no line added.
  - The runner takes suite paths and quoted patterns after `--`, and exits 1 naming one that matches no suite.
  - A case that starts the runner, or a suite file with `node`, passes `aloneEnv()` (`test/lib/alone-env.js`), its env without `NODE_TEST_CONTEXT`, `WORKKIT_TEST_SUMMARY` and `WORKKIT_TEST_NO_MATCH`, `WORKKIT_TEST_SHARE` off.
  - `test/lib/run-lists.js` reads a run's end (`TOTALS_LINE`, `linesOf`, `listsOf`, `marksOf`, `totalsOf`, `failuresOf`, `failureLinesOf`, `headingsOf`, `messageOf`).
- Every suite runs on macOS and on Windows under Git Bash, or skips whole by name on the platform it cannot answer.
- Everything that differs lives in `test/lib/platform.js`, every export but the PATH ones (`docs/tests.md`) the identity on macOS and Linux.
  - What differs: the shell a case spawns, a PATH it controls, the POSIX spelling a shell script sees, how a tool reaches a stub PATH.
- A world a case spawns comes from the same seam:
  - `homeEnv()` is the scratch home in every spelling a tool reads one by, over the quiet git, the keep-awake ask turned off, the shared bounds on a `gh` and a lock, and Windows' `TEMP` (`docs/tests.md` § The shape).
    - The spellings: HOME, USERPROFILE, `GH_CONFIG_DIR`, no ambient token, Node's compile cache off.
    - So no child of a test reads the developer's own home or reaches GitHub as them.
    - `nodeHomeEnv()` is the same env for a node a case starts, HOME native in place of the shell's spelling.
    - `nodeTempEnv(dir, env)` is a node's temp folder in every name Node reads one by: TMPDIR, and TEMP and TMP for Windows.
      - Never for a world whose Git Bash is handed a `/tmp/...` path: Git Bash mounts `/tmp` on TMP or TEMP.
      - So a world using it has a native HOME and spells a bash path by `gitPath`; `mkRepo(..., { forNode: true })` builds one.
  - `NODE_DIR` is the folder of the suite's own node: a case whose PATH must find a `node` puts it on the PATH it builds, since the kit looks for no other.
    - `test/lib/node-fakes.js`: `olderNode(version, dir)`, a preload making a node older than the floor (below 20.19 and 22.12 a `require()` of an ES module throws `ERR_REQUIRE_ESM`, `import()` still works), and `recordingNode(dir, { log, preload, everyNode, older })`, a PATH `node` recording each start, then running the suite's own; `older: '<version>'` adds `olderNode`'s preload.
  - A child a case starts goes through `workflow/lib/run.js` too.
    - `test/lib/platform.js` re-exports its `spawnSync`, `spawn` and `execFileSync`, and `RUN_JS`, its path, for a snippet a child runs.
    - `spawnBash()`, the one way a case starts the test bash, launches through it, as does `spawnSystemBash()` for a case whose child PATH resolves nothing.
    - So do the harness's `run` and `start` (workkit-core's `test/lib/spawn.js`).
    - A test file still importing `child_process` sits on `test/scripts/run-home.test.js`'s list, which only shrinks.
  - `samePath(a, b, platform)` is the one compare of two spellings of a path.
    - On `win32` a Git Bash `/d/x` reads as `D:/x`, `\` folds to `/` and case is ignored.
    - Elsewhere the strings compare as they are.
  - `stubToolJs(dir, name, source)` is the one builder of a PATH stand-in: a Node program a shell starts by its bare name, and `workflow/lib/run.js` by its `#!` line, on every platform; on Windows a `<name>.cmd` beside it lets cmd.exe start it too. `removeStubTool(dir, name)` beside it removes every file of one.
    - It needs no compiler on Windows, so its cases run there as everywhere.
    - A stand-in records its arguments with `recordArgvJs(file)` of `test/lib/argv-log.js` (its own arguments unless a second expression names others), read back with `readArgv()`.
    - `handOverJs(file, lead)` is the source of one that only hands over: it starts the real program with the same arguments and streams and passes its exit code on (`nodeBin`, `linkTool`).
    - `writeGh()` of `test/lib/gh-stub.js` is the shared `gh` fake, answering `--jq` in process through `ghJq` (`test/lib/gh-jq.js`). `makeGhStub`, `commitGh` and `mkGhWorld` build on it; a suite with one answer writes its own through `stubToolJs`.
      - Its answer runs from a `*-answers.js` module that loads no harness, platform or helpers file (`docs/tests.md` § The shape).
    - The test files that may still start a shell, each with its reason: `docs/tests.md` § The shape.
  - `test/lib/mods-inputs.js` is the one builder of the arguments the logic suites hand the `hooks/mods/` functions, so every suite spells a shape the same way.
    - Exports: `mods`, `textOf`, `mergedSettings`, `stateFacts`, `reminderFacts`, `standardsState`, `runResult`, `sessionFacts`, `briefMarker`, `daysBefore`, `row` (user, say, result, tool), `ghEntry`, `planIssue`, `planBatch`, `ghView`, `MODELS`, `REMINDER_ROOT`, `WORDS`, `ORDER_WORDS`, `counts`, `said`, `shippingLine`, `heard`, `movingClock`, `readerOver`, `passFacts`, `PASS_HOME`, `chainFacts`.
  - `test/lib/mod-fixtures.mjs` is the one home of the fixtures both halves share.
    - The fixtures: `TEST_WAIT`, `OPT_IN_SHAPES`, `CAPTURE_READ`, `BG_TASK`, `BG_MAIN`, `DEFAULTS`, `MODELS`, `SESSION_NOW`, `daysBefore`, `briefMarker`, `row` (`row.say` an assistant reply), `SID`, `ghEntry`, `planIssue`, `planBatch`, `ghView`, `journalText`, `issueLink`, `openKeyLines`, `readerReply`, `refusalMiss` (the work-guard's no-folder refusal), `agentRefusal` (its refusal to a subagent).
    - `mod-world.ts` re-exports all but `TEST_WAIT`, `CAPTURE_READ`, `BG_TASK`, `BG_MAIN`, `refusalMiss` and `agentRefusal`, and `mods-inputs.js` only `MODELS`, `daysBefore`, `briefMarker`, `row`, `ghEntry`, `planIssue`, `planBatch` and `ghView`.
    - `git-repo.js` re-exports `OPT_IN_SHAPES` for the logic suites.
  - `test/lib/mod-world.ts` is the wiring suites' one world beneath the hooks module; beside it `mod-batch.ts` holds the batch plan's files, `mod-passes.ts` the owner passes', `mod-git.ts` its git reads and `check-attr` marks, `mod-programs.ts` its programs, `mod-work.ts` its work feed, `mod-clock.ts` its clock; `work-world.js` is the work and batch verb suites' two-repo world (`mkWorkRepos`).
    - `mkWorld(on)`: files, git, gh, the engine scripts, the store and the session, answered from memory.
    - Its files answer as the engine's: a read cut by `offset` and `length` and refused past 4 MiB, a size in bytes, a write that makes its folders.
    - It records each program start (`calls`) and each read and write (`fsOps`), so a case shows a hook started no `rm`, `wc`, `tail` or `mkdir`.
    - Its `$.session.version()` answers `opts.version`, a build above the engine floor unless given; `opts.versionFails` makes the call throw, as a build without it does.
    - Its `$.session.id()` answers `opts.sessionId`, `SID` unless given, so a case can run a second session in the same repo.
    - Its `$.model.complete` is the model stand-in: `opts.reader(e)` answers a reply's text or a whole result, or a promise of either so a case acts while the call runs; none given is no answer (`UNANSWERED`, an API error or the time limit), so no case reaches a real model; `world.modelCalls` holds each request.
- A scratch folder has one writer as well: `mkTmp(prefix)` in the kit's `scratch.js`, reached through `test/lib/harness.js`.
  - It resolves the path and removes every folder it made when the process exits.
- The kit's version stamp has one reader as well: `test/lib/version-stamp.js` holds `STAMP`, `readStamp(file)` and `kitVersion()`.
  - So no suite spells the stamp file or its first-line read itself.
- A markdown section has one reader too: `mdSection(text, heading)` in `test/lib/md-section.js`, from the heading to the next heading of its level or higher.
- A world built the same way for every case has one home too: `seeded(build)` in the kit's `seed.js`, reached through `test/lib/harness.js`.
  - It builds the world once per process for each shape on first use, and removes it at exit; `{ share: '<name>' }` builds it once per run, for every suite that asks by that name.
  - It returns a copier that `fs.cpSync`s that shape's seed into the case's own folder, so no case is handed the seed.
- On a Windows machine `workkit setup` builds the kit's script shell (`workflow/script-shell.cs`) and points npm at it.
  - So a root `npm test` there records its tree.
- The Windows lane runs in CI: the kit runs the same `workkit-checks.yml` caller as every repo, and its `.workkit/settings.json` turns on `ci.windows`, so `ci.yml` runs the suite on Linux and Windows for every pull request and every push to `main`. A long one runs on several machines at once (`docs/tests.md` § A long run on GitHub).
  - The exception is a release push: its every change is the CHANGELOG or a version stamp, by the commit gate's version-only rule.
  - `.github/scripts/release-push.js` decides it, so a dependency change in the lockfile still runs.
  - A tag push runs nothing.
- Every participating repo's caller skips a release push by the same script.
  - It does so in `ci.yml`'s `scope` job, ahead of the `suite` legs; the `test` job fans the legs in as `checks / test`.
- A push to `main` also runs the `release` job (`release.yml`, as every caller does): it makes the GitHub release of each `chore(release): <x.y.z>` commit the push brought, and the ship's `release` stage waits for it.
- Lanes per layer (`docs/project-state.md` § The proof):
  - Unit: a module called directly.
  - Integration: a script run whole with a stubbed `gh`.
  - End to end: no lane here (a live session is the only surface), so a park names that layer as skipped.
- A missing `Proof:` line is a hard gate.
  - `safety:proof-guard` holds the flip to complete and the close.
  - `safety:commit-gate` check 6 holds the `Fixes #N` trailer.

## Conventions

- **Portable by default.** macOS, Windows and Linux all run the kit; on Windows `workkit` starts from cmd, PowerShell and Git Bash, and git's hooks, the `git` shim, npm's script shell and the `gh` shim's first line run through Git for Windows' bash.
  - A spelling that differs branches once, in the engine's Node (`workflow/lib/platform.js`, `workflow/lib/run.js`; `docs/hooks.md` § Platforms).
  - The hooks module resolves the kit through `$.plugin.root`; the engine's stable address is `~/.claude/workkit`.
  - Every program the shipped Node code starts goes through `workflow/lib/run.js`.
    - `test/scripts/run-home.test.js` fails any other shipped `child_process` import but the published workkit-core runner's `test/run.js` and its `test/lib/stdout-guard.js`, which wraps the starters and starts no program; a type-only import (`import type ... from`) loads nothing and passes.
    - The rules: `workflow/README.md`, the `lib/run.js` row.
  - A path a line prints for a person, and every roster key, goes through `nativePath` in `workflow/lib/platform.js`, so Windows output never mixes `/d/a` and `D:/a`.
  - No shipped text (skills, agents, briefs, docs, the hook, workflow, jobs and tower READMEs) may carry a machine-specific absolute path or name the owner's own repo.
- **Generic by construction.** No owner names and no personal paths anywhere in the kit; `~/.workkit` and `.workkit/` are the only filesystem anchors.
- **Every variable is the kit's by name.** Every environment variable the kit reads or sets is `WORKKIT_<stem>`, and every time value one holds counts milliseconds; `test/scripts/env-names.test.js` fails on any other name not on its `FOREIGN` list of names other programs own.
- **One mechanism, branching by environment.** Never two parallel copies of the same job: one entry point, each step gated on what its environment can do.
- **Idempotent.** Every heal checks before acting; running twice equals running once.
- **Setup is the agent's to run.** Whenever a hook or a message says setup is needed, the agent runs `workkit setup` itself; in a cloud session, `workkit setup --cloud`.
  - Three choices setup asks only at a terminal the agent asks the owner in chat: "Enable workkit here?", "Publish the dashboard?", "Create the private home repo `<owner>/<name>`?". The kit records each ask (`docs/hooks.md` § `safety:owner-pass`). With `autoEnable` on, the first is asked only where the hook's own setup leaves the repo out, as another person's.
    - On his yes it applies all three itself: `workkit enable`, `site.publish` in `~/.workkit/settings.json`, and the home repo with `workkit setup --home`.
  - A step only a human can finish prints the one human action for the agent to relay (approving the sign-in code in the browser, clicking the App's install on GitHub, running `claude setup-token`).
  - The sign-in waits in the foreground until the code is approved, so the agent runs `workkit setup --login` in the background and reads its output for the page and the code while it waits.
- **Comments are reminders and directions.** One to four lines saying the one thing the code cannot; a file header is one short paragraph.
  - No issue numbers, dates or history in a comment: the why lives on the issue and in the commit. The owner's `code/lint` hook bounces a longer written run or history.
- **No em dashes, no exceptions.** Prose, comments, printed strings, tests and `CHANGELOG.md` use a colon, a comma, parentheses, a spaced hyphen or a new sentence. The CHANGELOG entry separator is a spaced hyphen.
- **The spec is the SSOT.** Rules live in `docs/project-state.md`; skills and hooks execute them and point at it rather than restating them. The issue format's headings are the one list in code, `issue-format.js` beside the board's `sweep.js` (`tower/app/targets/web/src/assets/js/libs/tower/github/`), which the gate, the forms and the board read (its § Issue anatomy).
- **One home per fact.** Every detail lands in its topic home (`docs/<topic>.md`, a folder's README, a `SKILL.md`) and is never restated where it is pointed at from.
