/** @jsxRuntime automatic */
/** @jsxImportSource .. */
import { afterAll, beforeAll, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { Window } from 'happy-dom';
import {
    UltraActivity,
    UltraComponent,
    UltraErrorBoundary,
    UltraFragment,
    UltraLink,
    UltraRouter,
    ultraState,
    type UltraLightElement
} from '../ultra-light.js';
import { jsx, jsxs, Fragment } from '../jsx-runtime.js';
import { jsxDEV, Fragment as DevFragment } from '../jsx-dev-runtime.js';

describe('JSX', () => {

    const happyWindow = new Window({ url: 'http://localhost/' });

    beforeAll(() => {
        vi.stubGlobal('window', happyWindow);
        vi.stubGlobal('document', happyWindow.document);
        vi.stubGlobal('requestAnimationFrame', happyWindow.requestAnimationFrame.bind(happyWindow));
    });

    afterAll(() => { vi.unstubAllGlobals(); });

    const nextFrame = (): Promise<void> =>
        new Promise(resolve => happyWindow.requestAnimationFrame(() => resolve()));

    function Counter() {
        const [getCount, setCount, subsCount] = ultraState(0);
        return (
            <div className='counter'>
                <h1 trigger={[{
                    subscriber: subsCount,
                    triggerFunction: ($h1) => { $h1.textContent = String(getCount()); }
                }]}>{getCount()}</h1>
                <button onClick={() => { setCount(getCount() + 1); }}>Increase</button>
            </div>
        );
    }

    it('renders and updates the counter', () => {
        const counter = <Counter />;
        expect(counter.outerHTML).toBe('<div class="counter"><h1>0</h1><button>Increase</button></div>');
        counter.querySelector('button')!.click();
        counter.querySelector('button')!.click();
        expect(counter.querySelector('h1')!.textContent).toBe('2');
    });

    it('releases listeners and subscriptions of descendants on cleanup', () => {
        const counter = <Counter />;
        const button = counter.querySelector('button')!;
        void counter._cleanup!();
        button.click();
        expect(counter.querySelector('h1')!.textContent).toBe('0');
    });

    it('does not call a non-function returned by a trigger or onMount', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const [get, set, subscribe] = ultraState(0);
        // What a concise arrow in a `.jsx` file does: returns the assigned value.
        const concise = ((node: HTMLElement) => node.textContent = String(get() + 1)) as unknown as (node: HTMLElement) => void;
        const node = <p trigger={[{ subscriber: subscribe, triggerFunction: concise }]} onMount={[concise]} />;
        await nextFrame();
        set(1);
        set(2);
        void node._cleanup!();
        expect(node.textContent).toBe('3');
        expect(error).not.toHaveBeenCalled();
        error.mockRestore();
    });

    it('keeps cleanups returned by triggers and async onMount', async () => {
        const fired = vi.fn();
        const mounted = vi.fn();
        const [, set, subscribe] = ultraState(0);
        const node = (
            <p
                trigger={[{ subscriber: subscribe, triggerFunction: () => fired }]}
                onMount={[() => Promise.resolve(mounted)]}
            />
        );
        await nextFrame();
        await nextFrame();
        set(1);
        void node._cleanup!();
        expect(fired).toHaveBeenCalledOnce();
        expect(mounted).toHaveBeenCalledOnce();
    });

    it('runs a runOnMount trigger on mount', async () => {
        const [, , subscribe] = ultraState(0);
        const paint = vi.fn();
        const node = <p trigger={[{ subscriber: subscribe, triggerFunction: paint, runOnMount: true }]} />;
        await nextFrame();
        expect(paint).toHaveBeenCalledExactlyOnceWith(node);
    });

    it('renders strings as text, never as markup', () => {
        const node = <p>{'<img src=x onerror=alert(1)>'} {'a'}{1}</p>;
        expect(node.children).toHaveLength(0);
        expect(node.textContent).toBe('<img src=x onerror=alert(1)> a1');
    });

    it('flattens arrays and skips empty values', () => {
        const node = (
            <ul>
                {['a', 'b'].map(item => <li>{item}</li>)}
                {false}{true}{null}{undefined}{''}
            </ul>
        );
        expect(node.innerHTML).toBe('<li>a</li><li>b</li>');
    });

    it('warns about unsupported children', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const node = <p>{{} as unknown as string}</p>;
        expect(node.childNodes).toHaveLength(0);
        expect(warn).toHaveBeenCalledOnce();
        warn.mockRestore();
    });

    it('splits class names', () => {
        expect((<div className='a  b' />).className).toBe('a b');
        expect((<div class={['c', 'd e', '']} />).className).toBe('c d e');
    });

    it('applies attributes, aliases and booleans', () => {
        const node = (
            <label htmlFor='name' tabIndex={0} hidden={false} draggable title={undefined}
                aria-expanded={false} data-on={true} />
        );
        expect(node.getAttribute('for')).toBe('name');
        expect(node.getAttribute('tabindex')).toBe('0');
        expect(node.hasAttribute('hidden')).toBe(false);
        expect(node.getAttribute('draggable')).toBe('');
        expect(node.hasAttribute('title')).toBe(false);
        expect(node.getAttribute('aria-expanded')).toBe('false');
        expect(node.getAttribute('data-on')).toBe('true');
    });

    it('ignores non-primitive attributes and string event handlers', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const node = jsx('div', { title: {}, onClick: 'alert(1)', key: 'k' });
        expect(node.attributes).toHaveLength(0);
        expect(warn).toHaveBeenCalledOnce();
        warn.mockRestore();
    });

    it('applies style objects and strings', () => {
        expect((<div style={{ color: 'red' }} />).style.color).toBe('red');
        expect((<div style='color: blue' />).style.color).toBe('blue');
    });

    it('binds `className`, `class` and `style` to functions', () => {
        const [get, set] = ultraState<string | null>('a');
        const style = () => { const color = get(); return color && `color: ${color === 'a' ? 'red' : 'blue'}`; };
        const nodes = [<p className={get} style={style} />, <p class={get} style={style} />];

        for (const node of nodes) {
            expect(node.className).toBe('a');
            expect(node.style.color).toBe('red');
        }
        set('b');
        for (const node of nodes) {
            expect(node.className).toBe('b');
            expect(node.style.color).toBe('blue');
        }
        set(null);
        for (const node of nodes) {
            expect(node.hasAttribute('class')).toBe(false);
            expect(node.hasAttribute('style')).toBe(false);
            void node._cleanup!();
        }
        set('c');
        for (const node of nodes) expect(node.hasAttribute('class')).toBe(false);
    });

    it('sets live form properties', () => {
        const select = (
            <select value='b'>
                <option value='a'>A</option>
                <option value='b'>B</option>
            </select>
        ) as unknown as HTMLSelectElement;
        expect(select.value).toBe('b');
        expect((<textarea value='text' /> as unknown as HTMLTextAreaElement).value).toBe('text');
        expect((<input type='checkbox' checked={false} /> as unknown as HTMLInputElement).checked).toBe(false);
        expect((<input type='checkbox' checked /> as unknown as HTMLInputElement).checked).toBe(true);
    });

    it('creates SVG elements in the SVG namespace', () => {
        const svg = <svg viewBox='0 0 10 10'><circle r={5} stroke-width={2} /></svg>;
        expect(svg.namespaceURI).toBe('http://www.w3.org/2000/svg');
        expect(svg.getAttribute('viewBox')).toBe('0 0 10 10');
        expect(svg.firstElementChild!.namespaceURI).toBe('http://www.w3.org/2000/svg');
        expect(svg.firstElementChild!.getAttribute('stroke-width')).toBe('2');
    });

    it('passes props and children to function components', () => {
        const Card = ({ title, children }: { title: string; children?: string }) =>
            <section><h2>{title}</h2>{children}</section>;
        expect((<Card title='T'>body</Card>).innerHTML).toBe('<h2>T</h2>body');
    });

    it('supports fragments and cleans up their children', () => {
        const cleanup = vi.fn();
        const node = (
            <div>
                <>
                    <span cleanup={[cleanup]} />
                    text
                </>
            </div>
        );
        expect(node.innerHTML).toBe('<span></span>text');
        void node._cleanup!();
        expect(cleanup).toHaveBeenCalledOnce();
    });

    it('keeps cleaning a fragment when one child cleanup throws', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const broken = UltraComponent({ component: '<i></i>' });
        broken._cleanup = () => { throw new Error('boom'); };
        const next = vi.fn();
        const fragment = Fragment({ children: [broken, <b cleanup={[next]} />] });
        expect(() => void fragment._cleanup!()).not.toThrow();
        expect(next).toHaveBeenCalledOnce();
        expect(error).toHaveBeenCalledOnce();
        error.mockRestore();
    });

    it('accepts library components as tags', () => {
        const [visible, setVisible, subscribe] = ultraState(true);
        const link = <UltraLink href='/about' className='nav main'>About {'us'}</UltraLink>;
        expect(link.outerHTML).toBe('<a href="/about" class="nav main">About us</a>');
        const activity = (
            <UltraActivity component='<div></div>' mode={{ state: visible, subscriber: subscribe }}>
                shown
            </UltraActivity>
        );
        expect(activity.textContent).toBe('shown');
        setVisible(false);
        expect(activity.style.display).toBe('none');
        const component = <UltraComponent component='<p></p>'>hi</UltraComponent>;
        expect(component.outerHTML).toBe('<p>hi</p>');
    });

    it('accepts `class` on library components', () => {
        const [visible, , subscribe] = ultraState(true);
        const mode = { state: visible, subscriber: subscribe };

        expect((<UltraLink href='/a' class='nav main' />).className).toBe('nav main');
        expect((<UltraActivity component='<div></div>' mode={mode} class={['b']} />).className).toBe('b');
        expect((<UltraComponent component='<p></p>' className='a' class='c' />).className).toBe('a c');
    });

    it('works with UltraErrorBoundary and UltraRouter', () => {
        const Broken = (): UltraLightElement => { throw new Error('boom'); };
        const safe = <UltraErrorBoundary factories={() => <Broken />} fallback={() => <p>failed</p>} />;
        expect(safe.textContent).toBe('failed');
        const router = UltraRouter({ path: '/*', component: () => <><b>a</b><i>b</i></> });
        expect(router.innerHTML).toBe('<b>a</b><i>b</i>');
        void router._cleanup!();
    });

    it('renders UltraRouter and UltraFragment as tags', () => {
        const cleanup = vi.fn();
        const router = <UltraRouter routes={[{ path: '/*', component: () => <p cleanup={[cleanup]}>page</p> }]} />;
        expect(router.innerHTML).toBe('<p>page</p>');
        void router._cleanup!();
        expect(cleanup).toHaveBeenCalledOnce();

        const list = <ul><UltraFragment><li>a</li><li>b</li></UltraFragment></ul>;
        expect(list.innerHTML).toBe('<li>a</li><li>b</li>');
    });

    it('cleans up JSX nested in library components', () => {
        const [visible, , subscribe] = ultraState(true);
        const mode = { state: visible, subscriber: subscribe };
        const builders: ((child: UltraLightElement) => UltraLightElement)[] = [
            child => <UltraLink href='/a'>{child}</UltraLink>,
            child => <UltraActivity component={<div>{child}</div>} mode={mode} />,
            child => <UltraComponent component={<div>{child}</div>} />
        ];

        for (const build of builders) {
            const click = vi.fn();
            const button = <button onClick={click} />;
            void build(button)._cleanup!();
            button.click();
            expect(click).not.toHaveBeenCalled();
        }
    });

    it('exposes the dev and multi-child entry points', () => {
        expect(jsxs).toBe(jsx);
        expect(DevFragment).toBe(Fragment);
        expect(jsxDEV('em', { children: 'x' }).outerHTML).toBe('<em>x</em>');
    });

    it('types elements, events and triggers', () => {
        expectTypeOf(<div />).toEqualTypeOf<UltraLightElement>();
        void <input onInput={event => { expectTypeOf(event.currentTarget).toExtend<HTMLInputElement>(); }} />;
        void <button onClick={event => { expectTypeOf(event).toExtend<MouseEvent>(); }} />;
        void <canvas trigger={[{
            subscriber: () => () => {},
            triggerFunction: node => { expectTypeOf(node).toEqualTypeOf<HTMLCanvasElement>(); }
        }]} />;
        void <my-element anything='1' />;

        const read = (): string | null | undefined => 'x';
        void <p className={read} class={read} style={read} />;
        void <circle className={read} class={read} style={read} />;
        void <my-element className={read} class={read} style={read} />;
        // @ts-expect-error a bound value is written as text, not as a class list
        void <p className={() => ['a']} />;
        // @ts-expect-error a bound value is written as text, not as a style object
        void <p style={() => ({ color: 'red' })} />;
        // @ts-expect-error library components do not bind functions
        void (() => <UltraLink href='/' className={read} />);
        // @ts-expect-error library components do not bind functions
        void (() => <UltraLink href='/' class={read} />);
        // @ts-expect-error library components do not bind functions
        void (() => <UltraActivity component='<p></p>' mode={{ state: () => true, subscriber: () => () => {} }} className={read} />);
        // @ts-expect-error library components do not bind functions
        void (() => <UltraActivity component='<p></p>' mode={{ state: () => true, subscriber: () => () => {} }} class={read} />);
        // @ts-expect-error library components do not bind functions
        void (() => <UltraComponent component='<p></p>' className={read} />);
        // @ts-expect-error library components do not bind functions
        void (() => <UltraComponent component='<p></p>' class={read} />);

        const Generic = <T,>(props: { items: T[]; render: (item: T) => Node }) =>
            <ul>{props.items.map(props.render)}</ul>;
        void <Generic items={[1]} render={item => {
            expectTypeOf(item).toEqualTypeOf<number>();
            return <li>{item}</li>;
        }} />;

        // @ts-expect-error the router needs `routes`
        const noRoutes = () => <UltraRouter />;
        void noRoutes;

        const Anchor = ({ href }: { href: string }) => <a href={href} />;
        // @ts-expect-error only the library components get `className` added
        void <Anchor href='/' className='x' />;

        // @ts-expect-error unknown attribute
        void <div notAnAttribute='x' />;
        // @ts-expect-error attribute of another element
        void <div href='/x' />;
        // @ts-expect-error forms have an index signature that must not leak into props
        void <form notAnAttribute='x' />;
        // @ts-expect-error unknown tag
        void <notatag />;
        // @ts-expect-error missing required props of a function component
        const missing = () => <UltraLink />;
        void missing;
    });
});
