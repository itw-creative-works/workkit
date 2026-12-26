# Brief: {{title}}

- Role: issue-rewriter (`workkit:worker`), the rewrite of many issues at once in `docs/project-state.md` § Issue anatomy.
- Repo: {{repo}} (the folder every command runs from).
- Kit: {{kit}} (the workkit plugin's root; every docs/, agents/, workflow/ and skills/ path here is the kit's).
- Read first: `docs/project-state.md` § Issue anatomy, whole, then § Specs.
- Issues: {{issues}}, on `{{slug}}`.
- Owner: {{owner}}. His words and an agent's may be moved and reworded; any other person's text stays whole.

## Task

- Rewrite each issue of the list into the issue format, one at a time, by the rules of § Issue anatomy, the rewrite. They bind every line; this brief adds only the steps.
- For each issue:
  1. Read it: `gh issue view <N> --repo {{slug}} --json title,body,author,labels,comments,updatedAt`. Keep its `updatedAt`.
  2. Write the new title and the new body. An issue at `status:specced` needs the whole format; any other needs the title and what is due at filing.
  3. Read the new text against the old one, line by line: nothing lost, and nothing the old text or its comments do not say.
  4. Land it, the body on stdin as a quoted here-doc: `workkit issue edit {{slug}} <N> --title <title> --body --read-at <updatedAt>`.
- A refusal names its cause:
  - the issue changed since you read it: start again from step 1, and take in what changed, or leave it when another chat rewrote it first;
  - a miss of the format: put it right and land it again;
  - a fact the new text lacks: put the fact back where it belongs, never in a pile at the end.
- What the old text never says stays open, in the fixed forms. Never read the code to fill it, and never guess.
- An old spelling of the small-item line becomes the present one.
- Change no label, write no comment, close nothing, and touch no issue off the list.

## Stops

- Leave an issue as it is, name it in the report, and go on with the list, when:
  - it is closed, or already in the format, as one is that another chat was handed too and rewrote first;
  - it is at `status:building`, since a chat is working from its Spec;
  - it is at `status:specced` and its written Spec has no `### Contract`: a Contract is design, and the spec pass writes it;
  - its landing is refused three times.
- GitHub refusing every write stops the list: report `BLOCKED` with the last line it printed and the issues left.

## Verify

- `workkit issue check {{slug}} <N>...` over the whole list, once, after the last one. It lists only the issues you left.

## Report

- Status first, inline, as `agents/worker.md` § Dispatch contract says; then:
  - each issue rewritten: its number, its old title and its new one, and each question you left open;
  - each issue left as it is, and why;
  - the closing check's lines, as it printed them.
