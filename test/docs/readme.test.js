// README and docs/setup.md links: every relative link and image path in the
// two files resolves to a real file or folder.
const path = require('path');
const fs = require('fs');
const assert = require('node:assert/strict');
const { describe, test } = require('../lib/harness');

const REPO = path.join(__dirname, '..', '..');
const README = path.join(REPO, 'README.md');
const SETUP = path.join(REPO, 'docs', 'setup.md');

const EXTERNAL = /^(https?:|mailto:|#)/i;

// Code is shown, never followed, so a fenced block or an inline span drops out
// before the links are read.
const withoutCode = (text) => text.replace(/^(```|~~~)[\s\S]*?^\1/gm, '').replace(/`[^`\n]*`/g, '');

// Every markdown link or image target, every <img src> and every srcset path, as written.
const targetsIn = (text) => {
  const prose = withoutCode(text);
  const out = [];
  for (const m of prose.matchAll(/\]\(\s*(<[^>]*>|[^)\s]+)[^)]*\)/g)) out.push(m[1].replace(/^<|>$/g, ''));
  for (const m of prose.matchAll(/<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)) out.push(m[1]);
  for (const m of prose.matchAll(/\bsrcset\s*=\s*["']([^"']+)["']/gi)) for (const one of m[1].split(',')) out.push(one.trim().split(/\s+/)[0]);
  return out;
};

// A relative target's absolute path: from the repo root when it starts at the
// root, else from the file's own folder, with any #fragment stripped.
const resolvedLinks = (file) =>
  targetsIn(fs.readFileSync(file, 'utf8'))
    .filter((t) => !EXTERNAL.test(t))
    .map((t) => {
      const bare = decodeURIComponent(t.replace(/#.*$/, ''));
      const abs = bare.startsWith('/') ? path.join(REPO, bare) : path.resolve(path.dirname(file), bare);
      return { target: t, abs };
    });

const missing = (file) =>
  resolvedLinks(file).filter(({ abs }) => !fs.existsSync(abs)).map(({ target }) => target);

describe('README: links and images', () => {
  test('every relative link and image path in README.md resolves to a file or folder', () => {
    assert.deepStrictEqual(missing(README), [], 'README.md links that resolve to nothing');
  });
});

describe('docs/setup.md: links', () => {
  test('every relative link in docs/setup.md resolves to a file or folder', () => {
    assert.ok(fs.existsSync(SETUP), 'docs/setup.md does not exist');
    assert.deepStrictEqual(missing(SETUP), [], 'docs/setup.md links that resolve to nothing');
  });
});
