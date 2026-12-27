// The worlds gh-shim.test.js runs the shim in: a scratch kit they share, with repos, a roster and a token cache of each
// one's own, the same with the repo opted in, and the session's records and passes in it. Beside them, the real `gh` that
// reads the text it was handed, and the read of what a temp folder still holds.

const fs = require('fs');
const path = require('path');
const { mkTmp, seeded } = require('../../lib/harness');
const {
  gitPath, jsPath, homeEnv, stubToolJs,
} = require('../../lib/platform');
const {
  mkOriginRepo, initRepo, gitIn, writeAt, TESTER, OPT_IN_SHAPES,
} = require('../../lib/git-repo');
const { mkRosterHome } = require('../../lib/roster');
const { writeLogin, useTokenService, scratchKit } = require('../../lib/identity');
const { grantLines } = require('../../lib/ship-pass');

// The client's cache, one token per repo, so a token names the repo it was read for.
const CACHED = {
  'acme--rostered': 'ghs_testtoken',
  'other--rostered': 'ghs_othertoken',
  'acme--unrostered': 'ghs_unrosteredtoken',
};

// A token URL nothing listens on, for the worlds whose cases never reach the service.
const NO_SERVICE = 'http://127.0.0.1:9/token';

// A planted .env value.
const SECRET = 'sup3rSecretValue_9f2a';

// The rostered repo of a gate world: opted in, a test script, a .env holding SECRET, all in one commit.
const seedGate = seeded((seed) => {
  initRepo(seed, { config: TESTER, origin: 'https://github.com/acme/rostered.git' });
  writeAt(seed, '.workkit/settings.json', OPT_IN_SHAPES.current);
  writeAt(seed, 'package.json', '{ "private": true, "scripts": { "test": "workkit test" } }\n');
  writeAt(seed, '.env', `API_SECRET=${SECRET}\n`);
  const env = homeEnv(mkTmp('wk-gh-shim-home-'), { PATH: process.env.PATH });
  gitIn(seed, env, 'add', '-A');
  gitIn(seed, env, 'commit', '-q', '-m', 'init');
});

// The one kit every world's shim is of: running it writes nothing there.
let kit = null;

/**
 * A scratch kit, three repos and a home whose roster enables two of them:
 * `rostered` (acme/rostered) and `other` (other/rostered); `unrostered`
 * (acme/unrostered) is on no roster. `signedIn: false` leaves no login file,
 * `cache: false` leaves the client nothing cached, and `tokenUrl` is the
 * service the settings name. The kit is the one all worlds share, but with
 * `ownKit`, for a case that changes it; `gate` makes `rostered` mkGateWorld's.
 */
const mkWorld = ({
  signedIn = true, cache = true, tokenUrl = NO_SERVICE, ownKit = false, gate = false,
} = {}) => {
  const root = mkTmp('wk-gh-shim-');
  const shimKit = ownKit ? scratchKit() : (kit ??= scratchKit());

  const repo = (name, slug) => mkOriginRepo(path.join(root, name), `https://github.com/${slug}.git`);
  const rostered = gate ? path.join(root, 'rostered') : repo('rostered', 'acme/rostered');
  if (gate) seedGate(rostered);
  const other = repo('other', 'other/rostered');
  const unrostered = repo('unrostered', 'acme/unrostered');

  const home = mkRosterHome([[rostered, 'enabled'], [other, 'enabled']]);
  useTokenService(home, tokenUrl);
  if (signedIn) writeLogin(home, { token: 'ghu_owneruser', login: 'owner' });
  // The session sess-a.1 holds a work folder of the rostered repo, so safety:work-guard passes its creations.
  const workMarker = path.join(home, '.workkit', 'markers', 'claude-work', 'sess_a_1');
  fs.mkdirSync(path.dirname(workMarker), { recursive: true });
  fs.writeFileSync(workMarker, `${JSON.stringify({ folder: `${gitPath(rostered)}/.workkit/state/harness`, held: true })}\n`);
  if (cache) {
    const cacheDir = path.join(home, '.workkit', 'identity');
    fs.mkdirSync(cacheDir, { recursive: true });
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    for (const [name, token] of Object.entries(CACHED)) {
      fs.writeFileSync(path.join(cacheDir, `${name}.json`), JSON.stringify({ token, expiresAt }), { mode: 0o600 });
    }
  }
  return {
    root, shim: path.join(shimKit, 'workflow', 'identity', 'gh'), home, rostered, other, unrostered,
  };
};

/**
 * mkWorld with the rostered repo opted in and committed: its settings, a root
 * package.json declaring a test script, and a .env holding SECRET as API_SECRET.
 * `touched: true` leaves an untracked test file, test/a.test.js, no record covers.
 */
const mkGateWorld = ({ touched = false } = {}) => {
  const world = mkWorld({ gate: true });
  if (touched) writeAt(world.rostered, 'test/a.test.js', 'module.exports = async () => ({ passed: 1, failed: 0 });\n');
  return world;
};

// The session the reach cases run in; its crew record and pass files are keyed sess_a_1.
const SESSION = { CLAUDE_CODE_SESSION_ID: 'sess-a.1' };

/** The session's file `<name>` under the world's markers (`claude-repos-pass`, `claude-crew-record`). */
const sessionFile = (world, name) => path.join(world.home, '.workkit', 'markers', name, 'sess_a_1');

/** Writes the session's <kind> pass (`repos`, `findings`) holding `text`. */
const plantSessionPass = (world, kind, text) => {
  const file = sessionFile(world, `claude-${kind}-pass`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

/** What the session's <kind> pass still grants, its records left out; none for no file. */
const grantsLeft = (world, kind) => {
  const file = sessionFile(world, `claude-${kind}-pass`);
  return grantLines(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
};

/** Writes `settings` as the .workkit/settings.json of the repo at `dir`. */
const writeSettings = (dir, settings) => {
  fs.mkdirSync(path.join(dir, '.workkit'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.workkit', 'settings.json'), `${JSON.stringify(settings, null, 2)}\n`);
};

/** Writes the session's crew record rooted at `dir`, which makes `dir`'s repo the session's own. */
const plantCrewRecord = (world, dir) => {
  const record = sessionFile(world, 'claude-crew-record');
  fs.mkdirSync(path.dirname(record), { recursive: true });
  const transcript = path.join(world.home, '.claude', 'projects', 'rostered', 'sess-a.1.jsonl');
  fs.writeFileSync(record, `${JSON.stringify({
    session: 'sess-a.1', cwd: fs.realpathSync(dir), transcript, model: null, effort: null,
  })}\n`);
};

/**
 * mkGateWorld with `other` (other/rostered) opted in by `otherSettings`, and the session's crew record rooted
 * at the rostered repo, so acme/rostered is the session's own; `crew: false` leaves no record.
 */
const mkReachWorld = ({ crew = true, otherSettings = { enabled: true } } = {}) => {
  const world = mkGateWorld();
  writeSettings(world.other, otherSettings);
  if (crew) plantCrewRecord(world, world.rostered);
  return world;
};

/**
 * A real `gh` in `<dir>` that reads each text it was handed, as gh reads one (`-` and `@-` from stdin, else the file
 * named: a body, a field, a release's notes or asset, a gist's file), and records `{ argv, body, fields, token }`: `body`
 * the last text read, `fields` each `<key>=@<file>` field's own. A named pipe is opened without waiting for a writer, so one
 * already emptied reads as empty and holds no case.
 * `take()` answers that record and clears it, null with none. `<dir>` goes on a run's `extraDirs`.
 */
const bodyReader = (dir) => {
  fs.mkdirSync(dir, { recursive: true });
  const record = path.join(dir, 'read.json');
  stubToolJs(dir, 'gh', [
    "const fs = require('fs');",
    'const args = process.argv.slice(2);',
    "const isNamedPipe = (v) => !/^(-$|\\/dev\\/|\\/proc\\/)/.test(v) && fs.statSync(v).isFIFO();",
    'const NO_WAIT = fs.constants.O_RDONLY | fs.constants.O_NONBLOCK;',
    "const from = (v) => fs.readFileSync(v === '-' ? 0 : v, { encoding: 'utf8', flag: isNamedPipe(v) ? NO_WAIT : 'r' });",
    'let body = null;',
    'const fields = {};',
    'for (let i = 0; i < args.length; i += 1) {',
    '  const arg = args[i];',
    '  let value;',
    "  if (['--body-file', '--input', '-F', '--field', '--notes-file'].includes(arg)) value = args[(i += 1)];",
    "  else if (/^(--body-file|--input|--field)=/.test(arg)) value = arg.slice(arg.indexOf('=') + 1);",
    "  else if (/^-F./s.test(arg)) value = arg.slice(arg[2] === '=' ? 3 : 2);",
    "  else if (i === { 'gist create': 2, 'release upload': 3 }[args.slice(0, 2).join(' ')]) value = arg;",
    '  else continue;',
    "  const field = /^([^=]+)=@(.*)$/s.exec(value);",
    "  body = field ? from(field[2]) : from(value);",
    '  if (field) fields[field[1]] = body;',
    '}',
    `fs.writeFileSync(${jsPath(record)}, JSON.stringify({ argv: args, body, fields, token: process.env.GH_TOKEN ?? null }));`,
  ].join('\n'));
  const take = () => {
    if (!fs.existsSync(record)) return null;
    const got = JSON.parse(fs.readFileSync(record, 'utf8'));
    fs.rmSync(record);
    return got;
  };
  return { dir, take };
};

/** Every file under `dir` whose text holds `text`. */
const heldIn = (dir, text) => fs.readdirSync(dir, { recursive: true }).map((rel) => path.join(dir, rel))
  .filter((f) => fs.statSync(f).isFile() && fs.readFileSync(f, 'utf8').includes(text));

module.exports = {
  mkWorld, mkGateWorld, mkReachWorld, SECRET, SESSION, sessionFile, plantSessionPass, grantsLeft, writeSettings, plantCrewRecord,
  bodyReader, heldIn,
};
