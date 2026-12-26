# Brief: {{title}}

- Role: spec-worker (`workkit:worker`), the spec pass of `skills/feature/SKILL.md` § 0a.
- Repo: {{repo}}
- Kit: {{kit}} (the workkit plugin's root; every docs/, agents/, workflow/ and skills/ path here is the kit's).
- Read first: {{guides}}, then `docs/project-state.md` § Issue anatomy, § Who decides and § Specs.
- Issue: {{issue}}, its title, its body, every comment and its `updatedAt` (`gh issue view <N> --json title,body,comments,updatedAt`).

## Task

{{task}}

- The task carries the owner's words and the rulings on this issue: each lands in the draft as a spec statement, in the owner's terms.
- Read the issue and the code yourself: the files the change touches, every consumer it implies, every helper it can reuse.
- A fact is yours to find (`skills/interview/SKILL.md` § Rule zero).
- `decisions.ask` is `{{ask}}` for this issue: § Who decides says which choices are the owner's at that level. The rest are yours to make.
- Draft the whole issue, title and body, in the issue format (§ Issue anatomy), its Spec in two parts (§ Specs).
  - An issue in another shape is rewritten in the same draft, by the rules of the rewrite there.
- Each ruling and each choice you make goes in `## Decisions`, with who made it and the date.
- Where a choice is the owner's, the draft takes your recommended option, so it stays whole, and `## Decisions` holds its `- Open:` line until the ruling comes.

## Out

- Write the draft's body to {{out}}, whole, with the Write tool: it is the one file you write.
- Change nothing in the repo, and write nothing to GitHub: no comment, no body edit, no label.

## Stops

- An issue you cannot read, or a task the issue contradicts, stops the draft: report `BLOCKED`, naming what is missing and what you tried.
- A choice of the owner's never stops it: it goes in the report as a question.

## Report

- Status first, inline, as `agents/worker.md` § Dispatch contract says; then:
  - the draft's path, its title, and the issue's `updatedAt` as you read it, which the landing takes;
  - each choice you made, with the option you turned down;
  - each choice of the owner's, a question in the shape of `skills/interview/SKILL.md` § How questions are asked;
  - each fact you could not find, and where you looked.
