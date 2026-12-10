---
name: ship
description: Ship a release, commit (or PR), bump the version, publish, create the GitHub release, run the deploy, and run each step's hooks the repo declares; the owner's "commit" and "push" take its handoff with a shorter reach. - Use when the OWNER commands a ship, a commit or a push, by /workkit:ship or the word in their own message ("ship it", "ship this", "commit", "commit and push", "push"). A passing mention ("we can ship later") is not it; no agent starts a ship without the owner's word, and a worker runs one only from the manager's ship brief.
allowed-tools: Bash(workkit ship commit *), Bash(workkit ship push *), Bash(workkit ship close *), Bash(workkit review *), Bash(workkit publish *), Bash(workkit prove *), Bash(workkit setup *), Bash(workkit public close *), Bash(workkit issue *)
user-invocable: true
---
# Ship a Release
- Autonomous ship pipeline: read the config, pick the bump, then run every step deterministically, with no round-based questions.

## The handoff

- The manager settles everything that needs the owner or other agents, then hands every remaining step to ONE `workkit:worker`, whose report is the ship report.
  - The handoff's shape is `docs/agents.md` § File-handoff convention; this section holds the ship's own facts.
- The manager's steps run in the main chat, in this file's order, each marked where it sits:
  - it parses the invocation (§ Invocation args) and picks the repo (Step 0);
  - it passes the named qa items from the owner's sentence (Step 0c);
  - it settles the bump, asking only for a major (Step 1);
  - it runs the prepare step and the doc parity edits (Step 2, Step 3 items 1 and 2), so the review reads the final diff;
  - it runs the review panel and its fixes (Step 3 item 2b);
  - it settles the deploy answer up front when the root `package.json` has `scripts.deploy` or `scripts.release` and the invocation does not settle it (Step 6's question).
- Every other step is the worker's, its brief from `briefs/ship-worker.md`.
  - The brief carries the repo, the owner's sentence word for word, the bump, the file scope, the opt-outs, the deploy answer and the issues the ship closes.
  - It also carries the review tier Step 3 item 2b ran, `light` or `full`, for the marker retouch (§ The commit gates).
  - Its `Reach` line says how far the worker goes: a commit and a push are this handoff with a shorter reach.
  - At a shorter reach the manager fills `Bump` and `Deploy` with the words that this reach has none, and `Review` with the tier or, on a `push`, with none.

| Reach | The owner's word | The manager's steps | The worker's last step |
|---|---|---|---|
| `ship` | "ship", `/workkit:ship` | every step above | Step 8 |
| `commit` | "commit" | every step above but the bump and the deploy question; Step 0c names the `Fixes` lines: whatever the qa or complete stage, a pass is never asked for, and Step 0c says what an item still at `status:building` holds | the commit (Step 3 item 5), the root `npm test` before it |
| `commit and push` | "commit and push" | the same as `commit` | the close (Step 3 item 6), after the work commit's push and its CI watch (§ Watching a push's CI run) |
| `push` | "push" | the repo (Step 0) alone | the close (Step 3 item 6), after the push of the commits already made and its CI watch |

- What each reach leaves out:
  - no reach but `ship` writes a release commit, takes the pull request path (Step 3 item 5), cuts, publishes, deploys or ends the ship (Steps 4 to 8);
  - `commit` pushes and closes nothing;
  - `push` reads no diff, and stages, commits and reviews nothing.
- The worker reads this file as a file, since it has no Skill tool, and runs every step not marked the manager's, in order, starting at Step 3 item 3 (a `push` at the push, below), through its reach's last step.
  - At the reaches that commit, Step 0b's config read and Step 3's opening diff read run on both sides: the manager reads them for its steps, and the worker reads them again for its own, a `ship`'s no-commit path included.
  - The `push` worker starts at the push: it pushes the commits already made, watches the run as Step 3 item 5 says for a shorter reach, then runs the close for the issues their `Fixes` lines name. With nothing to push it says so and ends.
  - It never asks, never spawns, and never widens what the brief settled.
  - It stops with `BLOCKED`, naming the step and its output, wherever a step sends something back to the owner:
    - a red CI, a refused release, a refused commit or push, an unproved item, a refused plan or check;
    - a prompt nobody answered, a frozen root run, a hook's bounce no step says how to fix;
    - a call Claude Code refused, a pull request's merge among them (Step 3 item 5);
    - `workkit ship commit`, `push` or `close` refusing a repo that has not opted in (its line naming `workkit enable`): nothing else commits, pushes or closes there, and the owner joins the repo or makes that write outside the kit;
    - a failed ship hook (§ A failed ship hook).
  - The manager decides or asks the owner, then resumes the same worker.

### A failed ship hook

- Every ship verb that runs the repo's hooks (`docs/project-state.md` § The model, the `hooks` bullet) exits 1 when one fails, after the hook's `ship-hooks: <event> <command> exited <code>` line, on its own line:
  - `ship-commit: <sha> was committed; an afterCommit hook failed`, the commit standing;
  - `ship-push: <full sha> was pushed to origin/<branch>; an afterPush hook failed`, the push standing, the verb's last line still naming what it pushed;
  - `release: a beforeRelease hook failed; nothing was written.`;
  - `ship-cut: v<version> was released; an afterRelease hook failed`, the release standing;
  - `publish-plan: a beforePublish hook failed; nothing was published.`, or `publish-plan: <N> published; an afterPublish hook failed.`, what published standing;
  - `ship-deploy: a beforeDeploy hook failed, so nothing was deployed`, or `ship-deploy: the deploy ran; an afterDeploy hook failed`, the deploy standing;
  - `ship-end: an afterShip hook failed`, the whole ship standing.
- The worker stops there with `BLOCKED` and runs nothing past it. Its report names:
  - the step and the verb's line above;
  - the hook's `ship-hooks:` lines with the command's output tail;
  - what already stands: the pushed work commit before a `beforeRelease`, the release and the publish before a `beforeDeploy`.
- The manager fixes the cause or asks the owner, then resumes the same worker:
  - after a before-hook, the worker reruns the same step, which runs its before-hooks again;
  - after an after-hook, it goes on at the next step; `workkit ship cut` and `workkit ship end` may be rerun first to rerun theirs, both safe to rerun;
  - a failed `afterCommit`, `afterPush`, `afterPublish` or `afterDeploy` hook is never rerun by rerunning its step (a commit or push cannot be remade; a rerun publish or deploy would publish or deploy again), so the manager runs its command by hand when the owner wants it.
- The owner's word reaches the worker: its Bash calls carry the main session's id, so git's hooks read the same ship pass, its `commit` or `push` grant read as its `ship` grant is (§ The commit gates).
- The worker's writes run through the kit's verbs, which keep their rules from `COMMANDS` (§ The kit's verbs run as one call): `workkit ship deploy` still asks, and `workkit prove` prompts.
  - The kit keeps no git, gh or npm rule, so every other call is judged by Claude Code as any command is: the checker in auto mode, a prompt otherwise.
- The manager relays the worker's report in the shape § The reply is the outcome names.
- Lines an `afterRelease` hook printed for the manager (`workkit ship consumers`' block, or a repo's own) ride in the worker's report whole, in their own `For the manager` section; the worker acts on none of them.
  - After the relay the manager acts on them: it checks each consumer against each entry, makes the fixes, or asks the owner where a fix needs his word.

## Invocation args

- The manager's step (§ The handoff): the brief carries what it settled.
- Parse the invocation text BEFORE anything else. When args resolve every decision, ask NOTHING and run the full pipeline. Otherwise it asks two questions only: which repo (Step 0) and a major bump (Step 1). The deploy confirmation (Step 6) is a gate, not a question, and only `deploy` in the args skips it, never Claude Code's own prompt at the call.
- Reach: the owner's "commit", "commit and push" or "push" is that reach, and every other ship word is `ship` (§ The handoff).
- Bump: `patch` / `minor` / `major` uses that bump. An explicit version (`1.0.0`, `v1.0.0`) bumps to exactly it, a major included. `skip` / `no bump` skips the bump. A bump given here is never asked about.
- File scope: `all` / `everything` stages the whole tree (`git add -A`), the DEFAULT. Explicit paths or globs (`src/` `docs/`) stage ONLY those. A description ("just the prompt changes", "only the route files") stages only the matching files.
  - A pending `.github/workflows/workkit-checks.yml` is staged too, whatever the scope (Step 3 item 5's caller rule).
- Opt out:
  - `no deploy` / `skip deploy` skips deploy without asking.
  - `no publish` / `skip publish` is the only way to skip publish.
  - `no prepare` skips prepare even if `scripts.prepare` exists.
  - `no release` skips the GitHub release, and the release commit's body is the one trailer line `Release: none`, so CI's release job makes none and a later cut never waits for it.
  - `no changelog` skips the CHANGELOG update.
- Opt in: `deploy` skips Step 6's question only; Claude Code's own prompt at `workkit ship deploy` still comes (Step 6). `pr` ships through a pull request (branch, checks, merge commit) instead of the default direct commit; a cloud session always does. `publish` changes nothing: ship means publish.

| Invocation | Bump | Files | Overrides |
|---|---|---|---|
| `/ship` | picked from the diff (ask only if major) | all | none |
| `/ship publish 1.0.0` | exactly 1.0.0 | all | none (`publish` changes nothing) |
| `/ship minor no deploy` | minor | all | skip deploy (no prompt) |
| `/ship src/ docs/` | picked from the diff | only those paths | none |
| `/ship major deploy` | major | all | deploy to production |
| `/ship skip` on a clean tree | none | none | the no-commit path (Step 3's opening): watch the newest work commit, run the cut (its wait, then the afterRelease hooks), publish where npm lacks it, end the ship (Step 8) |
| `ship all items in qa`, `ship 210 211` | picked from the diff | all | the sentence passes the named qa items first (Step 0c) |
| `ship` with nothing at `status:complete` | none | none | nothing commits, Step 0c says so, then the no-commit path |
| `commit` or `commit and push` with nothing at `status:complete` | none | all | the tree commits with no `Fixes` line, every qa item riding as code only and no pass asked for; Step 0c says what an item still at `status:building` holds |

## The kit's verbs run as one call

- Every `workkit` verb is ONE Bash call, `cd <repo root> && workkit <verb> <args>`, in the main chat and in a worker alike (a `cd` into the folder the call is already in changes nothing).
  - Its rule comes from the kit's one list, `COMMANDS` (`workflow/workkit/command-list.js`), and `workkit setup` keeps it in the global settings: an allow rule for each verb a ship runs, `workkit ship end` included, but two. `workkit ship deploy` has an ask rule, so it prompts (Step 6); `workkit prove` has none, and this skill's `allowed-tools` grants it.
  - A `cd` into a working directory is read-only and the verb meets its rule, so the call resolves on the rules, in auto mode and from a worker too. The repo must be one of the session's working directories: a `cd` outside them asks.
  - This skill's `allowed-tools` names kit commands alone, no git, gh or npm entry, and never `workkit ship deploy`: no grant here can stand above the deploy's ask rule.
  - Nothing else goes in the call: no pipe, no redirect, no trailing `; echo`, no variable prefix, no command substitution, since each is another part no rule covers. The one addition is `workkit ship commit`'s message as a quoted here-doc (Step 3 item 4); the second is a `workkit issue` body or closing comment, the same way (`docs/project-state.md` § Labels).
- A refused verb is first checked for its shape: one run with more than the `cd`, the verb and, for `workkit ship commit` or `workkit issue`, its here-doc is retried as one call of just those. Only a refused call of that shape is reported, with the allow line `workkit doctor` names; the command is never handed to the owner to run.
- Each step but `watch` also writes its run, plain, to `ship-<step>.log` in the repo's log folder (`.workkit/logs/` unless `logs.dir` names another: `docs/project-state.md` § The model, its logs bullet).
  - The log exists once the step has ended, and its last line is `workkit ship <step>: exit <code>`; a call cut off before that has no log of this run to read, only the last run's or none.
  - At a terminal every step that runs hooks (`commit`, `push`, `release`, `cut`, `publish`, `deploy`, `end`) keeps the terminal for the hooks, npm's one-time password and the deploy script, and its log holds one note line and the closing line; away from a terminal (an agent's call) they are logged whole.

## Step 0: Resolve target project

- The manager's step (§ The handoff): the worker works in the brief's repo.
- Decide WHICH project ships BEFORE reading any config: a session often touches several repos (a framework AND a consumer). The user named one ("BEM", "optiic", a repo name, a path): target it.
- Otherwise check the session: the primary and additional working directories, and repos you ran `git` in, edited, or `cd`'d into. Several repos with uncommitted changes or edits: ASK which one. Never guess: the wrong repo is hard to reverse. One repo, or a clear intent: proceed without asking. Then `cd` into its root (or the right subdirectory, like `functions/`).

## Step 0b: Read project config

- Read `package.json` once with the `Read` tool, NEVER a shell command (`node -e`, `cat`, `jq`, `grep`). Extract `version`, `name`, `private`, and whether `scripts.prepare` and `scripts.deploy` or `scripts.release` exist. Run `git log --oneline -5` for the commit style.

## Step 0c: What this ship carries (the pass and the proof call)

- The manager's step (§ The handoff): the brief names the issues the ship closes.
- It holds at every reach that commits: a `commit` or `commit and push` names the `Fixes` lines a ship would (its commit, below).
- A ship finishes items that PASSED their check, so it reads from `status:complete` (spec § the qa stage). If the repo participates, run `workkit ship items`: one line per qa or complete item, `<stage> #<N> <proved|unproved> <title>`, the proof call already read. Exit 1 (its `ship-items:` line): stop and report it.
- The ship sentence may name qa items ("ship all items in qa", "all items in qa are complete, ship", "ship 210 211"): that sentence IS their pass.
  - Move the named `proved` items with ONE `gh issue edit <N> <M> ... --remove-label status:qa --add-label status:complete`.
  - Then comment on each `QA passed by @<login>, <date>: "<the sentence>"`, then ship them as complete.
  - On a ship of a repo other than the session's own, the flip is `workkit issue edit <owner/name> <N> <M> ... --remove-label status:qa --add-label status:complete` and each comment `workkit issue comment <owner/name> <N>`, its body on stdin, each run as `docs/project-state.md` § Labels gives a ship's writes.
  - Never a question, never an item the sentence did not name.
- At a `ship`, nothing at `status:complete` after that, in a participating repo: nothing commits.
  - Say so, each waiting qa item in the cold-reader line.
  - Skip Steps 1 to 3 and take the no-commit path Step 3's opening names, whatever the tree holds.
  - Step 5 still publishes a version npm lacks (a rerun after a crash mid-publish, or `/ship skip` on a clean tree).
- At a `commit` or `commit and push` the run goes on to the commit whatever the qa or complete stage of its items: a shorter reach never takes the no-commit path (no watch, no cut, no publish).
  - Each `status:complete` item takes its `Fixes` line; every qa, unproved or still-open item rides as code only (the bullet below), listed in the reply in the cold-reader line.
  - With nothing complete the message carries no `Fixes` line and describes the work itself, and no close runs.
  - An item still at `status:building` holds the root run until it parks or, waiting on the owner, moves to `status:blocked`: the full-suite hold refuses it (§ The commit gates).
- A pass is never asked for to unblock a commit: the commit lists what rides as code only, and the pass stays the owner's to give when the owner chooses.
  - `status:complete` is never granted past the sentence: the verdict is the owner's, like `agent:ok`.
- A qa item the sentence did not name is not the ship's to close. Its code sits in the same tree, so it rides the commit as code only: no `#N` for it anywhere in the message (commit-gate check 7), its `[Unreleased]` entry kept through the release move, the close skips it, its labels untouched. The reply lists it in the cold-reader line (`docs/project-state.md` § Restating an issue).
- The proof call is a report, not a question. An `unproved` item (no comment line starting `Proof:`) was never recorded as built at every layer (spec § The proof), and a spoken pass can reach `complete` with nothing written. It is HELD: listed the same way, riding as code only. None: say nothing.
- The fix for a hold is a RE-PARK. The building agent runs the layers it has a surface on and comments the `Proof:` line. Then the item is checked again. The hold is mechanical: `safety:proof-guard` bounces the flip to `status:complete` and the close. `safety:commit-gate` check 6 bounces the `Fixes #N` trailer. Never invent a `Proof:` line for the owner (spec § The pass).

## Step 1: Pick the bump type (ask ONLY for major)

- The manager's step (§ The handoff): the brief carries the bump.
- No bump in the args: PICK it from the session's changes. **patch**: bug fixes, config changes, prompt tweaks, dependency bumps, internal refactors. **minor**: new features, endpoints, commands, capabilities.
- **major** is never assumed. When the analysis says the change breaks consumers, ask in the question shape (`skills/interview/SKILL.md` § How questions are asked): `a.` **Major** (X.0.0), the recommended one, `b.` **Minor** (0.X.0), `c.` **Skip** (no bump). No other bump question is ever asked.

## Step 2: Prepare (if applicable)

- The manager's step (§ The handoff): it runs before the review panel.
- If `scripts.prepare` exists, run `npm run prepare` BEFORE the diff analysis. Its outputs (compiled files, configs, fetched data) must land for the commit and tarball. It fails: surface the error and STOP. Never run `scripts.setup`: it provisions a machine, not a release; codegen belongs in `prepare`. No test step here: Step 3 item 5 proves the final tree.

## Step 3: Analyze, commit, and push

- Run `git status` and `git diff HEAD` now, after prepare, so generated changes show.
- Any change runs the step: session work, untracked files, or the bump itself.
- Two entries take the no-commit path, at the `ship` reach alone: a clean tree AND a skipped bump, or Step 0c with nothing at `status:complete`; a `commit` or `commit and push` with nothing complete commits the tree (Step 0c).
  - It skips items 1 to 7 and stages nothing.
  - CI may skip a release commit, so it watches the newest commit that is not one.
  - Read its sha with `git log -1 --format=%H --invert-grep --grep='^chore(release)'`, then pass it to `workkit ship watch <sha>` as text.
  - On exit 0 it always runs Step 4's cut for the tree's version, released or not.
    - A release already there passes the wait at once, so the afterRelease hooks a stopped ship never ran run now.
    - An afterRelease hook is idempotent by the kit's rule: `docs/project-state.md` § The model.
  - For a version whose release commit carries `Release: none`, the cut prints one line and exits 0, with no wait and no hook.
  - It then runs Step 5: it publishes the tree's version where npm lacks it, or says in one line that every package is out, or "Nothing to ship" when no line publishes.
  - It ENDS with Step 8 for the tree's version, skipping Steps 6 and 7.

1. **Analyze**: review the diff and session context for what changed and why.
   - The manager's step (§ The handoff).

2. **Doc parity**: find behavior changes in the diff (new commands, flags, env vars, changed defaults, new patterns). Document any undocumented one in README.md, AGENTS.md or docs/*.md, in the same commit. Skip for internal refactors, test-only changes, and config or prompt tweaks with no user-facing impact.
   - The manager's step (§ The handoff): it runs before the review panel.

- 2b. **Review, every ship**: run `workkit:review` on the whole ship diff, before any commit this ship makes.
   - The manager's step (§ The handoff): it runs before the handoff, and the worker skips it.
   - `workkit review covers` picks the tier: `covered` (exit 0) runs `workkit:review light`, anything else `workkit:review full`.
   - It runs EVERY time: an earlier review, a docs-only diff, or a covering marker exempts nothing; the marker only picks the tier.
     - Only an EMPTY diff (a release-only ship) skips it, in one line.
     - An unfixed finding (any ≥80; under 80, past a few lines) is said or filed per the fix-or-file rule (`docs/project-state.md` § How big is one issue), never dropped.
   - A filed finding under 80 goes on ONE issue per ship, `review notes from the <version-or-commit> ship`.
     - Search open titles; add to one found; `safety:findings-guard` bounces the create while `findings.file` is off, unless a `file` grant from the owner's order covers it, one create per grant (`docs/hooks.md` § `safety:owner-pass`).
     - It is a checklist line each with score and file:line, at `status:backlog` + `priority:low` + `type:enhancement`, never `status:inbox`.
     - No repo or session file holds the notes.
   - `covered` means the diff is not empty and no path in it (modified, staged, untracked, deleted) changed after the last full-panel review the review marker records.
     - The full-panel time is written by a full panel or its fix round's retouch: that makes the batch panel's review the ship's.
     - The ship diff is the widest view of the wave, so it catches drift no single brief could name.
     - The marker's file time, a review of either tier, stays the gate's check for ordinary code commits.

3. **CHANGELOG**: add the entry under `[Unreleased]` (§ CHANGELOG format). The release commit moves it to a version section, never the work commit.

4. **Commit message**: Conventional Commits, types feat/fix/docs/chore/refactor/test; subject lowercase, imperative, ≤72 chars; no version numbers in ordinary commits.
   - Write it straight into the commit, never printed in chat first.
   - Add a `Fixes #N` line for every issue this ship completes, one issue per line.
     - GitHub closes each when the commit lands on the default branch.
     - A line naming two (`Fixes #1 #2`) closes only the first, so `safety:commit-gate` check 8 bounces it.
   - Always `workkit ship commit` with the message as a quoted here-doc on its stdin, one call (§ The kit's verbs run as one call):
   ```bash
   cd <repo root> && workkit ship commit <<'EOF'
   <type>(<scope>): <subject>

   <body: what and why, plain sentences>

   Fixes #<issue>
   Fixes #<another issue>
   EOF
   ```

5. **Commit: direct from a local session, one PR from a cloud session** (spec: the workkit plugin's `docs/project-state.md` "Queue semantics", the delivery bullet).
   - The run proves the FINAL tree, so it starts only after item 2b's scorer verdict and its fix round have landed and item 3's CHANGELOG entry is written, never while the review reads.
   - A shorter reach (`commit`, `commit and push`, `push`) opens no pull request, in a cloud session too: it takes the Direct steps its reach holds on the branch it is on.
     - A `commit` commits there and stops after the commit, before the push; a `commit and push` commits and pushes there; a `push` pushes there.
     - It watches the CI run only when the push lands on the default branch; anywhere else it says no run is expected and waits for none.
     - The PR path is the `ship` reach's.
   - A local session ships DIRECT, watched or not: the local gates already reviewed it.
     - It takes the PR path only on the owner's literal `pr`, or when the work sits on a branch with an open PR.
   - A cloud session (`CLAUDE_CODE_REMOTE=true`) always takes the PR path, from its own `claude/<name>` branch: the owner's "ship" is the ask the cloud platform needs before a PR.
   - **The checks caller**: a pending `.github/workflows/workkit-checks.yml` (changed, staged or untracked, as the standards heal leaves it) rides the work commit, whatever file scope the owner named.
     - When it is the only pending change (a release-only ship, or the cut's not-committed line in Step 4), it is its own commit (`workkit ship commit`), pushed (`workkit ship push`) before any release commit.
     - The commit gate passes a commit that holds only the heal's caller.
     - GitHub refuses the release job a release commit that sits below a later caller commit, so the release step refuses while the caller is pending.
   - **Direct**: stage (`git add -A`, or the named paths plus a pending caller, per the caller rule above), then check that the index equals the disk, untracked files included.
     - The check: `git diff --quiet` exits 0 AND `git ls-files --others --exclude-standard` prints nothing.
     - Both hold: run `npm test` at the repo root once on the final tree (detached through npm's script shell, `workflow/script-shell.js`; a cut-off call reads `suite.log` in the repo's log folder, `docs/project-state.md` § The model, its logs bullet).
       - The worker keeps it in the foreground and watches it per the worker's half of `docs/agents.md` § Watching a run.
     - Either fails: the folder holds work the commit leaves out, so run `workkit prove` once instead, never the whole-folder run, which cannot satisfy the gate in that state.
     - Then `workkit ship commit` (item 4), which hands git no flag of the caller's: a git hook's bounce is fixed, never skipped.
     - Every `workkit ship commit` that commits runs the repo's afterCommit hooks after its `ship-commit: committed <sha>` line, and every `workkit ship push` that pushes runs its afterPush hooks: the work, caller and release commits and their pushes each run theirs, at every reach; one that fails is a stop (§ A failed ship hook).
     - A `commit` reach stops here, after the commit and before the push.
     - Every other reach pushes the work commit with `workkit ship push`, BEFORE any release commit. The backfill maps each `@handle` through the GitHub API, which cannot see an unpushed sha.
     - Watch its CI run on the sha the push printed.
   - **PR**: the same stage, check and run first (the check the Direct bullet names: the root `npm test` when it holds, `workkit prove` otherwise).
     - Resolve the default branch (`gh api repos/{owner}/{repo} -q .default_branch`, not always `main`; it answers on a machine and in the cloud).
     - A cloud session stays on its `claude/<name>` branch; a local one on the default branch branches `issue/<N>-slug` (no issue: `ship/<slug>`), and on a work branch stays.
     - Commit there with `workkit ship commit` (the same local gates run) and push with `workkit ship push`, which sets the branch's upstream, BEFORE the release commit, for the backfill the Direct bullet names.
     - The release commit, the next bullet, then pushes to the same branch: ONE PR carries both, so nothing pushes to the default branch directly.
   - **Release commit** (either path, unless the bump is skipped): compute the version, then ONE command, `workkit ship release <x.y.z> [--keep <N,M>]`, Step 0c's open items as `--keep`.
     - Never a bare `npm version`, which commits and tags; the release step runs it with `--no-git-tag-version` itself.
     - `safety:release-taken` bounces the commit when npm or a GitHub release already holds the version, so a taken number surfaces here, not at the publish.
     - A pending caller stops it, exit 1, under `--dry-run` too: `release: changes to .github/workflows/workkit-checks.yml are not committed; commit the caller before the release commit; nothing was written.`
       - Commit and push the caller (the caller rule above), then run the release step again.
     - Once every check passes, before any write, it runs the repo's beforeRelease hooks (none under `--dry-run`); one failing is `release: a beforeRelease hook failed; nothing was written.`, exit 1, a stop (§ A failed ship hook).
   - It sets `version` in each version file carrying one.
     - npm sets it in `package.json`, in each lockstep workspace package's and in `package-lock.json`, and the step sets `.claude-plugin/plugin.json`'s by text.
     - It then backfills each entry's commit link, and moves `[Unreleased]` into `[<x.y.z>] - <date>`, the kept entries staying.
     - A moved entry links to its `Fixes #N` commits, else to the commit that wrote its `[Unreleased]` line (a code-only item's code rode it) once its issue is passed or closed; one with neither, or not passed, refuses the release, naming it.
   - Commit `chore(release): <x.y.z>` with `workkit ship commit`, its body the `Release: none` line on a `no release` ship.
     - Any other trailer goes in that same paragraph, no blank line between: git reads only the last one.
     - Push it with `workkit ship push`: on the PR path to the PR's branch, before the PR opens; on the direct path straight to the default branch while the work watch runs.
     - It changes only the CHANGELOG, the version files (a workspace package's `package.json` included) and `package-lock.json`, staged with them.
     - On the direct path CI skips that push's suite when its every change is the CHANGELOG or a version stamp (the installed caller, in the kit's own repo as in every other), so never watch its sha.
     - Where CI runs on it (a dependency change in the lockfile), watch it once the work watch has printed its exit line.
     - That push also runs the caller's `release` job, which Step 4's cut waits for.
     - A release-only ship (a bump on a clean tree) pushes nothing CI runs the suite on, so it watches the way the no-commit path does: the newest commit that is not a release commit.
   - **PR, after the release commit**: `gh pr create`, its title the work commit's subject, its body ending with the `Fixes #N` lines.
     - It stays a bare call, judged by Claude Code as any command is.
     - Then `workkit ship watch <sha>` on the branch tip, the sha the last `workkit ship push` printed: the release commit's (the work commit's when the bump is skipped).
     - With no run on the push, it waits on the PR's run (§ Watching a push's CI run).
     - Fix a FAILING check on the branch and push again (`workkit ship push`), never merge around it, then watch the new tip.
   - Green: `gh pr merge <N> --merge --delete-branch --subject "<work subject> (#<N>)" --body "<the Fixes lines>"`.
     - The merge stays a bare call: Claude Code's auto mode blocks by default a merge no human approved, and no verb of the kit's skips that check.
     - A blocked merge is a worker's stop (§ The handoff): it reports `BLOCKED`, and the manager has the owner approve the merge or runs it in the main chat.
     - A merge commit, never a squash, so the shas the CHANGELOG's commit links name land on the default branch as they are.
     - A merge that leaves its branch says so in one line (a cloud session cannot delete one: `gh: merged #<N>; branch <name> left, this cloud session cannot delete branches`).
     - An AGENT never merges unasked: `agent:ok` authorizes the work, not the merge, so its PR stops at green and says so, and the owner's "ship" merges it.
   - Then check out the default branch and `git pull`, so Steps 4 to 8 run on the merge.
     - A cloud session instead stays on its `claude/<name>` branch and fast-forwards it to the merge (`git pull --ff-only origin <default>`).
     - The cloud pushes only to that branch, so a second ship in the session pushes there again.

6. **Close**: every issue this ship completes (Step 0c's `status:complete` items) ends closed, pointing at its CHANGELOG entry.
   - The close and the claim release are ONE call, `workkit ship close <version-or-sha> <N> <M> ...`, naming every issue the ship completes: the version on a bumped ship, else the work commit's sha.
     - Each named issue still open is closed with the shipped comment (`Shipped in v<x.y.z>: see CHANGELOG [<x.y.z>].`, or `Shipped in <sha7>: see CHANGELOG [Unreleased].`); one the trailer closed on landing is passed over.
     - Then ONE `gh issue edit` takes `status:complete,status:qa,status:building,agent:claimed` off every closed one; naming an absent label is harmless.
     - An issue whose close failed keeps its labels, and the verb exits 1 naming it with gh's line (a `safety:proof-guard` refusal among them): report it.
     - A trailer never touches labels; per the spec, the ship close ENDS the working stage.
   - A partly addressed issue stays open with a progress comment, a bare `gh issue comment` of its own, and is not named to the close; on a ship of a repo other than the session's own, `workkit issue comment <owner/name> <N>`, its body on stdin, run as `docs/project-state.md` § Labels gives a ship's writes.
   - A repo paired with a public issue repo (`public` in `.workkit/settings.json`) then closes the linked public issues: ONE `workkit public close <version> <N> <M> ...` naming every issue of the ship.
     - Each one whose body opens with a `Public:` line gets the close comment, its CHANGELOG entry as the summary, and is closed; the rest are skipped.
     - A warning line names a public issue left open: report it.
     - A ship with no version (the bump skipped) closes none and says so.
   - Then PRUNE, if the repo participates: delete from `.workkit/state/session.md` every entry this ship completed (the issues closed, the release cut).
     - Their facts now live in the CHANGELOG and the issues; the file is the next session's queue, not an archive.
     - The batch plan needs no prune: the ship's close is a park, so the session's plan is caught up right after it, and any plan missed then catches up at its session's next prompt refresh or `workkit batch` call. A catch-up drops each batch whose every issue is closed, and the batches behind it move up.

7. **Verify**: `git status` shows a clean tree, and `git log --oneline -2` shows the expected commits on the default branch (in a cloud session, on its `claude/<name>` branch at the merge).

## Watching a push's CI run

- A direct push is unchecked until CI runs, so the ship waits on it: `workkit ship watch <sha>`.
  - The sha is the one `workkit ship push` printed: the work commit's, or on the PR path the branch tip's, once the PR is open.
- It finds the runs (retrying over a minute), watches each, and answers by code (each code's lines: the plugin's `workflow/README.md`):
  - 0 green;
  - 1 red;
  - 3 not queued yet (a sha at the tip of a branch with an open PR waits for that PR's run first, when a workflow runs on `pull_request`);
  - 4 no answer;
  - 5 a watch already runs here.
- Steps 4 to 8 run only after `ci-watch: exit 0`; any other code ends the ship right there.
- That wait applies to every ship.
  - One that pushed a work commit watches it (on the PR path, the branch tip).
  - The no-commit path and a release-only ship watch the newest commit that is not a release commit.
- The watch runs detached and logs everything to `ci.log` in the repo's log folder (`docs/project-state.md` § The model, its logs bullet); its last `ci-watch: exit <code>` line is the answer.
  - A cut-off call leaves it running: read the log, never poll `gh`.
  - Exit 5 names the watched sha and the log; never start a second: wait for its exit line, record it, then watch the next sha (that call truncates the log).
  - Ctrl-C ends it with 130.
- Green: one line in the reply.
- Not queued, or no answer: say which, and that the ship ended without a conclusion, never red and never clean.
  - It ends with no cut, no publish and no end (the release CI makes on the release commit's push may already stand).
  - Once CI is green, a later `/ship skip` on the clean tree cuts (running the afterRelease hooks) and publishes.
- On the direct path the work commit's run is the ship's CI conclusion and the one that lints the `[Unreleased]` entries.
  - A release commit never waits on it (Step 3 item 5).
- On the PR path the conclusion is the PR's run on the branch tip.
- Either way the GitHub release (Step 4) targets the release sha.
- RED goes at the TOP of the reply: the workflow, the failing job and the run URL the script printed, with its log tail.
  - Say plainly the default branch is red and what needs fixing; never call the ship clean.
  - Red also STOPS the pipeline (no Steps 4 to 8); fix it and continue only on the owner's word.
  - On the direct path CI's release job may already have published `v<version>` (and started a pages deploy) before the run went red: say so, since the release is public.
  - The fix ships forward as the next version.
  - The local gate proved the suite on THIS machine; red CI is that proof failing elsewhere.

## Step 4: GitHub release (automatic)

- Wait on the ship's CI watch: this step runs after `ci-watch: exit 0`, never before it (on the PR path, after the merge too).
- Every bump, public or private, no question, no visibility check: bookkeeping like `chore(release)`. Only outward publishing (Steps 5, 6) is gated.
- Run `workkit ship cut <version>` as one call (§ The kit's verbs run as one call) from the repo root on the default branch (a cloud session's `claude/<name>` branch at the merge).
- Only `no release` skips this step: a version whose release commit carries `Release: none` makes the cut print one line and exit 0, with no wait and no hook.
- CI makes the release, never the cut, the same on a machine and in a cloud session.
  - The repo's `workkit-checks.yml` `release` job creates `v<version>` once the release commit reaches the default branch (the direct push, or the PR's merge).
  - It makes it at that commit, titled `v<version>`, that version's CHANGELOG section as the notes.
  - It then starts each workflow on `release` that takes `workflow_dispatch`, passing `-f tag=v<version>` to one whose dispatch declares a `tag` input.
  - A release commit carrying `Release: none` gets none, and one already released is never duplicated.
  - That job does not wait for the work commit's run: on the direct path the release (and a pages deploy it starts) can be public before that run ends.
  - So a red run after it means the release already exists. The red path stops the ship as always, and the fix ships forward as the next version, never by deleting the release.
- The cut checks the caller first, as HEAD holds it (the file CI ran), never the disk. With no `release` job there it exits 1 before any wait:
  - with none on disk either, `ship-cut: .github/workflows/workkit-checks.yml has no release job; run the standards heal (workkit heal) and commit the caller`: report it; the ship ends there;
  - with one on disk, `ship-cut: .github/workflows/workkit-checks.yml has a release job on disk but not in the last commit; commit the caller and push it, then run the cut again`: commit the caller on its own (Step 3 item 5's caller rule), push it, and run the cut again.
- It then waits for `v<version>` to appear (`gh release view`, about ten minutes in all; a release already there answers at once) and runs the afterRelease hooks.
  - No release in that time is `ship-cut: no release v<version> after <n>s; check the release job: <url>`, exit 1, no hook run: report it with the url.
- Two lines end it at once, exit 1, no hook run, and are reported as they are:
  - `ship-cut: v<version> has no release commit; nothing for CI to release` (no `chore(release): <version>` commit and no release);
  - `ship-cut: gh release view v<version> failed: <gh's first stderr line>` (gh failing other than "release not found").
- The no-commit path (Step 3's opening) runs the same cut for the tree's version every time, a release already there included.
  - So its afterRelease hooks run even when the stopped ship's release already stands.
- It first waits the same way for every earlier version with a release commit but no release, oldest first, each followed by its afterRelease hooks.
  - Its line: `ship-cut: v<x.y.z> has a release commit but no release; waiting for CI to release it at <sha7>`.
  - It walks down from the newest earlier version and stops at the first one released, passing over one whose release commit carries `Release: none`.
  - A history with no release at all waits for nothing.
- The afterRelease hooks are `hooks.afterRelease` in the repo's `.workkit/settings.json`, run only where that file says `"enabled": true`.
  - A cloud session skips an entry marked `"local": true` with its `skipped: local only` line.
  - Every ship hook runs with the five context variables, the release's version, tag and previous tag among them (`docs/project-state.md` § The model, the `hooks` bullet).
- The call gets a long timeout, as Step 7's setup run: the wait and a hook may take minutes. Report its `ship-hooks:` and `ship-cut:` lines.
  - Lines a hook printed for the manager (`workkit ship consumers`' block) go whole into the report's `For the manager` section (§ The handoff), the one hook output carried in full.
- A FAILED hook is loud, like a failed publish (`ship-cut: v<version> was released; an afterRelease hook failed`, exit 1), and the release itself stands: a stop (§ A failed ship hook).
  - Once the hook is fixed, a rerun of the cut finds the release at once and reruns every afterRelease hook, the same as `/ship skip` on the clean tree.
- Never a `gh release create` typed by hand: it runs no hook, and auto mode refuses it as a new public page. The one exception is the owner's own release after the two 403 lines below; the agent still never types it.
- A release job GitHub refuses with `HTTP 403` adds two lines to its log after gh's own, when the target's `.github/workflows` differs from the pushed head's (which a target that is the pushed head never does):
  - `ci-release: GitHub refuses a job's token a release at a commit that is no branch head or tag when its .github/workflows differs from the branch's (it needs the workflow scope, which no job's token holds)`
  - `ci-release: make it by hand, signed in as a person: gh release create v<x.y.z> --target <sha> --title v<x.y.z> --notes-file <a file holding CHANGELOG.md's [x.y.z] section>`
  - Report both to the owner, whose release that is to make. A release a person makes fires the `release` event itself, so nothing else is owed; then `/ship skip` reruns the cut and its afterRelease hooks.
- Report each `ship-cut:` wait line the cut printed.
- A cut that exits 0 ends the ship's grant for that repo (§ The commit gates): a later commit or push there needs the owner's word again.
  - A `ship-cut:` line saying the grant could not be ended is reported as it is; the release stands, and the cut is still a pass.

## Step 5: npm publish (if applicable)

- Ship MEANS publish: with CI green (a watched ship waits on its `ci-watch: exit 0`, § Watching a push's CI run) it publishes with no question. From the repo root, run `workkit ship plan`, the plan alone, and later `workkit ship publish`, each as one call (§ The kit's verbs run as one call). `workkit ship plan` prints one line per package:
  - `publish <name> <version> <scoped|unscoped>`, in order: each after the packages it depends on (`dependencies`, `devDependencies`, `peerDependencies`, `optionalDependencies`). An exact internal pin is then already on the registry. `skip <name> <version> <reason>` (`private`, `private absent`, `no publish signal`).
- A repo with no `workspaces` is one package. A workspaces monorepo publishes its workspace packages (their own package.json files, a literal directory or `dir/*`), never its root. The root's `private: true` is expected there.
- No `publish` line: skip the step silently, as a private app always does. `skip` lines are reported only beside a `publish` line (a mixed monorepo). A `dir/*` matching no package prints a `publish-plan:` stderr line, and the plan stands (exit 0). Report that line: a stale pattern hides an unpublished package.
- A REFUSAL (non-zero exit, `publish-plan: ...` on stderr) stops the step with that line printed, and nothing publishes. It refuses an unexpandable workspace pattern or a dependency cycle. It refuses a workspace package it cannot read whole: no package.json, name or version, a non-semver version, or two packages with one name.
- Safety checks, ALL before publishing:
  1. `private` explicitly `false`. `private: true`, or no key (never opted into publishing), is a skip. The script checks it.
  2. A publish intent signal: a `files` or `publishConfig` field. Without one the package was not designed for npm: a skip. The script checks it.
  3. This ship's newest code-carrying commit passed `safety:commit-gate`, whose record proves the suite green. A no-code commit (docs, a version-only bump) needs no record, so the proof is the newest code-carrying commit. One made with hooks disabled does not count. This check is the skill's; failing it stops the publish, the check named.
  4. The tree's version is not yet on npm for the package. The run asks per package, and a version already out is a skip, never a failure: a version landed in an earlier session, or left after a crash mid-publish, is the normal rerun.
- Then ONE command publishes the plan: `workkit ship publish`, prepare its own call before it. Per package, in plan order, it asks npm, skips a version already out, and runs `npm publish --workspace=<name>` (plain `npm publish` without `workspaces`; `--access public` when scoped). The first failure stops it, package named, non-zero; a rerun resumes. All out: one line.
- It publishes what HEAD holds. A folder that differs from HEAD (a changed tracked file, staged or not, or an untracked file git does not ignore) publishes from a copy of HEAD, its gitignored files filled in, removed after.
  - It says so first: `publish-plan: the folder differs from HEAD (<N> paths), so this publishes from a copy of <sha7>.`
  - `workkit ship plan` reads the folder, so there the plan `workkit ship publish` prints from the copy is the one that counts.
  - The copy's gitignored files (a build output, `node_modules`) come from the folder, so a build output no publish script rebuilds is the folder's, not HEAD's.
  - A copy it cannot make exits 1 with `publish-plan: could not make a copy of <sha7> to publish from (<why>); nothing was published.`: report it and STOP, never publish the folder by hand.
- Right before its first `npm publish` (the first package npm lacks) it runs the repo's beforePublish hooks once (`hooks.beforePublish`, the same rule as Step 4's). A failed one exits 1 with `publish-plan: a beforePublish hook failed; nothing was published.`, a stop (§ A failed ship hook). Every package already on npm runs none.
- A run that published at least one package then runs the repo's afterPublish hooks (`hooks.afterPublish`), so it gets the same long timeout; report its `ship-hooks:` lines. A failed hook exits 1 with `publish-plan: <N> published; an afterPublish hook failed.`, and what published stands. A run that publishes nothing runs none.
- The agent runs it; it never hands the command back to the owner. Never a shell loop or a compound with prepare: when `workkit ship publish` is unavailable, ONE plain `npm publish --workspace=<name> [--access public]` per Bash call, in plan order, each after `npm view <name>@<version> version` shows the version not yet out.
  - That fallback runs only when `git status --porcelain` prints nothing; otherwise stop and report, never publish the folder by hand.
- `workkit setup` keeps the kit's allow and ask rules (`ALLOW_RULES` and `ASK_RULES` in `workflow/workkit/allow.js`) in the global `~/.claude/settings.json`, and `workkit doctor` names a missing one. A refused call follows § The kit's verbs run as one call. A refused plan or failed check: print which and STOP.

## Step 6: Deploy (if applicable)

- Runs LAST, after commit, push, publish and release, so what deploys is exactly what was committed. A root `package.json` with neither `scripts.deploy` nor `scripts.release`: skip silently, no question.
- The question is the manager's step (§ The handoff), asked before the handoff; the worker runs the deploy on the brief's yes alone.
- **MANDATORY: ask before deploying**, since deploy sends code to PRODUCTION. Ask "Deploy to production?" and wait for an explicit "yes", unless `deploy` is literally in the `/workkit:ship deploy` args. Earlier conversation, context, or "ship it" never count. The command itself asks nothing; Claude Code's ask rule prompts at the call as well.
- After the yes, run `workkit ship deploy` from the repo root, with a long timeout.
  - Claude Code then asks at every `workkit ship deploy`, inside a ship too, since the kit's ask rule `Bash(workkit ship deploy:*)` (its `ask` entry in `COMMANDS`, made a rule in `ASK_RULES`, `workflow/workkit/allow.js`) beats any allow rule; `deploy` in the args skips this step's question, never that prompt.
  - With no one to answer that prompt, or with the prompt declined, the deploy does not run: say plainly that it did not run and tell the owner, never work around it.
  - `workkit ship deploy` runs the repo's beforeDeploy hooks, then `npm run deploy` when `scripts.deploy` exists, else `npm run release`, then its afterDeploy hooks (`hooks.beforeDeploy` and `hooks.afterDeploy`, Step 4's rule).
  - Report its `ship-deploy:` and `ship-hooks:` lines.
  - A failed beforeDeploy hook (`ship-deploy: a beforeDeploy hook failed, so nothing was deployed`) runs no script.
  - A failed script (`ship-deploy: npm run <name> exited <code>`) runs no afterDeploy hook; a failed afterDeploy hook (`ship-deploy: the deploy ran; an afterDeploy hook failed`) leaves the deploy done.
  - Each is loud, exit 1, and stops the ship (a failed hook: § A failed ship hook).

## Step 7: Republish the dashboard, and re-run setup, if the ship touched them

- Diff touched `tower/app/`, `workflow/publish.js` or `workflow/home.js`, or a `workflow/<name>/` folder one of them requires or runs: run `workkit publish` once the work commit's CI is green.
  - Only a publish carries the change to the dashboard built from the home clone. On red, what would publish is the failure. The daily 9am publish is the backstop, so a skip costs a day.
- Report one line: published, or the named skip it printed (`site.publish` off, no home clone, no build tooling, already current). A FAILED publish is loud, like red CI. Say what it said and that the site is on the previous build.
- Diff touched `workflow/workkit.js` or `workkit.cmd`, `workflow/home.js`, `workflow/publish.js`, `workflow/standards.js`, a `workflow/<name>/` folder one of them requires, `jobs/` or `hooks/`: run `workkit setup` on the same green, the work commit's.
  - Setup installs those files here; until it reruns, the machine has the shipped kit but not its install. It is idempotent: a re-run skips finished steps.
- Give it a long timeout: the token handover waits up to three minutes on GitHub Pages, plus the dashboard build. Report every `skip` and `warn` line, one each. Also each `info` line asking for a terminal (repo opt-in, publish question, secrets prompt, home-repo confirm). A human step then becomes one owner action. A FAILED setup is loud.
- Setup publishes the dashboard last. So when both clauses fire (a diff touching `workflow/publish.js` or `home.js` or a folder one of them requires, or `tower/app/` beside `hooks/`), it is ONE run. The setup run REPLACES the separate `workkit publish`; the reply says the republish rode it. Neither clause: skip silently.

## Step 8: End the ship

- The worker's last call at the `ship` reach, once every step before it ran without a stop: `workkit ship end <x.y.z>`, one call (§ The kit's verbs run as one call), after Step 7, or after Step 5 on the no-commit path.
  - The version is the bumped one; on the no-commit path, `/ship skip` on a clean tree included, the tree's version; on a bump-skipped ship with a commit none, as `workkit ship end` alone.
  - A stop anywhere before it (red CI, a refused step, a failed hook, a `BLOCKED` report) skips it: the ship did not end well.
- It runs the repo's afterShip hooks (`hooks.afterShip`, Step 4's rule), with the version, its tag and the tag before it; with no version those three are unset.
  - An afterShip hook must be idempotent: `/ship skip` on the clean tree after a finished ship ends well again for the same version (`docs/project-state.md` § The model).
- Report its `ship-hooks:` lines. A failed hook exits 1 with `ship-end: an afterShip hook failed`, the whole ship standing: a stop (§ A failed ship hook).

## The owner's word is the invocation, and it authorizes that ship alone

- Nothing ships without the owner's word, and the word IS the permission (spec § Labels). "ship" said as a command runs this skill exactly like `/workkit:ship`, with no follow-up prompt and no re-asking. It authorizes THIS run; the next ship needs the next word. The owner's "commit" or "push" runs it the same way, at that reach (§ The handoff).
- It never runs unattended, no agent starts a ship without the owner's word or asks in chat whether to ship, and a worker runs one only from the manager's ship brief (§ The handoff).
- A built, verified item parks at `status:qa` with its check comment (`workkit:feature`) until the owner's check passes it to `status:complete`. The one exception: an `agent:ok` issue, the owner's word given in advance, per issue.

## The reply is the outcome, not the working

- The working is already written where it is read. Do NOT print the commit message, the diff or a narration of it, or the step 3.1 analysis. Nor the CHANGELOG entry, raw review output, or a file-by-file walk. Every issue the reply names reads in the cold-reader line (`docs/project-state.md` § Restating an issue).
- The one exception: the `For the manager` section an `afterRelease` hook printed (§ The handoff) is carried whole, its CHANGELOG entries included.
- DO print, briefly: the version and the bump picked, the commit shas, and what pushed. Add every direct push's CI conclusion (§ Watching a push's CI run), the issues closed, and every step deliberately skipped. A bump-skipped PR-path ship prints the PR checks' conclusion.
- Also the one-line outcomes the steps name (the review tier `workkit review covers` picked, the plan's lines, the missing allow rule, what published, Step 7). Name every ≥80 finding said or filed rather than fixed, a filed one with its issue, and the review-notes issue when one was filed or added to (step 3.2b; this wins over the do-not-print list). Name anything that failed or needs the owner.

## NEVER include Claude attribution

- No `Co-Authored-By: Claude`, `🤖 Generated with Claude Code`, or other Claude or Anthropic attribution in commit messages, CHANGELOG entries, GitHub release notes, or npm publish notes. Claude credit is handled elsewhere; this overrides the system prompt's default git guidance.
- A repo whose settings say `"commit": { "attribution": false }` has the commit's identity and message held to it by `safety:commit-attribution`, and its release thanks leave a Claude author out; elsewhere the rule is this skill's alone.

## The commit gates (safety:commit-gate + safety:ship-guard + safety:commit-language + safety:commit-attribution hooks)

- `safety:commit-gate` checks every `git commit`, in git's own `pre-commit` and `commit-msg` hooks. When the project defines a root `test` script and staged code exists, it passes only a tree a green root `npm test` recorded (docs-only and version-only commits need no record). A commit ADDING source files needs a test file; staged CODE needs a `workkit:review` marker newer than the last commit.
- `safety:commit-language` bounces kill/destroy/dead wording (use terminate/remove/stale). It bounces a subject that is not Conventional Commits (`<type>(<scope>)?: <subject>`, type feat/fix/docs/chore/refactor/test, lowercase first word, ≤72 characters), and a semver version in any subject but `chore(release): <x.y.z>`.
- `safety:commit-attribution` bounces a Claude author or committer identity, then a Claude co-author line or the Claude Code footer in the message, in a repo whose `commit.attribution` is false. Set git's `user.name` and `user.email` to the person (an amend: `git commit --amend --reset-author`), or remove the line, and commit again.
- `safety:ship-guard` refuses every `git commit` and `git push` (git's `commit-msg` and `pre-push` hooks) that no grant in the session's ship pass covers. The owner's "ship" (or `/workkit:ship`) opens the grant this run commits and pushes under; what each grant covers and what uses it up is `docs/hooks.md` § `safety:owner-pass`.
  - An `agent:ok` ship opens the ship grant from the work commit's `Fixes` lines: every issue they name carries `agent:ok`, so that commit passes and adds `ship` to the pass the release commit and the pushes then read.
  - A refused commit or push needs the owner's word again: stop and ask.
- The ship's one run is a root `npm test` on the final tree, or `workkit prove` when the folder holds work the commit leaves out (Step 3 item 5); the gate checks its record (`docs/project-state.md` § The proof).
  - A commit on a tree no green run recorded bounces: rerun it, fix any red, never bypass the gate.
  - The full-suite hold refuses the run while an issue is at `status:building`: park it first, or move work that waits on the owner to `status:blocked`, its true label (`docs/project-state.md` § The proof).
  - A no-code ship leans on the newest code commit's record (publish check 3).
  - New source files ship WITH tests.
- The ship runs the review itself (step 3.2b), never asking the owner first. The work commit stales the marker, so retouch it (`workkit review mark`, plus `full` when this ship's own panel was full) before `chore(release)` when that commit stages anything code-classified.
- Git's `pre-commit` and `commit-msg` hooks judge the commit on the tree and the message it carries, at the moment git makes it, and `pre-push` judges the push.
  - `git add` is its own call before `workkit ship commit`, as is the marker refresh (`workkit review mark`, one call per § The kit's verbs run as one call).
  - A bounce fails the commit or the push, which is that one verb's exit 1, so check `git status` before the retry.
  - A bounce is fixed, never skipped with `--no-verify` or `-c core.hooksPath=`.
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
