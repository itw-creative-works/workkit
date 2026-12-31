---
name: ship
description: Ship the flow, commit, push, release (the version, the GitHub release and the publish), deploy, every step through one `workkit ship` call that fires the repo's hooks where each step happens; the owner's "commit" and "push" are the same call at an earlier stage, "release" is "ship", and "deploy" is every step still left, then the deploy. - Use when the OWNER commands a ship, a release, a commit, a push or a deploy, by /workkit:ship, the word in their own message ("ship it", "ship this", "release it", "commit", "commit and push", "push", "deploy it"), or a yes to your question that asks for one. A passing mention ("we can ship later") is not it; no agent starts a ship without the owner's word.
allowed-tools: Bash(workkit ship), Bash(workkit ship --*), Bash(workkit ship commit), Bash(workkit ship commit *), Bash(workkit ship push), Bash(workkit ship push *), Bash(workkit ship merge), Bash(workkit ship merge *), Bash(workkit ship release), Bash(workkit ship release *), Bash(workkit ship publish), Bash(workkit ship publish *), Bash(workkit ship deploy), Bash(workkit ship deploy *), Bash(workkit ship items), Bash(workkit ship items *), Bash(workkit ship plan), Bash(workkit ship plan *), Bash(workkit review *), Bash(workkit issue *)
user-invocable: true
---
# Ship a Release
- The manager makes every judgment in the main chat, then ONE call, `workkit ship [<stage>] [flags]`, runs the whole mechanical ship.
- The program's steps, lines and files: the plugin's `workflow/README.md`, the `ship/ship.js` row. Its hooks: `docs/project-state.md` § The model, the `hooks` bullet.

## The owner's word is the stage

- The flow the owner sees is commit, push, release, deploy: `merge` is the pull-request path's step between push and release, and release means the version and its publish.
  - At each prompt and stop in an opted-in repo, the `workflow:next` hook names the first stage still pending from the repo's real state, `Next: <stage> (<count>), then <later steps>, then <work>`.
    - The ship's steps come first, then the work: build the batch in hand, else plan a batch from the open issues no batch holds.
    - Put that line to the owner as one decision at the end of the reply, in the question shape (`skills/interview/SKILL.md` § How questions are asked), its choices only the line's steps and waiting, never a step of your own (`docs/hooks.md` § `workflow:next`).
    - Where that prompt's entry says his yes to the step is kept, do what the entry says in place of that.
  - "ship" (or "release") and "deploy" each run every step the repo has, the deploy included (Step 5), with no question first (`docs/project-state.md` § Labels, the nod).
  - Each step runs only where the repo has it: no npm publish for a package npm does not take, no deploy without a deploy script. A step that already stands is skipped: the program commits only what is uncommitted, pushes only what origin lacks, and a rerun resumes past what it already did.
- The stages, in order: `commit`, `push`, `merge`, `release`, `publish`, `deploy`. Each runs every stage before it, and bare `workkit ship` goes through the repo's last: `deploy` where it has a deploy script, else `publish`.

| The owner's word | The call |
|---|---|
| "commit" | `workkit ship commit` |
| "commit and push" | `workkit ship push` |
| "push" | `workkit ship push` with no message: it skips the commit and pushes what is already committed |
| "ship", "release", `/workkit:ship` | `workkit ship` |
| "ship it, but don't deploy", "ship, no deploy", or his yes to "Ship it without the deploy?" | `workkit ship publish`: his ship covers no deploy, so a bare call is refused before any write, naming this one |
| "deploy", "commit and deploy", "push and deploy it" | `workkit ship deploy`: every step still left, then the deploy |
| a part of a deploy ("deploy just the website") | `workkit ship publish`, then the repo's own deploy script with its flag, `npm run deploy -- --target=web`: `workkit ship deploy` takes no flag for the script, and a part never becomes a deploy of everything |
| "deploy, but don't publish" | `workkit ship release`, then `npm run deploy` |
| "deploy, but don't push", or a no to a commit or a ship beside it | `npm run deploy` alone: his word covers no step before the deploy, so nothing goes out but what the deploy itself pushes |
| no word of his, only `agent:ok` on every item (§ The commit gates) | `workkit ship publish`: `agent:ok` never opens a deploy |

- `npm run deploy` in this table is `npm run release` where the root `package.json` has no `deploy` script.
- His yes, in any words, to a question of yours that asks for one of these is that word: "5.1 yes" to "Commit the 12 files?" is his "commit", and opens no push (`docs/hooks.md` § `safety:owner-pass`). One to "Deploy to production?" is his "deploy", every step before it included.
- The manager's work shrinks with the stage:
  - `commit` and `commit and push`: Steps 0 to 3 but the bump; Step 0c names the `Fixes` lines, a pass is never asked for, and an item still at `status:building` holds the root run.
  - `push`: the repo (Step 0) alone, and the call with no message. Uncommitted changes stay in the tree as they are.
  - `ship` and `deploy`: every step. On his "deploy", work not yet committed gets the same review, CHANGELOG entry and message as on his "ship".
  - The deploy script alone (the table's last "deploy" row): Step 0, and that one call.
- The program checks the owner's word before any write and refuses a stage it does not cover (§ The commit gates).

## Invocation args

- Parse the invocation text BEFORE anything else. When args resolve every decision, ask NOTHING. Otherwise ask two questions only: which repo (Step 0) and a major bump (Step 1). The deploy is never asked about: the ship runs it.
- Bump: `patch` / `minor` / `major` uses that bump. An explicit version (`1.0.0`, `v1.0.0`) bumps to exactly it, a major included. `skip` / `no bump` skips the bump: the call has no `--version`. A bump given here is never asked about.
- File scope: `all` / `everything` commits the whole tree, the DEFAULT (no `--add`). Explicit paths or globs (`src/` `docs/`) are one `--add` each. A description ("just the prompt changes") is the matching files, one `--add` each.
  - A pending `.github/workflows/workkit-checks.yml` rides the commit whatever the scope: the program adds it.
- Opt out:
  - `no deploy` / `skip deploy`: the call stops at `publish`, `workkit ship publish`, the only way to skip the deploy.
  - `no publish` / `skip publish`: the call stops at `release`, the only way to skip publish, the deploy after it included.
    - Beside a "deploy" the deploy still runs: `workkit ship release`, then the repo's own deploy script (the table above).
  - `no prepare` skips prepare even if `scripts.prepare` exists.
  - `no release`: `--no-release`, so the release commit carries the `Release: none` trailer, CI's release job makes none, and the ship waits for none.
    - Beside a "deploy" the call stops at the step before the release, `workkit ship merge`, then the repo's own deploy script runs.
  - `no changelog` skips the CHANGELOG update.
- Opt in: `pr` ships a local session through a pull request: `--branch issue/<N>-slug` (no issue: `ship/<slug>`). `publish` and `deploy` change nothing: ship means both.

| Invocation | Bump | Files | The call |
|---|---|---|---|
| `/ship` | picked from the diff (ask only if major) | all | `workkit ship --version <x.y.z> --close <N,M>` |
| `/ship publish 1.0.0` | exactly 1.0.0 | all | `workkit ship --version 1.0.0` |
| `/ship minor no deploy` | minor | all | `workkit ship publish --version <x.y.z>` |
| `/ship src/ docs/` | picked from the diff | only those paths | `workkit ship --version <x.y.z> --add src/ --add docs/` |
| `/ship major deploy` | major | all | `workkit ship --version <x.y.z>` |
| `/ship skip` on a clean tree | none | none | `workkit ship --version <the tree's version>`, no message: the no-commit path (Step 0c) |
| `ship all items in qa`, `ship 210 211` | picked from the diff | all | the sentence passes the named qa items first (Step 0c) |
| `ship` with nothing at `status:complete` | none | none | the no-commit path (Step 0c) |
| `commit` or `commit and push` with nothing at `status:complete` | none | all | the tree commits with no `Fixes` line, every qa item riding as code only |

## Step 0: Resolve target project

- Decide WHICH project ships BEFORE reading any config: a session often touches several repos (a framework AND a consumer). The user named one ("BEM", "optiic", a repo name, a path): target it.
- Otherwise check the session: the primary and additional working directories, and repos you ran `git` in, edited, or `cd`'d into. One repo, or a clear intent: proceed without asking.
  - Several repos with uncommitted changes or edits: ASK, in the question shape (`skills/interview/SKILL.md` § How questions are asked), for the one the session points at ("Ship `<repo>`?"), each other repo its own choice. Never guess: the wrong repo is hard to reverse.

## Step 0b: Read project config

- Read `package.json` once with the `Read` tool, NEVER a shell command (`node -e`, `cat`, `jq`, `grep`). Extract `version`, `name`, `private`, and whether `scripts.prepare` and `scripts.deploy` or `scripts.release` exist. Run `git log --oneline -5` for the commit style.

## Step 0c: What this ship carries (the pass and the proof call)

- It holds at every stage that commits: a `commit` or `commit and push` names the `Fixes` lines a ship would.
- A ship finishes items that PASSED their check, so it reads from `status:complete` (spec § the qa stage). If the repo participates, run `workkit ship items`: one line per qa or complete item, `<stage> #<N> <proved|unproved> <title>`, the proof call already read. Exit 1 (its `ship-items:` line): stop and report it.
- The ship sentence may name qa items ("ship all items in qa", "all items in qa are complete, ship", "ship 210 211"): that sentence IS their pass.
  - Move the named `proved` items with ONE `gh issue edit <N> <M> ... --remove-label status:qa --add-label status:complete`.
  - Then comment on each `QA passed by @<login>, <date>: "<the sentence>"`, then ship them as complete.
  - On a ship of a repo other than the session's own, the flip is `workkit issue edit <owner/name> <N> <M> ... --remove-label status:qa --add-label status:complete` and each comment `workkit issue comment <owner/name> <N>`, its body on stdin, each run as `docs/project-state.md` § Labels gives a ship's writes.
  - Never a question, never an item the sentence did not name.
- The `status:complete` items are the call's `--close N,M` and the message's `Fixes` lines. Every other open item whose code rides the tree is `--keep N,M`, its `[Unreleased]` entry kept through the release move.
- At a `ship` or a `deploy`, nothing at `status:complete` after that, in a participating repo: nothing commits.
  - Say so, each waiting qa item in the cold-reader line.
  - Skip Steps 1 to 3 and make the call with no message and `--version <the tree's version>`: it waits on CI's answer for the newest work commit, finds the release (or waits for it), reruns its `afterRelease` hooks, publishes a version not out yet, and runs the deploy where the repo has one (Step 5).
  - With no message the program makes no commit, so uncommitted changes stay in the tree: say so, and the owner's "commit" commits them as code only.
- At a `commit` or `commit and push`, and at a "commit and deploy", whose commit he ordered by name, the run goes on to the commit whatever the qa or complete stage of its items.
  - Each `status:complete` item takes its `Fixes` line; every qa, unproved or still-open item rides as code only, listed in the reply in the cold-reader line.
  - With nothing complete the message carries no `Fixes` line and describes the work itself, and no close runs.
  - An item still at `status:building` holds the root run until it parks or, waiting on the owner, moves to `status:blocked`: the full-suite hold refuses it (§ The commit gates).
- A pass is never asked for to unblock a commit: the commit lists what rides as code only, and the pass stays the owner's to give when the owner chooses.
  - `status:complete` is never granted past the sentence: the verdict is the owner's, like `agent:ok`.
- A qa item the sentence did not name is not the ship's to close. Its code sits in the same tree, so it rides the commit as code only: no `#N` for it anywhere in the message (commit-gate check 7), `--keep` for it, its labels untouched. The reply lists it in the cold-reader line (`docs/project-state.md` § Restating an issue).
- The proof call is a report, not a question. An `unproved` item (no comment line starting `Proof:`) was never recorded as built at every layer (spec § The proof), and a spoken pass can reach `complete` with nothing written. It is HELD: listed the same way, riding as code only. None: say nothing.
- The fix for a hold is a RE-PARK. The building agent runs the layers it has a surface on and comments the `Proof:` line. Then the item is checked again. The hold is mechanical: `safety:proof-guard` bounces the flip to `status:complete` and the close. `safety:commit-gate` check 6 bounces the `Fixes #N` trailer. Never invent a `Proof:` line for the owner (spec § The pass).

## Step 1: Pick the bump type (ask ONLY for major)

- No bump in the args: PICK it from the session's changes. **patch**: bug fixes, config changes, prompt tweaks, dependency bumps, internal refactors. **minor**: new features, endpoints, commands, capabilities.
- **major** is never assumed. When the analysis says the change breaks consumers, ask in the question shape (`skills/interview/SKILL.md` § How questions are asked). No other bump question is ever asked:
  ```
  - **1. the version bump**: <what breaks for whoever uses it>.
    - **1.1 Make this version a major, `<X.0.0>`?** The number tells them to read the notes before updating.
      - **a. Yes, a major** (Recommended). <Why it breaks them.>
      - b. No, a minor, `<0.X.0>`.
      - c. No bump.
  ```

## Step 2: Prepare (if applicable)

- If `scripts.prepare` exists, run `npm run prepare` BEFORE the diff analysis. Its outputs (compiled files, configs, fetched data) must land for the commit and tarball. It fails: surface the error and STOP. Never run `scripts.setup`: it provisions a machine, not a release; codegen belongs in `prepare`. No test step here: the program proves the final tree.

## Step 3: The judgment before the call

- Run `git status` and `git diff HEAD` now, after prepare, so generated changes show. A clean tree with a skipped bump skips items 1 to 4.

1. **Analyze**: review the diff and session context for what changed and why.

2. **Doc parity**: find behavior changes in the diff (new commands, flags, env vars, changed defaults, new patterns). Document any undocumented one in README.md, AGENTS.md or docs/*.md, in the same commit. Skip for internal refactors, test-only changes, and config or prompt tweaks with no user-facing impact.

- 2b. **Review, every ship that holds code**: run `workkit:review` on the whole ship diff, before the call.
   - `workkit review covers` picks the tier: `docs only` skips the review, `covered` runs `workkit:review light`, anything else `workkit:review full`.
   - `docs only` means every changed file counts as docs at a commit, a post and its pictures under the repo's own mark included (`docs/hooks.md` § `safety:commit-gate`).
     - Rules an agent follows are reviewed all the same, `workkit:review light`: a skill's files, an agent file, a brief, an output style, an `AGENTS.md` or `CLAUDE.md`, a spec in `docs/`.
   - Nothing else exempts a diff: an earlier review or a covering marker only picks the tier.
     - An EMPTY diff (a release-only ship, or a `push`) has nothing to review.
     - A skipped review is one line of the reply.
     - An unfixed finding (any ≥80; under 80, past a few lines) is said or filed per the fix-or-file rule (`docs/project-state.md` § How big is one issue), never dropped.
   - A filed finding under 80 goes on ONE issue per ship, `review notes from the <version-or-commit> ship: findings not fixed`, in the issue format (spec § Issue anatomy).
     - Search open titles; add to one found; `safety:findings-guard` bounces the create while `findings.file` is off, unless a `file` grant from the owner's order, or his yes to a question that asks to file, covers it, one create per grant (`docs/hooks.md` § `safety:owner-pass`).
     - It is a checklist line each in its `### Plan`, with score and file:line, at `status:backlog` + `priority:low` + `type:enhancement`, never `status:inbox`.
     - No repo or session file holds the notes.
   - `covered` means the diff is not empty, and every path in it (modified, staged, untracked, deleted) and every path the last full-panel review saw changed is on disk exactly as that review saw it.
     - What it saw is recorded in the review marker by a full panel or its fix round's retouch: that makes the batch panel's review the ship's.
     - The ship diff is the widest view of the wave, so it catches drift no single brief could name.
     - The marker's file time, a review of either tier, stays the gate's check for ordinary code commits.

3. **CHANGELOG**: add the entry under `[Unreleased]` (§ CHANGELOG format). The release commit moves it to a version section, never the work commit.

4. **Commit message**: Conventional Commits, types feat/fix/docs/chore/refactor/test; subject lowercase, imperative, ≤72 chars; no version numbers in ordinary commits.
   - Write it straight into the call, never printed in chat first.
   - Add a `Fixes #N` line for every issue this ship completes, one issue per line.
     - A line naming two (`Fixes #1 #2`) closes only the first, so `safety:commit-gate` check 8 bounces it.

## Step 4: The call

- ONE Bash call from the repo root, the message as a quoted here-doc on its stdin:
  ```bash
  cd <repo root> && workkit ship [<stage>] --version <x.y.z> --close <N,M> [--keep <N,M>] <<'EOF'
  <type>(<scope>): <subject>

  <body: what and why, plain sentences>

  Fixes #<issue>
  Fixes #<another issue>
  EOF
  ```
- Nothing else goes in the call: no pipe, no redirect, no trailing `; echo`, no variable prefix, no command substitution, since each is another part no rule covers. A `cd` into the folder the call is already in changes nothing.
  - Its rule comes from the kit's one list, `COMMANDS` (`hooks/mods/commands.js`), which `workkit setup` keeps in the global settings: one allow rule, `Bash(workkit ship:*)`, covers every stage, the deploy included, `ship items` and `ship plan`.
  - A refused call is first checked for its shape and retried as one call of just the `cd`, the call and its here-doc. Only a refused call of that shape is reported, with the allow line `workkit doctor` names; the command is never handed to the owner to run.
- Give it a long timeout: the root test, the CI waits and the release wait take minutes.
- What runs, in order, each step only once the one before it passed:
  - preflight, before any write and before the long root test: the commit gate's message checks, the release commit's dry run, the caller check, and the owner's word for each stage still to write;
  - the work commit, proved by the root `npm test` (or `workkit prove` for an `--add` subset), then its push;
  - with `--version`, the release commit (the bump, the entry backfill and the `[Unreleased]` move) and its push;
  - on the default branch, CI's answer on the work commit; on any other branch, at `merge` and later, the pull request opened (or the open one found), its CI, and its merge as a merge commit, then the clone moved onto the merge;
  - the close of each `--close` issue right after the last landing on the default branch, and of their paired public issues;
  - at `release`, the wait for CI's release of each version it owes, oldest first, each followed by its `afterRelease` hooks;
  - at `publish`, npm per package the plan names (`workkit ship plan` prints it alone); at `deploy`, the repo's deploy script (`docs/project-state.md` § Labels, the nod's deploy bullet);
  - once a run at `release` or later ends with exit 0, `afterShip` passed, the end of the ship's grant.
- A branch push that stops before `merge` waits for no CI and closes nothing.
- The body runs detached: the call streams its log, `.workkit/logs/ship.log` (or the folder `logs.dir` names), whose last line is `ship: exit <code>`.
  - A cut-off call leaves it running: read the log, never poll `gh`.
  - At a terminal it runs in the foreground instead, for npm's one-time password and a deploy script.
- Its exit codes: 0 done, 1 a stop, 2 a call it does not take, 4 a ship that did not finish (its log named, no `ship: exit` line in it): read the log for where it died, then rerun to resume, 5 a ship already running here (its pid and log named): wait for that one's exit line, never start a second.
- A rerun with the same inputs resumes where the last one stopped (`ship: resuming at <step>`), retrying only a failed hook; what already stands is never redone, a version npm took but does not show yet included.
  - A call with other inputs is a new ship. First it runs again the `after` hooks an earlier one failed at, of each stage it reaches, then its own steps. While they still fail it says `ship: an earlier ship's after<Stage> hooks ... failed again` at its end, with exit 0: name them in the reply and fix their cause.

## Step 5: Deploy (where the repo has one)

- The deploy is the root `package.json`'s `scripts.deploy`, else its `scripts.release`. With neither the repo has no deploy stage: the call ends at publish, and a "deploy" he gave is used up there.
- With one, the call runs it last, with no question first: the owner's "ship", his own "deploy", or his yes to a question that asks for either is the permission, for every step before it too, and nothing asks him again at the call.
  - The deploy run's own commits and pushes go through on that word. A failed deploy reruns on the same word: "ship" stays held until the ship ends, and a "deploy" the run took is given back.
  - A "deploy" after the ship ended is a new ship: the same `workkit ship deploy`, which skips each step that already stands.
  - The call is always `workkit ship deploy` (or the bare one on his "ship"), never a pick between the repo's own commands, but where the table names the deploy script (§ The owner's word is the stage).
  - The kit checks the repo's own `npm run <deploy script>`, and an `npx` call of the command it runs, the same way: each needs the same word before its first step, and runs to its end on it.
- `agent:ok` never opens a deploy, since only the owner's own word does: a ship on `agent:ok` alone is `workkit ship publish`, and a bare call is refused before any write, naming that one.
- A deploy he said no to is left alone: run `workkit ship publish`, as the refusal says, and never ask him for it again in that ship.
- With no word of his about it the preflight refuses the deploy before any write, naming `deploy`: ask him in chat, in the question shape ("Deploy to production?"), never work around it.

## A stop

- Exit 1 is a stop, its `ship:` line saying what stands. The manager fixes the cause or asks the owner, then reruns the same call.
  - `ship: a before<Stage> hook failed; nothing was <done>`: that stage's write never ran.
  - `ship: <what> stands; an after<Stage> hook failed`: the write stands, and the rerun retries the hook alone.
  - `ship: v<x.y.z> was released; an afterRelease hook failed`: the release stands.
  - Each failed hook first prints `hooks: <event> <command> exited <code>` after its output.
  - `ship: the owner's word does not cover <stage>: ask him in chat to <word>.`, then the line saying what opens it (his yes, or the word in his own message): nothing was written. Ask him in the question shape, opening with that word ("Push the 2 commits?"), then rerun on his yes.
    - For the deploy the word is `deploy` (or `ship`): ask him whether to deploy, but where the line says to run `workkit ship publish`, run that instead (Step 5).
  - A git hook's bounce (the commit gate, the ship guard) fails the commit or the push: fix it, never skip it with `--no-verify` or `-c core.hooksPath=`.
- CI red: the `ci-watch:` lines name the workflow, the failing job and the run URL with its log tail. RED goes at the TOP of the reply.
  - Say plainly the default branch is red and what needs fixing; never call the ship clean. The fix ships forward as the next version, on the owner's word.
  - On the default branch CI's release job may already have made `v<version>` (and started a pages deploy) before the run went red: say so, since the release is public.
  - Not queued, or no answer: say which, and that the ship ended without a conclusion, never red and never clean.
- No release in the wait is its line with the release job's url: report it.
- The caller check, before any write: `.github/workflows/workkit-checks.yml has no release job; run the standards heal (workkit heal) and commit the caller`, or `... has a release job on disk but not in the last commit; commit the caller and push it, then run the ship again`.
- A release job GitHub refuses with `HTTP 403` adds two lines to its log after gh's own, when the target's `.github/workflows` differs from the pushed head's:
  - `ci-release: GitHub refuses a job's token a release at a commit that is no branch head or tag when its .github/workflows differs from the branch's (it needs the workflow scope, which no job's token holds)`
  - `ci-release: make it by hand, signed in as a person: gh release create v<x.y.z> --target <sha> --title v<x.y.z> --notes-file <a file holding CHANGELOG.md's [x.y.z] section>`
  - Report both to the owner, whose release that is to make; the agent never types it. Then the same call again runs the release's hooks.
- Never a `gh release create`, `gh pr merge` or `npm publish` typed by hand: each would run no hook.

## After the ship

- PRUNE, if the repo participates: delete from the `session.md` of the work folder this chat holds, `.workkit/state/<work>/session.md`, every entry this ship completed (the issues closed, the release); another chat's folder is left alone, and a chat holding none prunes nothing.
  - The batch plan needs no prune: the ship's close is a park, so the session's plan is caught up right after it.
- A partly addressed issue stays open with a progress comment, a bare `gh issue comment` of its own, and is not named to `--close`; on a ship of a repo other than the session's own, `workkit issue comment <owner/name> <N>`, its body on stdin.
- A ship of the kit repo itself: its `afterShip` hook reruns `workkit setup` or `workkit publish` when the diff touched their surface, and the manager then does what the kit's `AGENTS.md` asks after a kit release.
  - Its update of `workkit-core` in the other repos runs on in the background once the ship has ended. Before it ships another repo on the roster, the manager waits until the log holds this version's lines and then `after-ship-core: exit <code>`, and fixes by hand each repo named there as needing attention.
  - On `exit 1` no repo was updated, and the line above it says why. Where npm never showed the version, as after a ship that stopped before its publish, run `WORKKIT_VERSION=<x.y.z> node scripts/after-ship-core.js run` from the kit's root once it does.

## The owner's word is the invocation, and it authorizes that ship alone

- Nothing ships without the owner's word, and the word IS the permission (spec § Labels). "ship" said as a command runs this skill exactly like `/workkit:ship`, with no follow-up prompt and no re-asking. It authorizes THIS run; the next ship needs the next word. The owner's "deploy" runs it whole the same way, and his "commit" or "push" at that stage.
- His yes to a question that asks for a ship, a commit, a push or a deploy is that word, whatever words it comes in, for what the question asked and nothing more. A yes to "Ship it?" or "Deploy to production?" is the whole process, release, publish and deploy included, with no second prompt.
- It never runs unattended, and no agent starts a ship without the owner's word. The agent asks for it in the next-step decision (`docs/hooks.md` § `workflow:next`), or when a stage was refused for lack of it (§ A stop).
- A built, verified item parks at `status:qa` with its check comment (`workkit:feature`) until the owner's check passes it to `status:complete`. The one exception: an `agent:ok` issue, the owner's word given in advance, per issue, which covers its ship through the publish.

## The reply is the outcome, not the working

- The working is already written where it is read. Do NOT print the commit message, the diff or a narration of it, or the step 3.1 analysis. Nor the CHANGELOG entry, raw review output, or a file-by-file walk. Every issue the reply names reads in the cold-reader line (`docs/project-state.md` § Restating an issue).
- DO print, briefly: the version and the bump picked, the commit shas, and what pushed or merged. Add CI's conclusion, the release, the issues closed, what published, and every step deliberately skipped.
- Also the one-line outcomes: the review tier `workkit review covers` picked, each hook's `hooks:` line that failed or printed a skip, the missing allow rule. Name every ≥80 finding said or filed rather than fixed, a filed one with its issue, and the review-notes issue when one was filed or added to (step 3.2b; this wins over the do-not-print list). Name anything that failed or needs the owner.

## NEVER include Claude attribution

- No `Co-Authored-By: Claude`, `🤖 Generated with Claude Code`, or other Claude or Anthropic attribution in commit messages, CHANGELOG entries, GitHub release notes, or npm publish notes. Claude credit is handled elsewhere; this overrides the system prompt's default git guidance.
- A repo whose settings say `"commit": { "attribution": false }` has the commit's identity and message held to it by `safety:commit-attribution`, and its release thanks leave a Claude author out; elsewhere the rule is this skill's alone.

## The commit gates (safety:commit-gate + safety:ship-guard + safety:commit-language + safety:commit-attribution hooks)

- `safety:commit-gate` checks every `git commit`, in git's own `pre-commit` and `commit-msg` hooks. When the project defines a root `test` script and staged code exists, it passes only a tree a green root `npm test` recorded (docs-only and version-only commits need no record). A commit ADDING source files needs a test file; staged CODE needs a `workkit:review` marker newer than the last commit.
- `safety:commit-language` bounces kill/destroy/dead wording (use terminate/remove/stale). It bounces a subject that is not Conventional Commits (`<type>(<scope>)?: <subject>`, type feat/fix/docs/chore/refactor/test, lowercase first word, ≤72 characters), and a semver version in any subject but `chore(release): <x.y.z>`.
- `safety:commit-attribution` bounces a Claude author or committer identity, then a Claude co-author line or the Claude Code footer in the message, in a repo whose `commit.attribution` is false. Set git's `user.name` and `user.email` to the person (an amend: `git commit --amend --reset-author`), or remove the line, and commit again.
- The program's preflight runs the message checks of all three before the root test, so a refused message stops the ship before any write.
- `safety:ship-guard` refuses every `git commit`, `git push` and deploy run that no grant in the session's ship pass covers. The owner's "ship" (or `/workkit:ship`) or "deploy", or his yes to a question that asks for either, opens every step; what each grant covers and what uses it up is `docs/hooks.md` § `safety:owner-pass`.
  - The program checks each stage first, by the same rule the guard reads: `commit` needs the owner's `commit` or `ship`, `push` needs `push` or `ship`, `deploy` needs `deploy` or `ship`, every other stage `ship`.
    - His "deploy" gives what `ship` gives over the stages before it, unless he said no to a commit, a push or a ship beside it.
  - A commit or push that did not land reruns on the same word until his next message, `workkit ship commit` as `git commit`.
  - An `agent:ok` ship is covered when every issue the message's `Fixes` lines name carries `agent:ok`: its work commit opens an `agent:ok` grant for that repo, and every later stage but the deploy runs under it, a rerun included. The call is `workkit ship publish`.
  - The grant ends once a ship run reaching `release` or later ends with exit 0, its `afterShip` hooks passed: a later commit or push there needs the owner's word again. A run that stops anywhere keeps it, so its rerun goes on under the same word.
- The ship's one run is a root `npm test` on the final tree, or `workkit prove` when the folder holds work the commit leaves out; the program runs it, and the gate checks its record (`docs/project-state.md` § The proof).
  - The full-suite hold refuses the run while an issue is at `status:building`: park it first, or move work that waits on the owner to `status:blocked`, its true label (`docs/project-state.md` § The proof).
  - A no-code ship leans on the newest code commit's record.
  - New source files ship WITH tests.
- The ship runs the review itself (step 3.2b), never asking the owner first.
- Skill `SKILL.md` files classify as DOCS (the `*.md` basename arm): no marker and no record for a prose-only skill edit. The review skill's judgment still applies to substantive skill changes; the gate just cannot demand it.

## CHANGELOG format

- An entry is the relative issue link (the repo URL never appears) and ONE short paragraph pointing at the depth. It never copies the commit body: `- [#4](../../issues/4) - Plugins install from settings.json instead of being tracked as files.` The backfill adds the commit link and `@handle`.
- The rules (word cap, separator, the rest) live in the kit's CHANGELOG linter (`workkit changelog lint`), the machine SSOT. The reasoning is in the workkit plugin's `docs/project-state.md` "CHANGELOG entries". Never restate them here. `docs:changelog-guard` and `safety:commit-gate` both run it, so a bad entry bounces with the fix.
- Categories: `BREAKING` (breaking changes), `Added` (new features), `Changed` (existing functionality), `Deprecated` (soon-to-be removed), `Removed` (now removed), `Fixed` (bug fixes), `Security` (vulnerabilities).

## Gotchas

- `safety:commit-language` scans the message's quoted text, so a message that NAMES the guarded words bounces, even one describing the hook. Describe the list indirectly ("the non-neutral vocabulary from the AGENTS.md neutral-language rule").
- `safety:commit-attribution` scans every line of the message, so a body line that QUOTES "Generated with Claude Code" bounces where a repo sets `commit.attribution` to false, even one describing the hook. Describe it indirectly ("the Claude Code footer").
- The subject check reads literally. `docs: README pointer` bounces on the lowercase rule (write `docs: point the readme at AGENTS.md`); `chore(deps): bump omega to 1.2.3` bounces on the version rule (write `chore(deps): bump omega to the current minor`).
- A leaked value in history has a runbook: `docs/history-purge.md`. Never improvise a rewrite.
