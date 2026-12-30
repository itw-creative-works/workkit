# Brief: status {{repo}}

- Role: status-scout (`workkit:scout`), handed the status brief by `skills/status/SKILL.md` § The handoff.
- Repo: {{repo}}
- Kit: {{kit}} (the workkit plugin's root; every docs/, agents/, workflow/ and skills/ path here is the kit's).
- Read first: `skills/status/SKILL.md`, whole, with the Read tool: you have no Skill tool, so that file is the skill you run.

## Settled in the main chat

- Mode: {{mode}}
  - Bare (the full digest), `qa` or `build`, as the skill's § Modes names them.
- Scope: {{scope}}
  - This repo (the skill's § Repo mode) or every project (its § Global mode).

## Plan

{{plan}}

- The lines `workkit batch show` printed, or the note the skill's § Rules puts here when the plan was not read: the digest's **Up next** reads them.
- Under them, the prompt's `workkit next:` line and whether his yes to its step is kept, or the note that the prompt carried none: the digest's next step is the step it names.

## Task

- Run the skill's reads for that mode and scope, and write the digest in its shape.
- The reads the skill names are yours, the roster and the home repo's settings included; search nothing past them.
- Read only: never edit an issue, a label or a file, and start no work.

## Report

- Status first, inline, as `agents/scout.md` § Dispatch contract says; then the digest, in the skill's shape for the mode, ending on its last section.
