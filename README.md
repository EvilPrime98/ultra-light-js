# Ultra Light Framework

[![CI](https://github.com/EvilPrime98/ultra-light-js/actions/workflows/ci.yml/badge.svg)](https://github.com/EvilPrime98/ultra-light-js/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/ultra-light-js.svg)](https://www.npmjs.com/package/ultra-light-js)

An ultra-lightweight and reactive mini framework for modern web development, with zero dependencies.

## Features

- **Reactive State Management**
- **SPA Router**
- **Component System**
- **Scoped CSS**
- **Context API**
- **Zero dependencies**
- **Ultra lightweight** - About 5KB minified and gzipped
- **TypeScript** - Fully typed

## Installation

```bash
npm install ultra-light-js
# or
pnpm add ultra-light-js
```

Or via CDN, without a bundler:

```html
<script src="https://unpkg.com/ultra-light-js"></script>
<script>
  const { ultraState, UltraComponent } = UltraLight;
</script>
```

## Quick Start
```javascript
import { ultraState, UltraComponent } from 'ultra-light-js';

function Counter(){

  //create a state
  const [getCount, setCount, subscribe] = ultraState(0);

  //this function will execute when the state changes, and by default
  //it receives a reference to the trigger owner as the first argument.
  //this allows for granular DOM manipulation
  function onIncrement(
    $h1
  ){
    $h1.innerHTML = `Counter:${getCount()}`;
  }

  return UltraComponent({
    
    component: '<div></div>', //this is the root node. It accepts children in plain HTML
    
    children: [
      
      UltraComponent({
        component: `<h1>Counter:${getCount()}</h1>`,
        trigger: [ //this is where the magic happens! when the subscriber state changes, the trigger function is executed
          { subscriber: subscribe, triggerFunction: onIncrement}
        ]
      }),

      UltraComponent({
        component: '<button>Increment</button>',
        eventHandler: { click: () => setCount(getCount() + 1) }
      }) 

    ]

  });

}

```

## Development

This is a work in progress. The API will change frequently. Contributions are welcome! Please open an issue or PR.

### Testing & coverage

```bash
pnpm run test           # run the suite
pnpm run test:coverage  # run the suite with a coverage report + gate
```

Coverage is enforced. `vitest.config.ts` sets a mandatory floor —
statements 90%, branches 85%, functions 90%, lines 90% — and CI (`ci.yml`,
`release.yml`) runs `pnpm run test:coverage`, so a change that drops below any
threshold fails the build. Treat the floor as a ratchet: raise it as the suite
improves, never lower it. New code paths ship with tests.

`pnpm run test:coverage` writes an HTML report to `coverage/` and a
machine-readable `coverage/coverage-summary.json` for tooling.

### Benchmarks

```bash
pnpm run bench          # run the Vitest bench suite once
```

`src/tests/parse-html-string.bench.ts` measures `parseHTMLString`, the
string-to-DOM primitive every factory funnels through. It runs under
`happy-dom`, so the numbers are only meaningful as a **relative** before/after
comparison of JS-side overhead — not as browser parity. CI runs `pnpm run
bench` as a non-blocking job (`ci.yml`); a bench delta never fails a build.
`src/tests/jsx.bench.tsx` compares `jsx` with hand-written `UltraComponent` calls
that build the same DOM.

`pnpm run bench:browser` runs in a real Chromium and compares vanilla DOM code,
`UltraComponent`, a row template with `ultraSelector`, JSX and Solid 2: timings, JS heap
and bundle size. It fails when they do not build the same DOM. `pnpm run bench:solid`
runs the same in the installed Chrome. Set `CHROME_PATH` to use another one.


## API

### ultraState(initialValue)

Creates a reactive state.
```javascript
const [getValue, setValue, subscribe] = ultraState(0);

// Get value
console.log(getValue()); // 0

// Set value
setValue(5);

// Subscribe to changes
const unsubscribe = subscribe((newValue) => {
  console.log('New value:', newValue);
});

// Unsubscribe
unsubscribe();
```

### ultraScope(fn)

Runs `fn` inside an implicit owner scope: any `ultraState`/`ultraCompState` subscription made synchronously during `fn`'s execution is auto-registered for disposal, so you don't have to manually collect and thread unsubscribe functions through a `cleanup` array. `UltraRouter` uses this internally to dispose route-scoped subscriptions on navigation, but it's also exported for apps that mount components outside the router and want the same guarantee.

```javascript
const [items, setItems, subscribeItems] = ultraState([]);

const [result, disposeScope] = ultraScope(() => {
  // any subscription made synchronously here is auto-registered
  subscribeItems((value) => console.log('items changed:', value));
  return 'some result';
});

// later, tear down every subscription made inside the scope at once
disposeScope();
```

Only subscriptions made **synchronously** inside `fn` are captured — anything subscribed after an `await`, inside an event handler, or in a `setTimeout` runs with no active scope and still needs explicit `cleanup`/`trigger` wiring.

### ultraSelector(source)

A keyed selector (1.13.0+), for "which row is selected". When every row subscribes to
the selection state, one change runs every row. `ultraSelector` reads `source` once per
change and notifies only the previous key and the new key.

```javascript
const [getSel, setSel] = ultraState(0);
const selected = ultraSelector(getSel);

const Row = (id) => UltraComponent({
  component: '<li></li>',
  trigger: [{
    subscriber: selected(id),   // a subscriber for this key only
    triggerFunction: node => { node.classList.toggle('sel', getSel() === id); }
  }]
});
```

The callback of `selected(id)` receives `true` when `id` is now selected. Like a state
subscriber, it does not run on subscribe: add `runOnMount: true` if a row can be
built while it is already selected.

### ultraCompState(initialComp)

Creates a composite stateful object. Each key becomes a reactive state with `get`, `set`, and `subscribe`. Functions receive the composite state object as the first argument, allowing methods to access other state values.

```javascript
const store = ultraCompState({
  count: 0,
  name: 'John',
  // functions become methods on the store
  increment: (state) => state.count.set(state.count.get() + 1),
  reset: (state) => {
    state.count.set(0);
    state.name.set('John');
  }
});

// Access state
store.count.get();       // 0
store.count.set(5);
store.count.subscribe((v) => console.log(v));

// Call methods
store.increment();
store.reset();
```

### UltraContext(initialValue, displayName?)

Creates a scoped context that can be owned by a specific DOM node. All methods require the calling node as the first argument. If the node is not a descendant of the owner, the operation is blocked.

```javascript
const ThemeContext = UltraContext('light', 'ThemeContext');

// Assign an owner node (can only be set once)
ThemeContext.own(myRootNode);

// Set value (requires caller node to be inside owner)
ThemeContext.set(myNode, 'dark');

// Get value
console.log(ThemeContext.get(myNode)); // 'dark'

// Subscribe
const unsub = ThemeContext.subscribe(myNode, (theme) => {
  console.log('Theme changed:', theme);
});
unsub(); // unsubscribe
```

### ultraStyles(cssString)

Creates automatically scoped styles. Returns a map of original class names to hashed class names.

Only class names in selectors are renamed, including nested rules, at-rule blocks and `@scope`. Strings, comments, `url()` and declaration values stay as written. Escaped and non-ASCII names are keyed by the unescaped name: `.md\:flex` is `styles['md:flex']`.

It is not a full CSS module: ids and `@keyframes` names stay global, and `:global()`, `@value` and `composes` are not supported.

Each new CSS string adds its own `<style>` element to the document, in call order. Only the first has the id `ultra-styles`.
```javascript
const styles = ultraStyles(`
  .container {
    padding: 20px;
    background: white;
  }
  .title {
    color: blue;
    font-size: 24px;
  }
`);

// Use scoped classes
const Component = `<div class="${styles.container}">
  <h1 class="${styles.title}">Title</h1>
</div>`;
```

### Vite plugin: `ultraStyles` as CSS files

The optional `ultra-light-js/vite` plugin turns static `ultraStyles` calls into virtual CSS modules, so their CSS goes through Vite's CSS pipeline and is bundled into cacheable files instead of being injected at runtime. It needs Vite 7 or later and has no options.

```javascript
// vite.config.js
import { defineConfig } from 'vite';
import { ultraStylesPlugin } from 'ultra-light-js/vite';

export default defineConfig({
  plugins: [ultraStylesPlugin()],
});
```

Your code does not change: each call still returns an object keyed by your original class names.

**Extracted:** calls to `ultraStyles` imported from `ultra-light-js` (renamed and namespace imports included) whose CSS is a string or template literal. `${...}` and variables must resolve to string or number `const`s in the same file.

**Left on the runtime path**, with a build warning naming the file and line:

- CSS that depends on runtime values, `let`/`var`, parameters or imported constants.
- Calls that pass the `document` argument.
- CSS with an `@import` of a local file, or CSS that Vite cannot process.
- All calls when `css.transformer` is `'lightningcss'` or `css.modules` is `false`.
- Calls where `css.modules.localsConvention` maps two class names to the same key.

`ultraStyles2` is never extracted.

**Differences from the runtime:**

- Generated class names differ, and follow your `css.modules` settings. Ids and `@keyframes` names stay global, as at runtime.
- CSS loads when its module loads, not on the first call, and its order follows import order. The cascade against other stylesheets can differ.
- Relative `url()`s resolve from the source file and are hashed and bundled. A missing file fails the build.
- `:global()`, `@value` and `composes` work as in CSS modules. The runtime does not support them.
- As in any Vite CSS module, `@font-palette-values` rules are removed.

### ultraStyles2(cssObject, document?)

Like `ultraStyles`, but takes a CSS-in-JS object (camelCase properties) instead of a CSS string. Returns a map of original keys to hashed class names.
```javascript
const styles = ultraStyles2({
  container: { display: 'flex' },
  title: { fontSize: '1rem', color: 'blue' }
});

const Component = `<div class="${styles.container}">
  <h1 class="${styles.title}">Title</h1>
</div>`;
```

### ultraQueryParams()

Gets URL search parameters as a plain object.
```javascript
// URL: ?name=John&age=30
const params = ultraQueryParams();
console.log(params); // { name: 'John', age: '30' }
```

### ultraQuery()

Creates a fetcher with built-in caching, request de-duplication, and stale-time invalidation.
```javascript
const { fetch, isFetching, hasError, cache, invalidateCache, subscribeToCache } = ultraQuery();

const result = await fetch('user-1', () => window.fetch(`/api/users/1`).then(r => r.json()), 60 * 1000);
// result.data, result.isFetching(), result.hasError()

// Concurrent calls with the same key are de-duplicated, and results are cached
// until manually invalidated or the staleTime (ms, default 5 minutes) elapses.
invalidateCache('user-1');

subscribeToCache(() => console.log('cache changed:', cache()));
```

### UltraRouter(...routes)

Creates a router for SPA navigation.
```javascript
import { UltraRouter, UltraLink } from 'ultra-light-js';

const Home = () => '<div><h1>Home</h1></div>';
const About = () => '<div><h1>About</h1></div>';
const User = (params) => `<div><h1>User: ${params.id}</h1></div>`;

const router = UltraRouter(
  { path: '/', component: Home },
  { path: '/about', component: About },
  { path: '/user/:id', component: User },
  { path: '/*', component: () => '<h1>404 Not Found</h1>' }
);

document.body.appendChild(router);
```

Each route's `component` function is run inside its own [`ultraScope`](#ultrascopefn), so any `ultraState`/`ultraCompState` subscription made synchronously inside it is automatically disposed on navigation or when the router is cleaned up — no need to manually collect and pass those subscriptions into a `cleanup` array.

### UltraLink(props)

Creates SPA navigation links. Ctrl/Meta+click opens in a new tab normally. Shares the same props as `UltraComponent` (`eventHandler`, `attributes`, `styles`, `className`, `children`, `trigger`, `onMount`, `cleanup`), applied to the underlying anchor element, plus `href` and `viewTransition`.
```javascript
const link = UltraLink({
  href: '/about',
  children: ['<span>Go to About</span>'],

  // viewTransition uses the View Transition API when available
  viewTransition: true,

  // Same shared props as UltraComponent
  eventHandler: {
    mouseenter: () => console.log('hovered')
  },
  className: ['nav-link']
});
```

### ultraNavigate({ href, viewTransition? })

Navigates programmatically within a `UltraRouter` context (pushes history state, scrolls to top, dispatches `popstate`). Use this when you need to navigate outside of a click handler, e.g. `UltraLink` uses it internally.
```javascript
ultraNavigate({ href: '/dashboard' });

// Use the View Transition API when available, falling back to a direct
// navigation otherwise.
ultraNavigate({ href: '/dashboard', viewTransition: true });
```

### UltraComponent(props)

Creates a component with event handlers, styles, class names, children, reactive triggers, lifecycle hooks, and cleanup.

```javascript
const Button = UltraComponent({
  component: '<button>Click me</button>',

  // Event handlers - object with event names as keys
  eventHandler: {
    click: () => alert('Clicked!'),
    mouseenter: () => console.log('hovered')
  },

  // Inline styles
  styles: {
    backgroundColor: 'blue',
    color: 'white'
  },

  // CSS class names to add
  className: ['btn', 'btn-primary'],

  // Child elements (strings, HTMLElements, or null for conditional rendering)
  children: ['<span>Icon</span>', null],

  // Reactive triggers - run when state changes
  trigger: [{
    subscriber: subscribe,
    triggerFunction: (node) => {
      node.querySelector('#count').textContent = getCount();
    },
    defer: false, // set true to defer to next animation frame
    runOnMount: false // set true to also run once on mount
  }],

  // A triggerFunction may optionally return a cleanup function, the same
  // way onMount does. It runs before the *next* firing (tearing down
  // whatever the previous firing set up) and, if one is still pending,
  // on component teardown as well:
  //
  // trigger: [{
  //   subscriber: subscribe,
  //   triggerFunction: (node) => {
  //     const id = setInterval(() => node.classList.toggle('blink'), 500);
  //     return () => clearInterval(id);
  //   }
  // }],

  // Set runOnMount when the same function must run on mount and on every
  // change. Do not list it in onMount too, or it runs twice. A cleanup
  // returned by the mount run is called before the first firing:
  //
  // trigger: [{ subscriber: subscribe, triggerFunction: paint, runOnMount: true }],

  // Called immediately after mount (next animation frame)
  onMount: [(node) => node.focus()],

  // Cleanup functions called on component teardown
  cleanup: [() => clearInterval(myInterval)]
});
```

**Whitespace handling.** HTML strings passed to `component` / `children` are only
trimmed at the ends before parsing; whitespace inside the markup is left to the
browser's HTML parser. Insignificant whitespace between tags is dropped as usual,
and whitespace-significant content (`<pre>`, `<textarea>`) is preserved exactly as
authored. Earlier versions collapsed runs of whitespace and stripped newlines
outright, which could weld adjacent words together — that no longer happens.

**Typed event handlers.** Each key of `eventHandler` receives the event class that
`HTMLElementEventMap` associates with it (`click` gets a `PointerEvent`, `keydown` a
`KeyboardEvent`, ...), and `e.currentTarget` is narrowed to the element the component
renders. When `component` is an HTML string literal, the element type is read from its
first tag, so no annotation is needed:

```typescript
UltraComponent({
  component: '<input type="text" />',
  eventHandler: { input: (e) => setText(e.currentTarget.value) }
});
```

`component` given as an element uses that element's own type, `UltraActivity` behaves
the same way, and `UltraLink` handlers see an `HTMLAnchorElement`. Unknown tags and
strings that are not literals fall back to `HTMLElement`; pass the element type
explicitly to override it, as in `UltraComponent<string, HTMLInputElement>({ ... })`.
`e.target` is intentionally left as `EventTarget | null`, because for bubbling events it
can be a descendant rather than the element the handler is attached to. Handlers written
against the plain `Event` type and `EventListenerObject`s keep working unchanged.

The `node` passed to `trigger` and `onMount` callbacks has the same element type. A
handler annotation never changes that type. These types require TypeScript 5.4 or later.

### UltraActivity(props)

Shows or hides an element based on state. Shares the same props as `UltraComponent`, plus `mode` and `type`.

```javascript
const [isVisible, setVisible, subscribeVisible] = ultraState(true);

const ConditionalDiv = UltraActivity({
  component: '<div>Only visible when isVisible is true</div>',

  // mode controls visibility
  mode: {
    state: isVisible,               // getter function returning boolean
    subscriber: subscribeVisible    // or an array of subscribers
  },

  // 'display' (default) toggles display:none | ''
  // 'visibility' toggles visibility:hidden | visible
  type: 'display'
});
```

### UltraFragment(...children)

Groups multiple elements into a `DocumentFragment` without a wrapper node. Accepts `null` values for conditional rendering.
```javascript
const fragment = UltraFragment(
  '<div>Element 1</div>',
  someCondition ? '<div>Element 2</div>' : null,
  '<div>Element 3</div>'
);
```

### ultraReplaceChildren(parent, ...newChildren)

Replaces `parent`'s children the way native `Element.replaceChildren()` does, except any outgoing child that carries `_cleanup` (built with `UltraComponent`/`UltraActivity`/`UltraLink`, or manually assigned) has it invoked first, so event listeners, trigger subscriptions, and `onMount`-returned cleanups don't leak. Plain children without `_cleanup` are skipped, not touched.

Prefer this over calling `parent.replaceChildren(...)` directly whenever `parent` may contain `UltraLightElement` children — the native DOM API gives nothing else in the library a hook into node removal, so calling `.replaceChildren()` yourself on a parent holding library-built children means those children's cleanup is silently skipped unless you call `._cleanup()` on each outgoing node yourself first (which in turn means keeping a live reference to them at swap time, since `replaceChildren` doesn't hand back what it removed).
```javascript
const list = document.querySelector('#list');

// Safe: outgoing items' _cleanup (listeners, triggers, onMount cleanups) runs first
ultraReplaceChildren(list, ...newItems.map(item => UltraComponent({
  component: `<li>${item.label}</li>`,
  eventHandler: { click: () => selectItem(item.id) }
})));
```

### UltraErrorBoundary(props)

Wraps one or more zero-arg component factories in a try/catch, rendering `fallback` instead if any factory throws. A single factory's result is returned directly; multiple factories are combined with `UltraFragment` if they all succeed. Synchronous only — a rejected promise from an async factory is not caught.
```javascript
const Safe = UltraErrorBoundary({
  factories: () => UltraComponent({ component: riskyMarkup() }),
  fallback: (error) => UltraComponent({ component: `<div>Something went wrong: ${error}</div>` })
});
```

### ultraPortal(app, portal)

Inserts a component directly after a given application root element, outside of the normal component tree. Useful for modals, tooltips, or anything that needs to escape a parent's `overflow`/`z-index` stacking context. Throws if the app element or the portal content can't be resolved.
```javascript
// app: a CSS selector or an HTMLElement identifying the mount point
ultraPortal('#app', '<div class="modal">Hello from a portal</div>');
```

## JSX / TSX

ultra-light.js ships an automatic JSX runtime. A JSX expression evaluates to a real DOM
node, built with `UltraComponent`. There is no virtual DOM and no re-rendering: use
`trigger` for updates.

### Setup

TypeScript (`.tsx`), in `tsconfig.json`:
```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "ultra-light-js"
  }
}
```

Vite projects with `.jsx` files, in `vite.config.js`:
```javascript
export default defineConfig({
  esbuild: { jsx: 'automatic', jsxImportSource: 'ultra-light-js' }
});
```

### Usage

```jsx
import { ultraState } from 'ultra-light-js';

export function Counter() {
  const [getCount, setCount, subscribeToCount] = ultraState(0);

  return (
    <div className="counter">
      <h1 trigger={[{
        subscriber: subscribeToCount,
        triggerFunction: ($h1) => { $h1.textContent = String(getCount()); }
      }]}>{getCount()}</h1>
      <button onClick={() => setCount(getCount() + 1)}>Increase</button>
    </div>
  );
}

document.body.appendChild(<Counter />);
```

### Rules

- `{getCount()}` is evaluated once. To keep it current, pass a function (`{() => getCount()}`) or add a `trigger`.
- `on<Event>` props attach listeners. The event name is the prop without `on`, lowercased
  (`onKeydown`, `onDblclick`).
- `className` / `class` take a space separated string or an array. `style` takes an object or a string.
- `trigger`, `onMount` and `cleanup` work as in `UltraComponent`.
- Other props are set as attributes. `value`, `checked`, `selected` and `muted` also set the DOM property.
- Strings are inserted as text, never parsed as HTML. Arrays are flattened; `null`, `undefined`
  and booleans render nothing.
- Function components receive their props as written.
- `<>...</>` returns a `DocumentFragment`, although TypeScript types every JSX expression as
  `UltraLightElement`.
- SVG tags are recognised by name. `<a>` is always an HTML anchor, even inside `<svg>`.

### Reactive bindings

A function child or a function attribute value (other than `on<Event>`, `children`, `trigger`,
`onMount` and `cleanup`) runs again whenever an `ultraState` it read changes.
The binding stops when the node is cleaned up.
A bound `className`, `class` or `style` returns a string, `null` or `undefined`, not an array
or a style object. Library components such as `UltraLink` do not bind these props.

```jsx
const [getCount, setCount] = ultraState(0);

<button className={() => (getCount() > 3 ? 'hot' : 'cold')} onClick={() => setCount(getCount() + 1)}>
  Clicked {() => getCount()} times
</button>
```

`ultraEffect(fn)` runs `fn` now and after each change of a state that it read. It returns a cleanup function.
`ultraList(parent, items, key, render)` keeps the children of `parent` in step with `items()`,
reusing the node of each key. `ultraDispose(node)` runs the cleanups of a node and of everything below it.

### The rest of the API

| API | In JSX |
| --- | --- |
| `UltraLink` | `<UltraLink href="/about">About</UltraLink>` |
| `UltraActivity` | `<UltraActivity component={<div />} mode={mode}>...</UltraActivity>` |
| `UltraRouter` | `<UltraRouter routes={[{ path: '/', component: () => <Home /> }]} />` |
| `UltraFragment` | `<>...</>` or `<UltraFragment>...</UltraFragment>` |
| `UltraErrorBoundary` | `<UltraErrorBoundary factories={() => <Risky />} fallback={error => <p>{String(error)}</p>} />` |
| `ultraPortal`, `ultraReplaceChildren` | Pass JSX as arguments: `ultraPortal('#app', <Modal />)` |
| `ultraStyles`, `ultraStyles2` | `className={styles.card}` |
| State, context, query and navigation functions | Unchanged |

`UltraErrorBoundary` takes factories, not children: children are built before the boundary
runs, so it could not catch their errors.

## Rendering lists

The library is string-template based with no virtual DOM. The obvious way to
render a list — mapping each item to a `UltraComponent` built from an
interpolated markup string — routes **every row through the HTML parser**:
N rows means N full `parseHTMLString` calls plus N template-string
allocations.

For anything longer than a handful of rows, or a list that re-renders on state
changes, parse the row markup **once** and `cloneNode(true)` per row instead:

```javascript
import { parseHTMLString, ultraReplaceChildren } from 'ultra-light-js';

// Parsed once, at module load.
const rowTemplate = parseHTMLString('<li class="row"></li>');

function renderList(listEl, data) {
  const rows = data.map(item => {
    const row = rowTemplate.cloneNode(true);
    row.textContent = item.label;
    return row;
  });
  ultraReplaceChildren(listEl, ...rows);
}
```

`cloneNode(true)` is a structural copy — it skips HTML parsing entirely for
rows 2..N. The trade-off is that per-row content (text, attributes, event
listeners) is set imperatively after the clone rather than interpolated into
the markup, so this pattern earns its place on hot or long lists and is
usually not worth it for a short static one.

`parseHTMLString` caches HTML of up to 1,024 characters once it has parsed it
twice and clones it after that, so repeating it is cheap. Interpolated rows are
different strings, so each one still runs the parser, which cloning a template
avoids.

For rows with several parts, one `UltraComponent` per row (1.13.0+ for `ultraSelector`)
is faster and smaller than one per cell. Keep the markup constant, so that it is parsed
once and cloned, and fill in the text afterwards. The space inside each cell creates the
text node to fill in.

```javascript
const [getSel, setSel] = ultraState(0);
const selected = ultraSelector(getSel);

function Row(id, getLabel, subLabel) {
    let label;
    const tr = UltraComponent({
        component: '<tr><td class="id"> </td><td class="label"> </td></tr>',
        trigger: [
            { subscriber: selected(id), triggerFunction: node => { node.classList.toggle('sel', getSel() === id); } },
            { subscriber: subLabel, triggerFunction: () => { label.data = getLabel(); } },
        ],
    });
    const idCell = tr.firstElementChild;
    idCell.firstChild.data = String(id);
    label = idCell.nextElementSibling.firstChild;
    label.data = getLabel();
    return tr;
}
```

JSX does not do this: it builds each element of a row separately.

## Linting

`ultra-light-js/eslint` is a flat-config plugin with 30 rules for the component
idiom: paint functions, subscriptions, cleanup and JSX pitfalls.

```js
// eslint.config.js
import ultraLight from 'ultra-light-js/eslint';

export default [
  { files: ['src/**/*.{js,ts,jsx,tsx}'], ...ultraLight.configs.recommended },
];
```

TypeScript files need the `typescript-eslint` parser. `.jsx` files need
`languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } }`.

oxlint can load it too. It does not read the preset, so list each rule you want:

```json
{
  "jsPlugins": ["ultra-light-js/eslint"],
  "rules": { "ultra-light/no-query-selector": "error" }
}
```

Rules are prefixed `ultra-light/`. They report only in files that import from
`ultra-light-js` or a `utils/ultra` wrapper, and in `.jsx` / `.tsx` files that use
no other JSX framework.

## Agent skill

The package includes an [agent skill](https://agentskills.io) in `skills/ultra-light-js`
that teaches coding agents (Claude Code, Cursor, Codex and others) how to write and
review code that uses this library.

With `ultra-light-js` installed, sync the skill that matches your version:

```bash
npx skills sync
```

Or install the latest one from GitHub:

```bash
npx skills add EvilPrime98/ultra-light-js
```

## Examples

### Complete Todo App
```javascript
import { ultraState, UltraComponent, ultraStyles } from 'ultra-light-js';

const styles = ultraStyles(`

  .todo-app {
    max-width: 600px;
    margin: 0 auto;
  }

  .todo-item {
    padding: 10px;
    border: 1px solid #ddd;
    margin: 5px 0;
  }

`);

function TodoApp(){

  const [getTodos, setTodos, subscribeTodos] = ultraState([]);
  const [getInput, setInput, subscribeInput] = ultraState('');

  function onListChange($list){
    $list.innerHTML = getTodos()
      .map(todo => `<div class="${styles['todo-item']}">${todo.text}</div>`)
      .join('');
  }

  function onInputChange($input){
    $input.value = getInput();
  }

  return UltraComponent({
    
    component: '<div></div>',

    className: [styles['todo-app']],
    
    children: [

      UltraComponent({
        component: '<input type="text" placeholder="New task..." />',
        eventHandler: { input: (e) => setInput(e.currentTarget.value) },
        trigger: [{ subscriber: subscribeInput, triggerFunction: onInputChange }]
      }),

      UltraComponent({
        component: '<button>Add</button>',
        eventHandler: {
          click: () => {
            if (getInput().trim()) {
              setTodos([...getTodos(), { id: Date.now(), text: getInput() }]);
              setInput('');
            }
          }
        }
      }),

      UltraComponent({
        component: '<div></div>',
        trigger: [{ subscriber: subscribeTodos, triggerFunction: onListChange }]
      })

    ]
  });

}

document.body.appendChild(
  TodoApp()
);
```


## License

GPL-3.0

## Author

Amin Perez Alconchel
