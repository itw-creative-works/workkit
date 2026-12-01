# Brief: {{title}}

- Role: spec-worker (`workkit:worker`), the spec pass of `skills/feature/SKILL.md` § 0a.
- Repo: {{repo}}
- Kit: {{kit}} (the workkit plugin's root; every docs/, agents/, workflow/ and skills/ path here is the kit's).
- Read first: {{guides}}, then `docs/project-state.md` § Issue anatomy and § Specs.
- Issue: {{issue}}, its body and every comment (`gh issue view <N> --comments`).

## Task

{{task}}

- The task carries the owner's words and the rulings on this issue: each lands in the draft as a spec statement, in the owner's terms.
- Read the issue and the code yourself: the files the change touches, every consumer it implies, every helper it can reuse.
- A fact is yours to find; a decision is never yours to guess (`skills/interview/SKILL.md` § Rule zero).
- Draft the issue's whole body: `## Description`, then `## Spec` opening with one plain sentence stating the behaviour rule, then its `### Contract` (Files, Names, Cases).
- Where a decision is the owner's, the draft takes your recommended option, so it stays whole.

## Out

- Write the draft to {{out}}, whole, with the Write tool: it is the one file you write.
- Change nothing in the repo, and write nothing to GitHub: no comment, no body edit, no label.

## Stops

- An issue you cannot read, or a task the issue contradicts, stops the draft: report `BLOCKED`, naming what is missing and what you tried.
- A decision only the owner can make never stops it: it goes in the report.

## Report

- Status first, inline, as `agents/worker.md` § Dispatch contract says; then:
  - the draft's path;
  - each design choice you made, with the option you turned down;
  - each decision only the owner can make, in the question shape of `skills/interview/SKILL.md` § How questions are asked;
  - each fact you could not find, and where you looked.
