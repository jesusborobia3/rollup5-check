# @rollup/plugin-babel 7.x on Rollup 5: the bundle crashes with bundled helpers

With `babelHelpers: 'bundled'` (the default), the build exits with 0, but the bundle still imports `\0rollupPluginBabelHelpers.js` and crashes when it runs. Rollup 5 does print an "Unresolved dependencies" warning. The same config works on Rollup 4.

Likely cause: since [rollup/rollup#6736](https://github.com/rollup/rollup/pull/6736), id filters do not match ids that contain `\0`, and the plugin's `resolveId` and `load` hooks use a filter on that virtual id.

| Plugin | Rollup | Helpers | Bundle |
|---|---|---|---|
| 7.2.1 | 5.0.1, 5.0.4, 5.1.0 | bundled | crashes |
| 7.0.0, 7.1.0, 7.2.0 | 5.0.1 | bundled | crashes |
| 7.2.1 | 5.1.0 | runtime, inline | works |
| 6.1.0 | 5.0.1 | bundled | works |

## Reproduce it

In an empty folder, with Node 22.22 or newer:

```sh
npm init -y && npm pkg set type=module
npm i rollup@5 @rollup/plugin-babel@7.2.1 @babel/core@7 @babel/preset-env@7
echo 'class A { get y () { return 1 } } console.log(new A().y)' > main.js
cat > rollup.config.js <<'E'
import babel from '@rollup/plugin-babel'
export default { input: 'main.js', output: { file: 'out.js' },
  plugins: [babel({ babelHelpers: 'bundled', presets: [['@babel/preset-env', { targets: 'ie 11' }]] })] }
E
npx rollup -c && node out.js
```

Last checked on 2026-12-19.
