---
name: interview
description: Alignment grill, a categorized sweep of every assumption and decision the human owns, asked in chat rounds with recommendations, closing by sending the answers to the spec worker, which writes the spec from them. - Use when starting ambiguous work, before a real spec is written, or on "interview me", "grill me", "ask me questions".
user-invocable: true
disallowed-tools: AskUserQuestion
---

# Interview: grill thoroughly, go easily

- Two jobs, one mechanism: surface EVERY assumption and decision the human owns, and pre-work each one so answering is nearly effortless.
- The output is not a transcript. It is the `## Spec`, written from the answers.
- A thorough grill is what MAKES the go easy. The human authors every call that is theirs (spec § Who decides), one at a time, so reading the spec is recognition, not review.

## Rule zero: never ask what you can find out

- Facts are yours to find: read the code, the docs, and the issues (open AND closed), and run the command.
- A closed **not planned** issue is a recorded rejection.
- Rule zero filters FACTS, never DECISIONS. Which decisions are asked, and where the rest are written: spec § Who decides.

## The sweep: coverage is what makes it a grill

- Walk EVERY category against the task and collect the decisions each surfaces.
  - A weak sweep looks only at what blocks the next action; the decisions nobody thought of are where misalignment lives.

- **Scope**: what is in, what is explicitly OUT, the half-related thing the human may assume is included.
- **Behavior & edge cases**: empty states, conflicts, ordering, the second run, the weird input.
- **Failure**: loud or quiet, retry or stop, who hears about it and where.
- **Surface & naming**: what the human sees, where, in what words; names that matter to them.
- **Data & compatibility**: what is stored where, what migrates, what changes for existing consumers.
- **Testing depth**: what proof this change deserves above the floor global §6 sets.
- **Non-goals**: what is deliberately NOT being built, said out loud so it cannot creep back.

- Size the sweep and say it out loud:
  - A small item clears most categories with nothing to decide. Name the cleared category; never pad it with filler.
  - A subsystem gets as many rounds as its questions need.
  - Filler questions are as much a failure as missing ones.

## How questions are asked: chat rounds, never a form

- **In chat, never a form.** Never the AskUserQuestion tool (the frontmatter removes it).
- **Rounds**: questions are batched in themed rounds of 3–5, highest-stakes round first.
  - The one exception is a BOARD round, where every question settles what happens to one issue (build, park, close, talk): it asks for the one you recommend, the others its other choices.
  - One board round holds the whole board, because the human decides the set in one sitting.
  - It groups the issues by what the human must do: build on a yes / needs a design talk / stays parked unless pulled.
- **Every question explains its subject first, in plain words**, so the reader can decide without opening the issue. The subject's line and the question's own line say, before the choices:
  - what the issue or thing IS;
  - what is wrong or missing today;
  - what the decision changes in practice.
- Small words, short sentences, no codenames or labels standing in for an explanation. A title alone, or a line lumping several issues, is the defect.
- **One shape, every question**: the SSOT for how a decision is put to the human, about an issue or anything else, in an interview or any other reply.
  - The subject is a numbered item: its issue line (spec § Restating an issue) when it is an issue, else `**N. five words**:` naming the thing.
  - Each question about it is a sub-bullet under it, numbered with the item's number and its own, `N.1`, `N.2`, no period after it, never the next top number; items after it go on from N + 1. Each number is used once in a reply, so "5.1 yes" names one thing. A lone question with no subject is itself the numbered item.
  - Each choice is a lettered sub-bullet under its question, `a.`, `b.` and on, letters restarting per question, each a plain outcome.
  - Choice `a.`, the recommended one (the wording rule, below), is bold, tagged "(Recommended)", with one short sentence of why. No other choice carries the tag.
  - The human answers by number and letter ("1.1 a"), or with a plain "yes".
  - Never options inline in a paragraph, never plain option bullets, never a table.
  - Quality bar: the human can answer most questions with "yes" or a single word.

  ```
  - **1. [workkit#16](url) [inbox]: private-key auth:** Today the brand has no backend of its own, so signin has nowhere to verify a key.
    - **1.1 Run the backend in a new `targets/backend`, emulator only?** It decides what `npm start` boots.
      - **a. Yes, in a new `targets/backend`** (Recommended). `npm start` boots it with the rest.
      - b. No, point at another brand's backend through an env var.
  ```
- **The wording rule: choice `a.` is always the recommended one, and always what a plain "yes" means.** This is its one home; every other place points here.
  - The question asks for choice `a.`, so "yes" and "a" are one answer. Choice `a.` never opens with a no or a wait.
  - Never an open question ("Where does the backend run?"), and never one that offers two things ("Commit or push?").
  - Never a question that recommends its own no. To recommend against a thing, ask for the thing you do recommend.
  - It binds every decision put to the human, a design choice as much as a permission.
  - Good: "**1.1 Keep the old folder?**" with "**a. Yes, keep it** (Recommended)" and "b. No, delete it".
  - Bad: "**1.1 Delete the old folder?**" with "**a. No, keep it** (Recommended)" and "b. Yes, delete it". A "yes" agrees with the recommendation and orders the deletion.
- **A question for a permission opens with the act's word and names its repo, batch, issue or setting**: "Commit the 12 files?", "File it on `<owner/name>`?", "Go on batch 2?", "Raise batch.maxSize to 60?".
  - It says the act and its object and stops there, with no condition before or after it: that plain shape the kit records at once, with no model asked. Not ready to ask? Then ask when it is.
  - What it leaves out, or why, goes in the sentence after it. That sentence states a fact ("CI is green.") or what another act does ("The push waits for your word.").
    - It never answers the question, and holds no word of refusal, delay or condition about the act ("not", "only", "first", "until").
    - After an order of two acts it names neither of them.
  - No label over the question holds a condition or a time ("Once CI is green:", "Next week:").
  - Choice `a.` is "Yes" and the order itself ("a. Yes, commit them"), and only the tag follows the order in a choice's first sentence.
  - A choice that orders an act stands under a question that asks for an act or about leaving it ("Commit the 12 files?", "Leave the commit for now?"), never under one about words, docs or looks ("What should the button say?").
  - Good:

  ```
  - **2. the harness work**: 12 files are staged and the tests pass.
    - **2.1 Commit the 12 files?** The newsletter half stays in the folder.
      - **a. Yes, commit them** (Recommended). The tests pass on them.
      - b. No, wait.
  ```
  - Bad: "**2.1 Commit the harness half and leave the newsletter?**". It says more than the order, so the kit leaves it to a model at the stop, which may read it another way. A model that gives no answer records nothing of it: the human's yes opens nothing, the act is refused, and you ask again in the plain shape.
  - Which wordings are an ask and which are none: the table in the plugin's `docs/hooks.md` § `safety:owner-pass`.
  - Ask it in the final reply, ending in `?`, its choices under it: the kit records the ask from there, with no command to run, and the human's yes opens it.
  - Each choice asks for one act, or for acts joined by "and" ("b. Commit and push"). A yes grants only what its choice asks for, and one to a ship or a deploy is the whole process: every step still left, the deploy included.
  - A grant starts nothing: run the command after the yes, and every gate of it still judges it.
  - An ask waits until it is answered. A plain yes answers the newest reply that asked something, so put a waiting ask again whenever you ask about something else, an item to check too. He may answer one item of ten, and the other nine still wait.
  - An answered ask never comes back, a yes that still waits for its run too. Ask again only when what it asks about has changed, or when no yes opens its act any more, and say which.
  - A plain yes never passes a QA item, which takes its number or a word that says it passed. `agent:ok` is never asked for: no yes grants it.
- **Coupled questions are one question.** Before a round is printed, check every question against the others in it.
  - If answering one settles or reshapes another, the two are ONE question.
  - The coupled part becomes a lettered choice, a sub-bullet of choice `a.`, or a line inside the question, never a second numbered question.
  - The test: would the owner's answer to this question answer that one too? Then it is one question.
  - Bar: a round never carries two questions whose choices overlap or whose answers depend on each other.
- **Re-derive between rounds.** Each round's answers may kill or spawn later questions. Never march through a fixed script.
- **Mid-build (frontier mode)**: the level holds during a build too (spec § Who decides). What changes the next action is asked first.

## The close: the spec is written FROM the answers

- The interview runs on the questions the spec worker's report lists (the spec pass, `skills/feature/SKILL.md` § 0a).
- It is done when the `## Spec` exists (a written one with both its parts), not when the questions run out:

1. Close by sending the answers to that worker as rulings; it finishes the draft. Each decision the human made lands in `## Decisions` under their `@<login>` and as a spec statement in their terms. A default that clears a category is a choice made without them (spec § Who decides).
   - An interview asked for by itself, with no spec pass running, starts the spec worker (§ 0a) with the answers as its rulings.
   - A written Spec is its `### Plan`, whose first sentence states the behaviour rule, the line the owner's go answers, then its `### Contract` (the shape's home is spec § Specs).
   - A small item's Spec stays the literal `None needed: small item.`, with neither part.
2. Land the finished draft on the issue and flip it to `status:specced`. The owner's go is the recognition pass, not a review, and before it he may reject the Spec.
3. Durable rulings (preferences that outlive this task) get recorded verbatim and dated where they bind: `AGENTS.md`/`docs/` if doctrine, else a comment on the issue under their `@<login>` (spec § The pass).
4. Note rejected directions. A real proposal that died closes its issue as **not planned**, with the ruling in a comment under their `@<login>` (spec § The pass).

- Done-criteria: zero open decisions, and the issue at `status:specced`, in the issue format whole (spec § Issue anatomy).

## Never

- Never ask to reassure yourself ("shall I proceed?"). Proceed, per the autonomy rules.
- Never re-ask a decision recorded in the docs or on a closed issue. Cite it instead.
- Never flip a draft that still holds a question of the human's (spec § Specs).
