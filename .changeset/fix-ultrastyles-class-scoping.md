---
"ultra-light-js": patch
---

Fix `ultraStyles` renaming text that is not a class selector (#62).

- `.card` no longer corrupts `.card--on`, and `.btn` no longer corrupts `.btn-primary`.
- Strings, comments, `url()`, `@import`, `@namespace` and declaration values are left as written.
- `ultraStyles` and `ultraStyles2` inject into every `Document` that uses the same CSS, not only the first.
- Both add one `<style>` element per call, so injection time no longer grows with the square of the number of calls. Only the first element has the id `ultra-styles`.
- Escaped and non-ASCII class names work, keyed by the unescaped name (`.md\:flex` is `md:flex`).
- The Vite plugin emits less JavaScript per extracted class.
- Console warnings and error messages are shorter. The text of some thrown errors changed (`ultraCompState`, `ultraPortal`).

The generated CSS and the returned keys change for the affected inputs. The browser bundle size is about the same (within 10 B min+gzip).
