'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { scanText, scanPath, scopesFor } = require('../src/scan');
const { rules } = require('../src/rules');
const { main } = require('../bin/rollup5-check');
const { format } = require('../src/report');

const FIX = path.join(__dirname, 'fixtures');
const ids = (fs) => fs.map((f) => f.rule);
const PLUGIN = "export default () => ({ name: 'p', resolveId() {} });\n";

test('SARIF maps severities, rule links and source locations', () => {
  const pr = 'https://github.com/rollup/rollup/pull/6266';
  const findings = ['error', 'warning', 'silent'].map((severity, i) => ({
    severity, rule: `rule-${i}`, pr, file: 'src/with space#1.js',
    line: i + 1, column: 2, message: 'Example finding',
  }));
  const report = JSON.parse(format(findings, { format: 'sarif' }));
  const [run] = report.runs;
  assert.equal(report.version, '2.1.0');
  assert.deepEqual(run.results.map((result) => result.level), ['error', 'warning', 'note']);
  assert.ok(run.tool.driver.rules.every((rule) => rule.helpUri === pr));
  assert.deepEqual(run.results[2].locations[0].physicalLocation, {
    artifactLocation: { uri: 'src/with%20space%231.js', uriBaseId: '%SRCROOT%' },
    region: { startLine: 3, startColumn: 2 },
  });
});

test('CLI emits SARIF and respects the disabled failure threshold', () => {
  let stdout = '';
  const code = main([path.join(FIX, 'old-plugin'), '--format', 'sarif', '--fail-on', 'none'], {
    write: (chunk) => { stdout += chunk; },
  });
  assert.equal(code, 0);
  const [run] = JSON.parse(stdout).runs;
  assert.ok(run.results.some((result) => result.level === 'error'));
});

test('every rule has the fields the report needs', () => {
  const seen = new Set();
  for (const r of rules) {
    assert.ok(!seen.has(r.id), `duplicate ${r.id}`);
    seen.add(r.id);
    assert.ok(['error', 'warning', 'silent'].includes(r.severity), r.id);
    assert.ok(['plugin', 'config', 'any'].includes(r.scope), r.id);
    assert.ok(r.re.global, `${r.id} regex must be /g`);
    assert.ok(Number.isInteger(r.pr), r.id);
    assert.ok(r.section, r.id);
  }
});

test('old plugin: the expected rules fire', () => {
  const { findings } = scanPath(path.join(FIX, 'old-plugin'), { includeTests: true });
  const got = new Set(ids(findings));
  for (const id of ['plugin-node-fs', 'importer-attributes-deprecated', 'id-suffix-match', 'return-attributes-deprecated',
    'hook-ssr-option', 'ast-copy', 'module-info-ast', 'attach-scopes', 'rollup-annotations', 'combined-sourcemap',
    'return-ast', 'import-meta-attributes-renamed', 'asset-name-deprecated']) {
    assert.ok(got.has(id), `missing ${id}`);
  }
});

test('old config: the expected rules fire', () => {
  const { findings } = scanPath(path.join(FIX, 'old-plugin', 'rollup.config.mjs'));
  const got = new Set(ids(findings));
  for (const id of ['assert-keyword-output', 'cache-json', 'max-parallel-file-ops', 'watch-use-fsevents', 'watch-chokidar-glob',
    'sourcemap-scopes', 'external-import-assertions', 'asset-file-names-function', 'manual-chunks-function']) {
    assert.ok(got.has(id), `missing ${id}`);
  }
});

test('clean plugin gives no findings', () => {
  const { findings, scanned } = scanPath(path.join(FIX, 'clean-plugin'), { includeTests: true });
  assert.strictEqual(scanned, 1);
  assert.deepStrictEqual(findings, []);
});

test('files that are not Rollup-related are skipped', () => {
  assert.deepStrictEqual(scanText("if (id.endsWith('.txt')) x();\n", 'src/a.js'), []);
  assert.strictEqual(scopesFor('src/a.js', 'const a = 1;').size, 0);
  assert.ok(scopesFor('rollup.config.mjs', 'export default {}').has('config'));
  assert.ok(scopesFor('src/p.js', PLUGIN).has('plugin'));
  assert.ok(!scopesFor('src/p.css', PLUGIN).size);
});

test('config-only rules do not fire in plugin files', () => {
  const f = scanText(PLUGIN + 'const o = { manualChunks: {}, sourcemap: true };\n', 'src/p.js');
  assert.ok(!ids(f).includes('manual-chunks-object'));
  assert.ok(!ids(f).includes('sourcemap-scopes'));
});

test('sourcemap-scopes is not reported when sourcemapScopes is set', () => {
  const t = 'export default { output: { sourcemap: true, sourcemapScopes: false } };\n';
  assert.ok(!ids(scanText(t, 'rollup.config.js')).includes('sourcemap-scopes'));
  assert.ok(ids(scanText('export default { output: { sourcemap: "inline" } };\n', 'rollup.config.js')).includes('sourcemap-scopes'));
});

test('manualChunks object and function forms', () => {
  assert.ok(ids(scanText('export default { output: { manualChunks: { vendor: ["react"] } } };', 'rollup.config.js')).includes('manual-chunks-object'));
  assert.ok(ids(scanText('export default { output: { manualChunks: (id) => "v" } };', 'rollup.config.js')).includes('manual-chunks-function'));
  assert.ok(ids(scanText('export default { output: { manualChunks: id => "v" } };', 'rollup.config.js')).includes('manual-chunks-function'));
});

test('removed types: AstNode is reported, ast.AstNode is not', () => {
  const bad = "import type { AstNode, Plugin } from 'rollup';\n";
  const good = "import { ast } from 'rollup';\nlet n: ast.AstNode;\n";
  assert.ok(ids(scanText(bad, 'src/p.ts')).includes('removed-types'));
  assert.ok(!ids(scanText(good, 'src/p.ts')).includes('removed-types'));
  const f = scanText("import type { ModuleJSON } from 'rollup';\n", 'src/c.ts').find((x) => x.rule === 'removed-types');
  assert.strictEqual(f.fix, 'CachedModule');
});

test('rollup annotations fix names', () => {
  const f = scanText(PLUGIN + 'node._rollupRemoved; node._rollupAnnotations;\n', 'src/p.js').filter((x) => x.rule === 'rollup-annotations');
  assert.deepStrictEqual(f.map((x) => x.fix), ['invalidAnnotations', 'annotations']);
});

test('custom fs with rmdir is an error only next to an fs option', () => {
  const t = 'import { rollup } from "rollup";\nrollup({ fs: { rmdir: async () => {}, readFile } });\n';
  assert.ok(ids(scanText(t, 'build.js')).includes('custom-fs-rmdir'));
  assert.ok(!ids(scanText(PLUGIN + 'fs.rmdir(dir, cb);\n', 'src/p.js')).includes('custom-fs-rmdir'));
});

test('cooked null and parseAstAsync signal', () => {
  const t = PLUGIN + 'if (q.value.cooked === null) x();\nawait parseAstAsync(code, { signal });\n';
  const got = ids(scanText(t, 'src/p.js'));
  assert.ok(got.includes('cooked-null'));
  assert.ok(got.includes('parse-ast-signal'));
});

test('regex test on id is reported, hook filter is not', () => {
  assert.ok(ids(scanText(PLUGIN + 'if (/\\.json$/.test(id)) x();\n', 'src/p.js')).includes('id-suffix-match'));
  assert.ok(!ids(scanText(PLUGIN + 'const f = { filter: { id: /\\.json$/ } };\n', 'src/p.js')).includes('id-suffix-match'));
});

test('chokidar glob only in chokidar context, regex ignored is fine', () => {
  assert.ok(!ids(scanText('export default { watch: { chokidar: { ignored: [/node_modules/] } } };', 'rollup.config.js')).includes('watch-chokidar-glob'));
  assert.ok(!ids(scanText('export default { watch: { exclude: ["**/*.log"] } };', 'rollup.config.js')).includes('watch-chokidar-glob'));
});

test('node fs is reported once per file', () => {
  const t = PLUGIN + "import fs from 'fs';\nconst p = require('node:fs/promises');\n";
  assert.strictEqual(ids(scanText(t, 'src/p.js')).filter((x) => x === 'plugin-node-fs').length, 1);
});

test('dist is skipped unless --include-dist', () => {
  const fs = require('fs');
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r5d-'));
  fs.mkdirSync(path.join(dir, 'dist'));
  fs.writeFileSync(path.join(dir, 'dist', 'index.js'), PLUGIN + 'n._rollupAnnotations;\n');
  assert.strictEqual(scanPath(dir).scanned, 0);
  assert.deepStrictEqual(ids(scanPath(dir, { includeDist: true }).findings), ['rollup-annotations']);
});

test('ignore comments', () => {
  const t = PLUGIN + "if (id.endsWith('.x')) a(); // rollup5-check-ignore id-suffix-match\n// rollup5-check-ignore\nnode._rollupAnnotations;\nif (id.endsWith('.y')) b(); // rollup5-check-ignore other-rule\n";
  const f = scanText(t, 'src/p.js');
  assert.deepStrictEqual(ids(f), ['id-suffix-match']);
  assert.strictEqual(f[0].line, 5);
});

test('findings carry line, column, PR link and source', () => {
  const f = scanText(PLUGIN + '  x._rollupAnnotations;\n', 'src/p.js')[0];
  assert.strictEqual(f.line, 2);
  assert.strictEqual(f.column, 5);
  assert.match(f.pr, /^https:\/\/github\.com\/rollup\/rollup\/pull\/5730$/);
  assert.match(f.url, /CHANGELOG\.md#ast-types$/);
  assert.strictEqual(f.source, 'x._rollupAnnotations;');
});

function run(args) {
  let out = '', err = '';
  const code = main(args, { write: (s) => { out += s; } }, { write: (s) => { err += s; } });
  return { code, out, err };
}

test('CLI: exit codes and formats', () => {
  const old = path.join(FIX, 'old-plugin');
  assert.strictEqual(run([old, '--include-tests']).code, 1);
  assert.strictEqual(run([old, '--fail-on', 'none']).code, 0);
  assert.strictEqual(run([path.join(FIX, 'clean-plugin'), '--fail-on', 'silent']).code, 0);
  const j = JSON.parse(run([old, '--format', 'json', '--fail-on', 'none']).out);
  assert.ok(j.summary.error > 0 && j.summary.silent > 0);
  assert.strictEqual(j.rollup, '5.0.1');
  const g = run([old, '--format', 'github', '--fail-on', 'none']).out;
  assert.match(g, /^::error file=index\.js,line=\d+,col=\d+,title=Rollup 5%3A /m);
  assert.match(g, /^::notice file=/m);
  const ns = JSON.parse(run([old, '--format', 'json', '--no-silent', '--fail-on', 'none']).out);
  assert.strictEqual(ns.summary.silent, 0);
  assert.strictEqual(run(['--bogus']).code, 2);
  assert.strictEqual(run(['/does/not/exist']).code, 2);
  assert.match(run(['--help']).out, /Usage: rollup5-check/);
});

test('return { attributes } / { ast } only count inside load and transform', () => {
  const src = [
    "import { x } from 'rollup';",
    'export default () => ({',
    '  async resolveId(source, importer) {',
    '    const r = await this.resolve(source, importer);',
    '    const info = await this.load(r);',
    '    return { id: r.id, attributes: r.attributes };',
    '  },',
    '  load(id) {',
    "    return { code: '', attributes: {} };",
    '  },',
    '  transform: {',
    '    handler(code) {',
    '      return { code, ast: this.parse(code) };',
    '    },',
    '  },',
    '});',
  ].join('\n');
  const got = scanText(src, 'plugin.js').filter((f) => f.rule === 'return-attributes-deprecated' || f.rule === 'return-ast');
  assert.deepStrictEqual(got.map((f) => [f.rule, f.line]), [['return-attributes-deprecated', 9], ['return-ast', 13]]);
});

test('return { attributes } in a helper function outside the hooks is not reported', () => {
  const src = [
    "import { x } from 'rollup';",
    'function resolveExtensions(importee, attributes) {',
    '  return { id: importee, attributes };',
    '}',
    'export default () => ({ name: "p", resolveId(s) { return resolveExtensions(s, {}); } });',
  ].join('\n');
  assert.strictEqual(scanText(src, 'plugin.js').filter((f) => f.rule === 'return-attributes-deprecated').length, 0);
});

test('load and transform check named return helpers one level deep', () => {
  const source = [
    "import { x } from 'rollup';",
    'function finish(code, ast) { return { code, ast }; }',
    'function deeper(attributes) { return { id: "x", attributes }; }',
    'function wrapper() { return deeper({}); }',
    'function unused(attributes) { return { id: "y", attributes }; }',
    'export default () => ({',
    '  load: (id) => { return decorate(id, {}); },',
    '  transform(code) { log("unused()"); wrapper(); return finish(code, {}); },',
    '});',
    'function decorate(id, attributes) { return { id, attributes }; }',
  ].join('\n');
  const findings = scanText(source, 'plugin.js').filter((item) => item.rule.startsWith('return-'));
  assert.deepEqual(findings.map(({ rule, line }) => [rule, line]), [
    ['return-ast', 2],
    ['return-attributes-deprecated', 10],
  ]);
});

test('cache-json ignores a plugin\'s own cache object (paraglide-js false positive)', () => {
  const own = "export function plugin() { return { name: 'x', async buildEnd() { const cache = { a: 1 }; await fsp.writeFile(p, JSON.stringify(cache)); } }; }";
  assert.deepEqual(scanText(own, 'index.js').filter((f) => f.rule === 'cache-json'), []);
  const rollupCache = "import { rollup } from 'rollup';\nconst bundle = await rollup({ input: 'a.js' });\nconst cache = bundle.cache;\nfs.writeFileSync('c.json', JSON.stringify(cache));";
  assert.equal(scanText(rollupCache, 'build.js').filter((f) => f.rule === 'cache-json').length, 1);
});

test('filter-virtual-id: id filters that name a \0 module never match in Rollup 5', () => {
  const hit = (src) => scanText(src, 'plugin.js').filter((f) => f.rule === 'filter-virtual-id').length;
  const wrap = (filter) => `export default () => ({ name: 'x', load: { filter: ${filter}, handler(id) { if (id === '\\0x') return ''; } } }); // rollup`;
  assert.strictEqual(hit(wrap('{ id: /^\\0virtual:/ }')), 1);
  assert.strictEqual(hit(wrap("{ id: { include: ['\\0polyfill'] } }")), 1);
  assert.strictEqual(hit(wrap("{ id: exactRegex('\\x00polyfill') }")), 1);
  // A \0 only in the handler, or only excluded, is fine.
  assert.strictEqual(hit(wrap('{ id: /\\.css$/ }')), 0);
  assert.strictEqual(hit(wrap('{ id: { include: /\\.js$/, exclude: /\\0/ } }')), 0);
});

test("phase-in-node: 'phase' in node is always true in Rollup 5", () => {
  const hit = (src) => scanText(`import { walk } from 'estree-walker';\nexport default () => ({ name: 'x', transform(code) { const node = this.parse(code); ${src} } });`, 'plugin.js').filter((f) => f.rule === 'phase-in-node').length;
  assert.strictEqual(hit("if ('phase' in node) return null;"), 1);
  assert.strictEqual(hit("if (Object.hasOwn(node, 'phase')) return null;"), 1);
  assert.strictEqual(hit("if (Object.prototype.hasOwnProperty.call(node, 'phase')) return null;"), 1);
  assert.strictEqual(hit("if (node.phase === 'defer') return null;"), 0);
});
