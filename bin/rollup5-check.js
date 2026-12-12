#!/usr/bin/env node
'use strict';
const path = require('path');
const { scanPath } = require('../src/scan');
const { checkPackage } = require('../src/pkg');
const { format } = require('../src/report');

const HELP = `Usage: rollup5-check [path] [options]

Finds code in Rollup plugins and rollup.config files that breaks, or silently changes, on Rollup 5.
Every finding links to the Rollup PR that made the change.

Options:
  --format <text|json|github|sarif>  Output format (default: text)
  --fail-on <error|warning|silent|none>
                               Exit with code 1 if there is a finding at this level or above (default: error)
  --no-silent                  Hide "silent" findings (behaviour changes with no error)
  --ignore <dir>               Extra directory name to skip (repeatable)
  --include-tests              Also scan test/, tests/, fixtures/ and samples/
  --include-dist               Also scan dist/, build/ and out/ (e.g. to check a published package)
  --no-package                 Skip the package.json checks (peer range, Node of the build)
  -h, --help                   Show this help

Silence one line with a comment on it or on the line above:
  // rollup5-check-ignore            (all rules)
  // rollup5-check-ignore id-suffix-match
`;

function parseArgs(argv) {
  const opts = { path: '.', format: 'text', failOn: 'error', silent: true, ignore: [], pkg: true, includeTests: false, includeDist: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '--format') opts.format = argv[++i];
    else if (a === '--fail-on') opts.failOn = argv[++i];
    else if (a === '--no-silent') opts.silent = false;
    else if (a === '--ignore') opts.ignore.push(argv[++i]);
    else if (a === '--include-tests') opts.includeTests = true;
    else if (a === '--include-dist') opts.includeDist = true;
    else if (a === '--no-package') opts.pkg = false;
    else if (a.startsWith('--')) throw new Error(`Unknown option ${a}`);
    else opts.path = a;
  }
  if (!['text', 'json', 'github', 'sarif'].includes(opts.format)) throw new Error(`Unknown format ${opts.format}`);
  if (!['error', 'warning', 'silent', 'none'].includes(opts.failOn)) throw new Error(`Unknown --fail-on ${opts.failOn}`);
  return opts;
}

const LEVEL = { error: 3, warning: 2, silent: 1 };

function main(argv, out = process.stdout, err = process.stderr) {
  let opts;
  try { opts = parseArgs(argv); } catch (e) { err.write(`${e.message}\n\n${HELP}`); return 2; }
  if (opts.help) { out.write(HELP); return 0; }
  const root = path.resolve(opts.path);
  let result;
  try { result = scanPath(root, { ignore: opts.ignore, includeTests: opts.includeTests, includeDist: opts.includeDist }); } catch (e) { err.write(`${e.message}\n`); return 2; }
  const findings = (opts.pkg ? checkPackage(root) : []).concat(result.findings);
  const shown = opts.silent ? findings : findings.filter((f) => f.severity !== 'silent');
  out.write(format(shown, { format: opts.format, scanned: result.scanned, sourceRoot: root }));
  if (opts.failOn === 'none') return 0;
  const threshold = LEVEL[opts.failOn];
  return shown.some((f) => LEVEL[f.severity] >= threshold) ? 1 : 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { main, parseArgs };
