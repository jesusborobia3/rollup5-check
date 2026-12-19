'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { compare } = require('../probe/verdict');
const { merge, cleanProbe } = require('../index/merge');
const { html } = require('../index/site');
const { checkPackage } = require('../src/pkg');

const built = (text, more) => ({ ok: true, rollup: '5.0.4', files: [{ name: 'main.js', text }], warnings: [], run: { code: 0, log: '' }, ...more });

test('verdicts', () => {
  assert.equal(compare(built('a'), built('a')).result, 'same');
  const d = compare(built('a\nb'), built('a\nc', { warnings: ['NEW'] }));
  assert.equal(d.result, 'differs');
  assert.match(d.why, /main\.js:2: b → c/);
  assert.deepEqual(d.newWarnings, ['NEW']);
  assert.equal(compare(built('a'), { ok: false, stage: 'build', error: 'x' }).result, 'fails');
  assert.equal(compare(built('a'), { ok: false, stage: 'install', error: 'x' }).result, 'untested');
  const run = compare(built('a'), built('b', { run: { code: 1, log: 'at x\nError [E]: Cannot find y\n' } }));
  assert.equal(run.result, 'fails');
  assert.match(run.why, /does not run: Error \[E\]: Cannot find y/);
  assert.equal(compare({ ok: false, stage: 'load', error: 'x' }, built('a')).result, 'untested');
  assert.equal(compare(built('a', { run: { code: 1, log: 'x' } }), built('a')).result, 'untested');
});

test('content hashes in file names are not a difference', () => {
  const f = (h) => ({ ...built(''), files: [{ name: `a-${h}.js`, text: '1' }, { name: 'main.js', text: `import './a-${h}.js'` }] });
  assert.equal(compare(f('Ab3dEf_h'), f('Zz9-xYw1')).result, 'same');
});

const plugin = (name, over) => ({ name, version: '1.0.0', counts: { error: 0, warning: 0, silent: 0 }, rules: {}, findings: [], peerAdmits5: true, ...over });

test('merge: a failed build means "breaks", an old result survives only for the same version', () => {
  const idx = { plugins: [plugin('a'), plugin('b'), plugin('c', { version: '2.0.0' }), plugin('d')] };
  const old = { plugins: [plugin('b', { probe: { result: 'fails' } }), plugin('c', { probe: { result: 'fails' } })] };
  const r = merge(idx, { plugins: [{ name: 'a', version: '1.0.0', result: 'fails', why: 'x\0y' }, { name: 'zz', version: '1', result: 'fails' }] }, old);
  assert.deepEqual(r.plugins.map((p) => p.status), ['breaks', 'breaks', 'ready', 'ready']);
  assert.equal(r.plugins[0].probe.why, 'x\\0y');
  assert.deepEqual(r.byStatus, { breaks: 2, ready: 2 });
  assert.equal(merge({ plugins: [plugin('a')] }, null, null).plugins[0].status, 'ready');
});

test('the probe file is not trusted', () => {
  assert.equal(cleanProbe({ result: 'hacked' }), null);
  assert.deepEqual(cleanProbe({ result: 'same', rollup5: '<b>', extra: 1 }), { result: 'same' });
  const page = html({ plugins: [plugin('a', { status: 'breaks', probe: cleanProbe({ result: 'fails', why: '<script>alert(1)</script>' }) })], byStatus: { breaks: 1 } }, []);
  assert.doesNotMatch(page, /<script>alert/);
  assert.match(page, /&lt;script&gt;alert/);
});

function project(pkg, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r5b-'));
  for (const [n, t] of Object.entries({ 'package.json': JSON.stringify(pkg), ...files })) {
    fs.mkdirSync(path.dirname(path.join(dir, n)), { recursive: true });
    fs.writeFileSync(path.join(dir, n), t);
  }
  const rules = checkPackage(dir).map((f) => f.rule);
  fs.rmSync(dir, { recursive: true, force: true });
  return rules;
}

test('@rollup/plugin-babel with bundled helpers', () => {
  const dep = (v) => ({ devDependencies: { '@rollup/plugin-babel': v } });
  const hit = ['babel-bundled-helpers'];
  assert.deepEqual(project(dep('^7.0.0')), hit);
  assert.deepEqual(project(dep('^6.1.0')), []);
  assert.deepEqual(project(dep('^7.9.0')), []);
  // The installed version wins over the range.
  assert.deepEqual(project(dep('^6.0.0 || ^7.0.0'), { 'node_modules/@rollup/plugin-babel/package.json': '{"version":"7.2.1"}' }), hit);
  assert.deepEqual(project(dep('^7.0.0'), { 'node_modules/@rollup/plugin-babel/package.json': '{"version":"7.9.0"}' }), []);
  assert.deepEqual(project(dep('^7.0.0'), { 'rollup.config.mjs': "babel({ babelHelpers: 'bundled' })" }), hit);
  assert.deepEqual(project(dep('^7.0.0'), { 'rollup.config.mjs': "babel({ babelHelpers: 'runtime' })" }), []);
});
