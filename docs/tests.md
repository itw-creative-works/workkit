# Tests

- What a test in the kit must be worth and what it may cost.
  - It is the one list every test-writing brief, the verifier's WORTH check and `safety:test-bar` point at.
- Then the shape every repo's test runner keeps, and the runner the kit ships to keep it.

## The bar

### Worth

- A case earns its place only if its failure means real behavior broke. Never:
  - a test of a test helper;
  - an expected value computed from the implementation;
  - a language or library guarantee;
  - a removed string's absence;
  - a file's existence or executable bit;
    - a mode or bit the code under test set (its save, write, mkdir or copy) is behavior, never this; the hook's `worth` rule counts a chmod as an act too, so a case that only chmods and checks passes it and is still this (`docs/hooks.md` § `safety:test-bar`);
  - a regex over source, markup or stylesheet text;
  - a prose pin on a doc, skill, agent or prompt;
  - a wording or ANSI repeat of a case beside it;
  - a second case with the same break as a named one;
  - a case that only confirms a log line was written.
- Anything a builder can check once by looking is checked once and recorded in the `Proof:` line, never a test.
  - Examples: a file is there, a doc says X, a bit is set.
- A removed feature gets no test at all.
  - No test beats a tombstone.
  - The WORTH check reads a removed-thing case as a miss.

### Cost

- A case runs in-process through a seam when one exists, and spawns the real script only when the wiring is the thing under test.
- A world is built once per process through `seeded()` and copied per case.
  - One that several suites build is built once per run, `seeded(build, { share: '<name>' })`.
- A program several suites need (an emulator, a server) is started once per run, `sharedProgram('<name>', { ... })`, and each suite keeps to a part of its own on it (§ The kit's runner, what a run's suites share).
- A scratch folder comes from `mkTmp()`.
- No fixed path, port or sleep, so the suite never needs the serial tail.
  - A stand-in that must be slow waits until the case lets it go, never for a clock: `mkGhWorld`'s `held` and its `release()` (`test/lib/gh-world.js`). So "nothing had answered yet" is certain, and no green run sleeps for it.
- A wait bound is the runner's shared timeout, or a short bound for a negative case.
  - The shared timeout is `SPAWN_TIMEOUT`: the `timeout` a positive `t.waitFor` passes, and the default `timeout` of `run` and `start`.
  - A short bound is the `timeout` a negative `t.waitFor` passes beside `interval: 1` (a costly check, a larger one), or a `timeout` given to `run` or `start` (the two forms: § Node's own tools first).
  - A case's own limit is `CASE_TIMEOUT`, the door's default; a `timeout: <n>` it states is a literal bound like any other.
  - `safety:test-bar` names a literal bound on write, and a negative wait with no `interval`.
    - A literal inside quoted text (a fixture's or a child program's) is excepted.
- A timing case asserts order, never a measured duration.
- A live probe sits behind a named flag, its `skip` value naming the flag while it is unset.

## The shape

- What a repo's root runner does, whichever runner it is.
  - The kit ships one that keeps it (below).
  - A repo on another runner (a framework's own devkit runner, say) keeps the shape with its own.
- A suite has one shape: Node's own test functions, `describe`, `test` (or `it`) and the hooks (`before`, `after`, `beforeEach`, `afterEach`), with Node's `node:assert/strict` to check and a case's `t.waitFor` to wait (§ Node's own tools first).
  - On the kit's runner the test functions come from `workkit-core/test` (below), and `assert` from Node itself.
  - The file holds its cases and nothing that runs them: no export, no runner function, no closing line.
  - So a file runs alone with `node <file>`, and exits 1 when a case fails.
- A `describe` body runs when the file is collected, before any case runs.
  - So a constant written between two cases is evaluated before the first case.
  - Setup that must run between cases lives in a hook or in the case that needs it.
- A resource a case opens (a server, a watcher, a child that stays) is closed in `t.after` or an `after` hook, never after the assertions.
  - A failed assertion throws, so a close below it never runs, and a suite whose own process stays alive waits out its timeout.
- Each suite file runs in its own process, at most as many at once as the run's pool width: `--pool=<n>` (§ The kit's runner), else the machine's cores less one.
  - Every test run on the computer shares those cores, so a run beside others takes fewer (§ The kit's runner, the share).
  - Its output prints whole as it ends, so two suites never interleave.
  - Suite files that need one service (an emulator, a seeded store) share it through `sharedProgram` and still run side by side, each in a part of its own: a project id, a database, an account.
    - Where the service has no such parts, the package sets the width in its own `test` script, `"test": "workkit test --pool=1"`, and renames no file.
- A single suite that touches a shared path (a fixed folder, a port) says so in its own file name: `*.serial.test.js` (`.mjs` and `.cjs` too).
  - The path goes in a comment at the top of the file.
  - Those suites run one at a time after the parallel wave, in sorted order, whatever the width.
  - No list file names them: the runner reads none.
- A world is seeded once per process (`seeded()`), or once per run under a `share` name, and copied per case.
- A repo a suite makes is `mkRepo` or `initRepo` (`test/lib/git-repo.js`): one `git init` per process, copied per case, git's own maintenance off, so a commit there starts no second git.
  - A repo a suite starts by `git init` itself is quiet too, by the settings the door puts in the suite's environment (`QUIET_GIT`, § The kit's runner).
    - Git takes them away from the far end of a push from one folder to another, so that one git may still tidy up. `initRepo` writes the setting in the repo's own config, which holds there too.
- Loading `test/lib/platform.js` takes the kit's git shim off the suite's own PATH. On a Mac its `SYSTEM_PATH` puts git's own folder first, since `/usr/bin/git` takes four times git's own start; a case about the shim puts it on a PATH itself.
- `homeEnv` lays these under what a case gives, so a case's own value wins:
  - `QUIET_GIT`, the door's (§ The kit's runner);
  - `WORKKIT_TEST_SHARE=off`, so a test run a case starts takes no part of its own in the workers all runs share (§ The kit's runner, the share);
  - `WORKKIT_AWAKE=off`, so a supervised run a case starts asks nothing to keep the computer awake. `test/lib/harness.js` sets it for the suite's own process too, and a case about the ask turns it on for its own machine folder (`test/lib/awake-world.js`, below).
  - `WORKKIT_GH_TIMEOUT` and `WORKKIT_LOCK_TIMEOUT`, each `SPAWN_TIMEOUT`: the kit's bounds on a `gh` and on a lock are what every other wait has, so a slow machine fails no case. A case about either bound sets a short one of its own.
  - on Windows this process's `TEMP`, which a started program gets anyway: the kit reads Git Bash's `/tmp` from it, in code the suite's own process runs too.
- A path in a world's env is spelled for the program it is handed to: `shellPath` for a bash, native for a node a case starts itself.
  - Only Git Bash turns `/d/a/x` back into `D:/a/x`, for a program it starts; a node handed it straight reads `D:\d\a\x`.
  - A world only a node reads keeps every path native, as the home suites' world does (`test/scripts/home/helpers.js`).
  - A world whose temp folder moved (`nodeTempEnv`, `mkRepo`'s `forNode`) spells a path written into bash text with `gitPath`, since Git Bash's `/tmp` moved with it (`AGENTS.md` § Tests).
  - The `workkit` command is a node, so its suites' world is native: `runCli` in `test/scripts/workkit-cli/helpers.js` starts `workflow/workkit.js` with the running Node, and `inNode` and `startInNode` call one of the command's functions in a node of its own, its `kit` built from the overrides a case hands in.
    - Beside them: `npmrcEnv(world)`, a scratch user npmrc so an npm on the system PATH reads and writes no other; `machineLinks(world, call)`, the machine steps through `inNode` under it; `windowsForm(p)`, a path as `workkit.cmd` and the Windows PATH line spell it; `lines(text)`, each line trimmed.
    - `test/scripts/workkit-cmd.test.js` holds the `workkit.cmd` cases: `renderCmd`, the copy the machine steps write, and the doctor's lines for it and for the PATH, each Windows half reached through the system argument.
  - The home suites start `workflow/home.js` with the running Node too: `inHome(world, [verb, ...args])` in `test/scripts/home/helpers.js` runs one verb from the world's root, the caller's voice at its defaults, and answers `{ code, out, err }`; its `seeded(world)` clones the home and seeds the runner, its code the seed's.
  - The tower start suites start `tower/start.js` through `test/tower/start/helpers.js`, which guards each start (`guarded(env)`), so a starter that ignored its seams reaches neither the real app nor the live tower's API port and home:
    - a guard folder first on its `PATH`, of `npm` and `omega` stand-ins (`stubToolJs`) that say `the suite reached the real <name>` on stderr and exit 1;
    - a scratch home (`HOME`, `USERPROFILE`, `WORKKIT_USER_DIR`) and a `WORKKIT_TOWER_API_PORT` free a moment before.
  - A run: line meant for Linux runs under `MSYS2_ARG_CONV_EXCL=/workkit/`, the one argument that looks like a path, so Git Bash passes it as written. Never `*`: Git Bash then starts a stub by a path Node cannot read.
- A stand-in a case puts on a PATH is a Node program, built by `stubToolJs`, the one builder (`AGENTS.md` § Tests), so it needs no compiler on Windows, where a `<name>.cmd` beside it lets cmd.exe (npm's script shell there) start it too.
  - A case that takes one away calls `removeStubTool(dir, name)`, which removes every file the builder wrote for it.
  - It does a fake's file work in Node: a read, a write, a folder, a copy, a wait. No `cat`, `mkdir`, `cp`, `sleep`, `grep` or `tr` runs inside one.
  - A test file starts a shell only where a start from a shell is the case's subject: the `git` shim, git's hook files, npm's script shell, a skill line, the starter's `bash` name, a descriptor a shell hands over, a `run:` line.
  - One that answers through a module is written by `writeAnswered(binDir, name, spec)` of `test/lib/gh-stub.js` (`writeGh` is it named `gh`), its `answer.module` a `*-answers.js` file beside the helper that writes it, named as `require.resolve('./<what>-answers')`.
    - That file loads only Node's own modules, the kit's `workflow/lib` and `workflow/slug.js`, and plain test files, never `test/lib/platform.js`, `test/lib/harness.js` or a `helpers.js`, directly or through what it loads.
    - The stand-in runs on the PATH of the program under test, and on Windows `platform.js` throws as it loads on a PATH with no Git Bash. A value the answer needs from the suite arrives in its `config`.
    - The answer files today: `gh-stub-answers.js`, `commit-gh-answers.js` (`commitGh`), `gh-world-answers.js` and `ship-gh-answers.js` (`test/lib/ship-world.js`'s) in `test/lib/`, and `home-answers.js`, `standards-answers.js`, `own-answers.js` and `login-answers.js` beside the home, heal, own-repo and changelog-links helpers, and `release-answers.js` beside the release suite.
    - `issues-read-answers.js` in `test/lib/` is the issues read every gh fake answers (`gh api graphql`, `issuesReadArgv` in `hooks/mods/gh.js`), read apart from the kit's own reader: the gh-world, `commitGh`, `makeGhStub`, release and ship-world fakes load it.
- `test/scripts/shell-list.test.js` holds three lists, each entry with its reason, read against the tree's own text:
  - the test files that may hold a shell `#!` line or start `bash` or `sh`;
  - the programs a kit Node file outside `test/` may start by name;
    - A name is seen as a literal at the start, under a `program:` key or as any `<name>.exe` literal, or held in a constant of the same file: a literal, either arm of a choice of two, a template's or a `path.join`'s last part, and an array's first element below a destructure (`const [cmd] = ...`).
    - A constant whose value starts with another name (`opener()`) is followed to that name's constant, read the same way.
    - A start handed a function's parameter stays unseen.
  - the shell files that stay.
  - A use off a list fails its case, naming the file; so does a listed test file that no longer uses a shell, and a listed program no kit Node file is seen starting ("on the list, started nowhere"), so no list goes stale.
- `test/scripts/one-home.test.js` reads the same text for the rules the kit keeps in one home each, failing with each file outside the home that spells one by hand:
  - a write's temp name: no kit code file outside `test/`, workkit-core's among them, but `workflow/lib/whole-write.js` and the judge in `temp.js` beside it spells `.tmp.` or puts its process id after a file's name, so every writer names its temp through `tempOf`, the name the heal's sweep looks for in each folder it reads;
  - whether a pid still runs: no kit code file outside `test/` but `workflow/lib/proc-state.js` asks one pid a zero signal, through `process.kill` or a bare `kill`, a call around the pid, a trailing comma or a comment included, so every caller, workkit-core's `alive` included, reads through `pidAlive` (a group's zero signal, `-pid`, is another question);
  - a path from a root with `/`: no code file, the suites included, but `workflow/lib/platform.js` (`relSlashed`) and workkit-core's twin `suiteName` joins a path's parts with `/` by hand, split on the separator (`path.sep`, `SEP`, `'\\'`) and joined with `/` or `path.posix.sep`, or the separator replaced (`replaceAll`); a `\` replaced in a typed path is another job;
  - an issue heading: no kit code file outside `test/` but the issue format's definition, `issue-format.js` (`tower/app/targets/web/src/assets/js/libs/tower/github/`), holds one of its headings in a string, so every reader asks the definition;
  - a form's wiring: no kit code file outside `test/` and no `.html` source of the dashboard (`tower/app/targets/web/src/`) but its `page.js` (`assets/js/libs/tower/` there) listens for a `submit` (`addEventListener` or `on`), sets an `onsubmit`, builds a `FormManager` or a `FormData`, or calls `requestSubmit`, so every form of the dashboard goes through `manageForm`;
  - a last case runs each check over the spellings it must catch and the ones it must pass, so a check's own reach is tested.
- `test/scripts/env-names.test.js` reads the same text for environment names: each name a tracked file reads or sets (but in `CHANGELOG.md`, `_attic/` and `node_modules/`) is `WORKKIT_<stem>` or on its `FOREIGN` list, else it fails with `<file>:<line>: <name> is not WORKKIT_-prefixed and not a foreign name`.
  - A name the kit read once and reads no more is on its `RETIRED` list, `WORKKIT_DEPLOY` among them. It passes under `test/` alone, where a case proves nothing reads it; anywhere else it fails with `<file>:<line>: <name> is retired, so nothing outside test/ names it`.
  - `envNamesIn(text, file)` in `test/lib/env-names.js` answers one file's names as `{ line, name }`, so a case feeds it a fixture.
- `test/lib/ms-values.js` is the one table of millisecond values accepted and refused: the `msOf` cases and workkit-core's `WORKKIT_SUITE_TIMEOUT` cases both run it, so the two copies of the rule agree.
- `test/scripts/lib-temp.test.js` runs `leftTemps` on a scratch folder: a live pid's temp kept, a finished child's (`finishedPid()`) listed, pid 0 and one past the largest pid listed, any other name ignored, the list in name order.
  - And `leftTempsIn`, a whole folder's: every file's temp whose process is gone listed, a live writer's and any other name not.
- The browsers of a run's home and the daily cleanup have suites of their own under `test/scripts/`:
  - `browsers.test.js` runs `linkBrowsers` in process, the two homes, the platform and the env handed in: which folders are made, and that a write or a removal in the run's home changes nothing of the caller's.
  - `in-use.test.js` runs `markUse` and `inUse`: a running process's mark counts, an ended one's does not, and a folder that cannot be read counts as in use.
  - `red-proof-run.test.js` runs `workkit proof red` whole: a test finds its browser through the run's home, and the snapshot carries the use mark until the copy is filled.
  - `red-proof-modules.test.js` runs `workkit proof red` in repos whose `node_modules` git does not ignore, and every live file there must stand after.
  - `leftovers.test.js` starts `leftovers.js run` and `start` in a world with a home, a cache, a temp folder and a roster of its own and a fake gh: what goes, what a live user or a doubt keeps, and the once-a-day rule.
- The suites that read the tree read it through one listing: `treeFiles()` in `test/lib/tree-files.js`, every file git tracks or would add, by its path from the kit root with `/`.
  - The shell-list suite also holds the answer-module rule above: it follows each `*-answers.js` file's requires, and those of the files they reach, failing with the chain one that reaches a file it must not load or a require it cannot follow; and it fails a stand-in whose `answer.module` is named any other way.
- Every scratch folder comes through one seam (`mkTmp()`), which removes them all when the process exits.
  - Its name ends with the suite's process id, that id's check tag and six characters, `<prefix>workkit-<pid>-<tag>.XXXXXX` (`ownedFolder` in `workflow/lib/owned-temp.js`), so the daily cleanup finds one a killed run left and removes it a day on.
- A suite or a case that cannot run here states a `skip` value, its reason, and the run lists every skip after the totals.
  - Each case states its own: one placeholder never stands for several cases, and no `if (mac) test(...)` leaves one out. After a run in the cloud the skipped cases run here by their names, and one with no name there costs a run of its whole file (§ A run in the cloud).
  - A whole file skips through its outer `describe`'s `skip` option: `describe('supervise', { skip: skipOnWindows() }, () => { ... })`, the kit's helper in `test/lib/supervise.js`. A suite that needs a tool states `needs` there (its bullets below).
    - `test/lib/supervise.js` also holds the detached-run suites' shared fakes and worlds: `actsAfter`, `writesAfter`, `rootHolding`, `rootWith`, `handLock`, `claimNaming`, `tagOf`, `deadPid`, `holding`, `attachArgv`, `underEndWait`, `ridesSignals`, `nodeBody`, `launchBody`.
    - A fake command that would never end by itself (a wait, a busy loop, a poll for a case's file, a stand-in server) is built on that file's `STAYS` or `SPINS`, which end it after ten minutes (`FAKE_LIFE_MS`, five times `CASE_TIMEOUT`).
      - A run ended from outside runs no cleanup, so without the bound its commands run on for good, a busy loop at full processor use.
    - A run's paths as a case names them: `runPathsUnder` in `test/lib/run-paths.js`, and `repoMarkerPath` beside the record paths in `test/lib/suite-record.js`.
    - A chat holding a work folder, planted on disk as `workkit work new` leaves it (the folder's session.md and the chat's work marker): `holdWork(root, session, machine, work)` in `test/lib/held-work.js`; `mkShipWorld` plants `harness` for its session unless `held: false`.
    - A test run that goes to the cloud, with nothing asked of Anthropic or GitHub: `cloudWorld({ suites, ... })` in `test/lib/cloud-world.js` is a computer with one repo, the home repo as a bare one on disk, a `gh` that calls it private, and a server for the task's address that starts the real `session.js`.
    - A real keep-awake manager on a list of the case's own: `mkWorld(t, vars)` in `test/lib/awake-world.js` is a machine folder and a Claude home with the ask turned on and a look every 100 ms, its manager ended with the case.
      - `idle` starts a program to own a hold, `named` makes a process a chat, `ask` and `letGo` make the asks, `kept` waits for the manager and its one keep-awake child, and `skipWithoutKeeper()` is the skip value where no such program runs.
    - The session's ship pass as a real-git or ship-command case plants and reads it in `test/lib/ship-pass.js`:
      - `grantLines` (a pass text's grants and asks, its records left out), `heldLines` (the planted pass's `grantLines`) and `recordLines` (its records, the `used` and `kept` lines, in order);
      - a run's record, one form for every act: `usedLine` and `keptLine` write one, `recordOf` reads its parts, and `outerRun` is the outermost of the runs a program saw in `WORKKIT_RUN`;
      - `SESSION_ID`, `passFile`, `plantPass`, `lockFile` (a file that reads and cannot be written), `lockPass` (`lockFile` over the planted ship pass), `NOT_WRITTEN` (the refusal's failed-write wording) and `USED_FIRST` (the refusal's wording for a grant another call used first);
      - `OPENS(act, { repo, home })`, the sentence every refusal for want of an owner word ends with, typed out as the Contract words it, so a case holds `opensLine` to it rather than to itself.
    - One session's four owner passes in memory, moved by a reply of the agent's and by a message of the owner's, the reader's model a fake the case states: `passesOf`, `stopped`, `answered`, `grantsOf` and `asksOf` in `test/lib/asks-world.js`.
      - `asksRead` and `stoppedRead` beside them run a reply through the real stop (`askStopGather`), the questions the plain match left read by the model's fake, whose answer `orders` spells; `asksRead` answers the asks recorded, `stoppedRead` the passes after them.
      - In the hooks module's wiring suites the same four passes are files of the world: `PASS_FILES`, where each sits, and `heldLines(w, pass)`, the lines one holds, in `test/lib/mod-passes.ts`.
    - Time in a model's read is a stand-in clock's, so a read tried again for two minutes holds no case:
      - in a logic suite, `readerOver` (`test/lib/mods-inputs.js`) runs a reader over its `movingClock`: a reply's `takes` is how long that call needs, `elapsed()` the time gone;
      - in a wiring suite, the world's own clock (`worldClock` in `test/lib/mod-clock.ts`) moves on by each program's `opts.runTakes(argv)`, by each model call's `w.takes(request, ms, said)` and by each pause, `w.elapsed()` the time gone;
      - a `$.clock.sleep` throws there, since it spends the 10 seconds a hook has of its own: the module pauses through a node that only waits (`pauseOf`). A `$.clock.after` spends none, and its function runs once that clock comes to its moment.
      - The world answers a program either way it starts, `$.process.run` or a child left running, `$.process.spawn` (`answersPrograms` in `test/lib/mod-programs.ts`). `w.runsGoing` holds the runs not over yet, which in Claude Code hold his next message back.
      - His interrupt is a plugin seated above the kit that settles the event while the kit still runs beneath it, which aborts the kit's `next.signal`: `INTERRUPTS_PROMPT` and `INTERRUPTS_STOP` in `test/lib/mod-interrupt.ts`.
    - Every made-up path of the wiring suites' world is spelled from `WORLD` (`test/lib/mod-fixtures.mjs`): `/w`, on Windows `C:/w`, since a folder there is on a drive, and the one spelling the world keeps (`norm` in `test/lib/mod-world.ts`). Only a plugin the engine runs from its own text names `/w/...` whole, which the engine puts on that drive.
    - The git reads the wiring suites' world answers from plain state live in `test/lib/mod-git.ts`, beside `mod-world.ts`: `ok`, a run's answer; `touchedGit`, a touched-file list's reads; `commitGit`, the reads behind a commit the gate judges; and `checkAttr`, `git check-attr -z --stdin` answered from a root's `.gitattributes` text.
    - The issue format in that world lives in `test/lib/mod-format.ts`: the look at a chat's first message, answered from the world's `gh.changed` (`isLook`, `lookAnswer`; `looks` and `inboxReads` count the two reads apart), an issue of its answer (`changedIssue`), its line (`lookLine`), and the form a prompt hands over (`FORM`, `formIn`).
    - A `workflow/lib` export asked under a world's env: `kitUnder(env, file, name, asks)` in `test/lib/kit-under.js` calls `<name>` of `workflow/lib/<file>` once per ask, each ask an argument list, all in one node of its own under `env`, so the machine folder, the temp folder and git's config it reads are the world's.
      - The answers come back in order, as JSON brings them. A call that throws in that node throws in the test with its message, and the asks after it are never made.
      - `kitUnderAsync(env, file, name, asks)` is the same asks started without waiting, so several nodes ask at one moment; it resolves the answers, or rejects as `kitUnder` throws.
    - A job's function called in this process under a world's env: `underEnv(over, fn)` in `test/lib/under-env.js` awaits `fn` with the keys of `over` laid on `process.env`, and puts every key back after, however `fn` ended; it is built on `savedEnv(keys)` there, which records each key's value and answers the function that puts every key back, deleting one that was unset.
    - A Node below the kit's floor, and a count of a call's Node starts: `olderNode` and `recordingNode` in `test/lib/node-fakes.js` (`AGENTS.md` § Tests), the second also older than the floor with `older: '<version>'`. A case that builds a PATH and needs a `node` puts `NODE_DIR` (`test/lib/platform.js`) on it.
    - A program run at a real terminal: `atTerminal(script, args, { cwd, env, answers })` in `test/lib/terminal.js` starts it under `expect`, each `[pattern, reply]` answer typed with Enter at its prompt, and answers `spawnSync`'s result, the terminal's whole output on stdout; a case without `expect` skips with that file's `NO_TERMINAL`.
      - `startAtTerminal(script, args, { cwd, env })` is the same start without waiting, its prompts unanswered, for a case that acts while the program runs: the harness start handle, its status the program's.
    - The heal started by its suites: `heal` in `test/scripts/workflow-standards/helpers.js` always applies `seededEnv(env)`, which seeds a scratch workflow home and Claude home and throws when either would land in the machine's own `~/.workkit` or `~/.claude`; `finishedPid()` beside it is the pid of a node child that ran and is gone, for a temp file a killed write left.
    - The `schtasks` a Task Scheduler case puts first on a PATH: `schtasksStub(dir, { exists, create, createErr })` in `test/lib/schtasks-stub.js`, a Node stand-in recording each call (`calls()`, `creates()`), answering `/query` and `/create` by the state `set()` changes, and keeping a copy of the file `/create /xml` named (`kept()`).
    - `run` of `lib/runs.js` driven the same way, as npm's script shell (`workflow/script-shell.js`) calls it, so a signal to the call reaches that node:
      - `runJob(dir, script, { lock, root })` is the job the script shell hands `run`: `node -e <script>`, its log in `<dir>`, its lock there unless `lock` names one, `root` null unless given.
      - `runUnder(job, { env, before, launch })` runs it to its end in a node of its own and answers `{ res, answers }`: the harness run's result (its status the `rc`, its output the run's) and what `run` resolved, null when the call ended first. `before` is source run once `runs.js` is loaded, `launch` a launch seam's source.
      - `startRun(job, { env, before, launch, detached })` is `runUnder` started without waiting: the harness start handle, its pid the call's, plus `answers()`, null until `run` resolved.
    - A spin of `workflow/lib/spin.js` driven in a node of its own: `driveSpin(t, mode, { env, frames, terminal })` in `test/lib/spin-call.js` spins around a real child that holds until the case releases it, so a case sees the frames while the call runs; `terminal` is a file a logged command's terminal device stands in for (`WORKKIT_COMMAND_TERMINAL` names it), the frames watched there.
      - `drivePoll(t, key, { env, frames, counts, terminal, interval })` drives the poll of `workflow/lib/flows.js` the same way, `interval` the ms between its checks, the key typed once its countdown drew; `framesIn`, `secondsOf` and `spinArgs` read and start them.
    - A line of `workflow/lib/voice.js` spoken in a node of its own: `speak(lines, vars)` in `test/lib/speak.js` runs the lines after `const v = require(voice.js)` under a scratch home, color off unless `vars` say otherwise, and asserts the node ended clean; `voice-titles`, `lib-log`, `twins` and the heal's `healing` suite share it.
    - The streams a terminal question of `workflow/lib/flows.js` is handed in place of the process's own: `ioOf(input, { tty, open })` in `test/lib/io-streams.js`, a stdin holding the input and a stderr that keeps what it was told (`said()`).
    - A stdin that reaches a started program slowly: `feedSlowly(t, started, { head, tail, what })` in `test/lib/slow-pipe.js` writes the head, sees the program still waiting under a short negative `t.waitFor`, writes the tail, and asserts the program ended with exit 0 and no stack; the `issue-verbs` and `ship-commit` suites share it.
    - A removal that follows links, as one that follows junctions on Windows does: `followingRemoval()` in `test/lib/link-follow.js` answers the `NODE_OPTIONS` of a preload that, before each `fs.rmSync`, empties every folder a link under the path points at.
      - The `tree-copy`, `workflow:snapshot`, `proof-dir`, `red-proof`, `red-proof-run`, `leftovers`, `prove` and `publish-plan` suites share it.
  - A skip value is `false` or the reason text, never another falsy value: `false` and `undefined` run the case, and `true` or a reason skips it.
    - For `''`, `0` or `null`, Node runs a case's body anyway and labels it skipped, and on a `describe` it cancels the children, which fails the run.
  - A helper that decides a skip (the kit's, a repo's own) returns `false` or the reason. `needs` alone also throws for a missing tool outside a cloud session (its bullets below).
- The run ends with one totals line, `N passed, M failed (Ns, K suites)`, with `, C cases skipped` after the failed count when there are any.
  - A monorepo root's run that started its workspace packages names them last: `(Ns, K suites, P packages)`.
  - A skipped `describe` counts as one case skipped.
- The kit's runner then prints one more line, `slowest: <suite> <s>s, ...`, naming the five slowest suites of the run by wall time, slowest first.
- Under a failing case the runner prints each distinct message down its error's `cause` chain, then the first stack frame that names the suite file, found along that chain: the suite's line, the one calling the seam when the assertion sits in one.
  - So a timed-out `t.waitFor` prints `waitFor() timed out`, then its last look's assertion message and diff, then the line of that assertion.
- A case's `t.diagnostic()` lines and its own prints (`console.log`, `console.error`, `process.stdout.write`, `process.stderr.write`) sit at the case indent in the suite's block.
  - A diagnostic line prints under its case's mark. Node's own totals lines never print.
- Any failure exits 1. A suite that fails whole is one failure, named by how:
  - `load <suite>`: the file died of an uncaught error, or would not parse, before any case ran, with the error's message.
    - Only Node's own uncaught-error report counts, never an error line the suite printed.
  - `run <suite>`: anything else that ends a suite without its result.
    - A late failure after the cases (a timer's throw, an unhandled rejection), with the thrown message.
    - A suite process that exits or is killed, with the code or signal and its last output.
    - A suite process that exits before its cases are reported (a `process.exit(0)` partway through): `exited with code 0 without a result; last output: ...`, the cases already counted kept.
    - A suite that exits with its output held open by a process it started, and no result of its own.
    - The suite timeout: `timed out after <n>ms without a result; last output: ...`.
  - `empty <suite>`, `registered no test`: a file that registered no case, so it proves nothing.
    - So is a suite whose process exits before Node reports any case (a first case calling `process.exit(0)`): it sends the events of a file with none, and still fails the run.
  - A suite in the old shape (a runner function it exports) fails as `load` or `empty` and counts no pass.

### Node's own tools first

- A suite uses Node's own test tools first: `node:test` for its cases and hooks, `node:assert/strict` for its checks, a case's `t.waitFor` for a wait, `t.mock` for a stand-in.
- The kit adds a helper only where Node has none, and adds it to the door, `workkit-core/test`, for every consumer of the door, never in one repo alone.
  - A repo that needs a helper Node lacks, one another consumer could use, proposes it for the door.
- A suite takes `assert` from Node itself, `const assert = require('node:assert/strict');` (an ES file: `import assert from 'node:assert/strict';`); the door does not pass it on.
  - A check's message, its last argument, names what is checked; Node prints its diff of actual against expected under it.
  - `assert.throws(fn, 'text')` passes on any throw, since a string there is the failure message: a check on the message is a regex, `assert.throws(fn, /text/)`.
- Each check has its Node form, so no suite writes its own:
  - a regex check is `assert.match` or `assert.doesNotMatch`;
  - a list or object compare is `assert.deepStrictEqual`, never joined or JSON text, but where key order is the promise;
  - an equality is `assert.strictEqual` or `assert.notStrictEqual`, never `assert.ok(a === b)`;
  - a thrown error is `assert.throws` or `assert.rejects` with a validation object or a regex, never a hand capture;
  - a wait is `t.waitFor`, and a sleep is `setTimeout` from `node:timers/promises`.
- A wait is `t.waitFor(condition, { interval, timeout })` on a test context: the case's own, a `beforeEach`'s or `afterEach`'s, or a `before`'s or `after`'s at the file's top level.
  - A `before` or `after` inside a `describe` gets a suite context, which has no `waitFor`, so its wait moves to a `beforeEach`, an `afterEach`, the case, or a top-level hook.
  - It looks again until the condition returns without throwing, so the condition asserts: one that only answers true or false resolves at its first look.
  - Past its `timeout` it rejects with `waitFor() timed out`, the last look's error its `cause`.
  - Once it has settled its polling stops, the door's one change to Node's (`wait-for.js`): Node polls again when an async look still in flight at the timeout then rejects, and never stops, so the suite's process stays open until its file's timeout.
    - It holds for every context a suite waits on: a case's, one marked `.only`, `.todo` or `.expectFailure` included, a subtest's and a hook's. A suite that takes every word from `node:test` itself gets Node's own `waitFor`.
    - A look that never settles holds whatever it opened: the suite's own leak, which its file's timeout shows.
  - Positive: `await t.waitFor(() => assert.ok(<check>, <why>), { timeout: SPAWN_TIMEOUT })`, since Node's default `timeout`, 1000 ms, is too short for a loaded pool.
  - Negative: `await assert.rejects(t.waitFor(() => assert.ok(<check>), { interval: 1, timeout: <short> }), waitTimedOut, <why>)`; the door's `waitTimedOut(err)` is true when the last look's error, the rejection's `cause`, is Node's `AssertionError`, so a condition that threw for any other reason fails the case and a broken check is never a quiet pass.
    - Why `interval: 1`: Node looks at the start and then once per `interval`, and the bound ends the wait with no last look, so on the default 50 ms a bound of 50 looks once and any bound leaves its last 50 ms unseen; `interval: 1` makes the bound the window the wait watches.
    - A negative wait whose check is costly passes a larger `interval`, to cut the load, and a `timeout` well above it: Node waits `interval` after each check ends, so at `interval: 1` the checks run back to back.
    - A wait that lets either end stand catches the rejection on its line and throws it on unless it timed out: `.catch((err) => { if (!waitTimedOut(err)) throw err; })`.
  - A wait leaves `interval` at Node's default, 50 ms, but a negative wait and a wait that must catch a change on sight, which pass `interval: 1` (a costly check, a larger one).
  - A helper that waits takes the context as its first parameter, `t`, and each caller hands its own in.
- A case that runs inside an app checks nothing there: the app sends its value back, and the case's `check` runs Node's `assert` on it (§ Cases that run inside an app).
- What the door keeps, and why Node has no twin, each checked on Node 22.23.5 against `node:test`'s and `node:assert`'s exports and a case's context:

| The door keeps | Why Node has no twin |
|---|---|
| `describe`, `mock` | Node's own, passed on untouched |
| `test`, `it` | Node's, wrapped to stop a settled `t.waitFor`'s polling (above) and to give a case that states none `CASE_TIMEOUT`: under `node <file>` Node gives none, and `run({ timeout })` and `--test-timeout` bound the whole file, not each case |
| `beforeEach`, `afterEach` | Node's, wrapped only to stop a settled `t.waitFor`'s polling |
| `before`, `after` | Node's, wrapped the same way and held in order: under a filter that leaves no case Node runs a top-level `after` before a `before` has settled |
| `needs`, `noDisplay` | skip values: Node's `skip` option takes them, but Node has no PATH or display lookup |
| `alive`, `groupLives`, `readPid`, `pidIn` | Node's `process.kill(pid, 0)` reads a process that ended and was never collected as alive; Node reads no pid file and no process group |
| `waitTimedOut` | `t.waitFor` rejects with a plain `Error`, its kind only in its `cause`; Node has no check that a wait timed out on its assertion |
| `run`, `start`, `endTree`, `endGroup` | `child_process` bounds a sync call only: no timeout on a started child, no INT, TERM, KILL ladder, no group or tree end, no Windows launch of a bare name or a `.cmd` |
| `mkTmp` | `fs.mkdtempSync` removes nothing at exit; `fs.mkdtempDisposableSync` is Node 24.4 and later, above the floor |
| `seeded` | no world built once, per process or per run, and copied per case |
| `sharedProgram` | nothing one file's process started or was told reaches the next file's; `--test-global-setup` is Node 24 and later, above the floor, and runs whether a file needs it or not |
| `findSuites`, `suiteName`, `POOL` | the runner's own discovery and width: Node's globs have no git-ignore or nested-package rule |
| `indentRest`, `indentWriter`, `CASE_INDENT` | the runner's block layout; a case's own note stays Node's `t.diagnostic()` |
| `eventLine`, `parseEventLine`, `EVENT_PREFIX`, `appCases` | no channel for a case run inside an app |
| `toolCase`, `modCase` | no other tool's run as one case |
| `suiteTimeout` | a file's own timeout, stated in the file: Node's `run({ timeout })` and `--test-timeout` bound a file only from outside it, and a top-level `describe` timeout bounds its cases, never the file's process |
| `QUIET_GIT` | Node knows no git setting; a git a suite starts would tidy a repo that is gone seconds later |
| `SPAWN_TIMEOUT`, `CASE_TIMEOUT`, `SUITE_TIMEOUT`, `PIPE_GRACE_MS`, `WORKKIT_DIR` | the kit's own values; `SPAWN_TIMEOUT` is the `timeout` a positive `t.waitFor` passes |

### The kit's runner

- It is the npm package `workkit-core`, built in this repo at `packages/core/`.
  - It is a workspace package released at the kit's version.
- The package holds:
  - `test/run.js`;
  - `test/tools.js` (the `tools` verb);
  - its library in `test/lib/`:
    - `harness.js`, `cases.js`, `hook-order.js`, `wait-for.js`, `lexer.js`, `log.js`, `node-test.js`, `process.js`, `proc-state.js`, `scratch.js`, `seed.js`, `spawn.js`, `suites.js`, `suite-rule.js`, `suite-path.js`, `pick.js`, `serial-name.js`, `workspace-packages.js`, `kit-module.js`;
    - `share.js`, `paint.js`, `events.js`, `app-cases.js`, `tool-case.js`, `mods.js`, `suite-timeout.js`, `door-calls.js`, `options.js`, `on-path.js`;
    - `suite-memory.js`, `suite-times.js`, `done-suites.js`, `run-part.js`;
    - `run-folder.js`, `shared-program.js` and `keep-program.js`, what a run's suites share (below): the run's folder with what is made once in it, `sharedProgram`, and the process that keeps each program;
    - and `held-output.js` and `stdout-guard.js`, the second loaded for its effect alone, by `harness.js` first and by the runner's preload in each suite process: under Node's runner a child the suite starts gets the suite's stderr where it would get its stdout (below);
    - `quiet-git.js` is `QUIET_GIT`, and is loaded for its effect in the same two places: a git the suite starts is told to start no clean-up of its own (below);
    - `hook-order.js` is the door's four hooks, which `cases.js` also hangs on `test` and `it` (the hook rule under `--filter` below);
    - `wait-for.js` is the fix of Node's `t.waitFor` (§ Node's own tools first), made once per process on the prototype every test context shares, by the first function of `cases.js` or `hook-order.js` Node calls with one;
    - `suites.js` finds the suites by the suite rule (`suite-rule.js`, importing nothing so `safety:proof-guard` reads it too, below);
    - `pick.js` picks a run's suites and its serial tail by name (`serial-name.js`, importing nothing so `safety:test-bar` reads it too); `suite-path.js` reads a suite path or a pattern, the narrowing rule below among its reads, and the runner's two flags, `--filter` and `--pool`, through one reader, `readFlag`;
    - `tool-case.js` is `toolCase` and the one host case it and `modCase` stand on; `mods.js` is `modCase`; `on-path.js` finds a command's files on the PATH, for `needs` and `modCase`;
    - `suite-timeout.js` is the run's timeout and the door's `suiteTimeout`, for the runner and that host case: the value rule, its line and the order (a file's own, then `WORKKIT_SUITE_TIMEOUT`, then `SUITE_TIMEOUT`);
    - `suite-memory.js` is the run's memory limit, its variable read by that same value rule, and the look at what the run's suites hold (`watchMemory`), the memory limit below;
    - `suite-times.js` keeps how long each suite and each workspace package took for the next run, orders the wave by it (`suiteTimes`) and cuts a run into parts by it (`partCount`, `cut`), and how many cases each suite had (`knownCases`);
    - `done-suites.js` is the file of what ended green on one code (`WORKKIT_TEST_DONE`, below), which the kit's script shell, a cloud session and CI's scripts load too, so of the package it imports two files alone, `share.js` for `COVERED_VAR` and `suites.js` for `suiteName`;
    - `run-part.js` is a run that several computers test together (§ A run in the cloud, § A long run on GitHub): the part one of them takes (`takePart`), its width (`widthOf`), and what then runs here of a suite, its skipped cases alone or all of it (`casesFirst`);
    - `door-calls.js` is the shared reader of a door call in a suite's text (`literalCalls`), for `workkit tools`' `needs(` and the runner's `suiteTimeout(`;
    - `options.js` is the one check of a door call's options object (`checkOptions`), for `run`, `start`, `toolCase` and `appCases`;
    - `held-output.js` holds a suite worker's or a workspace package's two streams in one buffer, in arrival order, and closes them one grace after its exit;
      - It holds at most the last 256 MB of one child's output. A longer one prints its end under a line that says how much is left out: `... the first <n> MB of this output are left out`.
    - `workspace-packages.js` reads a monorepo root's workspace packages and runs one package's `npm test`;
    - `share.js` is a run's place among the account's test runs (`joinShare`) and its part of the workers they share (`partOf`), the share below;
    - `kit-module.js` loads a kit file the package ships a copy of (`kitModule(stem)`); `proc-state.js` is `alive`, the kit's `pidAlive` of `workflow/lib/proc-state.js` handed the starter of `workkit-core/run`, so the kit and the package keep one rule for a live pid, and reads through the same file whether every member of a group ended and waits uncollected, for `groupLives`;
      - `proc-state.js` also holds what `spawn.js`'s end throws for a target alive after SIGKILL: `groupMembers(pgid)`, each member of the group `/proc` shows with its state letter (`[{ pid, state }]`, empty without `/proc`), and `survivedText(who, pid, members)`, the text naming them;
  - the export `workkit-core/test`, the entry `harness.js` builds: Node's `describe` and `mock`, its own `test`, `it` and four hooks, `needs`, `noDisplay` and `WORKKIT_DIR`, every export of `process.js`, `scratch.js`, `seed.js`, `suites.js`, `log.js`, `spawn.js`, `events.js`, `app-cases.js` and `mods.js`;
    - and one name each of four more: `toolCase` of `tool-case.js`, `suiteTimeout` of `suite-timeout.js`, `sharedProgram` of `shared-program.js` and `QUIET_GIT` of `quiet-git.js`;
    - each export, with why Node has no twin, is listed in § Node's own tools first;
    - its types, `test/index.d.ts`, which `exports["./test"]` names and the package ships: every value the door exports, and no other, and no type. The case functions keep Node's own types (`node:test`, so a type-check needs `@types/node`, 22 or later, the package's Node floor), and each kit helper is typed from its JSDoc;
  - plus `workkit-core/run`, the kit's `workflow/lib/run.js` its prepack copies in as `run.cjs`, which the library's `run` and `start` launch through;
  - plus the kit's `workflow/lib/expand-workspaces.js`, copied in as `expand-workspaces.cjs`, the expansion of `workspaces` the publish plan, the package record and the runner share;
  - plus the kit's `workflow/lib/proc-state.js`, copied in as `proc-state.cjs`, the process-state reads `lib/lock.js`, `lib/tree.js`, `lib/temp.js` and the library's `proc-state.js` share;
  - plus the kit's `workflow/lib/owned-temp.js`, copied in as `owned-temp.cjs`, the temp name `lib/scratch.js` and the library's `mkTmp` share;
  - plus the kit's `workflow/lib/whole-write.js`, copied in as `whole-write.cjs`, the write of a file another process may read meanwhile and the retry of a file step while Windows holds the file, for what a run's suites share and the suites' times.
  - `kit-module.js` reads each of them: in the kit's own checkout (the folder two above the package holds `workflow/workkit.js`, its pinned `KIT_FILE`, which the kit's `test/kit-module.test.js` holds equal to `workflow/lib/repo.js`'s) the kit's file, so a copy a local `npm pack` left there never wins; elsewhere the packed copy.
- It is ES, and a CommonJS suite `require()`s it alike.
- Its README (`packages/core/README.md`) lists the exports.
- The door, `workkit-core/test`, hands out Node's own `describe` and `mock`, untouched, and Node's hooks, `before` and `after` in hook order (`hook-order.js`, the hook rule under `--filter` below).
  - Its `test` and `it` are Node's behind one thin wrap: a case that states no `timeout` gets `CASE_TIMEOUT`, 120000 ms.
  - The wrap of a case and of a hook stops a settled `t.waitFor`'s polling (`wait-for.js`, § Node's own tools first).
  - The wrap carries every property Node's word carries (`skip`, `todo`, `only`, `mock` and the rest), each Node's own but the four hooks, the door's, and `only`, `todo` and `expectFailure`, Node's behind the same `t.waitFor` fix.
  - Its limits: a case marked `.only`, `.todo` or `.expectFailure`, and one stating `timeout: null`, get no default; a subtest inherits its parent's limit.
  - Under `node <file>`, Node's own reporter names the wrap's file as a case's location; the kit runner's failure frame names the suite's line.
  - A suite that takes `test` from `node:test` itself runs too, with Node's own default, no limit.
- A repo installs it with `npm i -D workkit-core` and sets `"test": "workkit test"`.
  - Inside `npm test`, npm puts `node_modules/.bin` first on PATH, so `workkit` is the package's bin.
  - The bin runs the runner over the repo with the arguments npm passes on.
  - The bin runs `test` and `tools`; any other verb exits 2, naming the global `workkit` command.
- `workkit test [paths] [--filter=<text>] [--pool=<n>] [--cloud|--local]` in a terminal is the global command.
  - It hands its arguments to the repo's own `npm test`, run at the repo root, and does nothing else. The last two flags are npm's script shell's, never the runner's (§ A run in the cloud).
  - So the one recorder, npm's script shell, sees the run and records it as `docs/project-state.md` § The proof says.
    - It also saves the run's whole output in a file of its own beside the repo's other logs, the newest 20 kept (`docs/project-state.md` § The model, its logs bullet).
  - So `workkit test`, `npm test`, `workkit test test/x.test.js` and `npm test -- test/x.test.js` land in the same runner with the same arguments.
  - A repo whose package.json has no `test` script gets one error line and exit 1.
  - The global verb started inside an `npm test` means the package is missing.
    - It exits 1 with `workkit-core is not installed here: run npm install` rather than loop.
- `needs(...tools)` names the commands a suite or a case runs, as its `skip` value: `describe('render', { skip: needs('hugo', 'ffmpeg') }, () => { ... })`.
  - Each is a command name looked up on PATH (on Windows, with each `PATHEXT` extension).
  - All found, it is `false`, and the cases run.
  - With one missing, in a cloud session (`CLAUDE_CODE_REMOTE` is `true`), which may lack it, it is the reason, `needs <tool>`, each missing one named (`needs hugo, ffmpeg`), and the run lists the skip with it.
  - Anywhere else, CI included, it throws `needs hugo, ffmpeg, not installed`.
    - A call at the top level (an outer `describe`'s `skip`, or a bare statement) stops the file while it is collected: `node <file>` exits 1 with the message, and the runner reports `load <suite>` with it.
    - In a case's `skip` inside a `describe`, the throw fails that `describe`, and its other cases are cancelled with it.
    - So a missing tool on a developer's machine or in CI is loud, never a quiet skip.
  - A bare `needs('hugo');` statement throws the same way outside a cloud session, failing the file; in one it does nothing, so the value goes in a `skip` option.
  - A call with no argument, or with one that is no string or an empty one, throws `needs() takes one or more command names`.
- `workkit tools` prints every command the repo's suites name through `needs()`.
  - It prints one per line, sorted and unique, for a cloud setup to install before the run.
  - It reads each `needs(` call, a `skip` value's among them.
  - It reads the suites the runner would run, never loads one.
    - So a nested folder's suites are in its list unless that folder holds its own `package.json`.
  - A `needs()` argument that is not a string literal is one line, exit 1: `✖ tools: <file>:<line>: needs() takes string literals only`.
  - The global verb runs the kit's own copy of this bin at the repo root, so it answers before `npm install`.
- `start()`'s child has its stdin ignored; with `input` the text is written to it, then it is closed.
  - With `stdin: 'open'` it is a pipe `start` never ends: `input`, if given, is written first, and the caller writes and ends it through `child.stdin`.
  - A closed pipe (EPIPE, EOF) is ignored, as it is for `input`; any other stream error fails `done`.
  - Node closes it once the child is gone, so `start` adds no close of its own. `end()` and the timeout end the process, and close no stream first.
  - Any other `stdin` value throws at the call, naming `stdin`, so a misspelt one never starts a child with no stdin.
- `start()`'s `end(signal)` climbs the kit's ladder (`endRun` in `workflow/lib/run-lock.js`): `SIGINT` then `SIGTERM` then `SIGKILL`.
  - It starts from the rung named, and the rungs are 1.5 s apart.
  - Each rung is sent only while the child (a detached child's whole process group) still lives.
    - So `end('SIGKILL')` is one send.
  - On Windows it is one `taskkill` tree end, `endTree`'s.
    - `endTree` runs `taskkill.exe` from `System32` under `SystemRoot`, never through PATH, with `/T /F /PID <pid>`. A nonzero exit is no failure.
    - One that cannot start throws `endTree: taskkill could not run (<message>)`, and an unset `SystemRoot` throws naming it.
    - It takes the platform, the program runner and `SystemRoot` as seams (`endTree(pid, signal, seams)`), so a case reaches that arm on any machine.
    - It ends a test's own child. The kit's own end, `endTreeOf` in `workflow/lib/tree.js`, ends a whole supervised run instead: it reads the Windows and the Git Bash process tables and ends each process of the tree, so it reaches what `taskkill /T` misses. The package cannot require it, since it is published alone.
  - `alive(pid)` is false for anything but a positive integer, since 0 or a negative pid reaches a whole group.
    - It is false, and `groupLives(pid)` too once every member is, for a process that ended and is not yet collected.
    - `groupLives` probes the group again after it reads the members, so a group whose last member is collected between the two reads as gone.
  - A real signal the system refuses for the pid itself rejects `end()` (and throws from `endTree`), naming the pid and `EPERM`.
    - A refused group falls through to the pid, since a leader that exited unreaped refuses its group.
    - The zero probe reads a refused group as gone.
  - A target still alive 10 s after `SIGKILL` rejects, naming it, so `end()` never waits unbounded.
    - That last wait is longer than a rung's, since a loaded machine ends a process late and nothing is left to send.
  - On Windows, once a detached leader has exited, `end()` reaches no grandchild.
    - `taskkill /T` finds a tree only through a living root.
- It reads every suite under the folder it starts in, the package root under `npm test`.
  - A suite is a file named `*.test.js`, `*.test.mjs` or `*.test.cjs`, in any folder.
  - It never reads:
    - `node_modules`;
    - a file or folder whose name starts with `.` or `_`;
      - this rule and the name above are the suite rule, whose one home is `suite-rule.js` (`SUITE_NAME`, `skipsName`, `isSuitePath`, and `packageFolders` for the nested-package rule below): the walk reads it, and so does `safety:proof-guard`, so a touched test file the runner never takes is not required at the park (`docs/hooks.md` § `safety:proof-guard`);
    - a folder below the start folder that holds its own `package.json`, a nested package that runs its own suites;
    - a file git ignores; only a suite path that git itself ignores lifts this one rule, for every suite under it (below).
  - A start folder inside a git-ignored folder, at any depth, holds no suite, even one a suite path names.
  - Outside a git work tree, or with no `git` on the PATH, the ignore rule skips nothing.
    - Any other git failure inside a work tree stops the run with git's own message, but a suite path git cannot answer for (one through a link, say) reads as not ignored.
  - No folder name is special: `test/`, `tests/` and `lib/` are read like any other.
  - Every printed suite name is its path from the start folder, with `/` on every platform (`test/hooks/x.test.js`).
    - The `▶` heading, a failure, a skip and the `slowest:` line all print that name; the heading gives the suite's time after it, `▶ test/hooks/x.test.js (1.2s)`.
  - A run that finds no suite, and starts no workspace package, exits 1: `No test file found (*.test.js, *.test.mjs, *.test.cjs)`.
- A run covers every suite.
  - First the parallel wave, at most `--pool`'s width of suites at a time, else the default width, and fewer beside other runs (the share, below).
    - The default width is `POOL`, the machine's cores less one. A part of a run, in the cloud or on GitHub, has its machine to itself, so there it is two per core (`widthOf` in `run-part.js`).
    - A wave wider than 1 starts by how long each suite last took, the longest first, so no long one is left to run alone at the end. A suite with no time starts before them all, and at width 1 the order is by name.
    - A block prints whole as soon as its suite ends, so the blocks stand in the order the suites ended. The failures and the skipped cases below the totals are listed by suite name, the package rows by folder.
    - Each run writes the times of its suites, and of its workspace packages by their folders, over the earlier ones in `~/.cache/workkit/test-times/<package name>.json` (the folder's name where there is none), in the account's own home, once at its end.
      - A folder `mkTmp` made (`tempOwner` in `workflow/lib/owned-temp.js` knows the name) with no named package in it keeps no times, since no later run has that name.
      - Beside a suite's time it keeps how many cases the suite had when it last ran whole and green, by which a run in the cloud finds one that only this computer has (`WORKKIT_TEST_DONE`, below).
      - It writes the times told by the runs it goes on from too, its own over them (`WORKKIT_TEST_DONE`, below): what ended in the cloud, and what ended in a run before it that was red or stopped.
      - Where only the rest of a suite or a package runs here after the cloud, such as a suite's skipped cases, its time here is added to the one from there.
      - A red suite or package, which may have ended early, and a run under `--filter` write none, so the older time stands.
      - A part in the cloud goes by the times it is handed and writes none. One handed none, and a package's run inside a part, write theirs in the session's own home.
  - Then the serial tail: every suite named `*.serial.test.js`, `*.serial.test.mjs` or `*.serial.test.cjs`, one at a time, in sorted order.
  - Then, from a monorepo root, the workspace packages' own `npm test`, in a pool (below).
  - It runs Node suites and nothing else, and reads no list file.
    - Another tool's run is one case of a Node suite, `toolCase` (§ A tool's run as one case), and a plugin's own tests are one, `modCase` (§ A plugin's own tests).
    - A case that must not run on a machine skips itself in its own suite, with its reason.
  - Suite paths narrow the run.
    - Each is a path from the start folder, a `\` in it read as `/`, a trailing `/` fine.
    - A file is one exact suite.
    - A folder names every suite under it, by the rule a bare run reads by: none in `node_modules`, under a name starting with `.` or `_`, git-ignored, or below a folder holding its own `package.json`.
    - A path git ignores runs all the same, asked of the path itself (`git check-ignore`), so one inside an ignored folder counts.
      - An ignored file is one suite; an ignored folder names every suite under it by every rule but the ignore rule.
      - A folder git does not ignore, and the start folder (`.`), still skip what git ignores under them.
    - A folder named beside a path inside it steps aside: only the inner path's suites run (`workkit test out out/a.test.js` runs `out/a.test.js` alone).
      - It holds for a tracked folder and a git-ignored one, the start folder (`.`) included, at any depth and in any order of the arguments.
      - A folder with no named path inside it still names every suite under it, and a suite two kept paths name runs once.
    - An argument that names no suite that way and holds `*`, `?`, `[` or `{` is a pattern, quoted so no shell expands it: `workkit test "test/**/*.test.js"`. It stands for the suites it matches, as if each were typed.
      - It is matched against each suite's printed name by Node's `path.posix.matchesGlob`: `**` crosses folders, `*` does not, `{a,b}` is either. On macOS and Windows a part holding `*`, `?` or `[` matches whatever the letter case.
      - It is read as a path is: from the start folder, a `\` as `/` (so nothing escapes a character), a leading `./` or an absolute pattern inside the start folder fine.
      - It picks only from the suites its fixed part, the folders before its first pattern character, names as a path: `dist-test/**/*.test.js` sees a git-ignored `dist-test`, and `**/*.test.js` sees what `.` does.
      - A folder named beside it steps aside when a suite it matched is inside; a pattern never steps aside.
      - A suite whose own name holds such a character (`test/[id].test.js`), or a folder holding one, is named by its path as typed.
    - A narrowed `*.serial.test.js` suite runs in the serial tail.
  - A path matching no suite exits 1 with `No suite matches <arg>`, the argument as typed, and runs nothing.
    - So does a folder holding no suite, or one holding its own `package.json`, a path that resolves outside the start folder (`..`), and a pattern that matches no suite. The start folder itself (`.`) names every suite.
    - It is decided per argument, before the narrowing, so `out out/missing.test.js` exits 1 naming `out/missing.test.js`.
- `--filter=<text>`, once, anywhere among the arguments, runs only the cases whose full name holds the text, in the suites the run would run anyway.
  - `workkit test --filter=<text>` and `npm test -- --filter=<text>` both carry it.
  - A case's full name is its `describe` path and its own name, joined by single spaces: `--filter=outer` runs every case under `describe('outer')`, and `--filter="outer alpha"` the one.
  - The text matches as typed: upper and lower case count, and no character is a pattern.
  - An empty text (`--filter=`, or `--filter` alone) exits 1 with `--filter needs a text`, and the flag given twice with `--filter is given once`; nothing runs.
    - Any other argument starting with `--`, but `--pool` (below), is a path (`No suite matches --other`).
  - The run prints `filter: <text>` before the first suite.
  - A case left out prints nothing and counts nowhere. A suite with no case left prints nothing, not even its heading, and is no failure: the `registered no test` rule does not apply.
    - Node starts each top-level `before` at the line that registers it, and runs the top-level `after` once no case is left, so with no case left an `after` could run beside a `before` still in flight.
    - The door's `after` (`after`, `test.after`, `it.after`) waits until every `before` Node has started has settled, passed or failed, then runs; a `before` Node never calls holds nothing. So a suite with no case left runs its top-level hooks in order and ends at once.
    - A `before` Node ends on its own `timeout` or `signal` option stops holding the `after` then. One with neither that never settles holds it, as it holds every case in a bare run.
    - The rule is the same with and without a filter. A suite that keeps a case runs its hooks in the same order as with Node's own words.
    - Node names a top-level hook's failure by the file that registered it, `hook-order.js` for the door's, and the runner reads that failure as the suite's own: `run <suite>` with the message, as on Node's own hook.
  - A run in which no case matched exits 1: `No case matches <text>`.
    - From a monorepo root that is no case of its own and none in any package it started: every package wrote the no-match line (below). A package whose matching cases were all skipped matched.
  - From a monorepo root a filter with no suite path, beside `--pool` or not, starts the packages a bare run starts, each handed the text (below). A filter with suite paths starts none.
  - A filtered run writes no proof record (`docs/project-state.md` § The proof).
- `--pool=<n>`, once, anywhere among the arguments, runs at most `n` suite files at once in the parallel wave, in place of the default width (above).
  - `workkit test --pool=<n>` and `npm test -- --pool=<n>` both carry it.
  - The value is decimal digits alone, 1 or more: `--pool=1` runs the wave's files one at a time, in sorted order, and a width above the wave's file count, or above `POOL` where the run shares its workers (below), adds nothing.
  - An empty value (`--pool=`, or `--pool` alone) exits 1 with `--pool needs a number`, and the flag given twice with `--pool is given once`; nothing runs.
  - Any other value (`0`, `-1`, `1.5`, `two`, `+2`) exits 1 with `--pool must be a whole number, 1 or more, got <value>`, before any suite and any package starts.
  - A package sets its width in its own `test` script, `"test": "workkit test --pool=1"`, one line that works the same on a Mac and on Windows. No environment variable, settings key or `package.json` key sets it.
    - A typed width never overrides the script's: npm appends a typed `--pool=4` to a script carrying `--pool=1`, so `npm test -- --pool=4` there, and the `workkit test --pool=4` that reaches it, exit 1 with `--pool is given once` before any suite runs. To try another width, edit the script.
  - The serial tail runs one at a time after the wave, whatever the width, and each file still runs in its own worker, with its timeout and its memory limit, its block printed whole.
  - From a monorepo root it sets the width of the root's own wave and of its package pool (below). A root never hands it to a package: each package's width is the one its own `test` script sets.
    - However many packages a root pools, together they keep to the workers all runs share (below); a package that needs fewer sets its own `--pool`.
  - A `--pool` run leaves no case out, so a green one records as any other run does. Typed after `--` at the repo root it is no bare root run: it writes the package record (`docs/project-state.md` § The proof).
- The share: every run of this runner the account has going on the computer takes its workers from one number, `POOL`, so many chats testing at once do not each fill every core.
  - A run always has one worker of its own, so none waits for another and none can hang. More runs than `POOL` go one suite at a time each.
  - The runs that can use the fewest workers are met first, and the rest is split evenly (`partOf`). A run alone is as wide as its pool, up to `POOL`.
  - A run asks again as it goes, so it widens as the others end and narrows, as its own suites end, when one more starts.
  - `--pool=<n>` stays the most a run takes; it never makes the run's part larger.
  - Each run keeps one file in `~/.cache/workkit/test-runs`, named by its process id, and reads the others' there.
    - It holds `<want> <least>`: how many workers the run can use now, and the fewest it has.
    - It goes when the run ends. One not written for half a minute, a killed run's, counts for nothing, and the next run to look removes it.
    - Any other file in the folder is left alone: a run's own has a number for its name and those two numbers for its text.
    - The folder is in the account's own home whatever `HOME` says, since a run in a proof's copy fills the same computer.
  - `WORKKIT_TEST_SHARE=<folder>` in the environment names another folder for the runs to meet in, and `off` shares with nobody: the run is as wide as its pool, and so is one that cannot write there.
    - The runner sets it `off` for each suite's process: a suite is one of its run's workers already, so a run a suite starts takes no part of its own.
    - With `off` a run reads and writes no suite times either (above), so its wave starts by name, and only `--cloud` sends it to the cloud.
  - A root run counts each workspace package it runs as one of its own workers, so a package's run takes a part only for the workers past its first (`WORKKIT_TEST_COVERED`, below).
  - What a run prints, its counts and its exit code are the same whatever its part; only the order of the wave's blocks is not.
- What a run's suites share: a built folder and a started program, each made once by the first suite that asks, while every other that asks waits for it.
  - The runner makes one folder for its run (`workkit-run-...` in the temp folder) and hands it to its suites and its workspace packages (`WORKKIT_TEST_FOLDER`, below). So one name is one thing across a root run, its packages included, and it is all gone when the run ends.
  - A run a suite starts has a folder of its own. A suite run by `node <file>` shares with nobody and cleans up at its exit.
  - `seeded(build, { share: '<name>' })` builds each shape's seed once per run; every case still works in its own copy.
    - With an `async` build the copier answers a promise, and neither the build nor the wait holds the suite's process. A suite that waits for a plain build stands still, as it would while building.
    - A build that throws fails the caller that asked, and the next caller builds. A builder that is gone is replaced within a second or two, and a half built seed is never copied.
    - One name and shape is one build: a second suite's build under the same name never runs.
    - An `async` build with no `share` throws at the copy, since the copier would copy what the build has so far.
    - A link inside a seed, shared or not, is relative and stays inside it: each copy holds the link as it is, so an absolute one leads every copy to the one seed.
  - A wait of more than 30 seconds says in the suite's block which process it waits for. Under the runner it fails by itself, naming the same, 10 seconds before the suite's timeout (a quarter of it where that is less).
  - `sharedProgram('<name>', { command, args, cwd, env, ready, timeout })` starts the program once per run and resolves what `ready({ pid, log })` answered, plain JSON, to every caller of every suite.
    - `log` is the path of the log file the program's output goes to. `ready` may be plain or `async`: its answer is awaited, and it is asked again and again until that is anything but `undefined`.
    - The program has `SPAWN_TIMEOUT` to get ready, or the `timeout` given. One that ends first, or never gets ready, fails that caller with the last 20 lines of its log.
    - A `ready` that throws or rejects fails that caller at once, with the reason and the same lines. After any such failure the program is ended, and the next caller starts it again.
    - `command` stays in the foreground: once its first process ends, what that left in its process group is ended too.
    - One that dies in the middle of the run fails the next caller alike, with how it ended and the same lines, and the caller after that one starts it again.
    - The program is shared, never what a case changes on it: each suite uses a project id, a database or an account of its own.
  - A small process of its own keeps each program (`keep-program.js`), outside every suite's process group, so no suite's end, timeout or memory limit reaches it.
    - The runner ends each program with its whole group when its last suite and package are done, and on the signals it passes on, by `end()`'s ladder. On Windows that is one `taskkill` tree end.
    - A runner that was killed ends nothing, so the keeping process looks every 2 seconds whether it is gone, then ends the program and removes the run's folder. The workers of a killed runner remove the folder too.
      - A root runner killed while its packages run, with no program shared, leaves its folder to the daily cleanup.
    - On Windows the keeping process is started by one that is gone at once, so no `taskkill` of a suite's tree reaches it.
- Each suite file has a timeout, in milliseconds, most specific first: the file's own `suiteTimeout(<ms>)`, else `WORKKIT_SUITE_TIMEOUT=<ms>` in the run's environment, else `SUITE_TIMEOUT`, 600000 ms.
  - The `suiteTimeout(<ms>)` form, the value rule, the runner's read of the call before any worker starts, and every line a bad call or value stops with: `packages/core/README.md` § The run, its timeout bullet.
  - A worker not closed when its timeout passes, and with no result sent, has its process group ended.
    - `endGroup` climbs `end()`'s ladder over the worker's process group, so a worker on `SIGINT` or `SIGTERM` runs its exit handlers and removes its scratch folders.
    - A child the suite starts detached leads its own group, so it is the suite's own to end.
    - Its file is one failure, `run <suite>`: `timed out after <n>ms without a result; last output: ...`, the file's own milliseconds.
    - The run goes on to the next file and exits 1.
  - Once the suite's own process exits, the worker waits one grace (`PIPE_GRACE_MS`, one second) for its output to close, then reports what it counted.
    - So a child the suite left running, still holding that output, never holds the run, and is left alive.
  - A suite whose own process stays alive (an open server, a live timer) waits for the timeout and fails as timed out.
  - Off Windows a signal to the runner's group reaches no worker, so on `SIGINT`, `SIGTERM` or `SIGHUP` the runner ends every live worker's group the same way, then exits 128 plus the signal's number.
    - Meanwhile it prints nothing more: no block for a suite that ends while it waits, and no package or totals line.
    - A second of the three while it is ending sends `SIGKILL` at once, before anything else runs, to every group the first began to end that still lives, its worker exited or not, then exits 128 plus that second signal's number.
      - So `workkit prove`'s ladder on the runner (`endRun`) leaves no worker behind: its `SIGTERM` has the runner KILL every worker before its own `SIGKILL` comes.
    - A runner ended by `SIGKILL` cannot; a worker then ends its own tree only once its event loop notices the parent gone.
- Each suite file has a memory limit, with all that runs in its process group: `WORKKIT_SUITE_MEMORY=<MB>` in the run's environment, else 8192 MB, or half of the computer's memory where that is less.
  - The value is read by the timeout's rule, so a bad one ends the run before any suite: `WORKKIT_SUITE_MEMORY must be a positive whole number of megabytes, got <value>`.
  - Past it the worker's process group is ended by the timeout's ladder, and the file is one failure, `run <suite>`: `took more than <n> MB of memory (<m> MB seen); last output: ...`. The run goes on to the next file and exits 1.
    - Its block then holds the last 1 MB of its output alone, since the output may be what filled the memory.
  - Every 2 seconds, while a suite runs, the runner takes one look at all of its suites together (`suite-memory.js`): the resident memory of each worker's process group, plus the output the runner holds for it. A suite whose output alone passes the limit is ended at once, which takes a limit under the 256 MB the runner holds of it: at the default an endless printer runs to its timeout.
    - On Linux the look reads `/proc`, so an image with no `ps` has the limit too; elsewhere off Windows it is one `ps`.
    - On a Mac the resident memory leaves out what macOS compressed. So once a group was past 512 MB, and its resident memory alone is under the limit, `/usr/bin/footprint` is asked for each of its processes that was past 128 MB.
      - One it refuses, and every smaller process, counts by its resident memory. It is asked beside the looks, so a `footprint` that hangs keeps none away.
    - A look costs about 0.03 s of processor time, a second for each minute a run takes, and as much again for each process `footprint` is asked for.
    - On Windows, which has no groups, a look reads the worker and every process under it by parent from the Windows process table, every 10 seconds. One created before the parent its row names is a stranger, since Windows gives an ended process's id to a later one.
    - A look never holds the runner, nor its end: what it started ends with the run. One is passed over while the last still runs, and one that cannot start, fails or takes more than 30 seconds counts for nothing.
    - Where every look of a run failed, one line after its totals says so: `memory limit: no look at the suites' memory could be made, so nothing held them to <n> MB`.
  - A child the suite starts detached leads its own group, so it is not counted: a tool held as one case (`toolCase`) is one, and so is a program the run's suites share (above).
- A run with no suite path, bare or under its flags alone (`--filter`, `--pool`), from a folder whose `package.json` lists `workspaces` also runs each workspace package's own `npm test`, after its own suites and serial tail.
  - The packages are read by the publish plan's rule (`workflow/lib/expand-workspaces.js`): a literal folder, or `dir/*`. Any other pattern stops the run with the plan's own line before any suite.
  - A package with no `test` script is not started. A narrowed run starts none, and a run started in a package's folder is that package's own.
  - They run in a pool, at most as many at once as the run's width (`--pool=<n>`, else the default width) and fewer beside other runs (the share, above), in sorted folder order. A failed package stops none after it.
    - A package's output is held: its stdout and stderr are pipes, read in arrival order into one text, as a suite worker's are.
    - Its block, the heading `▶ <package name>: npm test` then that text, prints whole on the root's stdout, its stderr lines included, once it and every package before it in folder order have ended.
    - The root paints a held block as it prints it, by the rule a suite block follows (below). The package's own runner writes plain lines to the pipe; a line that already carries color is left as it is, and another tool in the package's script keeps or drops its color by its own rule for a pipe.
    - Once a package's `npm` exits, the root waits one grace (`PIPE_GRACE_MS`, one second) for its pipes to close, then closes them and reports it, so a child its script left running never holds the run.
    - Width 1 runs the packages one at a time, their output still held.
    - Each package's own suites run at most at the width its own `test` script sets; the root hands it none.
    - Each starts through the kit's program starter (`workflow/lib/run.js`) on every platform: on Windows it finds npm and quotes each argument by its one rule.
    - A package's script may run steps of its own before the runner (`npm run prepare && workkit test`).
  - Each is handed a summary file of its own (`WORKKIT_TEST_SUMMARY`), and the kit's runner writes its counts there.
    - A package whose run writes no line did not run the kit's runner, so it fails by name, whatever its exit: `✗ <name>: its test script did not run workkit's runner`, with ` (exit <code>)` after it when it exited other than 0.
  - Under a filter each runs `npm test -- --filter=<text>`, the text one argument, whole.
    - On Windows it arrives whole through Git Bash, which the starter uses when Git for Windows is there. Without it the starter runs `npm.cmd`, whose `%*` reads the line again, so the starter escapes each argument twice and the text arrives whole there too.
    - npm appends it to the package's script, so a script that ends in the runner takes it (`node pre.js && workkit test`). A script that ends in another command does not, and its cases all run.
    - Each is handed a no-match file of its own too (`WORKKIT_TEST_NO_MATCH`). A package whose run ends with no matching case prints its own `No case matches <text>` under its heading and writes one line there.
    - Such a package is the row `⊘ <name>: no case matches`, with no count and no failure, whatever its exit. One that exits 1 without the line fails as on a bare run.
    - A package whose runs counted a pass or a failure is never that row, the line written or not: its counts and its exit code decide.
      - So a script chaining a passing run and one matching nothing (`workkit test a && workkit test b`) exits 1, the row `✗ <name> (exit 1)`.
  - The run ends with one row per package before the totals, in folder order as the blocks are: `✓ <name>`, `⊘ <name>: no case matches`, or `✗ <name> (exit <code>)`.
    - The totals add each package's counts, an exit other than 0 with no failed case counting one, and name the packages: `(12.3s, 4 suites, 3 packages)`.
    - The exit is 1 when any suite or any package failed.
  - A signal that ends the run while packages run ends every running package's process group, starts no more packages, prints no block, no row and no totals line, and exits 128 plus the signal's number.
  - Its limit: a package's run has no timeout of its own; its suites keep theirs.
- `WORKKIT_TEST_SUMMARY=<file>` in the environment, set by `workkit proof red` for its command and by a root run for each workspace package it starts, has the run add one line to that file on every exit it makes itself; a forced end (`SIGKILL`, any signal on Windows) writes none.
  - The line is `{"passed":<n>,"failed":<n>}`, the counts the totals line prints, the packages' included; a run that stops before any suite ran writes both as 0.
    - A package whose run stops before its runner (a step of its script fails, or its script runs another runner) counts as one failed test in its root's line.
  - The runner takes the variable out of its environment at its start, so a run a suite starts writes no line. Unset, no file is written.
  - How the proof reads it: `agents.md` § Crew sizing.
- `WORKKIT_TEST_NO_MATCH=<file>` in the environment, set by a root run for each workspace package it starts under a filter, has a run that ends with no matching case add one line to that file: the filter text, as a JSON string.
  - The runner takes it out of its environment at its start, as it does the summary file's, so a run a suite starts writes none.
- `WORKKIT_TEST_DONE=<file>` in the environment, set by the kit's script shell for a session's bare root run, names the file of what ended green and red on exactly this code since the last full green run (`docs/project-state.md` § The proof).
  - Every run that goes to the cloud is handed one too, in the owner's own terminal and narrowed to some files alike (§ A run in the cloud).
  - So is each machine of GitHub's check, one that runs every test included, since the file tells how long each took (§ A long run on GitHub).
  - The run leaves out each suite and each workspace package that an earlier root run left there as green. It says so before anything else: `<n> suites and <m> packages were green on exactly this code in the run before, so they are left out`.
  - It adds each suite and package as it ends, green or red, so a run that is killed leaves what had ended. A package is noted whole, and a red one runs whole again, but in a shared file (below), where its own runner notes its suites too.
    - One that passed with a case skipped is not noted as green. It runs again, so each run names the skip.
    - One that did not end red is noted with the time it takes whole, which the run that goes on then keeps.
  - Each file begun has an id of its own, which the runner reads at its start and writes every line under. So a runner that outlives its run adds nothing to a file a newer run began, on other code, under the same name.
  - One that was red in the file and is green now is named in a line after the totals: `red before, green now with no change: <suite or package>`.
  - Only what an earlier root run ended counts, and never what this one did: a script may call the runner again after it switched something no variable tells of (`workkit test && ./switch.sh && workkit test`).
    - An end counts for a call of its kind: the same start folder, filter, environment (as the seal reads it) and Node version, the first two alone in a shared file (below). So `A=1 workkit test && A=2 workkit test` are two kinds, each with its own ends.
    - Two calls of one kind cannot be told apart, and one of them may not start in some run. So once any root run in the file, this one too, started two of a kind, a call of that kind leaves nothing out.
    - A call adds a line for its start before it reads the file. So of two calls at one moment, at least one sees both.
    - A second call that starts after the first left suites out runs everything, and the script shell sees the two in the file at the end (`calledAlike`). A green end then counts as failed, with no record and one line saying so, and the next root run runs everything.
  - Only the script shell knows the code, so the runner takes the file at its word; one that is absent, or has no head, leaves nothing out and gets no line.
  - The format is `done-suites.js`'s own: `begin` starts a file on one code and `markRun` marks each root run after the first, `readHead` reads the code and the runs' time, and `addMs` adds a run's own.
    - A run that was killed left no time of its own, so it counts from its mark to the last line it wrote.
  - A file whose head names the repo's `root` is a shared one, for a run that several computers test together. Each computer writes its own under one `id`, and `addRun` takes another's in as an earlier root run that took no time.
    - It answers how long the tests took there, from the runner's first start to the last end. A file with no times, an older runner's, leaves the kept ones as they are.
    - A call is known there by its start folder from that root and its filter, since the environment and the Node version are each computer's own.
    - The full names of the cases a suite skipped are noted there. The next run starts that suite for those cases alone, after the line `<n> suites run only the cases that were skipped there`.
      - Where one of them is red, or a name is none of the suite's here, the whole file runs at once, after one line. That second end is the one that counts.
    - How many cases of a suite ran is noted there too. Where that and the cases run here now are not as many as its last whole green run here had, the whole file runs: `<suite>: 12 cases ran there and 15 are known here, so the whole file runs`.
    - A part's file also names the `part` in its head, `{ index, of, times }`, and its run takes that part of the suites and packages. Its first line says so: `part 2 of 4: 110 of 441 suites and 2 of 8 packages`.
      - The longest goes first, each to the part that holds the least so far, and one with no time counts as the mean of the others. So every computer cuts alike, by the names and the times alone.
  - The runner takes the variable out of its environment at its start, so no suite reads it, and hands a shared file alone on to the packages it starts. A package's run notes its own suites there and takes no part, since the package belongs to one part whole.
    - A script that has npm start the packages (`npm test --workspaces`) hands it on itself, and the script shell leaves it to them. There each package's suites are cut into the parts.
- `WORKKIT_TEST_SKIPS=<file>` in the environment, set by the kit's script shell for a session's run that is not the bare root's, has a run that reaches its totals add one line to that file: how many cases it skipped, a workspace package that skipped any counting one.
  - A green run that told no count, another runner's or an older one of the kit's, answers no later run, and neither does one that skipped a case (`project-state.md` § The proof).
  - The runner takes it out of its environment at its start, as it does the summary file's.
- `WORKKIT_ROOT_PACKAGE=1`, set by a root run on each workspace package's `npm test` it starts (`ROOT_PACKAGE` in `workflow/lib/expand-workspaces.js`), has the kit's script shell save no run of the package's own, since the root's saved run holds its block (`docs/project-state.md` § The model, its logs bullet).
  - The script shell takes it out of its environment at its start, so no run the package starts reads it.
- `WORKKIT_TEST_AGAIN=1`, set by whoever starts a run in a Claude session, has it run everything, whatever ran green before on the same code (`project-state.md` § The proof). The kit's script shell reads it and takes it out, so no run a suite starts reads it.
- `WORKKIT_ROOT_RUN=<root>`, set by the kit's script shell for a root run of the repo at `<root>`, tells it that a package's `npm test` inside that run is the root run's own, so the package always runs. A repo whose root script starts its packages itself is covered by it too.
- `WORKKIT_TEST_COVERED=1`, set by a root run on each workspace package's `npm test` it starts (`COVERED_VAR` in `share.js`), tells the package's run that its first worker is counted in the root's part (the share, above), and that the root alone takes a part of a run several computers share (`WORKKIT_TEST_DONE`, above).
  - The runner takes it out of its environment at its start, so no run a suite starts reads it.
- `WORKKIT_TEST_FOLDER=<folder>`, set by the runner for its workers, their suites and a root run's packages (`RUN_FOLDER_VAR` in `run-folder.js`), names the run's folder (what a run's suites share, above).
  - The runner and the door take it out of their environment as they load, so no run and no program a suite starts reads it. A runner uses it only beside `WORKKIT_TEST_COVERED`, as a root run's package.
- Every suite runs on Node's own runner, its `run()` in the suite's worker. No file's text is read to pick a shape; the runner reads a file's text for its `suiteTimeout` call alone.
  - Its pass, fail, skip and todo events are counted into the totals and the lists.
    - Node's own pass for the file is not a case, so a file that registered none is `empty <suite>`.
  - A test holding a failing subtest counts one failure, the subtest's; a passing one counts beside its subtests, as Node counts it.
  - Its block:
    - A heading `[outer › inner]` prints before a case whose `describe` path differs from the case before it.
    - A case with no `describe` after a headed one is set apart by a blank line.
    - A test that holds subtests heads them the same way.
    - Each case prints one mark line: `✓ name`, `✗ name`, or `⊘ name: reason` for a skip or a todo.
    - Under a failed case, at the case indent: each distinct message down its error's `cause` chain, one per line in order, then the first stack frame that names the suite file, searched along that chain.
    - A failed hook prints Node's line, then the thrown error's message.
    - A skipped `describe` prints one `⊘` line with its reason, for all its cases.
  - In the failure list and the skip list after the totals, a case is named `<suite> › <describe path> › <case>`.
    - A case under no `describe` is `<suite> › <case>`.
    - A failure's messages down its `cause` chain are joined by `: ` there: `<suite> › <case>: waitFor() timed out: <assertion message>`.
  - What the suite itself prints arrives in its own order, at the case indent.
    - Node's runner hands it over before the case's result, so it can land above that case's heading.
- The runner and its workers write no color code of their own, and no line carries a time stamp.
  - They remove the codes Node adds to a failure under `FORCE_COLOR` (an uncaught error's report, a case's or hook's message and its stack frame) with `util.stripVTControlCharacters`. A suite's own printed output is left as it is.
  - The parent paints what it prints through `paint(text, stream)` (`test/lib/paint.js`), by Node's own rule for its stdout (`util.styleText`): color at a terminal or under `FORCE_COLOR`, none on a pipe, in a file or under `NO_COLOR`.
    - `NO_COLOR` set to any text wins, `FORCE_COLOR` or not: the painter reads it first, where Node's own rule would let `FORCE_COLOR` win.
  - A line is painted by how it starts after its indent: a `✓` mark green, a `✗` line red, a `⊘` line and `slowest:` gray, a `▶` line, a `[outer › inner]` heading, the totals line and `Failures:` bold. Any other line is left byte for byte.
  - `node test/lib/paint.js` is the same painter as a filter: standard input to standard output, each whole line painted once its line end arrives, what follows the last line end written when the input ends.
  - So a run's log file is plain, and the kit's terminal view of a long run paints it as it shows it (`workflow/README.md` § `lib/attach.js`).
  - With `FORCE_COLOR` in the run's environment the parent paints into its log file too. Every program a suite starts inherits it as well, and Node then colors what they print (`console.log` of a number), so set it for a run only when no suite reads such output.
- A run a case starts (`workkit test` in a scratch folder) is a run of its own.
  - Node's runner runs nothing under `NODE_TEST_CONTEXT`, the variable its own test files inherit, so the runner drops it from its environment as it starts.
  - A case that starts a suite file with `node <file>` passes an env without that variable.
  - Under Node's runner (`NODE_TEST_CONTEXT` set), a child the suite starts that would get the suite's stdout gets its stderr, through the door and the runner's preload of `stdout-guard.js`, so none of its output lands among the frames Node reads results from.
    - It covers `spawn`, `spawnSync`, `fork`, `execSync` and `execFileSync`; a child given a pipe, a file or another stream keeps it, the suite's own prints stay on its stdout, and a plain `node <file>` is untouched.
- A git a suite starts runs under `maintenance.auto=false`, so a commit, a merge or a fetch starts no `git maintenance` beside it. A test's repo is gone seconds later, so that work would be for nothing.
  - `quiet-git.js` says it in the three variables git reads (`GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_<n>`, `GIT_CONFIG_VALUE_<n>`) of the suite's own process. The door loads it, and so does the runner's preload, so a suite under `node <file>` has it too.
  - It goes once, behind the settings a caller gave the same way. A caller's own `maintenance.auto` among them stands.
  - The runner's own process has none, so a workspace package's `npm test` gets only what the caller set.
  - A world built from nothing spreads `QUIET_GIT`, the same three variables, as `homeEnv` in `test/lib/platform.js` does.
- The repo's `test/lib/harness.js` is the one re-export: `module.exports = require('workkit-core/test')`.
  - So every suite's `require('../lib/harness')` stands as it is and reaches the whole library.
  - `test/lib/` otherwise holds the repo's own seams.
  - A `*.test.js` file there is a suite like any other, so the runner runs it.
    - `safety:test-bar` still names it at the write as a test of a test helper (its `helper-test` line, `docs/hooks.md` § `safety:test-bar`).
    - The first rule is about finding, the second about worth.
- The library holds no check and no wait: a suite checks with Node's `node:assert/strict` and waits with `t.waitFor` (§ Node's own tools first).
- CI fetches the runner like any dependency.
  - The install brings the package, so no step clones the kit for it.
  - The test step of the kit's CI (`ci.yml`'s `suite` job, which the kit's own repo runs too) sets no `FORCE_COLOR`, so a CI log is plain and a suite's own programs print as they do on a pipe.
  - The heal's rewrite of `workkit-checks.yml` to the kit's caller drops a `FORCE_COLOR` an older copy carries.
- The standards heal names a participating repo whose test script does not run this runner.
  - It is one line: `npm i -D workkit-core` and `"test": "workkit test"`.
  - It is skipped when any of the repo's dependency fields names `workkit-core`, whatever its test script.
    - A script of the repo's own may wrap `workkit test` (`workflow/README.md`, the `standards/` row).

### A tool's run as one case

- A repo whose tests need another program's own runner (an editor's test host, say) holds that run as one case of a Node suite.
- `toolCase(name, command, args, options)`, from the door, registers that case, named `name`.
  - It starts `command` with `args` through `start`, detached, so ending it ends the tool's whole process tree.
    - Once the tool ends, passed or failed, what is left of its process group (a helper it started) is ended before the case reports.
    - On Windows that end reaches no grandchild once the tool itself has exited: `start()`'s `end()` limit (§ The kit's runner).
  - It passes when the tool exits 0.
  - It fails on any other end, with one line saying how the tool ended (`<command> exited with code 3`, `killed by <signal>`, or `timed out after <n>ms`), then the tool's whole output.
  - A tool that does not start fails it: `<command> did not start: <why>`. Only `modCase` skips on a missing program.
  - Its timeout is the file's `suiteTimeout`, else `WORKKIT_SUITE_TIMEOUT`, else `SUITE_TIMEOUT`, since one case holds the whole tool run.
    - The tool is ended 20000 ms before it, or at half of it when that is less, so the case reports before the runner ends the suite.
    - A `WORKKIT_SUITE_TIMEOUT` off the rule throws its line at the call, failing the suite, as `modCase` does.
  - `options.cwd` and `options.env` go to `start`; `options.skip`, a reason or `false`, goes to the case, so a skipped case never starts the tool.
    - Any other key throws at the call, `toolCase() takes cwd, env and skip, not <name>`, as `run` and `start` refuse theirs.
    - `noDisplay(seams)`, from the door, is that skip for a tool that opens a window: `false` on any platform but Linux, and on Linux while `DISPLAY` or `WAYLAND_DISPLAY` holds a value; else the reason, `no display to open a window in: DISPLAY and WAYLAND_DISPLAY are unset`. Its seams are the platform and the env.
      - A suite writes `toolCase('the editor host', process.execPath, [file], { skip: noDisplay() })`.
  - It is a case like any other: `--filter` and suite paths treat it as they treat every case.

```js
const path = require('node:path');
const { toolCase } = require('workkit-core/test');

toolCase('the editor host', process.execPath, [path.join(__dirname, 'run-host.js')]);
```

### A plugin's own tests

- A Claude Code plugin's tests run through `claude plugin test <folder>`, and a Node suite holds them as one case.
- It stands on the same host case as `toolCase`: the timeout, the gap and the end's first line are one code; its case name, its skip and its `(fail)` line are its own, and its tool is not detached.
- `modCase(folder)`, from the door, registers that case: `claude plugin test (<the folder's own name>)`.
  - It starts `claude plugin test <folder>` in the folder through the kit's program starter, so on Windows a `claude.cmd` starts too.
  - It passes when the tool exits 0.
  - It fails on any other end. Its message holds how the tool ended (`exited with code 3`), each test the tool named in a `(fail) <name>` line, and the tool's output.
  - With no `claude` on the PATH it is skipped: `no claude binary on PATH`. A `claude` that is found and does not start fails it, with the reason.
    - Found is any file or link on the PATH named `claude`, or on Windows also `claude` with a `PATHEXT` ending, runnable or not, a link to nothing included, so a missing `#!` program or a broken link fails it rather than skipping.
  - Its timeout is the file's `suiteTimeout`, else `WORKKIT_SUITE_TIMEOUT`, else `SUITE_TIMEOUT`, since one case holds the whole tool run.
    - The tool is ended 20000 ms before it, or at half of it when that is less, so a tool that never ends fails the case with `timed out after <n>ms` and its output.
  - A folder that does not exist throws `modCase: no folder <folder>` at the call, failing the suite.
  - It is a case like any other: `--filter` and suite paths treat it as they treat every case.
- A repo calls it from a host suite of its own; the kit's is `test/mods.test.js`, over the kit's root and its `test/mods/` suites:

```js
const path = require('node:path');
const { modCase } = require('workkit-core/test');

modCase(path.join(__dirname, '..'));
```

- The kit's `test/mods/` suites take `test`, `expect`, `describe` and `mock` from `test/lib/mod-testing.ts`, the one file importing `claude-code/testing`, whose `test(name, [options], body)` runs each case under `TEST_WAIT` (`test/lib/mod-fixtures.mjs`), never the testing kit's own 5 seconds.
  - `test/scripts/mod-testing.test.js` fails any other file that imports `claude-code/testing`, naming each, and a `TEST_WAIT` off `SPAWN_TIMEOUT`.

### Cases that run inside an app

- Some cases cannot run in the suite's process: they run inside another program, a browser page, an extension's service worker, an Electron process.
  - The host suite starts that program, and each case's result comes back to Node's runner as one case of the suite.
- Each in-app case reports its result as one event line: `EVENT_PREFIX` (`__WORKKIT_TEST__`), then one JSON object, on one line.
  - `id`, unique in its session; `name`; `status`, `passed`, `failed` or `skipped`; `durationMs`, a number.
  - With `skipped`, `reason`; with `failed`, `error`, `{ message, stack }`, the stack optional.
  - With `passed`, `value`, any JSON value, for a case whose host checks what the app saw (below).
- `eventLine(event)` gives the line, with no line break in it whatever the error text holds.
  - It reads nothing outside its own body, so a host sends its text (`eventLine.toString()`) into any realm and calls it there.
  - That is the whole app side the kit ships: no case engine and no check for the app, and no launch code for a browser or Electron, which stays in the framework that needs it.
- A check never runs in the app: the app sends the value back on its `passed` line, and the case checks it in Node with Node's `assert` (§ Node's own tools first).
  - The value crosses as JSON: `undefined`, a function, a `Map` or a typed array arrives dropped or changed, so the app turns such a value into plain data first.
  - A case that checked at several points in the app sends each value, as one object, and its check reads each.
- `parseEventLine(line)` gives the event, or `null` for a line without the prefix (the program's ordinary output).
  - A line with the prefix that is no valid event (broken JSON, no `id`, a `status` outside the three, a `failed` with no error message) throws `not a valid event line: <line>`.
- `appCases(cases, drive, options)` is the host session, called at the top of a suite or inside a `describe`.
  - `cases` is a list of `{ id, name, check? }`; each becomes one case named `name`, in the list's order.
    - `check(value)`, a function, runs in Node on the `value` the case's `passed` line carries, and the case awaits it: a throw or a rejection fails the case with that error, so Node's `AssertionError` and its diff are the failure.
    - A case with a `check` whose `passed` line has no `value` fails, `no value reported for <id>`; a `passed` line with a `value` for a case with no `check` fails too, `<id> reported a value, and its case has no check`.
    - A `failed` or `skipped` line settles the case as below, and its `check` never runs.
  - `drive(onLine)` is the host's own async function, called once, when the first of its cases a run selects starts.
    - A run whose `--filter` leaves out every one of them never calls it.
    - It starts the program, calls `onLine(line)` for each line the program prints, and resolves when the program is done.
    - A host reads a child's lines with Node's own `readline`.
    - `drive` bounds its own program: the session ends nothing a `drive` started, so a `drive` that never settles holds the run until the suite's timeout.
    - A program `drive` starts through `start` ends at `start`'s `timeout`, so that timeout bounds the whole session; its default, `SPAWN_TIMEOUT`, is shorter than a case's `CASE_TIMEOUT`.
  - A `passed` event passes its case, a `failed` one fails it with the event's message and stack, a `skipped` one skips it with the reason.
  - A case settles when its event arrives, so a long session reports as it goes.
  - A case with no event fails when `drive` settles: `no event reported for <id>` when it resolved, the error it rejected with when it rejected.
  - The session adds one last case, `app session`, which fails naming each fault: `event for an unknown id <id>`, `<id> reported twice`, `not a valid event line: <line>`, and the message of the error a rejected `drive` gave.
    - So a rejection after every case reported shows in `app session`.
    - Its faults, a late rejection among them, show only when `app session` runs: a `--filter` that leaves it out shows none.
  - `options.timeout` is each case's `timeout` in milliseconds, under the door's wrap and its limits (§ The kit's runner); any other key throws at the call, `appCases() takes timeout, not <name>`.
  - A case list with an id twice throws where `appCases` is called, and so does an entry with no string `id` and `name`, or a `check` that is no function: `appCases() takes a list of { id, name, check? }: id and name each a string, check a function`.

```js
const assert = require('node:assert/strict');
const readline = require('node:readline');
const { describe, appCases, start } = require('workkit-core/test');

describe('the popup', () => {
  const cases = [
    { id: 'opens', name: 'opens' },
    { id: 'saves', name: 'saves a note', check: (value) => assert.deepStrictEqual(value, { notes: 1 }, 'the saved notes') },
  ];
  appCases(cases, async (onLine) => {
    const app = start(process.execPath, ['app/run-cases.js']);
    readline.createInterface({ input: app.child.stdout }).on('line', onLine);
    const { status } = await app.done;
    if (status !== 0) throw new Error(`app/run-cases.js exited with ${status}`);
  });
});
```

### The budget

- `tests.budget` is the whole minutes a repo allows its root run.
  - It is set in the repo's `.workkit/settings.json`.
  - Or in `~/.workkit/settings.json` under the same key, for every repo that sets none.
- The suite record carries the recorded run's wall time (`workflow/README.md`, the `lib/records.js` entry).
- When a commit's recorded run took longer than the budget, the commit gate prints a line beside its proved line.
  - The line: `test-budget: the root run took Nm, the budget is Mm`.
  - The commit still passes.
- With no budget there is no line.
- The gate's side: `docs/hooks.md` § `safety:commit-gate`.

### The checks

- The supervisor of an `npm test` (the root's or a narrowed one), of `workkit prove` and of a `workkit supervise` run reads its run at every check and judges it by evidence. The CI watch is not read: it waits on GitHub and ends by itself.
  - A narrowed run answered from the record in a Claude session, since it is green on exactly this code already, starts no run and no supervisor (`project-state.md` § The proof).
- `tests.check` is the minutes between checks, default 5, set where `tests.budget` is.
  - A value that is not a finite number above 0 stops the run before it starts: `detach: tests.check must be a number of minutes above 0 (got <value>)`, exit 2.
- Each check reads two things:
  - output: whether the run's log was written since the last check;
  - work: whether the run's processes used the processor since the last check.
- Within a check the processes are read every 5 seconds at most, and at least 4 times, so a child that lives a moment is still seen.
  - A process new since the read before counts as work, whatever its time.
  - Otherwise the processor time gained across the check's reads counts once it reaches 1 percent of one processor over the check's length.
  - On Linux a process's time includes the children it has waited for, so a short-lived child's time reaches its parent.
- The run's processes are the command and every process under it by parent, a child in its own session included.
  - The supervisor is never among them, nor the manager that keeps the computer awake for it.
- A read of the processes that fails puts one line in the log, `detach: could not read the run's processes (<message>), so the checks are off`, and the run goes on to its own end.
- The verdicts:
  - output or work: alive, and nothing happens;
  - neither, two checks in a row: frozen. The log gets the evidence, then the run is ended and exits 124.
  - no output for six checks in a row, with work among them: a look. The run goes on, and the call attached to it prints the evidence and exits 125.
    - A green end of that run still writes its record.
- The evidence is one line per process seen in the check, `detach:   <pid> <seconds>s <command>`, the seconds those it used in the check.
- A frozen log ends `detach: no output and no processor use for <N> minutes, so the run was ended (exit 124)`, under the body's own `<prefix>: exit 143`.
- After a look, the next one is asked after six more checks with no output.
- An `end` file in the run's lock folder is read within a second and ends the run: its log ends `detach: the run was ended on request (exit 143)`, and the run exits 143.
  - Ctrl-C on the call that started the run writes that file, so the whole run ends and the call exits 130 (`workflow/README.md` § `lib/runs.js`).
  - The supervisor answers by an `ending` file in the lock folder while it ends the run. The call that asked (Ctrl-C, `workkit watch --end`) waits 30000 ms (`WORKKIT_RUN_END_TIMEOUT`) for that answer, then for as long as the supervisor lives, so a slow end is never reported as a failed one. A failed end removes `ending` with `end`.
- Ending a run: each of its processes gets a terminate signal, and what still lives 10 seconds later a forced end.
  - A signal the system refuses is passed over, so every other process still gets its own.
  - An ended run exits with its own code once its whole tree is gone, never the code the command's exit would give.
  - What a root run had ended green by then is kept in a Claude session: the next root run on the same code goes on from there (`project-state.md` § The proof).
- An end that fails, with the command still alive, records nothing: the log gets `detach: the run could not be ended (<message>), so it goes on`.
  - The `end` file is removed, and the run goes on to its own end. A later end request can try again.
  - The checks stay on, so a frozen run is tried again at its next frozen verdict.
  - With the command itself gone, the log gets the failure as `detach: <message>` (a refused signal: `detach: could not signal <pids> (<message>)`), then the closing line, and the code is recorded as always.
- A busy run is never ended, however long it takes.
- On a Mac and on Windows every supervised run, the CI watch's too, keeps the computer awake until it ends, so idle sleep does not pause it. `workkit awake` lists it (`workflow/README.md`, the `awake/` entry).
  - An ask that could not be made is one line in the log, `detach: the computer may sleep during the run (<why>)`, and the run goes on.
- On Windows no processor time is read, so there is no frozen and no look.
  - An end there has no terminate signal, only the forced end. It reads the Windows process table (PowerShell from `System32` under `SystemRoot`, never through PATH) and Git Bash's own (`ps -el`), and ends each process of the run once, forced, a suite an `npm test` started inside it included (`endTreeOf` in `workflow/lib/tree.js`).
    - A read that fails, or runs past its 60 seconds, fails the end as above. How it reads, what bounds it and its one known limit are in the mechanics below.
- The mechanics: `workflow/README.md` § `lib/detach.js`.

### A run in the cloud

- A long test run can go to cloud sessions of Claude Code, which leaves this computer free. It is a run of today with one step before it: send, wait, take in.

```text
npm test
  1. send      the folder as it stands here, cut into parts, one cloud session for each
  2. wait      each part's output prints here as it comes back
  3. take in   what was green there goes on this run's list of what is green
  4. run       the test script runs here as on any day, less what is on that list
  5. record    a green end here, on the same code, is a green run like any other
```

- Every repo that has joined workkit takes part, as it stands on this computer, with nothing to set or to list in it. Which files, packages and other folders its tests need is read from the repo itself at each run.
- There is one path and one list, the one a full run after a red one goes on from too (`WORKKIT_TEST_DONE`, § The kit's runner). Whatever is not green on it runs here, whatever the reason.
- This repo's full run is back after 3 min 48 s in four parts, and takes 9 min 31 s alone on a Mac with ten cores. One part of four test files is back after 58 seconds.
  - A repo of tools for a Mac, 229 test files, is back after 3 minutes in three parts, against 9 min 26 s.
- **To switch it on**, once on each computer, by hand and the same for everybody:
  1. Run `workkit setup --cloud-tests` at a terminal. It opens the page on claude.ai, says what to click there one step at a time, and keeps the address and the token you copy. Then it starts the task once, to see that it works.
  2. Answer yes to its last question. Long runs then go there by themselves while this computer is busy, one of over 20 minutes at any load: it writes `"tests": { "cloud": { "when": "busy" } }` in `~/.workkit/settings.json`.
- **Another cloud** is one more file, `workflow/cloud/providers/<name>.js`, and its name in `tests.cloud.provider`. Today there is `claude`, Claude's own.
  - A provider only starts machines, one for each part, and says how a person sets it up. What goes up, how it is cut, how it is tested and how the result comes back is the same for every cloud.
  - Its machine needs Linux, Node, git, and the right to push a branch to your home repo. It takes the sent branch and starts one program in it, `node kit/workflow/cloud/session.js <run> <index>/<of>`.
  - What the file holds, function by function: the `Provider` in `workflow/cloud/provider.js`. Its `setUp` is the walkthrough. With `isByHand` false it needs nobody, and runs with no terminal and no other change.
- **The settings** are all under `tests.cloud`. A repo's own `.workkit/settings.json` goes before your computer's file, so one repo can stay here with `never`.
  - A value that does not fit stops the run before it starts, in one line that names it.

| Setting | Default | What it sets |
|---|---|---|
| `provider` | `claude` | Which cloud: the name of a file in `workflow/cloud/providers/` |
| `when` | `never` | When a long run goes: `never`, `always`, or `busy`, only while this computer is busy. Under `busy` a run expected to take over 20 minutes goes at any load, since it keeps a quiet computer busy by itself |
| `minutes` | 5 | How long a run must be expected to take here to be a long one |
| `load` | 2 | The load average of the last minute, per core, from which this computer is busy. Windows has none: there it is busy when 75% of the processor is in use over 3 seconds |
| `parts` | 8 | The most parts one run is cut into, 30 at most |
| `maxPerHour` | 30 | The most sessions this computer starts in an hour; a start that was refused does not count. Claude's task takes no more than 30 |

- **Two flags** decide for one run, whatever the settings say: `workkit test --cloud` sends it, a short one too, and `workkit test --local` keeps it here. After `npm test --` they do the same.
- **How long a run is expected to take** is its files' last times shared by its workers, or its slowest file's where that is more. A whole run takes at least as long as the last green one did.
  - A run in the cloud keeps both as one here does, each time as it was measured there. So a suite that always goes and gets shorter stays here again once it is short enough.
  - A whole run's own time is then what ran here and all the parts' tests, without their wait, their start and their install.
  - A run with no time for most of its files, and none of a whole run, stays here and leaves the times the next one goes by.
  - It is cut into one part for each 4 minutes expected here, never more than it has files. A part has 8 minutes and three times the time expected of the longest one to come back, an hour at most. It has the whole hour while a workspace package it may hold has no time yet.
- **What it says**, each line led by `cloud: `: every session's address, so you can look, how many parts are back each minute, and at the end what was green, red and skipped there.
- **What still runs here**:
  - of a file with skipped cases, those cases alone, since a case skipped there may need this computer;
  - a file that was red there, whole, since this computer has the last word. Green here, it is named after the totals;
  - a file with another number of cases there than its last whole green run here had, whole, after one line. A case only this computer registers leaves no other trace there;
  - the files of a part that was refused, failed or came back too late, and of every part still out once the home repo has not answered for 3 minutes, after one line that says why;
  - what the test script does beside the runner, such as a build.
- **Runs that stay here whole**:
  - with no line: a short one, one with no times (under `--filter` and on another test runner, such as `node --test` or mocha, there are none), any under `never`, with `CI` set, inside a root run or in a cloud session, and each in a repo that has not joined workkit. There the repo's own script gets the two flags as they were typed.
    - On another runner a typed `--cloud` gains nothing: the run is sent where `workkit-core` is installed, brings back no result, and runs here.
  - with the line `cloud: <why>, so this run stays here`: this computer is not busy, only what a red run left is still to do, the hour's sessions are used up, the branch could not be sent, or something a run needs is missing.
    - It needs the cloud set up, a private home repo, `gh`, an answer from nodejs.org, and a `workkit-core` that can run a part.
    - Code git cannot hand over stays here too: a repo inside the repo, a package linked from a folder that is in no git repo or that git ignores, and one linked in a `node_modules` that lies outside the repo.
  - `workkit prove`, `workkit proof red` and CI send none.
- **What goes up** is one commit on a branch of your private home repo: the repo as git sees it now, new and changed files in and ignored ones out, with the kit beside it. Your repo's index, stash, branches and hooks stay as they are.
  - The code is taken once, after GitHub and nodejs.org have answered, and the run is recorded for exactly that code. So a file saved while the run gets ready goes along, and one saved later leaves the run with no record, as on any run.
    - So does an edit of the package's own test script while the run gets ready, since npm has read the old one by then.
  - A repo one of its packages is linked from (`npm link`, `file:../other`) goes along the same way, and so do those that one links to. There each lies at the same place beside the others, is installed first, and every link leads where it leads here.
  - No file git ignores ever goes, so an ignored `.env` stays here. One your repo tracks goes, and so does a new file git does not ignore.
- **What it costs** on Claude's cloud is no money, as long as usage credits are off at claude.ai/settings/usage. With them on, a session past the plan's limits is paid for.
  - A session makes a few model calls, which count toward the plan's usage limits. Its machine is free.
  - The branch takes no GitHub Actions minutes, since no workflow lies at its root. Before each run the kit asks GitHub whether the home repo is private, and sends nothing to a public one.
- **What a session does**: it starts one program, waits for it and judges nothing. The task's saved prompt never changes, so an update of the kit asks nothing of you.
  - The program is the kit's own, sent along (`workflow/cloud/session.js`). It runs the steps of the kit's CI: the `beforeInstall` hooks, the install, the `afterInstall` hooks and `npm test`, but not Socket Firewall, whose server a session cannot reach.
    - A hook's command that fails there ends nothing, since it may fetch what only CI lacks. Where a test file is red, the first lines of that part's output say so, with the last words of the first one that failed.
  - They run as an ordinary user with a clean home, on the Node version CI picks, and each Java of the machine is in `JAVA_HOME_<version>_X64`, as on GitHub's runner. `CI` is not set, and `CLAUDE_CODE_REMOTE` is `true`, so `needs()` skips a case whose tool is missing.
  - Its result comes back on a branch of its own, and counts only where it tested exactly the code that was sent.
- **What cleans up**, with no command to type:

| What is left | Who takes it away, and when |
|---|---|
| The branches of a run, the sent one and each part's | The run, at its end, at a signal and after any fault |
| The same, of a run that was killed, or stopped by a Ctrl+C, which gives a slow home repo 10 seconds at most and none on Windows | The daily cleanup, once they are over 2 hours old. A home repo that does not answer it is one line of its log, and a computer that starts no sessions asks nothing |
| A result that is ready only after its run ended | Nobody needs to: a session pushes none once the sent branch is gone |
| The scratch repo a branch is made in, and the run's own list of what is green | The run, and after a kill the daily cleanup, a day on |
| The times of the last hour's starts, `~/.cache/workkit/cloud-starts.json` | Each write keeps the last hour alone |
| The sessions: their machines, and their lines in your list on claude.ai | Anthropic takes a machine once its session ends, your own `afterCloudTest` commands the lines |

- **`afterCloudTest`** is the hook event of a run that started a session (`project-state.md` § The model, its `hooks` bullet). Anthropic documents putting a session away by hand alone, so the kit hands you the ids, in `WORKKIT_CLOUD_SESSIONS` with a space between two.
  - The commands run once per run, after its branches are gone, at a signal too, and the ids of the sessions given up are among them. Each command has one minute, and one that fails is a line that changes nothing of the run.
    - After a Ctrl+C they have no more than what is left of its 10 seconds, so on a slow network the sessions can stay in your list.
- **Known limits**:
  - A case that passed on Linux counts for this computer too. So a fault only a Mac or Windows shows is missed in a case that also runs on Linux.
  - A case only this computer registers (`if (mac) test(...)`) is missed until its file ran whole and green here once, since only then its number of cases is known. It is missed too where just as many common cases came in since that run. A `skip` never is (§ The shape).
  - A variable set for one run (`MODE=strict npm test`) does not reach the sessions, so its test files are judged there without it. A case that skips by name without its variable still runs here, with it; for the rest, `--local`.
  - A test that reads any other folder outside the repo does not find it in a session. It is red or skipped there, so it runs here.
  - A session has none of the files git ignores, such as an `.env`, and it tests on the Node CI picks. A case that needs such a file says so by its `skip`, and then it runs here.
  - A full run that is killed while it waits starts over, since its list of what came back goes with it.
  - After a full run in the cloud a workspace package the runner left out has no line of its own in the package record. So a later narrowed proof of that package runs it again.
  - It frees this computer and does not always save time. A session needs about 2.5 minutes before its first test, so runs expected to take 2 or 3 minutes here took 3 to 10 there.
  - A narrowed run that is meant to be red runs twice, there and here. `--local` avoids it.
  - A script that starts the runner twice in one folder gains nothing, since the two starts cannot be told apart there: everything runs here again.
  - Anthropic calls the start of a task by a program experimental. When it changes, runs stay here, each with its line, until the kit follows.
- The mechanics: `workflow/README.md`, the `cloud/` entry.

### A long run on GitHub

- GitHub's check tests a repo on one machine for each system. A system whose tests took over 20 minutes in its last check gets several at once, each with its part of them.
  - Nothing is set for it and nobody picks what goes where: each check measures itself, and the next one is cut by that.
  - A machine is added for every 20 minutes the tests took, 8 at most for a system, and never more than there are names to cut by.
- The parts are cut as a run in the cloud is, by the same code (`WORKKIT_TEST_DONE`, § The kit's runner).
  - Every part goes by one copy of the times, so together they run each test file once. A part that cannot get that copy is red.
- Every machine runs its part to the end, so one check shows every red test. The one required check stays `checks / test`, for any number of machines.
- **The times** lie in GitHub's own cache of the repo, one entry for each system. A check whose tests took over 10 minutes, or came in parts, leaves them there, and a shorter one leaves nothing.
  - Without any, the tests run on one machine and are measured again. GitHub drops the ones no check has read for 7 days.
  - A red file keeps its older time. A run cut off at its limit of 55 minutes leaves how long it ran, so the next one is cut.
  - A check that was not green never makes the kept length shorter: a push that breaks everything ends in seconds, and the repaired one still needs its machines.
  - The machine itself has 75 minutes, so a slow install before the tests takes nothing from what keeps the times after them.
  - A pull request starts from the times of the branch it goes to, and the ones it leaves are read by itself alone.
- **Known limits**:
  - Only tests on workkit's own runner are ever split, since no other tells what ended and how long it took.
  - The parts' copy of the times is kept for 7 days. A single machine's part run again after that is red, so run the whole check again.
  - One test file, or one workspace package the root's runner starts, goes to one machine whole, however long it takes.
  - Each machine installs the repo again, and does again what the test script does beside the runner.
  - `workkit-core` 0.128.0 tells what ended and cannot run a part. A repo still on it runs all its tests on each machine, so update it.
- The mechanics: `workflow/README.md`, the `ci.yml` bullet of `templates/github-workflows/`.
