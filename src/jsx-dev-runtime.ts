/**
 * Development JSX runtime. Compilers in dev mode import `jsxDEV` from here.
 * It is `jsx`. It ignores the extra source-location arguments that compilers pass.
 */
export { Fragment, jsx as jsxDEV, type JSX } from './jsx-runtime.js';
