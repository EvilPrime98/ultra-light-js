---
"ultra-light-js": patch
---

Fix `ultraStyles` renaming text that is not a class selector (#62).

- `.card` no longer corrupts `.card--on`, and `.btn` no longer corrupts `.btn-primary`.
- Strings, comments, `url()`, `@import`, `@namespace` and declaration values are left as written.
- Escaped and non-ASCII class names work, keyed by the unescaped name (`.md\:flex` is `md:flex`).
- The Vite plugin emits less JavaScript per extracted class.
- Console warnings and error messages are shorter. The text of some thrown errors changed (`ultraCompState`, `ultraPortal`).

The generated CSS and the returned keys change for the affected inputs. The browser bundle grows by about 170 B min+gzip.
