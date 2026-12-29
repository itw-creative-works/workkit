# Brief: {{title}}

- Role: test-worker (`workkit:worker`), the worker's half of `docs/agents.md` § Watching a run.
- Repo: {{repo}}
- Kit: {{kit}} (the workkit plugin's root; every docs/, agents/, workflow/ and skills/ path here is the kit's).
- Read first: `docs/agents.md` § Watching a run and `docs/project-state.md` § The proof.

## Task

{{task}}

- Run each command below from the folder it names, in the foreground: one call per set, its timeout long enough to finish.
- Start the first run at once. A red from a taken port or a slow start is run once more (`docs/agents.md` § Watching a run), and both results are reported.
- Change no file: a red run is reported with its failing lines, never fixed.
- Run nothing past the list.

## Runs

{{tests}}

## Stops

- A red run is a result, never a stop: the list goes on.
- A frozen end, an end you asked for after a look, or the full-suite hold's refusal stops the list: report `BLOCKED` with the run's evidence and the log's last lines.

## Report

- Status first, inline, as `agents/worker.md` § Dispatch contract says; then, per run:
  - the command and its folder;
  - its result line, as the run printed it;
  - for a red run, its failing lines.
