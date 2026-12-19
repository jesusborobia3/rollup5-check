# rollup5-check

Rollup 5 came out on 17 Dec 2026 (`npm install rollup` now gives you 5.x) and its changelog lists about 40 breaking changes. Many of them hit the plugin interface, and some give no error at all: module ids now carry import attributes, `moduleInfo.ast` is lazy, the function form of `manualChunks` stops pulling in dependencies, sourcemaps get bigger.

`rollup5-check` reads your plugin or your `rollup.config.*` and points at each line that is affected, with the Rollup PR behind the change. It is a static check: it does not run your build and it does not need Rollup installed.

```sh
npx github:jesusborobia3/rollup5-check            # current directory
npx github:jesusborobia3/rollup5-check src --format json
```

Run on the published `rollup-plugin-dts` (`--include-dist`), it finds this in its `transform` hook:

```
dist/rollup-plugin-dts.mjs
  2833:13  warning  ASTs returned from load/transform are serialized to a binary buffer: slower, extra node properties are dropped, and unknown node types throw CANNOT_SERIALIZE_AST.
           -> return only code and map, unless the AST is plain ESTree that Rollup knows
           https://github.com/rollup/rollup/pull/6257
```

## What it checks

Every rule comes from the 5.0.0 section of the [Rollup CHANGELOG](https://github.com/rollup/rollup/blob/v5.0.1/CHANGELOG.md) (checked at `v5.0.1`), and they were compared with the official [migration guide](https://rollupjs.org/migration/). The rules live in [`src/rules.js`](src/rules.js), one per change.

Three levels:

- **error**: Rollup 5 throws, or the option or type is gone (`externalImportAssertions`, `useFsEvents`, `_rollupAnnotations`, spreading a lazy AST, a JSON-serialized `bundle.cache`…).
- **warning**: deprecated, or very likely affected (returning `attributes` or an `ast` from `load`/`transform`, `asset.name`, `importAttributesKey`…).
- **silent**: no error, but the output or the behaviour changes (`manualChunks` functions, `sourcemap: true` now with scopes, `assert` rendered as `with`, id suffix matching…). These need a look by hand.

It also reads `package.json` and CI:

- `peerDependencies.rollup` that does not admit 5 (npm 7+ fails with ERESOLVE),
- `@rollup/plugin-babel` 7.0.0 to 7.2.1 with `babelHelpers: 'bundled'`, the default: the build passes on Rollup 5, but when Babel needs a helper the bundle imports a module that does not exist (seen on 5.0.1, 5.0.4 and 5.1.0; [details](docs/plugin-babel.md)),
- `engines.node`, `.nvmrc` and `node-version` in workflows below 22.22.0, the minimum for Rollup 5.

## GitHub Action

```yaml
- uses: actions/checkout@v4
- uses: jesusborobia3/rollup5-check@main
  with:
    fail-on: none      # error | warning | silent | none
    silent: 'true'     # also annotate behaviour changes
```

Findings show up as annotations on the lines of the pull request.

## Options

```
--format <text|json|github|sarif>   default text
--fail-on <error|warning|silent|none>   exit 1 at this level or above (default error)
--no-silent                   hide silent changes
--ignore <dir>                skip a directory (repeatable)
--include-tests               also scan test/, fixtures/…
--include-dist                also scan dist/, build/, out/ (e.g. a published tarball)
--no-package                  skip the package.json and CI checks
```

Silence a line with `// rollup5-check-ignore` or `// rollup5-check-ignore <rule-id>` on it or on the line above.

For [GitHub code scanning](https://docs.github.com/en/code-security/reference/code-scanning/sarif-files/sarif-support), run `npx github:jesusborobia3/rollup5-check . --format sarif --fail-on none > rollup5.sarif` from the repository root and upload the resulting file with `github/codeql-action/upload-sarif`. The `--fail-on none` option lets a workflow reach its upload step even when the scan finds issues.

## Plugin index

`data/index.json` lists the 100 most-downloaded Rollup plugins on npm (keyword `rollup-plugin` plus the `@rollup` scope, by weekly downloads). For each one, the latest published tarball is unpacked (no install scripts run) and scanned, `dist/` included. It also records the `peerDependencies.rollup` range and whether it admits 5.

| status | meaning |
|---|---|
| `ready` | the peer range admits Rollup 5 and nothing at error or warning level was found |
| `peer-only` | the code looks fine, but the peer range stops at 4, so npm refuses the install with Rollup 5 |
| `check` | warnings, e.g. an `ast` returned from `transform` |
| `breaks` | at least one error-level finding, or the test build fails on Rollup 5 and not on 4 |
| `no-peer` | no peer range on rollup and nothing found |

On 2026-12-19: 41 ready, 23 peer-only, 3 check, 32 no-peer and 1 breaks. The one that breaks is `@rollup/plugin-babel` 7.2.1, which the scan alone had as ready. The 23 peer-only plugins add up to 8.9 % of the weekly downloads of the 100. Of the 80 that could be built on both versions (5.1.0 for Rollup 5), 78 gave the same output; the other difference is the hash that `rollup-plugin-istanbul` writes in the bundle.

```sh
node index/build.js --top 100       # rebuild data/index.json
node probe/probe.js                 # build a small project per plugin on Rollup 4 and 5 (Node 24)
node index/merge.js data/probe.json # put the results in data/index.json
node index/changelog.js             # exit 3 + a Markdown report if the 5.0.0 CHANGELOG entry changed
```

The index is published at <https://jesusborobia3.github.io/rollup5-check/>: one row per plugin with its status, peer range, weekly downloads and findings (each linked to the Rollup PR behind it), a filter by status and `#<name>` anchors (`@rollup/plugin-json` → `#rollup-plugin-json`). `feed.xml` is an RSS of status changes between weekly runs (a plugin that widens its peer range to `^5`, a new finding…); the first run records none.

```sh
node index/site.js data site        # build site/ (index.html, feed.xml, index.json, events.json)
node index/events.js old.json data/index.json   # append status changes to data/events.json
```

`weekly.yml` does all of this every Monday and opens an issue labelled `changelog` when Rollup's 5.0.0 entry changes, so the rules get reviewed.

### The test builds

`probe/probe.js` installs each plugin with Rollup 4 and again with Rollup 5, builds the same small project ([`probe/cases.js`](probe/cases.js)), compares the files and runs the bundle where that makes sense. Plugins without a case of their own are called with no options, which shows little more than that they load. It runs third-party code: use a machine or container without secrets. In `weekly.yml` it has its own job, with a read-only token.

## Limits

- It uses regular expressions, not a parser. Matching on `id` and `.ast` can give false positives; that is why those rules are `silent` or `warning`, not `error`.
- `return { attributes }` and `return { ast }` are reported inside `load` and `transform` hooks and in uniquely named, file-scope functions called directly by those hooks. The scan follows one call level within the same file.
- The rules follow the 5.0.0 entry of the changelog. If it changes, the rules are reviewed and the commit is noted in `src/rules.js`.
- Directory scans visit `vite.config.*` files with supported JavaScript or TypeScript extensions, but the filename alone does not enable the Rollup config rules. In a [Vite 7](https://v7.vite.dev/config/build-options.html#build-rollupoptions) config that uses `defineConfig` and an `output` block under `build.rollupOptions`, findings about `manualChunks` and output naming can help flag Rollup migration issues. [Vite 8 uses Rolldown](https://vite.dev/guide/migration.html), whose options and plugin behavior are outside this check's scope.

## Tests

```sh
npm test
```

MIT licence. Not affiliated with the Rollup project.
