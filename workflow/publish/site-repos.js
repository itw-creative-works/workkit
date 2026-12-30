#!/usr/bin/env node
// The roster the published site sweeps: one `owner/name` list per machine under
// `machines` (this one's read through the tower's own module), their union as
// `repos`, and the home repo under `home`. Written to the home repo's default
// branch, never beside the public pages (`workflow/README.md` § Publishing the dashboard).
//
// Usage: node workflow/publish/site-repos.js <outfile> [workflow-home]

const fs = require('fs');
const os = require('os');
const path = require('path');

const { discoverRepos, readRoster } = require('../../tower/api/lib/repos');
const { userDir, homeUserDir } = require('../user-dir');
const { homeSlug } = require('../lib/settings');
const { readIfThere } = require('../lib/read');
const { nativePath, errorStop } = require('../lib/platform');
const { rosterFile } = require('../../hooks/mods/log.js');
const { parseJson } = require('../../hooks/mods/settings.js');

/**
 * The key a machine's first publish files its entry under: its hostname's first label,
 * lowercased, so a `.local`, `.lan` or `.home` suffix reads as one machine.
 *
 * @param {string} hostname
 * @returns {string}
 */
const machineKey = (hostname) => hostname.split('.')[0].toLowerCase();

/**
 * This machine's own key: the one its first publish took, kept in `.machine` of its
 * ~/.workkit, since a network can give the machine another hostname any day.
 *
 * @param {string} workflowHome
 * @param {string} hostname
 * @returns {string}
 */
const ownKey = (workflowHome, hostname) => {
  const file = path.join(workflowHome, '.machine');
  const kept = readIfThere(file)?.trim();
  if (kept) return kept;
  const key = machineKey(hostname);
  fs.mkdirSync(workflowHome, { recursive: true });
  fs.writeFileSync(file, `${key}\n`);
  return key;
};

/**
 * Each machine owns its `machines` entry; `repos` is their case-blind union plus `home`.
 *
 * @param {object} [opts]
 * @param {string} [opts.workflowHome] the user's ~/.workkit
 * @param {string} [opts.home] overrides ~ for the default
 * @param {Function} [opts.exec] (cmd, args) => stdout: the git seam
 * @param {object|null} [opts.previous] the parsed file already published, or null
 * @param {string} [opts.hostname] this machine's hostname, default os.hostname()
 * @returns {{repos: string[], home: string|null, machines: Object<string, string[]>}}
 * @throws when the roster could not be read, rather than composing an empty one
 */
const composeSlugs = (opts = {}) => {
  const home = opts.home || os.homedir();
  const workflowHome = opts.workflowHome || homeUserDir(home);

  // An unreadable roster raises, so the caller keeps the published list; an
  // empty machine still writes `[]`.
  const { status } = readRoster(workflowHome);
  if (status === 'unreadable') {
    throw new Error(`the roster at ${nativePath(rosterFile(workflowHome))} could not be read`);
  }

  const slugs = discoverRepos({ workflowHome, home, exec: opts.exec })
    .map((repo) => repo.slug)
    .filter((slug) => typeof slug === 'string' && slug.includes('/'));

  // A file from before `machines` existed starts empty: the other machines'
  // entries return on their own next publish.
  const prior = opts.previous && opts.previous.machines;
  const machines = prior && typeof prior === 'object' && !Array.isArray(prior) ? { ...prior } : {};
  machines[ownKey(workflowHome, opts.hostname || os.hostname())] = slugs;

  // Keyed by the lowercased slug, so the first spelling seen is the one kept.
  const union = new Map();
  for (const list of Object.values(machines)) {
    if (!Array.isArray(list)) continue;
    list.forEach((slug) => {
      if (!union.has(slug.toLowerCase())) union.set(slug.toLowerCase(), slug);
    });
  }
  // Code units, never the machine's ICU build, so two machines write the same bytes.
  const repos = [...union.keys()].sort().map((key) => union.get(key));

  const homeRepo = homeSlug(workflowHome);
  if (homeRepo && !union.has(homeRepo.toLowerCase())) repos.push(homeRepo);

  return { repos, home: homeRepo, machines };
};

/**
 * Write the slug list, making the directory it goes in, unless what is already
 * there says the same thing. The file already there is read first and handed to
 * composeSlugs as `previous`, so the other machines' entries survive. A publish
 * is a commit, and a roster nobody changed must not produce one a day.
 *
 * @param {string} outfile
 * @param {object} [opts] passed through to composeSlugs, `previous` set here
 * @returns {boolean} whether the file was written
 * @throws an outfile that is there but cannot be read, and whatever composeSlugs raises: the outfile is untouched
 */
const writeSlugs = (outfile, opts = {}) => {
  const previous = parseJson(readIfThere(outfile));
  const next = composeSlugs({ ...opts, previous });
  if (previous && JSON.stringify(previous) === JSON.stringify(next)) return false;
  fs.mkdirSync(path.dirname(outfile), { recursive: true });
  fs.writeFileSync(outfile, `${JSON.stringify(next, null, 2)}\n`);
  return true;
};

module.exports = { machineKey, composeSlugs, writeSlugs };

if (require.main === module) {
  const outfile = process.argv[2];
  if (!outfile) {
    process.stderr.write('usage: site-repos.js <outfile> [workflow-home]\n');
    process.exitCode = 1;
  } else {
    try {
      writeSlugs(outfile, { workflowHome: process.argv[3] || userDir() });
    } catch (err) {
      process.exitCode = errorStop(err, (e) => `site-repos: ${e.message}; nothing was written`);
    }
  }
}
