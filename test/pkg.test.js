'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { checkPackage, admitsMajor, minVersion } = require('../src/pkg');

test('admitsMajor on common peer ranges', () => {
  const cases = [
    ['^4.0.0', false], ['^5.0.0', true], ['^4.0.0 || ^5.0.0', true], ['^2.0.0 || ^3.0.0 || ^4.0.0', false],
    ['>=2.0.0', true], ['>=1.20.0 <5', false], ['>=1.20.0 <6', true], ['*', true], ['', true],
    ['4.x', false], ['5.x', true], ['~4.9.0', false], ['1.x || 2.x || 3.x || 4.x', false],
    ['3.0.0 - 4.99.0', false], ['3.0.0 - 5', true], ['>=3 <=5.0.0', true], ['^5.0.0-0', true],
    ['workspace:*', null], ['github:rollup/rollup', null],
  ];
  for (const [range, want] of cases) assert.strictEqual(admitsMajor(range, 5), want, range);
});

test('minVersion of engines ranges', () => {
  assert.deepStrictEqual(minVersion('>=18'), [18, 0, 0]);
  assert.deepStrictEqual(minVersion('^20.19.0 || >=22.12.0'), [20, 19, 0]);
  assert.deepStrictEqual(minVersion('>=22.22.0'), [22, 22, 0]);
});

test('old package.json: peer range, .nvmrc and CI matrix (engines of a plugin is not reported)', () => {
  const f = checkPackage(path.join(__dirname, 'fixtures', 'old-plugin'));
  assert.deepStrictEqual(f.map((x) => x.rule), ['peer-range', 'build-node', 'build-node']);
  assert.strictEqual(f[0].line, 4);
  assert.match(f[0].fix, /\^5\.0\.0/);
  assert.strictEqual(f[1].file, '.nvmrc');
  assert.strictEqual(f[2].file, '.github/workflows/ci.yml');
  assert.strictEqual(f[2].line, 5);
  assert.match(f[2].message, /Node 18, 20, 22\.12;/);
});

test('workflow Node requirements report the same finding with LF and CRLF', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r5c-matrix-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const workflow = path.join(dir, '.github', 'workflows', 'ci.yml');
  fs.mkdirSync(path.dirname(workflow), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ devDependencies: { rollup: '^4.0.0' } }));
  const lines = ['jobs:', '  build:', '    strategy:', '      matrix:', '        node-version: [18, 24]', ''];
  fs.writeFileSync(workflow, lines.join('\n'));
  const lf = checkPackage(dir);
  fs.writeFileSync(workflow, lines.join('\r\n'));
  assert.equal(lf.length, 1);
  assert.equal(lf[0].line, 5);
  assert.deepEqual(checkPackage(dir), lf);
});

test('engines.node is reported when rollup is a runtime dependency', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r5c-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { rollup: '^4.0.0' }, engines: { node: '>=18' } }, null, 2));
  const f = checkPackage(dir);
  assert.deepStrictEqual(f.map((x) => x.rule), ['node-engine']);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { rollup: '^5.0.0' }, engines: { node: '>=22.22.0' } }));
  assert.deepStrictEqual(checkPackage(dir), []);
});

test('clean package.json has no findings', () => {
  assert.deepStrictEqual(checkPackage(path.join(__dirname, 'fixtures', 'clean-plugin')), []);
});

test('no package.json, or a file path, gives nothing', () => {
  assert.deepStrictEqual(checkPackage(path.join(__dirname, 'fixtures')), []);
  assert.deepStrictEqual(checkPackage(__filename), []);
});
