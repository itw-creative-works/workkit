---
name: triage
description: Route each entry to one home, then print the Filed trail. - Use on "triage", "file my notes", "empty the inbox" (the bare word drains everything), numbers with a triage word ("215 211 triage", "spec 215") for those only, a merge or dedupe ask, or when state-check reports inbox items.
argument-hint: "[merge | <issue numbers>]"
---

# Triage: drain the inbox, visibly

- Work items live as **GitHub issues**. Triage is the ACTION that drains `status:inbox`, not a state.
- Labels (SSOT: `~/.claude/workkit/labels.json`, and every repo's own `gh label list`):
  - `status:inbox|specced|building|qa|complete|blocked|backlog`: the PIPELINE, drawn in the workkit plugin's `docs/project-state.md` § Labels, one per issue (§ Rules) · `type:bug|enhancement|idea|chore` · `priority:high|low` (absence = normal).
  - `agent:ok`: an agent may work it autonomously at every stage: spec, build with no go, the `status:qa` check that grants `status:complete`, ship.

## Marker (opens the capture file)

- FULL drain only; a scoped run sets none (§ Scoped mode). Run it before reading anything:

```sh
workkit triage mark
```

- It records that triage is running. `safety:capture-guard` checks it before a read of `.workkit/capture.md` or the rewrite that clears drained entries. That rewrite is an agent's only write to the file. Adding to it is the owner's alone; it is their capture surface at every other moment.
- The script keys the marker to the session's repo root, which the capture file belongs to (`$HOME` outside every repo). It names the marker by the function the hook reads it with (`triageMarkerPath` of `hooks/mods/markers.js`), so the two cannot drift.

## Sources to drain (the FULL drain; § Scoped mode reads only the named issues)

1. **Open `status:inbox` issues** on the cwd repo: `gh issue list --state open --label status:inbox --json number,title,body,labels --limit 1000`.
   - A repo paired with a public issue repo (`"public": "<owner>/<repo>"` in its `.workkit/settings.json`) runs `workkit public intake` FIRST.
     - Each new public report becomes a linked `status:inbox` issue here, printed one line each, so this list holds it.
     - Route it like any other, its `type:` label included.
     - Intake happens here and nowhere else (the pairing: the workkit plugin's `docs/project-state.md` § Capture).
2. **`.workkit/capture.md`**: the local, gitignored capture file (offline moments, free-form dumps).
3. **Mid-chat note dumps**: same routing, no file needed first.
4. **The HQ pass**: the home repo's open `status:inbox` issues, routed with the same table, from any repo: `gh issue list --repo <site.repo> --state open --label status:inbox ... --limit 1000` (`site.repo` from `~/.workkit/settings.json`).
   - This is how the nursery drains, since no session ever opens in the clone. `workkit note` files a capture made outside every participating repo straight onto the home repo, so it drains here. Captures cluster around one project: propose graduation (§ Graduation).
   - Its relabels and comments on home-repo issues are `workkit issue edit <site.repo> <N> ...` and `workkit issue comment <site.repo> <N>` (`docs/project-state.md` § Labels).

- Split every source into discrete entries. A wall of mixed notes fans out to MANY destinations, never one blob.
- A dump issue fans out to N new issues and comments. Then close it as a duplicate, its content living on in the issues it fanned out to, the Filed trail as its closing comment: `gh issue close <N> --reason duplicate --comment ...` on the session's own repo.
  - The HQ pass's close of a home-repo dump is `workkit issue close <site.repo> <N> --reason duplicate`, the Filed trail on stdin: nothing was built on the dump itself, so `safety:proof-guard` wants no `Proof:` line.

## Route each entry to exactly ONE home

1. **Search first**, open AND closed, on the repo the entry lands in: `gh issue list --state all --search "<key words>" --limit 1000`, with `--repo <owner/name>` for another repo.
2. **Filing litmus test**: *would closing an OPEN issue automatically mean this entry is done too?* Yes: it goes on THAT issue, as a checklist line in its `### Plan` or a comment. Only a no earns a new issue (spec § How big is one issue). Then route by the table.

| Entry is... | Route |
|---|---|
| Already covered by an existing issue | `gh issue comment <N>` on that issue, never a duplicate; on another repo's issue, `workkit issue comment <owner/name> <N>` |
| Already rejected (a closed **not planned** issue) | Cite the rejection in the Filed trail; do NOT re-file |
| Actionable, its Spec written, or a small item | In the issue format whole, rewritten by you first when it is not (spec § Issue anatomy, the rewrite), then relabel `status:specced` (+ `type:`, + `priority:` if clearly high/low). The flip authorizes nothing (spec § Queue semantics, the Batches bullet) |
| Actionable, but still needs design or detail | Stays `status:inbox`; the draft of its `## Spec` is the spec pass (`skills/feature/SKILL.md` § 0a). QUEUE the spec pass and say so. Never flip a drafted Spec that holds an open question of the owner's (spec § Specs). The finished draft on the issue earns `status:specced` |
| A polish nit, docs nit, or cosmetic finding | A checklist line in the `### Plan` of the surface's open `polish: <surface>` issue. None open: open one (`status:inbox` + `type:enhancement`). Mechanics, the freeze rule and "bugs never batch" included: spec § How big is one issue. An agent's own finding lands here only once filed: `findings.file` on, or the owner's "file" |
| Waiting on the owner's decision, or needs their yes/no before it is worth a Spec | `status:blocked` + a comment naming the question, `agent:claimed` off in the same edit (a block releases the claim). The yes/no case first drafts the proposal into `## Spec` through the spec pass (`skills/feature/SKILL.md` § 0a) |
| Worth keeping, deliberately not now | `status:backlog` |
| Big cross-repo work | A parent on the **home repo** (`site.repo`, `docs/project-state.md` § The global layer), a linked sub-issue holding the work in each repo. Asked first in chat, as every new home-repo issue is ("File it on `<site.repo>`?"), then `workkit issue create <site.repo>` after his yes alone, never under `triage`. Last resort: the rows below resolve FIRST |
| Names a workkit skill, hook, agent, or engine file | An issue on the KIT'S OWN repo (below), from any opted-in repo's session, on a machine whose roster opts the kit's repo in, never the home repo, filed with `workkit issue create`. Never a hardcoded slug |
| Belongs to a DIFFERENT project | An issue on that repo, RESOLVED, never guessed: its checkout from the roster (`~/.workkit/.repos.json`, each enabled repo's absolute path), its slug from `git -C <path> remote get-url origin`, then `workkit issue create <owner/name>` |
| An idea for a project that has no repo yet | A `type:idea` issue on the **home repo**, the one other thing filed there, asked first in chat the same way, filed after the owner's yes (`workkit issue create`); later notes are comments on it (`workkit issue comment`). Never create a repo or a folder here. Graduation: § Graduation |
| A durable fact about how things work | The right `docs/*.md` (or AGENTS.md if doctrinal), then close the issue pointing at it |

- **The kit's own repo** resolves from the plugin's own checkout, a CHAIN, not a default: `[ -n "${CLAUDE_PLUGIN_ROOT:-}" ] && git -C "${CLAUDE_PLUGIN_ROOT}" remote get-url origin || git -C ~/.claude/workkit remote get-url origin`.
  - The variable is set only inside hook commands. An empty `-C` would answer with the session's own repo, so the guard makes the second link run.
  - A published install's plugin root is a cache folder with no git, and the second link takes over there too.
  - `workkit issue` takes `owner/name`, read off the URL git prints.
- Every write this skill makes on a repo other than the session's own (a comment, a new issue, a relabel, a close, a move) runs through `workkit issue comment|create|edit|close|transfer`, from the session's repo root, the body on stdin as a quoted here-doc; the owner's `triage` order is his word for each repo in reach (`docs/project-state.md` § Labels).
  - Never for a new issue on the home repo: that waits for his yes to a question that asks for it, one grant for each issue ("File 3 issues on `<site.repo>`?" asks for three).
- **A destination that cannot be reached** keeps the entry local, the skip named in the Filed trail. Never drop it or invent a destination.
  - The verb's out-of-reach refusal (`<owner/name> is not in reach: ...`) is such a destination: the entry kept local and the skip named, never a bare `gh` call instead.
  - So is `safety:reach-guard`'s refusal of a new issue on a repo the owner did not grant (a triage the reader did not take as his order): ask him in chat, one question for each repo, naming it and the count ("File 2 issues on `<owner/name>`?"), the entries kept local until his yes.
    - The question's shape, and how its ask waits for him: `skills/interview/SKILL.md` § How questions are asked.
  - The home repo is optional. With no `site.repo`, or a failed `gh` call against it, an entry routed there stays in `.workkit/capture.md`.
  - The HQ pass names its skip the same way; its entries already live on HQ, so nothing is held locally.
  - Unresolvable kit repo, or a different project with no roster match: never fall back to the home repo.

## Draining `.workkit/capture.md`

- Each entry becomes an issue in the issue format (§ Rules): `gh issue create --label status:inbox,type:<kind>` then route it, or file it routed directly.
- Delete only the entries that actually landed somewhere; keep the file header.
- Offline: leave the file untouched and say the queue could not be reached.

## Graduation (the HQ pass's proposal)

- The system proposes, the owner creates. No automation makes a repo or moves an issue on its own.
- When HQ captures cluster around one project, propose graduation in chat, then wait for the owner's word.
  - A cluster is several issues or comments naming the same not-yet-project.
- No standing "ripe for graduation" surface exists: this proposal is the mechanism, and the tower Board shows HQ's issues.

- Each question takes the shape of `skills/interview/SKILL.md` § How questions are asked.
- **To an existing repo**: the proposal asks for the move, naming the destination ("File it on `<owner>/<repo>`?", the sentence after it saying it moves from the home repo), since a move lands the issue there as a new one; his yes opens that one move. Then `workkit issue transfer <site.repo> <n> <owner>/<repo>` where GitHub allows it (same owner or org).
  - The moved issue IS the HQ issue, so a transfer needs no close: its timeline shows where it went.
  - Otherwise recreate the issue on the target with pointers both ways, then close the HQ issue as a duplicate of the new one: `workkit issue close <site.repo> <N> --duplicate-of <the new issue's URL>`, the comment naming it on stdin.
    - Nothing was built on the HQ issue itself, so `safety:proof-guard` wants no `Proof:` line.
- **To a project with no repo**: the proposal settles three things in chat, each asked for as you recommend it. The repo name; the OWNER, never assumed (the personal account or an org the owner belongs to); the visibility (private default).
  - The last question names the repo in full: "Create the private repo `<owner>/<name>`?". Only a yes to it creates one, and that yes ends at his next message.
- On that yes: `gh repo create <owner>/<name>`, then clone beside the machine's other checkouts (read the roster, `~/.workkit/.repos.json`, to learn the layout).
  - Then ask to opt it in ("Enable workkit in `<owner>/<name>`?", `workkit enable`), never assuming it.
    - With `"autoEnable": true` in `~/.workkit/settings.json`, ask nothing and run `workkit enable` on the new clone: the switch is his yes.
  - Then transfer the issues as above, their moves asked for with the count.

## Always end with the Filed trail

- The trail IS the reply's `**🗂️ Filed**` section: the same heading and bullet shape as every other Filed section the owner reads.
- Each bullet is an issue line. The bullet reads in the cold-reader line (`docs/project-state.md` § Restating an issue). An entry that landed with no issue (a docs page, another repo's path) leads with that destination instead.

```
**🗂️ Filed**
- **1. [repo#N](url) [<status>]: <five words naming what it is for>:** <what the issue is for: what was wrong, what it changes, what is needed next>. <What this run did with it, one trailing clause.>
- **2. <repo or docs path>**: <what the entry is and why it landed there>
- ...
```

## Scoped mode (`/workkit:triage 215 211`)

- Numbers in the ask mean SCOPED: only the named issues are read, nothing else is touched.
  - The `#` is optional (`215`, `#215`).
  - Plain words mean the same: "215 211 triage", "triage 215", "spec 215 and 211".
- The FULL drain needs the bare word with NO numbers ("triage", "empty the inbox").

1. Read only the named issues (`gh issue view <N> --comments`). One already past `status:inbox` is REPORTED as it stands, never re-routed. Only the owner's word in the same ask moves a label it already carries.
2. Route each through the SAME table. Scoped changes only WHICH entries are read, never how. A named issue still parks to `status:backlog`, goes `status:blocked` with its question in a comment, or becomes a polish line or a fold into another issue, whichever it is.
3. End with the Filed trail, listing only the numbers named. Nothing else runs: no capture-file drain, no HQ pass, and no marker, since the capture file is never read.

- **The flip follows the written Spec, never a yes.**
  - A named issue earns `status:specced` only in the issue format whole, its Spec written or the small-item line (spec § Issue anatomy).
  - An issue that still needs real design takes the table's spec pass row instead (spec § Specs).
  - No Spec, an empty one or a placeholder: draft one from the body and comments through the spec pass (`skills/feature/SKILL.md` § 0a), its owner decisions asked in chat; it flips once the finished Spec is on the issue.
  - No yes is asked for the flip; what authorizes the build is spec § Queue semantics, the Batches bullet.

## Merge mode (`/workkit:triage merge`)

- Instead of draining the inbox, sweep the OPEN board and apply the same litmus test across the existing issues.
- Never unattended, never on its own judgment: a wrong merge buries a real bug.

1. List and read the open issues (`gh issue list --state open --json number,title,labels,body --limit 1000`). Group them by the test: *would closing one of these automatically mean the other is done too?*
2. Present a merge PLAN and stop: **merge these** (which survives, which closes, what moves), **attach that** (an issue that becomes a checklist line or a comment on another), **keep these separate**. Every group gets one line of why, separations included.
3. Execute ONLY on the owner's approval, group by group. Content moves to the survivor BEFORE the close: `gh issue comment <N> --body "Merged into #<survivor>."` then `gh issue close <N> --duplicate-of <survivor>`.
   - Nothing was built on the duplicate, so `safety:proof-guard` passes the close without a `Proof:` line. End with the Filed trail.

## Rules

- One home per entry (SSOT). If two homes seem right, pick the lowest-owning layer and point from the other.
- An open `polish: <surface>` issue is a DESTINATION, never a capture to drain. It stays `status:inbox` while it collects and the drain never re-routes it. The state-check announcing it is expected (spec § How big is one issue).
- Exactly one `status:` label per open issue. Every relabel removes the old one in the same command: `gh issue edit <N> --remove-label status:inbox --add-label status:specced,type:enhancement`.
- Every issue you create is a form of the repo it lands in, filled in: copy the body of `.github/ISSUE_TEMPLATE/<bug|enhancement|idea|dump>.md`, put each heading's text in place of its hidden line, and carry its labels, its `status:` the one you route it to. `safety:spec-guard` refuses one out of the format and prints the form.
  - The title's rule and the fixed forms for what the entry does not say are spec § Issue anatomy's. Never guess.
  - One you route to `status:inbox`, `status:backlog` or `status:blocked` keeps the shape it has: its flip to `status:specced` asks for the rewrite.
- Introduction rule (same section): link an outside project or repo at its first mention, in a body or a comment, with a one-line description.
- Idempotent: re-running with nothing captured does nothing and says so.
- Never invent priority. `priority:` is the owner's call unless the entry states urgency.
- Ambiguous entries: file your best call and flag it `(check placement)` in the Filed trail. Do NOT stop to ask per entry.
- Never `agent:ok` on the owner's behalf. That permission is theirs to grant.
- What a linked public issue may be told: the workkit plugin's `docs/project-state.md` § Capture.
