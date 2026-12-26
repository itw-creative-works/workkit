/**
 * workflow/identity/gate.js: the gh shim's gate, `judge(<cwd, gh argv...>, env)`
 * in the shim's process, or `node gate.js <cwd> <gh argv...>` as a program.
 * It reads the call from its real argv: the leak scan (safety:issue-guard) on every call but a send
 * to the secret store; where the shim found the session's gates rule (`WORKKIT_GATE_JUDGES=1`, its
 * `sessionJudges`) the reach, work folder, label, filing and text gates (safety:reach-guard, work-guard, proof-guard,
 * spec-guard, findings-guard), each through its verdict in hooks/mods; elsewhere the same ones, where the session's own
 * root opted in (`reachJudges`), all but the reach judged from that root. Code 0 passes, with the journal line of a write
 * (the program prints it on stdout) and `undo`, which gives back the grants the call took when
 * it then ends non-zero; 1 bounces, the hook's text on stderr. The repo is the one the shim
 * resolved (`WORKKIT_GATE_REPO`), and every gh read runs the real gh (`WORKKIT_REAL_GH`), never the shim.
 */

const path = require('path');
const { parseEnv } = require('util');
const { ioIn } = require('../lib/io');
const { spawnSync } = require('../lib/run');
const { ownRun, standingRuns } = require('../lib/run-id');
const { slugFromGhRepo } = require('../slug');
const { isCloud } = require('../lib/cloud');
const {
  subOf, readArgv, filesOf, flagRepo, flagOn, postsNothing, cloudServed, ISSUE_URL, THREADS_ROUTE, repoRoute,
} = require('../../hooks/mods/argv.js');

const MODS = path.join(__dirname, '..', '..', 'hooks', 'mods');
const REST = path.join(__dirname, 'rest.js');

const JOURNALED = new Set(['issue', 'pr', 'label']);

// The most text of a call's files the leak scan takes, 1 MiB together: far past GitHub's cap on a body or a release's
// notes, and scanned in well under a second.
const SCAN_BYTES = 1024 * 1024;
// The verbs whose files the leak scan alone reads, and where a long high-entropy run is common.
const SCANNED_ALONE = new Set(['gist', 'release']);

const ISSUE_PATH = repoRoute('issues/([0-9]+)(/labels(?:/([^/]+))?)?$');
// A repo's issues route itself, where a POST files an issue.
const ISSUES_PATH = repoRoute('issues/?$');
// A repo's issues or pull requests, or any path below them: the owner and name it names.
const THREADS_PATH = repoRoute(`${THREADS_ROUTE}(?:/|$)`);

const mod = (name) => require(path.join(MODS, `${name}.js`));

// A call's words (readArgv): each flag's values by its long name, and the positionals in order.
function flagsOf(argv) {
  const flags = {};
  const positionals = [];
  for (const { name, value } of readArgv(argv)) {
    if (name === null) positionals.push(value);
    else (flags[name] ??= []).push(value);
  }
  return { flags, positionals };
}

// A label flag's values, each comma list split and trimmed.
const labelsOf = (values = []) => values.flatMap((v) => String(v).split(',')).map((v) => v.trim()).filter(Boolean);

// An api field's `key=value` pairs, `-f` and `-F` alike, the file a `-F <key>=@<file>` value is read from beside it.
const fieldsOf = (flags) => ['--field', '--raw-field'].flatMap((flag) => (flags[flag] ?? []).map((given) => {
  const pair = String(given);
  const value = pair.slice(pair.indexOf('=') + 1);
  return { key: pair.slice(0, Math.max(pair.indexOf('='), 0)), value, file: flag === '--field' && value.startsWith('@') ? value.slice(1) : null };
}));

// The api endpoint as GitHub's path: the host and leading slash off, the query dropped, gh's placeholders in both its
// spellings (`{owner}` and `:owner`, `{repo}` and `:repo`) filled from the resolved repo.
function endpointOf(raw, repo) {
  const [owner = '', name = ''] = repo.split('/');
  return String(raw ?? '').replace(/^https:\/\/api\.github\.com\//, '').replace(/^\/+/, '').replace(/\?.*$/, '')
    .replace(/\{owner\}|:owner\b/g, owner).replace(/\{repo\}|:repo\b/g, name);
}

// The marks of an edit's step whose call writes the issue's title or body too.
const textEdits = (title, body) => ({ ...(title ? { title } : {}), ...(body ? { body } : {}) });

// What an --input JSON sends of an issue, as sentOf answers it. The labels route takes the bare list too.
function sentIn(text) {
  const json = mod('settings').parseJson(text);
  const {
    title, body, labels, state, state_reason: reason,
  } = Array.isArray(json) ? { labels: json } : json ?? {};
  const said = (value) => (value === undefined ? undefined : String(value ?? ''));
  return {
    title: said(title),
    body: said(body),
    labels: [labels ?? []].flat().map((label) => String(label?.name ?? label)),
    states: [state],
    reasons: [reason],
  };
}

// What a call sends of an issue: its title and its body, undefined for one it does not send, each from the flag, the file
// or the api field that carries it, or from the --input JSON, which gh sends as the whole body; its labels and states, the
// JSON's before the fields' gh then puts in the query, and why it closes. A text the gate could not read is an empty one.
function sentOf({ input, ...parts }, bodies) {
  const read = (file) => bodies.find((body) => body.file === file)?.text ?? '';
  if (input !== null) {
    const sent = sentIn(read(input));
    return { ...sent, labels: [...sent.labels, ...parts.labels], states: [...sent.states, ...parts.states] };
  }
  const textOf = (part) => (part === null ? undefined : part.file === null ? part.value : read(part.file));
  return { ...parts, title: textOf(parts.title), body: textOf(parts.body) };
}

// The steps a write to one issue makes of what it sends (sentOf): its close, then the edit of its labels and its text; a
// write to its labels route (`isLabels`) takes labels alone. `replaces` marks an edit whose labels are the whole list the
// issue is left with, those it already carries among them; one that sends a text alone leaves its labels as they are.
function stepsOf({ number, isLabels, replaces }, sent) {
  const { title, body, labels, states } = isLabels ? { labels: sent.labels, states: [] } : sent;
  const text = textEdits(title !== undefined, body !== undefined);
  const hasLabels = labels.length > 0;
  return [
    ...(states.includes('closed') ? [{ sub: 'close', number, add: [], remove: [] }] : []),
    ...(hasLabels || Object.keys(text).length > 0 ? [{ sub: 'edit', number, add: labels, remove: [], replaces: replaces && hasLabels, ...text }] : []),
  ];
}

// What an api call is by its steps: the subcommand they make, `sub` with none, their labels, and whether their close,
// made of what the call sends, builds nothing.
const byStepsOf = (steps, sub, { reasons }) => {
  const closes = steps.some((step) => step.sub === 'close');
  return {
    steps,
    sub: closes ? 'close' : (steps[0]?.sub ?? sub),
    add: steps.flatMap((step) => step.add),
    remove: steps.flatMap((step) => step.remove),
    nothingBuilt: closes && reasons.some((reason) => reason === 'not_planned' || reason === 'duplicate'),
  };
};

// An api call: its method, its write kind, the issue steps a write to an
// issue or its labels carries, and what a POST of a new issue files.
function apiCall(flags, positionals, repo, files) {
  const endpoint = endpointOf(positionals[0], repo);
  const fields = fieldsOf(flags);
  const sends = fields.length > 0 || Boolean(flags['--input']);
  // gh reads a repeated flag's last value.
  const method = String(flags['--method']?.at(-1) || (sends ? 'POST' : 'GET')).toUpperCase();
  const graphql = endpoint === 'graphql';
  const { nodeIds } = mod('reach-guard');
  const { mutates } = mod('graphql');
  const field = (key) => fields.filter((f) => f.key === key).map((f) => f.value);
  const last = (key) => fields.findLast((f) => f.key === key) ?? null;
  // A graphql call's document is its `query` field; every other field is a variable.
  const documents = graphql ? field('query') : [];
  const write = graphql ? documents.some(mutates) : method !== 'GET' && method !== 'HEAD';
  const at = endpoint.match(ISSUE_PATH);
  // Every path under a repo's issues or pull requests names that repo, a comment by id's too.
  const under = endpoint.match(THREADS_PATH);
  const given = {
    title: last('title'),
    body: last('body'),
    input: flags['--input']?.at(-1) ?? null,
    labels: [...field('labels[]'), ...field('labels')],
    states: field('state'),
    reasons: field('state_reason'),
  };
  const filed = method === 'POST' && ISSUES_PATH.test(endpoint) ? given : null;
  // GitHub's POST to an issue's labels adds to them; a PUT there and any write to the issue itself put a new list in their place.
  const edited = at && write && method !== 'DELETE' ? {
    ...given, number: at[3], isLabels: Boolean(at[4]), replaces: !at[4] || method === 'PUT',
  } : null;
  const dropped = at?.[5] && method === 'DELETE' ? [{ sub: 'edit', number: at[3], add: [], remove: [decodeURIComponent(at[5])] }] : [];
  // The --input JSON's part waits for the files' texts (withBodies).
  const steps = edited ? stepsOf(edited, sentOf({ ...edited, input: null }, [])) : dropped;
  return {
    ...byStepsOf(steps, graphql ? 'graphql' : method.toLowerCase(), given),
    repo: under ? `${under[1]}/${under[2]}` : repo,
    dest: '',
    ids: graphql ? nodeIds(fields.map((f) => f.value)) : [],
    numbers: at ? [at[3]] : [],
    title: null,
    // The body files a graphql document can ride in: an --input body (its `query`) and `-F query=@<file>`.
    queryFiles: files.filter(({ key }) => key === null || key === 'query').map(({ file }) => file),
    documents,
    method,
    endpoint,
    filed,
    edited,
    kind: write ? 'write' : 'read',
  };
}

/**
 * The call a gh argv makes: verb, subcommand (an api call's method, `graphql` for
 * a graphql one), repo (an api path's under its issues or pull requests, else `repo`,
 * else `--repo` or an issue or pull request URL), a transfer's `dest` slug (else ''),
 * a graphql call's node ids and `query` field values (`ids`, `documents`), the numbers, labels added and removed, title,
 * body files (an api call's `queryFiles` too), api method and endpoint, one step per issue or pull request named (an api
 * issue write as its `edit` or `close`, a create's one step with its title), what a filing or an issue edit sends
 * (`filed`, `edited`; else null), whether a close builds nothing (`not planned`, `duplicate`, `--duplicate-of`), and whether it writes.
 * @param {string[]} argv gh's argv, the verb first
 * @param {string} [repo] the repo the shim resolved, '' for none
 * @returns {object}
 */
function classify(argv, repo = '') {
  const [verb = ''] = argv;
  const { flags, positionals } = flagsOf(argv);
  const files = filesOf(argv);
  const bodyFiles = files.map(({ file }) => file);
  const help = flagOn(flags['--help']);
  if (verb === 'api') return { verb, ...apiCall(flags, positionals, repo, files), bodyFiles, ...(help ? { kind: 'read' } : {}) };
  const sub = subOf(argv);
  let urlRepo = '';
  const numbers = [];
  for (const word of verb === 'label' ? [] : positionals) {
    const url = word.match(ISSUE_URL);
    if (url) urlRepo ||= `${url[1]}/${url[2]}`;
    const n = url ? url[4] : word.replace(/^#/, '');
    if (/^[0-9]+$/.test(n) && !numbers.includes(n)) numbers.push(n);
  }
  const lastRepo = flags['--repo']?.at(-1);
  const repoFlag = lastRepo ? slugFromGhRepo(lastRepo) ?? '' : '';
  const add = labelsOf(sub === 'create' ? flags['--label'] : flags['--add-label']);
  const remove = labelsOf(flags['--remove-label']);
  const reason = String(flags['--reason']?.at(-1) ?? '').toLowerCase().replace(/[\s_]+/g, ' ').trim();
  const labeled = sub === 'edit' || sub === 'create';
  const title = flags['--title']?.at(-1) ?? null;
  const body = flags['--body']?.at(-1) ?? null;
  const bodyFile = flags['--body-file']?.at(-1) ?? null;
  const given = {
    title: title === null ? null : { value: title, file: null },
    body: (body ?? bodyFile) === null ? null : { value: body, file: bodyFile },
    input: null,
    labels: add,
    states: [],
    reasons: [],
  };
  // `gh issue transfer <N> <destination>`: the destination is the positional after the issue.
  const dest = verb === 'issue' && sub === 'transfer' && positionals[1] ? slugFromGhRepo(positionals[1]) ?? '' : '';
  const steps = numbers.map((number) => ({
    sub, number, add: labeled ? add : [], remove: labeled ? remove : [], ...(sub === 'edit' ? textEdits(given.title !== null, given.body !== null) : {}),
  }));
  const isFiling = verb === 'issue' && sub === 'create';
  // An issue create names no number yet, so its one step carries the title instead.
  if (isFiling) steps.push({ sub, number: null, add, remove, title });
  return {
    verb,
    sub,
    repo: repo || repoFlag || urlRepo,
    dest,
    ids: [],
    numbers,
    add,
    remove,
    title,
    bodyFiles,
    method: null,
    endpoint: null,
    steps,
    filed: isFiling ? given : null,
    edited: verb === 'issue' && sub === 'edit' ? given : null,
    nothingBuilt: sub === 'close' && (reason === 'not planned' || reason === 'duplicate' || Boolean(flags['--duplicate-of'])),
    // `checkout`, which the shim keeps the owner's as a pr subcommand, writes no journal line either.
    kind: JOURNALED.has(verb) && sub && sub !== 'checkout' && !postsNothing(argv) && !help ? 'write' : 'read',
  };
}

/**
 * The journal line of a write: nine tab-separated fields, epoch ms, verb,
 * subcommand, repo, numbers and the labels added and removed (each
 * comma-joined), the cwd, and the session that ran gh, a tab or line break
 * inside a field read as a space.
 * @param {object} call classify's answer
 * @param {string} cwd the call's folder
 * @param {number} ms the time now
 * @param {string} session the session id (CLAUDE_CODE_SESSION_ID), '' outside a session
 * @returns {string}
 */
function journalLine(call, cwd, ms, session) {
  return [ms, call.verb, call.sub, call.repo, call.numbers.join(','), call.add.join(','), call.remove.join(','), cwd, session]
    .map((field) => String(field).replace(/[\t\r\n]/g, ' ')).join('\t');
}

// The verdicts' reads, the real machine's, built as the git hooks' judge builds
// them (bashFacts): a gh read runs the real gh the shim found, or in a cloud
// session rest.js over it, as the shim hands it.
function factsIn(cwd, env) {
  const io = ioIn(env);
  const run = (argv, init = {}) => {
    if (argv[0] !== 'gh') return io.run(argv, init);
    const gh = env.WORKKIT_REAL_GH;
    if (!gh) throw new Error('gate.js: no real gh to run; the shim hands its path over in WORKKIT_REAL_GH');
    if (!isCloud(env) || !cloudServed(argv.slice(1))) return io.run([gh, ...argv.slice(1)], init);
    const handed = { WORKKIT_REAL_GH: gh, GH_REPO: flagRepo(argv) || env.WORKKIT_GATE_REPO || '' };
    return io.run([process.execPath, REST, ...argv.slice(1)], { ...init, env: { ...init.env, ...handed } });
  };
  return { ...mod('facts').bashFacts({ ...io, run }, env, { cwd }), readRange: io.readRange };
}

// A call whose whole job is sending a value to GitHub's encrypted store, which
// the leak scan skips: `gh secret` and `gh variable`, and an api write to an
// Actions secret or variable (a secret is PUT, a variable POSTed then PATCHed).
const STORE_VERBS = new Set(['secret', 'variable']);
const STORE_PATH = /\/actions\/(?:secrets|variables)(?:\/|$)/;
const sendsToStore = (call) => STORE_VERBS.has(call.verb)
  || (call.verb === 'api' && call.kind === 'write' && STORE_PATH.test(call.endpoint));

// A part of a file pattern as a test of a name, gh's way (Go's): `*`, `?`, a `[a-z]` set and `\` before a mark. A leading dot
// is no exception there, and Node's own glob leaves it out.
const WILD = /[*?[]/;
const fits = (part) => {
  const source = part.replace(/\\(.)|\[(\^?)([^\]]+)\]|([*?])|[.+^${}()|[\]\\]/g, (mark, escaped, not, set, wild) => {
    if (wild) return wild === '*' ? '.*' : '.';
    return set ? `[${not}${set.replaceAll('[', '\\[')}]` : `\\${escaped ?? mark}`;
  });
  const whole = new RegExp(`^${source}$`, 's');
  return (name) => whole.test(name);
};

// The files a gist's name stands for: gh expands a pattern itself, so a quoted one reaches it whole. `list` names a folder's files.
async function matched(file, list) {
  if (!WILD.test(file)) return [file];
  let found = [file.startsWith('/') ? '/' : ''];
  for (const part of file.split('/').filter(Boolean)) {
    const names = async (folder) => (WILD.test(part) ? (await list(folder || '.')).filter(fits(part)) : [part]);
    found = (await Promise.all(found.map(async (folder) => (await names(folder)).map((name) => path.posix.join(folder, name))))).flat();
  }
  return found;
}

// Every file whose text the call sends and its text, as gh reads it: whole for the gates, and for the leak scan alone no
// more than it takes, `isCut` where more is left.
async function bodiesOf(call, facts, platform) {
  const { absolutePath, shellDirOf } = mod('markers');
  const at = (file) => (absolutePath(file) ? shellDirOf(file, facts.env, platform) : `${facts.cwd}/${file}`);
  const named = call.verb === 'gist' ? (await Promise.all(call.bodyFiles.map((file) => matched(file, (dir) => facts.list(at(dir)))))).flat() : call.bodyFiles;
  const bodies = [];
  for (const file of named) {
    const bytes = SCANNED_ALONE.has(call.verb) ? await facts.readRange(at(file), 0, SCAN_BYTES + 1) : null;
    const text = bytes === null ? await facts.read(at(file)) : Buffer.from(bytes).toString();
    if (text !== null) bodies.push({ file, text, isCut: bytes !== null && bytes.length > SCAN_BYTES });
  }
  return bodies;
}

// A query file's document: an --input body's `query`, else the file's text whole.
function documentOf(text) {
  const body = mod('settings').parseJson(text);
  return typeof body?.query === 'string' ? body.query : text;
}

// The issue a call files (sentOf), a text it does not send an empty one; null for a call that files none.
function filingOf({ kind, filed }, bodies) {
  if (kind !== 'write' || !filed) return null;
  const { title = '', body = '', labels } = sentOf(filed, bodies);
  return { title, body, labels };
}

// The title and the body a call gives the issue it edits (sentOf), a part it does not send left out; null for a call that
// edits neither.
function editOf({ kind, edited }, bodies) {
  if (kind !== 'write' || !edited || edited.isLabels) return null;
  const { title, body } = sentOf(edited, bodies);
  const edit = { ...(title === undefined ? {} : { title }), ...(body === undefined ? {} : { body }) };
  return Object.keys(edit).length > 0 ? edit : null;
}

// What a write to one issue makes once its --input JSON is read, as its fields make it; nothing for any other call.
function inputSteps({ edited, sub }, bodies) {
  if (!edited || edited.input === null) return {};
  const sent = sentOf(edited, bodies);
  return byStepsOf(stepsOf(edited, sent), sub, sent);
}

// The call with what its body files hold: the issue it files (`filing`), the text it edits (`edit`), an --input JSON's steps
// (inputSteps), and a graphql call's query, whose files' documents join `documents` and node ids `ids`. A query file that did
// not read (`unread`) may hold a mutation, so it counts as a write; a creating call's every body file that did not
// counts too, since its repository's id may ride in it.
function withBodies(classified, bodies) {
  const call = {
    ...classified, ...inputSteps(classified, bodies), filing: filingOf(classified, bodies), edit: editOf(classified, bodies),
  };
  if (call.endpoint !== 'graphql') return call;
  const { nodeIds } = mod('reach-guard');
  const { mutates, createsIn } = mod('graphql');
  const documents = [...call.documents, ...bodies.filter(({ file }) => call.queryFiles.includes(file)).map(({ text }) => documentOf(text))];
  const notRead = (file) => !bodies.some((body) => body.file === file);
  const unread = [...new Set([...call.queryFiles, ...(documents.some(createsIn) ? call.bodyFiles : [])])].filter(notRead);
  const write = call.kind === 'write' || unread.length > 0 || documents.some(mutates);
  return {
    ...call,
    kind: write ? 'write' : 'read',
    unread,
    documents,
    ids: nodeIds([...call.ids, ...bodies.map(({ text }) => text), ...documents]),
  };
}

// The leak scan over the argv and SCAN_BYTES of the text its files send, against the `.env` files of the call's folder and of
// the session's own project root, a value that is the name of `repo` (the call's) or of a roster repo no secret; one it lets
// through with more text than that says so.
async function leakOf(argv, bodies, facts, repo) {
  const { leakVerdict, leakFacts } = mod('issue-guard');
  const known = await leakFacts({ ...facts, repo, sessionRoot: await mod('own-repos').sessionRoot(facts) });
  let left = SCAN_BYTES;
  const scanned = bodies.map(({ text }) => {
    const part = text.slice(0, left);
    left -= part.length;
    return part;
  });
  const verdict = leakVerdict({ text: argv.join('\n'), bodies: scanned, hasRuns: SCANNED_ALONE.has(argv[0]), parseEnv, ...known });
  if (verdict !== null || !bodies.some(({ text, isCut }, i) => isCut || scanned[i].length < text.length)) return verdict;
  return { context: 'issue-guard: the files this call sends hold more than 1 MB, and only the first 1 MB was scanned for secrets.' };
}

// The reach-guard's verdict on a creation it judges (creates), with the grants it spends as `takes`; null for any other
// call. One a run started goes on that run's record, but on the home repo.
async function reachGate(call, facts, words) {
  const { creates, reachVerdict, reachFacts } = mod('reach-guard');
  if (!creates(call)) return null;
  const verdict = reachVerdict({ call, facts: { ...await reachFacts(facts, call), isInRun: words.isInRun('create') } });
  return verdict?.spends ? { takes: creationTakes(call, verdict) } : verdict;
}

// What the owner's words open for a call (opening), over the session's every pass and the runs the call stands in, whose
// record any of them may hold; `runs` those, none read for a session with no pass.
async function wordsOf(facts) {
  const texts = await Promise.all(Object.keys(mod('acts').PASSES).map((pass) => mod('markers').heldPass(pass, facts)));
  const held = texts.filter(Boolean).join('\n');
  const runs = held === '' ? [] : standingRuns(facts.env, spawnSync);
  const opens = (act) => mod('owner-pass').opening(held, act, { runs });
  return {
    runs, opens, isHeld: held !== '', isInRun: (act) => opens(act)?.by === 'run',
  };
}

// The grants of the creation a passed reach verdict spends, one for each repo, each used up in a run too (`runs` none): the
// verdict names no repo a run opens.
const creationTakes = (call, { spends, covered = [] }) => spends.map((slug) => ({
  act: 'create', target: slug, call: `${mod('reach-guard').callName(call)} on ${slug}`, isOpen: covered.includes(slug), runs: [],
}));

// What the gates read of a call's issues: `held`, the labels of each one some gate read, by its number; `keeping`, a guard's
// issue read that puts them there; `views`, the issue format's read, made once whichever check asks it first.
function issueReads(facts) {
  const held = new Map();
  const made = new Map();
  const keeping = (issueViews) => async (numbers, repo) => {
    const views = await issueViews(numbers, repo);
    for (const [number, { text }] of views) held.set(number, mod('proof').viewLabels(text));
    return views;
  };
  const read = keeping((numbers, repo) => mod('spec-guard').specFacts(facts).issueViews(numbers, repo));
  const views = (numbers, repo) => {
    const key = numbers.join();
    if (!made.has(key)) made.set(key, read(numbers, repo));
    return made.get(key);
  };
  return { held, keeping, views };
}

// Some steps, each whole label list as what it adds to its issue and takes off it (labelsMoved), where a gate read the issue;
// where none did, the list as it was sent.
const settled = (steps, { held }) => steps.map((step) => {
  const labels = held.get(step.number) ?? null;
  return { ...step, ...mod('proof').labelsMoved(step, labels), replaces: labels === null && step.replaces };
});

// The call as its marks and its journal line take it, once every gate passed: an api issue write's steps settled, and its
// labels as they move them. No other call sends a whole list.
function settledCall(call) {
  if (call.verb !== 'api') return call;
  const steps = settled(call.steps, call.reads);
  return { ...call, steps, add: steps.flatMap(({ add }) => add), remove: steps.flatMap(({ remove }) => remove) };
}

// The go and the QA pass a write uses up, by the label it flips an issue to (`flip` in ACTS), an api issue write as the
// edit or close it makes; a close that built something flips to status:complete.
function flipTakes(call) {
  if (call.kind !== 'write' || !['issue', 'api'].includes(call.verb) || !call.repo) return [];
  const { ACTS } = mod('acts');
  const flipsOf = ({ sub, add }) => (sub === 'close' && !call.nothingBuilt ? ['status:complete'] : add);
  return call.steps.filter(({ sub }) => sub === 'edit' || sub === 'close').flatMap((step) => Object.keys(ACTS)
    .filter((act) => flipsOf(step).includes(ACTS[act].flip))
    .map((act) => ({
      act, target: `${call.repo}#${step.number}`, call: mod('reach-guard').callName(call), isOpen: true,
    })));
}

// Whether a call makes a new issue or pull request by its own verb, what the work folder is asked for.
const opensItem = (call) => call.kind === 'write' && call.sub === 'create' && ['issue', 'pr'].includes(call.verb);

// The work-guard's verdict on a new issue or pull request (workCreateVerdict); null for any other call.
const workGate = async (call, facts) => (opensItem(call) ? mod('work-guard').workCreateVerdict(facts, call.verb) : null);

// Some verdicts, and where none refuses the call, the grants they let it through on (`takes`) taken for this process's run
// (takeFor), its answer the last. A call some run started goes on that run's record, and uses nothing up.
async function withTaken(verdicts, facts, words) {
  const takes = verdicts.flatMap((verdict) => verdict?.takes ?? []).map((take) => ({ runs: words.runs, ...take }))
    .filter(({ act, runs }) => runs.length === 0 || !words.isInRun(act));
  if (takes.length === 0 || !words.isHeld || verdicts.some((verdict) => verdict?.deny)) return verdicts;
  return [...verdicts, await mod('owner-pass').takeFor(facts, takes.map((take) => ({ ...take, run: ownRun(spawnSync) })))];
}

// Some gates' verdicts, each gate run once the one before it let the call through.
async function inOrder(gates) {
  const verdicts = [];
  for (const gate of gates) {
    verdicts.push(...[await gate()].flat());
    if (verdicts.some((verdict) => verdict?.deny)) break;
  }
  return verdicts;
}

// The Claude session's gates: the text no gate can read, then reach, so a refused creation reads nothing, then the work
// folder a creation needs (workGate), then the Bash chain's order: proof, spec, findings; the grants last, so a refused
// call uses none.
const sessionGates = async (call, facts, words) => withTaken(await inOrder([
  () => graphqlGate(call), () => reachGate(call, facts, words), () => workGate(call, facts), () => issueGates(withTarget(call, facts), facts, words),
]), facts, words);

// The gates a call from a folder in no opted-in repo meets where the session's own root opted in (reachJudges): those of
// sessionGates, in its order. The work folder's and the issue's judge it from that root (`atRoot`), as if it ran there, and
// only on a repo that takes part, which an edit's own gate asks itself.
async function awayGates(call, facts, words) {
  if (call.kind !== 'write' || !(await mod('reach-guard').reachJudges(facts))) return [];
  const atRoot = { ...facts, cwd: await mod('own-repos').sessionRoot(facts) };
  const asked = withTarget(call, atRoot);
  const isOurs = async () => !(opensItem(call) || movesIssue(call)) || (await asked.target()).takesPart;
  return withTaken(await inOrder([
    () => graphqlGate(call), () => reachGate(call, facts, words),
    async () => (await isOurs() ? inOrder([() => workGate(call, atRoot), () => issueGates(asked, atRoot, words, { isAway: true })]) : []),
  ]), facts, words);
}

// The call with what its repo is (targetOf) as `target`, read once whichever gate asks it first, since it asks git.
function withTarget(call, facts) {
  let made = null;
  return { ...call, target: () => (made ??= targetOf(call.repo, facts)) };
}

// What a call's repo is to a filing, a flip and an edit: whether it takes part in the kit (the repo of the facts' folder,
// which opted in; an opted-in one on the roster; the home repo), and whether it is the public repo this one or the
// session's pairs with, whose statuses are the kit's copies, on text a stranger wrote.
async function targetOf(repo, facts) {
  const { own, here, pair, herePair, root } = await mod('own-repos').ownRepos(facts);
  const isOneOf = (slugs) => slugs.some((slug) => mod('optin').ghRepoIsHere(repo, slug));
  return {
    takesPart: require('../lib/reach').inReach(repo, root) === true,
    isCopy: isOneOf([pair, herePair]) && !isOneOf([own, here]),
  };
}

// Whether a step puts a status on its issue.
const flips = (step) => step.sub === 'edit' && step.add.some((label) => label.startsWith('status:'));

// Whether a step is one a public copy takes from its private issue, where it was judged: a status, or the close.
const copied = (step) => flips(step) || step.sub === 'close';

// The steps a call names of an issue, an api issue write as the edit or close it makes; none for any other verb.
const issueSteps = (call) => (call.verb === 'issue' || call.verb === 'api' ? call.steps : []);

// Whether a call files, flips or closes an issue, which the label gates judge by what its repo is.
const movesIssue = (call) => Boolean(call.filing) || issueSteps(call).some(copied);

// The steps the label gates judge: an issue's alone (issueSteps), and no copied one of a public copy; and what the call's
// repo is to them (`target`), null for a call that moves no issue.
async function labelSteps(call) {
  const named = issueSteps(call);
  const target = movesIssue(call) ? await call.target() : null;
  return { target, steps: target?.isCopy ? named.filter((step) => !copied(step)) : named };
}

// A check of the words an agent writes, whose own fault never stops the call: it goes ahead on one line saying why.
async function failsOpen(check) {
  try {
    return await check();
  } catch (err) {
    return { context: `spec-guard: the spec gate failed (${err.message}), so it did not run on this command.` };
  }
}

// The verdict on a graphql mutation that files an issue or edits one, on any repo, before anything is read for it.
const graphqlGate = (call) => failsOpen(() => (call.endpoint === 'graphql' && call.kind === 'write' ? mod('spec-guard').graphqlVerdict(call.documents) : null));

// The verdict on a filing and on a status flip. Which statuses ask for the issue format is its definition's to say, so
// every flip is handed over; a repo that takes no part keeps its own shape.
async function formatGate(call, { target, steps }) {
  if (!target?.takesPart || !(call.filing || steps.some(flips))) return null;
  return mod('spec-guard').specVerdict({ steps, filing: call.filing, repo: call.repo, facts: { issueViews: call.reads.views } });
}

// The verdict on a new title or body, on a repo that takes part and is no public copy.
const editGate = (call) => failsOpen(async () => {
  if (!call.edit) return null;
  const { takesPart, isCopy } = await call.target();
  if (!takesPart || isCopy) return null;
  return mod('spec-guard').specVerdict({ steps: call.steps, edit: call.edit, repo: call.repo, facts: { issueViews: call.reads.views } });
});

// The label, filing and text gates, in the Bash chain's order: proof, spec, findings. A call from a folder in no opted-in
// repo (`isAway`) is never stopped by a fault of the issue format's own check.
async function issueGates(call, facts, words, { isAway = false } = {}) {
  const { cwd } = facts;
  const repo = call.repo;
  const verdicts = [];
  const judged = await labelSteps(call);
  const { steps } = judged;
  const isProofs = ({ sub, add }) => (sub === 'close' && !call.nothingBuilt)
    || (sub === 'edit' && ['status:qa', 'status:complete'].some((label) => add.includes(label)));
  // A list sent beside a new text: the read editGate makes for the text comes first, since it tells which labels the list
  // keeps. A read that fails is that gate's to say.
  if (call.edit && judged.target?.takesPart && steps.some((step) => step.replaces && isProofs(step))) {
    await call.reads.views(steps.filter(({ sub }) => sub === 'edit').map(({ number }) => number), repo).catch(() => null);
  }
  const proofSteps = settled(steps, call.reads).filter(isProofs);
  if (proofSteps.length > 0) {
    const { proofVerdict, proofFacts } = mod('proof-guard');
    const proof = await proofFacts(facts);
    verdicts.push(await proofVerdict({ steps: proofSteps, cwd, repo, facts: { ...proof, issueViews: call.reads.keeping(proof.issueViews) } }));
    if (verdicts.at(-1)?.deny) return verdicts;
  }
  const format = () => formatGate(call, judged);
  verdicts.push(...(await inOrder([isAway ? () => failsOpen(format) : format, () => editGate(call)])));
  if (verdicts.some((verdict) => verdict?.deny)) return verdicts;
  if (!steps.some((s) => s.sub === 'create')) return verdicts;
  const { findingsVerdict, findingsRouteOf } = mod('findings-guard');
  const isTitled = steps.some((s) => s.sub === 'create' && s.title !== null);
  const verdict = isTitled ? findingsVerdict({ steps, cwd, repo, facts: { route: await findingsRouteOf(facts, repo) } }) : null;
  // A `file` grant drops the block, and every create that passes every gate uses one held up, whatever its title.
  if (verdict !== null && words.opens('file') === null) return [...verdicts, verdict];
  return [...verdicts, { takes: [{ act: 'file', call: 'gh issue create', isOpen: verdict === null }] }];
}

// Every session gate where the cwd's repo opted in (the shim's WORKKIT_GATE_JUDGES=1), else awayGates.
const gatesOf = (call, facts, env, words) => (env.WORKKIT_GATE_JUDGES === '1' ? sessionGates : awayGates)(call, facts, words);

// The call's folder as Node opens it, from the one the shim gave (the process's own for none).
const folderOf = (given, env, platform) => mod('markers').shellDirOf(given || process.cwd(), env, platform);

/**
 * Judges one gh call: the leak scan (skipped on a send to the secret store), then the session's gates where
 * they rule (gatesOf), then the grants they let it through on, and its flips' (flipTakes), taken for this process's run
 * (takeFor). A block goes to stderr and answers code 1; a pass writes each verdict's notice on stderr and answers code 0,
 * with the journal line of a write ('' for a read) and `undo`.
 * @param {string[]} args the cwd, then gh's argv
 * @param {object} env the variables: WORKKIT_GATE_JUDGES, WORKKIT_REAL_GH, WORKKIT_GATE_REPO, WORKKIT_RUN, CLAUDECODE, WORKKIT_HOOKS_OFF,
 *   and CLAUDE_CODE_SESSION_ID, the session whose crew record and passes the guards read and the journal line names
 * @param {{platform?: string, now?: function}} [opts] the platform and clock
 * @returns {Promise<{code: number, line: string, undo: (function(): Promise<string[]>)|null}>} `undo` gives back what the
 *   call took once it ended non-zero (endRun), answering a line for each grant lost; null for a call that took nothing
 */
async function judge([given = '', ...argv], env, { platform = process.platform, now = Date.now } = {}) {
  const cwd = folderOf(given, env, platform);
  const classified = classify(argv, env.WORKKIT_GATE_REPO || '');
  const facts = factsIn(cwd, env);
  const bodies = sendsToStore(classified) ? [] : await bodiesOf(classified, facts, platform);
  const call = { ...withBodies(classified, bodies), reads: issueReads(facts) };
  const verdicts = [sendsToStore(call) ? null : await leakOf(argv, bodies, facts, call.repo)];
  const words = await wordsOf(facts);
  if (!verdicts[0]?.deny) verdicts.push(...(await gatesOf(call, facts, env, words)));
  const denied = verdicts.find((verdict) => verdict?.deny);
  if (denied) {
    process.stderr.write(`${denied.deny}\n`);
    return { code: 1, line: '', undo: null };
  }
  const passed = settledCall(call);
  verdicts.push(...(await withTaken([{ takes: flipTakes(passed) }], facts, words)));
  for (const verdict of verdicts) if (verdict?.context) process.stderr.write(`${verdict.context}\n`);
  return {
    code: 0,
    line: passed.kind === 'write' ? journalLine(passed, cwd, now(), env.CLAUDE_CODE_SESSION_ID || '') : '',
    undo: verdicts.some((verdict) => verdict?.took) ? () => mod('owner-pass').endRun(facts, ownRun(spawnSync)) : null,
  };
}

/**
 * The program form of judge: the journal line of a write on stdout, and the code.
 * @param {string[]} args the cwd, then gh's argv
 * @param {object} env judge's variables
 * @param {{platform?: string, now?: function}} [opts] the platform and clock
 * @returns {Promise<number>}
 */
async function main(args, env, opts) {
  const { code, line } = await judge(args, env, opts);
  if (line) process.stdout.write(`${line}\n`);
  return code;
}

/**
 * A gate that threw before its verdict, said on stderr: the call does not run.
 * @param {Error} err what judge threw
 * @returns {number} 1
 */
function gateFailed(err) {
  process.stderr.write(`gh: the workkit gate failed before it could judge this call, so the call did not run: ${err.message}\n`);
  return 1;
}

if (require.main === module) {
  main(process.argv.slice(2), process.env).then((code) => { process.exitCode = code; }, (err) => {
    process.exitCode = gateFailed(err);
  });
}

module.exports = {
  classify, journalLine, judge, main, gateFailed,
};
