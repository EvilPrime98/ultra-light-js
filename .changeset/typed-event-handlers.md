---
"ultra-light-js": minor
---

Typed `eventHandler`, `trigger` and `onMount` props.

- Each handler receives the event class for its key, with `e.currentTarget` narrowed to the rendered element, so `e.currentTarget.value` needs no assertion. `trigger` and `onMount` receive the same element type. `e.target` stays `EventTarget | null`.
- The element type comes from `component` (the first tag of an HTML string literal, or the type of a passed element), else `HTMLElement`. Override it with `UltraComponent<string, HTMLInputElement>(...)`. `UltraLink` uses `HTMLAnchorElement`.
- New exported types: `UltraEventHandlers`, `UltraEventListener`, `UltraTypedEvent`, `UltraElementOf`, `UltraElementFromHTML`. `UltraElementProps` is now generic.

Type-level compatibility: handlers typed against `Event` are still accepted. Code that reads a handler out of `UltraElementProps['eventHandler']` and passes it to `addEventListener` now needs a cast. Type-checking requires TypeScript 5.4 or later (`NoInfer`).
