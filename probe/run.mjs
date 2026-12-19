// Runs inside one project folder: builds it with the installed Rollup and plugin, prints one JSON line.
// Usage: node run.mjs <plugin name>   (cwd = the project, case.json next to it)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const name = process.argv[2];
const c = JSON.parse(fs.readFileSync('case.json', 'utf8'));
const req = createRequire(path.resolve('main.js'));
const load = async (n) => {
  try { return await import(pathToFileURL(req.resolve(n)).href); } catch (e) {
    if (e.code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') throw e;
    fs.writeFileSync('load.mjs', `export * from ${JSON.stringify(n)};\nimport * as all from ${JSON.stringify(n)};\nexport default all.default;\n`);
    return import(pathToFileURL(path.resolve('load.mjs')).href);
  }
};
const out = { ok: false, stage: 'load' };
const done = () => { fs.writeFileSync('result.json', JSON.stringify(out)); process.exit(0); };
const clean = (s) => String(s).split(process.cwd()).join('<dir>');
try {
  const { rollup, VERSION } = await load('rollup');
  out.rollup = VERSION;
  const m = await load(name);
  let f = c.pick ? m[c.pick] ?? m.default?.[c.pick] : m.default;
  while (f && typeof f !== 'function' && f.default) f = f.default;
  if (f && typeof f !== 'function' && typeof f.rollup === 'function') f = f.rollup;
  if (typeof f !== 'function') f = Object.values(m).find((x) => typeof x === 'function');
  if (!f) throw new Error('no plugin function exported');
  out.stage = 'build';
  // eslint-disable-next-line no-new-func
  const args = new Function('path', `return [${c.options || ''}]`)(path);
  const plugin = await f(...args);
  const warnings = [];
  const bundle = await rollup({
    input: c.input || 'main.js', external: c.external || [], plugins: [plugin],
    onwarn: (w) => warnings.push(w.code || 'PLUGIN_WARNING'),
  });
  const { output } = await bundle.write({ dir: 'out', format: 'es', ...(c.output || {}) });
  await bundle.close();
  out.warnings = [...new Set(warnings)].sort();
  out.files = output.map((o) => ({ name: o.fileName, text: clean(o.type === 'chunk' ? o.code : Buffer.from(o.source).toString('latin1')) }));
  out.entry = output.find((o) => o.type === 'chunk' && o.isEntry)?.fileName;
  out.ok = true;
} catch (e) {
  out.error = clean(e && e.message).split('\n')[0].slice(0, 300);
}
done();
