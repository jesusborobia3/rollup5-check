'use strict';
// What to build for each plugin. Without an entry here, the plugin is called with no options
// on the plain JS project below, which only shows that it loads and does not get in the way.
//   options  source of the argument list (a string: it runs inside the project, next to the installed packages)
//   pick     export to call, when it is not the default one
//   files    extra or replaced project files
//   input    entry file (default main.js)
//   deps     extra packages to install
//   before   plugins that go first, as source
const base = {
  'main.js': "import { add } from './lib.js';\nexport const total = add(1, 2);\nconsole.log(total);\n",
  'lib.js': 'export function add (a, b) { return a + b; }\nexport function unused () { return 0; }\n',
};

const ts = {
  'main.ts': "import { add } from './lib';\nexport const total: number = add(1, 2);\nconsole.log(total);\n",
  'lib.ts': 'export interface P { a: number }\nexport function add (a: number, b: number): number { return a + b; }\n',
  'tsconfig.json': '{"compilerOptions":{"target":"es2020","module":"esnext","moduleResolution":"bundler","strict":true,"skipLibCheck":true,"types":[]},"include":["*.ts"]}',
};
const css = {
  'main.js': "import './a.css';\nexport const x = 1;\nconsole.log(x);\n",
  'a.css': '.a { color: red; }\n',
};
const classes = {
  'main.js': 'class A { constructor () { this.x = 1; } get y () { return this.x; } }\nclass B extends A { m () { return { ...this }; } }\nexport const r = new B().m();\nconsole.log(JSON.stringify(r));\n',
};
const imports = (file, content, spec) => ({
  'main.js': `import d from './${file}';\nexport const v = d;\nconsole.log(typeof d);\n`, [file]: content, ...spec,
});
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>\n';

const cases = {
  '@rollup/plugin-commonjs': { files: { 'main.js': "import c, { b } from './c.js';\nexport const v = c.a + b;\nconsole.log(v);\n", 'c.js': "const d = require('./d.js');\nexports.a = d.n;\nexports.b = 2;\n", 'd.js': 'module.exports = { n: 1 };\n' } },
  '@rollup/plugin-node-resolve': { deps: ['nanoid@5.0.9'], files: { 'main.js': "import { nanoid } from 'nanoid';\nexport const n = nanoid().length;\nconsole.log(n);\n" }, options: '{ exportConditions: ["node"] }' },
  '@rollup/plugin-replace': { options: '{ preventAssignment: true, values: { __V__: "\\"1.0\\"" } }', files: { 'main.js': 'export const v = __V__;\nconsole.log(v);\n' } },
  '@rollup/plugin-babel': { deps: ['@babel/core@7', '@babel/preset-env@7'], files: classes, options: '{ babelHelpers: "bundled", babelrc: false, configFile: false, presets: [["@babel/preset-env", { targets: "ie 11" }]] }' },
  '@rollup/plugin-json': { files: imports('d.json', '{"a":1,"b":[2,3]}') },
  '@rollup/plugin-inject': { options: '{ add: [path.resolve("lib.js"), "add"] }', files: { 'main.js': 'export const t = add(1, 2);\nconsole.log(t);\n' } },
  '@rollup/plugin-alias': { options: '{ entries: { "@lib": path.resolve("lib.js") } }', files: { 'main.js': "import { add } from '@lib';\nconsole.log(add(1, 2));\n" } },
  '@rollup/plugin-typescript': { deps: ['typescript@5', 'tslib@2'], files: ts, input: 'main.ts' },
  'rollup-plugin-typescript2': { deps: ['typescript@5', 'tslib@2'], files: ts, input: 'main.ts', options: '{ clean: true }' },
  'rollup-plugin-dts': { deps: ['typescript@5'], files: ts, input: 'main.ts', run: false },
  '@rollup/plugin-virtual': { options: '{ v: "export default 7" }', files: { 'main.js': "import v from 'v';\nconsole.log(v);\n" } },
  '@rollup/plugin-image': { files: imports('i.png', png) },
  '@rollup/plugin-yaml': { files: imports('d.yaml', 'a: 1\nb: [2, 3]\n') },
  '@rollup/plugin-dsv': { files: imports('d.csv', 'a,b\n1,2\n') },
  '@rollup/plugin-url': { options: '{ limit: 0 }', files: imports('i.svg', svg) },
  '@svgr/rollup': { files: imports('i.svg', svg), options: '{ babel: true }', external: ['react'], run: false },
  '@rollup/plugin-graphql': { deps: ['graphql@16'], files: imports('q.graphql', 'query Q { a }\n'), run: false },
  '@rollup/plugin-dynamic-import-vars': { files: { 'main.js': "export const load = (n) => import(`./p/${n}.js`);\nload('a').then((m) => console.log(m.default));\n", 'p/a.js': "export default 'a';\n", 'p/b.js': "export default 'b';\n" } },
  '@rollup/plugin-multi-entry': { input: ['main.js', 'lib.js'] },
  '@rollup/plugin-strip': { files: { 'main.js': "console.log('dropped');\nexport const x = 1;\n" } },
  '@rollup/plugin-sucrase': { options: '{ transforms: ["typescript"] }', files: { 'main.ts': 'const x: number = 1;\nconsole.log(x);\n' }, input: 'main.ts' },
  '@rollup/plugin-swc': { deps: ['@swc/core@1'], files: classes },
  '@rollup/plugin-buble': { files: { 'main.js': 'const f = (a) => a + 1;\nconsole.log(f(1));\n' } },
  '@rollup/plugin-eslint': { deps: ['eslint@9'], options: '{ overrideConfigFile: true }' },
  '@rollup/plugin-wasm': { files: { 'main.js': "import w from './a.wasm';\nconsole.log(typeof w);\n", 'a.wasm': Buffer.from('0061736d01000000', 'hex') } },
  '@rollup/plugin-run': { options: '{ allowRestarts: false }', skip: 'starts the bundle as a process' },
  'rollup-plugin-node-polyfills': { files: { 'main.js': "import { join } from 'path';\nconsole.log(join('a', 'b'));\n" } },
  'rollup-plugin-polyfill-node': { files: { 'main.js': "import { join } from 'path';\nconsole.log(join('a', 'b'));\n" } },
  'rollup-plugin-node-builtins': { files: { 'main.js': "import { join } from 'path';\nconsole.log(join('a', 'b'));\n" } },
  'rollup-plugin-node-globals': { files: { 'main.js': "console.log(typeof process.env);\n" } },
  'rollup-plugin-copy': { options: '{ targets: [{ src: "lib.js", dest: "copied" }] }' },
  'rollup-plugin-copy-assets': { options: '{ assets: ["lib.js"] }' },
  'rollup-plugin-license': { options: '{ banner: "Licence text" }' },
  'rollup-plugin-external-globals': { options: '{ jquery: "$" }', files: { 'main.js': "import $ from 'jquery';\nexport const q = $;\n" }, run: false },
  'rollup-plugin-node-externals': { files: { 'main.js': "import { join } from 'path';\nconsole.log(join('a', 'b'));\n" } },
  'rollup-plugin-string': { pick: 'string', options: '{ include: "**/*.txt" }', files: imports('d.txt', 'hello\n') },
  'rollup-plugin-inject-process-env': { options: '{ A: "1" }', files: { 'main.js': 'console.log(process.env.A);\n' } },
  'rollup-plugin-ignore': { options: '["fs"]', files: { 'main.js': "import fs from 'fs';\nconsole.log(typeof fs);\n" } },
  'rollup-plugin-hypothetical': { options: '{ files: { "./v.js": "export default 7" }, allowFallthrough: true }', files: { 'main.js': "import v from './v.js';\nconsole.log(v);\n" } },
  'rollup-plugin-includepaths': { options: '{ paths: ["inc"], extensions: [".js"] }', files: { 'main.js': "import v from 'v';\nconsole.log(v);\n", 'inc/v.js': 'export default 7;\n' } },
  'rollup-plugin-css-only': { options: '{ output: "o.css" }', files: css },
  'rollup-plugin-import-css': { files: css },
  'rollup-plugin-styles': { files: css, run: false },
  'rollup-plugin-styler': { files: css, run: false },
  'rollup-plugin-scss': { deps: ['sass@1'], files: { ...css, 'main.js': "import './a.scss';\nexport const x = 1;\n", 'a.scss': '$c: red;\n.a { color: $c; }\n' }, options: '{ fileName: "o.css" }' },
  'rollup-plugin-sass': { deps: ['sass@1'], files: { ...css, 'main.js': "import './a.scss';\nexport const x = 1;\n", 'a.scss': '$c: red;\n.a { color: $c; }\n' }, run: false },
  'rollup-plugin-delete': { options: '{ targets: "gone/*" }' },
  'rollup-plugin-multi-input': { input: ['*.js'] },
  'rollup-plugin-smart-asset': { files: imports('i.png', png), options: '{ url: "inline" }' },
  'rollup-plugin-web-worker-loader': { files: { 'main.js': "import W from 'web-worker:./w.js';\nexport const w = W;\n", 'w.js': 'self.onmessage = () => {};\n' }, run: false },
  'rollup-plugin-minify-html-literals': { files: { 'main.js': 'const html = (s) => s[0];\nconsole.log(html`<div>   <p> a </p>   </div>`);\n' } },
  'rollup-plugin-strip-banner': { files: { 'main.js': '/*! banner */\nconsole.log(1);\n' } },
  'rollup-plugin-prettier': { deps: ['prettier@3'], options: '{ parser: "babel" }' },
  'rollup-plugin-istanbul': { files: classes },
  'rollup-plugin-jsx-remove-attributes': { files: classes },
  'rollup-plugin-preserve-directives': { files: { 'main.js': "'use client';\nexport const x = 1;\n" }, output: { preserveModules: true } },
  'rollup-plugin-typescript-paths': { deps: ['typescript@5'], files: { 'tsconfig.json': '{"compilerOptions":{"baseUrl":".","paths":{"@x/*":["./*"]}}}', 'main.js': "import { add } from './lib.js';\nconsole.log(add(1, 2));\n" } },
  'rollup-plugin-generate-package-json': { files: { 'package.json': '{"name":"probe","version":"1.0.0","type":"module"}' }, options: '{ outputFolder: "out" }' },
  '@web/rollup-plugin-html': { pick: 'rollupPluginHTML', input: 'index.html', files: { 'index.html': '<html><body><script type="module" src="./main.js"></script></body></html>' }, run: false },
  '@web/rollup-plugin-polyfills-loader': { pick: 'polyfillsLoader', skip: 'needs @web/rollup-plugin-html in front of it' },
  '@ampproject/rollup-plugin-closure-compiler': { skip: 'runs a native or Java compiler' },
  '@optimize-lodash/rollup-plugin': { pick: 'optimizeLodashImports', files: { 'main.js': "import { map } from 'lodash';\nexport const m = map;\n" }, external: ['lodash', 'lodash/map', 'lodash/map.js'], run: false },
  '@sentry/rollup-plugin': { pick: 'sentryRollupPlugin', options: '{ telemetry: false, disable: false, sourcemaps: { disable: true }, release: { create: false, inject: false } }' },
  'rollup-plugin-serve': { skip: 'starts a web server' },
  'rollup-plugin-livereload': { skip: 'starts a web server' },
  '@crxjs/vite-plugin': { skip: 'only runs inside Vite' },
  '@ember-intl/vite': { skip: 'only runs inside Vite' },
  'sonda': { skip: 'the Rollup entry is a subpath' },
  'vite-bundle-analyzer': { skip: 'made for Vite; writes a random report' },
  'rollup-plugin-sbom': { skip: 'writes timestamps and random ids' },
  '@inlang/paraglide-js': { skip: 'needs an inlang project' },
  '@magidoc/rollup-plugin-gql-schema': { skip: 'needs a GraphQL endpoint or schema' },
  '@unocss/rollup': { skip: 'needs an UnoCSS config to do anything' },
  'rollup-plugin-purge-icons': { skip: 'needs an icon set' },
};

module.exports = { base, cases };
