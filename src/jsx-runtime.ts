/**
 * Automatic JSX runtime for ultra-light.js.
 *
 * Enable it with `"jsx": "react-jsx"` and `"jsxImportSource": "ultra-light-js"`.
 * The runtime builds every intrinsic element with {@link UltraComponent}. Thus
 * triggers, `onMount` and `_cleanup` behave as they do without JSX. There is no
 * virtual DOM. A JSX expression evaluates to a real DOM node one time.
 */
import { UltraActivity, UltraComponent, UltraFragment, UltraLink, UltraRouter } from './ultra-light.js';
import { SVG_EXCLUSIVE_TAGS, SVG_NS } from './svg.js';
import {
    type UltraCleanupFunction,
    type UltraElementProps,
    type UltraLightElement,
    type UltraRoute,
    type UltraTrigger,
    type UltraTypedEvent
} from './types.js';

/**
 * Anything that you can write between JSX tags. `null`, `undefined` and
 * booleans render nothing, so `{condition && <p />}` works. Strings and numbers
 * become text nodes. The runtime never parses them as HTML.
 */
export type UltraNode = Node | string | number | boolean | null | undefined | readonly UltraNode[];

/** A function usable as a JSX tag. */
export type UltraFunctionComponent<P = never> = (props: P) => Node | null;

/** Value accepted by a plain JSX attribute. `false`, `null` and `undefined` omit it. */
export type UltraAttributeValue = string | number | boolean | null | undefined;

/**
 * `onClick`, `onInput`, `onKeydown`, ... The DOM event name is the prop name
 * without `on`, lowercased (double click is `onDblclick`).
 */
export type UltraEventProps<T extends Element> = {
    [E in keyof HTMLElementEventMap as `on${Capitalize<E>}`]?:
        | ((event: UltraTypedEvent<HTMLElementEventMap[E], T>) => void)
        | EventListenerObject;
};

/** Props that configure ultra-light.js behaviour and are not DOM attributes. */
export interface UltraBaseProps<T extends Element> {
    /** Child content. */
    children?: UltraNode;
    /** Space separated class names, or an array of them. */
    className?: string | string[];
    /** Alias of `className`. */
    class?: string | string[];
    /** A style object, or the text of a `style` attribute. */
    style?: Partial<CSSStyleDeclaration> | string;
    /** Same as `UltraComponent`'s `trigger`, with `node` typed as this element. */
    trigger?: UltraTrigger<T>[];
    /** Same as `UltraComponent`'s `onMount`, with `node` typed as this element. */
    onMount?: ((node: T & { _cleanup?: UltraCleanupFunction }) =>
        void | UltraCleanupFunction | Promise<void | UltraCleanupFunction>)[];
    /** Same as `UltraComponent`'s `cleanup`. */
    cleanup?: UltraCleanupFunction[];
}

/** @internal Names that have a type elsewhere, or have no meaning as an attribute. */
type NonAttributeKey = keyof UltraBaseProps<Element> | 'styles' | `on${string}`;

/**
 * @internal
 * Declared non-method property names of `T`. The type drops index signatures.
 * `<form>` and `<select>` have them, and they would make every name valid. It
 * also drops methods. Every object has a `toString` method, which would clash
 * with the props of `<a>`.
 */
type DeclaredKey<T> = keyof {
    [K in keyof T as string extends K ? never
        : number extends K ? never
        : T[K] extends (...args: never[]) => unknown ? never
        : K]: true;
};

/** @internal Attribute names that have no DOM property of the same name. */
type ExtraAttributeKey = 'for' | 'htmlFor' | 'accept-charset' | 'http-equiv' | 'datetime';

type UltraNamedAttributes<T> = {
    [K in Exclude<DeclaredKey<T>, NonAttributeKey> | ExtraAttributeKey]?: UltraAttributeValue;
};

/** Props of an HTML element written in JSX. */
export type UltraHTMLProps<T extends Element = HTMLElement> =
    UltraBaseProps<T>
    & UltraEventProps<T>
    & UltraNamedAttributes<T>
    & {
        [attribute: `data-${string}`]: UltraAttributeValue;
        [attribute: `aria-${string}`]: UltraAttributeValue;
    };

/** Props of an SVG or custom element. Their attribute names are open-ended. */
export type UltraOpenProps<T extends Element = Element> =
    UltraBaseProps<T>
    & UltraEventProps<T>
    & { [attribute: string]: unknown };

type HTMLIntrinsics = {
    [K in keyof HTMLElementTagNameMap]: UltraHTMLProps<HTMLElementTagNameMap[K]>;
};

type SVGIntrinsics = {
    [K in Exclude<keyof SVGElementTagNameMap, keyof HTMLElementTagNameMap>]: UltraOpenProps<SVGElementTagNameMap[K]>;
};

/** @internal */
type IsExactly<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;

/**
 * @internal
 * Props of tag `C`. Mirrors the adaptations {@link jsx} makes for library
 * components. The match is identity, not assignability: a user component that
 * only takes `href` is mutually assignable with `UltraLink`.
 */
type TagProps<C, P> =
    IsExactly<C, typeof UltraRouter> extends true ? { routes: UltraRoute[] }
    : IsExactly<C, typeof UltraFragment> extends true ? { children?: UltraNode }
    : true extends IsExactly<C, typeof UltraComponent> | IsExactly<C, typeof UltraActivity> | IsExactly<C, typeof UltraLink>
        ? Omit<P, 'children' | 'className'> & Pick<UltraBaseProps<Element>, 'children' | 'className' | 'class'>
        : P;

// TypeScript only reads JSX types from a namespace with this name.
// eslint-disable-next-line @typescript-eslint/no-namespace
export declare namespace JSX {
    /**
     * Type of every JSX expression. A fragment (`<>...</>`) is a
     * `DocumentFragment` at runtime, so element-only members are absent on it.
     */
    type Element = UltraLightElement;
    type ElementType = keyof IntrinsicElements | UltraFunctionComponent;
    type LibraryManagedAttributes<C, P> = TagProps<C, P>;
    interface ElementChildrenAttribute {
        children: object;
    }
    interface IntrinsicElements extends HTMLIntrinsics, SVGIntrinsics {
        [customElement: `${string}-${string}`]: UltraOpenProps<HTMLElement>;
    }
}

/** @internal */
type Props = Record<string, unknown>;

/** @internal Attributes whose JSX name differs from the DOM attribute name. */
const ATTRIBUTE_ALIASES: Record<string, string> = {
    htmlFor: 'for',
    acceptCharset: 'accept-charset',
    httpEquiv: 'http-equiv'
};

/**
 * @internal
 * For these names, the attribute sets only the initial value. On `<select>` and
 * `<textarea>` it sets nothing. Thus the runtime also assigns the DOM property.
 */
const LIVE_PROPERTIES = new Set(['value', 'checked', 'selected', 'muted']);

/** @internal Library components that expect `children` and `className` as arrays. */
const ARRAY_PROP_COMPONENTS = new Set<unknown>([UltraComponent, UltraActivity, UltraLink]);

/** @internal Flattens JSX children into DOM nodes. */
function toNodes(child: unknown, nodes: Node[] = []): Node[] {
    if (child === null || child === undefined || typeof child === 'boolean') return nodes;
    if (Array.isArray(child)) {
        child.forEach(item => toNodes(item, nodes));
    } else if (typeof child === 'string' || typeof child === 'number') {
        // An empty string would only add an invisible node.
        if (child !== '') nodes.push(document.createTextNode(String(child)));
    } else if (typeof (child as Node).nodeType === 'number') {
        nodes.push(child as Node);
    } else {
        console.warn('ultra-light JSX: unsupported child ignored:', child);
    }
    return nodes;
}

/** @internal */
function toClassList(value: unknown): string[] {
    const names: unknown[] = Array.isArray(value) ? value : [value];
    return names.flatMap(name => typeof name === 'string' ? name.split(/\s+/).filter(Boolean) : []);
}

/**
 * @internal
 * Untyped `.jsx` sources write concise arrows such as
 * `$h1 => $h1.textContent = getCount()`, which return the assigned value. The
 * core would call that value as a cleanup, so pass on only functions.
 */
function toCleanup(value: unknown): UltraCleanupFunction | undefined {
    return typeof value === 'function' ? value as UltraCleanupFunction : undefined;
}

/** @internal */
function guardTriggers(triggers: UltraTrigger[] | undefined): UltraTrigger[] | undefined {
    return triggers?.map(trigger => ({
        ...trigger,
        // A trigger without a function stays that way, so the core keeps skipping it.
        triggerFunction: trigger.triggerFunction && (node => toCleanup(trigger.triggerFunction(node)))
    }));
}

/** @internal */
function guardOnMount(callbacks: UltraElementProps['onMount']): UltraElementProps['onMount'] {
    return callbacks?.map(callback => (node: UltraLightElement) => {
        const result: unknown = callback(node);
        return result instanceof Promise ? result.then(toCleanup) : toCleanup(result);
    });
}

/** @internal The `_cleanup` of every value that has one. */
function cleanupsOf(values: readonly unknown[]): UltraCleanupFunction[] {
    return values.flatMap(value => (value as Partial<UltraLightElement> | null | undefined)?._cleanup ?? []);
}

/** @internal Runs every cleanup, so that one failure does not skip the rest. */
function runCleanups(cleanups: (UltraCleanupFunction | undefined)[]): void {
    cleanups.forEach(cleanup => {
        try {
            void cleanup?.();
        } catch (error) {
            console.error('Error while cleaning up JSX node:', error);
        }
    });
}

/**
 * @internal
 * Calls `UltraComponent`, `UltraActivity` or `UltraLink` with JSX props. Nested
 * JSX makes two of their gaps easy to hit, and this function closes both.
 * `UltraLink` does not collect the cleanups of its children. All three overwrite
 * the cleanup of a node that they receive as `component`.
 */
function renderArrayPropComponent(type: unknown, props: Props): UltraLightElement {
    const component = type as (props: Props) => UltraLightElement;
    const children = toNodes(props.children);
    // Read before the call, which replaces `component._cleanup`.
    const inherited = cleanupsOf(type === UltraLink ? children : [props.component]);
    const className = [...toClassList(props.className), ...toClassList(props.class)];
    const node = component({ ...props, children, className });

    if (inherited.length > 0) {
        const own = node._cleanup;
        node._cleanup = () => runCleanups([own, ...inherited]);
    }

    return node;
}

/** @internal */
function createElement(tag: string, props: Props): UltraLightElement {
    const element = SVG_EXCLUSIVE_TAGS.has(tag)
        ? document.createElementNS(SVG_NS, tag)
        : document.createElement(tag);

    const eventHandler: Record<string, EventListenerOrEventListenerObject> = {};
    const attributes: Record<string, string> = {};
    const properties: Props = {};
    const classNames: string[] = [];
    let styles: Partial<CSSStyleDeclaration> = {};

    for (const [name, value] of Object.entries(props)) {
        if (value === undefined || value === null) continue;
        switch (name) {
            case 'children':
            case 'trigger':
            case 'onMount':
            case 'cleanup':
            case 'key':
                break;
            case 'class':
            case 'className':
                classNames.push(...toClassList(value));
                break;
            case 'style':
                if (typeof value === 'string') attributes.style = value;
                else styles = value as Partial<CSSStyleDeclaration>;
                break;
            default: {
                if (name.startsWith('on')) {
                    // Only listeners are wired: a string here would be an inline script.
                    if (typeof value === 'function' || typeof value === 'object') {
                        eventHandler[name.slice(2).toLowerCase()] = value as EventListenerOrEventListenerObject;
                    }
                    break;
                }
                if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
                    console.warn(`ultra-light JSX: attribute "${name}" ignored, it is not a primitive value.`);
                    break;
                }
                if (LIVE_PROPERTIES.has(name)) properties[name] = value;
                const attribute = ATTRIBUTE_ALIASES[name] ?? name;
                // ARIA and data attributes spell out "false". Boolean HTML attributes are omitted instead.
                if (typeof value !== 'boolean' || /^(aria|data)-/.test(attribute)) {
                    attributes[attribute] = String(value);
                } else if (value) {
                    attributes[attribute] = '';
                }
            }
        }
    }

    const node = UltraComponent({
        component: element as HTMLElement,
        children: toNodes(props.children),
        className: classNames,
        eventHandler,
        attributes,
        styles,
        trigger: guardTriggers(props.trigger as UltraTrigger[] | undefined),
        onMount: guardOnMount(props.onMount as UltraElementProps['onMount']),
        cleanup: props.cleanup as UltraCleanupFunction[] | undefined
    });

    // Assign after the children exist, so that `<select value>` can match an `<option>`.
    Object.assign(node, properties);

    return node;
}

/**
 * Called by compiled JSX. Builds an element for a tag name, or calls a function component.
 * @param type Tag name or function component.
 * @param props JSX attributes, including `children`.
 */
export function jsx(type: JSX.ElementType, props: Props): JSX.Element {
    if (typeof type === 'string') return createElement(type, props);
    if (ARRAY_PROP_COMPONENTS.has(type)) return renderArrayPropComponent(type, props);
    // Both take rest arguments, so they cannot receive a props object.
    if (type === UltraRouter) return UltraRouter(...props.routes as UltraRoute[]);
    if (type === UltraFragment) return Fragment(props);
    return (type as unknown as (props: Props) => JSX.Element)(props);
}

/** Same as {@link jsx}. Compilers call it when there are several static children. */
export const jsxs: typeof jsx = jsx;

/**
 * `<>...</>`. Returns a `DocumentFragment` whose `_cleanup` runs the cleanups of
 * its children. The children move out when you insert the fragment, so this
 * function captures the list first.
 */
export function Fragment(props: { children?: UltraNode }): JSX.Element {
    const nodes = toNodes(props.children);
    const cleanups = cleanupsOf(nodes);
    const fragment = UltraFragment(...nodes) as DocumentFragment & { _cleanup?: UltraCleanupFunction };
    fragment._cleanup = () => runCleanups(cleanups);

    return fragment as unknown as JSX.Element;
}
