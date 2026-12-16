---
"ultra-light-js": patch
---

Improve the `parseHTMLString` parse cache (#32).

- Markup with `id`, `data-id`, inline handlers, form controls or custom elements is now cached too.
- A copy is stored only when the same string is parsed a second time, so markup that never repeats costs less.
- The cache holds up to 256 strings of up to 1024 characters per document (was 64 of 256).
