# Agents: the workkit crew

- Workkit is an agent orchestration and issue pipeline workflow system.
  - The main chat is the manager and decides, subagents do the work, and issues hold the state from idea to shipped.
- Agent definitions shipped by the workkit plugin.
- They surface in a session namespaced as `workkit:<name>`.
- **An agent exists here only if a flow dispatches it**.
  - Unrouted agents are dead weight.
  - Every definition names its dispatcher below.

## Roster

| Agent | File | Dispatched by |
|---|---|---|
| `workkit:reviewer` | `reviewer.md` | the `workkit:review` flow (compliance lens) |
| `workkit:scout` | `scout.md` | the manager profile (recon) + `workkit:review` lenses + the `workkit:status` handoff (the status brief) |
| `workkit:worker` | `worker.md` | the manager profile (implementation, a test run) + the `workkit:feature` spec pass |
| `workkit:verifier` | `verifier.md` | `workkit:review` scorer/light tier + the manager profile |
| `workkit:advisor` | `advisor.md` | the manager profile, in sessions below the frontier tier |

## Classes (the manager system)

- `scout` / `worker` / `verifier` / `advisor` are the CAPABILITY CLASSES of the manager system.
- Their concrete model is supplied per spawn by the `manager/resolver` hook, from three inputs:
  - `../hooks/manager/resources/ladder.json` (the rungs and the classes);
  - the `manager.tiers` setting (its defaults in `../defaults/settings.json`);
  - the LIVE session model.
- A mid-session `/model` switch takes effect on the next spawn.
- The `model:` frontmatter in these four files is only the static fallback for when the hook is disabled.
  - Never treat it as the routing truth.
  - Never pass a `model` param when dispatching them.
- Effort is the other way round: the ladder sets models only.
  - Each class's effort lives in its own file's `effort:` frontmatter line, the one place Claude Code reads it.
  - The Agent tool takes no effort per spawn.
  - An agent file with no `effort:` line follows the session's.

```mermaid
%%{init: {"flowchart": {"curve": "linear"}}}%%
flowchart TB
    Human([human])
    Manager["MANAGER<br>the main chat<br>judgment, dispatch, final verdicts"]
    Advisor["advisor<br>plans, never implements"]

    Human <--> Manager
    Manager <-->|plans, hard calls| Advisor

    subgraph Crew["the class agents"]
        Scout["scout<br>read-only recon"]
        Worker["worker<br>builds a brief"]
        Verifier["verifier<br>blind review"]
    end

    Manager -->|recon| Scout
    Manager -->|brief| Worker
    Manager -->|diff + brief| Verifier
    Scout -.-> Manager
    Worker -.->|reports back| Manager
    Verifier -.-> Manager
```

- The manager is whichever model the chat runs on, so the topology follows the session's model.
  - A frontier session never spawns the advisor.
  - A workhorse session consults it for plans and hard calls.
- Test scope is doctrine for every class, the manager included: each runs only the narrowest test that proves the change (`project-state.md` § The proof).
- The full suite runs once per tree, as `npm test` at the repo root before the commit, recorded by npm's script shell (`workflow/script-shell.js`) and held by the full-suite hold (`project-state.md` § The proof).
- At the flip to `status:qa`, `safety:proof-guard` runs nothing and blocks until each touched test file has run in a green `npm test` recorded on its package's own id of the tree (`project-state.md` § The proof).
- Drift is verifier doctrine: every blind verification also asks the three DRIFT questions past its brief.
  - Parity siblings on the other surfaces.
  - Duplicates of anything hand-typed the diff adds (found by grep).
  - The docs the change made stale.
- The DRIFT questions live in `../agents/verifier.md` § Behavior.
  - That section quotes the Parity mandate `../skills/review/SKILL.md` § 2 owns.
  - They are asked per group, each group's verifier over its group's diff.
  - The batch's one review panel carries the check across groups through its Parity lens (§ Batches).
- The worker carries the other half of the same ruling (`../agents/worker.md`, fix the class).
- The wider counterpart is per SHIP, not per batch: `workkit:ship` reviews the whole ship diff.
  - Its step 3.2b picks the tier: light when the full-panel review marker already covers the diff or it is only docs an agent follows, none for any other docs, and full otherwise.
  - The rule: `../skills/ship/SKILL.md` step 3.2b.
- Visibility is manager doctrine, injected every prompt by the `manager/profile` hook.
  - Keep a visible checklist with the todo tool for any multi-step task, kept current as steps start and finish.
  - Announce every crew spawn in chat as it is made (class, model per the ladder, one-line mandate).
  - Report what it returned.

### Crew sizing

- The manager stages the crew to the task rather than assembling it all at once.
  - A small change is the manager alone (a line or a function, no spawn).
  - Every build past that is a feature-developer and test-developer pair on the shared tree (below).
    - It is one pair per group in a batch (§ Batches), save a group with no test surface.
  - The `verifier` runs twice: when the build claims done, and over the review's fixes (`skills/feature/SKILL.md` § 5).
  - The full review panel assembles only inside `workkit:review` and `workkit:ship`.
  - A ship, a commit and a push are the manager's alone, with no crew past the review panel (`../skills/ship/SKILL.md`).
    - The manager settles the owner's answers and runs the review panel in the main chat.
    - Then one call, `workkit ship [<stage>]`, runs every mechanical step through the stage the owner's word names.
- `scout` is recon. Dispatch it at any point.
- Dispatch is one level deep throughout (§ Definition rules), so every stage is the manager's to open and close.
- The manager keeps the `session.md` of the work folder its chat holds current as it goes (`.workkit/state/<work>/session.md`, `hooks.md` § `workflow:work`).
  - It holds this piece of work's task queue and quick notes; a rule for the repo goes in its AGENTS.md or `docs/`.
  - Durable facts are promoted to their issue the moment they exist.
  - A chat holding no work folder reads and answers freely; at its first edit or new issue (`hooks.md` § `safety:work-guard`) the manager runs `workkit work show`, takes a released folder whose Active line fits the work (`workkit work take <work>`), else starts one (`workkit work new <work>`), asking the owner nothing.
    - It then tells the owner in one line which folder the chat holds, which he corrects with one word.
    - `take` runs on the manager's own match of a released folder; a folder another chat holds is taken on the owner's naming alone.
    - The crew shares the manager's chat and its folder, so the manager holds one before it starts an agent that edits; a crew agent refused for holding none stops and reports it, never running `take` or `new` itself.
- Of the choices that are not the owner's (`project-state.md` § Who decides), design calls, contract changes, final verdicts, and anything security-adjacent stay the manager's, never the crew's.
- The self-edit line: the manager edits inline only when doing the edit costs fewer tokens than briefing a worker.
  - In practice that is up to a line or a function.
  - Anything larger goes to a pair and gets the blind verify.
- The pair is two `workkit:worker` briefs:
  - a **feature-developer** who edits only the group's source paths;
  - a **test-developer** who edits only its test paths.
- Each brief names its paths, and neither role reads the other's files.
- Both build from the issue's `### Contract` (`project-state.md` § Specs), so no agent writes a test to fit its own code.
- A test-developer who cannot write a failing test from the Contract reports it.
  - That is a Contract defect for the manager, never a test rewritten to fit.
- A test the feature-developer believes wrong is reported, never edited; the manager rules.
- The test-developer's own run of its test files on the shared tree is informational.
  - It reports what it saw, red or green, since the feature-developer may be mid-edit.
  - The verifier's red proof is the proof.
- Two roles running one package's tests at the same moment within a pair is an accepted race.

- Red first is proven by execution, not by sequence.
- The group's verifier runs `workkit proof red <source paths> -- npm test -- <test files>`.
  - Where the root runner takes no arguments, the verifier runs the runner's own narrow command instead.
    - Red-proof takes any command.
  - The command runs the tests in a copy of the tree holding the source paths as the claim found them, or as HEAD has them with `--head` (below).
  - Red is expected: the tests fail without the source.
  - The verifier then runs the test files on the shared tree itself (green), with `WORKKIT_TEST_AGAIN=1`: without it a run on code that is green already is answered from the record and starts no suite.
- The copy is the claim's snapshot plus the working changes since.
- The snapshot is the whole repo folder that the `workflow:snapshot` hook copies when an issue moves to `status:building`.
  - Gitignored files (`dist/`, `.env`) are included.
  - Each package's `node_modules` and the kit's own paths are left out.
  - The full list: `hooks.md` § `workflow:snapshot`.
- Each run adds a git worktree of HEAD, so the copy stays a git repo.
  - It sits in the run's own folder, `~/.cache/workkit/proof/<id>/copy`, never in the system temp folder.
    - When the run ends, that folder is gone from its place, and its files go in the background, so no run waits for a big delete (`hooks.md` § Platforms, the removal).
  - It fills it from the snapshot.
  - It checks out of HEAD each tracked file the snapshot lacks, the floor, but for the paths changed at the snapshot or since it, which the next step settles.
  - Then each of these paths gets its live version, or is removed when the live tree lacks it:
    - every path among the working changes now;
    - the working changes at the snapshot;
    - the files changed between the snapshot's HEAD and HEAD.
- The source paths are the exception: they stay as the snapshot holds them.
  - One the snapshot lacks is absent from the copy, even where HEAD holds it.
- Every gitignored file comes from the snapshot.
- The snapshot holds no package's `node_modules` folder on any platform.
  - So the run makes each one a real folder in the copy and links its entries from the live repo.
  - The exception is a workspace link (one resolving inside the repo root and outside every `node_modules`).
    - It points at the same path inside the copy.
  - A scope folder and `.bin` are filled one level down, so a bin that runs a workspace package runs the copy's.
  - A `node_modules` git tracks is not linked: HEAD's files stand there, checked out before the links are made.
- Nothing in the copy is cleared or written through a link that leads out of it, so no live file is touched.
  - A changed path under such a link is skipped, since the link shows its live version.
  - A source path under one is a stop, exit 2: `red-proof: cannot name <path>: the copy links to the live folder there`.
- The copy's command runs with a home of its own in the run folder, holding only a copy of git's user config, a copy of each file `proof.homeFiles` names, the browsers Puppeteer and Playwright downloaded and, on a Mac, an empty keychain; what it holds and which variables still reach it: `workflow/README.md`, the `lib/proof-dir.js` entry. `--live` keeps the real home.
- A repo with no snapshot exits 2 with `red-proof: not runnable: no snapshot for this repo (the claim to status:building takes it); --head proves red against the last commit`; the `--head` form reads none (below).
- A snapshot whose `head` or `paths` cannot be read exits 2 with `red-proof: the snapshot at <snap> records no head or no paths`, with `--live` too.
- A run marks the snapshot it reads as used until its copy is filled or, with `--live`, its versions are swapped in, so no claim or cleanup takes the snapshot away meanwhile (`hooks.md` § `workflow:snapshot`, the use marks).
- A claim over work already in the tree snapshots that work (`hooks.md` § `workflow:snapshot`), so a green from a run that reads the snapshot (the copy mode or `--live`) names each source path already changed against HEAD at the take.
  - Those are the paths the snapshot's `paths` list holds, itself or a path under it; naming the repo root counts when the list holds anything.
  - The late-claim line names them, on stdout right before the green verdict, so the verdict stays stdout's last line:
    - `red-proof: the snapshot was taken on a tree that already held changes to <paths>, so it may hold the build; --head proves red against the last commit`
  - `<paths>` are those source paths as the caller gave them, space-separated, in the caller's order.
  - A red and a stop never carry the line, and a green with no such path prints the verdict alone.
- A snapshot taken before a commit that changed a source path holds a version older than HEAD's, so a red can come from the committed work the copy lacks, and a green from code the repo no longer holds.
  - The old-snapshot line names each source path the commits since the snapshot's `head` changed, itself or a path under it, on stdout right before the verdict, red or green (after the late-claim line when a green carries both):
    - `red-proof: the snapshot was taken before a commit changed <paths>, so it may lack work already committed; --head proves red against the last commit`
  - The exit code stays the verdict's. A stop never carries the line, nor does a run whose snapshot sits at HEAD or whose later commits changed no source path.
- `workkit proof red --head <source paths> -- <command>` proves red against the last commit: each source path as HEAD has it, absent where HEAD lacks it.
  - The verifier runs it after the `no snapshot` stop.
  - It also runs it after a green that carries the late-claim line, or a verdict that carries the old-snapshot line, but not when that commit holds the build (`../agents/verifier.md`).
  - It needs no snapshot and reads none: no `no snapshot` stop, neither of those two lines, and the check that each source path is in the repo asks HEAD and the working diff alone.
  - Its copy is the same worktree of HEAD in the run's own folder, filled in this order:
    - HEAD checked out as the floor;
    - each path among the working changes now that is not a source path gets its live version, or is removed when the live tree lacks it;
    - the live tree's gitignored files, filled in as `workkit prove` fills its copy, each package's `node_modules` linked from the live repo;
    - then each source path made HEAD's: absent where HEAD lacks it, and a source folder loses each entry HEAD lacks, a package's `node_modules` there kept.
  - A failed fill of the gitignored files says its cause on its own stderr line, then the stop, as `workkit prove` says it.
  - `--live` and `--head` may both come before the first path, in either order (the `--live` part below).
  - The verdict, the exit codes, the load check, the summary check and the signal ends are the same with `--head` as without it.
- A reader of stdout or stderr that closes while the command runs is a stop: the command is ended, the place restored, exit 2.
  - A closed stdout says so on stderr, as the last line there: `red-proof: stopped: its stdout was closed`.
  - A closed stderr prints nothing.
  - A reader that closes once the command has ended leaves the verdict's own code.
- In the copy mode a HUP, INT or TERM ends the command first, then the worktree and the run folder go, then the proof ends by the signal (129, 130 or 143 as its exit code on Windows).
- A failed run whose output shows a module that could not load inside the copy exits 2, never red.
  - The signs: node's `Cannot find module` or `Cannot find package`, code `MODULE_NOT_FOUND` or `ERR_MODULE_NOT_FOUND`.
  - Its requiring file or module path is in the copy.
  - The line: `red-proof: not runnable: a module failed to load: <module>`.
  - A missing module that resolves to a source path is absent by design and stays red, unless the run left no summary and a workkit-core file raised it (the summary file's known limits, below).
    - A source path here is the path, the path less its extension, or a file in a source folder.
    - The module resolves in each of four spellings node reports it in:
      - its own path, relative to the requiring file or absolute;
      - its path through a workspace link, the nearest folder that exists resolved through links;
      - a bare specifier with a subpath (`@scope/a/new`), against its package folder in the nearest `node_modules` at or above the requiring file;
      - a path under the system temp folder but outside the proof's own run folder (a test's scratch link, removed before it ended), when its last segment is the last segment of a source path the copy lacks, or that less its extension.
    - A bare package name with no subpath, or a package not there, never resolves.
  - The same message about any other folder, a test merely printing it, is ignored.
- A test summary decides where the run leaves one: the kit runner's summary file, else node's summary block.
  - A summary counting no test exits 2 with `red-proof: not runnable: no test ran`, never green.
    - Node's block counts a skipped case as a test, and the runner's line counts only passed and failed, so a run whose every case is skipped reads `no test ran` on the kit's runner only.
  - A failing run whose summary counts no failed test exits 2, never red.
    - The line: `red-proof: not runnable: no test failed; the command stopped another way`.
- The summary file is workkit-core's runner's, one line `{"passed":<n>,"failed":<n>}` per run, a monorepo root's counting its workspace packages (`tests.md` § The kit's runner).
  - `workkit proof red` names it `summary`, in the run's own folder.
  - It hands the path to the command in `WORKKIT_TEST_SUMMARY`, in the platform's native form.
  - The lines are summed, so a command that starts the runner more than once (a repo with several packages) counts every run.
  - With one line or more the file decides, and node's block is not read.
  - A line that is not that JSON exits 2 with `red-proof: not runnable: the test summary cannot be read`.
  - Its known limits:
    - A command that stops before the runner starts writes no line, so it is judged as a command with no summary.
      - With no summary line, a load failure raised from a workkit-core file (the runner or its harness, its nearest `package.json` naming `workkit-core`) exits 2 with `red-proof: not runnable: a module failed to load: <module>`, wherever the file sits and even when the module is a source path.
      - So a plain `node <suite>` whose harness misses a named file reads `not runnable` too; run the proof through the kit's runner, whose summary line makes that run red.
    - A forced end of the runner (`SIGKILL`, an out-of-memory end, any end by signal on Windows) writes no line, so the exit code decides as before.
    - A command that runs another runner beside the kit's is judged by the kit's lines alone.
      - When only the other runner fails, the proof stops with `no test failed; the command stopped another way`, so a proof names one runner's files.
    - A suite that fails whole (it crashes at its top level, times out, or holds no case) counts as one failed test, so that run reads red.
      - A named source path that fails to load is the designed red; for any other whole-suite failure the verifier's read of the output decides.
    - A suite that starts the kit's runner itself passes the variable on when the proof's command is not the kit's runner (`node <suite>` or `node --test`), unless the suite drops it from the child's environment.
      - The kit's own suites drop it (`test/lib/alone-env.js`).
- With no line, node's whole summary block decides when the output carries one.
  - The block is its eight lines `tests`, `suites`, `pass`, `fail`, `cancelled`, `skipped`, `todo`, `duration_ms`.
    - They come in that order at column zero under one prefix, `# ` under tap or `ℹ ` under spec.
  - `tests` is summed over every block it prints.
  - `fail` and `cancelled` together are the failed count, so a timed-out or hook-cancelled test is a red.
  - A fragment, an indented quote or a reprefixed line never counts.
- A command that leaves neither summary is still judged by its exit code and the verifier's read of its output.
  - So a repo whose tests run on another runner, one that neither writes the file nor prints node's block, gets no such check.
- The block check has one accepted limit: a runner or a test that reprints a child's whole block at column zero counts it.
  - Node's spec reporter echoes a test's stdout raw, while tap escapes it.
  - The kit's runner and harness indent a child's text and a case's own prints.
  - So what still reaches column zero is three things:
    - a print outside any case;
    - a direct write to a file descriptor;
    - a child process started with inherited stdio.
- The accepted limits:
  - a build folder already stale when the snapshot was taken can still mislead a test;
  - work never claimed (an edit outside the feature flow) has no snapshot, nor has work whose snapshot the daily cleanup took by its age (`hooks.md` § `workflow:snapshot`), so it exits 2 without `--head` and proves red against the last commit with it;
  - under `--head` the gitignored files are the live tree's, so a build folder holds the current build;
    - a test that reads built output, not source, needs a command that builds first, run in the copy (`sh -c '<build> && <tests>'`);
  - a test that needs the changed code's own new build output exits 2 through the load check;
  - a dependency installed after the claim is visible to the copy, since its `node_modules` entries are the live ones.
- The verifier reads the command's output before accepting a red.
  - It reports an environmental red as a finding, never as the proof.
- The verifier is one per group, blind over the group's merged diff, both roles' paths.
  - Its questions are `../agents/verifier.md`'s.

- A suite that talks to a running server runs the server's code, not the copy's.
  - Example: an OMEGA backend route suite against an adopted emulator sends its requests to functions served from the live tree.
  - So the copy's red is hollow.
- For it the verifier runs `workkit proof red --live <source paths> -- <command>`. No copy is made.
  - Each source path's live version is moved under the run's own folder, `~/.cache/workkit/proof/<id>`.
  - The snapshot's version is put in its place (or none, where the snapshot lacks it).
  - The command runs where the caller stands.
  - Its restore moves every live version back, once, on red, green, a stop, HUP, INT or TERM.
    - A signal the command does not share takes effect when the command ends.
- With `--head` too (`--live --head` or `--head --live`), HEAD's version is put in its place instead (none where HEAD lacks it), and no snapshot is read.
  - HEAD's versions come from a worktree of HEAD at `<run>/head`, with only the source paths checked out.
  - The restore puts every live version back first, then that worktree goes with the run's folder.
  - Its stop lines say `HEAD's` where they say `the snapshot's` without `--head`.
- A named folder holding a package's `node_modules` is refused with exit 2, with `--head` or without.
  - The line: `red-proof: --live cannot name a folder holding node_modules: <rel>; name the files instead`.
  - The reason: neither the snapshot nor HEAD holds one to put back in its place.
- The verdict and exit codes are the copy mode's, and the load check judges a module under the repo root.
- Its limit: the live tree holds the old source for the run's length.
  - So no other agent may edit the named paths meanwhile.
- A group with no test surface (docs, skills, agent files, issue forms) is ONE worker with no test-developer.
  - Its verifier skips the red proof and says so.
  - The `Proof:` line records `red-proof: none (no test surface)` (`project-state.md` § The proof).

### Batches

- **The flow of an ask.** This block is its one home; the manager's per-prompt reminder (`hooks.md` § `manager:profile`) carries it.
  1. The owner asks for work.
  2. The manager files its issues and puts each into an open batch of the plan at once, reading each, a building batch before a waiting one: `workkit batch add <issue>... --batch <n>` (what fits, below).
     - An issue at `status:inbox` joins the batch it will be built in, the same as a specced one; it is never set apart to be specced first.
     - The manager judges which batch and the order of the batches, by priority as `project-state.md` § Queue semantics (the Batches bullet) says; the owner's word overrides either.
     - A new batch is made only on purpose, or with none open, named and described: `workkit batch add <issue>... --new --name <words> --description <words>`.
  3. The manager writes their Specs inside their batches: the spec pass (`../skills/feature/SKILL.md` § 0a), its owner decisions asked in chat. Each issue flips to `status:specced` as its Spec lands.
  4. The owner's go on a batch accepts its Specs and starts it. Before the go he may reject a Spec: the issue goes back to `status:inbox`, the spec pass revises it with his words, and `workkit batch go` refuses its batch until the revised Spec lands and the issue is `status:specced` again.
  5. The batch builds and parks at `status:qa`, where the owner checks it.
  6. The owner says ship, or first gives the go on the next batch, which builds on top and rides the same ship.
  - On an issue carrying `agent:ok`, the agent runs every step for that issue itself.
  - Asks arrive at any time, a build running included. Each ask runs its own flow while the running work goes on: a new ask never pauses running work, and never waits for it. Its issues join a running batch or a later one (the late member below).
- **What fits an open batch**, in step 2: a plan is one piece of work, so any issue of it does by default.
  - An issue gets a batch of its own only when one of these holds:
    - the owner says so;
    - it must ship before that batch, or must wait after it;
    - it is a `priority:high` issue related to nothing in that batch, which still waits for its go (`project-state.md` § Queue semantics, the Batches bullet);
    - it is large, and would hold the batch's finish back on its own;
    - that batch's review panel has started;
    - the batch is at `batch.maxSize` (`project-state.md` § The model).
  - A file shared with a running group is no reason for a new batch: the issue builds in the same batch, as a group that starts once that group is done.
  - `workkit batch add` with neither `--batch` nor `--new` while a batch is open adds nothing and prints each open batch, building ones first, with the call that joins it (`hooks.md` § `workflow:batch`). The manager runs one of those calls, or its own again with `--new` for a reason above.
- Every batch is built in parallel groups, never asked about.
- Inside a batch every issue builds at once.
  - The manager never serializes the issues of a batch unless the owner asks.
  - A shared seam is handled by grouping, never by waiting, but for a late member's seam with a running group (below).
- The manager builds the batches at `building` in plan order, from the one the ``**[<work> • Batch N/M • <name> • `<status>`]**`` line names.
  - When a batch completes, the manager goes on to the next batch at `building` with no new ask.
  - With every batch complete, the manager suggests the next step and starts none of it, but one his yes covers already: the step the `workflow:next` line names, planning included (`hooks.md` § `workflow:next`).
- A waiting batch is not built: once its Specs are written, the manager runs `workkit batch show`, names it and asks the owner for the go.
  - The ask names the batch by the number that `show` printed ("Go on batch 2?"), in the question shape (§ Questions to the owner), so the kit records it and his yes marks the go (`hooks.md` § `safety:owner-pass`).
    - Over the question stand the choices made without him that he would notice (`project-state.md` § Who decides).
  - The go is the owner's word to start a batch ("go 3", "build it", a yes to that question). On it, never ahead of it, the manager runs `workkit batch go <n>...`. The owner may start one batch at a time or several in one go.
  - `workkit batch go` starts each named batch whose every issue is specced and refuses a batch holding one not yet specced, naming each such issue (`hooks.md` § `workflow:batch`).
  - A go covers what the owner saw: a waiting batch that gained an issue since the session's last `workkit batch show` refuses the go, so the manager shows the plan and asks again.
  - An issue carrying `agent:ok` needs no go: its claim moves it into the first batch at `building` with room for it, else into one of its own, so the rest of the batch it left still waits for the go (`project-state.md` § Queue semantics, the Batches bullet).
- The plan holds the order of the batches (`project-state.md` § Queue semantics, the queue order bullet).
  - The owner's word on which batch an issue joins (step 2) runs `workkit batch add <issue> --batch <n>`.
  - A blocker and its dependent ride one batch.
  - Complete batches come first, then building ones, then waiting ones, so a started batch goes ahead of every waiting one by itself.
  - A batch number means the batch this session's last `workkit batch show` printed under it, or one a refused `workkit batch add` numbered after those, wherever that batch sits now, so "go 4" and then "go 3" start the two batches of that list.
    - Only `show` gives a batch the number a go takes: a new batch has none until the next `show`, a move that changed the order ends the list, and a number the list lacks is refused.
    - An add that lists the open batches changes no number: it numbers a batch the list lacks after the others, for a join alone.
    - Only the manager runs `workkit batch show`, never a subagent, and it pastes the rows of each `show` it runs into its reply, so the session's list is the one the owner saw.
  - The manager moves a batch among those of its own status, for priority or a blocker (`project-state.md` § Queue semantics, the Batches bullet) or on the owner's word: `workkit batch move <n> <place>`, the place a batch of that list too, `last` for the end of the plan.
  - The manager's own earlier plan, order, or session file never serializes a batch.
  - Order belongs to batches and ships, never to the issues inside one.
- The plan is the file `workkit batch` keeps in the work folder the chat holds (`hooks.md` § `workflow:batch`, § `workflow:work`): one plan per piece of work, and an issue sits in one work folder's plan alone.
  - It directs the order of the manager's issue work, and is never a gate or a label.
  - The plan holds only the issues the owner gives. With no plan, the first issue he names starts it, as batch 1 (`workkit batch add <issue>... --name <words> --description <words>`); no step puts every open issue into it.
    - A batch's name says what it is for in 3 to 5 words, its description what it does in 5 to 10, the shape of an issue line's short summary (`project-state.md` § Restating an issue) but for the batch.
  - `workkit batch show` prints the plan, every batch with its status. "What's next" runs the `workkit:status` skill, whose digest reads it (`../skills/status/SKILL.md` § Rules).
  - A claim puts an unplanned issue in the first batch at `building` with room for it under `batch.maxSize`, whose name stays; with none, in a new batch by itself, at `building`, behind the other building ones, named by the issue as a placeholder.
    - When the prompt's context line asks, the manager runs `workkit batch show`, then names it with `workkit batch edit <n> --name <words> --description <words>`.
  - `workkit batch add` refuses an add that would pass a cap, `batch.maxBatches` or `batch.maxSize` (`project-state.md` § The model; `hooks.md` § `workflow:batch`).
    - The manager says that refusal to the owner like any refused add, and never raises a cap on its own: only the owner's word changes a setting.
    - It asks for that word with the setting and the number named ("Raise batch.maxSize to 60?"), and his yes is good for that one change.
- The start rule: inside a started batch, an issue is built the moment it is specced, its Spec covered by a go (its batch's, or its own for a late member), and the manager has hands free, and it spawns then.
  - A specced issue never waits for another issue's Spec.
  - Nor for an answer to a question about other work, or for a ship question about a parked batch.
- A late member: an issue that arrives while a batch builds joins the running batch unless a reason above gives it its own (what fits an open batch), then a later batch or a new last one. The owner's word overrides the placement.
  - In the running batch it builds as a new group: at once when its seams are free of every running group's files, else once the group holding them is done. The grouping comment on its claim says which.
  - It joins with `workkit batch add <issue> --batch <n>`, a building batch taking it at any stage the plan holds, `status:inbox` included; a new last batch is `workkit batch add <issue> --new --name <words> --description <words>`.
  - Its Spec is still shown to the owner before it builds. In the running batch, the manager shows the Spec in chat once it is written and asks for its go, the issue linked in the question ("Build [app#12](url) now?"); the owner's go on it accepts the Spec and starts its build. Before that go he may reject the Spec, as in step 4.
    - The same choices stand over that question as over a batch's (`project-state.md` § Who decides).
  - In a later batch, the go on that batch covers it, as any member.
- A parked batch on the tree is no reason to wait.
  - The next batch builds on top of it, and the ship carries what passed.
- The one hold is the full-suite hold's, an issue at `status:building` holding the root `npm test` (`project-state.md` § The proof).
  - So a ship waits until no group's item is still building, each one parked or waiting on the owner at `status:blocked`.
- A batch (`project-state.md` § Queue semantics, the Batches bullet) builds in parallel groups on the shared tree.
  - It rides one commit and one ship.
- The session is the only manager.
- Before any spawn the manager groups the batch's issues by three forces in order, a later one never overriding an earlier:
  - dependency edges: a blocker and its dependent are never in different concurrent groups;
  - then shared seams: issues touching one file, module or package go in one group;
    - so two workers never write one file or run one package's prepare or tests at the same moment;
  - then size balance.
- The grouping is said in chat and recorded on each issue's claim comment.
- Each group gets ONE pair (§ Crew sizing), a feature-developer brief and a test-developer brief.
  - Every group's pair is launched in one message.
- Each group gets ONE verifier, blind over that group's merged diff against both briefs.
  - The briefs name the group's files.
  - The verifier reads `git diff HEAD -- <those paths>` plus `git status --short -- <those paths>` for new files.
  - No other group touches those files.
- A ≥80 finding the fix-or-file rule keeps goes back to that group's pair for one round.
  - It goes to the role whose paths it names.
- The manager does not edit the tree while group workers run: a manager edit lands inside a running worker's files.
- Once every group's verifier has reported and its fix round has landed, ONE `workkit:review` full panel reads the whole batch diff.
  - It is never one per issue.
  - Its marker is what the commit's gate reads.
  - While it runs, the manager may start the next batch's spec pass, so the one summary at the park comes last and finds the next batch's Specs ready for its go.
- Then, in order:
  - one light verification pass over the panel's fixes;
  - one worker round;
  - the review marker retouched so it covers the parked diff (`skills/feature/SKILL.md` § 5);
  - the park of every issue.
- The ends are per issue.
  - At the front: the spec pass and the claim.
  - At the back: the park and the check (the owner's check, or the agent's own under `agent:ok`).
- The commit is one per batch, proved by the root `npm test` (`project-state.md` § The proof).
- `agent:ok` decides who checks and whether the agent ships, never how the build runs.
- The qa flip's `safety:proof-guard` check covers every test file the working diff touched, for a batch the union of its groups (`project-state.md` § The proof; the package id bullet of `hooks.md` § `safety:proof-guard`).
  - Every later flip on an unchanged tree passes on the records already written.

### Questions to the owner

- Which decisions are put to him: `project-state.md` § Who decides.
- A decision put to the owner is SELF-CONTAINED: the question carries its full background in plain words.
  - The background: what the item is, why it needs a decision now, and what each choice means in consequence.
  - It is written for an owner who has read nothing else this session.
- The shape of the question itself, and its wording rule, are the `workkit:interview` skill's, § How questions are asked.
  - They bind every decision put to the owner, a permission and a design choice alike.
- A permission is asked for in the final reply, and the kit records the ask from there; nothing is run to record it (`project-state.md` § Labels, the **One path for every ask** bullet).
  - The question says the act and its object and stops there: that plain shape is recorded at once. One that says more is left to a model at the stop; when it gives no answer the question records nothing, so his yes opens nothing and the manager asks again in the plain shape (`hooks.md` § `safety:owner-pass`).
  - An ask he has not answered waits. The prompt's `safety:owner-pass` entry lists it, and the manager puts it to him again whenever it asks him something else. An item to check is such an ask too: it comes back until he passes it, asks for a fix or drops it.
  - An ask he said yes to is put to him again only when what it asks about has changed, or when no yes of his opens its act any more, as after one that lasts until his next message (`hooks.md` § `safety:owner-pass`). The question says which.
  - The same entry says what he just said yes to. The manager runs it in that turn, or once no question of his holds the work and any step he made it wait for is done, and nothing the question did not ask for.
- Unrelated decisions still batch into one pass: the questions arrive together, each standing alone.
- A question in the owner's prompt is answered first in the reply.
  - Work the same prompt authorizes starts in the same turn.

### Watching a run

- **A test run starts at once.** No chat and no agent waits for a quieter computer: no loop on the load, no calm minutes, no queue or lock of its own.
  - What a run needs from the runs beside it is the runner's business: they share the cores, and none waits for another (`tests.md` § The kit's runner, the share).
  - One thing alone holds a run, and it answers at once: the full-suite hold (`project-state.md` § The proof).
  - A run that ends red because another run took a port, or because something started slowly, is run again, once. After a root run, on the same code, only what was red runs (`project-state.md` § The proof).
- A run the manager starts in the background, a lane or a build, is one the supervisor reads through `workkit supervise -- <command>`, never a bare background command; a test run is a worker's (§ File-handoff convention, the handoff table).
- Any `npm test` npm's script shell runs, the root's and a narrowed `npm test -- <files>` alike, `workkit test` and `workkit prove` are supervised runs already.
  - Wrapping one in `workkit supervise` changes nothing: it runs inside that one supervised run (`workflow/README.md`, the `supervise.js` entry).
- The supervised call ends with the command's own code, 124 after a frozen end, or 125 on a look (`tests.md` § The checks).
  - A narrowed run's output ends with `script-shell: exit <code>`, its stderr on stdout (`workflow/README.md`, the `script-shell.js` entry).
    - One already green on exactly this code ends at once with 0 and the line `script-shell: already green on exactly this code since <time>` (`project-state.md` § The proof).
- On 125 the manager reads the evidence and the log's last lines.
  - A run that still moves gets `workkit watch`.
  - A run that goes in circles gets `workkit watch --end`.
  - A narrowed run is named by the pid its look line prints (`workkit watch <pid>`; `workflow/README.md`, the `watch.js` entry).
  - Each runs as its own Bash call, since its allow rule matches the bare call alone.
- After a frozen end, or an end it asked for, the manager reads the evidence and finds the cause.
  - A bug it can reach is fixed and the run started again.
  - A one-time cause is a rerun.
- It goes to the owner only when it is out of moves:
  - the same freeze comes back with no cause found;
  - or the fix sits in a repo the session may not change.
- The manager may end, without asking, a run its own session started.
  - It never ends a process the run did not start.
- Every freeze, its cause and what was done are said in the report.
- The worker's half: a worker handed a run (a test worker's list) keeps it in the foreground, one call with a timeout long enough to finish.
  - On a look (125) it uses the same reads the manager does: the evidence, the log's last lines, then `workkit watch` or `workkit watch --end`, each its own Bash call.
  - A frozen end, or an end it asked for, is a stop: it reports `BLOCKED` with the evidence, and the cause is the manager's to find.
- A crew agent starts no background command and searches nothing outside the repo and the kit, the whole disk least of all.
  - `../agents/scout.md`, `../agents/worker.md` and `../agents/verifier.md` carry both halves in § Behavior; `../agents/advisor.md` and `../agents/reviewer.md`, which have no Bash, carry the search half.
  - The agent runs each command in the foreground, with a timeout long enough to finish.
  - Scout, worker and verifier hold `TaskStop` in their `tools`, so each can stop a command the guard below names.
- `safety:background-guard` enforces the first half for every subagent (`hooks.md` § `safety:background-guard`):
  - a subagent's background Bash call is refused;
  - a subagent that stops while a command it started still runs is sent back once, and the command is marked left behind at that same stop;
  - the manager's stop shows a note naming each left-behind command still running once, to stop it or say why it runs, and carries the note to the next prompt.
- The search half stays a rule line, since no guard reads a command's text.

## Agents from other repos

- A session's agents come from three places:
  - any plugin ships them in its own `agents/` directory (this repo's, namespaced `workkit:`, is one such set);
  - a repo ships them in `.claude/agents/`;
  - a user in `~/.claude/agents/`.
- Precedence on a name collision is **project > user > plugin**.
- The `manager/resolver` hook routes ONLY the four workkit classes above.
  - Every other `subagent_type`, foreign or built-in, passes through untouched.
- So a foreign agent's `model:` frontmatter IS its contract.
  - Nothing here overrides it, and nothing here needs to know it exists.
- Ladder routing for foreign agents is deliberately unbuilt.
  - It waits for a real consumer to name what it needs.

## Personal add-ons

- A workkit agent is customized by STACKING onto it, never by replacing it.
  - The flows always dispatch `workkit:<name>`, and a personal layer adds to that agent at spawn.
  - A repo's own add-on for an agent wins whole over the machine's; the two never combine.
- **Where it lives**: two layers, each one file per agent, named by the agent's bare name.
  - The repo's `.workkit/agents/<name>.md`, at the repo root, COMMITTED beside `.workkit/settings.json`, so a clone, a worktree and a cloud session get it from git.
    - Like any committed file it is public: no secret, token or private detail in it. A repo's name is none of these (`project-state.md` § Issue anatomy).
  - The machine's `~/.workkit/agents/<name>.md` (the workkit GLOBAL layer; `WORKKIT_USER_DIR` moves it).
  - `scout.md` stacks onto `workkit:scout`, `reviewer.md` onto `workkit:reviewer`.
- **The order**: the hook tries the repo's file, then the machine's, and stacks the first that holds text.
  - The repo is the root of the spawn's folder, so a spawn from a subfolder reads the root's file.
  - The layers are per agent: a repo holding only `scout.md` changes `workkit:scout` alone, and every other agent keeps the machine's add-on.
  - A repo that has not opted in gets no add-on from either layer.
- **How it arrives**: the `manager:addon` hook (SubagentStart) reads the files each time that agent spawns.
  - It adds the text to the agent's context, under a one-line header naming the file that was stacked.
  - One mechanism serves every workkit agent, present and future; there is no per-agent code.
- **What it can do**: add context.
  - Preloads, house rules, the skill or doc to read first, anything the agent should know before its first prompt.
- **What it cannot do**: change the agent's `tools`, `model` or `effort`, or remove anything the shipped definition says.
  - Those stay the agent file's (and the resolver's, for the model).
- **No file, or a blank one**: that layer adds nothing, and the machine's file is tried after the repo's.
  - With neither holding text the agent runs exactly as shipped, which is the normal case.
  - A file that exists but cannot be read is an error, never a silent skip.
    - The error is a `manager:addon:` line naming it in the session's transcript (through `$.ui.log`).
  - The machine's file is then tried, as for a blank repo file; the spawn is never blocked.
- A change to either file lands on the next spawn; no restart needed.

## File-handoff convention (all dispatches)

- Every job the manager hands off takes one shape: one brief filled from one `briefs/` template, one class agent, one report back, and the manager rules on the report.
  - The start is the owner's word or a skill's step.
  - The manager fills one template and starts one class agent, said in chat.
  - A job that can stop names its stops in its template's `## Stops`: the agent reports `BLOCKED`, the manager decides or asks the owner, then resumes the same agent.
  - The report comes once, status first. The manager relays it or rules on it.
- A skill keeps only its own job's facts (what its brief carries, which steps are whose) and points here for the shape.
- Every template opens with a `# Brief: ` line, then a `- Role:` line naming its `workkit:<class>`, a `- Repo: {{repo}}` line and a `- Kit: {{kit}}` line, and holds a `## Report` section.
- The handoffs, each job with its class and its template; a template may serve several jobs:

| Job | Class | Template |
|---|---|---|
| A build's source half (`../skills/feature/SKILL.md` § Crew staging) | `workkit:worker` | `briefs/feature-developer.md` |
| A build's test half | `workkit:worker` | `briefs/test-developer.md` |
| A build with no test surface | `workkit:worker` | `briefs/docs-developer.md` |
| A group's blind verify | `workkit:verifier` | `briefs/group-verifier.md` |
| The light pass over a review's fixes | `workkit:verifier` | `briefs/fix-verifier.md` |
| Recon: a question the Spec left open at build time (`../skills/feature/SKILL.md` § 1), or any question the manager asks | `workkit:scout` | `briefs/recon-scout.md` |
| The sweep of a finding's whole class (`../skills/feature/SKILL.md` § Crew staging) | `workkit:scout` | `briefs/recon-scout.md` |
| The Spec draft (`../skills/feature/SKILL.md` § 0a) | `workkit:worker` | `briefs/spec-worker.md` |
| The rewrite of many issues into the issue format (`project-state.md` § Issue anatomy, the rewrite) | `workkit:worker` | `briefs/issue-rewriter.md` |
| The status brief (`../skills/status/SKILL.md` § The handoff) | `workkit:scout` | `briefs/status-scout.md` |
| A test run: a package the park's flip lists as missing, or a root run outside a ship or commit | `workkit:worker` | `briefs/test-worker.md` |
| A plan or a hard call, in a session below the frontier tier | `workkit:advisor` | `briefs/plan-advisor.md` |
| The review's Compliance + spec lens (`../skills/review/SKILL.md` § 2) | `workkit:reviewer` | `briefs/compliance-reviewer.md` |
| The review's Bugs lens | `workkit:scout` | `briefs/bugs-scout.md` |
| The review's Simplification lens | `workkit:scout` | `briefs/simplification-scout.md` |
| The review's History lens | `workkit:scout` | `briefs/history-scout.md` |
| The review's Firestore rules lens | `workkit:scout` | `briefs/firestore-scout.md` |
| The review's Parity lens | `workkit:scout` | `briefs/parity-scout.md` |
| The review's light tier | `workkit:verifier` | `briefs/light-reviewer.md` |
| The review's scorer | `workkit:verifier` | `briefs/review-scorer.md` |

- A chat-inline brief bloats the dispatching context.
- A report file the dispatcher then has to open is a round trip nobody needs.
- So the two halves go opposite ways:

1. **Brief in a file.** The dispatcher writes the task brief to a file (session scratchpad dir).
   - It passes the path plus a 1–3 sentence dispatch line.
   - A worker's dispatch line names its issue (`<repo>#<number>` or `#<number>`), or carries a line opening `No issue:` with the owner's words ("fix in place") or the reason the job has none; `manager:spawn-guard` warns on a worker spawn with neither.
   - Briefs are **behavioral, not procedural**: state the goal, constraints, and done-criteria, not step-by-step file paths that go stale.
   - A brief file exists only for a dispatch being made now.
     - The spawn rides the same turn (or the owner explicitly asked for the file).
   - The owner saying "brief me" is asking for a chat summary, never a file.
   - A brief also NAMES the framework guide(s) the agent must read before its first edit.
     - So that reading is routed by the dispatcher instead of guessed at.
   - A brief starts from its job's template in the table above (`<job>-<role>.md` in `../briefs/`).
     - The dispatcher fills the slots with the task's facts and restates nothing fixed.
   - Three layers, only the top one written per task:
     - the agent file says who the agent is;
     - the template what the job is;
     - the brief which task.
   - A fix round reuses the developer templates with the findings as the task.
   - The `{{kit}}` slot takes the plugin root's real path (`dirname "$(cd -P ~/.claude/workkit && pwd)"`).
     - The agent works in the task's repo, which may not be workkit.
     - Neither the Read tool nor a shell `cd` resolves `..` through the `~/.claude/workkit` link.
2. **Report inline.** The agent's final message IS the report.
   - It holds a completion status, commits if any, and the findings the dispatcher needs to act.
   - It is written for a reader who has not seen the work.
   - A finding or a line that restates an issue reads in the cold-reader line (`docs/project-state.md` § Restating an issue).
   - No report file, and no summary file beside it.
3. **A report FILE is the exception.** Only when the brief explicitly asks for one.
   - It is a large artifact meant to be read selectively rather than in chat.
   - Then the final message stays status, commits, and ONE line of result plus the path.

- Each agent file inlines the slice of this it needs, so it stays portable.
- This README is the full statement, not an import target.

### Completion statuses

| Status | Meaning |
|---|---|
| `DONE` | Done-criteria met, verified this run |
| `DONE_WITH_CONCERNS` | Done-criteria met; report lists risks/follow-ups |
| `BLOCKED` | Cannot proceed: report says what's missing and what was tried |
| `NEEDS_CONTEXT` | Brief is ambiguous: report lists the specific questions |

- After **3 failed attempts** at the same obstacle, stop and return `BLOCKED` with the attempts documented.
  - Don't burn the run retrying.
  - A refusal is never an attempt: it stops the run at the first one.
- A refused call is never tried again in another form: no other tool, spelling or script runs what was refused.
  - A refusal is a call Claude Code turned down: its auto-mode safety check, a declined prompt, a deny rule, or a hook block whose message names no fix.
  - The agent returns `BLOCKED` at once, naming the command and the refusal's words; the manager decides or asks the owner.
  - A hook block that names its fix (a lint bounce, a guard's own fix line) is followed and the call made again: that is no refusal.

## Definition rules

- **Subagents NEVER spawn subagents.** One level of dispatch only.
  - The main session is the only dispatcher (reference: https://code.claude.com/docs/en/sub-agents).
- Frontmatter: `name`, `description`, `tools`, and for the class agents `model` (fallback only, § Classes) + `effort`.
  - `tools` is the minimum set: the list is also what mechanically keeps an agent from spawning subagents.
- **No knowledge in agent files**: agents define behavior and preloads; knowledge lives in skills/docs.
  - The reviewer's "derive the checklist from live docs" pattern is the model.
- **Every markdown file in `agents/` surfaces as an agent type**, which is why this document lives in `docs/` instead.
  - A contract kept beside the definitions would become a definition.
- **No machine-specific paths.** These files ship to any repo on any machine:
  - no absolute paths;
  - no pointers into a personal `~/.claude` tree beyond what every Claude Code install has;
  - no name of the owner's own repo.
  - The same scan covers the skills, agents, briefs, shipped docs and the `hooks/`, `workflow/`, `jobs/` and `tower/` READMEs.
- Repo-doc entry point: AGENTS.md.
  - A repo carries no `CLAUDE.md`; one still present is healed by the spec's § Repo docs.
