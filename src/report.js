'use strict';
const path = require('path');
const { pathToFileURL } = require('url');
const { version } = require('../package.json');
const { ROLLUP_VERSION, ROLLUP_COMMIT } = require('./rules');

function summary(findings) {
  const c = { error: 0, warning: 0, silent: 0 };
  for (const f of findings) c[f.severity]++;
  return c;
}

function escapeData(s) {
  return String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

function escapeProp(s) {
  return escapeData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');
}

function formatSarif(findings, sourceRoot) {
  const rules = new Map();
  const results = findings.map((finding) => {
    if (!rules.has(finding.rule)) {
      rules.set(finding.rule, {
        id: finding.rule,
        helpUri: finding.pr || finding.url,
      });
    }
    const artifactLocation = path.isAbsolute(finding.file)
      ? { uri: pathToFileURL(finding.file).href }
      : { uri: finding.file.split('/').map(encodeURIComponent).join('/'), uriBaseId: '%SRCROOT%' };
    return {
      ruleId: finding.rule,
      level: finding.severity === 'silent' ? 'note' : finding.severity,
      message: { text: finding.fix ? `${finding.message}\nSuggested change: ${finding.fix}` : finding.message },
      locations: [{
        physicalLocation: {
          artifactLocation,
          region: { startLine: finding.line, startColumn: finding.column },
        },
      }],
    };
  });
  return JSON.stringify({
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: { driver: { name: 'rollup5-check', version, rules: [...rules.values()] } },
      originalUriBaseIds: { '%SRCROOT%': { uri: pathToFileURL(path.join(sourceRoot, path.sep)).href } },
      results,
    }],
  }, null, 2) + '\n';
}

function format(findings, { format: fmt = 'text', scanned = 0, sourceRoot = process.cwd() } = {}) {
  if (fmt === 'sarif') return formatSarif(findings, sourceRoot);
  const c = summary(findings);
  if (fmt === 'json') {
    return JSON.stringify({ rollup: ROLLUP_VERSION, changelog: ROLLUP_COMMIT, scanned, summary: c, findings }, null, 2) + '\n';
  }
  if (fmt === 'github') {
    const lines = findings.map((f) => {
      const level = f.severity === 'error' ? 'error' : f.severity === 'warning' ? 'warning' : 'notice';
      const title = `Rollup 5: ${f.rule}${f.severity === 'silent' ? ' (silent change)' : ''}`;
      const msg = `${f.message}${f.fix ? ` Use: ${f.fix}.` : ''} ${f.pr || f.url}`;
      return `::${level} file=${escapeProp(f.file)},line=${f.line},col=${f.column},title=${escapeProp(title)}::${escapeData(msg)}`;
    });
    lines.push(`Rollup 5 check: ${c.error} errors, ${c.warning} warnings, ${c.silent} silent changes in ${scanned} files.`);
    return lines.join('\n') + '\n';
  }
  const out = [];
  let current = null;
  for (const f of findings) {
    if (f.file !== current) { out.push(`\n${f.file}`); current = f.file; }
    out.push(`  ${f.line}:${f.column}  ${f.severity.padEnd(7)}  ${f.message}`);
    if (f.fix) out.push(`           -> ${f.fix}`);
    out.push(`           ${f.pr || f.url}`);
  }
  out.push(`\n${c.error} errors, ${c.warning} warnings, ${c.silent} silent changes in ${scanned} files (rules from the Rollup 5 CHANGELOG @ ${ROLLUP_COMMIT.slice(0, 7)}, rollup ${ROLLUP_VERSION}).`);
  return out.join('\n') + '\n';
}

module.exports = { format, summary };
