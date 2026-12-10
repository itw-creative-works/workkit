// workflow/ship/stages.js: the ship's stages in their order, and the owner's
// words that cover each: `workkit ship <stage>` runs every stage up to the one
// named, and the session's ship pass must hold one of the stage's words.
// The stages' home is hooks/mods/stages.js, which the hooks module imports too.
// Usage: const { STAGES, COVERED_BY } = require('./stages');

const { STAGES } = require('../../hooks/mods/stages.js');

// Each stage's covering words: commit by `commit` or `ship`, push by `push` or
// `ship`, every later stage by `ship` alone.
const COVERED_BY = {
  commit: ['commit', 'ship'],
  push: ['push', 'ship'],
  merge: ['ship'],
  release: ['ship'],
  publish: ['ship'],
  deploy: ['ship'],
};

module.exports = { STAGES, COVERED_BY };
