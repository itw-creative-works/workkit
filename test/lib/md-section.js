// The one reader of a markdown section for the suites that check a doc's
// structure: a heading's lines up to the next heading of its level or higher.

/**
 * The section of `text` that `heading` opens.
 * @param {string} text - the markdown
 * @param {string} heading - the heading's start as written, its `#`s included (`## The handoff`)
 * @returns {{ start: number, lines: string[] }} the heading's 0-based line index, and the lines from it to the next heading of its level or higher
 * @throws {Error} when no line starts with `heading`
 */
const mdSection = (text, heading) => {
  const lines = text.split('\n');
  const level = heading.match(/^#+/)[0].length;
  const start = lines.findIndex((line) => line.startsWith(heading));
  if (start < 0) throw new Error(`no "${heading}" heading`);
  const next = lines.findIndex((line, i) => i > start && /^#+ /.test(line) && line.match(/^#+/)[0].length <= level);
  return { start, lines: lines.slice(start, next < 0 ? lines.length : next) };
};

module.exports = { mdSection };
