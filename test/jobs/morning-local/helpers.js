// The shared prologue of the jobs/morning.js local suites beside this one: the
// program as the 9am launchd job runs it, one step each (the runner leg is
// ../morning-cloud/). A scratch HOME and WORKKIT_USER_DIR, a fake `claude`, a fake
// Notifly and a recording `gh` in ~/.local/bin, where the runner's own PATH puts
// it ahead of the real one: nothing reaches GitHub, the screen, or the real home.

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const assert = require('node:assert/strict');
const { mkTmp, SPAWN_TIMEOUT, waitTimedOut } = require('../../lib/harness');
const { recordArgvJs, readArgv } = require('../../lib/argv-log');
const {
  SYSTEM_PATH, NODE_DIR, homeEnv, stubToolJs, pathWith, joinPath, spawnSync,
} = require('../../lib/platform');
const { skipOnUsrLocalBin } = require('../../lib/job-path');
const { mkKitRepo } = require('../../scripts/home/helpers');
const { pathWithout } = require('../../scripts/publish/helpers');
const { OFFLINE } = require('../../lib/gh-stub-answers');
const { STAYS } = require('../../lib/supervise');

const SCRIPT = path.join(__dirname, '..', '..', '..', 'jobs', 'morning.js');
const { INSTRUCTION } = require(path.join(__dirname, '..', '..', '..', 'jobs', 'morning', 'brief', 'brief-payload.js'));
// The title every published brief carries, from the module that owns the
// literal, so this fixture and the step under test read one prefix.
const { BRIEF_TITLE_PREFIX } = require(path.join(__dirname, '..', '..', '..', 'tower', 'api', 'lib', 'history.js'));

// A `gh` call that is the brief's business with the board: listing today's
// posts, resolving a category, creating the Discussion.
const BRIEF_GH = /discussions\(first|discussionCategories|createDiscussion/;

const cleanup = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} };

// The date a Discussion would be titled with is the local one (`date
// '+%Y-%m-%d'`), which is not always today in UTC.
const today = () => new Date().toLocaleDateString('en-CA');

/**
 * A scratch home, a fake `claude` printing `response` and exiting `status`, and a fake Notifly. `logsDir:
 * false` / `transcripts: false` leave ~/Library/Logs / ~/.claude/projects out. `home` names the home repo
 * (null: nowhere to publish). `badSettings` writes an unparseable settings file. `posted` is the discussions
 * already there, `{ title, body }`. `ghFails` makes every API call refuse, OFFLINE on stderr. `dispatch` is
 * whether `gh workflow run` lands (false: a briefless morning). `secrets` is the names `gh secret list`
 * reports, both by default. `homeClone` adds a home clone at `<WORKKIT_USER_DIR>/tower` whose remote is a local
 * bare repo (WORKKIT_HOME_REMOTE), so every push runs offline. `ccChangelog` is the upstream CHANGELOG the news
 * read is pointed at. `notifier` is where the fake Notifly sits: 'seam' names it through WORKKIT_NOTIFLY_PATH, 'home-app'
 * puts it inside ~/Applications/Notifly.app with no seam, 'none' leaves no notifier and no seam.
 */
const mkWorld = ({
  response = 'HEADLINE: one thing today.\nIN FLIGHT: nothing.\n', status = 0, logsDir = true,
  home: homeRepo = null, posted = [], ghFails = false, ccChangelog = null, badSettings = false,
  dispatch = false, secrets = ['CLAUDE_CODE_OAUTH_TOKEN', 'WORKKIT_GITHUB_TOKEN'],
  secretsUnlistable = false,
  transcripts = true, homeClone = false, notifier = 'seam',
} = {}) => {
  const root = mkTmp('morning-local-');
  const bin = path.join(root, 'bin');
  const home = path.join(root, 'home');
  const workflowHome = path.join(root, 'workflow-home');
  fs.mkdirSync(bin, { recursive: true });
  fs.mkdirSync(workflowHome, { recursive: true });
  fs.writeFileSync(
    path.join(workflowHome, 'settings.json'),
    badSettings
      ? '{ "site": { "repo": '
      : JSON.stringify({ site: { repo: homeRepo, publish: false, url: null } }, null, 2),
  );
  // The home clone the reconcile step refreshes, and the tiny
  // stand-in for `tower/app` the site publish syncs into it: the real project
  // would only make this fixture slower, and neither step is the other's test.
  const tower = path.join(workflowHome, 'tower');
  let homeRemote = null;
  if (homeClone) {
    homeRemote = path.join(root, 'remote.git');
    spawnSync('git', ['init', '-q', '--bare', '-b', 'main', homeRemote], { encoding: 'utf8' });
    spawnSync('git', ['clone', '-q', homeRemote, tower], { encoding: 'utf8' });
    fs.mkdirSync(path.join(root, 'tower-app'), { recursive: true });
    fs.writeFileSync(path.join(root, 'tower-app', 'package.json'), '{\n  "name": "tower-fixture"\n}\n');
  }

  // ~/Library/Logs is a directory every macOS home already has; the fixture home
  // is bare, so it is created here rather than by the job.
  if (logsDir) fs.mkdirSync(path.join(home, 'Library', 'Logs'), { recursive: true });
  // The session transcripts the summaries step is gated on. Empty is enough:
  // the step's own guards call that a quiet day.
  if (transcripts) fs.mkdirSync(path.join(home, '.claude', 'projects'), { recursive: true });

  const claudeLog = path.join(root, 'claude-argv.log');
  const claudePathLog = path.join(root, 'claude-path.log');
  const notifLog = path.join(root, 'notifly-argv.log');
  const claude = stubToolJs(bin, 'claude', [
    recordArgvJs(JSON.stringify(claudeLog)),
    `require('fs').appendFileSync(${JSON.stringify(claudePathLog)}, \`\${process.env.PATH}\\n\`);`,
    `process.stdout.write(${JSON.stringify(response)});`,
    `process.exitCode = ${status};`,
  ].join('\n'));
  // The app's own layout: the executable inside the bundle is Contents/MacOS/Notifly.
  const notifierDir = notifier === 'home-app'
    ? path.join(home, 'Applications', 'Notifly.app', 'Contents', 'MacOS') : bin;
  fs.mkdirSync(notifierDir, { recursive: true });
  const notifly = notifier === 'none' ? null : stubToolJs(notifierDir, notifier === 'home-app' ? 'Notifly' : 'notifly',
    recordArgvJs(JSON.stringify(notifLog)));

  // The `gh` the publish speaks to and the news cursor reads back through. Every
  // world gets it: a recorder that logged nothing proves a skip, and it keeps
  // the real `gh` off the path.
  const ghLog = path.join(root, 'gh-argv.log');
  const bodyLog = path.join(root, 'posted-body.md');
  const localBin = path.join(home, '.local', 'bin');
  fs.mkdirSync(localBin, { recursive: true });
  const nodes = posted.map(({ title, body = '' }) => JSON.stringify({
    title, createdAt: `${today()}T09:00:00Z`, body,
  })).join(',');
  // An empty list still prints its one newline, as printf with no arguments does.
  const listing = secrets.map((n) => `${n}\tUpdated 2026-07-01\n`).join('') || '\n';
  stubToolJs(localBin, 'gh', [
    "const fs = require('fs');",
    recordArgvJs(JSON.stringify(ghLog)),
    ...(ghFails ? [`fs.writeSync(2, ${JSON.stringify(`${OFFLINE}\n`)});`, 'process.exit(1);'] : []),
    'const argv = process.argv.slice(2);',
    "const all = argv.join(' ');",
    // The cloud trigger. A refusal is the morning that gets no brief at all.
    `if (all.startsWith('workflow run')) process.exitCode = ${dispatch ? 0 : 1};`,
    // The secrets the runner needs, checked before the day is handed to it. Both
    // are required, so each world names exactly the ones it carries.
    `else if (all.startsWith('secret list')) ${secretsUnlistable ? 'process.exitCode = 1;' : `process.stdout.write(${JSON.stringify(listing)});`}`,
    "else if (all.includes('createDiscussion')) {",
    // The body travels as `@file` and the file goes away with the run, so
    // what was published is kept here for the assertions.
    `  for (const a of argv) if (a.startsWith('body=@')) fs.appendFileSync(${JSON.stringify(bodyLog)}, fs.readFileSync(a.slice('body=@'.length)));`,
    `  process.stdout.write(${JSON.stringify('{"data":{"createDiscussion":{"discussion":{"url":"https://github.com/owner/private-home/discussions/9"}}}}')});`,
    "} else if (all.includes('discussionCategories')) {",
    `  process.stdout.write(${JSON.stringify('{"data":{"repository":{"id":"R_kdt","hasDiscussionsEnabled":true,"discussionCategories":{"nodes":[{"id":"DIC_0","name":"General"}]}}}}')});`,
    "} else if (all.includes('discussions(first')) {",
    `  process.stdout.write(${JSON.stringify(`{"data":{"repository":{"discussions":{"nodes":[${nodes}]}}}}`)});`,
    "} else process.stdout.write('{}');",
  ].join('\n'));

  // The upstream CHANGELOG the news read is pointed at. `/dev/null` is the
  // module's silent-skip path: an empty body, no version, no line.
  let ccSource = 'file:///dev/null';
  if (ccChangelog) {
    const file = path.join(root, 'cc-changelog.md');
    fs.writeFileSync(file, ccChangelog);
    ccSource = pathToFileURL(file).href;
  }

  const env = homeEnv(home, {
    ...process.env,
    ...(notifier === 'seam' ? { WORKKIT_NOTIFLY_PATH: notifly } : {}),
    PATH: pathWith(bin),
    // The summaries step's one seam: where it looks for the home repo.
    WORKKIT_USER_DIR: workflowHome,
    WORKKIT_CC_CHANGELOG: ccSource,
    // The runner is read from a committed copy of the kit, never this checkout,
    // whose HEAD lags its edits.
    WORKKIT_KIT_DIR: mkKitRepo(root),
    ...(homeClone ? {
      WORKKIT_HOME_REMOTE: homeRemote,
      WORKKIT_TOWER_APP: path.join(root, 'tower-app'),
    } : {}),
  });
  // This suite is the machine's environment, and the script asks Actions' own
  // variable which one it woke up in.
  delete env.GITHUB_ACTIONS;
  if (notifier !== 'seam') delete env.WORKKIT_NOTIFLY_PATH;

  return {
    root,
    home,
    workflowHome,
    tower,
    homeRemote,
    notifly,
    localBin,
    ghLog,
    nightlyLog: path.join(home, 'Library', 'Logs', 'claude-nightly.log'),
    calls: () => readArgv(claudeLog),
    // The PATH each send ran under, one entry per call.
    sendPaths: () => (fs.existsSync(claudePathLog)
      ? fs.readFileSync(claudePathLog, 'utf8').split('\n').filter(Boolean) : []),
    notifs: () => readArgv(notifLog),
    ghCalls: () => readArgv(ghLog),
    // What the publish doctrine actually claims about a machine with nowhere to
    // publish: no discussion is listed, resolved or created. A version probe or
    // an auth check is not a brief reaching GitHub.
    briefGhCalls: () => readArgv(ghLog).filter((c) => BRIEF_GH.test(c.join(' '))),
    created: () => readArgv(ghLog).filter((c) => c.join(' ').includes('createDiscussion')),
    dispatched: () => readArgv(ghLog).filter((c) => c[0] === 'workflow' && c[1] === 'run'),
    postedBody: () => (fs.existsSync(bodyLog) ? fs.readFileSync(bodyLog, 'utf8') : ''),
    // The stale-brief marker, read back the way the session hook
    // reads it: null when the step wrote none.
    markerFile: path.join(workflowHome, 'brief-status.json'),
    marker: () => {
      const file = path.join(workflowHome, 'brief-status.json');
      return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    },
    log: () => {
      const file = path.join(home, 'Library', 'Logs', 'claude-daily.log');
      return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    },
    env,
  };
};

const runJob = (world, args = []) => spawnSync(process.execPath, [SCRIPT, ...args], {
  encoding: 'utf8',
  timeout: SPAWN_TIMEOUT,
  env: world.env,
});

// The seeded copy as a checkout that has moved on leaves it: committed and
// pushed, the way the last `workkit setup` left it, and a version behind.
const STALE_RUNNER = '# last month’s runner\n';
const plantStaleRunner = (world) => {
  const file = path.join(world.tower, 'brief', 'jobs', 'morning.js');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, STALE_RUNNER);
  const git = (...args) => spawnSync('git', ['-C', world.tower, ...args], { encoding: 'utf8' });
  git('add', '-A');
  git('-c', 'user.name=seed', '-c', 'user.email=seed@localhost', 'commit', '-q', '-m', 'chore(home): seed the cloud brief runner');
  git('push', '-q', '-u', 'origin', 'main');
  return file;
};

// A commit made on the home remote by somebody else (another machine's publish,
// or an edit on GitHub): it leaves this clone behind, and a clone that has not
// caught up cannot push anything it seeds.
const pushFromElsewhere = (world, file, content) => {
  const other = path.join(world.root, 'other-clone');
  spawnSync('git', ['clone', '-q', world.homeRemote, other], { encoding: 'utf8' });
  fs.writeFileSync(path.join(other, file), content);
  const git = (...args) => spawnSync('git', ['-C', other, ...args], { encoding: 'utf8' });
  git('add', '-A');
  git('-c', 'user.name=other', '-c', 'user.email=other@localhost', 'commit', '-q', '-m', `chore: ${file}`);
  git('push', '-q', 'origin', 'main');
};

const subjects = (dir) => spawnSync('git', ['-C', dir, 'log', '--pretty=%s'], { encoding: 'utf8' })
  .stdout.split('\n').filter(Boolean);

const REFRESH = 'chore(home): refresh the cloud brief runner';

// The notification is fired detached on purpose: Notifly does not return until
// it is dismissed, and the job must never wait on a human. So the job exits
// before the recorder has written, and an assertion on it has to wait a moment,
// through the case's context <t>.
const notified = async (t, world) => {
  await t.waitFor(() => assert.ok(world.notifs().length > 0, 'no notification was fired'), { timeout: SPAWN_TIMEOUT });
  return world.notifs()[0];
};

// The first notification whose message matches: the summaries step fires its
// own, so "the brief's notification" is the one that says so, not the first one
// recorded.
const notifiedMatching = async (t, world, pattern) => {
  const match = () => world.notifs().find((c) => pattern.test(c[c.indexOf('--message') + 1] || ''));
  await t.waitFor(() => assert.notStrictEqual(match(), undefined, `no notification matching ${pattern} was fired`), { timeout: SPAWN_TIMEOUT });
  return match();
};

// The detached notifier's moment before a case removes its world: over once a
// notification lands, or after a short bound when none comes, so a timed-out wait stands.
const settle = (t, world) => t.waitFor(() => assert.ok(world.notifs().length > 0), { timeout: 500 }).catch((err) => { if (!waitTimedOut(err)) throw err; });

// The system tools, the fake ones and the suite's node: no /usr/local/bin
// unless the job adds it.
const withBarePath = (world) => { world.env.PATH = joinPath(path.join(world.root, 'bin'), SYSTEM_PATH, NODE_DIR); };

// The programs the shell morning leaned on, which the Node one starts none of.
const SHELL_TOOLS = ['jq', 'awk', 'sed', 'base64', 'timeout'];

/**
 * The world as a machine without `gone`: the fake tools ahead of a mirror of
 * the system's with none of them, the suite's node among it. The job's own
 * PATH line reaches /opt/homebrew/bin and /usr/local/bin, where a machine may
 * keep one, so ~/.local/bin, first on that line, answers each as a missing
 * command does.
 */
const withoutTools = (world, gone = SHELL_TOOLS) => {
  world.env.PATH = joinPath(path.join(world.root, 'bin'), pathWithout(...gone));
  for (const tool of gone) {
    stubToolJs(world.localBin, tool, `process.stderr.write(${JSON.stringify(`${tool}: command not found\n`)});\nprocess.exitCode = 127;`);
  }
};

/**
 * A `gh` in place of the world's that never answers a call matching `hangOn`
 * (a RegExp, as source text), its pid written to the file it returns; any other
 * call answers as the world's does on a machine: the dispatch lands, both
 * secrets are listed, and an API call gets `{}`.
 */
const hangingGh = (world, hangOn) => {
  const pidFile = path.join(world.root, 'gh-hung.pid');
  stubToolJs(world.localBin, 'gh', [
    'const argv = process.argv.slice(2);',
    recordArgvJs(JSON.stringify(world.ghLog), 'argv'),
    "const all = argv.join(' ');",
    `if (${hangOn}.test(all)) {`,
    `  require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));`,
    `  ${STAYS};`,
    "} else if (all.startsWith('secret list')) {",
    "  process.stdout.write('CLAUDE_CODE_OAUTH_TOKEN\\tUpdated 2026-07-01\\nWORKKIT_GITHUB_TOKEN\\tUpdated 2026-07-01\\n');",
    "} else if (!all.startsWith('workflow run')) {",
    "  process.stdout.write('{}');",
    '}',
  ].join('\n'));
  return pidFile;
};

/**
 * Every node the morning starts, its own among them, loads a file first that
 * ends the one whose program is `name` (a file name, as `brief-payload.js`) at
 * once: `said` on stderr and exit `code`, as a program that crashed on load.
 */
const crashing = (world, name, code, said) => {
  const preload = path.join(world.root, `crash-${name}`);
  fs.writeFileSync(preload, [
    `if (require('path').basename(process.argv[1] || '') === ${JSON.stringify(name)}) {`,
    `  process.stderr.write(${JSON.stringify(`${said}\n`)});`,
    `  process.exit(${code});`,
    '}',
  ].join('\n'));
  world.env.NODE_OPTIONS = `--require ${preload}`;
};

// The job's bound as a case shortens it, in milliseconds: long enough for a step
// that answers on a loaded machine, short against one that never does.
const SHORT_BOUND = '20000';

/** A morning stopped by a bad time variable: exit 1, `line` once in the log and once on stderr, no stack in either. */
const refusedWith = (world, res, line) => {
  assert.strictEqual(res.status, 1, `a bad value is no morning: ${res.stderr}`);
  for (const [where, text] of [['the log', world.log()], ['stderr', res.stderr]]) {
    assert.strictEqual(text.split(line).length - 1, 1, `the refusal line once in ${where}: ${text}`);
    assert.doesNotMatch(text, /^ +at /m, `no stack in ${where}`);
  }
};

module.exports = {
  SCRIPT, INSTRUCTION, BRIEF_TITLE_PREFIX, cleanup, mkWorld, runJob, STALE_RUNNER, plantStaleRunner,
  pushFromElsewhere, subjects, REFRESH, notified, notifiedMatching, settle,
  skipOnUsrLocalBin, withBarePath, SHELL_TOOLS, withoutTools, hangingGh, crashing, SHORT_BOUND, refusedWith,
};
