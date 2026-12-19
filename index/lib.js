'use strict';
// Pure helpers for the plugin index (no network, easy to test).
const { admitsMajor } = require('../src/pkg');

const UA = 'rollup5-check-index (+https://github.com/jesusborobia3/rollup5-check)';

// A package is a Rollup plugin candidate if it is in the @rollup scope or uses the keyword.
function isCandidate(pkg) {
  if (!pkg || !pkg.name) return false;
  if (pkg.name === 'rollup' || pkg.name.startsWith('@rollup/rollup-') || pkg.name.startsWith('@rollup/wasm-')) return false; // native binaries of rollup itself
  if (pkg.name.startsWith('@rollup/')) return true;
  const kw = (pkg.keywords || []).map((k) => String(k).toLowerCase());
  return kw.includes('rollup-plugin') || kw.includes('rollupplugin');
}

function topByDownloads(pkgs, downloads, n) {
  return pkgs
    .map((p) => ({ ...p, downloads: downloads[p.name] || 0 }))
    .sort((a, b) => b.downloads - a.downloads || a.name.localeCompare(b.name))
    .slice(0, n);
}

// Status of one plugin for Rollup 5, from the peer range and the scan counts.
//   ready      - peer range admits 5 and no error/warning findings
//   peer-only  - code looks fine but the peer range blocks the install
//   check      - warnings (deprecations, likely affected code)
//   breaks     - at least one error finding, or the test build fails on Rollup 5 and not on 4
//   no-peer    - no peerDependencies.rollup and nothing found
function status(entry) {
  const c = entry.counts || {};
  if (c.error > 0 || (entry.probe && entry.probe.result === 'fails')) return 'breaks';
  if (c.warning > 0) return 'check';
  if (entry.peerAdmits5 === true) return 'ready';
  if (entry.peerBlocks) return 'peer-only';
  return 'no-peer';
}

function summarise(name, version, meta, findings, scanned) {
  const peer = (meta.peerDependencies && meta.peerDependencies.rollup) || null;
  const admits = peer === null ? null : admitsMajor(peer, 5);
  const counts = { error: 0, warning: 0, silent: 0 };
  const rules = {};
  for (const f of findings) {
    counts[f.severity] = (counts[f.severity] || 0) + 1;
    rules[f.rule] = (rules[f.rule] || 0) + 1;
  }
  const entry = {
    name, version,
    repository: repoUrl(meta.repository),
    peerRollup: peer,
    peerAdmits5: admits,
    peerBlocks: admits === false,
    enginesNode: (meta.engines && meta.engines.node) || null,
    scannedFiles: scanned,
    counts,
    rules,
    findings: findings.filter((f) => f.severity !== 'silent').slice(0, 25)
      .map((f) => ({ file: f.file, line: f.line, rule: f.rule, severity: f.severity })),
  };
  entry.status = status(entry);
  return entry;
}

function repoUrl(repo) {
  if (!repo) return null;
  let u = typeof repo === 'string' ? repo : repo.url;
  if (!u) return null;
  u = u.replace(/^git\+/, '').replace(/\.git$/, '').replace(/^git:\/\//, 'https://').replace(/^ssh:\/\/git@/, 'https://');
  if (/^github:/.test(u)) u = 'https://github.com/' + u.slice(7);
  if (/^[\w.-]+\/[\w.-]+$/.test(u)) u = 'https://github.com/' + u;
  if (!/^https:\/\//.test(u)) return null;
  return u;
}

// The CHANGELOG watch: the 5.0.0 section only, so unrelated 4.x entries on the branch do not trigger it.
function section5(changelog) {
  const start = changelog.search(/^## 5\.0\.0/m);
  if (start < 0) return '';
  const rest = changelog.slice(start + 1);
  const next = rest.search(/^## \d/m);
  return next < 0 ? changelog.slice(start) : changelog.slice(start, start + 1 + next);
}

function headings(sec) {
  return [...sec.matchAll(/^#{3,6} (.+)$/gm)].map((m) => m[1].trim());
}

module.exports = { UA, isCandidate, topByDownloads, status, summarise, repoUrl, section5, headings };
