import { Properties } from "csstype";

export interface StateSubscriber<T> {
    getValue: () => T;
    setValue: (newValue: T) => void;
    subscribe: (fn: (value: T) => void) => () => void;
}

export type UltraStateReturn<T> = StateSubscriber<T>;

export interface UltraContextReturn<T> {
    set: (newValue: T, candidate?: UltraLightElement) => void;
    get: (candidate?: UltraLightElement) => T;
    subscribe: (fn: (value: T) => void, candidate?: UltraLightElement) => () => void;
    own: (newOwner: UltraLightElement) => void;
}

export interface UltraRouteMatch {
    params: Record<string, string>;
    matched: boolean;
    isWildcard?: boolean;
}

export type RouteComponentFn = (params?: Record<string, string>) => 
    string | HTMLElement | DocumentFragment;

export interface UltraRoute {
    path: string;
    component: RouteComponentFn;
}

export type UltraRenderableElement = string | HTMLElement | DocumentFragment;

export type UltraCleanupFunction = () => void | Promise<void>;

export interface UltraLightElement extends HTMLElement {
    _cleanup?: UltraCleanupFunction;
}

export interface UltraTrigger<T = HTMLElement> {
    subscriber: ((fn: (value: unknown) => void) => () => void) | ((fn: (value: unknown) => void) => () => void)[];
    /**
     * Runs on every firing. May optionally return a cleanup function — if it
     * does, that cleanup is invoked before the *next* firing (tearing down
     * whatever the previous firing set up) and, if one is still pending, on
     * component teardown as well. Mirrors `onMount`'s cleanup contract.
     */
    triggerFunction: (node: T) => void | UltraCleanupFunction;
    /**
     * When true, the trigger callback is deferred to the next animation frame.
     * Useful when the trigger depends on DOM updates completing first.
     */
    defer?: boolean;
    /**
     * When true, `triggerFunction` also runs once on mount (next animation frame, after
     * the `onMount` callbacks), so the same function need not be repeated in `onMount`.
     * The mount run shares the cleanup contract above: a cleanup it returns is invoked
     * before the first firing. It is skipped if the component is torn down before that frame.
     * Default is false.
     */
    runOnMount?: boolean;
}

export interface UltraLightAnchor extends HTMLAnchorElement {
    _cleanup?: UltraCleanupFunction;
}

export interface UltraLightDiv extends HTMLDivElement {
    _cleanup?: UltraCleanupFunction;
}

export interface IUltraCompStateStateful<T> {
    get: () => T;
    set: (newValue: T) => void;
    subscribe: (fn: (value: T) => void) => () => void;
}

export type UltraCompStateResult<T extends Record<string, unknown>> = {
    [K in keyof T]: T[K] extends (comp: never, ...args: infer Args) => infer R
        ? Args extends [infer A]
            ? T[K] extends <G>(comp: never, arg: G) => infer R2
                ? <G>(arg: G) => R2
                : (arg: A) => R
            : (...args: Args) => R
        : IUltraCompStateStateful<T[K]>;
};

type HTMLElementUnion =
| HTMLElement
| HTMLInputElement
| HTMLAnchorElement
| HTMLButtonElement
| HTMLImageElement
| HTMLFormElement
| HTMLSelectElement
| HTMLTextAreaElement
| HTMLVideoElement
| HTMLAudioElement
| HTMLIFrameElement
| HTMLTableElement
| HTMLMetaElement
| HTMLLinkElement
| HTMLScriptElement;

type AnyKey<T> = T extends unknown ? keyof T : never;

export type AllHTMLAttributes = {
  [K in AnyKey<HTMLElementUnion>]?: unknown;
};

export type CSSProperties = Properties<string | number>;

/** An event of class `E` whose `currentTarget` is the element `T` the handler is attached to. */
export type UltraTypedEvent<E extends Event, T extends EventTarget> = E & { readonly currentTarget: T };

/** A function or `handleEvent` object receiving an {@link UltraTypedEvent}. */
export type UltraEventListener<E extends Event, T extends EventTarget> =
    | ((e: UltraTypedEvent<E, T>) => void)
    | { handleEvent(e: UltraTypedEvent<E, T>): void };

/** The `eventHandler` prop: one optional listener per `HTMLElementEventMap` key. */
export type UltraEventHandlers<T extends HTMLElement = HTMLElement> = {
    [K in keyof HTMLElementEventMap]?: UltraEventListener<HTMLElementEventMap[K], T>;
};

type HTMLWhitespace = ' ' | '\n' | '\t' | '\r';

type TrimHTMLStart<S extends string> = S extends `${HTMLWhitespace}${infer Rest}`
    ? TrimHTMLStart<Rest>
    : S;

type HTMLTagName<S extends string, Name extends string = ''> =
    S extends `${infer Char}${infer Rest}`
        ? Char extends HTMLWhitespace | '>' | '/'
            ? Name
            : HTMLTagName<Rest, `${Name}${Char}`>
        : Name;

/** The element type named by the first tag of an HTML literal, or `HTMLElement` if unknown. */
export type UltraElementFromHTML<S extends string> =
    TrimHTMLStart<S> extends `<${infer Source}`
        ? Lowercase<HTMLTagName<Source>> extends infer Tag extends keyof HTMLElementTagNameMap
            ? HTMLElementTagNameMap[Tag]
            : HTMLElement
        : HTMLElement;

/** The element type rendered from a `component` prop of type `C`. */
export type UltraElementOf<C> =
    C extends string
        ? UltraElementFromHTML<C>
        : C extends HTMLElement
            ? C
            : HTMLElement;

/**
 * Shared prop shape for ultra-light.js's custom elements (`UltraComponent`,
 * `UltraActivity`, `UltraLink`, and any custom ultraelement built on the same
 * conventions). Covers everything that isn't specific to a given component's own
 * identity (e.g. `component` or `href`): event handlers, HTML attributes, styles,
 * class names, children, triggers, mount callbacks, and cleanup functions.
 */
export interface UltraElementProps<T extends HTMLElement = HTMLElement> {
    /**
     * Object containing the event handlers.
     */
    eventHandler?: UltraEventHandlers<T>;
    /**
     * Object containing the HTML attributes.
     */
    attributes?: Partial<Record<keyof AllHTMLAttributes, string>>;
    /**
     * Object containing the CSS styles.
     */
    styles?: Partial<CSSStyleDeclaration>;
    /**
     * Array of class names.
     */
    className?: string[];
    /**
     * Array of child components. It accepts null values for conditional rendering.
     */
    children?: (UltraRenderableElement | Node | UltraLightElement | null)[];
    /**
     * Array of trigger objects.
     */
    trigger?: UltraTrigger<T>[];
    /**
     * Array of functions that are called inmediately after the component is mounted.
     * May be async — a returned cleanup function is registered after the promise resolves.
     *
     * If the component was constructed inside an `ultraScope` and that scope is
     * disposed before the next frame, pending callbacks are skipped; a cleanup resolved
     * by an async callback after disposal runs immediately instead of being registered.
     */
    onMount?: ((node: T & UltraLightElement) => void | UltraCleanupFunction | Promise<void | UltraCleanupFunction>)[];
    /**
     * Array of cleanup functions.
     */
    cleanup?: UltraCleanupFunction[];
}

/**
 * Props for {@link UltraErrorBoundary}.
 */
export interface UltraErrorBoundaryProps {
    /**
     * One or more zero-arg factory functions that construct the component(s) to
     * render. If any factory throws, the entire batch is discarded and `fallback`
     * is rendered instead — synchronous only, rejected promises from async
     * factories are not caught.
     */
    factories: (() => UltraLightElement) | (() => UltraLightElement)[];
    /**
     * Called with the error caught from `factories` when any of them throws.
     * Its return value replaces the whole batch.
     */
    fallback: (error: unknown) => UltraLightElement;
}
