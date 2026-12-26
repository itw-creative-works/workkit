---
name: checkpoint
description: Apply the chat to the board before a compaction. Every owner verdict, decision and question filed onto its issue, session.md trimmed. - Use on "checkpoint", "harden this chat", "save the conversation", and when the owner compacts, clears or leaves the chat now, or asks whether it is safe to. Talk about a later new chat, or about what to do when a chat gets long, is not it.
user-invocable: true
---

# Checkpoint: apply the chat to the board before it is compacted

- A long chat holds verdicts and findings that exist NOWHERE ELSE, and compaction throws them away.
- This skill WRITES the conversation onto the board first: it files what is new, updates what exists, and moves every issue the owner's words moved.
- Afterwards "go", "continue" or "resume" starts from the issues, not the scrollback.
- **Invoking it is the owner's word to file AND to apply every status change they spoke**, for this run only.
- It drains the CONVERSATION, never the capture file. That stays `workkit:triage`'s (spec § Capture).

## The trigger: the owner leaving the chat now, or asking whether it is safe to

- A line that mentions compacting, in any form, is read on the one path every owner word takes: compact, compaction, `/compact`, context full or low or running out, clear, close or leave the chat, new chat, fresh session, start over (`docs/hooks.md` § Owner words).
  - A bare `compact` or `/compact` line fires it with no model asked.
  - Any other mention is the reader's call: it fires when the owner is about to compact, clear or leave the chat, or asks whether they can, and not on talk about what to do when a chat gets long, a plan for later, or a question about something said earlier.
- A question form ("can I compact?", "should I compact?") is answered by running this skill first, then yes.
- The `docs:checkpoint` hook (`hooks/mods/checkpoint.js`) injects the instruction to run this skill when that read fires.
- The description above states the same rule, so a phrasing the mention pattern misses fires it only when the owner compacts, clears or leaves the chat now, or asks whether it is safe to.

## 1. Enumerate FIRST, before touching anything

- Read the whole chat back, not just the last exchange.
- Write ONE line per owner comment, concern, ruling, verdict, decision, and question, plus every agent finding with no home yet. Quote the owner's words on each line.
- A single exchange usually fans out to several lines; never one blob.
- Build the list from the chat, never from memory of what was filed. "Already on #652" is not a line: the line names #652 and the run confirms it with `gh issue view`.
- The list is a WORKING document, never chat output. Keep it in reasoning or a scratch file, act on it, and print only the trail (§5).
- The owner sees what changed, not the checklist.

## 2. Route each line to exactly one home

- Search first, open AND closed: `gh issue list --state all --search "<key words>" --limit 1000`. Then:

- **An issue exists**: update it with whichever apply: a dated comment quoting the owner's words under their `@<login>` (spec § The pass), a line in its `## Decisions` or its Spec, a label.
- **No issue exists**: file one through the `workkit:triage` routing table, the SSOT for destination, the filing litmus test, and the issue format (spec § Issue anatomy), which a filing is refused without. An entry for another repo or for the home repo routes the same way triage routes it.
  - An entry for the home repo is asked for in chat first ("File it on `<site.repo>`?"); it is filed only after his yes, never under the checkpoint word.
- **An unanswered owner question**: `status:blocked`, with the question in the owner's own words under their `@<login>`. A question the agent answered in chat is not blocked; the answer goes on the issue.

## 3. Apply the status the owner spoke

- Status changes ARE checkpoint work.
- Apply every owner word that moves an issue's stage, with the words quoted on the issue under their `@<login>`, dated:

| The owner said | The flip |
|---|---|
| "X is done", "X looks good", "X works" about a `status:qa` item | `status:qa` → `status:complete`. This IS the owner's grant (spec § the qa stage) |
| A decision that settles a `status:blocked` question | `status:blocked` → `status:inbox`, the answer going back to the spec pass, which flips it to `status:specced` once the finished Spec is on it; straight to `status:specced` only when that Spec is already on it and its `- Open:` line now says the choice made |
| Dictates a Spec for an inbox item, once the issue is in the format whole (spec § Issue anatomy) | `status:inbox` → `status:specced` |
| Rejects a Spec before its go | `status:specced` → `status:inbox` |
| "Park that", "not now" | → `status:backlog` |
| Asks a question no one answered | → `status:blocked` |

- One `status:` label per issue: remove the old one in the same command, `gh issue edit <N> --remove-label status:qa --add-label status:complete`. A flip to `status:blocked` takes `agent:claimed` off in the same edit: a block releases the claim (spec § Labels).
- On an issue in a repo other than the session's own, the quote is `workkit issue comment <owner/name> <N>`, its body on stdin as a quoted here-doc, then the flip is `workkit issue edit <owner/name> <N> --remove-label ... --add-label ...` (spec § Labels).
  - The quote and the flip there need no word from the owner; only a new issue there does (§ 2). One `safety:reach-guard` refuses (the owner's message did not ask for the checkpoint, and no unused word of his opens that repo) is asked for in chat, the repo named ("File it on `<owner/name>`?", the shape in `skills/interview/SKILL.md` § How questions are asked).
  - That ask waits until he answers it, over the compaction too, and the verdict stays in the chat's own `.workkit/state/<work>/session.md` until then.
- Never `agent:ok`, and never a flip the owner did not speak. A verdict is applied, never inferred.
- One case where a spoken pass does NOT move the label: a `status:qa` item whose comments carry no line starting `Proof:`.
  - Quote the owner's words under their `@<login>` on the issue as always, then LEAVE it at `status:qa` and say so in the Filed trail.
  - The proof is a hard gate (spec § The proof), so `safety:proof-guard` bounces the flip anyway.
  - The fix is a re-park: the agent that built the item runs its layers and comments the `Proof:` line, then the flip follows.

## 4. Update the work folder's `session.md`

- The file is the `session.md` of the work folder this chat holds, `.workkit/state/<work>/session.md`, and no other: another chat's folder is that chat's (`docs/hooks.md` § `workflow:work`). A chat holding none writes none.
- One bullet per item of this piece of work now in flight or queued, each pointing at its issue.
  - The batches themselves are `workkit batch`'s plan, never bullets here: `## Queue` holds only what comes next outside it.
- DELETE the bullets the issues now hold: the file is a queue, not a journal.
- The 40-line bar and the 350-character bullet cap hold (spec § Capture, `docs:session-guard`).

## 5. End with the Filed trail: what this run CHANGED

- The trail reports actions; it is not an audit log. It is the reply's `**🗂️ Filed**` section, the one shape `workkit:triage` prints too.
- ONE bullet per issue this run touched. Never one line per action, never a raw URL.
- Every bullet reads in the cold-reader line (`docs/project-state.md` § Restating an issue): each is an issue line saying what the issue is for, and everything the run did to it (comments, filings, flips), in plain words, is its one trailing clause.
- Items verified as already on the board get ONE count line, after the issue bullets, never a line each.
- Agents still running at the checkpoint get ONE note bullet, after the count line and last in the trail: which are running and where a resume picks them up. It sits inside the trail, above the bold line, never as a paragraph under it.

```
**🗂️ Filed**
- **1. [workkit#209](url) [qa]: review parity lens:** a mechanism built unlike its siblings went unnoticed in review; the review skill's new Parity lens reads each diff for one. Commented your "watch it a few days" ruling, so it waits unshipped until you pass it.
- **2. [workkit#637](url) [complete]: palette failure line:** the desktop settings page overwrote the palette's failure line; now the line stays until the next action. Flipped to status:complete on your "637 looks good", so the next ship carries it.
- **3. [workkit#211](url) [inbox]: findings on the wrong repo:** findings about workkit made in another repo's session were filed on the home repo instead of the workkit repo. Filed as a bug, status:inbox, for triage to route.
- **4. Verified six earlier items**: already on their issues.
- **5. Two builders still running**: the builders for [workkit#212](url) and [workkit#213](url) are still working. Both claims are on their issues, so a new session picks them up from there.

**✅ Safe to compact or continue in a new session.**
```

- The trail is the whole reply: nothing prints before it but the timestamp.
- `**✅ Safe to compact or continue in a new session.**` prints ONLY when every enumerated item is on the board, and it is the reply's LAST line: nothing prints under it.
- An item still unfiled: the last line starts `Still unfiled:` followed by what is left, and the bold line does not print. For example: `Still unfiled: the owner's ruling on the palette colors.`
- A command that fails or is refused is one line of the trail, above the bold line, and the bold line still prints.
- The bold line ends the checkpoint reply alone, whatever the reason the checkpoint ran: a reply in a turn that ran no checkpoint never ends on it.
- A sign-off after a task notification is one short line with no bold line, never a second trail.
- A local harness may warn under a checkpoint reply that breaks this shape; nothing in the kit does.

## Rules

- Every rule under `workkit:triage` § Rules binds here, including never inventing priority and `(check placement)` for the ambiguous ones.
- Idempotent: a run with nothing new says so and writes nothing to the board. It is still a clean run.
