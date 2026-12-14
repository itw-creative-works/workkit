// The fixtures both test halves share, as one ES module: the logic suites reach
// it through test/lib/mods-inputs.js, test/lib/git-repo.js and the capture-guard
// helpers (Node requires it), the wiring suites through test/lib/mod-world.ts or
// directly (the engine imports it).

/**
 * The limit, in ms, every wiring test runs under (test/lib/mod-testing.ts), in place of the
 * testing kit's own 5 s; test/scripts/mod-testing.test.js holds it to the kit's SPAWN_TIMEOUT.
 */
export const TEST_WAIT = 60000

/**
 * A repo's .workkit/settings.json text: `current` as the kit writes it, `extraKey`
 * the same opt-in carrying one more key, for a case that edits the file.
 */
export const OPT_IN_SHAPES = {
  extraKey: '{\n  "enabled": true,\n  "note": "kept"\n}\n',
  current: '{\n  "enabled": true\n}\n',
}

/** safety:capture-guard's refusal of a read of the capture file outside a triage run. */
export const CAPTURE_READ = "capture-guard: BLOCKED reading .workkit/capture.md: it is the owner's capture surface, and its contents are read only during a triage run.\nRun the workkit:triage skill, which records the marker this guard checks, and read it there; the session-start line already says whether it has entries."

/**
 * Two shell tasks as a stop event's `background_tasks` lists them (BackgroundTaskSummary): `BG_TASK` a subagent's
 * foreground command Claude Code put in the background at its timeout, `BG_MAIN` one the main chat started there.
 */
export const BG_TASK = { id: 'bg-7', type: 'shell', status: 'running', description: 'npm test -- the long suite', command: 'npm test -- test/long.test.js' }
export const BG_MAIN = { id: 'bg-9', type: 'shell', status: 'running', description: 'watch the dev server', command: 'npm run dev' }

/**
 * A copy of the kit's defaults/settings.json, for the wiring suites, whose
 * environment can neither read nor import it; test/hooks/settings.test.js holds it to the file.
 */
export const DEFAULTS = {
  enabled: false,
  public: null,
  proof: { rootOnly: null },
  tests: { budget: null, check: 5 },
  findings: { file: false },
  logs: { dir: '.workkit/logs' },
  commit: { attribution: true },
  docs: { bullets: false, paths: ['AGENTS.md', 'README.md', 'docs/'] },
  hooks: {
    beforeSetup: [],
    afterSetup: [],
    beforeUpdate: [],
    afterUpdate: [],
    beforeSitePublish: [],
    afterSitePublish: [],
    beforeBrief: [],
    afterBrief: [],
    beforePublicIntake: [],
    afterPublicIntake: [],
    beforePublicMirror: [],
    afterPublicMirror: [],
    beforePublicClose: [],
    afterPublicClose: [],
    beforeIssueComment: [],
    afterIssueComment: [],
    beforeIssueCreate: [],
    afterIssueCreate: [],
    beforeIssueEdit: [],
    afterIssueEdit: [],
    beforeIssueClose: [],
    afterIssueClose: [],
    beforeIssueTransfer: [],
    afterIssueTransfer: [],
    beforeShip: [],
    afterShip: [],
    beforeEnable: [],
    afterEnable: [],
    beforeHeal: [],
    afterHeal: [],
    beforeNote: [],
    afterNote: [],
    beforeCommit: [],
    afterCommit: [],
    beforePush: [],
    afterPush: [],
    beforeMerge: [],
    afterMerge: [],
    beforeRelease: [],
    afterRelease: [],
    beforePublish: [],
    afterPublish: [],
    beforeDeploy: [],
    afterDeploy: [],
    beforeInstall: [],
    afterInstall: [],
  },
  ci: { windows: false },
  batch: { maxBatches: 10, maxSize: 40 },
  manager: { mode: 'rewrite', enabled: true, tiers: { frontier: 'fable', workhorse: 'opus', fast: 'sonnet' } },
  site: { repo: null, publish: null, url: null, sidebar: null },
  identity: { tokenUrl: 'https://workkit.itwcreativeworks.com/token' },
}

/** A session model id per ladder rung, as $.session.model() answers them. */
export const MODELS = {
  fable: 'claude-fable-5[1m]', opus: 'claude-opus-4-7', sonnet: 'claude-sonnet-4-5', haiku: 'claude-haiku-4-5',
}

/** The fixed clock the brief cases count from, milliseconds since the epoch. */
export const SESSION_NOW = Date.UTC(2026, 9, 21, 12, 0, 0)

/** The UTC calendar date `n` whole days before `now`, the calendar the brief bar counts in. */
export const daysBefore = (n, now = SESSION_NOW) => new Date(now - (n * 86400000)).toISOString().slice(0, 10)

/**
 * brief-status.json as the 9am job writes it: the newest brief `briefDays`
 * back, read off the board `checkedDays` back (today unless the machine was off).
 */
export const briefMarker = (briefDays, checkedDays = 0, now = SESSION_NOW) => ({
  lastBrief: daysBefore(briefDays, now), checkedAt: `${daysBefore(checkedDays, now)}T09:00:00Z`,
})

/**
 * One $.session.messages() row, SessionMessage's shape: an owner or system
 * prompt (`row.user(text)`), a tool's answer (`row.result()`), an assistant
 * turn calling one tool (`row.tool(name, input)`), or one saying `text` alone (`row.say(text)`).
 */
let toolUses = 0
export const row = {
  user: (text = 'do the thing') => ({ role: 'user', text, toolUses: [] }),
  say: (text) => ({ role: 'assistant', text, toolUses: [] }),
  result: () => ({ role: 'user', text: '', toolUses: [], toolResults: [{ tool_use_id: `t${toolUses}`, text: 'ok' }] }),
  tool: (tool, input = {}) => {
    toolUses += 1
    return { role: 'assistant', text: '', toolUses: [{ tool_use_id: `t${toolUses}`, tool, input, text: 'ok' }] }
  },
}

/** The session id of the wiring world's session, and the session a gh journal line names by default. */
export const SID = 'sess-1'

/**
 * One gh journal line as the journal's readers parse it, `{ ms, verb, sub, repo,
 * numbers, add, remove, cwd, session }`: an `issue edit` from the session repo by SID by default,
 * `session: ''` a gh call made outside any session.
 */
export const ghEntry = (over = {}) => ({
  ms: SESSION_NOW, verb: 'issue', sub: 'edit', repo: 'acme/repo', numbers: [], add: [], remove: [], cwd: '/w/repo', session: SID, ...over,
})

/** One issue of a batch plan, `{ repo, number }`, of the session repo unless `repo` names another. */
export const planIssue = (number, repo = 'acme/repo') => ({ repo, number })

/** One batch of a batch plan: its name, its status (`waiting`, `building` or `complete`), and its issues. */
export const planBatch = (name, status, ...issues) => ({ name, status, issues })

/** SID's list in the wiring world's machine folder: the batches its last `workkit batch show` printed. */
export const BATCH_LIST = '/w/home/.workkit/markers/claude-batch-list/sess_1'

/** The text of a list for `root` holding the id and the issues of each of `batches` under its place. */
export const batchList = (root, ...batches) => JSON.stringify({ root, batches: batches.map(({ id, issues }) => ({ id, issues })) })

/** What `gh issue view <n> --json state,labels` answers: `OPEN` or `CLOSED`, and the labels by name. */
export const ghView = (state, ...labels) => ({ state, labels: labels.map((name) => ({ name })) })

/** The journal text the shim appends for `entries`: one line of nine tab-separated fields each, the session last. */
export const journalText = (...entries) => entries
  .map((e) => `${[e.ms, e.verb, e.sub, e.repo, e.numbers.join(','), e.add.join(','), e.remove.join(','), e.cwd, e.session].join('\t')}\n`)
  .join('')
