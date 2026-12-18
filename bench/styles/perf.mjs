// Performance of real CSS modules vs `ultraStyles` through the Vite plugin vs
// runtime `ultraStyles`: build time, bundle size and load time in Chrome.
// Usage: pnpm run build && node bench/styles/perf.mjs [--runs=15]
// Load time covers running the JS, inserting the CSS and one forced style+layout.
// It excludes network, so a separate CSS file costs nothing here.
import process from 'node:process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { chromium } from 'playwright-core';
import { ultraStylesPlugin } from '../../dist/vite.js';

const RUNS = Number(process.argv.find(a => a.startsWith('--runs='))?.split('=')[1] ?? 15);
const library = fileURLToPath(new URL('../../dist/ultra-light.js', import.meta.url)).replaceAll('\\', '/');
const VARIANTS = ['modules', 'plugin', 'runtime'];
// [components, classes per component]
const SCENARIOS = [[1, 10], [20, 10], [200, 10], [1, 100], [1, 500], [1, 2000]];

const sheet = (component, classes) => Array.from({ length: classes }, (_, i) =>
    `.c${component}-item${i} { display: flex; padding: ${i % 9}px; color: rgb(${component % 255}, ${i % 255}, 0) }`
).join('\n');

function files(variant, components, classes) {
    const out = {};
    let main = '';
    for (let c = 0; c < components; c++) {
        const css = sheet(c, classes);
        if (variant === 'modules') {
            out[`s${c}.module.css`] = css;
            out[`c${c}.js`] = `import s from './s${c}.module.css';\nexport default s;`;
        } else {
            out[`c${c}.js`] = `import { ultraStyles } from 'ultra-light-js';\nexport default ultraStyles(${JSON.stringify(css)});`;
        }
        main += `import s${c} from './c${c}.js';\n`;
    }
    out['main.js'] = `${main}window.result = [${Array.from({ length: components }, (_, c) => `s${c}`)}];`;
    return out;
}

async function bundle(variant, components, classes) {
    const root = mkdtempSync(join(tmpdir(), 'ultra-perf-'));
    try {
        for (const [name, content] of Object.entries(files(variant, components, classes))) {
            writeFileSync(join(root, name), content);
        }
        const start = performance.now();
        const result = await build({
            configFile: false,
            root,
            logLevel: 'silent',
            plugins: variant === 'plugin' ? [ultraStylesPlugin()] : [],
            resolve: { alias: { 'ultra-light-js': library } },
            build: {
                write: false, modulePreload: false, cssCodeSplit: false,
                rollupOptions: { input: join(root, 'main.js'), output: { format: 'iife' } },
            },
        });
        const time = performance.now() - start;
        const output = [result].flat().flatMap(r => r.output);
        const js = output.filter(o => o.type === 'chunk').map(o => o.code).join('');
        const css = output.filter(o => o.fileName.endsWith('.css')).map(o => o.source).join('');
        return { js, css, time };
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

const median = xs => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const gzip = text => text ? gzipSync(text, { level: 9 }).length : 0;
const kb = bytes => (bytes / 1024).toFixed(1);

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });

async function load({ js, css }, expected) {
    const times = [];
    for (let i = 0; i < RUNS; i++) {
        // A fresh page each time: the runtime caches by hash.
        const page = await browser.newPage();
        await page.setContent('<!doctype html><head></head><body></body>');
        times.push(await page.evaluate(({ js, css, expected }) => {
            const start = performance.now();
            if (css) document.head.appendChild(document.createElement('style')).textContent = css;
            new Function(js)();
            const names = window.result.flatMap(Object.values);
            for (const name of names.slice(0, 1000)) {
                document.body.appendChild(document.createElement('div')).className = name;
            }
            document.body.offsetHeight;
            const time = performance.now() - start;
            if (names.length !== expected) throw new Error(`${names.length} classes, expected ${expected}`);
            if (getComputedStyle(document.body.firstChild).display !== 'flex') throw new Error('styles not applied');
            return time;
        }, { js, css, expected }));
        await page.close();
    }
    return median(times);
}

await bundle('plugin', 1, 1); // warm up Vite

console.log(`Chrome ${browser.version()}, median of ${RUNS} loads. Build time is the median of 3.\n`);
console.log('| components x classes | variant | load ms | build ms | JS gzip KB | CSS gzip KB | total gzip KB |');
console.log('| --- | --- | ---: | ---: | ---: | ---: | ---: |');
for (const [components, classes] of SCENARIOS) {
    for (const variant of VARIANTS) {
        const builds = [];
        for (let i = 0; i < 3; i++) builds.push(await bundle(variant, components, classes));
        const [output] = builds;
        const ms = await load(output, components * classes);
        const js = gzip(output.js);
        const css = gzip(output.css);
        console.log(`| ${components} x ${classes} | ${variant} | ${ms.toFixed(1)} | ${median(builds.map(b => b.time)).toFixed(0)} | ${kb(js)} | ${kb(css)} | ${kb(js + css)} |`);
    }
}
await browser.close();
