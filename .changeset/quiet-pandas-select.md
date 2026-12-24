---
"ultra-light-js": minor
---

Add `ultraSelector(source)`, a keyed selector that notifies only the previous and the new key.

Creating elements is faster and uses less memory: props that are absent no longer allocate anything.
A non-function returned by `triggerFunction` or `onMount` is now ignored by every builder, as it already was in JSX.
