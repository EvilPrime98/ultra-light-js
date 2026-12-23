---
"ultra-light-js": patch
---

Fix `ultraStyles` reading the contents of an unquoted `url()` as CSS (#62).

- Dotted text before a `{`, as in an unquoted SVG data URL, is no longer renamed.
- `/*` inside the URL no longer leaves the classes after it unscoped.
