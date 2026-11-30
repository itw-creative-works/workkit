// Tests for the door's shipped types, packages/core/test/index.d.ts: it declares
// every value name `workkit-core/test` exports and no other, a TypeScript suite
// type-checks against it through the package's own exports, and npm packs it.

const fs = require('fs');
const path = require('path');
const {
  describe, test, expect, run, mkTmp,
} = require('./lib/harness');
const { which } = require('./lib/platform');
const { CORE, skipWithoutNpm, npmIn } = require('./lib/core-repo');

const { maskSpans } = require(path.join(CORE, 'test', 'lib', 'lexer.js'));

const TYPES = path.join(CORE, 'test', 'index.d.ts');

// The value names a declaration file exports, read from its top-level `export`
// statements with comments and literals masked. A type or an interface is no value;
// an export this cannot read (`export *`, `export =`) throws, naming it.
const declaredNames = (text) => {
  const { code } = maskSpans(text, { comment: ' ', literal: '#' });
  const names = new Set();
  for (const found of code.matchAll(/\bexport\s+/g)) {
    const before = code.slice(0, found.index);
    if (before.split('{').length !== before.split('}').length) continue;
    const rest = code.slice(found.index + found[0].length);
    const value = rest.match(/^(?:declare\s+)?(?:abstract\s+)?(?:const|let|var|function|class|enum|namespace)\s+([\w$]+)/);
    const list = rest.match(/^\{([^}]*)\}/);
    if (value) names.add(value[1]);
    else if (list) {
      for (const entry of list[1].split(',').map((e) => e.trim()).filter((e) => e && !/^type\s/.test(e))) names.add(entry.split(/\s+as\s+/).pop());
    } else if (!/^(?:declare\s+)?(?:type|interface)\b/.test(rest)) {
      throw new Error(`index.d.ts: an export this suite cannot read: ${rest.split('\n')[0]}`);
    }
  }
  return [...names].sort();
};

describe('the door\'s types', () => {
  test('the names index.d.ts declares are the door\'s export list', () => {
    const exported = Object.keys(require(path.join(CORE, 'test', 'index.js'))).sort();
    const declared = declaredNames(fs.readFileSync(TYPES, 'utf8'));
    const gap = {
      undeclared: exported.filter((name) => !declared.includes(name)),
      unexported: declared.filter((name) => !exported.includes(name)),
    };
    expect(declared, `the two lists differ: ${JSON.stringify(gap)}`).toEqual(exported);
  });

  test('the matchers index.d.ts declares are the built-in matchers expect.js answers', () => {
    const { expect: realExpect } = require(path.join(CORE, 'test', 'lib', 'expect.js'));
    const { code } = maskSpans(fs.readFileSync(TYPES, 'utf8'), { comment: ' ', literal: '#' });
    const body = code.match(/\binterface\s+Matchers<R>\s*\{([^}]*)\}/)[1];
    const declared = [...body.matchAll(/^\s*([\w$]+)\(/gm)].map((m) => m[1]).sort();
    // `.not` holds the matchers alone, the forms being its siblings; this process adds none.
    expect(declared, 'the declared matchers').toEqual(Object.keys(realExpect(0).not).sort());
  });

  // Proves the kit helpers' declarations and the toolCase(1) error; not index.d.ts's own errors or Node's types (lib checks off, no @types/node).
  test(
    'a TypeScript suite using test, start, toolCase, noDisplay, modCase and a matcher it adds type-checks clean; toolCase(1) is an error',
    { skip: !which('tsc') && 'no tsc on PATH, so the shipped types cannot be type-checked' },
    () => {
      const repo = mkTmp('door-types-');
      fs.mkdirSync(path.join(repo, 'node_modules'));
      fs.symlinkSync(path.resolve(CORE), path.join(repo, 'node_modules', 'workkit-core'), 'junction');
      fs.writeFileSync(path.join(repo, 'package.json'), `${JSON.stringify({ name: 'fixture', private: true, type: 'module' })}\n`);
      fs.writeFileSync(path.join(repo, 'tsconfig.json'), `${JSON.stringify({
        compilerOptions: {
          module: 'nodenext', moduleResolution: 'nodenext', strict: true, noEmit: true, skipLibCheck: true, types: [], pretty: false,
        },
        files: ['good.ts', 'bad.ts'],
      })}\n`);
      fs.writeFileSync(path.join(repo, 'good.ts'), [
        "import { test, start, toolCase, modCase, noDisplay, expect } from 'workkit-core/test';",
        "declare module 'workkit-core/test' { interface Matchers<R> { toBeFoo(): R; } }",
        "expect.extend({ toBeFoo(actual) { return { pass: actual === 'foo', message: () => 'expected foo' }; } });",
        "expect('foo').toBeFoo();",
        "void expect(Promise.resolve('bar')).resolves.not.toBeFoo();",
        "test('a case', () => {});",
        "const tool = start('node', ['-e', '']);",
        'void tool.done;',
        "toolCase('t', 'node', ['tool.js'], { cwd: '.', env: { A: 'b' }, skip: false });",
        "toolCase('u', 'node', [], { skip: noDisplay({ platform: 'linux', env: { DISPLAY: undefined } }) });",
        "modCase('.');",
        '',
      ].join('\n'));
      fs.writeFileSync(path.join(repo, 'bad.ts'), "import { toolCase } from 'workkit-core/test';\ntoolCase(1);\n");
      const res = run('tsc', ['-p', 'tsconfig.json'], { cwd: repo });
      const errors = res.output.split(/\r?\n/).filter((line) => line.includes('error TS'));
      expect(res.status, `tsc fails on bad.ts, got: ${res.output}`).not.toBe(0);
      expect(errors.length, `an error, got: ${res.output}`).toBeGreaterThan(0);
      expect(errors.filter((line) => !line.startsWith('bad.ts(2,')), `every error is the toolCase(1) line, got: ${res.output}`).toEqual([]);
    },
  );

  test('npm pack --dry-run --json in packages/core lists test/index.d.ts', { skip: skipWithoutNpm() }, () => {
    // --ignore-scripts, so the prepack's copies are never written into the kit's checkout;
    // --no-update-notifier, since npm's notice lands on the stream after the JSON.
    const packed = npmIn(CORE, ['pack', '--dry-run', '--json', '--ignore-scripts', '--offline', '--no-update-notifier']);
    expect(packed.code, `npm pack, got: ${packed.output}`).toBe(0);
    const [{ files }] = JSON.parse(packed.output);
    expect(files.map((file) => file.path), 'the packed files').toContain('test/index.d.ts');
  });
});
