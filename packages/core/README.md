# workkit-core

- The test runner and test library of [workkit](https://github.com/itw-creative-works/workkit), as an npm package.
- It runs every suite in parallel worker processes, the slowest first, prints each suite's output whole as it ends, and ends on one totals line.

## Use it

```sh
npm i -D workkit-core
```

- Then set the repo's test script to the package's bin:

```json
{ "scripts": { "test": "workkit test" } }
```

- Suites that need one service (an emulator, a seeded store) start it once for the run through `sharedProgram` (below), each in a part of its own on it, and still run side by side.
- A package whose service has no such parts runs its suites one at a time with `--pool=1` in that script, and renames no file:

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
- The bin runs only `test` and `tools`; any other verb exits 2 and names the global `workkit` command it belongs to.
  - With the workkit plugin installed, the global `workkit tools` runs the plugin's own copy of this bin at the repo root.

## The run

- A suite is a file named `*.test.js`, `*.test.mjs` or `*.test.cjs`, anywhere under the folder the run starts in, the package root under `npm test`.
  - Each runs in its own process, at most as many at once as `--pool=<n>` says (below), else the machine's cores less one.
  - Test runs going at the same time share those cores, so beside another run yours takes fewer, always at least one. `WORKKIT_TEST_SHARE=off` in the environment turns that off ([docs/tests.md](https://github.com/itw-creative-works/workkit/blob/main/docs/tests.md), § The kit's runner, the share).
  - Never read: `node_modules`, a file or folder whose name starts with `.` or `_`, and a file git ignores; only a path after `--` that git itself ignores lifts that last rule, for every suite under it (below).
  - Nor a folder below the start folder that holds its own `package.json`: a nested package runs its own suites.
  - A start folder inside a git-ignored folder, at any depth, holds no suite, even one a path names.
  - Outside a git work tree, or with no `git` on the PATH, nothing is skipped as ignored. Any other git failure stops the run with git's message, but a path after `--` git cannot answer for (one through a link, say) reads as not ignored.
  - No folder name is special: `test/`, `tests/` and `lib/` are read like any other.
  - A suite's printed name is its path from the start folder, with `/` on every platform (`test/hooks/x.test.js`).
- The suites that run side by side, the parallel wave, start by how long each last took, the longest first, a suite with no time before them all. At `--pool=1` the order is by name.
  - A suite's block prints whole as soon as it ends, under its name and its time, `▶ test/x.test.js (1.2s)`. The failures and the skipped cases below the totals are listed by suite name.
  - Each run keeps the times of its suites, and of its workspace packages by their folders, in `~/.cache/workkit/test-times/<package name>.json` (the folder's name where there is none), one write at its end. A run under `--filter` writes none, and one with `WORKKIT_TEST_SHARE=off` neither reads nor writes them.
    - Nor does one in a folder `mkTmp` made, unless a named package is in it.
    - It keeps those of the runs it goes on from too, one in cloud sessions included (`WORKKIT_TEST_DONE`, below). A red suite or package keeps none, so its older time stands.
    - Beside them it keeps how many cases each suite had when it last ran whole and green, by which a run in cloud sessions finds one that only this computer has.
- A suite named `*.serial.test.js` (`.mjs` and `.cjs` too) runs alone, after the parallel wave: the serial suites run one at a time, in sorted order, whatever the width `--pool` sets.
- The runner runs Node suites and nothing else, and reads no list file. A case that must not run on a machine skips itself in its own suite, each by a `skip` value of its own.
- A path after `--` is read from the start folder too, a `\` in it read as `/`: a suite file, or a folder naming every suite under it by the bare run's rule.
  - A folder named beside a path inside it steps aside, so only the inner path's suites run: `workkit test dist-test dist-test/a.test.js` runs `dist-test/a.test.js` alone, whatever the order, for a tracked folder or a git-ignored one at any depth.
    - So `npm test -- <file>` narrows a test script that names a folder (`"test": "<build> && workkit test dist-test"`).
    - A folder with no named path inside it names every suite under it, and a suite two kept paths name runs once.
  - A path git ignores runs all the same, asked of the path itself, so one inside an ignored folder counts: a file is one suite, a folder every suite under it by every rule but the ignore rule.
  - A folder git does not ignore, and the start folder (`.`), still skip what git ignores under them.
  - An argument that names no suite that way and holds `*`, `?`, `[` or `{` is a pattern, standing for the suites it matches as if each were typed: `workkit test "test/**/*.test.js"`, quoted so no shell expands it.
    - Node's `path.posix.matchesGlob` matches it against each suite's printed name: `**` crosses folders, `*` does not, `{a,b}` is either. A `\` is a `/`, so nothing escapes a character.
    - It picks only from the suites its folders before the first pattern character name as a path, so it never picks a file that path would not.
    - A folder named beside it steps aside when a suite it matched is inside; the pattern never does.
- A path that names no suite fails the run before any suite starts: `No suite matches <arg>`.
  - A folder holding no suite, or holding its own `package.json`, is such a path, and so is a pattern that matches none.
  - Each path is judged as typed, before a folder steps aside, so `dist-test dist-test/missing.test.js` fails naming `dist-test/missing.test.js`.
- `--filter=<text>` runs only the cases whose full name (the `describe` path and the case's name, joined by spaces) holds the text as typed, case and every character counting.
  - The run prints `filter: <text>` first. A case left out prints nothing, and a suite with no case left prints nothing and is no failure.
  - A suite with no case left still runs its top-level hooks in order and ends at once: an `after` from the library waits until every `before` that started has settled (below).
  - No case matching anywhere, the root's own and every workspace package's, is `No case matches <text>`, exit 1. An empty text is `--filter needs a text`, the flag twice `--filter is given once`.
  - The workspace packages start as on a bare run, each handed the text (below); a filter with suite paths starts none.
- `--pool=<n>`, once, anywhere among the arguments, runs at most `n` suite files at once in the parallel wave; `--pool=1` runs them one at a time, in sorted order.
  - The value is decimal digits alone, 1 or more. An empty one is `--pool needs a number`, the flag twice `--pool is given once`, any other value `--pool must be a whole number, 1 or more, got <value>`, each exit 1 before anything runs.
  - A width above the machine's cores less one adds nothing, since every run shares those (above); with `WORKKIT_TEST_SHARE=off` it counts whole.
  - A package sets it in its own `test` script. A typed width never overrides the script's: `npm test -- --pool=4` on a script carrying `--pool=1` is the flag twice, exit 1. To try another width, edit the script.
  - From a workspace root it sets the width of the root's own wave and of its package pool (below), and never reaches a package: each package's width is the one its own `test` script sets.
- A folder with no suite, and no workspace package to start, fails the run: `No test file found (*.test.js, *.test.mjs, *.test.cjs)`.
- A run with no suite path, bare or under its flags alone (`--filter`, `--pool`), from a root whose `package.json` lists `workspaces` (a literal folder, or `dir/*`) then runs each workspace package's own `npm test` in a pool, at most as many at once as `--pool` says (else the machine's cores less one), in folder order.
  - A package's stdout and stderr are held, read in arrival order, and print whole on the root's stdout under `▶ <package name>: npm test` once it and every package before it have ended, painted as a suite block is.
  - Once a package's `npm` exits, the root waits one grace for its pipes, then reports it, so a child its script left running never holds the run.
  - A package with no `test` script is not started. Each package must run this runner: one whose run writes no summary line fails as `✗ <name>: its test script did not run workkit's runner`, with ` (exit <code>)` after it when it exited other than 0.
  - Under a filter each runs `npm test -- --filter=<text>`, the text one argument. npm appends it to the package's script, so a script ending in the runner takes it (`node pre.js && workkit test`); one ending in another command does not, and its cases all run.
    - On Windows the text arrives whole through Git Bash, which the starter uses when Git for Windows is there; without it the starter runs `npm.cmd`, whose `%*` reads the line again, so it escapes each argument twice and the text arrives whole there too.
    - Each is handed `WORKKIT_TEST_NO_MATCH=<file>` too (below): a run with no matching case adds one line there, and the package is the row `⊘ <name>: no case matches`, with no count and no failure.
    - A package whose runs counted a pass or a failure is never that row, the line written or not: its counts and its exit code decide.
      - So a script chaining a passing run and one matching nothing (`workkit test a && workkit test b`) exits 1, the row `✗ <name> (exit 1)`.
  - The run ends with a row per package, `✓ <name>`, `⊘ <name>: no case matches` or `✗ <name> (exit <code>)`, in folder order, and its totals add the packages' counts and name them: `(Ns, K suites, P packages)`.
  - A signal that ends the run while packages run ends each of them, starts no more, and prints no block, no row and no totals line; the exit is 128 plus the signal's number. A package's run has no timeout of its own.
- The run ends with `N passed, M failed (Ns, K suites)` and a `slowest:` line, then names every skipped case, then every failure; any failure exits 1.
  - Off Windows a `SIGINT`, `SIGTERM` or `SIGHUP` that ends the run prints nothing more: no block for a suite that ends meanwhile and no totals line; the exit is 128 plus the signal's number.
- Its lines are plain text, with no time stamp, painted as they print by Node's own rule for stdout (`util.styleText`): color at a terminal or under `FORCE_COLOR`, none on a pipe, in a file or under `NO_COLOR`, which wins over `FORCE_COLOR`.
  - A `✓` mark is green, a `✗` line red, a `⊘` line and `slowest:` gray, a `▶` line, a `[outer › inner]` heading, the totals line and `Failures:` bold; any other line is left as it is.
  - `node node_modules/workkit-core/test/lib/paint.js` is the same painter as a filter: it reads standard input and writes each whole line painted, so a plain log shows in color.
- Each suite file has a timeout, in milliseconds: the file's own `suiteTimeout(<ms>)`, else `WORKKIT_SUITE_TIMEOUT=<ms>` in the run's environment, else `SUITE_TIMEOUT`, 600000 ms.
  - A file states its own with one `suiteTimeout(<ms>)` from the door, called by that name, its argument one whole-number literal, best as a statement at the file's top level before any case; every other file keeps the run's:

```js
const { test, toolCase, suiteTimeout } = require('workkit-core/test');

suiteTimeout(1_800_000);
toolCase('the end-to-end run', process.execPath, ['e2e/run.js']);
```

  - So `WORKKIT_SUITE_TIMEOUT=60000` shortens every file that states none, and a file that states its own keeps it.
  - One rule reads a value, in the file and in the environment alike: decimal digits with no leading zero, a `_` allowed between two digits, a positive whole number at most 2147483647 (the most node's timer holds). So `1_200_000` is 1200000 ms; `010`, `0_10`, `1.5`, `1e6`, a sign or any other text is refused.
  - A `WORKKIT_SUITE_TIMEOUT` off the rule fails the run before any suite starts, whether or not a file states its own: `WORKKIT_SUITE_TIMEOUT must be a positive whole number of milliseconds, got <value>` (an empty value shows as `''`).
  - The runner reads each picked file's `suiteTimeout(` call from its text before it starts any worker; a call in a comment, a string, a template or a regex is none, and so is a definition or a method of that name. A bad call fails the run before any suite starts, with one line, `<suite>:<line>: <message>`:
    - a literal that is 0, has a leading zero, or is above 2147483647: `suiteTimeout must be a positive whole number of milliseconds, got <literal as written>`;
    - an argument that is no whole-number literal (a name, a string, a sum, `1.5`, `1e6`), none, or more than one: `suiteTimeout() takes one whole-number literal`;
    - a second call in one file: `suiteTimeout() is called once`, at the second call's line.
  - At run time the call records the value in the suite's own process, so its `toolCase` and `modCase` take it too, under the runner and under `node <file>` alone. It throws the same lines for a bad value and a second call, each failing the file as `load <suite>`.
    - Under `node <file>` alone, a call after a `toolCase` or `modCase` throws `suiteTimeout() comes before the first toolCase or modCase`.
    - Under the runner a call through another name (an alias, `h.suiteTimeout`), which the read cannot see, throws `suiteTimeout() must be called by its own name at the top level, where the runner reads it`, since the runner's watchdog never took its value.
    - Under the runner a `toolCase` or `modCase` called before the call the read found has run throws at its call, so the tool never starts: `suiteTimeout(<n>) was read by the runner but never ran before the first toolCase or modCase`.
      - That covers a call placed after the case and one that never runs (inside a function never called, say).
    - The runner's worker hands the suite the value it read in `WORKKIT_SUITE_FILE_TIMEOUT`, an internal variable the door deletes as it loads, so no program the suite starts reads it.
  - A worker still running with no result when its timeout passes has its process group ended, and its file is one failure, `run <suite>`: `timed out after <n>ms without a result; last output: ...`.
    - A child the suite starts detached leads its own group, so it is the suite's own to end.
  - Once the suite's own process exits, the worker waits one grace for its output to close, then reports; a child the suite left running is left alive.
  - A suite whose own process stays alive (an open server) waits for the timeout. So a case closes what it opens in `t.after` or an `after` hook.
- Each suite file has a memory limit, with all that runs in its process group: `WORKKIT_SUITE_MEMORY=<MB>` in the run's environment, else 8192 MB, or half of the computer's memory where that is less.
  - The value follows the timeout's rule; one off it fails the run before any suite starts: `WORKKIT_SUITE_MEMORY must be a positive whole number of megabytes, got <value>`.
  - The runner looks every 2 seconds (every 10 on Windows) at the memory of each worker's process group and the output it holds for it. One past the limit is ended as a timeout ends it, and the run goes on; where no look could be made, a line after the totals says so.
    - Its file is one failure, `run <suite>`: `took more than <n> MB of memory (<m> MB seen); last output: ...`, and its block holds the last 1 MB of its output.
  - A child the suite starts detached leads its own group, so it is not counted. How the looking works and what it costs: [docs/tests.md](https://github.com/itw-creative-works/workkit/blob/main/docs/tests.md), § The kit's runner.
- `WORKKIT_TEST_DONE=<file>`, which the workkit plugin's script shell sets for a bare `npm test` in a Claude Code session, names the file of what ended green on exactly this code since its last full green run. It sets one for each run that goes to cloud sessions too.
  - The run leaves those suites and workspace packages out, says so first, and adds each one it runs as it ends; one that skipped a case is not green there, so it runs again. One that was red before and is green now is named after the totals: `red before, green now with no change: <suite or package>`.
  - A script may call the runner several times: a call under another variable, filter, folder or Node version goes on from its own ends. Two calls alike in all of these cannot be told apart, so each of them runs everything.
  - A run in cloud sessions shares such a file between computers. Each session runs its part of the suites and packages, two per core at once with no `--pool`; here a suite then runs only the cases it skipped there, and each package gets the file too.
    - A suite with another number of cases there than its last whole green run here had runs whole, since a case registered only here leaves no other trace: `<suite>: 12 cases ran there and 15 are known here, so the whole file runs`.
    - The file, the parts and what of them runs here: [docs/tests.md](https://github.com/itw-creative-works/workkit/blob/main/docs/tests.md), § The kit's runner and § A run in the cloud.
  - The runner takes the variable out of its environment at its start, so no suite reads it, and no package's run any but a shared one. Unset, the run is whole.
- `WORKKIT_TEST_SUMMARY=<file>`, which `workkit proof red` sets for its command and a root run sets for each workspace package it starts, has the run add one line to that file on every exit it makes itself: `{"passed":<n>,"failed":<n>}`, the totals line's counts, the packages' included.
  - A forced end (`SIGKILL`, any signal on Windows) writes none.
  - A run that stops before any suite ran writes both as 0. Unset, no file is written.
  - The runner takes the variable out of its environment at its start, so a run a suite starts writes no line.
- `WORKKIT_TEST_NO_MATCH=<file>`, which a root run sets for each workspace package it starts under a filter, has a run that ends with no matching case add one line to that file: the filter text, as a JSON string.
  - The runner takes it out of its environment at its start, as it does the summary file's, so a run a suite starts writes none.
- `WORKKIT_TEST_SKIPS=<file>`, which the workkit plugin's script shell sets for a run in a Claude Code session that is not the bare root's, has a run that reaches its totals add one line to that file: how many cases it skipped, a workspace package that skipped any counting one.
  - The runner takes it out of its environment at its start, as it does the summary file's.
- `WORKKIT_ROOT_PACKAGE=1`, which a root run sets for each workspace package it starts, tells the kit's script shell to save no log of that package's run: the root run's saved log already holds the package's block.
- `WORKKIT_TEST_COVERED=1`, which a root run sets for each workspace package it starts, tells that package's run that its first worker is counted in the root's part of the shared cores.
  - The runner takes it out of its environment at its start, so a run a suite starts never reads it.
- `WORKKIT_TEST_FOLDER=<folder>`, which the runner sets for its suites and for each workspace package it starts, names the folder the run's suites share what they need in (`seeded` with a `share`, `sharedProgram`, below).
  - The runner and the library take it out of their environment as they load, so a run or a program a suite starts never reads it. The folder goes when the run ends.
- Every suite runs on Node's own runner, through its `run()`; no file's text is read to pick a shape, and the runner reads a file's text for its `suiteTimeout` call alone.
  - Its block heads a case with its `describe` path, `[outer › inner]`, and prints one line per case: `✓ name`, `✗ name`, or `⊘ name: reason` for a skip or a todo.
  - Under a failed case: each distinct message down its error's `cause` chain, one per line, then the first stack frame in the suite file found along that chain, so a timed-out `t.waitFor` prints `waitFor() timed out`, its last look's assertion and that assertion's line. A failed hook prints its thrown message.
  - A case's `t.diagnostic()` lines and its own prints sit under it at the case indent; Node's own totals lines never print.
  - A skipped `describe` prints one `⊘` line for all its cases.
  - A test holding a failing subtest counts one failure, the subtest's; a passing one counts beside its subtests.
  - The failure and skip lists name a case `<suite> › <describe path> › <case>`; a failure's messages down its `cause` chain are joined there by `: `.
- A suite that fails whole is one failure:
  - `load <suite>`: it died of an uncaught error, or would not parse, before any case ran (Node's own report, never a line the suite printed);
  - `run <suite>`: a late failure after its cases, an exit or a signal, an exit before its cases are reported (`exited with code 0 without a result`, the cases counted kept), its output held open by a process it started, or the timeout, each with its message;
  - `empty <suite>`, `registered no test`: it registered no case, or its process exited before Node reported any (a first case calling `process.exit(0)`).
  - A suite in the old shape fails as `load` or `empty` and counts no pass.
- A run a case starts (`workkit test` in a scratch folder) is a run of its own: the runner drops `NODE_TEST_CONTEXT`, under which Node's runner runs nothing.
  - A case that starts a suite file with `node <file>` passes an env without that variable.
- Under Node's runner (`NODE_TEST_CONTEXT` set), a child a suite starts that would get the suite's stdout (`stdio: 'inherit'`, a `fork` with no `stdio`) gets its stderr, so its output never lands among the result frames Node reads; the library and the runner's preload both load that guard, and a child given a pipe or a file keeps it.
- A git a suite starts runs with git's own `maintenance.auto` off, so a commit in a test's repo starts no `git maintenance` beside it. The library and the runner's preload both put it in the suite's environment, in the variables git reads (`GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_<n>`, `GIT_CONFIG_VALUE_<n>`).
  - It goes behind the settings already given there, once, and a `maintenance.auto` among them stands. A workspace package's `npm test` is started without it.

## The library

- `workkit-core/test` is ES, and `require()` loads it as well. It ships its types (`test/index.d.ts`): the case functions keep Node's own (`node:test`, so a type-check needs `@types/node`, 22 or later), and every kit helper has its own; it exports no type.
- Node's own test tools come first: a suite checks with `node:assert/strict`, taken from Node itself, and waits with a case's `t.waitFor`. The library holds a helper only where Node has none, each listed with why in [docs/tests.md](https://github.com/itw-creative-works/workkit/blob/main/docs/tests.md), § Node's own tools first.
- A suite is Node's own shape, and runs alone with `node <file>`:

```js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  describe, test, before, mkTmp, needs, SPAWN_TIMEOUT,
} = require('workkit-core/test');

describe('notes', () => {
  let dir;
  before(() => { dir = mkTmp('notes-'); });

  test('a written note reads back', (t) => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'hello');
    t.diagnostic(`wrote ${path.join(dir, 'a.txt')}`);
    assert.strictEqual(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'hello', 'the note read back');
  });

  test('a late note arrives', async (t) => {
    setImmediate(() => fs.writeFileSync(path.join(dir, 'b.txt'), 'late'));
    const read = () => fs.readFileSync(path.join(dir, 'b.txt'), 'utf8');
    await t.waitFor(() => assert.strictEqual(read(), 'late', 'the late note'), { timeout: SPAWN_TIMEOUT });
  });
});

describe('render', { skip: needs('ffmpeg') }, () => {
  test('encodes a frame', () => {
    assert.strictEqual(1 + 1, 2, 'the sum');
  });
});
```

- A `describe` body runs when the file is collected, before any case: setup that must run between cases lives in a hook or in the case.
- The cases: Node's own `describe` and `mock`; Node's hooks, each behind the `t.waitFor` fix below, `before` and `after` in hook order too; and `test` and `it`, Node's behind one thin wrap.
  - A case's and a hook's `t.waitFor` stops looking once it has settled. Node's own looks on when an async look in flight at the timeout then rejects, which holds the suite's process open until its file's timeout.
    - It holds for every `t` a file waits on: a case's, one marked `.only`, `.todo` or `.expectFailure` included, a subtest's and a hook's. A file that takes every word from `node:test` gets Node's own.
  - A `before` starts when Node calls it, as Node's does; an `after` first waits until every `before` that started has settled, passed or failed.
    - A `before` Node ends on its `timeout` or `signal` stops holding the `after` then; one with neither that never settles holds it for good.
  - A case that states no `timeout` gets `CASE_TIMEOUT`, 120000 ms; one that states its own keeps it.
  - `test.before`, `test.after`, `test.beforeEach` and `test.afterEach` (and `it`'s) are the library's hooks; `test.only`, `test.todo` and `test.expectFailure` are Node's behind that `t.waitFor` fix alone; `test.skip` and every other property of Node's word are Node's own.
  - The wrap's limits: a case marked `.only`, `.todo` or `.expectFailure`, and one stating `timeout: null`, get no default; a subtest inherits its parent's limit.
  - Under `node <file>`, Node's reporter names the library's wrap file as the location of a case or a top-level `before` or `after`; the kit runner names the suite: a case's failure frame its line, a top-level hook's failure `run <suite>`.
- A skip is Node's `skip` option, its value `false` or the reason text, never another falsy value: `false` and `undefined` run the case, `true` or a reason skips it.
  - For `''`, `0` or `null`, Node runs a case's body anyway and labels it skipped, and on a `describe` it cancels the children, which fails the run.
  - `needs(...tools)`: `false` when every command is on PATH. With one missing, a cloud session (`CLAUDE_CODE_REMOTE` is `true`) gets the reason, `needs <tool>` (several: `needs hugo, ffmpeg`).
    - Anywhere else, CI included, it throws `needs <tool>, not installed`, never a quiet skip.
    - At the top level (an outer `describe`'s `skip`, or a bare statement) the file fails as it is collected (`load <suite>`). In a case's `skip` inside a `describe`, the throw fails that `describe` and cancels its other cases.
    - A bare `needs('hugo');` statement throws the same way outside a cloud session; in one it does nothing, so the value goes in a `skip` option.
  - `noDisplay(seams)`: `false` where a window can open (any platform but Linux, or Linux while `DISPLAY` or `WAYLAND_DISPLAY` holds a value), else the reason, for a case that opens one: `toolCase('the editor host', process.execPath, [file], { skip: noDisplay() })`. Its seams are the platform and the env.
- Printing: `indentRest` and `indentWriter`, a quoted text or a child's output kept off column zero, at `CASE_INDENT`. A case's own note is Node's `t.diagnostic()`.
- Scratch and worlds: `mkTmp(prefix)`, a temp folder removed at exit; `seeded(build)`, a folder built once per process and copied per case.
  - `mkTmp`'s folder is named `<prefix>workkit-<pid>-<tag>.<six characters>`, the tag a check computed from the pid, so one a killed run left says which process it was. The workkit plugin's daily cleanup removes it a day on.
  - A seed holds no Windows junction (npm's link to a workspace package is one): the copy turns it into a real folder, so make such a link in each copy.
  - `seeded(build, { share: '<name>' })` builds the folder once for the whole run, by the first suite that asks for that name and shape, while every other waits for it and copies it. One name is one build.
    - An `async` build needs a `share`, else the copy throws, and makes the copier `async` too. A build that throws fails its caller, and the next caller builds.
  - A link inside a seed is relative and stays inside it: an absolute one would lead every copy to the one seed.
- A program the suites of a run share, an emulator or a server: `sharedProgram(name, { command, args, cwd, env, ready, timeout })`, started once per run by the first suite that asks:

```js
const fs = require('node:fs');
const { before, sharedProgram } = require('workkit-core/test');

let app;
before(async () => {
  app = await sharedProgram('server', {
    command: process.execPath,
    args: ['server.js'],
    ready: ({ log }) => {
      const port = /port (\d+)/.exec(fs.readFileSync(log, 'utf8'))?.[1];
      return port && { url: `http://127.0.0.1:${port}` };
    },
  });
});
```

  - `ready({ pid, log })`, plain or `async`, gets the program's pid and the path of the log file its output goes to. Its answer is awaited, and it is asked again and again until that is anything but `undefined`.
    - A throw or a rejection fails that caller at once, with the reason and the end of the log. So a `fetch` that may fail while the program starts catches that: `const res = await fetch(url).catch(() => undefined);`.
  - It resolves that answer, plain JSON, to every caller of every suite. Each suite uses a part of its own on the program (a project id, a database, an account), since what a case changes is never shared.
  - A program that ends first, or is not ready after `timeout` ms (`SPAWN_TIMEOUT`), fails that caller with the end of its log, and the next caller starts it again.
  - The command stays in the foreground: once its first process ends, what that left in its process group is ended too. One that dies in the middle of the run fails the next caller alike, and the caller after that one starts it again.
  - It ends with its whole process group when the run does, within a few seconds even when the runner was killed.
- A name is shared across a workspace root's run and its packages. A run a suite starts shares nothing with it, and a suite run by `node <file>` shares with nobody and ends its programs at its exit.
- The runner's per-file timeout: `SUITE_TIMEOUT`, and a file's own `suiteTimeout(<ms>)` (above); the grace it waits for a suite's output after its exit, and for a workspace package's after its `npm` exits: `PIPE_GRACE_MS`.
- Processes on one timeout (`SPAWN_TIMEOUT`, 60000 ms, the default `timeout` of `run` and `start`): `run`, `start` (with `end()` climbing SIGINT, SIGTERM, SIGKILL), `endTree`, `endGroup` (the same ladder over a detached leader's group), `groupLives` (whether that group still has a member), `alive`, `readPid`, `pidIn` (the pid a file holds, or 0 while it is absent, empty or not yet a whole number).
  - `run(cmd, args, { cwd, env, input, timeout })` and `start(cmd, args, { cwd, env, input, stdin, timeout, detached })` take those options alone: any other key throws at the call, before any child starts, `run() takes cwd, env, input and timeout, not <name>` or `start() takes cwd, env, input, stdin, timeout and detached, not <name>`.
  - `run` and `start` launch through `workkit-core/run`: on Windows every argument goes quoted and verbatim, and a given `env` keeps what Windows needs to start a child (`ComSpec`, `SystemRoot`, `PATHEXT`, `TEMP`, `TMP`).
  - `start`'s child has its stdin ignored. With `input` the text is written to it, then it is closed. With `stdin: 'open'` it stays open, after any `input`, for the caller to write and end through `child.stdin`, and Node closes it once the child is gone; `end()` and the timeout end the process, and close no stream first. Any other `stdin` throws at the call.
  - `endTree(pid, signal, seams)` on Windows runs `taskkill.exe` from `System32` under `SystemRoot`, never through PATH, and throws when it cannot start. Its seams are the platform, the program runner and `SystemRoot`.
  - A target `endGroup` or `end()` still counts alive after SIGKILL throws `<who>: pid <N> survived SIGKILL`.
    - For a group where `/proc` exists, each member it still shows follows, with its stat state: `; still in its group: <pid> (<state>), <pid> (<state>)`.
    - Both live in `test/lib/proc-state.js`, outside `workkit-core/test`: the text is `survivedText(who, pid, members)`, the members `groupMembers(pgid)`, `[{ pid, state }]`, empty without `/proc`.
  - `alive(pid)` is false for anything but a positive integer, and for a process that ended and is not yet collected. `groupLives(pid)` is false once every member of the group is.
- `QUIET_GIT`: those three git variables holding `maintenance.auto` off, for an environment a suite builds from nothing (`{ ...QUIET_GIT, PATH }`).
- Suite discovery: `findSuites(root, named)` (every suite under the start folder, absolute paths, sorted; `named`, absolute paths inside it, adds the suites under each one git ignores, as the run's paths do), `suiteName(root, file)` (its printed name), `POOL` (the width a run takes with no `--pool`, the machine's cores less one).
- Another tool's run as one case: `toolCase(name, command, args, { cwd, env, skip })` registers one case, `name`, that starts the tool through `start`, detached, so ending it ends its whole process tree.
  - What is left of that tree once the tool ends is ended before the case reports. On Windows that end reaches no grandchild once the tool has exited, `start`'s `end()` limit ([docs/tests.md](https://github.com/itw-creative-works/workkit/blob/main/docs/tests.md), § The kit's runner).
  - It passes when the tool exits 0, and fails on any other end with one line saying how it ended (its exit code, its signal, or `timed out after <n>ms`, the milliseconds it was given), then its whole output; a tool that does not start fails it, `<command> did not start: <why>`.
  - Its timeout is the file's `suiteTimeout`, else `WORKKIT_SUITE_TIMEOUT`, else `SUITE_TIMEOUT`, the tool ended 20000 ms before it (at half of it when that is less); a bad `WORKKIT_SUITE_TIMEOUT` throws at the call. `skip`, a reason or `false`, goes to the case; any other option key throws at the call, `toolCase() takes cwd, env and skip, not <name>`.
- A plugin's own tests: `modCase(folder)` registers one case, `claude plugin test (<the folder's own name>)`, that runs `claude plugin test <folder>` there through the kit's program starter (a `claude.cmd` on Windows too).
  - It passes when the tool exits 0, and fails on any other end, its message holding how it ended, each `(fail) <name>` test and the tool's output.
  - With no `claude` on the PATH it is skipped, `no claude binary on PATH`; a `claude` that is found (any file or link on the PATH named `claude`, or on Windows also `claude` with a `PATHEXT` ending, runnable or not, a link to nothing included) but does not start fails it, `claude did not start: <message>`; `--filter` and paths treat it as any case.
  - Its timeout is the file's `suiteTimeout`, else `WORKKIT_SUITE_TIMEOUT`, else `SUITE_TIMEOUT`, since it holds the whole tool run; the tool is ended 20000 ms before it (at half of it when that is less), failing the case with `timed out after <n>ms` and its output.
  - A folder that does not exist throws `modCase: no folder <folder>` at the call, failing the suite.
- Checks and waits: none of the library's own. A suite takes `assert` from `node:assert/strict` and waits with `t.waitFor` on its case's or hook's context, a positive wait passing `timeout: SPAWN_TIMEOUT`; a check's message names what is checked, and Node prints its diff under it.
  - `waitTimedOut(err)`: true when a `t.waitFor` rejection timed out on an assertion (its `cause` is Node's `AssertionError`). A negative wait passes it as the validation, `await assert.rejects(t.waitFor(() => assert.ok(seen()), { interval: 1, timeout: 300 }), waitTimedOut, 'nothing came')`, so a condition that threw anything else fails the case.
- Cases that run inside an app (a page, a service worker, an Electron process), each reporting one event line, `EVENT_PREFIX` (`__WORKKIT_TEST__`) then a JSON `{ id, name, status, durationMs, reason?, error?, value? }`:
  - `eventLine(event)`: the line, never broken across two. It reads nothing outside its own body, so `eventLine.toString()` runs in any realm: the whole app side the kit ships, with no check for the app.
  - `parseEventLine(line)`: the event, `null` for an ordinary line, a throw `not a valid event line: <line>` for a prefixed line that is no event.
  - `appCases(cases, drive, { timeout })`: one case per `{ id, name, check? }`, settled by its line, plus a last case, `app session`, failing on an unknown id, a second report, a bad line or a rejected `drive`. Any option but `timeout` throws at the call, `appCases() takes timeout, not <name>`.
    - `check(value)` runs in Node on the JSON `value` the case's `passed` line carries, awaited, so Node's `assert` and its diff are the failure; a `check` with no `value`, or a `value` with no `check`, fails the case.
    - `drive(onLine)`, called once when the first of its cases a run selects starts, starts the program and hands over each line it prints (Node's `readline` reads a child's); a case with no line fails when it settles.
  - The launch of a browser or Electron stays in the framework that needs it: [docs/tests.md](https://github.com/itw-creative-works/workkit/blob/main/docs/tests.md), § Cases that run inside an app.

- `workkit-core/run` is the kit's program starter (`spawnSync`, `spawn`, `execFileSync`, `launchOf`, `windowsQuoted`), CommonJS.
  - It is `child_process`'s calls, with the real Windows launch of a bare name, a `#!` script or a `.cmd`.
- What a test must be worth and may cost, and the shape every runner keeps: [docs/tests.md](https://github.com/itw-creative-works/workkit/blob/main/docs/tests.md).

## License

- [FSL-1.1-MIT](https://github.com/itw-creative-works/workkit/blob/main/LICENSE.md), the same as workkit.
