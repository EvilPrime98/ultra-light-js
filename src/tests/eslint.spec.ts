import { describe, expect, expectTypeOf, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import plugin, { type UltraLightRuleName } from '../../eslint/plugin.js';

const IMPORT = `import { UltraComponent, UltraActivity, ultraState, ultraStyles } from 'ultra-light-js';\n`;

function lint(name: UltraLightRuleName, code: string, filename = 'app.tsx', options: unknown[] = []): number {
    const messages = new Linter().verify(code, {
        files: ['**/*.{ts,tsx}'],
        languageOptions: {
            parser: tseslint.parser as Linter.Parser,
            parserOptions: { ecmaFeatures: { jsx: true } },
        },
        plugins: { 'ultra-light': plugin },
        rules: { [`ultra-light/${name}`]: ['error', ...options] },
    }, { filename });
    const fatal = messages.find((message) => message.fatal);
    if (fatal) throw new Error(fatal.message);
    return messages.length;
}

const CASES: Record<UltraLightRuleName, [reported: string, accepted: string]> = {
    'named-trigger-function': [
        `UltraComponent({ trigger: [{ triggerFunction: () => {} }] });`,
        `UltraComponent({ trigger: [{ triggerFunction: paint }] });`,
    ],
    'trigger-requires-on-mount': [
        `UltraComponent({ trigger: [{ subscriber: s, triggerFunction: paint }] });`,
        `UltraComponent({ trigger: [{ subscriber: s, triggerFunction: paint }], onMount: [paint] });`,
    ],
    'paint-returns-nothing': [
        `const paint = ($n) => $n.id; UltraComponent({ trigger: [{ triggerFunction: paint }] });`,
        `const paint = ($n) => { $n.id = 'a'; }; UltraComponent({ trigger: [{ triggerFunction: paint }] });`,
    ],
    'no-query-selector': [
        `document.querySelector('.x');`,
        `document.querySelector('#app');`,
    ],
    'no-data-attributes': [
        `const $a = '<p data-id="1"></p>';`,
        `const $a = '<p id="1"></p>';`,
    ],
    'no-async-paint': [
        `const paint = async () => {}; UltraComponent({ trigger: [{ triggerFunction: paint }] });`,
        `const paint = () => {}; UltraComponent({ trigger: [{ triggerFunction: paint }] });`,
    ],
    'trigger-subscribes-read-state': [
        `const [get, set, subscribe] = ultraState(0); const paint = () => { get(); };
         UltraComponent({ trigger: [{ subscriber: other, triggerFunction: paint }] });`,
        `const [get, set, subscribe] = ultraState(0); const paint = () => { get(); };
         UltraComponent({ trigger: [{ subscriber: subscribe, triggerFunction: paint }] });`,
    ],
    'no-binding-helpers': [
        `function bind() { return { trigger: [] }; }`,
        `function options() { return { onMount: true }; }`,
    ],
    'no-dom-write-in-handler': [
        `UltraComponent({ eventHandler: { click: (e) => { e.target.textContent = 'a'; } } });`,
        `UltraComponent({ eventHandler: { click: () => { save(); } } });`,
    ],
    'pure-paint': [
        `const [get, set] = ultraState(0); const paint = () => { set(1); };
         UltraComponent({ trigger: [{ triggerFunction: paint }] });`,
        `const [get] = ultraState(0); const paint = () => { get(); };
         UltraComponent({ trigger: [{ triggerFunction: paint }] });`,
    ],
    'no-event-delegation': [
        `UltraComponent({ eventHandler: { click: (e) => { e.target.closest('li'); } } });`,
        `UltraComponent({ component: '<button type="button"></button>' });`,
    ],
    'no-module-state': [
        `const [get] = ultraState(0);`,
        `function Card() { const [get] = ultraState(0); }`,
    ],
    'setters-as-callbacks': [
        `const [get, set] = ultraState(0); Card({ update: set });`,
        `const [get, set] = ultraState(0); Card({ onUpdate: set });`,
    ],
    'no-nested-components': [
        `function Page() { function Card() {} }`,
        `function Card() {} function Page() {}`,
    ],
    'no-late-subscribe': [
        `const [get, set, subscribe] = ultraState(0); setTimeout(() => { subscribe(paint); });`,
        `const [get, set, subscribe] = ultraState(0); subscribe(paint);`,
    ],
    'query-getters-called': [
        `const query = ultraQuery({}); if (query.isFetching) {}`,
        `const query = ultraQuery({}); if (query.isFetching()) {}`,
    ],
    'no-async-error-boundary': [
        `UltraErrorBoundary({ factories: [async () => {}] });`,
        `UltraErrorBoundary({ factories: [() => {}] });`,
    ],
    'no-plain-text-children': [
        `UltraActivity({ children: ['hello'] });`,
        `UltraComponent({ children: ['hello'] });`,
    ],
    'no-native-replace-children': [
        `node.innerHTML = '';`,
        `node.textContent = '';`,
    ],
    'no-double-own': [
        `function f() { const ctx = UltraContext(); ctx.own(); ctx.own(); }`,
        `function f() { const ctx = UltraContext(); ctx.own(); }`,
    ],
    'no-manual-dom': [
        `document.createElement('div');`,
        `document.body.appendChild(node);`,
    ],
    'paint-naming': [
        `UltraComponent({ trigger: [{ triggerFunction: update }] });`,
        `UltraComponent({ trigger: [{ triggerFunction: paintList }] });`,
    ],
    'dollar-node-names': [
        `const card = UltraComponent({});`,
        `const $card = UltraComponent({});`,
    ],
    'module-level-styles': [
        `function Card() { ultraStyles('.a{}'); }`,
        `ultraStyles('.a{}');`,
    ],
    'no-store-writes': [
        `import { user } from './stores/user'; user.name.set('a');`,
        `import { user } from './stores/user'; user.rename('a');`,
    ],
    'listener-needs-cleanup': [
        `function f() { window.addEventListener('resize', onResize); }`,
        `function f() { window.addEventListener('resize', onResize);
         return () => window.removeEventListener('resize', onResize); }`,
    ],
    'button-has-type': [
        `const $a = <button />;`,
        `const $a = <button type="button" />;`,
    ],
    'no-state-read-in-jsx': [
        `const [get] = ultraState(0); const $a = <p>{get()}</p>;`,
        `const [get, set, subscribe] = ultraState(0);
         const $a = <p trigger={[{ subscriber: subscribe, triggerFunction: paint }]}>{get()}</p>;`,
    ],
    'no-react-props': [
        `const $a = <input defaultValue="a" />;`,
        `const $a = <input value="a" />;`,
    ],
    'no-markup-string-in-jsx': [
        `const $a = <div>{'<p>a</p>'}</div>;`,
        `const $a = <div>{'a'}</div>;`,
    ],
};

const STATE = `const [get, set, subscribe] = ultraState(0);\n`;
const wired = (props: string): string => `UltraComponent({ ${props} });`;
const paintedBy = (body: string): string =>
    `const paint = ($n) => { ${body} }; ${wired('trigger: [{ subscriber: s, triggerFunction: paint }], onMount: [paint]')}`;
const onClick = (body: string): string => wired(`eventHandler: { click: on((e) => { ${body} }) }`);

const EDGES: [rule: UltraLightRuleName, reports: number, code: string][] = [
    ['named-trigger-function', 0, wired('trigger: [{ triggerFunction: () => {}, runOnMount: true }]')],
    ['named-trigger-function', 1, wired('trigger: [{ triggerFunction: () => {}, runOnMount: false }]')],

    ['trigger-requires-on-mount', 0, wired('trigger: [{ triggerFunction: paint, runOnMount: true }]')],
    ['trigger-requires-on-mount', 1, wired('trigger: [{ triggerFunction: paint, runOnMount: false }]')],
    ['trigger-requires-on-mount', 1, wired('trigger: [{ triggerFunction: paint, runOnMount: true }, { triggerFunction: other }]')],
    ['trigger-requires-on-mount', 0, `const $a = <p trigger={[{ triggerFunction: paint, runOnMount: true }]} />;`],
    ['trigger-requires-on-mount', 1, wired('trigger: [{ triggerFunction: () => {} }]')],
    ['trigger-requires-on-mount', 0, wired('trigger: [{ triggerFunction: () => {} }], onMount: [paint]')],
    ['trigger-requires-on-mount', 0, wired('trigger: [{ triggerFunction: paint }], onMount: [...all]')],
    ['trigger-requires-on-mount', 0, wired('trigger: [{ triggerFunction: paint }], onMount: mounts')],
    ['trigger-requires-on-mount', 0, `const boot = () => { paint(); }; ${wired('trigger: [{ triggerFunction: paint }], onMount: [boot]')}`],
    ['trigger-requires-on-mount', 1, `const boot = () => { other(); }; ${wired('trigger: [{ triggerFunction: paint }], onMount: [boot, extern]')}`],
    ['trigger-requires-on-mount', 0, wired('...rest, trigger: [{ triggerFunction: paint }]')],
    ['trigger-requires-on-mount', 0, wired('trigger: triggers')],
    ['trigger-requires-on-mount', 0, wired('trigger: [{ subscriber: s }]')],
    ['trigger-requires-on-mount', 1, `const $a = <p trigger={[{ triggerFunction: paint }]} />;`],
    ['trigger-requires-on-mount', 0, `const $a = <p {...rest} trigger={[{ triggerFunction: paint }]} />;`],

    ['paint-returns-nothing', 0, paintedBy('return () => {};')],
    ['paint-returns-nothing', 0, paintedBy('return undefined;')],
    ['paint-returns-nothing', 0, paintedBy('return cleanup;')],
    ['paint-returns-nothing', 0, paintedBy('if (!$n) return; [1].map((x) => x);')],
    ['paint-returns-nothing', 1, paintedBy('return 1;')],
    ['paint-returns-nothing', 1, `function paint() { return $n.id; } ${wired('trigger: [{ triggerFunction: paint }], onMount: [{ triggerFunction: paint }]')}`],

    ['no-query-selector', 0, `document.getElementById('root'); run();`],
    ['no-query-selector', 1, 'document.getElementsByClassName(`x ${y}`);'],
    ['no-data-attributes', 1, `node.dataset.id = '1';`],
    ['no-data-attributes', 1, wired(`attributes: { 'data-id': '1', title: 'a' }`)],
    ['no-data-attributes', 1, 'const $a = <p data-id="1" />;'],
    ['no-data-attributes', 0, wired('attributes: attrs')],

    ['trigger-subscribes-read-state', 1, `${STATE}${wired('mode: { state: get, subscriber: other }')}`],
    ['trigger-subscribes-read-state', 0, `${STATE}${wired('mode: { state: get, subscriber: subscribe }')}`],
    ['trigger-subscribes-read-state', 1, `${STATE}${wired('mode: { state: () => get(), subscriber: other }')}`],
    ['trigger-subscribes-read-state', 0, `${STATE}${wired('mode: { state: get, subscriber: makeSubscriber() }')}`],
    ['trigger-subscribes-read-state', 0, `${STATE}${wired('mode: modes, trigger: triggers')}`],
    ['trigger-subscribes-read-state', 1, `${STATE}const $a = <p mode={{ state: get, subscriber: other }} />;`],
    ['trigger-subscribes-read-state', 1, `${STATE}const paint = () => { get(); }; const $a = <p trigger={[{ subscriber: other, triggerFunction: paint }]} />;`],
    ['trigger-subscribes-read-state', 0, `${STATE}const subs = [subscribe]; const paint = () => { [1].forEach(() => get()); }; ${wired('trigger: [{ subscriber: subs, triggerFunction: paint }, { subscriber: s }]')}`],
    ['trigger-subscribes-read-state', 1, `const paint = () => { store.user?.get(); }; ${wired('trigger: [{ subscriber: other.subscribe, triggerFunction: paint }]')}`],
    ['trigger-subscribes-read-state', 0, `const paint = () => { store.user!.get(); }; ${wired('trigger: [{ subscriber: [store.user.subscribe], triggerFunction: paint }]')}`],

    ['no-binding-helpers', 1, `const bind = () => ({ onMount: [] });`],
    ['no-binding-helpers', 0, `function f() { return; }`],

    ['no-dom-write-in-handler', 1, onClick(`e.target.style.color = 'red';`)],
    ['no-dom-write-in-handler', 1, onClick(`e.target.classList.add('a');`)],
    ['no-dom-write-in-handler', 1, onClick(`ultraReplaceChildren(node, '<p></p>');`)],
    ['no-dom-write-in-handler', 1, onClick(`node.setAttribute('a', 'b');`)],
    ['no-dom-write-in-handler', 0, onClick(`list.add(1); count = 1; total.value = 2;`)],
    ['no-dom-write-in-handler', 1, `const save = () => { node.hidden = true; }; const $a = <button type="button" onClick={save} />;`],
    ['no-dom-write-in-handler', 1, `const $a = <p eventHandler={{ click: () => { node.disabled = true; } }} />;`],
    ['no-dom-write-in-handler', 0, `const $a = <Card onClick={() => { node.hidden = true; }} />;`],
    ['no-dom-write-in-handler', 0, wired('eventHandler: handlers') + `const $a = <p eventHandler={handlers} />;`],

    ['no-event-delegation', 1, `const $a = <button type="button" onClick={(e) => e.target.matches('li')} />;`],
    ['no-event-delegation', 0, onClick(`node.closest('li'); other.target.closest('li');`)],
    ['no-event-delegation', 0, wired('eventHandler: { click: () => {} }')],
    ['no-event-delegation', 1, wired('component: `<div><button></button></div>`')],
    ['no-event-delegation', 1, `const $a = <Card component="<div><input></div>" />;`],

    ['no-module-state', 0, `export const value = make();`],
    ['setters-as-callbacks', 0, `${STATE}Card({ get, set, subscribe });`],
    ['setters-as-callbacks', 0, `${STATE}card({ update: set }); Card(props); UltraThing({ update: set });`],
    ['setters-as-callbacks', 1, `${STATE}const $a = <Card update={set} {...rest} />;`],
    ['setters-as-callbacks', 0, `${STATE}const $a = <p update={set} />;`],
    ['no-nested-components', 1, `const Page = () => { const Card = () => null; };`],

    ['no-late-subscribe', 1, `async function f() { await load(); store.user.subscribe(paint); }`],
    ['no-late-subscribe', 1, `load().then(() => { store.subscribe(paint); });`],
    ['no-late-subscribe', 1, onClick('store.subscribe(paint);')],
    ['no-late-subscribe', 0, `const off = store.subscribe(paint); function f() { store.subscribe(paint); }`],

    ['query-getters-called', 1, `const { isFetching } = ultraQuery({}); const a = !isFetching;`],
    ['query-getters-called', 3, `const q = ultraQuery({}); const a = q.error ? 1 : 2; const b = q.cache && 1; const $c = <p>{q.hasError}</p>;`],
    ['query-getters-called', 0, `const q = ultraQuery({}); const get = q.error; const error = 1; if (error) {}`],
    ['query-getters-called', 0, `const q = other(); if (q.error) {} if (q['cache']) {}`],

    ['no-async-error-boundary', 1, `const load = async () => {}; UltraErrorBoundary({ factories: load });`],
    ['no-async-error-boundary', 1, `const $a = <UltraErrorBoundary factories={[async () => {}, ,]} />;`],
    ['no-async-error-boundary', 0, `const $a = <UltraErrorBoundary />; UltraErrorBoundary({});`],

    ['no-plain-text-children', 1, `UltraFragment('a', '<p></p>');`],
    ['no-plain-text-children', 1, `ultraReplaceChildren(node, 'a');`],
    ['no-plain-text-children', 1, `UltraComponent({ children: ['a <b>b</b>'] });`],
    ['no-plain-text-children', 0, 'UltraActivity({ children: [`${x}`, `<p>${x}</p>`, $node, ,] });'],
    ['no-plain-text-children', 1, `import { U } from './utils/ultra'; import { UltraLink as L } from 'ultra-light-js'; L({ children: ['a <i>'] }); U({ children: kids });`],

    ['no-native-replace-children', 2, `node.replaceChildren(); node.outerHTML = ''; count = 1;`],
    ['no-manual-dom', 2, `node.append(child); node.ownerDocument.createTextNode('a'); run();`],
    ['no-manual-dom', 0, `url.searchParams.append('a', 'b'); const data = new FormData(); data.append('a', 'b');`],
    ['no-manual-dom', 0, `const $root = document.getElementById('app'); $root.appendChild(node); document.querySelector('body').append(node);`],
    ['no-manual-dom', 1, `const $list = document.getElementById('list'); $list.appendChild(node);`],
    ['no-double-own', 0, `function f() { const a = UltraContext(); const b = UltraContext(); a.own(); b.own(); other.own(); x.y.own(); }`],

    ['paint-naming', 1, wired('trigger: [{ triggerFunction: view.update }]')],
    ['paint-naming', 0, wired('trigger: [{ triggerFunction: () => {} }, { triggerFunction: mountList }]')],
    ['dollar-node-names', 1, paintedBy('').replace('($n)', '(node)')],
    ['dollar-node-names', 1, `const mount = (node) => {}; const $a = <p onMount={[mount]} />;`],
    ['dollar-node-names', 2, `const a = <p />; const b = <UltraLink />;`],
    ['dollar-node-names', 0, wired('onMount: mounts') + `const a = <Card />; const b = 1; let c;`],

    ['no-state-read-in-jsx', 1, `${STATE}const $a = <p title={get()} />;`],
    ['no-state-read-in-jsx', 1, `const $a = <ul>{items.map(() => store.get())}</ul>;`],
    ['no-state-read-in-jsx', 0, `${STATE}const $a = <p onClick={() => get()}>{() => get()}</p>; const b = get();`],
    ['no-state-read-in-jsx', 0, `${STATE}const $a = <p cleanup={get()} trigger={triggers}>{get()}</p>;`],
    ['no-state-read-in-jsx', 1, `${STATE}const $a = <>{get()}</>;`],

    ['no-react-props', 1, `const $a = <path strokeWidth="1" />;`],
    ['no-react-props', 0, `const $a = <Card ref={r} />; const $b = <my-el ref={r} />; const $c = <ui.Box ref={r} />;`],

    ['no-markup-string-in-jsx', 2, `const $a = <div>{ok ? '<p>a</p>' : '<p>b</p>'}</div>;`],
    ['no-markup-string-in-jsx', 1, `const $a = <div>{ok && ['<p>a</p>']}</div>;`],
    ['no-markup-string-in-jsx', 1, 'const $a = <ul>{items.map((i) => `<li>${i}</li>`)}</ul>;'],
    ['no-markup-string-in-jsx', 1, `const $a = <ul>{items.map((i) => { return '<li></li>'; })}</ul>;`],
    ['no-markup-string-in-jsx', 0, `const $a = <ul title="<p>">{items.map(render)}{}</ul>;`],
];

describe('ultra-light-js/eslint', () => {

    it.each(Object.entries(CASES))('%s', (name, [reported, accepted]) => {
        const rule = name as UltraLightRuleName;
        expect(lint(rule, IMPORT + reported)).toBeGreaterThan(0);
        expect(lint(rule, IMPORT + accepted)).toBe(0);
    });

    it.each(EDGES)('%s reports %i for %s', (rule, count, code) => {
        expect(lint(rule, IMPORT + code)).toBe(count);
    });

    it('covers every rule and enables it in the recommended config', () => {
        const names = Object.keys(CASES).sort();
        expect(Object.keys(plugin.rules).sort()).toEqual(names);
        expect(Object.keys(plugin.configs.recommended.rules ?? {}).sort())
            .toEqual(names.map((name) => `ultra-light/${name}`));
    });

    it('reports only in ultra-light-js files', () => {
        const code = `document.querySelector('.x');`;
        expect(lint('no-query-selector', code, 'app.ts')).toBe(0);
        expect(lint('no-query-selector', `import 'react';\n${code}`)).toBe(0);
        expect(lint('no-query-selector', `/** @jsxImportSource preact */\n${code}`)).toBe(0);
        expect(lint('no-query-selector', code)).toBe(1);
        expect(lint('no-query-selector', `import { U } from './utils/ultra';\n${code}`, 'app.ts')).toBe(1);
    });

    it('accepts rule options', () => {
        const query = IMPORT + `document.querySelector('.x');`;
        expect(lint('no-query-selector', query, 'app.ts', [{ allow: ['.x'] }])).toBe(0);
        const state = IMPORT + `const [get] = ultraState(0);`;
        expect(lint('no-module-state', state, 'app.ts', [{ allowFiles: 'app' }])).toBe(0);
    });

    it('takes its version from the package', () => {
        const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };
        expect(plugin.meta.version).toBe(pkg.version);
    });

    it('is typed for flat configs', () => {
        expectTypeOf(plugin.configs.recommended).toEqualTypeOf<Linter.Config>();
    });
});
