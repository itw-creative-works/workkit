/**
 * workflow/cloud/machine.js: the machine a part of a test run is tested on, a
 * cloud session's, made to work as the kit's CI does: ci.yml's own steps, the
 * Node version, the ordinary user, and the environment the steps run in
 * (docs/tests.md § A run in the cloud). session.js uses it there, the sender
 * asks `nodeFor` which Node to name, and CI's test step reads its part by `partIn`.
 * Usage: const { stepsOf, partIn, gitSetupOf, nodeFor, envAfter, ordinaryUser, handTo, emptyFile, nodeBin, stepEnv } = require('./machine');
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('../lib/run');
const { checksLeaves, splitLeaf } = require('../lib/checks-leaves');
const { isFile } = require('../lib/lock');
const { namesIn } = require('../lib/read');
const { errLine } = require('../lib/say');
const { compareVersions } = require('../ship/semver');

// The user the tests run as on a machine whose session is root, named as GitHub's runner names it.
const USER = 'runner';

// That user's PATH after its Node: the system's folders alone, none of root's own.
const SYSTEM_PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';

// Where a Debian or Ubuntu package puts a Java, and its version in the folder's name: java-21-openjdk-amd64, temurin-17-jdk-amd64.
const JVMS = '/usr/lib/jvm';
const JAVA = /^[a-z]+-(\d+)-/;

// The variables a machine behind a proxy with its own certificate needs, by what their names hold; plain words, as sudo takes them.
const NETWORK = /^\w*(?:proxy|cert|_ca_|ssl)\w*$/i;
const networkOf = (env) => Object.entries(env).filter(([name]) => NETWORK.test(name));

// Node's own `fetch` goes by a proxy's variables where the first is set, from 22.21 and 24 on. Electron's downloader then needs none of
// the second, by which it loads a proxy library that crashes on some downloads (undici's `assert(!this.paused)`).
const NODE_PROXY = { NODE_USE_ENV_PROXY: '1', ELECTRON_GET_USE_PROXY: '' };
const hasNodeProxy = (version) => compareVersions(version, version.startsWith('22.') ? '22.21.0' : '24.0.0') >= 0;

// npm's registry holds each Node release as this package; nodejs.org is closed to such a machine.
const NODE_PACKAGE = 'node-linux-x64';

// ci.yml's step that picks the Node and its tests: every kit script after the first, up to the second, is a step of the session's too.
const NODE_STEP = 'ci-node-version.js';
const TEST_STEP = 'ci-test.js';

// One start of a kit script in a `run:` line: its file, then its plain words.
const KIT_CALL = /"\$RUNNER_TEMP\/workkit-kit\/\.github\/scripts\/([\w-]+\.js)"((?: [\w-]+)*)/g;

/** Each `run:` text of ci.yml's `suite` job, in its order. */
const suiteRuns = (ciText) => checksLeaves(ciText).map(splitLeaf)
  .filter(({ keys }) => keys.length === 5 && keys[0] === 'jobs' && keys[1] === 'suite' && keys[2] === 'steps' && keys[4] === 'run')
  .map(({ value }) => value);

/**
 * The steps a session runs: every kit script ci.yml's `suite` job starts after the Node is picked, in its order, the tests the last.
 * @param {string} ciText ci.yml's text
 * @returns {string[]} each a script under .github/scripts/ and its words, `ci-hooks.js beforeInstall`
 * @throws {Error} a ci.yml with no tests after that step, so a changed one is never read as nothing to run
 */
const stepsOf = (ciText) => {
  const calls = suiteRuns(ciText).flatMap((run) => [...run.matchAll(KIT_CALL)].map(([, script, words]) => `${script}${words}`));
  const [node, tests] = [NODE_STEP, TEST_STEP].map((step) => calls.indexOf(step));
  if (node === -1 || tests < node) throw new Error(`ci.yml's suite job starts no ${TEST_STEP} after ${NODE_STEP}`);
  return calls.slice(node + 1, tests + 1);
};

/**
 * The part of a test run two numbers name, as a session and a leg of ci.yml's `suite` job are handed theirs.
 * @param {string|undefined} words `2/3`, the first part 1
 * @returns {{index: number, of: number}|null} null for words of another shape
 */
const partIn = (words) => {
  const [, index, of] = (/^([1-9]\d*)\/([1-9]\d*)$/.exec(words ?? '') ?? []).map(Number);
  return index <= of ? { index, of } : null;
};

/**
 * ci.yml's own git setup, the `run:` text that gives a machine its line endings and its identity.
 * @param {string} ciText ci.yml's text
 * @returns {string} one bash line
 * @throws {Error} a ci.yml with none
 */
const gitSetupOf = (ciText) => {
  const setup = suiteRuns(ciText).find((run) => run.startsWith('git config --global '));
  if (setup === undefined) throw new Error('ci.yml\'s suite job has no step that configures git');
  return setup;
};

/** Whether a release of nodejs.org's list is one <version> names; null for a version of another form. */
const fitOf = (version) => {
  if (version === 'lts/*') return ({ lts }) => Boolean(lts);
  if (['node', 'latest', 'current'].includes(version)) return () => true;
  const [, line] = /^lts\/([a-z]+)$/i.exec(version) ?? [];
  if (line) return ({ lts }) => String(lts).toLowerCase() === line.toLowerCase();
  if (/^\d+(?:\.\d+){0,2}$/.test(version)) return (release) => `${release.version}.`.startsWith(`v${version}.`);
  return null;
};

/**
 * The exact Node version a version file's value names: the newest release that fits.
 * @param {string} version ci-node-version.js's answer: `lts/*`, `lts/<name>`, `22`, `22.1` or `22.1.0`
 * @param {{version: string, lts: string|false}[]} index nodejs.org's list (dist/index.json)
 * @returns {string|null} `22.1.0`; null when none fits, or the value has another form
 */
const nodeFor = (version, index) => {
  const fits = fitOf(version);
  if (fits === null || !Array.isArray(index)) return null;
  return index.filter(fits).map((release) => release.version.slice(1)).sort(compareVersions).at(-1) ?? null;
};

/** What a GITHUB_ENV file sets, in its order: `NAME=value` lines, and `NAME<<END` with its lines up to END. */
const setBy = (text) => {
  const lines = text.split(/\r?\n/);
  const set = [];
  for (let at = 0; at < lines.length; at += 1) {
    const [, block, end] = /^([^=<]+)<<(.+)$/.exec(lines[at]) ?? [];
    const equals = lines[at].indexOf('=');
    if (block) {
      const until = lines.indexOf(end, at + 1);
      if (until === -1) throw new Error(`GITHUB_ENV: ${block} has no line ${end} to end its value`);
      set.push([block, lines.slice(at + 1, until).join('\n')]);
      at = until;
    } else if (equals > 0) {
      set.push([lines[at].slice(0, equals), lines[at].slice(equals + 1)]);
    }
  }
  return set;
};

/**
 * The environment of the steps after one that wrote these two files, as GitHub's runner makes it.
 * @param {object} env the environment the step ran in
 * @param {string} envText what it appended to GITHUB_ENV
 * @param {string} pathText what it appended to GITHUB_PATH, a folder a line, the last one first on PATH
 * @returns {object}
 * @throws {Error} a value whose end line is missing
 */
const envAfter = (env, envText, pathText) => {
  const after = { ...env, ...Object.fromEntries(setBy(envText)) };
  const folders = pathText.split(/\r?\n/).filter(Boolean).reverse();
  return { ...after, PATH: [...folders, after.PATH].join(path.delimiter) };
};

/** A new ordinary user with a home of its own and `sudo` without a password, as GitHub's runner has, that keeps the network's variables. */
const newUser = () => {
  const made = spawnSync('useradd', ['-m', '-s', '/bin/bash', USER], { encoding: 'utf8' });
  if (made.status !== 0) throw new Error(`the user ${USER} could not be made: ${errLine(made)}`);
  // A line per name: sudo takes no empty list, and one line it cannot read shuts sudo for everybody.
  const kept = networkOf(process.env).map(([name]) => `Defaults:${USER} env_keep += "${name}"\n`).join('');
  fs.writeFileSync(`/etc/sudoers.d/${USER}`, `${kept}${USER} ALL=(ALL) NOPASSWD:ALL\n`, { mode: 0o440 });
  const [, , uid, gid, , home] = fs.readFileSync('/etc/passwd', 'utf8').split('\n').find((line) => line.startsWith(`${USER}:`)).split(':');
  return { name: USER, home, uid: Number(uid), gid: Number(gid) };
};

/**
 * Who the tests run as: a new user where this process is root, else its own user in a clean home.
 * @param {string} scratch a folder to make that home in
 * @returns {{name: string, home: string, uid?: number, gid?: number}} uid and gid for the new user alone
 * @throws {Error} a user that could not be made
 */
const ordinaryUser = (scratch) => {
  if (process.getuid?.() === 0) return newUser();
  const home = path.join(fs.realpathSync(scratch), 'home');
  fs.mkdirSync(home);
  return { name: os.userInfo().username, home };
};

/** Everything in the user's home made the user's own, where root made it: each link itself, never what it leads to. */
const handTo = ({ home, uid, gid }) => {
  if (uid === undefined) return;
  const given = spawnSync('chown', ['-hR', `${uid}:${gid}`, home], { encoding: 'utf8' });
  if (given.status !== 0) throw new Error(`${home} could not be given to its user: ${errLine(given)}`);
};

/**
 * A new empty file in place of any there, the user's own too, so a step may open it by name.
 * @param {{uid?: number, gid?: number}} user ordinaryUser's answer
 * @param {string} file
 * @returns {string} the file
 */
const emptyFile = ({ uid, gid }, file) => {
  fs.rmSync(file, { force: true });
  fs.writeFileSync(file, '');
  if (uid !== undefined) fs.chownSync(file, uid, gid);
  return file;
};

/**
 * The folder that holds the Node to test on, npm and npx beside it: this process's own where it is that version, else
 * the version from npm's registry in the user's home, with this one's npm linked in where every Node release has it.
 * @param {string} version an exact version
 * @param {string} home
 * @returns {string}
 * @throws {Error} a version npm could not install
 */
const nodeBin = (version, home) => {
  if (version === process.versions.node) return path.dirname(process.execPath);
  const prefix = path.join(home, 'node');
  const got = spawnSync('npm', ['install', '--prefix', prefix, '--no-save', '--no-audit', '--no-fund', `${NODE_PACKAGE}@${version}`], { encoding: 'utf8' });
  if (got.status !== 0) throw new Error(`Node ${version} could not be installed from npm: ${errLine(got)}`);
  const root = path.join(prefix, 'node_modules', NODE_PACKAGE);
  const modules = path.join(root, 'lib', 'node_modules');
  fs.mkdirSync(modules, { recursive: true });
  // This Node's own npm leads to its npm-cli.js, two folders below npm's.
  fs.symlinkSync(path.resolve(fs.realpathSync(path.join(path.dirname(process.execPath), 'npm')), '..', '..'), path.join(modules, 'npm'));
  for (const tool of ['npm', 'npx']) fs.symlinkSync(`../lib/node_modules/npm/bin/${tool}-cli.js`, path.join(root, 'bin', tool));
  return path.join(root, 'bin');
};

/** The network's variables of this process, each file one names copied into the user's home, which root's own files are closed to. */
const networkEnv = (home) => Object.fromEntries(networkOf(process.env).map(([name, value]) => {
  if (!isFile(value)) return [name, value];
  const copy = path.join(home, 'certs', `${name}-${path.basename(value)}`);
  fs.mkdirSync(path.dirname(copy), { recursive: true });
  fs.copyFileSync(value, copy);
  return [name, copy];
}));

/**
 * Each Java of the machine under the name GitHub's runner gives it, `JAVA_HOME_<version>_X64`.
 * @param {string} [jvms] the folder that holds them
 * @returns {Object<string, string>}
 */
const javaHomes = (jvms = JVMS) => Object.fromEntries(namesIn(jvms)
  .filter((name) => JAVA.test(name) && isFile(path.join(jvms, name, 'bin', 'java')))
  .map((name) => [`JAVA_HOME_${JAVA.exec(name)[1]}_X64`, path.join(jvms, name)]));

/**
 * The environment of the first step: a list, never a copy of this process's, so nothing of the session reaches a test.
 * @param {{name: string, home: string, uid?: number}} user ordinaryUser's answer
 * @param {string} version the exact Node version of the steps
 * @param {string} bin nodeBin's answer for it
 * @param {string} temp the folder RUNNER_TEMP names
 * @returns {object}
 */
const stepEnv = (user, version, bin, temp) => ({
  ...networkEnv(user.home),
  ...(hasNodeProxy(version) ? NODE_PROXY : {}),
  PATH: [bin, user.uid === undefined ? process.env.PATH : SYSTEM_PATH].join(path.delimiter),
  HOME: user.home,
  USER: user.name,
  LANG: 'C.UTF-8',
  CLAUDE_CODE_REMOTE: 'true',
  RUNNER_TEMP: temp,
  ...javaHomes(),
});

module.exports = {
  stepsOf, partIn, gitSetupOf, nodeFor, envAfter, ordinaryUser, handTo, emptyFile, nodeBin, javaHomes, stepEnv,
};
