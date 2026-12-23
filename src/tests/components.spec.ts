import { describe, expect, expectTypeOf, it, suite, beforeAll, vi } from 'vitest';
import { Window } from 'happy-dom';
import {
    parseHTMLString,
    UltraComponent,
    UltraActivity,
    ultraState,
    type UltraLightElement,
    UltraRouter,
    UltraLink,
    ultraPortal,
    UltraFragment,
    ultraReplaceChildren,
    UltraErrorBoundary,
    ultraScope,
    type UltraElementProps,
    type UltraEventHandlers,
    type UltraTrigger,
    type UltraTypedEvent,
    type UltraErrorBoundaryProps
} from '../ultra-light.js';

const time_out = 1 * 1000;
const HOST_PATH = 'about:';

describe('Components', () => {

    const happyWindow = new Window({ url: `${HOST_PATH}/` });
    const document = happyWindow.document;
    const window = happyWindow;
    document.write('<!doctype html><html><body></body></html>');

    const nextFrame = (): Promise<void> =>
        new Promise(resolve => happyWindow.requestAnimationFrame(() => resolve()));

    suite('parseHTMLString template cache', () => {

        const doc = document as unknown as Document;

        it('does not leak mutations into later results', () => {
            for (let i = 0; i < 4; i++) {
                const node = parseHTMLString('<p class="k">t</p>', doc) as HTMLElement;
                expect(node.outerHTML).toBe('<p class="k">t</p>');
                node.className = 'changed';
                node.appendChild(doc.createElement('b'));
            }
        });

        it('parses table parts through the cache like the native parser', () => {
            parseHTMLString('<tr></tr>', doc);
            parseHTMLString('<tr></tr>', doc);
            const tr = parseHTMLString('<tr></tr>', doc) as HTMLElement;
            expect(tr.tagName.toLowerCase()).toBe('tr');
        });

        it.each([
            '<div><input value="a"><input type="checkbox" checked></div>',
            '<select><option>a</option><option selected>b</option></select>',
            '<textarea>t</textarea>',
            '<div id="x" data-id="1"><template><b>y</b></template></div>',
            `<div>${'x'.repeat(2000)}</div>`,
        ])('returns equal, distinct nodes on every call for %s', markup => {
            const results = [1, 2, 3].map(() => parseHTMLString(markup, doc) as HTMLElement);
            expect(new Set(results).size).toBe(3);
            expect(new Set(results.map(node => node.outerHTML)).size).toBe(1);
        });

        it('keeps returning correct markup after the cache fills up', () => {
            for (let i = 0; i < 2000; i++) {
                const markup = `<i class="e${i % 600}"></i>`;
                expect((parseHTMLString(markup, doc) as HTMLElement).outerHTML).toBe(markup);
            }
        });

        it('isolates the cache per document', () => {
            const other = new Window().document as unknown as Document;
            const a = parseHTMLString('<span>iso</span>', doc) as HTMLElement;
            const b = parseHTMLString('<span>iso</span>', other) as HTMLElement;
            expect(a.ownerDocument).toBe(doc);
            expect(b.ownerDocument).toBe(other);
        });

    }, time_out);

    suite('parseHTMLString', () => {

        it('should return (null) from an empty HTML string', () => {
            const result = parseHTMLString(
                '',
                document as unknown as Document
            );
            expect(result).toBeNull();
        });

        it('should return (null) from an invalid HTML string', () => {
            const result = parseHTMLString(
                'foo',
                document as unknown as Document
            );
            expect(result).toBeNull();
        });

        it('should return (HTMLUnknownElement) from a valid HTML string with invalid tags', () => {
            const $unknown = parseHTMLString(
                '<foo></foo>',
                document as unknown as Document
            );
            expect($unknown).toBeInstanceOf(window.HTMLUnknownElement);
        });

        it('should return a valid HTMLElement from a valid HTML string', () => {
            const $div = parseHTMLString('<div></div>', document as unknown as Document);
            expect($div).toBeInstanceOf(window.HTMLDivElement);
        });

        it('should return a valid HTMLElement with attributes from a valid HTML string', () => {
            const $div = parseHTMLString('<div id="foo"></div>', document as unknown as Document);
            expect($div).toBeInstanceOf(window.HTMLDivElement);
            expect(($div as HTMLElement)?.id).toBe('foo');
        });

        it('should return a valid HTMLElement with children from a valid HTML string', () => {
            const $div = parseHTMLString(
                `<div id="foo">
                    <p id="bar">Hello, world!</p>
                </div>`,
                document as unknown as Document
            );
            expect($div).toBeInstanceOf(window.HTMLDivElement);
            const $child = ($div as HTMLElement)?.children[0];
            expect($child).toBeInstanceOf(window.HTMLParagraphElement);
            expect($child?.textContent).toBe('Hello, world!');
            expect($child?.id).toBe('bar');
        });

        it('should return (null) from a whitespace-only string', () => {
            const result = parseHTMLString(
                '   ',
                document as unknown as Document
            );
            expect(result).toBeNull();
        });

        it('should return the same element if a non-string (HTMLElement) is provided', () => {
            const $el = document.createElement('div') as unknown as HTMLElement;
            const result = parseHTMLString(
                $el as unknown as HTMLElement,
                document as unknown as Document
            );
            expect(result).toBe($el);
        });

        it('should return only the first element from a string with multiple sibling elements', () => {
            const $first = parseHTMLString(
                '<div id="first"></div><div id="second"></div>',
                document as unknown as Document
            );
            expect($first).toBeInstanceOf(window.HTMLDivElement);
            expect(($first as HTMLElement)?.id).toBe('first');
        });

        it('should return a valid SVGElement from a valid SVG string', () => {
            const $svg = parseHTMLString(
                '<svg></svg>',
                document as unknown as Document
            );
            expect($svg).toBeInstanceOf(window.SVGElement);
            expect(($svg as Element)?.tagName.toLowerCase()).toBe('svg');
        });

        it('should return a valid SVGElement for SVG child elements', () => {
            const $circle = parseHTMLString(
                '<circle cx="50" cy="50" r="40"/>',
                document as unknown as Document
            );
            expect($circle).toBeInstanceOf(window.SVGElement);
            expect(($circle as Element)?.tagName.toLowerCase()).toBe('circle');
        });

        it.each([
            'clipPath', 'linearGradient', 'radialGradient', 'animateMotion', 'feBlend',
            'foreignObject', 'textPath', 'desc', 'metadata',
        ])('should create <%s> in the SVG namespace with its casing intact', (tag) => {
            const $el = parseHTMLString(
                `<${tag}></${tag}>`,
                document as unknown as Document
            ) as Element;

            expect($el.namespaceURI).toBe('http://www.w3.org/2000/svg');
            expect($el.tagName).toBe(tag);
        });

        it('should still match a capitalised SVG tag through the lowercase fallback', () => {
            const $el = parseHTMLString('<Circle></Circle>', document as unknown as Document) as Element;

            expect($el.namespaceURI).toBe('http://www.w3.org/2000/svg');
        });

        it('should return a valid HTMLElement from an HTMLElement node', () => {
            const $result = parseHTMLString(
                document.createElement('div') as unknown as HTMLElement,
                document as unknown as Document
            );
            expect($result).toBeInstanceOf(window.HTMLDivElement);
        });

        it('should not leak content between successive calls that share the reused parse host', () => {
            const $first = parseHTMLString(
                '<div id="first"><span>alpha</span></div>',
                document as unknown as Document
            ) as HTMLElement;
            const $second = parseHTMLString(
                '<section id="second"><span>beta</span></section>',
                document as unknown as Document
            ) as HTMLElement;

            expect($first).not.toBe($second);
            expect($first.id).toBe('first');
            expect($first.textContent).toBe('alpha');
            expect($second.id).toBe('second');
            expect($second.textContent).toBe('beta');
        });

        it('should return a detached node that the shared host no longer retains', () => {
            const $el = parseHTMLString(
                '<div id="detached"></div>',
                document as unknown as Document
            ) as HTMLElement;

            expect($el.parentNode).toBeNull();

            // A later parse must not disturb the node handed back by an earlier one.
            parseHTMLString('<p id="later"></p>', document as unknown as Document);
            expect($el.id).toBe('detached');
            expect($el.isConnected).toBe(false);
        });

        it('should keep the SVG branch isolated across successive calls', () => {
            const $circle = parseHTMLString(
                '<circle cx="1" cy="1" r="1"/>',
                document as unknown as Document
            ) as Element;
            const $rect = parseHTMLString(
                '<rect width="2" height="2"/>',
                document as unknown as Document
            ) as Element;

            expect($circle).not.toBe($rect);
            expect($circle.tagName.toLowerCase()).toBe('circle');
            expect($rect.tagName.toLowerCase()).toBe('rect');
            expect($circle.parentNode).toBeNull();
        });

        it('should interleave HTML and SVG parses without cross-contamination', () => {
            const $div = parseHTMLString('<div id="x"></div>', document as unknown as Document) as HTMLElement;
            const $svg = parseHTMLString('<svg></svg>', document as unknown as Document) as Element;
            const $p = parseHTMLString('<p id="y"></p>', document as unknown as Document) as HTMLElement;

            expect($div.id).toBe('x');
            expect($svg.tagName.toLowerCase()).toBe('svg');
            expect($p.id).toBe('y');
        });

        it('should cache parse hosts per Document, not globally', () => {
            const otherWindow = new Window({ url: `${HOST_PATH}/` });
            const otherDocument = otherWindow.document;
            otherDocument.write('<!doctype html><html><body></body></html>');

            const $here = parseHTMLString('<div id="here"></div>', document as unknown as Document) as HTMLElement;
            const $there = parseHTMLString('<div id="there"></div>', otherDocument as unknown as Document) as HTMLElement;

            expect($here).toBeInstanceOf(window.HTMLDivElement);
            expect($there).toBeInstanceOf(otherWindow.HTMLDivElement);
            expect($here.id).toBe('here');
            expect($there.id).toBe('there');
        });

        // issue #33 — parser must not collapse or strip significant whitespace
        it('should preserve verbatim whitespace inside <pre>', () => {
            const $pre = parseHTMLString(
                '<pre>alpha\n    beta\n        gamma</pre>',
                document as unknown as Document
            ) as HTMLElement;
            expect($pre).toBeInstanceOf(window.HTMLPreElement);
            expect($pre.textContent).toBe('alpha\n    beta\n        gamma');
        });

        it('should preserve newlines in a <textarea> default value', () => {
            const $textarea = parseHTMLString(
                '<textarea>line one\nline two\nline three</textarea>',
                document as unknown as Document
            ) as HTMLTextAreaElement;
            expect($textarea).toBeInstanceOf(window.HTMLTextAreaElement);
            expect($textarea.value).toBe('line one\nline two\nline three');
        });

        it('should keep word boundaries in a text node that contains a newline', () => {
            const $p = parseHTMLString(
                '<p>foo\nbar</p>',
                document as unknown as Document
            ) as HTMLElement;
            // Old normalization stripped the \n with no replacement, welding this to "foobar".
            expect($p.textContent).toBe('foo\nbar');
            expect($p.textContent).not.toBe('foobar');
        });

        it('should still tolerate leading and trailing whitespace around the root tag', () => {
            const $div = parseHTMLString(
                '\n\n        <div id="lead"></div>   \n',
                document as unknown as Document
            ) as HTMLElement;
            expect($div).toBeInstanceOf(window.HTMLDivElement);
            expect($div.id).toBe('lead');
        });

        it('should parse a multi-line component string to the same root element as before', () => {
            const $div = parseHTMLString(
                `<div id="foo">
                    <p id="bar">Hello, world!</p>
                </div>`,
                document as unknown as Document
            ) as HTMLElement;
            expect($div).toBeInstanceOf(window.HTMLDivElement);
            expect($div.id).toBe('foo');
            const $child = $div.children[0];
            expect($child).toBeInstanceOf(window.HTMLParagraphElement);
            expect($child?.id).toBe('bar');
            expect($child?.textContent).toBe('Hello, world!');
        });

        it('should leave the SVG branch unaffected by the whitespace change', () => {
            const $svg = parseHTMLString(
                '<svg>\n    <circle cx="1" cy="1" r="1"/>\n</svg>',
                document as unknown as Document
            ) as Element;
            expect($svg).toBeInstanceOf(window.SVGElement);
            expect($svg.tagName.toLowerCase()).toBe('svg');
            expect($svg.querySelector('circle')).not.toBeNull();
        });

    }, time_out);

    // [agent-added]
    suite('UltraFragment', () => {

        beforeAll(() => {
            Object.assign(globalThis, { window: happyWindow, document: happyWindow.document });
        });

        it('should return a DocumentFragment', () => {
            const result = UltraFragment('<div></div>');
            expect(result).toBeInstanceOf(window.DocumentFragment);
        });

        it('should return an empty fragment when called with no children', () => {
            const result = UltraFragment();
            expect(result.childNodes.length).toBe(0);
        });

        it('should append a string child as a parsed element', () => {
            const result = UltraFragment('<span>hello</span>');
            expect(result.childNodes.length).toBe(1);
            expect((result.firstChild as HTMLElement).tagName).toBe('SPAN');
        });

        it('should append a pre-built HTMLElement child directly', () => {
            const el = document.createElement('p');
            const result = UltraFragment(el as unknown as HTMLElement);
            expect(result.firstChild).toBe(el);
        });

        it('should skip null children', () => {
            const result = UltraFragment('<div></div>', null, '<span></span>');
            expect(result.childNodes.length).toBe(2);
        });

        it('should preserve the order of multiple children', () => {
            const result = UltraFragment('<div id="first"></div>', '<div id="second"></div>');
            expect((result.childNodes[0] as HTMLElement).id).toBe('first');
            expect((result.childNodes[1] as HTMLElement).id).toBe('second');
        });

    }, time_out);

    suite('ultraReplaceChildren', () => {

        beforeAll(() => {
            Object.assign(globalThis, { window: happyWindow, document: happyWindow.document });
        });

        it('should replace a plain parent\'s children with the new children', () => {
            const parent = document.createElement('div');
            parent.appendChild(document.createElement('span'));
            ultraReplaceChildren(parent as unknown as HTMLElement, '<p>new</p>');
            expect(parent.children.length).toBe(1);
            expect(parent.children[0]?.tagName).toBe('P');
        });

        it('should call _cleanup on outgoing UltraLightElement children', () => {
            let cleanedUp = false;
            const parent = document.createElement('div');
            const $child = UltraComponent({
                component: '<div></div>',
                cleanup: [() => { cleanedUp = true; }]
            });
            parent.appendChild($child as never);
            ultraReplaceChildren(parent as unknown as HTMLElement, '<span>new</span>');
            expect(cleanedUp).toBe(true);
        });

        it('should not throw when outgoing children have no _cleanup', () => {
            const parent = document.createElement('div');
            parent.appendChild(document.createElement('span'));
            expect(() => ultraReplaceChildren(parent as unknown as HTMLElement, '<p>new</p>')).not.toThrow();
        });

        it('should skip null/undefined new children', () => {
            const parent = document.createElement('div');
            ultraReplaceChildren(parent as unknown as HTMLElement, '<p>one</p>', null, undefined, '<p>two</p>');
            expect(parent.children.length).toBe(2);
        });

        it('should accept pre-built HTMLElement/Node new children directly', () => {
            const parent = document.createElement('div');
            const el = document.createElement('span');
            ultraReplaceChildren(parent as unknown as HTMLElement, el as unknown as HTMLElement);
            expect(parent.children[0]).toBe(el);
        });

        it('should result in an empty parent when called with no new children', () => {
            const parent = document.createElement('div');
            parent.appendChild(document.createElement('span'));
            ultraReplaceChildren(parent as unknown as HTMLElement);
            expect(parent.children.length).toBe(0);
        });

    }, time_out);

    suite('UltraErrorBoundary', () => {

        beforeAll(() => {
            Object.assign(globalThis, { window: happyWindow, document: happyWindow.document });
        });

        it('should return the element from a single successful factory', () => {
            const el = document.createElement('div') as unknown as UltraLightElement;
            const result = UltraErrorBoundary({
                factories: () => el,
                fallback: () => document.createElement('span') as unknown as UltraLightElement
            });
            expect(result).toBe(el);
        });

        it('should return a DocumentFragment combining multiple successful factories', () => {
            const first = document.createElement('div') as unknown as UltraLightElement;
            const second = document.createElement('p') as unknown as UltraLightElement;
            const result = UltraErrorBoundary({
                factories: [() => first, () => second],
                fallback: () => document.createElement('span') as unknown as UltraLightElement
            });
            expect(result).toBeInstanceOf(window.DocumentFragment);
            expect((result as DocumentFragment).childNodes[0]).toBe(first);
            expect((result as DocumentFragment).childNodes[1]).toBe(second);
        });

        it('should render the fallback when a single factory throws', () => {
            const fallbackEl = document.createElement('span') as unknown as UltraLightElement;
            const result = UltraErrorBoundary({
                factories: () => { throw new Error('boom'); },
                fallback: () => fallbackEl
            });
            expect(result).toBe(fallbackEl);
        });

        it('should discard the whole batch and render only the fallback when one of several factories throws', () => {
            const fallbackEl = document.createElement('span') as unknown as UltraLightElement;
            const okFactory = vi.fn(() => document.createElement('div') as unknown as UltraLightElement);
            const result = UltraErrorBoundary({
                factories: [
                    okFactory,
                    () => { throw new Error('boom'); }
                ],
                fallback: () => fallbackEl
            });
            expect(result).toBe(fallbackEl);
        });

        it('should pass the caught error through to fallback', () => {
            const thrown = new Error('boom');
            const fallback = vi.fn(() => document.createElement('span') as unknown as UltraLightElement);
            UltraErrorBoundary({
                factories: () => { throw thrown; },
                fallback
            });
            expect(fallback).toHaveBeenCalledWith(thrown);
        });

        it('should type-check UltraErrorBoundaryProps', () => {
            expectTypeOf<UltraErrorBoundaryProps>().toHaveProperty('factories');
            expectTypeOf<UltraErrorBoundaryProps>().toHaveProperty('fallback');
            expectTypeOf<UltraErrorBoundaryProps['fallback']>().parameter(0).toEqualTypeOf<unknown>();
        });

    }, time_out);

    suite('UltraComponent', () => {

        beforeAll(() => {
            Object.assign(globalThis, {
                window: happyWindow,
                document: happyWindow.document,
                requestAnimationFrame: happyWindow.requestAnimationFrame.bind(happyWindow)
            });
        });

        it('should return an HTMLElement from a valid HTML string', () => {
            const $el = UltraComponent({ component: '<div></div>' });
            expect($el).toBeInstanceOf(window.HTMLDivElement);
        });

        it('should return a fallback (div) when given an invalid component', () => {
            const $el = UltraComponent({ component: 'not-html' });
            expect($el).toBeInstanceOf(window.HTMLDivElement);
        });

        it('should expose a _cleanup function on the returned element', () => {
            const $el = UltraComponent({ component: '<div></div>' });
            expect($el._cleanup).toBeInstanceOf(Function);
        });

        it('should attach event handlers to the element', () => {
            let clicked = false;
            const $el = UltraComponent({
                component: '<button></button>',
                eventHandler: { click: () => { clicked = true; } }
            });
            $el.click();
            expect(clicked).toBe(true);
        });

        it('should remove event handlers when _cleanup is called', () => {
            let clickCount = 0;
            const $el = UltraComponent({
                component: '<button></button>',
                eventHandler: { click: () => { clickCount++; } }
            });
            $el.click();
            expect(clickCount).toBe(1);
            $el._cleanup?.();
            $el.click();
            expect(clickCount).toBe(1);
        });

        it('should run onMount callbacks on the next frame', async () => {
            let mountedCount = 0;
            UltraComponent({
                component: '<div></div>',
                onMount: [() => { mountedCount++; }]
            });
            expect(mountedCount).toBe(0);
            await nextFrame();
            expect(mountedCount).toBe(1);
        });

        it('should not run onMount callbacks when the owning scope is disposed before the frame fires', async () => {
            let mountedCount = 0;
            const [, dispose] = ultraScope(() => UltraComponent({
                component: '<div></div>',
                onMount: [() => { mountedCount++; }]
            }));
            dispose();
            await nextFrame();
            expect(mountedCount).toBe(0);
        });

        it('should run a cleanup resolved by an async onMount immediately if the scope was disposed while awaiting', async () => {
            let cleaned = false;
            let release!: () => void;
            const pending = new Promise<void>(resolve => { release = resolve; });
            const [, dispose] = ultraScope(() => UltraComponent({
                component: '<div></div>',
                onMount: [() => pending.then(() => () => { cleaned = true; })]
            }));
            await nextFrame();
            dispose();
            release();
            await pending;
            await new Promise(resolve => setTimeout(resolve, 0));
            expect(cleaned).toBe(true);
        });

        it('should apply CSS styles to the element', () => {
            const $el = UltraComponent({
                component: '<div></div>',
                styles: { color: 'red' }
            });
            expect(($el as HTMLElement).style.color).toBe('red');
        });

        it('should apply class names to the element', () => {
            const $el = UltraComponent({
                component: '<div></div>',
                className: ['foo', 'bar']
            });
            expect($el.classList.contains('foo')).toBe(true);
            expect($el.classList.contains('bar')).toBe(true);
        });

        it('should apply HTML attributes to the element', () => {
            const $el = UltraComponent({
                component: '<div></div>',
                attributes: { id: 'my-id', 'data-value': '42' }
            });
            expect(($el as HTMLElement).getAttribute('id')).toBe('my-id');
            expect(($el as HTMLElement).getAttribute('data-value')).toBe('42');
        });

        it('should apply aria attributes to the element', () => {
            const $el = UltraComponent({
                component: '<button></button>',
                attributes: { 'aria-label': 'close', 'aria-disabled': 'true' }
            });
            expect(($el as HTMLElement).getAttribute('aria-label')).toBe('close');
            expect(($el as HTMLElement).getAttribute('aria-disabled')).toBe('true');
        });

        it('should append children to the element', () => {
            const $el = UltraComponent({
                component: '<div></div>',
                children: ['<p>Hello</p>', '<span>World</span>']
            });
            expect($el.children.length).toBe(2);
            expect($el.children[0]).toBeInstanceOf(window.HTMLParagraphElement);
            expect($el.children[1]).toBeInstanceOf(window.HTMLSpanElement);
        });

        it('should skip null children', () => {
            const $el = UltraComponent({
                component: '<div></div>',
                children: ['<p>Hello</p>', null, '<span>World</span>']
            });
            expect($el.children.length).toBe(2);
        });

        it('should call children _cleanup functions when parent _cleanup is called', () => {
            let childCleanupCalled = false;
            const $child = document.createElement('div') as unknown as UltraLightElement;
            $child._cleanup = () => { childCleanupCalled = true; };
            const $el = UltraComponent({
                component: '<div></div>',
                children: [$child as unknown as HTMLElement]
            });
            $el._cleanup?.();
            expect(childCleanupCalled).toBe(true);
        });

        it('should call triggerFunction when the subscriber notifies', () => {
            const [, set, subscriber] = ultraState(0);
            let triggered = false;
            UltraComponent({
                component: '<div></div>',
                trigger: [{ subscriber, triggerFunction: () => { triggered = true; } }]
            });
            set(1);
            expect(triggered).toBe(true);
        });

        it('should unsubscribe triggers when _cleanup is called', () => {
            const [, set, subscriber] = ultraState(0);
            let triggerCount = 0;
            const $el = UltraComponent({
                component: '<div></div>',
                trigger: [{ subscriber, triggerFunction: () => { triggerCount++; } }]
            });
            set(1);
            expect(triggerCount).toBe(1);
            $el._cleanup?.();
            set(2);
            expect(triggerCount).toBe(1);
        });

        it('should support an array of subscribers in trigger', () => {
            const callbacks: ((value?: unknown) => void)[] = [];
            let triggerCount = 0;
            UltraComponent({
                component: '<div></div>',
                trigger: [{
                    subscriber: [
                        (fn) => { callbacks.push(fn); return () => { }; },
                        (fn) => { callbacks.push(fn); return () => { }; }
                    ],
                    triggerFunction: () => { triggerCount++; }
                }]
            });
            expect(callbacks).toHaveLength(2);
            callbacks[0]?.();
            callbacks[1]?.();
            expect(triggerCount).toBe(2);
        });

        it('should call a triggerFunction-returned cleanup before the next firing', () => {
            const [, set, subscriber] = ultraState(0);
            const cleanupCalls: number[] = [];
            let firing = 0;
            UltraComponent({
                component: '<div></div>',
                trigger: [{
                    subscriber, triggerFunction: () => {
                        const thisFiring = ++firing;
                        return () => { cleanupCalls.push(thisFiring); };
                    }
                }]
            });
            set(1);
            expect(cleanupCalls).toEqual([]);
            set(2);
            expect(cleanupCalls).toEqual([1]);
            set(3);
            expect(cleanupCalls).toEqual([1, 2]);
        });

        it('should call a pending triggerFunction cleanup on component _cleanup', () => {
            const [, set, subscriber] = ultraState(0);
            let cleanedUp = false;
            const $el = UltraComponent({
                component: '<div></div>',
                trigger: [{ subscriber, triggerFunction: () => () => { cleanedUp = true; } }]
            });
            set(1);
            expect(cleanedUp).toBe(false);
            $el._cleanup?.();
            expect(cleanedUp).toBe(true);
        });

        it('should not fail _cleanup when triggerFunction never fired (no pending cleanup)', () => {
            const [, , subscriber] = ultraState(0);
            const $el = UltraComponent({
                component: '<div></div>',
                trigger: [{ subscriber, triggerFunction: () => () => { } }]
            });
            expect(() => $el._cleanup?.()).not.toThrow();
        });

        it('should not run a trigger on mount by default', async () => {
            const [, , subscriber] = ultraState(0);
            const triggerFunction = vi.fn();
            UltraComponent({
                component: '<div></div>',
                trigger: [{ subscriber, triggerFunction }, { subscriber, triggerFunction, runOnMount: false }]
            });
            await nextFrame();
            expect(triggerFunction).not.toHaveBeenCalled();
        });

        it('should run a runOnMount trigger once on mount, after onMount, and on every firing', async () => {
            const [get, set, first] = ultraState(0);
            const [, , second] = ultraState(0);
            const calls: string[] = [];
            const $el = UltraComponent({
                component: '<div></div>',
                trigger: [{
                    subscriber: [first, second],
                    triggerFunction: (node) => {
                        node.textContent = String(get());
                        calls.push('trigger');
                    },
                    runOnMount: true
                }],
                onMount: [() => { calls.push('onMount'); }]
            });
            expect(calls).toEqual([]);
            await nextFrame();
            expect(calls).toEqual(['onMount', 'trigger']);
            expect($el.textContent).toBe('0');
            set(1);
            expect(calls).toEqual(['onMount', 'trigger', 'trigger']);
            expect($el.textContent).toBe('1');
        });

        it('should call the cleanup of the mount run before the first firing', async () => {
            const [get, set, subscriber] = ultraState(0);
            const log: string[] = [];
            const $el = UltraComponent({
                component: '<div></div>',
                trigger: [{
                    subscriber,
                    triggerFunction: () => {
                        const value = get();
                        log.push(`run ${value}`);
                        return () => { log.push(`clean ${value}`); };
                    },
                    runOnMount: true
                }]
            });
            await nextFrame();
            set(1);
            expect(log).toEqual(['run 0', 'clean 0', 'run 1']);
            $el._cleanup?.();
            expect(log).toEqual(['run 0', 'clean 0', 'run 1', 'clean 1']);
        });

        it('should skip the mount run when torn down before the next frame', async () => {
            const [, , subscriber] = ultraState(0);
            const triggerFunction = vi.fn();
            const build = (): UltraLightElement => UltraComponent({
                component: '<div></div>',
                trigger: [{ subscriber, triggerFunction, runOnMount: true }]
            });
            build()._cleanup?.();
            const [, dispose] = ultraScope(build);
            void dispose();
            await nextFrame();
            expect(triggerFunction).not.toHaveBeenCalled();
        });

        it('should run a deferred runOnMount trigger in the mount frame', async () => {
            const [, set, subscriber] = ultraState(0);
            const triggerFunction = vi.fn();
            UltraComponent({
                component: '<div></div>',
                trigger: [{ subscriber, triggerFunction, defer: true, runOnMount: true }]
            });
            await nextFrame();
            expect(triggerFunction).toHaveBeenCalledTimes(1);
            set(1);
            expect(triggerFunction).toHaveBeenCalledTimes(1);
            await nextFrame();
            expect(triggerFunction).toHaveBeenCalledTimes(2);
        });

        it('should type runOnMount as an optional boolean', () => {
            expectTypeOf<UltraTrigger['runOnMount']>().toEqualTypeOf<boolean | undefined>();
        });

        it('should call custom cleanup functions when _cleanup is called', () => {
            let cleanupCalled = false;
            const $el = UltraComponent({
                component: '<div></div>',
                cleanup: [() => { cleanupCalled = true; }]
            });
            $el._cleanup?.();
            expect(cleanupCalled).toBe(true);
        });

    }, time_out);

    suite('UltraActivity', () => {

        it('should set display:none when mode state is false', () => {
            const $el = UltraActivity({
                component: '<div></div>',
                mode: { state: () => false, subscriber: () => () => { } }
            });
            expect(($el as HTMLElement).style.display).toBe('none');
        });

        it('should set display:"" when mode state is true', () => {
            const $el = UltraActivity({
                component: '<div></div>',
                mode: { state: () => true, subscriber: () => () => { } }
            });
            expect(($el as HTMLElement).style.display).toBe('');
        });

        it('should update display when the subscriber notifies', () => {
            const ref: { update: (() => void) | null } = { update: null };
            let visible = false;
            const $el = UltraActivity({
                component: '<div></div>',
                mode: {
                    state: () => visible,
                    subscriber: (fn) => { ref.update = fn; return () => { }; }
                }
            });
            expect(($el as HTMLElement).style.display).toBe('none');
            visible = true;
            ref.update?.();
            expect(($el as HTMLElement).style.display).toBe('');
        });

        it('should stop updating display after _cleanup is called', () => {
            const ref: { update: (() => void) | null } = { update: null };
            let visible = false;
            const $el = UltraActivity({
                component: '<div></div>',
                mode: {
                    state: () => visible,
                    subscriber: (fn) => { ref.update = fn; return () => { ref.update = null; }; }
                }
            });
            $el._cleanup?.();
            visible = true;
            ref.update?.();
            expect(($el as HTMLElement).style.display).toBe('none');
        });

        it('should set visibility:hidden when mode state is false and type is "visibility"', () => {
            const $el = UltraActivity({
                component: '<div></div>',
                mode: { state: () => false, subscriber: () => () => { } },
                type: 'visibility'
            });
            expect(($el as HTMLElement).style.visibility).toBe('hidden');
        });

        it('should set visibility:visible when mode state is true and type is "visibility"', () => {
            const $el = UltraActivity({
                component: '<div></div>',
                mode: { state: () => true, subscriber: () => () => { } },
                type: 'visibility'
            });
            expect(($el as HTMLElement).style.visibility).toBe('visible');
        });

        it('should update visibility when the subscriber notifies and type is "visibility"', () => {
            const ref: { update: (() => void) | null } = { update: null };
            let visible = false;
            const $el = UltraActivity({
                component: '<div></div>',
                mode: {
                    state: () => visible,
                    subscriber: (fn) => { ref.update = fn; return () => { }; }
                },
                type: 'visibility'
            });
            expect(($el as HTMLElement).style.visibility).toBe('hidden');
            visible = true;
            ref.update?.();
            expect(($el as HTMLElement).style.visibility).toBe('visible');
        });

        it('should support an array of subscribers in mode', () => {
            const updates: (() => void)[] = [];
            let visible = false;
            const $el = UltraActivity({
                component: '<div></div>',
                mode: {
                    state: () => visible,
                    subscriber: [
                        (fn) => { updates.push(fn); return () => { }; },
                        (fn) => { updates.push(fn); return () => { }; }
                    ]
                }
            });
            expect(updates).toHaveLength(2);
            visible = true;
            updates[0]?.();
            expect(($el as HTMLElement).style.display).toBe('');
        });

        it('should expose a _cleanup function on the returned element', () => {
            const $el = UltraActivity({
                component: '<div></div>',
                mode: { state: () => true, subscriber: () => () => { } }
            });
            expect($el._cleanup).toBeInstanceOf(Function);
        });

        it('should attach event handlers to the element', () => {
            let clicked = false;
            const $el = UltraActivity({
                component: '<button></button>',
                mode: { state: () => true, subscriber: () => () => { } },
                eventHandler: { click: () => { clicked = true; } }
            });
            $el.click();
            expect(clicked).toBe(true);
        });

        it('should apply HTML attributes to the element', () => {
            const $el = UltraActivity({
                component: '<div></div>',
                mode: { state: () => true, subscriber: () => () => { } },
                attributes: { id: 'activity-id', 'data-testid': 'my-activity' }
            });
            expect(($el as HTMLElement).getAttribute('id')).toBe('activity-id');
            expect(($el as HTMLElement).getAttribute('data-testid')).toBe('my-activity');
        });

        it('should apply aria attributes to the element', () => {
            const $el = UltraActivity({
                component: '<button></button>',
                mode: { state: () => true, subscriber: () => () => { } },
                attributes: { 'aria-label': 'toggle', 'aria-expanded': 'false' }
            });
            expect(($el as HTMLElement).getAttribute('aria-label')).toBe('toggle');
            expect(($el as HTMLElement).getAttribute('aria-expanded')).toBe('false');
        });

        it('should call triggerFunction when the subscriber notifies', () => {
            const [, set, subscriber] = ultraState(0);
            let triggered = false;
            UltraActivity({
                component: '<div></div>',
                mode: { state: () => true, subscriber: () => () => { } },
                trigger: [{ subscriber, triggerFunction: () => { triggered = true; } }]
            });
            set(1);
            expect(triggered).toBe(true);
        });

        it('should unsubscribe triggers when _cleanup is called', () => {
            const [, set, subscriber] = ultraState(0);
            let triggerCount = 0;
            const $el = UltraActivity({
                component: '<div></div>',
                mode: { state: () => true, subscriber: () => () => { } },
                trigger: [{ subscriber, triggerFunction: () => { triggerCount++; } }]
            });
            set(1);
            expect(triggerCount).toBe(1);
            $el._cleanup?.();
            set(2);
            expect(triggerCount).toBe(1);
        });

        it('should support an array of subscribers in trigger', () => {
            const callbacks: ((value?: unknown) => void)[] = [];
            let triggerCount = 0;
            UltraActivity({
                component: '<div></div>',
                mode: { state: () => true, subscriber: () => () => { } },
                trigger: [{
                    subscriber: [
                        (fn) => { callbacks.push(fn); return () => { }; },
                        (fn) => { callbacks.push(fn); return () => { }; }
                    ],
                    triggerFunction: () => { triggerCount++; }
                }]
            });
            expect(callbacks).toHaveLength(2);
            callbacks[0]?.();
            callbacks[1]?.();
            expect(triggerCount).toBe(2);
        });

        it('should call custom cleanup functions when _cleanup is called', () => {
            let cleanupCalled = false;
            const $el = UltraActivity({
                component: '<div></div>',
                mode: { state: () => true, subscriber: () => () => { } },
                cleanup: [() => { cleanupCalled = true; }]
            });
            $el._cleanup?.();
            expect(cleanupCalled).toBe(true);
        });

        // Issue #12: UltraActivity now shares UltraComponent's onMount/props implementation.

        it('should run onMount callbacks on the next frame', async () => {
            let mountedCount = 0;
            UltraActivity({
                component: '<div></div>',
                mode: { state: () => true, subscriber: () => () => { } },
                onMount: [() => { mountedCount++; }]
            });
            expect(mountedCount).toBe(0);
            await nextFrame();
            expect(mountedCount).toBe(1);
        });

        it('should not run onMount callbacks when the owning scope is disposed before the frame fires', async () => {
            let mountedCount = 0;
            const [, dispose] = ultraScope(() => UltraActivity({
                component: '<div></div>',
                mode: { state: () => true, subscriber: () => () => { } },
                onMount: [() => { mountedCount++; }]
            }));
            dispose();
            await nextFrame();
            expect(mountedCount).toBe(0);
        });

        it('should skip null values in children array', () => {
            const $el = UltraActivity({
                component: '<div></div>',
                mode: { state: () => true, subscriber: () => () => { } },
                children: ['<span></span>', null, '<em></em>']
            });
            expect(($el as HTMLElement).children.length).toBe(2);
        });

        it('should set display:none on all DocumentFragment children when initial mode state is false', () => {
            const [getVisible, , subscribe] = ultraState(false);
            const $fragment = document.createDocumentFragment();
            const $div1 = document.createElement('div');
            const $div2 = document.createElement('div');
            $fragment.appendChild($div1);
            $fragment.appendChild($div2);
            UltraActivity({
                component: $fragment as unknown as string,
                mode: {
                    subscriber: subscribe,
                    state: getVisible
                }
            });
            expect($div1.style.display).toBe('none');
            expect($div2.style.display).toBe('none');
        });

        it('should set display:"" on all DocumentFragment children when initial mode state is true', () => {
            const [getVisible, , subscribe] = ultraState(true);
            const $fragment = document.createDocumentFragment();
            const $div1 = document.createElement('div');
            const $div2 = document.createElement('div');
            $fragment.appendChild($div1);
            $fragment.appendChild($div2);
            UltraActivity({
                component: $fragment as unknown as string,
                mode: { state: getVisible, subscriber: subscribe }
            });
            expect($div1.style.display).toBe('');
            expect($div2.style.display).toBe('');
        });

        it('should reactively toggle display on DocumentFragment children when state changes', () => {
            const [getVisible, setVisible, subscribe] = ultraState(false);
            const $fragment = document.createDocumentFragment();
            const $child = document.createElement('span');
            $fragment.appendChild($child);
            UltraActivity({
                component: $fragment as unknown as string,
                mode: { state: getVisible, subscriber: subscribe }
            });
            expect($child.style.display).toBe('none');
            setVisible(true);
            expect($child.style.display).toBe('');
            setVisible(false);
            expect($child.style.display).toBe('none');
        });

        it('should set visibility:hidden on all DocumentFragment children when type is "visibility" and state is false', () => {
            const [getVisible, , subscribe] = ultraState(false);
            const $fragment = document.createDocumentFragment();
            const $div1 = document.createElement('div');
            const $div2 = document.createElement('div');
            $fragment.appendChild($div1);
            $fragment.appendChild($div2);
            UltraActivity({
                component: $fragment as unknown as string,
                mode: { state: getVisible, subscriber: subscribe },
                type: 'visibility'
            });
            expect($div1.style.visibility).toBe('hidden');
            expect($div2.style.visibility).toBe('hidden');
        });

        it('should set visibility:visible on all DocumentFragment children when type is "visibility" and state is true', () => {
            const [getVisible, , subscribe] = ultraState(true);
            const $fragment = document.createDocumentFragment();
            const $div1 = document.createElement('div');
            const $div2 = document.createElement('div');
            $fragment.appendChild($div1);
            $fragment.appendChild($div2);
            UltraActivity({
                component: $fragment as unknown as string,
                mode: { state: getVisible, subscriber: subscribe },
                type: 'visibility'
            });
            expect($div1.style.visibility).toBe('visible');
            expect($div2.style.visibility).toBe('visible');
        });

        it('should reactively toggle visibility on DocumentFragment children when state changes', () => {
            const [getVisible, setVisible, subscribe] = ultraState(true);
            const $fragment = document.createDocumentFragment();
            const $child = document.createElement('div');
            $fragment.appendChild($child);
            UltraActivity({
                component: $fragment as unknown as string,
                mode: { state: getVisible, subscriber: subscribe },
                type: 'visibility'
            });
            expect($child.style.visibility).toBe('visible');
            setVisible(false);
            expect($child.style.visibility).toBe('hidden');
        });

        it('should apply display to both pre-existing and prop-children on a DocumentFragment', () => {
            const [getVisible, , subscribe] = ultraState(false);
            const $fragment = document.createDocumentFragment();
            const $existing = document.createElement('div');
            $fragment.appendChild($existing);
            UltraActivity({
                component: $fragment as unknown as string,
                mode: { state: getVisible, subscriber: subscribe },
                children: ['<span></span>']
            });
            expect($existing.style.display).toBe('none');
        });

    }, time_out);

    suite('UltraRouter', () => {

        beforeAll(() => {
            Object.assign(globalThis, {
                window: happyWindow,
                document: happyWindow.document,
                requestAnimationFrame: happyWindow.requestAnimationFrame.bind(happyWindow)
            });
        });

        it('should return an HTMLDivElement with class "browser-router"', () => {
            const router = UltraRouter({
                path: '/', component: () => '<div>Home</div>'
            });
            expect(router).toBeInstanceOf(window.HTMLDivElement);
            expect(router.classList.contains('browser-router')).toBe(true);
        });

        it('should render the matching route on mount', () => {
            const router = UltraRouter({
                path: '/', component: () => '<p>Home</p>'
            });
            //@ts-expect-error: happy-dom body type differs from lib.dom types
            happyWindow.document.body.appendChild(router);
            expect(router.innerHTML).toBe('<p>Home</p>');
        });

        it('should render the wildcard route when no route matches', () => {
            happyWindow.history.pushState({}, '', '/no-match');
            const router = UltraRouter(
                { path: '/', component: () => '<p>Home</p>' },
                { path: '/*', component: () => '<p>Not Found</p>' }
            );
            expect(router.querySelector('p')?.textContent).toBe('Not Found');
        });

        it('should render nothing when no route matches and there is no wildcard', () => {
            happyWindow.history.pushState({}, '', '/no-match');
            const router = UltraRouter({ path: '/', component: () => '<p>Home</p>' });
            expect(router.children.length).toBe(0);
        });

        it('should pass route params to the component function', () => {
            happyWindow.history.pushState({}, '', '/users/42');
            const router = UltraRouter({
                path: '/users/:id',
                component: ({ id } = {}) => `<p>${id}</p>`
            });
            expect(router.querySelector('p')?.textContent).toBe('42');
        });

        it('should pass multiple route params to the component function', () => {
            happyWindow.history.pushState({}, '', '/users/7/posts/99');
            const router = UltraRouter({
                path: '/users/:userId/posts/:postId',
                component: ({ userId, postId } = {}) => `<span>${userId}-${postId}</span>`
            });
            expect(router.querySelector('span')?.textContent).toBe('7-99');
        });

        it('should re-render on popstate', () => {
            happyWindow.history.pushState({}, '', '/');
            const router = UltraRouter(
                { path: '/', component: () => '<p>Home</p>' },
                { path: '/about', component: () => '<p>About</p>' }
            );
            expect(router.querySelector('p')?.textContent).toBe('Home');

            happyWindow.history.pushState({}, '', '/about');
            window.dispatchEvent(new window.PopStateEvent('popstate'));

            expect(router.querySelector('p')?.textContent).toBe('About');
        });

        it('should replace container contents on each navigation', () => {
            happyWindow.history.pushState({}, '', '/a');
            const router = UltraRouter(
                { path: '/a', component: () => '<p>A</p>' },
                { path: '/b', component: () => '<p>B</p>' }
            );
            expect(router.children.length).toBe(1);

            happyWindow.history.pushState({}, '', '/b');
            window.dispatchEvent(new window.PopStateEvent('popstate'));

            expect(router.children.length).toBe(1);
            expect(router.querySelector('p')?.textContent).toBe('B');
        });

        it('should expose a _cleanup function on the returned element', () => {
            const router = UltraRouter({ path: '/', component: () => '<div></div>' });
            expect(router._cleanup).toBeInstanceOf(Function);
        });

        it('should stop responding to popstate after _cleanup is called', () => {
            happyWindow.history.pushState({}, '', '/');
            const router = UltraRouter(
                { path: '/', component: () => '<p>Home</p>' },
                { path: '/away', component: () => '<p>Away</p>' }
            );

            router._cleanup?.();

            happyWindow.history.pushState({}, '', '/away');
            window.dispatchEvent(new window.PopStateEvent('popstate'));

            expect(router.querySelector('p')?.textContent).toBe('Home');
        });

        it('should call the active route _cleanup when the router is cleaned up', () => {
            happyWindow.history.pushState({}, '', '/');
            let routeCleanupCalled = false;
            const $el = document.createElement('div') as unknown as UltraLightElement;
            $el._cleanup = () => { routeCleanupCalled = true; };

            const router = UltraRouter({
                path: '/',
                component: () => $el as unknown as HTMLElement
            });

            router._cleanup?.();
            expect(routeCleanupCalled).toBe(true);
        });

        it('should call the previous route _cleanup when navigating away', () => {
            happyWindow.history.pushState({}, '', '/');
            let prevCleanupCalled = false;
            const $prev = document.createElement('p') as unknown as UltraLightElement;
            $prev._cleanup = () => { prevCleanupCalled = true; };

            UltraRouter(
                { path: '/', component: () => $prev as unknown as HTMLElement },
                { path: '/next', component: () => '<p>Next</p>' }
            );

            happyWindow.history.pushState({}, '', '/next');
            window.dispatchEvent(new window.PopStateEvent('popstate'));

            expect(prevCleanupCalled).toBe(true);
        });

        it('should dispose ultraState subscriptions made inside a route component when navigating away', () => {
            happyWindow.history.pushState({}, '', '/');
            const [get, set, subscribe] = ultraState(0);
            let notified = false;

            UltraRouter(
                {
                    path: '/', component: () => {
                        subscribe(() => { notified = true; });
                        return '<p>Home</p>';
                    }
                },
                { path: '/next', component: () => '<p>Next</p>' }
            );

            happyWindow.history.pushState({}, '', '/next');
            window.dispatchEvent(new window.PopStateEvent('popstate'));

            set(get() + 1);
            expect(notified).toBe(false);
        });

        it('should dispose ultraState subscriptions made inside a route component when the router is cleaned up', () => {
            happyWindow.history.pushState({}, '', '/');
            const [get, set, subscribe] = ultraState(0);
            let notified = false;

            const router = UltraRouter({
                path: '/', component: () => {
                    subscribe(() => { notified = true; });
                    return '<p>Home</p>';
                }
            });

            router._cleanup?.();

            set(get() + 1);
            expect(notified).toBe(false);
        });

        it('should dispose subscriptions made in an unused wildcard branch immediately', () => {
            happyWindow.history.pushState({}, '', '/');
            const [get, set, subscribe] = ultraState(0);
            let notified = false;

            UltraRouter(
                { path: '/', component: () => '<p>Home</p>' },
                {
                    path: '/*', component: () => {
                        subscribe(() => { notified = true; });
                        return '<p>Not Found</p>';
                    }
                }
            );

            set(get() + 1);
            expect(notified).toBe(false);
        });

        it('should not construct the wildcard component when a specific route matches', () => {
            happyWindow.history.pushState({}, '', '/users/1');
            let wildcardConstructions = 0;
            const router = UltraRouter(
                { path: '/users/:id', component: () => '<p>User</p>' },
                {
                    path: '/*', component: () => {
                        wildcardConstructions++;
                        return '<p>Not Found</p>';
                    }
                }
            );
            expect(router.querySelector('p')?.textContent).toBe('User');
            expect(wildcardConstructions).toBe(0);
        });

        it('should construct the wildcard component exactly once when no specific route matches', () => {
            happyWindow.history.pushState({}, '', '/no-match');
            let wildcardConstructions = 0;
            const router = UltraRouter(
                { path: '/', component: () => '<p>Home</p>' },
                {
                    path: '/*', component: () => {
                        wildcardConstructions++;
                        return '<p>Not Found</p>';
                    }
                }
            );
            expect(router.querySelector('p')?.textContent).toBe('Not Found');
            expect(wildcardConstructions).toBe(1);
        });

        it('should run onMount only for the matched route and leak no wildcard listeners', async () => {
            happyWindow.history.pushState({}, '', '/abc');
            const mounted: string[] = [];
            let liveListeners = 0;
            const Page = (name: string): HTMLElement => UltraComponent({
                component: '<div></div>',
                onMount: [() => {
                    mounted.push(name);
                    liveListeners++;
                    return () => { liveListeners--; };
                }]
            }) as HTMLElement;

            UltraRouter(
                { path: '/:uid', component: () => Page('specific') },
                { path: '/*', component: () => Page('wildcard') }
            );

            await nextFrame();
            expect(mounted).toEqual(['specific']);
            expect(liveListeners).toBe(1);
        });

    }, time_out);

    suite('UltraLink', () => {

        beforeAll(() => {
            Object.assign(globalThis, {
                window: happyWindow,
                document: happyWindow.document,
                PopStateEvent: happyWindow.PopStateEvent
            });
            happyWindow.history.pushState({}, '', '/');
        });

        it('should return an HTMLAnchorElement', () => {
            const link = UltraLink({ href: '/home', children: [] });
            expect(link).toBeInstanceOf(window.HTMLAnchorElement);
        });

        it('should set the href attribute', () => {
            const link = UltraLink({ href: '/foo', children: [] }) as HTMLAnchorElement;
            expect(link.href).toBe(`${HOST_PATH}/foo`);
        });

        it('should append valid children', () => {
            const link = UltraLink({
                href: '/home',
                children: ['<span>Click me</span>', '<em>!</em>']
            });
            expect(link.children.length).toBe(2);
            expect(link.children[0]).toBeInstanceOf(window.HTMLSpanElement);
            expect(link.children[1]).toBeInstanceOf(window.HTMLElement);
        });

        it('should skip null children', () => {
            const link = UltraLink({
                href: '/home',
                children: ['<span>Click</span>', null]
            });
            expect(link.children.length).toBe(1);
        });

        it('should apply class names to the anchor element', () => {
            const link = UltraLink({
                href: '/home',
                children: [],
                className: ['nav-link', 'active']
            });
            expect(link.classList.contains('nav-link')).toBe(true);
            expect(link.classList.contains('active')).toBe(true);
        });

        it('should expose a _cleanup function', () => {
            const link = UltraLink({ href: '/home', children: [] });
            expect(link._cleanup).toBeInstanceOf(Function);
        });

        it('should warn when href is not provided', () => {
            const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => { });
            UltraLink({ href: '', children: [] });
            expect(warnSpy).toHaveBeenCalledWith(
                expect.stringContaining('UltraLink')
            );
            warnSpy.mockRestore();
        });

        it('should navigate to the href on click', () => {
            const link = UltraLink({ href: '/foo', children: [] });
            link.click();
            expect(window.location.pathname).toBe('/foo');
        });

        it('should not navigate when already on the target path', () => {
            happyWindow.history.pushState({}, '', '/same');
            const link = UltraLink({ href: '/same', children: [] });
            const popstateSpy = vi.fn();
            happyWindow.addEventListener('popstate', popstateSpy);
            link.click();
            expect(popstateSpy).not.toHaveBeenCalled();
            happyWindow.removeEventListener('popstate', popstateSpy);
        });

        it('should not navigate when Ctrl key is held', () => {
            happyWindow.history.pushState({}, '', '/start');
            const link = UltraLink({ href: '/ctrl-blocked', children: [] });
            const popstateSpy = vi.fn();
            window.addEventListener('popstate', popstateSpy);
            // @ts-expect-error: happy-dom MouseEvent differs from lib.dom types
            link.dispatchEvent(new window.MouseEvent('click', { bubbles: true, ctrlKey: true }));
            expect(popstateSpy).not.toHaveBeenCalled();
            window.removeEventListener('popstate', popstateSpy);
        });

        it('should not navigate when Meta key is held', () => {
            happyWindow.history.pushState({}, '', '/start');
            const link = UltraLink({ href: '/meta-blocked', children: [] });
            const popstateSpy = vi.fn();
            window.addEventListener('popstate', popstateSpy);
            // @ts-expect-error: happy-dom MouseEvent differs from lib.dom types
            link.dispatchEvent(new window.MouseEvent('click', { bubbles: true, metaKey: true }));
            expect(popstateSpy).not.toHaveBeenCalled();
            window.removeEventListener('popstate', popstateSpy);
        });

        it('should call window.scrollTo on navigation', () => {
            happyWindow.history.pushState({}, '', '/scroll-start');
            const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => { });
            const link = UltraLink({ href: '/scroll-dest', children: [] });
            link.click();
            expect(scrollSpy).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
            scrollSpy.mockRestore();
        });

        it('should call document.startViewTransition when viewTransition is true and API is available', () => {
            happyWindow.history.pushState({}, '', '/vt-start');
            const transitionSpy = vi.fn((cb: () => void) => cb());
            Object.defineProperty(document, 'startViewTransition', {
                value: transitionSpy,
                configurable: true
            });
            const link = UltraLink({ href: '/vt-dest', children: [], viewTransition: true });
            link.click();
            expect(transitionSpy).toHaveBeenCalledTimes(1);
            expect(window.location.pathname).toBe('/vt-dest');
            // @ts-expect-error — restoring to undefined to not affect other tests
            delete document.startViewTransition;
        });

        it('should navigate without transition when viewTransition is true but API is unavailable', () => {
            happyWindow.history.pushState({}, '', '/vt-fallback-start');
            // Ensure the API is absent
            // @ts-expect-error: startViewTransition is not optional in lib.dom types
            delete document.startViewTransition;
            const popstateSpy = vi.fn();
            window.addEventListener('popstate', popstateSpy);
            const link = UltraLink({ href: '/vt-fallback-dest', children: [], viewTransition: true });
            link.click();
            expect(window.location.pathname).toBe('/vt-fallback-dest');
            expect(popstateSpy).toHaveBeenCalledTimes(1);
            window.removeEventListener('popstate', popstateSpy);
        });

        it('should not call document.startViewTransition when viewTransition is false', () => {
            happyWindow.history.pushState({}, '', '/no-vt-start');
            const transitionSpy = vi.fn((cb: () => void) => cb());
            Object.defineProperty(document, 'startViewTransition', {
                value: transitionSpy,
                configurable: true
            });
            const link = UltraLink({ href: '/no-vt-dest', children: [], viewTransition: false });
            link.click();
            expect(transitionSpy).not.toHaveBeenCalled();
            // @ts-expect-error: startViewTransition is not optional in lib.dom types
            delete document.startViewTransition;
        });

        // Issue #12: UltraLink should support the same shared props as UltraComponent/UltraActivity.

        it('should default children to an empty array', () => {
            const link = UltraLink({ href: '/home' });
            expect(link.children.length).toBe(0);
        });

        it('should report a navigation failure under its own name', () => {
            happyWindow.history.pushState({}, '', '/err-start');
            const link = UltraLink({ href: '/err-dest' });
            const pushSpy = vi.spyOn(window.history, 'pushState').mockImplementation(() => {
                throw new Error('blocked');
            });
            const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

            link.click();

            expect(errorSpy).toHaveBeenCalledWith('UltraLink: Navigation error:', expect.any(Error));
            pushSpy.mockRestore();
            errorSpy.mockRestore();
        });

        it('should attach event handlers to the anchor element', () => {
            happyWindow.history.pushState({}, '', '/eh-start');
            let hovered = false;
            const link = UltraLink({
                href: '/eh-dest',
                children: [],
                eventHandler: { mouseenter: () => { hovered = true; } }
            });
            link.dispatchEvent(new window.MouseEvent('mouseenter') as unknown as Event);
            expect(hovered).toBe(true);
        });

        it('should remove event handlers when _cleanup is called', () => {
            happyWindow.history.pushState({}, '', '/eh-cleanup-start');
            let count = 0;
            const link = UltraLink({
                href: '/eh-cleanup-dest',
                children: [],
                eventHandler: { mouseenter: () => { count++; } }
            });
            link.dispatchEvent(new window.MouseEvent('mouseenter') as unknown as Event);
            expect(count).toBe(1);
            link._cleanup?.();
            link.dispatchEvent(new window.MouseEvent('mouseenter') as unknown as Event);
            expect(count).toBe(1);
        });

        it('should run eventHandler.click before the internal navigation handler (issue #21)', () => {
            happyWindow.history.pushState({}, '', '/eh-click-start');
            const order: string[] = [];
            const popstateSpy = () => order.push('popstate');
            happyWindow.addEventListener('popstate', popstateSpy);
            const link = UltraLink({
                href: '/eh-click-dest',
                children: [],
                eventHandler: { click: () => { order.push('eventHandler'); } }
            });
            link.click();
            happyWindow.removeEventListener('popstate', popstateSpy);
            expect(order).toEqual(['eventHandler', 'popstate']);
        });

        it('should apply CSS styles to the anchor element', () => {
            const link = UltraLink({
                href: '/styles',
                children: [],
                styles: { color: 'red' }
            });
            expect((link as HTMLElement).style.color).toBe('red');
        });

        it('should apply HTML attributes to the anchor element', () => {
            const link = UltraLink({
                href: '/attrs',
                children: [],
                attributes: { 'data-value': '42' }
            });
            expect((link as HTMLElement).getAttribute('data-value')).toBe('42');
        });

        it('should run onMount callbacks on the next frame', async () => {
            let mountedCount = 0;
            UltraLink({
                href: '/onmount',
                children: [],
                onMount: [() => { mountedCount++; }]
            });
            expect(mountedCount).toBe(0);
            await nextFrame();
            expect(mountedCount).toBe(1);
        });

        it('should call triggerFunction when the subscriber notifies', () => {
            const [, set, subscriber] = ultraState(0);
            let triggered = false;
            UltraLink({
                href: '/trigger',
                children: [],
                trigger: [{ subscriber, triggerFunction: () => { triggered = true; } }]
            });
            set(1);
            expect(triggered).toBe(true);
        });

        it('should call custom cleanup functions when _cleanup is called', () => {
            let cleanupCalled = false;
            const link = UltraLink({
                href: '/cleanup',
                children: [],
                cleanup: [() => { cleanupCalled = true; }]
            });
            link._cleanup?.();
            expect(cleanupCalled).toBe(true);
        });

    }, time_out);

    suite('UltraElementProps (type-level parity)', () => {

        // Issue #12: UltraComponent, UltraActivity, and UltraLink should all accept
        // the same shared prop shape. These assertions are compile-time only — a
        // mismatch here fails `tsc`/`vitest typecheck`, not `expect()` at runtime.

        it('UltraComponent accepts every UltraElementProps field with the same type', () => {
            type Props = Parameters<typeof UltraComponent>[0];
            expectTypeOf<Props['eventHandler']>().toEqualTypeOf<UltraElementProps['eventHandler']>();
            expectTypeOf<Props['attributes']>().toEqualTypeOf<UltraElementProps['attributes']>();
            expectTypeOf<Props['styles']>().toEqualTypeOf<UltraElementProps['styles']>();
            expectTypeOf<Props['className']>().toEqualTypeOf<UltraElementProps['className']>();
            expectTypeOf<Props['trigger']>().toEqualTypeOf<UltraElementProps['trigger']>();
            expectTypeOf<Props['onMount']>().toEqualTypeOf<UltraElementProps['onMount']>();
            expectTypeOf<Props['cleanup']>().toEqualTypeOf<UltraElementProps['cleanup']>();
        });

        it('UltraActivity accepts every UltraElementProps field with the same type', () => {
            type Props = Parameters<typeof UltraActivity>[0];
            expectTypeOf<Props['eventHandler']>().toEqualTypeOf<UltraElementProps['eventHandler']>();
            expectTypeOf<Props['attributes']>().toEqualTypeOf<UltraElementProps['attributes']>();
            expectTypeOf<Props['styles']>().toEqualTypeOf<UltraElementProps['styles']>();
            expectTypeOf<Props['className']>().toEqualTypeOf<UltraElementProps['className']>();
            expectTypeOf<Props['trigger']>().toEqualTypeOf<UltraElementProps['trigger']>();
            expectTypeOf<Props['onMount']>().toEqualTypeOf<UltraElementProps['onMount']>();
            expectTypeOf<Props['cleanup']>().toEqualTypeOf<UltraElementProps['cleanup']>();
        });

        it('UltraLink accepts every UltraElementProps field with the same type (issue #12 gap)', () => {
            type Props = Parameters<typeof UltraLink>[0];
            expectTypeOf<Props['eventHandler']>().toEqualTypeOf<UltraElementProps<HTMLAnchorElement>['eventHandler']>();
            expectTypeOf<Props['attributes']>().toEqualTypeOf<UltraElementProps['attributes']>();
            expectTypeOf<Props['styles']>().toEqualTypeOf<UltraElementProps['styles']>();
            expectTypeOf<Props['trigger']>().toEqualTypeOf<UltraElementProps<HTMLAnchorElement>['trigger']>();
            expectTypeOf<Props['onMount']>().toEqualTypeOf<UltraElementProps<HTMLAnchorElement>['onMount']>();
            expectTypeOf<Props['cleanup']>().toEqualTypeOf<UltraElementProps['cleanup']>();
        });

    }, time_out);

    suite('typed eventHandler (issue #50)', () => {

        beforeAll(() => {
            Object.assign(globalThis, { window: happyWindow, document: happyWindow.document });
        });

        it('should narrow currentTarget to the element parsed from an HTML string', () => {
            UltraComponent({
                component: '<input type="text" />',
                eventHandler: {
                    input: (e) => {
                        expectTypeOf(e.currentTarget).toExtend<HTMLInputElement>();
                        expectTypeOf(e.currentTarget.value).toEqualTypeOf<string>();
                    },
                    change: (e) => {
                        expectTypeOf(e.currentTarget).toExtend<HTMLInputElement>();
                    }
                }
            });
        });

        it('should narrow the event class by event name', () => {
            UltraComponent({
                component: '<button></button>',
                eventHandler: {
                    click: (e) => {
                        expectTypeOf(e).toExtend<PointerEvent>();
                        expectTypeOf(e.currentTarget).toExtend<HTMLButtonElement>();
                    },
                    keydown: (e) => {
                        expectTypeOf(e.key).toEqualTypeOf<string>();
                    },
                    mouseenter: (e) => {
                        expectTypeOf(e).toExtend<MouseEvent>();
                    }
                }
            });
        });

        it('should tolerate leading whitespace and uppercase tag names', () => {
            UltraComponent({
                component: '  <BUTTON class="x">hi</BUTTON>',
                eventHandler: {
                    click: (e) => {
                        expectTypeOf(e.currentTarget).toExtend<HTMLButtonElement>();
                    }
                }
            });
        });

        it('should fall back to HTMLElement for unknown tags and non-literal strings', () => {
            const dynamicHtml: string = '<input />';
            UltraComponent({
                component: '<my-widget></my-widget>',
                eventHandler: {
                    click: (e) => {
                        expectTypeOf(e.currentTarget).toExtend<HTMLElement>();
                        expectTypeOf(e.currentTarget).not.toExtend<HTMLInputElement>();
                    }
                }
            });
            UltraComponent({
                component: dynamicHtml,
                eventHandler: {
                    click: (e) => {
                        expectTypeOf(e.currentTarget).toExtend<HTMLElement>();
                        expectTypeOf(e.currentTarget).not.toExtend<HTMLInputElement>();
                    }
                }
            });
        });

        it('should narrow currentTarget to the type of an element passed as component', () => {
            const input = document.createElement('input') as unknown as HTMLInputElement;
            UltraComponent({
                component: input,
                eventHandler: {
                    input: (e) => {
                        expectTypeOf(e.currentTarget).toExtend<HTMLInputElement>();
                    }
                }
            });
        });

        it('should accept an explicit element type for a component string that is not a literal', () => {
            const html: string = '<input />';
            UltraComponent<string, HTMLInputElement>({
                component: html,
                eventHandler: {
                    input: (e) => {
                        expectTypeOf(e.currentTarget.value).toEqualTypeOf<string>();
                    }
                }
            });
            UltraActivity<string, HTMLInputElement>({
                component: html,
                mode: { state: () => true, subscriber: () => () => { } },
                eventHandler: {
                    input: (e) => {
                        expectTypeOf(e.currentTarget.value).toEqualTypeOf<string>();
                    }
                }
            });
        });

        it('should narrow currentTarget for UltraActivity', () => {
            UltraActivity({
                component: '<select></select>',
                mode: { state: () => true, subscriber: () => () => { } },
                eventHandler: {
                    change: (e) => {
                        expectTypeOf(e.currentTarget).toExtend<HTMLSelectElement>();
                    }
                }
            });
        });

        it('should narrow currentTarget to HTMLAnchorElement for UltraLink', () => {
            UltraLink({
                href: '/somewhere',
                eventHandler: {
                    click: (e) => {
                        expectTypeOf(e.currentTarget).toExtend<HTMLAnchorElement>();
                    }
                }
            });
        });

        it('should keep accepting handlers written against the plain Event type', () => {
            const listener = (e: Event): void => { void e; };
            const listenerObject: EventListenerObject = { handleEvent: (e: Event): void => { void e; } };
            const $el = UltraComponent({
                component: '<div></div>',
                eventHandler: { click: listener, mouseenter: listenerObject }
            });
            expect($el).toBeDefined();
        });

        it('should not expose unknown event names and should leave target un-narrowed', () => {
            expectTypeOf<UltraEventHandlers>().not.toHaveProperty('notAnEvent');
            expectTypeOf<UltraEventHandlers>().toHaveProperty('input');
            UltraComponent({
                component: '<input />',
                eventHandler: {
                    input: (e) => {
                        expectTypeOf(e.target).toEqualTypeOf<EventTarget | null>();
                    }
                }
            });
        });

        it('should expose the parsed element as currentTarget at runtime', () => {
            let seen: EventTarget | null = null;
            const $el = UltraComponent({
                component: '<input type="text" />',
                eventHandler: { input: (e) => { seen = e.currentTarget; } }
            });
            $el.dispatchEvent(new happyWindow.Event('input') as unknown as Event);
            expect(seen).toBe($el);
        });

        it('should invoke handleEvent on listener objects', () => {
            const received: string[] = [];
            const $el = UltraComponent({
                component: '<button></button>',
                eventHandler: { click: { handleEvent: (e) => { received.push(e.type); } } }
            });
            $el.click();
            expect(received).toEqual(['click']);
        });

    }, time_out);

    suite('typed trigger and onMount (issue #50)', () => {

        it('should narrow the node passed to triggers and onMount', () => {
            const $el = UltraComponent({
                component: '<input />',
                trigger: [{ subscriber: () => () => { }, triggerFunction: (node) => {
                    expectTypeOf(node).toExtend<HTMLInputElement>();
                } }],
                onMount: [(node) => { expectTypeOf(node).toExtend<HTMLInputElement>(); }]
            });
            expect($el.tagName).toBe('INPUT');
        });

        it('should take the element type from component, never from a handler', () => {
            UltraComponent({
                component: '<div></div>',
                eventHandler: {
                    // @ts-expect-error a div handler cannot claim an input
                    input: (e: UltraTypedEvent<Event, HTMLInputElement>) => { void e; }
                }
            });
            const shared: UltraTrigger = { subscriber: () => () => { }, triggerFunction: () => { } };
            UltraComponent({
                component: '<input />',
                trigger: [shared],
                eventHandler: { input: (e) => { expectTypeOf(e.currentTarget).toExtend<HTMLInputElement>(); } }
            });
        });

    }, time_out);

    suite('ultraPortal', () => {

        beforeAll(() => {
            Object.assign(globalThis, { window: happyWindow, document: happyWindow.document });
        });

        it('should throw an error if the app element is not found', () => {
            expect(() => ultraPortal('#not-found', '<h1>Portal</h1>')).toThrowError();
        });

        it('should throw an error if the portal element is not valid', () => {
            expect(() => ultraPortal('body', 'wqewqewqewq')).toThrowError();
        });

        it('should create a portal element after the app element: string', () => {
            const $app = document.createElement('div');
            $app.id = 'app';
            document.body.appendChild($app);
            ultraPortal('#app', '<h1>Portal</h1>');
            expect($app.nextElementSibling?.tagName).toBe('H1');
        });

        it('should create a portal element after the app element: element', () => {
            const $app = document.createElement('div');
            $app.id = 'app';
            document.body.appendChild($app);
            // @ts-expect-error: happy-dom element type differs from lib.dom HTMLElement
            ultraPortal($app, '<h1>Portal</h1>');
            expect($app.nextElementSibling?.tagName).toBe('H1');
        });

    }, time_out);

});