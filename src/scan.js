'use strict';
const fs = require('fs');
const path = require('path');
const { rules, CHANGELOG_URL, PR_URL } = require('./rules');

const CODE_EXT = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.cts', '.tsx']);
const DEFAULT_IGNORE = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', 'vendor', 'out', 'test', 'tests', '__tests__', 'fixtures', 'samples']);
const MAX_BYTES = 1024 * 1024;

// A file is checked with "plugin" rules if it mentions rollup or uses hooks/APIs that only Rollup-style
// plugins have. "config" rules apply to rollup.config.* and to files that call rollup() themselves.
const PLUGIN_HINT = /\brollup\b|\b(?:resolveId|renderChunk|generateBundle|buildStart|buildEnd|moduleParsed|resolveDynamicImport|resolveImportMeta|resolveFileUrl|shouldTransformCachedModule)\s*[:(]|\bthis\s*\.\s*(?:emitFile|getModuleInfo|parse|resolve)\s*\(/;
const CONFIG_NAME = /(^|\/)rollup\.config\.[cm]?[jt]s$/;
const CONFIG_HINT = /\b(?:rollup|watch)\s*\(\s*\{|\bdefineConfig\s*\([\s\S]*\boutput\s*:/;

function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return starts;
}

function lineOf(starts, index) {
  let lo = 0, hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= index) lo = mid; else hi = mid - 1;
  }
  return lo;
}

// Blank out comments (keeping offsets and newlines) so commented-out code is not reported.
// Regex literals are not parsed; a // inside one that is not preceded by ':' would be blanked, which
// only ever hides findings.
function stripComments(text) {
  const out = text.split('');
  const n = text.length;
  let i = 0;
  let quote = null;
  while (i < n) {
    const c = text[i];
    const d = text[i + 1];
    if (quote) {
      if (c === '\\') { i += 2; continue; }
      if (c === quote || (c === '\n' && quote !== '`')) quote = null;
      i++; continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; i++; continue; }
    if (c === '/' && d === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end === -1 ? n : end + 2;
      for (let k = i; k < stop; k++) if (out[k] !== '\n') out[k] = ' ';
      i = stop; continue;
    }
    if (c === '/' && d === '/' && (i === 0 || text[i - 1] !== ':')) {
      let k = i;
      while (k < n && text[k] !== '\n') out[k++] = ' ';
      i = k; continue;
    }
    i++;
  }
  return out.join('');
}

// Where plugin hooks are defined, so rules with inHooks only fire inside those hooks. The nearest hook
// definition before a match wins. Plain named functions count as boundaries too, so a helper defined
// after a hook is not taken as part of it. Outside any hook the finding is dropped: fewer false positives.
const HOOK_NAMES = 'resolveId|load|transform|renderChunk|generateBundle|buildStart|buildEnd|moduleParsed|resolveDynamicImport|options|outputOptions|renderStart|writeBundle|closeBundle|watchChange|resolveImportMeta|resolveFileUrl|banner|footer|intro|outro|augmentChunkHash|shouldTransformCachedModule';
const HOOK_DEF = new RegExp(`(?<![.\\w$])(?:function\\s+)?(${HOOK_NAMES})\\s*(?:\\([^()]*\\)\\s*\\{|:\\s*(?:async\\s+)?(?:function\\b|\\([^()]*\\)\\s*=>|[A-Za-z_$][\\w$]*\\s*=>|\\{))`, 'g');

function hookDefs(clean) {
  const defs = [];
  HOOK_DEF.lastIndex = 0;
  let m;
  while ((m = HOOK_DEF.exec(clean)) !== null) defs.push({ at: m.index, name: m[1] });
  const FN = /\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/g;
  while ((m = FN.exec(clean)) !== null) {
    if (!new RegExp(`^(?:${HOOK_NAMES})$`).test(m[1])) defs.push({ at: m.index, name: null });
  }
  defs.sort((a, b) => a.at - b.at);
  return defs;
}

function enclosingHook(defs, offset) {
  let found = null;
  for (const d of defs) { if (d.at < offset) found = d.name; else break; }
  return found;
}

// Track one direct call from a hook to a uniquely named, file-scope function.
// Mask quoted text before finding calls or matching braces so strings cannot create a call.
function hookHelperBodies(clean) {
  const source = clean.replace(/"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`/g,
    (quoted) => quoted.replace(/[^\n]/g, ' '));
  const bodies = new Map();
  const braces = [];
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '{') braces.push(i);
    else if (source[i] === '}' && braces.length) bodies.set(braces.pop(), { end: i, depth: braces.length });
  }

  const helpers = new Map();
  for (const match of source.matchAll(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\([^()]*\)\s*\{/g)) {
    const at = match.index + match[0].length - 1;
    const body = bodies.get(at);
    if (body?.depth !== 0) continue;
    helpers.set(match[1], helpers.has(match[1]) ? null : { at, end: body.end, hooks: new Set() });
  }

  const hookBody = /(?<![.\w$])(load|transform)\s*(?:\([^()]*\)\s*|:\s*(?:async\s+)?(?:function\s*(?:[A-Za-z_$][\w$]*\s*)?\([^()]*\)\s*|(?:\([^()]*\)|[A-Za-z_$][\w$]*)\s*=>\s*))\{/g;
  for (const match of source.matchAll(hookBody)) {
    const at = match.index + match[0].length - 1;
    const end = bodies.get(at)?.end;
    if (end === undefined) continue;
    const block = source.slice(at + 1, end);
    for (const call of block.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)\s*\(/g)) {
      helpers.get(call[1])?.hooks.add(match[1]);
    }
  }
  return [...helpers.values()].filter((helper) => helper?.hooks.size);
}

const IGNORE_LINE = /rollup5-check-ignore(?:\s+([\w-]+(?:\s*,\s*[\w-]+)*))?/;

function ignored(lines, line, ruleId) {
  for (const k of [line, line - 1]) {
    const m = IGNORE_LINE.exec(lines[k] || '');
    if (m && (!m[1] || m[1].split(/\s*,\s*/).includes(ruleId))) return true;
  }
  return false;
}

function scopesFor(file, text) {
  const scopes = new Set();
  if (!CODE_EXT.has(path.extname(file).toLowerCase())) return scopes;
  const isConfig = CONFIG_NAME.test(file) || CONFIG_HINT.test(text);
  if (isConfig) scopes.add('config');
  if (PLUGIN_HINT.test(text)) scopes.add('plugin');
  if (scopes.size) scopes.add('any');
  return scopes;
}

function scanText(text, file) {
  const scopes = scopesFor(file, text);
  if (!scopes.size) return [];
  const clean = stripComments(text);
  const starts = lineStarts(text);
  const lines = text.split('\n');
  const findings = [];
  let defs = null;
  let helpers = null;
  for (const rule of rules) {
    if (!scopes.has(rule.scope)) continue;
    if (rule.when && !rule.when.test(clean)) continue;
    rule.re.lastIndex = 0;
    let m;
    while ((m = rule.re.exec(clean)) !== null) {
      if (m[0].length === 0) { rule.re.lastIndex++; continue; }
      const offset = m.index + (m[0].length - m[0].trimStart().length);
      const line = lineOf(starts, offset);
      if (ignored(lines, line, rule.id)) continue;
      if (rule.inHooks) {
        if (!defs) defs = hookDefs(clean);
        const hook = enclosingHook(defs, offset);
        if (!rule.inHooks.includes(hook)) {
          if (!helpers) helpers = hookHelperBodies(clean);
          if (!helpers.some((helper) => offset > helper.at && offset < helper.end &&
            rule.inHooks.some((name) => helper.hooks.has(name)))) continue;
        }
      }
      findings.push({
        file,
        line: line + 1,
        column: offset - starts[line] + 1,
        rule: rule.id,
        severity: rule.severity,
        message: rule.message(m),
        fix: rule.fix(m),
        url: `${CHANGELOG_URL}#${rule.section}`,
        pr: `${PR_URL}${rule.pr}`,
        source: (lines[line] || '').trim().slice(0, 200),
      });
      if (rule.oncePerFile) break;
    }
  }
  findings.sort((a, b) => a.line - b.line || a.column - b.column);
  return findings;
}

function* walk(dir, ignore) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.name.startsWith('.') && e.isDirectory()) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (ignore.has(e.name)) continue;
      yield* walk(full, ignore);
    } else if (e.isFile()) {
      yield full;
    }
  }
}

function scanPath(root, opts = {}) {
  let base = [...DEFAULT_IGNORE];
  if (opts.includeTests) base = base.filter((d) => !/test|fixture|sample/.test(d));
  if (opts.includeDist) base = base.filter((d) => !['dist', 'build', 'out'].includes(d));
  const ignore = new Set([...base, ...(opts.ignore || [])]);
  const stat = fs.statSync(root);
  const files = stat.isDirectory() ? [...walk(root, ignore)] : [root];
  const findings = [];
  let scanned = 0;
  for (const f of files) {
    if (!CODE_EXT.has(path.extname(f).toLowerCase())) continue;
    if (/\.min\.js$|\.d\.ts\.map$/.test(f)) continue;
    let st;
    try { st = fs.statSync(f); } catch { continue; }
    if (st.size > MAX_BYTES) continue;
    const text = fs.readFileSync(f, 'utf8');
    scanned++;
    const rel = (stat.isDirectory() ? path.relative(root, f) : f).split(path.sep).join('/');
    for (const x of scanText(text, rel)) findings.push(x);
  }
  return { scanned, findings };
}

module.exports = { scanText, scanPath, stripComments, scopesFor };
