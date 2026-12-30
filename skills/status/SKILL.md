---
name: status
description: Plain-language brief on the open issues, here or across every project (what each does in the product, the QA walkthrough, the batch plan with each batch's status). - Use when the user asks "what's next", "where are we", "status", "what's left", "what am I waiting on", "what do I check", "qa walkthrough", "brief me".
disallowed-tools: AskUserQuestion
---

# Status: tell, don't do

- **Read-only on the board.** A plain-language answer about the open issues, never an action on them.

## The handoff

- The status brief is one `workkit:scout`'s, its brief from `briefs/status-scout.md` (the shape: `docs/agents.md` § File-handoff convention).
- The brief carries the mode (§ Modes), the scope: this repo (§ Repo mode) or every project (§ Global mode), and the plan: the lines `workkit batch show` printed (§ Rules).
- The scout reads this file as a file and runs its reads; its report is the digest, in this file's shape.
- The manager relays the digest. The next step is the manager's to change, and a changed one is said as the manager's.

## Modes

- **Bare** (the default, and every plain-English ask: "what's next", "where are we", "brief me"): the full digest.
- **`qa`** ("what do I check", "qa walkthrough"): the **Waiting on your check** walkthrough alone, commands included.
- **`build`**: **Up next** plus **The next step** alone: the plan's batches and the pick. Reached by the `build` argument or the manager's judgment; it has no auto-trigger phrase of its own.
- A mode reply carries only the sections it names. The tally opens the full digest alone. Every rule below holds in all three.

## Repo mode (default: a project repo is the cwd)

- One query does it, beside the plan lines the brief hands over: `gh issue list --state open --json number,title,labels,assignees --limit 1000`.
- Answer in plain language, in this shape:

0. **The tally**: the digest OPENS with one count line. It gives total open issues, then the count per `status:` and per `type:` label (e.g. "12 open, status: 1 complete, 2 qa, 3 blocked, 4 specced, 2 backlog · type: 5 bugs, 6 enhancements, 1 idea").
1. **Ready to ship**: `status:complete` issues: checked, passed, waiting on nothing but the word "ship". One bullet each, then one closing line saying they all go in the next ship. They lead because they are the shortest path to an empty tree.
2. **Waiting on your check**: `status:qa` issues. They are built, verified, and parked in the working tree until your check passes them to `status:complete`.
   - Report a WALKTHROUGH, not a list, and carry EVERY qa item. The check is yours in whatever form it takes, so none is filtered out.
   - OPEN with the literal command(s) in code spans (`npm run tower`, `npm start`, a URL), taken from each issue's check comment.
   - Walk in the order that costs the fewest app switches. Issues sharing one surface go together under the one boot command covering them. Items no boot covers come last.
   - Each item names HOW to check it, one of:
     - SEE it: the screen or flow to open, and what to look for.
     - READ the evidence: the diff or the verification comment, named.
     - RUN it: the literal command in a code span.
   - This section asks the most of you. The tree holds their work, and nothing else finishes until they are checked.
3. **Waiting on you**: `status:blocked` issues. Name the actual question for each.
4. **In flight**: `status:building` issues. Say who and what.
5. **Up next**: the batch plan's batches in the plan's order, each with its status (`waiting`, `building` or `complete`), inbox issues included, read from the plan lines the brief hands over.
   - Each batch is one line of its number, name, status and description (the line `workkit batch show` indents under its row; an old batch with none shows none), then each of its issues its own bullet with its stage.
   - The plan holds the order; its home is `docs/project-state.md` § Queue semantics, and how a batch starts is `docs/agents.md` § Batches.
   - An empty plan (`batch: no plan`) is said in one line.
6. **Inbox**: the count of the `status:inbox` issues no batch holds, then offer the `workkit:triage` skill.
   - An inbox issue a batch holds is that batch's work: it shows under **Up next**, and its Spec is written inside the batch.
7. **The next step**: the digest ENDS with the first step the `workflow:next` line names (`docs/hooks.md` § `workflow:next`), handed over in the brief (§ Rules), never a second answer worked out from the plan.
   - It is put to the owner as one decision in the question shape (`skills/interview/SKILL.md` § How questions are asked): each choice opens with the word of a step that line names, and waiting is the last one.
   - Where the prompt says his yes to the step is kept, in that line's entry or, for a go, in the entry of what was asked of him, nothing is put to him: the digest ends on one line that says so.
   - That step is a ship step (commit, push, release, deploy), else `build batch <n>` or `go on batch <n>`, else `plan a batch from <N> open issues`, which may end in `(<M> high priority)`. A brief with no line says nothing is pending, and the digest says so.
   - A `go on batch <n>` step is the spec pass of each inbox issue its batch holds, then `workkit batch show` and the ask for its go, naming the batch by the number it printed ("Go on batch 2?"); his yes runs `workkit batch go <n>`.
   - A plan step proposes a batch by the planning rule (`docs/project-state.md` § Queue semantics, the Batches bullet).
   - Never a batch of issues whose one link is needing a Spec.
   - Never cram a batch into one sentence. Each of its issues gets its own bullet with its outcome brief.
   - One decision either way, never a second ranked list.

- A qa item's check command and a blocked item's question both live in its comments: `gh issue view <N> --comments`.
- Omit empty sections. No jargon without a plain-words gloss.
- Note `agent:ok` where it exists: that item can be worked autonomously.
- Mention `.workkit/` if a lease or notes file says this session or developer is mid-work on an issue. `.workkit/` is per-developer session state, not shared truth.

## Global mode ("across all projects" / cwd is the home repo)

1. Read the roster: every entry of the `repos` map in `~/.workkit/.repos.json`. It is this machine's index; a repo it has never opened is not on it.
   - Its keys are absolute PATHS, not slugs. Resolve each to `owner/name` through its git remote (`git -C <path> remote get-url origin`) before any `gh issue list --repo <owner/name> ...`.
   - A machine missing these files: say so and answer from the cwd repo alone.
2. Per project, ONE line: `<name>: <in-flight item or "idle">; ready to ship: <count or none>; waiting on your check: <count or none>; blocked: <count or none>; specced: <count>`.
3. Then the home repo's own issues (`site.repo` in `~/.workkit/settings.json`), same shape as repo mode. They hold big cross-repo work, a parent with a linked sub-issue in each repo, and ideas with no repo yet. No `site.repo` set: say so.
4. Flag unreachable repos (`(no remote)` / `(path missing)`) instead of skipping them.

## Rules

- Before the dispatch the manager runs `workkit batch show` alone, and hands its lines to the scout in the brief.
  - `qa` mode skips the step, since its walkthrough reads no plan, and the brief's `{{plan}}` says so.
  - A `show` that refuses (the repo has not opted in, `gh` offline) hands `{{plan}}` its refusal line, and the digest says the plan was not read.
  - In Global mode `{{plan}}` holds the plan of the repo the session sits in.
  - Under the show lines `{{plan}}` holds the `workkit next:` line of the prompt's context (`workflow:next`), with what its entry says of a yes that is kept, or says the prompt carried none; `qa` mode skips it too.
- Never start work, begin the top item, or edit an issue. The scout writes nothing. No digest files: the answer is generated on demand, never stored. `qa` mode never closes an issue: the owner confirms a check in chat and the manager acts on it there.
- **The reply IS the deliverable.** End with the last section the mode carries, then STOP. In the full digest and `build`, that is the next step.
- Never the AskUserQuestion tool (the frontmatter removes it). The owner picks in chat, and the manager acts on that word.
- Every issue is RESTATED wherever it appears, as an OUTCOME brief in the cold-reader line. Its shape, cap and example pair have one home, `docs/project-state.md` § Restating an issue; this skill carries none of its own.
- Plain sentences over tables; this is the "explain simpler" surface.
- Offline or no `gh`: say so plainly, then report from `.workkit/` alone. Never guess at the queue.
- Nothing in flight and nothing blocked: say which batch the plan's line names.
  - A `waiting` one needs the owner's go; a `building` one is the work in hand; with every batch `complete`, say the plan is complete. The step after it is the next step's alone.
