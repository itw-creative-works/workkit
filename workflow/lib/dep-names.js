/**
 * workflow/lib/dep-names.js: the names a package.json depends on, across its
 * dependency fields, CJS, requiring nothing: the publish plan (ship/plan.js),
 * lib/workspaces.js and lib/repo.js read them.
 * Usage: const { depNamesOf } = require('./dep-names');
 */

// The fields a package.json names its dependencies in.
const DEP_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];

/**
 * The names a parsed package.json depends on, across every DEP_FIELDS field.
 * @param {object} pkg the parsed package.json
 * @returns {string[]} the dependency names, a name in two fields listed twice
 */
const depNamesOf = (pkg) => DEP_FIELDS.flatMap((field) => Object.keys(pkg[field] || {}));

module.exports = { depNamesOf };
