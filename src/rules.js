'use strict';
// Rules derived from the 5.0.0 section of Rollup's CHANGELOG at the v5.0.1 tag
// (rollup/rollup@6b890fe, the latest release on npm on 2026-12-17).
// severity:
//   error   - Rollup 5 throws, or the code no longer type-checks / does what it says
//   warning - deprecated, or very likely affected: check it
//   silent  - no error at all; the output or the behaviour changes, check by hand
// scope:
//   plugin  - files that look like Rollup plugins or use Rollup's JS API
//   config  - rollup.config.* files (and any file that calls rollup({...}) directly)
//   any     - both

const ROLLUP_COMMIT = '6b890fe9b08c8a1baa37e992a51a6e113f0b16b1';
const ROLLUP_VERSION = '5.0.1';
const CHANGELOG_URL = `https://github.com/rollup/rollup/blob/${ROLLUP_COMMIT}/CHANGELOG.md`;
const PR_URL = 'https://github.com/rollup/rollup/pull/';

// GitHub anchors of the "##### ..." headings of the 5.0.0 entry.
const S = {
  node: 'nodejs-runtime',
  ts: 'typescript',
  chunks: 'manual-chunks',
  attrs: 'import-attributes',
  assets: 'emitted-assets',
  fileops: 'file-operations',
  watch: 'watch-mode',
  cache: 'caching',
  identity: 'module-identity',
  hooks: 'hook-options',
  astTypes: 'ast-types',
  lazy: 'lazy-and-binary-asts',
  maps: 'sourcemaps',
  fs: 'file-system-access',
  deprecations: 'deprecations',
};

const rules = [
  // Import attributes / module identity
  {
    id: 'id-suffix-match', severity: 'silent', section: S.identity, scope: 'plugin', pr: 6266,
    re: /\b(id|importer)\s*\.\s*(endsWith|match|includes|split)\s*\(|\$\/[a-z]*\s*\.\s*test\s*\(\s*(?:id|importer)\s*\)|\bextname\s*\(\s*(?:id|importer)\s*\)/g,
    message: () => 'Module ids now carry import attributes as a query, e.g. data.json?attributes=%7B…%7D. Code that matches the end of an id stops matching those modules (silent).',
    fix: () => 'match against rawId (load/transform options, getModuleInfo) or use a hook filter, which matches rawId',
  },
  {
    id: 'import-meta-attributes-renamed', severity: 'error', section: S.hooks, scope: 'plugin', pr: 6266,
    re: /\b(resolveImportMeta|resolveFileUrl)\s*\(([^)]*?\{[^}]*?)\battributes\b/g,
    message: (m) => `The attributes option of ${m[1]} was renamed to moduleAttributes.`,
    fix: () => 'moduleAttributes',
  },
  {
    id: 'importer-attributes-deprecated', severity: 'warning', section: S.hooks, scope: 'plugin', pr: 6266,
    re: /\bimporterAttributes\s*:/g,
    message: () => 'The importerAttributes option of this.resolve is deprecated.',
    fix: () => 'pass the importer as { rawId, attributes }',
  },
  {
    id: 'return-attributes-deprecated', severity: 'warning', section: S.hooks, scope: 'plugin', pr: 6266, inHooks: ['load', 'transform'],
    re: /\breturn\s*\{[^;]*?\battributes\s*[:,}]/g,
    message: () => 'Returning attributes from the load or transform hook is deprecated and now emits a warning (fine in resolveId).',
    fix: () => 'drop attributes from load/transform results',
  },
  {
    id: 'filter-virtual-id', severity: 'silent', section: S.identity, scope: 'plugin', pr: 6736,
    // An id filter that names a virtual module on purpose. Excluding \0 ids is now redundant but harmless.
    re: /\bfilter\s*:\s*\{[^;}]*?\bid\s*:(?:(?!\bexclude\b)[^;}])*?\\(?:0(?!\d)|x00|u0000|u\{0+\})/g,
    message: () => 'Hook id filters no longer match virtual modules (ids with a \\0 character), so this hook is never called for them (silent).',
    fix: () => 'drop the id filter and check the id in the handler',
  },
  {
    id: 'hook-ssr-option', severity: 'silent', section: S.hooks, scope: 'plugin', pr: 6266,
    re: /\b(?:options|opts|transformOptions|loadOptions)\s*\??\.\s*ssr\b|\b(?:transform|load)\s*\([^)]*\{[^}]*\bssr\b[^}]*\}/g,
    message: () => 'load/transform options no longer have the Vite-only ssr property. Under Rollup it was always undefined; under Vite it still comes from Vite.',
    fix: () => 'only read ssr when running inside Vite',
  },
  {
    id: 'inconsistent-import-attributes', severity: 'silent', section: S.attrs, scope: 'any', pr: 6266,
    re: /['"]INCONSISTENT_IMPORT_ATTRIBUTES['"]/g,
    message: () => 'The INCONSISTENT_IMPORT_ATTRIBUTES warning is gone: the same module imported with different attributes now gives separate module instances (silent).',
    fix: () => 'remove the handler and check for duplicated modules in the bundle',
  },
  {
    id: 'external-import-assertions', severity: 'error', section: S.attrs, scope: 'any', pr: 6619,
    re: /\bexternalImportAssertions\b/g,
    message: () => 'output.externalImportAssertions was removed.',
    fix: () => 'output.externalImportAttributes',
  },
  {
    id: 'import-attributes-key', severity: 'warning', section: S.deprecations, scope: 'any', pr: 6619,
    re: /\bimportAttributesKey\b/g,
    message: () => 'output.importAttributesKey is deprecated and will be removed; its default is now "with".',
    fix: () => 'emit "with" and drop the option when your targets support it',
  },
  {
    id: 'assert-keyword-output', severity: 'silent', section: S.attrs, scope: 'any', pr: 6248,
    re: /\bassert\s*\{\s*type\s*:/g,
    message: () => 'Rollup 5 renders import attributes with the with keyword by default, even if the source says assert (silent). Older runtimes that only know assert will fail on the bundle.',
    fix: () => 'write with { type: ... }, or set output.importAttributesKey: "assert" (deprecated)',
  },

  // Manual chunks
  {
    id: 'manual-chunks-function', severity: 'silent', section: S.chunks, scope: 'config', pr: 6533,
    re: /\bmanualChunks\s*(?::\s*(?:async\s+)?(?:function\b|\(|[A-Za-z_$][\w$]*\s*=>)|\()/g,
    message: () => 'The function form of manualChunks no longer pulls the dependencies of returned modules into the chunk by default (onlyExplicitManualChunks now defaults to true) (silent).',
    fix: () => 'compare the chunk list before and after; set output.onlyExplicitManualChunks: false to keep the old grouping',
  },
  {
    id: 'manual-chunks-object', severity: 'silent', section: S.chunks, scope: 'config', pr: 6533,
    re: /\bmanualChunks\s*:\s*\{/g,
    message: () => 'Manual chunks no longer absorb the whole transitive dependency tree of their modules, and chunks whose modules are all bypassed are no longer emitted (EMPTY_MANUAL_CHUNK warning) (silent).',
    fix: () => 'compare the chunk list before and after the upgrade',
  },

  // Emitted assets
  {
    id: 'asset-name-deprecated', severity: 'warning', section: S.deprecations, scope: 'plugin', pr: 6619,
    re: /\b(asset|emittedAsset|outputAsset)\s*\.\s*(name|originalFileName)\b(?!s)/g,
    message: (m) => `Reading ${m[2]} of an emitted asset now emits DEPRECATED_FEATURE, and the property is no longer enumerable.`,
    fix: (m) => (m[2] === 'name' ? 'names' : 'originalFileNames'),
  },
  {
    id: 'asset-file-names-function', severity: 'silent', section: S.assets, scope: 'config', pr: 6585,
    re: /\bassetFileNames\s*:\s*(?:async\s+)?(?:function\b|\(|[A-Za-z_$][\w$]*\s*=>)/g,
    message: () => 'A function assetFileNames is now called once per deduplicated asset per output, not once per emission (silent). Counters or side effects inside it see fewer calls.',
    fix: () => 'do not rely on the number of calls',
  },

  // File operations / fs
  {
    id: 'max-parallel-file-ops', severity: 'silent', section: S.fileops, scope: 'any', pr: 6586,
    re: /\bmaxParallelFileOps\b/g,
    message: () => 'maxParallelFileOps now limits file operations made through this.fs, not how many load hooks run at once (silent).',
    fix: () => 'make plugins read files through this.fs so the limit applies',
  },
  {
    id: 'plugin-node-fs', severity: 'silent', section: S.fileops, scope: 'plugin', pr: 6586, oncePerFile: true,
    re: /(?:\brequire\s*\(\s*|\bfrom\s*)['"](?:node:)?fs(?:\/promises)?['"]/g,
    message: () => 'Rollup 5 throttles only file operations made through this.fs; node:fs calls in hooks are not counted by maxParallelFileOps and can hit the open-file limit in big builds.',
    fix: () => 'use this.fs.readFile / this.fs.writeFile inside hooks',
  },
  {
    id: 'custom-fs-rmdir', severity: 'error', section: S.fs, scope: 'any', pr: 6719,
    re: /\brmdir\s*(?::|\(\s*[^)]*\)\s*\{)/g,
    when: /RollupFsModule|\bfs\s*:\s*\{/,
    message: () => 'A custom fs for Rollup must implement chmod and rm instead of rmdir, and readFile must accept an encoding string or null.',
    fix: () => 'implement rm(path, options) and chmod(path, mode)',
  },

  // Watch mode
  {
    id: 'watch-use-fsevents', severity: 'error', section: S.watch, scope: 'any', pr: 5778,
    re: /\buseFsEvents\b/g,
    message: () => 'watch.chokidar.useFsEvents was removed (chokidar v4+ has no fsevents backend).',
    fix: () => 'backend: "polling" if you hit the open-file limit',
  },
  {
    id: 'watch-disable-globbing', severity: 'error', section: S.watch, scope: 'any', pr: 5778,
    re: /\bdisableGlobbing\b/g,
    message: () => 'watch.chokidar.disableGlobbing was removed together with glob support.',
    fix: () => 'remove it',
  },
  {
    id: 'watch-chokidar-glob', severity: 'silent', section: S.watch, scope: 'any', pr: 5778,
    re: /\bignored\s*:\s*\[?[^\]\n]*?['"`][^'"`\n]*[*?{][^'"`\n]*['"`]/g,
    when: /chokidar/,
    message: () => 'chokidar no longer expands globs: this ignored pattern is now taken as a literal path and ignores nothing (silent).',
    fix: () => 'use a RegExp, a function or { path, recursive } (watch.exclude still takes globs)',
  },
  {
    id: 'chokidar-options-type', severity: 'warning', section: S.watch, scope: 'any', pr: 5778,
    re: /\bChokidarOptions\b/g,
    message: () => 'ChokidarOptions now matches chokidar v6, and invalid values throw a TypeError when the watcher starts.',
    fix: () => 'check the options against chokidar v6',
  },

  // Caching
  {
    id: 'cache-json', severity: 'error', section: S.cache, scope: 'any', pr: 6257,
    re: /\bJSON\s*\.\s*stringify\s*\(\s*[\w$.]*\bcache\b/g,
    // Only when the file reads a Rollup cache (bundle.cache / build.cache): a plugin's own `cache` object is fine.
    when: /\.\s*cache\b(?!\s*\()/,
    message: () => 'bundle.cache now holds typed arrays (astBuffer) and is no longer JSON-serializable; Rollup 4 caches cannot be read.',
    fix: () => 'v8.serialize / v8.deserialize, and drop old cache files',
  },
  {
    id: 'cache-module-ast', severity: 'error', section: S.cache, scope: 'any', pr: 6257,
    re: /\bcache\s*\.\s*modules\b[^;\n]*\.\s*ast\b/g,
    message: () => 'Cached modules store the AST in astBuffer (binary), not in ast.',
    fix: () => 'astBuffer with deserializeAst from rollup/parseAst',
  },

  // TypeScript / AST types
  {
    id: 'removed-types', severity: 'error', section: S.astTypes, scope: 'plugin', pr: 5730,
    re: /(?<![\w$]\.)\b(AstNode|ResolveIdResultWithoutNullValue|ModuleJSON|TransformModuleJSON)\b/g,
    when: /['"]rollup['"]/,
    message: (m) => `The ${m[1]} type was removed from rollup.`,
    fix: (m) => ({
      AstNode: 'ast.AstNode (import { ast } from "rollup")',
      ResolveIdResultWithoutNullValue: 'Exclude<ResolveIdResult, null | undefined>',
      ModuleJSON: 'CachedModule',
      TransformModuleJSON: 'ModuleSource',
    })[m[1]],
  },
  {
    id: 'estree-types', severity: 'warning', section: S.astTypes, scope: 'plugin', pr: 5730,
    re: /\bfrom\s*['"](?:estree|@types\/estree)['"]/g,
    when: /\b(?:this\.parse|parseAst|moduleInfo|getModuleInfo|\.ast\b)/,
    message: () => 'ASTs from Rollup (this.parse, moduleInfo.ast, resolveDynamicImport) are typed with Rollup\'s own ast namespace now, not estree.',
    fix: () => 'import { ast } from "rollup" and narrow on node.type',
  },
  {
    id: 'rollup-annotations', severity: 'error', section: S.astTypes, scope: 'plugin', pr: 5730,
    re: /\b(_rollupAnnotations|_rollupRemoved)\b/g,
    message: (m) => `${m[1]} was renamed.`,
    fix: (m) => (m[1] === '_rollupAnnotations' ? 'annotations' : 'invalidAnnotations'),
  },
  {
    id: 'cooked-null', severity: 'silent', section: S.astTypes, scope: 'plugin', pr: 5730,
    re: /\.cooked\s*(?:===|!==)\s*null\b/g,
    message: () => 'TemplateElement value.cooked is now undefined, not null, when there is no cooked value (silent).',
    fix: () => 'compare with == null',
  },
  {
    id: 'phase-in-node', severity: 'silent', section: S.astTypes, scope: 'plugin', pr: 5730,
    re: /['"]phase['"]\s+in\s+[A-Za-z_$]|\bhasOwn(?:Property(?:\s*\.\s*call)?)?\s*\(\s*(?:[\w$.]+\s*,\s*)?['"]phase['"]\s*\)/g,
    message: () => 'phase is now always present on import declarations and dynamic imports, with the value undefined when there is none, so this check is always true (silent).',
    fix: () => 'compare node.phase with undefined',
  },
  {
    id: 'ast-copy', severity: 'error', section: S.lazy, scope: 'plugin', pr: 6640,
    re: /(?:\.\.\.\s*|\bJSON\s*\.\s*stringify\s*\(\s*|\bObject\s*\.\s*(?:keys|entries|values|assign\s*\(\s*\{\s*\}\s*,)\s*\(?\s*|\bstructuredClone\s*\(\s*)[\w$.]*?\b(?:moduleInfo|info|getModuleInfo\s*\([^)]*\))\s*\??\.\s*ast\b/g,
    message: () => 'moduleInfo.ast is a lazy AST now: spreading it, Object.keys or JSON.stringify keep only start/end and lose type and child nodes.',
    fix: () => 'walk the nodes and read the properties you need, or use this.parseAndWalk',
  },
  {
    id: 'module-info-ast', severity: 'warning', section: S.lazy, scope: 'plugin', pr: 6257,
    re: /\bgetModuleInfo\s*\([^)]*\)\s*[?!]?\.\s*ast\b|\bmoduleInfo\s*[?!]?\.\s*ast\b/g,
    message: () => 'moduleInfo.ast returns a new lazy AST on each access; mutating it has no effect and may throw, and wrapping nodes in a Proxy throws a TypeError.',
    fix: () => 'read only; cache the node you need instead of re-reading .ast',
  },
  {
    id: 'return-ast', severity: 'warning', section: S.lazy, scope: 'plugin', pr: 6257, inHooks: ['load', 'transform'],
    re: /\breturn\s*\{[^;]*?\bast\s*[:,}]/g,
    message: () => 'ASTs returned from load/transform are serialized to a binary buffer: slower, extra node properties are dropped, and unknown node types throw CANNOT_SERIALIZE_AST.',
    fix: () => 'return only code and map, unless the AST is plain ESTree that Rollup knows',
  },
  {
    id: 'parse-ast-signal', severity: 'error', section: S.lazy, scope: 'plugin', pr: 6271,
    re: /\bparseAstAsync\s*\([^)]*\bsignal\b/g,
    message: () => 'The signal option of parseAstAsync was removed.',
    fix: () => 'drop signal',
  },
  {
    id: 'attach-scopes', severity: 'silent', section: S.lazy, scope: 'plugin', pr: 6271,
    re: /\battachScopes\b/g,
    message: () => 'Still works, but Rollup 5 has this.parseAndWalk with collectScopes: true, which walks the AST on the Rust side and is much cheaper.',
    fix: () => 'this.parseAndWalk(code, visitors, { collectScopes: true })',
  },

  // Sourcemaps
  {
    id: 'combined-sourcemap', severity: 'silent', section: S.maps, scope: 'plugin', pr: 6696,
    re: /\bgetCombinedSourcemap\s*\(/g,
    message: () => 'With no previous maps, this.getCombinedSourcemap now maps word starts only, so positions inside a word map to the start of the word (silent).',
    fix: () => 'check any code that maps exact columns back',
  },
  {
    id: 'sourcemap-scopes', severity: 'silent', section: S.maps, scope: 'config', pr: 6707,
    re: /\bsourcemap\s*:\s*(?:true\b|['"](?:inline|hidden)['"])/g,
    when: /^(?![\s\S]*\bsourcemapScopes\b)/,
    message: () => 'output.sourcemapScopes now defaults to true: maps are about 10% bigger (up to 25% with sourcemapExcludeSources), builds a bit slower, and chunk hashes change for inline maps or [hash] in sourcemapFileNames (silent).',
    fix: () => 'sourcemapScopes: false to opt out',
  },
];

module.exports = { rules, ROLLUP_COMMIT, ROLLUP_VERSION, CHANGELOG_URL, PR_URL, S };
