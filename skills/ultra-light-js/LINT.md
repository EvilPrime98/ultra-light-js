# `--setup`: lint rules for ultra-light-js

Goal: the project's own lint command enforces the controlled-component idiom.
The rules ship with the library as `ultra-light-js/eslint` (1.10.0+): load them
from there, don't copy or rewrite them.

## Investigate

Establish these before editing anything:

- `ultra-light-js` is a dependency here. If not, stop and say so. In a
  monorepo, find which packages depend on it and scope the rules to them.
- The linter and its version: config files (`eslint.config.*`, `.eslintrc*`,
  `.oxlintrc.json`, `oxlint.config.*`, `biome.json*`), `package.json` scripts
  and devDependencies, and CI. A config file without the dependency, or two
  linters, is worth reporting.
- Which files hold the app code, TypeScript or JavaScript, and the package
  manager (from the lockfile).
- The lint command's result **before** your change, as a baseline.

## Set up

The installed `ultra-light-js` must be 1.10.0 or later. If it is older, say so
and ask before upgrading it.

Earlier setups copied the plugin into the project as
`eslint-plugin-ultra-light.mjs`. If one exists, point the config at the package
and delete the copy, along with a `lint/` ignore that only covered it. If the
copy has local edits (changed or added rules), show them and ask first. Drop
config entries for rules the package doesn't have: an unknown rule stops the
linter from loading its config.

### ESLint, flat config

```js
import ultraLight from 'ultra-light-js/eslint';

export default [
  // ...existing entries
  { files: ['src/**/*.{js,ts,jsx,tsx}'], ...ultraLight.configs.recommended },
];
```

`.jsx` files also need
`languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } }`.

Match the config's existing style (`defineConfig`, `tseslint.config`) and
`files` globs. TypeScript files need the `typescript-eslint` parser, which such
a project normally has already. Check its `typescript` peer range first:
`typescript-eslint` throws on versions it doesn't support (e.g. TypeScript 7), so
for such a project use oxlint instead of installing it.

### oxlint

Needs a version with `jsPlugins` support. oxlint does not read the plugin's
preset, so add every rule with its severity. This prints them:

```sh
node -e "import('ultra-light-js/eslint').then((m) => console.log(m.default.configs.recommended.rules))"
```

```json
{
  "jsPlugins": ["ultra-light-js/eslint"],
  "rules": {
    "ultra-light/named-trigger-function": "error",
    "ultra-light/trigger-requires-on-mount": "warn"
  }
}
```

Merge into the existing `jsPlugins` and `rules`; don't replace them.

oxlint parses TypeScript itself. It exits 1 with "No files found" when the
project has no source files yet; report this rather than treating it as a
failure of the setup.

### Anything else: ask first

| Found | Do |
|---|---|
| No linter | Propose ESLint (plus `typescript-eslint` for TS) and wait for a yes before installing |
| ESLint with `.eslintrc*` only | This plugin targets flat config: offer to migrate, don't migrate unasked |
| Biome only | Biome can't run this plugin: offer ESLint or oxlint alongside it, limited to these rules |

## Verify

1. Prove the rules are live: lint a temporary file that imports
   `ultra-light-js` and calls `document.querySelector('.x')`, expect
   `ultra-light/no-query-selector`, then delete the file. A clean run alone
   proves nothing, since an unmatched glob also passes.
2. Run the project's lint command and compare with the baseline.

Setup changes the lint config, not the app code. Report existing violations by
rule with counts and leave them for the user to decide on: don't fix them,
disable rules, or lower severities to get a green run. If new errors would break
CI, say so and offer to start those rules at `warn`.

## Report

Linter found, files changed, rules enabled, verification result, violation
counts by rule, and anything skipped.

## Rules

Names are prefixed `ultra-light/`. They only report in files that import from
`ultra-light-js` or from a `utils/ultra` wrapper (whose `U` and `A` count as
builders), plus every `.jsx` / `.tsx` file that imports no other JSX framework,
and they see one file at a time. Rules written for builder props and HTML strings
also read the JSX equivalents (`on*`, `trigger`, `onMount`, `mode`, attributes).

| Rule | Level | Catches |
|---|---|---|
| `named-trigger-function` | error | Inline `triggerFunction`, unless it has `runOnMount: true` (1.11.0+) |
| `trigger-requires-on-mount` | warn | A trigger function that neither `onMount` nor `runOnMount: true` (1.11.0+) runs on mount |
| `paint-returns-nothing` | error | Expression body, or a returned non-cleanup value |
| `no-query-selector` | error | DOM queries; root selectors such as `#app` are allowed (option `allow`) |
| `no-data-attributes` | error | `data-*` in markup or `attributes`, `.dataset` |
| `no-async-paint` | warn | `async` trigger function |
| `trigger-subscribes-read-state` | warn | State read by paint or `mode.state` without a matching subscriber |
| `no-binding-helpers` | warn | Helpers returning `trigger` / `onMount` arrays |
| `no-dom-write-in-handler` | warn | DOM writes in `eventHandler` |
| `pure-paint` | warn | `ultraState` setter called in paint |
| `no-event-delegation` | warn | `e.target.closest`, controls nested in a component string |
| `no-module-state` | warn | Module-level `ultraState` outside store, context or state files (option `allowFiles`) |
| `setters-as-callbacks` | warn | Setter passed under a non-`onX` prop outside a `{ get, set, subscribe }` value |
| `no-nested-components` | warn | Component declared inside a component |
| `no-late-subscribe` | error | Discarded unsubscribe in a handler, timer, or after `await` |
| `query-getters-called` | error | `ultraQuery` getter used as a value |
| `no-async-error-boundary` | error | Async factory in `UltraErrorBoundary` |
| `no-plain-text-children` | error | Literal text that is dropped (`ultraReplaceChildren`, `UltraFragment`, `UltraActivity`), or markup after text in other builders, shown verbatim |
| `no-native-replace-children` | warn | `replaceChildren`, `innerHTML` or `outerHTML` assignment |
| `no-double-own` | error | Second `.own()` in one function |
| `no-manual-dom` | warn | `document.createElement` and friends, `append`, `appendChild`, `insertBefore`, `insertAdjacent*`; mounting on the root is allowed |
| `paint-naming` | warn | A trigger function not named `paint…` or `mount…` |
| `dollar-node-names` | warn | A node variable or paint / `onMount` parameter without `$` |
| `module-level-styles` | warn | `ultraStyles` inside a function |
| `no-store-writes` | warn | `.set` or an imported `setX` from a store file, used outside one |
| `listener-needs-cleanup` | warn | `window` / `document` listener added in a function, never removed |
| `button-has-type` | warn | `<button>` in markup or JSX without `type` |
| `no-state-read-in-jsx` | warn | A state read in JSX that no `trigger` on the element keeps current |
| `no-react-props` | error | On a JSX element: `ref`, `defaultValue`, `defaultChecked`, `dangerouslySetInnerHTML`, `innerHTML`, `innerText`, `textContent`, `onDoubleClick`, camelCase SVG attributes |
| `no-markup-string-in-jsx` | error | An HTML string as a JSX child, which shows as text |

A trigger used as an effect (reacting to state without painting it) tends to
set off `trigger-requires-on-mount`, `pure-paint` and
`trigger-subscribes-read-state`. Mention this when reporting those counts.

Not linted, so still review by hand: mounting stateful components once, and
nodes removed without disposal (`remove()`, `removeChild`).

In a monorepo or a mixed app, keep the `files` glob to ultra-light-js code: a
`.tsx` file with no framework import would otherwise be checked. A JSX spread
(`{...props}`) silences `trigger-requires-on-mount` and `button-has-type` on that
element.

The naming rules (`paint-naming`, `dollar-node-names`) usually dominate the
counts in a project written before them; say that they are renames, not bugs.

The rules live in the library's repo (`eslint/plugin.js`). When an idiom in
`SKILL.md` or `PATTERNS.md` changes, change the matching rule there, with its
test and a changeset, and update this table in the same change.
