#!/usr/bin/env node
'use strict';
// Watches the 5.0.0 section of CHANGELOG.md on rollup's master branch.
// Compares it with data/changelog.json; prints a Markdown report and exits 3 if it changed
// (weekly.yml then opens an issue so the rules get reviewed). --update rewrites the snapshot.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { UA, section5, headings } = require('./lib');

const URL_ = 'https://raw.githubusercontent.com/rollup/rollup/master/CHANGELOG.md';
const SNAP = path.join(__dirname, '..', 'data', 'changelog.json');

function snapshot(text) {
  const sec = section5(text);
  return { sha256: crypto.createHash('sha256').update(sec).digest('hex'), headings: headings(sec), bytes: sec.length };
}

function diff(prev, cur) {
  const added = cur.headings.filter((h) => !prev.headings.includes(h));
  const removed = prev.headings.filter((h) => !cur.headings.includes(h));
  return { changed: prev.sha256 !== cur.sha256, added, removed };
}

function report(d) {
  const lines = ['The 5.0.0 section of Rollup\'s CHANGELOG (master branch) changed since the rules were last reviewed.', '',
    `Source: ${URL_.replace('raw.githubusercontent.com', 'github.com').replace('/master/', '/blob/master/')}`, ''];
  if (d.added.length) lines.push('New headings:', ...d.added.map((h) => `- ${h}`), '');
  if (d.removed.length) lines.push('Removed headings:', ...d.removed.map((h) => `- ${h}`), '');
  if (!d.added.length && !d.removed.length) lines.push('Same headings; the text under them changed.', '');
  lines.push('To do: review `src/rules.js` against the new entries, then run `node index/changelog.js --update`.');
  return lines.join('\n') + '\n';
}

async function main(argv) {
  const r = await fetch(URL_, { headers: { 'user-agent': UA } });
  if (!r.ok) { console.error(`CHANGELOG fetch failed: ${r.status}`); return 2; }
  const cur = snapshot(await r.text());
  if (!cur.headings.length) { console.error('No 5.0.0 section found'); return 2; }
  if (argv.includes('--update') || !fs.existsSync(SNAP)) {
    fs.mkdirSync(path.dirname(SNAP), { recursive: true });
    fs.writeFileSync(SNAP, JSON.stringify({ ...cur, checked: new Date().toISOString().slice(0, 10) }, null, 1) + '\n');
    console.error(`snapshot written: ${cur.headings.length} headings`);
    return 0;
  }
  const d = diff(JSON.parse(fs.readFileSync(SNAP, 'utf8')), cur);
  if (!d.changed) { console.error('unchanged'); return 0; }
  process.stdout.write(report(d));
  return 3;
}

if (require.main === module) main(process.argv.slice(2)).then((c) => { process.exitCode = c; });
module.exports = { snapshot, diff, report };
