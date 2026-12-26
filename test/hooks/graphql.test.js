// Tests for hooks/mods/graphql.js, the GraphQL reading safety:reach-guard judges by: mutates(document), whether a
// document holds an operation opening with the mutation keyword at its top level, never the word in a string, a
// comment or a selection; creations(document), how many names of CREATE_FIELDS a mutation holds outside a string
// and a comment, and createsIn(document), whether it holds one, a variable or an alias with one of those names
// counting; writesIssueText(document), whether a mutation files an issue or updates one, which safety:spec-guard
// refuses by (test/hooks/spec-guard.test.js); and stringsIn(text), the string
// literals a text holds, decoded, the ones inside them too. The guard's verdict on a whole
// call: test/hooks/reach-guard.test.js; the wiring through the gh shim: test/scripts/identity/gh-shim.test.js.

const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');
const { mods } = require('../lib/mods-inputs');

// GitHub node ids: an issue and a repository.
const ISSUE_ID = 'I_kwDOJx3Fs85qL9Zt';
const REPO_ID = 'R_kgDOJx3Fsw';

const ADD_COMMENT = `addComment(input: {subjectId: "${ISSUE_ID}", body: "A ruling."}) { clientMutationId }`;

describe('graphql: whether a document mutates', () => {
  test('a document opening with mutation, named or with variables, and one whose fragment comes before its mutation, mutates', () => {
    const table = [
      [`mutation { ${ADD_COMMENT} }`, true],
      [`mutation Rule($id: ID!) { addComment(input: {subjectId: $id, body: "x"}) { clientMutationId } }`, true],
      [`fragment F on Issue { id } mutation { closeIssue(input: {issueId: "${ISSUE_ID}"}) { issue { ...F } } }`, true],
    ];
    assert.deepStrictEqual(table.map(([doc]) => [doc, mods('graphql').mutates(doc)]), table, 'each document beside whether it mutates');
  });

  test('a query, a bare selection, and the word in a search string, a leading comment, a block string or a selection, do not mutate', () => {
    const table = [
      [`query { node(id: "${ISSUE_ID}") { id } }`, false],
      ['{ viewer { login } }', false],
      [`query { search(query: "mutation in:title repo:other/x", type: ISSUE, first: 5) { issueCount } node(id: "${ISSUE_ID}") { id } }`, false],
      [`# mutation\nquery { node(id: "${ISSUE_ID}") { id } }`, false],
      [`query { search(query: """mutation { closeIssue }""", type: ISSUE, first: 1) { issueCount } node(id: "${ISSUE_ID}") { id } }`, false],
      ['query { repository(owner: "o", name: "n") { mutation: id } }', false],
    ];
    assert.deepStrictEqual(table.map(([doc]) => [doc, mods('graphql').mutates(doc)]), table, 'each document beside whether it mutates');
  });
});

describe('graphql: whether a document creates an issue or a pull request', () => {
  test('CREATE_FIELDS are createIssue, createPullRequest, transferIssue and the two project item conversions, and a mutation naming any one of them creates', () => {
    const { CREATE_FIELDS, createsIn } = mods('graphql');
    const fields = ['convertProjectCardNoteToIssue', 'convertProjectV2DraftIssueItemToIssue', 'createIssue', 'createPullRequest', 'transferIssue'];
    assert.deepStrictEqual([...CREATE_FIELDS].sort(), fields, 'the five creating fields');
    const table = [
      [`mutation { createIssue(input: {repositoryId: "${REPO_ID}", title: "A thing"}) { issue { number } } }`, true],
      [`mutation { createPullRequest(input: {repositoryId: "${REPO_ID}", baseRefName: "main", headRefName: "fix", title: "A fix"}) { pullRequest { number } } }`, true],
      [`mutation { transferIssue(input: {issueId: "${ISSUE_ID}", repositoryId: "${REPO_ID}"}) { issue { number } } }`, true],
      [`mutation { convertProjectV2DraftIssueItemToIssue(input: {itemId: "PVTI_lADOAbc123", repositoryId: "${REPO_ID}"}) { item { id } } }`, true],
      [`mutation { convertProjectCardNoteToIssue(input: {projectCardId: "MDExOlByb2plY3RDYXJkMQ==", repositoryId: "${REPO_ID}"}) { projectCard { id } } }`, true],
    ];
    assert.deepStrictEqual(table.map(([doc]) => [doc, createsIn(doc)]), table, 'each creating mutation');
  });

  test('a mutation naming no creating field, a query whose search string holds createIssue, and a query aliasing it, do not create', () => {
    const table = [
      [`mutation { ${ADD_COMMENT} }`, false],
      [`mutation { closeIssue(input: {issueId: "${ISSUE_ID}"}) { clientMutationId } }`, false],
      ['query { search(query: "createIssue in:title repo:other/x", type: ISSUE, first: 5) { issueCount } }', false],
      ['query { createIssue: viewer { login } }', false],
    ];
    assert.deepStrictEqual(table.map(([doc]) => [doc, mods('graphql').createsIn(doc)]), table, 'each document beside whether it creates');
  });

  test('stringsIn reads each string literal decoded, \\uXXXX, \\u{...} and \\" alike, then each literal inside one', () => {
    const table = [
      ['repositoryId: "\\u0052_kgDO", title: "\\u{52}"', ['R_kgDO', 'R']],
      ['{"query": "x(id: \\"R_kgDO\\")"}', ['query', 'x(id: "R_kgDO")', 'R_kgDO']],
      ['no string here', []],
    ];
    assert.deepStrictEqual(table.map(([text]) => [text, mods('graphql').stringsIn(text)]), table, 'each text beside its strings');
  });

  test('createIssue in a mutation\'s string, block string or comment does not create; as a variable or an alias it does', () => {
    const table = [
      [`mutation { addComment(input: {subjectId: "${ISSUE_ID}", body: "Run createIssue next."}) { clientMutationId } }`, false],
      [`mutation { addComment(input: {subjectId: "${ISSUE_ID}", body: """createIssue"""}) { clientMutationId } }`, false],
      [`mutation {\n  # createIssue comes later\n  ${ADD_COMMENT}\n}`, false],
      [`mutation($createIssue: String!) { addComment(input: {subjectId: "${ISSUE_ID}", body: $createIssue}) { clientMutationId } }`, true],
      [`mutation { createIssue: ${ADD_COMMENT} }`, true],
    ];
    assert.deepStrictEqual(table.map(([doc]) => [doc, mods('graphql').createsIn(doc)]), table, 'each document beside whether it creates');
  });

  test('creations counts each creating name a mutation holds outside a string: one field 1, two fields 2, an alias spelled as one beside it 2; a query 0', () => {
    const create = `createIssue(input: {repositoryId: "${REPO_ID}", title: "createIssue"}) { issue { number } }`;
    const table = [
      [`mutation { ${create} }`, 1],
      [`mutation { a: ${create} b: transferIssue(input: {issueId: "${ISSUE_ID}", repositoryId: "${REPO_ID}"}) { issue { number } } }`, 2],
      [`mutation { createIssue: ${create} }`, 2],
      [`mutation { ${ADD_COMMENT} }`, 0],
      [`query { createIssue: viewer { login } }`, 0],
    ];
    assert.deepStrictEqual(table.map(([doc]) => [doc, mods('graphql').creations(doc)]), table, 'each document beside its count');
  });
});

describe('graphql: whether a document writes an issue\'s text', () => {
  test('case 59: a mutation that files an issue, updates one or turns a project item into one does; a pull request, a transfer, a close, a query and the word in a string or a comment do not', () => {
    const table = [
      [`mutation { createIssue(input: {repositoryId: "${REPO_ID}", title: "A thing"}) { issue { number } } }`, true],
      [`mutation($body: String!) { updateIssue(input: {id: "${ISSUE_ID}", body: $body}) { issue { number } } }`, true],
      [`mutation { convertProjectV2DraftIssueItemToIssue(input: {itemId: "PVTI_lADOAbc123", repositoryId: "${REPO_ID}"}) { item { id } } }`, true],
      [`mutation { convertProjectCardNoteToIssue(input: {projectCardId: "MDExOlByb2plY3RDYXJkMQ==", repositoryId: "${REPO_ID}"}) { projectCard { id } } }`, true],
      [`mutation { createPullRequest(input: {repositoryId: "${REPO_ID}", baseRefName: "main", headRefName: "fix", title: "A fix"}) { pullRequest { number } } }`, false],
      [`mutation { transferIssue(input: {issueId: "${ISSUE_ID}", repositoryId: "${REPO_ID}"}) { issue { number } } }`, false],
      [`mutation { closeIssue(input: {issueId: "${ISSUE_ID}"}) { clientMutationId } }`, false],
      [`mutation { addComment(input: {subjectId: "${ISSUE_ID}", body: "Run updateIssue next."}) { clientMutationId } }`, false],
      [`mutation {\n  # updateIssue comes later\n  ${ADD_COMMENT}\n}`, false],
      ['query { updateIssue: viewer { login } }', false],
    ];
    assert.deepStrictEqual(table.map(([doc]) => [doc, mods('graphql').writesIssueText(doc)]), table, 'each document beside whether it writes one');
  });
});
