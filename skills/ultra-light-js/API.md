# API reference

The core is `src/ultra-light.ts` plus `src/types.ts`. The JSX runtime
(`ultra-light-js/jsx-runtime`, `/jsx-dev-runtime`) and the optional Vite plugin
(`ultra-light-js/vite`) are separate entry points.

## Exports

| Export | Purpose |
|---|---|
| `ultraState(initial, freeze?)` | `[get, set, subscribe]` tuple (authoritative, even though `types.d.ts` also declares a `getValue`/`setValue` interface). `set` no-ops if the new value `===` the old one for non-objects; objects and `null` always notify. |
| `ultraSelector(source)` (1.13.0+) | `source()` returns the selected key. `selected(key)` is a subscriber for that key, for `trigger` and `mode.subscriber`; only the previous and the new key are called, with `true` for the new one. Not called on subscribe. |
| `ultraCompState(obj, freeze?)` | Turns a plain object into `{ key: {get,set,subscribe} }`; functions in `obj` become methods called as `fn(compState, ...args)`. |
| `ultraEffect(fn)` (1.9.0+) | Runs `fn` now and after each change of an `ultraState` (or store entry) it read. Returns a stop function; inside `ultraScope` it is stopped with the scope. Errors are logged. |
| `ultraList(parent, items, key, render)` (1.9.0+) | Keeps `parent`'s children in step with `items()`, reusing the node of each key and disposing removed ones. `render` runs once per new key, so a changed item under the same key is not rebuilt. Returns a stop function. |
| `ultraDispose(node)` (1.9.0+) | Runs the cleanups of `node` and everything below it. Safe to call twice. Does not remove the node. |
| `ultraScope(fn)` | Runs `fn`, captures every synchronous `subscribe()` made inside it, returns `[result, disposeAll]`. `UltraRouter` uses it per route. |
| `UltraContext(initial, name?)` | Scoped context. `.own(rootNode)` sets the owner **once** (throws the second time). `.get/.set/.subscribe` take the calling node and are blocked (warn + no-op, or `"undefined"` for `get`) if it isn't a descendant of the owner. |
| `UltraComponent(props)` | One element from `component` (HTML string, element or fragment) + shared props. |
| `UltraActivity(props)` | Shared props plus `mode: { state, subscriber }` and `type: 'display'\|'visibility'` (default `'display'`). Toggles the element, or each child of a fragment, at creation and on every `subscriber` fire. Showing restores the authored `display` (1.9.0+). Never unmounts. |
| `UltraFragment(...children)` | `DocumentFragment` from several children; `null` entries are skipped. |
| `UltraLink(props)` | SPA `<a>`: shared props plus `href` and `viewTransition`. Modified, non-primary, `target` and cross-origin clicks are left to the browser (before 1.9.0, only Ctrl/Meta). Skips navigation when already on `href`. |
| `UltraRouter(...routes)` | `{ path, component }[]` → container div. `'/arc/:id'` calls `component({ id })`, URI-decoded since 1.9.0; `'/*'` is the wildcard. Each route runs in its own `ultraScope`, torn down on navigation. |
| `ultraNavigate({ href, viewTransition? })` | Imperative navigation (pushState, scroll to top, `popstate`). |
| `ultraStyles(cssString, doc?)` | Scoped CSS → `{ className: hashedName }`. Only class selectors are renamed; escaped names are keyed unescaped (`.md\:flex` is `styles['md:flex']`). Cached by content hash per document; each new string adds a `<style>`, and only the first has id `ultra-styles`. |
| `ultraStyles2(cssObject, doc?)` | Same from `{ name: CSSProperties }` (camelCase). `Object.freeze` the object to skip re-hashing. |
| `ultraQuery()` | `{ fetch(key, fetcher, staleTime?), isFetching, hasError, error, cache, invalidateCache, subscribeToCache, subscribeToFetching, subscribeToHasError, subscribeToError }`. `isFetching`, `hasError`, `error` and `cache` are getters: call them. Concurrent fetches of a key are de-duplicated; default `staleTime` is 5 minutes. `fetch` resolves to `{ hasError, isFetching, data }`; errors are captured into state, not thrown. |
| `ultraQueryParams()` | `location.search` as a plain object. |
| `ultraReplaceChildren(parent, ...children)` | `replaceChildren` that first disposes each outgoing node and its subtree; a node passed back in is kept. Strings are parsed as HTML (first element only); one that doesn't start with a tag is dropped. `null`/`undefined` skipped. |
| `UltraErrorBoundary({ factories, fallback })` | Runs one factory, or an array combined via `UltraFragment`, in try/catch; returns `fallback(error)` on a throw. Synchronous only. |
| `ultraPortal(app, portal)` | Inserts `portal` right after `app` (selector or element). Throws if either can't be resolved. |
| `parseHTMLString(input, doc?)` | String → first element (SVG tags, camelCase ones such as `clipPath` included since 1.8.0, get the SVG namespace); non-strings pass through; `null` if the string is empty or doesn't start with a tag. Markup up to 1,024 characters is cached once parsed twice, then cloned. |

## `UltraElementProps` (Component, Activity, Link)

```ts
{
  eventHandler?: UltraEventHandlers<T>;   // T is the rendered element
  attributes?: Partial<Record<string, string>>;
  styles?: Partial<CSSStyleDeclaration>;
  className?: string[];  // empty strings are skipped
  children?: (string | HTMLElement | DocumentFragment | Node | null)[];
  trigger?: { subscriber: Sub | Sub[]; triggerFunction: (node: T) => void | CleanupFn; defer?: boolean; runOnMount?: boolean }[];
  onMount?: ((node: T) => void | CleanupFn | Promise<void | CleanupFn>)[];
  cleanup?: (() => void | Promise<void>)[];
}
```

- A string in `UltraComponent` or `UltraLink` `children` is text unless it
  starts with a tag; markup with several roots keeps them all (1.9.0+).
- Order inside a builder: children appended, then handlers, attributes, styles,
  classes, `onMount`, triggers and cleanup, then component-specific wiring.
- A cleanup returned by `triggerFunction` runs before its next firing and on
  teardown. `defer: true` delays the callback by one animation frame.
- Every builder ignores a non-function returned by `triggerFunction` or
  `onMount` (before 1.13.0, only JSX did).
- `runOnMount: true` (1.11.0+) also runs `triggerFunction` once on mount, after
  the `onMount` callbacks. A cleanup that run returns is called before the first
  firing. The run is skipped if the node is torn down first.
- `onMount` runs on `requestAnimationFrame` and may be async. If the owning scope
  is disposed first, a pending callback is skipped, and a cleanup that resolves
  afterwards runs immediately.
- `UltraActivity` applies `mode` after shared props, so it wins over
  `styles.display` and `styles.visibility`.
- On `UltraLink`, your `eventHandler.click` runs before the navigation handler and
  cannot cancel it.
- Teardown is `node._cleanup()` or `ultraDispose(node)`: the node's own cleanups,
  then those of everything below it, each once. A node passed as `component`
  keeps its earlier cleanup (1.9.0+).

## JSX / TSX (1.8.0+)

An automatic runtime: each tag is built with `UltraComponent` and evaluates to a
real DOM node, once. The package is ESM-only.

```jsonc
// tsconfig.json
{ "compilerOptions": { "jsx": "react-jsx", "jsxImportSource": "ultra-light-js" } }
```

For `.jsx` files under Vite, set
`esbuild: { jsx: 'automatic', jsxImportSource: 'ultra-light-js' }`.

```tsx
const paintCount = ($h1: HTMLHeadingElement) => { $h1.textContent = String(count()); };

<h1 trigger={[{ subscriber: subscribeCount, triggerFunction: paintCount, runOnMount: true }]} />
<button type="button" onClick={() => setCount(count() + 1)}>+1</button>
```

| Prop on an element | Behavior |
|---|---|
| `on<Event>` | Listener; the event is the name minus `on`, lowercased (`onKeydown`, `onDblclick`). Strings are ignored. |
| `className` / `class` | Space-separated string or array; both are merged. |
| `style` | Object or attribute string. |
| function value (1.9.0+) | On an element, any prop except `on*`, `trigger`, `onMount` and `cleanup` given a function is a binding: the attribute is rewritten when the states it reads change. A bound `className`, `class` or `style` returns a string, `null` or `undefined`, not an array or object; TypeScript accepts it since 1.11.0. |
| `trigger`, `onMount`, `cleanup` | As in `UltraComponent`, with the node typed as that element. A non-function returned by a trigger or `onMount` is ignored. |
| anything else | Attribute. `false`, `null` and `undefined` omit it (`aria-*` and `data-*` write `"false"`). `value`, `checked`, `selected`, `muted` also set the DOM property. `htmlFor` becomes `for`. Non-primitives are dropped with a warning. `key` is ignored. |

- Children: strings and numbers become text nodes, arrays are flattened, `null`,
  `undefined` and booleans render nothing.
- A function child (1.9.0+) is a bound text node: `{() => count()}`, or the
  getter itself, `{count}`. It returns text, not nodes; use `ultraList` for rows.
- Function components receive their props as written.
- `<>…</>` is a `DocumentFragment` whose `_cleanup` disposes its children, although
  it is typed as `UltraLightElement`.
- `<UltraLink href="/a">`, `<UltraActivity component={<div />} mode={mode}>` and
  `<UltraComponent component="<p></p>">` accept text and `class`. Their other
  props are not bound.
- `<UltraRouter routes={[{ path: '/', component: () => <Home /> }]} />`.
- `UltraErrorBoundary` takes `factories`, not children:
  `factories={() => <Risky />}`.
- SVG is recognised by tag name; `<a>` is always the HTML anchor.

## Vite plugin (1.7.0+, Vite 7+)

`ultraStylesPlugin()` from `ultra-light-js/vite` turns static `ultraStyles` calls
into virtual CSS modules, so their CSS is bundled into files instead of injected
at runtime. It takes no options, and calling code does not change.

The entry point is ESM-only: name the config `vite.config.mts` unless
`package.json` has `"type": "module"`, or Vite fails to load it.

```ts
// vite.config.mts
import { defineConfig } from 'vite';
import { ultraStylesPlugin } from 'ultra-light-js/vite';

export default defineConfig({ plugins: [ultraStylesPlugin()] });
```

- Extracted: `ultraStyles` imported from `ultra-light-js` (renamed and namespace
  imports included) with a string or template literal. `${...}` and variables
  must resolve to string or number `const`s **in the same file**. Arithmetic is
  not evaluated: interpolate the constants and compute in CSS,
  `calc(${X}% - 2 * ${R}%)`.
- Left on the runtime path, with a build warning naming file and line: runtime
  values, `let`/`var`, parameters, imported constants, expressions such as `${A - B}`, a
  `document` argument, an
  `@import` of a local file, CSS Vite cannot process, `css.transformer:
  'lightningcss'`, `css.modules: false`, or a `localsConvention` that maps two
  class names to one key.
- `ultraStyles2` is never extracted.
- Class names differ and follow `css.modules`; ids and `@keyframes` stay global.
- CSS loads with its module, in import order, not on the first call, so the
  cascade against other stylesheets can change.
- Relative `url()`s resolve from the source file and are hashed and bundled; a
  missing file fails the build.
- `:global()`, `@value` and `composes` work here but not at runtime, and
  `@font-palette-values` rules are removed.

## TypeScript

Typed props need 1.9.0+ and TypeScript 5.4+.

- The element type comes from `component`: the first tag of a string literal, or
  the type of a passed element, else `HTMLElement`. Paint, `onMount` and
  `e.currentTarget` have that type, so `e.currentTarget.value` needs no cast.
  Override with `UltraComponent<string, HTMLInputElement>(…)`. `UltraLink` uses
  `HTMLAnchorElement`.
- Each `eventHandler` key gets its event class (`keydown` → `KeyboardEvent`).
  `e.target` stays `EventTarget | null`.
- A wrapper such as `U` keeps these types only if it is generic (see
  `PATTERNS.md`).
- Before 1.9.0, handlers receive `Event` and builder nodes are `HTMLElement`:
  cast inside.
- Builders return `UltraLightElement`; cast when a specific element is needed.
- Type a store with an interface of `IUltraCompStateStateful<T>` entries and
  method signatures without the leading `store` argument (see `PATTERNS.md`).

## Where to look for more

- In a consuming project: `node_modules/ultra-light-js/README.md` (examples),
  `dist/ultra-light.js` and `dist/types.d.ts`.
- In the library repo: `src/`, and `src/tests/*.spec.ts` as usage examples.
