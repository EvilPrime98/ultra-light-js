/** @jsxRuntime automatic */
/** @jsxImportSource .. */
import { bench, describe } from 'vitest';
import { Window } from 'happy-dom';

// Same caveat as parse-html-string.bench.ts: happy-dom measures JS-side overhead
// only. Each pair builds the same DOM, so compare `jsx` with `UltraComponent`.
// bench/browser/ measures the same comparison in a real browser.
const BENCH_OPTS = { time: 500, warmupTime: 200 };

const happyWindow = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, { window: happyWindow, document: happyWindow.document });

const { UltraComponent } = await import('../ultra-light.js');

const text = (value: string): Text => document.createTextNode(value);
const onClick = (): void => {};
const items = Array.from({ length: 50 }, (_, i) => `item ${i}`);

describe('jsx vs UltraComponent: empty element', () => {
    bench('UltraComponent', () => {
        UltraComponent({ component: '<div></div>' });
    }, BENCH_OPTS);
    bench('jsx', () => {
        <div />;
    }, BENCH_OPTS);
});

describe('jsx vs UltraComponent: element with props', () => {
    bench('UltraComponent', () => {
        UltraComponent({
            component: '<button></button>',
            className: ['a', 'b'],
            attributes: { id: 'x', 'data-k': 'v' },
            styles: { color: 'red' },
            eventHandler: { click: onClick },
            children: [text('ok')],
        });
    }, BENCH_OPTS);
    bench('jsx', () => {
        <button className="a b" id="x" data-k="v" style={{ color: 'red' }} onClick={onClick}>ok</button>;
    }, BENCH_OPTS);
});

describe('jsx vs UltraComponent: list of 50 items, then cleanup', () => {
    bench('UltraComponent', () => {
        const list = UltraComponent({
            component: '<ul></ul>',
            children: items.map(item => UltraComponent({ component: '<li></li>', children: [text(item)] })),
        });
        list._cleanup?.();
    }, BENCH_OPTS);
    bench('jsx', () => {
        const list = <ul>{items.map(item => <li key={item}>{item}</li>)}</ul>;
        list._cleanup?.();
    }, BENCH_OPTS);
});
