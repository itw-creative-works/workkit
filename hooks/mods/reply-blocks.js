/**
 * hooks/mods/reply-blocks.js: a reply of the agent's read as markdown blocks, the one read the questions of a reply are
 * found in (read in asks.js): each block's indent, its text on one line, and whether it is a heading and whether a list's.
 */

const MARKER = String.raw`(?:[-*+]|\d+[.)])\s+`;
const FENCE = new RegExp(String.raw`^\s*(?:${MARKER})?(\`{3,}|~{3,})(.*)$`);
const QUOTE = new RegExp(String.raw`^\s*(?:${MARKER})?>`);
const TABLE_ROW = /^\s*\|/;
const LETTERED = String.raw`\(?[a-zA-Z][.)]`;
// What opens a block of its own: a bullet, a heading, a number, a bold number or letter, a letter.
const OPENS = new RegExp(String.raw`^\s*(?:[-*+]\s+|#{1,6}\s+|(?=\d+[.)]\s)|(?=\*\*(?:\d|${LETTERED}))|(?=${LETTERED}\s))`);
const CHOICE_LINE = new RegExp(String.raw`^\s*(?:[-*+]\s+)?(?:\*\*)?${LETTERED}`);
const LISTED_LINE = new RegExp(String.raw`^\s*(?:${MARKER}|\*\*(?:\d|${LETTERED})|${LETTERED}\s)`);

/**
 * A reply's blocks, each its indent, its text on one line, whether it is a heading and whether a list's; a code fence, an
 * indented code block, a quoted block and a table are no block. `lists` holds where the text of each list item still open
 * starts, what a code block is indented from.
 * @param {string} text the reply
 * @returns {Array<{indent: number, text: string, isHeading: boolean, isListed: boolean}>}
 */
export function blocksOf(text) {
  const blocks = [];
  const lists = [];
  let fence = null;
  let open = null;
  let quoted = false;
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.replaceAll('\t', '    ');
    const mark = FENCE.exec(line);
    const opens = OPENS.exec(line);
    const indent = line.search(/\S/);
    while (indent !== -1 && (opens || open === null) && lists.length > 0 && indent < lists.at(-1)) lists.pop();
    const isCode = open === null && !CHOICE_LINE.test(line) && indent >= (lists.at(-1) ?? 0) + 4;
    if (fence !== null) {
      if (mark && mark[1].startsWith(fence) && mark[2].trim() === '') fence = null;
    } else if (mark && !(mark[1].startsWith('`') && mark[2].includes('`'))) {
      [, fence] = mark;
      open = null;
    } else if (indent === -1 || isCode || QUOTE.test(line) || TABLE_ROW.test(line)) {
      open = null;
      quoted = QUOTE.test(line);
    } else if (opens || (open === null && !quoted)) {
      const item = new RegExp(`^\\s*${MARKER}`).exec(line);
      if (item) lists.push(item[0].length);
      open = {
        indent, text: line.slice(opens?.[0].length ?? 0).trim(), isHeading: /^\s*#{1,6}\s/.test(line), isListed: LISTED_LINE.test(line),
      };
      quoted = false;
      blocks.push(open);
    } else if (open !== null) open.text += ` ${line.trim()}`;
  }
  return blocks;
}
