# workkit-core

- The test runner and test library of [workkit](https://github.com/itw-creative-works/workkit), as an npm package.
- It runs every suite in parallel worker processes, prints each suite's output whole and in order, and ends on one totals line.

## Use it

```sh
npm i -D workkit-core
```

- Then set the repo's test script to the package's bin:

```json
{ "scripts": { "test": "workkit test" } }
```

- A package whose suites share one service (an emulator, a seeded store) runs them one at a time with `--pool=1` in that script, and renames no file:

```json
{ "scripts": { "test": "workkit test --pool=1" } }
```

- `npm test` runs every suite in the repo; `npm test -- test/x.test.js` runs only that file, `npm test -- test/hooks` every suite under that folder, and `npm test -- --filter=alpha` only the cases whose name holds `alpha`.
- With the workkit plugin installed, `workkit test` and `workkit test test/x.test.js` in a terminal do the same.
  - The global command hands its arguments to `npm test`.
  - Inside `npm test`, npm puts this package's bin first on PATH.
- `workkit tools` prints every command the suites name through `needs()`, one per line, sorted and unique.
  - So a cloud setup can install them.
  - It reads the suites without loading one.
  - A `needs()` argument that is not a string literal is one `✖ tools: <file>:<line>: needs() takes string literals only` line, exit 1.
- `workkit convert [paths...]` rewrites each suite in the old shape (an exported runner function on the removed words) in place onto Node's test functions through `workkit-core/test`.
  - No path means every suite a bare run finds; a path names suites by the bare run's rule, so a path git ignores names none, and one naming no suite is `No suite matches <arg>`, exit 1, before any file is touched.
  - It prints `converted <path> (<n> cases)` (`(1 case)` for one), or `left <path>:<line> <why>` with the file left byte for byte, and exits 0 once it ran.
  - It leaves a removed word with no mapped form, likeliest of all (`failureOf`, `stripAnsi`, the harness `log`), or a local named like one, as `uses <word>, which has no mapped form here`.
    - A `log` the file owns stays as written: one no require takes, or, when only the harness line takes it, one in a block declaring it with a value and no default, or taking it as a parenthesised parameter of a block-bodied function.
    - A file that takes `log` from any other require, or reads it off a module bound whole, is left.
    - `failureOf` becomes `expect(fn).toThrow(...)` or `await expect(promise).rejects...` from `workkit-core/test`.
  - It also leaves cases made in a loop, an awaited line or a helper call between cases, a whole-file skip, and a backtick inside a template's placeholder (`a template literal nested in another template's placeholder`).
  - And a constant or same-file alias one group declares and a later one reads (`<name>, a constant of an earlier group, read in a later one`), and, as a last guard, a text that would hold an `expect` with no matcher.
  - So a repo runs it, then converts by hand each file it lists. The mapping in full: [docs/tests.md](https://github.com/itw-creative-works/workkit/blob/main/docs/tests.md).
- The bin runs only `test`, `tools` and `convert`; any other verb exits 2 and names the global `workkit` command it belongs to.
  - With the workkit plugin installed, the global `workkit tools` and `workkit convert` run the plugin's own copy of this bin at the repo root.

## The run

- A suite is a file named `*.test.js`, `*.test.mjs` or `*.test.cjs`, anywhere under the folder the run starts in, the package root under `npm test`.
  - Each runs in its own process, as many at once as `--pool=<n>` says (below), else the machine's cores less one.
  - Never read: `node_modules`, a file or folder whose name starts with `.` or `_`, and a file git ignores; only a path after `--` that git itself ignores lifts that last rule, for every suite under it (below).
  - Nor a folder below the start folder that holds its own `package.json`: a nested package runs its own suites.
  - A start folder inside a git-ignored folder, at any depth, holds no suite, even one a path names.
  - Outside a git work tree, or with no `git` on the PATH, nothing is skipped as ignored. Any other git failure stops the run with git's message, but a path after `--` git cannot answer for (one through a link, say) reads as not ignored.
  - No folder name is special: `test/`, `tests/` and `lib/` are read like any other.
  - A suite's printed name is its path from the start folder, with `/` on every platform (`test/hooks/x.test.js`).
- A suite named `*.serial.test.js` (`.mjs` and `.cjs` too) runs alone, after the parallel wave: the serial suites run one at a time, in sorted order, whatever the width `--pool` sets.
- The runner runs Node suites and nothing else, and reads no list file. A case that must not run on a machine skips itself in its own suite.
  - A `test/lib/serial.js` left in the repo stops the run before any suite, exit 1: `test/lib/serial.js is no longer read: name a suite *.serial.test.js to run it alone`.
  - A `test/lib/skip.js` does the same: `test/lib/skip.js is no longer read: skip a case in its own suite`.
- A path after `--` is read from the start folder too, a `\` in it read as `/`: a suite file, or a folder naming every suite under it by the bare run's rule.
  - A folder named beside a path inside it steps aside, so only the inner path's suites run: `workkit test dist-test dist-test/a.test.js` runs `dist-test/a.test.js` alone, whatever the order, for a tracked folder or a git-ignored one at any depth.
    - So `npm test -- <file>` narrows a test script that names a folder (`"test": "<build> && workkit test dist-test"`).
    - A folder with no named path inside it names every suite under it, and a suite two kept paths name runs once.
  - A path git ignores runs all the same, asked of the path itself, so one inside an ignored folder counts: a file is one suite, a folder every suite under it by every rule but the ignore rule.
  - A folder git does not ignore, and the start folder (`.`), still skip what git ignores under them.
- A path that names no suite fails the run before any suite starts: `No suite matches <arg>`.
  - A folder holding no suite, or holding its own `package.json`, is such a path.
  - Each path is judged as typed, before a folder steps aside, so `dist-test dist-test/missing.test.js` fails naming `dist-test/missing.test.js`.
- `--filter=<text>` runs only the cases whose full name (the `describe` path and the case's name, joined by spaces) holds the text as typed, case and every character counting.
  - The run prints `filter: <text>` first. A case left out prints nothing, and a suite with no case left prints nothing and is no failure.
  - A suite with no case left still runs its top-level hooks in order and ends at once: an `after` from the library waits until every `before` that started has settled (below).
  - No case matching anywhere, the root's own and every member's, is `No case matches <text>`, exit 1. An empty text is `--filter needs a text`, the flag twice `--filter is given once`.
  - The workspace members start as on a bare run, each handed the text (below); a filter with suite paths starts none.
- `--pool=<n>`, once, anywhere among the arguments, runs at most `n` suite files at once in the parallel wave; `--pool=1` runs them one at a time, in sorted order.
  - The value is decimal digits alone, 1 or more. An empty one is `--pool needs a number`, the flag twice `--pool is given once`, any other value `--pool must be a whole number, 1 or more, got <value>`, each exit 1 before anything runs.
  - A package sets it in its own `test` script. A typed width never overrides the script's: `npm test -- --pool=4` on a script carrying `--pool=1` is the flag twice, exit 1. To try another width, edit the script.
  - From a workspace root it sets the width of the root's own wave and of its member pool (below), and never reaches a member: each member's width is the one its own `test` script sets.
- `--alone=<names>`, once, anywhere among the arguments, comma-separated, names the workspace members that run one at a time, live, after the member pool, each a member's package name or its folder from the root (`packages/backend`).
  - It belongs in the root's own `test` script (`"test": "workkit test --alone=packages/config,packages/backend"`), so the bare root run keeps it.
  - An empty list or an empty name (`--alone=a,,b`) is `--alone needs a member name`, the flag twice `--alone is given once`, and a name matching no member `No member matches <name>`, each exit 1 before any suite runs.
  - A named member with no `test` script is not started, and a run with suite paths starts no member, so it sets a well formed list aside; a badly formed one ends it all the same.
- A folder with no suite, and no workspace member to start, fails the run: `No test file found (*.test.js, *.test.mjs, *.test.cjs)`.
- A run with no suite path, bare or under its flags alone (`--filter`, `--pool`, `--alone`), from a root whose `package.json` lists `workspaces` (a literal folder, or `dir/*`) then runs each member's own `npm test` in a pool, as many at once as `--pool` says (else the machine's cores less one), in folder order; the members `--alone` names run after it, one at a time, in folder order.
  - A pooled member's stdout and stderr are held, read in arrival order, and print whole on the root's stdout under `▶ <member name>: npm test` once it and every pooled member before it have ended, painted as a suite block is. A run-alone member prints live under the same heading.
  - Once a pooled member's `npm` exits, the root waits one grace for its pipes, then reports it, so a child its script left running never holds the run.
  - A member with no `test` script is not started. Each member must run this runner: one whose run writes no summary line fails as `✗ <name>: its test script did not run workkit's runner`, with ` (exit <code>)` after it when it exited other than 0.
  - Under a filter each runs `npm test -- --filter=<text>`, the text one argument. npm appends it to the member's script, so a script ending in the runner takes it (`node pre.js && workkit test`); one ending in another command does not, and its cases all run.
    - On Windows the text arrives whole through Git Bash, which the starter uses when Git for Windows is there; without it the starter runs `npm.cmd`, whose `%*` reads the line again, so it escapes each argument twice and the text arrives whole there too.
    - Each is handed `WORKKIT_TEST_NO_MATCH=<file>` too (below): a run with no matching case adds one line there, and the member is the row `⊘ <name>: no case matches`, with no count and no failure.
    - A member whose runs counted a pass or a failure is never that row, the line written or not: its counts and its exit code decide.
      - So a script chaining a passing run and one matching nothing (`workkit test a && workkit test b`) exits 1, the row `✗ <name> (exit 1)`.
  - The run ends with a row per member, `✓ <name>`, `⊘ <name>: no case matches` or `✗ <name> (exit <code>)`, the pooled members first, and its totals add the members' counts and name them: `(Ns, K suites, P members)`.
  - A signal that ends the run while members run ends each of them, starts no more, and prints no block, no row and no totals line; the exit is 128 plus the signal's number. A member's run has no deadline of its own.
- The run ends with `N passed, M failed (Ns, K suites)` and a `slowest:` line, then names every skipped case, then every failure; any failure exits 1.
  - Off Windows a `SIGINT`, `SIGTERM` or `SIGHUP` that ends the run prints nothing more: no block for a suite that ends meanwhile and no totals line; the exit is 128 plus the signal's number.
- Its lines are plain text, with no time stamp, painted as they print by Node's own rule for stdout (`util.styleText`): color at a terminal or under `FORCE_COLOR`, none on a pipe, in a file or under `NO_COLOR`, which wins over `FORCE_COLOR`.
  - A `✓` mark is green, a `✗` line red, a `⊘` line and `slowest:` gray, a `▶` line, a `[outer › inner]` heading, the totals line and `Failures:` bold; any other line is left as it is.
  - `node node_modules/workkit-core/test/lib/paint.js` is the same painter as a filter: it reads standard input and writes each whole line painted, so a plain log shows in color.
- Each suite file has a deadline of 600 seconds (`SUITE_DEADLINE`); `TEST_DEADLINE=<seconds>` sets it for one run.
  - A worker still running with no result when it passes has its process group ended, and its file is one failure, `run <suite>`: `timed out after <n>s without a result; last output: ...`.
    - A child the suite starts detached leads its own group, so it is the suite's own to end.
  - A `TEST_DEADLINE` that is no positive number, or above 2147483 (more than node's timer holds), fails the run before any suite starts.
  - Once the suite's own process exits, the worker waits one grace for its output to close, then reports; a child the suite left running is left alive.
  - A suite whose own process stays alive (an open server) waits for the deadline. So a case closes what it opens in `t.after` or an `after` hook.
- `WORKKIT_TEST_SUMMARY=<file>`, which `workkit proof red` sets for its command and a root run sets for each member it starts, has the run add one line to that file on every exit it makes itself: `{"passed":<n>,"failed":<n>}`, the totals line's counts, the members' included.
  - A forced end (`SIGKILL`, any signal on Windows) writes none.
  - A run that stops before any suite ran writes both as 0. Unset, no file is written.
  - The runner takes the variable out of its environment at its start, so a run a suite starts writes no line.
- `WORKKIT_TEST_NO_MATCH=<file>`, which a root run sets for each member it starts under a filter, has a run that ends with no matching case add one line to that file: the filter text, as a JSON string.
  - The runner takes it out of its environment at its start, as it does the summary file's, so a run a suite starts writes none.
- Every suite runs on Node's own runner, through its `run()`; no file's text is read to pick a shape.
  - Its block heads a case with its `describe` path, `[outer › inner]`, and prints one line per case: `✓ name`, `✗ name`, or `⊘ name: reason` for a skip or a todo.
  - Under a failed case: its message and the first stack frame in the suite file. A failed hook prints its thrown message.
  - A case's `t.diagnostic()` lines and its own prints sit under it at the case indent; Node's own totals lines never print.
  - A skipped `describe` prints one `⊘` line for all its cases.
  - A test holding a failing subtest counts one failure, the subtest's; a passing one counts beside its subtests.
  - The failure and skip lists name a case `<suite> › <describe path> › <case>`.
- A suite that fails whole is one failure:
  - `load <suite>`: it died of an uncaught error, or would not parse, before any case ran (Node's own report, never a line the suite printed);
  - `run <suite>`: a late failure after its cases, an exit or a signal, an exit before its cases are reported (`exited with code 0 without a result`, the cases counted kept), its output held open by a process it started, or the deadline, each with its message;
  - `empty <suite>`, `registered no test`: it registered no case, or its process exited before Node reported any (a first case calling `process.exit(0)`).
  - A suite in the old shape fails as `load` or `empty` and counts no pass.
- A run a case starts (`workkit test` in a scratch folder) is a run of its own: the runner drops `NODE_TEST_CONTEXT`, under which Node's runner runs nothing.
  - A case that starts a suite file with `node <file>` passes an env without that variable.
- Under Node's runner (`NODE_TEST_CONTEXT` set), a child a suite starts that would get the suite's stdout (`stdio: 'inherit'`, a `fork` with no `stdio`) gets its stderr, so its output never lands among the result frames Node reads; the library and the runner's preload both load that guard, and a child given a pipe or a file keeps it.

## The library

- `workkit-core/test` is ES, and `require()` loads it as well. It ships its types (`test/index.d.ts`): the case functions keep Node's own (`node:test`, so a type-check needs `@types/node`, 22 or later), and every kit helper has its own.
  - A matcher added with `expect.extend` is typed by augmenting `Matchers`: `declare module 'workkit-core/test' { interface Matchers<R> { toBeFoo(): R } }`.
- A suite is Node's own shape, and runs alone with `node <file>`:

```js
const fs = require('node:fs');
const path = require('node:path');
const {
  describe, test, before, expect, mkTmp, needs,
} = require('workkit-core/test');

describe('notes', () => {
  let dir;
  before(() => { dir = mkTmp('notes-'); });

  test('a written note reads back', (t) => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'hello');
    t.diagnostic(`wrote ${path.join(dir, 'a.txt')}`);
    expect(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8')).toBe('hello');
  });
});

describe('render', { skip: needs('ffmpeg') }, () => {
  test('encodes a frame', () => {
    expect(1 + 1).toBe(2);
  });
});
```

- A `describe` body runs when the file is collected, before any case: setup that must run between cases lives in a hook or in the case.
- The cases: Node's own `describe`, `beforeEach`, `afterEach` and `mock`; `before` and `after`, Node's in hook order; and `test` and `it`, Node's behind one thin wrap.
  - A `before` starts when Node calls it, as Node's does; an `after` first waits until every `before` that started has settled, passed or failed.
    - A `before` Node ends on its `timeout` or `signal` stops holding the `after` then; one with neither that never settles holds it for good.
  - A case that states no `timeout` gets `CASE_DEADLINE`, 120000 ms; one that states its own keeps it.
  - `test.before` and `test.after` (and `it`'s) are the library's `before` and `after`; `test.skip`, `test.todo`, `test.only` and every other property of Node's word are Node's own.
  - The wrap's limits: a case marked `.only` or `.todo`, and one stating `timeout: null`, get no default; a subtest inherits its parent's limit.
  - Under `node <file>`, Node's reporter names the library's wrap file as the location of a case or a top-level `before` or `after`; the kit runner names the suite: a case's failure frame its line, a top-level hook's failure `run <suite>`.
- A skip is Node's `skip` option, its value `false` or the reason text, never another falsy value: `false` and `undefined` run the case, `true` or a reason skips it.
  - For `''`, `0` or `null`, Node runs a case's body anyway and labels it skipped, and on a `describe` it cancels the children, which fails the run.
  - `needs(...tools)`: `false` when every command is on PATH. With one missing, a cloud session (`CLAUDE_CODE_REMOTE` is `true`) gets the reason, `needs <tool>` (several: `needs hugo, ffmpeg`).
    - Anywhere else, CI included, it throws `needs <tool>, not installed`, never a quiet skip.
    - At the top level (an outer `describe`'s `skip`, or a bare statement) the file fails as it is collected (`load <suite>`). In a case's `skip` inside a `describe`, the throw fails that `describe` and cancels its other cases.
    - A bare `needs('hugo');` statement throws the same way outside a cloud session; in one it does nothing, so the value goes in a `skip` option.
  - `hasLaunchd()`: whether this machine runs launchd.
  - `noDisplay(seams)`: `false` where a window can open (any platform but Linux, or Linux while `DISPLAY` or `WAYLAND_DISPLAY` holds a value), else the reason, for a case that opens one: `toolCase('the editor host', process.execPath, [file], { skip: noDisplay() })`. Its seams are the platform and the env.
- Printing: `indentRest` and `indentWriter`, a quoted text or a child's output kept off column zero, at `CASE_INDENT`. A case's own note is Node's `t.diagnostic()`.
- Scratch and worlds: `mkTmp(prefix)`, a temp folder removed at exit; `seeded(build)`, a folder built once per process and copied per case. A seed holds no Windows junction (npm's link to a workspace package is one): the copy turns it into a real folder, so make such a link in each copy.
- The runner's per-file deadline: `SUITE_DEADLINE`; the grace it waits for a suite's output after its exit, and for a pooled member's after its `npm` exits: `PIPE_GRACE_MS`.
- Processes on one deadline (`SPAWN_DEADLINE`): `run`, `start` (with `end()` climbing SIGINT, SIGTERM, SIGKILL), `endTree`, `endGroup` (the same ladder over a detached leader's group), `groupLives` (whether that group still has a member), `until`, `elapsedUntil`, `alive`, `readPid`, `pidIn` (the pid a file holds, or 0 while it is absent, empty or not yet a whole number).
  - `run` and `start` launch through `workkit-core/run`: on Windows every argument goes quoted and verbatim, and a given `env` keeps what Windows needs to start a child (`ComSpec`, `SystemRoot`, `PATHEXT`, `TEMP`, `TMP`).
  - `start`'s child has its stdin ignored. With `input` the text is written to it, then it is closed. With `stdin: 'open'` it stays open, after any `input`, for the caller to write and end through `child.stdin`, and Node closes it once the child is gone; `end()` and the deadline end the process, and close no stream first. Any other `stdin` throws at the call.
  - `endTree(pid, signal, seams)` on Windows runs `taskkill.exe` from `System32` under `SystemRoot`, never through PATH, and throws when it cannot start. Its seams are the platform, the program runner and `SystemRoot`.
  - A target `endGroup` or `end()` still counts alive after SIGKILL throws `<who>: pid <N> survived SIGKILL`.
    - For a group where `/proc` exists, each member it still shows follows, with its stat state: `; still in its group: <pid> (<state>), <pid> (<state>)`.
    - Both live in `test/lib/proc-state.js`, outside `workkit-core/test`: the text is `survivedText(who, pid, members)`, the members `groupMembers(pgid)`, `[{ pid, state }]`, empty without `/proc`.
  - `alive(pid)` is false for anything but a positive integer, and for a process that ended and is not yet collected. `groupLives(pid)` is false once every member of the group is.
- Suite discovery: `findSuites(root, named)` (every suite under the start folder, absolute paths, sorted; `named`, absolute paths inside it, adds the suites under each one git ignores, as the run's paths do), `suiteName(root, file)` (its printed name), `POOL` (the width a run takes with no `--pool`, the machine's cores less one).
- Another tool's run as one case: `toolCase(name, command, args, { cwd, env, skip })` registers one case, `name`, that starts the tool through `start`, detached, so ending it ends its whole process tree.
  - What is left of that tree once the tool ends is ended before the case reports. On Windows that end reaches no grandchild once the tool has exited, `start`'s `end()` limit ([docs/tests.md](https://github.com/itw-creative-works/workkit/blob/main/docs/tests.md), § The kit's runner).
  - It passes when the tool exits 0, and fails on any other end with one line saying how it ended (its exit code, its signal, or the seconds it was given), then its whole output; a tool that does not start fails it, `<command> did not start: <why>`.
  - Its deadline is the run's suite deadline, the tool ended 20 seconds before it (at half of it when that is less); a bad `TEST_DEADLINE` throws at the call. `skip`, a reason or `false`, goes to the case.
- A plugin's own tests: `modCase(folder)` registers one case, `claude plugin test (<the folder's own name>)`, that runs `claude plugin test <folder>` there through the kit's program starter (a `claude.cmd` on Windows too).
  - It passes when the tool exits 0, and fails on any other end, its message holding how it ended, each `(fail) <name>` test and the tool's output.
  - With no `claude` on the PATH it is skipped, `no claude binary on PATH`; a `claude` that is found (any file or link on the PATH named `claude`, or on Windows also `claude` with a `PATHEXT` ending, runnable or not, a link to nothing included) but does not start fails it, `claude did not start: <message>`; `--filter` and paths treat it as any case.
  - Its deadline is the run's suite deadline (`TEST_DEADLINE`, else `SUITE_DEADLINE`), since it holds the whole tool run; the tool is ended 20 seconds before it (at half of it when that is less), failing the case with its output.
  - A folder that does not exist throws `modCase: no folder <folder>` at the call, failing the suite.
- Assertions: `expect(actual, message?)`, with Jest's names and behaviour (its `expect` 29.7) plus Vitest's `toBeTypeOf`.
  - The matchers: `toBe`, `toEqual`, `toStrictEqual`, `toMatchObject`, `toBeTruthy`, `toBeFalsy`, `toBeDefined`, `toBeUndefined`, `toBeNull`, `toBeNaN`, `toContain`, `toHaveLength`, `toHaveProperty`, `toMatch`, `toBeInstanceOf`, `toBeTypeOf`.
  - Then `toBeGreaterThan`, `toBeGreaterThanOrEqual`, `toBeLessThan`, `toBeLessThanOrEqual`, `toBeCloseTo` and `toThrow`.
  - The forms: `.not`, `.resolves`, `.rejects`, and `.not` after either of the last two.
  - A failed matcher throws an `Error` named `AssertionError` that carries `actual` and `expected`.
    - Its message is `expected <actual> to <verb> <expected>`, `not to` under `.not`, led by `<message>: ` when one was given.
  - A misused matcher (a value of the wrong kind, a length that is no whole number) throws an `AssertionError` too, under `.not` as well.
  - `expect.fail(message)` throws the `AssertionError` with that message.
  - `expect.extend(matchers)` adds matchers, each `(actual, ...args) => ({ pass, message })`, `message` a function returning the failure text.
    - Inside one, `this.isNot` and `this.promise` (`''`, `'resolves'` or `'rejects'`) say how it was called. A built-in's name throws.
  - It has no asymmetric matchers (`expect.any`), snapshots or mocks.
- Cases that run inside an app (a page, a service worker, an Electron process), each reporting one event line, `EVENT_PREFIX` (`__WORKKIT_TEST__`) then a JSON `{ id, name, status, durationMs, reason?, error? }`:
  - `eventLine(event)`: the line, never broken across two. It reads nothing outside its own body, so `eventLine.toString()` runs in any realm: the whole app side the kit ships.
  - `parseEventLine(line)`: the event, `null` for an ordinary line, a throw `not a valid event line: <line>` for a prefixed line that is no event.
  - `appCases(cases, drive, { timeout })`: one case per `{ id, name }`, settled by its line, plus a last case, `app session`, failing on an unknown id, a second report, a bad line or a rejected `drive`.
    - `drive(onLine)`, called once when the first of its cases a run selects starts, starts the program and hands over each line it prints (Node's `readline` reads a child's); a case with no line fails when it settles.
  - The launch of a browser or Electron stays in the framework that needs it: [docs/tests.md](https://github.com/itw-creative-works/workkit/blob/main/docs/tests.md), § Cases that run inside an app.

- `workkit-core/run` is the kit's program starter (`spawnSync`, `spawn`, `execFileSync`, `launchOf`, `windowsQuoted`), CommonJS.
  - It is `child_process`'s calls, with the real Windows launch of a bare name, a `#!` script or a `.cmd`.
- What a test must be worth and may cost, and the shape every runner keeps: [docs/tests.md](https://github.com/itw-creative-works/workkit/blob/main/docs/tests.md).

## License

- [FSL-1.1-MIT](https://github.com/itw-creative-works/workkit/blob/main/LICENSE.md), the same as workkit.
