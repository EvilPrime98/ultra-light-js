---
'ultra-light-js': patch
---

Create camelCase SVG tags such as `clipPath`, `linearGradient` and `feBlend` in the SVG namespace when parsed from an HTML string. `desc`, `foreignObject`, `metadata` and `textPath` are now treated as SVG tags too, from strings and in JSX.
