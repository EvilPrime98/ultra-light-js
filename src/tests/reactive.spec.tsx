/** @jsxRuntime automatic */
/** @jsxImportSource .. */
// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import {
    UltraActivity, UltraComponent, UltraFragment, UltraLink, UltraRouter,
    ultraDispose, ultraEffect, ultraList, ultraReplaceChildren, ultraState, ultraStyles
} from '../ultra-light.js';

describe('silent failures (#64)', () => {
    it('renders plain string children as text, never as HTML', () => {
        const p = UltraComponent({ component: '<p></p>', children: ['Hello <img>'] });
        expect(p.textContent).toBe('Hello <img>');
        expect(p.children).toHaveLength(0);
    });
    it('keeps every root of a markup string child', () => {
        const ul = UltraComponent({ component: '<ul></ul>', children: ['<li>a</li><li>b</li>'] });
        expect(ul.innerHTML).toBe('<li>a</li><li>b</li>');
    });
    it('leaves shift, _blank and external clicks to the browser', () => {
        const click = (link: HTMLElement, init = {}) => {
            const event = new MouseEvent('click', { cancelable: true, ...init });
            link.dispatchEvent(event);
            return event.defaultPrevented;
        };
        expect(click(UltraLink({ href: '/x' }), { shiftKey: true })).toBe(false);
        expect(click(UltraLink({ href: '/x', attributes: { target: '_blank' } }))).toBe(false);
        expect(click(UltraLink({ href: 'https://example.com/' }))).toBe(false);
    });
    it('decodes route params', () => {
        window.history.pushState({}, '', '/u/jos%C3%A9');
        let id: string | undefined;
        UltraRouter({ path: '/u/:id', component: p => { id = p!.id; return '<p></p>'; } });
        expect(id).toBe('josé');
    });
    it('restores the authored display value', () => {
        const [get, set, subscribe] = ultraState(true);
        const el = UltraActivity({ component: '<div></div>', styles: { display: 'flex' }, mode: { state: get, subscriber: subscribe } });
        expect(el.style.display).toBe('flex');
        set(false); set(true);
        expect(el.style.display).toBe('flex');
    });
    it('does not clean a child that ultraReplaceChildren keeps', () => {
        const cleanup = vi.fn();
        const item = UltraComponent({ component: '<li></li>', cleanup: [cleanup] });
        const ul = UltraComponent({ component: '<ul></ul>', children: [item] });
        ultraReplaceChildren(ul, item);
        expect(cleanup).not.toHaveBeenCalled();
    });
    it('injects styles into each document', () => {
        const other = document.implementation.createHTMLDocument();
        ultraStyles('.a{color:red}');
        ultraStyles('.a{color:red}', other);
        expect(other.getElementById('ultra-styles')).not.toBeNull();
    });
});

describe('disposal covers the subtree (#64)', () => {
    const wrappers: [string, (child: HTMLElement) => HTMLElement][] = [
        ['UltraFragment', c => UltraComponent({ component: '<div></div>', children: [UltraFragment(c)] })],
        ['append', c => { const p = UltraComponent({ component: '<div></div>' }); p.append(c); return p; }],
        ['UltraActivity', c => UltraActivity({ component: c, mode: { state: () => true, subscriber: () => () => {} } })],
        ['vanilla wrapper', c => { const p = UltraComponent({ component: '<div></div>' }); const w = document.createElement('div'); w.append(c); p.append(w); return p; }],
    ];
    it.each(wrappers)('%s: runs the inner cleanup exactly once', (_name, wrap) => {
        const cleanup = vi.fn();
        const root = wrap(UltraComponent({ component: '<i></i>', cleanup: [cleanup] })) as HTMLElement & { _cleanup: () => void };
        root._cleanup();
        root._cleanup();
        expect(cleanup).toHaveBeenCalledTimes(1);
    });
});

describe('bindings', () => {
    it('updates text and attributes, and stops on cleanup', () => {
        const [count, setCount] = ultraState(1);
        const el = <h1 title={count} class={() => count() > 1 ? 'many' : 'one'}>Count: {count} ({() => count() * 2})</h1>;
        expect(el.textContent).toBe('Count: 1 (2)');
        setCount(2);
        expect([el.textContent, el.title, el.className]).toEqual(['Count: 2 (4)', '2', 'many']);
        el._cleanup!();
        setCount(3);
        expect(el.textContent).toBe('Count: 2 (4)');
    });
    it('tracks only the states read by the last run', () => {
        const [flag, setFlag] = ultraState(true);
        const [a, setA] = ultraState('a');
        const [b] = ultraState('b');
        const run = vi.fn(() => { if (flag()) a(); else b(); });
        ultraEffect(run);
        setFlag(false);
        setA('z');
        expect(run).toHaveBeenCalledTimes(2);
    });
    it('reuses rows by key', () => {
        const [items, setItems] = ultraState([1, 2, 3]);
        const cleanup = vi.fn();
        const ul = document.createElement('ul');
        ultraList(ul, items, n => n, n => <li cleanup={[cleanup]}>{n}</li>);
        const third = ul.children[2];
        setItems([3, 1]);
        expect(ul.textContent).toBe('31');
        expect(ul.children[0]).toBe(third);
        expect(cleanup).toHaveBeenCalledTimes(1);
    });
});

describe('dispose walk', () => {
    it('reaches a cleanup on a nested text node and on a deep descendant', () => {
        const [get, set] = ultraState('a');
        const text = (<span>{get}</span>) as HTMLElement;
        const inner = document.createElement('div');
        inner.appendChild(text);
        const root = document.createElement('section');
        root.appendChild(document.createComment('c'));
        root.appendChild(inner);
        ultraReplaceChildren(root);
        set('b');
        expect(text.textContent).toBe('a');
    });
    it('keeps incoming nodes alive in ultraReplaceChildren', () => {
        const [get, set] = ultraState('a');
        const kept = (<b>{get}</b>) as HTMLElement;
        const parent = document.createElement('div');
        parent.appendChild(kept);
        ultraReplaceChildren(parent, kept);
        set('b');
        expect(kept.textContent).toBe('b');
    });
    it('tears down trigger subscription and pending cleanup together', () => {
        const [, set, subscribe] = ultraState(0);
        const pending = vi.fn();
        const el = UltraComponent({
            component: '<i></i>',
            trigger: [{ subscriber: subscribe, triggerFunction: () => pending }]
        });
        set(1);
        el._cleanup!();
        expect(pending).toHaveBeenCalledTimes(1);
        set(2);
        expect(pending).toHaveBeenCalledTimes(1);
    });
});

describe('dispose robustness', () => {
    it('disposes later siblings when a cleanup removes its own node', () => {
        const calls: number[] = [];
        const parent = document.createElement('div');
        [0, 1, 2].forEach(i => {
            const child = document.createElement('span') as HTMLElement & { _cleanup?: () => void };
            child._cleanup = () => {
                calls.push(i);
                if (i === 0) child.remove();
            };
            parent.appendChild(child);
        });
        ultraDispose(parent);
        expect(calls).toEqual([0, 1, 2]);
    });
    it('still runs the pending trigger cleanup when an unsubscribe throws', () => {
        const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const pending = vi.fn();
        const el = UltraComponent({
            component: '<div></div>',
            trigger: [{
                subscriber: (cb: () => void) => { cb(); return () => { throw new Error('boom'); }; },
                triggerFunction: () => pending
            }]
        });
        ultraDispose(el);
        expect(pending).toHaveBeenCalledTimes(1);
        spy.mockRestore();
    });
});
