// Real-browser benchmark: hand-written vanilla vs ultra-light.js vs row template vs ultra-light.js JSX vs Solid
// (Playwright + Chromium).
// Usage: pnpm run bench:browser   [--runs=15] [--rounds=3] [--json=out.json] [--channel=chrome]
// Set CHROME_PATH to use an installed Chrome instead of Playwright's Chromium.
// Timing covers the operation plus a forced style+layout (offsetHeight), not paint.
import process from 'node:process';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { transform } from '@solidjs/compiler';
import { build } from 'vite';
import { chromium } from 'playwright-core';

const arg = (name, dflt) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1] ?? dflt;
const RUNS = Number(arg('runs', 15));
const ROUNDS = Number(arg('rounds', 3));
const IMPLS = ['vanilla', 'library', 'template', 'jsx', 'solid'];
const WARMUP = 3;
const CYCLES = 200;
const jsonOut = arg('json');

const here = new URL('.', import.meta.url);

/** Bundles `entry` in memory, minified like the global build, and returns the code. */
async function bundle(entry, plugins = []) {
    const result = await build({
        configFile: false,
        logLevel: 'silent',
        esbuild: { jsx: 'automatic' },
        plugins,
        build: { write: false, lib: { entry, formats: ['iife'], name: 'Bench' } },
    });
    return [result].flat()[0].output[0].code;
}

const compileSolid = (code, filename) => transform(code, { filename }).code;
const solidPlugin = {
    name: 'solid-jsx',
    enforce: 'pre',
    transform: (code, id) => id.endsWith('solid.jsx') ? { code: compileSolid(code, id), map: null } : null,
};

/** Min+gzip size of the smallest app that creates one element with `source`. */
async function appSize(source) {
    const id = '\0size-entry';
    const code = await bundle('size-entry', [{
        name: 'size-entry',
        // Vite resolves a lib entry to an absolute path first.
        resolveId: request => request.endsWith('size-entry') ? id : null,
        load: request => request === id ? source : null,
    }]);
    return gzipSync(code, { level: 9 }).length;
}

const src = fileURLToPath(new URL('../../src/', here)).replaceAll('\\', '/');
const sizes = {
    library: await appSize(`import { UltraComponent } from '${src}ultra-light.ts';
        document.body.append(UltraComponent({ component: '<p></p>' }));`),
    jsx: await appSize(`import { jsx } from '${src}jsx-runtime.ts';
        document.body.append(jsx('p', {}));`),
    solid: await appSize(compileSolid(`import { render } from '@solidjs/web';
        render(() => <p></p>, document.body);`, 'size-entry.jsx')),
};
// These implementations exist only as in-memory bundles.
const bundles = {
    jsx: await bundle(fileURLToPath(new URL('jsx.jsx', here))),
    solid: await bundle(fileURLToPath(new URL('solid.jsx', here)), [solidPlugin]),
};

const files = {
    '/': [new URL('index.html', here), 'text/html'],
    '/vanilla.js': [new URL('vanilla.js', here), 'text/javascript'],
    '/library.js': [new URL('library.js', here), 'text/javascript'],
    '/template.js': [new URL('template.js', here), 'text/javascript'],
    '/ultra-light.global.js': [new URL('../../dist/ultra-light.global.js', here), 'text/javascript'],
};
// Cross-origin isolation raises performance.now() resolution from 100 to 5 µs.
const isolation = { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' };
const server = createServer((req, res) => {
    const entry = files[req.url.split('?')[0]];
    if (!entry) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': entry[1], ...isolation }).end(readFileSync(entry[0]));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

// setup/teardown are untimed; op is timed together with a forced layout.
const ROWS = [
    { name: 'create 1,000 rows', setup: '', op: 'impl.create(1000)', teardown: 'impl.clear()' },
    { name: 'create 10,000 rows', setup: '', op: 'impl.create(10000)', teardown: 'impl.clear()', runs: 7 },
    { name: 'update every 10th row', setup: 'impl.create(1000)', op: 'impl.update()', teardown: 'impl.clear()' },
    { name: 'select a row', setup: 'impl.create(1000); impl.select(0)', op: 'impl.select(500)', teardown: 'impl.clear()' },
    { name: 'swap two rows', setup: 'impl.create(1000)', op: 'impl.swap()', teardown: 'impl.clear()' },
    { name: 'remove one row', setup: 'impl.create(1000)', op: 'impl.remove(500)', teardown: 'impl.clear()' },
    { name: 'clear 1,000 rows', setup: 'impl.create(1000)', op: 'impl.clear()', teardown: '' },
];

const median = xs => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

async function heap(cdp) {
    await cdp.send('HeapProfiler.collectGarbage');
    await cdp.send('HeapProfiler.collectGarbage');
    const { metrics } = await cdp.send('Performance.getMetrics');
    return metrics.find(m => m.name === 'JSHeapUsedSize').value;
}

async function openImpl(browser, impl) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.on('pageerror', e => { throw e; });
    await page.goto(`${base}/`);
    if (impl === 'library' || impl === 'template') await page.addScriptTag({ url: '/ultra-light.global.js' });
    await page.addScriptTag(impl in bundles ? { content: bundles[impl] } : { url: `/${impl}.js` });
    return page;
}

/** Fails the run when the implementations do not build the same DOM: timings would not compare. */
async function assertSameDom(browser) {
    const snapshots = [];
    for (const impl of IMPLS) {
        const page = await openImpl(browser, impl);
        snapshots.push(await page.evaluate(() => {
            const html = () => document.getElementById('tbody').innerHTML;
            const out = [];
            window.impl.create(20); out.push(html());
            window.impl.update(); out.push(html());
            window.impl.select(3); window.impl.select(7); out.push(html().replaceAll(' class=""', ''));
            window.impl.swap(); out.push(html().replaceAll(' class=""', ''));
            window.impl.remove(5); out.push(html().replaceAll(' class=""', ''));
            window.impl.clear(); out.push(html());
            return out;
        }));
        await page.close();
    }
    snapshots.forEach((snapshot, i) => snapshot.forEach((html, step) => {
        if (html !== snapshots[0][step]) {
            throw new Error(`DOM mismatch: ${IMPLS[i]} differs from ${IMPLS[0]} at step ${step}:\n${html.slice(0, 300)}`);
        }
    }));
}

/** Raw timing samples of every row, for one fresh page. */
async function timeImpl(browser, impl) {
    const page = await openImpl(browser, impl);
    const samples = {};
    for (const row of ROWS) {
        samples[row.name] = await page.evaluate(({ row, runs, warmup }) => {
            const run = code => new Function('impl', code)(window.impl);
            const out = [];
            for (let i = 0; i < warmup + runs; i++) {
                run(row.setup);
                document.body.offsetHeight;
                const t0 = performance.now();
                run(row.op);
                document.body.offsetHeight;
                const t1 = performance.now();
                run(row.teardown);
                if (i >= warmup) out.push(t1 - t0);
            }
            return out;
        }, { row, runs: row.runs ?? RUNS, warmup: WARMUP });
    }
    await page.close();
    return samples;
}

const RETAINED = 'JS heap held by 10,000 rows (MB)';
const LEAK = `heap growth after mount/unmount x${CYCLES} (KB)`;

async function memoryImpl(browser, impl) {
    const page = await openImpl(browser, impl);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    const cycle = n => page.evaluate(count => {
        for (let i = 0; i < count; i++) { window.impl.create(1000); window.impl.clear(); }
    }, n);

    await cycle(WARMUP);
    const empty = await heap(cdp);
    await page.evaluate(() => window.impl.create(10000));
    const full = await heap(cdp);
    await page.evaluate(() => window.impl.clear());

    const before = await heap(cdp);
    await cycle(CYCLES);
    const after = await heap(cdp);
    await page.close();
    return { [RETAINED]: (full - empty) / 1024 / 1024, [LEAK]: (after - before) / 1024 };
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, channel: arg('channel') });
await assertSameDom(browser);

const samples = Object.fromEntries(IMPLS.map(impl => [impl, {}]));
for (let round = 0; round < ROUNDS; round++) {
    // Rotate the order so that no implementation always runs first or last.
    for (let k = 0; k < IMPLS.length; k++) {
        const impl = IMPLS[(round + k) % IMPLS.length];
        const result = await timeImpl(browser, impl);
        for (const [name, times] of Object.entries(result)) (samples[impl][name] ??= []).push(...times);
    }
}

const results = {};
for (const impl of IMPLS) {
    results[impl] = Object.fromEntries(Object.entries(samples[impl]).map(([name, times]) => [name, median(times)]));
    Object.assign(results[impl], await memoryImpl(browser, impl));
}
const version = browser.version();
await browser.close();
server.close();

const lines = [
    `Chromium ${version}. Median of ${ROUNDS} rounds x ${RUNS} runs, ${WARMUP} warmup. Times in ms (op + forced layout).`,
    '',
    '| row | vanilla | library | template | jsx | solid | library/vanilla | jsx/vanilla | solid/vanilla | library/solid | template/solid | jsx/solid |',
    '| --- |' + ' ---: |'.repeat(11),
];
for (const name of Object.keys(results.vanilla)) {
    const [v, l, t, j, s] = IMPLS.map(impl => results[impl][name]);
    // A ratio of heap growth, which is near zero, would only be noise.
    const ratio = (a, b) => name === LEAK ? '-' : `${(a / b).toFixed(2)}x`;
    const fmt = x => x.toFixed(name === LEAK ? 0 : 2);
    lines.push(`| ${name} | ${[v, l, t, j, s].map(fmt).join(' | ')} | ${ratio(l, v)} | ${ratio(j, v)} | ${ratio(s, v)} | ${ratio(l, s)} | ${ratio(t, s)} | ${ratio(j, s)} |`);
}
lines.push('', `Smallest app, min+gzip: UltraComponent ${sizes.library} B, JSX ${sizes.jsx} B, Solid ${sizes.solid} B.`);
console.log(lines.join('\n'));
if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ ...results, sizes }, null, 2));
