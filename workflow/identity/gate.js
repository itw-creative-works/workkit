/**
 * workflow/identity/gate.js: the gh shim's gate, `judge(<cwd, gh argv...>, env)`
 * in the shim's process, or `node gate.js <cwd> <gh argv...>` as a program.
 * It reads the call from its real argv: the leak scan (safety:issue-guard) on every call but a send
 * to the secret store; where the shim found the session's gates rule (`WORKKIT_GATE_JUDGES=1`, its
 * `sessionJudges`) the reach, work folder, label and filing gates (safety:reach-guard, work-guard, proof-guard,
 * spec-guard, findings-guard), each through its verdict in hooks/mods; elsewhere the reach gate alone, where the
 * session's own root opted in (`reachJudges`). Code 0 passes, with the journal line of a write (the
 * program prints it on stdout) and the grants its gates used up, which `giveBackSpent` gives back when
 * the call then ends non-zero, into the owner message they were spent from alone; 1 bounces, the hook's text on stderr. The repo is the one the shim
 * resolved (`WORKKIT_GATE_REPO`), and every gh read runs the real gh (`WORKKIT_REAL_GH`), never the shim.
 */

const path = require('path');
const { parseEnv } = require('util');
const { ioIn } = require('../lib/io');
const { slugFromGhRepo } = require('../slug');
const { isCloud } = require('../lib/cloud');
const {
  subAt, subOf, flagWord, flagRepo, flagOn, postsNothing, cloudServed, ALIASES, ISSUE_URL, THREADS_ROUTE, repoRoute,
} = require('../../hooks/mods/argv.js');

const MODS = path.join(__dirname, '..', '..', 'hooks', 'mods');
const REST = path.join(__dirname, 'rest.js');

const JOURNALED = new Set(['issue', 'pr', 'label']);

// The flags that take no value, by `<verb> <subcommand>` (the endpoint's call
// for api); `-h`/`--help` takes none on every call.
const COMMENT_BOOLEANS = ['-e', '--editor', '-w', '--web', '--edit-last', '--create-if-none', '--delete-last', '--yes'];
const BOOLEANS = {
  'issue create': ['-w', '--web', '-e', '--editor'],
  'issue edit': ['--remove-milestone'],
  'issue comment': COMMENT_BOOLEANS,
  'issue delete': ['--yes'],
  'issue develop': ['-c', '--checkout', '-l', '--list'],
  'pr create': ['-d', '--draft', '-w', '--web', '-f', '--fill', '--fill-first', '--fill-verbose', '--no-maintainer-edit', '--dry-run', '-e', '--editor'],
  'pr merge': ['-m', '--merge', '-r', '--rebase', '-s', '--squash', '-d', '--delete-branch', '--auto', '--disable-auto', '--admin'],
  'pr close': ['-d', '--delete-branch'],
  'pr edit': ['--remove-milestone'],
  'pr comment': COMMENT_BOOLEANS,
  'pr review': ['-a', '--approve', '-r', '--request-changes', '-c', '--comment'],
  'pr ready': ['--undo'],
  'label create': ['-f', '--force'],
  'label delete': ['--yes'],
  'label clone': ['-f', '--force'],
  api: ['-i', '--include', '--paginate', '--silent', '--slurp', '--verbose'],
};

const ISSUE_PATH = repoRoute('issues/([0-9]+)(/labels(?:/([^/]+))?)?$');
// A repo's issues or pull requests, or any path below them: the owner and name it names.
const THREADS_PATH = repoRoute(`${THREADS_ROUTE}(?:/|$)`);

const mod = (name) => require(path.join(MODS, `${name}.js`));

// The words after the verb, the subcommand taken out: each flag's values by
// its long name (`-h` as `--help`), and the positionals in order.
function argsOf(rest, verb, key) {
  const bools = new Set(['-h', '--help', ...(BOOLEANS[key] ?? [])]);
  const aliases = ALIASES[verb] ?? {};
  const flags = {};
  const positionals = [];
  const put = (name, value) => { (flags[name] ??= []).push(value); };
  const named = (name) => aliases[name] ?? name;
  let opts = true;
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i];
    if (!opts || !word.startsWith('-') || word === '-') positionals.push(word);
    else if (word === '--') opts = false;
    else {
      const { name, joined } = flagWord(word);
      if (bools.has(name)) put(name === '-h' ? '--help' : name, joined ?? true);
      else put(named(name), joined ?? rest[++i] ?? '');
    }
  }
  return { flags, positionals };
}

// A label flag's values, each comma list split and trimmed.
const labelsOf = (values = []) => values.flatMap((v) => String(v).split(',')).map((v) => v.trim()).filter(Boolean);

// An api field's `key=value` pairs, `-f` and `-F` alike.
const fieldsOf = (flags) => [...(flags['--field'] ?? []), ...(flags['--raw-field'] ?? [])]
  .map((pair) => String(pair))
  .map((pair) => ({ key: pair.slice(0, Math.max(pair.indexOf('='), 0)), value: pair.slice(pair.indexOf('=') + 1) }));

// The api endpoint as GitHub's path: the host and leading slash off, the
// query dropped, `{owner}` and `{repo}` filled from the resolved repo.
function endpointOf(raw, repo) {
  const [owner = '', name = ''] = repo.split('/');
  return String(raw ?? '').replace(/^https:\/\/api\.github\.com\//, '').replace(/^\/+/, '').replace(/\?.*$/, '')
    .replace(/\{owner\}/g, owner).replace(/\{repo\}/g, name);
}

// An api call: its method, its write kind, and the issue steps a write to an
// issue or its labels carries.
function apiCall(flags, positionals, repo) {
  const endpoint = endpointOf(positionals[0], repo);
  const fields = fieldsOf(flags);
  const sends = fields.length > 0 || Boolean(flags['--input']);
  // gh reads a repeated flag's last value.
  const method = String(flags['--method']?.at(-1) || (sends ? 'POST' : 'GET')).toUpperCase();
  const graphql = endpoint === 'graphql';
  const { nodeIds } = mod('reach-guard');
  const { mutates } = mod('graphql');
  const field = (key) => fields.filter((f) => f.key === key).map((f) => f.value);
  // A graphql call's document is its `query` field; every other field is a variable.
  const documents = graphql ? field('query') : [];
  const write = graphql ? documents.some(mutates) : method !== 'GET' && method !== 'HEAD';
  const at = endpoint.match(ISSUE_PATH);
  // Every path under a repo's issues or pull requests names that repo, a comment by id's too.
  const under = endpoint.match(THREADS_PATH);
  const steps = [];
  let nothingBuilt = false;
  if (at && write) {
    const number = at[3];
    const labels = [...field('labels[]'), ...field('labels')];
    if (method === 'DELETE') {
      if (at[5]) steps.push({ sub: 'edit', number, add: [], remove: [decodeURIComponent(at[5])] });
    } else {
      if (!at[4] && field('state').includes('closed')) {
        steps.push({ sub: 'close', number, add: [], remove: [] });
        nothingBuilt = field('state_reason').some((r) => r === 'not_planned' || r === 'duplicate');
      }
      if (labels.length > 0) steps.push({ sub: 'edit', number, add: labels, remove: [] });
    }
  }
  const bodyFiles = [
    ...(flags['--input'] ?? []),
    ...(flags['--field'] ?? []).map(String).filter((pair) => pair.includes('=@')).map((pair) => pair.slice(pair.indexOf('=@') + 2)),
  ];
  // The body files a graphql document can ride in: an --input body (its `query`) and `-F query=@<file>`.
  const queryFiles = [
    ...(flags['--input'] ?? []),
    ...(flags['--field'] ?? []).map(String).filter((pair) => pair.startsWith('query=@')).map((pair) => pair.slice('query=@'.length)),
  ].map(String);
  return {
    sub: steps.length > 0 ? (steps.some((s) => s.sub === 'close') ? 'close' : 'edit') : (graphql ? 'graphql' : method.toLowerCase()),
    repo: under ? `${under[1]}/${under[2]}` : repo,
    dest: '',
    ids: graphql ? nodeIds(fields.map((f) => f.value)) : [],
    numbers: at ? [at[3]] : [],
    add: steps.flatMap((s) => s.add),
    remove: steps.flatMap((s) => s.remove),
    title: null,
    bodyFiles,
    queryFiles,
    documents,
    method,
    endpoint,
    steps,
    nothingBuilt,
    kind: write ? 'write' : 'read',
  };
}

/**
 * The call a gh argv makes: verb, subcommand (an api call's method, `graphql` for
 * a graphql one), repo (an api path's under its issues or pull requests, else `repo`,
 * else `--repo` or an issue or pull request URL), a transfer's `dest` slug (else ''),
 * a graphql call's node ids and `query` field values (`ids`, `documents`), the numbers, labels added and removed, title,
 * body files (an api call's `queryFiles` too), api method and endpoint, one step per issue or pull request named (an api
 * issue write as its `edit` or `close`, a create's one step with its title),
 * whether a close builds nothing (`not planned`, `duplicate`, `--duplicate-of`), and whether it writes.
 * @param {string[]} argv gh's argv, the verb first
 * @param {string} [repo] the repo the shim resolved, '' for none
 * @returns {object}
 */
function classify(argv, repo = '') {
  const [verb = '', ...rest] = argv;
  const at = verb === 'api' ? -1 : subAt(rest);
  const sub = at >= 0 ? subOf(argv) : '';
  const { flags, positionals } = argsOf(rest.filter((_, i) => i !== at), verb, verb === 'api' ? 'api' : `${verb} ${sub}`);
  const help = flagOn(flags['--help']);
  if (verb === 'api') return { verb, ...apiCall(flags, positionals, repo), ...(help ? { kind: 'read' } : {}) };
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
  const body = Boolean(flags['--body'] || flags['--body-file']);
  const labeled = sub === 'edit' || sub === 'create';
  const title = flags['--title']?.at(-1) ?? null;
  // `gh issue transfer <N> <destination>`: the destination is the positional after the issue.
  const dest = verb === 'issue' && sub === 'transfer' && positionals[1] ? slugFromGhRepo(positionals[1]) ?? '' : '';
  const steps = numbers.map((number) => ({
    sub, number, add: labeled ? add : [], remove: labeled ? remove : [], ...(body && sub === 'edit' ? { body } : {}),
  }));
  // An issue create names no number yet, so its one step carries the title instead.
  if (verb === 'issue' && sub === 'create') steps.push({ sub, number: null, add, remove, title });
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
    bodyFiles: (flags['--body-file'] ?? []).map(String),
    method: null,
    endpoint: null,
    steps,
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
  return mod('facts').bashFacts({ ...io, run }, env, { cwd });
}

// A call whose whole job is sending a value to GitHub's encrypted store, which
// the leak scan skips: `gh secret` and `gh variable`, and an api write to an
// Actions secret or variable (a secret is PUT, a variable POSTed then PATCHed).
const STORE_VERBS = new Set(['secret', 'variable']);
const STORE_PATH = /\/actions\/(?:secrets|variables)(?:\/|$)/;
const sendsToStore = (call) => STORE_VERBS.has(call.verb)
  || (call.verb === 'api' && call.kind === 'write' && STORE_PATH.test(call.endpoint));

// Every body file the call sends and its text, as gh reads it.
async function bodiesOf(call, facts, platform) {
  const { absolutePath, shellDirOf } = mod('markers');
  const bodies = [];
  for (const file of call.bodyFiles) {
    const text = await facts.read(absolutePath(file) ? shellDirOf(file, facts.env, platform) : `${facts.cwd}/${file}`);
    if (text !== null) bodies.push({ file, text });
  }
  return bodies;
}

// A query file's document: an --input body's `query`, else the file's text whole.
function documentOf(text) {
  const body = mod('settings').parseJson(text);
  return typeof body?.query === 'string' ? body.query : text;
}

// A graphql call's body files carry its query too: a query file's document (queryFiles) joins
// the call's `documents`, a mutation there makes it a write, and each node id in any of them is one it names.
// A query file that did not read (`unread`) may hold a mutation, so it counts as a write; a creating
// call's every body file that did not read counts too, since its repository's id may ride in it.
function withBodies(call, bodies) {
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

// The leak scan over the argv and every body file it sends.
async function leakOf(argv, bodies, facts) {
  const { leakVerdict, leakFacts } = mod('issue-guard');
  return leakVerdict({ text: argv.join('\n'), bodies, parseEnv, ...(await leakFacts(facts)) });
}

// The reach-guard's verdict on a creation it judges (creates).
async function reachGate(call, facts) {
  const { reachVerdict, reachFacts } = mod('reach-guard');
  return reachVerdict({ call, facts: await reachFacts(facts, call) });
}

// The verdicts once a creation passed every gate with a repos grant (the reach verdict's `spends`): that
// grant used up through the locked edit (spendReachPass), whose answer is the last verdict; else as they are.
// A refused spend gives back the `file` grant the findings spend used (`spent`), so a refused call uses none.
async function reachSpent(call, reach, verdicts, facts, stamp) {
  if (!reach?.spends || verdicts.some((verdict) => verdict?.deny)) return verdicts;
  const spent = await mod('reach-guard').spendReachPass(facts, call, reach.spends, reach.covered);
  if (!spent?.deny || !verdicts.some((verdict) => verdict?.spent)) return [...verdicts, spent];
  const lost = await givenBack({ lines: { findings: ['file'] }, stamp }, facts);
  return [...verdicts, { deny: [spent.deny, ...lost].join('\n') }];
}

// The marks a write uses up (marksSpent): a flip to status:building the go on that issue, a flip to status:complete or a
// close that built something its QA pass, an api issue write as the edit or close it makes.
function marksOf(call) {
  if (call.kind !== 'write' || !['issue', 'api'].includes(call.verb) || !call.repo) return [];
  return call.steps.flatMap(({ sub, number, add }) => [
    ...(sub === 'edit' && add.includes(mod('gh').BUILDING) ? [`go ${call.repo}#${number}`] : []),
    ...((sub === 'close' && !call.nothingBuilt) || (sub === 'edit' && add.includes('status:complete')) ? [`pass ${call.repo}#${number}`] : []),
  ]);
}

// The marks of a call that passed every gate taken out of the session's marks pass with their open asks (useUp), a repo
// in any letter case: the lines used, or the notice of a pass that could not be written, which refuses nothing.
async function marksSpent(call, facts) {
  const marks = marksOf(call);
  let used = [];
  if (marks.length === 0) return { used, context: null };
  const { linesOf, useUp } = mod('owner-pass');
  const { failed } = await mod('owner-pass').editPass('marks', facts, (held) => {
    const lineOf = (mark) => linesOf(held).find((line) => line.toLowerCase() === mark.toLowerCase());
    used = marks.flatMap((mark) => lineOf(mark) ?? []);
    return marks.reduce((text, mark) => useUp(text, lineOf(mark) ?? mark), held);
  });
  if (failed === null) return { used, context: null };
  return { used: [], context: `gh: ${failed}, so the owner's word this call used up (${marks.join(', ')}) may still be held.` };
}

// What a passed call used up, each pass's lines: the `file` grant (spendFindingsPass's `spent`), the repos whose line
// reachSpent used once every gate passed, all the reach verdict's `spends` but where spendReachPass names those
// it `used`, and its marks (marksSpent), with the owner message's stamp read before any spend; null for nothing.
function spentOf(verdicts, marks, stamp) {
  const used = {
    findings: verdicts.some((verdict) => verdict?.spent === true) ? ['file'] : [],
    repos: verdicts.find((verdict) => verdict?.used)?.used ?? verdicts.find((verdict) => verdict?.spends)?.spends ?? [],
    marks,
  };
  const lines = Object.fromEntries(Object.entries(used).filter(([, held]) => held.length > 0));
  return Object.keys(lines).length > 0 ? { lines, stamp } : null;
}

// Each grant of `spent` as a line names it, by its pass.
const NAMED = { findings: (line) => `the ${line} grant`, repos: (slug) => `the grant on ${slug}`, marks: (mark) => `the owner's ${mark.replace(' ', ' on ')}` };
const grantsOf = (lines) => Object.entries(lines).flatMap(([pass, held]) => held.map(NAMED[pass]));

// Each grant of `spent` given back (giveBackPass): the line of each it could not write.
// Each pass's edit reads the stamp again under that pass's lock, which the owner-pass hook's write takes after
// its stamp: another stamp than the spend read leaves the pass as it is, and one line names each such grant.
async function givenBack({ lines, stamp }, facts) {
  const newer = [];
  const stamped = (grants) => ({
    ...facts,
    editMarker: (at, edit, options) => facts.editMarker(at, async (held) => {
      if ((await mod('markers').heldPassStamp(facts)) === stamp) return edit(held);
      newer.push(...grants);
      return held;
    }, options),
  });
  const lost = [];
  for (const [pass, held] of Object.entries(lines)) {
    const line = await mod('owner-pass').giveBackPass(pass, stamped(grantsOf({ [pass]: held })), held);
    if (line !== null) lost.push(line);
  }
  if (newer.length === 0) return lost;
  return [...lost, `gh: the grants this call used are not given back, since a newer owner message started new passes: ${newer.join(', ')}.`];
}

// The work-guard's verdict on a new issue or pull request (workCreateVerdict); null for any other call.
async function workGate(call, facts) {
  if (call.kind !== 'write' || call.sub !== 'create' || !['issue', 'pr'].includes(call.verb)) return null;
  return mod('work-guard').workCreateVerdict(facts, call.verb);
}

// The Claude session's gates: reach first, so a refused creation reads nothing and uses no `file` grant, then the
// work folder a creation needs (workGate), then the Bash chain's order: proof, spec, findings; a repos grant used up
// last (reachSpent), never once another gate refused, so a refused call uses no grant of either kind. `stamp` is the
// owner message's the call's judge read before any spend (heldPassStamp), null for none.
async function sessionGates(call, facts, stamp) {
  const reach = mod('reach-guard').creates(call) ? await reachGate(call, facts) : null;
  if (reach?.deny) return [reach];
  const work = await workGate(call, facts);
  if (work?.deny) return [work];
  const verdicts = [...(reach ? [reach] : []), ...(await issueGates(call, facts))];
  return reachSpent(call, reach, verdicts, facts, stamp);
}

// The label and filing gates, in the Bash chain's order: proof, spec, findings.
async function issueGates(call, facts) {
  const { cwd } = facts;
  const repo = call.repo;
  const verdicts = [];
  // The label gates judge issues alone, an api issue write as the edit or close it makes.
  const steps = call.verb === 'issue' || call.verb === 'api' ? call.steps : [];
  const proofSteps = steps.filter((s) => (s.sub === 'close' && !call.nothingBuilt) || s.sub === 'edit');
  const gated = (labels) => (s) => s.sub === 'edit' && labels.some((label) => s.add.includes(label));
  if (proofSteps.some((s) => s.sub === 'close' || gated(['status:qa', 'status:complete'])(s))) {
    const { proofVerdict, proofFacts } = mod('proof-guard');
    verdicts.push(await proofVerdict({ steps: proofSteps, cwd, repo, facts: await proofFacts(facts) }));
    if (verdicts.at(-1)?.deny) return verdicts;
  }
  if (steps.some(gated(['status:specced']))) {
    const { specVerdict, specFacts } = mod('spec-guard');
    verdicts.push(await specVerdict({ steps, cwd, repo, facts: specFacts(facts) }));
    if (verdicts.at(-1)?.deny) return verdicts;
  }
  if (!steps.some((s) => s.sub === 'create')) return verdicts;
  const { findingsVerdict, findingsRouteOf, findingsPassOf, spendFindingsPass } = mod('findings-guard');
  const held = await findingsPassOf(facts);
  let needed = false;
  if (steps.some((s) => s.sub === 'create' && s.title !== null)) {
    const verdict = findingsVerdict({ steps, cwd, repo, facts: { route: await findingsRouteOf(facts, repo) } });
    // A `file` grant drops the block.
    if (verdict?.deny && !held) return [...verdicts, verdict];
    needed = Boolean(verdict?.deny);
  }
  // Every create that passed every gate uses one held `file` grant up, whatever its title.
  if (held) verdicts.push(await spendFindingsPass(facts, needed));
  return verdicts;
}

// Every session gate where the cwd's repo opted in (the shim's WORKKIT_GATE_JUDGES=1); elsewhere
// the reach-guard alone, where the session's own project root opted in (reachJudges).
async function gatesOf(call, facts, env, stamp) {
  if (env.WORKKIT_GATE_JUDGES === '1') return sessionGates(call, facts, stamp);
  const { creates, reachJudges } = mod('reach-guard');
  if (!creates(call) || !(await reachJudges(facts))) return [];
  const reach = await reachGate(call, facts);
  return reachSpent(call, reach, [reach], facts, stamp);
}

// The call's folder as Node opens it, from the one the shim gave (the process's own for none).
const folderOf = (given, env, platform) => mod('markers').shellDirOf(given || process.cwd(), env, platform);

/**
 * Judges one gh call: the leak scan (skipped on a send to the secret store), then the session's gates where
 * they rule (gatesOf). A block goes to stderr and answers code 1; a pass writes each verdict's notice on
 * stderr and answers code 0, with the journal line of a write ('' for a read) and what it used up, its marks last (`spent`).
 * @param {string[]} args the cwd, then gh's argv
 * @param {object} env the variables: WORKKIT_GATE_JUDGES, WORKKIT_REAL_GH, WORKKIT_GATE_REPO, CLAUDECODE, WORKKIT_HOOKS_OFF, and
 *   CLAUDE_CODE_SESSION_ID, the session whose crew record and passes the guards read and the journal line names
 * @param {{platform?: string, now?: function}} [opts] the platform and clock
 * @returns {Promise<{code: number, line: string, spent: {lines: Object<string, string[]>, stamp: string|null}|null}>} `spent`:
 *   the lines it used of each pass, by the pass's name, and the stamp of the owner message whose passes it
 *   spent from, read before any spend (heldPassStamp, null for none); null for none and for a block
 */
async function judge([given = '', ...argv], env, { platform = process.platform, now = Date.now } = {}) {
  const cwd = folderOf(given, env, platform);
  const classified = classify(argv, env.WORKKIT_GATE_REPO || '');
  const facts = factsIn(cwd, env);
  const bodies = sendsToStore(classified) ? [] : await bodiesOf(classified, facts, platform);
  const call = withBodies(classified, bodies);
  const verdicts = [sendsToStore(call) ? null : await leakOf(argv, bodies.map(({ text }) => text), facts)];
  // Read before any spend, so a newer owner message landing during the spend makes its give-back give nothing.
  const stamp = await mod('markers').heldPassStamp(facts);
  if (!verdicts[0]?.deny) verdicts.push(...(await gatesOf(call, facts, env, stamp)));
  const denied = verdicts.find((verdict) => verdict?.deny);
  if (denied) {
    process.stderr.write(`${denied.deny}\n`);
    return { code: 1, line: '', spent: null };
  }
  const marks = await marksSpent(call, facts);
  for (const verdict of [...verdicts, marks]) if (verdict?.context) process.stderr.write(`${verdict.context}\n`);
  return {
    code: 0,
    line: call.kind === 'write' ? journalLine(call, cwd, now(), env.CLAUDE_CODE_SESSION_ID || '') : '',
    spent: spentOf(verdicts, marks.used, stamp),
  };
}

/**
 * Gives back every grant a passed call's gates used up (judge's `spent`) once the call ended non-zero, each through
 * its pass's locked edit, so a creation that made nothing uses no grant; none into a pass whose lock finds a newer
 * owner message's stamp than `spent.stamp`, since a grant goes back only into the message it was spent from.
 * @param {{lines: Object<string, string[]>, stamp: string|null}} spent judge's
 * @param {string} given the call's folder, as judge was given it
 * @param {object} env the variables judge ran under
 * @param {{platform?: string}} [opts] the platform
 * @returns {Promise<string[]>} the line of each grant it could not give back, saying it is lost; one line naming
 *   each grant a newer owner message's passes kept out, and one naming every grant of `spent` when the give-back
 *   threw, since it never throws over the call's own end
 */
async function giveBackSpent(spent, given, env, { platform = process.platform } = {}) {
  try {
    return await givenBack(spent, factsIn(folderOf(given, env, platform), env));
  } catch (err) {
    return [`gh: giving back the grants this call used failed (${err?.message ?? err}), so these may be lost: ${grantsOf(spent.lines).join(', ')}.`];
  }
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
  classify, journalLine, sessionGates, judge, giveBackSpent, main, gateFailed,
};
