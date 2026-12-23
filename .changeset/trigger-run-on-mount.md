---
"ultra-light-js": minor
---

Add `runOnMount` to `trigger` entries. When `true`, `triggerFunction` also runs once on mount, so it need not be repeated in `onMount`. A cleanup returned by the mount run is called before the first firing. The default is `false`.

The ESLint rules `trigger-requires-on-mount` and `named-trigger-function` accept triggers with `runOnMount: true`.
