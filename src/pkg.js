'use strict';
// package.json checks: does the declared rollup range admit 5, and does engines.node admit
// a Node older than the 22.22.0 that Rollup 5 needs?
const fs = require('fs');
const path = require('path');
const { CHANGELOG_URL, PR_URL, S } = require('./rules');

const NODE_MIN = [22, 22, 0];

function parseVersion(v) {
  const m = /^\s*v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?/.exec(v);
  if (!m) return null;
  const n = (s) => (s === undefined || /[xX*]/.test(s) ? null : Number(s));
  return [n(m[1]), n(m[2]), n(m[3])];
}

function cmp(a, b) {
  for (let i = 0; i < 3; i++) {
    const x = a[i] || 0, y = b[i] || 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

// Lowest and highest (exclusive) version a single comparator set admits, approximately:
// enough for the ranges people write in package.json (^, ~, x, >=, <, hyphen, exact).
function bounds(set) {
  set = set.trim();
  if (set === '' || set === '*' || /^[xX]$/.test(set) || set === 'latest') return { lo: [0, 0, 0], hi: null };
  const hy = /^(\S+)\s+-\s+(\S+)$/.exec(set);
  if (hy) {
    const a = parseVersion(hy[1]), b = parseVersion(hy[2]);
    if (!a || !b) return null;
    const hi = b[1] === null ? [b[0] + 1, 0, 0] : b[2] === null ? [b[0], b[1] + 1, 0] : [b[0], b[1], b[2] + 1];
    return { lo: a.map((x) => x || 0), hi };
  }
  let lo = [0, 0, 0], hi = null;
  for (const part of set.split(/\s+/)) {
    const m = /^(\^|~|>=|<=|>|<|=)?\s*(.+)$/.exec(part);
    if (!m) return null;
    const v = parseVersion(m[2]);
    if (!v || v[0] === null) { if (/^[xX*]$/.test(m[2])) continue; return null; }
    const op = m[1] || '';
    const base = v.map((x) => x || 0);
    let l = null, h = null;
    if (op === '^') {
      l = base;
      h = v[0] > 0 || v[1] === null ? [v[0] + 1, 0, 0] : v[1] > 0 || v[2] === null ? [0, v[1] + 1, 0] : [0, 0, v[2] + 1];
    } else if (op === '~') {
      l = base; h = v[1] === null ? [v[0] + 1, 0, 0] : [v[0], v[1] + 1, 0];
    } else if (op === '>=' ) l = base;
    else if (op === '>') l = v[1] === null ? [v[0] + 1, 0, 0] : v[2] === null ? [v[0], v[1] + 1, 0] : [v[0], v[1], v[2] + 1];
    else if (op === '<') h = base;
    else if (op === '<=') h = v[1] === null ? [v[0] + 1, 0, 0] : v[2] === null ? [v[0], v[1] + 1, 0] : [v[0], v[1], v[2] + 1];
    else { l = base; h = v[1] === null ? [v[0] + 1, 0, 0] : v[2] === null ? [v[0], v[1] + 1, 0] : [v[0], v[1], v[2] + 1]; }
    if (l && cmp(l, lo) > 0) lo = l;
    if (h && (hi === null || cmp(h, hi) < 0)) hi = h;
  }
  return { lo, hi };
}

function rangeSets(range) {
  return String(range).split('||').map(bounds);
}

// true / false / null (unknown syntax, e.g. workspace:, git URLs)
function admitsMajor(range, major) {
  if (/^(workspace|file|link|git|github|https?):/.test(String(range).trim())) return null;
  const sets = rangeSets(range);
  if (sets.some((s) => s === null)) return null;
  const lo = [major, 0, 0], hi = [major + 1, 0, 0];
  return sets.some((s) => cmp(s.lo, hi) < 0 && (s.hi === null || cmp(s.hi, lo) > 0));
}

function minVersion(range) {
  const sets = rangeSets(range);
  if (!sets.length || sets.some((s) => s === null)) return null;
  return sets.map((s) => s.lo).sort(cmp)[0];
}

function findLine(text, re) {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) if (re.test(lines[i])) return i + 1;
  return 1;
}

function nodeFinding(file, line, rule, message, fix, source) {
  return { file, line, column: 1, rule, severity: 'warning', message, fix, url: `${CHANGELOG_URL}#${S.node}`, pr: `${PR_URL}6532`, source };
}

// Node versions that the build runs on: .nvmrc / .node-version and node-version in GitHub workflows.
function checkBuildNode(root) {
  const out = [];
  for (const name of ['.nvmrc', '.node-version']) {
    const f = path.join(root, name);
    if (!fs.existsSync(f)) continue;
    const v = parseVersion(fs.readFileSync(f, 'utf8').trim());
    if (v && v[0] !== null && cmp(v.map((x) => x || 0), NODE_MIN) < 0 && !(v[0] === 22 && v[1] === null)) {
      out.push(nodeFinding(name, 1, 'build-node', `${name} pins Node ${v.filter((x) => x !== null).join('.')}; Rollup 5 needs 22.22.0 or newer.`, '22.22 or newer (24 is the current LTS)', fs.readFileSync(f, 'utf8').trim()));
    }
  }
  const wf = path.join(root, '.github', 'workflows');
  let files = [];
  try { files = fs.readdirSync(wf).filter((n) => /\.ya?ml$/.test(n)); } catch { /* none */ }
  for (const n of files) {
    const text = fs.readFileSync(path.join(wf, n), 'utf8');
    const lines = text.split(/\r?\n/);
    lines.forEach((l, i) => {
      const m = /^\s*-?\s*node(?:-version|_version)?\s*:\s*(.+)$/.exec(l);
      if (!m) return;
      const old = [...m[1].matchAll(/(?<![\w.])(1[0-9]|2[01])(?:\.\d+)*(?![\w.])|(?<![\w.])22\.(?:[0-9]|1[0-9]|2[01])(?:\.\d+)?(?![\w.])/g)].map((x) => x[0]);
      if (old.length) {
        out.push(nodeFinding(`.github/workflows/${n}`, i + 1, 'build-node',
          `CI builds on Node ${old.join(', ')}; Rollup 5 needs 22.22.0 or newer, so these jobs fail once rollup is ^5.`,
          'drop the old versions from the matrix, or keep a Rollup 4 job for them', l.trim()));
      }
    });
  }
  return out;
}

// @rollup/plugin-babel serves its helpers from a virtual module, through a hook filter on that id.
// Since rollup/rollup#6736 filters do not match ids with \0, so the helpers import is left in the bundle.
// Seen with every 7.x release up to 7.2.1 on Rollup 5.0.1, 5.0.4 and 5.1.0; 6.1.0 has no filter and works.
const BABEL_BAD = [[7, 0, 0], [7, 2, 1]];

function checkBabel(root, pkg, text) {
  const name = '@rollup/plugin-babel';
  const range = { ...pkg.peerDependencies, ...pkg.devDependencies, ...pkg.dependencies }[name];
  if (!range) return [];
  let installed = null;
  try { installed = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', name, 'package.json'), 'utf8')).version; } catch { /* not installed */ }
  const v = installed ? parseVersion(installed) : minVersion(range);
  if (!v || cmp(v, BABEL_BAD[0]) < 0 || cmp(v, BABEL_BAD[1]) > 0) return [];
  // "bundled" is the default. Only another explicit value in the config rules it out.
  const configs = fs.readdirSync(root).filter((n) => /^rollup\.config\./.test(n)).map((n) => fs.readFileSync(path.join(root, n), 'utf8')).join('\n');
  if (/babelHelpers['"]?\s*:\s*['"](?:runtime|inline|external)['"]/.test(configs) && !/babelHelpers['"]?\s*:\s*['"]bundled['"]/.test(configs)) return [];
  return [{
    file: 'package.json', line: findLine(text, /"@rollup\/plugin-babel"\s*:/), column: 1,
    rule: 'babel-bundled-helpers', severity: 'warning',
    message: `${name} ${v.join('.')} with babelHelpers: 'bundled' (the default) builds without an error on Rollup 5, but if Babel needs a helper the bundle imports a module that does not exist and crashes when it runs.`,
    fix: "a release newer than 7.2.1 if it fixes this, babelHelpers: 'runtime', or version 6.1.0; then run the bundle",
    url: `${CHANGELOG_URL}#${S.identity}`, pr: `${PR_URL}6736`,
    source: `"${name}": "${range}"`,
  }];
}

function checkPackage(root) {
  const file = fs.statSync(root).isDirectory() ? path.join(root, 'package.json') : null;
  if (!file || !fs.existsSync(file)) return [];
  const text = fs.readFileSync(file, 'utf8');
  let pkg;
  try { pkg = JSON.parse(text); } catch { return []; }
  const findings = [];
  const peer = pkg.peerDependencies && pkg.peerDependencies.rollup;
  const usesRollup = Boolean(peer || (pkg.dependencies && pkg.dependencies.rollup) || (pkg.devDependencies && pkg.devDependencies.rollup));
  if (peer !== undefined && admitsMajor(peer, 5) === false) {
    findings.push({
      file: 'package.json', line: findLine(text, /"rollup"\s*:/), column: 1,
      rule: 'peer-range', severity: 'warning',
      message: `peerDependencies.rollup is "${peer}", which does not include Rollup 5: npm 7+ refuses the install (ERESOLVE) unless users pass --legacy-peer-deps.`,
      fix: `"${peer} || ^5.0.0" once the plugin is tested on Rollup 5`,
      url: 'https://docs.npmjs.com/cli/configuring-npm/package-json#peerdependencies', pr: null,
      source: `"rollup": "${peer}"`,
    });
  }
  // engines.node only matters when users run the Rollup that this package ships (rollup in dependencies).
  const engine = pkg.engines && pkg.engines.node;
  if (pkg.dependencies && pkg.dependencies.rollup && engine) {
    const min = minVersion(engine);
    if (min && cmp(min, NODE_MIN) < 0) {
      findings.push(nodeFinding('package.json', findLine(text, /"node"\s*:/), 'node-engine',
        `engines.node is "${engine}" and this package ships rollup as a dependency, but Rollup 5 needs Node 22.22.0 or newer.`,
        '">=22.22.0" when you move the dependency to Rollup 5', `"node": "${engine}"`));
    }
  }
  findings.push(...checkBabel(root, pkg, text));
  if (usesRollup) findings.push(...checkBuildNode(root));
  return findings;
}

module.exports = { checkPackage, admitsMajor, minVersion, bounds };
