/**
 * workflow/cloud/provider.js: the slot for a cloud (docs/tests.md § A run in the
 * cloud). `tests.cloud.provider` names one, and each is one file in `providers/`,
 * so another cloud is another file there. A provider only starts machines: what
 * goes up, how it is cut, how it is tested and how it comes back is the same for
 * all, by the home repo's branches (parcel.js) and session.js. So the check that
 * the home repo is private stands here too, before any start.
 * Usage: const { cloudSettings, providerOf, homeFault, startFault } = require('./provider');
 */

const path = require('path');
const { userDir } = require('../user-dir');
const { bounded, ghTimeout } = require('../lib/bounded');
const { namesIn } = require('../lib/read');
const { onPath } = require('../lib/run');
const { homeSlug, settingsAt } = require('../lib/settings');
const { boundedGh, readWhy, GH_MISSING } = require('../../hooks/mods/gh.js');
const { cloudTests } = require('../../hooks/mods/settings.js');

const PROVIDERS = path.join(__dirname, 'providers');

/**
 * What each file in `providers/` exports.
 * @typedef {object} Provider
 * @property {string} title what a person makes there once, in the words of a line: `the task on claude.ai`
 * @property {function(): Promise<string|null>} fault why it can start nothing from this computer, a cause with its fix; null when it can
 * @property {function(string[], AbortSignal): Promise<Array<{session: {id: string, url: string}}|{fault: string}>>} start a machine
 *   for each text, side by side and none tried twice. A text is a part, `<run> <index>/<of>`: its machine takes the branch
 *   sentBranch(run) of the home repo, starts `node kit/workflow/cloud/session.js <run> <index>/<of>` in it, and may push a branch
 *   there. The answer is what names it to a person and to `afterCloudTest`, the id one word; a fault reads after `part 2 of 4`
 * @property {number} startMs the milliseconds a machine gets until that program's first push, a queue ahead of it included
 * @property {function(): string|null} kept the file its setup keeps here, as a person reads its path; null while there is none
 * @property {boolean} isByHand whether a person sets it up, at a terminal; a setup that needs nobody runs with none
 * @property {function(string): Promise<string|null>} setUp the setup, given the home repo's name. By hand it leads a person through one step at
 *   a time: what kept what, in the words of a line; null after the line saying why nothing
 */

/**
 * The provider of a name.
 * @param {string} name tests.cloud.provider
 * @returns {Provider}
 * @throws {Error} a name with no file, naming the ones there are
 */
const providerOf = (name) => {
  const names = namesIn(PROVIDERS).filter((file) => file.endsWith('.js')).map((file) => path.basename(file, '.js'));
  if (!names.includes(name)) throw new Error(`tests.cloud.provider must be one of ${names.join(', ')} (got ${JSON.stringify(name)})`);
  return require(path.join(PROVIDERS, `${name}.js`));
};

/**
 * tests.cloud as it counts in a repo.
 * @param {string|null} root the repo root, null for this computer alone
 * @returns {object} cloudTests' (hooks/mods/settings.js)
 * @throws {Error} a setting that does not fit
 */
const cloudSettings = (root) => {
  const set = cloudTests(settingsAt(root));
  providerOf(set.provider);
  return set;
};

/**
 * Why no code may go to the home repo, null for a private one: a branch in a public one would show it to everyone.
 * @returns {Promise<string|null>} a cause with its own fix: none named, gh missing or signed out, a public repo, or no answer
 */
const homeFault = async () => {
  const home = homeSlug(userDir());
  if (home === null) return 'no home repo is named (`workkit setup --home` makes one)';
  if (onPath('gh') === null) return `${GH_MISSING} (https://cli.github.com)`;
  const bound = ghTimeout(process.env);
  const read = boundedGh(await bounded('gh', ['api', `repos/${home}`, '--jq', '.private'], { bound }), bound);
  const said = read.stdout.trim();
  if (read.ok && said === 'true') return null;
  if (read.ok && said === 'false') return `the home repo ${home} is public (make it private on GitHub)`;
  return `GitHub did not say whether the home repo ${home} is private (${readWhy({ ...read, text: read.stdout })}; \`gh auth login\` where gh is signed out)`;
};

/**
 * Why no part can be started from this computer, null when one can: the provider's own cause, then the home repo's.
 * @param {Provider} provider
 * @returns {Promise<string|null>}
 */
const startFault = async (provider) => await provider.fault() ?? homeFault();

module.exports = {
  cloudSettings, providerOf, homeFault, startFault,
};
