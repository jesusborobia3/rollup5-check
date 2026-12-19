#!/usr/bin/env node
'use strict';
// Puts the build results of probe/probe.js into data/index.json and sets the final status.
// The probe ran third-party code, so nothing in its file is trusted: known names, known results, short plain strings.
// Usage: node index/merge.js <probe.json> [--index data/index.json] [--old previous index.json]
const fs = require('fs');
const path = require('path');
const { status } = require('./lib');

const RESULTS = ['same', 'differs', 'fails', 'untested'];
const text = (s, max = 300) => String(s)
  .replace(/\0/g, '\\0').replace(/[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' ').slice(0, max);

function cleanProbe(p) {
  if (!p || !RESULTS.includes(p.result)) return null;
  const out = { result: p.result };
  if (p.why) out.why = text(p.why);
  if (p.generic === true) out.generic = true;
  if (Array.isArray(p.newWarnings) && p.newWarnings.length) out.newWarnings = p.newWarnings.slice(0, 10).map((w) => text(w, 60));
  if (/^\d+\.\d+\.\d+$/.test(p.rollup5 || '')) out.rollup5 = p.rollup5;
  return out;
}

// A plugin without a new result keeps the old one while its version is the same.
function merge(idx, probe, old) {
  const fresh = new Map(((probe && probe.plugins) || []).map((p) => [`${p.name}@${p.version}`, cleanProbe(p)]));
  const before = new Map(((old && old.plugins) || []).filter((p) => p.probe).map((p) => [`${p.name}@${p.version}`, p.probe]));
  const byStatus = {};
  for (const e of idx.plugins) {
    const key = `${e.name}@${e.version}`;
    const r = fresh.get(key) || before.get(key);
    if (r) e.probe = r; else delete e.probe;
    e.status = status(e);
    byStatus[e.status] = (byStatus[e.status] || 0) + 1;
  }
  idx.byStatus = byStatus;
  return idx;
}

if (require.main === module) {
  const opt = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d);
  const read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
  const file = opt('--index', path.join(__dirname, '..', 'data', 'index.json'));
  const probe = read(process.argv[2]);
  if (!probe) console.error('no probe results: keeping the previous ones');
  const idx = merge(read(file), probe, read(opt('--old')));
  fs.writeFileSync(file, JSON.stringify(idx, null, 1) + '\n');
  console.log(idx.byStatus);
}

module.exports = { merge, cleanProbe };
