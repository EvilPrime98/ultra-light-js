---
name: ultra-light-js
description: "How to write and review code that consumes the ultra-light-js library: components, state, stores, routing and scoped styles (ultraState, ultraCompState, UltraComponent, UltraActivity, UltraRouter, ultraStyles, JSX/TSX). Use whenever a task builds, edits or audits an app that depends on it, before reading the library source. With --setup, installs its lint rules into the project's linter."
argument-hint: "[--setup]"
---

# /ultra-light-js

Write apps on ultra-light-js the way they would be written in React, with
controlled components and `ultraState` as the hook, while every DOM update stays
explicit and hand-wired. This is a usage guide; to change the library itself,
follow that repo's `CLAUDE.md`.

- Before writing or editing a component, page or store, read
  [`PATTERNS.md`](PATTERNS.md) and copy its shape.
- For a signature, a prop, lifecycle order or a TypeScript error, read
  [`API.md`](API.md).
- With `--setup`, read [`LINT.md`](LINT.md) and follow it. Only that flag changes
  lint config.

## Auditing code

Check the code against this file, `PATTERNS.md` and every row of the Rules table
in [`LINT.md`](LINT.md). If the project has the lint plugin, run it; otherwise
check each row by hand. A plugin from an older release, or copied into the
project, may lack rows: check those by hand, without changing the project's
config, and report the gap.

## Mental model

- A component is a real DOM node built from an HTML string, or from JSX (1.8.0+).
  Neither has a VDOM or a re-render.
- State knows nothing about the DOM. A node updates only because you wired a
  function to it (a trigger, or a 1.9.0 binding).
- `triggerFunction` receives the node, not the value: read state through its
  getter inside the function.
- Triggers fire on change, and on mount only with `runOnMount: true` (1.11.0+).
  `UltraActivity`'s `mode` always applies at creation.
- Objects and `null` notify on every `set`, even when unchanged, so a paint must
  be safe to repeat: write text with `setText`, toggle classes with a boolean,
  and guard one-shot effects (a sound, an animation) by remembering what was
  already played.

## Components

- A component is a function returning `U(...)`. It declares its `ultraState` in
  its closure; only state that siblings share moves up, and state that pages
  share moves to a store.
- State is for what something paints. A form draft nobody renders is a plain
  variable.
- Every DOM update lives in a named `paint…` function wired as
  `trigger: [{ subscriber, triggerFunction: paintX, runOnMount: true }]`. Don't
  also list it in `onMount`, or it runs twice. Before 1.11.0 there is no
  `runOnMount`: add `onMount: [paintX]` instead. The function subscribes to
  every state it reads, and returns nothing or a cleanup function, because
  anything returned is registered as cleanup.
- Handlers call setters or store methods; the paints react. `focus`, `blur` and
  `click` on a node are fine in a handler.
- Keep references to nodes (`const $close = U(...)`), give each control its own
  `eventHandler`, and reach into a node only for its own static markup
  (`$p.firstElementChild`).
- Build elements with `U`, a `component` string, or a template string passed to
  `ultraReplaceChildren`. Constants may be interpolated into markup; user or
  server text goes through `setText`, or is escaped.
- Conditional content: `null` or a spread (`...(solo ? [] : [CoinFlip()])`) when
  it is decided once, `A` when it toggles. `type: 'visibility'` keeps the layout
  space. Paints inside a hidden region still run, so they return early when their
  data is absent.
- Buttons declare `type`, and a paint that shows a state also sets its ARIA
  attribute (`aria-pressed`, `aria-label`).

## JSX

Write the string-based `U` form unless the project already uses JSX (`.tsx` or
`.jsx` with `jsxImportSource: 'ultra-light-js'`) or the user asks for it. In JSX
the same rules apply, with these changes:

- `<p>{count()}</p>` is evaluated once. A changing value needs `trigger={[…]}`
  with `runOnMount: true`, the house style. 1.9.0 also has bindings
  (`{() => count()}`, `title={() => …}`): use them where the project already does
  or the user asks.
- Elements take `onClick`, `style` and plain attributes. Library tags
  (`<UltraComponent>`, `<UltraActivity>`, `<UltraLink>`) still take
  `eventHandler`, `styles` and `attributes`.
- There is no `ref`: keep the node (`const $close = <button type="button">×</button>`).
- Text in braces is inserted as text, so user text needs no escaping or `setText`
  on first render.

Setup and behavior are in [`API.md`](API.md).

## Project layout and naming

```
src/
  main.ts            mounts App() and page-wide decorations on #app
  App.ts             shell: header and UltraRouter
  pages/x.page.ts
  components/x/x.ts
  store/x.store.ts   ultraCompState: state and the methods that write it
  game/ (domain)     pure rules, no DOM and no state
  services/          side-effect APIs: audio, network, storage
  dto/               validates untrusted input
  utils/ultra.ts     U, A, setText
  types.ts  constants.ts
  main.css           design tokens and global styles
```

DOM nodes are `$name`, trigger functions `paintName` (`mountName` when one builds
a subtree once), handlers `onThingClick`, stores `GAME_STORE`. Each component
declares its own `ultraStyles` at module level and uses the hashed names through
`styles.x`.

If the Vite config uses `ultraStylesPlugin()`, keep each `ultraStyles` string
static so it is extracted: interpolate only `const`s declared in the same file,
not ones imported from `constants.ts` (use a CSS custom property for shared
tokens), and do arithmetic in CSS `calc()`, not inside `${…}`. Setup and
limits are in [`API.md`](API.md).

## Pitfalls

- `ultraStyles` renames every class selector, so put selectors meant for global
  classes in a CSS file (`:global()` is not supported). `@keyframes` and
  `view-transition-name` values are not scoped, so keep them unique. Before
  1.9.0 it also renamed `.name` inside `url()`, strings and comments; an unquoted
  `url()` can still be misread before 1.11.0, so quote it.
- Since 1.9.0, teardown walks the node's whole DOM subtree, including nodes added
  by paints. A node removed by other means is not disposed. A disposed node no
  longer updates, so build a new one instead of attaching it again.
- Only subscriptions made synchronously during construction are disposed by
  `ultraScope` and `UltraRouter`. One made in a handler, a timer or after `await`
  needs its unsubscribe kept and called.
- Plain text passed to `ultraReplaceChildren`, `UltraFragment` or
  `UltraActivity` children is silently dropped. `UltraComponent`, `UltraLink` and
  JSX keep it as text (before 1.9.0 the builders dropped it too). A string that
  starts with a tag is still parsed as HTML, so user text goes through `setText`.
- `ultraNavigate` without a view transition renders the next route before it
  returns. Called while `UltraRouter` is still building a page, that page then
  replaces the new one under the new URL. Redirect with `replaceState` and return
  the other page, as in `PATTERNS.md`.
- Replace children with `ultraReplaceChildren`; `replaceChildren` and `innerHTML`
  skip cleanup.
