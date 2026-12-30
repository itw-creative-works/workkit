/**
 * workflow/workkit/cloud-tests.js: `setup --cloud-tests`, the cloud that long
 * test runs go to made ready by hand (docs/tests.md § A run in the cloud): the
 * checks, the walkthrough of the provider tests.cloud.provider names
 * (../cloud/provider.js), and whether long runs go there by themselves; and
 * doctor's line on it.
 * Usage: const { cloudTestsStep, reportCloudTests } = require('./cloud-tests');
 */

const { isCloud } = require('../lib/cloud');
const { askYes } = require('../lib/flows');
const { repoRoot } = require('../lib/git');
const { writeOption } = require('../lib/option');
const { nativePath } = require('../lib/platform');
const { homeSlug } = require('../lib/settings');
const {
  ok, skip, info, warn,
} = require('../lib/voice');
const {
  cloudSettings, providerOf, homeFault, startFault,
} = require('../cloud/provider');

/** tests.cloud's `when` and its provider where the command stands; null after the line of a setting that does not fit. */
const cloudHere = () => {
  try {
    const { when, provider } = cloudSettings(repoRoot(process.cwd()));
    return { when, provider: providerOf(provider) };
  } catch (err) {
    warn(`cloud tests: ${err.message}`);
    return null;
  }
};

/** Setup's last question: on `never` no run goes there, so whether long ones should, a yes written for this computer; what `when` is then. */
const askWhen = async (kit, when) => {
  if (!kit.interactive || cloudSettings(null).when !== 'never') return when;
  if (!await askYes('Send long test runs there by themselves while this computer is busy, and those of over 20 minutes at any time?', 'y')) return when;
  return await writeOption(kit.userDir, ['tests', 'cloud', 'when'], 'busy') ? 'busy' : when;
};

/** Setup's last line, since nothing goes away on `never`. */
const whenLine = (kit, when) => {
  const file = nativePath(`${kit.userDir}/settings.json`);
  if (when === 'never') info(`cloud tests: tests.cloud.when is never, so no run goes away yet; \`busy\` or \`always\` in ${file} sends the long ones, \`workkit test --cloud\` any one`);
  else info(`cloud tests: tests.cloud.when is ${when}; \`never\` in ${file} keeps every run here`);
};

/**
 * `workkit doctor`'s line on it: none where nothing asks for one, on `never` with nothing set up, and in a cloud session.
 * @param {object} kit
 * @returns {Promise<number>} how many need attention
 */
const reportCloudTests = async (kit) => {
  if (isCloud(kit.env)) return 0;
  const here = cloudHere();
  if (here === null) return 1;
  const { when, provider } = here;
  if (when === 'never' && provider.kept() === null) return 0;
  const fault = await startFault(provider);
  if (fault !== null) warn(`cloud tests: ${fault}`);
  else ok(`cloud tests: ${provider.title} can be started, and tests.cloud.when is ${when}`);
  return fault === null ? 0 : 1;
};

/**
 * `setup --cloud-tests`, whole. What is set up already ends it with one skip line.
 * @param {object} kit
 * @returns {Promise<number>} 0 once the cloud can be started, else 1 after the line naming what is missing
 */
const cloudTestsStep = async (kit) => {
  const here = cloudHere();
  if (here === null) return 1;
  const { when, provider } = here;
  const unfit = await homeFault();
  if (unfit !== null) {
    warn(`cloud tests: ${unfit}`);
    return 1;
  }
  const [kept, fault] = [provider.kept(), await provider.fault()];
  if (fault === null) {
    skip(`cloud tests: ${provider.title} is set up${kept === null ? '' : ` in ${kept}; remove it to set up another`}`);
    return 0;
  }
  // Each fault of a kept file names its own way out.
  if (kept !== null) {
    warn(`cloud tests: ${fault}`);
    return 1;
  }
  if (provider.isByHand && !kit.interactive) {
    warn('cloud tests: a person sets this up, one step at a time; run `workkit setup --cloud-tests` at a terminal');
    return 1;
  }
  const done = await provider.setUp(homeSlug(kit.userDir));
  if (done === null) return 1;
  ok(`cloud tests: ${done}`);
  whenLine(kit, await askWhen(kit, when));
  return 0;
};

module.exports = { cloudTestsStep, reportCloudTests };
