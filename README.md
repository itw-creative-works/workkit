<p align="center"><img src="docs/assets/hero.gif" width="640" alt="An issue card moves across a board from Inbox through Specced, Building and QA to Complete, ending on a Shipped v1.4.0 note"></p>

<h1 align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/mark-dark.svg"><img src="docs/assets/mark.svg" height="28" alt=""></picture> workkit</h1>

<p align="center">Workkit is an agent orchestration and issue pipeline workflow system. Each issue is specced, built, reviewed &amp; tested by an agent crew.</p>

- workkit is a plugin for [Claude Code](https://code.claude.com/docs/en/overview), Anthropic's coding agent for the terminal.

## Install

- You need git, the GitHub CLI, Node.js and Claude Code ([Requirements](#requirements)).

1. Add the workkit marketplace:

   ```sh
   claude plugin marketplace add ITW-Creative-Works/workkit
   ```

2. Install the plugin:

   ```sh
   claude plugin install workkit@workkit
   ```

3. Start Claude Code in any folder:

   ```sh
   claude
   ```

4. Answer the setup questions Claude asks you in chat.
5. Enter the sign-in code Claude gives you on the GitHub page that opens.
6. Install the [workkit-agent App](https://github.com/apps/workkit-agent) on your GitHub account or org, on the repos you use workkit in.

- If setup prints a line to add to your PATH, add it the way it says.
- Run `claude setup-token` when Claude asks. The 9am brief is always written in the cloud, so everyone needs it ([docs/setup.md](docs/setup.md#what-setup-does), step 11).
- Tired of the prompt on `gh issue` commands? Add `Bash(gh issue *)` to `permissions.allow` in `~/.claude/settings.json`.
- To work on workkit itself, install from a clone instead ([docs/setup.md § Install](docs/setup.md#install)).
- Check your setup any time with `workkit doctor`; `workkit help` lists every command, and `workkit <command> --help` shows one.
- What setup does, step by step: [docs/setup.md](docs/setup.md).

## First use

- Turn workkit on in a project of yours, then open Claude Code there:

```sh
cd <your-project> && workkit enable
claude
```

- That commits one line, `{ "enabled": true }`, to the project's `.workkit/settings.json`.
- Want workkit everywhere, with nothing to remember? Put `"autoEnable": true` in `~/.workkit/settings.json`, and it sets itself up in every repo the first time Claude works there, a brand-new folder included. In another person's repo Claude still asks first, and `workkit decline` keeps it out of any repo for good.
- Every other setting has a default you can override: [docs/setup.md § Opting a repo in](docs/setup.md#opting-a-repo-in).
- workkit also keeps the project's CI file, `.github/workflows/workkit-checks.yml`, so do not edit it. Every file workkit writes there starts with `workkit-`, and Claude is blocked from editing one.
  - Your own CI steps go in `.workkit/settings.json` instead ([docs/project-state.md § The system works without the harness](docs/project-state.md#the-system-works-without-the-harness)).
  - To run your tests on Windows too, add `"ci": { "windows": true }` there.
- Type `/workkit:status` to see the open issues and what each one waits on.
- No issues yet? Tell Claude what you want built, and it files the first one.
- Then type `work on #12`, with a real issue number.
  - Claude makes sure the issue has a spec, and writes one if not, asking you the decisions that are yours.
  - Then it builds the change with tests, has it reviewed, and leaves it in your working tree for you to try.
- When you are happy, say `ship`.

## How it works

- Every piece of work travels one road, and each stop is a label on its GitHub issue (`status:inbox`, `status:specced`, and so on).

1. **Capture.** An idea becomes an issue: from an issue form, a chat note, or `workkit note "the thought"` in any shell. It lands in the inbox.
2. **Triage.** `/workkit:triage` routes each new issue: shape it now, keep it for later, or close it.
3. **Spec.** Each issue joins the batch of work it will be built in, and Claude writes its Spec there: how it gets built. Once it is written the issue is specced, and your go on its batch accepts its Spec and starts the build, unless you marked the issue `agent:ok`.
   - Claude asks you the decisions that are yours, as many as the `decisions.ask` setting says, and lists the ones you would notice before your go ([docs/project-state.md § Who decides](docs/project-state.md#who-decides)).
4. **Build.** Your chat acts as a manager. It hands the work to helper agents: one writes the code, one writes the tests, and a third checks both without seeing how they were made.
5. **Check.** The finished work waits in the tree until you say `commit`. A commit before your check carries it as code only; your check, trying it and saying it is good, is what lets it ship.
6. **Ship.** The flow is commit, push, release (the version and its publish), then deploy. Say `ship` (or `release`, or `deploy`) for all of it at once: Claude writes the changelog entry, then one `workkit ship` command commits, pushes, waits for CI, releases, publishes, closes the issue and deploys. Each step runs only where your repo has it, and a step already done is skipped.
   - Each reply in a repo with something left to ship, build or plan ends on a `Next:` line naming the first step still pending, worked out from the repo itself, and the steps after it: the ship's steps first, then the next batch to build, else a batch to plan from the open issues no batch holds yet, starting from the high priority ones. It is a nudge; your word decides each step.
   - A yes to Claude's own question opens that step too.
   - In a cloud session, on a work branch, or when you say `pr`, it all goes through one pull request the same command merges.
   - Say `commit`, `commit and push` or `push` for the same command stopped at that step, with no release, and `ship, no deploy` for all of it but the deploy.
   - Your repo can run its own commands before or after any step (`hooks` in its `.workkit/settings.json`, [docs/project-state.md](docs/project-state.md)).

- Ask for more at any time, even mid-build: each ask travels this road on its own, its issues joining a running batch or a later one, each Spec shown to you before it builds.
- Each piece of work keeps its notes and its batches in its own folder, named in plain words (`harness`), which one chat holds at a time.
  - Two chats on unrelated work never share them, and a new chat picks up where the last one left off: at its first edit or new issue it takes a free folder that fits the work or starts one, and tells you which in one line. A chat you open again has the folder it held, and one you fork takes the folder of the chat it came from.
- Hooks guard each step on their own.
  - For example, no code commits until the full test suite has passed on exactly what is being committed.
- A repo that has not turned workkit on gets none of its hooks.
- Once a day workkit clears its own leftovers from your machine in the background, never anything still in use.
- The rules for every stop: [docs/project-state.md](docs/project-state.md). What each hook does: [docs/hooks.md](docs/hooks.md).

## Seeing your board

- The dashboard shows the board of every repo in one place.
- Pick any of three ways to open it, and switch any time.

- **The central copy.** Open <https://itw-creative-works.github.io/workkit/> and paste a GitHub token once.
- **The local tower.** Run `workkit tower`. It also shows the running agents, token spend and repo health.
- **Your own published copy.** Run `workkit publish` to put it on your home repo's GitHub Pages, for a custom domain.

- What each one needs: [docs/setup.md](docs/setup.md#three-ways-to-see-your-board).

## What is inside

| Part | Count | What it does |
|---|---|---|
| [Hooks](docs/hooks.md) | 42 | Run by themselves: at a chat's first message, before edits, commits and pushes, and when a reply ends. Thirty-two run inside Claude Code as one module; ten guards run in the `gh` shim, the `git` shim, git's own commit and push hooks and npm's script shell |
| [Agents](docs/agents.md) | 5 | The crew your chat delegates to, each briefed from a role template in [`briefs/`](briefs/) |
| Skills | 8 | Procedures Claude follows when your words match, or when you type `/workkit:<name>` |
| [Dashboard](tower/README.md) | 7 pages | `workkit tower` opens a local view of every board, the running agents, token spend, and repo health |
| [Daily brief](jobs/README.md) | 1 job | A 9am summary of every repo, posted as a GitHub Discussion on your home repo |
| [Test runner](packages/core/README.md) | 1 package | `workkit-core` on npm: install it with `npm i -D workkit-core`, set your test script to `workkit test`, and `npm test` runs every suite in parallel and ends on one totals line. A long run can go to [Claude's cloud sessions](docs/tests.md#a-run-in-the-cloud) instead of keeping your computer busy: `workkit setup --cloud-tests` sets it up |

### Skills

- `workkit:feature` · `workkit:interview` · `workkit:diagnose` · `workkit:review` · `workkit:triage` · `workkit:status` · `workkit:checkpoint` · `workkit:ship`.
- Each is one `SKILL.md` of bullets.

## Requirements

- git (on Windows, Git for Windows)
- the GitHub CLI (`gh`), signed in with `gh auth login`
- Node.js 22.22 or newer, with npm, first on your PATH
- Claude Code (`claude`) 2.1.328 or newer

- It runs on macOS, Linux and Windows.
  - Your Mac or Windows machine starts the 9am brief. The brief itself is always written in the cloud.

## Docs

- [docs/setup.md](docs/setup.md): every install option, what setup does step by step, and the folder layout
- [docs/project-state.md](docs/project-state.md): the rules: labels, capture and triage, specs, the proof, shipping
- [docs/agents.md](docs/agents.md): the crew, how big a crew each job gets, and how work is handed to it
- [docs/hooks.md](docs/hooks.md): what each hook does, when it fires, and where it stands down
- [docs/tests.md](docs/tests.md): what a test must be worth and may cost, the shape every repo's test runner keeps, and long test runs, in the cloud and on GitHub
- [workflow/README.md](workflow/README.md): the engine behind the `workkit` command
- [AGENTS.md](AGENTS.md): the architecture, for agent sessions

## License

- [Functional Source License, Version 1.1, MIT Future License](LICENSE.md) (FSL-1.1-MIT).
- Use it, change it, share it, and run it inside your own work freely.
- Do not offer it as a competing product or service.
- Each release becomes MIT two years after it ships.
