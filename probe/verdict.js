'use strict';
// Compares the same build on Rollup 4 and Rollup 5. Pure, no I/O.
//   same      both builds work and write the same files
//   differs   both work (and run), but a file is not the same
//   fails     works on Rollup 4, and on 5 the build fails or the bundle crashes when it runs
//   untested  Rollup 4 does not build it here either, so nothing can be said

// Content hashes in file names change whenever Rollup changes its hashing: not a difference by itself.
const unhash = (s) => s.replace(/([-.])[A-Za-z0-9_-]{8}(\.[a-z]+)/g, '$1<hash>$2');
const norm = (files) => (files || [])
  .map((f) => ({ name: unhash(f.name), text: unhash(f.text).replace(/\s+$/gm, '') }))
  .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

function firstDiff(a, b) {
  const names = (l) => l.map((f) => f.name).join(', ');
  if (names(a) !== names(b)) return `files: ${names(a)} → ${names(b)}`;
  for (let i = 0; i < a.length; i++) {
    if (a[i].text === b[i].text) continue;
    const x = a[i].text.split('\n'), y = b[i].text.split('\n');
    const n = x.findIndex((l, j) => l !== y[j]);
    const k = n < 0 ? x.length : n;
    return `${a[i].name}:${k + 1}: ${(x[k] || '(nothing)').trim().slice(0, 90)} → ${(y[k] || '(nothing)').trim().slice(0, 90)}`;
  }
  return null;
}

const runError = (log) => (log.split('\n').find((l) => /Error\b.*:/.test(l)) || log.split('\n')[0] || '').trim().slice(0, 200);

function compare(v4, v5) {
  const rollup5 = v5.rollup;
  if (!v4.ok) return { result: 'untested', why: `Rollup 4, ${v4.stage}: ${v4.error}`, rollup5 };
  if (v4.run && v4.run.code !== 0) return { result: 'untested', why: `Rollup 4, run: ${runError(v4.run.log)}`, rollup5 };
  // npm failing says nothing about the plugin: a Rollup published minutes ago may lack its native binary.
  if (!v5.ok && v5.stage === 'install') return { result: 'untested', why: `Rollup 5, install: ${v5.error}`, rollup5 };
  if (!v5.ok) return { result: 'fails', why: `${v5.stage}: ${v5.error}`, rollup5 };
  if (v5.run && v5.run.code !== 0) return { result: 'fails', why: `the build passes, the bundle does not run: ${runError(v5.run.log)}`, rollup5 };
  const d = firstDiff(norm(v4.files), norm(v5.files));
  const fresh = (v5.warnings || []).filter((w) => !(v4.warnings || []).includes(w));
  return { result: d ? 'differs' : 'same', ...(d ? { why: d } : {}), ...(fresh.length ? { newWarnings: fresh } : {}), rollup5 };
}

module.exports = { compare, firstDiff, norm };
