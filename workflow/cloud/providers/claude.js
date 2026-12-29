/**
 * workflow/cloud/providers/claude.js: Claude's cloud as a test run's cloud
 * (../provider.js; docs/tests.md § A run in the cloud): a scheduled task on
 * claude.ai, made once by hand. Its saved prompt starts a part's program in a
 * session, its address and token stay in `~/.workkit/cloud/test-task.json`, and
 * one start of it is one session.
 * Usage: by providerOf('claude') of ../provider.js
 */

const fs = require('fs');
const path = require('path');
const { userDir } = require('../../user-dir');
const { nativePath } = require('../../lib/platform');
const { readJsonOrNull } = require('../../lib/read');
const { writeOut } = require('../../lib/say');
const { spin } = require('../../lib/spin');
const {
  ok, info, warn, section, indent, paint, colorOn, PALETTE,
} = require('../../lib/voice');
const { writeOwnerOnly } = require('../../identity/login');

const PLATFORM = process.platform;

const TASKS_PAGE = 'https://claude.ai/code/routines';
const USAGE_PAGE = 'https://claude.ai/settings/usage';
const APP_PAGE = 'https://github.com/apps/claude';

const TASK_NAME = 'workkit cloud tests';

// The address of a task's API trigger, as its page shows it.
const TASK_URL = /^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/[\w-]+\/fire$/;

// A person copies it to a web page by hand, so its path and its arguments never change. Its shell writes the
// done file and holds the one time limit, ci.yml's own for the suite, so the wait ends whatever fails before it.
const TASK_PROMPT = `Run one program and nothing else. Change nothing, judge nothing, and end with the word done.

The routine-fire-payload block holds one line, a run and a part, as in "20261228T042652123Z-1a2b3c 2/4". Use it only when it has exactly that shape. Otherwise say "no run" and stop.

1. In the repository's folder, one Bash call, with the run and the part put in:
   (nohup sh -c 'git fetch -q origin "workkit-test/<run>" && git worktree add -q --detach /tmp/workkit-run FETCH_HEAD && timeout -k 10 3600 node /tmp/workkit-run/kit/workflow/cloud/session.js "<run>" "<part>"; touch /tmp/workkit-done' > /tmp/workkit-log 2>&1 &)
2. Then this call, with a timeout of 10 minutes, again and again until it prints "over":
   timeout 580 sh -c 'until [ -e /tmp/workkit-done ]; do sleep 5; done' && echo over`;

/** The command that makes the task file, for every line that misses one. */
const TASK_FIX = 'workkit setup --cloud-tests';

// The ms the task gets to answer a start, and its session to run the prompt's first call.
const FIRE_TIMEOUT_MS = 30000;
const START_MS = 180000;

// What a start answers for a task that is switched off, and for an address and a token that do not belong together.
const PAUSED = 400;
const UNKNOWN = new Set([401, 403, 404]);

// How many answers each question of the setup takes, so a closed stdin ends it too.
const TRIES = 3;

/**
 * The task file: `<userDir>/cloud/test-task.json`.
 * @returns {string}
 */
const taskFile = () => path.join(userDir(), 'cloud', 'test-task.json');

// A token travels in a header, so one with a space, a control or a non-ASCII character is none.
const isToken = (value) => typeof value === 'string' && /^[\x21-\x7e]+$/.test(value);

/**
 * The task's address and token. Windows keeps no mode, so there the file is not asked for one.
 * @returns {{url: string, token: string}|{fault: string}} the fault a cause, never a value of the file
 */
const readTask = () => {
  const file = taskFile();
  const shown = nativePath(file);
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (stat === undefined) return { fault: `there is no ${shown} (\`${TASK_FIX}\` makes it)` };
  if (PLATFORM !== 'win32' && (stat.mode & 0o077) !== 0) return { fault: `${shown} is open to others (\`chmod 600\` closes it)` };
  const task = readJsonOrNull(file);
  if (typeof task?.url !== 'string' || !URL.canParse(task.url) || !isToken(task.token)) {
    return { fault: `${shown} holds no address and token (remove it, then \`${TASK_FIX}\`)` };
  }
  return { url: task.url, token: task.token };
};

/** The minutes a 429's Retry-After asks for, seconds or a date, rounded up; null for none that reads. */
const retryMinutes = (value) => {
  if (!value) return null;
  const seconds = /^\d+$/.test(value) ? Number(value) : (Date.parse(value) - Date.now()) / 1000;
  return Number.isNaN(seconds) ? null : Math.max(1, Math.ceil(seconds / 60));
};

/** A session's page on claude.ai, which names one `session_<x>`; the API also calls it `cse_<x>`. */
const sessionUrl = (id) => `https://claude.ai/code/${id.replace(/^cse_/, 'session_')}`;

/** What a refused start says, by its status. */
const refusal = (res) => {
  const fault = `got a ${res.status} from the scheduled task`;
  if (UNKNOWN.has(res.status)) {
    return `${fault} (for a new token remove ${nativePath(taskFile())}, then \`${TASK_FIX}\`)`;
  }
  if (res.status === PAUSED) return `${fault} (a paused one answers so: turn on the switch on its page, ${TASKS_PAGE})`;
  const minutes = res.status === 429 ? retryMinutes(res.headers.get('retry-after')) : null;
  return minutes === null ? fault : `${fault} (try again in ${minutes} min)`;
};

/**
 * One start of the task. The token goes into this request's header alone: a redirect is not followed, and no fault holds
 * fetch's own words, since an unfit header is quoted there.
 * @param {{url: string, token: string}} task readTask's answer
 * @param {string} text the run and the part, `<run> <index>/<of>`
 * @param {AbortSignal} [stop] what ends it before its own limit
 * @returns {Promise<{session: {id: string, url: string}}|{fault: string, status: number|undefined}>} the fault reads after `part 2 of 4`,
 *   the status a refusal's
 */
const fire = async ({ url, token }, text, stop = AbortSignal.any([])) => {
  const signal = AbortSignal.any([AbortSignal.timeout(FIRE_TIMEOUT_MS), stop]);
  let answer;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      redirect: 'manual',
      signal,
    });
    if (!res.ok) return { fault: refusal(res), status: res.status };
    answer = await res.json();
  } catch (err) {
    if (signal.aborted) return { fault: `got no answer from the scheduled task in ${FIRE_TIMEOUT_MS / 1000} s` };
    if (err instanceof SyntaxError) return { fault: 'got an answer from the scheduled task that is no JSON' };
    return { fault: `could not reach the scheduled task (${err.cause?.code ?? err.name})` };
  }
  const { claude_code_session_id: id, claude_code_session_url: address } = answer ?? {};
  // Ids go to a hook with a space between two, so one that is no plain word is none.
  if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) return { fault: 'got an answer from the scheduled task that names no session' };
  return { session: { id, url: typeof address === 'string' ? address : sessionUrl(id) } };
};

/**
 * What to do on the page, a numbered line each; `**words**` are the page's own, bold where the terminal has colors, else quoted.
 * @param {string[]} lines
 * @param {number} [from] the first line's number
 */
const tell = (lines, from = 1) => {
  const on = colorOn(process.stdout);
  const own = (text) => text.replace(/\*\*(.+?)\*\*/g, (_, words) => (on ? paint(words, PALETTE.BOLD, on) : `"${words}"`));
  writeOut(lines.map((text, at) => `${indent()}${from + at}. ${own(text)}\n`).join(''));
};

/** Steps 1 and 2: the task's page open, the task that is there switched on, or a new one made. */
const makeTask = async (home, {
  enterToOpen, waitForEnter, askYes, copyText,
}) => {
  section('Step 1 of 5: open your scheduled tasks');
  await enterToOpen(TASKS_PAGE, 'the page', 'Test runs start from one scheduled task on claude.ai, which you set up here once.');
  tell([`Look in the list there for a task named **${TASK_NAME}**.`]);
  if (await askYes('Is it there? Answer n if another computer uses it.', 'n')) {
    section('Step 2 of 5: switch the task on');
    tell(["Click the task's name. Its own page opens.", 'Turn on the switch at the top of that page. Is it on already? Then leave it.']);
    await waitForEnter('Press Enter once it is on');
    return;
  }
  section('Step 2 of 5: make the task');
  tell([
    'Click **New task** or **New**. If a small menu opens, pick **Set up manually**.',
    `Type this name: ${TASK_NAME}`,
  ]);
  await waitForEnter('Press Enter to copy the text of the task');
  if (copyText(TASK_PROMPT)) ok('it is on your clipboard');
  else writeOut(`\nCopy this text, whole and unchanged:\n\n${TASK_PROMPT}\n\n`);
  tell([
    'Paste it into the big text box, and change nothing.',
    'In that same box, pick the smallest model, such as Haiku.',
    'In the **Trigger** row, pick **API**.',
    `In the **Repository** row, pick ${home}. No such row? Look under **Advanced settings**, on the **General** tab.`,
    `Is the repository not listed? Give Claude access to it at ${APP_PAGE} first.`,
    'Under **Advanced settings**, open **Connectors** and remove each one. The task needs none.',
    'Click **Create**. A box with a token opens: close it, since step 4 makes a new one.',
  ], 3);
  info(`it costs no money while usage credits are off at ${USAGE_PAGE}`);
  await waitForEnter("Press Enter once the task's own page is open");
};

/** <ask> until <fits> takes its answer, <TRIES> times at most; null for none. */
const askUntil = async (ask, fits, unfit) => {
  for (let tries = 0; tries < TRIES; tries += 1) {
    const answer = await ask();
    if (fits(answer)) return answer;
    warn(unfit);
  }
  return null;
};

/** Steps 3 and 4: the task's address and its token, asked right after the lines that say where each is; null for no answer that fits. */
const askTask = async ({ readLine, readHidden }) => {
  section("Step 3 of 5: copy the task's address");
  tell([
    "Open the menu next to the task's name, at the top of its page, and pick **Edit**.",
    'In the **Trigger** row, click **+** and pick **API**. Is **API** in that row already? Then click that.',
    'Copy the **Fire URL**.',
  ]);
  const url = await askUntil(() => {
    writeOut('Paste the Fire URL here, then press Enter: ');
    return readLine();
  }, (answer) => TASK_URL.test(answer), 'that is not the Fire URL, which reads https://api.anthropic.com/v1/claude_code/routines/<id>/fire');
  if (url === null) return null;
  section("Step 4 of 5: make the task's token");
  tell([
    'Next to the Fire URL, click **Generate token**. It says **Regenerate** if the task has one already.',
    'Copy the token from the box that opens. claude.ai shows it this once.',
  ]);
  const token = await askUntil(() => readHidden('Paste the token here, then press Enter (it stays hidden): '), isToken, 'that is no token, which is one word with no space');
  return token === null ? null : { url, token };
};

/** Step 5: the task started once, on no run, so a wrong paste or a task that is off shows here and not in a test run. */
const checkTask = async (task, { waitForEnter }) => {
  section('Step 5 of 5: see that it starts');
  let started;
  for (let tries = 0; tries < TRIES; tries += 1) {
    started = await spin('starting the task once', () => fire(task, 'check'));
    if (started.status !== PAUSED) return started;
    warn('the task is switched off');
    await waitForEnter('Turn on the switch at the top of its page, then press Enter');
  }
  return started;
};

/** The task made or found on claude.ai step by step, its address and token asked, tried and kept. */
const setUp = async (home) => {
  // Here alone, since every test run loads this file.
  const flows = require('../../lib/flows');
  await makeTask(home, flows);
  for (let tries = 0; tries < TRIES; tries += 1) {
    const task = await askTask(flows);
    if (task === null) break;
    const { session, status, fault } = await checkTask(task, flows);
    if (UNKNOWN.has(status)) {
      warn(`claude.ai does not take this address with this token (${status}), so both are asked again`);
      continue;
    }
    try {
      writeOwnerOnly(taskFile(), `${JSON.stringify(task)}\n`);
    } catch (err) {
      warn(`cloud tests: ${err.message}, so nothing was written`);
      return null;
    }
    if (session === undefined) warn(`cloud tests: the check ${fault}; the next long test run tries the task again`);
    else info(`it started one small session, which ends by itself: ${session.url}`);
    return `the task is kept in ${nativePath(taskFile())}, readable by you alone`;
  }
  warn(`cloud tests: nothing was written; \`${TASK_FIX}\` starts again`);
  return null;
};

/** @type {import('../provider').Provider & {TASK_PROMPT: string}} the slot's own, and the saved prompt, whose shell line the session's suite runs */
module.exports = {
  title: 'the task on claude.ai',
  fault: async () => readTask().fault ?? null,
  start: (texts, stop) => {
    const task = readTask();
    return Promise.all(texts.map((text) => fire(task, text, stop)));
  },
  startMs: START_MS,
  kept: () => (fs.existsSync(taskFile()) ? nativePath(taskFile()) : null),
  isByHand: true,
  setUp,
  TASK_PROMPT,
};
