import { afterAll, describe, expect, expectTypeOf, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { build, createServer, type CSSOptions, type Plugin } from 'vite';
import { ultraStylesPlugin } from '../vite.js';

const roots: string[] = [];

afterAll(() => roots.forEach(root => rmSync(root, { recursive: true, force: true })));

function project(files: Record<string, string>): string {
    const root = mkdtempSync(join(tmpdir(), 'ultra-vite-'));
    roots.push(root);
    for (const [name, content] of Object.entries(files)) {
        mkdirSync(dirname(join(root, name)), { recursive: true });
        writeFileSync(join(root, name), content);
    }
    return root;
}

const IMPORT = `import { ultraStyles } from 'ultra-light-js';\n`;

interface Built {
    js: string;
    css: string;
    warnings: string[];
    /** Values the bundle assigned to `window.result`. */
    result: unknown;
}

async function bundle(files: Record<string, string>, css?: CSSOptions): Promise<Built> {
    const warnings: string[] = [];
    const root = project(files);
    const output = await build({
        configFile: false,
        root,
        logLevel: 'silent',
        css,
        plugins: [ultraStylesPlugin()],
        build: {
            write: false,
            minify: false,
            cssMinify: false,
            modulePreload: false,
            cssCodeSplit: false,
            rollupOptions: {
                input: join(root, Object.keys(files)[0]!),
                external: ['ultra-light-js'],
                output: { format: 'iife', globals: { 'ultra-light-js': 'ultra' } },
                onwarn: warning => { warnings.push(warning.message); },
            },
        },
    });
    const items = (Array.isArray(output) ? output : [output]).flatMap(o => 'output' in o ? o.output : []);
    const js = items.map(i => i.type === 'chunk' ? i.code : '').join('');
    const styles = items.map(i => i.type === 'asset' && i.fileName.endsWith('.css') ? String(i.source) : '').join('');

    // Runs the bundle with the runtime `ultraStyles` replaced by a marker.
    const window: { result?: unknown } = {};
    const stub = (cssString: string): object => ({ runtime: cssString });
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const run = new Function('window', 'ultra', js) as (...args: unknown[]) => void;
    run(window, { ultraStyles: stub });

    return { js, css: styles, warnings, result: window.result };
}

describe('ultraStylesPlugin: extraction', () => {

    it('returns plugins', () => {
        expectTypeOf(ultraStylesPlugin).returns.toEqualTypeOf<Plugin[]>();
    });

    it('extracts literals and resolves same-file string and number consts', async () => {
        const { css, result, warnings, js } = await bundle({
            'main.ts': IMPORT + `
                const color: string = 'red';
                const size = 4;
                const offset = -size;
                const alias = color;
                const sheet = \`.c { color: \${alias}; top: \${offset}px; left: \${size}px; right: \${size}px }\`;
                window.result = [
                    ultraStyles(sheet),
                    ultraStyles('.a { color: blue }'),
                    ultraStyles(\`.b { margin: \${1}px \${'2px'} }\`),
                ];
            `,
        });
        expect(warnings.join('\n')).not.toContain('runtime path');
        expect(css).toContain('color: red; top: -4px; left: 4px; right: 4px');
        expect(css).toContain('margin: 1px 2px');
        expect(js).not.toContain('ultraStyles(');
        const [c, a, b] = result as Record<string, string>[];
        expect(c!.c).toMatch(/^_c_/);
        expect(a!.a).toMatch(/^_a_/);
        expect(b!.b).toMatch(/^_b_/);
    });

    it('detects renamed and namespace imports, and ignores other functions', async () => {
        const { result } = await bundle({
            'main.js': `
                import { ultraStyles as us } from 'ultra-light-js';
                import * as UL from 'ultra-light-js';
                import { ultraStyles } from './local.js';
                function shadow(us) { return us('.s {}'); }
                window.result = [us('.a {}'), UL.ultraStyles('.b {}'), UL['ultraStyles']('.c {}'),
                    ultraStyles('.d {}'), shadow(x => x)];
            `,
            'local.js': `export const ultraStyles = () => 'local';`,
        });
        const [a, b, c, d, e] = result as [Record<string, string>, Record<string, string>, Record<string, string>, string, string];
        expect(a.a).toMatch(/^_a_/);
        expect(b.b).toMatch(/^_b_/);
        expect(c.c).toMatch(/^_c_/);
        expect(d).toBe('local');
        expect(e).toBe('.s {}');
    });

    it('returns one object per call and one module per identical CSS', async () => {
        const { css, result } = await bundle({
            'main.js': IMPORT + `
                import { other } from './sub/other.js';
                const get = () => ultraStyles('.same { color: red }');
                window.result = [get() === get(), get(), other];
            `,
            'sub/other.js': IMPORT + `export const other = ultraStyles('.same { color: red }');`,
        });
        const [identical, first, second] = result as [boolean, object, object];
        expect(identical).toBe(true);
        expect(first).toEqual(second);
        expect(css.match(/color: red/g)).toHaveLength(1);
    });

    it('keeps CSS whose class map is empty or unused', async () => {
        const { css } = await bundle({
            'main.js': IMPORT + `ultraStyles('#only { color: red }');\nultraStyles('.unused { color: blue }');`,
        });
        expect(css).toContain('#only');
        expect(css).toContain('color: blue');
    });
});

describe('ultraStylesPlugin: scoping', () => {

    it('scopes class names only', async () => {
        const { css, result } = await bundle({
            'main.js': IMPORT + `window.result = ultraStyles(\`
                /* #comment { */
                @keyframes spin { to { opacity: 0.5 } }
                #root.card:not(#other), #x [data-a="#y{"] { animation: 1s ease-in spin, fade 2s steps(2, end) !important; }
                .card { animation-name: spin; content: "#z;"; color: #fff; }
                @media (min-width: 1px) { #root { & #nested { -webkit-animation: spin 1s var(--d, 1s) } } }
            \`);`,
        });
        expect(Object.keys(result as object)).toEqual(['card']);
        expect(css).toContain('@keyframes spin');
        expect(css).toMatch(/#root\._card_\w+:not\(#other\)/);
        expect(css).toContain('#x [data-a="#y{"]');
        expect(css).toContain('animation: 1s ease-in spin, fade 2s steps(2, end) !important');
        expect(css).toContain('animation-name: spin');
        expect(css).toContain('content: "#z;"');
        expect(css).toContain('color: #fff');
        expect(css).toContain('#nested');
        expect(css).toContain('animation: spin 1s var(--d, 1s)');
    });

    it.each(['camelCaseOnly', 'dashesOnly', 'camelCase'] as const)(
        'keys the object by original class names with localsConvention %s',
        async localsConvention => {
            const { result } = await bundle(
                { 'main.js': IMPORT + `window.result = ultraStyles('.my-item_a {} .b {}');` },
                { modules: { localsConvention } }
            );
            const styles = result as Record<string, string>;
            expect(Object.keys(styles)).toEqual(['my-item_a', 'b']);
            expect(styles['my-item_a']).toMatch(/^_my-item_a_/);
        }
    );

    it('calls the user getJSON for user modules only', async () => {
        const files: string[] = [];
        const { result } = await bundle(
            {
                'main.js': IMPORT + `import user from './user.module.css';
                    window.result = [ultraStyles('.a {}'), user];`,
                'user.module.css': '.u {}',
            },
            { modules: { getJSON: file => { files.push(file); } } }
        );
        const [styles, user] = result as Record<string, string>[];
        expect(styles!.a).toMatch(/^_a_/);
        expect(user!.u).toMatch(/^_u_/);
        expect(files.map(file => file.split(/[\\/]/).pop())).toEqual(['user.module.css']);
    });

    it.each([
        ['scopeBehaviour global', { scopeBehaviour: 'global' }],
        ['globalModulePaths', { globalModulePaths: [/ultra-/] }],
    ] as const)('keys the object by original class names with %s', async (_name, modules) => {
        const { result } = await bundle(
            { 'main.js': IMPORT + `window.result = ultraStyles('.a {} .b {}');` },
            { modules: { ...modules } }
        );
        expect(Object.keys(result as object)).toEqual(['a', 'b']);
    });

    it('applies the css.modules settings to class names', async () => {
        const { result } = await bundle(
            { 'main.js': IMPORT + `window.result = ultraStyles('.a {}');` },
            { modules: { generateScopedName: 'x-[local]' } }
        );
        expect(result).toEqual({ a: 'x-a' });
    });
});

describe('ultraStylesPlugin: fallbacks', () => {

    it.each([
        ['a runtime value', `ultraStyles(\`.a { width: \${window.width}px }\`)`, 'static'],
        ['a let variable', `let v = '.a {}'; ultraStyles(v)`, 'static'],
        ['a parameter', `const v = '.a {}'; ((v) => ultraStyles(v))('.b {}')`, 'static'],
        ['an imported const', `ultraStyles(other)`, 'static'],
        ['a cyclic const', `window.result = () => { const v = \`\${v}\`; ultraStyles(v); }`, 'static'],
        ['an empty string', `ultraStyles('')`, 'static'],
        ['a document argument', `ultraStyles('.a {}', window.document)`, 'document argument'],
        ['no argument', `ultraStyles()`, 'no CSS argument'],
        ['a local @import', `ultraStyles('@import "./x.css"; .a {}')`, '@import'],
        ['invalid CSS', `ultraStyles('.a { color: red')`, 'could not be processed'],
    ])('leaves %s on the runtime path with a warning', async (_name, code, reason) => {
        const { js, warnings } = await bundle({
            'main.js': `${IMPORT}import { other } from './other.js';\n${code};`,
            'other.js': `export const other = '.o {}';`,
        });
        expect(js).toContain('ultraStyles(');
        expect(warnings.join('\n')).toContain(reason);
        expect(warnings.join('\n')).toMatch(/main\.js:3: ultraStyles call/);
    });

    it('reports the line of the TypeScript source', async () => {
        const { warnings } = await bundle({
            'main.ts': IMPORT + `interface A {\n  a: string;\n}\n\nultraStyles(String(1));`,
        });
        expect(warnings.join('\n')).toContain('main.ts:6:');
    });

    it.each([
        ['css.modules is disabled', { modules: false }],
        ['lightningcss', { transformer: 'lightningcss' }],
    ] as [string, CSSOptions][])('stays runtime when %s', async (reason, options) => {
        const { js, warnings } = await bundle({ 'main.js': IMPORT + `ultraStyles('.a {}');` }, options);
        expect(js).toContain('ultraStyles(');
        expect(warnings.join('\n')).toContain(reason);
    });

    it('stays runtime when localsConvention makes two class names collide', async () => {
        const { warnings } = await bundle(
            { 'main.js': IMPORT + `ultraStyles('.a-b {} .aB {}');` },
            { modules: { localsConvention: 'camelCaseOnly' } }
        );
        expect(warnings.join('\n')).toContain('collide');
    });
});

describe('ultraStylesPlugin: url()', () => {

    const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';

    it('resolves relative url() from each source file', async () => {
        const sheet = `ultraStyles('.a { background: url(./i.svg?v) }')`;
        const { css } = await bundle({
            'main.js': `${IMPORT}import './sub/other.js';\n${sheet};`,
            'sub/other.js': IMPORT + `${sheet};`,
            'i.svg': svg,
            'sub/i.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="2"/>',
        });
        expect(css.match(/data:image\/svg/g)).toHaveLength(2);
        expect(css).toContain("width='2'");
    });

    it('leaves absolute and external urls, including @import', async () => {
        const { css, warnings } = await bundle({
            'main.js': IMPORT + `ultraStyles('@import url("https://a.test/f.css"); .a { background: url(https://a.test/i.png), url(/p.png) }');`,
        });
        expect(warnings.join('\n')).not.toContain('runtime path');
        expect(css).toContain('https://a.test/i.png');
        expect(css).toContain('/p.png');
    });

    it('fails the build on a missing relative url()', async () => {
        await expect(bundle({
            'main.js': IMPORT + `ultraStyles('.a { background: url(missing.png) }');`,
        })).rejects.toThrow(/main\.js:2: url\(missing\.png\) points to a missing file/);
    });
});

describe('ultraStylesPlugin: dev server', () => {

    it('serves virtual modules by URL with a source map, and updates them on change', async () => {
        const source = IMPORT + `export const a = ultraStyles(\`\n  .a { color: red }\n\`);\n`;
        const root = project({ 'src/main.ts': source });
        const server = await createServer({
            configFile: false,
            root,
            logLevel: 'silent',
            css: { devSourcemap: true },
            plugins: [ultraStylesPlugin()],
            resolve: { alias: { 'ultra-light-js': join(root, 'src/main.ts') } },
            server: { middlewareMode: true, ws: false, watch: null },
            optimizeDeps: { noDiscovery: true },
        });
        try {
            const load = async (): Promise<{ url: string; css: string }> => {
                const js = await server.transformRequest('/src/main.ts');
                const url = /"([^"]*ultra-\w+\.module\.css)"/.exec(js!.code)![1]!;
                expect(js!.map).toBeTruthy();
                const module = await server.transformRequest(url);
                return { url, css: module!.code };
            };
            const first = await load();
            expect(first.css).toContain('color: red');
            const map = /sourceMappingURL=data:application\/json;base64,([A-Za-z0-9+/=]+)/.exec(first.css)![1]!;
            expect(Buffer.from(map, 'base64').toString()).toContain('main.ts');

            writeFileSync(join(root, 'src/main.ts'), source.replace('red', 'blue'));
            server.moduleGraph.invalidateAll();
            const second = await load();
            expect(second.url).not.toBe(first.url);
            expect(second.css).toContain('color: blue');
        } finally {
            await server.close();
        }
    });
});
