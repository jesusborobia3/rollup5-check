#!/usr/bin/env node
'use strict';
// Builds the static site from data/index.json and data/events.json:
//   site/index.html  - table of the plugins, filter by status, search, #<name> anchors
//   site/feed.xml    - RSS of status changes between weekly runs
//   site/index.json, site/events.json - the raw data
// Usage: node index/site.js [dataDir] [outDir]
const fs = require('fs');
const path = require('path');
const { rules, PR_URL, ROLLUP_VERSION, CHANGELOG_URL } = require('../src/rules');
const { direction } = require('./events');

const REPO = 'https://github.com/jesusborobia3/rollup5-check';
const SITE = 'https://jesusborobia3.github.io/rollup5-check/';

const LABEL = {
  ready: 'Ready',
  'peer-only': 'Peer range only',
  check: 'Check',
  breaks: 'Breaks',
  'no-peer': 'No peer range',
};
const HELP = {
  ready: 'peerDependencies.rollup admits 5, the scan found no error or warning and no test build failed',
  'peer-only': 'the code looks fine, but peerDependencies.rollup does not admit 5, so npm refuses the install (or warns)',
  check: 'the scan found code that Rollup 5 deprecates or very likely changes',
  breaks: 'the scan found code that throws on Rollup 5, or a small test build works on Rollup 4 and fails on 5',
  'no-peer': 'no peerDependencies.rollup and nothing found by the scan',
};

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// Anchor id for a package name: "@rollup/plugin-json" -> "rollup-plugin-json".
function anchor(name) {
  return String(name).replace(/^@/, '').replace(/[^A-Za-z0-9._-]+/g, '-');
}

function fmtNum(n) {
  return Number(n || 0).toLocaleString('en-US');
}

const RULE = Object.fromEntries(rules.map((r) => [r.id, r]));

function ruleLink(id) {
  const r = RULE[id];
  if (r && r.pr) return `<a href="${PR_URL}${r.pr}">${esc(id)}</a>`;
  return esc(id);
}

function findingsCell(p) {
  const parts = [];
  for (const f of p.findings || []) {
    parts.push(`<li class="${esc(f.severity)}">${ruleLink(f.rule)} <code>${esc(f.file)}:${esc(f.line)}</code></li>`);
  }
  const silent = Object.entries(p.rules || {}).filter(([id]) => RULE[id] && RULE[id].severity === 'silent');
  if (silent.length) {
    parts.push(`<li class="silent">silent: ${silent.map(([id, n]) => `${ruleLink(id)} ×${n}`).join(', ')}</li>`);
  }
  const b = buildNote(p.probe);
  if (b) parts.unshift(b);
  return parts.length ? `<ul>${parts.join('')}</ul>` : '';
}

const BUILD = {
  same: 'same output on Rollup 4 and 5',
  differs: 'works on both, but the output is not the same',
  fails: 'works on Rollup 4, fails on 5',
  untested: 'not built',
};

function buildNote(b) {
  if (!b || !BUILD[b.result]) return '';
  const level = { fails: 'error', differs: 'warning' }[b.result] || 'silent';
  const how = b.generic && b.result === 'same' ? ' (called with no options)' : '';
  const warn = b.newWarnings ? `; new warnings: ${b.newWarnings.map(esc).join(', ')}` : '';
  return `<li class="${level}">test build: ${BUILD[b.result]}${how}${b.why ? `: <code>${esc(b.why)}</code>` : ''}${warn}</li>`;
}

function row(p) {
  const id = anchor(p.name);
  const npm = `https://www.npmjs.com/package/${p.name}`;
  const repo = p.repository ? ` · <a href="${esc(p.repository)}">repo</a>` : '';
  return `<tr id="${esc(id)}" data-status="${esc(p.status)}" data-name="${esc(p.name.toLowerCase())}">
<td><a href="#${esc(id)}">#</a> <a href="${esc(npm)}">${esc(p.name)}</a>${repo}<br><small>${esc(p.version)}</small></td>
<td><span class="st ${esc(p.status)}" title="${esc(HELP[p.status] || '')}">${esc(LABEL[p.status] || p.status)}</span></td>
<td><code>${esc(p.peerRollup || '—')}</code></td>
<td class="n">${fmtNum(p.weeklyDownloads)}</td>
<td>${findingsCell(p)}</td>
</tr>`;
}

function html(idx, events) {
  const plugins = [...(idx.plugins || [])].sort((a, b) => (b.weeklyDownloads || 0) - (a.weeklyDownloads || 0));
  const by = idx.byStatus || {};
  const total = plugins.reduce((s, p) => s + (p.weeklyDownloads || 0), 0);
  const peerDl = plugins.filter((p) => p.status === 'peer-only').reduce((s, p) => s + (p.weeklyDownloads || 0), 0);
  const share = total ? (Math.round((1000 * peerDl) / total) / 10) : 0;
  const tried = plugins.filter((p) => p.probe && p.probe.result !== 'untested');
  const count = (r) => tried.filter((p) => p.probe.result === r).length;
  const v5 = (tried.find((p) => p.probe.rollup5) || { probe: {} }).probe.rollup5;
  const order = ['breaks', 'check', 'peer-only', 'ready', 'no-peer'];
  const buttons = ['all', ...order].map((s) => `<button data-f="${s}">${s === 'all' ? 'All' : esc(LABEL[s])} (${s === 'all' ? plugins.length : by[s] || 0})</button>`).join(' ');
  const recent = (events || []).slice(0, 10).map((e) => `<li>${esc(e.date.slice(0, 10))} <a href="#${esc(anchor(e.name))}">${esc(e.name)}</a>: ${esc(e.from ? LABEL[e.from] || e.from : 'new')} → ${esc(LABEL[e.to] || e.to)}</li>`).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Rollup 5 plugin check: the ${plugins.length} most-downloaded Rollup plugins</title>
<meta name="description" content="Which Rollup plugins install and work on Rollup 5: the peerDependencies range and a scan of each published tarball against the Rollup 5 changelog.">
<link rel="alternate" type="application/rss+xml" title="Rollup 5 plugin status changes" href="feed.xml">
<style>
body{font:15px/1.45 system-ui,sans-serif;max-width:1100px;margin:2em auto;padding:0 1em;color:#222}
table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ddd;padding:.4em;vertical-align:top;text-align:left}
td.n{text-align:right;white-space:nowrap}td ul{margin:0;padding-left:1em}td code{overflow-wrap:anywhere}li.warning{color:#8a5a00}li.error{color:#b00}li.silent{color:#666}
.st{padding:.1em .4em;border-radius:3px;white-space:nowrap}.ready{background:#d9f2d9}.peer-only{background:#fff1c2}.check{background:#ffe0b3}.breaks{background:#f7c6c6}.no-peer{background:#eee}
button{margin:.1em;cursor:pointer}button.on{font-weight:bold}tr:target{outline:2px solid #36c}input{padding:.3em;width:16em}code{font-size:90%}
/* phones: one card per row instead of a table wider than the screen */
@media (max-width:700px){thead{display:none}table,tbody,tr,td{display:block}tr[hidden]{display:none}tr{border-bottom:1px solid #8886;padding:.6em 0}td,td.n,td.num{border:0;padding:.1em 0;text-align:left;overflow-wrap:anywhere}td:empty{display:none}td:nth-child(5):not(:empty)::before{content:"Findings: ";font-size:85%;opacity:.7}td:nth-child(3):not(:empty)::before{content:"peerDependencies.rollup: ";font-size:85%;opacity:.7}td:nth-child(4):not(:empty)::before{content:"Weekly downloads: ";font-size:85%;opacity:.7}}
</style></head><body>
<h1>Rollup 5 plugin check</h1>
<p>The ${plugins.length} most-downloaded Rollup plugins on npm, checked against Rollup <code>${esc(ROLLUP_VERSION)}</code>
(<a href="${esc(CHANGELOG_URL)}">5.0.0 changelog</a>). Each published tarball goes through
<a href="${REPO}">rollup5-check</a>, which matches the code against the breaking changes of Rollup 5, and the
<code>peerDependencies.rollup</code> range is read from npm. Updated weekly; last run ${esc((idx.generated || '').slice(0, 10))}.</p>
<p><b>${by.ready || 0}</b> are ready. <b>${by['peer-only'] || 0}</b> look fine but their peer range stops the install
(${share}% of the weekly downloads in this table). <b>${by.check || 0}</b> have code to check and <b>${by.breaks || 0}</b> break.
<b>${by['no-peer'] || 0}</b> declare no peer range.</p>
${tried.length ? `<p>For <b>${tried.length}</b> of them the same small project was also built with Rollup 4 and with Rollup ${esc(v5 || '5')}:
${count('same')} give the same output, ${count('differs')} a different one and ${count('fails')} fail only on 5.</p>` : ''}
<p><small>A test build covers one small project with few options, not everything a plugin does. The scan uses regular expressions, not a parser: a "Ready" plugin can still break, and some findings are false positives.
Silent findings are changes that give no error but may change the output. Found a wrong row? <a href="${REPO}/issues">Open an issue</a>.
Check your own plugin or config: <code>npx github:jesusborobia3/rollup5-check .</code> · <a href="feed.xml">RSS of status changes</a> · <a href="index.json">JSON</a></small></p>
${recent ? `<h2>Recent changes</h2><ul>${recent}</ul>` : ''}
<p>${buttons} <input id="q" type="search" placeholder="Filter by name" aria-label="Filter by name"></p>
<table><thead><tr><th>Plugin</th><th>Status</th><th>peerDependencies.rollup</th><th>Weekly downloads</th><th>Findings</th></tr></thead>
<tbody>
${plugins.map(row).join('\n')}
</tbody></table>
<script>
(function(){var f='all',q=document.getElementById('q'),rows=[].slice.call(document.querySelectorAll('tbody tr')),bs=[].slice.call(document.querySelectorAll('button[data-f]'));
function apply(){var t=q.value.trim().toLowerCase();rows.forEach(function(r){r.hidden=!((f==='all'||r.dataset.status===f)&&(!t||r.dataset.name.indexOf(t)>=0));});bs.forEach(function(b){b.className=b.dataset.f===f?'on':'';});}
bs.forEach(function(b){b.onclick=function(){f=b.dataset.f;apply();};});q.oninput=apply;apply();})();
</script>
<script data-goatcounter="https://jesusbs14.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>
</body></html>
`;
}

function rss(events, idx) {
  const items = (events || []).slice(0, 50).map((e) => {
    const d = direction(e.from, e.to);
    const what = e.kind === 'added' ? `added to the index as ${LABEL[e.to] || e.to}`
      : e.kind === 'peer' ? `peer range now admits Rollup 5 (${e.version})`
        : `${LABEL[e.from] || e.from} → ${LABEL[e.to] || e.to}${e.version !== e.prevVersion ? ` (${e.prevVersion} → ${e.version})` : ''}`;
    const link = `${SITE}#${anchor(e.name)}`;
    return `<item><title>${esc(`${e.name}: ${what}`)}</title><link>${esc(link)}</link><guid isPermaLink="false">${esc(`${e.name}@${e.version}:${e.to}:${e.date}`)}</guid><pubDate>${new Date(e.date).toUTCString()}</pubDate><category>${esc(d)}</category></item>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0"><channel>
<title>Rollup 5 plugin check: status changes</title>
<link>${SITE}</link>
<description>A Rollup plugin in the index changed status for Rollup 5 (peer range or scan result). Last run ${esc((idx.generated || '').slice(0, 10))}.</description>
${items}
</channel></rss>
`;
}

function build(dataDir, outDir) {
  const idx = JSON.parse(fs.readFileSync(path.join(dataDir, 'index.json'), 'utf8'));
  let events = [];
  try { events = JSON.parse(fs.readFileSync(path.join(dataDir, 'events.json'), 'utf8')); } catch { /* none yet */ }
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'index.html'), html(idx, events));
  fs.writeFileSync(path.join(outDir, 'feed.xml'), rss(events, idx));
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(idx));
  fs.writeFileSync(path.join(outDir, 'events.json'), JSON.stringify(events));
  fs.writeFileSync(path.join(outDir, '.nojekyll'), '');
  return { plugins: (idx.plugins || []).length, events: events.length };
}

if (require.main === module) {
  const root = path.join(__dirname, '..');
  const [dataDir = path.join(root, 'data'), outDir = path.join(root, 'site')] = process.argv.slice(2);
  console.log(build(dataDir, outDir));
}

module.exports = { build, html, rss, anchor, esc, LABEL };
