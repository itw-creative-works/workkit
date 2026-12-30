# Provisioning a remote session

- How a cloud or headless Claude Code session comes up to the same standard as the machine you work on.
- The short answer: nothing personal syncs by itself.
  - Everything that travels, travels through git.
  - The pieces that cannot travel are few and known.

## What travels on its own

- A remote session is a claude.ai/code cloud environment, or a headless run on a CI runner.
- It receives, with no help:
  - The repo it opened: `AGENTS.md`, the repo's own `.claude/` directory, and a committed `.mcp.json`.
  - Plugins declared in the repo's `.claude/settings.json`, auto-installed from their marketplace.
    - This holds when the marketplace source is one the session can reach.
  - Organization-managed settings, fetched from Anthropic's servers.
- What never travels on its own: user-level `~/.claude` (personal skills, hooks, output styles, agents, user settings).
  - There is no user-config sync.
  - The documented pattern is to keep that content in a git repo and provision from it.

## The recipe

1. **Keep the personal harness in git.**
   - A dotfiles-style repo owning the `~/.claude` content is the artifact that travels.
     - An idempotent setup script symlinks it into place.
   - `~/.claude` itself is symlinks plus generated state. Never copy it wholesale.
2. **Give the cloud environment a setup script.**
   - A claude.ai/code environment runs its setup script once, as root, before the first session.
   - Point it at a bootstrap in the personal repo.
     - The bootstrap clones, runs the same setup module the machine uses, and clones and registers the plugin repos.
   - Session-time work (a dependency install per session) belongs in a SessionStart hook instead, gated on `CLAUDE_CODE_REMOTE`.
3. **Register plugin marketplaces by source the session can reach.**
   - A marketplace registered as a local directory path resolves only on the machine that registered it.
   - A github source works everywhere.
     - Against a private repo it needs the session's GitHub token to read; a public repo drops even that.
4. **Secrets ride as environment secrets, never files.**
   - The proven pair from this kit's own cloud job (`jobs/README.md`):
     - `CLAUDE_CODE_OAUTH_TOKEN` for the model;
     - a scoped GitHub token for the board.
   - MCP upstreams that call remote APIs add their keys the same way.
   - The bot identity needs no secret: `workkit-agent[bot]` does not act in a session.
     - The session's GitHub proxy signs every call as the account.
     - The kit's `gh` calls run as the account through REST ([gh in a session](#gh-in-a-session)).

## What cannot travel, and its cloud twin

| Machine piece | Why it stays | The cloud twin |
|---|---|---|
| launchd / Task Scheduler schedules | machine-global schedulers | a GitHub Actions cron (the daily brief already runs this way) |
| Browser and Electron MCP upstreams | need a local process to attach to | none: scope the session's work away from them |
| Session transcripts and local git history | this machine's private state | none, by construction: the nightly summaries name that skip |
| Keychain auth | OS secret store | the environment secrets above |
| Desktop notifiers, keep-awake | no display, nothing to keep awake | degrade to no-ops |

## gh in a session

- A cloud session reaches GitHub only through its proxy.
  - The proxy signs every request as the account the session belongs to.
  - It serves REST on the session's own repos alone.
  - GraphQL answers 403, and another repo answers 403 until the session attaches it.
- **What works.** The `gh` shim (`workflow/identity/gh`, linked by `workkit setup --cloud`) serves the kit's verbs through REST.
  - These verbs become `gh api repos/<owner>/<repo>/...` calls, printed in gh's own shape:
    - `issue list|view|edit|comment|close|create`, `label list|create|edit` and `auth status` (`workflow/identity/rest.js`);
    - `pr create|list|view|checks|merge` (`rest-pr.js` beside it);
    - `release view` (`rest-release.js`).
  - The kit's one GraphQL read is served too: the issues read (`issuesReadArgv` in `hooks/mods/gh.js`), which every caller of `readIssues` there makes: the guards, `workkit batch`'s catch-up, and every caller of `ghIssues` (`workflow/public/lib.js`).
    - `rest.js` reads the query back (`issuesQueryOf`) and makes one `gh api repos/<owner>/<repo>/issues/<n>` per number, each its own bounded child (`WORKKIT_GH_TIMEOUT`, `GH_TIMEOUT_MS` by default), plus the first page of each issue's comments route (100, as GraphQL's first page) when `comments` is asked and it has some. The kit reads an issue with more again by `gh issue view`, as on a machine.
    - At most `READS_AT_ONCE` (16, `hooks/mods/gh.js`) issues are read at once, the next started as one ends: a wider fan-out from one process measured slower on a Mac.
    - So a read of 100 issues runs in seven waves, and the kit's bounded callers (`boundedRead` in `workflow/public/lib.js`: `workkit batch`'s catch-up, and every caller of `ghIssues`) bound an issues read in a cloud session by all seven, two reads per issue, `issuesReadBound`: 70 seconds, against 5 on a machine.
    - It prints GraphQL's answer shape: `{ data: { repository: { i0: {...}, ... } } }`, each field made from REST's issue by `ISSUE_READ_FIELDS`, the one table of the fields, a merged pull request's state `MERGED`.
    - An issue that is not there, REST's 404 or a deleted one's 410 Gone, is that alias null beside a `NOT_FOUND` error naming its path, the line `gh: Could not resolve to an issue or pull request with the number of <n>.` on stderr and exit 1, as gh answers a missing issue, the rest still read.
    - Any other refusal is relayed whole, its stderr and exit, so every issue of the read is unread with the proxy's cause.
    - gh's `{owner}`/`{repo}` placeholders name the shim's repo. Any other GraphQL query runs the real gh.
  - So the hooks, the heal, `workkit note` and the skills run unchanged, the ship's PR path included.
    - A cloud session is always on its own `claude/<name>` branch, so `workkit ship` takes the branch path: its `push` pushes that branch, and its `merge` stage opens the PR through `pr list` and `pr create`, waits for the PR's run, and merges it with `pr merge --merge --delete-branch`.
    - After the merge the session fast-forwards its own branch to the default branch (`git pull --ff-only origin <default>`), so a second ship pushes there again.
  - `gh api` on a REST route works as it does anywhere.
    - So the look for issues out of the format that a chat's first message starts, one page of the repo's issues over REST, runs there too ([`hooks.md`](hooks.md) § `docs:state-check`).
  - A session's built-in GitHub tools file and edit issues around `gh`, so one that names a repo with workkit is refused and sent back to `gh issue create` or `gh issue edit` ([`hooks.md`](hooks.md) § `safety:spec-guard`).
  - Every verb the shim passes to the real gh gets the clone's repo as `GH_REPO`.
    - So `repos/{owner}/{repo}` placeholders and `gh run list` name the clone's repo, whatever host its proxy origin names.
- **The pr verbs.** Every one takes `--repo`/`-R`.
  - `pr create` takes `--title`/`-t` and `--body`/`-b` or `--body-file`/`-F`, both required.
    - It also takes `--base`/`-B` (the repo's default branch when absent) and `--head`/`-H` (the current branch).
    - It prints the new PR's URL.
  - `pr list` takes `--head`/`-H`, `--base`/`-B`, `--state`/`-s`, `--limit`/`-L` and `--json`.
    - `--state` is `open` (the default), `closed`, `merged` or `all`.
  - `pr view`, `pr checks` and `pr merge` name their PR by number, `#N`, URL or branch.
    - When none is named, it is the current branch's open PR (a detached HEAD is refused).
  - `pr view` takes `--json`.
  - `pr checks` prints the head commit's check runs and statuses, one line each.
    - It exits 1 on a failed one and 8 on a pending one, as gh does.
    - With `--watch` it reads again every `--interval`/`-i` seconds (10 when absent) until none is pending.
  - `pr merge` takes exactly one of `--merge`/`-m`, `--squash`/`-s` and `--rebase`/`-r`.
    - It also takes `--subject`/`-t`, `--body`/`-b` or `--body-file`/`-F`, and `--delete-branch`/`-d`.
    - `--delete-branch` deletes the remote branch after the merge (a fork's branch is left, as gh leaves it).
    - The proxy refuses that delete, so the merge stands and one line says so: `gh: merged #<n>; branch <name> left, this cloud session cannot delete branches`.
    - Local branches are left alone either way.
  - The pr `--json` fields served: `baseRefName`, `headRefName`, `headRefOid`, `isDraft`, `mergeCommit`, `mergedAt`, `number`, `state`, `title`, `url`.
- **The release verbs.** `release view [<tag>]` reads the latest release when no tag is named.
  - When there is none, it is gh's `release not found`.
  - It takes `--json` with `body`, `createdAt`, `isDraft`, `isPrerelease`, `name`, `publishedAt`, `tagName`, `targetCommitish`, `url`.
  - It takes `--jq`/`-q` as one `.field` path naming a `--json` field.
  - The proxy refuses every release write, so `release create` stops before any call with this line:
    - `gh: a cloud session cannot create a release (the proxy refuses release writes); CI's release job makes it when the release commit reaches the default branch`.
  - No ship needs it: the repo's `workkit-checks.yml` `release` job makes every release.
    - The ship's `release` stage waits for it through `release view`, the same in a cloud session as on a machine.
- **What does not.** Any other verb or subcommand (`gh repo view`, `gh pr edit`, `gh release list`) runs the real gh.
  - So does any `-h`/`--help` left on (its last not `false`, `0` or `f`, as gh reads it).
  - A served subcommand is served under gh's own alias of it too (`issue new`, `pr ls`, `release new`).
  - So a GraphQL one, but the issues read above, answers the proxy's 403.
  - A field or flag of a served verb the shim does not serve (`--json blockedBy`, `--web`, `pr create --draft`) stops with a line naming it.
    - The status skill's query asks only fields the shim serves.
  - `issue list --search` goes through REST's search route, which the proxy may refuse.
- **Writes land as the account.** The proxy overwrites any other token.
  - So the shim fetches no `workkit-agent[bot]` token there, and every claim, label and comment posts as you.
- **The login check.** `workkit setup --cloud` and `workkit doctor` read the account with `gh api user` (`ghAccount` in `workflow/workkit/install.js`): signed in is an answer with a login and a numeric id, and any other answer warns ending on why the read gave none.
  - The shim's `auth status` answers that the same way.

## Git identity in a session

- A cloud session gives git the identity `Claude <noreply@anthropic.com>` by default.
  - In a repo whose `commit.attribution` is false, `safety:commit-attribution` refuses every commit that identity authors ([`hooks.md`](hooks.md) § `safety:commit-attribution`).
- So `workkit setup --cloud` and `workkit update` (`--auto` too) set it from the gh login's account: `gitIdentity` in `workflow/workkit/git-identity.js`.
  - `setup --cloud` runs it right after the gh login check; `update` right after the links.
  - The daily heal at a chat's first message runs `update --auto` in an enabled repo, so a session working in one has its identity set before its first commit.
  - An identity it leaves Claude or unset makes `update` exit 1, and that day's heal caches nothing, so the next chat's first message tries again the same day ([`hooks.md`](hooks.md) § `workflow:standards`). `setup --cloud` goes on to its next step and exits 0.
- **The read**, in the folder the command runs in, as a commit made there would see it:
  - `git config --get user.name` and `git config --get user.email`, every scope git reads;
  - `git var GIT_AUTHOR_IDENT` and `git var GIT_COMMITTER_IDENT`, the `GIT_AUTHOR_*` and `GIT_COMMITTER_*` variables included.
- **The person's already**: both values set and neither identity Claude (`claudeIdentity`). One skip line, `git identity: <name> <email>`; nothing is written and the account is not read.
- **Claude or unset**: either value empty, or either identity Claude.
  - The account is `gh api user`; its identity is the account's name (its login when the name is empty) and its GitHub noreply address, `<id>+<login>@users.noreply.github.com`.
    - GitHub links a commit carrying that address to the account, so the release's thanks credit the person, and no private address reaches public history.
  - It is written with `git config --global user.name` and `user.email`, then read again: one ok line, `git identity: set to <name> <email>, the GitHub account @<login> (it was <old>)`.
  - No account (the proxy not up yet, as in an environment's setup script): one warning ending on why the read gave none, gh's own reason or that it returned nothing, and nothing written.
  - Still Claude or unset after the write: one warning naming what outranks the global config, each `GIT_AUTHOR_*` or `GIT_COMMITTER_*` variable set, else the config file git names for the key still wrong.
  - A write git refuses: one warning carrying git's first stderr line.
- Off the cloud it reads, writes and prints nothing: a machine's identity is its person's own.
- It is idempotent: a second run reads the person's identity and writes nothing.

## The working precedent

- The daily brief is the existence proof: the identical `morning.js` runs headless on a GitHub Actions runner.
  - It has exactly two repo secrets and a synthetic `~/.workkit` built from what the home repo publishes.
  - It has no other machine state.
- Anything provisioned for a cloud session should hold itself to the same bar: tokens plus git, nothing copied off a machine.
