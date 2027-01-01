// The fixtures both test halves share, as one ES module: the logic suites reach
// it through test/lib/mods-inputs.js, test/lib/git-repo.js and the capture-guard
// helpers (Node requires it), the wiring suites through test/lib/mod-world.ts or
// directly (the engine imports it).

/**
 * The limit, in ms, every wiring test runs under (test/lib/mod-testing.ts), in place of the
 * testing kit's own 5 s; test/scripts/mod-testing.test.js holds it to the kit's SPAWN_TIMEOUT.
 */
export const TEST_WAIT = 60000

/** The drive the kit's own folder is on where the engine runs the wiring suites, `C:` on Windows; '' anywhere else, and in Node. */
export const KIT_DRIVE = /^[A-Za-z]:/.exec(import.meta.dir ?? '')?.[0] ?? ''

/**
 * The folder every made-up path stands under, `/w`, on Windows `C:/w`: a folder there is on a drive, and the engine puts
 * a path that names none on the kit's. A suite spells its paths from here, so a path it sets or expects is the one the kit answers.
 */
export const WORLD = `${KIT_DRIVE}/w`

/**
 * A repo's .workkit/settings.json text: `current` as the kit writes it, `extraKey`
 * the same opt-in carrying one more key, for a case that edits the file.
 */
export const OPT_IN_SHAPES = {
  extraKey: '{\n  "enabled": true,\n  "note": "kept"\n}\n',
  current: '{\n  "enabled": true\n}\n',
}

/** A repo's settings file with a stray comma, and the engine's line for it in the repo at `root`, as `--announce` prints it. */
export const BROKEN = '{ "enabled": true, }\n'
export const faultLine = (root) => `${root}/.workkit/settings.json is not valid JSON: Expected double-quoted property name in JSON at position 19, so workkit is off in this repo; fix it or remove it`

/** safety:capture-guard's refusal of a read of the capture file outside a triage run. */
export const CAPTURE_READ = "capture-guard: BLOCKED reading .workkit/capture.md: it is the owner's capture surface, and its contents are read only during a triage run.\nRun the workkit:triage skill, which records the marker this guard checks, and read it there; the line at the chat's first message already says whether it has entries."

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
  autoEnable: false,
  public: null,
  proof: { rootOnly: null, homeFiles: [] },
  tests: {
    budget: null, check: 5, cloud: {
      provider: 'claude', when: 'never', minutes: 5, load: 2, parts: 8, maxPerHour: 30,
    },
  },
  decisions: { ask: 'some' },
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
    afterCloudTest: [],
  },
  ci: { windows: false },
  batch: { maxBatches: 10, maxSize: 40 },
  snapshot: { keepDays: 7 },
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
  ms: SESSION_NOW, verb: 'issue', sub: 'edit', repo: 'acme/repo', numbers: [], add: [], remove: [], cwd: `${WORLD}/repo`, session: SID, ...over,
})

/** One issue of a batch plan, `{ repo, number }`, of the session repo unless `repo` names another. */
export const planIssue = (number, repo = 'acme/repo') => ({ repo, number })

/** One batch of a batch plan: its name, its status (`waiting`, `building` or `complete`), and its issues. */
export const planBatch = (name, status, ...issues) => ({ name, status, issues })

/** What `gh issue view <n> --json state,labels` answers: `OPEN` or `CLOSED`, and the labels by name. */
export const ghView = (state, ...labels) => ({ state, labels: labels.map((name) => ({ name })) })

/** The journal text the shim appends for `entries`: one line of nine tab-separated fields each, the session last. */
export const journalText = (...entries) => entries
  .map((e) => `${[e.ms, e.verb, e.sub, e.repo, e.numbers.join(','), e.add.join(','), e.remove.join(','), e.cwd, e.session].join('\t')}\n`)
  .join('')

/** An issue link as the agent writes one in a reply, `[name#N](url)`, its repo `owner/name`. */
export const issueLink = (repo, number) => `[${repo.split('/').pop()}#${number}](https://github.com/${repo}/issues/${number})`

/** The lines of what is open in a reader request's system text, each opening with its key (`k1. ...`). */
export const openKeyLines = (system) => String(system).split('\n').filter((line) => /^k[0-9]+\. /.test(line))

/**
 * A fake reader's reply to one request: yes to each open line `approve` matches and no to each `refuse` does, named
 * by its key, with `no`, its answer about the deploy (null unless given) and a count for each other word given.
 */
export const readerReply = (request, {
  approve = null, refuse = null, no = [], deploy = null, ...counts
} = {}) => {
  const verdictOn = (line) => (refuse?.test(line) ? 'no' : approve?.test(line) ? 'yes' : null)
  const asks = Object.fromEntries(openKeyLines(request.system).map((line) => [line.slice(0, line.indexOf('.')), verdictOn(line)]))
  return JSON.stringify({ ...counts, deploy, asks, no })
}

// The fix a chat holding no work folder is refused with, in its order.
const FIX_ORDER = ['workkit work show', 'workkit work take <work>', 'workkit work new <work>']

/**
 * What a text misses of the work-guard's refusal of `what`, null when it holds the refusal's head, then
 * show, take and new in that order, then the one line to the owner.
 * @param {string|null} text a refusal, or the output holding one
 * @param {string} what the refused step as the head names it: `writing <file>`, `this issue create`, `this pr create`
 * @returns {string|null}
 */
export const refusalMiss = (text, what) => {
  const head = `work-guard: BLOCKED ${what}: this chat holds no work folder.`
  const start = (text ?? '').indexOf(head)
  if (start < 0) return `no refusal head "${head}" in: ${text}`
  const rest = text.slice(start + head.length)
  const at = FIX_ORDER.map((cmd) => rest.indexOf(cmd))
  if (!at.every((i, n) => i >= 0 && (n === 0 || i > at[n - 1]))) return `not show, then take, then new, in: ${rest}`
  return rest.includes('one line') ? null : `no one line to the owner in: ${rest}`
}

/**
 * The work-guard's refusal of `what` to a subagent of a chat holding no work folder, whole: stop and report to the
 * manager, never a take or a new of its own, so parallel workers never race to make one.
 * @param {string} what the refused step as the head names it
 * @returns {string}
 */
export const agentRefusal = (what) => `work-guard: BLOCKED ${what}: this chat holds no work folder.\nStop and report to the manager that this chat holds no work folder; never run workkit work take or workkit work new yourself, since the manager takes or makes the one folder its agents work in.`
