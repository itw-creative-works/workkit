# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Each entry is one short paragraph starting with its issue link; the depth lives in the commit it links to. Format rules: `docs/project-state.md` → "CHANGELOG entries".

## [Unreleased]

### Added
- [#694](../../issues/694) - `workkit issue check <owner/name>` lists each open issue that is not in the issue format, and what it misses. `workkit issue edit` now takes `--title`, and a new body needs `--read-at`, the time the issue was read, so an edit another chat made is never written over.
- [#696](../../issues/696) - You set how often Claude asks you to decide: `"decisions": { "ask": "some" }` in a settings file, or `all`, or `few`. A choice it makes without you is written on the issue, and the ones you would notice are listed when it asks for your go on a batch.
- [#702](../../issues/702) - A test file that takes more than 8 GB of memory, with the programs it runs, is stopped and fails by name. A program it starts detached is not counted. A test that never ends no longer fills your memory and disk. `WORKKIT_SUITE_MEMORY=<MB>` sets another limit.
- [#702](../../issues/702) - Test files of one run can share what they need. `seeded(build, { share: '<name>' })` builds a folder once, and each case still works in its own copy. `sharedProgram('<name>', ...)` starts one server or emulator for all. Both are gone when the run ends.
- [#655](../../issues/655) - When you ship workkit itself, every other repo on your computer that uses `workkit-core` gets the new version in the background, once the ship is done. So a slow npm holds up no ship. A log has a line per repo. The change goes out with that repo's next ship.
- [#689](../../issues/689) - A long test run can go to Claude's cloud sessions, uncommitted changes included, so your computer stays free. What was not green there runs here. `workkit setup --cloud-tests` leads you through the setup, one step at a time, and `workkit test --cloud` sends one run.
- [#689](../../issues/689) - Every repo with workkit on can use the cloud, with nothing to set in it, one whose packages are linked from another folder too. A script on another test runner stays on your computer.
- [#689](../../issues/689) - The cloud is a slot: `tests.cloud.provider` names one, `claude` by default, and another is one more file in `workflow/cloud/providers/`.
- [#689](../../issues/689) - With `tests.cloud.when` on `busy`, a test run expected to take over 5 minutes goes to the cloud by itself while your computer is busy, and one of over 20 minutes at any time. A file saved while a run gets ready to leave goes along.
- [#689](../../issues/689) - How long your tests take is kept from a run in the cloud as from one on your computer. So a suite that always went to the cloud and got shorter runs on your computer again.
- [#704](../../issues/704) - When your tests took over 20 minutes in the last check on GitHub, the next one runs them on several machines at once, so it ends well before its time limit. You set nothing. Every machine runs to its end, so one check shows every red test.

### Changed
- [#694](../../issues/694) - Every issue now has one format: the same headings in the same order, and a title of area then problem in 10 words or fewer. Claude cannot file or edit one out of it, and a new chat rewrites up to five it finds in an older shape.
- [#694](../../issues/694) - The daily heal now writes the kit's four issue forms again whenever a repo's copy differs, so every repo gets the new headings. A form you changed is replaced: give your own another name, and it is never touched.
- [#694](../../issues/694) - A status change or a close on the public repo yours is paired with needs no `Proof:` line any more. Its issues are copies, and the private issue, where the proof is, is still checked.
- [#693](../../issues/693) - Claude now plans a batch from your `priority:high` issues first and brings along every open issue that goes with them, whatever its priority. A waiting batch holding a high one goes ahead of those with none. The `Next:` line counts them: `from 5 open issues (2 high priority)`.
- [#697](../../issues/697) - Test runs going at the same time no longer each fill every core. All runs of `workkit test` on your computer share its cores less one, the most a wider `--pool` gets too. Each always keeps one worker, so none waits for another. `WORKKIT_TEST_SHARE=off` turns it off.
- [#697](../../issues/697) - Claude and its agents now start each test run at once, and never wait for a quieter computer by a script of their own. A run that ends red from a taken port or a slow start is run once more. Each open chat needs one `/reload-plugins`.
- [#702](../../issues/702) - In a chat, a narrowed test run already green on exactly this code says so at once. The Node version, your environment, the installed packages and built files must be the same too. `WORKKIT_TEST_AGAIN=1` runs it anyway.
- [#702](../../issues/702) - After a full test run that ended red, the next one on exactly the same code runs only what is not green yet, then counts as a full green run. It names each file that was red and is green now. Any change runs everything.
- [#702](../../issues/702) - `workkit test` starts the slowest test files first, so none is left running alone at the end. Each file's results print as it ends, with its time.
- [#700](../../issues/700) - On a Mac, the copies of your repo that a claim, `workkit proof red` and `workkit prove` make are quicker, and share the disk's space with the repo until a file changes. On every system, none of them waits any more while an old copy is deleted.
- [#703](../../issues/703) - The daily heal now makes two GitHub rulesets on the default branch, no branch protection: tests must pass before a merge, which an admin may skip, and no force push or deletion, for everyone. An old rule stays until you delete it under Settings, Branches.
- [#705](../../issues/705) - Opening a chat starts no program of workkit. The first message brings the notes, the issue counts and the daily heal, a later one what GitHub had not answered. The `Next:` line stands under its own reply, and a message stopped with Esc loses nothing. Open chats need one `/reload-plugins`.

### Fixed
- [#700](../../issues/700) - `workkit proof red` no longer deletes files of your repo through a link. It could where git does not ignore `node_modules`: each changed file there was gone after the proof, with nothing said. A folder replaced by a link to a place outside the repo was emptied the same way.
- [#694](../../issues/694) - The changelog check reads code blocks as GitHub does: one opened with `~~~`, with a longer run, or behind a list marker ends only at its own closing line, so an entry shown inside it as a sample is not judged.
- [#694](../../issues/694) - Every check on a `gh` call now works wherever the chat's shell stands. From a scratch folder or somebody else's clone, a chat could close your issue with no `Proof:` line, or file one while holding no work folder. A repo without workkit is still left alone.
- [#694](../../issues/694) - A text given to `gh` as `<(command)` now arrives. Through workkit such a call failed on a Mac, and in a cloud session the comment went out empty. Release notes and a gist's files are now checked for your secrets, as an issue's text is, from any folder.
- [#682](../../issues/682) - Your yes opens what Claude asked, in any words, and each order covers all it starts, so a push inside your push goes through. Only "ship" or "deploy" deploys, even under `WORKKIT_HOOKS_OFF=1`; "ship, no deploy" never does. A repo's short name opens an issue there; a shared one asks which.
- [#684](../../issues/684) - A numbered question and the closing question that repeats it are one ask, so "15.1 yes" opens it. Each yes or no counts for its own item, as the model reads it, and that model is now Sonnet. No message is dropped because the model was slow.
- [#684](../../issues/684) - A text Claude stored to wake itself up, or a `/loop` repeat, is never read as your message: it opens no ship, answers no question and ends no grant. The `/loop` you type still counts, once. The idle notice that names a chat is caught too.
- [#684](../../issues/684) - Your "81 fix" on a problem in another repo opens the issue it needs there, so Claude does not ask you again. A repo's name you say a little wrong counts when Claude's last message names that repo. "81 yes" still answers the question asked under item 81.
- [#684](../../issues/684) - Claude no longer asks again for what you said yes to: a yes to a commit or a push is kept until something uses it. What you did not answer still comes back, items to check too. Open chats need one `/reload-plugins`.
- [#687](../../issues/687) - The ship no longer repeats a full review when nothing changed after it. `workkit review covers` compares every changed file with what the last full review saw, never a file's or folder's time, so a later edit or deletion always counts. Each repo runs one full review after updating.
- [#687](../../issues/687) - A test run started with git's own variables set, as a git hook does, keeps to its own repo. `workkit prove`, `workkit proof red`, the ship's publish and `npm test` drop them first, so none unstages your work or writes over your index.
- [#687](../../issues/687) - On Windows the daily cleanup's log, and the other kit lines that still printed backslashes, name each path with forward slashes.
- [#687](../../issues/687) - The public dashboard builds again. A new release of the `wonderful-fetch` library broke the build, so the page pins the version before it until its framework's fix is out.
- [#688](../../issues/688) - Your "deploy" now covers every step still left, as "ship" does, and Claude is told the one command, `workkit ship deploy`. An `npx` call of the command your deploy script runs is that same deploy: it needs your word before it starts, then runs to its end.
- [#698](../../issues/698) - An issue you took out of a batch stays out, and one you added stays in, until something newer moves it. An old move to building or blocked, read again when a slow command ended, used to undo your change. Each open chat needs one `/reload-plugins`.
- [#501](../../issues/501) - On the dashboard's Settings page, saving with no token typed now says "This field is required", on screen and to a screen reader, where it said nothing. All three of the dashboard's forms now run on its framework's form manager.
- [#501](../../issues/501) - Tests that read a file of your home pass `workkit prove` and `workkit proof red` too: name the file in `"proof": { "homeFiles": [".tool/list.json"] }` in `~/.workkit/settings.json`, and the run's own home gets a copy. `~/.omega/brands.json` is no longer copied by itself, so name it there.
- [#501](../../issues/501) - Claude leaves a repo's name in an issue, a private repo's too, and no longer asks you about it. The secrets check lets the name of any repo that uses workkit on this machine through, even when a local `.env` holds the same text.
- [#501](../../issues/501) - Moving an issue to `status:qa` now asks for a green run of each changed test file, where one file's run used to cover its whole package. Runs on one tree add up. A run given a flag the kit does not know, such as `-t`, records nothing and says so.
- [#501](../../issues/501) - A chat that starts in or moves to a repo whose `.workkit/settings.json` cannot be read now says so, on screen and to Claude, with the fault and its place. Workkit was off there without a word. The commands that warn about such a file, your `~/.workkit/settings.json` too, name the fault.
- [#501](../../issues/501) - `workkit log` keeps its older lines while several chats write to it at once: one caught half written is read again, not started over. A test record, a review mark, a ship's progress and the published repo list are no longer written over after a failed read.
- [#501](../../issues/501) - A test run during which a file of the code was changed and put back no longer counts as proof: some tests may have run on the other text. One line names the file; run it again. A build that writes the same text again still counts.
- [#501](../../issues/501) - `WORKKIT_GH_TIMEOUT` now sets how long each of the kit's programs waits for GitHub's `gh`, and the new `WORKKIT_LOCK_TIMEOUT` how long they wait for each other. Both take milliseconds. Without them nothing changes. A wrong value is refused in one line.
- [#501](../../issues/501) - After a red full test run, an `npm ci` that brings the same packages no longer makes the next one run everything again. npm sets the mode of the programs of the packages inside your repo each time, and that counted as an edit.
- [#501](../../issues/501) - `node workflow/publish.js --help` now only prints how it is called. Before, it published your dashboard, and so did every other word it does not know.
- [#501](../../issues/501) - Under `workkit test`, a test's `git` starts no clean-up in the background, which cost time in suites that make many repos. A `maintenance.auto` you set yourself stays.
- [#501](../../issues/501) - Your computer keeps one entry in the dashboard's list of repos. Its network name was the key, so another wifi could give it a second one, and the first kept its old repos for good. The name now stays in `~/.workkit/.machine`.
- [#501](../../issues/501) - Tests that make throwaway folders no longer leave a small file for each in `~/.cache/workkit/test-times/`, where hundreds lay. The daily cleanup removes those, and the test times of any package that no test ran of for 30 days.
- [#501](../../issues/501) - A Ctrl+C right after `workkit log --follow` prints its first lines ends it cleanly, with exit code 130. In the first moment it was ended by the signal itself.
- [#501](../../issues/501) - A command whose output you cut, such as `workkit batch show | head -1`, now prints only the lines you asked for, where many added an error. A run or a ship still goes on to its end. A ship whose terminal you close now ends, where it could hang.
- [#501](../../issues/501) - After an editor restart each chat gets back the work folder it held, unless another chat took it. A chat with none took the only free one, often another chat's; now it takes or starts one at its first edit or new issue. Open chats need one `/reload-plugins`.
- [#701](../../issues/701) - On a Mac, `workkit prove` and `workkit proof red` no longer turn your Touch ID off. The run's own keychain was named `login`, and macOS tried its empty password on your account. It has a name of its own now.
- [#700](../../issues/700) - Moving an issue to `status:building` copies your repo once, however many chats are open. Each chat busy at that moment used to copy it, which slowed a Mac for a day. Several moves at once share a copy. No chat gets another's clean-up note. Each open chat needs one `/reload-plugins`.
- [#700](../../issues/700) - The copies of your repo that `workkit proof red` reads no longer pile up. The daily cleanup removes one nobody claimed an issue on for 7 days, unless an issue of it is being built. `"snapshot": { "keepDays": 30 }` changes the days, and `false` turns that off.
- [#706](../../issues/706) - On Linux, tests that open and close windows one after the other keep their screen for the whole run, on GitHub and in a cloud session. Before, it started anew as the last window closed, and a program that came just then failed.

## [0.131.0] - 2026-12-31

### Added
- (no issue) - One program now keeps your Mac or Windows computer awake for a test run, a ship, or a chat whose plugin asks. `workkit awake` lists what holds it and since when. `workkit help` says how a script of yours joins. On Windows, run `workkit update` once by hand first.

## [0.130.3] - 2026-12-30

### Fixed
- (no issue) - A ship run again right after a publish no longer publishes the same version twice. npm can take many minutes to show a new version, and refused the second one, so the run stopped there. A deploy after such a ship no longer asks for your word again either ([#501](../../issues/501)).
- (no issue) - A ship with another version or message no longer forgets a step hook that failed in the ship before it. The hook runs again first, for the version it failed for, and the ship says so while it still fails ([#501](../../issues/501)).

## [0.130.2] - 2026-12-30

### Fixed
- (no issue) - A yes that waits for something is a yes: after "yes, after we're done" or "yes once ci is green", Claude does that first, then what you said yes to. A product's name counts for its repo. Open chats need one `/reload-plugins` ([#684](../../issues/684)).

## [0.130.1] - 2026-12-30

### Changed
- (no issue) - A message again waits about a second for what it asks GitHub, and brings the answer along. In 0.130.0 that came with the next one. When GitHub does not answer, the message goes on after some seconds. Open chats need one `/reload-plugins` ([#705](../../issues/705)).

## [0.130.0] - 2026-12-30

### Added
- (no issue) - A plugin's hook can start a program that no message waits for, with `$.workkit.runBeside({ argv, cwd, env, timeoutMs })`. One left running with `$.process.run` holds your next message back until it ends.

## [0.129.0] - 2026-12-28

### Fixed
- (no issue) - `workkit prove` and `workkit proof red` no longer make your computer ask for your password or finger when a test starts a local https server. mkcert made a new root certificate in the run's empty home each time. The run now uses your own, and none is installed.

## [0.128.0] - 2026-12-27

### Fixed
- [#699](../../issues/699) [`f192ffb2`](../../commit/f192ffb2) Thanks [@ianwieds]! - A screen reader now says why the dashboard refused a change, such as a card moved too early, or a token GitHub did not take. Both boxes used to appear in silence.
- (no issue) - Claude Code's notice that another session is idle is never read as your message, even when it quotes a question, so it holds back no work and answers nothing. Nor is a teammate's message, or the line Claude Code sends when it takes up a chat again.
- (no issue) - In a clone of a fork, a new chat counts the inbox issues of your own repo, no longer those of the repo it was forked from.
- (no issue) - On Windows the daily heal no longer rewrites the CI workflow in a fresh clone, where only the line ends differ from the kit's.
- (no issue) - A chat you fork takes the work folder of the chat it came from, even while that one is still open, and asks you nothing. The old chat holds none until it takes or starts another. A fork made with `--fork-session` starts as any new chat does.

## [0.127.0] - 2026-12-24

### Changed
- [#691](../../issues/691) [`4e7ce152`](../../commit/4e7ce152) Thanks [@ianwieds]! - Every npm install before your repo's tests in CI now goes through Socket Firewall, which blocks known bad packages. That covers your `beforeInstall` and `afterInstall` commands; a server one leaves running must drop Socket's proxy (`docs/project-state.md`). The morning brief does the same.

## [0.126.0] - 2026-12-23

### Added
- [#690](../../issues/690) [`ccbc2d4b`](../../commit/ccbc2d4b) Thanks [@ianwieds]! - A blog post and its pictures commit with no test run and no review, once your `.gitattributes` marks their folder `linguist-documentation`; `-linguist-documentation` makes a file code. In every repo, a ship of nothing but docs now skips its review, unless they are rules an agent follows.

## [0.125.4] - 2026-12-23

### Fixed
- (no issue) - Every new issue you order counts: a yes to one filing and a second issue ordered on the same repo open two, where the second was lost. And "11 yes" still opens item 11 after later answers numbered 1 to 3.

## [0.125.3] - 2026-12-23

### Fixed
- (no issue) - The kit's own test suite passes on GitHub's machines again. A new case committed in a repo of its own with no git name set, which only a machine that can make one up lets through.

## [0.125.2] - 2026-12-23

### Fixed
- (no issue) - `workkit proof red` says when its snapshot is older than a commit that changed a named path, so a red may come from code already committed. It names `--head` as the way out.
- (no issue) - The write check after a Bash call also sees a file or folder moved in with an old modified time, which it missed.
- (no issue) - A test's stand-in command that outlives a cut-off run ends itself after ten minutes, where one could keep a processor busy for hours.

## [0.125.1] - 2026-12-22

### Fixed

- (no issue) - The kit's own test suite passes on Windows again. Six new cases expected a path with backslashes where the kit prints forward slashes, and one needed the snapshot's copying program to outlive its claim, which it does not on Windows.

## [0.125.0] - 2026-12-22

### Added

- [#680](../../issues/680) [`9f6f744c`](../../commit/9f6f744c) Thanks [@ianwieds]! - The kit clears its own leftovers: a red-proof snapshot goes once every issue it was taken for is done, and once a day a background cleanup takes the snapshot copies, proof runs, temp folders, locks and old markers left on the machine. Nothing a running process uses is removed.
- [#685](../../issues/685) [`9f6f744c`](../../commit/9f6f744c) Thanks [@ianwieds]! - With `"autoEnable": true` in `~/.workkit/settings.json`, workkit sets itself up in every repo you work in but another person's, and in a plain folder at its first file. Off by default. `workkit decline` now writes `"enabled": false` in the repo, for every clone; an old personal `declined` no longer counts.

### Changed

- [#678](../../issues/678) [`9f6f744c`](../../commit/9f6f744c) Thanks [@ianwieds]! - A yes in any words now opens whatever Claude asked you for in chat: a commit, push, ship, deploy, filing, batch go or QA pass. The kit records each ask from the question itself, so `workkit issue ask` is gone.
- [#686](../../issues/686) [`9f6f744c`](../../commit/9f6f744c) Thanks [@ianwieds]! - A new issue joins an open batch, one being built first. With one open, `workkit batch add` without `--batch` adds nothing and lists each with the call that joins it; `--new` makes a new batch on purpose. A claimed issue no batch holds joins the one being built.
- [#683](../../issues/683) [`9f6f744c`](../../commit/9f6f744c) Thanks [@ianwieds]! - A plugin beside the kit asks `$.workkit` for more of its rules: whether a file is generated or a test, how a run ended and whose prompt it is.
- (no issue) - Breaking: `$.workkit.shippedPrefix` is gone. A plugin asks `$.workkit.writesOf` for the writes a command makes, and `$.workkit.orderCovers` whether a held order covers a command.

### Fixed

- [#679](../../issues/679) [`9f6f744c`](../../commit/9f6f744c) Thanks [@ianwieds]! - A browser test under `workkit prove` or `workkit proof red` finds the browsers Puppeteer and Playwright downloaded, with no variable typed. A browser the run downloads or removes there changes the run's own home alone, and a cache folder you set yourself still wins.
- [#681](../../issues/681) [`9f6f744c`](../../commit/9f6f744c) Thanks [@ianwieds]! - On a Mac, an app tested under `workkit prove` or `workkit proof red` no longer opens a "Keychain Not Found" window. The run's home now holds an empty keychain of its own, and yours is neither read nor changed.
- [#683](../../issues/683) [`9f6f744c`](../../commit/9f6f744c) Thanks [@ianwieds]! - One check now says whether a file is generated, for every guard: built-in defaults (vendored folders, `dist/`, lockfiles, minified files) plus your `.gitattributes` `linguist-generated` and `linguist-vendored` marks, which add or clear them. Generated files need no test and are never hand-edited. Paths holding a double quote now read right.

## [0.124.2] - 2026-12-17

### Changed

- (no issue) - The ship's preflight reads the branch it ships from out of the ship's plan, where it is worked out once, and a test covers its line for a failed pull request lookup.

## [0.124.1] - 2026-12-17

### Fixed

- [#677](../../issues/677) [`cf92e292`](../../commit/cf92e292) Thanks [@ianwieds]! - `workkit ship` from a chat holding no work folder is no longer refused when its branch already has a pull request open, since the merge opens none.

## [0.124.0] - 2026-12-17

### Added

- [#677](../../issues/677) [`6c30df7f`](../../commit/6c30df7f) Thanks [@ianwieds]! - A chat holding no work folder is refused at its first edit, issue or pull request, `workkit ship` to a merge and `workkit public intake`, each refusal naming `workkit work take`; a subagent is told to report to the manager instead. Only the repo's own root `.workkit/` is exempt.

### Fixed

- [#676](../../issues/676) [`6c30df7f`](../../commit/6c30df7f) Thanks [@ianwieds]! - The `safety:test-bar` hook no longer flags a test's file-mode check made after the test's own write, save or chmod.

## [0.123.2] - 2026-12-16

### Fixed

- (no issue) - The `workflow:feature` and `docs:checkpoint` reminders no longer carry a kit issue number, which read as one of the owner's own issues.
- (no issue) - "Close this chat" and "leave this chat" are compact mentions, so "can I close this chat now?" fires the `docs:checkpoint` reminder.

## [0.123.1] - 2026-12-16

### Changed

- (no issue) - The status digest ends with the next step the `workflow:next` line names, put to the owner as one decision in the question shape, never a recommendation of its own.

### Fixed

- (no issue) - The `workflow:next` prompt note names `push` among the owner words for the next step.

## [0.123.0] - 2026-12-16

### Added

- [#590](../../issues/590) [`0bea9587`](../../commit/0bea9587) Thanks [@ianwieds]! - Each piece of work keeps its notes, batch plan, scratch and set-aside folders in its own folder, `.workkit/state/<work>/`, held by one chat (`workkit work take`, `workkit work new`); the batch line leads, bold, with the work's name. A flat `session.md` or `batch.json` is no longer read: move it by hand.

### Changed

- [#675](../../issues/675) [`0bea9587`](../../commit/0bea9587) Thanks [@ianwieds]! - The `workflow:next` prompt note asks the agent to put the next step to the owner as one decision, its choices only the line's steps and waiting, never the line copied as text. The ship and feature skills ask for the ship word only there.

### Fixed

- [#672](../../issues/672) [`0bea9587`](../../commit/0bea9587) Thanks [@ianwieds]! - The park's test check no longer asks for a run of a test file your `workkit-core` runner never runs (a `.ts` test, one under `test/_in-app/`); it names the file instead, so its printed command runs. `workkit-core` now counts in any dependency field.
- [#673](../../issues/673) [`0bea9587`](../../commit/0bea9587) Thanks [@ianwieds]! - `workkit prove` and `workkit proof red` without `--live` run their copy's commands in their own home holding only your git settings, so a tool keeping its state in your home no longer writes there. A test that checks your machine sees an empty home there; `npm test` still runs it.
- [#674](../../issues/674) [`0bea9587`](../../commit/0bea9587) Thanks [@ianwieds]! - Allowing a `git commit` or `git push` that auto mode blocked opens that one grant, so it goes through without the owner typing the word. Nothing else in the allowed command's note counts as his words. A call `ship` lets through also uses up a held `commit` or `push` grant.
- [#674](../../issues/674) [`0bea9587`](../../commit/0bea9587) Thanks [@ianwieds]! - The kit's Bash command reader now finds a command run inside double quotes (`echo "$(git push)"`, a backtick there too) or inside arithmetic (`$(( $(git push) + 1 ))`), so the guards that read a call's commands no longer miss it. Single quotes stay plain text.
- (no issue) - A plugin beside the kit asks `$.workkit.gone({ message })` whether a filesystem call failed because the path is not there, instead of matching the engine's error text itself.

## [0.122.1] - 2026-12-16

### Fixed

- (no issue) - On Windows, a batch command that reads a lock folder while another process removes it no longer fails with `EPERM`.

## [0.122.0] - 2026-12-16

### Fixed

- (no issue) - The nightly summary step warns that its payload could not be composed when a transcripts folder cannot be read, instead of reporting a day with no sessions.

## [0.121.0] - 2026-12-15

### Added

- [#671](../../issues/671) [`8d6c08f9`](../../commit/8d6c08f9) Thanks [@ianwieds]! - The spawn guard warns when a worker is started with no issue named in its dispatch line. A line opening `No issue:` with the owner's words keeps a fix-in-place order quiet.

### Changed

- [#669](../../issues/669) [`8d6c08f9`](../../commit/8d6c08f9) Thanks [@ianwieds]! - The `Next:` line asks GitHub for the open issues each time it is made, so its plan step counts what is open now, and `.workkit/state/open-issues.json` is no longer written. When GitHub cannot be asked, the line leaves the plan step out.

### Fixed

- [#667](../../issues/667) [`8d6c08f9`](../../commit/8d6c08f9) Thanks [@ianwieds]! - A batch one chat just finished no longer goes back to building when another chat updates the plan with an older answer from GitHub: a plan that changed while GitHub was being asked is asked for again.
- [#670](../../issues/670) [`8d6c08f9`](../../commit/8d6c08f9) Thanks [@ianwieds]! - The issue guard counts an `owner/name#N` issue reference as a public GitHub name, so a comment linking a public repo's issue that way is no longer refused when the owner's name matches a private `.env` value.
- (no issue) - The owner's click allowing a command auto mode blocked no longer counts as a message the owner typed, so its quoted command is never read as an owner word.

## [0.120.0] - 2026-12-13

### Changed

- [#668](../../issues/668) [`82332c89`](../../commit/82332c89) Thanks [@ianwieds]! - `workkit issue ask` takes any GitHub repo, someone else's too, so the owner's yes opens one pull request or issue there. The refusal of `safety:reach-guard` says to record the ask from a repo opted in to workkit.

### Fixed

- [#667](../../issues/667) [`82332c89`](../../commit/82332c89) Thanks [@ianwieds]! - Each edit repairs the batch plan and sorts it complete, building, then waiting, so a batch that completes or reopens can move. An unreadable plan is never overwritten. A batch number means what this session's last `workkit batch show` printed, and `workkit batch go` refuses one that gained an issue.

## [0.119.0] - 2026-12-12

### Added

- [#665](../../issues/665) [`8ffa6736`](../../commit/8ffa6736) Thanks [@ianwieds]! - `workkit test` takes a quoted pattern, `workkit test "test/**/*.test.js"`: it runs the suites the pattern matches as if each were typed, and one matching no suite exits 1 with `No suite matches <arg>`.

### Fixed

- [#666](../../issues/666) [`8ffa6736`](../../commit/8ffa6736) Thanks [@ianwieds]! - A workkit-core suite whose async `t.waitFor` times out reports the failed case and ends at once, where Node kept polling and held the file open until its timeout. The door's `beforeEach` and `afterEach` are Node's behind that fix, as its `before` and `after` are.

## [0.118.0] - 2026-12-11

### Added

- [#662](../../issues/662) [`1839dda2`](../../commit/1839dda2) Thanks [@ianwieds]! - A workkit-core suite file sets its own timeout with suiteTimeout(<ms>), which wins over WORKKIT_SUITE_TIMEOUT for that file and its toolCase and modCase.

### Changed

- [#662](../../issues/662) [`1839dda2`](../../commit/1839dda2) Thanks [@ianwieds]! - Breaking: workkit-core's limits are timeouts in milliseconds, and no old name works: rename SPAWN_DEADLINE, CASE_DEADLINE and SUITE_DEADLINE to SPAWN_TIMEOUT, CASE_TIMEOUT and SUITE_TIMEOUT (same values), run's and start's deadline option to timeout (both now refuse any other option), and TEST_DEADLINE=<seconds> to WORKKIT_SUITE_TIMEOUT=<milliseconds>. Timeout lines print milliseconds.
- [#662](../../issues/662) [`1839dda2`](../../commit/1839dda2) Thanks [@ianwieds]! - Breaking: workkit-core's toolCase and appCases refuse an option they do not take; toolCase takes cwd, env and skip, appCases timeout.
- [#662](../../issues/662) [`1839dda2`](../../commit/1839dda2) Thanks [@ianwieds]! - `safety:test-bar` names a literal wait bound under its rule `timeout`, renamed from `deadline`.
- [#663](../../issues/663) [`1839dda2`](../../commit/1839dda2) Thanks [@ianwieds]! - Breaking: every environment variable the kit owns starts with WORKKIT_, and no old name is read: HOOK_DISABLE is WORKKIT_HOOKS_OFF, QUIET is WORKKIT_QUIET, WORKFLOW_HOME is WORKKIT_USER_DIR (also in the $.workkit noun's WorkkitEnv), and MANAGER_* are WORKKIT_MANAGER_*. The issue lists every rename.
- [#663](../../issues/663) [`1839dda2`](../../commit/1839dda2) Thanks [@ianwieds]! - Breaking: WORKFLOW_CLAUDE_HOME is WORKKIT_CLAUDE_HOME, WORKFLOW_DIR is WORKKIT_ENGINE_DIR, NOTIFLY is WORKKIT_NOTIFLY_PATH, READER_LIVE is WORKKIT_READER_LIVE, WK_LAUNCH_WAIT is WORKKIT_RUN_LAUNCH_TIMEOUT and WK_END_WAIT is WORKKIT_RUN_END_TIMEOUT (both now in ms), WK_COMMAND_LOGGED is WORKKIT_COMMAND_LOG, and each other WK_* variable is WORKKIT_*.
- [#663](../../issues/663) [`1839dda2`](../../commit/1839dda2) Thanks [@ianwieds]! - Breaking: a morning.d script reads WORKKIT_MORNING_LOG, WORKKIT_MORNING_MANUAL and WORKKIT_MORNING_WORK_DIR, renamed from LOG_FILE, MANUAL and WORK_DIR; the tower's API reads WORKKIT_TOWER_API_PORT, WORKKIT_TOWER_API_BIND and WORKKIT_TOWER_API_ALLOW_HOST, renamed from TOWER_PORT, TOWER_BIND and TOWER_ALLOW_HOST.
- [#663](../../issues/663) [`1839dda2`](../../commit/1839dda2) Thanks [@ianwieds]! - Breaking: every time variable counts milliseconds. WORKKIT_JOB_TIMEOUT, WORKKIT_GH_TIMEOUT, WORKKIT_RELEASE_TIMEOUT and WORKKIT_HOME_POLL_INTERVAL keep their names (900 seconds is now 900000); WORKKIT_PAGES_WAIT, WORKKIT_RELEASE_POLL, WORKKIT_CI_WATCH_WAIT and TOWER_IDLE_MINUTES become WORKKIT_PAGES_TIMEOUT, WORKKIT_RELEASE_POLL_INTERVAL, WORKKIT_CI_WATCH_INTERVAL and WORKKIT_TOWER_IDLE_TIMEOUT.
- [#663](../../issues/663) [`1839dda2`](../../commit/1839dda2) Thanks [@ianwieds]! - Breaking: every millisecond variable takes WORKKIT_SUITE_TIMEOUT's rule: digits with _ between groups, no leading zero, more than 0 and at most 2147483647. Any other value stops the command naming the variable and the value, where junk used to read as the default.

### Fixed

- [#662](../../issues/662) [`1839dda2`](../../commit/1839dda2) Thanks [@ianwieds]! - The workkit-core runner names a suite that throws at its top level after its first case as `load <suite>` with the thrown message, where it read `run <suite>: exited with code 7`.
- [#662](../../issues/662) [`1839dda2`](../../commit/1839dda2) Thanks [@ianwieds]! - `workkit proof red` stops with `not runnable: a module failed to load` when the workkit-core runner itself cannot load, so no test ran, where it read red.
- [#664](../../issues/664) [`1839dda2`](../../commit/1839dda2) Thanks [@ianwieds]! - A `workkit issue ask` waits until the owner answers it, and his unused yes until a creation uses it, where his next message dropped both. A bare yes opens only the ask the agent just put to him, and a plugin's prompt, told by its origin, grants nothing.

## [0.117.1] - 2026-12-10

### Changed

- (no issue) - The owner-word tripwire is wider: any `go` or `batch` now reaches the reader model, and the owner's own past misspellings of each word (`sihp`, `comapct`, `contnue`) count as that word. `docs/hooks.md` § Owner words opens with a plain how-it-works.

## [0.117.0] - 2026-12-10

### Added

- [#660](../../issues/660) [`00f2d532`](../../commit/00f2d532) Thanks [@ianwieds]! - `docs:session-guard` reminds each write to `.workkit/state/session.md`, a repo's `AGENTS.md` or `docs/<topic>.md`, or `~/.claude/AGENTS.md` what that file holds and where the other two kinds of line go, never blocking; on a machine whose roster holds the workkit repo it adds that a change to workkit itself goes on a workkit issue.
- [#659](../../issues/659) [`00f2d532`](../../commit/00f2d532) Thanks [@ianwieds]! - The new `workflow:next` hook names the next step from the repo's real state: commit, push, release, deploy, then the batch to build or give a go on, else a batch to plan from unbatched open issues. It shows under each reply. "release" now reads as "ship".
- [#661](../../issues/661) [`00f2d532`](../../commit/00f2d532) Thanks [@ianwieds]! - `workflow:reload-guard` tells once in chat when a plugin the session loaded moved to another version or release since the session started, naming the plugin, its version then and now, and to restart.

### Changed

- [#654](../../issues/654) [`00f2d532`](../../commit/00f2d532) Thanks [@ianwieds]! - An agent's new issue on the home repo (`site.repo`) needs the owner's yes to a recorded ask (`workkit issue ask`), one filing per ask; no `triage`, checkpoint or ship word and no naming of the repo opens it, and the refusal says what the home repo is for.

### Fixed

- (no issue) - The ship's release wait fetches the tags CI made on origin before the release hooks run, so `WORKKIT_TAG` and `WORKKIT_PREVIOUS_TAG` name a revision in the local clone.
- (no issue) - A ship that stops after its release (a failed publish, deploy or `afterShip` hook) keeps the owner's ship grant, so its rerun resumes; a ship asks for the merge word only off the default branch, and the release word only while a release is owed.

## [0.116.1] - 2026-12-10

### Added

- (no issue) - The hooks module's `$.workkit.stagesCall({ argv })` answers whether a `workkit` call runs the ship program, from the stage words' one home, `hooks/mods/stages.js`.

### Fixed

- (no issue) - `workkit ship` exits 4 with one line naming its log when its run ended without its exit line, as the CI watch does.
- (no issue) - A rerun whose recorded work commit was reset away names the work commit HEAD's history holds in its close comment.
- (no issue) - A ship whose commit message is past the system's argument limit (128 KB for one argument on Linux) runs: its inputs reach the detached run through a file, never its arguments.

## [0.116.0] - 2026-12-10

### Added

- [#658](../../issues/658) [`f8f4acd7`](../../commit/f8f4acd7) Thanks [@ianwieds]! - `workkit ship [commit|push|merge|release|publish|deploy]` is one command that runs the whole ship through the stage named, firing each stage's before and after hooks where its work happens; off the default branch its `merge` stage opens, waits on and merges the PR. A rerun resumes.
- [#658](../../issues/658) [`f8f4acd7`](../../commit/f8f4acd7) Thanks [@ianwieds]! - Every kit command that writes fires its own `before<Name>` and `after<Name>` hooks (`beforeIssueComment`, `afterSetup`, `afterShip`, ...), all through one runner: the merged settings, an opted-in repo only, `local` entries skipped in the cloud and CI.
- [#658](../../issues/658) [`f8f4acd7`](../../commit/f8f4acd7) Thanks [@ianwieds]! - `workkit repos` prints the opted-in repos on this machine's roster, one path per line. The kit's own `afterRelease` hook heals each of those repos and prints its state: current, healed with the changed files left for its next ship, or needs attention, never failing the ship.

### Changed

- [#658](../../issues/658) [`f8f4acd7`](../../commit/f8f4acd7) Thanks [@ianwieds]! - CI's setup hooks are `beforeInstall` and `afterInstall`, running like every other event: the merged settings, an enabled repo only, the context variables, `hooks:` lines folded in the Actions log, exit 1 on a failure. A repo still declaring `ciSetup` or `ciPostInstall` runs nothing until it renames them.
- [#658](../../issues/658) [`f8f4acd7`](../../commit/f8f4acd7) Thanks [@ianwieds]! - The ship skill makes its judgments and one `workkit ship` call; `agent:ok` now covers an issue's whole ship, its merge included, and Claude Code still asks before a deploy.
- [#658](../../issues/658) [`f8f4acd7`](../../commit/f8f4acd7) Thanks [@ianwieds]! - The ship's release wait reads `WORKKIT_RELEASE_TIMEOUT` and `WORKKIT_RELEASE_POLL`, renamed from `WORKKIT_CUT_RELEASE_TIMEOUT` and `WORKKIT_CUT_RELEASE_POLL`; the old names are no longer read.
- [#658](../../issues/658) [`f8f4acd7`](../../commit/f8f4acd7) Thanks [@ianwieds]! - `workkit publish` exits 1 when the site publish does not finish, so its `afterSitePublish` hooks run only on a finished publish.

### Removed

- [#658](../../issues/658) [`f8f4acd7`](../../commit/f8f4acd7) Thanks [@ianwieds]! - `workkit ship cut`, `end`, `consumers`, `watch` and `close`, and the ship worker brief: the ship program does their work. Their allow rules stay in a machine's global settings until removed by hand.

### Fixed

- (no issue) - A remote whose url is a local path (`/srv/x/owner/repo.git`, `file:///...`, `../repo`, `C:\x\repo.git`) no longer names the repo a gh call acts on, as gh skips one: a local `upstream` gives way to the GitHub origin, in a cloud session too, and a lone local remote names none.
- (no issue) - The engine counts gh's hosts through its own `ghCountedHosts`, the hooks module's rule shape for shape and held to it by the twins test, where it kept an unchecked copy; `docs/hooks.md` now says where each lives.

## [0.115.0] - 2026-12-09

### Added

- (no issue) - The gh shim reads a call's repo as gh does: `upstream` before origin, an unknown host's remote skipped, only `GH_HOST`'s when set. The hooks, `workkit batch`, the commit gate, the full-suite hold and `$.workkit.ghRepo` (its `env` carries `GH_HOST` and `CLAUDE_CODE_REMOTE`) read a repo so; the cloud counts every host.
- (no issue) - `workkit ship consumers` prints the release's CHANGELOG entries, the machine's other opted-in repos and the manager's lines: bring each repo to the release, check it against the entries, name its state. The kit runs it as its `afterRelease` hook; the ship worker passes it on whole.
- [#653](../../issues/653) [`06bf4eb2`](../../commit/06bf4eb2) Thanks [@ianwieds]! - Six ship hook events: `beforeRelease`, `beforePublish` and `beforeDeploy` can stop their step, `afterCommit` and `afterPush` follow each commit and push, and the new `workkit ship end` runs `afterShip` once a ship ends well. Every hook sees the event, repo, version (each catch-up version its own), tag and previous tag.

### Fixed

- (no issue) - A batch plan's catch-up reads its issues in one GitHub request per 100 issues instead of one gh process each, so a big plan (112 issues) reads in about a second and the prompt refresh no longer runs out of time; every listed issue is still read, finished batches included.
- (no issue) - The daily standards heal asks GitHub once for each answer its steps share: one `gh auth status`, one repo read for the full name and default branch, and one list of the claimed issues, where it made five, four and two; every line it prints is the same.
- (no issue) - The commit gate, `workkit ship release` and `close`, and the proof and spec guards read every named issue in one GitHub request instead of one each, with the same verdicts; a cloud session answers that request too, so a plan's catch-up works there.
- (no issue) - The tower's health poll reads each repo with two git calls instead of four, 16 at once, without blocking the server; the session start caches any inbox count until a gh call changes it, at most 30 minutes; the roster search reads each origin from its git config.

## [0.114.1] - 2026-12-09

### Changed

- (no issue) - A batch plan now deals only with itself: a ship no longer reads every plan on the machine, and an issue's label change moves only the session's own plan; another repo's plan catches up the next time its own session uses it.

### Fixed

- (no issue) - The batch catch-up reads GitHub at most 16 issues at a time, instead of starting every read at once, so a plan with many issues catches up instead of timing out on every read and reporting each one unread.
- (no issue) - `workkit issue transfer` runs as the owner, as `gh pr create` does, so a move into another repo works; the workkit App's token covers only the issue's starting repo.

## [0.114.0] - 2026-12-09

### Changed

- [#651](../../issues/651) [`cb881898`](../../commit/cb881898) Thanks [@ianwieds]! - Every CI job that runs a kit script places the kit through one shared step, the `workkit-kit` composite action, instead of four copied clone steps. The `changelog` job moves into `ci.yml`, and `changelog.yml` is removed.
- [#650](../../issues/650) [`cb881898`](../../commit/cb881898) Thanks [@ianwieds]! - The batch opt-in test covers all six `workkit batch` verbs, `edit` included, each refused with the same one line in a repo that has not opted in.

### Removed

- [#645](../../issues/645) [`cb881898`](../../commit/cb881898) Thanks [@ianwieds]! - Every backwards-compat path is gone: the standards heal's one-time moves and retired-file sweeps, `workkit convert`, `workkit ship protect`, the `workkit:migrate` skill and the spec v3 board reads. A new branch protection requires `checks / test` from the start.

### Fixed

- [#644](../../issues/644) [`cb881898`](../../commit/cb881898) Thanks [@ianwieds]! - Opening a session no longer floods the chat with one line per unread batch issue: the catch-up waits for the first prompt, and any number of unread issues is one line naming them, with one hint for removing a gone one.
- [#646](../../issues/646) [`cb881898`](../../commit/cb881898) Thanks [@ianwieds]! - A failed `gh` call names gh's own reason in every line that reports it (labels, claims, the token mint, the git identity, the CI watch), and a brief or nightly post whose posts list cannot be read is skipped, never posted twice.
- [#649](../../issues/649) [`cb881898`](../../commit/cb881898) Thanks [@ianwieds]! - Removing a proof or ship copy never deletes past a link that will not unlink: every removal goes through `removeCopy`, and a stuck link keeps the run folder with one line naming it, never a recursive delete that could reach the live repo.
- [#652](../../issues/652) [`cb881898`](../../commit/cb881898) Thanks [@ianwieds]! - A Ctrl-C the moment a `workkit` command starts its program no longer ends the command and leaves the program running: the command holds the signal before the program starts and passes it on.

## [0.113.0] - 2026-12-08

### Added

- [#643](../../issues/643) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - A `type:chore` label for maintenance with no behavior change (a migration, a rename, a cleanup): the heal creates it in every repo, or corrects a hand-made one to its wording and color, and the tower draws it in cyan with a broom.
- [#631](../../issues/631) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - A cloud session commits as its person: `workkit setup --cloud` and `workkit update` set git's identity, when Claude or unset, to the gh login's account, its name and GitHub noreply address, so a commit lands in a repo with `commit.attribution` false; one left unset retries each session start until set.
- [#638](../../issues/638) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - The batch plan has two caps, `batch.maxBatches` (10) and `batch.maxSize` (40). `workkit batch add` refuses, before asking GitHub, an add passing either, naming the setting that raises it, or under a settings file or `batch` value the merge set aside. The session start names every settings value set aside.

### Changed

- [#642](../../issues/642) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - A batch keeps its place in the plan when it turns complete or reopens, so batch numbers no longer shift when a batch behind the open one completes.
- [#593](../../issues/593) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - The tower's crew list works with the kit alone: the new `workflow:crew` hook keeps one record per session (project root, transcript, model, effort) in the machine folder, and the tower lists sessions from those records, not files an outside harness writes. The idle window's variable is now `TOWER_IDLE_MINUTES`.
- [#606](../../issues/606) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - Each batch is `waiting`, `building` or `complete`, and the prompt line reads `[Batch N/M • <status>]`. Batches are made by hand: "what's next" runs the status skill, and with every batch complete the agent suggests a ship and a next batch, starting nothing.
- [#609](../../issues/609) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - An issue moves to `status:specced` once its finished Spec is on it, and the owner's go on a batch (`workkit batch go <n>`) is the one approval to build. A go on a batch holding an unspecced issue is refused, naming it.
- [#610](../../issues/610) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - A question under item N is numbered N.1 in every kit rule home, with lettered choices under it. The worker agent says to fix a problem where it lives and at every site, adding nothing unasked.
- [#611](../../issues/611) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - No kit Stop hook sends the agent back after its final reply: the close, background and batch-line checks print one line under it, carried to the agent by the next prompt. The change tracker's reminder fires at the park.
- [#613](../../issues/613) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - The markers keep less on disk: a Bash call's record lives in the session's store and is dropped once read, one review marker holds the time of the last full-panel review, and a findings pass holding nothing has no file. Every check that reads them answers as before.
- [#622](../../issues/622) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - The rule that the owner passed an issue (closed, or open at `status:complete`) lives in one helper, `unpassedOf`, which the commit gate and `workkit ship release` both call, so the two can no longer drift.
- [#625](../../issues/625) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - Every workflow workkit writes carries the `workkit-` prefix: the heal moves the caller from `checks.yml` to `workkit-checks.yml`, and the home brief becomes `workkit-brief.yml`. `safety:workkit-guard` refuses an agent's edit of one, `"ci": { "windows": true }` adds Windows runs, and kit pull requests run the caller on their own CI files.
- [#629](../../issues/629) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - A repo's committed `.workkit/agents/<name>.md` add-on wins over the machine's `~/.workkit/agents/<name>.md`. The agents' own files (`session.md`, the batch plan, scratch, set-aside folders) live in the ignored `.workkit/state/`, which the heal moves them to once, and the repo's `.gitignore` block becomes five lines. Plugins ask `$.workkit.sessionFile()` for the session file's path.
- [#639](../../issues/639) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - Each batch carries a uuid, a 3 to 5 word name and a 5 to 10 word description; the line reads `[Batch N/M • <name> • <status>]`. `workkit batch add` needs both for a new batch, the new `workkit batch edit` renames one, and each refuses counts out of range.

### Removed

- [#624](../../issues/624) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - A checkpoint writes no marker: the `workkit checkpoint` verb and its marker file are gone, since nothing read them. The checkpoint skill ends on its bold line alone.

### Fixed

- [#640](../../issues/640) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - A class agent stops at the first call Claude Code refuses and reports it `BLOCKED`, never trying the call again in another form; a hook block that names its fix is still followed.
- [#641](../../issues/641) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - The batch plan's `batch.maxBatches` cap counts only the batches not complete, so a plan full of passed batches waiting on a ship takes new adds.
- [#605](../../issues/605) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - A pull request bringing the kit's checks caller no longer waits on a `test` check nothing reports: the ship runs the new `workkit ship protect <branch>` before merging, swapping it for `checks / test`. The heal swaps on any caller version and says when it waits.
- [#615](../../issues/615) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - The commit gate no longer holds a commit that stages a lockfile over 1 MiB: every program the kit starts keeps up to 64 MiB of output, and a hook run whose output the engine cut fails, naming the program, instead of reading part of it as whole.
- [#621](../../issues/621) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - `safety:reach-guard` no longer asks before two reads on another repo: `gh issue develop --list`, and a graphql query holding the word "mutation" in a string. A graphql call writes only when an operation opens with `mutation`; one whose query file cannot be read is refused, naming it.
- [#626](../../issues/626) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - With `commit.attribution` false, Claude is never credited: `safety:commit-attribution` also refuses a commit whose author or committer is Claude, naming the fix (`user.name`, `user.email`, `--amend --reset-author`), and the release's thanks leave out a Claude-authored commit while keeping its commit link.
- [#627](../../issues/627) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - Removing a copy the kit made (`workkit prove`, `workkit proof red`, `workkit ship publish`, the red-proof snapshot, the sweep of old proof runs) unlinks every link in the copy first, so the removal never follows one into the live repo's `node_modules`.
- [#630](../../issues/630) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - `-h` or `--help` after a `workkit` command prints that command's entries of the map and runs nothing, where before the command ran with the flag as its value (`workkit ship protect --help` read GitHub with `--help` as the branch). A bare `help` after a command stays a value.
- [#628](../../issues/628) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - `workkit batch go`, `move` and `add --batch` act on the batch the owner was shown, even after the plan shifted. `ship commit` refuses a blank message; `ship close` removes only carried labels and names a failed view. A newer run's start record survives a save; Windows holds retry EBUSY too.
- [#634](../../issues/634) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - A "nothing happens" test wait now looks until its end: the guide and every such kit wait pass `interval: 1` beside a short `timeout`, and `safety:test-bar` names one without it. It leaves a name-scaled or compared `timeout:` alone, and its `worth`, `source-regex` and `serial` rules read a call across lines.
- [#637](../../issues/637) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - A prompt a plugin sends between turns (`The <name> plugin sent a message:`) is no longer read as the owner's message: it grants, releases and spends no pass, so the asks waiting on the owner's yes survive a compaction's checkpoint and continue prompts.
- [#636](../../issues/636) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - The kit's mod suites no longer fail a right case on a loaded machine: each takes `test` from `test/lib/mod-testing.ts`, which waits `TEST_WAIT` (the shared `SPAWN_DEADLINE`) instead of the testing kit's 5 seconds, and a check refuses any other import of `claude-code/testing`.
- [#632](../../issues/632) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - An issue line's short and longer summary say what the issue is for, never what was done to it this turn: § Restating an issue, the checkpoint and triage Filed trails and the manager's per-prompt line now say so, and the turn's bookkeeping is at most one trailing clause.
- [#633](../../issues/633) [`e7620eec`](../../commit/e7620eec) Thanks [@ianwieds]! - A batch groups work to build, never issues waiting for Specs: an inbox issue joins the batch it will be built in and is specced there. The batch hook's waiting line and its suggestion, the manager's per-prompt line, the status digest and the rule's home now say so.
- (no issue) - On Windows, two processes on one run's files (its call and `workkit watch` or a sweep) no longer fail or say a could-not-save line: a step Windows refuses with EPERM while the other holds the file is tried again.

## [0.112.0] - 2026-12-06

### Added

- [#589](../../issues/589) [`291bb852`](../../commit/291bb852) Thanks [@ianwieds]! - A batch plan per repo, `.workkit/agents/batch.json`, written only through `workkit batch show|add|remove|move|go` and kept in step with GitHub by the `workflow:batch` hook. Each prompt in a repo with a plan carries a `[Batch N/M • <status>]` line, and a final reply without it gets one note line under it.
- [#599](../../issues/599) [`4f058883`](../../commit/4f058883) Thanks [@ianwieds]! - `workkit test --pool=<n>` runs at most `n` suite files at once, so a package whose suites share one service sets `--pool=1` in its own `test` script instead of renaming files. With no flag the width is the machine's cores less one, as before.
- [#601](../../issues/601) [`144985e5`](../../commit/144985e5) Thanks [@ianwieds]! - A case that runs inside an app can send a value back on its `passed` line, and an `appCases` entry's `check(value)` checks it in Node with Node's `assert`, so no check runs in the app. A value nobody checks, or a check with no value, fails the case.
- [#617](../../issues/617) [`144985e5`](../../commit/144985e5) Thanks [@ianwieds]! - A plugin depending on the kit calls `$.workkit` for its owner pass paths, batch home, batch plan, temp folder, session marker key and ship pass `shipped ` prefix, so it follows the kit's rules instead of copying them. The noun's types ship as the kit's contract, `types/index.d.ts`.
- [#619](../../issues/619) [`144985e5`](../../commit/144985e5) Thanks [@ianwieds]! - An agent writes on an issue in another of the owner's repos through `workkit issue`; a new issue or pull request there needs his yes: the new `safety:reach-guard` holds it until he says yes to the agent's `workkit issue ask`. Triage's merge and dump closes now close as duplicates.

### Changed

- [#581](../../issues/581) [`291bb852`](../../commit/291bb852) Thanks [@ianwieds]! - Every owner word that starts a workflow step (`file`, `ship`, `commit`, `push`, `pass`, `compact`, `issue`) sits in one table, read once per prompt. A bare line counts at once; any other mention is read by a small model, and pasted text never counts.
- [#591](../../issues/591) [`291bb852`](../../commit/291bb852) Thanks [@ianwieds]! - The kit's logs default to `.workkit/logs/`, and the standards heal removes the old ones from the top of `.workkit/`. The new `safety:workkit-guard` refuses a write that adds any top entry but `settings.json`, `capture.md`, `agents/` and `logs/`.
- [#592](../../issues/592) [`291bb852`](../../commit/291bb852) Thanks [@ianwieds]! - A ship hands its steps from the commit on to one `workkit:worker`, filled from `briefs/ship-worker.md`, so the main chat stays clean.
- [#595](../../issues/595) [`291bb852`](../../commit/291bb852) Thanks [@ianwieds]! - Every handoff takes one shape: one brief from one `briefs/` template, one class agent, one report. Four new templates cover the Spec draft, the status brief, the test pair and the plan advisor; a commit and a push are the ship's handoff with a shorter reach.
- [#596](../../issues/596) [`291bb852`](../../commit/291bb852) Thanks [@ianwieds]! - The README, `AGENTS.md`, `docs/agents.md`, the plugin manifests and `workkit help` state the kit's purpose in one sentence: an agent orchestration and issue pipeline workflow system.
- [#597](../../issues/597) [`291bb852`](../../commit/291bb852) Thanks [@ianwieds]! - The README is written for a person: Install is six numbered steps, each one thing the user does, and what setup does by itself lives in `docs/setup.md`.
- [#601](../../issues/601) [`144985e5`](../../commit/144985e5) Thanks [@ianwieds]! - The kit's runner prints a failure's whole `cause` chain, each message once, so a timed-out `t.waitFor` shows its assertion's message, diff and line. `workkit convert` writes Node's `assert.ok` and `assert.strictEqual`.
- [#601](../../issues/601) [`144985e5`](../../commit/144985e5) Thanks [@ianwieds]! - `safety:test-bar`'s `deadline` rule leaves the `timeout:` in a `waitFor(` call's own options alone, the bound a `t.waitFor` passes; any other bound on the line is still named.
- [#601](../../issues/601) [`144985e5`](../../commit/144985e5) Thanks [@ianwieds]! - A negative wait reads its rejection through the door's new `waitTimedOut(err)`, true when a `t.waitFor` timed out on its assertion, so a condition that threw anything else fails the case: `await assert.rejects(t.waitFor(...), waitTimedOut, 'why')`.
- [#602](../../issues/602) [`291bb852`](../../commit/291bb852) Thanks [@ianwieds]! - Every write of the batch plan goes through one program under one lock, shared by the hook, the `workkit batch` verbs and the catch-up after a cut. The issue reads of `workkit public close`, `intake` and `mirror` give up after 5 seconds.
- [#603](../../issues/603) [`291bb852`](../../commit/291bb852) Thanks [@ianwieds]! - The batch plan is the order of the issue work: the prompt line names the batch in hand and the next one. Each batch's status follows GitHub's labels, and a prompt refreshes the plan when its last refresh is over ten minutes old.
- [#600](../../issues/600) [`144985e5`](../../commit/144985e5) Thanks [@ianwieds]! - A run from a workspace root starts every package's `npm test` at once, within `--pool`, each package's output printed as one block. The docs and output say "package", never "member". Every test run saves its whole output in the logs folder, keeping the newest 20.
- [#608](../../issues/608) [`144985e5`](../../commit/144985e5) Thanks [@ianwieds]! - `workkit setup` adds no git, gh or npm allow rules: a ship writes through the kit's own verbs (`workkit ship commit`, `push`, `protect`, `close`), each one call whose rule comes from the kit's command list.
- [#607](../../issues/607) [`4f058883`](../../commit/4f058883) Thanks [@ianwieds]! - Each command's verbs are typed once, in its `COMMANDS` entry (`workflow/workkit/command-list.js`), and the route reads them from there. A new suite fails when the help text, a doc line listing the verbs, or a verb's file leaves one out.
- [#618](../../issues/618) [`144985e5`](../../commit/144985e5) Thanks [@ianwieds]! - The owner's "commit" or "commit and push" commits the tree even with nothing at `status:complete`: each passed item gets its `Fixes` line, every other item rides as code only. No pass is asked for to unblock a commit, and the commit gate's bounce says to drop the reference and commit.
- [#616](../../issues/616) [`144985e5`](../../commit/144985e5) Thanks [@ianwieds]! - The batch plan keeps its complete batches ahead of every batch not complete, so the prompt's `[Batch N/M • <status>]` line counts the done batches first and what follows it is the work left. A batch moves there when it completes, and back behind them when it reopens.
- [#620](../../issues/620) [`144985e5`](../../commit/144985e5) Thanks [@ianwieds]! - A `workkit batch move` holds until a batch turns complete or back: only then does a catch-up from GitHub put the complete batches first again.
- [#623](../../issues/623) [`144985e5`](../../commit/144985e5) Thanks [@ianwieds]! - `safety:reach-guard` asks only before a new issue or pull request on another repo; a comment, label or close just runs. Each yes to `workkit issue ask` opens one creation, judged on its target repo. A refused or failed creation gives every grant back to the message that gave it.

### Removed

- [#601](../../issues/601) [`144985e5`](../../commit/144985e5) Thanks [@ianwieds]! - `workkit-core/test` no longer exports `expect`, `until`, `elapsedUntil` or `hasLaunchd`: suites check through Node's `node:assert/strict` and wait through `t.waitFor`. `docs/tests.md` § Node's own tools first lists what the door keeps, and why.

### Fixed

- [#594](../../issues/594) [`291bb852`](../../commit/291bb852) Thanks [@ianwieds]! - A subagent can no longer leave a command running behind it: `safety:background-guard` refuses its background Bash call, and a task still running at its stop is sent back once and named at the manager's next stop.
- [#598](../../issues/598) [`4f058883`](../../commit/4f058883) Thanks [@ianwieds]! - A green `workkit proof red` now says when the snapshot was taken on a tree already holding changes to a named path, so it may hold the build. The new `--head` flag proves red against the last commit, with no snapshot.
- [#601](../../issues/601) [`144985e5`](../../commit/144985e5) Thanks [@ianwieds]! - A Bash call whose start record could not be stored now gives the owner one line, not two: the after-call checks no longer add their own "mark was not found" line for the record the call already said it could not write.
- [#604](../../issues/604) [`4f058883`](../../commit/4f058883) Thanks [@ianwieds]! - A child process a suite starts with inherited stdout can no longer end the suite file on the kit's runner: under Node's test runner, such a child writes to stderr instead, through the `workkit-core/test` door and the runner's preload.
- (no issue) - The two `workkit setup` script-shell cases that run with no compiler pass on the Windows runner again: they handed the stand-in `SYSTEMROOT` to the Node they started, which aborted before the step ran, and now hand it to the step's kit alone.
- (no issue) - `safety:test-reminder` now asks about `.mts`, `.cts`, `.bash` and `.ps1` files too, and the commit gate and `docs:change-tracker` count them as code, not docs. A commit adding one with no test file is now held, as a new `.js` file is.
- (no issue) - A Bash call in an opted-in repo whose start record is missing after it ran now says so in one owner line, instead of skipping the after-call checks in silence.
- (no issue) - `workkit issue` and `workkit ship commit` give `gh` and `git` a long body as a file, not a pipe, so no stall hangs the call; `issue close` passes its closing comment as an argv word, since gh's close has no file form. An unusable temp folder is one could-not-run line.
- (no issue) - `docs:change-tracker` keeps its memory in the machine's markers folder, one marker per repo root, swept with the other markers; it no longer writes `.workkit/agents/.change-tracker`, and a failed save is one owner line.

## [0.111.4] - 2026-11-30

### Fixed

- (no issue) - `workkit ship watch` survives a GitHub error mid-watch: a failed `gh run watch` on a run still going watches it again, `WORKKIT_CI_WATCH_TRIES` watches in all, instead of ending with no answer. A failed watch on a run that ended green now answers green, not RED.

## [0.111.3] - 2026-11-29

### Changed

- (no issue) - The ship skill, the worker and verifier agent files and `docs/agents.md` name both ways a building item stops holding the full suite: it is parked, or it waits on the owner at `status:blocked`. Before, the four named only the park.

## [0.111.2] - 2026-11-29

### Changed

- (no issue) - The full-suite hold's line says what to do with work that stops to wait on the owner: it moves to `status:blocked`, its true label, and the hold ends. Before, the line only said "never relabel", which read as "the label can never change".

### Fixed

- (no issue) - The two functions a harness's status line loads from `hooks/mods/markers.js`, `sessionKey` and `tempDirOf`, are now held by a test and named in `docs/hooks.md`. Release 0.111.1 removed `sessionMarker`, which that status line called, and nothing in the kit noticed.

## [0.111.1] - 2026-11-29

### Fixed

- [#587](../../issues/587) [`6279bcf4`](../../commit/6279bcf4) Thanks [@ianwieds]! - Two edits of one owner pass at once no longer lose one: a guard or `workkit ship cut` edits the pass under a lock and through the marker writer, so the old-marker sweep runs too, and every session-keyed marker is named by one builder.
- [#588](../../issues/588) [`6279bcf4`](../../commit/6279bcf4) Thanks [@ianwieds]! - One owner word now lets exactly one call through, since the locked edit that uses it up decides, and a plain lock left by a process that stopped is cleared by the next taker instead of costing every later one a 5-second wait.

## [0.111.0] - 2026-11-29

### Added

- [#586](../../issues/586) [`95926ae1`](../../commit/95926ae1) Thanks [@ianwieds]! - `workkit-core/test` exports `noDisplay()`, so a suite can write `{ skip: noDisplay() }` on a case that opens a window, and it skips on a Linux machine with no display instead of failing.

## [0.110.0] - 2026-11-29

### Added

- [#585](../../issues/585) [`b8bbee8a`](../../commit/b8bbee8a) Thanks [@ianwieds]! - `workkit-core/test` ships its own types, and `toolCase` holds any tool's run as one case, started detached and ended before the run's suite deadline.

### Changed

- [#585](../../issues/585) [`b8bbee8a`](../../commit/b8bbee8a) Thanks [@ianwieds]! - `workkit test` lets a folder named beside a path inside it step aside, so `npm test -- dist-test/a.test.js` narrows `workkit test dist-test` to that file. A folder with no named path inside it still runs every suite under it.

### Fixed

- [#585](../../issues/585) [`b8bbee8a`](../../commit/b8bbee8a) Thanks [@ianwieds]! - `until` in `workkit-core/test` answers `true` or `false`. A check that held only at its last look used to hand back its own value, so `toBe(true)` failed on a wait that held.

## [0.109.1] - 2026-11-29

### Fixed

- (no issue) - The session pass writer's suite keeps its machine folder under a name the kit's Git Bash path rule does not read as a drive letter, so `test/hooks/markers.test.js` passes on the Windows runner.

## [0.109.0] - 2026-11-29

### Added

- [#581](../../issues/581) [`33937d42`](../../commit/33937d42) Thanks [@ianwieds]! - A Claude session's `git commit` and `git push` need the owner's order, read for its meaning by a small model: "commit" grants one commit, "push" one push, "ship" a repo's whole ship, "file" one issue. A bare word always counts. `Fixes` issues all carrying `agent:ok` grant a ship (`safety:ship-guard`).
- [#582](../../issues/582) [`6488912e`](../../commit/6488912e) Thanks [@ianwieds]! - `workkit test` runs a path named on the command line even when git ignores it, so `workkit test out` runs the suites a build wrote into an ignored `out/`. A bare run, the start folder (`.`) and a named folder git does not ignore still skip what git ignores.

### Fixed

- [#583](../../issues/583) [`6488912e`](../../commit/6488912e) Thanks [@ianwieds]! - A suite `workkit test --filter` leaves with no case ends at once: the library's `after` waits until every started `before` has settled or hit its `timeout` or `signal`, so a top-level `before` that awaits a step and starts a server is closed by its `after`.
- [#584](../../issues/584) [`6488912e`](../../commit/6488912e) Thanks [@ianwieds]! - `workkit convert` now converts a suite that keeps its own `log`, leaving it as written: a suite that never takes `log` from a require, or one whose harness line takes it and whose case shadows it with `const log = []`. A harness `log` call still leaves the file.

## [0.108.1] - 2026-11-28

### Fixed

- (no issue) - The owner's "file" counts as a filing order after a colon or spaced hyphens, so `No - file it` and `Findings: file it` open the findings pass. Before, the `no` cancelled the order, or "file" did not open its part.

## [0.108.0] - 2026-11-28

### Fixed

- [#570](../../issues/570) [`e42939f5`](../../commit/e42939f5) Thanks [@ianwieds]! - The owner's own "file" lets a ship's review-notes issue be created while `findings.file` is off. A new prompt hook, `safety:findings-pass`, leaves the session a pass that lasts until the owner's next message, at most 30 minutes, and `safety:findings-guard` lets the create through while it is fresh.

## [0.107.1] - 2026-11-28

### Fixed

- (no issue) - workkit-core's `groupLives` probes the group again after it reads the members. A member collected between the probe and the read left a group with no member seen, read as living, so `end()` and `endGroup` failed with a bare `survived SIGKILL` on Linux.
- (no issue) - workkit-core's `end()` and `endGroup` wait up to 10 seconds after SIGKILL before they call a target a survivor. The wait was 1.5 seconds, so on a loaded machine a process the kernel ended late failed its case with `survived SIGKILL`.
- (no issue) - workkit-core's `modCase` ends its tool 20 seconds before the suite deadline, where it was 10, so the tool's own time-out still reports first after that longer wait.

## [0.107.0] - 2026-11-28

### Changed

- [#580](../../issues/580) [`74acfba4`](../../commit/74acfba4) Thanks [@ianwieds]! - Every stand-in program the kit's test suite writes is Node, so about 110 cases that skipped on Windows run there now, with no C# compiler needed. A test file starts a shell only where the shell is its subject, and a test holds that list.
- [#580](../../issues/580) [`74acfba4`](../../commit/74acfba4) Thanks [@ianwieds]! - Each `run:` line in the kit's CI workflows starts one program. The scope, the install, the CHANGELOG check and the kit's Node are Node scripts under `.github/scripts/`, which write `GITHUB_ENV` and `GITHUB_OUTPUT` themselves; the fan-in check's rule is its step's `if:`.
- [#580](../../issues/580) [`74acfba4`](../../commit/74acfba4) Thanks [@ianwieds]! - The hooks start no `rm`, `wc`, `tail` or `mkdir`, which a Windows PATH may lack. A marker is ended by writing it empty, a journal's size is its stat's, its tail is read by ranges, and a write makes its own folders.
- [#580](../../issues/580) [`74acfba4`](../../commit/74acfba4) Thanks [@ianwieds]! - The snapshot copy is Node's own on every platform and starts no `cp`. A file is cloned where the file system has clones, modes, times and links are kept, and a FIFO, a socket or a device is left out.
- [#580](../../issues/580) [`74acfba4`](../../commit/74acfba4) Thanks [@ianwieds]! - The morning brief reads Claude Code's CHANGELOG with Node's `fetch`, bounded at 20 seconds, and starts no `curl`. A refusal, a 404, a stall or an empty answer is no news.
- [#580](../../issues/580) [`74acfba4`](../../commit/74acfba4) Thanks [@ianwieds]! - The tower's test seams are `WORKKIT_TOWER_API_CMD` and `WORKKIT_TOWER_APP_CMD`, each a JSON list of the program and its arguments, started with no shell. A value that is not such a list stops `tower/start.js` with one line and exit 1.
- [#580](../../issues/580) [`74acfba4`](../../commit/74acfba4) Thanks [@ianwieds]! - At session start the hooks say one line when Claude Code is older than the build they are proved on, naming the build they need, so a journal read that an older build cannot answer is never silent.
- [#580](../../issues/580) [`74acfba4`](../../commit/74acfba4) Thanks [@ianwieds]! - `tower/start.js` checks the kit's Node floor before it starts anything: on an older Node it prints the floor line and exits 1.
- (no issue) - A Mac's 9am job starts through the engine's address (`~/.claude/workkit/morning-task.js`), as the Windows task does. A plugin update or a moved clone needs no reinstall there now. A Mac with no engine link is warned that its job cannot reach the kit.

### Fixed

- (no issue) - On Windows `workkit doctor` names a home variable only Git Bash can read when it is started from Git Bash too. Git Bash rewrites `/home/name` into a folder under its own before the doctor reads it, so the warning never printed there.
- (no issue) - The kit's own test suite starts no `jq` and no `sed`: its `gh` fakes answer `--jq` in Node. Running `npm test` in this repo no longer needs `jq`.
- (no issue) - A CI step whose command cannot start (the repo's `ciSetup` or `ciPostInstall` hooks, or the suite) now fails on one line with exit 127, where it printed a stack trace.

## [0.106.0] - 2026-11-27

### Changed

- [#579](../../issues/579) [`fd4e70f0`](../../commit/fd4e70f0) Thanks [@ianwieds]! - The kit's shell is thin: the `gh` shim is a Node program, and git's hooks, the `git` shim and npm's script shell start one Node check. No kit file searches for a Node; each program checks for 22.22 itself. `jq` is no longer needed. `WORKKIT_NODE` is unread.
- [#579](../../issues/579) [`fd4e70f0`](../../commit/fd4e70f0) Thanks [@ianwieds]! - With no `node` on PATH the `gh` shim does not start. In a Claude session a `node` below 22.22 stops `gh` but `gh auth`, and it or none stops commits and guarded `git` verbs in a repo holding `.workkit/settings.json`, where `npm test` on it runs unrecorded in any session.

### Fixed

- (no issue) - On Windows every kit program reads a `WORKFLOW_HOME` in the shell's spelling (`/c/Users/name/.workkit`) as that folder. Outside the `workkit` command, the heal and the others read it as a folder on the current drive.
- (no issue) - On Windows the jobs, the publish step, the identity programs, the heal, `note`, npm's script shell and the home and public steps stop with one plain line naming the folder and the fix when `cygpath` cannot read `WORKFLOW_HOME` or `HOME`, where the first three printed a stack trace.
- (no issue) - On Windows `workkit doctor` reads the roster in the machine folder the command resolved. With `WORKFLOW_HOME` or `HOME` in the shell's spelling it read a folder on the current drive, found no roster, and said nothing about the bot's installation in a rostered repo.
- (no issue) - On Windows the commands and the hooks spell a drive folder with a trailing slash as one string. `workkit doctor` warns when `WORKFLOW_HOME`, `WORKFLOW_CLAUDE_HOME` or `HOME` is a path only Git Bash can read (`/home/name`), since the hooks cannot read it.
- (no issue) - The session-start hook asks the kit's own program whether the kit runs from Claude's plugin cache (`standards.js --in-cache`). It held its own copy of that rule, which read a Windows folder in the wrong spelling.

## [0.105.3] - 2026-11-27

### Fixed

- (no issue) - On Windows the `workkit` command stops with one plain line, naming the folder and the fix, when `cygpath` cannot run for a `HOME` in the shell's spelling. It printed a stack trace. A `WORKFLOW_CLAUDE_HOME` in that spelling is now read as a Windows path too.

## [0.105.2] - 2026-11-26

### Fixed

- (no issue) - On Windows the `workkit` command reads a `HOME` in the shell's spelling (`/c/Users/name`) as the folder its lines print, so its links and its machine folder (`~/.workkit`) land in the real home. It built them under the drive root.

## [0.105.1] - 2026-11-26

### Fixed

- (no issue) - `workkit proof red` stops with exit 2, naming the module, when a test loads a file the copy cannot reach and the proof's run folder sits under the temp folder, as it does on a Windows runner. It called that run red.

## [0.105.0] - 2026-11-26

### Added

- [#578](../../issues/578) [`6f117787`](../../commit/6f117787) Thanks [@ianwieds]! - On Windows `workkit setup` and `workkit update` write `workkit.cmd` beside the `workkit` link, so the command starts from cmd and PowerShell. `workkit doctor` reports a missing or different one, and a PATH without `~/.local/bin`.

### Changed

- [#578](../../issues/578) [`6f117787`](../../commit/6f117787) Thanks [@ianwieds]! - The `workkit` command is Node. `workflow/workkit.js` checks the Node floor (22.22), stops with one line below it, and runs each verb from `workflow/workkit/`; the session-start hook and the home heal start `node`, never `bash`. Verbs, flags, lines and exit codes are otherwise unchanged: the issue lists the edges.

### Removed

- [#578](../../issues/578) [`6f117787`](../../commit/6f117787) Thanks [@ianwieds]! - The command's shell is gone: `workflow/workkit.sh`, its 19 verb files, `wk.sh`, `home.sh`, `lib.sh`, `jobs/brief-dispatch.sh` and five shell libraries. Anything that started `bash workflow/workkit.sh` starts `node workflow/workkit.js`. `workkit note` replaces `wk.sh note`.

### Fixed

- [#578](../../issues/578) [`6f117787`](../../commit/6f117787) Thanks [@ianwieds]! - `workkit proof red` reads a designed red as red when a test loads a named new file through a link in a scratch folder. It answered "not runnable".
- (no issue) - `workkit ship publish` publishes what the commit holds. When the folder differs from HEAD it publishes from a copy of HEAD and says so, where it packed the folder and sent held work to npm. A copy it cannot make stops the publish.
- (no issue) - `workkit prove` and `workkit proof red` give the copy's run its own empty Claude home, so a program started there cannot point the machine's `~/.claude/workkit` link at a folder about to be removed, which turned git hooks off.
- (no issue) - A junk value in a wait setting reads as the default: `WORKKIT_CI_WATCH_TRIES`, `WORKKIT_CI_WATCH_WAIT`, `WORKKIT_HOME_POLL_INTERVAL`, and the cut's `WORKKIT_CUT_RELEASE_TIMEOUT` and `WORKKIT_CUT_RELEASE_POLL`. The first three gave a CI watch that never asked and a poll with no wait; the cut's two stopped the cut with an error.

## [0.104.0] - 2026-11-26

### Added

- [#577](../../issues/577) [`937706e5`](../../commit/937706e5) Thanks [@ianwieds]! - The 9am job runs on Windows, as a Task Scheduler task that runs while you are signed in: `workkit setup` registers it, `workkit update` keeps it current and `workkit doctor` reports it. The Mac's launchd schedule is unchanged.

### Changed

- [#577](../../issues/577) [`937706e5`](../../commit/937706e5) Thanks [@ianwieds]! - `WORKKIT_LAUNCHD_OK` is now `WORKKIT_SCHEDULE_OK`, since it guards both schedulers. A system with neither scheduler reads `schedule: the 9am job runs on macOS and Windows`. The machine's morning suites now run off a Mac.

### Fixed

- (no issue) - The test runner's `run` (`workkit-core/test`) now reads a child's output past 1 MB. It kept 1 MB of each stream and threw `ENOBUFS` past it.

## [0.103.0] - 2026-11-24

### Added

- [#576](../../issues/576) [`9d3e47c9`](../../commit/9d3e47c9) Thanks [@ianwieds]! - A checkpoint that filed everything now writes a marker for its session, through the new `workkit checkpoint safe`, so a harness can act on a clean checkpoint without reading the reply. The marker holds the time it was written; the kit reads it nowhere.

### Changed

- [#575](../../issues/575) [`9d3e47c9`](../../commit/9d3e47c9) Thanks [@ianwieds]! - The 9am jobs and the dashboard starter run in Node: the morning, the summaries, the installer, the dispatch and `workkit tower` need no `jq`, `timeout` or `dscl`. Its summaries, site publish and `morning.d` scripts are bounded on every machine (`WORKKIT_JOB_TIMEOUT`), and a kit missing a file stops at once.

### Fixed

- (no issue) - The cloud brief's runner now carries `workflow/labels.json`: without it the board the runner swept read an empty label set.
- (no issue) - On Windows the kit's program starter (`workflow/lib/run.js`, `workkit-core/run`) now runs a script whose `#!` line names a `node.exe` path under Node. It ran such a script through Git Bash as shell, so the script failed.

## [0.102.0] - 2026-11-24

### Changed

- [#574](../../issues/574) [`dd4d160e`](../../commit/dd4d160e) Thanks [@ianwieds]! - Home and publish run in Node: neither needs `jq`, `awk` or `tar`, and a publish no longer skips without `jq`. The animated wait line is Node's, so the heal's read of the default branch spins at a terminal again. `WORKKIT_SPIN=1` forces the frames.
- (no issue) - Two workflow file rules, whether a workflow listens to an event and whether its dispatch takes an input, moved from `awk` to Node (`workflow/ship/triggers.js`). The identity step of `workkit setup` finds Node through the kit's one finder (`wk_node`), so a Node off PATH is found.

## [0.101.0] - 2026-11-23

### Changed

- [#573](../../issues/573) [`910241f3`](../../commit/910241f3) Thanks [@ianwieds]! - The standards heal and the changelog job run in Node: the heal no longer needs `jq`, `perl`, `awk` or `sed`, and a step that skipped without `jq` now runs. `standards.sh --git-hooks <repo>` sets git's hooks alone. The kit's lowest Node is 22.22 everywhere.

## [0.100.3] - 2026-11-23

### Changed

- [#572](../../issues/572) [`d213e53b`](../../commit/d213e53b) Thanks [@ianwieds]! - `workkit review covers`, `review mark`, `triage mark`, `ship items` and the CI scripts run in Node: each verb needs a Node at 22.12, none needs `jq` or `shasum`. CI sets up the kit's Node first, and skips the suite for a release push that also moves lockstep dependency pins.

### Fixed

- [#567](../../issues/567) [`d213e53b`](../../commit/d213e53b) Thanks [@ianwieds]! - A ship no longer loses its GitHub release to an uncommitted checks caller. `workkit ship release` refuses while `checks.yml` is pending, `workkit ship cut` reads the committed caller, and a release job GitHub refuses with a 403 says why and how to release by hand.

## [0.100.2] - 2026-11-21

### Fixed

- (no issue) - A call attached to a run no longer loses the run's last lines when another call collects the run first. It could exit with the run's code and no closing line; it now reads the rest of the log before it returns.
- (no issue) - A sign-in file or token cache that fails to write now leaves no temp file behind. Both go through the kit's one whole-file write, `workflow/lib/write.js`, which can now make a file at mode 600 from its first moment.

## [0.100.1] - 2026-11-20

### Changed

- [#569](../../issues/569) [`d54dea59`](../../commit/d54dea59) Thanks [@ianwieds]! - The kit keeps one list of its commands, each with the permission its Claude Code rule lands in, and setup writes the rules from it. `workkit ship deploy` lands at `permissions.ask`, so Claude Code asks at every deploy. A command that runs other code gets no rule.

### Fixed

- [#563](../../issues/563) [`fec8e471`](../../commit/fec8e471) Thanks [@ianwieds]! - On Windows, several calls attached to one run could fail as each left the run's exit code record at the same moment. A call now takes a record that already holds its line as written, and tries a refused write again for two seconds.
- (no issue) - `workkit ship cut` names a real command when a repo's `checks.yml` has no `release` job: `workkit heal`. Its line named `workkit standards`, which is no command.
- (no issue) - A run's record that fails to write now leaves no temp file behind. The scripts of a run now share that write, `workflow/lib/write.js`.

## [0.100.0] - 2026-11-19

### Changed

- [#568](../../issues/568) [`491920a8`](../../commit/491920a8) Thanks [@ianwieds]! - The docs state each rule of the test-run layer once, in its home. Every other doc, agent file, skill and brief names it in one sentence and points there. The commit check's line for an unproved tree now says "npm's script shell records a green run".

## [0.99.6] - 2026-11-19

### Changed

- [#566](../../issues/566) [`957f5d7e`](../../commit/957f5d7e) Thanks [@ianwieds]! - npm's script shell runs a `test` event in Node, and `workkit prove` asks the full-suite hold in process. A `test` event needs Node 22.12: without it, one `script-shell:` line and exit 1. The hold's line for an unhashable tree no longer names a shell function.

### Fixed

- [#566](../../issues/566) [`957f5d7e`](../../commit/957f5d7e) Thanks [@ianwieds]! - A kit line on stderr is written whole when the pipe is full, so `workkit proof red` no longer ends with exit 2 and no `red-proof:` line. A test harness group that survives SIGKILL names each member still there, with its state, where `/proc` exists.

## [0.99.5] - 2026-11-18

### Changed

- [#565](../../issues/565) [`982d53a`](../../commit/982d53a) Thanks [@ianwieds]! - `workkit prove`, `workkit proof red` and the snapshot are Node files, needing Node 22.12: without it `prove` exits 1, `proof red` 2. Snapshot usage lines open `snapshot:`. On Windows the copy is Node's own, not `tar`, and `proof red` now finds the snapshot the hook took.

## [0.99.4] - 2026-11-18

### Changed

- [#564](../../issues/564) [`52ba1ee`](../../commit/52ba1ee) Thanks [@ianwieds]! - `workkit supervise`, `workkit watch` and `workkit ship watch` are Node files calling the run layer in process. All three need Node 22.12 or newer, else one line and exit 1. `supervise` no longer runs a shell builtin.

### Fixed

- [#564](../../issues/564) [`52ba1ee`](../../commit/52ba1ee) Thanks [@ianwieds]! - A run started without a root uses the kit's pick of Node when one fits; with no Node it prints `could not start` and exits 127. A `WK_END_WAIT` or `WK_LAUNCH_WAIT` that is not a number counts as unset.

## [0.99.3] - 2026-11-18

### Changed

- [#563](../../issues/563) [`0bbbe6a`](../../commit/0bbbe6a) Thanks [@ianwieds]! - A detached run is one Node command, `workflow/lib/runs.js`: it takes the lock, launches, attaches and ends the run, and the shell's names call it. The lock rules live in `workflow/lib/lock.js`. A supervised root run with no Node 22.12 or newer runs its command without a lock, and says so.

## [0.99.2] - 2026-11-17

### Changed

- [#562](../../issues/562) [`f76308a`](../../commit/f76308a) Thanks [@ianwieds]! - The tree id and the suite and package records each live in one Node file, `workflow/lib/tree-hash.js` or `workflow/lib/records.js`. The hooks run it, and the CHANGELOG linter, under their own Node, with no bash. With no Node 22.12 or newer, a green run records nothing, says why and exits 1.

## [0.99.1] - 2026-11-17

### Fixed

- [#558](../../issues/558) [`a839f12`](../../commit/a839f12) Thanks [@ianwieds]! - `modCase` now fails, `claude did not start: <message>`, when a `claude` found on the PATH cannot start, as a broken link or one whose `#!` names a missing program. It used to skip; `no claude binary on PATH` now means none is found.
- [#559](../../issues/559) [`a839f12`](../../commit/a839f12) Thanks [@ianwieds]! - `safety:test-bar` no longer names the `serial` rule in a suite the runner runs alone, named `*.serial.test.js` (`.mjs`, `.cjs`), whose name already says so. A `.serial` name the runner does not run alone, as `*.serial.spec.ts`, still gets it, and every other rule still applies.
- [#560](../../issues/560) [`a839f12`](../../commit/a839f12) Thanks [@ianwieds]! - A detached run slower than 5 seconds to start keeps its lock. A second run waits up to 60 seconds (`WK_LAUNCH_WAIT`) while the shell that took the lock lives, then takes it over, never failing. A launch killed before it wrote a pid is taken over at once.
- [#561](../../issues/561) [`a839f12`](../../commit/a839f12) Thanks [@ianwieds]! - `workkit watch --end` and Ctrl-C now wait for a run whose end takes more than 30 seconds, as a Windows end can. The supervisor writes `ending` in the lock folder as it ends the run, and the caller waits while it lives.

## [0.99.0] - 2026-11-17

### Changed

- [#556](../../issues/556) [`eacd887`](../../commit/eacd887) Thanks [@ianwieds]! - workkit-core's runner runs Node suites only and reads no list file. A plugin's `claude plugin test` runs as one case through the new `modCase`, which replaces `modDir` and `findModSuites`, both gone from `workkit-core/test`; a suite that runs alone is named `*.serial.test.js`, and a leftover `test/lib/serial.js` or `test/lib/skip.js` stops the run.

## [0.98.1] - 2026-11-17

### Fixed

- [#551](../../issues/551) [`b70c644`](../../commit/b70c644) Thanks [@ianwieds]! - The kit's own case for `start` with `stdin: 'open'` and a deadline now passes on Windows. It checked for a signal, and Windows ends a child through `taskkill`, which leaves status 1 and no signal.

## [0.98.0] - 2026-11-16

### Added

- [#551](../../issues/551) [`b2b64fa`](../../commit/b2b64fa) Thanks [@ianwieds]! - workkit-core's `start` takes `stdin: 'open'`: the child's stdin stays open for the test to write to and end through `child.stdin`, so a child that waits on its stdin starts through `start`.

### Changed

- [#550](../../issues/550) [`b2b64fa`](../../commit/b2b64fa) Thanks [@ianwieds]! - The kit's runner suites now read a run's totals, marks and failure lists through the one shared helper file, `test/lib/run-lists.js`, instead of their own near-copies.

### Fixed

- [#553](../../issues/553) [`b2b64fa`](../../commit/b2b64fa) Thanks [@ianwieds]! - The header of an installed `checks.yml` now names both CI hook lists: `hooks.ciSetup`, run before the dependency install, and `hooks.ciPostInstall`, run after it and before the tests.
- [#552](../../issues/552) [`b2b64fa`](../../commit/b2b64fa) Thanks [@ianwieds]! - On Windows without Git Bash, an argument the kit's starter hands to `npm.cmd` or `npx.cmd` now arrives whole. Each argument is escaped twice there, as for a shim under `node_modules\.bin`, so a text with an odd `"` before an `&` no longer splits.
- [#549](../../issues/549) [`b2b64fa`](../../commit/b2b64fa) Thanks [@ianwieds]! - Two calls taking over one ended run at once can no longer both take its lock and start two supervised runs. A run lock now holds a mark file beside its claim, and only the call that renames that mark first removes the lock.
- [#554](../../issues/554) [`b2b64fa`](../../commit/b2b64fa) Thanks [@ianwieds]! - `workkit watch --end` no longer says a run did not end when it ended and its lock was dropped while it looked, as seen on Windows. A supervisor gone with no answer now gets its own line, apart from a wait that ran out.

## [0.97.0] - 2026-11-16

### Added

- [#546](../../issues/546) [`f6d8837`](../../commit/f6d8837) Thanks [@ianwieds]! - A `--filter` run at a monorepo root now starts each member with the filter, so one case inside a member runs alone from the root. A member with no matching case shows as `⊘ <name>: no case matches`, and the root says `No case matches` only when nothing matched anywhere.
- [#547](../../issues/547) [`f6d8837`](../../commit/f6d8837) Thanks [@ianwieds]! - workkit-core can run cases that live inside an app. The app prints one line per result (`eventLine`), and `appCases` on the host turns each into a normal test case. A last case, `app session`, fails on a bad line, a repeated one, or a failed app.
- [#548](../../issues/548) [`f6d8837`](../../commit/f6d8837) Thanks [@ianwieds]! - A repo can list CI commands that run after the install and before the tests, in `hooks.ciPostInstall`, beside `hooks.ciSetup`. The heal's advice for a customized caller now tells a `run:` step from a `uses:` step, which no hook list can run.

### Fixed

- (no issue) - workkit-core's `--filter` no longer runs every case when its text is part of `<root>`, the name Node gives a file's own root test. `--filter=root` now runs only the cases whose own names hold it.

## [0.96.1] - 2026-11-16

### Fixed

- (no issue) - The kit's CI no longer sets `FORCE_COLOR` on its test step. The variable reached every program a suite starts, so Node colored what they printed and a suite reading that output failed in CI. A CI log is plain again.
- (no issue) - workkit-core's runner prints nothing more once a signal is ending the run. A suite that ended while the signal was still reaching its group could print its block and a totals line before the runner exited, which showed on Linux.
- (no issue) - workkit-core's `run` and `start` now start their children through `run.js`. On Windows every argument goes quoted and verbatim, so one holding single quotes and no space reaches Git Bash whole, and a given `env` keeps what Windows needs to start a child.
- (no issue) - workkit-core's runner now starts `claude` for the mod half through `run.js`. On Windows a `claude` installed by npm is a `claude.cmd`, which a raw start never finds, so the mod half was skipped as `no claude binary on PATH` on a machine that has claude.
- (no issue) - workkit-core's `alive` and `groupLives`, and the engine's `wk_pid_alive`, now read a process that ended and is not yet collected as gone. It still answers signal 0, so in a Linux container that never collects orphans an ended grandchild read as alive and `end()` failed with `survived SIGKILL`.
- (no issue) - An installed workkit-core now reads the kit files it ships from its own packed copies. A consumer repo holding its own `workflow/lib/expand-workspaces.js` had that file loaded to list its workspace members; the kit's `workflow/lib` files are now read only in the kit's own checkout.
- (no issue) - The kit's shell locks now go to the one taker that creates the lock's `claim` file, not every `mkdir` answering 0. On a Linux whose `mkdir` answers two racing callers alike (Ubuntu 26.04's does), a package's proof line could be lost and two supervised runs could start at once.

## [0.96.0] - 2026-11-15

### Added

- [#542](../../issues/542) [`7abfb55`](../../commit/7abfb55) Thanks [@ianwieds]! - workkit-core's runner takes a folder wherever it takes a suite path: `npm test -- test/hooks` runs every suite under it, and a folder on the serial list runs its suites one at a time after the wave. The serial tail keeps the list's order; `workkit convert` takes folders too.
- [#543](../../issues/543) [`7abfb55`](../../commit/7abfb55) Thanks [@ianwieds]! - `workkit test --filter=<text>` runs only the cases whose full name (the `describe` path and the case's name) holds the text as typed. A suite with no case left prints nothing, no match anywhere fails as `No case matches <text>`, and a filtered run writes no proof record.
- [#545](../../issues/545) [`7abfb55`](../../commit/7abfb55) Thanks [@ianwieds]! - A repo's `test/lib/skip.js` can list suites a bare run leaves out: `SKIP` always, `CI_SKIP` when `CI` is set. The run prints how many it left out, a path naming the entry or a path inside it still runs it, and an entry naming no suite fails every run.
- [#544](../../issues/544) [`7abfb55`](../../commit/7abfb55) Thanks [@ianwieds]! - A bare run from a monorepo root now also runs each workspace member's own `npm test`, one at a time, ending with a row per member. A member whose test script does not run workkit's runner fails by name. The runner and the publish plan read `workspaces` through one file.
- [#540](../../issues/540) [`7abfb55`](../../commit/7abfb55) Thanks [@ianwieds]! - The runner writes plain lines, and a terminal shows them colored by one painter (green check, red x, gray skip). `logs.dir` in a repo's settings names its log folder. `setup`, `update`, `doctor`, `publish`, each ship step and `proof red` now log each run as plain text.

### Fixed

- [#535](../../issues/535) [`7abfb55`](../../commit/7abfb55) Thanks [@ianwieds]! - `workkit proof red` no longer calls a run on workkit-core's runner red when no test ran or none failed: the runner writes its counts to the file `WORKKIT_TEST_SUMMARY` names. Another runner gets the check only by printing node's summary block; otherwise the exit code decides.
- (no issue) - `safety:release-taken` now reads a `workspaces` pattern as the publish plan does. A pattern like `pkgs/*/x/*` is named as not expanded, and no package under it is checked, where the hook used to read it as the children of `pkgs/*/x`.

## [0.95.2] - 2026-11-15

### Fixed

- [#538](../../issues/538) [`0dcf7a5`](../../commit/0dcf7a5) Thanks [@ianwieds]! - On Windows `workkit watch --end` now ends a suite that an `npm test` started inside a supervised run. The end reads both the Windows and the Git Bash process tables and ends each process of the run, where `taskkill /T` stopped at a broken parent link.
- [#541](../../issues/541) [`0dcf7a5`](../../commit/0dcf7a5) Thanks [@ianwieds]! - The runner suite's case on a second signal no longer fails when its fixture starts slowly. The fixture writes its pid file from inside its running case, so the first signal lands once the process is idle.

## [0.95.1] - 2026-11-14

### Fixed

- [#536](../../issues/536) [`6ea1d8d`](../../commit/6ea1d8d) Thanks [@ianwieds]! - On Windows the capture guard no longer refuses every Bash command that names the capture file, a triage run's included. A session folder that starts with a drive letter is now read as absolute, so the triage marker is found.
- [#536](../../issues/536) [`6ea1d8d`](../../commit/6ea1d8d) Thanks [@ianwieds]! - On Windows `workkit watch --end suite` names `workkit watch --end run` for a suite held in the foreground under `workkit supervise`. The marker and the lock are compared as folders, whatever their spelling.
- [#537](../../issues/537) [`6ea1d8d`](../../commit/6ea1d8d) Thanks [@ianwieds]! - `safety:capture-guard` now gates a Read, Edit, Write or Grep that names the capture file with backslashes (`D:\a\repo\.workkit\capture.md`). On Windows such a path was not gated at all.
- [#537](../../issues/537) [`6ea1d8d`](../../commit/6ea1d8d) Thanks [@ianwieds]! - On Windows `safety:vendor-guard` no longer refuses every edit under a `build/` or `dist/` folder. A drive-letter path is walked from its drive root, so only one directly under a package root is refused.

## [0.95.0] - 2026-11-14

### Added

- [#532](../../issues/532) [`6d5ada1`](../../commit/6d5ada1) Thanks [@ianwieds]! - workkit-core's suite library exports `pidIn(file)`: the pid a file holds, or 0 while the file is absent, empty or not yet a whole number. The kit's suites that wait for a pid file read it through `pidIn`.
- [#530](../../issues/530) [`6d5ada1`](../../commit/6d5ada1) Thanks [@ianwieds]! - workkit-core exports `expect(actual, message?)`: Jest's matchers and forms, plus `toBeTypeOf`, each failure an `AssertionError` carrying `actual` and `expected`; `expect.extend` adds a matcher. It also exports `suiteName` and `modDir`.
- [#531](../../issues/531) [`6d5ada1`](../../commit/6d5ada1) Thanks [@ianwieds]! - `workkit convert [paths...]`, in workkit-core's bin and the global `workkit` command, rewrites suites in the old shape in place onto Node's test functions. It prints `converted <path> (<n> case[s])`, or `left <path>:<line> <why>` for a file it leaves byte for byte, for a person to convert.
- [#533](../../issues/533) [`6d5ada1`](../../commit/6d5ada1) Thanks [@ianwieds]! - `workkit doctor` checks the `git` shim under This machine: a missing or non-executable shim, or, in a session, another `git` first on PATH (`safety:tree-guard` off until a restart), is a warning. Outside a session the PATH line is a skip.
- [#533](../../issues/533) [`6d5ada1`](../../commit/6d5ada1) Thanks [@ianwieds]! - `workkit watch <pid>` attaches to one narrowed run, named by the pid its look line prints; each logs to `.workkit/test.log.<pid>`. With several live, an unnamed `workkit watch` names each and exits 2. `workkit supervise` no longer refuses `npm test`, `workkit test` or `workkit prove`.

### Changed

- [#533](../../issues/533) [`6d5ada1`](../../commit/6d5ada1) Thanks [@ianwieds]! - No guard reads a Bash command's text. `safety:tree-guard` runs in a `git` shim put first on each session's PATH, and `safety:script-write` checks the files a Bash call changed, after it. A narrowed `npm test` runs supervised. `workflow:bare-call`, `workflow:unwatched` and the `npm publish` check are gone.
- [#530](../../issues/530) [`6d5ada1`](../../commit/6d5ada1) Thanks [@ianwieds]! - workkit-core's runner finds a suite by its name, `*.test.js`, `*.test.mjs` or `*.test.cjs`, anywhere under the repo but `node_modules`, a `.` or `_` name, a nested package and a git-ignored file. Names are repo-root paths: rewrite `test/lib/serial.js` entries (`x.test.js` becomes `test/x.test.js`), since an old one exits 1 with `No suite matches`.
- [#530](../../issues/530) [`6d5ada1`](../../commit/6d5ada1) Thanks [@ianwieds]! - A suite prints one line per case under its `describe` path's heading, and the failure and skip lists name a case `<suite> › <describe path> › <case>`.
- [#531](../../issues/531) [`6d5ada1`](../../commit/6d5ada1) Thanks [@ianwieds]! - A suite is Node's `describe`, `test`, hooks and `expect` from `workkit-core/test`, run alone by `node <file>`. A case with no `timeout` gets 120 seconds. In a `skip` option, `needs()` fails the file on a missing tool outside a cloud session. Upgrade: run `workkit convert`, then hand-convert what it lists.
- [#531](../../issues/531) [`6d5ada1`](../../commit/6d5ada1) Thanks [@ianwieds]! - Every suite runs on Node's runner. A file that dies before any case is `load <suite>`; a late failure, an exit or the deadline is `run <suite>`; one with no case is `empty <suite>`; an old-shape suite fails. `t.diagnostic()` lines print under their case.
- (no issue) - The red-proof snapshot lives in `~/.cache/workkit/snapshot`, outside every repo even when `~/.workkit` links into one. A snapshot in the old home is not read: `workkit proof red` answers `no snapshot for this repo` until the issue is claimed again. The old folder, `~/.workkit/markers/claude-red-snapshot`, can be deleted.

### Removed

- [#530](../../issues/530) [`6d5ada1`](../../commit/6d5ada1) Thanks [@ianwieds]! - workkit-core's `suiteDir` export and its `tests/` fallback are gone, and the standards heal no longer names a `tests/` folder as drift.
- [#531](../../issues/531) [`6d5ada1`](../../commit/6d5ada1) Thanks [@ianwieds]! - workkit-core's own case engine is gone: `group`, its `test`, `assert`, `assertEq`, `failureOf`, `skip`, `testUnless`, `skipSuite`, `summary`, `selfRun`, `log`, `stripAnsi`, `openCase`, `drain`, `TEST_LOG` and the `export <suite>` failure. Node's `describe`, `test`, `skip` option and `t.diagnostic()`, `expect` and `util.stripVTControlCharacters` replace them.

### Fixed

- [#529](../../issues/529) [`6d5ada1`](../../commit/6d5ada1) Thanks [@ianwieds]! - A test run with `CI` set (any value, `false` and `0` included) no longer counts as proof of the tree: `npm test` writes no record and says so, and `workkit prove` refuses to start. A repo's script may run only part of its suite under `CI`. Run it without `CI`.
- [#532](../../issues/532) [`6d5ada1`](../../commit/6d5ada1) Thanks [@ianwieds]! - On Windows the supervisor ends a run with `taskkill` from `System32`, never through PATH, and says so when it cannot start it. A PATH without it left the command running while the run read as ended. The red-proof and watch suites carry their paths and pids in forms Windows reads.
- [#533](../../issues/533) [`6d5ada1`](../../commit/6d5ada1) Thanks [@ianwieds]! - A `HUP`, `INT` or `TERM` before a detached run's supervisor is recorded removes its lock, so the next call takes it at once, not 5 seconds later. `workkit watch --end` on a run held in the foreground inside another run says at once which call ends it.
- [#534](../../issues/534) [`6d5ada1`](../../commit/6d5ada1) Thanks [@ianwieds]! - On Windows `wk_end_run` ends a run's tree through `node workflow/lib/tree.js end <pid>`, the one home of that end, and returns 1 when it could not. workkit-core's `endTree` runs `taskkill` from `System32` too, throwing when it cannot start it, and `alive` is false for anything but a positive whole pid.
- [#534](../../issues/534) [`6d5ada1`](../../commit/6d5ada1) Thanks [@ianwieds]! - On Windows the end of a run's tree gives `taskkill` 60 seconds, then fails as one that could not run. A Ctrl-C whose end of the run fails keeps the run's lock and log, since the run still goes, so the next call is refused.
- (no issue) - A red-proof snapshot take ended by `TERM`, `INT` or `HUP` removes its half copy at once and exits non-zero, rather than leaving it for a later take's sweep.
- (no issue) - `workkit tools` and the `safety:test-bar` nudge read a `/` after a postfix `++` or `--` (`i++ / 2`) as division. They read it as a regex, which hid the rest of that line: a `needs()` call there could go unlisted.
- (no issue) - `safety:issue-guard` now catches a one-word, numeric or local-URL `.env` value under a key naming a secret (holding `PASS`, `PWD`, `SECRET`, `TOKEN`, `KEY` or `CREDENTIAL`, any case), blocking the `gh` call and naming the key. A value under 8 characters still passes.
- (no issue) - `safety:issue-guard` reads each `.env` value with Node's own reader (`util.parseEnv`) beside its whole line, so a `gh` call carrying a value behind a trailing comment, in backtick quotes, with a `\n` escape or over several lines is blocked, naming the key. It missed each before.

## [0.94.0] - 2026-11-12

### Added

- [#523](../../issues/523) [`0e16745`](../../commit/0e16745) Thanks [@ianwieds]! - A new Bash guard, `safety:script-write`, refuses an in-place `sed` or `perl` and a python or node snippet that writes a file, so a file edit goes through Edit or Write. `WORKKIT_ALLOW_SCRIPT_WRITE=1` stands it aside for a scratch or generated file. The worker file and build briefs say the rule.
- [#525](../../issues/525) [`0e16745`](../../commit/0e16745) Thanks [@ianwieds]! - A repo that sets `commit.attribution` to false in its workkit settings has git's commit-msg hook refuse a message carrying a Claude co-author line or the "Generated with Claude Code" text. A `Claude-Session` line and a person's co-author line pass.
- [#526](../../issues/526) [`0e16745`](../../commit/0e16745) Thanks [@ianwieds]! - workkit-core's runner ends a suite file's worker process group past its deadline (600 seconds, or `TEST_DEADLINE=<seconds>`) and reports one timed-out failure; a detached child is the suite's to end. A file is a `node:test` suite only when it imports a runner name. CI test jobs end after 60 minutes.
- [#527](../../issues/527) [`0e16745`](../../commit/0e16745) Thanks [@ianwieds]! - A root `npm test` or `workkit prove` with no output and no processor use for two checks (`tests.check`, default 5 minutes) is ended, exit 124. A quiet, busy run asks for a look, exit 125, and runs on. Ctrl-C or an `end` file ends the whole run; Macs stay awake.
- [#528](../../issues/528) [`0e16745`](../../commit/0e16745) Thanks [@ianwieds]! - `workkit supervise -- <command>` runs any command under the supervisor, as the root `npm test` runs. `workkit watch`, allow-listed, attaches to the live run again; `--end` ends it. A manager starts each background test run supervised and acts on its end; `workflow:unwatched` names that form otherwise.

### Fixed

- [#522](../../issues/522) [`0e16745`](../../commit/0e16745) Thanks [@ianwieds]! - The proof copy of `workkit prove` and `workkit proof red` now sits in `~/.cache/workkit/proof`, out of the crowded system temp folder that slowed a run until green trees read red. `TMPDIR` no longer moves it, and a stale run folder is swept after a day.
- [#524](../../issues/524) [`0e16745`](../../commit/0e16745) Thanks [@ianwieds]! - `workkit proof red` reads red when the missing module is a named source path reached through a workspace link, or loaded as a bare specifier with a subpath (`@scope/a/new`). It exited 2 as not runnable.

## [0.93.1] - 2026-11-11

### Fixed

- (no issue) - The kit's reusable `ci.yml` is valid YAML again: an unquoted `run` line holding a colon made GitHub refuse the file, so every participating repo's checks failed at startup with no job. A new test names any such line in the kit's workflows and templates.
- (no issue) - The `safety:test-bar` nudge no longer reads a test case written inside a string as a real one, so a fixture holding a weak case draws no "worth" line.

## [0.93.0] - 2026-11-11

### Added

- (no issue) - workkit-core's test harness exports `failureOf(fn)`: the error a call threw or rejected with, and a failure of its own when the call returned. The kit's suites read it from there instead of two local copies.
- [#516](../../issues/516) [`ad7204e`](../../commit/ad7204e) Thanks [@ianwieds]! - The ship skill runs each kit verb as its own bare call from the repo root, the form its allow rule matches, and retries a refused one bare before reporting it. The new `workflow:bare-call` hook names a verb run inside a compound or with a command substitution, never blocking.

### Changed

- [#517](../../issues/517) [`ad7204e`](../../commit/ad7204e) Thanks [@ianwieds]! - A participating repo's CI decides a release push before its setup, so a release push runs no `hooks.ciSetup` command, install or suite. `release-push.sh` fetches the commit it compares against itself, one home for both callers.
- [#519](../../issues/519) [`ad7204e`](../../commit/ad7204e) Thanks [@ianwieds]! - The fix-or-file rule reads as short bullets: fix now, raise nothing, bring it to the owner, file. A one-time problem, such as a slow network or an outage, is never a finding. The agent names its cause in one report line and reruns.
- [#520](../../issues/520) [`ad7204e`](../../commit/ad7204e) Thanks [@ianwieds]! - `docs:board-guard` checks the markdown shape under the `docs.bullets` setting, off by default: every line a heading, list item, table row, quote or markup, none over 400 bytes. Front matter, the issue forms, `CHANGELOG.md` and `LICENSE.md` are exempt; fenced lines are never paragraphs. The kit's markdown was rewritten to that shape.
- [#521](../../issues/521) [`ad7204e`](../../commit/ad7204e) Thanks [@ianwieds]! - The markdown shape check is a ratchet: a write bounces only when it leaves more paragraph lines, or more lines over 400 bytes, than the file's copy in the git index. The new `docs.paths` setting names the docs it judges. A doc in a merge conflict waits until staged.

### Fixed

- (no issue) - `safety:test-bar` no longer names `mkTmp` on a `mkdtempSync(` or `tmpdir(` that sits inside a quoted string. That text is a fixture, so a test file holding one got a false nudge on every write.
- [#518](../../issues/518) [`ad7204e`](../../commit/ad7204e) Thanks [@ianwieds]! - A `gh` write a Bash call makes in another opted-in repo is now seen by the hooks that run after the call, so a claim made that way takes that repo's snapshot and `workkit proof red` runs there. The call's mark holds every gh journal's length.

## [0.92.0] - 2026-11-10

### Changed

- [#513](../../issues/513) [`6ea990c`](../../commit/6ea990c) Thanks [@ianwieds]! - A participating repo's `checks.yml` is a short caller the kit owns and the heal rewrites, running the kit's `ci.yml`: Node from the root `.nvmrc`, the repo's `hooks.ciSetup` commands, then `npm test` under `xvfb-run`. Each customization a replaced copy held is named; branch protection's `test` becomes `checks / test`.
- [#514](../../issues/514) [`6ea990c`](../../commit/6ea990c) Thanks [@ianwieds]! - CI makes the GitHub release: the caller's new `release` job creates `v<x.y.z>` when a `chore(release)` commit reaches the default branch, notes from the CHANGELOG, and starts the workflows that run on a release. `workkit ship cut` only waits for it, so a cloud session releases like a machine.

### Fixed

- [#512](../../issues/512) [`6ea990c`](../../commit/6ea990c) Thanks [@ianwieds]! - The red-proof snapshot stays through `status:qa`, so a fix round at qa proves red against it. A complete flip or a close removes it once no issue in that repo is left at `status:building` or `status:qa`.

## [0.91.2] - 2026-11-06

### Fixed

- (no issue) - The release backfill reads closing keywords through the commit gate's parser, so a `Fixed #N` or `Closes: #N` trailer links its entry. What a push and a pull request judge lives only in the reusable workflow's header; the next heal swaps a participating repo's old `checks.yml` header, unstaged.

## [0.91.1] - 2026-11-06

### Fixed

- [#511](../../issues/511) [`e82fd86`](../../commit/e82fd86) Thanks [@ianwieds]! - A pull request's changelog check judges every entry it adds against its base, so one carrying its own release commit is still checked. A cloud session stays on its own branch after a ship's merge, and the backfill passes over a version shipped with `no release`.

## [0.91.0] - 2026-11-05

### Added

- [#509](../../issues/509) [`2e714fa`](../../commit/2e714fa) Thanks [@ianwieds]! - A suite names the commands it runs with `needs()`: a cloud session missing one skips the suite by name, elsewhere it fails. `workkit tools` lists them for a cloud setup. A cloud session skips a `"local": true` ship hook, and the CI watch waits on an open PR's run.

### Changed

- [#509](../../issues/509) [`2e714fa`](../../commit/2e714fa) Thanks [@ianwieds]! - A cloud session, or a `pr` ship, delivers the work and release commits through one pull request merged with a merge commit, the shim serving `gh pr` and `gh release view` over REST. A cloud cut leaves the release waiting; the next machine ship cuts every version missing one.

### Fixed

- [#509](../../issues/509) [`2e714fa`](../../commit/2e714fa) Thanks [@ianwieds]! - In a cloud session the branch protection heal reads the repo over REST instead of GraphQL, and every gh call the shim passes on gets the clone's repo, so `gh api repos/{owner}/{repo}` and the CI watch's `gh run list` resolve there.

## [0.90.1] - 2026-11-04

### Changed

- (no issue) - The ship skill cuts every release through `workkit ship cut`, never a hand-typed `gh release create`. An earlier version left without a release stays unreleased, said in one line.
- [#508](../../issues/508) [`1a5c718`](../../commit/1a5c718) Thanks [@ianwieds]! - A test keeps `workkit.sh`'s five platform fallbacks answering as `lib/platform.sh` does: each runs on its own beside its original, and any change in output or exit code fails the suite.

## [0.90.0] - 2026-11-03

### Added

- (no issue) - workkit-core ships the kit's program starter as `workkit-core/run`: `spawnSync`, `spawn`, `execFileSync`, `launchOf` and `windowsQuoted`, so a repo on the package starts programs on Windows the way the kit does, without a copy of its own.

### Fixed

- [#507](../../issues/507) [`244a27c`](../../commit/244a27c) Thanks [@ianwieds]! - On Windows every program the kit's Node code starts goes through `workflow/lib/run.js`: a bare `gh` reaches the gh shim, bash starts through Git Bash and npm through its shim or `cmd.exe`, never WSL, arguments are never globbed, and a child keeps the variables Windows needs. Heal lines print Windows paths.
- (no issue) - A settings value the merge sets aside is said: the qa flip names a misshapen `proof` block or a broken repo settings file, and token requests refuse a broken `~/.workkit/settings.json` instead of falling back to the hosted service.
- (no issue) - On Windows the CLI prints every path it names as `D:/...`, a partial kit no longer prints "command not found", and an argument passed to an npm `.cmd` shim is escaped for its second parse, so it cannot start another command.
- (no issue) - `workkit ship release` moves a lockstep workspace member whose folder has a space, such as `packages/my pkg`, instead of refusing it.

## [0.89.0] - 2026-11-02

### Added

- [#504](../../issues/504) [`b9a150b`](../../commit/b9a150b) Thanks [@ianwieds]! - Ship hooks: `workkit ship cut` makes the GitHub release and `workkit ship deploy` runs the deploy, which prompts outside a ship: setup drops `Bash(workkit ship:*)`. With `publish`, each runs the repo's `afterRelease`, `afterPublish` or `afterDeploy` commands once its step succeeds, in repos whose `.workkit/settings.json` says `"enabled": true`.

### Changed

- [#506](../../issues/506) [`b9a150b`](../../commit/b9a150b) Thanks [@ianwieds]! - Every setting has its default in the kit's `defaults/settings.json`, merged under `~/.workkit/settings.json` and the repo's `.workkit/settings.json`. A repo is on only when its own file says `"enabled": true`: a missing, empty or keyless file is off.

### Fixed

- [#502](../../issues/502) [`b9a150b`](../../commit/b9a150b) Thanks [@ianwieds]! - `workkit proof red` reads node's whole test summary block: a run with no test, or a failing exit with no failed or cancelled test, is a stop, never red. In workkit-core, the runner and harness indent quoted messages, skip reasons, stacks, child output and a case's own prints.

## [0.88.2] - 2026-11-01

### Fixed

- (no issue) - The script shell and the test stub launcher quote every argument they hand bash on Windows, so a newer msys runtime neither globs an argument nor dies on an unquoted `[]`.

## [0.88.1] - 2026-11-01

### Fixed

- (no issue) - The 0.88.0 git hooks and `gh` shim gate work on Windows, where their first CI run was red: a hook finds the kit past Git Bash's `..` collapse, the shim hands its gate the real `gh` in git's spelling, and PATH stubs carry a launcher Node starts by name.

## [0.88.0] - 2026-11-01

### Changed

- [#498](../../issues/498) [`09092d2`](../../commit/09092d2) Thanks [@ianwieds]! - A test record's tree id leaves out `.workkit/`, for the working tree, each package and the index the commit gate and `workkit prove` compare, so a write there (the suite log, a marker, `settings.json`) no longer kills a green record.
- [#495](../../issues/495) [`09092d2`](../../commit/09092d2) Thanks [@ianwieds]! - The commit and `gh` guards judge the real action: git's own hooks at `~/.claude/workkit/githooks`, restored after install scripts, judge the staged tree and message; the `gh` shim judges each call's argv and journals its writes for the snapshot, public mirror and change tracker; three guards still parse command text.
- [#494](../../issues/494) [`09092d2`](../../commit/09092d2) Thanks [@ianwieds]! - Each package's test record is keyed to the code it can see, read from npm's `workspaces` and its members' dependency fields: an edit reruns only the package it lands in and the packages that depend on it, or every package when it lands outside every member.

### Removed

- [#498](../../issues/498) [`09092d2`](../../commit/09092d2) Thanks [@ianwieds]! - The standard version and its drift report are gone: each daily heal runs every heal, removes the `version` key from `.workkit/settings.json`, `workkit enable` writes `{ "enabled": true }`, and `workkit:migrate` scans for the retired files itself. A machine still on an older kit writes the key back until it updates.

### Fixed

- [#500](../../issues/500) [`09092d2`](../../commit/09092d2) Thanks [@ianwieds]! - A tool the gates cannot start is never read as an answer: the commit judge holds the commit naming it, check 3 and the changelog guard say they stood down, a failed git read denies the `status:qa` flip. The suite hold, opt-in, `#N` lines and `--dry-run` are fixed too.
- [#499](../../issues/499) [`09092d2`](../../commit/09092d2) Thanks [@ianwieds]! - The `status:qa` flip's tree-hash child runs with the gate's own environment, never the host's default, and when a package is still keyed to the whole tree for want of node, the block's head says so and names the fix.
- [#496](../../issues/496) [`09092d2`](../../commit/09092d2) Thanks [@ianwieds]! - `workkit ship watch` expands a short sha to the full commit id before it asks GitHub for runs, so a short sha no longer reads as "run not queued yet"; a sha the clone does not know exits 2 with a line saying so.
- [#497](../../issues/497) [`09092d2`](../../commit/09092d2) Thanks [@ianwieds]! - Before asking the token service, the client reads the repo's canonical owner (`GET /repos/<owner>/<repo>`) and asks under that name, so a clone whose remote spells a renamed owner gets its token; a not-installed refusal names the canonical owner's pre-selected install page, never the bare page.

## [0.87.1] - 2026-10-30

### Fixed

- (no issue) - On Windows, `workkit ship release` and `workkit ship publish` start npm as one command line, so Node prints no `DEP0190` warning on stderr.

## [0.87.0] - 2026-10-30

### Added

- [#485](../../issues/485) [`6536e99`](../../commit/6536e99) Thanks [@ianwieds]! - The test library's `start` takes an `input` string, as `run` does: the child reads it on its stdin, which then closes, so a background child can be fed input; without it stdin stays empty.

### Fixed

- [#477](../../issues/477) [`072d19d`](../../commit/072d19d) Thanks [@ianwieds]! - A standards run whose kit clone step removal fails in several lines prints each line as its own indented `checks:` warning, none at column 0.
- [#484](../../issues/484) [`6536e99`](../../commit/6536e99) Thanks [@ianwieds]! - A public issue taken in by `workkit public intake` names its reporter on the private issue as a clickable `@login` mention, no longer as code.
- [#486](../../issues/486) [`6536e99`](../../commit/6536e99) Thanks [@ianwieds]! - The red snapshot leaves out the kit's markers folder when `~/.workkit` resolves to a folder inside the repo, so it no longer copies other repos' snapshots or a partial copy of itself.
- [#487](../../issues/487) [`6536e99`](../../commit/6536e99) Thanks [@ianwieds]! - In a cloud session, `gh issue edit --add-label` and `gh issue create --label` naming a label the repo lacks fail as real gh does, `could not add label: '<name>' not found`, and write nothing, where the REST stand-in used to create the label.
- [#488](../../issues/488) [`6536e99`](../../commit/6536e99) Thanks [@ianwieds]! - The red snapshot also leaves out the kit's tower folder when `~/.workkit` resolves to a folder inside the repo that ignores it, so it no longer copies the home clone and its `node_modules`; a repo's own folder named `tower` is still copied.
- [#489](../../issues/489) [`6536e99`](../../commit/6536e99) Thanks [@ianwieds]! - `workkit ship release` bumps the version through `npm version --no-git-tag-version`, so `package-lock.json` moves with `package.json` and the package's version scripts run; the commit gate passes a lockfile that moves only its version spots as a version stamp, and the kit's CI skips it.
- [#490](../../issues/490) [`6536e99`](../../commit/6536e99) Thanks [@ianwieds]! - A full suite run is judged in the repo it lands in: a root `npm test` or `workkit prove` in another repo gets that repo's proved record and `status:building` list, never the session repo's, and a run in no git repo gets no verdict.
- [#491](../../issues/491) [`6536e99`](../../commit/6536e99) Thanks [@ianwieds]! - When `~/.workkit` resolves to a folder inside the repo, the red snapshot leaves out every path git ignores there (`hooks.log`, `identity/`, the state files) and always its markers folder; tracked files and untracked ones git does not ignore are still copied.
- [#492](../../issues/492) [`6536e99`](../../commit/6536e99) Thanks [@ianwieds]! - The kit's CI skips the suite on a push only when every change is the CHANGELOG or a version stamp by the commit gate's version-only rule, so a dependency change in `package-lock.json` runs the Linux and Windows suite again; `paths-ignore` is gone and a `scope` job decides.
- [#493](../../issues/493) [`6536e99`](../../commit/6536e99) Thanks [@ianwieds]! - The full-suite hold now runs inside npm's root test run and `workkit prove`, judged by the repo the run lands in, only in Claude sessions and repos that opted in, with no command parsing; the `safety:suite-guard` hook is gone.

## [0.86.0] - 2026-10-29

### Added

- [#482](../../issues/482) [`072d19d`](../../commit/072d19d) Thanks [@ianwieds]! - `workkit setup`, `setup --cloud` and the daily update keep the kit's allow rules (`workkit ship`, `workkit review`, `npm publish`) in the global Claude settings, through a symlink, adding only what is missing; `workkit doctor` names a missing rule.

### Changed

- [#483](../../issues/483) [`072d19d`](../../commit/072d19d) Thanks [@ianwieds]! - A file's size against its code-line bar is never a finding: the false-positive list names it, a builder never raises it, and no report to the owner names a line count.
- [#481](../../issues/481) [`072d19d`](../../commit/072d19d) Thanks [@ianwieds]! - Every script a skill or agent ran by path is a verb: `workkit ship items|release|watch|plan|publish`, `workkit review covers|mark`, `workkit triage mark`, `workkit proof red`, `workkit changelog lint`, `workkit state`. The `scripts/` folder is gone, and publish-plan splits into plan and publish.

### Fixed

- [#477](../../issues/477) [`072d19d`](../../commit/072d19d) Thanks [@ianwieds]! - When the client cannot report the sign-in state and its message spans several lines, `workkit doctor`, `setup` and `update` print each line as an indented identity warning, never at column 0.

## [0.85.0] - 2026-10-29

### Added

- [#479](../../issues/479) [`c09720a`](../../commit/c09720a) Thanks [@ianwieds]! - A private repo can pair with a public issue repo (`"public": "<owner>/<repo>"`): triage takes its new issues in through `workkit public intake`, each status change mirrors onto the linked public issue, and the ship's close comments the fixing version and closes it, all as workkit-agent[bot].

- [#478](../../issues/478) [`c09720a`](../../commit/c09720a) Thanks [@ianwieds]! - The test runner ships as the npm package `workkit-core`: a repo runs `npm i -D workkit-core` and sets `"test": "workkit test"`, so tests run without the kit installed and CI needs no kit clone; the heal checks for the package and removes the old clone step.

### Changed

- [#480](../../issues/480) [`c09720a`](../../commit/c09720a) Thanks [@ianwieds]! - A session-start nudge with a mechanical fix (deleting or renaming a repo `CLAUDE.md`, or bringing AGENTS.md back inside its line or density budget) now tells the agent to make the fix in that session without asking.

### Fixed

- [#475](../../issues/475) [`c09720a`](../../commit/c09720a) Thanks [@ianwieds]! - The gh shim's not-installed refusal names the install page with the owner pre-selected, the one `workkit setup` opens, then `or run: workkit setup --bot`, a new flag that runs only the App install step.
- (no issue) - The workkit-core suites' `npmIn` helper passes `ComSpec` and `SystemRoot` through on Windows, so npm can run a package script there; both cases failed with `spawn cmd.exe ENOENT` on Windows CI.

## [0.84.2] - 2026-10-29

### Changed

- (no issue) - The `crlfJq` test stub drops its `singleValueClean` option: every line it writes keeps its `\r`, a one-line answer included, so any jq call missing `-b` fails its case.

## [0.84.1] - 2026-10-29

### Changed

- (no issue) - The `crlfJq` test stub writes LF when jq gets `-b` (`--binary`), as the real Windows build does, so a suite can prove a script passes the flag.

## [0.84.0] - 2026-10-28

### Added

- [#473](../../issues/473) [`579c2c8`](../../commit/579c2c8) Thanks [@ianwieds]! - `workkit setup --cloud` sets up a cloud session: the links, the `gh` shim and npm's script-shell; every other step says not applicable. In the cloud, `workkit doctor` counts no schedule, home repo or secrets, and it counts an unauthenticated `gh` everywhere.
- [#473](../../issues/473) [`579c2c8`](../../commit/579c2c8) Thanks [@ianwieds]! - A token service 401 reads the client's own fix, `workkit setup --login`, in place of the service's.

### Fixed

- [#474](../../issues/474) [`579c2c8`](../../commit/579c2c8) Thanks [@ianwieds]! - In a cloud session the `gh` shim serves the kit's `issue`, `label` and `auth status` calls through REST as the account, since the proxy refuses GraphQL and the bot's token; doctor, the label and claim sweeps and the hooks' issue reads work there, and the cloud sign-in step is gone.

## [0.83.1] - 2026-10-27

### Fixed

- [#469](../../issues/469) [`0fa3584`](../../commit/0fa3584) Thanks [@ianwieds]! - The commit gate holds a commit when git cannot answer a read it needs (HEAD's time, the staged list, a timed-out run), naming the read, instead of standing down as a first or empty commit.

## [0.83.0] - 2026-10-27

### Added
- [#454](../../issues/454) [`953c6da`](../../commit/953c6da) Thanks [@ianwieds]! - A suite requires one line, `test/lib/harness`, and gets the test library: the runner primitives, `run`, `start` and `endTree` on one deadline (`end()` climbs INT, TERM, KILL), and a per-case `log()`, printed under a failing case or at once outside one. A suite's runner is `cases`.
- [#470](../../issues/470) [`953c6da`](../../commit/953c6da) Thanks [@ianwieds]! - `standards.sh --command-link` makes `~/.local/bin/workkit` alone and exits 0, with no repo, no terminal and no wizard, so a cloud bootstrap can install the command the setup pester checks for.

### Changed
- [#469](../../issues/469) [`da8cadd`](../../commit/da8cadd) Thanks [@ianwieds]! - The test library fails loud on a refused signal (`endTree` throws, `end()` rejects, naming the pid), `end()` rejects when a child survives `SIGKILL`, `caseFrame` reads `file:///` and `at async` frames, and six more suites spawn through it. `safety:commit-gate` bounces a closing line naming more than one issue.
- [#467](../../issues/467) [`953c6da`](../../commit/953c6da) [`da8cadd`](../../commit/da8cadd) Thanks [@ianwieds]! - The checkpoint's bold safe-to-compact line is the last line of the checkpoint reply, with nothing under it: a note about agents still running sits inside the Filed trail above it, and no later reply carries the line, a sign-off after a task notification included.
- [#468](../../issues/468) [`953c6da`](../../commit/953c6da) Thanks [@ianwieds]! - Node 22.12 to 22.19 flags no test inside a `describe` marked todo, so the runner counted that describe as a failure and the root suite ran red there; the floor moves to 22.22, the first version proven green here (the fix landed in 22.20).
- [#466](../../issues/466) [`953c6da`](../../commit/953c6da) Thanks [@ianwieds]! - The review picks its light tier by kind of change, not line count; workers also run the suites requiring a changed file; the change tracker nags only at a park, a block or a close; a written Spec opens with one plain sentence stating its behaviour rule.

### Fixed
- [#471](../../issues/471) [`da8cadd`](../../commit/da8cadd) Thanks [@ianwieds]! - `workflow:snapshot` runs on `classic.PostToolUseFailure` too, so a claim whose Bash call failed after the label landed still gets its snapshot. On a failed call the hook keeps only the numbers GitHub lists at `status:building`.

## [0.82.0] - 2026-10-24

### Added
- [#464](../../issues/464) [`676dfad`](../../commit/676dfad) Thanks [@ianwieds]! - The kit's runner carries a second suite shape: a file that imports `node:test` runs through Node's `run()` in the same worker, its passes, failures and skips filling the same result object, so every line the runner prints comes for free; the kit harness stays the shape a new repo uses.

### Changed
- [#458](../../issues/458) [`81cac08`](../../commit/81cac08) Thanks [@ianwieds]! - The ship runs the root `npm test` after the scorer and its fix round, on the staged final tree, or `workkit prove` once when the index differs from the disk; the steps after the push wait for a green CI watch, and one gh call moves each label.
- [#465](../../issues/465) [`38dff05`](../../commit/38dff05) Thanks [@ianwieds]! - The kit's runner and its suites move to `test/`, Node's convention: `npm test` is `node test/run.js`, and the runner reads a repo's `test/`, or `tests/` when it has none, naming the folder when no suite matches. The standards heal names `tests/` as drift; `safety:test-bar` takes `test/lib/` as a helper home.
- [#455](../../issues/455) [`f70879c`](../../commit/f70879c) Thanks [@ianwieds]! - `workkit test [paths]` hands its arguments to the repo's `npm test` at the repo root and nothing else, so npm's script shell records every run; a missing `test` script exits 1, and a `workkit test` script, which would loop, fails loudly and the heal names it.

### Fixed
- [#441](../../issues/441) [`f70879c`](../../commit/f70879c) Thanks [@ianwieds]! - Every marker (review, triage, suite and package records, red snapshot, fallback run logs) lives under `~/.workkit/markers/`, out of the temp folder a system cleaner empties, so a review marker written days before the commit still reaches `safety:commit-gate`; each marker writer sweeps markers there older than 7 days.
- [#456](../../issues/456) [`f70879c`](../../commit/f70879c) Thanks [@ianwieds]! - The standards heal adds the kit clone step once, before the `Test` step, to an existing `checks.yml` without it, so tests handing off to the kit's runner find it in CI; a copy with no `Test` step gets one warning. `safety:commit-gate` counts the addition as heal bookkeeping.
- [#462](../../issues/462) [`f70879c`](../../commit/f70879c) Thanks [@ianwieds]! - `safety:commit-gate` stands down on a repo's first commit: with no HEAD to judge against, the commit passes with one line saying so and none of the seven checks run, so a brand-new repo commits without a review or a suite run; every later commit is judged as before.
- [#459](../../issues/459) [`f70879c`](../../commit/f70879c) Thanks [@ianwieds]! - The windows-latest CI lane is green again: the home wizard's forced case stubs every stage after the record, so its one spawn fits the shared deadline, and the two slowest suites split by seam into eleven, so no single suite sets the wall of a root run.
- [#463](../../issues/463) [`676dfad`](../../commit/676dfad) Thanks [@ianwieds]! - A snapshot copy leaves out, and a fill relinks, only a package's `node_modules` (a folder whose package.json git sees, not ignored); every other `node_modules` is copied as it is, so a code-signed app bundle in an ignored download cache stays sealed and `workkit prove` runs on a vscode-test repo.
- [#457](../../issues/457) [`81cac08`](../../commit/81cac08) Thanks [@ianwieds]! - `safety:test-bar` names, under a `deadline` rule, any test line that writes a wait bound as a number literal (a timer, a sleep, a timeout option, `Atomics.wait`), and the kit's own tests sit on the shared deadline, polling `until` a condition holds instead of sleeping a fixed time.
- [#461](../../issues/461) [`81cac08`](../../commit/81cac08) Thanks [@ianwieds]! - `safety:issue-guard` no longer refuses a gh write because a `.env` value equals an owner or repo name the command itself names (a GitHub URL, a REST path, a `--repo` flag, the cwd repo's own slug); a secret-shaped value beside such a name still blocks, naming its key.
- [#460](../../issues/460) [`f70879c`](../../commit/f70879c) Thanks [@ianwieds]! - `scripts/review-covers.sh` no longer reports the full-panel marker stale when the only change after it is the standards heal's version stamp in `.workkit/settings.json`: a settings file whose diff against HEAD changes only `version` is skipped, the rule the commit gate's `versionOnly` already applies; any other change to it still counts.

## [0.81.0] - 2026-10-23

### Added
- [#451](../../issues/451) [`2897eb4`](../../commit/2897eb4) Thanks [@ianwieds]! - `safety:test-bar` names, at write time and never blocking, each line of a test file that misses the test bar's mechanical rules. The bar (what a test must be worth, what it may cost) lives in `docs/tests.md`; the test-developer brief and the verifier's WORTH check point at it.
- [#452](../../issues/452) [`2897eb4`](../../commit/2897eb4) Thanks [@ianwieds]! - The kit ships the parallel runner (`docs/tests.md` § The shape): `workkit test [paths]` runs it from any folder of a repo and fails when nothing ran, `tests/run.js` hands off to it, and each run names its five slowest suites; `tests.budget` has the commit gate name an overrun.

### Changed
- (no issue) - `docs/agents.md` § Batches states the default the manager applies unasked: every issue of a batch builds at once, batches run one at a time, and the manager picks each batch's issues and the batch order unless the owner directs; an earlier plan or session file never serializes a batch.
- [#450](../../issues/450) [`2897eb4`](../../commit/2897eb4) Thanks [@ianwieds]! - The root `npm test` runs each suite in its own worker process, cores less one at once, each output printed whole in sorted order, the suites `tests/lib/serial.js` names alone after the wave; a dead worker fails as `run <suite>`. About 450 cases whose failure meant nothing real broke are struck.

### Fixed
- [#453](../../issues/453) [`2897eb4`](../../commit/2897eb4) Thanks [@ianwieds]! - `safety:issue-guard` no longer refuses ordinary prose because a `.env` value is a plain lowercase word: that value is skipped, like one under eight characters, while a secret-shaped value still blocks the write, naming its key.

## [0.80.1] - 2026-10-22

### Fixed
- (no issue) - The commit gate's linter-copy arm hands `changelog-job.sh names` its workflow texts as `-`, read from its own stdin, instead of reopening `/dev/stdin`, which fails on Linux and Git Bash where the spawned stdin is a socket and held every heal commit there.
- (no issue) - On Windows the hooks module reads markers, records and the machine folder where Git Bash put them: a `TMPDIR`, `WORKFLOW_HOME` or `HOME` of `/tmp/...` or `/c/...` is read as the folder it names. The tower shares the rule; the root `package.json` names the Node floor (22.12).

## [0.80.0] - 2026-10-21

### Added
- [#445](../../issues/445) [`f3b2dec`](../../commit/f3b2dec) Thanks [@ianwieds]! - The daily self-check loads the hooks module in `node`, so a syntax error in `hooks/register.js` or any `hooks/mods/*.js` flags the heal instead of staying green; its summary line ends `; the hooks module loads`.

### Changed
- [#446](../../issues/446) [`f3b2dec`](../../commit/f3b2dec) Thanks [@ianwieds]! - `docs:session` and `manager:close-guard` run in the hooks module: the carried-over line and the close warning reach the owner through `$.ui.log`, and close-guard reads `$.session.messages()` instead of the transcript. The shell manager and prompt helpers go; an unreadable settings file reads declined on both sides.
- [#448](../../issues/448) [`f3b2dec`](../../commit/f3b2dec) Thanks [@ianwieds]! - Every remaining hook runs in the hooks module, the Bash guards as one `tool.call` chain that refuses the call when a guard crashes. `hooks/hooks.json` lists only the module; the shell loader and its libraries are removed, and the daily heal parses the shell the scripts still source.

## [0.79.1] - 2026-10-21

### Changed
- [#444](../../issues/444) [`c2bf279`](../../commit/c2bf279) Thanks [@ianwieds]! - The hooks module's wiring suites live under `tests/mods/` with the other suites, not beside `hooks/register.js`; `claude plugin test` still runs them from the kit root.

## [0.79.0] - 2026-10-20

### Changed
- [#444](../../issues/444) [`a0cbcf0`](../../commit/a0cbcf0) Thanks [@ianwieds]! - The thirteen in-process hooks run as one hooks module inside Claude Code (`hooks/register.js`, logic in `hooks/mods/`), so a fire spawns no loader, bash or jq. The resolver moves to `agent.spawn`, session markers live in the plugin's store, and `npm test` gains a `claude plugin test` half.

## [0.78.0] - 2026-10-20

### Changed
- [#443](../../issues/443) [`47cfab7`](../../commit/47cfab7) Thanks [@ianwieds]! - A finding outside the issue in hand is said in chat under 🧭 Findings, never filed unasked: `findings.file` (default false, in `~/.workkit/settings.json`, the repo's `.workkit/settings.json` overriding) turns filing on. The fix-or-file rule, manager profile, change-tracker and capture-guard follow it; a new findings-guard hook bounces a review-notes issue while off.
- [#442](../../issues/442) [`47cfab7`](../../commit/47cfab7) Thanks [@ianwieds]! - The 10-18 batch's review leftovers: `workkit log` runs on the platform library alone, the sidebar build writes JSON rows and reads `site.sidebar` through one reader, `offer_repo` skips when the kit is incomplete, and `morning.d` is the sixth step in the job and the docs alike.

### Fixed
- [#439](../../issues/439) [`47cfab7`](../../commit/47cfab7) Thanks [@ianwieds]! - Every hook suite that fires `hooks/loader.sh` spawns with `loaderEnv()`, a scratch `WORKFLOW_HOME` from `tests/lib/platform.js`, so a test run no longer appends fake session lines to the developer's own `~/.workkit/hooks.log`.
- [#440](../../issues/440) [`47cfab7`](../../commit/47cfab7) Thanks [@ianwieds]! - The quote strip the commit and proof guards share reads a backslash-escaped character outside quotes as a literal, the way the shell does, so an escaped `\"` no longer opens a span that swallows the backticks and clauses after it.

## [0.77.0] - 2026-10-19

### Added
- [#41](../../issues/41) [`988d9ed`](../../commit/988d9ed) Thanks [@ianwieds]! - Every hook fire writes one line to `~/.workkit/hooks.log` from the loader (time, hook, event, session, cwd, verdict: run, stood-down or missing), trimmed to its last 5,000 lines past 10,000; `workkit log [-n N] [--follow]` prints it. The log's one spelling is `wk_hooks_log` in `workflow/lib/platform.sh`.
- [#109](../../issues/109) [`988d9ed`](../../commit/988d9ed) Thanks [@ianwieds]! - The local morning run ends by running every executable script in `~/.workkit/morning.d/` in name order, each under the job's bound as its own block in `claude-daily.log`; a failure warns and the next still runs, a runner names the skip.
- [#28](../../issues/28) [`988d9ed`](../../commit/988d9ed) Thanks [@ianwieds]! - `site.sidebar` in `~/.workkit/settings.json` names link groups the dashboard build appends after the built-in sidebar groups, flattened into the app's header-row form; the merged file exists only for the build and the app's copy goes back on exit.

### Changed
- [#434](../../issues/434) [`988d9ed`](../../commit/988d9ed) Thanks [@ianwieds]! - The batch start rule: related authorized issues are one batch, built in parallel groups and spawned the moment the manager has hands free; a specced issue never waits for a neighbour's Spec, and a ship waits for every running group to park. The issue line is one to three sentences.
- [#424](../../issues/424) [`988d9ed`](../../commit/988d9ed) Thanks [@ianwieds]! - The four older setup questions (the repo opt-in, the dashboard publish, the token mint offer, the home repo) ask through `wk_ask_yes`, so one yes rule and one stream serve every question; the free-text custom-domain prompt stays as it was.
- [#438](../../issues/438) [`988d9ed`](../../commit/988d9ed) Thanks [@ianwieds]! - The template's opening sentence has one home, `wk_checks_top`, which the rewrite, the heal and both tests read, so rewrapping it can no longer break the first-line swap quietly; the interview skill's step 4 names the owner's login beside the quoted ruling.

### Fixed
- [#428](../../issues/428) [`988d9ed`](../../commit/988d9ed) Thanks [@ianwieds]! - The home sync retires a top-level folder the tower app dropped: the stamp's lines after the version list the folders the sync wrote, and `WK_TOWER_APP_RETIRED` names the folders earlier layouts shipped, so a clone still carrying `apps/` is cleaned on its next sync.
- [#437](../../issues/437) [`988d9ed`](../../commit/988d9ed) Thanks [@ianwieds]! - The tower wrapper ends its whole tree at once on a signal: the poll naps in the background so a trapped signal no longer waits out a foreground sleep, the TERM trap is set before the EXIT trap, and cleanup ends every job in the shell's job table.

## [0.76.2] - 2026-10-18

### Changed
- [#435](../../issues/435) [`7cc77fa`](../../commit/7cc77fa) Thanks [@ianwieds]! - A bot comment that credits or quotes the owner now names them as `@<login>`, the handle the sign-in reports, instead of a plain name, so the mention links to them and notifies them. The pass comment reads `QA passed by @<login>, <date>`.

### Fixed
- [#436](../../issues/436) [`7cc77fa`](../../commit/7cc77fa) Thanks [@ianwieds]! - The heal added the push trigger to an existing `checks.yml` but left its first line saying the gate runs on pull requests only; it now swaps a retired first line (any of its three spellings) for the template's current two lines and reports the swap.

## [0.76.1] - 2026-10-17

### Changed
- [#432](../../issues/432) [`ec69710`](../../commit/ec69710) Thanks [@ianwieds]! - A ship's review no longer files an inbox issue per finding scored under 80: the ship fixes the small ones and lists the rest on one `status:backlog` + `priority:low` issue, `review notes from the <version-or-commit> ship`.

### Removed
- [#431](../../issues/431) [`ec69710`](../../commit/ec69710) Thanks [@ianwieds]! - `identity/login.js --status` is gone; `identity/token.js --status`, which setup and doctor already read, is the one sign-in status.

### Fixed
- [#430](../../issues/430) [`ec69710`](../../commit/ec69710) Thanks [@ianwieds]! - `workkit update`, the daily `--auto` run included, now reports the bot sign-in, so a machine set up before the identity shipped is told to run `workkit setup --login` instead of failing its label and claim writes in silence.
- [#429](../../issues/429) [`ec69710`](../../commit/ec69710) Thanks [@ianwieds]! - The `gh` shim reads the repo from an issue or pull request URL anywhere in the call but a body or title (`-R` still wins), and a bare `gh issue` or a `--help` call runs as you, showing gh's own help instead of exiting 3.

## [0.76.0] - 2026-10-16

### Added
- [#394](../../issues/394) [`fbe4bcf`](../../commit/fbe4bcf) Thanks [@ianwieds]! - The agent's issue bookkeeping posts as `workkit-agent[bot]`: a `gh` shim hands the App's token over inside Claude sessions, a client caches it per repo for its hour, `agent:claimed` replaces the assignee as the claim, and setup and doctor report the bot identity.
- [#423](../../issues/423) [`fbe4bcf`](../../commit/fbe4bcf) Thanks [@ianwieds]! - The bot's token comes from a hosted service at `workkit.itwcreativeworks.com`, which holds the App's key: setup asks, opens the browser and signs you in once per machine (`workkit setup --login` signs in again), offers the App's install page for the repo you stand in, and bookkeeping never posts as you.
- [#425](../../issues/425) [`fbe4bcf`](../../commit/fbe4bcf) Thanks [@ianwieds]! - `workkit setup --login` now signs in without a terminal, so an agent can run it and relay the code to you; setup is documented as the agent's to run, handing you only the steps a human must finish.
- [#426](../../issues/426) [`fbe4bcf`](../../commit/fbe4bcf) Thanks [@ianwieds]! - `workkit setup --home` creates the home repo without a terminal, so an agent can apply that choice itself, and setup's install page opens pre-selected on the repo's owner.

### Changed
- [#427](../../issues/427) [`fbe4bcf`](../../commit/fbe4bcf) Thanks [@ianwieds]! - The claim label is `agent:claimed`, no longer `agent:working`. The heal creates the new label by itself; on a repo already using workkit, once every machine runs this version, move each open issue carrying `agent:working` over and delete the old label (the commands are on the issue).

## [0.75.0] - 2026-10-16

### Added
- [#419](../../issues/419) [`6958b42`](../../commit/6958b42) Thanks [@ianwieds]! - `scripts/red-proof.sh --live` swaps the named source paths in the live tree for the run and restores them on exit, for a suite that talks to a running server (an OMEGA backend route suite), where the copy's red was hollow.
- [#421](../../issues/421) [`6958b42`](../../commit/6958b42) Thanks [@ianwieds]! - `.workkit/settings.json` takes `proof.rootOnly`, the packages the root `npm test` alone proves; `safety/proof-guard` skips their package record at the park.

### Fixed
- [#420](../../issues/420) [`6958b42`](../../commit/6958b42) Thanks [@ianwieds]! - The red-proof copy starts from a HEAD checkout, never copies `node_modules` on any platform (each live one is linked in, workspace links and `.bin` pointing inside the copy), and the take builds a sibling folder and moves it whole.
- [#422](../../issues/422) [`6958b42`](../../commit/6958b42) Thanks [@ianwieds]! - `workflow:snapshot` keeps the snapshot through a block or a re-spec and through the re-claim of a recorded issue, so the red proof still means the tests fail without the change.

## [0.74.4] - 2026-10-11

### Changed

- [#418](../../issues/418) [`3740bc6`](../../commit/3740bc6) Thanks [@ianwieds]! - A summary item's bold lead whose open linked issue has no `status:` label carries `[unlabeled]`, a nudge to label it; `[closed]` and `[merged]` win when they apply.

## [0.74.3] - 2026-10-10

### Changed

- [#417](../../issues/417) [`c366f48`](../../commit/c366f48) Thanks [@ianwieds]! - A summary item's bold lead carries the issue's status in square brackets between the link and the five words (`[qa]`, `[closed]`, `[merged]`), read from the issue when the reply is written; the manager hook's one-sentence form and the triage and checkpoint trails carry it too.

## [0.74.2] - 2026-10-10

### Fixed

- [#416](../../issues/416) [`5c90ad2`](../../commit/5c90ad2) Thanks [@ianwieds]! - The home repo's heal, the cloud brief runner's file list, the version stamp and `workkit doctor` read the plugin checkout's committed tree (HEAD), so uncommitted templates, list lines or version bumps never reach the home repo, and the doctor names a listed file the commit lacks.

## [0.74.1] - 2026-10-10

### Fixed

- [#414](../../issues/414) [`e9012bd`](../../commit/e9012bd) Thanks [@ianwieds]! - The publish and the seed copy the plugin checkout's committed `tower/app` (HEAD), never the folder on disk, so an uncommitted edit on one machine no longer reaches the home repo and flips back on every other machine's publish.
- [#415](../../issues/415) [`e9012bd`](../../commit/e9012bd) Thanks [@ianwieds]! - The cloud brief's runner refresh and `workkit doctor` read the plugin checkout's committed files (HEAD), never the files on disk, so an uncommitted edit to a runner script no longer reaches the home repo and flips back on a clean machine's next setup.

## [0.74.0] - 2026-10-06

### Fixed

- [#412](../../issues/412) [`90be9f5`](../../commit/90be9f5) Thanks [@ianwieds]! - The published repo list on the home repo now holds one entry per machine under `machines`, and `repos` is their sorted union, so a second machine's publish no longer replaces the first machine's list.
- [#413](../../issues/413) [`90be9f5`](../../commit/90be9f5) Thanks [@ianwieds]! - On a second machine, setup catches the home clone up with origin before it refreshes the cloud brief runner and the issue templates, so those pushes land instead of warning that the commit is local.

## [0.73.1] - 2026-10-06

### Fixed

- [#411](../../issues/411) [`27b5ede`](../../commit/27b5ede) Thanks [@ianwieds]! - The heal appends the changelog job to a `checks.yml` with CRLF line endings too: the last key is read without its carriage return, and the appended lines take the file's own ending.

## [0.73.0] - 2026-10-06

### Fixed

- [#410](../../issues/410) [`7a06cca`](../../commit/7a06cca) Thanks [@ianwieds]! - The scheduled jobs find node in `/usr/local/bin` too and name a missing one. The morning notification looks in `~/Applications` before `/Applications`. Setup leaves npm's script-shell unset when the engine link is missing. The README names the permission allow rules that stop most of the skills' prompts.
- [#409](../../issues/409) [`7a06cca`](../../commit/7a06cca) Thanks [@ianwieds]! - A local session now always commits direct to the default branch; a pull request is for a cloud agent, an outside contributor or the owner's `pr`. The installed `checks.yml` also runs on a push to `main`, and the heal adds that trigger once to an existing pull-request-only one.

## [0.72.0] - 2026-10-05

### Changed

- [#407](../../issues/407) [`0e04d6f`](../../commit/0e04d6f) Thanks [@ianwieds]! - The kit never runs a test of its own; every run it starts is a package's `npm test`, whole or narrowed. At the qa flip `safety/proof-guard` runs nothing and reads each touched package's own green record. `tests/run.js` takes suite paths. CI skips release-only pushes and tags.

## [0.71.2] - 2026-10-05

### Fixed

- [#408](../../issues/408) [`6a684cf`](../../commit/6a684cf) Thanks [@ianwieds]! - The qa flip ran test-shaped files under a fixture folder, and one that fails on purpose blocked the park. `safety/proof-guard` now names a file under `fixtures`, `_fixtures` or `__fixtures__` as a fixture and never runs it.

## [0.71.1] - 2026-10-05

### Fixed

- [#405](../../issues/405) [`82df049`](../../commit/82df049) Thanks [@ianwieds]! - The qa flip ran every touched test file from the repo root, so a package whose test script preloads a setup file read red. `safety/proof-guard` now runs each package's files from its own folder under that script's `--require`, `-r` or `--import` preloads, and the notice names them.
- [#404](../../issues/404) [`82df049`](../../commit/82df049) Thanks [@ianwieds]! - The qa flip skipped a test file whose text never names `node:test`. `safety/proof-guard` now runs every touched `.js`, `.mjs` or `.cjs` test file and reads the result: a file that registered no test is named as not proved, and another runner's describe/it file goes red and blocks the flip.

## [0.71.0] - 2026-10-03

### Added

- [#402](../../issues/402) [`fd97682`](../../commit/fd97682) Thanks [@ianwieds]! - Board cards slide to their new column after a drag or a refresh, instead of vanishing and reappearing. New cards fade in and leaving ones fade out. Filter, search and view changes stay instant, and reduced motion turns the motion off.
- [#401](../../issues/401) [`fd97682`](../../commit/fd97682) Thanks [@ianwieds]! - Held work no longer blocks a commit. `workkit prove` runs the full suite on a throwaway copy of exactly what is staged and records it, so the commit gate accepts the commit while other changes stay in the folder. The gate's block names the command.

### Changed

- [#385](../../issues/385) [`fd97682`](../../commit/fd97682) Thanks [@ianwieds]! - The README and `docs/setup.md` now lead with the two `claude plugin` commands. The first session then names the setup command for your machine. A git clone is the path for working on workkit itself, listed below the plugin install.

### Fixed

- [#403](../../issues/403) [`fd97682`](../../commit/fd97682) Thanks [@ianwieds]! - The manager hooks read the whole transcript on every step in VS Code chats, gigabytes on a long one. The model lookup now reads only the transcript's last 200 lines.
- [#400](../../issues/400) [`fd97682`](../../commit/fd97682) Thanks [@ianwieds]! - Hooks fired in repos that never opted in to workkit. Every hook, the safety guards included, now stands down unless the repo it acts on has a `.workkit/settings.json` that is not `"enabled": false`. Only the setup reminder and the restart notice run everywhere.
- [#399](../../issues/399) [`fd97682`](../../commit/fd97682) Thanks [@ianwieds]! - `safety/suite-guard` blocked a package's own `npm test` as a root run. It now follows `cd` steps, subshells and npm's `--prefix`, `-w` and `--workspace` flags to the folder the run really uses, and lets it through when that package has its own test script.
- [#398](../../issues/398) [`fd97682`](../../commit/fd97682) Thanks [@ianwieds]! - Prompt hooks fired on subagent hand-backs and task notifications as if the owner typed them. `docs:checkpoint` and `workflow:feature` now stay silent on a prompt Claude Code delivered itself, and `manager:close-guard` starts no turn on one. The dotfiles hooks share the same check.
- [#397](../../issues/397) [`6590eef`](../../commit/6590eef) [`fd97682`](../../commit/fd97682) Thanks [@ianwieds]! - A qa flip naming another repo skipped its touched-test rerun. `safety/proof-guard` now finds that repo on the machine roster and reruns there, and blocks an unreadable `--repo` or a flip spanning two repos.
- [#396](../../issues/396) [`6590eef`](../../commit/6590eef) [`fd97682`](../../commit/fd97682) Thanks [@ianwieds]! - A red proof could pass on a crash from a missing gitignored build file. A new hook, `workflow:snapshot`, copies the repo at the claim to `status:building`, gitignored files included; `scripts/red-proof.sh` runs in that copy with the changes since laid on top, and a module failing to load exits 2.

## [0.70.1] - 2026-10-02

### Fixed

- [#395](../../issues/395) [`8ab05da`](../../commit/8ab05da) Thanks [@ianwieds]! - `setup` and `doctor` warned that npm's script-shell was set by someone else when it named the kit's own shell through a linked folder, such as the resolved path behind `~/.workkit`. That spelling now reads as current, compared as the commit gate compares, and the npmrc keeps it.

## [0.70.0] - 2026-10-02

### Changed

- [#393](../../issues/393) [`6d940ab`](../../commit/6d940ab) Thanks [@ianwieds]! - The qa flip reran every touched test file at each flip, even on an unchanged tree. `safety/proof-guard` now runs them once per tree: a green run records the tree's hash, and a later flip on the same tree passes on that record.

## [0.69.0] - 2026-10-01

### Added

- [#392](../../issues/392) [`13a7de9`](../../commit/13a7de9) Thanks [@ianwieds]! - The full suite ran twice or more per change. `safety/suite-guard` now bounces a root `npm test` while any open issue is at `status:building`: park every item first, then the ship runs the suite once on the final tree.

### Changed

- [#390](../../issues/390) [`13a7de9`](../../commit/13a7de9) Thanks [@ianwieds]! - Every name a user reads on the dashboard says Workkit, never Tower: the brand, the health page, the token notices, the roster notice and the default issue body. Folders, ids, classes and the `npm run tower` command keep their names.

### Fixed

- [#389](../../issues/389) [`13a7de9`](../../commit/13a7de9) Thanks [@ianwieds]! - The commit gate's version-stamp carve-out missed a nested `.claude-plugin/plugin.json`, so a consumer's lockstep release commit needed a full suite run. A version-only bump in a nested manifest now passes with no record, like a root one.
- [#391](../../issues/391) [`13a7de9`](../../commit/13a7de9) Thanks [@ianwieds]! - The central dashboard read the roster from a branch named `main`, so a home repo with another default branch drew an empty board. With no branch named, the read sends no `ref` and GitHub serves the default branch.

## [0.68.0] - 2026-10-01

### Added

- [#388](../../issues/388) [`edfa196`](../../commit/edfa196) Thanks [@ianwieds]! - The dashboard has a central copy at `https://itw-creative-works.github.io/workkit/`, rebuilt on every release by a pages workflow: paste a token once and it draws your own board. The README and the setup doc name the three ways to see a board.

### Fixed

- [#388](../../issues/388) [`edfa196`](../../commit/edfa196) Thanks [@ianwieds]! - The publish minted no brand assets on the npm-pinned framework: the bare `omega --service=assets` only printed help. It now runs `omega manage --service=assets`, a mint that leaves no logo fails loudly, and the build commands live once, in `workflow/publish/build.sh`.

## [0.67.1] - 2026-10-01

### Fixed

- [#385](../../issues/385) [`ca22109`](../../commit/ca22109) Thanks [@ianwieds]! - On Windows the plugin-cache doctor test compared Node's spelling of a path to the one Git Bash prints, so CI went red there. The test now compares in the shell's spelling; the doctor itself was right.

## [0.67.0] - 2026-10-01

### Added

- [#385](../../issues/385) [`29b165d`](../../commit/29b165d) Thanks [@ianwieds]! - The dashboard installs its two framework packages from npm, so a plugin install builds it with no omega checkout. Setup, doctor and the 9am job work from the plugin cache, and a published copy with no home file reads the viewer's own `<login>/workkit`.

### Changed

- [#386](../../issues/386) [`29b165d`](../../commit/29b165d) Thanks [@ianwieds]! - When a reply names issues from more than one repo, every issue link reads `repo#N` instead of a bare `#N`. The rule lives in the cold-reader line, and the manager profile hook carries it every prompt.
- [#387](../../issues/387) [`29b165d`](../../commit/29b165d) Thanks [@ianwieds]! - The dashboard's brandmark is the wireframe W: five nodes joined by struts, one brand fill, on a transparent square it fills edge to edge. The brand test pins the geometry.

### Fixed

- [#382](../../issues/382) [`29b165d`](../../commit/29b165d) Thanks [@ianwieds]! - The commit hooks skip a repo with no origin remote, so a test fixture or scratch repo commits in peace, including `git add -A && git commit` in one call. A `cd` or `-C` commit still blocks everywhere, and a commit made by a script file is never seen.
- [#384](../../issues/384) [`29b165d`](../../commit/29b165d) Thanks [@ianwieds]! - The red-proof copy fills `node_modules` entry by entry and recreates a workspace link inside the copy, so a workspaces repo proves its tests against the copy's own packages, nested `node_modules` included, never the live tree.

## [0.66.1] - 2026-10-01

### Fixed

- [#379](../../issues/379) [`7ab1c00`](../../commit/7ab1c00) Thanks [@ianwieds]! - On Windows a detached suite or CI watch lost all its output and failed: Git Bash cannot write to the append-only log handle Node opens there. The log is now opened for plain writing, and a test runs a shell command under the supervisor.

## [0.66.0] - 2026-10-01

### Changed

- [#379](../../issues/379) [`de76699`](../../commit/de76699) Thanks [@ianwieds]! - A root `npm test` runs its suite in its own session, so a shell killed mid-run leaves it running to its record. Its output also lands in `.workkit/suite.log`; Ctrl-C still stops it, a second run while one is in flight refuses, and the gate's bounce names the log.
- [#380](../../issues/380) [`de76699`](../../commit/de76699) Thanks [@ianwieds]! - A root `npm test` runs the commit gate's CHANGELOG format check before the suite starts, so an entry past the word cap fails in a second instead of after a long green run. The check and its message have one home, `workflow/lib/changelog.sh`, which the gate shares.
- [#381](../../issues/381) [`de76699`](../../commit/de76699) Thanks [@ianwieds]! - The ship's CI watch runs in its own session, so a cut-off shell leaves it watching to its answer. Its output lands in `.workkit/ci.log`, ending with `ci-watch: exit <code>`; a second watch while one runs refuses, and Ctrl-C still stops it.
- [#378](../../issues/378) [`de76699`](../../commit/de76699) Thanks [@ianwieds]! - The README is rewritten for a first-time reader: an animated hero, install, the first thing to type, and how it works. The setup walkthrough, the home repo and the layout move to the new `docs/setup.md`; the two diagrams move to the spec and the crew contract.

## [0.65.0] - 2026-10-01

### Added

- [#377](../../issues/377) [`37f0cac`](../../commit/37f0cac) Thanks [@ianwieds]! - The tower Board's drag to Specced holds the Contract rule: both move twins read the issue body first and refuse the drop, card back in place, unless its `## Spec` holds a `### Contract` or is the small-item line. The same rule `safety/spec-guard` holds on the shell route.

## [0.64.0] - 2026-09-30

### Added

- [#376](../../issues/376) [`3cf4c15`](../../commit/3cf4c15) Thanks [@ianwieds]! - Role brief templates under `briefs/`, one per crew job (`<job>-<role>.md`), so the manager fills the slots instead of writing each brief from scratch. The shared-tree rules (no stash, no checkout, touch only the named paths) move into the worker and verifier agent files.

### Changed

- [#374](../../issues/374) [`3cf4c15`](../../commit/3cf4c15) Thanks [@ianwieds]! - Batches build in parallel groups on the shared tree, replacing the worktree parallel skill and the one-at-a-time batch: one verifier per group, one review panel per batch. The `workkit:parallel` skill is removed, and a new `workflow:feature` hook loads the feature skill on any prompt about issue work.
- [#375](../../issues/375) [`3cf4c15`](../../commit/3cf4c15) Thanks [@ianwieds]! - Every build with a test surface is a feature-developer and test-developer pair per group, the verifier proving red by execution (`scripts/red-proof.sh`). A written Spec carries a Contract, held by `safety/spec-guard`; `safety/proof-guard` reads the issue from any argument, URLs included; the ship panel runs light under a covering full-panel marker.

## [0.63.1] - 2026-09-30

### Fixed

- [#373](../../issues/373) [`7a899f5`](../../commit/7a899f5) Thanks [@ianwieds]! - The commit gate reads a version-only bump in a nested `package.json` as a version stamp, not code, including exact pins equal to its version that move in lockstep with it, so a workspaces release commit needs no review marker or suite record; any other pin or key change still gates.

## [0.63.0] - 2026-09-29

### Added

- [#360](../../issues/360) [`5de2633`](../../commit/5de2633) Thanks [@ianwieds]! - Personal add-ons stack onto workkit agents: a new `manager:addon` hook adds the text of `~/.workkit/agents/<name>.md` to every `workkit:<name>` spawn, so a personal layer adds to the shipped agent instead of replacing it; the review skill's compliance lens is now always `workkit:reviewer`.

- [#370](../../issues/370) [`0027bd4`](../../commit/0027bd4) Thanks [@ianwieds]! - The commit gate bounces a commit whose message names an open issue of this repo that is not at `status:complete`, naming each issue and its stage, so parked work stays uncommitted until the owner's pass; closed issues, other repos' `owner/repo#N` and messages naming no issue pass.

### Changed

- [#361](../../issues/361) [`5de2633`](../../commit/5de2633) Thanks [@ianwieds]! - The crew runs at higher effort by default: scout at `medium`, worker and verifier at `xhigh`, the advisor still following the session; the ladder and `docs/agents.md` now say effort lives in each agent file's `effort:` line.

- [#358](../../issues/358) [`5de2633`](../../commit/5de2633) Thanks [@ianwieds]! - The checks workflow runs the suite on a Windows runner beside Linux on every push, so a Windows break shows up in CI; one `test` check reports both, the name branch protection requires. The eight tests a Windows machine failed are fixed and pass on macOS, pending the Windows job.

- [#359](../../issues/359) [`5de2633`](../../commit/5de2633) Thanks [@ianwieds]! - A repo no longer carries a `CLAUDE.md`, since Claude Code reads `AGENTS.md` itself: at session start `docs:state-check` says to delete a pointer-only one, rename a lone content one, or merge one by hand beside an `AGENTS.md`; `docs:board-guard` stops bouncing `CLAUDE.md` writes.

- [#364](../../issues/364) [`5de2633`](../../commit/5de2633) Thanks [@ianwieds]! - The hooks call the suite record's engine names (`wk_tree_hash` and the rest) directly, with no `hook_` second names; setup and the commit gate read npm's `script-shell` through one helper that drops Windows' carriage return; `--auto` loses two script-shell lines it never printed.

### Fixed

- [#372](../../issues/372) [`7ecbcfc`](../../commit/7ecbcfc) Thanks [@ianwieds]! - The tower's Board page header draws the same icon as its sidebar row (`fa-bars-progress`); it drew the columns glyph the rail's collapse button already wears. A test holds every page header to its sidebar row's icon.

- [#371](../../issues/371) [`6d944cf`](../../commit/6d944cf) Thanks [@ianwieds]! - proof-guard bounces a gated flip or close behind a `cd`, `pushd` or `popd`, telling the caller to change directory in its own Bash call first; the hook judged the session's directory instead, so a qa flip into another checkout read as another repo and skipped its test run.

- [#371](../../issues/371) [`6d944cf`](../../commit/6d944cf) Thanks [@ianwieds]! - The commit gate, tree-guard and release-taken read a command behind `time`, `builtin`, `!`, a leading backslash or a shell keyword (`if`, `while` and the rest), through one shared prefix list.

- [#365](../../issues/365) [`5de2633`](../../commit/5de2633) Thanks [@ianwieds]! - A flip to `status:qa` whose `--repo`/`-R` names this tree's own repo, in any letter case, now runs the touched test files; only a flag naming a different repo skips the run with its notice.
- [#362](../../issues/362) [`5de2633`](../../commit/5de2633) Thanks [@ianwieds]! - A green root `npm test` whose tree cannot be hashed before or after the run now exits 1 with its own `script-shell:` line, instead of reading as a tree the run changed and exiting 0 with no record.

- [#363](../../issues/363) [`5de2633`](../../commit/5de2633) Thanks [@ianwieds]! - On Windows the commit gate reads a deleted `script-shell.exe` as unwired, so its bounce names `workkit setup`; the executable's path has one home in the engine's `lib/platform.sh`, read by setup and the gate.

- [#368](../../issues/368) [`0027bd4`](../../commit/0027bd4) Thanks [@ianwieds]! - The commit gate names a tool that fails inside a heal-output check (the check, the command, its stderr) instead of bouncing the commit as unreviewed code; proof-guard says a `--repo` value it cannot read went unread on a qa flip, never that it names another repo.

- [#369](../../issues/369) [`0027bd4`](../../commit/0027bd4) Thanks [@ianwieds]! - The machine folder (`~/.workkit`, moved by `WORKFLOW_HOME`) has one spelling per language, `wk_user_dir` in the engine's `lib/platform.sh` and its Node twin `workflow/user-dir.js`; the session hook's brief marker and the manager's user settings now honor `WORKFLOW_HOME` too.

## [0.62.0] - 2026-09-28

### Added

- [#357](../../issues/357) [`c420bcf`](../../commit/c420bcf) Thanks [@ianwieds]! - npm's `script-shell` is wired on Windows too: `workkit setup` builds the kit's script shell from `workflow/script-shell.cs` with the compiler every Windows ships and points npm at it, so a root `npm test` there records the tree it proved and a code commit passes the gate.

### Changed

- [#354](../../issues/354) [`c420bcf`](../../commit/c420bcf) Thanks [@ianwieds]! - The commit gate no longer runs tests: a root `npm test`, run by anyone, records the tree it proved (npm's `script-shell` points at the kit's wrapper; `workkit setup` sets it), and the gate checks that record; the nested per-package pass, the gate's test deadline and 0.61.0's `safety/suite-marker` hook are gone.

### Fixed

- [#356](../../issues/356) [`c420bcf`](../../commit/c420bcf) Thanks [@ianwieds]! - npm's script shell is parsed whole before the suite runs, so an in-place edit to the kit during a long run no longer executes a fragment and loses the record; a green run whose record cannot be written now exits 1 and says so.

## [0.61.2] - 2026-09-27

### Changed

- [#355](../../issues/355) [`71229bc`](../../commit/71229bc) Thanks [@ianwieds]! - The spec's cold-reader rule now carries the batch check shape: a QA or Todos item restates one issue per bullet (what it does, how to check it), the QA section covers only that turn's parks, and a check ask never defers to the issue's comments.

## [0.61.1] - 2026-09-27

### Fixed

- [#353](../../issues/353) [`45ad99f`](../../commit/45ad99f) Thanks [@ianwieds]! - The published dashboard boots again: every page stopped at load with `dom is not a function` and the service worker failed to start, because the app still called the framework's old API; it now follows omega's one-instance form.

## [0.61.0] - 2026-09-27

### Added

- [#337](../../issues/337) [`92b4184`](../../commit/92b4184) Thanks [@ianwieds]! - A nested package with its own `test` script runs it at the commit gate, after the root's and under the same deadline, whenever the commit changes a file inside its folder; an untouched package never runs, and `safety/suite-guard` now reads the nearest package's script.
- [#338](../../issues/338) [`474113f`](../../commit/474113f) Thanks [@ianwieds]! - A new hook, `safety/test-reminder`, asks once per file per session, never blocking, whether a written code file that no test names needs a test; a "no" is recorded in the `Proof:` line.

### Changed

- [#346](../../issues/346) [`d59d946`](../../commit/d59d946) Thanks [@ianwieds]! - A review finding made while a batch is in the tree is fixed in that batch when it sits in a file the diff touches, is a parity mismatch with its sibling, or twins the defect being fixed; any other finding is filed per the fix-or-file rule in `docs/project-state.md`.
- [#347](../../issues/347) [`d59d946`](../../commit/d59d946) Thanks [@ianwieds]! - The feature flow caps the rounds after the review at one verification pass and one worker round, sweeps a named defect class with one scout before that round, and briefs each agent for the test files touched by the edit it made or checks, never the batch's whole touched set.
- [#349](../../issues/349) [`fe74710`](../../commit/fe74710) Thanks [@ianwieds]! - Related specced issues (one surface, one concern, or one landing before another) are built one after another and ride one commit, closed by one ship; `workkit:status` writes the batches into the session queue as the plan, and the feature flow asks for the commit word once per batch.
- [#332](../../issues/332) [`3286e53`](../../commit/3286e53) Thanks [@ianwieds]! - A file with one consumer now nests in a folder named for that consumer and a shared concern gets its own folder (`workflow/lib/`, `workflow/ship/`, `workflow/changelog/`, `jobs/morning/brief/`, the dashboard's `page/` and `github/`, the hooks' `resources/`); the ship skill, the reusable changelog workflow and the cloud runner list follow the moved paths.
- [#331](../../issues/331) [`8afe97e`](../../commit/8afe97e) Thanks [@ianwieds]! - Every code comment is now a reminder or a direction of one to four lines: history (issue numbers, dates, what a file once did) is gone from the kit's shell and JS, and the mechanism essays live in the READMEs and `docs/` pages that own them.
- [#333](../../issues/333) [`8afe97e`](../../commit/8afe97e) Thanks [@ianwieds]! - The publish flow is one file again: the three sourced pieces under `workflow/publish/` fold back into `workflow/publish.sh` in their old order, and the folder keeps only `site-repos.js`.
- [#334](../../issues/334) [`8afe97e`](../../commit/8afe97e) Thanks [@ianwieds]! - The morning job is one file again: the five step scripts under `jobs/morning/` fold back into `jobs/morning.sh`, and the folder keeps only `brief-publish.sh` and `brief/`.
- [#335](../../issues/335) [`8afe97e`](../../commit/8afe97e) Thanks [@ianwieds]! - The commit gate is one file again: its `checks/` pieces fold back into `hooks/safety/commit-gate/run.sh` as the top-level blocks they were, and the folder is gone.
- [#348](../../issues/348) [`fe74710`](../../commit/fe74710) Thanks [@ianwieds]! - A full `npm test` that ends green records the tree it proved: the new `safety/suite-marker` hook writes the record, the commit gate skips its own run on that unchanged tree, and `safety/suite-guard` bounces only a repeat run. `WORKKIT_SUITE=1` is gone.
- [#350](../../issues/350) [`45ad99f`](../../commit/45ad99f) Thanks [@ianwieds]! - The commit gate reads a test script through one helper, `hook_has_test_script` in `hooks/lib/paths.sh`, and proves a `.workkit/settings.json` stamp with the same check as the release version files; its no-code suite notice no longer cites an issue.

### Fixed

- [#330](../../issues/330) [`f3afacf`](../../commit/f3afacf) Thanks [@ianwieds]! - The daily heal's hook check now parses the pieces the hooks source (`hooks/_lib.sh`, every `*.sh` under `hooks/lib/` and under a wired hook's `checks/` folder), so a syntax error there is named and marks the run unfinished instead of taking every hook that sources it offline unnoticed.
- [#339](../../issues/339) [`474113f`](../../commit/474113f) Thanks [@ianwieds]! - The flip to `status:qa` names a touched test file `node --test` cannot prove (one that neither imports `node:test` nor runs itself, such as a describe or it file) as not run, never as green and never as a block.
- [#340](../../issues/340) [`474113f`](../../commit/474113f) Thanks [@ianwieds]! - A shell redirect after `git commit` (`2>&1`, `> out.txt`) no longer reads as a pathspec at the commit gate, so a version-only release commit piped through `tail` passes as bookkeeping instead of gating as code, and a heredoc-fed `-F -` commit is judged on its index like any other.
- [#341](../../issues/341) [`474113f`](../../commit/474113f) Thanks [@ianwieds]! - The commit gate's new-file check reads staged names unquoted, so a new source file with a non-ASCII name (`café.js`) is caught and named as written.
- [#343](../../issues/343) [`f3afacf`](../../commit/f3afacf) Thanks [@ianwieds]! - `safety/release-taken` and `safety/proof-guard` no longer split a clause at a redirect's `&`, so `npm publish 2>&1 --workspace=<x>` checks that member alone and `gh issue edit <N> 2>&1 --add-label status:complete` is now held by the proof gate.
- [#345](../../issues/345) [`d59d946`](../../commit/d59d946) Thanks [@ianwieds]! - The commit, proof and release hooks skip a redirect word before any word they read (`git`, `npm`, a shell's `-c` string, the subcommand, the issue number, a `--repo`, label or workspace value), so `gh issue edit 2>&1 <N> --add-label status:complete` and `npm 2>&1 publish` are both gated.
- [#352](../../issues/352) [`45ad99f`](../../commit/45ad99f) Thanks [@ianwieds]! - A port lookup no longer stalls on a sleeping network share: `wk_port_pids` runs `lsof -b`, skipping the blocking stat of every mount. The proof-guard long-table timing case now bounds each time against a baseline measured in the same run, so load inflates both sides alike.

## [0.60.0] - 2026-09-26

### Added

- [#336](../../issues/336) [`ed652f1`](../../commit/ed652f1) Thanks [@ianwieds]! - The flip to `status:qa` runs the test files the working diff touched with `node --test`, and a red one blocks the park; no touched test file passes with a line saying nothing ran, and a body that mentions `-R` no longer reads as the flag on any gated command.

## [0.59.3] - 2026-09-26

### Changed

- [#297](../../issues/297) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The tower app suite (5004 lines in one file) is the folder `tests/tower/app/`, one suite per concern under the 500-line bar, its shared prologue in `helpers.js`.
- [#298](../../issues/298) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The standards heal suite (3018 lines in one file) is the folder `tests/scripts/workflow-standards/`, one suite per concern under the 500-line bar, its shared prologue in `helpers.js`.
- [#299](../../issues/299) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The workkit command suite (1965 lines in one file) is the folder `tests/scripts/workkit-cli/`, one suite per subcommand under the 500-line bar, its shared prologue in `helpers.js`.
- [#300](../../issues/300) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The home lifecycle suite (1595 lines in one file) is the folder `tests/scripts/home/`, one suite per stage under the 500-line bar, its shared prologue in `helpers.js`.
- [#301](../../issues/301) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The commit gate suite (1561 lines in one file) is the folder `tests/hooks/commit-gate/`, one suite per check under the 500-line bar, its shared prologue in `helpers.js`.
- [#302](../../issues/302) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The tower API server suite (1448 lines in one file) is the folder `tests/tower/server/`, one suite per concern under the 500-line bar, its shared prologue in `helpers.js`.
- [#303](../../issues/303) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The standards heal (1439 lines in one script) keeps its prologue and main flow in `workflow/standards.sh` and sources its heals from `workflow/standards/`, one file per concern under the 500-line bar; the ship's setup clause names such a folder once.
- [#304](../../issues/304) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The workkit command (1389 lines in one script) keeps its prologue, map and dispatch in `workflow/workkit.sh` and sources its commands from `workflow/workkit/`, one file per concern under the 500-line bar.
- [#305](../../issues/305) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The published site's data layer (1385 lines in one module) keeps its one door in `libs/tower/github.js` and its eight sections in `libs/tower/github/`, one module per concern under the 500-line bar; every name it exported before, it exports after.
- [#306](../../issues/306) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The home repo's lifecycle (1156 lines in one library) keeps its constants and the cloud runner list in `workflow/home.sh` and sources its stages from `workflow/home/`, one file per stage under the 500-line bar; the runner list carries the pieces so the cloud copy sources them too.
- [#307](../../issues/307) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The local morning suite (986 lines in one file) is the folder `tests/jobs/morning-local/`, one suite per step under the 500-line bar, its shared prologue in `helpers.js`.
- [#308](../../issues/308) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The publish suite (925 lines in one file) is the folder `tests/scripts/publish/`, one suite per concern under the 500-line bar, its shared prologue in `helpers.js`.
- [#309](../../issues/309) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The tower sweep suite (846 lines in one file) is the folder `tests/tower/board/`, one suite per concern under the 500-line bar, its shared prologue in `helpers.js`.
- [#310](../../issues/310) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The tower start suite (834 lines in one file, one group) is the folder `tests/tower/start/`, three suites by topic under the 500-line bar, its shared prologue in `helpers.js`.
- [#311](../../issues/311) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The JSON API (818 lines in one file) keeps its router and wiring in `tower/api/server.js` and its plumbing, validators, feeds and writes in `tower/api/server/`, one module per concern under the 500-line bar; the endpoint's rules and messages are unchanged, and the app's pins read the whole set.
- [#312](../../issues/312) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The morning (776 lines in one script) keeps its prologue and flow in `jobs/morning.sh` and sources its five steps from `jobs/morning/`, one file per step under the 500-line bar; the cloud runner list carries the pieces and the home suite proves it names every one.
- [#313](../../issues/313) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The tower's dialogs (718 lines in one module) keep their one door in `libs/tower/modal.js` and their three dialogs in `libs/tower/modal/`, one module each under the 500-line bar; every name the door exported before, it exports after.
- [#314](../../issues/314) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The telemetry suite (717 lines in one file) is the folder `tests/tower/telemetry/`, one suite per concern under the 500-line bar, its shared prologue in `helpers.js`.
- [#315](../../issues/315) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The publish-and-sync suite (704 lines in one file) is the folder `tests/scripts/publish-sync/`, one suite per concern under the 500-line bar, its shared prologue in `helpers.js`.
- [#316](../../issues/316) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The cloud morning suite (681 lines in one file) is the folder `tests/jobs/morning-cloud/`, one suite per concern under the 500-line bar, its shared prologue in `helpers.js`.
- [#317](../../issues/317) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The crew's spend reader (666 lines in one module) keeps its payload assembly in `tower/api/lib/telemetry.js` and its pricing, bounded read and subagent attribution in `tower/api/lib/telemetry/`, one module per concern under the 500-line bar; the API's answer is unchanged.
- [#318](../../issues/318) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The hooks' shared library (638 lines in one file) keeps its seam and engine sources in `hooks/_lib.sh` and sources its helper groups from `hooks/lib/`, one file per group under the 500-line bar; every hook sources `_lib.sh` as before.
- [#319](../../issues/319) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The tower's shared vocabulary (622 lines in one module) keeps its one door in `libs/tower/format.js` and its five sections in `libs/tower/format/`, one module each under the 500-line bar; every name the door exported before, it exports after.
- [#320](../../issues/320) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The capture guard suite (604 lines in one file) is the folder `tests/hooks/capture-guard/`, one suite per concern under the 500-line bar, its shared prologue in `helpers.js`.
- [#321](../../issues/321) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The CHANGELOG backfill suite (601 lines in one file) is the folder `tests/scripts/changelog-links/`, one suite per concern under the 500-line bar, its shared prologue in `helpers.js`.
- [#322](../../issues/322) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The page runtime (570 lines in one module) keeps `startPage` and the repo selection in `libs/tower/page.js` and its sidebar selector with the search box in `libs/tower/page/selector.js`, both under the 500-line bar; the runtime's exports are unchanged.
- [#323](../../issues/323) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The publish (566 lines in one flow) keeps its prologue and the order of its steps in `workflow/publish.sh` and sources the steps as functions from `workflow/publish/`, three files under the 500-line bar; every line it prints and every exit code are unchanged.
- [#324](../../issues/324) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The brief payload suite (564 lines in one file) is the folder `tests/jobs/brief-payload/`, one suite per concern under the 500-line bar, its shared prologue in `helpers.js`.
- [#325](../../issues/325) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The standards hook suite (561 lines in one file) is the folder `tests/hooks/workflow-standards/`, one suite per concern under the 500-line bar, its shared prologue in `helpers.js`.
- [#326](../../issues/326) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The release-taken suite (548 lines in one file) is the folder `tests/hooks/release-taken/`, one suite per concern under the 500-line bar, its shared prologue in `helpers.js`.
- [#327](../../issues/327) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The engine's shared library (538 lines in one file) keeps its addresses and every top-level line in `workflow/lib.sh` and sources its voice, its flows and its state helpers from `workflow/lib/`, three files under the 500-line bar; the runner list carries the pieces.
- [#329](../../issues/329) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The commit gate (527 lines in one hook) keeps its parse and classification in `hooks/safety/commit-gate/run.sh` and sources its six checks as functions from `hooks/safety/commit-gate/checks/`, two files under the 500-line bar; every bounce, stand-down and exit code is unchanged.

### Fixed

- [#294](../../issues/294) [`557cdda`](../../commit/557cdda) Thanks [@ianwieds]! - The home copy's exclude list carries the `.env.*` environment overlays the app's `.gitignore` names, so neither the seed nor the sync copies a secret overlay into the published clone.

## [0.59.2] - 2026-09-25

### Changed

- [#293](../../issues/293) [`60c267c`](../../commit/60c267c) Thanks [@ianwieds]! - The ship reads only `status:complete`: a bare "ship" with nothing there ships nothing and says so, and a ship sentence that names qa items ("ship all items in qa", "ship 210 211") is their pass, quoted on each issue, so the per-item qa question is gone.

## [0.59.1] - 2026-09-25

### Changed

- [#291](../../issues/291) [`59d5d9e`](../../commit/59d5d9e) Thanks [@ianwieds]! - The Board's two groups of lanes lose their card faces: one vertical hairline in the gutter now sets the pocket (blocked and backlog) apart from the pipeline, and the strip no longer carries the padding the faces needed.

### Fixed

- [#292](../../issues/292) [`59d5d9e`](../../commit/59d5d9e) Thanks [@ianwieds]! - The dashboard reads its environment off the build snapshot omega bakes into every page (`OMEGA_BUILD_JSON`), so a dev page under `npm run tower` is live again instead of showing the not-connected card; the global it read before is one the framework stopped writing.

## [0.59.0] - 2026-09-25

### Changed
- [#285](../../issues/285) [`6dde440`](../../commit/6dde440) Thanks [@ianwieds]! - Every skill file is rewritten as bullets under one bar, a body of at most 120 non-blank lines with no line over 400 bytes, pinned by a test.

### Added
- [#289](../../issues/289) [`6dde440`](../../commit/6dde440) Thanks [@ianwieds]! - The Board's column headers wear the status glyph its chips wear, drawn from the one glyph table.
- [#290](../../issues/290) [`6dde440`](../../commit/6dde440) Thanks [@ianwieds]! - Three engine scripts take the ship's mechanical steps: `release.js` makes the release commit's edits, `ship-items.sh` reads the qa and complete items with their proof, and `ci-watch.sh` waits on a sha's CI run and answers by exit code.

### Fixed
- [#286](../../issues/286) [`6dde440`](../../commit/6dde440) Thanks [@ianwieds]! - A ship with a clean tree and `skip` still publishes the tree's version where npm lacks it, and the publish is one command, `publish-plan.js --run`, which asks npm per package and stops at the first failure.
- [#287](../../issues/287) [`6dde440`](../../commit/6dde440) Thanks [@ianwieds]! - Every test suite runs by file: one `selfRun` line ends each, suite discovery lives in `tests/lib/suites.js`, and the runner's own suite fails naming a suite without the line.
- [#288](../../issues/288) [`6dde440`](../../commit/6dde440) Thanks [@ianwieds]! - The tower's nav, topbar and page header icons carry their full Font Awesome classes again, the theme's contract, so they draw instead of rendering blank.

## [0.58.0] - 2026-09-24

### Added
- [#284](../../issues/284) [`d57a97e`](../../commit/d57a97e) Thanks [@ianwieds]! - A ship now publishes with no question, walking a monorepo's workspaces in dependency order.

## [0.57.2] - 2026-09-24

### Changed
- [#282](../../issues/282) [`5bc520d`](../../commit/5bc520d) Thanks [@ianwieds]! - The tower brand config's header no longer claims a tiny file with no service sections. Those sections are the manage walk's copies of the schema defaults, written back on the next dev boot when missing, and the file is converged so the boot leaves the tree clean.
- [#283](../../issues/283) [`5bc520d`](../../commit/5bc520d) Thanks [@ianwieds]! - The tower's web target now carries omega's scaffold output: the Node pin, the ignore and attributes files, the service worker entry, the example page and the synced package.json, plus the build workflow composed into the brand root. Every dev or build wrote them, so the tree stays clean now.

## [0.57.1] - 2026-09-24

### Fixed
- [#281](../../issues/281) [`5d994eb`](../../commit/5d994eb) Thanks [@ianwieds]! - The tower brand config validates against the installed omega again: `targets.web` declares its type and the retired `repo` block is gone (its presence is the switch, and the tower's source is workkit's own repo). The dashboard publish had stopped at the build.

## [0.57.0] - 2026-09-24

### Added
- [#251](../../issues/251) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - A new `safety/release-taken` hook bounces the release commit and the `npm publish` whose version a provider already has: npm for every package with publish intent, workspace members included, and the repo's GitHub release tag. Providers are sibling scripts under the hook, one contract each.

### Changed
- [#267](../../issues/267) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - The ship skill's Step 5 says publishing is an allowed action once the safety checks pass and the owner said yes, and names the auto-mode allow rule a repo carries in `.claude/settings.json` under `permissions.allow`: `Bash(npm publish --workspace=*)` for a workspaces monorepo, `Bash(npm publish *)` otherwise.
- [#276](../../issues/276) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - The interview asks coupled questions as one: before a round is printed, two questions where one answer settles or reshapes the other merge, the coupled part becoming an option, a sub-bullet or a line inside the question. The test: would the owner's answer to this question answer that one too?
- [#280](../../issues/280) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - CI lints the CHANGELOG through the kit's reusable workflow, `.github/workflows/changelog.yml`, one `uses:` line in each repo's `checks.yml`, so no repo carries a linter copy. The heal removes the vendored `.github/changelog-lint.cjs` and rewrites a job still running it; the commit gate counts both as bookkeeping.
- [#277](../../issues/277) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - The roster is per machine: the spec no longer says to track `~/.workkit/.repos.json` in dotfiles. Its keys are repo roots in git's spelling, which differ between homes, so a shared copy lost one machine's entries to the other's prune. A fresh machine is asked once per repo.
- [#263](../../issues/263) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - The participation predicates have one home, `workflow/participation.sh` beside the platform seam: is this a git repo root (a worktree counts), and is the committed settings file a deliberate no. Every engine, job and hook site calls them instead of its own spelling.
- [#265](../../issues/265) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - A test never reaches the real gh from any platform: the seam's one env builder hands a child a scratch home as `HOME`, `USERPROFILE` and `GH_CONFIG_DIR`, and every PATH stub comes from one writer. A Node child on Windows cannot start a shell stub; such cases skip by name.
- [#256](../../issues/256) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - Every jq read in the engine, the jobs and the hooks goes through the one CRLF-safe wrapper (`wk_jq`, or `hook_jq` pointing at it), 118 sites in 33 files, so a piped or multi-line read on Windows carries no carriage return. The cloud runner is seeded `platform.sh` beside `lib.sh`.
- [#249](../../issues/249) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - Rule files state rules, never their history: every tracked markdown file drops its dated rulings, quoted owner words and issue tags, and the sentence around each is reworded to read as one plain rule. Twin of the dotfiles pass.
- [#248](../../issues/248) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - The CHANGELOG entry separator is a spaced hyphen (`- [#4](../../issues/4) - text`), never an em dash: the linter demands it in both forms, the docs and skills show it, and the heal converts a repo's changelog once on its next session.
- [#245](../../issues/245) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - The kit runs on macOS, Windows (Git Bash) and Linux: one platform seam and one digest helper in `hooks/_lib.sh`, every marker and cache key named through them, the review and triage markers written by a script, and the engine's address made a real symlink on Windows.
- [#247](../../issues/247) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - The Node test suites run on Windows under Git Bash: one seam, `tests/lib/platform.js`, copied name for name from the dotfiles harness, spawns the shell and spells PATH per platform for every hook and script suite, and a case a platform cannot answer skips by name.
- [#255](../../issues/255) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - The jobs suites and the tower start suite run on Windows under Git Bash through the same seam as every other suite, and a case a platform cannot answer skips by name; six tower cases that passed vacuously there now skip instead.
- [#246](../../issues/246) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - The cold-reader line opens with a bold lead: the item's number, the issue link, then five words, so the owner can reply by number and see what each number is about. The manager line and the checkpoint and triage Filed trails print the same shape.

### Fixed
- [#260](../../issues/260) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - A remote spelled as a native Windows path yields its slug: git stores a remote as given, so the backslash form is what it hands the engine there. The shell reader and the tower's Node reader take one character class for both separators.
- [#259](../../issues/259) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - Sessions opening at once in several repos all end registered: the heal's machine-level engine link is made idempotently and judged by its result, so a losing `ln` no longer ends a heal before it reaches the roster. The roster lock itself was proven to hold.
- [#258](../../issues/258) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - The standards suite runs on Windows: its gh stub named a fixture after a label, and the colon in `agent:working` opens an NTFS data stream that bash cannot see, so six sweep cases failed there. The fixtures are numbered now; the engine needed no change.
- [#266](../../issues/266) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - `workkit tower` takes a busy port back on Windows too: the pids on a port and the way one is ended are the platform seam's (`lsof` and `kill` where they ship, `netstat -ano` and `env kill -f -W` on Windows), so the polite-then-forced takeover is one takeover everywhere.
- [#262](../../issues/262) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - A `.workkit/settings.json` outside a git repo is nobody's opt-in: the session hook says nothing there and the manager config takes only the machine layer, so a session opened in a temp dir under the Windows profile no longer reads the machine's own file as a repo's.
- [#264](../../issues/264) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - A jq read with a fallback takes the fallback only when jq answered nothing: `wk_jq_default` in the platform seam, `hook_jq_default` pointing at it, thirteen sites. A settings or ladder file with a severed tail no longer reads as a doubled answer that matches no branch.
- [#270](../../issues/270) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - The test helper that records a stub's argv spells its log path for the shell itself, so a suite hands it the native path and its stubs record under Git Bash too.
- [#272](../../issues/272) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - The origin slug has one home per language, `workflow/slug.sh` and `workflow/slug.js`, twins beside each other: the release-taken hook, the canonical-checkout gate, the tower reader and the CHANGELOG link filler all read it there instead of parsing the URL themselves.
- [#274](../../issues/274) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - The standards suite keys its decline fixture the way the roster does, in git's spelling, so the case reads the entry the engine kept on Windows instead of missing it under a native key.
- [#275](../../issues/275) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - The copied-engine-link case compares the address the shell printed, so the warning that names it passes on Windows as it does elsewhere.
- [#278](../../issues/278) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - Every roster fixture in the tests keys its entry in git's spelling through the platform seam, and the tower suites expect that spelling back, so their cases pass on Windows instead of comparing a native path against the roster's key.
- [#271](../../issues/271) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - The home suite's poll cases reveal the categories on the gh stub's read count instead of a one-second timer, so the Enter-ahead-of-the-interval case answers the same on Windows as on macOS.
- [#273](../../issues/273) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - The standards suite's concurrent-heals case hands its shell the POSIX spelling of the engine files and reads the slug writer's exit code, so a writer that dies at load is loud instead of a null on Windows.
- [#269](../../issues/269) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - The tower lists a Windows session: the sessions read takes the keep-awake marker Windows writes (`win.<session>`, alive by its heartbeat, naming its own transcript) beside the macOS one, and the marker directory resolves through the machine's own temp folder instead of a literal `/tmp`.
- [#268](../../issues/268) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - The tower derives a transcript path the way Claude Code names its project folders, every character outside letters and digits to a hyphen, so a cwd with an underscore, a space, or a Windows drive finds its transcript.
- [#257](../../issues/257) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - `workflow/standards.sh` sources `lib.sh` outright and edits a settings file through its `wk_json_edit`; the twin `edit_settings_json` and the logger fallback it kept for a checkout without `lib.sh` are gone, since no deployment ever ran the heal alone.
- [#261](../../issues/261) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - The tower places a session in its repo on Windows: the sessions read publishes the cwd in git's spelling, the roster key's, and the telemetry row reads the transcript path the sessions read named instead of deriving a second one.
- [#254](../../issues/254) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - `wk note` outside a project files the issue on the home repo on Windows too: a `.workkit/settings.json` is a repo's opt-in only at a git repo root, so the walk no longer takes the user profile for a participating repo. A severed title is repaired once, never doubled.
- [#253](../../issues/253) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - The tower's board keeps its own clone on Windows: a roster key is git's spelling of a repo root at every layer, folded once by `gitPath` in the tower reader and by `wk_git_path` in the engine, so a `C:\...` path and a `C:/...` key are one repo, not two.
- [#252](../../issues/252) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - The heal on Windows reads and writes through one CRLF-safe jq, `wk_jq` in `workflow/platform.sh`, the hooks pointing at it: no phantom "missing label" warning on every run, no carriage return in a label create or in a written settings file.
- [#250](../../issues/250) [`e9e9cf4`](../../commit/e9e9cf4) Thanks [@ianwieds]! - The brief's summaries board is read once: the daily and the Monday weekly summary are both picked off one Discussions read, so a Monday costs no second round trip and the two `/api/brief` round-trip count tests hold every day of the week instead of failing on Mondays.

## [0.56.0] - 2026-09-11

### Changed

- [#244](../../issues/244) [`d9fb579`](../../commit/d9fb579) Thanks [@ianwieds]! - `workkit setup` now checks four Discussion categories (Daily, Weekly, Monthly, Brief) and, at a terminal, opens the page that makes the missing ones on Enter and polls every five seconds until they exist (Enter checks now, s skips); the brief's category name has one home.

## [0.55.1] - 2026-09-11

### Changed
- [#241](../../issues/241) [`089e25b`](../../commit/089e25b) Thanks [@ianwieds]! - The Settings page's one create-token button now sits on the "What the token needs" card, under the permissions it names; the token card keeps Save and Clear only.

## [0.55.0] - 2026-09-11

### Added
- [#243](../../issues/243) [`0bfaaa7`](../../commit/0bfaaa7) Thanks [@ianwieds]! - The commit gate now owns the full test suite: the new `safety:suite-guard` hook bounces a bare `npm test` and the repo's test script run directly, from every class alike, so the suite is paid for once at the commit. A narrowed run passes, and `WORKKIT_SUITE=1` is the deliberate full run.

### Changed
- [#241](../../issues/241) [`0bfaaa7`](../../commit/0bfaaa7) Thanks [@ianwieds]! - The tower's Settings page shows one create-token button: the classic-token path is now a link inside the guidance sentence, and the token card and the guidance card share a row at desktop width instead of stacking.

### Fixed
- [#242](../../issues/242) [`0bfaaa7`](../../commit/0bfaaa7) Thanks [@ianwieds]! - The changelog, changelog-links and changelog-guard suites now carry the `require.main` tail every other suite has, so a direct `node <path>` run prints its groups and exits by its result instead of silently reporting nothing.

## [0.54.0] - 2026-09-11

### Changed
- [#232](../../issues/232) [`50e13d0`](../../commit/50e13d0) Thanks [@ianwieds]! - The CLI suite now covers the handover's empty-token skip, and the app test plus `takeTokenFromHash` say the shell refuses a token it cannot carry rather than encoding it, so the decode reads as the guard it is.
- [#234](../../issues/234) [`50e13d0`](../../commit/50e13d0) Thanks [@ianwieds]! - The `workkit:checkpoint` skill now fires on any mention of compacting the chat ("can I compact", "I need to compact"), not only its four listed phrases, and a compact question is answered by running it first.
- [#233](../../issues/233) [`50e13d0`](../../commit/50e13d0) Thanks [@ianwieds]! - A `Proof:` line is now a hard gate: the new `safety:proof-guard` hook blocks the flip to `status:complete` and the close of an issue without one, `safety:commit-gate` check 6 blocks the `Fixes #N` trailer, and a ship holds an unproved item instead of waving it through.
- [#236](../../issues/236) [`50e13d0`](../../commit/50e13d0) Thanks [@ianwieds]! - The tower Board's move to Complete applies the proof gate too: both write paths (the API server and the published copy) read the issue's comments and refuse the move without a `Proof:` line, and refuse a read they cannot make.
- [#235](../../issues/235) [`50e13d0`](../../commit/50e13d0) Thanks [@ianwieds]! - The ship re-runs `workkit setup` after a green release when the diff touched the setup surface, and names every step still owed a human in its summary; the token handover no longer needs a terminal.
- [#238](../../issues/238) [`50e13d0`](../../commit/50e13d0) Thanks [@ianwieds]! - A new `docs:checkpoint` hook fires the `workkit:checkpoint` skill deterministically on any line about compacting or clearing the chat, and a per-session marker turns a second fire into a delta run instead of a second full pass.
- [#237](../../issues/237) [`50e13d0`](../../commit/50e13d0) Thanks [@ianwieds]! - Every line the engine, the jobs and the tower print now shares one voice in `workflow/lib.sh` and its Node twin: a glyph per outcome, the `task:` prefix in bold, an emoji on every title and section, indented steps, color on a terminal only, and a spinner on every awaited call.
- [#240](../../issues/240) [`50e13d0`](../../commit/50e13d0) Thanks [@ianwieds]! - Every em dash outside this file is gone from the kit: prose, comments, printed strings and the tests that pin them now use a colon, a comma, parentheses or a new sentence, and the code that reads this file's entry format spells its separator as an escape.

## [0.53.0] - 2026-09-10

### Added
- [#230](../../issues/230) [`b9de92c`](../../commit/b9de92c) Thanks [@ianwieds]! - `workkit setup` now hands this machine's `gh` login token to the dashboard it publishes: it waits for GitHub Pages to serve the publish, then opens the Settings page with the token in the URL fragment, so unlocking a fresh copy takes no token to create and none to paste.

### Changed
- [#229](../../issues/229) [`b9de92c`](../../commit/b9de92c) Thanks [@ianwieds]! - The server suite's rate-limit fake now comes from the shared `gh` fixture in `tests/lib/gh.js`, so every suite that needs a limited `gh` builds the same bytes one way.
- [#231](../../issues/231) [`b9de92c`](../../commit/b9de92c) Thanks [@ianwieds]! - The server suite's two remaining hand-built `gh` exec errors now come from that fixture's `execError`, so one helper fabricates every exec failure in the file.

### Fixed
- [#230](../../issues/230) [`b9de92c`](../../commit/b9de92c) Thanks [@ianwieds]! - A `site.url` recorded with a trailing slash no longer publishes an invalid `CNAME`: the scheme and the slash now come off in the engine's one reader of that option, which the publish and the new token handover share.

## [0.52.0] - 2026-09-10

### Added
- [#226](../../issues/226) [`7ac1ee5`](../../commit/7ac1ee5) Thanks [@ianwieds]! - Naming issue numbers in a triage ask now scopes the run to only those issues ("215 211 triage", "accept 215"): no capture-file drain, no home-repo pass, and "accept" waits for your yes unless a real spec is already written. The bare word still drains everything.

### Changed
- [#228](../../issues/228) [`7ac1ee5`](../../commit/7ac1ee5) Thanks [@ianwieds]! - The four tower suites that fake `gh` answers now share one fixture, `tests/lib/gh.js`: the six helpers lived in two full copies and two partial ones, with the error builder under two call forms, and each suite now imports only the names it uses.
- [#222](../../issues/222) [`7ac1ee5`](../../commit/7ac1ee5) Thanks [@ianwieds]! - Review now runs at two cadences: every blind verification asks the drift questions (parity siblings, duplicates by grep, stale docs), every ship runs the full review panel over its whole diff, and a review marker alone no longer licenses a ship.
- [#221](../../issues/221) [`7ac1ee5`](../../commit/7ac1ee5) Thanks [@ianwieds]! - Every restated issue now reads for a cold reader: `docs/project-state.md` § Restating an issue is the one home, the `manager/profile` hook injects it every prompt, every skill and agent that restates issues points there, and the Filed trails print one link-first shape (folds #220).
- [#219](../../issues/219) [`7ac1ee5`](../../commit/7ac1ee5) Thanks [@ianwieds]! - The missing-proof watch moved from the daily heal into the ship: every ship now lists each item at `status:qa` or `status:complete` whose comments carry no `Proof:` line and you call each one, so a spoken pass cannot ship unrecorded.

### Fixed
- [#227](../../issues/227) [`7ac1ee5`](../../commit/7ac1ee5) Thanks [@ianwieds]! - Every skill's frontmatter now parses under a strict YAML loader: the ship description and the migrate argument hint carried a bare colon and a bare bracket that Claude Code tolerated but a stricter loader refuses, and the skills suite now checks every folder for both.
- [#215](../../issues/215) [`7ac1ee5`](../../commit/7ac1ee5) Thanks [@ianwieds]! - The tower's two Discussions reads no longer swallow a `gh` failure: the summaries and the published briefs carry the sweep's own reason beside the null, so the Brief and the Overview name a spent rate limit or a refused token where they said nothing.
- [#211](../../issues/211) [`7ac1ee5`](../../commit/7ac1ee5) Thanks [@ianwieds]! - Triage now resolves which repo an entry belongs to instead of defaulting to the home repo: a finding about a workkit skill, hook, agent or engine file lands on the kit's own repo from any session, another project's through this machine's roster, an unresolvable one stays local.

## [0.51.0] - 2026-09-04

### Added
- [#217](../../issues/217) [`173ebb9`](../../commit/173ebb9) Thanks [@ianwieds]! - The qa stage gains **The proof**: a park names every test layer the change has a surface on in a `Proof:` line of the park comment. The verifier checks the layers, the feature skill cites the rule, and the standards heal names every `status:qa` issue without the line.
- [#212](../../issues/212) [`173ebb9`](../../commit/173ebb9) Thanks [@ianwieds]! - The `workkit:interview` skill now fixes the shape of every question put to the human: a numbered question, its options as nested bullets, the recommended option first and bold with one sentence of why, one bold heading per issue. It is the one home of that shape.
- [#210](../../issues/210) [`173ebb9`](../../commit/173ebb9) Thanks [@ianwieds]! - The `workkit:checkpoint` skill now applies the chat to the board: it enumerates every owner verdict, decision and question first, files or comments each onto its issue, flips the status the owner spoke (a spoken pass on a qa item grants `status:complete`), and reports only what changed.
- [#209](../../issues/209) [`173ebb9`](../../commit/173ebb9) Thanks [@ianwieds]! - The `workkit:review` skill gains a Parity lens: in the full tier a scout names each changed file's siblings and reports where the new code's shape, naming, entry point, logging, or call form differs; the light tier carries one line of it; a finding with no sibling scores 0.

### Changed
- (no issue) [`173ebb9`](../../commit/173ebb9) Thanks [@ianwieds]! - The worker agent now reads the framework guides its brief names before its first edit and records that read through the owning plugin's own command, and the brief-in-a-file convention says a brief must name those guides.

## [0.50.5] - 2026-08-29

### Fixed

- [#216](../../issues/216) [`09a5578`](../../commit/09a5578) Thanks [@ianwieds]! - The tower now reads the rate limit as GitHub actually sends it on GraphQL: an HTTP 200 whose error type is `RATE_LIMIT` with the budget headers beside it, so the Board names the reset time instead of the bare message.

## [0.50.4] - 2026-08-28

### Fixed

- [#214](../../issues/214) [`34e3281`](../../commit/34e3281) Thanks [@ianwieds]! - Every `gh issue list` in the kit now reads up to 1,000 issues instead of 100: the heal's label check and the status brief no longer stop silently at the first hundred open issues of a large repo.
- [#213](../../issues/213) [`34e3281`](../../commit/34e3281) Thanks [@ianwieds]! - The tower now tells a spent GitHub rate limit apart from a refused token: the local sweep and the published copy both read the rate-limit headers and name the reset time in the reader's own clock, so the Board says when the limit lifts.

## [0.50.3] - 2026-08-27

### Fixed

- [#208](../../issues/208) [`6b9dc8c`](../../commit/6b9dc8c) Thanks [@ianwieds]! - The ship skill names the full 40-character sha for the release target; a short sha is rejected.

## [0.50.2] - 2026-08-27

### Fixed

- [#208](../../issues/208) [`3d94c28`](../../commit/3d94c28) Thanks [@ianwieds]! - Every version bump now gets a GitHub release, private repo or not; only npm publish and deploy stay gated. The 59 workkit versions that had none were backfilled at their release commits.

## [0.50.1] - 2026-08-27

### Changed

- [#207](../../issues/207) [`fb60489`](../../commit/fb60489) Thanks [@ianwieds]! - The kit ships under the Functional Source License (FSL-1.1-MIT): use, change and share it freely, never as a competing product, and each release turns MIT two years on. Test fixtures no longer carry the owner's paths or handle.

## [0.50.0] - 2026-08-27

### Added

- [#206](../../issues/206) [`175d2d0`](../../commit/175d2d0) Thanks [@ianwieds]! - `workkit:checkpoint` hardens a long chat into issues before you compact: every finding, decision and open question routed to its one home, `.workkit/agents/session.md` trimmed to what is in flight, and a Filed trail ending in "Safe to compact."

### Changed

- [#205](../../issues/205) [`175d2d0`](../../commit/175d2d0) Thanks [@ianwieds]! - A blocked card on the Board no longer draws its last comment under the title; the open question now lives in the issue dialog, labelled as such.

## [0.49.0] - 2026-08-27

### Added

- [#194](../../issues/194) [`f045c62`](../../commit/f045c62) Thanks [@ianwieds]! - The board sweep pages past 100 open issues per repo, to a ceiling of 1,000, and both dashboards draw each page as it lands with a per-repo progress line; the brief still composes from a finished board.

### Changed

- [#195](../../issues/195) [`f045c62`](../../commit/f045c62) Thanks [@ianwieds]! - The board sweep's query, its bounding numbers, its node-to-issue parse and its reading of the errors that came back beside them are one shared module both halves run - the machine's `gh` sweep and a published copy's browser sweep - instead of two copies held together by drift tests.
- [#204](../../issues/204) [`f045c62`](../../commit/f045c62) Thanks [@ianwieds]! - The QA walkthrough lists EVERY issue waiting on your check, not only the ones with something to look at, and each item now names how to check it: see it, read the named evidence, or run the given command.

### Fixed

- [#200](../../issues/200) [`f045c62`](../../commit/f045c62) Thanks [@ianwieds]! - The home clone is never downgraded or wedged: the tower seed, the runner and the daily sync stamp the kit version into `.workkit-version`, an older checkout writes nothing and names `workkit update` as the fix (so does `workkit doctor`), and the morning pulls its clone up to date before seeding.
- [#201](../../issues/201) [`f045c62`](../../commit/f045c62) Thanks [@ianwieds]! - The seed and the sync no longer copy the tower app's local `logs/` tree into the home clone: `logs` joins the exclude list, which a test now holds to every top-level entry of `tower/app/.gitignore`.
- [#199](../../issues/199) [`f045c62`](../../commit/f045c62) Thanks [@ianwieds]! - The release-time backfill no longer doubles a contributor handle: an entry that already carries its `Thanks [@who]!` keeps the one it has, and only an entry with no attribution is given one.

## [0.48.1] - 2026-08-26

### Fixed

- [#203](../../issues/203) [`b90839b`](../../commit/b90839b) Thanks [@ianwieds]! - The board's seven lanes share one grid: every header on one line, every lane and card one width, the pipeline and the waiting pocket drawn as two cards behind their lanes, no captions, one "showing X out of Y" line. QA wears the theme's magenta and `type:bug` its red.
- [#202](../../issues/202) [`b90839b`](../../commit/b90839b) Thanks [@ianwieds]! - The board sweep asks GitHub in batches of six repos and skips an issue GitHub dropped instead of ending the API: a 23-repo roster tripped GitHub's query limit, every issue came back empty, and the whole dashboard went down with the API.
- [#198](../../issues/198) [`b90839b`](../../commit/b90839b) Thanks [@ianwieds]! - The tower dashboard builds again on the current OMEGA: its targets moved from `apps/` to `targets/` and each page's config block moved under `config:`, with the engine, the seed and the publish build following. A clone seeded before the rename keeps a stale `apps/` tree until deleted by hand.

## [0.48.0] - 2026-08-26

### Added

- [#196](../../issues/196) [`3fdeac7`](../../commit/3fdeac7) Thanks [@ianwieds]! - The pipeline gains `status:complete` between qa and the close: a passing check moves an item there on the owner's word alone, and the ship reads that stage. Items still at `status:qa` survive a ship, listed for an include-or-delay call.

### Changed

- [#196](../../issues/196) [`3fdeac7`](../../commit/3fdeac7) Thanks [@ianwieds]! - The board reads as two regions: the five pipeline stages in stage order, and a pocket aside holding blocked and backlog, each blocked card showing the open question it waits on.
- [#191](../../issues/191) [`3fdeac7`](../../commit/3fdeac7) Thanks [@ianwieds]! - The tower `.env.example` the engine ships now models double-quoted values in every sample line, so a copy-paste starts compliant with the env lint.
- [#192](../../issues/192) [`3fdeac7`](../../commit/3fdeac7) Thanks [@ianwieds]! - The manager's file-handoff convention now requires an explicit dispatch before any brief file exists: "brief me" in chat means a summary in chat, never an artifact.
- [#190](../../issues/190) [`3fdeac7`](../../commit/3fdeac7) Thanks [@ianwieds]! - The heal now vendors the CHANGELOG linter as `.github/changelog-lint.cjs`, so a repo declaring `"type": "module"` no longer has Node read it as ESM and fail CI. A repo on the old name migrates in place, its `changelog` job repointed and only the kit's own copy removed.
- [#193](../../issues/193) [`3fdeac7`](../../commit/3fdeac7) Thanks [@ianwieds]! - tree-guard now stands aside for `git stash list` and `git stash show`: both only read stash state, and blocking a harmless lookup cost more than it protected. Every mutating stash subcommand, bare `git stash` included, still bounces.

## [0.47.1] - 2026-08-21

### Fixed

- [#189](../../issues/189) [`666ba4c`](../../commit/666ba4c) Thanks [@ianwieds]! - The commit gate's suite budget now fits grown repos: the hook timeout rises to 3000s, and a repo raises `WORKKIT_GATE_TEST_DEADLINE` (default 1500s, clamped at 2900s) in its own settings env block. The bounce message now names that path.

## [0.47.0] - 2026-08-20

### Changed

- [#188](../../issues/188) [`273d6fa`](../../commit/273d6fa) Thanks [@ianwieds]! - Unticking every project box now shows an empty board instead of the whole one: none gets its own `?repo=~` value, the selector reads No projects with the hidden count, and a subset builds up from the empty slate.

## [0.46.0] - 2026-08-20

### Added

- [#185](../../issues/185) [`dcfc6ab`](../../commit/dcfc6ab) Thanks [@ianwieds]! - The tower's project selector gains a search box: typing narrows the rows, arrows walk what is left, Enter takes the top one, and the menu scrolls with the box pinned. The All projects box also unticks every row now, and boxes never reshape the open menu.
- [#186](../../issues/186) [`dcfc6ab`](../../commit/dcfc6ab) Thanks [@ianwieds]! - Projects can be starred in that menu, and the starred ones are drawn above the rest in roster order. A favorite lives in this browser's localStorage, changes no scope and never closes the menu.

### Fixed

- [#184](../../issues/184) [`dcfc6ab`](../../commit/dcfc6ab) Thanks [@ianwieds]! - The 9am job's stale-brief marker is staged beside its final home, so the move into place is a same-filesystem rename and a half-written marker can never be read.
- [#187](../../issues/187) [`dcfc6ab`](../../commit/dcfc6ab) Thanks [@ianwieds]! - Ctrl-C ends the token mint again: the CLI discards the key in its raw screen, so at a real terminal the mint now runs under `expect`, which catches it one layer out. `script` stays the fallback.

## [0.45.0] - 2026-08-20

### Added

- [#173](../../issues/173) [`68b635a`](../../commit/68b635a) Thanks [@ianwieds]! - The 9am job records the newest published brief's date in `~/.workkit/brief-status.json`, and the `docs:session` hook leads with one line when it is over a whole day old - a cloud brief that stopped posting is now named at session start, with no API call there.
- [#172](../../issues/172) [`68b635a`](../../commit/68b635a) Thanks [@ianwieds]! - The tower says when the cloud brief stops posting: `/api/brief` carries the newest published brief's date, off the history read it already makes, and the Health and Brief pages lead with a red line naming that day. A history never published, or unreadable, says so instead.
- [#174](../../issues/174) [`68b635a`](../../commit/68b635a) Thanks [@ianwieds]! - `workkit setup --token` forces the Claude token step: it re-mints `CLAUDE_CODE_OAUTH_TOKEN` however young the one there is. The mint now runs on the terminal's own screen under a pty, its paste-the-code prompt visible and the run endable; the token's capture file is gone on every exit.
- [#178](../../issues/178) [`68b635a`](../../commit/68b635a) Thanks [@ianwieds]! - `npm start` runs the tower: a `start` script aliasing `npm run tower`, so the default command and the named one do the same thing.

### Changed

- [#175](../../issues/175) [`68b635a`](../../commit/68b635a) Thanks [@ianwieds]! - The checks workflow and both seeded templates run checkout and setup-node at v5, clearing the deprecated Node 20 notice every Actions run printed.
- [#177](../../issues/177) [`68b635a`](../../commit/68b635a) Thanks [@ianwieds]! - The tower's nav puts Health last and the Board wears its own bars-progress glyph. Every page's wait state is now a centered ring rather than a corner-flush line, and the Overview's stat grid gains an Uncommitted tile to sit even at eight.
- [#181](../../issues/181) [`68b635a`](../../commit/68b635a) Thanks [@ianwieds]! - The Brief page is the mornings themselves: the newest brief rendered in place, then every published brief and summary as a card opening its full text in an issues-style dialog. The texts ride the Discussions window both copies already fetched. The stat grid and issue lists left.
- [#182](../../issues/182) [`68b635a`](../../commit/68b635a) Thanks [@ianwieds]! - The Health page shows only what is broken: a card per dirty repo naming each fault and its remedy, an alert per unreadable checkout, the restart and stale-brief notices. Board numbers left the page, and a clean machine gets one all-clear line that waits for the feeds.
- [#183](../../issues/183) [`68b635a`](../../commit/68b635a) Thanks [@ianwieds]! - Overview's tiles and panel heads all point into the page that owns their depth, and every pointer carries the sidebar's repo selection - a narrowed tower no longer widens on click.

### Fixed

- [#179](../../issues/179) [`68b635a`](../../commit/68b635a) Thanks [@ianwieds]! - `npm run tower` keeps omega's log colors: a tower on a terminal exports `FORCE_COLOR=1` into both halves, which the fifos behind its filter had turned off, and the filter now judges each line by a color-stripped copy while printing the original. A piped run stays plain.
- [#176](../../issues/176) [`68b635a`](../../commit/68b635a) Thanks [@ianwieds]! - A published dashboard copy now judges brief freshness itself: its browser build attaches the same verdict the tower's API computes, off the history it already reads, so the stale-brief banner draws away from the machine too.

## [0.44.1] - 2026-08-19

### Fixed

- [#166](../../issues/166) [`17a9c8f`](../../commit/17a9c8f) Thanks [@ianwieds]! - The publish installs the tower clone's dependencies from inside the clone's physical path instead of `npm --prefix`, which corrupted the lockfile through a symlinked `~/.workkit` and crashed the next run.
- [#171](../../issues/171) [`17a9c8f`](../../commit/17a9c8f) Thanks [@ianwieds]! - The setup's seed install of the tower clone gets the same treatment: both passes run from the clone's physical path, so a fresh machine can no longer lay down the corrupted tree.
- [#169](../../issues/169) [`17a9c8f`](../../commit/17a9c8f) Thanks [@ianwieds]! - The dashboard's runtime-built URLs (the Settings redirect, the scope rewrite, the page tiles) now read the build's path-prefix stamp off the document, so a copy published under a path like `/workkit/` stays on-site; a root-served copy is unchanged.
- [#170](../../issues/170) [`17a9c8f`](../../commit/17a9c8f) Thanks [@ianwieds]! - `npm run tower` no longer exits silently when omega refuses to boot: the quiet filter passes `omega:`-prefixed lines, and a half ending before the dashboard announce prints one line naming it and pointing at `--verbose`.

## [0.44.0] - 2026-08-19

### Added

- [#167](../../issues/167) [`9c091de`](../../commit/9c091de) Thanks [@ianwieds]! - The tower dashboard gets a Settings page owning the GitHub token: save, clear, the permissions it needs, and the classic `repo`-scoped token a two-owner board takes instead. It is the only page that works without one, so a tokenless landing routes there; the unlock dialog and Token button retire.

### Changed

- [#168](../../issues/168) [`9c091de`](../../commit/9c091de) Thanks [@ianwieds]! - The sidebar's project dropdown lists each project once: an All projects master row over one row per repo, the name scoping to that project alone and the box building a subset. The Filter projects section retires, the boxes hide on a single project, and a subset reads `N of M`.

## [0.43.1] - 2026-08-18

### Fixed

- [#165](../../issues/165) [`2652cd9`](../../commit/2652cd9) Thanks [@ianwieds]! - The publish derives the path the site serves under and hands it to the tower build as `OMEGA_PATH_PREFIX`, so a project-site publish stops emitting root-relative assets once omega reads it.

## [0.43.0] - 2026-08-17

### Changed

- [#163](../../issues/163) [`6614a64`](../../commit/6614a64) Thanks [@ianwieds]! - The whats-next skill is renamed status (same triggers, same digest); the state skill retires to the now-gitignored `_attic/`, its published-data recipe recoverable from git history.
- [#164](../../issues/164) [`6614a64`](../../commit/6614a64) Thanks [@ianwieds]! - Simplification is now a review lens (the deletion test over the diff's additions, scored like every finding); the standalone simplify skill retires to the attic.

## [0.42.1] - 2026-08-17

### Added

- [#162](../../issues/162) [`973f65a`](../../commit/973f65a) Thanks [@ianwieds]! - A parity test pins the docs/hooks.md index, its detail sections, and AGENTS.md's spelled-out hook count to the wiring in hooks.json, both directions.

## [0.42.0] - 2026-08-17

### Changed

- [#161](../../issues/161) [`b5f96df`](../../commit/b5f96df) Thanks [@ianwieds]! - The AGENTS.md budget now judges line length as well as line count: board-guard bounces any line over 400 bytes, state-check announces it, and AGENTS.md itself becomes a pointer-only entry, its hook table and per-topic detail moved into the new docs/hooks.md and the folder READMEs.

## [0.41.0] - 2026-08-17

### Fixed

- [#159](../../issues/159) [`4b44293`](../../commit/4b44293) Thanks [@ianwieds]! - The commit gate now blocks a `pushd`-worded directory change the way it blocks `cd`, and fails closed with a named fix when a commit runs from outside any repository, instead of silently skipping every check.

### Added

- [#157](../../issues/157) [`4b44293`](../../commit/4b44293) Thanks [@ianwieds]! - A new tree-guard hook blocks tree-discarding git commands (`checkout` with paths, `switch --discard-changes`, `restore`, `stash`, `clean -f`, `reset --hard`) so an agent cannot erase another's uncommitted work; a deliberate discard escapes with `WORKKIT_ALLOW_DISCARD=1`.

### Changed

- [#158](../../issues/158) [`4b44293`](../../commit/4b44293) Thanks [@ianwieds]! - The tower now opens with a starting line and shows the dev server's own logs: the app half turns loose at omega's first `[web]` line, hiding only the manage-cycle wall. A drop list removes known-benign noise like the `objc` warning.
- [#160](../../issues/160) [`4b44293`](../../commit/4b44293) Thanks [@ianwieds]! - The whats-next digest now briefs every issue by its outcome in the product, opens the owner-check section as a command-first QA walkthrough, groups the queue into themed batches, and gains `qa` and `build` modes.

## [0.40.0] - 2026-08-06

### Fixed

- [#155](../../issues/155) [`120594b`](../../commit/120594b) Thanks [@ianwieds]! - The commit gate no longer silently skips a stage-and-commit compound: it fails closed on staging inside the commit command, and says so out loud whenever the suite stands down.

### Changed

- [#156](../../issues/156) [`120594b`](../../commit/120594b) Thanks [@ianwieds]! - The whats-next digest opens with a per-label tally, gives every issue a one-to-two sentence brief, and ends with one explicit recommendation: the next item or a logical grouping.

## [0.39.0] - 2026-08-06

### Changed

- [#153](../../issues/153) [`274f231`](../../commit/274f231) Thanks [@ianwieds]! - The kept-on-purpose status is renamed from status:parked to status:backlog across the label SSOT, the spec, the skills, and the tower; existing repos convert with a one-time label rename.
- [#154](../../issues/154) [`274f231`](../../commit/274f231) Thanks [@ianwieds]! - The manager profile now injects two visibility rules every prompt: keep a todo checklist current through multi-step work, and announce every crew spawn with its class, model, and mandate.

## [0.38.1] - 2026-08-06

### Changed

- [#152](../../issues/152) [`14a0319`](../../commit/14a0319) Thanks [@ianwieds]! - The worker and verifier class contracts now scope mid-work testing: a worker proves its change with the test files it touched, a verifier runs the narrowest command that checks the claim, and full suites belong to the commit gate alone.

## [0.38.0] - 2026-08-06

### Changed

- [#148](../../issues/148) [`54483ff`](../../commit/54483ff) Thanks [@ianwieds]! - agent:ok now composes with status:qa: the qa stage belongs to every issue and the label decides who performs the check, the owner or the agent itself.
- [#151](../../issues/151) [`54483ff`](../../commit/54483ff) Thanks [@ianwieds]! - The commit gate runs the test suite only when the staged diff contains code: docs-only commits and a version-only bump in package.json or .claude-plugin/plugin.json skip it, any staged code line still gates, and a code extension now outranks a docs path, so `hooks/docs/*/run.sh` is code to both hooks.

## [0.37.0] - 2026-08-06

### Added

- [#150](../../issues/150) [`7ee9165`](../../commit/7ee9165) Thanks [@ianwieds]! - `workkit heal [repo]` re-runs the standards heal on the repo you stand in, or the one you name, without waiting for the session hook's once-a-day pass.

## [0.36.0] - 2026-08-05

### Added

- [#135](../../issues/135) [`c663968`](../../commit/c663968) Thanks [@ianwieds]! - The pipeline gains `status:qa` between building and the close: built work parks in the working tree, the issue flips with a comment naming what to check, and the owner's word ships it. `agent:ok` is redefined as fully autonomous through the ship, so it never co-exists with `status:qa`.

### Changed

- [#147](../../issues/147) [`c663968`](../../commit/c663968) Thanks [@ianwieds]! - The ship skill now takes the owner's own word as its invocation - "ship it" runs it exactly as `/workkit:ship` does - while a passing mention does not, and an invocation authorizes that one ship alone.
- [#149](../../issues/149) [`c663968`](../../commit/c663968) Thanks [@ianwieds]! - A label colour is now unique within its group and shared across groups: `type:` becomes red/orange/purple, `priority:high` the alarm red, `priority:low` the faint gray, every hex its board token's light value. Status chips gain glyphs, and the tower's brand hex turns blue.

## [0.35.0] - 2026-08-05

### Changed

- [#146](../../issues/146) [`1321700`](../../commit/1321700) Thanks [@ianwieds]! - `.workkit/` splits by owner: `capture.md` is the owner's one editable file (renamed from `inbox.md`), all agent state lives under `agents/`, and the guard hook renames to `capture-guard`. No backwards compatibility; the three participating repos move by hand.

## [0.34.1] - 2026-08-05

### Fixed

- [#145](../../issues/145) [`c45b8a5`](../../commit/c45b8a5) Thanks [@ianwieds]! - The inbox guard now gates writes: the agent clears the owner's inbox only during a triage run and never appends to it, and the change-tracker stops offering the file as a filing fallback when GitHub is unreachable.

## [0.34.0] - 2026-08-05

### Changed

- [#144](../../issues/144) [`a69b639`](../../commit/a69b639) Thanks [@ianwieds]! - The interview now grills: a mandated category sweep asked in chat rounds with recommendations, closing by writing the `## Spec` from the answers. The feature skill enters plan mode on large tasks, whats-next ends in a ranked restated queue, and both skills block the AskUserQuestion tool.

## [0.33.4] - 2026-08-05

### Fixed

- [#143](../../issues/143) [`32534c1`](../../commit/32534c1) Thanks [@ianwieds]! - The 9am morning now reconciles the cloud brief's seeded runner on the home repo, ahead of the dispatch that consumes it, so a checkout that moved on no longer publishes stale briefs until someone re-runs `workkit setup`. A copy already current writes and commits nothing.

## [0.33.3] - 2026-08-04

### Fixed

- [#142](../../issues/142) [`1ce6f9b`](../../commit/1ce6f9b) Thanks [@ianwieds]! - Board and Crew polish: empty-state icons are centered, the card's top-right corner is one shared slot (gear flush at rest, the open button fading in over it on hover), and the crew role glyph wears the theme's icon tile in its per-role color.

## [0.33.2] - 2026-08-04

### Changed

- [#141](../../issues/141) [`0afa392`](../../commit/0afa392) Thanks [@ianwieds]! - A Board card on `status:building` spins its gear, held or not: the status itself says the work is in motion. A claimed specced card keeps the still gear, a claim at rest.

## [0.33.1] - 2026-08-04

### Fixed

- [#140](../../issues/140) [`b187fc2`](../../commit/b187fc2) Thanks [@ianwieds]! - The tower dashboard is restyled onto omega 0.21.0's rebuilt theme: every `classy-*` class the app composes is renamed to its `omega-*` equivalent, so the pages that rendered as bare text after the framework's base/skin rebuild draw correctly again.

## [0.33.0] - 2026-08-04

### Added

- [#136](../../issues/136) [`1d649c0`](../../commit/1d649c0) Thanks [@ianwieds]! - Board cards and the issue dialog wear one glyph per type and priority, from a single mapping the pages may not bypass, spaced and centered on the chip's text.
- [#134](../../issues/134) [`1d649c0`](../../commit/1d649c0) Thanks [@ianwieds]! - A restarted or compacted session tells the owner the state carried over: a visible "say continue to resume" line at session start, and the injected state now ends with the manager's duty to open in plain words.

### Changed

- [#139](../../issues/139) [`1d649c0`](../../commit/1d649c0) Thanks [@ianwieds]! - Questions to the owner are self-contained: briefed in chat first, full background in the question, options as plain outcomes; the rule lives in the crew contract and the manager injection.
- [#133](../../issues/133) [`1d649c0`](../../commit/1d649c0) Thanks [@ianwieds]! - The report half of the file-handoff convention flips to match reality: an agent's final message IS its report, and a report file is the explicit-ask exception; all five agent prompts and the review skill follow.
- [#131](../../issues/131) [`1d649c0`](../../commit/1d649c0) Thanks [@ianwieds]! - The crew contract draws the self-edit line: the manager edits inline only when doing it costs fewer tokens than briefing a worker; anything larger goes to a worker and its blind verify.
- [#132](../../issues/132) [`1d649c0`](../../commit/1d649c0) Thanks [@ianwieds]! - The change-tracker nags once per change: it fingerprints the tree (diff, untracked content, inbox) into `.workkit/` and stays silent on every stop where nothing moved.
- [#138](../../issues/138) [`1d649c0`](../../commit/1d649c0) Thanks [@ianwieds]! - `workkit tower` is quiet by default: child output filtered to problem lines plus one dashboard-URL announcement, `--verbose` restores the wall, and either half ending still ends both.

### Fixed

- [#137](../../issues/137) [`1d649c0`](../../commit/1d649c0) Thanks [@ianwieds]! - The tower's activity glyph is a gear that turns about its own center: the Crew page's spinner no longer wobbles, and a claimed Board card's still glyph no longer reads as a broken loader.

## [0.32.1] - 2026-08-04

### Fixed

- [#130](../../issues/130) [`c4328b6`](../../commit/c4328b6) Thanks [@ianwieds]! - The publish installs the clone's dependencies when its manifests moved: the sync reports a manifest write, and npm's own install stamp is the memory, so a switch-off run's leftover or a failed install is asked again the next morning instead of building against a stale tree.

## [0.32.0] - 2026-08-04

### Added

- [#129](../../issues/129) [`f69c3cb`](../../commit/f69c3cb) Thanks [@ianwieds]! - Every publish syncs the home clone from `tower/app` by content and mints the brand assets when it must; a failed mint or a part-refreshed sync aborts before anything publishes, and the failure is remembered until a mint succeeds. A ship whose diff touched the tower republishes the dashboard.
- [#128](../../issues/128) [`f69c3cb`](../../commit/f69c3cb) Thanks [@ianwieds]! - The skills docs are pinned to the directory: a test derives the skill list from `skills/` and fails when the AGENTS.md table or the README enumeration misses a skill or keeps a departed one.

## [0.31.0] - 2026-08-04

### Added

- [#127](../../issues/127) [`96f8e1a`](../../commit/96f8e1a) Thanks [@ianwieds]! - The issue dialog says what an issue waits on and what it blocks, both read off the board already in memory, each named issue opening its own dialog.
- [#106](../../issues/106) [`96f8e1a`](../../commit/96f8e1a) Thanks [@ianwieds]! - `workkit:parallel`, the opt-in eleventh skill: the manager groups a batch by dependency edges, seams, then size, runs a worktree-isolated crew per group concurrently, lands the groups serially with the suite green between, and one ship closes the batch.
- [#53](../../issues/53) [`96f8e1a`](../../commit/96f8e1a) Thanks [@ianwieds]! - The tower has a brand: one authored amber tower glyph and one hex in config, from which the omega assets service mints the sidebar mark, the favicon set, and the social image, and the theme composes both modes' accent ramps.

## [0.30.1] - 2026-08-03

### Added

- [#69](../../issues/69) [`78cfd64`](../../commit/78cfd64) Thanks [@ianwieds]! - `docs/cloud.md`: provisioning a remote session - what travels through git, the setup-script recipe, environment secrets, and what stays machine-bound with its cloud twin. The bootstrap itself is the personal repo's build, filed there.

## [0.30.0] - 2026-08-03

### Added

- [#126](../../issues/126) [`d8a0ee3`](../../commit/d8a0ee3) Thanks [@ianwieds]! - session.md stays lean by machine: the `docs:session-guard` hook bounces a write leaving the file over 40 content lines or a bullet over 350 characters, ship's close step deletes the entries a ship completed, and the SessionStart injection keeps warning past the same bar.

## [0.29.0] - 2026-08-03

### Added

- [#103](../../issues/103) [`7e2448f`](../../commit/7e2448f) Thanks [@ianwieds]! - Issues can depend on each other, natively: `gh issue edit --add-blocked-by` writes an edge, the sweep reads it, `nextUp` and the digest order a waiting issue after its blocker, Board cards wear a "waits on" chip, and a List | Graph toggle draws the dependency graph.
- [#100](../../issues/100) [`7e2448f`](../../commit/7e2448f) Thanks [@ianwieds]! - Triage gains the HQ pass: every run drains the home repo's own `status:inbox` issues from any repo, and where captures cluster around one not-yet-project it proposes graduation - transfer or recreate onto a real repo, created and enabled only on the owner's word.

## [0.28.0] - 2026-08-03

### Added

- [#55](../../issues/55) [`fcb0fc8`](../../commit/fcb0fc8) Thanks [@ianwieds]! - The tower charts the board's history: each morning's brief carries a machine-readable stats line, the Overview draws the queue by status over time, closed per day, inbox depth and week-over-week deltas, and the Brief gains a seven-day sparkline row - locally and on the published copy alike.

### Changed

- [#125](../../issues/125) [`fcb0fc8`](../../commit/fcb0fc8) Thanks [@ianwieds]! - The ship skill picks the version bump itself (patch for fixes, minor for new capability) and states the pick in the ship summary; only a breaking major asks.

## [0.27.0] - 2026-08-03

### Added

- [#54](../../issues/54) [`09dbc87`](../../commit/09dbc87) Thanks [@ianwieds]! - `workkit brief` dispatches today's cloud brief on demand (`--local` rehearses here), and the brief gains three sections: a per-repo "work on this next" list, yesterday's summary Discussion, and the weekly rollup on Mondays.

### Fixed

- [#124](../../issues/124) [`09dbc87`](../../commit/09dbc87) Thanks [@ianwieds]! - The aliveSince test assertion is now a two-sided recency window, so the suite no longer loses a birth-time clock race on CI runners.

## [0.26.0] - 2026-08-02

### Added

- [#123](../../issues/123) [`3a0668c`](../../commit/3a0668c) Thanks [@ianwieds]! - The home repo now gets the same heal as any participating repo: `standards.sh --home` syncs labels and issue forms inside the tower clone, invoked at setup and each morning's publish, committing and pushing only when the forms changed.

## [0.25.0] - 2026-08-02

### Added

- [#122](../../issues/122) [`c15fa64`](../../commit/c15fa64) Thanks [@ianwieds]! - Capture discipline: real specs are built with the owner via interview before acceptance, new findings pass a filing litmus test (attach or create), polish nits roll up into one `polish: <surface>` issue per surface, and `/workkit:triage merge` sweeps the open board proposing merges it executes only on approval.
- [#121](../../issues/121) [`c15fa64`](../../commit/c15fa64) Thanks [@ianwieds]! - A new lint test fails any commit that puts a machine-specific path under `agents/`, `hooks/`, or `skills/`, naming the file and line.

### Changed

- [#119](../../issues/119) [`c15fa64`](../../commit/c15fa64) Thanks [@ianwieds]! - The manager standing instruction injected on every prompt is half its old size, keeping only the delegation core; the crew-sizing rules moved to `docs/agents.md`.
- [#120](../../issues/120) [`c15fa64`](../../commit/c15fa64) Thanks [@ianwieds]! - AGENTS.md's Install and home-repo prose walls are now bullet lists, the close-guard row says it warns rather than blocks, and the "generic by construction" and "one mechanism, branching by environment" conventions are written down.

## [0.24.0] - 2026-08-01

### Added

- [#70](../../issues/70) [`751cb5b`](../../commit/751cb5b) Thanks [@ianwieds]! - The Health page now names a tower API running older code than its checkout, with both short shas and the restart command, and says when the process started.

### Changed

- [#118](../../issues/118) [`751cb5b`](../../commit/751cb5b) Thanks [@ianwieds]! - The Board's "No status" column is gone: an open issue carrying no `status:` label is now a danger alert above the five lanes, naming and linking every one of them, and it appears nowhere else on the page.
- [#104](../../issues/104) [`751cb5b`](../../commit/751cb5b) Thanks [@ianwieds]! - The tower's project switch is now the selector dropdown at the top of the sidebar, filled from the roster and carrying `?repo=` onto every nav link, and the selection accepts a comma-separated subset of the roster instead of one repo.
- [#99](../../issues/99) [`751cb5b`](../../commit/751cb5b) Thanks [@ianwieds]! - An agent that goes quiet is now muted after a minute and drawn for five, on the Crew page, the Overview's crew table and the open agent dialog, instead of leaving the page the moment the minute passed.

### Fixed

- [#117](../../issues/117) [`751cb5b`](../../commit/751cb5b) Thanks [@ianwieds]! - The cloud brief's seed now removes a file under the home clone's `brief/` that the runner manifest no longer names, so a rename no longer leaves the retired copy there forever.

## [0.23.0] - 2026-07-31

### Added

- [#87](../../issues/87) [`754b569`](../../commit/754b569) Thanks [@ianwieds]! - The `workkit:state` skill loads this machine's global state when you ask for it - `~/.workkit`'s settings and roster first, and when there are none, the home repo and its private roster read back through the GitHub API - and always names the source it read.
- [#92](../../issues/92) [`754b569`](../../commit/754b569) Thanks [@ianwieds]! - `docs/history-purge.md` is the runbook for removing a leaked value from git history - the scoped rewrite, the verification, the human-run force push, and the local and server-side purges - pointed at from the ship skill's gotchas.
- [#72](../../issues/72) [`754b569`](../../commit/754b569) Thanks [@ianwieds]! - Until `workkit setup` has run, every session start now tells the agent to have you run it, in any directory and with no nag cache - a prompt, never an install.
- [#83](../../issues/83) [`754b569`](../../commit/754b569) Thanks [@ianwieds]! - The issue guard now scans `gh api` REST writes to issue and pull endpoints - a POST or PATCH, or an implied POST carrying fields - with the same env-value and token-shape scans, `--input` files included; reads of the same paths stay unblocked.

### Changed

- [#107](../../issues/107) [`754b569`](../../commit/754b569) Thanks [@ianwieds]! - The morning is one script, `jobs/morning.sh`, run by both schedulers with every step gated by what its environment can do: the summaries and the site publish name their skip on a runner, and the brief is the cloud's alone - a dispatch that fails is a logged, briefless morning.
- [#102](../../issues/102) [`754b569`](../../commit/754b569) Thanks [@ianwieds]! - The `grill` skill is now `interview` - same interrogation, wired into speccing: an issue whose spec reads unclear is a trigger for it, and "grill me" stays a phrase it answers to.
- [#94](../../issues/94) [`754b569`](../../commit/754b569) Thanks [@ianwieds]! - Every skill description is now one trigger sentence under 300 characters, and a test reads the skills directory and fails when one grows past the cap.
- [#62](../../issues/62) [`754b569`](../../commit/754b569) Thanks [@ianwieds]! - A claimed spec is now flipped rather than tolerated: the standards heal moves an open `status:specced` issue with an assignee to `status:building` with a comment, and the brief and the whats-next skill sort issues by the status label alone.

### Fixed

- [#116](../../issues/116) [`754b569`](../../commit/754b569) Thanks [@ianwieds]! - A roster that cannot be read no longer publishes an empty repo list over a good one: the composer tells a failure apart from a machine that registers nothing, and the publish keeps the list already there and warns.
- [#108](../../issues/108) [`754b569`](../../commit/754b569) Thanks [@ianwieds]! - An agent dialog left open now tells the same story as the card behind it: every paint refreshes it, so it spins while the agent works and decays only when it stops, and its freshness is said once - the header's ticking age, not the frozen row.

## [0.22.0] - 2026-07-31

### Added

- [#115](../../issues/115) [`671a74d`](../../commit/671a74d) Thanks [@ianwieds]! - The ship skill waits on the CI run of every direct push and reports a red run loudly at the top of its summary.
- [#113](../../issues/113) [`671a74d`](../../commit/671a74d) Thanks [@ianwieds]! - Turning `site.publish` off now takes the published site down - the `gh-pages` branch is deleted and Pages disabled - instead of leaving a site nobody updates.

### Fixed

- [#111](../../issues/111) [`671a74d`](../../commit/671a74d) Thanks [@ianwieds]! - The repo list on the home repo's default branch is refreshed by every publish run, whether or not a site is published, so the cloud brief's roster stays current either way.
- [#114](../../issues/114) [`671a74d`](../../commit/671a74d) Thanks [@ianwieds]! - The four tests that assumed a Mac answer for the machine they run on: the launchd cases name themselves as skips where `launchctl` is not there, the no-gh case builds the absence it needs, and the gate's tree check waits for the process to go instead of reading one instant.
- [#112](../../issues/112) [`671a74d`](../../commit/671a74d) Thanks [@ianwieds]! - The roster's readers ask for the branch it is actually on - the published pointer carries it, the cloud runner reads the repo's default branch - instead of assuming `main`.

## [0.21.1] - 2026-07-31

### Security

- [#110](../../issues/110) [`dc963e1`](../../commit/dc963e1) Thanks [@ianwieds]! - The published site no longer serves the list of repos it sweeps: the roster moves to the home repo's private default branch, the only public artifact is which repo that is, and every reader fetches the list with a token. Viewer tokens now need Contents: Read on the home repo.

## [0.21.0] - 2026-07-31

### Changed

- [#66](https://github.com/ITW-Creative-Works/workkit/issues/66) [`2e097d4`](../../commit/2e097d4) Thanks [@ianwieds]! - The tower's issue colours come from one place: status, type, and priority chips all draw from `format.js`'s tokens, the dialog says a status in its column's colour, columns read in three priority bands, and an empty panel is an icon above one line.

### Fixed

- [#65](https://github.com/ITW-Creative-Works/workkit/issues/65) [`2e097d4`](../../commit/2e097d4) Thanks [@ianwieds]! - The tower's activity indicator is live again: a one-second clock patches the drawn indicators between feed polls, so a crew card's freshness counts up in seconds and goes green-to-gray-to-gone on time, and the spinning glyph has the animation rule the bundle never carried.
- [#95](https://github.com/ITW-Creative-Works/workkit/issues/95) [`2e097d4`](../../commit/2e097d4) Thanks [@ianwieds]! - `jobs/install.sh` no longer lets a rehearsal under a scratch `HOME` rewire the real 9am job: launchd is only asked to load anything when `$HOME` is the account's real home (`WORKKIT_LAUNCHD_OK=1` forces it), and an agent already loaded from some other plist path is re-registered instead of being reported current.

## [0.20.1] - 2026-07-30

### Fixed

- [#93](../../issues/93) [`a57cb80`](../../commit/a57cb80) Thanks [@ianwieds]! - The commit gate no longer fails open when a test suite outruns the hook timeout: the gate ends the run at its own deadline and bounces the commit, and its declared timeout grew to fit the slowest suites.

## [0.20.0] - 2026-07-30

### Changed

- [#97](../../issues/97) [`690eea0`](../../commit/690eea0) Thanks [@ianwieds]! - `workkit tower` (and `npm run tower` in the checkout) starts the whole tower - the JSON API and the dashboard together, replacing any previous instance on their ports, one interrupt ending both - instead of the API alone.

### Fixed

- [#98](../../issues/98) [`690eea0`](../../commit/690eea0) Thanks [@ianwieds]! - The dashboard stopped bouncing to a sign-in gate it has no accounts for: the layout's gate-disarming key is spelled under the framework's current name for the settings blob, and a test pins the exact path.

## [0.19.3] - 2026-07-30

### Changed

- [#96](../../issues/96) [`3daa908`](../../commit/3daa908) Thanks [@ianwieds]! - The published dashboard asks for its token in a dialog instead of replacing the page: the shell stays and the unlock prompt opens over it, in the same modal the intake dialog uses, and a refused token re-presents it. The local tower-down notice is unchanged.

### Fixed

- [#89](../../issues/89) [`3daa908`](../../commit/3daa908) Thanks [@ianwieds]! - A locked dashboard on this machine says the tower is not connected and gives the two steps that fix it - start it, then a link pointing the page at it - in its body and its intake dialog, instead of asking for a token. The published prompt is unchanged.

## [0.19.2] - 2026-07-30

### Changed

- [#90](../../issues/90) [`bfad5eb`](../../commit/bfad5eb) Thanks [@ianwieds]! - `workkit setup` and `doctor` read as the handful of things they do: titled sections a blank line apart, color at a terminal and never in a log, and secrets lines naming the home repo as where the cloud brief runs and lands. `update --auto` is unchanged.

## [0.19.1] - 2026-07-30

### Fixed

- [#91](../../issues/91) [`e81956c`](../../commit/e81956c) Thanks [@ianwieds]! - The cloud brief runs on your home repo, not on this distributed one: setup seeds the workflow and the code it runs there and puts the two secrets on it, the Discussion is posted with the workflow's built-in token, and `doctor` warns when that seeded runner falls behind.

## [0.19.0] - 2026-07-30

### Added

- [#88](../../issues/88) [`eb3d1aa`](../../commit/eb3d1aa) Thanks [@ianwieds]! - `workkit setup` wires the cloud brief's secrets: it offers to mint the Claude token straight into the repo secret, sets the home token and the home slug from what the machine already knows, and re-offers a token past eleven months. `doctor` reports all three; the daily `update --auto` only warns.

## [0.18.0] - 2026-07-30

### Added

- [#82](../../issues/82) [`0ed5530`](../../commit/0ed5530) Thanks [@ianwieds]! - The morning brief runs in the cloud: the 9am job triggers a GitHub Actions workflow that composes and publishes it from a runner, and only a dispatch that cannot be made brings the brief back to the laptop, so a closed lid no longer means a quiet morning.

## [0.17.0] - 2026-07-30

### Changed

- [#85](../../issues/85) [`5c19f8e`](../../commit/5c19f8e) Thanks [@ianwieds]! - `workkit setup` publishes the dashboard before it exits whenever the switch ends on, freshly answered or already true, and a fresh yes is asked one follow-up for the custom domain, so the first site carries its CNAME.
- [#86](../../issues/86) [`1480da2`](../../commit/1480da2) Thanks [@ianwieds]! - The 9am brief publishes as a `brief: <date>` Discussion on the home repo carrying the upstream version it covered, and the news cursor is read back off that line instead of `~/.workkit/.cache.json`, so the job can run from anywhere; a runner that finds today's brief already posted skips it.

## [0.16.0] - 2026-07-29

### Changed

- [#84](../../issues/84) [`adfbdec`](../../commit/adfbdec) Thanks [@ianwieds]! - An interactive `workkit setup` asks whether to publish the dashboard to GitHub Pages and records the answer, so going live no longer means knowing to hand-edit a file; `site.publish` seeds as null, the unanswered state, and `true` or `false` is never asked again.

## [0.15.0] - 2026-07-29

### Changed

- [#81](../../issues/81) [`676d1e0`](../../commit/676d1e0) Thanks [@ianwieds]! - The published site bakes no data and works like the local one: a GitHub token in the browser unlocks Overview, Board and Brief off-machine, reads them and moves and files issues too; Crew, Usage and Health are local only. `site.board`, the board snapshot and `workflow/site-data.js` are gone.

## [0.14.0] - 2026-07-29

### Changed

- [#80](../../issues/80) [`737c8c4`](../../commit/737c8c4) Thanks [@ianwieds]! - The machine's `~/.workkit` splits by who writes each file: `settings.json` is hand-edited and holds one nested `site` key (`repo`, the new all-or-nothing `publish` switch, `url`), `.repos.json` carries the roster and the declines, and `.cache.json` carries the GitHub node ids and the upstream-news cursor.

## [0.13.1] - 2026-07-29

### Fixed

- [#73](../../issues/73) [`6fc484d`](../../commit/6fc484d) Thanks [@ianwieds]! - The daily job makes its own log directory, so a home without `~/Library/Logs` no longer fails the run at its first append.
- [#75](../../issues/75) [`6fc484d`](../../commit/6fc484d) Thanks [@ianwieds]! - Only a real heal from a real workkit checkout writes the engine's address at `~/.claude/workkit`: a `--state` probe and a fixture copy leave the machine's own address alone, and `workkit setup|update` asks for that step by name with `standards.sh --engine-link`.
- [#78](../../issues/78) [`6fc484d`](../../commit/6fc484d) Thanks [@ianwieds]! - Setup's dependency install verifies its outcome and runs once more when the workspace bins are still unlinked, which is what npm's own linking needs on a fresh tower clone.

### Changed

- [#74](../../issues/74) [`6fc484d`](../../commit/6fc484d) Thanks [@ianwieds]! - The issue-guard scrub covers the GraphQL door: a `gh api graphql` call carrying a discussion or issue mutation gets the same env-value and token-shape scan, body file included, while queries stay unblocked.

## [0.13.0] - 2026-07-29

### Changed

- [#79](../../issues/79) [`ff72baa`](../../commit/ff72baa) Thanks [@ianwieds]! - The site options (`site.url`, `site.board`) moved to `~/.workkit/settings.json`, and the tower clone carries no `.workkit/` at all: it is engine territory, never hand-edited, so a capture made outside every project is filed straight onto the home repo as a `status:inbox` issue and the board discovers the clone by path.

## [0.12.0] - 2026-07-29

### Changed

- [#77](../../issues/77) [`a7e5828`](../../commit/a7e5828) Thanks [@ianwieds]! - `~/.workkit` is a plain folder again, and the one git repo in the global layer is `~/.workkit/tower` - the home repo, seeded from this kit's `tower/app` as a real site project. Its `config/workkit.json` holds the site options, its inbox takes user-level captures, and the dashboard publishes to `gh-pages`.

## [0.11.0] - 2026-07-28

### Changed

- [#40](../../issues/40) [`502886f`](../../commit/502886f) Thanks [@ianwieds]! - The global layer is `~/.workkit` and one optional home repo: the engine keeps a self-maintaining roster the tower reads instead of walking a filesystem root, and the summaries step's local file path is gone - a generated record never lives as a file.
- [#27](../../issues/27) [`502886f`](../../commit/502886f) Thanks [@ianwieds]! - The home repo is real: `workkit setup` creates the private `<login>/workkit` and converts `~/.workkit` into its clone in place, summaries publish as Discussions instead of skipping, the opted-in repos travel between machines as slugs in `workkit.json`, and the dashboard is built locally and served from the repo by GitHub Pages.

### Removed

- [#76](../../issues/76) [`502886f`](../../commit/502886f) Thanks [@ianwieds]! - The one-time migrations are out of the everyday runners: the label `migrations` map, the `.workflow/` → `.workkit/` rename, the old engine-link removal, the retirement of the 3am agent, and the news-mark move. A rename is applied once at rename time, not carried forward by standing code.

## [0.10.0] - 2026-07-28

### Added

- [#71](../../issues/71) [`a1fac9c`](../../commit/a1fac9c) Thanks [@ianwieds]! - One `workkit` command for onboarding, setup, and upkeep, with the standards hook's daily run keeping the machine's own installs current.

## [0.9.0] - 2026-07-28

### Changed

- [#68](../../issues/68) [`eab668c`](../../commit/eab668c) Thanks [@ianwieds]! - One daily cron instead of two: the 9am job now writes the nightly summaries first and then composes the brief, so the morning reads a record that already includes the day behind it; a summaries failure is logged and the brief still goes, and `jobs/install.sh` retires the old 3am agent.
- [#67](../../issues/67) [`eab668c`](../../commit/eab668c) Thanks [@ianwieds]! - Job state now lives under one directory, `~/.workkit/jobs/`, so the upstream-news mark no longer sits loose beside `settings.json`; a mark at the old path moves itself on the next run.

### Fixed

- [#59](../../issues/59) [`eab668c`](../../commit/eab668c) Thanks [@ianwieds]! - The `safety:issue-guard` hook now loads `.env` values from the repo root as well as the session's cwd, so a session in a subdirectory still matches them, and `safety:inbox-guard` now gates a Grep pointed at `.workkit/inbox.md`, leaving repo-wide searches open.
- [#63](../../issues/63) [`eab668c`](../../commit/eab668c) Thanks [@ianwieds]! - The `safety:vendor-guard` hook now treats `dist/` and `build/` as output only when they sit directly under a package root (the repo root or a directory holding a `package.json`), so a committed source tree like `src/test/suites/build/` is editable again while a package's real output still bounces.

## [0.8.0] - 2026-07-28

### Added

- [#58](../../issues/58) [`61867ee`](../../commit/61867ee) Thanks [@ianwieds]! - The `safety:commit-language` hook now also reads the subject line: it bounces a subject that is not Conventional Commits (`<type>(<scope>): <subject>`, lowercase start, 72 characters) or that carries a version number outside the `chore(release)` commit, with merge, revert and fixup subjects exempt.

### Fixed

- [#61](../../issues/61) [`61867ee`](../../commit/61867ee) Thanks [@ianwieds]! - The daily heal's stale-claim sweep now also moves a released issue from `status:building` back to `status:specced`, so an abandoned claim stops reading as in-flight work, and the tower Overview's "In flight" number counts a claim the way the brief does - an assignee or the `agent:working` label.

## [0.7.0] - 2026-07-28

### Added

- [#60](../../issues/60) [`b037acf`](../../commit/b037acf) Thanks [@ianwieds]! - A fifth pipeline state, `status:building`, marks in-flight work from build start to ship close; the tower board gains a Building column, and a missing or doubled status label now flags the daily heal instead of warning once a day.

## [0.6.0] - 2026-07-28

### Added

- [#39](../../issues/39) [`9e57693`](../../commit/9e57693) Thanks [@ianwieds]! - A 3am nightly job writes up the day that just ended: Claude samples the last 24 hours of session transcripts and commits, and its summary is filed in HQ as `summaries/daily/YYYY-MM-DD.md`, with a weekly rollup on Sundays and a monthly on the 1st.

## [0.5.0] - 2026-07-28

### Added

- [#13](../../issues/13) [`35bc848`](../../commit/35bc848) Thanks [@ianwieds]! - `wk.sh note "the thought"` captures a note from any shell in one line: the engine's new CLI walks up from the current directory and appends the bullet to the participating repo's `.workkit/inbox.md`, or to `~/.workkit/inbox.md` outside one, creating a missing inbox from the template.
- [#57](../../issues/57) [`35bc848`](../../commit/35bc848) Thanks [@ianwieds]! - Every repo is assumed public, so issue and PR text carries no secrets: the spec says it and the new `safety:issue-guard` hook blocks a `gh issue`/`gh pr` write whose outbound text holds a local `.env` value or a token-shaped string, naming the key or the kind and never the match.
- [#3](../../issues/3) [`35bc848`](../../commit/35bc848) Thanks [@ianwieds]! - The daily heal keeps a repo's `.gitignore` carrying the two entries every repo needs, `.DS_Store` and `.env`, appending only the ones nothing already covers.
- [#4](../../issues/4) [`35bc848`](../../commit/35bc848) Thanks [@ianwieds]! - `.workkit/inbox.md` is the owner's scratchpad: the new `safety:inbox-guard` hook blocks reading its contents outside a triage run, which the `workkit:triage` skill opens with a marker, while counting and appending stay free.
- [#51](../../issues/51) [`35bc848`](../../commit/35bc848) Thanks [@ianwieds]! - The tower app documents its FontAwesome Pro supply: the omega icon chain already resolves Pro once it is provided, so a new `tower/app/.env.example` carries the `OMEGA_FONTAWESOME_ROOT` line and the tower README names both supply routes.

## [0.4.0] - 2026-07-28

### Added

- [#46](../../issues/46) [`c10a0c6`](../../commit/c10a0c6) Thanks [@ianwieds]! - An agent's activity is one wordless glyph on the Crew and Overview pages: spinning green while its transcript moves, still and faint for the rest of the minute, gone once quieter than that, with how fresh it is beside it. A claimed `specced` Board card carries the still glyph too.
- [#50](../../issues/50) [`c10a0c6`](../../commit/c10a0c6) Thanks [@ianwieds]! - Clicking a crew card opens a dialog for that agent: its last tool call and when, model, effort, spend, uptime and transcript path. `/api/sessions` and `/api/telemetry` now carry the timestamps, the last tool call and the transcript paths it reads.
- [#56](../../issues/56) [`c10a0c6`](../../commit/c10a0c6) Thanks [@ianwieds]! - `.workkit/session.md` is read back at every session start by the new `docs:session` hook, so a compacted or restarted agent picks up its own task queue; past ~40 content lines it says the file is a queue, not a journal. The template and the manager instruction say the same.
- [#54](../../issues/54) [`c10a0c6`](../../commit/c10a0c6) Thanks [@ianwieds]! - `npm run brief` (`jobs/claude-daily.sh --now`) runs the daily brief on demand through the same pipeline, log file and notification, stamped `(manual)` and leaving the upstream-news mark for the 9am job.
- [#48](../../issues/48) [`c10a0c6`](../../commit/c10a0c6) Thanks [@ianwieds]! - A Board card is dragged between the status columns and the drop really relabels the issue, through a new validated `POST /api/issues/status` that removes the old label and adds the new one in one `gh issue edit`. The card moves at once and goes back if the write fails.

### Changed

- [#47](../../issues/47) [`c10a0c6`](../../commit/c10a0c6) Thanks [@ianwieds]! - The Crew page reads as a chart: each connector flows the way it runs from parent to child, each tree is headed by its repo, every card wears its role as an icon, and the finished subagents moved to one page-global switch, off by default.
- [#52](../../issues/52) [`c10a0c6`](../../commit/c10a0c6) Thanks [@ianwieds]! - Issue anatomy gains the introduction rule: the first mention of an outside project or repo, in a body or a comment, carries a link and a one-line description of what it is. The triage and feature skills point at it.
- [#26](../../issues/26) [`c10a0c6`](../../commit/c10a0c6) Thanks [@ianwieds]! - The tower dashboard knows whether it has a tower to read: a published build with no `?api=` or `window.TOWER_API` override arms no feeds and makes no requests, drawing one muted line in place of its data, and the intake dialog opens inert carrying the same sentence.

### Fixed

- [#42](../../issues/42) [`c10a0c6`](../../commit/c10a0c6) Thanks [@ianwieds]! - Two tower nits: an issue list keeps its list semantics, the button role moved off the `<li>` onto an inner element, and the chrome is drawn in two pieces so a poll refreshes the stamp without rebuilding the repo `<select>` - a dropdown open mid-poll stays open.
- [#49](../../issues/49) [`c10a0c6`](../../commit/c10a0c6) Thanks [@ianwieds]! - Three tower nits: a session's cache column reads green for a cache read and red for a miss, the Board's clear-filter button is always there instead of appearing with the first filter, and a Board column's title sits clear of the rule under it.

## [0.3.0] - 2026-07-27

### Added

- [#18](../../issues/18) [`8990452`](../../commit/8990452) Thanks [@ianwieds]! - Two warn-only manager hooks: `manager:spawn-guard` flags a crew spawn carrying a hand-passed model and an advisor spawn from a frontier session; `manager:close-guard` flags a frontier session that did the bulk editing itself and worker output that ended the turn unreviewed. Neither blocks.
- [#37](../../issues/37) [`8990452`](../../commit/8990452) Thanks [@ianwieds]! - The 9am brief carries upstream Claude Code news: `jobs/cc-news.js` reads the raw CHANGELOG and appends every entry newer than the last brief as a topic-grouped `CC NEWS` block; the digest judges what could break or improve the kit. A network failure skips silently.

### Changed

- [#45](../../issues/45) [`85ac0cb`](../../commit/85ac0cb) Thanks [@ianwieds]! - The tower drops its local copies of four pieces OMEGA now ships: the markdown renderer and the refresh-in-place primitives come from `@omega.js/client`, the chart helpers from the web core layer, and the tone badges, the interactive affordance and the crew org chart's connectors from the framework's stylesheets.

## [0.2.0] - 2026-07-27

### Added

- [#36](../../issues/36) [`816ef81`](../../commit/816ef81) Thanks [@ianwieds]! - The 9am daily brief arrives as `jobs/`: `brief-payload.js` composes the tower's brief without the tower, `claude-daily.sh` sends it headless and notifies with the headline, and `install.sh` loads the LaunchAgent for this checkout.
- [#24](../../issues/24) [`2c3e6d4`](../../commit/2c3e6d4) Thanks [@ianwieds]! - A unit suite over the tower dashboard's browser JavaScript: `tests/tower/app.test.js` imports the pure libs under Node and covers the repo-selection narrowing, the formatting edges, and the crew tree.
- [#20](../../issues/20) [`6f84b77`](../../commit/6f84b77) Thanks [@ianwieds]! - Tower v2, mission control: the API splits to `tower/api/` and serves JSON only, the dashboard becomes an OMEGA app on 4300 with six pages, and new telemetry and brief endpoints add token accounting, subagent attribution, and the daily brief. CORS on the existing allowlist lets the two halves talk.
- [#17](../../issues/17) [`0783c2a`](../../commit/0783c2a) Thanks [@ianwieds]! - The tower: a one-page dashboard serving the cross-repo issue board, live Claude sessions, per-repo health tiles, and an intake box that files an inbox issue.
- (no issue) - Extracted from the dotfiles: the hook groups, class agents, workflow skills, and the engine (dotfiles issue #23).

### Changed

- [#44](../../issues/44) [`c1042c5`](../../commit/c1042c5) Thanks [@ianwieds]! - The tower app is a full OMEGA-style project: the manage cycle runs to convergence at `tower/app`, generating the agent-docs chain and its run state, with deploy-facing surfaces deliberately absent for an embedded localhost dashboard.
- [#16](../../issues/16) [`b2e3702`](../../commit/b2e3702) Thanks [@ianwieds]! - The three tellings collapse to one: `docs/project-state.md` is the only normative text, AGENTS.md keeps architecture and points at the spec, and the README keeps the human summary and its charts. A rule change now touches one file.
- [#35](../../issues/35) [`77f0ec9`](../../commit/77f0ec9) Thanks [@ianwieds]! - Models and crew classes are drawn as coloured badges everywhere they appear, and the Usage charts use the same colours; every clickable issue card warms and lifts under the pointer and settles on press.
- [#34](../../issues/34) [`77f0ec9`](../../commit/77f0ec9) Thanks [@ianwieds]! - The Overview's lists stop at five with a line to the page holding the rest, health is ranked worst-first, the queue by status is a doughnut, and the panel links carry no underline.
- [#33](../../issues/33) [`77f0ec9`](../../commit/77f0ec9) Thanks [@ianwieds]! - Every board card is one size: the title clamps to two lines, the repo line truncates, and the chips stay on one row. The whole of all three is in the dialog the card opens.
- [#30](../../issues/30) [`77f0ec9`](../../commit/77f0ec9) Thanks [@ianwieds]! - A Crew root card is titled `repo/chat` and a subagent card leads with its class, demoting the agent id to the muted line under it.
- [#31](../../issues/31) [`77f0ec9`](../../commit/77f0ec9) Thanks [@ianwieds]! - Clicking an issue anywhere on the tower opens it in a dialog - status, chips, the body rendered, holder, dates and comment count - instead of leaving for GitHub. The box-with-arrow button is the only thing that does, in a new tab.
- [#32](../../issues/32) [`77f0ec9`](../../commit/77f0ec9) Thanks [@ianwieds]! - Tower pages refresh in place: a first paint shows a spinner naming the read, a poll that changed nothing writes nothing, and a failed refresh keeps the last good answer on screen instead of clearing the page.
- [#29](../../issues/29) [`77f0ec9`](../../commit/77f0ec9) Thanks [@ianwieds]! - The Crew page draws a real org chart: a trunk from each session down to a bus, a moving line into every working subagent, and the same tree on its side under 768px.
- [#22](../../issues/22) [`2c3e6d4`](../../commit/2c3e6d4) Thanks [@ianwieds]! - The tower's page modules read the one shape `/api/telemetry` defines and nothing else: the Usage page draws the endpoint's aggregates or says it has none, and the issue chips the Board and the Brief both draw come from one helper.
- [#23](../../issues/23) [`2c3e6d4`](../../commit/2c3e6d4) Thanks [@ianwieds]! - The Brief page reads `/api/brief` through the page runtime's feed table, so the poll cadence and the Refresh button are the same ones every other page uses.
- (no issue) - Shipped content carries no personal identifiers, enforced by the portability tests, and the engine's address is `~/.claude/workkit`, maintained by the standards heal itself; hooks resolve the engine relative to their own location.
- (no issue) - The crew map in `docs/pipeline.md` names each agent's resolved model and effort tier, and the repo is healed to its own standard (labels, issue forms, branch protection).
- [#7](../../issues/7) [`3eed629`](../../commit/3eed629) Thanks [@ianwieds]! - The v4 state model: statuses are `inbox` and `specced` (plus the `blocked`/`parked` side pockets), the issue body's plan section is `## Spec`, `agent:ok` grants the whole pipeline, assignees are claims, and the heal migrates retired labels on every participating repo.
- [#6](../../issues/6) [`3eed629`](../../commit/3eed629) Thanks [@ianwieds]! - The pipeline and crew charts are rebuilt in a simpler grammar and live in the README; `docs/pipeline.md` is retired.
- [#5](../../issues/5) [`7ec313e`](../../commit/7ec313e) Thanks [@ianwieds]! - The workflow/reload-guard hook says once, mid-session, when the kit's agents, skills, or hook wiring changed after loading - the case `/reload-plugins` exists for.
- [#9](../../issues/9) [`7ec313e`](../../commit/7ec313e) Thanks [@ianwieds]! - CHANGELOG format is enforced in CI: the heal vendors the linter into each repo's `.github/` and the seeded checks workflow lints the `[Unreleased]` section, so every maintainer hits the same gate.
- [#14](../../issues/14) [`7ec313e`](../../commit/7ec313e) Thanks [@ianwieds]! - The spec doc renumbers to v4, matching the shipped state model.
- [#1](../../issues/1) [`1dbbdc0`](../../commit/1dbbdc0) Thanks [@ianwieds]! - The docs:state-check hook caches only silence: a non-zero inbox count is re-verified every session, so a drained inbox goes quiet immediately.
- [#2](../../issues/2) [`1dbbdc0`](../../commit/1dbbdc0) Thanks [@ianwieds]! - The daily heal asserts the hook layer is alive: every wired hook resolves, is executable, and parses, and missing tools are named loudly.
- [#8](../../issues/8) [`1dbbdc0`](../../commit/1dbbdc0) Thanks [@ianwieds]! - Agent claims carry the `agent:working` label; the heal releases a claim idle for 24 hours (label, assignee, and a comment naming the sweep).
- [#11](../../issues/11) [`1dbbdc0`](../../commit/1dbbdc0) Thanks [@ianwieds]! - The commit gate requires a staged CHANGELOG entry on any commit whose message closes an issue.
- [#12](../../issues/12) [`1dbbdc0`](../../commit/1dbbdc0) Thanks [@ianwieds]! - The whats-next digest orders eligible work blockers first, then bugs, shared seams, and dependent features - the order autonomy will use.
- [#15](../../issues/15) [`3e1f89d`](../../commit/3e1f89d) Thanks [@ianwieds]! - Heal bookkeeping commits (the version stamp, the current vendored linter) skip the commit gate's review and new-file checks; tests still run.

### Fixed

- [#43](../../issues/43) [`c2d4c3b`](../../commit/c2d4c3b) Thanks [@ianwieds]! - The tower's runtime-stamped classes move into the `omega-` namespace so a production `omega build` keeps their styles, and the issue dialog's external-link icon becomes the Font Awesome glyph.
- [#38](../../issues/38) [`77f0ec9`](../../commit/77f0ec9) Thanks [@ianwieds]! - `tower/README.md` no longer documents a `TOWER_ROOT` environment variable; nothing reads it, and the roster root is a library option.
- [#25](../../issues/25) [`2c3e6d4`](../../commit/2c3e6d4) Thanks [@ianwieds]! - The Crew page draws only the subagents still working: the API stamps each one `working` or `done` from the same idle window a session's state uses, and the finished ones collapse into one expandable count per session.
- [#21](../../issues/21) [`2c3e6d4`](../../commit/2c3e6d4) Thanks [@ianwieds]! - The telemetry read cache is pruned to the transcripts each collection pass named, so a long-running tower forgets the sessions that ended instead of holding their read state forever.

---

## Contributors

- [@ianwieds]

[@ianwieds]: https://github.com/ianwieds
