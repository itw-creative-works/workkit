/**
 * hooks/mods/graphql.js: the reading of a `gh api graphql` document the gh
 * shim's gate, safety:reach-guard and safety:spec-guard share: whether it writes (`mutates`),
 * how many new issues or pull requests that write makes (`creations`, `createsIn`), and whether it writes an
 * issue's text (`writesIssueText`), each over the language's own tokens, so a word in a string or a comment
 * counts for none; and the string literals a call's texts hold, decoded (`stringsIn`).
 */

/**
 * The mutation fields that make a new issue or pull request, each on a repositoryId: a transfer lands the
 * issue on its destination as a new one, and a project's draft item or card note converts into a new issue.
 */
export const CREATE_FIELDS = ['createIssue', 'createPullRequest', 'transferIssue', 'convertProjectV2DraftIssueItemToIssue', 'convertProjectCardNoteToIssue'];

/** The mutation fields that file an issue or change its text, which a transfer carries over as it stands. */
export const ISSUE_TEXT_FIELDS = ['createIssue', 'updateIssue', 'convertProjectV2DraftIssueItemToIssue', 'convertProjectCardNoteToIssue'];

// One GraphQL token: what the language ignores (white space, commas, a comment), a string, a name, else one character.
const GRAPHQL_TOKEN = /[\s,﻿]+|#[^\n\r]*|"""(?:\\"""|[\s\S])*?"""|"(?:\\.|[^"\\\n\r])*"|[_A-Za-z][_0-9A-Za-z]*|[\s\S]/gy;

// A document's tokens but those the language ignores and its strings.
const tokensOf = (document) => [...String(document).matchAll(GRAPHQL_TOKEN)].map(([token]) => token).filter((token) => !/^[\s,﻿#"]/.test(token));

/**
 * Whether a GraphQL document writes: one of its operations opens with the
 * `mutation` keyword, the first word of a definition at its top level. The
 * word in a string, a comment, an argument or a selection is no operation.
 * @param {string} document a `gh api graphql` call's query
 * @returns {boolean}
 */
export function mutates(document) {
  let depth = 0;
  // Whether the next top-level token opens a definition: at the start, and after one's selection closes.
  let opens = true;
  for (const token of tokensOf(document)) {
    if (depth === 0 && opens && token === 'mutation') return true;
    if (token === '{' || token === '(') depth++;
    else if (token === '}' || token === ')') depth = Math.max(depth - 1, 0);
    if (depth === 0) opens = token === '}';
  }
  return false;
}

// How many names of some mutation fields a document holds outside a string and a comment, 0 for one that does not
// write (mutates). It errs toward more, so a variable or an alias spelled as one counts.
const fieldsHeld = (document, fields) => (mutates(document) ? tokensOf(document).filter((token) => fields.includes(token)).length : 0);

/**
 * How many new issues or pull requests a GraphQL document makes: each name of CREATE_FIELDS it writes by (fieldsHeld).
 * @param {string} document a `gh api graphql` call's query
 * @returns {number}
 */
export const creations = (document) => fieldsHeld(document, CREATE_FIELDS);

/**
 * Whether a GraphQL document makes a new issue or pull request (creations).
 * @param {string} document a `gh api graphql` call's query
 * @returns {boolean}
 */
export const createsIn = (document) => creations(document) > 0;

/**
 * Whether a GraphQL document files an issue or edits one: a mutation holding a name of ISSUE_TEXT_FIELDS (fieldsHeld).
 * @param {string} document a `gh api graphql` call's query
 * @returns {boolean}
 */
export const writesIssueText = (document) => fieldsHeld(document, ISSUE_TEXT_FIELDS) > 0;

// A string literal's body, GraphQL's and JSON's alike, and one escape in it: `\u{...}`, `\uXXXX`, or one character.
const STRING = /"((?:\\[\s\S]|[^"\\])*)"/g;
const ESCAPE = /\\(?:u\{([0-9A-Fa-f]{1,6})\}|u([0-9A-Fa-f]{4})|([\s\S]))/g;
const SHORT_ESCAPES = {
  b: '\b', f: '\f', n: '\n', r: '\r', t: '\t',
};

// A literal's body with its escapes read as the characters they stand for; a code point past Unicode's reads as none.
const decoded = (body) => body.replace(ESCAPE, (_, braced, hex, char) => {
  if (char !== undefined) return SHORT_ESCAPES[char] ?? char;
  const point = parseInt(braced ?? hex, 16);
  return point <= 0x10FFFF ? String.fromCodePoint(point) : '';
});

/**
 * Every string literal a text holds, its escapes decoded, then each literal
 * inside those, read the same way: a JSON body's query, and the GraphQL
 * strings in it, alike. A block string reads as the literals its quotes bound.
 * @param {string} text a graphql call's field value, body file or document
 * @returns {string[]}
 */
export function stringsIn(text) {
  return [...String(text).matchAll(STRING)].flatMap(([, body]) => {
    const value = decoded(body);
    return [value, ...stringsIn(value)];
  });
}
