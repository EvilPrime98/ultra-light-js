// Parity check: the same CSS as a real `.module.css`, as `ultraStyles` through the
// Vite plugin, and as runtime `ultraStyles`. Compares what Chrome parses from each.
// Usage: pnpm run build && node bench/styles/parity.mjs [--minify]
// Set CHROME_PATH to use an installed Chrome.
import process from 'node:process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { chromium } from 'playwright-core';
import { ultraStylesPlugin } from '../../dist/vite.js';
import { CASES } from './cases.mjs';

const minify = process.argv.includes('--minify');
const runtimeFile = fileURLToPath(new URL('../../dist/ultra-light.global.js', import.meta.url));

/** Bundles one entry and returns its JS, CSS and runtime-fallback warnings. */
async function bundle(files, entry) {
    const root = mkdtempSync(join(tmpdir(), 'ultra-parity-'));
    const warnings = [];
    try {
        for (const [name, content] of Object.entries(files)) writeFileSync(join(root, name), content);
        const result = await build({
            configFile: false,
            root,
            logLevel: 'silent',
            plugins: [ultraStylesPlugin()],
            // A fixed suffix, so stripping it makes all three outputs comparable.
            css: { modules: { generateScopedName: name => `${name}__x` } },
            build: {
                write: false, minify: false, cssMinify: minify, modulePreload: false, cssCodeSplit: false,
                rollupOptions: {
                    input: join(root, entry),
                    external: ['ultra-light-js'],
                    output: { format: 'iife', globals: { 'ultra-light-js': 'ultra' } },
                    onwarn: w => warnings.push(w.message),
                },
            },
        });
        const output = [result].flat().flatMap(r => r.output);
        return {
            js: output.filter(o => o.type === 'chunk').map(o => o.code).join(''),
            css: output.filter(o => o.fileName.endsWith('.css')).map(o => o.source).join(''),
            warnings,
        };
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });

/** Runs one variant in a fresh page and returns its parsed rules and class map. */
async function inspect({ js, css = '', runtime }) {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><head></head><body></body>');
    if (runtime) await page.addScriptTag({ path: runtimeFile });
    // Not addStyleTag: it rejects when an external @import cannot load.
    if (css) await page.evaluate(text => {
        document.head.appendChild(document.createElement('style')).textContent = text;
    }, css);
    if (js) await page.addScriptTag({ content: js });
    const result = await page.evaluate(source => {
        if (source !== null) window.result = window.UltraLight.ultraStyles(source);
        return {
            rules: [...document.styleSheets].flatMap(s => [...s.cssRules].map(r => r.cssText)),
            keys: window.result ?? {},
        };
    }, runtime ?? null);
    await page.close();
    return result;
}

// The pattern matches strings and url() first and keeps them as written. A suffix
// inside them means that a variant renamed text that is not a class name.
const normalize = (rules, suffix) => rules.join('\n')
    .replace(new RegExp(`("(?:\\\\.|[^"\\\\])*"|url\\([^)]*\\))|${suffix}(?![\\w-])`, 'g'), (_m, kept) => kept ?? '')
    .replace(/\s+/g, ' ').trim();

const rows = [];
const lossy = [];
for (const [group, name, css] of CASES) {
    const row = { group, name };
    let reference;
    try {
        const built = await bundle({
            'main.js': `import styles from './case.module.css';\nwindow.result = styles;`,
            'case.module.css': css,
        }, 'main.js');
        reference = await inspect(built);
    } catch (error) {
        rows.push({ ...row, plugin: 'n/a', runtime: 'n/a', note: `CSS module build fails: ${error.message.split('\n')[0]}` });
        continue;
    }
    const expected = normalize(reference.rules, '__x');
    // Check if the CSS modules pipeline changes what the browser parses from the source.
    const source = normalize((await inspect({ css })).rules, '__x');
    if (source !== expected) lossy.push({ name, source, expected });
    const classKeys = keys => Object.keys(keys).sort().join(' ');
    const verdict = (actual, suffix) => {
        const got = normalize(actual.rules, suffix);
        // The module map also lists ids, keyframes and @value names: only require classes.
        const selectors = css.replace(/\\(.)/g, '$1');
        const missing = Object.keys(reference.keys)
            .filter(k => selectors.includes(`.${k}`) && !(k in actual.keys));
        if (got !== expected) return { ok: 'DIFF', expected, got };
        if (missing.length) return { ok: 'KEYS', expected: classKeys(reference.keys), got: classKeys(actual.keys) };
        return { ok: 'same' };
    };

    const built = await bundle({
        'main.js': `import { ultraStyles } from 'ultra-light-js';\nwindow.result = ultraStyles(${JSON.stringify(css)});`,
    }, 'main.js');
    if (built.warnings.some(w => w.includes('runtime path'))) {
        row.plugin = 'fallback';
        row.note = built.warnings.find(w => w.includes('runtime path')).split('runtime path: ')[1];
    } else {
        const v = verdict(await inspect(built), '__x');
        row.plugin = v.ok;
        if (v.ok !== 'same') row.pluginDiff = v;
    }

    const runtime = await inspect({ runtime: css });
    // Strip only the runtime's own hash, taken from the class map it returned.
    const hash = Object.entries(runtime.keys).map(([k, val]) => val.slice(k.length))[0];
    const exact = verdict(runtime, hash ?? '__none');
    row.runtime = exact.ok;
    if (exact.ok !== 'same') row.runtimeDiff = exact;
    rows.push(row);
}
await browser.close();

console.log(`Chrome ${browser.version()}, cssMinify=${minify}, ${rows.length} cases\n`);
for (const r of rows) {
    console.log(`${r.plugin.padEnd(8)} ${r.runtime.padEnd(8)} ${r.group}: ${r.name}${r.note ? ` (${r.note})` : ''}`);
}
console.log('\n--- CSS module output differs from the unprocessed source ---');
for (const l of lossy) console.log(`\n${l.name}\n  source: ${l.source.slice(0, 260)}\n  module: ${l.expected.slice(0, 260)}`);
console.log('\n--- differences ---');
for (const r of rows) {
    for (const [label, d] of [['plugin', r.pluginDiff], ['runtime', r.runtimeDiff]]) {
        if (d) console.log(`\n[${label}] ${r.name}\n  module: ${d.expected.slice(0, 260)}\n  ${label}: ${d.got.slice(0, 260)}`);
    }
}
const count = key => rows.filter(r => r[key] === 'same').length;
console.log(`\nSame as CSS module: plugin ${count('plugin')}/${rows.length}, runtime ${count('runtime')}/${rows.length}.`);
