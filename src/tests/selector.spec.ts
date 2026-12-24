// @vitest-environment happy-dom
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import {
    UltraActivity, UltraComponent, UltraLink, ultraScope, ultraSelector, ultraState
} from '../ultra-light.js';

const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve(undefined)));

describe('ultraSelector', () => {
    it('notifies only the previous and the new key', () => {
        const [get, set] = ultraState(0);
        const selected = ultraSelector(get);
        const calls: [number, boolean][] = [];
        [1, 2, 3].forEach(id => selected(id)(is => calls.push([id, is])));
        expect(calls).toEqual([]);

        set(1);
        expect(calls).toEqual([[1, true]]);
        calls.length = 0;
        set(2);
        expect(calls).toEqual([[1, false], [2, true]]);
    });

    it('subscribes to the source once, and ignores an unchanged key', () => {
        const [get, set] = ultraState({ id: 1 });
        const source = vi.fn(() => get().id);
        const selected = ultraSelector(source);
        const fn = vi.fn();
        selected(1)(fn);
        selected(2)(fn);
        set({ id: 1 });
        expect(source).toHaveBeenCalledTimes(2);
        expect(fn).not.toHaveBeenCalled();
    });

    it('does not track the states that a callback reads', () => {
        const [get, set] = ultraState(0);
        const [label, setLabel] = ultraState('a');
        const source = vi.fn(get);
        ultraSelector(source)(1)(() => { label(); });
        set(1);
        setLabel('b');
        expect(source).toHaveBeenCalledTimes(2);
    });

    it('reports the current selection when a callback changes it', () => {
        const [get, set] = ultraState(1);
        const selected = ultraSelector(get);
        const second = vi.fn();
        selected(1)(is => { if (!is) set(3); });
        selected(2)(second);
        set(2);
        expect(second).not.toHaveBeenCalledWith(true);
    });

    it('keeps the other callbacks of a key, and isolates a throwing one', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const [get, set] = ultraState(0);
        const selected = ultraSelector(get);
        const removed = vi.fn();
        const kept = vi.fn();
        const unsubscribe = selected(1)(removed);
        selected(1)(() => { throw new Error('boom'); });
        selected(1)(kept);
        unsubscribe();
        unsubscribe();
        set(1);
        expect(removed).not.toHaveBeenCalled();
        expect(kept).toHaveBeenCalledWith(true);
        expect(error).toHaveBeenCalledTimes(1);
        error.mockRestore();
    });

    it('subscribes a key again after its last callback left', () => {
        const [get, set] = ultraState(0);
        const selected = ultraSelector(get);
        selected(1)(() => {})();
        const fn = vi.fn();
        selected(1)(fn);
        set(1);
        expect(fn).toHaveBeenCalledWith(true);
    });

    it('works as a trigger subscriber, and stops on component teardown', () => {
        const [get, set] = ultraState('');
        const selected = ultraSelector(get);
        const paint = vi.fn((node: HTMLLIElement) => { node.classList.toggle('sel', get() === 'a'); });
        const li = UltraComponent({
            component: '<li></li>',
            trigger: [{ subscriber: selected('a'), triggerFunction: paint }]
        });
        set('a');
        expect(li.classList.contains('sel')).toBe(true);
        void li._cleanup?.();
        set('');
        expect(paint).toHaveBeenCalledTimes(1);
    });

    it('is disposed with its ultraScope', () => {
        const [get, set] = ultraState(0);
        const fn = vi.fn();
        const [, dispose] = ultraScope(() => ultraSelector(get)(1)(fn));
        dispose();
        set(1);
        expect(fn).not.toHaveBeenCalled();
    });

    it('types the key', () => {
        const [get] = ultraState(0);
        expectTypeOf(ultraSelector(get)).parameter(0).toEqualTypeOf<number>();
    });
});

describe('shared props', () => {
    it('ignores a non-function returned by a trigger or onMount', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const [get, set, subscribe] = ultraState(0);
        const assign = ((node: HTMLElement) => node.textContent = String(get())) as (node: HTMLElement) => void;
        const p = UltraComponent({
            component: '<p></p>',
            trigger: [{ subscriber: subscribe, triggerFunction: assign }],
            onMount: [assign, node => Promise.resolve(assign(node))]
        });
        await frame();
        set(1);
        set(2);
        void p._cleanup?.();
        expect(error).not.toHaveBeenCalled();
        error.mockRestore();
    });

    it('skips mount work when the scope is disposed first', async () => {
        const [, , subscribe] = ultraState(0);
        const run = vi.fn();
        const onMount = vi.fn();
        const [, dispose] = ultraScope(() => {
            UltraLink({ href: '/a', onMount: [onMount] });
            UltraActivity({
                component: '<p></p>',
                mode: { state: () => true, subscriber: subscribe },
                trigger: [{ subscriber: subscribe, triggerFunction: run, runOnMount: true }]
            });
        });
        dispose();
        await frame();
        expect(onMount).not.toHaveBeenCalled();
        expect(run).not.toHaveBeenCalled();
    });
});
