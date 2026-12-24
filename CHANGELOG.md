# ultra-light-js

## 1.13.0

### Minor Changes

- bb5498c: Add `ultraSelector(source)`, a keyed selector that notifies only the previous and the new key.

  Creating elements is faster and uses less memory: props that are absent no longer allocate anything.
  A non-function returned by `triggerFunction` or `onMount` is now ignored by every builder, as it already was in JSX.

## 1.12.0

### Minor Changes

- f9f00f7: Ship an agent skill in `skills/ultra-light-js` that teaches coding agents how to use the library. Install it with `npx skills sync`, or `npx skills add EvilPrime98/ultra-light-js`.

## 1.11.0

### Minor Changes

- e5d286b: Add `runOnMount` to `trigger` entries. When `true`, `triggerFunction` also runs once on mount, so it need not be repeated in `onMount`. A cleanup returned by the mount run is called before the first firing. The default is `false`.

  The ESLint rules `trigger-requires-on-mount` and `named-trigger-function` accept triggers with `runOnMount: true`.

### Patch Changes

- 80e9b93: Accept a function for `className`, `class` and `style` on HTML, SVG and custom elements in JSX types (#68). The runtime already bound it; only the type check failed.
- 972ef4d: Fix `ultraStyles` reading the contents of an unquoted `url()` as CSS (#62).

  - Dotted text before a `{`, as in an unquoted SVG data URL, is no longer renamed.
  - `/*` inside the URL no longer leaves the classes after it unscoped.

## 1.10.0

### Minor Changes

- ece2f6c: Add `ultra-light-js/eslint`: an ESLint flat-config plugin, also usable as an oxlint JS plugin, with 30 rules for the library's component idiom.

## 1.9.0

### Minor Changes

- 4aa1412: Add reactive bindings to JSX and the `ultraEffect`, `ultraList` and `ultraDispose` exports.

  - A function child or attribute value in JSX (`{() => count()}`) updates when the states it reads change.
  - Cleanup of nodes is centralised in `ultraDispose`.
  - `UltraLink` no longer intercepts modified, non-primary, `target` or cross-origin clicks.
  - `matchRoute` decodes URI-encoded route params.
  - The undocumented `hasCleanup` export is removed from `types`.

- 2af86b1: Typed `eventHandler`, `trigger` and `onMount` props.

  - Each handler receives the event class for its key, with `e.currentTarget` narrowed to the rendered element, so `e.currentTarget.value` needs no assertion. `trigger` and `onMount` receive the same element type. `e.target` stays `EventTarget | null`.
  - The element type comes from `component` (the first tag of an HTML string literal, or the type of a passed element), else `HTMLElement`. Override it with `UltraComponent<string, HTMLInputElement>(...)`. `UltraLink` uses `HTMLAnchorElement`.
  - New exported types: `UltraEventHandlers`, `UltraEventListener`, `UltraTypedEvent`, `UltraElementOf`, `UltraElementFromHTML`. `UltraElementProps` is now generic.

  Type-level compatibility: handlers typed against `Event` are still accepted. Code that reads a handler out of `UltraElementProps['eventHandler']` and passes it to `addEventListener` now needs a cast. Type-checking requires TypeScript 5.4 or later (`NoInfer`).

### Patch Changes

- 54780d5: Fix `ultraStyles` renaming text that is not a class selector (#62).

  - `.card` no longer corrupts `.card--on`, and `.btn` no longer corrupts `.btn-primary`.
  - Strings, comments, `url()`, `@import`, `@namespace` and declaration values are left as written.
  - `ultraStyles` and `ultraStyles2` inject into every `Document` that uses the same CSS, not only the first.
  - Both add one `<style>` element per call, so injection time no longer grows with the square of the number of calls. Only the first element has the id `ultra-styles`.
  - Escaped and non-ASCII class names work, keyed by the unescaped name (`.md\:flex` is `md:flex`).
  - The Vite plugin emits less JavaScript per extracted class.
  - Console warnings and error messages are shorter. The text of some thrown errors changed (`ultraCompState`, `ultraPortal`).

  The generated CSS and the returned keys change for the affected inputs. The browser bundle size is about the same (within 10 B min+gzip).

- 5a69264: Improve the `parseHTMLString` parse cache (#32).

  - Markup with `id`, `data-id`, inline handlers, form controls or custom elements is now cached too.
  - A copy is stored only when the same string is parsed a second time, so markup that never repeats costs less.
  - The cache holds up to 256 strings of up to 1024 characters per document (was 64 of 256).

## 1.8.0

### Minor Changes

- dc39d31: Add JSX/TSX support through the automatic runtime (`ultra-light-js/jsx-runtime` and `ultra-light-js/jsx-dev-runtime`).

### Patch Changes

- 041743c: Create camelCase SVG tags such as `clipPath`, `linearGradient` and `feBlend` in the SVG namespace when parsed from an HTML string. `desc`, `foreignObject`, `metadata` and `textPath` are now treated as SVG tags too, from strings and in JSX.

## 1.7.0

### Minor Changes

- d29d08e: Add the `ultra-light-js/vite` plugin, which extracts static `ultraStyles` calls into virtual CSS modules. Vite 7+ is an optional peer dependency.

## 1.6.3

### Patch Changes

- cf76cb5: perf: cache parsed markup per document in `parseHTMLString` and memoize frozen objects by identity in `ultraStyles2`.

## 1.6.2

### Patch Changes

- f0b8605: Performance: `ultraStyles` no longer rescans and rewrites the whole `#ultra-styles` stylesheet on every new CSS string (about 6x faster injection under happy-dom). Adds hot-path benchmarks and a min+gzip size budget check in CI. No public API change.

## 1.6.1

### Patch Changes

- e360f28: Fixed `dist/ultra-light.js`'s relative import of `./types` missing the file extension, which broke Node's native ESM resolution (`ERR_MODULE_NOT_FOUND`) for any consumer not going through a bundler's permissive resolver (plain `node`, Vitest with the default externalized `node_modules` handling, Jest-ESM, ts-node ESM, Deno via npm specifier). Bundler-based consumers (Vite, webpack, esbuild, rollup) were unaffected and remain unaffected. The public API and `exports` map are unchanged.

## 1.6.0

### Minor Changes

- 2e18e52: `parseHTMLString` no longer normalizes whitespace before parsing. It previously
  ran `.trim().replace(/\n/g, '').replace(/\s{2,}/g, ' ')` on every call, which
  corrupted whitespace-significant content — `<pre>` and `<textarea>` bodies lost
  their indentation and newlines, and a newline between two words in a text node
  (`foo\nbar`) was stripped with no replacement, welding them into `foobar`. The
  string is now only trimmed at the ends so `TAG_REGEX` still matches sources with
  leading whitespace; everything else is left to the native HTML parser, which
  already discards insignificant whitespace and keeps the significant kind.

  This also removes two full-string `.replace()` scans and their intermediate
  allocations from the hottest path in the library — every component factory funnels
  through `parseHTMLString`.

  Observable change: consumers that relied on the old collapsing (for example
  authored multi-line templates compared against `textContent`) will see the
  original whitespace preserved instead of collapsed. The public signature is
  unchanged.

### Patch Changes

- 155435c: `parseHTMLString` now reuses a per-`Document` `<template>` / `<svg>` parse host instead of allocating a fresh one on every call, removing an element allocation from the library's hottest path. The public signature is unchanged and every call site that adopts the result via `appendChild` / `replaceChildren` behaves exactly as before. Multi-document callers (e.g. `happy-dom`) keep their own cached host via a `WeakMap`, so a detached document and its host are collected together.

  One observable nuance: the returned node is now fully detached (`parentNode === null`) the moment `parseHTMLString` returns, rather than still being parented to a throwaway host until the caller adopts it.

## 1.5.0

### Minor Changes

- 9447d49: Add `ultraReplaceChildren(parent, ...newChildren)`, a safe drop-in for native `Element.replaceChildren()` that invokes `_cleanup` on any outgoing `UltraLightElement` child before replacing, so event listeners, trigger subscriptions, and `onMount`-returned cleanups don't leak. Plain children without `_cleanup` are skipped, not touched.
- a20b57e: `UltraTrigger.triggerFunction` may now optionally return a cleanup function, the same way `onMount` does. If returned, it runs before the _next_ firing of that trigger entry (tearing down whatever the previous firing set up) and, if one is still pending, on component teardown as well — shared across every subscriber on that trigger entry. Existing `triggerFunction`s that return nothing continue to work unchanged.

## 1.4.0

### Minor Changes

- a49bfb4: Add `UltraErrorBoundary` component. Wraps one or more zero-arg component factories in a try/catch, rendering `fallback` (which receives the caught error) instead of the batch if any factory throws. A single factory's result is returned directly; multiple factories are combined with `UltraFragment` when they all succeed. Synchronous only — rejected promises from async factories are not caught.

## 1.3.2

### Patch Changes

- a6defb1: `UltraLink` now attaches the `eventHandler` prop (including any `click` handler) before registering its internal navigation click handler, so a consumer-supplied `click` handler always runs before ultra-navigation is triggered. Previously the internal handler was registered first, so navigation could already be underway by the time the consumer's handler ran.

## 1.3.1

### Patch Changes

- cf39306: `UltraCompStateResult<T>` now correctly types comp methods that take no extra arguments (e.g. `(comp) => void`) as `() => R` instead of `<A>(arg: A) => R`. Previously, parameter-count leniency in function-type assignability let zero-arg handlers accidentally match the generic single-arg branch, forcing a spurious required argument and breaking `tsc --strict` assignment against hand-written interfaces that correctly declare them as zero-arg. Fixed arity discrimination now checks the extracted argument tuple before deciding between the zero-arg, fixed-arg, generic-arg, and multi-arg cases; the existing generic-argument-preservation behavior from the previous fix is unchanged.

## 1.3.0

### Minor Changes

- d054aa6: Add a global IIFE build (`dist/ultra-light.global.js`, exposed as `window.UltraLight`) and wire up the `unpkg`/`jsdelivr` `package.json` fields so the library can be consumed directly via `<script>` tag from a CDN, without a bundler.

## 1.2.0

### Minor Changes

- c42eacd: `UltraLink` now accepts the same shared element props as `UltraComponent` and `UltraActivity` — `eventHandler`, `attributes`, `styles`, `trigger`, `onMount`, and `cleanup` — applied to the underlying anchor element. `UltraComponent`, `UltraActivity`, and `UltraLink` now share this prop shape and its application logic through a new exported `UltraElementProps` type, instead of each declaring its own ad-hoc superset/subset.

  As part of this, `UltraActivity`'s `onMount` callbacks now respect `ultraScope` disposal the same way `UltraComponent`'s already did (a pending callback is skipped if its owning scope is disposed before the next frame).

## 1.1.2

### Patch Changes

- 936a38d: `UltraCompStateResult<T>` now preserves a comp method's generic type parameter instead of collapsing it into a union of every possible instantiation, so `ultraCompState({ ... })` methods whose return type depends on a generic argument (e.g. a keyed getter) type-check correctly at call sites and no longer require a type-safety-defeating cast.

## 1.1.1

### Patch Changes

- 6b68831: UltraRouter no longer constructs the `/*` wildcard component when a specific route matches, so the wildcard's `onMount` side effects don't run and its listeners can't leak on navigation. UltraComponent additionally skips pending `onMount` callbacks when its owning `ultraScope` is disposed before the next frame, and runs cleanups resolved by late async `onMount`s immediately.

## 1.1.0

### Minor Changes

- 3723828: Add `ultraScope`, an implicit owner scope that auto-registers `ultraState`/`ultraCompState` subscriptions made synchronously during its execution for disposal, so callers no longer need to manually collect unsubscribe functions into a `cleanup` array. `UltraRouter` now runs each route's `component` construction inside its own scope and disposes it on navigation or router cleanup.

## 1.0.18

### Patch Changes

- c8e6763: Fix npm publish readiness: add `engines`, `sideEffects`, `main` fallback, and `publishConfig` to `package.json`; migrate package manager from npm to pnpm; add CI and Changesets-based release workflows; fix `eslint.config.mjs` using the non-existent `tseslint.defineConfig` API; eliminate unsafe `any` usage across source and tests for full lint compliance. No public API or runtime behavior changes.
