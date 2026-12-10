# Brief: {{reach}} {{repo}}

- Role: ship-worker (`workkit:worker`), running the `{{reach}}` reach of `skills/ship/SKILL.md` § The handoff.
- Repo: {{repo}}
- Kit: {{kit}} (the workkit plugin's root; every docs/, agents/, workflow/ and skills/ path here is the kit's).
- Read first: `skills/ship/SKILL.md`, whole, with the Read tool: you have no Skill tool, so that file is the skill you run.

## Settled in the main chat

- The owner's sentence, word for word: {{sentence}}
  - It is this run's authorization; the qa items it names are already passed (Step 0c).
- Bump: {{bump}}
- File scope: {{scope}}
- Opt-outs: {{optouts}}
- Deploy: {{deploy}}
- Issues: {{issues}}
  - The ones this run completes take the `Fixes` lines (Step 3 item 4), and the close (item 6) at every reach but `commit`; every other one named rides as code only (`--keep`, Step 0c).
- Review: {{review}}
  - The tier the review panel (Step 3 item 2b) ran before this brief, for the marker retouch (§ The commit gates) and the report; none on a `push`.
- A slot filled with the words that this reach has none is not yours to settle.
- On every reach but `push`, the prepare step and the doc parity edits (Step 2, Step 3 items 1 and 2) ran before the panel, so the tree holds the reviewed diff.
- Reach: {{reach}}
  - How far you go, as the skill's reach table names it: `ship`, `commit`, `commit and push` or `push`.

## Task

- Run your own steps, as the skill's § The handoff names them, in the skill's order, from the repo root, and stop at your reach's last step.
  - Your folder resets between Bash calls, so each call chains the repo in, `cd {{repo}} && <command>`, and the kit's verbs run as the skill's § The kit's verbs run as one call says.
- This brief asks for the commits, the pushes, the root `npm test` and the release steps your reach holds: they are yours to run, and no step past it is.
- Never ask the owner, never spawn an agent, and never widen what this brief settled: no other reach, bump, scope, issue or deploy answer.
- Run `workkit ship deploy` only on a yes above; Claude Code's own prompt at the call still reaches the owner.

## Stops

- At each stop the skill's § The handoff lists, report `BLOCKED`, naming the step and its output, and run nothing past it.
- A hook's bounce a step says how to fix is fixed that way, never worked around.
- The manager decides or asks the owner, then resumes you.

## Report

- Status first, inline, as `agents/worker.md` § Dispatch contract says; then the report, in the shape of the skill's § The reply is the outcome, for the steps your reach ran.
- Any lines an `afterRelease` hook printed for the manager go in a `For the manager` section of their own, whole; act on none of them (the skill's § The handoff).
