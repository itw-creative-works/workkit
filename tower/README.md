# The tower

- The workkit dashboard: mission control over everything the workflow system already knows.
  - It shows the cross-repo issue board, the live Claude crew and what it costs, per-repo health, and the daily brief.
- It carries two deliberate write paths:
  - the intake dialog, which files a `status:inbox` issue;
  - the Board's drag, which moves an issue between the status columns.
- That drag is gated where the spec gates it.
  - A move to Complete is refused unless the issue carries a comment whose line starts `Proof:`.
  - That is the same gate `safety:proof-guard` holds on the shell path.
  - One difference: a read the board cannot make refuses the move, where the hook stands down.
  - A move the issue format is asked for is refused the same way unless the issue is in it: the table of `docs/project-state.md` § Issue anatomy says which moves.
  - That is the gate `safety:spec-guard` holds there.
- A view, never a second store: remove the tower and nothing is lost.

- It is two processes.
  - `tower/api/` is a plain-Node JSON API with zero dependencies.
  - `tower/app/` is the dashboard, an OMEGA app that reads it.
- They are split because the framework owns the chrome (the shell, the sidebar, the routing, dark mode).
  - Hand-writing a second copy of all that was the thing v2 stopped doing.

## Run

- One command, both halves:

```sh
workkit tower    # the API on http://127.0.0.1:8693 + the dashboard on https://localhost:4300
```

- `npm run tower` from the checkout root is the same thing, and `npm start` is its alias: all of them run `tower/start.js`.
- Running it RESTARTS the tower.
  - Anything already listening on either port is a previous instance and is replaced, with a line saying so.
  - The ports belong to the tower, and a leftover server should never make the fresh one die on the address being in use.

- `tower/start.js` starts the API and the dashboard's dev server together.
  - Its first code is the kit's Node floor check (`workflow/lib/floor.js`): below the floor it prints the floor line on stderr, exits 1 and starts nothing.
  - One interrupt ends both, and either process ending takes the other with it.
  - A half has ended once its process exits and its last lines are read: its output to the end, or for at most a quarter second while a background child it left behind holds that output open, so such a half still takes the other with it at once.
  - A port's listeners and the end of one are `workflow/lib/ports.js`; a half's whole process tree is ended through `endTreeOf` (`workflow/lib/tree.js`), on Windows by its Windows ids.
- Each half can still be run alone (`node tower/api/server.js`, or `npm run dev` inside `tower/app`) when only one is wanted.

- It is QUIET THROUGH STARTUP: whoever typed the command asked for a dashboard, not for the framework's boot wall.
- It opens with `✓ starting the dashboard`, so the quiet is never a terminal with nothing on it.
- Both halves then run filtered to the lines that read like a problem:
  - error, warn, fail, fatal, exception, `EADDR`;
  - a missing module, binary, file or permission;
  - a signal, an `npm ERR!`, a port that was taken, stack frames;
  - plus every line carrying omega's own `omega: ` prefix, which is the framework speaking as itself;
  - and plus one `✓ dashboard at <url>` line once the app announces itself.
- That prefix is kept because a boot omega REFUSES is worded with none of those problem words.
  - Two examples: "the monorepo src-to-dist watch is not running", "dist is not built".
  - Without the prefix, the whole refusal, remedy included, was dropped.
  - The run then ended on a terminal that had said only that it was starting.
  - Its benign prefixed notes now ride in beside its refusals.
  - That is the price of taking the prefix at its word: one line each, against a swallowed refusal.
- The PHASE BOUNDARY for the app half is the first line omega tags `[web]` at column 0.
  - That is the tag it puts on everything it forwards from the web target.
  - Before it is the manage cycle nobody asked for.
  - After it is the dev server itself, its mkcert and asset lines, then the requests and rebuilds.
  - That is the running log of the thing the terminal is now watching.
  - The URL announce opens the phase too, whichever lands first; this is the fallback if that tagging ever changes.
  - The manage cycle's own bracketed lines (`[11ty] Wrote…`) are why the trigger is that one prefix rather than any bracket.
- The API half owns no port, so neither trigger applies and it stays filtered for its whole life.
- Across both phases a drop list takes out known-benign lines whose wording would otherwise read like a problem:
  - the macOS duplicate-library `objc` warning;
  - the omega manager's `Results:` summary when it says `0 failed`. One with real failures still prints.
- That URL is READ off the app's own line rather than composed.
  - It is matched at whatever port that line names, rather than the one the tower asked for.
  - The reason: neither is fixed. Omega serves https when a mkcert pair exists and plain http when it does not.
  - And it takes the next free port when its own is busy.
- A trigger line is judged in the phase it OPENS.
  - So the app's own URL line prints as itself, with the announce standing beside it.
- A half that ENDS before that announce never came up, so the run says which one did (`✖ the app half ended before the dashboard came up`).
  - It points at `npm run tower -- --verbose` for the rest of what it printed.
  - The reason: a filtered run has by definition shown less than the whole of it.
- A tower taken down from the outside after its announce is an ordinary shutdown and says nothing.
- It is quiet but not COLORLESS.
  - Each half writes to a pipe the starter reads line by line, so omega's logger sees a non-tty and paints nothing.
  - The terminal would end up with plain text the tower never stripped.
  - So when the tower's OWN stdout is a terminal, it exports `FORCE_COLOR=1` into both halves.
  - A run that is piped or redirected is left plain.
  - A `FORCE_COLOR` its caller exported is left untouched, a deliberate `0` included.
- Those escapes land on the very anchors the filter matches.
  - So every pattern is judged against a color-stripped copy of the line, and the ORIGINAL is what prints.
  - The lines the tower composes itself (the announce, the one naming a half that ended) carry no color of their own.
- `--verbose` passes everything through unchanged, from the first line (`workkit tower --verbose` reaches this script).
  - `WORKKIT_TOWER_VERBOSE=1` is the same door for callers that pass no arguments.

- The suite runs `tower/start.js` with no real servers and no fixed ports through three seams.
  - `WORKKIT_TOWER_API_CMD` and `WORKKIT_TOWER_APP_CMD` each hold a JSON list of strings, the program first (`["node", "half.js"]`).
    - A set one starts that program for its half in place of the real one, with no shell between.
    - A value that is not such a list is one line, `✖ tower: <name> is not a JSON list of strings`, and exit 1, before any port is touched.
  - `WORKKIT_TOWER_PORTS` is the ports the run frees first (`8693 4300` by default), split on spaces, the second handed to the app half.
  - `WORKKIT_TOWER_APP` is no seam of this script: it names the app's folder for the home seed (`workflow/home/options.js`).

- Both halves speak the KIT's voice, not their own.
  - Every line either process writes for a person opens with the glyph for what happened (`✓ starting the dashboard`, `✖ could not free port 8693`).
  - The API's lines come from `tower/api/lib/log.js`, the starter's from `workflow/lib/voice.js`.
  - That is the contract `workflow/README.md` § Output describes.
- Only what the two CHILDREN print passes through raw, since those lines are omega's and are already tagged as its own.

- The API answers on its own and is useful without the dashboard.
- The 9am job does not read it over HTTP.
  - `jobs/morning/brief/brief-payload.js` composes the same payload from the same libs.
  - So nothing has to be running at nine in the morning.
- The dashboard needs the API; with it down, every pane says so in a line and the page still draws.

| Knob | Default | Meaning |
|---|---|---|
| `WORKKIT_TOWER_API_PORT` | `8693` (TOWER on a phone keypad) | listen port |
| `WORKKIT_TOWER_API_BIND` | `127.0.0.1` | bind address: keep it loopback; front it with Tailscale for the phone |
| `WORKKIT_TOWER_API_ALLOW_HOST` | (empty) | comma-separated extra hostnames the Host and Origin gate admits: put the tailnet name here |
| `WORKKIT_TOWER_IDLE_TIMEOUT` | `2700000` (45 minutes) | when a quiet session counts as idle, in ms; read once when the API starts, and a value outside `msOf`'s rule (`workflow/README.md`, the `bounded.js` entry) stops the start with its refusal line |

- The dashboard finds the API at `http://127.0.0.1:8693`.
- Two overrides, neither needing a rebuild:
  - `?api=http://host:port` in the URL, which points one link at another machine's tower;
  - `window.TOWER_API` from the console.

### The three modes

- The app knows what is on the other end of it, and the answer is one of three.
  - `omega dev` bakes `environment: development` into the page, and a production build bakes `production`.
  - Either override above points a page at a tower whatever the build says.
- So the three are:
  - **tower**: a machine's API, everything the dashboard has ever done, including its two write paths;
  - **github**: a published copy holding a token, reading GitHub itself;
  - **locked**: a published copy with no token, which is the page shell with the Settings page in it.
- The decision is made once, in `libs/tower/api.js`, and exported as `MODE`.
  - `LIVE` means "a tower": the question of which half answers.
  - `WRITABLE` means "anything but locked": the question every write gates on.

- **The token is the key, and the auth.**
  - A published copy bakes no data at all: every issue, count and summary is a live GitHub call made by the browser.
  - What unlocks those calls is a fine-grained personal access token the viewer creates and types in.
    - Issues: Read and write, Metadata: Read, Discussions: Read, on the repositories the board covers.
    - Plus Contents: Read on the home repo, which is where the list of those repositories lives.
  - It writes because the site MANAGES those issues rather than displaying them.
    - A card is dragged between columns and the dialog files one, exactly as on the machine.
  - It is stored in that browser's localStorage and nowhere else.
    - Not in the repo, not in the build, never in a URL that reaches a server.
    - It is sent to `api.github.com` and to nothing else.
  - The one URL it does ride is the handover `workkit setup` performs.
    - Setup opens Settings with this machine's `gh` login token in the URL FRAGMENT, which a browser never sends to a server.
    - The page stores it where a typed one goes and then strips it from the address bar.
  - That token is this CLI login rather than a scoped one.
    - So a `gh auth logout` or a re-login revokes it, and the copy goes locked until setup runs again.
    - A later setup replaces whatever token the browser was holding, typed or handed over.
- **Where it is handed over is the Settings page**: `/settings`, in the sidebar under the six views.
  - It is the one page that works with no token at all, because it is where one is typed.
  - It owns all of it: the field, Save, Clear, the permissions above, and a note.
    - Clear is the forget that used to be a Token button in every page's chrome.
    - The note says a classic token with the `repo` scope works too.
    - It is the only kind that does when the board spans two owners, since a fine-grained token belongs to a single resource owner.
  - The field's card and that note sit side by side on one row.
    - The one create button is the note's, under the permissions it names; the classic kind is a link inside the note.
  - A copy reading a tower is told there that the machine holds the `gh` login and this copy needs no token of its own.
  - Landing anywhere else without one routes to Settings.
    - The page that was asked for says the one true thing about itself on the way.
    - That is a line pointing at Settings, in place of data it cannot load.
  - A token GitHub refuses (expired, or not covering these repositories) is carried the same way.
    - The reason rides the runtime's state to Settings, where it is drawn in the card's own alert.
    - Every other page shows it in that same pointer line.
  - There is no dialog any more.
    - The prompt used to be a modal that could not be dismissed: no backdrop dismiss, no Escape, no close button.
    - The reason: behind it was a page with no data and no second place to type a token.
    - The second place is now a page, so the modal is retired from the layout entirely.
  - A viewer with no token sees no data, which is what makes the token the whole auth layer.
    - A real login can replace it later, since the page only ever needs the string handed over.
- The one place that ask is WRONG is this machine.
  - A locked page served from `localhost`, `127.0.0.1` or `[::1]` has no use for a token, because the tower API holds the `gh` login.
  - It says the tower is not running or not connected, and gives the two steps that actually resolve it:
    - `npm run tower`;
    - then a link to this same page with `?api=http://127.0.0.1:8693`, since the mode is decided from the build and no reload alone will change it.
  - The topbar's intake dialog says the same thing rather than asking for a token.
  - That notice IS the page body there, and nothing routes anywhere.
    - Settings is the one exception, since a viewer who opened it asked for it.
  - The fork is `isLocalHost()` in `libs/tower/token.js`, on the hostname alone; the mode is untouched.
    - The runtime reads it for the body, and `lockedIntakeNotice()` reads it for the dialog.

- **What works off-machine, and what does not.**
  - Overview, Board and Brief read GitHub through `libs/tower/github.js`, which answers in the same shapes the API serves:
    - `/api/repos` from the roster read off the home repo;
    - `/api/board` from the same GraphQL sweep;
    - `/api/brief` from that sweep plus the summaries published as Discussions on the home repo.
  - For `/api/repos`, the public `data/home.json` says which repo the home repo is.
    - On the central copy, which carries no such file, the viewer's token says it instead.
    - The list itself is private.
  - For `/api/board`, the sweep is one shared module (`libs/tower/github/sweep.js`) rather than a second copy of the tower's.
    - The reason: the sweep's pure half has no transport in it, and the app's side of the copy boundary is the side that travels.
  - Crew, Usage and Health read this machine (its crew records, transcripts and working copies).
    - So a published copy says exactly that instead of drawing an empty page, and so do the Overview's crew and health panels.
  - It WRITES the same way: the Board's drag and the intake dialog reach GitHub with the same token.
    - They go through the same two paths the tower has.
  - A move is the issue's labels read and written back with the old `status:` off and the new one on.
    - It is one PATCH, so it is never unlabelled nor twice-labelled.
  - An intake is `POST /repos/:slug/issues` carrying `status:inbox` and `type:idea`, its title and body built by `captured` of `issue-format.js`, as the endpoint builds them.
  - Both carry the endpoint's own refusals, made before anything leaves the browser.
    - For the intake: a blank title, an over-long body, or a repo the site does not sweep.
    - For the move: a number that is not a positive integer, a repo that is not a slug, a status the vocabulary does not define, or a move to where the issue already is.
  - The move refuses one more the endpoint cannot meet.
    - A read that answered without the issue's labels is no base for a whole-set PATCH, so nothing is written.
  - They speak REST where the reads speak GraphQL.
    - The reason: a mutation addresses a label by node id, and REST speaks label names.
  - A token that can read but not write is told so in those words, in place of the move it refused.
  - A token that cannot see the repository at all is told THAT instead, since the two legs of a move fail for different reasons.
  - Only a LOCKED copy writes nothing, and it says the one thing that fixes it: add a token.

- A published copy is otherwise unchanged.
  - Every page keeps its mount, its sidebar and its topbar.
  - A page pointed at a tower with `?api=` runs fully live against it.
- It is served a path DEEPER, though, unless a custom domain says otherwise (`<owner>.github.io/<name>/`).
  - The build mounts only the URLs it emits itself.
- The ones this app assembles while it runs are its own:
  - the Settings redirect a tokenless landing takes;
  - the nav rewrite that carries `?repo=` from page to page;
  - the tiles and see-all lines that point at the Board.
- Every one of them goes through `sitePath` in `libs/tower/scope.js`.
  - It reads the prefix back off the `data-omega-path-prefix` stamp the build leaves on the page.
  - A root-served copy carries no stamp, so nothing moves.

- **Where a published copy comes from.**
  - This app is also the SEED of the home repo: `workkit setup` copies it into `~/.workkit/tower`.
    - There it becomes a project in its own right.
  - `workflow/publish.js` builds THAT clone and pushes the output to the home repo's `gh-pages` branch.
    - It builds through `workflow/publish/build.js`, the one home of the install, the mint and the build.
    - GitHub Pages serves that branch from the branch root.
    - It runs as the daily job after the morning brief, or as `workkit publish` on demand.
  - So nothing built is ever committed as source.
  - The seed is a ONE-TIME write, so every publish first SYNCS the clone back from this folder's committed tree (HEAD) by content.
    - So an uncommitted edit here never publishes.
    - Without the sync, a change made here reached the published dashboard only on a future fresh seed.
  - It then MINTS its brand assets at the clone's brand root in three cases:
    - when the sync changed something;
    - when the clone has never minted;
    - when the last mint failed.
  - Without the mint, a freshly seeded clone published a broken logo.
    - The reason: `.omega` is one of the trees the seed leaves behind.
    - Meanwhile the sidebar and the social tags reference the minted paths unconditionally.
  - A mint that fails aborts the publish rather than building over it.
  - That is also why a ship whose diff touched this folder republishes.
    - The `workkit:ship` skill runs `workkit publish` once the work commit's CI is green (a release-only push runs no CI).
    - The daily 9am publish is the backstop.
  - The build runs in `targets/web` rather than at the brand root.
    - The reason: `omega build` is a command of `@omega.js/web`, and the root's `omega` bin is the manager's.
  - The app consumes its two framework packages from npm at an exact version.
    - They are `@omega.js/manager` at the brand root and `@omega.js/web` in `targets/web`.
    - So `npm install` in the clone needs no omega checkout.
  - An install can still exit 0 while leaving nothing that can build.
    - So the publish checks for the `omega` binary and skips cleanly rather than trusting the install.
  - The maintainer with a sibling omega checkout runs `omega i local` at `tower/app` to link the framework from it.
    - `omega i live` restores the registry pins before a commit.
  - `omega i local` also writes `tower/app/.claude/settings.json` and `settings.local.json` for the omega plugin.
    - So expect that folder to appear; the repo ignores it.
  - A tree left in local mode fails the pins test, so it cannot be committed by accident.

- Alongside the pages it writes exactly one file: `data/home.json`.
  - It names the home repo and the branch of it the roster is on, and nothing else.
  - It is safe to serve to anyone, since the site is served FROM that repo and its own URL already says so.
  - A branch name says nothing more once the repo is known.
- The branch is CARRIED rather than assumed.
  - The publish pushes whatever branch the home clone is on.
  - A page hardcoding `main` reads a 404 on a home repo whose default branch is not.
  - A site published before that key existed names no branch, so its read sends no `ref` and GitHub serves the default branch.
- The central copy is published WITHOUT the file, and resolves the home repo from the token instead.
  - A missing or homeless `data/home.json` sends the page to GitHub's `/user` for the viewer's login.
  - It then reads `<login>/workkit` on its default branch.
  - A published pointer always wins.
  - Settings names which tier a copy is.
- The ROSTER, `data/repos.json`, goes to the home repo's DEFAULT branch instead.
  - It holds the `owner/name` slugs the site sweeps as `repos`, plus `home`, the repo its summaries are read from.
  - It comes from `workflow/publish/site-repos.js`, from the same roster the tower and the brief read.
  - The reason for the default branch: Pages is public even when the repo serving it is private, and the whole list of a person's repos is not for a public page, though one repo's name is never private.
  - It carries `machines` as well: one slug list per machine (its key: the `publish/site-repos.js` entry of `workflow/README.md`).
    - Each list is written only by that machine, and `repos` is their union.
    - So two machines sharing one home repo never overwrite each other.
  - The page reads it back through the GitHub API with the viewer's own token.
    - It reads at the branch the pointer names (the default branch when none is named).
    - That is why that token needs Contents: Read on the home repo.
- Neither file carries a timestamp, so an unchanged roster produces no commit on either branch.
- Whether anything publishes at all is `site.publish`, default off.
  - Off takes an already-published site DOWN rather than freezing it.
  - The roster keeps refreshing either way.

- **The central copy** is this folder built straight from this repo and served at `https://itw-creative-works.github.io/workkit/`.
  - `.github/workflows/pages.yml` builds it with the same `workflow/publish/build.js`, run as `node workflow/publish/build.js`, on this repo's `tower/app` with the prefix `/workkit/`.
  - It deploys `targets/web/dist` with GitHub's own Pages actions.
    - That happens whenever a release is published, or on a manual dispatch from the Actions tab.
  - It writes no `data/home.json`, no roster and no CNAME.
    - That is what makes it central: every viewer's token resolves that viewer's own home repo.
  - The address is this repo's Pages FOR NOW and will move to a repo of its own with its own domain.
    - So nothing treats it as permanent, and the `/workkit/` prefix moves with it.
  - Two repo settings come first, made once by an owner:
    - Pages built by a workflow (`gh api -X POST repos/itw-creative-works/workkit/pages -f build_type=workflow`);
    - a `v*` tag rule on the `github-pages` environment beside its default-branch rule, since a release deploys from its tag.

### Phone access

- Nothing listens beyond loopback. Put Tailscale in front and allow its hostname:

```sh
WORKKIT_TOWER_API_ALLOW_HOST=<mac-name>.<tailnet>.ts.net npm run tower
tailscale serve --bg http://127.0.0.1:8693
```

## Who may reach it

- The bind keeps other machines out.
- It cannot keep other PAGES out: any site can resolve a name it owns to 127.0.0.1 and reach a localhost listener.
  - So the Host header is checked against an allowlist on every request.
  - A request carrying an Origin must carry one from that same allowlist.

- CORS falls out of that one list.
  - An allowed origin is echoed back in `Access-Control-Allow-Origin`, never `*`, with `Vary: Origin`.
  - The preflight the page's POSTs trigger is answered with the methods, the headers and a ten-minute max-age.
  - One answer covers both write paths, because a preflight is about the method and the headers rather than the path.
- The dashboard reaches the API exactly because `localhost` is already a name the tower answers to.
- A page this tower does not answer to gets a 403 for the whole surface: no header, and no data either.

## The pages

- The app is an OMEGA brand root whose one app is the dashboard.
- The framework supplies the shell.
- The tower supplies the nav as a JSON file, one page per view, and a page module per page that draws from the API.
- It is also a BRAND in the omega sense: one authored mark at `assets/logo/brandmark.svg` and one hex in `config/omega.json5` (`brand.color`).
  - From them the assets service mints the sidebar mark, the favicons, and the social image.
  - From them the theme composes both modes' accent ramps.

| Page | What |
|---|---|
| **Overview** | the control room: the counts, what is waiting on you, the crew, health and the queue at a glance |
| **Board** | the full issue board: columns by `status:` in two regions, with filters |
| **Crew** | the running agents as an org chart, one tree per session under its repo |
| **Usage** | where the tokens went: by model, by agent class, over thirty days, and what it cost |
| **Brief** | the mornings themselves: the newest brief, and the archive under it |
| **Health** | only what is broken, last in the nav by design |
| **Settings** | the GitHub token this browser holds, and which copy this is |

- **Overview**: the control room.
  - It draws a statgrid row: open, blocked, QA, in flight, live sessions, unpushed, unreleased.
  - It draws what is waiting on you, the live crew compact, health at a glance worst-first, and the queue by status as a doughnut.
  - Each list stops at five with a line to the page that holds the rest.
  - Every tile and panel head points into the page that owns the depth.
  - Each pointer carries the sidebar's repo scope: a narrowed tower stays narrowed on click.
  - Under it is the board over time: the open queue by status, closed per day, and inbox depth as charts.
    - A week-over-week line sits under the issue tiles.
    - All are read back off the published briefs, so they say why they are empty until two mornings have gone out.
    - These charts' one home is this page.
  - Above the tiles it draws a line per repo that has something to say about the sweep itself:
    - what went wrong reading it;
    - that its issues are still arriving ("loading 100 of 340 open issues");
    - or that the sweep stopped at the ceiling with open issues it is not showing.
  - The "still arriving" line is the framework's inline wait.
    - It clears as the last page lands, on the machine and in a published copy alike.
- **Board**: the full issue board, columns by `status:` in two regions.
  - Each header wears the status's glyph beside its name (the same picture its chips wear).
  - Filters cover type, priority, assignee and `agent:ok`, all repos or one.
  - The PIPELINE is the five stages in stage order (inbox, specced, building, qa, complete), read left to right as a flow.
  - The SIDE POCKET beside it holds `blocked` and `backlog`, set apart by one vertical line.
    - The reason: they are states of waiting rather than stages of progress.
  - Every lane on the board is one width and every header on one line, and neither group wears a caption.
  - Which lanes are which is the vocabulary's own `pocket` flag, so the page holds no second list of statuses.
  - A card is dragged into and out of a pocket like any other lane.
  - A blocked card carries no line the others do not.
    - Its OPEN QUESTION is in the dialog the card opens, not on the face of the card.
  - A column reads in three priority bands: `priority:high`, then the unlabelled middle, then `priority:low`.
    - Inside each band, most recently touched comes first.
    - So the top of a column is what to pick up next.
  - Every card is one size, its title clamped to two lines; the whole title is in the dialog it opens.
  - A card is DRAGGED between the status columns, and the drop really relabels the issue.
    - It moves at once, and a write that fails puts it back and says why.
  - Some moves have to prove themselves, on the machine and in a published copy alike.
    - A drop on Complete reads the issue's comments first.
    - Unless one of them carries a line starting `Proof:`, the move is refused with the card back where it was.
    - A drop the issue format is asked for (the table of `docs/project-state.md` § Issue anatomy) reads the issue's title and body first.
    - Unless they are in the format, the move is refused the same way: `issue #<N> is not in the issue format: <misses>, so it cannot move to status:<to>.`
    - That is the rule the `safety:spec-guard` hook holds on the shell route, both off the one definition, `libs/tower/github/issue-format.js`.
  - An open issue carrying no `status:` label has no column.
    - That is a fault the pipeline forbids, not a place an issue lives.
    - So it is named and linked in a danger alert above the board, and appears nowhere else: no card, no column count.
  - The board's one line above the lanes says "showing X out of Y".
    - That is how many the filters let through, out of how many the board holds in all.
    - The project selector owns the scope.
  - A card also says what its issue is WAITING on.
    - It wears a muted "waits on #12" chip in its chip row for each blocker the sweep is still carrying.
    - The short form is for a blocker in the same repo, `owner/repo#12` for one anywhere else.
    - The chip is drawn only while that blocker is open, since a dependency on a closed issue is satisfied.
  - Those dependencies are also a PICTURE: the `List | Graph` toggle in the toolbar.
    - It is held in `?view=` beside the filters and narrowed by the same repo scope.
    - It swaps the columns for the graph of what waits on what.
    - The graph shows only the issues in a dependency, with an arrow from each blocker to the issue it unblocks.
    - Each node carries its status.
    - Anything the board is not showing is a dashed node, rather than an edge quietly dropped.
  - The picture itself is mermaid text composed by `libs/tower/graphdef.js` and drawn by the framework's graph module.
  - A board with no dependencies at all says so instead of drawing an empty diagram.
  - It is a reading and not a surface.
    - Cards are dragged, opened and filed in the List view, and the line under the diagram says so.
  - When a drop or a refresh moves cards, each one SLIDES from its old spot to its new one.
    - A card new to the board fades in, and one that left fades out where it stood.
  - A filter, search or view change redraws instantly.
    - With reduced motion turned on, nothing moves.
    - The first load has no motion.
  - The math is `libs/tower/board-motion.js`: which cards moved and by how much, which entered and which left.
    - The page only measures and plays.
- **Crew**: the running agents as an org chart, one tree per session under its repo.
  - The session sits at the root, titled `repo/chat`, with a trunk down to its WORKING subagents.
  - A moving line runs into every one of them, each flowing the way it actually runs, left or right of the trunk.
  - Every card wears its role as an icon at the top.
  - A subagent's card leads with its CLASS and demotes its agent id to the line beneath.
  - Every node carries its class and model as coloured badges, plus its token spend.
  - The ones that have finished are behind one page-global switch, off by default.
  - Narrow screens turn the same tree on its side: one spine down the left, an elbow into each card.
- **Usage**: where the tokens went.
  - By model, by agent class, over thirty days, cache reads against fresh, and a cost derived from the token counts.
  - A session's cache column is a pill rather than a number.
    - Green is for tokens read from the cache.
    - Red is for a session that read none and paid full price for its whole context.
    - A plain dash is for one that has spent nothing at all. It has not missed the cache, it has not asked it anything.
- **Brief**: the mornings themselves.
  - They sit under a banner whenever the newest published brief is older than yesterday.
  - The newest brief is rendered in place: title, day, the whole text, a plain link to its Discussion.
  - Under it is the archive: every published brief and daily/weekly/monthly summary as a card, newest first.
    - Each card shows kind and date, title, and an excerpt.
    - Each opens its full markdown-rendered text in the same dialog issues open in, box-with-arrow button included.
  - No counts, no lists of issues: the queue is the Board's business and the numbers are the Overview's.
- **Health**: only what is broken.
  - A card per dirty repo names each fault as a sentence, with the act that resolves it under it.
    - The faults: uncommitted files, unpushed commits, a branch that has never been pushed, unreleased CHANGELOG entries.
  - A danger alert per checkout that could not be read is the loudest thing on the page.
    - The reason: nothing else about that repo is knowable.
  - Above them sit the tower restart notice and the stale cloud brief.
    - The restart notice is a boot commit differing from the checkout's current HEAD.
    - It is named with both short shas and the `npm run tower` that fixes it; either sha unreadable draws nothing.
  - Board and queue numbers appear nowhere here: an unanswered issue is the Board's business.
  - Nothing broken → one all-clear line, held back until the health and brief feeds have actually answered.
    - The reason: "nothing is broken" said over an unread machine is the one sentence this page must never say.
  - Last in the nav by design.
- **Settings**: the GitHub token this browser holds.
  - It has the field that saves one, the button that forgets it, and what the token has to be able to do.
    - That is the fine-grained permissions, and the classic `repo`-scoped token a board spanning two owners needs instead.
  - It is the only page that works with no token, which is what makes it the place a tokenless copy is sent.
  - On a machine reading its own tower it says so, since the token is not that copy's credential.
  - Under the token section sits the TIER line: which copy this is, by where it comes from.
    - It is a different axis from the three modes above.
    - `This is the local copy, on this machine.`
    - `Published from <owner>/<repo>.` for a copy carrying `data/home.json`.
    - `The central copy: your board is <login>/workkit.`
    - A locked copy draws none, since its home is not known yet.

- **The project you are looking at is the sidebar's, and it follows you.**
  - The selection is global, held in `?repo=` and nowhere else.
    - Nothing on the machine and nothing in localStorage remembers it.
  - Every page whose data divides by repo respects it.
  - Usage is the exception: token spend is machine-wide.
    - Splitting it by repository would invent a number nothing measures.
  - It is chosen from the **project selector** at the top of the sidebar, the framework's own module.
    - The button above the nav carries the current project.
    - The dropdown under it holds an All projects master row, then ONE row per repo on the roster.
    - That is one row per project, never the same repo twice.
  - The menu is filled at runtime from the same `repos` feed the pages read.
    - The reason: a build-time nav file cannot name the repos that are on the machine when the page is open.
  - The button's name, tile and second line are patched to say which mode is in force.
  - Clicking a row's NAME re-scopes the page you are on to that project alone.
  - Every nav link is rewritten to carry the current value.
    - So Overview → Board keeps the scope instead of dropping it on the floor.
  - That covers a home clone's own link groups too.
    - `site.sidebar` in `~/.workkit/settings.json` appends them after the built-in groups at publish (`workflow/README.md` § The two settings files).
    - The central copy never reads it.
  - The value is a SET rather than a slug: `?repo=a,b` narrows the tower to a few repos.
    - It is written by the box on each row, which is why the menu stays open while boxes are ticked.
    - It is read by every page through one parse (`libs/tower/scope.js`).
    - So the Board's repo column, the Brief's lists, the crew's placement by working directory and the roster panels all mean the same thing by it.
  - The boxes are on the rows only while the board is the whole one or a subset of it.
    - A menu showing one project has none.
  - The master row is a toggle over all of them.
    - Ticking it fills the roster and shows the whole board.
    - Unticking it empties every box AND the board: the none state.
    - The none state is written as `?repo=~`, since an absent value already means everything.
    - The trigger then reads `No projects`, so a subset builds up from a genuinely empty slate.
  - The master row goes indeterminate while a subset is in force, with the trigger reading `N of M projects` instead of All projects.
  - A menu you are working in keeps its shape: the redraw into the new mode waits until it closes.
  - A long roster is worked two more ways, and neither of them is a selection.
  - A **search box** sits above every row.
    - It takes the keyboard as the menu opens.
    - It narrows the rows to a case-insensitive match on the slug as you type.
    - It is emptied when the menu closes, so the next open is the whole roster.
    - The arrows walk what it left, and Enter takes the row at the top of it.
    - A character typed on a row puts you back in the box.
  - The menu scrolls at three fifths of the viewport, with the box pinned to the top of it.
  - And every row carries a **star**: the projects wearing one are drawn above the rest.
    - Inside each group, rows keep roster order.
  - That star is the one thing about the selector a browser remembers.
    - It is a `tower.favorites` key in its localStorage, read through the same guard the token is (`libs/tower/page/favorites.js`).
  - And it is a habit rather than a choice.
    - Starring a project changes no scope, closes no menu and never reaches `?repo=`.
  - A published copy works identically: the menu is fed by the roster it reads from GitHub, not baked into the site.

- **Intake** is not a page: it is an action on the topbar, reachable from all of them.
  - Repo select, title, optional body, one button.
  - It files with `status:inbox` and `type:idea`, and triage does the rest.
  - The words go into the issue format as every program files a person's words (`docs/project-state.md` § Capture).

- **The Brief's archive is the Discussions read back**.
  - Both copies already downloaded the last window of brief and summary Discussions on every poll, to parse the stats lines.
  - So the payload now carries their texts too, as `documents`.
    - Kind is decided by the title's prefix: `brief: ` against the summaries' `daily:`/`weekly:`/`monthly:`.
    - The machine-marker comments are stripped.
    - They come newest first, capped at forty.
  - Nothing new is fetched.
    - The tower reads them off its one cached Discussions slot (`tower/api/lib/documents.js`).
    - The browser reads them off the same single GraphQL read that carries the history.
  - A copy whose Discussions were unreachable draws the failed-feed line every page draws, rather than an empty archive.

- **The history is the published briefs read back**.
  - Every morning's brief Discussion carries one machine-readable line, `<!-- workkit-stats: {…} -->`.
    - It holds the day's open counts by status, what the day closed, the inbox depth, and each repo's open count.
    - It is composed by `jobs/morning/brief/stats.js` from the same payload the digest was written from.
    - It is appended mechanically the way the cc-news cursor is, never asked of the model.
  - `tower/api/lib/history.js` reads the last ~35 back off the home repo's Discussions, and the browser mirrors the read.
    - That is what the Overview's charts draw, with the framework's charts module.
  - A brief that predates the line is skipped.
  - A failed read draws the unread sentence.
  - A morning whose sweep failed published no line at all: a missing day, never a board of zeros.
  - History accrues from the first brief that carried the line; there is no backfill.

- **That same read answers whether the brief still runs**.
  - The newest entry's date is the last morning that published.
    - So `/api/brief` carries it beside the series: arithmetic on the array, never a second round trip.
    - A published copy's browser build attaches the same verdict off its own read.
    - So the Health and Brief pages draw the one line the whole tower says it in, on the machine and off it.
  - FOUR answers, and the last two are never each other:
    - today's morning or yesterday's is fresh and draws nothing;
    - anything older is stale, in red, naming the day;
    - a board that has published no brief carrying the line has never published one;
    - a history that could not be read says exactly that, since a failed read is neither a stopped brief nor a healthy one.
  - Calendar days in UTC, the unit `jobs/morning/brief/stats.js` dates a brief in.
    - The post happens once a morning, so "yesterday's" is the honest window.
    - A 24-hour clock would call a 09:05 read of a 09:00 post stale.

- **Clicking an issue** (on the Board or the Overview) opens it in a dialog on the page you are on.
  - The dialog shows number, repo, status and chips, the body rendered, and who holds it.
  - It shows when it was filed and last touched, and how many comments are waiting.
  - It also says which issues it is tangled with, in a line under the dates.
    - It names what it "waits on": the same blockers the Board's cards wear a chip for, judged the same way.
    - So a blocker the sweep no longer holds is satisfied and named nowhere.
    - It names the inverse, what it "blocks", read at the moment the dialog opens.
    - That read asks which issues on that board name this one.
  - Nothing is fetched for either: both directions come off the board payload already in memory, and neither is stored.
  - Each name is the short `#12` in its own repo and the whole `owner/repo#12` anywhere else.
    - Clicking one opens THAT issue's dialog in place, so a chain of dependencies is walked without leaving the page.
  - A BLOCKED issue also says the question it is waiting to be told: its newest comment.
    - That is where the spec puts that question.
    - It is folded to one line on the sweep and cut at 280 characters.
    - It is drawn under the dates as a danger alert labelled "Open question".
    - It is drawn on no other status, since the newest comment on an issue that is moving is not a question anybody waits on.
  - An issue that neither waits nor blocks draws no line at all.
  - Nothing navigates to github.com by itself.
    - The box-with-arrow button does, in a new tab.
    - It is on the dialog, and on each issue while it is hovered or focused.
  - The body is rendered by the framework's markdown renderer, which escapes first and never passes markup through.
    - The reason: an issue body is text from an API and may say anything.

- **An agent's activity is one glyph.**
  - Wherever an agent is drawn (the Crew chart, the Overview's crew table), the glyph says how recently its transcript moved:
    - a spinning green gear: within the last twenty seconds;
    - the same gear still and faint: within the last minute;
    - that gear on a MUTED card: quiet longer than the minute;
    - nothing at all: quiet longer than five.
  - So an agent that pauses between turns stays on the page, faint.
    - It does not vanish at sixty seconds and take the page's answer to "who is running" with it.
  - Every threshold and all the arithmetic are the page's.
    - So an indicator ages from green to gray to muted to gone between reads.
    - The mute is a class on the card and on the Overview's row (`data-live-card`).
    - The second hand takes it off the moment the agent moves again.
    - The API's own 45-minute liveness window is far too coarse to say whether something is happening right now.
  - That ageing is a SECOND HAND, not a poll.
    - The feeds land every ten seconds, and the freshness is measured in seconds.
    - So a one-second timer patches the indicators the last paint drew.
    - It re-reads the raw stamps off their own `data-live-*` attributes, and writes only the label and the classes that actually changed.
    - The number beside the glyph counts up, and a phase crossing lands on time.
  - It patches rather than repaints, because a repaint restarts the very spin it exists to keep turning.
  - The timer's one home is `libs/tower/clock.js`.
    - The arithmetic's is `agent.activityTick`, which the paint decides from too.
    - So a card's colour and its label can never disagree.
  - The Crew page and the Overview put how long since it last moved beside the glyph, and how long it has been running on hover.
  - On the Board, a `building` issue spins the gear whether or not it carries `agent:claimed`.
    - The status itself says the work is in motion.
  - A `specced` issue carrying `agent:claimed` carries the still version, which says only that an agent holds it.
  - A `specced` or `building` card carrying the label says `held by workkit-agent[bot]` on hover.
    - No other card draws the glyph.
    - The issue dialog says the same, or `unclaimed` without it.
  - The label is the claim: an assignee is a person and never draws the glyph.
  - One helper draws all of them: `libs/tower/agent.js`, which also owns the claim gate and the role icons.
  - The agent dialog wears the same glyph and is kept live by the same rule.
    - A dialog lives in the layout, outside the mount a paint writes into.
    - So one left open used to hold the stamps it opened with.
    - It went gray at twenty seconds and gone at sixty, while the card behind it kept spinning.
    - The reason: the second hand only ever DECAYS what it walks.
  - Every paint now refreshes whichever agent dialog is open, from the registry that paint just rewrote.
    - So the dialog and the card are two drawings of one agent.
    - It spins while the agent works and decays when it actually stops.
  - That refresh patches the header's stamps and rewrites only the rows under it, for the same reason the second hand patches.
  - It says how fresh the agent is exactly once: the header's ticking age.
    - That is what the frozen "Last activity" row said in words beside it.

- **Clicking a crew card** opens that agent's dialog.
  - It shows the tool it last reached for and when, its model, effort, token counters and cost.
  - It shows how long it has been running, when it was spawned, and the path to its transcript.
  - Fields the payload does not carry are left out rather than drawn as dashes.
  - Keyboard-reachable, like every issue card.

- **Status, type, and priority carry one colour each, and it is decided in one place.**
  - Every colour the tower dyes a name with is `libs/tower/format.js`'s, in theme tokens and never a hex of its own.
  - A status is the colour of its Board column header wherever it is said, including the chip in the issue dialog.
  - A type is a categorical ramp slot no status or priority holds.
  - A priority is the theme's signal accent at the `high` end and the faint ink at the `low` end.
  - These are chips that can sit in one row without being read as one vocabulary, since no two of them share a hue.
  - Normal priority is the label that is absent, so it draws no chip at all.
  - Both are painted through the framework's tone chip, so dark mode follows.

- **An empty state is a shape, not a missing panel.**
  - Where a column, a panel or a page has nothing in it, it draws a muted Font Awesome glyph above one quiet line.
    - A fitting icon per place: a check where empty is good news, a chart where a reading has not arrived.
  - So a board that is up to date reads as finished work rather than as something that failed to load.
  - One helper (`format.empty`), one voice.

- **Models and crew classes carry one colour.**
  - A model id and an agent class are drawn as coloured badges wherever they appear: the Crew cards, the Overview's crew table, the Usage table.
  - The Usage charts draw each bar in that same colour.
    - So a row in a chart and a badge in the table below it are recognizably the same thing.
  - Which name falls in which tone is `libs/tower/format/badges.js`, behind the `format.js` door.
  - The colours are the framework's categorical ramp (`.omega-tone-1..6` on `.omega-badge-tone`), so dark mode follows.
  - Anything clickable (every issue card and row) warms and lifts under the pointer and settles again on press.
    - That is the framework's `.omega-interactive`.

- **Refreshes are in place.**
  - A section that has never answered shows a spinner naming the read.
  - The chrome shows one while a refresh is in flight.
  - A poll that changed nothing writes nothing, so the page keeps its focus, its scroll and its open panels.
  - A refresh that fails leaves the last good answer on screen and marks the feed unavailable.
    - It never replaces a full board with an error line.

## Endpoints

| Route | What |
|---|---|
| `GET /api/repos` | the roster: the repos this machine has registered in `~/.workkit/.repos.json` that still carry their committed opt-in, plus the home clone at `~/.workkit/tower`, which carries no opt-in of its own and is recognized by path; the settings location is a library option, not an environment knob (cache 60s, `?fresh=1` bypasses) |
| `GET /api/board` | the GraphQL sweep, normalized to the label vocabulary (cache 60s, `?fresh=1` bypasses) |
| `GET /api/sessions` | live sessions from the kit's crew records (cache 5s) |
| `GET /api/health` | git health per roster repo, from one `git status --porcelain=v2 --branch` (the uncommitted and unpushed counts) and one `git describe` (the last tag) each, at most 16 repos read at once without blocking the server, plus a `meta` block beside the per-repo map: `bootCommit`, `startedAt` and the live `currentHead` of the checkout this process runs from (cache 5s) |
| `GET /api/telemetry` | token accounting and subagent attribution (cache 5s) |
| `GET /api/telemetry/<id>` | one session's row of that same answer |
| `GET /api/brief` | the daily brief, assembled from the board and health above, plus the summaries and the history read back off the home repo's Discussions. The board it reads is the last FINISHED one, never a sweep still arriving: where none has finished it drives the sweep to its end and waits, because a morning composed from half a repo's issues is a wrong answer rather than an early one |
| `POST /api/intake` | `{ repo, title, body? }` filed in the issue format through `gh issue create`; the repo must be on the roster |
| `POST /api/issues/status` | `{ repo, number, from, to }` relabelled through `gh issue edit --remove-label --add-label` |

- **`GET /api/repos`**: each repo's origin slug is read from its git config file (`configSlugSync`, `hooks/mods/optin.js`).
  - `git` is asked only for a config that reads in another file or rewrites urls, so a poll starts no git per repo.
- **`GET /api/board`**:
  - Each issue carries the body, dates and comment count the issue dialog reads.
  - Bodies over 4,000 characters are cut and flagged `bodyTruncated`.
  - It PAGES: GitHub caps a connection page at 100 open issues.
    - So a repo past that is asked again with the cursor its last page ended on.
    - The first page of every repo rides the batched requests; the pages after it go one repo to a request.
    - It goes on until GitHub says there is no next page, or a ceiling of 1,000 open issues per repo stops it.
  - A repo entry's `truncated: true` now means that ceiling.
  - The sweep is served AS IT ARRIVES rather than at the end.
    - The request that starts one answers with the pages that have landed.
    - Every repo still being paged is marked `loading: true`.
    - The continuations run on behind that answer, so the next poll carries more.
    - That is what lets the dashboard on the machine draw the board page by page, exactly as a published copy does.
  - The finished board carries no such mark.
    - It is what the 60s cache holds, and the same payload the browser's sweep ends on.
    - A new sweep never blanks the last finished board.
  - Only THIS endpoint is served a sweep in flight; everything derived from the board waits for a finished one.
  - A continuation that fails leaves the pages that arrived on the board, and the reason on their repo.
    - That is the way one unresolvable repo does.
  - Each issue also carries `lastComment`: its newest comment folded to one line and cut at 280 characters with an ellipsis.
    - It is `''` where there is none.
    - It is the open question the issue dialog draws for a blocked issue.
  - Each issue also carries what it is BLOCKED BY.
    - That is GitHub's native edges merged with the inline `Depends on:` fallback the spec defines.
    - Closed blockers are dropped as satisfied.
    - It is the one read the Board's chips, the graph, the issue dialog and the brief's ordering all work from.
- **`GET /api/sessions`**:
  - Each session carries its transcript path and the two file times a page ages: `lastActivity` and `aliveSince`, ms epochs.
  - `cwd` is published in git's spelling, the one a roster key is written in.
    - So the app places a session in its repo by a plain compare.
  - Each row is one crew record, the file the `workflow:crew` hook keeps per session under the machine folder's `markers/claude-crew-record/` (`docs/hooks.md` § `workflow:crew`).
    - The record names the session, its project root, its transcript, its model and its effort; an empty, unparseable or partial one is not listed.
    - No program is started to list the crew: no process is probed, on any platform.
  - `state` is judged by how long the transcript has been quiet: `working` inside the idle window (`WORKKIT_TOWER_IDLE_TIMEOUT`, ms, 2700000 by default; the `idleTimeout` option of `listSessions` and `collectTelemetry` sets it in ms), `idle` past it, `stale` past one day.
    - A stale row carries no chat name.
    - A session that ended leaves the list at once; one that died without ending reads `idle`, then `stale`, until the marker sweep takes its record after seven days unwritten.
- **`GET /api/telemetry`**:
  - It carries `byModel`, `byClass` and thirty days of history (`overTime`, quiet days at zero).
  - Every row also says its last tool call and where its transcript is.
  - The three aggregates are computed over every transcript, subagents included.
  - `sessions` lists only the root chats, each carrying its `subagents`.
  - The Usage charts draw the aggregates and never recount them from `sessions`.
- **`POST /api/issues/status`**:
  - It is one call, so the issue never carries two statuses.
  - Everything is judged before `gh` is reached:
    - a positive integer;
    - a slug shaped like one AND on the roster;
    - two different statuses from the label vocabulary.
  - Anything else is a 400.
  - Two judgments wait for `gh`.
    - A move to `complete` first reads the issue's comments.
    - No `Proof:` line (or a read that fails) is a soft refusal: `{ ok: false, reason }` at 200.
    - That is the way every other post-`gh` refusal answers.
    - A move the issue format is asked for (`dueAtMove`; the table of `docs/project-state.md` § Issue anatomy) first reads the issue's title and body.
    - An issue not in the issue format (or a read that fails) is refused the same way, each miss named.
    - That is the rule `safety:spec-guard` holds on the shell.

- Anything outside `/api/*` is a 404. The dashboard is the OMEGA app, not this process.

- Failures are soft and never cached.
  - A lapsed `gh` login returns `{ ok: false, reason: … }`, and the next read retries.
  - A read answered later (`/api/health`, `/api/brief`) that rejects is a 500 with one log line, as a throw is, and its round leaves the cache, so the next read asks again.
- A read answered later shares its round with every read while it runs, however long, and is cached from when it answers, so a round longer than its cache never starts a second.
- One unresolvable repo does not blank the board: its entry carries the error and the rest render.
- A SPENT RATE LIMIT is told apart from a refused token and says when it lifts.
  - The sweep asks `gh` for the response headers (`--include`).
  - A spent budget reads as `GitHub rate limit hit for this token; resets at 11:04 PM (in 18 min).` in the machine's own clock.
- A limit says so in three shapes, and all three are read:
  - a 403 or 429 with `x-ratelimit-remaining: 0`;
  - an ordinary GraphQL 200 whose only tell is an `errors[].type` starting `RATE_LIMIT` (the live wire says `RATE_LIMIT`, the docs `RATE_LIMITED`);
  - a secondary limit's `retry-after` seconds, which name this caller's own wait and win over the shared reset second.
- It is the same sentence the published copy shows.
  - The reason: both halves call one reading in `libs/tower/github/sweep.js`, rather than two copies of it.
- On the published copy every path reads it, the REST roster read included (that one is the first call the token makes).
  - It is drawn as the page's own alert, rather than routed to Settings the way a refused token is.
  - The reason: no token typed there lifts a limit.
  - So the result carries a `rateLimited` mark up through the sweep, and `isTokenRefusal` declines it.
- The two Discussions reads behind `/api/brief` answer that way too.
  - Both go through the sweep's own round trip.
  - So a spent limit or a refused token rides back as that same sentence, on `historyReason` and on `summariesReason`.
  - The Brief and the Overview draw `historyReason` on the end of their own line.
    - That replaces saying only that the published briefs could not be read.
  - No page draws `summariesReason` today: the 9am job's stderr skip line is its one reader.
- One reason for the mornings, since the series, the archive and the freshness are three readings of one read.

## Telemetry, and why it is careful

- Token counts come from the transcripts Claude Code already writes.
- Four facts shape the code:

- **Transcripts reach gigabytes.** Reading one whole throws.
  - Each file is streamed in chunks and its totals cached by size and mtime.
  - So a second call reads only the bytes appended since the first; a file that shrank re-reads from zero.
- **Usage lines duplicate.**
  - One API response is written as several lines, one per content block, each repeating the same usage.
  - A resumed session replays its history.
  - Counts are deduplicated by message id; raw summing overstates a busy session by a large multiple.
  - The measurement behind that claim lives in the module header, next to the code it justifies.
- **A finished subagent goes quiet and stays quiet.** Its transcript is never touched again, so recency is the liveness signal.
  - Each row is stamped `working` or `done` against the same idle window `sessions.js` derives a session's state from.
  - One constant serves both tiers.
  - The read cache is pruned to the transcripts each pass named.
  - So a session that ended is forgotten rather than held for the life of the process.
- **A subagent's class is not in its own file.**
  - `agent-<id>.jsonl` sits beside `agent-<id>.meta.json`, whose `toolUseId` is the parent's tool_use id.
  - That tool_use names the class.
  - `meta.agentType` carries the same value, and is the fallback when the parent line has been compacted away.

- Cost is derived from a pricing table in the library, hand-entered from published rates and commented as a snapshot.
- An unpriced model reports its tokens with a null cost, never a zero: a partial total would render as a real number.

## Layout

```
tower/
├── api/
│   ├── server.js       # createServer(opts) + the main block: the router and the wiring, re-exporting the pieces below
│   ├── server/         # its pieces, one module per concern, none requiring server.js
│   │   ├── http.js     # the plumbing: the exec seam, the cache slot, the Host and Origin allowlist, the JSON answer, the capped body
│   │   ├── validate.js # the gates a write meets before `gh`: the intake and move validators, the status vocabulary, the proof line, the issue format off the app's shared issue-format.js
│   │   ├── feeds.js    # createFeeds: the reads behind their caches, the board's sweep in flight included
│   │   └── writes.js   # createWrites: the two writes, an intake and a status move with its proof and issue-format gates
│   └── lib/
│       ├── repos.js    # the roster from ~/.workkit/.repos.json, plus the home clone
│       ├── board.js    # the machine's transport for the sweep: `gh api graphql`, batched per six repos, paged per repo, over the app's shared sweep.js
│       ├── sessions.js # crew records + transcripts
│       ├── health.js   # unpushed / uncommitted / unreleased / last tag
│       ├── telemetry.js# token accounting and subagent attribution: the payload assembly, re-exporting the pieces below
│       ├── telemetry/  # its pieces, one module per concern, none requiring telemetry.js
│       │   ├── pricing.js   # the per-million rates per model, the model lookup, the cost of a token bundle
│       │   ├── read.js      # the bounded incremental read: the chunk size, the one read cache and its prune, one transcript's usage
│       │   └── subagents.js # subagent attribution: the crew class, a subagent's liveness, the rows of a session's subagents/ folder
│       └── brief.js    # the daily brief: one payload for the page and the 9am job (jobs/)
└── app/                # the OMEGA brand root: its own npm root (workspaces do not nest)
    └── targets/web/src/
        ├── pages/                      # one markdown page per view
        ├── _layouts/tower/page.html    # the layout: auth off, the issue, agent and intake dialogs
        ├── _includes/backend/sections/ # sidebar.json and topbar.json: the nav is data
        └── assets/js/
            ├── main.js                 # the one bundle every page loads: mounts the three dialogs
            ├── pages/                  # one module per page, bound by URL
            └── libs/tower/             # api, github, token, page, scope, clock, state, format, crew, agent, modal, intake, board-motion
                ├── format.js            # the shared vocabulary's one door: every public name of the pieces below
                ├── format/              # its sections, one module each, none importing format.js
                │   ├── values.js        # the escaping, the empty, problem and loading states, the notices, the value formatters
                │   ├── status.js        # the status pipeline: its tokens, its chart series, its alarm; the priority bands and their order
                │   ├── chips.js         # the glyph table and the status, priority and type chips
                │   ├── badges.js        # which model and crew class falls in which tone, the badges, the list cap
                │   └── shapes.js        # the stat tile and grid, the card, the issue chip row, the pill
                ├── github.js            # the published copy's data layer and its one door: readFeed, plus every public name of the pieces below
                ├── github/              # its sections, one module each, none importing github.js
                │   ├── package.json     # `"type": "module"` alone, so Node, which loads two of these files too, knows them as ES modules and warns of nothing; no part of the built site
                │   ├── token.js         # the viewer's token: the key, the storage guard, read, write, clear, the fragment handover
                │   ├── wire.js          # the two requests (GraphQL, and the REST the roster and the writes share), the limit mark, the token refusal
                │   ├── roster.js        # the home pointer, and the private roster read off the home repo with the token
                │   ├── board.js         # the label groups restated, one answer normalized, the paged sweep
                │   ├── summaries.js     # the published summaries off the home repo's Discussions
                │   ├── brief.js         # the brief built from the sweep: the API brief's sections, order and headline restated
                │   ├── history.js       # the mornings and the documents off one Discussions read, and the brief freshness
                │   ├── writes.js        # the two writes: a status move and an intake, each refused before anything leaves
                │   ├── issue-format.js  # the one issue format: its headings, when each is due, the check and the builders; imported by writes.js and sweep.js AND required by the API and the kit's Node files
                │   └── sweep.js         # the board sweep's pure half: the document, its numbers, the node-to-issue parse, the error reading; imported by github.js AND required by api/lib/board.js
                ├── modal.js             # the dialogs' one door: every public name of the pieces below
                ├── modal/               # its dialogs, one module each, none importing modal.js
                │   ├── issue.js         # the issue dialog: its triggers, the external link, what an issue depends on, the delegated opener
                │   ├── agent.js         # the crew card's dialog: its trigger, the header and rows, the live refresh
                │   └── document.js      # the published document's dialog: its trigger, the excerpt, the body, the card
                ├── page.js              # the runtime every page boots into: the feeds it arms, the repo selection, the form manager on every form, the paint loop; imports the pieces below
                ├── page/                # its pieces, none importing page.js
                │   ├── chrome.js        # the strip above the body: the frame and the status
                │   ├── sidebar.js       # the selector menu as markup from state, and the key it is redrawn by
                │   ├── favorites.js     # the starred projects: the one localStorage key, its guard, the toggle
                │   └── selector.js      # the sidebar selector: its button, the menu the runtime claims, the label patched onto it, the search box
```

- Every lib takes an `opts` object for path and exec injection.
- The suites under `test/tower/` run the whole server against fixtures, fully offline.

## The dependency posture

- `@omega.js/*` is consumed from npm at an exact version.
- A local link to a sibling omega checkout is the maintainer's, never committed (§ Where a published copy comes from).
- The API has no such dependency and never will.

## FontAwesome Pro

- The app ships against the free tier, and every icon it draws today is a free `fa-solid` glyph.
- Pro is supplied, never vendored.
  - The framework's icon chain (`[env dir, pro npm, free]`) picks it up with zero code changes here.
  - That chain is documented in the omega monorepo's `docs/shared/icons.md`.
- Either route works:
  - set `OMEGA_FONTAWESOME_ROOT` in `tower/app/.env` (see `.env.example`) to a Pro SVG download;
  - or authenticate the `@fortawesome` scope machine-globally and add `@fortawesome/fontawesome-pro` to `tower/app/package.json`.
- Once supplied, Pro styles (`fa-light`, `fa-sharp`, …) simply start resolving.
