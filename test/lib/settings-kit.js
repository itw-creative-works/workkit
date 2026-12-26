// The kit pieces every settings read needs in a partial copy of the kit: the
// defaults file and the hooks modules workflow/lib/settings.js requires, ES modules
// under hooks/package.json's "type", the issue format's definition among them, which
// text.js loads. Consumers: publish/helpers.js's copyEngine (publish-sync's too) and the
// workkit-cli helpers' kit copies.

const fs = require('fs');
const path = require('path');
const { FORMAT_FILES } = require('./hooks-reach');

const KIT = path.join(__dirname, '..', '..');
const PIECES = [
  'defaults/settings.json', 'hooks/package.json', 'hooks/mods/settings.js', 'hooks/mods/gate.js', 'hooks/mods/log.js', 'hooks/mods/text.js', ...FORMAT_FILES,
];

/**
 * Copy the settings pieces into `kit`, a partial copy of the kit.
 * @param {string} kit - the copy's root
 */
const copySettingsKit = (kit) => {
  for (const rel of PIECES) {
    fs.mkdirSync(path.dirname(path.join(kit, rel)), { recursive: true });
    fs.copyFileSync(path.join(KIT, rel), path.join(kit, rel));
  }
};

module.exports = { copySettingsKit };
