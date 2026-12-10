// workflow/ship/stages.js: the ship's stages in their order, and the owner's
// words that cover each: `workkit ship <stage>` runs every stage up to the one
// named, and the session's ship pass must hold one of the stage's words.
// Usage: const { STAGES, COVERED_BY } = require('./stages');

// The stages in the order the ship runs them; bare `workkit ship` goes through publish.
const STAGES = ['commit', 'push', 'merge', 'release', 'publish', 'deploy'];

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
