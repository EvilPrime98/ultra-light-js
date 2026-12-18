---
"ultra-light-js": minor
---

Add reactive bindings to JSX and the `ultraEffect`, `ultraList` and `ultraDispose` exports.

- A function child or attribute value in JSX (`{() => count()}`) updates when the states it reads change.
- Cleanup of nodes is centralised in `ultraDispose`.
- `UltraLink` no longer intercepts modified, non-primary, `target` or cross-origin clicks.
- `matchRoute` decodes URI-encoded route params.
- The undocumented `hasCleanup` export is removed from `types`.
