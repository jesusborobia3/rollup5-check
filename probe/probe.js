#!/usr/bin/env node
'use strict';
// Builds the same small project with Rollup 4 and Rollup 5 for every plugin in the index, and compares.
// It installs and runs third-party code: run it without tokens in the environment.
// Usage: node probe/probe.js [--only name] [--index data/index.json] [--out data/probe.json] [--keep]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { base, cases } = require('./cases');
const { compare } = require('./verdict');

const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d);
const ROOT = path.join(__dirname, '..');
const MAJORS = [4, 5];
const JOBS = 3;

// A clean environment: nothing from CI (tokens, GITHUB_*) reaches the plugins.
const env = { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: os.tmpdir(), CI: '1', NO_COLOR: '1' };

function sh(cmd, args, cwd, seconds) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    let log = '';
    const add = (d) => { if (log.length < 20000) log += d; };
    p.stdout.on('data', add); p.stderr.on('data', add);
    const t = setTimeout(() => { try { process.kill(-p.pid, 'SIGKILL'); } catch { /* gone */ } }, seconds * 1000);
    p.on('close', (code) => { clearTimeout(t); resolve({ code, log }); });
    p.on('error', (e) => { clearTimeout(t); resolve({ code: 1, log: String(e) }); });
  });
}

async function build(p, c, major, keep) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `r5p-${major}-`));
  try {
    const files = { 'package.json': '{"name":"probe","version":"1.0.0","type":"module"}', ...base, ...c.files };
    for (const [n, body] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, n)), { recursive: true });
      fs.writeFileSync(path.join(dir, n), body);
    }
    fs.writeFileSync(path.join(dir, 'case.json'), JSON.stringify({ ...c, files: undefined }));
    const install = () => sh('npm', ['i', '--ignore-scripts', '--legacy-peer-deps', '--no-audit', '--no-fund', '--silent',
      `rollup@${major}`, `${p.name}@${p.version}`, ...(c.deps || [])], dir, 180);
    let i = await install();
    if (i.code !== 0) { await new Promise((s) => setTimeout(s, 20000)); i = await install(); }
    if (i.code !== 0) return { ok: false, stage: 'install', error: (i.log.split('\n').find((l) => /npm error/.test(l)) || 'npm failed').slice(0, 300) };
    await sh(process.execPath, [path.join(__dirname, 'run.mjs'), p.name], dir, 90);
    let r;
    try { r = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8')); } catch { return { ok: false, stage: 'build', error: 'no result (crash or timeout)' }; }
    if (r.ok && r.entry && c.run !== false) {
      const x = await sh(process.execPath, [path.join('out', r.entry)], dir, 30);
      r.run = { code: x.code, log: x.log.split(dir).join('<dir>').slice(0, 2000) };
    }
    return r;
  } finally {
    if (!keep) fs.rmSync(dir, { recursive: true, force: true });
    else console.error(p.name, major, dir);
  }
}

async function one(p, keep) {
  const c = cases[p.name] || {};
  const e = { name: p.name, version: p.version, generic: !cases[p.name] };
  if (c.skip) return { ...e, result: 'untested', why: c.skip };
  const r = [];
  for (const m of MAJORS) r.push(await build(p, c, m, keep));
  return { ...e, ...compare(r[0], r[1]) };
}

async function main() {
  const only = arg('--only');
  const idx = JSON.parse(fs.readFileSync(arg('--index', path.join(ROOT, 'data/index.json')), 'utf8'));
  const list = idx.plugins.filter((p) => !only || p.name === only);
  const out = [];
  let i = 0;
  await Promise.all(Array.from({ length: JOBS }, async () => {
    while (i < list.length) {
      const p = list[i++];
      const e = await one(p, process.argv.includes('--keep'));
      out.push(e);
      console.error(`${out.length}/${list.length} ${e.name}@${e.version} ${e.result}${e.why ? `: ${e.why}` : ''}`);
    }
  }));
  out.sort((a, b) => a.name.localeCompare(b.name));
  const by = {};
  for (const e of out) by[e.result] = (by[e.result] || 0) + 1;
  console.error(by);
  const rollup5 = (out.find((e) => e.rollup5) || {}).rollup5 || null;
  fs.writeFileSync(arg('--out', path.join(ROOT, 'data/probe.json')), JSON.stringify({ generated: new Date().toISOString(), rollup5, by, plugins: out }, null, 1) + '\n');
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
