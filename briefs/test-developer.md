# Brief: {{title}}

- Role: test-developer (`workkit:worker`), defined in `docs/agents.md` § Crew sizing.
- Repo: {{repo}}
- Kit: {{kit}} (the workkit plugin's root; every docs/, agents/, workflow/ and skills/ path here is the kit's).
- Read first: {{guides}}
- Spec: the `### Contract` of {{issue}}, and its text above `## Spec`.
  - Where this brief and the Contract differ, the Contract wins; say so in the report.

## Task

{{task}}

- Write one test per Contract case, from the Contract and that text, never from the source.
  - A feature-developer builds the source at the same time, and its files are not yours to read.
- Red first.

## The bar

- Worth: a case earns its place only if its failure means real behavior broke. Never:
  - a test of a test helper;
  - an expected value computed from the implementation;
  - a language or library guarantee;
  - a removed string's absence or any removed feature;
  - a file's existence or bit, unless the code under test set that mode or bit (its save, write, mkdir or copy); a chmod of the case's own is setup, though the hook counts it as an act;
  - a regex over source text;
  - a prose pin, a wording repeat, a duplicate break or a log-line check.
- What a look can check once goes in the `Proof:` line.
- Cost:
  - in-process through a seam unless the wiring is under test;
  - a world from `seeded()`, copied per case;
  - scratch from `mkTmp()`;
  - no fixed path, port or sleep;
  - a wait bound is the shared timeout, the `timeout` a positive `t.waitFor` passes, or a short bound passed as a negative `t.waitFor`'s `timeout` (`docs/tests.md` § Node's own tools first);
  - a timing case asserts order, never a duration;
  - a live probe behind a named flag that skips with its reason.
- The full lists: `docs/tests.md` § The bar.

## Paths

- Yours: {{paths}}
- The other roles': {{other-paths}}. Touch none of them.
- Every file edit goes through the Edit or Write tool, never a script run from Bash.
  - A write hook's bounce is fixed, or reported to the manager. It is never worked around.

## Verify

- Run: {{tests}}, then the suite of every module that requires a file you changed: its importers, one grep of the package's source per changed file for its basename (`docs/project-state.md` § The proof).
  - Run it once before the report.
- Report your run's result as you saw it.
  - What that run proves is `docs/agents.md` § Crew sizing's.

## Report

- Status first, inline, as `agents/worker.md` § Dispatch contract says; then:
  - the files touched, and each test with the Contract case it asserts;
  - your run's summary lines, as you saw them;
  - any Contract case with no test, and why;
  - where this brief and the Contract differed, and which you followed.
